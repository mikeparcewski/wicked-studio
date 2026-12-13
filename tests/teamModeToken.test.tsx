import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * Team mode (daemon auth=required): the browser has no bearer field today, so every call is a 401. The token screen takes one,
 * keeps it in memory only, and sends it on calls to the daemon (and as a WebSocket subprotocol, never in a URL). The fake
 * daemon below answers like crew's own auth hook (`wicked-crew src/api/auth.ts` `deny401`: 401 + `WWW-Authenticate: Bearer realm="wicked-crew"`).
 */
const { installAuthFetch, resetAuthForTests, hasAuthToken, wsProtocols, setAuthToken, useAuthGate } = await import('../src/api/authToken.js');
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
    expect(seen.map((s) => [s.url, s.auth])).toEqual([['/api/v1/health', `Bearer ${GOOD}`], ['https://elsewhere.example/api/v1/health', null], ['/assets/app.js', null]]);
  });

  it('a token in use that is refused is dropped and the person is told it expired', async () => {
    setAuthToken('stale');
    await fetch('/api/v1/health');
    expect(hasAuthToken()).toBe(false);
    expect(useAuthGate.getState()).toMatchObject({ needsToken: true, expired: true });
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
    fireEvent.change(input, { target: { value: GOOD } });
    fireEvent.click(screen.getByTestId('token-gate-submit'));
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
    fireEvent.change(await screen.findByTestId('token-gate-input'), { target: { value: 'nope' } });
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
