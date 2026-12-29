import type { SessionView } from '../api/types.js';
import { isOver } from './jobState.js';

/**
 * HELD RUNS (studio#805): a run whose DTO still reads live (`executing`, `planning`, …) but that a
 * Needs-you row holds — a stall, an orphan (the daemon restarted under it), an open question, a steer
 * hold — is not being worked on: it waits on you. The Desk says so in ONE place: App marks those runs
 * (a client-side copy, never sent anywhere) and {@link statusWord} reads the mark, so every surface
 * that says a run's state through statusWord — Running now, the Runs tab, the rail, the Report, the
 * peeks, the sheets, the Watchtower — agrees without each one being handed the held set.
 *
 * The wire `status` is untouched: gate logic, actions and anything reading the raw status see the
 * daemon's own word. A run at a gate (`awaiting_human`) or ended is never marked — it already says
 * what it is.
 *
 * (crew#1042) The same set is in a shared store (`store/heldRuns.ts`), so a surface that fetches its own
 * runs — the run page, the repositories list, a repository's page — marks them the same way
 * (`hooks/useHeldMarked.ts`, subscribed). The mark stays the ONE input here: no hidden global read, so a
 * verdict is a pure function of the runs a surface renders and never outlives the hold behind a memo.
 */
const HELD_KEY = 'studio_held';
/** At a gate, or over: it already says what it is. */
const notLive = (s: SessionView['session']): boolean => s.status === 'awaiting_human' || isOver(s);

/** True when this live run is marked held by a Needs-you row (App's mark, or a surface's useHeldMarked), or power mode paused it. */
export function isHeldRun(session: SessionView['session']): boolean {
  return (session as unknown as Record<string, unknown>)[HELD_KEY] === true || isPowerPaused(session);
}

/**
 * Power mode (api-types 0.149.0): a run paused at a checkpoint ("this grew") waits on you although it stays
 * `executing` — the pause is not an engine gate. Only a power-mode crew sends `power`, so an older one never matches.
 */
export function isPowerPaused(session: SessionView['session']): boolean {
  if (notLive(session)) return false;
  const p = (session as unknown as { power?: { on?: unknown; pause?: unknown } | null }).power;
  // A pause holds only a run still in power mode (switching to phased answers it).
  return p !== null && typeof p === 'object' && p.on !== false && p.pause !== null && typeof p.pause === 'object';
}

/** The runs with every live run in `held` marked; the same array when nothing is held. */
export function markHeld(runs: SessionView[], held: ReadonlySet<string>): SessionView[] {
  if (held.size === 0) return runs;
  let changed = false;
  const out = runs.map((v) => {
    if (!held.has(v.session.id) || notLive(v.session)) return v;
    changed = true;
    return { ...v, session: { ...v.session, [HELD_KEY]: true } as SessionView['session'] };
  });
  return changed ? out : runs;
}
