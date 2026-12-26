import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';
/**
 * What General settings' agents block did, now on the Agents tab's modal (operator 2026-10-16: "General
 * settings page doesn't need 'agents' block anymore"):
 *   - which agents new work uses (crew's `newWorkSeats` setting): "Use <agent> for new work";
 *   - an agent's free tier, said under it;
 *   - Sign out run here: crew's `POST /seats/:cli/logout` (crew#615) runs the agent's own sign-out command
 *     in a terminal — studio types nothing; a 404 (no documented sign-out) takes the offer away.
 * Sign in was already the modal's (it replaced the old sign-in panel everywhere, DES-seats-page §4).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RosterSeat } from '../src/api/types.js';

const getRoster = vi.fn();
const seatLogout = vi.fn();
const getSettings = vi.fn();
const updateSettings = vi.fn();
vi.mock('../src/api/client.js', () => ({
  api: { getSettings: () => getSettings(), updateSettings: (patch: unknown) => updateSettings(patch), getRoster: (refresh?: string) => getRoster(refresh), getSeatRecord: () => Promise.resolve({ days: 7, since: 0, until: 0, runsRead: 0, truncated: false, seats: [] }), seatLogout: (k: string, b: unknown) => seatLogout(k, b) },
  apiFetch: () => Promise.resolve({}),
}));
vi.mock('../src/api/diagnostics.js', () => ({ getDiagnostics: () => Promise.resolve({ acp: { byCli: {} } }), isDiagnosticsUnsupported: () => false }));
// The terminal opens the way the real one does on mount: through `open`.
vi.mock('../src/components/Terminal.js', async () => {
  const { useEffect } = await import('react');
  return {
    Terminal: (props: { open?: (c: number, r: number) => Promise<{ id: string }>; onOpenError?: (e: unknown) => void; initialInput?: string }) => {
      useEffect(() => {
        props.open?.(100, 30).then(
          ({ id }) => document.querySelector('[data-testid="mock-terminal"]')?.setAttribute('data-terminal-id', id),
          (e: unknown) => props.onOpenError?.(e),
        );
      }, []); // eslint-disable-line react-hooks/exhaustive-deps -- opens once, like the real terminal
      return <div data-testid="mock-terminal" data-initial-input={props.initialInput ?? ''} />;
    },
  };
});

const { AgentsPage } = await import('../src/components/agents/AgentsPage.js');
const { resetAgentsReads } = await import('../src/store/agentsReads.js');
const { clearCachedRoster } = await import('../src/store/rosterCache.js');
const { ApiError } = await import('../src/api/errors.js');

const codex: RosterSeat = { key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true, auth: 'signed_in', login_check: 'live', probed_at: new Date().toISOString(), council_eligible: true, issues: [], logout_invocation: 'CODEX_HOME=/w/codex codex logout' };
const opencode = { key: 'opencode', display_name: 'OpenCode', binary: 'opencode', enabled_for_council: true, auth: 'not_required', login_check: 'live', probed_at: new Date().toISOString(), council_eligible: true, issues: [], free_tier: 'OpenCode Zen free models (no account needed)',
  login_invocation: 'XDG_CONFIG_HOME=/w/opencode opencode auth login', logout_invocation: 'XDG_CONFIG_HOME=/w/opencode opencode auth logout' } as unknown as RosterSeat;

beforeEach(() => {
  useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false, saving: false, error: null });
  localStorage.clear();
  resetAgentsReads();
  clearCachedRoster();
  getRoster.mockReset().mockResolvedValue({ roster: [codex, opencode] });
  seatLogout.mockReset();
  getSettings.mockReset().mockResolvedValue({ settings: {} });
  updateSettings.mockReset().mockImplementation(async (patch: { newWorkSeats: string[] }) => ({ settings: patch }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the agent modal carries what General settings did', () => {
  it('Use <agent> for new work: off PUTs server defaults without it, on adds it back without browser storage', async () => {
    // OpenCode is opt-in, as crew marks it: nobody picked it, so the first change does not save it.
    getRoster.mockResolvedValue({ roster: [codex, { ...codex, key: 'claude', display_name: 'Claude Code', binary: 'claude' }, { ...opencode, optIn: true }] });
    render(<AgentsPage search="?fix=codex" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Codex' });
    const toggle = within(dialog).getByTestId('agents-new-work-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    fireEvent.click(toggle);
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ newWorkSeats: ['claude'] }));
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
    await waitFor(() => expect(within(dialog).getByTestId('agents-new-work-toggle')).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(within(dialog).getByTestId('agents-new-work-toggle')).toBeEnabled());
    fireEvent.click(within(dialog).getByTestId('agents-new-work-toggle'));
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith({ newWorkSeats: ['claude', 'codex'] }));
  });

  it('a failed PUT restores the toggle and says the choice was not saved', async () => {
    getSettings.mockResolvedValue({ settings: { newWorkSeats: ['codex', 'away-seat'] } });
    let refuse!: (error: unknown) => void;
    updateSettings.mockReturnValue(new Promise((_resolve, reject) => { refuse = reject; }));
    render(<AgentsPage search="?fix=codex" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(dialog).getByTestId('agents-new-work-toggle'));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ newWorkSeats: ['away-seat'] }));
    expect(within(dialog).getByTestId('agents-new-work-toggle')).toHaveAttribute('aria-checked', 'false');
    await act(async () => { refuse(new ApiError(403, 'workers cannot change settings')); });
    expect(within(dialog).getByTestId('agents-new-work-toggle')).toHaveAttribute('aria-checked', 'true');
    expect(useNewWorkSeatsStore.getState().seats).toEqual(['codex', 'away-seat']);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/couldn.t save/i);
  });

  it('says an agent\'s free tier', async () => {
    render(<AgentsPage search="?fix=opencode" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'OpenCode' });
    expect(within(dialog).getByTestId('agents-free-tier')).toHaveTextContent('OpenCode Zen free models (no account needed)');
  });

  it('Sign out here runs the agent\'s own sign-out on studio\'s service in a terminal — nothing typed by studio', async () => {
    seatLogout.mockResolvedValue({ terminalId: 't-42', cli: 'codex', action: 'logout' });
    render(<AgentsPage search="?fix=codex" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(dialog).getByTestId('agents-signout-run'));
    const term = within(dialog).getByTestId('mock-terminal');
    await waitFor(() => expect(term).toHaveAttribute('data-terminal-id', 't-42'));
    expect(term).toHaveAttribute('data-initial-input', '');
    expect(seatLogout).toHaveBeenCalledExactlyOnceWith('codex', { cols: 100, rows: 30 });
  });

  it('a 404 (no documented sign-out) closes the terminal and takes the offer away', async () => {
    seatLogout.mockRejectedValue(new ApiError(404, 'no logout for seat codex'));
    render(<AgentsPage search="?fix=codex" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(dialog).getByTestId('agents-signout-run'));
    await waitFor(() => expect(within(dialog).queryByTestId('agents-signout-terminal')).toBeNull());
    expect(within(dialog).queryByTestId('agents-signout-run')).toBeNull();
    // The command to run yourself stays.
    expect(within(dialog).getByTestId('agents-signout-how')).toHaveTextContent('codex logout');
  });

  it('every agent opens its modal from the page, a healthy one too (codex r1)', async () => {
    const navigate = vi.fn();
    render(<AgentsPage search="" navigate={navigate} />);
    const rows = await screen.findAllByTestId('agents-row');
    // Each agent offers a way in: its fix, or (nothing to fix) Open.
    for (const r of rows) expect(within(r).queryByTestId('agents-fix') ?? within(r).queryByTestId('agents-open')).not.toBeNull();
    const healthy = screen.getAllByTestId('agents-open');
    expect(healthy.length).toBeGreaterThan(0);
    fireEvent.click(healthy[0]!);
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining(`fix=${healthy[0]!.getAttribute('data-agent')}`));
  });

  it('toggling one agent keeps every other stored choice, even ones no row shows (codex r1)', async () => {
    getSettings.mockResolvedValue({ settings: { newWorkSeats: ['claude-judge', 'codex', 'away-seat'] } });
    render(<AgentsPage search="?fix=codex" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(dialog).getByTestId('agents-new-work-toggle'));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ newWorkSeats: ['claude-judge', 'away-seat'] }));
  });

  it('an agent that needs no sign-in still offers its provider sign-in and its documented sign-out (codex r1)', async () => {
    render(<AgentsPage search="?fix=opencode" navigate={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'OpenCode' });
    expect(within(dialog).getByTestId('agents-optional-signin')).toHaveTextContent('opencode auth login');
    expect(within(dialog).getByTestId('agents-signout-run')).toBeInTheDocument();
  });
});
