/**
 * Team mode (the daemon runs with auth=required): the browser holds the person's bearer token and sends it on every
 * request to the daemon. The token lives in this module's memory only, for the life of the tab: it is never written to
 * localStorage, sessionStorage, a cookie, a URL or a log, and nothing here ever prints it. A reload asks again (the
 * browser's password manager can fill the field).
 *
 * `installAuthFetch` wraps `fetch` once so every call site (the API client and the few raw fetches) carries it without
 * each knowing; a 401 that asks for a Bearer token opens the sign-in screen. A daemon with no auth never answers 401
 * with `WWW-Authenticate: Bearer`, so none of this runs against it.
 */
import { create } from 'zustand';

let token: string | null = null;
/** Bumps whenever the token changes (set, cleared, refused): a response to a request sent under an older one is stale and
 *  never moves the sign-in state. */
let generation = 0;
/** Stores that cached a startup read made before sign-in (a 401 stored as "no capabilities") register a reset here;
 *  every accepted sign-in runs them before the app remounts. */
const resets: Array<() => void> = [];
export function onSignedIn(reset: () => void): void { resets.push(reset); }
export function signedIn(): void {
  for (const r of resets) { try { r(); } catch { /* one store's reset never blocks sign-in */ } }
  useAuthGate.setState((s) => ({ needsToken: false, expired: false, epoch: s.epoch + 1 }));
}

/** What the sign-in screen shows. `epoch` bumps when a token is accepted, so the app below remounts and reads again. */
export interface AuthGateState {
  needsToken: boolean;
  /** Set when a token that was in use was refused (expired or revoked). */
  expired: boolean;
  epoch: number;
}
export const useAuthGate = create<AuthGateState>(() => ({ needsToken: false, expired: false, epoch: 0 }));

export const hasAuthToken = (): boolean => token !== null;
export function setAuthToken(next: string): void { token = next.trim() === '' ? null : next.trim(); generation++; }
export function clearAuthToken(): void { token = null; generation++; }
/** Forget the token (a log-out): the next call to the daemon asks again. */
/** Leave the page: all module state (stores, caches, sockets, terminals) goes with it, so the next person on this browser
 *  sees nothing of the last one's data. A test seam replaces it. */
const defaultReload = (): void => {
  // A reload keeps this tab's sessionStorage (the Ask box's saved thread, chat choices), so it is emptied first: the next
  // person on this tab starts from nothing of the earlier one's.
  try { window.sessionStorage.clear(); } catch { /* storage denied: nothing was kept */ }
  window.location.reload();
};
let reloadPage: () => void = defaultReload;
export function setReloadForTests(fn: () => void): void { reloadPage = fn; }
/** Forget the token and reload: the page starts clean and the first call asks for a token again. */
export function signOut(): void { token = null; generation++; reloadPage(); }

/** The subprotocols a WebSocket upgrade offers to carry the token as a header, in no URL (crew `subprotocolToken`);
 *  `undefined` when there is no token. */
export function wsProtocols(): string[] | undefined {
  if (token === null) return undefined;
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(token))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return ['wicked.bearer', `wicked.token.${b64}`];
}

/** The one origin the token may go to: the configured daemon host in split-host dev, else this page's own origin. */
const daemonOrigin = (): string => {
  const host = (import.meta as { env?: Record<string, unknown> }).env?.['VITE_API_HOST'];
  return typeof host === 'string' && host.length > 0 ? `http://${host}` : window.location.origin;
};
/** `input` as the absolute URL fetch will really use (the document's base, not the page address), or null. */
const absolute = (url: string): URL | null => {
  try { return new URL(url, document.baseURI); } catch { return null; }
};
const isDaemonApi = (u: URL): boolean => u.origin === daemonOrigin() && /^\/api\/v1(\/|$)/.test(u.pathname);

let installed = false;
/** Wrap `fetch` once. Only requests to the daemon's `/api/v1` get the token. */
export function installAuthFetch(target: { fetch: typeof fetch } = window): void {
  if (installed) return;
  installed = true;
  const original = target.fetch.bind(target);
  target.fetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = absolute(raw);
    if (u === null || !isDaemonApi(u)) return original(input, init);
    const target2: RequestInfo | URL = typeof input === 'string' || input instanceof URL ? u.href : input;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    // A caller that brings its own Authorization keeps it, and a 401 to it says nothing about the held token.
    const own = headers.has('Authorization');
    const sent = own ? null : token;
    const gen = generation;
    if (sent !== null) headers.set('Authorization', `Bearer ${sent}`);
    // An authenticated call never follows a redirect off the API (the header would ride along).
    const res = await original(target2, { ...init, headers, ...(sent !== null && init?.redirect === undefined ? { redirect: 'error' as const } : {}) });
    if (res.status === 401 && !own && gen === generation && /^bearer/i.test(res.headers.get('WWW-Authenticate') ?? '')) {
      // A token in use was refused: it is gone; the person signs in again.
      if (sent !== null) { token = null; generation++; }
      // A live session that ends (the token was refused while the app was running) reloads the page, so nothing the earlier
      // session cached stays for the next sign-in; a wrong try typed into the sign-in screen (the gate is up) does not.
      if (sent !== null && !useAuthGate.getState().needsToken) { reloadPage(); return res; }
      useAuthGate.setState({ needsToken: true, expired: sent !== null });
    }
    return res;
  };
}

/** Test seam: forget the install and the token. */
export function resetAuthForTests(): void { installed = false; token = null; generation = 0; resets.length = 0; reloadPage = defaultReload; useAuthGate.setState({ needsToken: false, expired: false, epoch: 0 }); }
