import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SystemAttention, SystemSnapshot } from '../api/system.js';
import type { SessionView } from '../api/types.js';
import { attentionRows } from '../board/attention.js';
import { needRunId } from '../board/deskModel.js';
import { sameGateShown } from '../board/gateActions.js';
import { refreshKnownRuns } from '../board/hydrationScope.js';
import { needCount } from '../board/needsQueue.js';
import type { NeedRow } from '../board/needsYou.js';
import { ownGateRun } from '../board/rankedAnswer.js';
import { rankedSections } from '../board/rankedNeeds.js';
import { useUnanswered } from '../store/answeredNeeds.js';
import { useGateStore, type OpenGate } from '../store/gates.js';
import { useNeedsCount } from '../store/needsCount.js';
import { useNeedsSources } from '../store/needsSources.js';
import { useSystemPoll, useSystemStore } from '../store/systemSnapshot.js';
import { useAwakeNeeds } from './useAwakeNeeds.js';
import { useKnownRuns, useRunsReadFailed } from './useKnownRuns.js';
import { useNeedsClock } from './useNeedsRows.js';
import { useSystemTrust } from './useSystemTrust.js';

/**
 * What the chat's Needs you lists: the Desk's own list. A crew that ranks its needs: its `attention[]` in the ranked
 * page's order. A crew known not to rank them: the needs fold App publishes, without the snoozed rows, as the inbox shows
 * it. Never the two joined, and never the fold because a ranked crew's read failed: then the list from its last good
 * read stays, said to be possibly incomplete. Decisions and failures only: the set the "need you" number counts.
 */
export interface ChatNeeds {
  now: number;
  runs: readonly SessionView[];
  /** A ranked crew's list is the one shown; `null`: the fold's rows are (or nothing was read yet). */
  ranked: SystemSnapshot | null;
  /** The ranked list is fresh: only then is a decision answered from it. */
  trusted: boolean;
  items: SystemAttention[];
  rows: NeedRow[];
  total: number;
  /** `loading`: no number may be said yet. `partial`: something could not be read, so the number is a floor. */
  phase: 'loading' | 'complete' | 'partial';
  canSnooze: boolean;
  crewItems: ReadonlyMap<string, { key: string; rank: number }>;
  /** Read again what this list is made of. */
  retry: () => Promise<void>;
  /** Everything waiting, left-out items included: what an arrival is told by. */
  arrivals: Arrival[];
}

interface Arrival { key: string; gate: OpenGate | undefined; hidden: boolean }

/** The one decision a job's own chat shows: its open gate, else its open question. Its other rows are other things to do. */
function shownInChat(rows: readonly NeedRow[], left: ReadonlySet<string>): ReadonlySet<string> {
  const out = new Map<string, NeedRow>();
  for (const r of rows) {
    const id = needRunId(r);
    if (id === null || !left.has(id) || (r.kind !== 'gate' && r.kind !== 'elicitation')) continue;
    if (r.kind === 'gate' || !out.has(id)) out.set(id, r);
  }
  return new Set([...out.values()].map((r) => r.key));
}

export function useChatNeeds(excludeRunIds: readonly string[]): ChatNeeds {
  const now = useNeedsClock();
  useSystemPoll();
  const runs = useKnownRuns();
  const runsFailed = useRunsReadFailed();
  const { mode, snapshot, healthError, snapshotError } = useSystemStore();
  const { unsure } = useSystemTrust(now);
  const ranked = mode === 'system' && snapshot?.ranked === true ? snapshot : null;
  const fold = mode === 'fallback' || (mode === 'system' && snapshot !== null && snapshot.ranked !== true);
  const { phase, rows: published } = useNeedsCount();
  const gates = useGateStore((s) => s.gates);
  const { awake, canSnooze, crewItems } = useAwakeNeeds(published, now, fold);
  const undone = useUnanswered(ranked);
  const failed = healthError !== null || snapshotError !== null;
  const retry = useCallback(async (): Promise<void> => {
    if (fold) refreshKnownRuns();
    await Promise.all([useSystemStore.getState().refresh({ force: true }), ...(fold ? [useNeedsSources.getState().load(0)] : [])]);
  }, [fold]);
  const out = excludeRunIds.join('\n');
  return useMemo(() => {
    const left = new Set(out === '' ? [] : out.split('\n'));
    const base = { now, runs, ranked, trusted: !unsure, canSnooze, crewItems, retry };
    if (ranked !== null) {
      const { several, single } = rankedSections(ranked.attention);
      const open = new Set(undone);
      // Only the item that IS that job's own decision: a cause it shares, or one with another name, is another thing.
      const hidden = (a: SystemAttention): boolean => { const id = ownGateRun(a); return !open.has(a) || (id !== null && a.id === `run:${id}` && left.has(id)); };
      const all = [...several, ...single];
      const items = all.filter((a) => !hidden(a));
      return {
        ...base, items, rows: [], total: items.length, phase: unsure ? 'partial' as const : 'complete' as const,
        arrivals: all.map((a) => ({ key: a.snooze?.key ?? `${a.id}@${a.interactionId ?? ''}@${a.waitedSince ?? ''}`, gate: undefined, hidden: hidden(a) })),
      };
    }
    const all = fold ? attentionRows(awake) : [];
    const mine = shownInChat(all, left);
    const rows = all.filter((r) => !mine.has(r.key));
    return {
      ...base, items: [], rows, total: needCount(rows),
      phase: !fold ? (failed ? 'partial' as const : 'loading' as const) : runsFailed || failed ? 'partial' as const : phase,
      arrivals: all.map((r) => ({ key: r.key, gate: r.kind === 'gate' ? gates[needRunId(r) ?? ''] : undefined, hidden: mine.has(r.key) })),
    };
  }, [now, runs, ranked, unsure, canSnooze, crewItems, retry, undone, out, fold, awake, phase, failed, runsFailed, gates]);
}

/**
 * The sentence a screen reader hears when something new starts to need the person: once per item (a new opening of the
 * same job's decision is new), never for what was there at the first settled read, and never for a count going down.
 */
export function useArrivalWords(needs: ChatNeeds): string {
  const { arrivals, phase } = needs;
  const from = needs.ranked !== null ? 'crew' : 'fold';
  const known = useRef<{ from: string; items: Map<string, OpenGate | undefined> } | null>(null);
  const [said, setSaid] = useState({ n: 0, words: '' });
  useEffect(() => {
    if (phase === 'loading') return;
    const before = known.current;
    known.current = { from, items: new Map(arrivals.map((a) => [a.key, a.gate ?? before?.items.get(a.key)])) };
    // The two lists name one thing differently: a change of list is a new start, not news.
    if (before === null || before.from !== from) return;
    const fresh = arrivals.filter((a) => {
      if (a.hidden) return false;
      if (!before.items.has(a.key)) return true;
      const was = before.items.get(a.key);
      return was !== undefined && a.gate !== undefined && was !== a.gate && !sameGateShown(was, a.gate);
    }).length;
    if (fresh > 0) setSaid((s) => ({ n: s.n + 1, words: fresh === 1 ? 'Something new needs you.' : `${fresh} new things need you.` }));
  }, [arrivals, phase, from]);
  // The same sentence twice in a row must still be a change for the live region.
  return said.words === '' ? '' : `${said.words}${said.n % 2 === 0 ? ' ' : ''}`;
}
