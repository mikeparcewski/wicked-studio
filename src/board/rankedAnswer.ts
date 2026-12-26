import type { CoreEvent, SessionView } from '../api/types.js';
import type { SystemAttention, SystemSnapshot } from '../api/system.js';
import type { OpenGate } from '../store/gates.js';
import { classifyRowGate, listedRowChoices, type RowCardReason } from './questionRow.js';

/**
 * ANSWERING A RANKED CREW'S ITEM IN ITS ROW. Crew's `attention[]` says what waits; the gate store holds what can be
 * answered. A row offers an answer only when the two are provably the same OPENING of the same gate; in every other case
 * it keeps its link. Pure.
 *
 * What proves it. The item (one run's own open gate) and the snapshot's `runs[].gate` are one database row of crew's:
 * run, step, interaction and arrival agree. The loaded gate (`GET /runs/:id/gate`, never a live frame alone) agrees on
 * run, step, kind and the words. A gate asked again at the same step with the same words differs in its arrival, on
 * crew's clock in both reads:
 *  - the same arrival is the same row; or
 *  - crew served the gate from its live cache, whose time is the frame's and not the row's: then the two are a moment
 *    apart, the gate was open before the snapshot's reads began, and it carries its opening number (`gateSeq`), which
 *    the answer sends and crew refuses once that opening has closed.
 */
export const OPENING_CLOCK_MS = 5_000;

/** The run whose open gate this item is, and nothing else: one job, the item's own action opens that gate. */
export function ownGateRun(a: SystemAttention): string | null {
  const run = a.action?.kind === 'open-gate' ? a.action.target : '';
  return run !== '' && a.runId === run && (a.blockedRunIds ?? []).every((id) => id === run) ? run : null;
}

export function sameRankedOpening(a: SystemAttention, snapshot: SystemSnapshot, gate: OpenGate | undefined, arrivedAt: number | undefined): boolean {
  const run = ownGateRun(a);
  if (run === null || a.id !== `run:${run}` || gate === undefined || gate.runId !== run) return false;
  const row = snapshot.runs.find((r) => r.runId === run)?.gate ?? null;
  const ord = a.action?.ord ?? null;
  const since = a.waitedSince ?? null;
  if (row === null || ord === null || since === null || row.prompt === null) return false;
  if (row.ord !== ord || row.receivedAt !== since || row.interactionId !== (a.interactionId ?? null)) return false;
  if (gate.lifecycle !== 'open' || gate.actionsRead !== true || gate.ord !== ord) return false;
  if ((gate.gateKind ?? null) !== row.kind || gate.prompt.slice(0, 280) !== row.prompt || arrivedAt === undefined) return false;
  if (arrivedAt === since) return true;
  return gate.gateSeq !== undefined && Math.abs(arrivedAt - since) <= OPENING_CLOCK_MS
    && snapshot.tookMs != null && arrivedAt <= snapshot.checkedAt - snapshot.tookMs;
}

export type RankedAnswer =
  | { kind: 'answer'; gate: OpenGate }
  /** The row keeps its link; `why` in words when the decision itself is the reason, null when it is not known here. */
  | { kind: 'open'; why: string | null };

const WHY: Readonly<Record<RowCardReason | 'plan' | 'none', string | null>> = {
  plan: 'Read the plan first',
  deliver: 'It hands the work over',
  escalation: 'Look at the evidence first',
  retry: 'It has its own choices',
  team: 'The team paused',
  'free-text': 'It asks for words',
  choices: 'It has its own choices',
  none: 'It takes no answer right now',
  unknown: null,
};

export function rankedAnswer({ item, snapshot, view, gate, arrivedAt, events }: {
  item: SystemAttention;
  snapshot: SystemSnapshot;
  view: SessionView | undefined;
  gate: OpenGate | undefined;
  /** Crew's arrival time of the loaded gate (`crewArrivalOf`). */
  arrivedAt: number | undefined;
  /** The run's log; undefined while it is unread, or its read failed. */
  events: readonly CoreEvent[] | undefined;
}): RankedAnswer {
  if (view === undefined || gate === undefined || !sameRankedOpening(item, snapshot, gate, arrivedAt)) return { kind: 'open', why: null };
  if (gate.gateKind === 'plan_approval' || /^\s*Approve plan rev \d+/i.test(gate.prompt)) return { kind: 'open', why: WHY.plan };
  const cls = classifyRowGate({ runId: gate.runId, gate, units: view.units, events: events ?? null });
  if (cls.kind === 'card') return { kind: 'open', why: WHY[cls.reason] };
  // The log is not read: nothing here can rule an escalation out.
  if (cls.kind === 'checking') return { kind: 'open', why: null };
  if (gate.actions !== undefined && listedRowChoices(gate.actions) === null) return { kind: 'open', why: gate.actions.length === 0 ? WHY.none : WHY.choices };
  return { kind: 'answer', gate };
}
