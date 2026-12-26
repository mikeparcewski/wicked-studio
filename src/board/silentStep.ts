import { orphanedOf } from './sessionModel.js';
import type { SystemRun } from '../api/system.js';
import { isPowerPaused } from './heldRuns.js';
import { runningFloor } from './floorRun.js';
import { toolStepOnCursor } from './scriptedStep.js';
import { isHeartbeatFrame, reconnectNoiseFrames } from './heartbeatFrame.js';
import type { CoreEvent, SessionView } from '../api/types.js';

/**
 * THE RUN PAGE SAYS WHEN A STEP HAS GONE SILENT (J4 0.16.6: the run page said "Working" through a 25-30 min silent worker
 * turn while Nerve Center said stalled). Pure: the run, its event log and the newest live frame's arrival time in, the
 * silence out. Crew calls a run quiet after 5 min without an event and stalled after 15 (`/system` runs' `quietAfterMs`
 * / `stallAfterMs`); the page says "No output for N min" from the quiet mark on, so it never reads "Working" over a step
 * that has said nothing.
 */

/** Crew's quiet mark (`quietAfterMs`, 5 min): past it the page says how long the step has been silent. */
export const SILENT_AFTER_MS = 5 * 60_000;

/** Frames that are the daemon talking ABOUT the silence, not the step working: they never reset the clock. */
const NOT_ACTIVITY: ReadonlySet<string> = new Set(['workerStalled', 'workerStallEscalated', 'workerStallRecovered']);

export interface SilentStep {
  /** Whole minutes since the step last said anything (≥ 5). */
  minutes: number;
  /** The step that is running, when the run names one. */
  ord: number | null;
  /** The seat running it, when the run names one. */
  cli: string | null;
  /** wicked-crew#2007: crew says the seat prints only its reconnect line (it cannot reach its model). */
  reconnecting?: true;
  /** ...and `/system`'s model gateway row reads down. */
  gatewayDown?: true;
  /** wicked-crew#2293: crew says the model gateway is down and holds this step (`blockedBy: 'gateway'`): stalled, with the
   *  cause named, from the first read: `minutes` is the time since the last event, not a silence crew waited out. */
  gatewayBlocked?: true;
}

/** The newest activity time in a run's log (unix ms), or null when no frame carries a time. */
export function lastActivityAt(events: readonly CoreEvent[]): number | null {
  // wicked-crew#2007: a seat's reconnect line ("cannot reach my model") is not output either.
  const noise = reconnectNoiseFrames(events);
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    // A heartbeat proves the seat is alive, not that it did anything (studio#1368).
    if (NOT_ACTIVITY.has(e.type) || isHeartbeatFrame(e) || noise.has(e)) continue;
    if (typeof e.ts === 'number') return e.ts;
  }
  return null;
}

/** A review can run on a different helper from the one assigned to the step. Its current worker
 * heartbeat identifies the helper, but stays separate from the clock that measures real output. */
export function workingSeat(events: readonly CoreEvent[], ord: number, attempt: number): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.ord !== ord) continue;
    if (event.type === 'unitDispatched' || event.type === 'unitReassigned') break;
    if (event.type !== 'toolActivity' || !isHeartbeatFrame(event)) continue;
    if (typeof event.attempt === 'number' && event.attempt !== attempt) continue;
    if (typeof event.cli === 'string' && event.cli !== '') return event.cli;
  }
  return null;
}

/** How long the run's running step has been silent, or null when it is not executing, waits on a question, or spoke in
 *  the last {@link SILENT_AFTER_MS}. `liveAt`: the newest live frame's arrival time (live frames carry no `ts`).
 *  `crew`: crew's fresh verdict ({@link crewSilence}), which decides when it is not `undefined`. */
export function silentStep(view: SessionView, events: readonly CoreEvent[] | null | undefined, now: number, opts: { gateOpen?: boolean; liveAt?: number | null; crew?: SilentStep | null | undefined } = {}): SilentStep | null {
  // A power run paused at a checkpoint waits on you: its quiet is the pause, not a silent step.
  if (view.session.status !== 'executing' || opts.gateOpen === true || isPowerPaused(view.session)) return null;
  // studio#981: an orphan has no worker; Resume is its one move.
  if (orphanedOf(view.session.status, events ?? undefined) !== null) return null;
  // The engine's checks floor is running (retime 0.16.11): the seat is idle on purpose, the floor is the work. The
  // silence warning is about a seat's own turn only (the page says "Running checks" instead, `floorRun.ts`).
  if (runningFloor(events, now) !== null) return null;
  // studio#1499: a scripted (Tool) step writes its output when it ends; its quiet is its normal state, not a silent
  // seat, and no seat runs it to ask or move. The page says "<Step> is working · N min" instead (`scriptedStep.ts`).
  if (toolStepOnCursor(view, events)) return null;
  // Crew's fresh verdict (`crewSilence`, studio#1368) decides when there is one; else this page's own clock.
  let minutes: number;
  let why: Pick<SilentStep, 'reconnecting' | 'gatewayDown' | 'gatewayBlocked'> = {};
  if (opts.crew !== undefined) {
    if (opts.crew === null) return null;
    minutes = opts.crew.minutes;
    why = { ...(opts.crew.reconnecting === true ? { reconnecting: true } : {}), ...(opts.crew.gatewayDown === true ? { gatewayDown: true } : {}), ...(opts.crew.gatewayBlocked === true ? { gatewayBlocked: true } : {}) };
  } else {
    const logged = lastActivityAt(events ?? []);
    const at = Math.max(logged ?? 0, opts.liveAt ?? 0);
    if (at === 0) return null;
    const quiet = now - at;
    if (quiet < SILENT_AFTER_MS) return null;
    minutes = Math.floor(quiet / 60_000);
  }
  // The cursor unit (`unit_ix`, an index into the units in order: run 115fabdb's 5 is ord 6), else the first one handed out and not finished.
  const ix = (view.session as unknown as { unit_ix?: unknown }).unit_ix;
  const ordered = [...view.units].sort((a, b) => a.ord - b.ord);
  const unit = (typeof ix === 'number' ? ordered[ix] : undefined) ?? ordered.find((u) => u.status === 'distributed') ?? null;
  const assigned = typeof unit?.assigned_cli === 'string' && unit.assigned_cli !== '' ? unit.assigned_cli : null;
  const cli = unit === null ? assigned : workingSeat(events ?? [], unit.ord, view.session.attempt) ?? assigned;
  return { minutes, ord: unit?.ord ?? null, cli, ...why };
}

/** wicked-crew#2007: why a silent seat is silent, when crew knows: "reconnecting to its model". The card says the rest
 *  (`SilentStepCard`: the model gateway row, when it reads down). */
export function reconnectWords(s: SilentStep): string | null {
  return s.reconnecting === true ? 'reconnecting to its model' : null;
}

/** wicked-crew#2293: the cause of a step crew holds on a down model gateway ("the model gateway is down"), else null. */
export function gatewayBlockedWords(s: SilentStep): string | null {
  return s.gatewayBlocked === true ? 'the model gateway is down' : null;
}

/** The header's and the thread's words: "No output for 21 min", and " · reconnecting" when crew says the seat cannot
 *  reach its model. `bare`: the silence alone, for a line that places the why itself. */
export function silentWords(s: SilentStep, o: { bare?: boolean } = {}): string {
  // wicked-crew#2293: a step held by a down model gateway is stalled, whatever its silence so far.
  if (s.gatewayBlocked === true) return o.bare === true ? 'Stalled' : 'Stalled · model gateway down';
  const base = s.minutes < 1 ? 'No output yet' : `No output for ${s.minutes} min`;
  return o.bare !== true && s.reconnecting === true ? `${base} · reconnecting` : base;
}

/** studio#932: Everything has crew's liveness verdict without a run's event log. */
export function snapshotSilence(run: SystemRun | undefined): SilentStep | null {
  // wicked-crew#2293: crew holds the step on a down model gateway: stalled now, at any silence.
  if (run !== undefined && run.liveness === 'stalled' && run.gatewayBlocked === true) return { minutes: Math.floor((run.quietForMs ?? 0) / 60_000), ord: null, cli: null, gatewayDown: true, gatewayBlocked: true };
  if (run === undefined || (run.liveness !== 'quiet' && run.liveness !== 'stalled') || run.quietForMs == null || run.quietForMs < SILENT_AFTER_MS) return null;
  return { minutes: Math.floor(run.quietForMs / 60_000), ord: null, cli: null, ...(run.reconnecting ? { reconnecting: true as const } : {}) };
}

/** The newest logged frame that is activity (unix ms): the runtime log holds no heartbeat (studio#1368), and the
 *  daemon's own stall talk is skipped here, as in the durable trail. */
export function lastLoggedActivity(log: readonly { type: string; ts: number }[] | undefined): number | undefined {
  if (log === undefined) return undefined;
  for (let i = log.length - 1; i >= 0; i--) if (!NOT_ACTIVITY.has(log[i]!.type)) return log[i]!.ts;
  return undefined;
}

/** wicked-studio#1522: the newest logged activity frame's relay time (the daemon's `relayAt`, the server clock crew's
 *  `lastEventAt` is on); `undefined` when that frame carries none (an older crew) or the log holds no activity. */
export function lastLoggedRelay(log: readonly { type: string; relayAt?: number }[] | undefined): number | undefined {
  if (log === undefined) return undefined;
  for (let i = log.length - 1; i >= 0; i--) if (!NOT_ACTIVITY.has(log[i]!.type)) return log[i]!.relayAt;
  return undefined;
}

/** How old crew's `/system` answer may be and still speak for a run (two polls and a slow read). */
export const CREW_FRESH_MS = 75_000;

/**
 * studio#1368: crew's verdict on a run's silence, from its `/system` liveness (which no heartbeat moves, crew#1501).
 *  - `undefined`: crew has no fresh word on this run (no snapshot, an old one, or the run is not listed): the caller
 *    uses its own clock, or claims nothing;
 *  - `null`: crew says it works or waits, or a live frame or output crew relayed after its last evidence reached this
 *    page. Both sides are the SERVER's clock (wicked-studio#1522): `liveAt` is the newest live frame's relay time
 *    (`relayAt`) and crew's evidence is its `lastEventAt`. A browser's arrival times never decide it: a last real delta
 *    that reached this page late used to beat crew's evidence forever. With no relay time (an older crew), no live
 *    frame overrides crew's word, so the page reads silent at most one poll late, never Working for good;
 *  - a silence: crew calls it quiet or stalled (at crew's own thresholds), counted from crew's last evidence, or from
 *    the run's launch when crew has none on record.
 */
export function crewSilence(run: SystemRun | undefined, o: { snapshotAt: number | null; now: number; liveAt: number | null; createdAt: number | null; gatewayDown?: boolean }): SilentStep | null | undefined {
  if (run === undefined || o.snapshotAt === null || o.now - o.snapshotAt > CREW_FRESH_MS) return undefined;
  if (run.liveness !== 'quiet' && run.liveness !== 'stalled') return null;
  // wicked-crew#2293: crew holds the step on a down model gateway. The verdict is about the gateway, not about silence, so
  // no live frame on this page overrides it (a step cannot speak through a dead gateway; crew drops it when it is back).
  if (run.liveness === 'stalled' && run.gatewayBlocked === true) {
    const at = run.quietForMs !== null ? o.snapshotAt - run.quietForMs : o.createdAt;
    return { minutes: at === null ? 0 : Math.max(0, Math.floor((o.now - at) / 60_000)), ord: null, cli: null, gatewayDown: true, gatewayBlocked: true };
  }
  const evidenceAt = run.quietForMs !== null ? o.snapshotAt - run.quietForMs : null;
  if (o.liveAt !== null && (run.lastEventAt === null || o.liveAt > run.lastEventAt)) return null;
  const since = evidenceAt ?? o.createdAt;
  // wicked-crew#2007: crew says why: the seat prints only its reconnect line; the gateway row says whether it is down.
  const why = run.reconnecting ? { reconnecting: true as const, ...(o.gatewayDown === true ? { gatewayDown: true as const } : {}) } : {};
  return { minutes: since === null ? 0 : Math.max(0, Math.floor((o.now - since) / 60_000)), ord: null, cli: null, ...why };
}
