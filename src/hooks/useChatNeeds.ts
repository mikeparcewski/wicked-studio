import { useEffect, useMemo, useRef, useState } from 'react';
import type { SystemAttention, SystemSnapshot } from '../api/system.js';
import type { SessionView } from '../api/types.js';
import { attentionRows } from '../board/attention.js';
import { needRunId } from '../board/deskModel.js';
import { sameGateShown } from '../board/gateActions.js';
import { needCount } from '../board/needsQueue.js';
import type { NeedRow } from '../board/needsYou.js';
import { rankedSections } from '../board/rankedNeeds.js';
import { useGateStore, type OpenGate } from '../store/gates.js';
import { useNeedsCount } from '../store/needsCount.js';
import { useSystemStore } from '../store/systemSnapshot.js';
import { useAwakeNeeds } from './useAwakeNeeds.js';
import { useKnownRuns } from './useKnownRuns.js';
import { useNeedsClock } from './useNeedsRows.js';
import { useRankedNeeds } from './useRankedNeeds.js';

/**
 * What the chat's Needs you lists: the Desk's own list, chosen as the Desk chooses it (`DeskV2`'s inbox view). A ranked
 * crew's `attention[]` in the ranked page's order, or else the needs fold App publishes, without the snoozed rows, as the
 * inbox shows it. Never the two joined. Decisions and failures only: the set the "need you" number counts.
 */
export interface ChatNeeds {
  now: number;
  runs: readonly SessionView[];
  /** A ranked crew's list is the one shown; `null`: the fold's rows are. */
  ranked: SystemSnapshot | null;
  items: SystemAttention[];
  rows: NeedRow[];
  total: number;
  /** `loading`: no number may be said yet. `partial`: something could not be read, so the number is a floor. */
  phase: 'loading' | 'complete' | 'partial';
  canSnooze: boolean;
  crewItems: ReadonlyMap<string, { key: string; rank: number }>;
  /** Everything waiting, left-out runs included: what an arrival is told by. */
  arrivals: Arrival[];
}

interface Arrival { key: string; gate: OpenGate | undefined; hidden: boolean }

export function useChatNeeds(excludeRunIds: readonly string[]): ChatNeeds {
  const now = useNeedsClock();
  const runs = useKnownRuns();
  const ranked = useRankedNeeds();
  const { phase, rows: published } = useNeedsCount();
  // Which crew this is is not known yet: its ranked list may be on its way, so the fold is not shown before it.
  const asking = useSystemStore((s) => s.mode === 'unknown' && s.healthError === null);
  const gates = useGateStore((s) => s.gates);
  const { awake, canSnooze, crewItems } = useAwakeNeeds(published, now, ranked === null && !asking);
  const out = excludeRunIds.join('\n');
  return useMemo(() => {
    const left = new Set(out === '' ? [] : out.split('\n'));
    const base = { now, runs, ranked, canSnooze, crewItems };
    if (ranked !== null) {
      const { several, single } = rankedSections(ranked.attention);
      const hidden = (a: SystemAttention): boolean => a.runId != null && left.has(a.runId);
      const all = [...several, ...single];
      const items = all.filter((a) => !hidden(a));
      return {
        ...base, items, rows: [], total: items.length, phase: 'complete' as const,
        arrivals: all.map((a) => ({ key: `${a.id}@${a.waitedSince ?? ''}`, gate: undefined, hidden: hidden(a) })),
      };
    }
    const hidden = (r: NeedRow): boolean => { const id = needRunId(r); return id !== null && left.has(id); };
    const all = asking ? [] : attentionRows(awake);
    const rows = all.filter((r) => !hidden(r));
    return {
      ...base, items: [], rows, total: needCount(rows), phase: asking ? 'loading' as const : phase,
      arrivals: all.map((r) => ({ key: r.key, gate: r.kind === 'gate' ? gates[needRunId(r) ?? ''] : undefined, hidden: hidden(r) })),
    };
  }, [now, runs, ranked, canSnooze, crewItems, out, asking, awake, phase, gates]);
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
