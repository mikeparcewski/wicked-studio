import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RosterSeat } from '../src/api/types.js';
import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';

/**
 * Named helpers (crew's managed seats): one tool several times, each with its own name, model and effort. Every wire
 * answer here has the shape of crew's `managed-seats.ts`.
 */
const getRoster = vi.fn();
const save = vi.fn();
const wire = { providers: vi.fn(), models: vi.fn(), whoami: vi.fn() };
vi.mock('../src/api/client.js', () => ({
  api: {
    getSettings: () => Promise.resolve({ settings: {} }), getRoster: (refresh?: string) => getRoster(refresh),
    getSeatRecord: () => Promise.resolve({ days: 7, since: 0, until: 0, runsRead: 0, truncated: false, seats: [] }),
  },
  apiFetch: (path: string, init?: { method?: string; body?: string }) => {
    if (path === '/whoami') return wire.whoami();
    if (path.startsWith('/rigor/models/')) return wire.models(path);
    if (path.startsWith('/seat-defaults')) return init?.method === undefined ? wire.providers() : save(init.method, path, JSON.parse(init.body ?? 'null'));
    return Promise.resolve({});
  },
}));
vi.mock('../src/api/diagnostics.js', () => ({ getDiagnostics: () => Promise.resolve({ acp: { byCli: {} } }), isDiagnosticsUnsupported: () => false }));

const { AgentsPage } = await import('../src/components/agents/AgentsPage.js');
const { useAuthOps } = await import('../src/components/agents/agentLogin.js');
const { resetAgentsReads } = await import('../src/store/agentsReads.js');
const { clearCachedRoster } = await import('../src/store/rosterCache.js');
const { ApiError } = await import('../src/api/errors.js');

const KEY = 'claude#studio_0123456789abcdef0123456789abcdef';
const tool = (key: string, display_name: string, extra: Record<string, unknown> = {}): RosterSeat => ({
  key, display_name, binary: key, enabled_for_council: true, council_eligible: true, auth: 'signed_in', login_check: 'live', issues: [], ...extra,
} as unknown as RosterSeat);
const signedOut = { auth: 'signed_out', council_eligible: false, issues: [{ code: 'signed_out', severity: 'problem', params: {}, message: 'signed out' }] };
const defaults = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'Claude for reviews', provider: { kind: 'cli', key: 'claude' }, model: 'opus', effort: 'high', ...extra });
const named = (d = defaults(), extra: Record<string, unknown> = {}): RosterSeat => tool(KEY, String(d['name']), { binary: 'claude', seat_defaults: d, ...extra });
const claude = tool('claude', 'Claude Code');
const codex = tool('codex', 'Codex');

const navigate = vi.fn();
const page = (search = ''): ReturnType<typeof render> => render(<AgentsPage search={search} navigate={navigate} />);
const type = (id: string, value: string): void => { fireEvent.change(screen.getByTestId(id), { target: { value } }); };
const pick = (id: string, item: string): void => {
  fireEvent.click(screen.getByTestId(`${id}-button`));
  fireEvent.click(screen.getByTestId(`${id}-list`).querySelector(`[data-item="${item}"]`)!);
};
const shows = (id: string): string => screen.getByTestId(`${id}-button`).textContent!.replace(' ▾', '');
const submit = (): void => { fireEvent.click(screen.getByTestId('agents-seat-save')); };
const openNew = async (toolKey = 'claude'): Promise<void> => {
  fireEvent.click(await screen.findByTestId('agents-add'));
  await waitFor(() => expect(shows('agents-seat-tool')).toBe('Choose a tool'));
  pick('agents-seat-tool', toolKey);
};
const openEdit = async (): Promise<void> => {
  fireEvent.click(await screen.findByTestId('agents-seat-edit'));
  await screen.findByTestId('agents-seat-model');
};

beforeEach(() => {
  useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false, saving: false, error: null });
  useAuthOps.setState({ pending: {}, checking: {} });
  resetAgentsReads();
  clearCachedRoster();
  navigate.mockReset();
  getRoster.mockReset().mockResolvedValue({ roster: [claude, codex] });
  save.mockReset().mockImplementation((_method, _path, body) => Promise.resolve({ key: KEY, defaults: body }));
  wire.whoami.mockReset().mockResolvedValue({ actor: { id: 'local', kind: 'human', trust: 'admin' }, authMode: 'off' });
  wire.models.mockReset().mockResolvedValue({ defaultModel: 'sonnet', models: [{ id: 'sonnet', label: 'Sonnet' }, { id: 'opus', label: 'Opus' }] });
  wire.providers.mockReset().mockResolvedValue({ providers: [
    { key: 'claude', name: 'Claude Code', ready: true, modelCatalog: true, efforts: ['low', 'high', 'max'] },
    { key: 'codex', name: 'Codex', ready: true, modelCatalog: false, efforts: [] },
  ] });
});
afterEach(cleanup);

describe('add a helper', () => {
  it('saves the name, model and effort on the tool, then lists it and returns the focus', async () => {
    page();
    await openNew();
    expect(screen.getByTestId('agents-seat-shared')).toHaveTextContent('never count as independent reviewers');
    expect(screen.queryByTestId('agents-about')).toBeNull();
    expect(screen.getByTestId('agents-seat-form')).toHaveTextContent('You can’t change a helper’s tool');
    expect(await screen.findByRole('button', { name: 'Model: Claude Code’s own default (Sonnet)' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agents-seat-model-button'));
    expect(screen.getAllByRole('menuitemradio').map((i) => i.textContent!.replace('✓', ''))).toEqual(['Claude Code’s own default (Sonnet)', 'Sonnet', 'Opus', 'Type a model ID…']);
    fireEvent.click(screen.getByTestId('agents-seat-model-button'));
    type('agents-seat-name', '  Claude for reviews ');
    pick('agents-seat-model', 'model-opus');
    pick('agents-seat-effort', 'high');
    getRoster.mockResolvedValue({ roster: [claude, codex, named()] });
    submit();
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save.mock.calls).toEqual([['POST', '/seat-defaults', defaults()]]);
    const row = screen.getAllByTestId('agents-row')[2]!;
    expect(row).toHaveTextContent('Claude for reviews');
    expect(row).toHaveTextContent('Claude Code · opus · High effort');
    expect(screen.getByTestId('agents-seat-saved')).toHaveTextContent('turn on “Use Claude for reviews for new work”');
    expect(screen.getByTestId('agents-add')).toHaveFocus();
    expect(screen.getByTestId('agents-about')).toBeInTheDocument();
  });

  it('offers effort and a model list only where the tool has them, and takes a typed model ID', async () => {
    page();
    await openNew('codex');
    expect(screen.queryByTestId('agents-seat-effort')).toBeNull();
    expect(wire.models).not.toHaveBeenCalled();
    type('agents-seat-name', 'Codex big');
    pick('agents-seat-model', 'type');
    expect(screen.getByTestId('agents-seat-model-id')).toHaveFocus();
    submit();
    expect(screen.getByTestId('agents-seat-error')).toHaveTextContent('Type a model ID');
    type('agents-seat-model-id', 'gpt big');
    submit();
    expect(screen.getByTestId('agents-seat-error')).toHaveTextContent('has no spaces');
    expect(save).not.toHaveBeenCalled();
    type('agents-seat-model-id', 'gpt-big');
    submit();
    await waitFor(() => expect(save).toHaveBeenCalledWith('POST', '/seat-defaults', { name: 'Codex big', provider: { kind: 'cli', key: 'codex' }, model: 'gpt-big', effort: null }));
  });

  it('names a tool that is here but can’t be added a second time, and no other', async () => {
    getRoster.mockResolvedValue({ roster: [claude, codex, named(), tool('agy', 'Antigravity'), tool('claude-eval', 'Claude Code (judge)', { auth: 'signed_out' })] });
    page();
    await openNew();
    expect(screen.getByTestId('agents-seat-once')).toHaveTextContent(/^Antigravity can’t be added a second time yet\.$/);
  });

  it('refuses a name another helper has, and keeps the entries', async () => {
    page();
    await openNew();
    type('agents-seat-name', ' codex');
    submit();
    expect(screen.getByTestId('agents-seat-error')).toHaveTextContent('You already have a helper called Codex.');
    expect(screen.getByTestId('agents-seat-name')).toHaveFocus();
    expect(screen.getByTestId('agents-seat-name')).toHaveAttribute('aria-invalid', 'true');
    expect(shows('agents-seat-tool')).toBe('Claude Code');
    expect(save).not.toHaveBeenCalled();
  });

  it('a tool that is signed out can be used, with its sign-in beside it and the entries kept', async () => {
    getRoster.mockResolvedValue({ roster: [tool('claude', 'Claude Code', signedOut), codex] });
    wire.providers.mockResolvedValue({ providers: [{ key: 'claude', name: 'Claude Code', ready: false, modelCatalog: true, efforts: ['high'] }] });
    const { rerender } = page();
    await openNew();
    type('agents-seat-name', 'Second');
    expect(screen.getByTestId('agents-seat-not-ready')).toHaveTextContent('Claude Code is signed out');
    fireEvent.click(screen.getByTestId('agents-seat-signin'));
    expect(navigate).toHaveBeenCalledWith('/agents?fix=claude');
    rerender(<AgentsPage search="?fix=claude" navigate={navigate} />);
    expect(await screen.findByTestId('agents-modal')).toHaveAttribute('data-agent', 'claude');
    expect(screen.getByTestId('agents-seat-name')).toHaveValue('Second');
  });
});

describe('after adding', () => {
  it('on a signed-out tool, says it can’t work yet and offers the tool’s sign-in', async () => {
    const out = tool('claude', 'Claude Code', signedOut);
    getRoster.mockResolvedValue({ roster: [out, codex] });
    page();
    await openNew();
    type('agents-seat-name', 'Claude for reviews');
    getRoster.mockResolvedValue({ roster: [out, codex, named(defaults(), signedOut)] });
    submit();
    await waitFor(() => expect(screen.getByTestId('agents-seat-saved')).toHaveTextContent('Claude for reviews is added. It can’t work until you sign in to Claude Code.'));
    fireEvent.click(screen.getByTestId('agents-seat-saved-signin'));
    expect(navigate).toHaveBeenCalledWith('/agents?fix=claude');
  });
});

describe('a save that fails', () => {
  it('403: says who may, keeps the entries, and stops offering the button', async () => {
    save.mockRejectedValue(new ApiError(403, 'Only an operator can manage seats.'));
    page();
    await openNew();
    type('agents-seat-name', 'Second');
    submit();
    expect(await screen.findByTestId('agents-seat-error')).toHaveTextContent('Only a person with operator rights can add or change helpers here.');
    expect(screen.getByTestId('agents-seat-name')).toHaveValue('Second');
    fireEvent.click(screen.getByTestId('agents-seat-cancel'));
    expect(screen.queryByTestId('agents-add')).toBeNull();
    expect(screen.getByTestId('agents-manage-refused')).toBeInTheDocument();
  });

  it('a lost connection: the retry finds the helper that was saved and does not add it twice', async () => {
    save.mockRejectedValue(new TypeError('Failed to fetch'));
    page();
    await openNew();
    type('agents-seat-name', 'Claude for reviews');
    pick('agents-seat-effort', 'high');
    submit();
    expect(await screen.findByTestId('agents-seat-error')).toHaveTextContent('Studio lost its connection');
    expect(screen.getByTestId('agents-seat-name')).toHaveValue('Claude for reviews');
    getRoster.mockResolvedValue({ roster: [claude, codex, named(defaults({ model: null }))] });
    submit();
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a lost connection that saved nothing: the retry saves', async () => {
    save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    page();
    await openNew();
    type('agents-seat-name', 'Second');
    submit();
    await screen.findByTestId('agents-seat-error');
    submit();
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('settings crew refuses: says so in plain words', async () => {
    save.mockRejectedValue(new ApiError(400, 'This provider does not support those defaults.'));
    page();
    await openNew();
    type('agents-seat-name', 'Second');
    submit();
    expect(await screen.findByTestId('agents-seat-error')).toHaveTextContent('didn’t accept these settings for Claude Code');
  });
});

describe('change a helper', () => {
  beforeEach(() => { getRoster.mockResolvedValue({ roster: [claude, codex, named()] }); });

  it('renames it under the same key, its own name being no double, and returns the focus', async () => {
    page();
    await openEdit();
    expect(screen.getByTestId('agents-seat-tool-fixed')).toHaveTextContent('Claude Code');
    expect(screen.getByTestId('agents-seat-form')).toHaveTextContent('You can’t change a helper’s tool');
    expect(screen.getByTestId('agents-seat-no-delete')).toHaveTextContent('can’t be deleted yet');
    type('agents-seat-name', 'Second Claude');
    getRoster.mockResolvedValue({ roster: [claude, codex, named(defaults({ name: 'Second Claude' }))] });
    submit();
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save).toHaveBeenCalledWith('PUT', `/seat-defaults/${encodeURIComponent(KEY)}`, defaults({ name: 'Second Claude' }));
    expect(screen.getByTestId('agents-seat-edit')).toHaveFocus();
  });

  it('Enter before the tools are read: the save waits for them, then runs once', async () => {
    let answer: (v: unknown) => void = () => {};
    wire.providers.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    page();
    fireEvent.click(await screen.findByTestId('agents-seat-edit'));
    type('agents-seat-name', 'Second Claude');
    submit();
    expect(screen.getByTestId('agents-seat-save')).toHaveTextContent('Reading Claude Code’s settings…');
    expect(screen.getByTestId('agents-seat-loading')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    answer({ providers: [{ key: 'claude', name: 'Claude Code', ready: true, modelCatalog: true, efforts: ['high'] }] });
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save.mock.calls).toEqual([['PUT', expect.any(String), defaults({ name: 'Second Claude' })]]);
  });

  it('typing after an early Enter drops the waiting save, and the next press saves the finished name', async () => {
    let answer: (v: unknown) => void = () => {};
    wire.providers.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    page();
    fireEvent.click(await screen.findByTestId('agents-seat-edit'));
    type('agents-seat-name', 'Second Claude');
    submit();
    type('agents-seat-name', 'Second Cl');
    expect(screen.getByTestId('agents-seat-save')).toHaveTextContent(/^Save$/);
    answer({ providers: [{ key: 'claude', name: 'Claude Code', ready: true, modelCatalog: true, efforts: ['high'] }] });
    await screen.findByTestId('agents-seat-model');
    expect(save).not.toHaveBeenCalled();
    type('agents-seat-name', 'Second Claude for docs');
    submit();
    await waitFor(() => expect(screen.queryByTestId('agents-seat-form')).toBeNull());
    expect(save.mock.calls).toEqual([['PUT', expect.any(String), defaults({ name: 'Second Claude for docs' })]]);
  });

  it('Cancel works while an early Enter waits, and nothing is saved afterwards', async () => {
    let answer: (v: unknown) => void = () => {};
    wire.providers.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    page();
    fireEvent.click(await screen.findByTestId('agents-seat-edit'));
    type('agents-seat-name', 'Second Claude');
    submit();
    expect(screen.getByTestId('agents-seat-cancel')).toBeEnabled();
    fireEvent.click(screen.getByTestId('agents-seat-cancel'));
    expect(screen.queryByTestId('agents-seat-form')).toBeNull();
    await act(async () => { answer({ providers: [{ key: 'claude', name: 'Claude Code', ready: true, modelCatalog: true, efforts: ['high'] }] }); });
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByTestId('agents-seat-edit')).toHaveFocus();
  });

  it('Enter when the tools can’t be read keeps the entries and says why nothing was saved', async () => {
    wire.providers.mockRejectedValue(new TypeError('Failed to fetch'));
    page();
    fireEvent.click(await screen.findByTestId('agents-seat-edit'));
    type('agents-seat-name', 'Second Claude');
    submit();
    expect(await screen.findByTestId('agents-seat-error')).toHaveTextContent('can’t save this helper until it can read what Claude Code takes');
    expect(screen.getByTestId('agents-seat-name')).toHaveValue('Second Claude');
    expect(save).not.toHaveBeenCalled();
  });

  it('changes the model and effort back to the tool’s own', async () => {
    page();
    await openEdit();
    await waitFor(() => expect(shows('agents-seat-model')).toBe('Opus'));
    expect(shows('agents-seat-effort')).toBe('High');
    pick('agents-seat-model', 'default');
    pick('agents-seat-effort', 'default');
    submit();
    await waitFor(() => expect(save).toHaveBeenCalledWith('PUT', expect.any(String), defaults({ model: null, effort: null })));
  });

  it('keeps a model that is not in the list', async () => {
    getRoster.mockResolvedValue({ roster: [claude, codex, named(defaults({ model: 'preview-9' }))] });
    page();
    await openEdit();
    await waitFor(() => expect(wire.models).toHaveBeenCalled());
    expect(shows('agents-seat-model')).toBe('preview-9');
  });

  it('is offered for named helpers only', async () => {
    page();
    await screen.findByTestId('agents-seat-edit');
    expect(screen.getAllByTestId('agents-seat-edit').map((b) => b.dataset['agent'])).toEqual([KEY]);
  });
});

describe('connections', () => {
  const show = async (): Promise<HTMLElement[]> => {
    const about = await screen.findByTestId('agents-connections-about');
    expect(about).toHaveTextContent('Signing out of a connection stops every helper that uses it.');
    const details = screen.getByTestId('agents-connections-toggle').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    return screen.findAllByTestId('agents-connection');
  };

  it('lists each helper once, and apart from them each tool once with every helper that shares it', async () => {
    const second = `claude#studio_${'1'.repeat(32)}`;
    const out = tool('claude', 'Claude Code', signedOut);
    getRoster.mockResolvedValue({ roster: [out, codex, named(defaults(), signedOut), { ...named(defaults({ name: 'Claude for docs' }), signedOut), key: second }] });
    page();
    const rows = await show();
    expect(screen.getAllByTestId('agents-row').map((r) => r.dataset['agent'])).toEqual(['claude', 'codex', KEY, second]);
    expect(screen.getByTestId('agents-connections-toggle')).toHaveTextContent('2 connections · 1 not signed in');
    expect(rows.map((r) => r.dataset['agent'])).toEqual(['claude', 'codex']);
    expect(rows[0]).toHaveTextContent('Used by Claude Code, Claude for reviews, and Claude for docs');
    expect(within(rows[0]!).getByTestId('agents-connection-sign')).toHaveTextContent('Not signed in');
    expect(rows[1]).toHaveTextContent('Used by one helper');
    fireEvent.click(within(rows[0]!).getByTestId('agents-connection-open'));
    expect(navigate).toHaveBeenCalledWith('/agents?fix=claude');
  });

  it('stays readable for a person who may not change helpers', async () => {
    wire.whoami.mockResolvedValue({ actor: { id: 'x', kind: 'human', trust: 'observer' } });
    page();
    expect(await show()).toHaveLength(2);
    expect(await screen.findByTestId('agents-manage-refused')).toBeInTheDocument();
    expect(screen.queryByTestId('agents-add')).toBeNull();
  });
});

describe('the chat’s picker', () => {
  it('offers a named helper by its name, and never one whose tool is signed out as ready', async () => {
    const { cliOptions } = await import('../src/board/chatCli.js');
    const at = (extra: Record<string, unknown>) => cliOptions([claude, named(defaults(), extra)], false).find((o) => o.key === KEY);
    expect(at({})).toMatchObject({ label: 'Claude for reviews', ok: true });
    expect(at(signedOut)).toMatchObject({ ok: false });
  });
});

describe('who may', () => {
  it.each([[{ kind: 'human', trust: 'observer' }], [{ kind: 'agent', trust: 'admin' }]])('%o gets no button', async (actor) => {
    wire.whoami.mockResolvedValue({ actor });
    getRoster.mockResolvedValue({ roster: [claude, named()] });
    page();
    expect(await screen.findByTestId('agents-manage-refused')).toBeInTheDocument();
    expect(screen.queryByTestId('agents-add')).toBeNull();
    expect(screen.queryByTestId('agents-seat-edit')).toBeNull();
  });

  it('a crew that does not say who asks still offers it', async () => {
    wire.whoami.mockRejectedValue(new ApiError(404, 'not found'));
    page();
    expect(await screen.findByTestId('agents-add')).toBeEnabled();
  });
});

describe('a named helper that is signed out', () => {
  beforeEach(() => { getRoster.mockResolvedValue({ roster: [tool('claude', 'Claude Code', { ...signedOut, login_invocation: 'claude login' }), codex, named(defaults(), signedOut)] }); });

  it('its Sign in opens its tool’s dialog', async () => {
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in to Claude Code for Claude for reviews' }));
    expect(navigate).toHaveBeenCalledWith('/agents?fix=claude');
  });

  it('its own dialog leads to its tool’s, and that sign-in updates both rows', async () => {
    page(`?fix=${encodeURIComponent(KEY)}`);
    const dialog = await screen.findByRole('dialog', { name: 'Claude for reviews' });
    expect(dialog).toHaveTextContent('Claude for reviews uses Claude Code’s sign-in');
    expect(within(dialog).queryByTestId('agents-command')).toBeNull();
    fireEvent.click(within(dialog).getByTestId('agents-signin-tool'));
    expect(await screen.findByRole('dialog', { name: 'Claude Code' })).toHaveFocus();
    getRoster.mockResolvedValue({ roster: [claude, codex, named()], refresh: { key: 'claude', outcome: 'probed' } });
    fireEvent.click(screen.getByTestId('agents-check'));
    await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'in'));
    expect(getRoster).toHaveBeenCalledWith('claude');
    expect(getRoster).not.toHaveBeenCalledWith(KEY);
    expect(screen.queryByRole('button', { name: /^Sign in to/, hidden: true })).toBeNull();
  });
});
