import { useEffect, useMemo } from 'react';
import { splitSnoozed, type SnoozedRow } from '../board/deskSnooze.js';
import type { NeedRow } from '../board/needsYou.js';
import { useDeskSnoozes } from '../store/deskSnoozes.js';
import { useCrewHolds, useCrewSnoozeItems } from './useCrewHolds.js';

/**
 * The needs rows a person sees now and the ones snoozed, as the Desk's inbox splits them (crew#1124, studio#1430).
 * The snoozes are read when the surface opens. `enabled: false` (the chat, when a ranked crew holds its own snoozes
 * back) reads nothing.
 */
export function useAwakeNeeds(allRows: readonly NeedRow[], now: number, enabled = true): {
  awake: NeedRow[];
  snoozed: SnoozedRow[];
  /** The daemon keeps snoozes and they were read. */
  canSnooze: boolean;
  /** The runs whose gate snoozes with crew's own key. */
  crewItems: ReadonlyMap<string, { key: string; rank: number }>;
} {
  const snoozes = useDeskSnoozes();
  const loadSnoozes = snoozes.load;
  useEffect(() => { if (enabled) void loadSnoozes(); }, [enabled, loadSnoozes]);
  // A failed read hides nothing and offers nothing; it is tried again on the inbox's next minute.
  const retrySnoozesAt = enabled && snoozes.phase === 'failed' ? now : null;
  useEffect(() => { if (retrySnoozesAt !== null) void loadSnoozes(); }, [retrySnoozesAt, loadSnoozes]);
  // studio#1430: a run a ranked crew holds back for a snooze is snoozed here too, so the inbox counts what /needs counts.
  const crewItems = useCrewSnoozeItems();
  const held = useCrewHolds(now);
  const split = useMemo(() => splitSnoozed(allRows, snoozes.byKey, now, held), [allRows, snoozes.byKey, now, held]);
  return { ...split, canSnooze: snoozes.phase === 'ready', crewItems };
}
