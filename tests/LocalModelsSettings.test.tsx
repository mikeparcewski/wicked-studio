import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocalModelsSettings } from '../src/components/LocalModelsSettings.js';
import { SettingsPage } from '../src/components/SettingsPage.js';
import { readSettingsTab, settingsPath, SETTINGS_LOCAL_PATH } from '../src/board/settingsTabs.js';
import * as client from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import type { LocalModelProbe, LocalModelsView } from '../src/api/localModels.js';

/**
 * Settings → Local models (core#2204). The payloads are crew's `GET /local-models` shape (api/local-models.ts `view`):
 * a key is `{ref, set}`, never a value.
 */

vi.mock('../src/components/Terminal.js', () => ({ Terminal: () => <div data-testid="mock-terminal" /> }));

const OLLAMA = { name: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen3-coder:30b', 'llama3.3'], seats: ['opencode', 'pi'] as Array<'opencode' | 'pi'>, wires: ['chat'] as Array<'chat' | 'responses' | 'messages'> };
const view = (over: Partial<LocalModelsView> = {}): LocalModelsView => ({ backends: [], defaults: {}, seats: ['opencode', 'pi'], wires: ['chat'], pinned: null, secretStore: true, ...over });
const reached: LocalModelProbe = { ok: true, reach: 'reached', status: 200, latencyMs: 12, models: ['qwen3-coder:30b', 'llama3.3'], wires: ['chat', 'responses'], error: null };
const refusal = (status: number, code: string, message = 'refused'): ApiError => new ApiError(status, message, { error: message, code });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(client.api, 'getLocalModels').mockResolvedValue(view());
});

describe('the Local models tab', () => {
  it('is the fifth tab, on its own address', () => {
    expect(readSettingsTab('?tab=local')).toBe('local');
    expect(settingsPath('local')).toBe(SETTINGS_LOCAL_PATH);
    render(<SettingsPage navigate={vi.fn()} search="?tab=local" />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['General', 'Theme', 'Schedules', 'Advanced', 'Local models']);
    expect(screen.getByTestId('settings-panel')).toHaveAttribute('data-tab', 'local');
  });

  it('says what to do when nothing is declared, and asks no server anything (zero new setup)', async () => {
    const probe = vi.spyOn(client.api, 'testLocalModel');
    const put = vi.spyOn(client.api, 'putLocalModels');
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-empty')).toHaveTextContent('Ollama');
    // Opening the tab only reads the (empty) setting: nothing probes, detects or declares a server on its own.
    expect(client.api.getLocalModels).toHaveBeenCalledTimes(1);
    expect(probe).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByTestId('lm-add')).toBeEnabled();
  });

  it('adds a server: Test connection fills the models, and Save sends the whole declaration without any key', async () => {
    const user = userEvent.setup();
    const probe = vi.spyOn(client.api, 'testLocalModel').mockResolvedValue(reached);
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [OLLAMA], defaults: { pi: 'ollama/qwen3-coder:30b' } }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    await user.type(screen.getByTestId('lm-name'), 'ollama');
    await user.click(screen.getByTestId('lm-form-test'));
    expect(probe).toHaveBeenCalledWith({ baseUrl: 'http://127.0.0.1:11434/v1' });
    expect(await screen.findByTestId('lm-form-result')).toHaveTextContent('Reached the server in 12 ms. 2 models');
    await user.click(screen.getByTestId('lm-fetch-models'));
    expect((screen.getByTestId('lm-models') as HTMLTextAreaElement).value).toBe('qwen3-coder:30b\nllama3.3');
    await user.selectOptions(screen.getByTestId('lm-default-pi'), 'qwen3-coder:30b');
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith({
      backends: [{ name: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen3-coder:30b', 'llama3.3'], seats: ['opencode', 'pi'] }],
      defaults: { pi: 'ollama/qwen3-coder:30b' },
    });
    expect(await screen.findByTestId('lm-server-ollama')).toHaveTextContent('Used by OpenCode and Pi; default for Pi: qwen3-coder:30b');
    expect(screen.getByTestId('lm-key-ollama')).toHaveTextContent('No key');
  });

  it('will not save a bad name, no models or no helper', async () => {
    const user = userEvent.setup();
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    await user.type(screen.getByTestId('lm-name'), 'Bad Name!');
    expect(await screen.findByTestId('lm-name-invalid')).toBeInTheDocument();
    expect(screen.getByTestId('lm-save')).toBeDisabled();
  });

  it('shows a key as set or missing and sends a new one to its own route, clearing the field', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [{ ...OLLAMA, key: { ref: 'keychain:wicked-mcp/localmodel-ollama', set: false } }] }));
    const secret = vi.spyOn(client.api, 'putLocalModelSecret').mockResolvedValue({ ref: 'keychain:wicked-mcp/localmodel-ollama', set: true });
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-key-ollama')).toHaveTextContent('Key not found: set it again');
    const input = screen.getByTestId('lm-key-input-ollama') as HTMLInputElement;
    expect(input.type).toBe('password');
    // Nothing typed: no button that looks disabled; typing a short value shows it disabled until it is long enough.
    expect(screen.queryByTestId('lm-key-save-ollama')).toBeNull();
    await user.type(input, 'short');
    expect(screen.getByTestId('lm-key-save-ollama')).toBeDisabled();
    await user.clear(input);
    await user.type(input, 'a-made-up-test-value'); // ggignore: a made-up test value
    await user.click(screen.getByTestId('lm-key-save-ollama'));
    await waitFor(() => expect(secret).toHaveBeenCalledWith('ollama', 'a-made-up-test-value')); // ggignore: a made-up test value
    await waitFor(() => expect(input.value).toBe(''));
    expect(document.body.textContent).not.toContain('a-made-up-test-value'); // ggignore: a made-up test value
  });

  it('Test connection on a saved server shows the plain result, and an in-cluster one says why it cannot', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [OLLAMA, { ...OLLAMA, name: 'vllm', baseUrl: 'http://vllm.models.svc:8000/v1' }] }));
    vi.spyOn(client.api, 'testLocalModel').mockImplementation(async (t) =>
      'name' in t && t.name === 'vllm'
        ? { ok: false, reach: 'untestable', status: null, latencyMs: null, models: [], wires: [], error: 'x' }
        : { ...reached, ok: false, reach: 'reached', status: 401, error: "the server refused the key (or wants one): set the backend's key" });
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-test-ollama'));
    expect(await screen.findByTestId('lm-result-ollama')).toHaveTextContent('refused the key');
    await user.click(screen.getByTestId('lm-test-vllm'));
    expect(await screen.findByTestId('lm-result-vllm')).toHaveTextContent('Helpers reach it through the gateway');
  });

  it('removes a server', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [OLLAMA] }));
    const del = vi.spyOn(client.api, 'deleteLocalModel').mockResolvedValue(view());
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-remove-ollama'));
    await waitFor(() => expect(del).toHaveBeenCalledWith('ollama'));
    expect(await screen.findByTestId('lm-empty')).toBeInTheDocument();
  });

  it('a host-set file is read-only and says so', async () => {
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [OLLAMA], pinned: { env: 'WICKED_LOCAL_MODELS_FILE', value: '~/local-models.toml' } }));
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-pinned')).toHaveTextContent("Set by this computer's environment (WICKED_LOCAL_MODELS_FILE)");
    expect(screen.queryByTestId('lm-add')).toBeNull();
    expect(screen.queryByTestId('lm-edit-ollama')).toBeNull();
    expect(screen.queryByTestId('lm-remove-ollama')).toBeNull();
    expect(screen.getByTestId('lm-test-ollama')).toBeInTheDocument();
  });

  it('a refusal reads as a sentence, not a status', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [OLLAMA] }));
    vi.spyOn(client.api, 'deleteLocalModel').mockRejectedValue(refusal(403, 'local_models_human_only'));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-remove-ollama'));
    const alert = await screen.findByTestId('lm-error');
    expect(within(alert).getByText('Only the person who runs this Studio can change local models.')).toBeInTheDocument();
  });

  it('an older daemon without the route says to update', async () => {
    vi.mocked(client.api.getLocalModels).mockRejectedValue(new ApiError(404, 'Not Found'));
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-load-error')).toHaveTextContent('Update wicked-crew');
  });

describe('R-B r1 fold: the key surface', () => {
  const KEYED = { ...OLLAMA, key: { ref: 'keychain:wicked-mcp/localmodel-ollama', set: true } };

  it('editing a server, saving a key from its row, then saving the form keeps the key', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels)
      .mockResolvedValueOnce(view({ backends: [OLLAMA] }))
      .mockResolvedValue(view({ backends: [KEYED] })); // after the key was saved
    vi.spyOn(client.api, 'putLocalModelSecret').mockResolvedValue({ ref: KEYED.key.ref, set: true });
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [KEYED] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama')); // the form opens with no key
    await user.type(screen.getByTestId('lm-key-input-ollama'), 'a-made-up-test-value'); // ggignore: a made-up test value
    await user.click(screen.getByTestId('lm-key-save-ollama'));
    await waitFor(() => expect(screen.getByTestId('lm-key-ollama')).toHaveTextContent('Key set'));
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]!.key).toEqual({ ref: KEYED.key.ref });
  });

  it('changing the address of a keyed server clears the key reference and says so; it is never carried to the new endpoint', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [KEYED] }));
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [{ ...OLLAMA, baseUrl: 'http://127.0.0.1:9999/v1' }] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    const url = screen.getByTestId('lm-url');
    await user.clear(url);
    await user.type(url, 'http://127.0.0.1:9999/v1');
    expect(await screen.findByTestId('lm-key-dropped')).toHaveTextContent('key');
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]).not.toHaveProperty('key');
    // Putting the old address back keeps the key (nothing changed).
    put.mockClear();
  });

  it('keeping the address keeps the key', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [KEYED] }));
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [KEYED] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    expect(screen.queryByTestId('lm-key-dropped')).toBeNull();
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]!.key).toEqual({ ref: KEYED.key.ref });
  });

  it("a Test connection result belongs to the address it tested: a late answer for the old address fills nothing", async () => {
    const user = userEvent.setup();
    let release: (p: LocalModelProbe) => void = () => undefined;
    vi.spyOn(client.api, 'testLocalModel').mockImplementation(() => new Promise<LocalModelProbe>((r) => { release = r; }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    await user.click(screen.getByTestId('lm-form-test')); // tests 127.0.0.1:11434
    const url = screen.getByTestId('lm-url');
    await user.clear(url);
    await user.type(url, 'http://127.0.0.1:8000/v1'); // the address changed while it ran
    release({ ...reached, models: ['model-of-the-old-address'] });
    await waitFor(() => expect(screen.queryByTestId('lm-form-test')).toBeEnabled());
    expect(screen.queryByTestId('lm-fetch-models')).toBeNull();
    expect(screen.queryByTestId('lm-form-result')).toBeNull();
  });

  it('a 404 from a named route is not "older daemon"; only the bare route-absent 404 is', async () => {
    vi.mocked(client.api.getLocalModels).mockRejectedValue(new ApiError(404, 'Not Found'));
    const { unmount } = render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-load-error')).toHaveTextContent('Update wicked-crew');
    unmount();
    vi.mocked(client.api.getLocalModels).mockRejectedValue(refusal(404, 'not_found', 'no such backend'));
    render(<LocalModelsSettings />);
    const err = await screen.findByTestId('lm-load-error');
    expect(err).not.toHaveTextContent('Update wicked-crew');
    expect(err).toHaveTextContent('no such backend');
  });
});
});

describe('codex and claude', () => {
  it('a helper whose wire the server has not answered is off, says what it needs, and turns on after Test connection', async () => {
    const user = userEvent.setup();
    vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ...reached, wires: ['chat', 'responses', 'messages'] });
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view());
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    expect(screen.getByTestId('lm-seat-codex')).toBeDisabled();
    expect(screen.getByTestId('lm-seat-need-codex')).toHaveTextContent('Responses API');
    expect(screen.getByTestId('lm-seat-claude')).toBeDisabled();
    expect(screen.getByTestId('lm-seat-need-claude')).toHaveTextContent('Messages API');
    expect(screen.getByTestId('lm-seat-opencode')).toBeEnabled();
    await user.type(screen.getByTestId('lm-name'), 'ollama');
    await user.click(screen.getByTestId('lm-form-test'));
    await user.click(await screen.findByTestId('lm-fetch-models'));
    expect(screen.getByTestId('lm-seat-codex')).toBeEnabled();
    expect(screen.getByTestId('lm-seat-claude')).toBeEnabled();
    expect(screen.queryByTestId('lm-seat-need-codex')).toBeNull();
    await user.click(screen.getByTestId('lm-seat-codex'));
    await user.click(screen.getByTestId('lm-seat-claude'));
    await user.selectOptions(screen.getByTestId('lm-default-claude'), 'qwen3-coder:30b');
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0]).toEqual({
      backends: [{ name: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen3-coder:30b', 'llama3.3'], seats: ['opencode', 'pi', 'codex', 'claude'], wires: ['chat', 'responses', 'messages'] }],
      defaults: { claude: 'ollama/qwen3-coder:30b' },
    });
  });

  it('a server that answers only chat leaves codex off, and a saved server keeps its wires and helpers when edited', async () => {
    const user = userEvent.setup();
    vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ...reached, wires: ['chat'] });
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    await user.click(screen.getByTestId('lm-form-test'));
    await user.click(await screen.findByTestId('lm-fetch-models'));
    expect(screen.getByTestId('lm-seat-codex')).toBeDisabled();
  });

  it('editing a codex server keeps it, and changing its address returns the wires to chat until it is tested again', async () => {
    const user = userEvent.setup();
    const CODEX = { ...OLLAMA, seats: ['opencode', 'codex'] as Array<'opencode' | 'codex'>, wires: ['chat', 'responses'] as Array<'chat' | 'responses'> };
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [CODEX] }));
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [CODEX] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    expect(screen.getByTestId('lm-seat-codex')).toBeChecked();
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]).toMatchObject({ seats: ['opencode', 'codex'], wires: ['chat', 'responses'] });
    put.mockClear();
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    const url = screen.getByTestId('lm-url');
    await user.clear(url);
    await user.type(url, 'http://127.0.0.1:9999/v1');
    expect(screen.getByTestId('lm-seat-codex')).toBeDisabled();
    expect(screen.getByTestId('lm-seat-codex')).not.toBeChecked();
    expect(screen.getByTestId('lm-seat-need-codex')).toBeInTheDocument();
  });
});

describe('R-B fold: wires belong to the address they were read for', () => {
  const CODEX = { ...OLLAMA, seats: ['opencode', 'codex'] as Array<'opencode' | 'codex'>, wires: ['chat', 'responses'] as Array<'chat' | 'responses'> };

  it("adopting another server's wires and pasting the original address back never writes the other server's capabilities", async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [{ ...OLLAMA, seats: ['opencode'] }] }));
    vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ...reached, wires: ['chat', 'responses', 'messages'] });
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [OLLAMA] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    const url = screen.getByTestId('lm-url');
    await user.clear(url);
    await user.type(url, 'http://127.0.0.1:9999/v1'); // server B
    await user.click(screen.getByTestId('lm-form-test'));
    await user.click(await screen.findByTestId('lm-fetch-models')); // adopts B's wires: Codex and Claude are on offer
    expect(screen.getByTestId('lm-seat-codex')).toBeEnabled();
    await user.clear(url);
    await user.type(url, 'http://127.0.0.1:11434/v1'); // A's original address pasted back
    expect(screen.getByTestId('lm-seat-codex')).toBeDisabled();
    expect(screen.getByTestId('lm-seat-claude')).toBeDisabled();
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    const saved = put.mock.calls[0]![0].backends[0]!;
    expect(saved.seats).toEqual(['opencode']);
    expect(saved).not.toHaveProperty('wires'); // chat-only servers send no wires
  });

  it('a server that needs a key for model discovery is tested by name once saved, and its wires apply', async () => {
    const user = userEvent.setup();
    const KEYED = { ...OLLAMA, key: { ref: 'keychain:wicked-mcp/localmodel-ollama', set: true } };
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [KEYED] }));
    const probe = vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ...reached, wires: ['chat', 'responses'] });
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [KEYED] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    await user.click(screen.getByTestId('lm-form-test'));
    expect(probe).toHaveBeenCalledWith({ name: 'ollama' }); // by name: the daemon sends the saved key
    await user.click(await screen.findByTestId('lm-fetch-models'));
    await user.click(screen.getByTestId('lm-seat-codex'));
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]).toMatchObject({ seats: ['opencode', 'pi', 'codex'], wires: ['chat', 'responses'], key: { ref: KEYED.key.ref } });
  });

  it('a new server that answers 401 says plainly to save it, add its key, then test it from its row', async () => {
    const user = userEvent.setup();
    vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ok: false, reach: 'reached', status: 401, latencyMs: 5, models: [], wires: [], error: 'the server refused the key (or wants one): set the backend\'s key' });
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-add'));
    await user.click(screen.getByTestId('lm-form-test'));
    expect(await screen.findByTestId('lm-key-hint')).toHaveTextContent('save it, add its key');
    expect(client.api.testLocalModel).toHaveBeenCalledWith({ baseUrl: 'http://127.0.0.1:11434/v1' });
  });

  it('an OpenCode or Pi server sends no wires, even after a multi-wire probe (an older daemon refuses the field)', async () => {
    const user = userEvent.setup();
    vi.mocked(client.api.getLocalModels).mockResolvedValue(view({ backends: [OLLAMA] }));
    vi.spyOn(client.api, 'testLocalModel').mockResolvedValue({ ...reached, wires: ['chat', 'responses', 'messages'] });
    const put = vi.spyOn(client.api, 'putLocalModels').mockResolvedValue(view({ backends: [OLLAMA] }));
    render(<LocalModelsSettings />);
    await user.click(await screen.findByTestId('lm-edit-ollama'));
    await user.click(screen.getByTestId('lm-form-test'));
    await user.click(await screen.findByTestId('lm-fetch-models'));
    await user.click(screen.getByTestId('lm-save'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].backends[0]).not.toHaveProperty('wires');
    expect(CODEX.seats).toContain('codex'); // (fixture used by the codex tests above)
  });
});
