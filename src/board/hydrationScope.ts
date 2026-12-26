import type { SessionView } from '../api/types.js';
import { api, apiBase } from '../api/client.js';
import { useAskThreadStore } from '../store/askThread.js';
import { hasNoGate } from '../store/gates.js';
import { isAskTurnRun } from './askTurn.js';
import { isDecisionPending } from './gateActions.js';

/**
 * Which runs read their gate and their open question on a page load (G19 request volume: every refresh read
 * `/runs/:id/gate` and `/runs/:id/elicitation` of every parked run in the daemon, 91% of the page's requests).
 *
 * Needed up front: the first few waiting runs of the daemon's own actionable-first order (the top of every Needs-you
 * list, in whatever project), every run a worker may be asking from (planning, distributing, executing), and every run
 * a surface has asked for (a row on screen, the selected row, the open run, a batch's members). The rest are listed and
 * counted from the `/runs` list's status alone and read when shown. Nothing here is a cache: it only decides WHEN a
 * read is made, and every read it allows is the same read as before.
 */
export const EAGER_RUNS = 8;

/** Runs whose worker is live: it may hold an open question the list's status does not show. */
const WORKER_LIVE: ReadonlySet<string> = new Set(['planning', 'distributing', 'executing']);

const requested = new Set<string>();
let known = new Map<string, SessionView>();
/** The API base the held list was read from: a list read from another daemon is not this page's list. */
let knownBase = '';
let knownList: readonly SessionView[] = [];
const NO_RUNS: readonly SessionView[] = [];
const runWatchers = new Set<() => void>();

/** The first `EAGER_RUNS` waiting runs, in the order given (the daemon's actionable-first order). */
export function eagerRuns(waiting: readonly string[]): Set<string> {
  return new Set(waiting.slice(0, EAGER_RUNS));
}

/** The newest `GET /runs` list, so a read asked for later can find its run. Drops requests for runs that are gone. */
export function noteRunsKnown(runs: readonly SessionView[]): void {
  known = new Map(runs.map((v) => [v.session.id, v]));
  knownBase = apiBase();
  knownList = runs;
  for (const id of requested) if (!known.has(id)) requested.delete(id);
  for (const w of [...runWatchers]) w();
}

/** The newest `GET /runs` list this page holds, for a surface App does not hand its runs to (`useKnownRuns`): the same
 *  views App passes the Desk. Empty until one was read, and when it was read from another daemon. */
export function knownRunList(): readonly SessionView[] {
  return knownBase === apiBase() ? knownList : NO_RUNS;
}

/** The newest `GET /runs` failed (`useRuns`): what is shown is an older list. */
let runsFailed = false;
export const runsReadFailed = (): boolean => runsFailed;
export function noteRunsRead(failed: boolean): void {
  if (failed === runsFailed) return;
  runsFailed = failed;
  for (const w of [...runWatchers]) w();
}

/** App's own runs refresh (`useRuns`, debounced), for a surface that is not handed it: after an archive the list is read
 *  again so the row leaves. */
const refreshers = new Set<() => void>();
export function registerRunsRefresh(fn: () => void): () => void {
  refreshers.add(fn);
  return () => { refreshers.delete(fn); };
}
export function refreshKnownRuns(): void {
  for (const fn of [...refreshers]) fn();
}

/** One run of the newest list. */
export const knownRun = (runId: string): SessionView | undefined => known.get(runId);

export function watchKnownRuns(fn: () => void): () => void {
  runWatchers.add(fn);
  return () => { runWatchers.delete(fn); };
}

/** One run of the newest list. */
export const knownRun = (runId: string): SessionView | undefined => known.get(runId);

/**
 * The waiting runs the newest list names whose gate this page has not read (`held` = the gate store's gates). A surface
 * that counts decisions from the gate store alone undercounts by these: it adds them, and never reads a single held
 * gate as "the only one waiting" while any is unread. `only` limits it to one run (a mic on one job).
 */
export function unreadWaitingIds(held: Readonly<Record<string, unknown>>, only: string | null = null): string[] {
  const out: string[] = [];
  for (const [id, v] of known) {
    if (v.session.status !== 'awaiting_human' || held[id] !== undefined || isAskTurnRun(v.session)) continue;
    // Not waiting on a person any more, whatever the list still says: an answer sent here (the list lags it by one
    // refresh), a read that found no open gate, a turn gate the ask store recorded (`needsYouRows` skips these too).
    if (isDecisionPending(id) || hasNoGate(id) || useAskThreadStore.getState().turnGates[id] !== undefined) continue;
    if (only === null || only === id) out.push(id);
  }
  return out;
}

/**
 * G19: the whole run list is one 85 MB read, and surfaces that only LOOK runs up (Voice naming a finished job, a document
 * finding the run bound to it, a deck proposal waiting for its run) each made their own: four in one two-minute Voice
 * visit, and one every 5 s while a proposal waited. The page already holds the newest list (`useRuns`, kept current by the
 * socket's lifecycle frames and read again on every connect), so those lookups read it; only a page that has not loaded
 * one yet reads the wire. Never used for a decision: gates, questions and counts of waiting runs come from their own reads.
 */
export async function runsFromPage(): Promise<SessionView[]> {
  if (known.size > 0 && knownBase === apiBase()) return [...known.values()];
  // Lookups that arrive together on a page with no list yet share ONE wire read (useRuns' own read is separate).
  wireRead ??= api.listRuns().then((r) => r.runs).finally(() => { wireRead = null; });
  return wireRead;
}
let wireRead: Promise<SessionView[]> | null = null;

export const requestedRuns = (): ReadonlySet<string> => requested;

/** Record that a surface needs these runs read; returns the live runs among them that the list knows. */
export function requestRuns(ids: readonly string[]): SessionView[] {
  const views: SessionView[] = [];
  for (const id of ids) {
    requested.add(id);
    const v = known.get(id);
    if (v !== undefined && !['completed', 'cancelled', 'failed'].includes(v.session.status)) views.push(v);
  }
  return views;
}

/** The runs whose open question is read in a pass: worker-live runs, the eager waiting runs and the requested ones. */
export function scopedElicitationRuns(runs: readonly SessionView[], eager: ReadonlySet<string>): SessionView[] {
  return runs.filter((v) => WORKER_LIVE.has(v.session.status) || eager.has(v.session.id) || requested.has(v.session.id));
}

/** Test seam. */
export function resetHydrationScopeForTest(): void {
  requested.clear();
  known = new Map();
  knownList = NO_RUNS;
  runsFailed = false;
  knownBase = '';
  wireRead = null;
}
