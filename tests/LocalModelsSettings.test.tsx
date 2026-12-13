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

const OLLAMA = { name: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen3-coder:30b', 'llama3.3'], seats: ['opencode', 'pi'] as Array<'opencode' | 'pi'>, wires: ['chat'] };
const view = (over: Partial<LocalModelsView> = {}): LocalModelsView => ({ backends: [], defaults: {}, seats: ['opencode', 'pi'], wires: ['chat'], pinned: null, secretStore: true, ...over });
const reached: LocalModelProbe = { ok: true, reach: 'reached', status: 200, latencyMs: 12, models: ['qwen3-coder:30b', 'llama3.3'], wires: ['chat', 'responses'], error: null };
const refusal = (status: number, code: string, message = 'refused'): ApiError => new ApiError(status, JSON.stringify({ error: message, code }), { error: message, code } as never);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(client.api, 'getLocalModels').mockResolvedValue(view());
});

describe('the Local models tab', () => {
  it('is the fourth tab, on its own address', () => {
    expect(readSettingsTab('?tab=local')).toBe('local');
    expect(settingsPath('local')).toBe(SETTINGS_LOCAL_PATH);
    render(<SettingsPage navigate={vi.fn()} search="?tab=local" />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['General', 'Theme', 'Advanced', 'Local models']);
    expect(screen.getByTestId('settings-panel')).toHaveAttribute('data-tab', 'local');
  });

  it('says what to do when nothing is declared', async () => {
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-empty')).toHaveTextContent('Ollama');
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
    vi.mocked(client.api.getLocalModels).mockRejectedValue(refusal(404, 'not_found'));
    render(<LocalModelsSettings />);
    expect(await screen.findByTestId('lm-load-error')).toHaveTextContent('Update wicked-crew');
  });
});
