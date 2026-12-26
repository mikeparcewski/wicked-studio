import { useMemo } from 'react';
import { create } from 'zustand';
import type { SystemAttention, SystemSnapshot } from '../api/system.js';
import { useGateActionStore, type GateActionState } from '../board/gateActions.js';
import { ownGateRun, sameRankedOpening } from '../board/rankedAnswer.js';
import { crewArrivalOf, useGateStore } from './gates.js';
import { useSystemStore } from './systemSnapshot.js';

/**
 * The ranked items a person has just answered on this page, so their rows leave at once in every list and not with the
 * next /system read. Exactly the item that was answered is held (its id, action, step, interaction, arrival and opening number): any other item
 * of the same job shows, a new decision included. It comes back when the answer is undone, dropped or refused, and also when a list crew was asked
 * for AFTER the answer landed still has it: work is never hidden past crew's own word.
 */
interface Answered {
  item: ItemKey;
  /** When the answer landed (this browser's clock); null while it can still be undone. */ at: number | null;
}
/** What makes a listed item that item: its cause, what its action opens, and the opening it was listed for. */
interface ItemKey { id: string; opens: string | null; ord: number | null; interactionId: string | null; since: number | null; seq: number | null }
const keyOf = (a: SystemAttention, snapshot: SystemSnapshot): ItemKey => ({
  id: a.id, opens: a.action === null ? null : `${a.action.kind}:${a.action.target}`, ord: a.action?.ord ?? null, interactionId: a.interactionId ?? null, since: a.waitedSince ?? null,
  seq: snapshot.runs.find((r) => r.runId === a.runId)?.gate?.gateSeq ?? null,
});
const sameItem = (a: ItemKey, b: ItemKey): boolean => a.id === b.id && a.opens === b.opens && a.ord === b.ord && a.interactionId === b.interactionId
  && a.since === b.since && (a.seq === null || b.seq === null || a.seq === b.seq);
export const useAnsweredNeeds = create<{ byRun: Readonly<Record<string, Answered>> }>(() => ({ byRun: {} }));

const pending = (g: GateActionState | undefined): boolean => g !== undefined && (g.queued || g.busy || g.answered !== null);
const put = (runId: string, a: Answered | null): void => useAnsweredNeeds.setState((s) => {
  const byRun = { ...s.byRun };
  if (a === null) delete byRun[runId]; else byRun[runId] = a;
  return { byRun };
});

useGateActionStore.subscribe((now, before) => {
  if (now.byGate === before.byGate) return;
  const system = useSystemStore.getState();
  for (const runId of new Set([...Object.keys(now.byGate), ...Object.keys(before.byGate)])) {
    const is = now.byGate[runId];
    const was = before.byGate[runId];
    if (is === was) continue;
    if (pending(is) && !pending(was)) {
      const snap = system.mode === 'system' ? system.snapshot : null;
      const gate = useGateStore.getState().gates[runId];
      const item = snap?.attention.find((a) => sameRankedOpening(a, snap, gate, crewArrivalOf(runId)));
      if (snap !== null && item !== undefined) put(runId, { item: keyOf(item, snap), at: null });
    } else if (!pending(is) && pending(was) && was?.answered == null) {
      if (useAnsweredNeeds.getState().byRun[runId] !== undefined) put(runId, null);
    }
    if (is?.answered != null && was?.answered == null && system.mode === 'system') {
      const held = useAnsweredNeeds.getState().byRun[runId];
      if (held !== undefined) put(runId, { ...held, at: Date.now() });
      // Crew's list has moved: read it again, as after a snooze (NeedsRanked).
      void system.refresh({ force: true });
    }
  }
});

/** The items still to do: crew's list without what was answered here a moment ago. */
export function useUnanswered(snapshot: SystemSnapshot | null): SystemAttention[] {
  const byRun = useAnsweredNeeds((s) => s.byRun);
  const askedAt = useSystemStore((s) => s.snapshotAskedAt);
  return useMemo(() => snapshot === null ? [] : snapshot.attention.filter((a) => {
    const run = ownGateRun(a);
    const held = run === null ? undefined : byRun[run];
    return held === undefined || !sameItem(held.item, keyOf(a, snapshot)) || (held.at !== null && askedAt !== null && askedAt > held.at);
  }), [snapshot, byRun, askedAt]);
}
