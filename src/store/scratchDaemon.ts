/**
 * Whether this studio is served by a recording's throwaway daemon (DES-DEMO-WRITEPATH, c-rec-extend).
 *
 * The demo recorder films Studio inside a frame of its own stage page, and a framed studio changes nothing
 * (S8: AppsPage, AppHostView, Report). A recorder cannot override `window.top` (unforgeable), so the one signal
 * that lifts that refusal is the daemon itself: only a scratch daemon answers `GET /scratch/attest` (it holds the
 * per-launch key; a normal daemon has no such route and answers 404). Nothing else is read: no URL parameter, no
 * storage flag. Any failure, a non-JSON body or `scratch !== true` leaves studio framed exactly as before.
 * Asked once, at boot; the answer is never persisted.
 */
import { useSyncExternalStore } from 'react';
import { apiBase } from '../api/client.js';

let scratch = false;
let asked = false;
const listeners = new Set<() => void>();

const notify = (): void => { for (const l of listeners) l(); };

/** Ask the daemon once whether it is a recording's throwaway copy. Never throws; absent route = not scratch. */
export async function askScratchDaemon(fetchImpl: typeof fetch = fetch, here: Pick<Location, 'hostname' | 'origin'> = window.location): Promise<boolean> {
  if (asked) return scratch;
  asked = true;
  try {
    // A scratch daemon is only ever reached at 127.0.0.1, and studio only asks the daemon that served it: a dev build
    // proxied to another daemon, or a named host, never un-frames.
    const base = apiBase();
    if (here.hostname !== '127.0.0.1' || !base.startsWith(`${here.origin}/`)) return false;
    const c = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    const url = `${base}/scratch/attest?c=${c}`;
    const r = await fetchImpl(url, { redirect: 'manual', credentials: 'omit' });
    if (r.status === 200 && (r.url === '' || r.url === url)) {
      const j = (await r.json()) as { scratch?: unknown; auth?: unknown; origin?: unknown };
      scratch = j !== null && typeof j === 'object' && j.scratch === true && j.auth === 'off' && j.origin === here.origin;
    }
  } catch { scratch = false; }
  if (scratch) notify();
  return scratch;
}

/** Whether this page's daemon proved to be a scratch daemon. */
export const isScratchDaemon = (): boolean => scratch;

/** For tests only: forget the answer. */
export function resetScratchDaemonForTest(): void { scratch = false; asked = false; notify(); }

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The raw browser fact: this page sits inside another page (a cross-origin or throwing `top` counts as framed). */
export const framing = { raw: (): boolean => { try { return window.top !== window.self; } catch { return true; } } };

/** S8: a framed studio changes nothing, except inside a recording's scratch daemon. */
export const framedNow = (): boolean => framing.raw() && !scratch;

/** Reactive form of {@link framedNow}. */
export function useFramed(): boolean {
  return useSyncExternalStore(subscribe, framedNow, () => true);
}
