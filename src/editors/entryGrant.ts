/**
 * crew#2213: on an auth-required daemon the editor's iframe document request carries no Authorization header (a
 * browser navigation cannot), so it 401s. With a held bearer the host first asks the daemon, through the authenticated
 * fetch, for an entry URL that carries a one-minute grant for that one editor build, and loads the frame from it. The
 * bearer itself goes into no URL. Without a held bearer (auth off) nothing here runs and the URL is used as given.
 */
import { hasAuthToken } from '../api/authToken.js';

const ENTRY = /^\/api\/v1\/editors\/([^/]+)\/([^/]+)\/entry$/;

/** The URL the frame should load: the grant URL on a team daemon, else `src` unchanged (also when the daemon is older
 *  and has no grant route; the plain URL then fails as it did, and the host says so). */
export async function entryUrlFor(src: string): Promise<string> {
  if (!hasAuthToken()) return src;
  let u: URL;
  try { u = new URL(src, document.baseURI); } catch { return src; }
  const m = ENTRY.exec(u.pathname);
  const sha = u.searchParams.get('sha');
  if (m === null || sha === null || u.searchParams.has('grant')) return src;
  try {
    const res = await fetch(`${u.origin}/api/v1/editors/${m[1]}/${m[2]}/entry-grant`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sha }) });
    if (!res.ok) return src;
    const body = (await res.json()) as { url?: unknown };
    if (typeof body.url !== 'string') return src;
    const granted = new URL(body.url, u.origin);
    // Only the same entry on the same daemon: the reply never redirects the frame anywhere else.
    return granted.origin === u.origin && granted.pathname === u.pathname ? granted.href : src;
  } catch {
    return src;
  }
}
