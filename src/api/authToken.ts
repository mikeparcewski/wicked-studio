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

/** What the sign-in screen shows. `epoch` bumps when a token is accepted, so the app below remounts and reads again. */
export interface AuthGateState {
  needsToken: boolean;
  /** Set when a token that was in use was refused (expired or revoked). */
  expired: boolean;
  epoch: number;
}
export const useAuthGate = create<AuthGateState>(() => ({ needsToken: false, expired: false, epoch: 0 }));

export const hasAuthToken = (): boolean => token !== null;
export function setAuthToken(next: string): void { token = next.trim() === '' ? null : next.trim(); }
export function clearAuthToken(): void { token = null; }

/** The subprotocols a WebSocket upgrade offers to carry the token as a header, in no URL (crew `subprotocolToken`);
 *  `undefined` when there is no token. */
export function wsProtocols(): string[] | undefined {
  if (token === null) return undefined;
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(token))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return ['wicked.bearer', `wicked.token.${b64}`];
}

const isApiUrl = (url: string): boolean => {
  try {
    const u = new URL(url, window.location.href);
    return /^\/api\/v1(\/|$)/.test(u.pathname) && (u.origin === window.location.origin || u.href.startsWith(apiOrigin()));
  } catch { return false; }
};
const apiOrigin = (): string => {
  const host = (import.meta as { env?: Record<string, unknown> }).env?.['VITE_API_HOST'];
  return typeof host === 'string' && host.length > 0 ? `http://${host}/` : window.location.origin + '/';
};

let installed = false;
/** Wrap `fetch` once. Only requests to the daemon's `/api/v1` get the token. */
export function installAuthFetch(target: { fetch: typeof fetch } = window): void {
  if (installed) return;
  installed = true;
  const original = target.fetch.bind(target);
  target.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isApiUrl(url)) return original(input, init);
    const sent = token;
    let res: Response;
    if (sent !== null) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${sent}`);
      res = await original(input, { ...init, headers });
    } else {
      res = await original(input, init);
    }
    if (res.status === 401 && /^bearer/i.test(res.headers.get('WWW-Authenticate') ?? '')) {
      // A token in use was refused: it is gone; the person signs in again.
      if (sent !== null && token === sent) token = null;
      useAuthGate.setState({ needsToken: true, expired: sent !== null });
    }
    return res;
  };
}

/** Test seam: forget the install and the token. */
export function resetAuthForTests(): void { installed = false; token = null; useAuthGate.setState({ needsToken: false, expired: false, epoch: 0 }); }
