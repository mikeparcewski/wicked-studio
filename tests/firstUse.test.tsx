import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { GovernanceScopeKind, RosterSeat, SeatGovernanceMode } from '../src/api/types.js';
import { agentRows } from '../src/board/agentsModel.js';
import { goodEnough, readSetup, realProjects, setupAgents, setupChecks, setupMove } from '../src/board/firstUse.js';

/**
 * DES-seats-page §5: first use. The landing rule (only `/`, only until `studio.setup` is completed or
 * skipped, only when not good enough, never on a failed read), the setup steps reading the same
 * predicates, and `studio.setup` persisted once.
 */
const getRoster = vi.fn();
const getSettings = vi.fn();
const getSeatSettings = vi.fn();
const updateSeatSettings = vi.fn();
const listRepos = vi.fn();
const listProjects = vi.fn();
const putSetup = vi.fn();
vi.mock('../src/api/client.js', () => ({
  api: {
    getSettings: () => getSeatSettings(),
    updateSettings: (patch: unknown) => updateSeatSettings(patch),
    getHealth: () => Promise.resolve({ capabilities: { system: true } }),
    getRoster: (k?: string) => getRoster(k), getSeatRecord: () => Promise.resolve({ days: 7, since: 0, until: 0, runsRead: 0, truncated: false, seats: [] }),
    getAppearanceSettings: () => getSettings(), listRepos: () => listRepos(), listProjects: () => listProjects(), putSetupSettings: (s: unknown) => putSetup(s),
  },
  apiFetch: () => Promise.resolve({ infra: [{ key: 'skills', state: 'ok' }, { key: 'seat_images', state: 'off' }] }),
}));
vi.mock('../src/api/diagnostics.js', () => ({ getDiagnostics: () => Promise.resolve({ acp: { byCli: {} }, components: { engineBinaries: { 'wicked-estate': '1.0.0' } } }), isDiagnosticsUnsupported: () => false }));

const { useFirstUseLanding, SETUP_PATH } = await import('../src/components/agents/useFirstUseLanding.js');
const { AgentsPage } = await import('../src/components/agents/AgentsPage.js');
const { resetAgentsReads } = await import('../src/store/agentsReads.js');
const { resetFirstUseReads } = await import('../src/store/firstUseReads.js');
const { clearCachedRoster } = await import('../src/store/rosterCache.js');

const mode = (m: SeatGovernanceMode['mode'], source: SeatGovernanceMode['source']): SeatGovernanceMode => ({ mode: m, class: null, source, reason: 'r', fence: { write_roots: [], read_roots: [], network: 'open' } });
const all = (m: SeatGovernanceMode): Record<GovernanceScopeKind, SeatGovernanceMode> => ({ unscoped: m, scoped: m, scoped_bound: m });
const signedOut = (key: string, name: string): RosterSeat => ({
  key, display_name: name, binary: key, enabled_for_council: true, auth: 'signed_out', council_eligible: false, login_invocation: `${key} login`,
  governance_mode: all(mode('admitted', 'acp_input_governance')), issues: [{ code: 'signed_out', severity: 'problem', params: {}, message: 'm' }],
});
const ready = (key: string, name: string): RosterSeat => ({ ...signedOut(key, name), auth: 'signed_in', login_check: 'live', council_eligible: true, issues: [] });
const CODEX: RosterSeat = { ...ready('codex', 'Codex'), governance_mode: all(mode('os_sandbox', 'self')) };

beforeEach(() => {
  useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false, saving: false, error: null });
  resetAgentsReads(); resetFirstUseReads(); clearCachedRoster(); localStorage.clear();
  getRoster.mockReset().mockResolvedValue({ roster: [signedOut('claude', 'Claude Code'), CODEX] });
  getSeatSettings.mockReset().mockResolvedValue({ settings: {} });
  updateSeatSettings.mockReset().mockImplementation(async (patch: { newWorkSeats: string[] }) => ({ settings: patch }));
  getSettings.mockReset().mockResolvedValue({ settings: {} });
  listRepos.mockReset().mockResolvedValue({ repos: [] });
  listProjects.mockReset().mockResolvedValue({ projects: [{ id: 'default' }] });
  putSetup.mockReset().mockResolvedValue({ settings: {} });
});
afterEach(() => cleanup());

const checks = { skills: true, estate: true, runtime: false, runtimeRequired: false };

describe('the rule (§5.1)', () => {
  const rows = (roster: RosterSeat[]) => agentRows({ roster, defaults: null, now: Date.now() });

  it('good enough = one agent ready for repository work and a repository or a real project', () => {
    // Codex alone is benched on repository jobs (studio's constant until work_admission): not enough.
    expect(setupAgents(rows([signedOut('claude', 'Claude Code'), CODEX]))).toHaveLength(0);
    expect(goodEnough({ rows: rows([ready('claude', 'Claude Code')]), repos: 0, projects: 0, checks })).toBe(false);
    expect(goodEnough({ rows: rows([ready('claude', 'Claude Code')]), repos: 1, projects: 0, checks })).toBe(true);
    expect(goodEnough({ rows: rows([ready('claude', 'Claude Code')]), repos: 0, projects: 1, checks })).toBe(true);
    expect(realProjects([{ id: 'default' }, { id: 'p1' }])).toBe(1);
    expect(readSetup({ 'studio.setup': { completedAt: 5, junk: 1 } })).toEqual({ completedAt: 5 });
  });

  it('an active bench or an unchecked agent never completes setup', () => {
    const benched = { ...ready('claude', 'Claude Code'), recent_bench: { kind: 'quota_exhausted', runs: 1, last_at: new Date().toISOString(), lifts_at: new Date(Date.now() + 6e5).toISOString(), source: 'worker', reason: 'r', until_source: 'window' as const, strikes: 1 } };
    expect(setupAgents(rows([benched]))).toHaveLength(0);
    const unchecked = { ...ready('claude', 'Claude Code'), governance_mode: all(mode('none', 'none')) };
    expect(setupAgents(rows([unchecked]))).toHaveLength(0);
  });

  it('step 1 offers one move per agent from its top issue', () => {
    const r = rows([signedOut('claude', 'Claude Code'), CODEX]);
    expect(r.map((x) => setupMove(x, setupAgents(r))?.label ?? null)).toEqual(['Sign in Claude Code', 'Fix Codex']);
  });

  it('repository work is read from the row’s structured repoWork, not its words (codex #759 r1)', () => {
    const [codex] = rows([CODEX]);
    expect(codex!.repoWork).toBe(false);
    expect(setupAgents([{ ...codex!, ready: { ...codex!.ready, word: 'Ready' } }])).toHaveLength(0);
  });
});

describe('the skills check', () => {
  const read = (row: string, skills?: unknown) => setupChecks({ infra: [{ key: 'skills', state: row }] } as unknown as Parameters<typeof setupChecks>[0], {}, skills === undefined ? {} : { skills }).skills;
  const published = { state: 'published', current: { gen: 1 } };

  it('published skills with a note are done; an error, nothing published or a row that is down is not', () => {
    const note = { kind: 'skills.source', severity: 'warning', message: 'seeded from the installer copy; register the plugin with Claude Code' };
    expect(read('degraded', { ...published, findings: [note] })).toBe(true);
    expect(read('degraded', { ...published, findings: [{ ...note, severity: 'error' }] })).toBe(false);
    expect(read('ok', { ...published, current: null })).toBe(false);
    expect(read('ok', { state: 'published' })).toBeNull();
    expect(read('degraded', { state: 'publishing' })).toBe(false);
    expect(read('down', published)).toBe(false);
  });

  it('a service that sends no reading is judged by its row, as before', () => {
    expect([read('ok'), read('degraded'), read('unknown')]).toEqual([true, false, null]);
  });
});

describe('the landing (§5.1)', () => {
  it('not good enough at `/`: lands on the Agents tab’s setup steps, and persists nothing', async () => {
    const navigate = vi.fn();
    renderHook(() => useFirstUseLanding('/', '', navigate));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(SETUP_PATH, { replace: true }));
    expect(putSetup).not.toHaveBeenCalled();
  });

  it('good enough on arrival: stays on the Desk and persists completedAt once', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }] });
    const navigate = vi.fn();
    renderHook(() => useFirstUseLanding('/', '', navigate));
    await waitFor(() => expect(putSetup).toHaveBeenCalledTimes(1));
    expect(putSetup.mock.calls[0]![0]).toEqual({ completedAt: expect.any(Number) });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('waits for the server pool before deciding whether setup is complete', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }] });
    let answer!: (value: unknown) => void;
    getSeatSettings.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const navigate = vi.fn();
    renderHook(() => useFirstUseLanding('/', '', navigate));
    await waitFor(() => expect(getSeatSettings).toHaveBeenCalled());
    expect(putSetup).not.toHaveBeenCalled();
    await act(async () => { answer({ settings: { newWorkSeats: [] } }); });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(SETUP_PATH, { replace: true }));
    expect(putSetup).not.toHaveBeenCalled();
  });

  it('never hijacks a deep link, a completed or skipped setup, or a failed read', async () => {
    const navigate = vi.fn();
    renderHook(() => useFirstUseLanding('/runs', '', navigate));
    getSettings.mockResolvedValue({ settings: { 'studio.setup': { skippedAt: 1 } } });
    renderHook(() => useFirstUseLanding('/', '', navigate));
    await new Promise((r) => setTimeout(r, 50));
    resetFirstUseReads();
    listRepos.mockRejectedValue(new Error('down'));
    getSettings.mockResolvedValue({ settings: {} });
    renderHook(() => useFirstUseLanding('/', '', navigate));
    await new Promise((r) => setTimeout(r, 50));
    expect(navigate).not.toHaveBeenCalled();
    expect(putSetup).not.toHaveBeenCalled();
  });
});

describe('the setup steps (§5.2)', () => {
  it('shows the steps on ?setup=1, a modal keeps them open, and Skip persists skippedAt', async () => {
    const navigate = vi.fn();
    render(<AgentsPage search="?setup=1" navigate={navigate} />);
    expect(await screen.findByTestId('agents-setup')).toHaveTextContent('Welcome to studio. Let’s get your helpers ready.');
    await waitFor(() => expect(screen.getByTestId('agents-setup-count')).toHaveTextContent('No helper can take new jobs yet.'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign in Claude Code' }));
    expect(navigate).toHaveBeenCalledWith('/agents?setup=1&fix=claude');
    expect(screen.queryByTestId('agents-setup-guide')).toBeNull();
    fireEvent.click(screen.getByTestId('agents-setup-skip'));
    expect(putSetup).toHaveBeenCalledWith({ skippedAt: expect.any(Number) });
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('the Use setup move saves crew’s pool', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    getSeatSettings.mockResolvedValue({ settings: { newWorkSeats: [] } });
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    const use = await screen.findByRole('button', { name: 'Use Claude Code for new work' });
    fireEvent.click(use);
    await waitFor(() => expect(updateSeatSettings).toHaveBeenCalledWith({ newWorkSeats: ['claude'] }));
  });

  it('reaching good enough on the steps persists completedAt and offers the Desk', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    listProjects.mockResolvedValue({ projects: [{ id: 'default' }, { id: 'p1' }] });
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    expect(await screen.findByTestId('agents-setup-desk')).toHaveTextContent('go to the Desk');
    await waitFor(() => expect(putSetup).toHaveBeenCalledWith({ completedAt: expect.any(Number) }));
    expect(screen.getByTestId('agents-setup-step-project')).toHaveAttribute('data-done', 'true');
  });

  it('a failed toggle PUT after a good read keeps setup complete and ready', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    listProjects.mockResolvedValue({ projects: [{ id: 'p1' }] });
    updateSeatSettings.mockRejectedValue(new Error('offline'));
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    expect(await screen.findByTestId('agents-setup-desk')).toBeEnabled();
    await waitFor(() => expect(putSetup).toHaveBeenCalledTimes(1));
    await act(async () => { await useNewWorkSeatsStore.getState().set([]); });
    expect(useNewWorkSeatsStore.getState()).toMatchObject({ seats: null, loaded: true, state: 'failed', saving: false });
    expect(screen.getByTestId('agents-setup-desk')).toBeEnabled();
    expect(screen.queryByTestId('agents-setup-skip')).toBeNull();
    expect(putSetup).toHaveBeenCalledTimes(1);
  });

  it('the Setup guide reads real counts and can explicitly skip an incomplete saved setup', async () => {
    getSettings.mockResolvedValue({ settings: { 'studio.setup': { completedAt: 1 } } });
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }, { id: 's' }] });
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('agents-setup-step-project')).toHaveTextContent('You already have 2 repositories.'));
    fireEvent.click(screen.getByTestId('agents-setup-skip'));
    expect(putSetup).toHaveBeenCalledWith({ completedAt: 1, skippedAt: expect.any(Number) });
  });

  it('keeps the guide hidden until the counts answer (real-data gate)', async () => {
    let answer: (v: { repos: unknown[] }) => void = () => undefined;
    listRepos.mockReturnValue(new Promise((r) => { answer = r; }));
    listProjects.mockResolvedValue({ projects: [{ id: 'default' }, { id: 'p1' }] });
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    expect(screen.queryByTestId('agents-setup')).toBeNull();
    await act(async () => { answer({ repos: [] }); });
    expect(await screen.findByTestId('agents-setup-step-project')).toHaveTextContent('You already have 1 project.');
    expect(screen.queryByTestId('agents-setup-place-reading')).toBeNull();
  });

  it('keeps the guide hidden after a failed count read, without writing studio.setup', async () => {
    listRepos.mockRejectedValue(new Error('down'));
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    await waitFor(() => expect(useFirstUseReads.getState().state).toBe('failed'));
    expect(screen.queryByTestId('agents-setup')).toBeNull();
    expect(putSetup).not.toHaveBeenCalled();
  });

  it('a refresh, answered or failed, keeps the open New project dialog and what was typed', async () => {
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('agents-setup-project'));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'First pro' } });
    const kept = (): void => { expect(screen.getByLabelText('Name')).toHaveValue('First pro'); };
    let answer: (v: { repos: unknown[] }) => void = () => undefined;
    listRepos.mockReturnValue(new Promise((r) => { answer = r; }));
    let refresh: Promise<void> = Promise.resolve();
    await act(async () => { refresh = useFirstUseReads.getState().load(true); await new Promise((r) => setTimeout(r, 0)); });
    kept();
    await act(async () => { answer({ repos: [] }); await refresh; });
    kept();
    listRepos.mockRejectedValue(new Error('down'));
    await act(async () => { await useFirstUseReads.getState().load(true); });
    expect(useFirstUseReads.getState().state).toBe('failed');
    kept();
    expect(screen.getByTestId('agents-setup-place-reading')).toHaveAttribute('data-state', 'failed');
    // Skip still saves over the setup that was read before.
    fireEvent.click(screen.getByTestId('agents-setup-skip'));
    expect(putSetup).toHaveBeenCalledWith({ skippedAt: expect.any(Number) });
  });

  it('coming back to the page waits for a fresh answer, never the last visit’s', async () => {
    const first = render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    expect(await screen.findByTestId('agents-setup-step-project')).toHaveAttribute('data-done', 'false');
    first.unmount();
    let answer: (v: { repos: unknown[] }) => void = () => undefined;
    listRepos.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByTestId('agents-setup')).toBeNull();
    await act(async () => { answer({ repos: [{ id: 'r' }] }); });
    expect(await screen.findByTestId('agents-setup-step-project')).toHaveAttribute('data-done', 'true');
    cleanup();
    listRepos.mockRejectedValue(new Error('down'));
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    await waitFor(() => expect(useFirstUseReads.getState().state).toBe('failed'));
    expect(screen.queryByTestId('agents-setup')).toBeNull();
  });

  it('the page’s own 30-second timer keeps the dialog while it reads', async () => {
    const every = vi.spyOn(globalThis, 'setInterval');
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('agents-setup-project'));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'First pro' } });
    const reads = listRepos.mock.calls.length;
    listRepos.mockReturnValue(new Promise(() => undefined));
    const ticks = every.mock.calls.filter(([, ms]) => ms === 30_000).map(([run]) => run as () => void);
    await act(async () => { ticks.forEach((run) => run()); await new Promise((r) => setTimeout(r, 0)); });
    expect(listRepos.mock.calls.length).toBe(reads + 1);
    expect(screen.getByLabelText('Name')).toHaveValue('First pro');
    every.mockRestore();
  });

  it('a refresh never completes setup on the counts it is replacing', async () => {
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }] });
    render(<AgentsPage search="?setup=1" navigate={vi.fn()} />);
    expect(await screen.findByTestId('agents-setup-step-project')).toHaveAttribute('data-done', 'true');
    // The last repository goes, its read is slow, and a helper becomes ready meanwhile.
    let answer: (v: { repos: unknown[] }) => void = () => undefined;
    listRepos.mockReturnValue(new Promise((r) => { answer = r; }));
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    const { setCachedRoster } = await import('../src/store/rosterCache.js');
    let refresh: Promise<void> = Promise.resolve();
    await act(async () => { refresh = useFirstUseReads.getState().load(true); setCachedRoster([ready('claude', 'Claude Code')]); await new Promise((r) => setTimeout(r, 20)); });
    await waitFor(() => expect(screen.getByTestId('agents-setup-count')).toHaveTextContent('1 helper can take new jobs now.'));
    expect(putSetup).not.toHaveBeenCalled();
    await act(async () => { answer({ repos: [] }); await refresh; });
    expect(putSetup).not.toHaveBeenCalled();
    expect(screen.getByTestId('agents-setup-step-project')).toHaveAttribute('data-done', 'false');
  });

  it('opened without ?setup, the steps keep a typed name when the last check turns good', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    render(<AgentsPage search="" navigate={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('agents-setup-project'));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'First pro' } });
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }] });
    await act(async () => { await useFirstUseReads.getState().load(true); });
    await waitFor(() => expect(putSetup).toHaveBeenCalledWith({ completedAt: expect.any(Number) }));
    expect(screen.getByLabelText('Name')).toHaveValue('First pro');
    expect(screen.getByTestId('agents-setup-desk')).toBeInTheDocument();
  });

  it('without ?setup a ready install carries a quiet Setup guide back to the steps', async () => {
    getRoster.mockResolvedValue({ roster: [ready('claude', 'Claude Code')] });
    getSettings.mockResolvedValue({ settings: { 'studio.setup': { completedAt: 1 } } });
    listRepos.mockResolvedValue({ repos: [{ id: 'r' }] });
    const navigate = vi.fn();
    render(<AgentsPage search="" navigate={navigate} />);
    await waitFor(() => expect(screen.queryByTestId('agents-setup')).toBeNull());
    // It sits behind the page's one quiet menu.
    fireEvent.click(await screen.findByTestId('agents-more-button'));
    fireEvent.click(await screen.findByTestId('agents-setup-guide'));
    expect(navigate).toHaveBeenCalledWith('/agents?setup=1');
  });
});

describe('studio.setup is saved once (codex #759 r1)', () => {
  it('a second save while the first is out waits on it and shares its failure', async () => {
    const { useFirstUseReads } = await import('../src/store/firstUseReads.js');
    await useFirstUseReads.getState().load(true);
    let fail: (e: Error) => void = () => {};
    putSetup.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    const first = useFirstUseReads.getState().save({ skippedAt: 1 });
    const second = useFirstUseReads.getState().save({ skippedAt: 2 });
    fail(new Error('down'));
    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(putSetup).toHaveBeenCalledTimes(1);
    expect(useFirstUseReads.getState().saveFailed).toBe(true);
  });
});
