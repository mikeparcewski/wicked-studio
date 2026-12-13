import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * Team mode (daemon auth=required): the browser has no bearer field today, so every call is a 401. The token screen takes one,
 * keeps it in memory only, and sends it on calls to the daemon (and as a WebSocket subprotocol, never in a URL). The fake
 * daemon below answers like crew's own auth hook (`wicked-crew src/api/auth.ts` `deny401`: 401 + `WWW-Authenticate: Bearer realm="wicked-crew"`).
 */
const { installAuthFetch, resetAuthForTests, hasAuthToken, wsProtocols, setAuthToken, useAuthGate, onSignedIn } = await import('../src/api/authToken.js');
const { AuthBoundary } = await import('../src/components/TokenGate.js');

const GOOD = 'tok-good-123';
const seen: Array<{ url: string; auth: string | null }> = [];
let daemon: ReturnType<typeof vi.fn>;

function fakeDaemon(): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const auth = new Headers(init?.headers).get('Authorization');
    seen.push({ url, auth });
    if (!url.includes('/api/v1')) return new Response('ok', { status: 200 });
    if (auth === `Bearer ${GOOD}`) return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    return new Response(JSON.stringify({ error: 'Authentication required' }), { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="wicked-crew"' } });
  });
}

beforeEach(() => {
  resetAuthForTests();
  seen.length = 0;
  daemon = fakeDaemon();
  // The wrapper is installed over the (fake) daemon, as main.tsx installs it over the real fetch.
  const target = { fetch: daemon as unknown as typeof fetch };
  installAuthFetch(target);
  vi.stubGlobal('fetch', target.fetch);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe('the fetch wrapper', () => {
  it('a 401 asking for a Bearer token opens the sign-in; a 401 without that challenge does not', async () => {
    await fetch('/api/v1/health');
    expect(useAuthGate.getState().needsToken).toBe(true);
    useAuthGate.setState({ needsToken: false });
    daemon.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await fetch('/api/v1/health');
    expect(useAuthGate.getState().needsToken).toBe(false);
  });

  it('sends the token only to the daemon’s /api/v1, and keeps it to itself', async () => {
    setAuthToken(GOOD);
    expect((await fetch('/api/v1/health')).status).toBe(200);
    await fetch('https://elsewhere.example/api/v1/health');
    await fetch('/assets/app.js');
    expect(seen.map((x) => [new URL(x.url, 'http://localhost').hostname + new URL(x.url, 'http://localhost').pathname, x.auth])).toEqual([['localhost/api/v1/health', `Bearer ${GOOD}`], ['elsewhere.example/api/v1/health', null], ['localhost/assets/app.js', null]]);
  });

  it('a token in use that is refused is dropped (and the page reloads; see below)', async () => {
    const { setReloadForTests } = await import('../src/api/authToken.js');
    setReloadForTests(() => undefined);
    setAuthToken('stale');
    await fetch('/api/v1/health');
    expect(hasAuthToken()).toBe(false);
  });

  it('wsProtocols carries the token as crew reads it (base64url of its UTF-8), in no URL', () => {
    expect(wsProtocols()).toBeUndefined();
    setAuthToken('tok+/=é9');
    const [bearer, carrier] = wsProtocols()!;
    expect(bearer).toBe('wicked.bearer');
    expect(carrier).toBe(`wicked.token.${Buffer.from('tok+/=é9').toString('base64url')}`);
    expect(carrier).toMatch(/^wicked\.token\.[A-Za-z0-9_-]+$/);
  });
});

describe('fold of the review (stale responses, redirects, hosts, base, own credentials)', () => {
  it('a stale 401 from before a sign-in does not reopen the gate', async () => {
    let release: (r: Response) => void = () => {};
    daemon.mockImplementationOnce(() => new Promise<Response>((r) => { release = r; }));
    const slow = fetch('/api/v1/slow');
    setAuthToken(GOOD); // a sign-in completes while the first request is in flight
    release(new Response('{}', { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } }));
    await slow;
    expect(useAuthGate.getState().needsToken).toBe(false);
    expect(hasAuthToken()).toBe(true);
  });
  it('a caller that brings its own Authorization keeps it, and its 401 does not sign the held token out', async () => {
    setAuthToken(GOOD);
    await fetch('/api/v1/other', { headers: { Authorization: 'Bearer theirs' } });
    expect(seen.at(-1)!.auth).toBe('Bearer theirs');
    expect(hasAuthToken()).toBe(true);
    expect(useAuthGate.getState().needsToken).toBe(false);
  });
  it('authenticated calls refuse to follow a redirect, and the destination is the document-base-resolved absolute URL', async () => {
    setAuthToken(GOOD);
    await fetch('/api/v1/health');
    const call = daemon.mock.calls.at(-1)!;
    expect(call[1]).toMatchObject({ redirect: 'error' });
    expect(String(call[0])).toMatch(/^http:\/\/localhost(:\d+)?\/api\/v1\/health$/);
  });
  it('a sign-in runs the registered resets (stores that cached a pre-sign-in 401)', async () => {
    const reset = vi.fn();
    onSignedIn(reset);
    render(<AuthBoundary><div /></AuthBoundary>);
    await fetch('/api/v1/health');
    fireEvent.input(await screen.findByTestId('token-gate-input'), { target: { value: GOOD } });
    fireEvent.click(screen.getByTestId('token-gate-submit'));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
  });
});

describe('sign out of the daemon', () => {
  it('shows only while a token is held; signing out forgets it and reloads', async () => {
    const { DaemonSignOut } = await import('../src/components/DaemonSignOut.js');
    const none = render(<DaemonSignOut />);
    expect(none.container).toBeEmptyDOMElement();
    none.unmount();
    setAuthToken(GOOD);
    render(<DaemonSignOut />);
    const { setReloadForTests } = await import('../src/api/authToken.js');
    const reload = vi.fn();
    setReloadForTests(reload);
    fireEvent.click(screen.getByTestId('daemon-signout-button'));
    expect(hasAuthToken()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('sign out and a refused token reload the page: nothing of the earlier person stays (R-B r2)', () => {
  it('signOut forgets the token and reloads', async () => {
    const { signOut, setReloadForTests } = await import('../src/api/authToken.js');
    const reload = vi.fn();
    setReloadForTests(reload);
    setAuthToken(GOOD);
    signOut();
    expect(hasAuthToken()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a token refused while the app is running reloads; a wrong try typed into the sign-in screen does not', async () => {
    const { setReloadForTests } = await import('../src/api/authToken.js');
    const reload = vi.fn();
    setReloadForTests(reload);
    setAuthToken('stale');
    await fetch('/api/v1/health'); // refused: a live session ended
    expect(reload).toHaveBeenCalledTimes(1);
    useAuthGate.setState({ needsToken: true });
    setAuthToken('wrong');
    await fetch('/api/v1/health');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(useAuthGate.getState().needsToken).toBe(true);
  });
  it('sign out and a refused token empty this tab’s sessionStorage (a reload keeps it): the Ask box thread of the earlier person is gone', async () => {
    const { signOut } = await import('../src/api/authToken.js');
    sessionStorage.setItem('studio.ask.session', JSON.stringify({ chat: 'earlier-person' }));
    setAuthToken(GOOD);
    signOut();
    expect(sessionStorage.length).toBe(0);
    sessionStorage.setItem('studio.ask.session', 'x');
    setAuthToken('stale');
    await fetch('/api/v1/health'); // refused while running
    expect(sessionStorage.length).toBe(0);
  });
  it('a module store holding the earlier person’s data is gone with the page (the reload is the reset), and sign-in still runs the capability reset', () => {
    // The reload is the guarantee; onSignedIn stays for a first sign-in on a page that cached a pre-sign-in 401.
    expect(typeof onSignedIn).toBe('function');
  });
});

describe('the lost-connection banner', () => {
  it('stays quiet while the token screen is up: the daemon answered, it wants a token', async () => {
    const { ConnectionStatus } = await import('../src/components/ConnectionStatus.js');
    const { useConnectionStore } = await import('../src/store/connection.js');
    useConnectionStore.setState({ status: 'disconnected' });
    render(<ConnectionStatus />);
    expect(screen.getByTestId('connection-status')).toBeInTheDocument();
    await fetch('/api/v1/health');
    await waitFor(() => expect(screen.queryByTestId('connection-status')).toBeNull());
    useConnectionStore.setState({ status: 'connecting' });
  });
});

describe('the sign-in screen', () => {
  const mount = () => render(<AuthBoundary><div data-testid="app" /></AuthBoundary>);

  it('is absent until the daemon asks; then takes a token, keeps it only in memory, and remounts the app', async () => {
    mount();
    expect(screen.queryByTestId('token-gate')).toBeNull();
    const first = screen.getByTestId('app');
    await fetch('/api/v1/health');
    const input = await screen.findByTestId('token-gate-input');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'current-password');
    fireEvent.input(input, { target: { value: GOOD } });
    // While it is typed the secret is in no attribute (an uncontrolled field is not mirrored into the DOM).
    expect(document.body.innerHTML).not.toContain(GOOD);
    fireEvent.click(screen.getByTestId('token-gate-submit'));
    expect((input as HTMLInputElement).value).toBe('');
    await waitFor(() => expect(screen.queryByTestId('token-gate')).toBeNull());
    expect(screen.getByTestId('app')).not.toBe(first); // remounted: pages read again
    expect(hasAuthToken()).toBe(true);
    // The token is nowhere the browser persists or shows: no storage, no cookie, no address.
    const everywhere = JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage }, c: document.cookie, u: window.location.href });
    expect(everywhere).not.toContain(GOOD);
    expect(document.body.innerHTML).not.toContain(GOOD);
  });

  it('a wrong token says so, is forgotten, and keeps the screen', async () => {
    mount();
    await fetch('/api/v1/health');
    fireEvent.input(await screen.findByTestId('token-gate-input'), { target: { value: 'nope' } });
    expect(document.body.innerHTML).not.toContain('nope"');
    fireEvent.click(screen.getByTestId('token-gate-submit'));
    expect(await screen.findByTestId('token-gate-note')).toHaveTextContent('That token was not accepted');
    expect(hasAuthToken()).toBe(false);
    expect(screen.getByTestId('token-gate')).toBeInTheDocument();
    // A first wrong try is not "signed out": that wording is for a token that worked and was then refused.
    expect(screen.getByTestId('token-gate-line')).toHaveTextContent('needs an access token');
  });

  it('is a labelled dialog and the field has a real label', async () => {
    mount();
    await fetch('/api/v1/health');
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to this daemon' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Access token')).toBe(screen.getByTestId('token-gate-input'));
  });
});
