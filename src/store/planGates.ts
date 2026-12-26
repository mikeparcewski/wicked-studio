import { gateInstance, type GateOpening } from '../board/gateContract.js';
import { useEffect } from 'react';
import { create } from 'zustand';
import { teamPlanApi } from '../api/teamPlan.js';
import { api } from '../api/client.js';
import { heldPlanGate, openPlanRow, planGateOf, savedPlanGate, type PlanGateView } from '../board/planModel.js';
import { useGateStore, type OpenGate } from './gates.js';

/**
 * The open plan gate of each run (D10 / D11), read off `GET /runs/:id/team`: whether the run
 * waits on its PLAN (not a unit), and what the person needs to decide it — score, band, the
 * score's reasons and what the floor added. `undefined` = not read yet; `null` = no plan gate
 * open (or the read failed / the daemon has no team surface).
 */
interface PlanGateStore {
  byRun: Record<string, PlanGateView | null | undefined>;
  /** The gate instance (`ord:receivedAt`, as `gateInstance`) open when each run's view was asked
   *  for; `null` = none was open. A draft is made only on a view read for the gate it answers (S10). */
  readFor: Record<string, string | null>;
}

export const usePlanGateStore = create<PlanGateStore>(() => ({ byRun: {}, readFor: {} }));

/** Whether a run's plan view was read for the gate instance open now (S10 codex r1/r2): only then may
 *  a draft be seeded from it — a successor gate never takes its predecessor's plan. */
export function planGateFresh(readFor: string | null | undefined, gate: GateOpening | undefined): boolean {
  const key = gateInstance(gate);
  return key !== null && readFor === key;
}

/** Whether a read for the gate instance open now is still on its way (codex r3): with a live gate,
 *  until a read made for that instance lands; with none known (a gate seen only by the team read),
 *  until any read lands — a landed read with no instance is not "still reading", it simply cannot key
 *  a draft. */
export function planGateReading(readFor: string | null | undefined, gate: GateOpening | undefined): boolean {
  const key = gateInstance(gate);
  return key === null ? readFor === undefined : readFor !== key;
}

/** Per run: the last read asked for, and the newest that has landed — an older read landing late
 *  changes nothing (its view and gate would be the predecessor's). */
const asked: Record<string, number> = {};
const landed: Record<string, number> = {};
// A late gate read can refine the prompt at the very same ordinal, timestamp
// and revision. Bind that text to the view without persisting it in store keys.
const readPrompt = new WeakMap<PlanGateView, string>();

export function planPromptChanged(cached: PlanGateView | null | undefined, gate: OpenGate | undefined): boolean {
  return cached != null && gate !== undefined && readPrompt.has(cached) && readPrompt.get(cached) !== gate.prompt;
}

/** A stale plan in the team log cannot turn a live delivery or consent into a
 *  plan decision. Older gate reads can omit the kind, but still name the run. */
function permitsPlan(runId: string, gate: OpenGate | undefined): boolean {
  return gate === undefined || (gate.runId === runId && gate.lifecycle === 'open'
    && (gate.gateKind === undefined || gate.gateKind === 'plan_approval'));
}

/** Re-read a run's team state for its open plan gate. */
export async function loadPlanGate(runId: string): Promise<void> {
  const open = useGateStore.getState().gates[runId];
  const key = gateInstance(open);
  const n = (asked[runId] ?? 0) + 1;
  asked[runId] = n;
  let view: PlanGateView | null = null;
  try {
    // The open gate's prompt names the plan Approve releases, floor steps included (rig 0.15.8).
    const team = await teamPlanApi.team(runId);
    if (permitsPlan(runId, open) && (team.runId === undefined || team.runId === runId) && team.ended !== true) {
      view = planGateOf(team, open);
    }
    // Two cases need the service's own copy of the plan: the run has no team bus, so this opening
    // was never recorded, or the events do not prove the steps of the one that waits (studio#1653).
    const unteamed = team.transport === 'none';
    const unrecorded = unteamed && team.rows.length === 0 && team.units.every(u => u.rows.length === 0);
    if (view === null && team.runId === runId && team.teamed && team.ended === false && (unteamed || openPlanRow(team) !== null) &&
      open?.runId === runId && open.gateKind === 'plan_approval' && open.lifecycle === 'open' &&
      open.gateSeq !== undefined && open.gateSeq > 0 && open.planRev !== undefined) {
      const { run } = await api.getRun(runId);
      // Re-read the decision after the run so a reopened gate cannot inherit the old plan.
      const gate = await api.getGate(runId);
      if (gate.runId === runId && gate.gateSeq === open.gateSeq && gate.planRev === open.planRev &&
        gate.ord === open.ord && gate.prompt === open.prompt && gateInstance(useGateStore.getState().gates[runId]) === key) {
        view = (unrecorded ? savedPlanGate(run, gate) : null) ?? heldPlanGate(team, run, gate);
      }
    }
  } catch {
    view = null;
  }
  // A response or an error for a displaced plan must not populate the new gate,
  // even if its replacement has yet to finish its own read.
  const current = useGateStore.getState().gates[runId];
  if (n < (landed[runId] ?? 0) || gateInstance(current) !== key || current?.prompt !== open?.prompt ||
      current?.runId !== open?.runId || current?.gateKind !== open?.gateKind || current?.lifecycle !== open?.lifecycle) return;
  landed[runId] = n;
  if (view && open) readPrompt.set(view, open.prompt);
  usePlanGateStore.setState((s) => ({ byRun: { ...s.byRun, [runId]: view }, readFor: { ...s.readFor, [runId]: key } }));
}

/**
 * The plan gate a run waits on, while `active` (the run is awaiting a human). A plan gate is
 * known from the live `awaitingHuman{gateKind:"plan_approval"}` frame at once, and from the team
 * read (a late join, a reload). Re-read whenever the run's open gate changes.
 */
export function usePlanGate(runId: string | null | undefined, active: boolean): {
  isPlanGate: boolean;
  /**
   * The gate's kind is not known yet: no live frame named it (a reload, a late join) and the team
   * read has not answered. Callers fail CLOSED on it — no steer path — until it resolves.
   */
  pending: boolean;
  view: PlanGateView | null;
  /** The view was read for the gate instance open now: a draft may be seeded from it. */
  fresh: boolean;
  /** A plan gate whose read for the open instance is still on its way: callers say so and wait. */
  reading: boolean;
} {
  const gate = useGateStore((s) => (runId ? s.gates[runId] : undefined));
  const cached = usePlanGateStore((s) => (runId ? s.byRun[runId] : undefined));
  // Block a cached plan immediately, even if a conflicting gate has the same
  // timestamp and ordinal. The new read below may not have landed yet.
  const promptChanged = planPromptChanged(cached, gate);
  const view = runId && permitsPlan(runId, gate) && !promptChanged
    && (gate?.planRev === undefined || cached == null || gate.planRev === cached.planRev) ? cached : null;
  const readFor = usePlanGateStore((s) => (runId ? s.readFor[runId] : undefined));
  const isPlanGate = gate?.gateKind === 'plan_approval' || (view !== undefined && view !== null);
  const gateKey = gateInstance(gate);
  useEffect(() => {
    if (!runId || !active) return;
    void loadPlanGate(runId);
  }, [runId, active, gateKey, gate?.runId, gate?.gateKind, gate?.lifecycle, gate?.prompt]);
  if (!runId || !active) return { isPlanGate: false, pending: false, view: null, fresh: false, reading: false };
  return {
    isPlanGate,
    pending: gate?.gateKind === undefined && view === undefined,
    view: view ?? null,
    fresh: !promptChanged && planGateFresh(readFor, gate),
    reading: isPlanGate && (promptChanged || planGateReading(readFor, gate)),
  };
}

/**
 * Whether a run's open gate is a plan gate, decided NOW: the live frame's kind, else the team
 * read (awaited when it has not answered yet). For a send that must not answer a plan gate with
 * steer text while its kind is still unknown.
 */
export async function isPlanGateNow(runId: string): Promise<boolean> {
  const kind = useGateStore.getState().gates[runId]?.gateKind;
  if (kind !== undefined) return kind === 'plan_approval';
  if (usePlanGateStore.getState().byRun[runId] === undefined) await loadPlanGate(runId);
  // A live frame that arrived during the read decides (codex r2: this read may have been dropped).
  const live = useGateStore.getState().gates[runId]?.gateKind;
  if (live !== undefined) return live === 'plan_approval';
  const view = usePlanGateStore.getState().byRun[runId];
  return view !== undefined && view !== null;
}
