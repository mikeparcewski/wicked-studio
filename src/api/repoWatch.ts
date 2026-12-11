/**
 * THE REPO WATCHER's wire (crew 0.18.3, api-types 0.201.0): crew keeps each onboarded repository's code map current with
 * no click (`GET /repo-watch`, `PUT /repos/:id/watch`, `POST /repos/:id/graph/reindex`). Declared here, tolerantly, so
 * studio builds against the api-types pin it has; an older crew answers 404 and the surfaces show nothing about it.
 *
 * "Current" covers symbols, files and references for what is on disk now (crew's `covers` sentence says so on the wire);
 * clusters are not re-run by the watcher, so no line here claims them.
 */

import { useEffect } from 'react';
import { create } from 'zustand';

import { apiFetch } from './client.js';
import { isRouteUnsupported } from './errors.js';
import { relTime } from '../board/relTime.js';
import { elapsedWords } from '../board/liveTurn.js';

export interface RepoWatchHold {
  runId: string;
  reason: 'executing' | 'domain-mapping';
}

export type RepoWatchState = 'starting' | 'current' | 'changed' | 'indexing' | 'waiting-runs' | 'failed' | 'off' | 'capped';

export interface RepoGraphWatch {
  repoId: string;
  state: RepoWatchState;
  enabled: boolean;
  lastIndexedAt: number | null;
  lastPolledAt: number | null;
  changedAt: number | null;
  waitingOn: RepoWatchHold[];
  error: string | null;
  remedy: string | null;
  /** (api-types 0.203.0, crew#1481) While `indexing`: when the re-index started (unix ms) and its budget (`null` when
   *  it could not be sized up front). Absent from an older crew. */
  indexing?: RepoWatchIndexing;
}

/** studio#1099: a running re-index's start and the budget the engine stops it at. */
export interface RepoWatchIndexing {
  startedAt: number;
  budget: { budgetMs: number; trackedFiles: number | null } | null;
}

/** The `indexing` object as the wire carries it, or undefined when it is absent or malformed. */
function indexingOf(v: unknown): RepoWatchIndexing | undefined {
  const o = v as { startedAt?: unknown; budget?: unknown } | null | undefined;
  if (o === null || o === undefined || typeof o !== 'object' || typeof o.startedAt !== 'number' || !Number.isFinite(o.startedAt)) return undefined;
  const b = o.budget as { budgetMs?: unknown; trackedFiles?: unknown } | null | undefined;
  const budget = b !== null && b !== undefined && typeof b === 'object' && typeof b.budgetMs === 'number' && Number.isFinite(b.budgetMs) && b.budgetMs > 0
    ? { budgetMs: b.budgetMs, trackedFiles: typeof b.trackedFiles === 'number' && Number.isFinite(b.trackedFiles) && b.trackedFiles >= 0 ? b.trackedFiles : null }
    : null;
  return { startedAt: o.startedAt, budget };
}

/** " · 4 min 0 s of 12 min 40 s · 2,203 files" after "Re-indexing": the elapsed time against the budget the engine
 *  stops it at, so a long index never reads as a hang (studio#1099). The time comes first: the list's cell cuts the end
 *  off (its title keeps the whole line). null without the wire's `indexing` (then the words are "Re-indexing now…"). */
function indexingClock(x: RepoWatchIndexing | undefined, now: number): string | null {
  if (x === undefined) return null;
  const elapsed = elapsedWords(now - x.startedAt);
  if (x.budget === null) return ` · ${elapsed} so far`;
  const files = x.budget.trackedFiles !== null ? ` · ${x.budget.trackedFiles.toLocaleString('en-US')} ${x.budget.trackedFiles === 1 ? 'file' : 'files'}` : '';
  return ` · ${elapsed} of ${elapsedWords(x.budget.budgetMs)}${files}`;
}

export interface RepoWatchStatus {
  enabled: boolean;
  disabledBy: 'env' | null;
  cap: number;
  covers: string;
  repos: RepoGraphWatch[];
}

const STATES: ReadonlySet<string> = new Set(['starting', 'current', 'changed', 'indexing', 'waiting-runs', 'failed', 'off', 'capped']);

/** A tolerant reading of `GET /repo-watch`: anything unexpected drops the row, never the page. */
export function readRepoWatch(raw: unknown): RepoWatchStatus | null {
  const o = raw as Partial<RepoWatchStatus> | null;
  if (o === null || typeof o !== 'object' || !Array.isArray(o.repos)) return null;
  const repos = o.repos.flatMap((r): RepoGraphWatch[] => {
    const x = r as Partial<RepoGraphWatch> | null;
    if (x === null || typeof x !== 'object' || typeof x.repoId !== 'string' || typeof x.state !== 'string' || !STATES.has(x.state)) return [];
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
    const indexing = x.state === 'indexing' ? indexingOf(x.indexing) : undefined;
    return [{
      repoId: x.repoId, state: x.state as RepoWatchState, enabled: x.enabled !== false,
      lastIndexedAt: num(x.lastIndexedAt), lastPolledAt: num(x.lastPolledAt), changedAt: num(x.changedAt),
      waitingOn: Array.isArray(x.waitingOn)
        ? x.waitingOn.flatMap((h) => (h !== null && typeof h === 'object' && typeof (h as RepoWatchHold).runId === 'string'
          ? [{ runId: (h as RepoWatchHold).runId, reason: (h as RepoWatchHold).reason === 'domain-mapping' ? 'domain-mapping' as const : 'executing' as const }] : []))
        : [],
      error: str(x.error), remedy: str(x.remedy),
      ...(indexing !== undefined ? { indexing } : {}),
    }];
  });
  return {
    enabled: o.enabled !== false,
    disabledBy: o.disabledBy === 'env' ? 'env' : null,
    cap: typeof o.cap === 'number' ? o.cap : 0,
    covers: typeof o.covers === 'string' ? o.covers : '',
    repos,
  };
}

export const repoWatchApi = {
  get: async (): Promise<RepoWatchStatus | null> => readRepoWatch(await apiFetch<unknown>('/repo-watch')),
  setEnabled: (repoId: string, enabled: boolean) =>
    apiFetch<unknown>(`/repos/${encodeURIComponent(repoId)}/watch`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  reindex: (repoId: string) => apiFetch<unknown>(`/repos/${encodeURIComponent(repoId)}/graph/reindex`, { method: 'POST' }),
};

/** How often an open Repositories list or repo page reads the watcher again. */
export const REPO_WATCH_POLL_MS = 5_000;

interface RepoWatchStore {
  /** `undefined` = not read yet; `null` = this crew has no watcher (an older daemon). */
  status: RepoWatchStatus | null | undefined;
  failed: boolean;
  load: () => Promise<void>;
}

let inflight: Promise<void> | null = null;

export const useRepoWatchStore = create<RepoWatchStore>((set) => ({
  status: undefined,
  failed: false,
  load: () => {
    if (inflight !== null) return inflight;
    inflight = repoWatchApi.get().then(
      (status) => set({ status, failed: false }),
      (e: unknown) => set(isRouteUnsupported(e) ? { status: null, failed: false } : { failed: true }),
    ).finally(() => { inflight = null; });
    return inflight;
  },
}));

/** Test hook. */
export function resetRepoWatch(): void {
  inflight = null;
  useRepoWatchStore.setState({ status: undefined, failed: false });
}

/** The line a repository shows about keeping its code map current: words, a tone, and what it is about. */
export interface WatchLine {
  state: RepoWatchState | 'daemon-off';
  tone: 'ok' | 'busy' | 'wait' | 'bad' | 'quiet';
  words: string;
  /** studio#1099: while re-indexing, the time against its budget, said after `words` (it changes with every read, so a
   *  surface keeps it out of its live announcement). null otherwise, and when the last read failed. */
  clock: string | null;
  /** The remedy (failed), or the limit's (capped). */
  remedy: string | null;
  waitingOn: RepoWatchHold[];
}

/** One repository's watch line, or null when this crew has no watcher or does not watch the repo (not onboarded yet).
 *  `failed`: the last read failed — with nothing read yet the line says it cannot check; with an older read, it says
 *  that read may be out of date. */
export function watchLine(status: RepoWatchStatus | null | undefined, repoId: string, now: number, failed = false): WatchLine | null {
  if (status === undefined && failed) return { state: 'daemon-off', tone: 'quiet', words: 'Can’t check right now whether the code map is kept current', clock: null, remedy: null, waitingOn: [] };
  const line = watchLineOf(status, repoId, now);
  return line !== null && failed ? { ...line, clock: null, words: `${line.words} (couldn’t refresh this just now)` } : line;
}

function watchLineOf(status: RepoWatchStatus | null | undefined, repoId: string, now: number): WatchLine | null {
  if (status === null || status === undefined) return null;
  if (!status.enabled) return { state: 'daemon-off', tone: 'quiet', words: 'Not kept current: the repo watcher is off on this computer', clock: null, remedy: null, waitingOn: [] };
  const r = status.repos.find((x) => x.repoId === repoId);
  if (r === undefined) return null;
  const when = r.lastIndexedAt !== null ? ` · indexed ${relTime(r.lastIndexedAt, now)}` : '';
  switch (r.state) {
    case 'current': return { state: r.state, tone: 'ok', words: `Watching for changes${when}`, clock: null, remedy: null, waitingOn: [] };
    case 'starting': return { state: r.state, tone: 'ok', words: `Watching for changes${when}`, clock: null, remedy: null, waitingOn: [] };
    case 'changed': return { state: r.state, tone: 'busy', words: 'Changes seen · re-indexing shortly', clock: null, remedy: null, waitingOn: [] };
    case 'indexing': {
      const clock = indexingClock(r.indexing, now);
      return { state: r.state, tone: 'busy', words: clock === null ? 'Re-indexing now…' : 'Re-indexing', clock, remedy: null, waitingOn: [] };
    }
    case 'waiting-runs': {
      const n = r.waitingOn.length;
      return { state: r.state, tone: 'wait', words: `Waiting: ${n === 1 ? '1 job on this repo is' : `${n} jobs on this repo are`} using its code map`, clock: null, remedy: null, waitingOn: r.waitingOn };
    }
    case 'failed': return { state: r.state, tone: 'bad', words: `Couldn’t re-index: ${r.error ?? 'the re-index failed'}`, clock: null, remedy: r.remedy, waitingOn: [] };
    case 'off': return { state: r.state, tone: 'quiet', words: 'Not kept current (turned off)', clock: null, remedy: null, waitingOn: [] };
    case 'capped': return { state: r.state, tone: 'quiet', words: `Not kept current: ${status.cap} repositories is the limit`, clock: null, remedy: r.remedy, waitingOn: [] };
  }
}

/** Read the watcher now and every {@link REPO_WATCH_POLL_MS} while the calling surface is mounted (paused while hidden). */
export function useRepoWatch(): RepoWatchStatus | null | undefined {
  const status = useRepoWatchStore((s) => s.status);
  useRepoWatchPoll();
  return status;
}

/** Whether the last read of the watcher failed (codex r2: a failure was indistinguishable from "no watcher"). */
export function useRepoWatchFailed(): boolean {
  return useRepoWatchStore((s) => s.failed);
}

function useRepoWatchPoll(): void {
  useEffect(() => {
    const load = (): void => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void useRepoWatchStore.getState().load(); };
    load();
    const t = setInterval(load, REPO_WATCH_POLL_MS);
    return () => clearInterval(t);
  }, []);
}

/**
 * crew-0183 (coord): the code map's dot never reads healthy while the watcher cannot keep it current: amber when the
 * re-index failed, quiet while a job holds it, it is turned off or past the limit. `null` = the map's own tone stands.
 */
export function watchDotTone(line: WatchLine | null): 'warn' | 'none' | null {
  if (line === null) return null;
  if (line.state === 'failed') return 'warn';
  if (line.state === 'waiting-runs' || line.state === 'off' || line.state === 'capped') return 'none';
  return null;
}

/** The last successful watcher build for this repo, in the watcher's millisecond clock. */
export function watchIndexTime(status: RepoWatchStatus | null | undefined, repoId: string): number | null {
  const at = status?.repos.find((r) => r.repoId === repoId)?.lastIndexedAt;
  return typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : null;
}

/** How many of `repoIds` the watcher could not re-index, and how many wait on a job (the Repositories sentence). */
export function watchCounts(status: RepoWatchStatus | null | undefined, repoIds: readonly string[]): { failed: number; waiting: number } {
  if (status === null || status === undefined || !status.enabled) return { failed: 0, waiting: 0 };
  const ids = new Set(repoIds);
  const rows = status.repos.filter((r) => ids.has(r.repoId));
  return { failed: rows.filter((r) => r.state === 'failed').length, waiting: rows.filter((r) => r.state === 'waiting-runs').length };
}
