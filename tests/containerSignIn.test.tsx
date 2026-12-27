import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import type { RosterSeat } from '../src/api/types.js';

/**
 * The container sign-in hooks (crew#1006) against a FAKE DAEMON: `fetch` is stubbed with a small
 * in-test crew that answers the real client's requests (`/roster`, `/seats/:key/container-login`,
 * `/seats/:key/container-logout`), so the URLs, methods and bodies studio sends are the ones under
 * test. The terminal is a stand-in that opens through the same `open` prop the real one calls and can
 * "exit" on demand (xterm needs a real layout). Nothing here signs anyone in.
 */
vi.mock('../src/components/Terminal.js', () => ({
  Terminal: ({ open, onOpenError, onExit, onLinks }: { open?: (c: number, r: number) => Promise<{ id: string }>; onOpenError?: (e: unknown) => void; onExit?: () => void; onLinks?: (urls: readonly string[] | null) => void }) => {
    const [id, setId] = useState<string | null>(null);
    useEffect(() => { open?.(100, 30).then((r) => setId(r.id), (e) => onOpenError?.(e)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // (studio#1362) What the real terminal tells its host after the helper draws: the addresses on screen, oldest first.
    const draw = (urls: string): void => onLinks?.(urls === '' ? [] : urls.split(' '));
    return <div data-testid="terminal-stub" data-id={id ?? ''}><button type="button" data-testid="terminal-stub-exit" onClick={() => onExit?.()}>exit</button>
      <button type="button" data-testid="terminal-stub-stop" onClick={() => onLinks?.(null)}>stop</button>
      <input data-testid="terminal-stub-links" onChange={(e) => draw(e.target.value)} /></div>;
  },
}));
vi.mock('../src/api/diagnostics.js', () => ({
  getDiagnostics: () => Promise.resolve({ acp: { byCli: {} }, seatGovernance: { rosterFile: null, hostBoundary: 'sandbox-exec', seats: [] } }),
  isDiagnosticsUnsupported: () => false,
}));

const { AgentsPage } = await import('../src/components/agents/AgentsPage.js');
const { ContainerSignInProvider, loginFinishLine, offersContainer, waitForOutcome } = await import('../src/components/agents/containerSignIn.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useAuthOps } = await import('../src/components/agents/agentLogin.js');
const { resetAgentsReads } = await import('../src/store/agentsReads.js');
const { holdInert } = await import('../src/components/agents/inertHold.js');
const { clearCachedRoster, setCachedRoster } = await import('../src/store/rosterCache.js');

// ── the fake daemon ──────────────────────────────────────────────────────────
interface Daemon {
  signedIn: Record<string, boolean>;
  container: string[];
  /** Container seats whose sign-in runs the HOST's own CLI (crew `sign_in_on: 'host'`: codex, pi, opencode). */
  hostSignIn: string[];
  googleOAuth?: boolean;
  /** Signed-in seats whose last step on the container floor did not answer (crew#1095 codes live_check_failed). */
  noAnswer: string[];
  /** GETs of the outcome that answer 404 before the ingest "lands". */
  ingestAfter: number;
  outcome: Record<string, { cli: string; ok: boolean; at: string; files?: string[]; expires_at?: number | null; error?: string }>;
  open: string | null;
  loginStatus: number;
  logoutStatus: number;
  /** While set, `GET /roster?refresh=` waits for it (a re-check still in flight). */
  refreshHold: Promise<void> | null;
  calls: { method: string; path: string; body: unknown }[];
}
let d: Daemon;

const seat = (key: string, name: string): RosterSeat => {
  const on = d.signedIn[key] === true;
  return {
    key, display_name: name, binary: key, enabled_for_council: true, auth: on ? 'signed_in' : 'signed_out', signed_in: on,
    login_check: 'status', probed_at: new Date().toISOString(), council_eligible: on,
    login_invocation: `${key} login`, logout_invocation: `${key} logout`,
    // Like crew#1095: a signed-in container seat warns only when its own last step there did not answer;
    // before any step only the broker answered, and that is no warning.
    login_note: on ? 'login unverified — only the credential broker answered (signed in)' : undefined,
    issues: !on ? [{ code: 'signed_out', severity: 'problem', params: {}, message: `${name} is signed out` }]
      : d.noAnswer.includes(key) ? [{ code: 'live_check_failed', severity: 'warning', params: {}, message: `${name}'s credential broker says signed in, but its last step on the container floor did not answer` }]
        : [],
    ...(d.container.includes(key) ? { sign_in: 'container' } : {}),
    ...(d.hostSignIn.includes(key) ? { sign_in_on: 'host' } : {}),
    ...(key === 'agy' && d.googleOAuth === true ? { sign_in_method: 'google_oauth' } : {}),
  } as RosterSeat;
};

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function daemon(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = init?.method ?? 'GET';
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null;
  d.calls.push({ method, path: path + url.search, body });
  if (method === 'GET' && path === '/roster') {
    const refresh = url.searchParams.get('refresh');
    if (refresh !== null && d.refreshHold !== null) await d.refreshHold;
    const roster = [seat('claude', 'Claude Code'), seat('codex', 'Codex')];
    if (d.container.includes('agy')) roster.push(seat('agy', 'Antigravity'));
    if (d.container.includes('pi')) roster.push(seat('pi', 'Pi'));
    return respond(200, { roster, ...(refresh !== null ? { refresh: { key: refresh, outcome: 'probed' } } : {}) });
  }
  if (method === 'GET' && path === '/roster/record') return respond(200, { days: 7, since: 0, until: 0, runsRead: 0, truncated: false, seats: [] });
  // (wicked-core#2202) A pasted browser address for an open host sign-in.
  const cb = /^\/seats\/([^/]+)\/login-callback$/.exec(path);
  if (cb !== null && method === 'POST') return d.open === cb[1] && d.hostSignIn.includes(cb[1]!) ? respond(200, { delivered: true, status: 302 }) : respond(409, { error: `${cb[1]}'s sign-in is not open. Start it again, then paste the address.` });
  const m = /^\/seats\/([^/]+)\/container-(login|logout)$/.exec(path);
  if (m !== null) {
    const [, cli, verb] = m as unknown as [string, string, string];
    if (!d.container.includes(cli)) return respond(404, { error: `container ${verb} unavailable for seat: ${cli}` });
    if (verb === 'login' && method === 'GET') {
      if (d.outcome[cli] === undefined || d.ingestAfter-- > 0) return respond(404, { error: 'no outcome yet' });
      return respond(200, d.outcome[cli]);
    }
    if (verb === 'login') {
      if (d.loginStatus !== 201) return respond(d.loginStatus, { error: 'seat-login failed: no container runtime' });
      if (d.open !== null) return respond(409, { error: `a sign-in is already open for ${cli}` });
      d.open = cli;
      return respond(201, { terminalId: `login-${cli}-1`, cli, action: 'sign_in' });
    }
    if (d.logoutStatus !== 200) return respond(d.logoutStatus, { error: 'seat-login sign-out failed' });
    d.signedIn[cli] = false;
    return respond(200, { cli, action: 'sign_out' });
  }
  return respond(404, { error: `fake daemon: no ${method} ${path}` });
}

/** The login container's terminal exits after the user finished the CLI's sign-in: crew ingests it. */
function finishSignIn(cli: string): void {
  d.open = null;
  d.signedIn[cli] = true;
  d.outcome[cli] = { cli, ok: true, files: ['credentials.json'], expires_at: Date.now() + 3_600_000, at: new Date().toISOString() };
  fireEvent.click(screen.getByTestId('terminal-stub-exit'));
}

const navigate = vi.fn();
const renderTab = (search: string): ReturnType<typeof render> =>
  render(<ContainerSignInProvider><AgentsPage search={search} navigate={navigate} /></ContainerSignInProvider>);

beforeEach(() => {
  d = { signedIn: { claude: false, codex: true }, container: ['claude', 'codex'], hostSignIn: [], noAnswer: [], ingestAfter: 2, outcome: {}, open: null, loginStatus: 201, logoutStatus: 200, refreshHold: null, calls: [] };
  vi.stubGlobal('fetch', vi.fn(daemon));
  useAuthOps.setState({ pending: {}, checking: {} });
  resetAgentsReads();
  clearCachedRoster();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const posts = (): { path: string; body: unknown }[] => d.calls.filter((c) => c.method === 'POST').map(({ path, body }) => ({ path, body }));

describe('container sign-in hooks (crew#1006)', () => {
  // crew-0182: pi stays open after /login, so the window says how to finish (and that closing it keeps the sign-in).
  it('the terminal says how each agent\'s sign-in is finished', () => {
    // The words are the entries pi 1.11.0 and opencode 2.5.1 show; crew cannot take opencode's "Sign in with ChatGPT" (core seat_login).
    expect(loginFinishLine('pi', 'Pi', true)).toBe('Type /login and press Enter. Choose “Sign in with an account”, then OpenAI Codex, Anthropic or GitHub Copilot (type a name to find it), and finish in your browser. Signed in? Quit pi (ctrl+d) or close this window to save it.');
    expect(loginFinishLine('opencode', 'opencode', true)).toBe('Type openai and press Enter, then choose “Codex browser (legacy)”, not “Sign in with ChatGPT”: that one doesn’t work here yet. GitHub Copilot or an API key works too. This closes by itself when opencode is done, and studio checks the sign-in.');
    expect(loginFinishLine('codex', 'Codex', true)).toMatch(/closes by itself when Codex is done.*Closing it early keeps a sign-in that already finished/);
    expect(loginFinishLine('claude', 'Claude Code', false)).toMatch(/When it finishes, this closes and studio checks the sign-in/);
  });

  it('offers its buttons only for the agents crew marks sign_in: container', () => {
    expect(offersContainer({ key: 'claude', sign_in: 'container' } as unknown as RosterSeat)).toBe(true);
    expect(offersContainer({ key: 'claude' } as RosterSeat)).toBe(false);
    expect(offersContainer({ key: 'claude', sign_in: 'host' } as unknown as RosterSeat)).toBe(false);
  });

  it('a seat without a container sign-in keeps the copy-the-command steps', async () => {
    d.container = ['codex'];
    renderTab('?fix=claude');
    const dialog = await screen.findByRole('dialog', { name: 'Claude Code' });
    expect(within(dialog).queryByTestId('agents-signin')).toBeNull();
    expect(within(dialog).getByTestId('agents-command')).toHaveTextContent('claude login');
  });

  it('opens Google AI Studio for Antigravity without waiting for a terminal link', async () => {
    let release = (): void => {};
    const starting = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') await starting;
      return daemon(input, init);
    }));
    d.container.push('agy');
    renderTab('?fix=agy');
    const modal = await screen.findByRole('dialog', { name: 'Antigravity' });
    const browserSignIn = within(modal).getByRole('link', { name: 'Open Google AI Studio' });
    expect(browserSignIn).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    expect(browserSignIn).toHaveAttribute('target', '_blank');
    expect(posts()).toEqual([]);
    fireEvent.click(within(modal).getByRole('button', { name: 'Open Gemini key prompt' }));

    const login = await screen.findByTestId('agents-login');
    const link = within(login).getByTestId('agents-login-link-url');
    expect(link).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAccessibleDescription('Google sign-in for AI Studio');
    expect(within(login).getByRole('button', { name: 'Copy link' })).toBeVisible();
    const status = within(login).getByTestId('agents-login-line');
    expect(login).toHaveAttribute('data-state', 'opening');
    expect(status).toHaveTextContent('Opening Antigravity');
    expect(status).not.toHaveTextContent(/paste/i);
    await act(async () => { release(); });
    expect(within(login).queryByTestId('agents-login-copy')).toBeNull();
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    expect(status).toHaveTextContent('Wait until the terminal says “paste the key here (it is not shown)”.');
    expect(status).toHaveTextContent('Then paste your Gemini API key and press Enter.');
    expect(posts()).toEqual([{ path: '/seats/agy/container-login', body: { cols: 100, rows: 30 } }]);
  });

  it('opens the OAuth terminal for the Antigravity sign-in shown in the modal when another roster answer arrives', async () => {
    d.container.push('agy');
    d.googleOAuth = true;
    renderTab('?fix=agy');
    const modal = await screen.findByRole('dialog', { name: 'Antigravity' });
    const signIn = within(modal).getByRole('button', { name: 'Sign in to Antigravity' });

    act(() => {
      d.googleOAuth = false;
      setCachedRoster([seat('claude', 'Claude Code'), seat('codex', 'Codex'), seat('agy', 'Antigravity')]);
      signIn.click();
    });

    const login = await screen.findByTestId('agents-login');
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    expect(within(login).getByTestId('agents-login-line')).toHaveTextContent('Paste the authorization code into this terminal');
    expect(within(login).queryByRole('link', { name: /aistudio/i })).toBeNull();
  });

  it('Sign in opens the login container’s terminal, and its exit flips the row to signed in', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    expect(within(modal).queryByTestId('agents-command')).toBeNull();
    fireEvent.click(within(modal).getByTestId('agents-signin'));

    // The login terminal opens over the modal, through crew's route, with the terminal's size.
    const login = await screen.findByTestId('agents-login');
    expect(login).toHaveAttribute('data-agent', 'claude');
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    expect(screen.getByTestId('terminal-stub')).toHaveAttribute('data-id', 'login-claude-1');
    expect(posts()).toEqual([{ path: '/seats/claude/container-login', body: { cols: 100, rows: 30 } }]);
    expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signing-in');
    // (studio#1362) The window says how to open the sign-in link and how to copy while the helper holds the mouse.
    expect(within(login).getByTestId('agents-login-copy')).toHaveTextContent(
      /^Click a sign-in link in the terminal to open it in a new tab\. To copy text from the terminal, hold (Shift while you drag over it, then right-click it and choose Copy|Option \(⌥\) while you drag over it, then press ⌘C)\.$/u,
    );

    // The CLI's sign-in finished: the terminal exits, studio waits for crew's ingest, then re-checks.
    finishSignIn('claude');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'container-in'), { timeout: 8000 });
    const gets = d.calls.filter((c) => c.method === 'GET').map((c) => c.path);
    expect(gets.filter((p) => p === '/seats/claude/container-login').length).toBeGreaterThanOrEqual(3); // 404, 404, then the outcome
    expect(gets.lastIndexOf('/roster?refresh=claude')).toBeGreaterThan(gets.lastIndexOf('/seats/claude/container-login'));
    expect(screen.getByTestId('agents-check-result')).toHaveTextContent('Claude Code is signed in.');
    expect(useAuthOps.getState().pending).toEqual({});
    // Signed in now: the footer's Sign out is the container button.
    expect(screen.getByTestId('agents-signout')).toHaveTextContent('Sign Claude Code out');
    // No step has run on it yet, so only the broker answered: no such card (crew#1095), and the row says Signed in.
    expect(screen.queryAllByTestId('agents-issue').map((c) => c.getAttribute('data-code'))).not.toContain('live_check_failed');
    const row = screen.getAllByTestId('agents-row').find((r) => r.getAttribute('data-agent') === 'claude')!;
    expect(row).toHaveTextContent('Signed in');
    expect(row).not.toHaveTextContent('Looks signed in');
  }, 15_000);

  it('a HOST sign-in’s window takes a pasted browser address once its terminal is open; a login container’s does not (wicked-core#2202)', async () => {
    d.signedIn.codex = false;
    d.hostSignIn = ['codex'];
    renderTab('?fix=codex');
    const modal = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    const login = await screen.findByTestId('agents-login');
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    const paste = within(login).getByTestId('agents-login-callback');
    // Below the terminal, where the person looks after the browser step.
    expect(screen.getByTestId('terminal-stub').compareDocumentPosition(paste) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // codex r1: the empty field is in the window's Tab cycle (Send is disabled while it is empty): it is the last stop,
    // so Tab from it wraps to Close and Shift+Tab from Close comes back to it.
    const urlField = within(paste).getByTestId('agents-login-callback-url');
    urlField.focus();
    fireEvent.keyDown(login, { key: 'Tab' });
    expect(document.activeElement).toBe(within(login).getByTestId('agents-login-close'));
    within(login).getByTestId('agents-login-close').focus();
    fireEvent.keyDown(login, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(urlField);
    const ADDRESS = 'http://localhost:1455/auth/callback?code=ac_FAKE&state=st_FAKE';
    fireEvent.change(within(paste).getByTestId('agents-login-callback-url'), { target: { value: ADDRESS } });
    fireEvent.click(within(paste).getByTestId('agents-login-callback-send'));
    await waitFor(() => expect(within(paste).getByTestId('agents-login-callback-note')).toHaveTextContent('Sent to Codex’s sign-in.'));
    expect(posts()).toEqual([
      { path: '/seats/codex/container-login', body: { cols: 100, rows: 30 } },
      { path: '/seats/codex/login-callback', body: { url: ADDRESS } },
    ]);
    finishSignIn('codex');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
  }, 15_000);

  describe('a person crew refuses a terminal (GET /health `terminal.allowed: false`)', () => {
    const WHY = 'A terminal runs programs on the daemon host: only a human admin may open one.';
    afterEach(() => useCapabilities.setState({ terminalRefused: null }));
    /** End the sign-in, so its watch for crew's answer never reads into a later test. */
    const finished = async (key: string): Promise<void> => {
      await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
      finishSignIn(key);
      await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'container-in'), { timeout: 8000 });
    };

    it('Pi’s own sign-in, which can run shell commands, is disabled with the reason and never sent', async () => {
      useCapabilities.setState({ terminalRefused: WHY });
      d.container.push('pi');
      d.hostSignIn = ['pi', 'codex'];
      renderTab('?fix=pi');
      const modal = await screen.findByRole('dialog', { name: 'Pi' });
      const button = within(modal).getByTestId('agents-signin');
      expect(button).toBeDisabled();
      expect(within(modal).getByTestId('agents-signin-refused')).toHaveTextContent(WHY);
      expect(button).toHaveAccessibleDescription(new RegExp(WHY.slice(0, 40)));
      fireEvent.click(button);
      expect(posts()).toEqual([]);
    });

    it.each([['codex', 'Codex', ['codex']], ['claude', 'Claude Code', []]])('%s signs in as before', async (key, name, host) => {
      useCapabilities.setState({ terminalRefused: WHY });
      d.signedIn[key] = false;
      d.hostSignIn = host;
      renderTab(`?fix=${key}`);
      const modal = await screen.findByRole('dialog', { name });
      expect(within(modal).queryByTestId('agents-signin-refused')).toBeNull();
      fireEvent.click(within(modal).getByTestId('agents-signin'));
      await waitFor(() => expect(posts()[0]?.path).toBe(`/seats/${key}/container-login`));
      await finished(key);
    }, 15_000);

    it('with no refusal (an older crew) Pi signs in as before', async () => {
      d.container.push('pi');
      d.hostSignIn = ['pi'];
      renderTab('?fix=pi');
      const modal = await screen.findByRole('dialog', { name: 'Pi' });
      fireEvent.click(within(modal).getByTestId('agents-signin'));
      await waitFor(() => expect(posts()[0]?.path).toBe('/seats/pi/container-login'));
      await finished('pi');
    }, 15_000);
  });

  it('a login container’s sign-in window has no address field (claude signs in by a pasted code, wicked-core#2202)', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    const login = await screen.findByTestId('agents-login');
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    expect(within(login).queryByTestId('agents-login-callback')).toBeNull();
    finishSignIn('claude');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
  }, 15_000);

  it('the helper’s sign-in link shows above its terminal as a real link with a Copy button (studio#1362)', async () => {
    const LINK = 'https://claude.ai/oauth/authorize?code=true&client_id=00000000-0000-4000-8000-000000000000&state=abc';
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    const login = await screen.findByTestId('agents-login');
    await waitFor(() => expect(login).toHaveAttribute('data-state', 'open'));
    // Nothing printed yet: no box.
    expect(within(login).queryByTestId('agents-login-link')).toBeNull();
    fireEvent.change(screen.getByTestId('terminal-stub-links'), { target: { value: `https://example.com/earlier ${LINK}` } });
    // The words point at it now, not at the terminal the helper holds.
    expect(within(login).getByTestId('agents-login-copy')).toHaveTextContent(/^Open the sign-in link below, or press Copy link and paste it into your browser\. To copy text from the terminal/u);
    // The newest sign-in address the helper printed, as a link that opens in a new tab with no opener.
    const a = within(login).getByTestId('agents-login-link-url');
    expect(a).toHaveAttribute('href', LINK);
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(login).getByTestId('agents-login-link-copy')).toHaveTextContent('Copy link');
    // It sits above the terminal.
    expect(within(login).getByTestId('agents-login-link').compareDocumentPosition(screen.getByTestId('terminal-stub')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The helper's screen moves on (the link scrolled away or was cleared): the link stays for the person.
    fireEvent.change(screen.getByTestId('terminal-stub-links'), { target: { value: '' } });
    expect(within(login).getByTestId('agents-login-link-url')).toHaveAttribute('href', LINK);
    // Stopped to start again or to choose another way: that link is gone until the helper prints one.
    fireEvent.click(screen.getByTestId('terminal-stub-stop'));
    expect(within(login).queryByTestId('agents-login-link')).toBeNull();
    fireEvent.change(screen.getByTestId('terminal-stub-links'), { target: { value: 'https://github.com/login/device' } });
    expect(within(login).getByTestId('agents-login-link-url')).toHaveAttribute('href', 'https://github.com/login/device');
    finishSignIn('claude');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
  }, 15_000);

  it('while crew checks the sign-in (the window closed, no outcome yet) the modal says so with a spinner, until the answer', async () => {
    d.ingestAfter = 3;
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
    expect(within(modal).queryByTestId('agents-check-spinner')).toBeNull();
    // The login script saved the token and exited: the window closes, and crew's ingest has not answered yet.
    finishSignIn('claude');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    const waiting = within(modal).getByTestId('agents-check-result');
    expect(waiting).toHaveAttribute('data-state', 'signin-checking');
    expect(waiting).toHaveTextContent('Checking the sign-in with Claude Code…');
    expect(waiting).toHaveTextContent('This can take up to a minute. There is nothing more to type.');
    expect(within(waiting).getByTestId('agents-check-spinner')).toBeInTheDocument();
    expect(within(modal).getByTestId('agents-signin')).toBeDisabled();
    // It holds through the 404s...
    let release = (): void => {};
    d.refreshHold = new Promise<void>((r) => { release = r; });
    await waitFor(() => expect(d.calls.filter((c) => c.path === '/seats/claude/container-login' && c.method === 'GET').length).toBeGreaterThanOrEqual(2));
    expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-checking');
    // ...and through the re-check after crew's outcome (never the generic "Checking… 20 seconds" line in between)...
    await waitFor(() => expect(d.calls.some((c) => c.path === '/roster?refresh=claude')).toBe(true), { timeout: 8000 });
    expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-checking');
    expect(within(modal).getByTestId('agents-check-spinner')).toBeInTheDocument();
    // ...until it answers: then the existing success, the spinner is gone and the agent is free.
    release();
    await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'container-in'), { timeout: 8000 });
    expect(useAuthOps.getState().pending).toEqual({});
    expect(useAuthOps.getState().checking).toEqual({});
    expect(screen.queryByTestId('agents-check-spinner')).toBeNull();
  }, 15_000);

  it('a modal reopened while the sign-in is checked shows the waiting state too (codex PR r1)', async () => {
    d.ingestAfter = 3;
    const view = renderTab('?fix=claude');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Claude Code' })).getByTestId('agents-signin'));
    await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
    // Back, then Forward under the open login window: a new agent modal, not the one that started the sign-in.
    view.rerender(<ContainerSignInProvider><AgentsPage search="" navigate={navigate} /></ContainerSignInProvider>);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Claude Code' })).toBeNull());
    view.rerender(<ContainerSignInProvider><AgentsPage search="?fix=claude" navigate={navigate} /></ContainerSignInProvider>);
    const again = await screen.findByTestId('agents-modal');
    finishSignIn('claude');
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    await waitFor(() => expect(within(again).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-checking'));
    expect(within(again).getByTestId('agents-check-spinner')).toBeInTheDocument();
    // The check lands: the shared state ends, so the reopened modal no longer says it is checking.
    await waitFor(() => expect(useAuthOps.getState().pending).toEqual({}), { timeout: 10_000 });
    expect(useAuthOps.getState().checking).toEqual({});
    await waitFor(() => expect(within(again).queryByTestId('agents-check-spinner')).toBeNull());
  }, 15_000);

  it('a refused check ends the waiting state with crew’s reason', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
    d.open = null;
    d.outcome['claude'] = { cli: 'claude', ok: false, error: 'claude: the paste does not contain an sk-ant-oat… token', at: new Date().toISOString() };
    fireEvent.click(screen.getByTestId('terminal-stub-exit'));
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-checking'));
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-refused'), { timeout: 8000 });
    expect(within(modal).queryByTestId('agents-check-spinner')).toBeNull();
    expect(within(modal).getByTestId('agents-check-result')).toHaveTextContent('does not contain an sk-ant-oat');
  }, 15_000);

  it('a sign-in crew’s ingest refused shows crew’s reason, never a success (the setup-token paste that never landed)', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
    // The login script exited without saving the token: the terminal closes, and crew records the ingest's error.
    d.open = null;
    const reason = 'wicked-core seat-login: claude: signed out; missing the `claude setup-token` token (it was never pasted back); sign claude in again and paste the token it prints';
    d.outcome['claude'] = { cli: 'claude', ok: false, error: reason, at: new Date().toISOString() };
    fireEvent.click(screen.getByTestId('terminal-stub-exit'));
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    const result = await waitFor(() => {
      const r = within(modal).getByTestId('agents-check-result');
      expect(r).toHaveAttribute('data-state', 'signin-refused');
      return r;
    }, { timeout: 8000 });
    expect(result).toHaveTextContent('The Claude Code sign-in didn’t finish.');
    expect(result).toHaveTextContent('it was never pasted back');
    expect(result).not.toHaveTextContent('Claude Code is signed in.');
    // No re-check dressed it up, the agent is free to sign in again, and the row still says signed out.
    expect(d.calls.some((c) => c.path === '/roster?refresh=claude')).toBe(false);
    expect(useAuthOps.getState().pending).toEqual({});
    expect(within(modal).getByTestId('agents-signin')).not.toBeDisabled();
    const row = screen.getAllByTestId('agents-row').find((r) => r.getAttribute('data-agent') === 'claude')!;
    expect(row).not.toHaveTextContent('Signed in');
  }, 15_000);

  it('a container that cannot be opened says so and frees the agent', async () => {
    d.loginStatus = 502;
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-failed'));
    expect(screen.queryByTestId('agents-login')).toBeNull();
    expect(useAuthOps.getState().pending).toEqual({});
    expect(within(modal).getByTestId('agents-signin')).not.toBeDisabled();
  });

  it('closing the login window before the container opened holds the agent until its POST answers (codex r4)', async () => {
    const release: ((r: Response) => void)[] = [];
    let held = 0;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      // The first two sign-ins' POSTs hang (the engine building the seat image); later ones are the daemon's.
      if (init?.method === 'POST' && held++ < 2) { d.calls.push({ method: 'POST', path: String(input), body: null }); return new Promise<Response>((r) => { release.push(r); }); }
      return daemon(input, init);
    }));
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    const login = await screen.findByTestId('agents-login');
    expect(login).toHaveAttribute('data-state', 'opening');
    expect(screen.getByTestId('agents-login-line')).toHaveTextContent('The first sign-in can take a few minutes');
    fireEvent.click(screen.getByTestId('agents-login-close'));
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    // The window is gone, but the agent stays held: a retry now would meet crew's 409.
    expect(within(modal).getByTestId('agents-signin')).toBeDisabled();
    await act(async () => { release[0]!(respond(502, { error: 'no container runtime' })); await new Promise((r) => setTimeout(r, 20)); });
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'still'));
    expect(d.calls.some((c) => c.method === 'GET' && c.path === '/seats/claude/container-login')).toBe(false);

    // Again, and this time crew DID open it: studio waits for the closed terminal's ingest before handing back.
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await screen.findByTestId('agents-login');
    fireEvent.click(screen.getByTestId('agents-login-close'));
    d.outcome['claude'] = { cli: 'claude', ok: false, error: 'no credential', at: new Date().toISOString() };
    await act(async () => { release[1]!(respond(201, { terminalId: 'login-claude-9', cli: 'claude', action: 'sign_in' })); await new Promise((r) => setTimeout(r, 20)); });
    // crew's ingest refused it: its reason is the result, not a re-check (the window was closed before signing in).
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signin-refused'), { timeout: 8000 });
    expect(within(modal).getByTestId('agents-check-result')).toHaveTextContent('no credential');
    expect(d.calls.some((c) => c.method === 'GET' && c.path === '/seats/claude/container-login')).toBe(true);
    // The late open never reopens a window.
    expect(screen.queryByTestId('agents-login')).toBeNull();
  }, 15_000);

  it('an unknown container sign-in keeps a Sign in button (codex r4)', async () => {
    d.container = ['claude', 'codex'];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await daemon(input, init);
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname !== '/api/v1/roster') return res;
      const body = await res.json() as { roster: Record<string, unknown>[] };
      body.roster = body.roster.map((x) => (x['key'] === 'claude' ? { ...x, auth: 'unknown', signed_in: null, issues: [] } : x));
      return respond(200, body);
    }));
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    const card = within(modal).getAllByTestId('agents-issue').find((c) => c.getAttribute('data-code') === 'auth_unknown')!;
    expect(card).toHaveTextContent('If it stays unknown, sign in again here.');
    expect(within(card).getByTestId('agents-signin')).toHaveTextContent('Sign in to Claude Code');
    expect(within(card).queryByTestId('agents-command')).toBeNull();
  });

  it('the login window is the one modal: the agent’s modal beneath is inert, and focus returns to it on close', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    const button = within(modal).getByTestId('agents-signin');
    button.focus();
    fireEvent.click(button);
    const login = await screen.findByTestId('agents-login');
    expect(modal.closest('.wk-agents-scrim')).toHaveAttribute('inert');
    expect(document.activeElement).toBe(login);
    fireEvent.click(screen.getByTestId('agents-login-close'));
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    expect(modal.closest('.wk-agents-scrim')).not.toHaveAttribute('inert');
    // Its trigger is disabled while the sign-in settles, so the agent's dialog holds focus (codex r2).
    expect(document.activeElement).toBe(modal);
    // Let this sign-in settle here, so nothing of it runs into the next test (codex r6).
    d.outcome['claude'] = { cli: 'claude', ok: false, error: 'closed early', at: new Date().toISOString() };
    await waitFor(() => expect(useAuthOps.getState().pending).toEqual({}), { timeout: 8000 });
  }, 12_000);

  it('Escape closes the login window first, and an agent modal mounted beneath it meanwhile stays inert (codex r6)', async () => {
    const view = renderTab('?fix=claude');
    const first = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(first).getByTestId('agents-signin'));
    const login = await screen.findByTestId('agents-login');
    expect(first.closest('.wk-agents-scrim')).toHaveAttribute('inert');
    // Back, then Forward: the agent modal unmounts and mounts again under the open login window.
    view.rerender(<ContainerSignInProvider><AgentsPage search="" navigate={navigate} /></ContainerSignInProvider>);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Claude Code' })).toBeNull());
    view.rerender(<ContainerSignInProvider><AgentsPage search="?fix=claude" navigate={navigate} /></ContainerSignInProvider>);
    const again = await screen.findByTestId('agents-modal');
    await waitFor(() => expect(again.closest('.wk-agents-scrim')).toHaveAttribute('inert'));
    expect(again.contains(document.activeElement)).toBe(false);
    fireEvent.keyDown(login, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull());
    // The agent modal stays (Escape closed one layer), and is no longer inert.
    expect(screen.getByTestId('agents-modal')).toBeInTheDocument();
    expect(screen.getByTestId('agents-modal').closest('.wk-agents-scrim')).not.toHaveAttribute('inert');
    d.outcome['claude'] = { cli: 'claude', ok: false, error: 'closed early', at: new Date().toISOString() };
    await waitFor(() => expect(useAuthOps.getState().pending).toEqual({}), { timeout: 8000 });
  }, 12_000);

  it('an outcome crew recorded without the terminal ever closing still ends the sign-in (codex r2)', async () => {
    d.ingestAfter = 0;
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    fireEvent.click(within(modal).getByTestId('agents-signin'));
    await waitFor(() => expect(screen.getByTestId('agents-login')).toHaveAttribute('data-state', 'open'));
    // The PTY exited before its socket registered: crew ingested, the socket never closes.
    d.signedIn['claude'] = true;
    d.outcome['claude'] = { cli: 'claude', ok: true, files: ['credentials.json'], expires_at: null, at: new Date().toISOString() };
    await waitFor(() => expect(screen.queryByTestId('agents-login')).toBeNull(), { timeout: 5000 });
    await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'container-in'), { timeout: 5000 });
  }, 10_000);

  it('the app root stays inert until the last modal over it lets go (codex r5: Back unmounts the agent modal first)', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const agentModal = holdInert(root);
    const loginWindow = holdInert(root);
    agentModal();
    agentModal(); // a second release of the same hold changes nothing
    expect(root).toHaveAttribute('inert');
    loginWindow();
    expect(root).not.toHaveAttribute('inert');
    // Inert for someone else's reason: left alone.
    root.setAttribute('inert', '');
    holdInert(root)();
    expect(root).toHaveAttribute('inert');
    root.remove();
  });

  it('a container seat’s signed-out card says to sign in here, never to run a command', async () => {
    renderTab('?fix=claude');
    const modal = await screen.findByRole('dialog', { name: 'Claude Code' });
    const card = within(modal).getAllByTestId('agents-issue').find((c) => c.getAttribute('data-code') === 'signed_out')!;
    expect(card).toHaveTextContent('Sign in here.');
    expect(card).not.toHaveTextContent('Run this');
    expect(card).not.toHaveTextContent('terminal');
    expect(card).toHaveTextContent('reads Claude Code’s sign-in from studio’s service');
  });

  it('a container seat whose last step did not answer shows crew’s live-check warning, with crew’s line (crew#1095)', async () => {
    d.noAnswer = ['codex'];
    renderTab('?fix=codex');
    const modal = await screen.findByRole('dialog', { name: 'Codex' });
    const card = within(modal).getAllByTestId('agents-issue').find((c) => c.getAttribute('data-code') === 'live_check_failed')!;
    expect(card).toHaveAttribute('data-severity', 'warning');
    expect(card).toHaveTextContent('Its sign-in didn’t answer a request');
    expect(card).toHaveTextContent('Codex reads as signed in, but the last request studio’s service sent it got no answer');
    expect(within(card).getByTestId('agents-tech')).toHaveTextContent('Codex\'s credential broker says signed in, but its last step on the container floor did not answer');
    expect(within(card).getByTestId('agents-signin')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('Run this');
    const row = screen.getAllByTestId('agents-row').find((r) => r.getAttribute('data-agent') === 'codex')!;
    expect(row).toHaveTextContent('Signed in');
  });

  it('Sign out calls the container sign-out and the re-check reads it signed out', async () => {
    renderTab('?fix=codex');
    const modal = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(modal).getByTestId('agents-signout'));
    await waitFor(() => expect(screen.getByTestId('agents-check-result')).toHaveAttribute('data-state', 'out-done'));
    expect(posts()).toEqual([{ path: '/seats/codex/container-logout', body: null }]);
    expect(d.calls.some((c) => c.path === '/roster?refresh=codex')).toBe(true);
  });

  it('a refused sign-out says so', async () => {
    d.logoutStatus = 502;
    renderTab('?fix=codex');
    const modal = await screen.findByRole('dialog', { name: 'Codex' });
    fireEvent.click(within(modal).getByTestId('agents-signout'));
    await waitFor(() => expect(within(modal).getByTestId('agents-check-result')).toHaveAttribute('data-state', 'signout-failed'));
  });

  it('waits for crew’s ingest only so long (a lost outcome still hands back)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pending = waitForOutcome('claude', 3_000, 1_000);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); });
    await expect(pending).resolves.toBeNull();
    // A read that stalls is aborted at the deadline (codex r1), so the agent's lock is never held past it.
    const aborted: boolean[] = [];
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => { aborted.push(true); reject(new DOMException('aborted', 'AbortError')); });
    })));
    const stalled = waitForOutcome('claude', 2_000, 500);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    await expect(stalled).resolves.toBeNull();
    expect(aborted).toEqual([true]);
    vi.stubGlobal('fetch', vi.fn(daemon));
    d.outcome['claude'] = { cli: 'claude', ok: false, error: 'no credential', at: new Date().toISOString() };
    d.ingestAfter = 0;
    await expect(waitForOutcome('claude', 3_000, 1_000)).resolves.toMatchObject({ ok: false });
  });
});
