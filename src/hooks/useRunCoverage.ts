import { useCallback, useSyncExternalStore } from 'react';
import { api } from '../api/client.js';
import { isRouteUnsupported } from '../api/errors.js';
import type { SessionView } from '../api/types.js';
import type { WatchFeedResponse } from '../api/watch-wire.js';
import { independentReviewers } from '../board/assuranceModel.js';
import { jobReview, type Review } from '../board/reviewResult.js';
import { endedAtMs, finishedAtMs } from '../board/needsYou.js';
import { seatLabel } from '../board/seatNames.js';
import { useConnectionStore } from '../store/connection.js';
import { coverageSummary, pendingCoverage, type CoverageSummary } from '../store/watch.js';
import { useRunEvents } from './useRunEvents.js';
import { isOver } from '../board/jobState.js';

type Snapshot = { feed?: WatchFeedResponse; error?: string };
type Read = { current: Snapshot; listeners: Set<() => void> };
const empty: Snapshot = {};
// Share one answer while the record, thread or details are open. A later visit reads again.
const reads = new Map<string, Read>();

export function resetRunCoverage(): void { reads.clear(); }

function subscribe(key: string, run: string, terminal: boolean, notify: () => void): () => void {
  const read = reads.get(key) ?? { current: empty, listeners: new Set<() => void>() };
  read.listeners.add(notify);
  if (!reads.has(key)) {
    reads.set(key, read);
    const publish = (result: Snapshot): void => {
      if (reads.get(key) !== read) return;
      read.current = result;
      for (const listener of read.listeners) listener();
    };
    // The run can finish just before Watch processes its end event. Never present the
    // earlier numbers as final. Give the registry one bounded chance to catch up.
    const load = async (retry: boolean): Promise<void> => {
      try {
        const feed = await api.getWatch({ run, limit: 1 });
        if (reads.get(key) !== read) return;
        publish({ feed });
        if (retry && terminal && pendingCoverage(feed.coverage)) {
          setTimeout(() => { if (reads.get(key) === read) void load(false); }, 500);
        }
      } catch (error) {
        publish(isRouteUnsupported(error) ? empty : { error: error instanceof Error ? error.message : String(error) });
      }
    };
    void load(true);
  }
  return () => {
    read.listeners.delete(notify);
    if (read.listeners.size === 0 && reads.get(key) === read) reads.delete(key);
  };
}

export function coverageStage(view: SessionView): string {
  const { status, unit_ix, attempt } = view.session;
  return JSON.stringify([status, unit_ix, attempt]);
}

const entryLabel = (id: string): string => id.replace(/[-_]+/g, ' ');
const reviewerName = (key: string): string => seatLabel({ key });

export function useWatchCoverage(runId: string, isTerminal: boolean, endedMs: number | null, stage: string, enabled = true, review?: Review) {
  const epoch = useConnectionStore((s) => s.epoch);
  const key = JSON.stringify([runId, isTerminal, endedMs, stage, epoch]);
  const listen = useCallback((notify: () => void) => enabled ? subscribe(key, runId, isTerminal, notify) : () => {},
    [key, runId, isTerminal, enabled]);
  const { feed, error } = useSyncExternalStore(listen, () => reads.get(key)?.current ?? empty, () => empty);
  const { events } = useRunEvents(runId, isTerminal);
  const reviewers = independentReviewers(events, reviewerName);
  const summary = coverageSummary(feed === undefined ? undefined : feed.coverage ?? [],
    isTerminal, endedMs, entryLabel, Date.now(), reviewers, feed?.coverage_summary, events, review);
  return { summary, error: error ?? null };
}

/** The thread and Checks panel read the same stage and connection as the run record. */
export function useRunCoverage(view: SessionView): CoverageSummary | null {
  const terminal = isOver(view.session);
  const ended = terminal ? (endedAtMs(view) ?? finishedAtMs(view)) : null;
  const { events } = useRunEvents(view.session.id, terminal);
  const { summary, error } = useWatchCoverage(view.session.id, terminal, ended, coverageStage(view), terminal, jobReview(view, events));
  if (!terminal) return null;
  if (error !== null) return { line: 'Couldn’t read what was checked on this run.', reasons: [error], nothing: false, unavailable: true };
  return summary;
}
