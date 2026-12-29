import { create } from 'zustand';
import { api } from '../api/client.js';
import { ApiError, apiWire } from '../api/errors.js';
import { qeRefusalOf } from './qeRefusal.js';
import { isDeliveriesFrozen } from '../api/deliveryFreeze.js';
import { useDeliveryFreezeStore } from '../store/deliveryFreeze.js';
import type { GateDecision, GateInfo, SessionView } from '../api/types.js';
import { jobTitle, plainGateQuestion } from './deskWords.js';
import type { LaunchPlan } from '../api/teamPlan.js';
import { sessionPath } from './sessionModel.js';
import { PLAN_UNSEEN_TEXT, seenPlanRev } from './planRevBinding.js';
import { beginGateRead, doneRecheck, gateFromInfo, gateGen, hasNoGate, needsRecheck, useGateStore, type GateReadTicket, type OpenGate } from '../store/gates.js';
import { recordShown } from '../store/gateDiffSeen.js';
import { useMembershipStore } from '../store/membership.js';
import {
  cancelDecision, decisionSent, describeDecision, dropOutdatedNotes, onDecisionTestReset, queueDecision, reportDecision, restoreNote, runOfKey,
  type DeliverTarget, useUndoQueue,
} from './undoQueue.js';

/**
 * The gate a decision answers (`GateDecision.ord`, wicked-crew-api-types 0.44.0 / crew#681): the
 * daemon answers 409 `gate_changed` when it is no longer the open gate and 409 `gate_unknown` when
 * it cannot tell. Crew bundles this dist, so the two ship together: the key is always sent when
 * the gate is known. Local until studio pins api-types ≥ 0.44.0 — then this is plain `GateDecision`.
 * (studio#1493, api-types 0.231.0 `GateDecision.gateSeq`) and the OPENING it answers, when the daemon named one.
 */
type GateDecisionWire = GateAnswer & { ord?: number; gateSeq?: number };

/**
 * A gate decision as studio composes it: the pinned `GateDecision`, plus `plan` — approve a
 * `plan_approval` gate WITH AN EDITED PLAN (api-types 0.47.0, DES-TEAMING-002 T3; D11). Local
 * until studio pins an api-types that carries `GateDecision.plan`.
 */
export type GateAnswer = GateDecision & { plan?: LaunchPlan };

/**
 * The ONE gate-decision implementation (DES-FEEDBACK-002 §2.3, slice H): the
 * GateChip's buttons, the palette's Approve/Reject verbs, and the triage keys
 * (`a`/`r`) all answer a gate through `decideGate` — same POST, same
 * double-submit guard, same §3.3 in-flight/error contract. Extracted from
 * `GateChip.tsx` so a keyboard answer and a mouse answer are literally the same
 * action, not two implementations that happen to agree today.
 *
 * State is keyed by run id and RESET whenever a new gate arrives for that run
 * (the gate-store subscription below): a LATER gate on the same run is a fresh
 * decision with fresh state — `answered` for the first gate must never block
 * the second — while the answered line survives the immediate local prune of
 * the gate it answered (`clearGate`) until the daemon's frame moves the run.
 */

/** One-shot focus intent for the thread's gate card, read by the retired gate card.
 *  (Lives here so the chip, the palette, and the triage cursor share it without
 *  a component-module cycle; `GateChip` re-exports it for its old importers.) */
export const GATE_HASH = '#gate';

/** The undo-queue key for a run's gate decisions (`board/undoQueue.ts` module note). */
export const gateKeyOf = (runId: string): string => `gate:${runId}`;

export interface GateActionState {
  /** Committed but inside the undo window (wave 2a): nothing sent yet, Undo still possible. */
  queued: boolean;
  /** A POST is in flight — the §3.3 "answering…" state. */
  busy: boolean;
  /** The decision landed; the run is advancing (the chip's terminal line). */
  answered: 'approved' | 'rejected' | null;
  /** The plan revision the answer was for (a plan answer carries `planRev`), so a newer revision on record retires it (G20, C81). */
  answeredPlanRev?: number | undefined;
  /** The named failure, adjacent to the still-enabled controls (§3.3). */
  error: string | null;
  /** The failure is crew's refusal BECAUSE QE acceptance is required (409 `qe_acceptance_required`):
   *  the card shows the QE warning (why, and the way to the setting) instead of the bare line. */
  qeRefusal?: true | undefined;
  /** crew's own sentence for a QE refusal (Technical details only). */
  errorDetail?: string | undefined;
  /** The sent answer's receipt: kind tells RunBlock which component to keep mounted; chosenLabel
   *  and sentAt give GateRow its fold line on remount. Cleared when a new gate arrives. */
  receipt: { kind: 'plan' | 'deliver' | 'row'; chosenLabel: string; sentAt: number } | null;
}

export const IDLE_GATE_ACTION: GateActionState = { queued: false, busy: false, answered: null, error: null, receipt: null };

/** No failure on record (a new attempt starts clean). */
const NO_ERROR = { error: null, qeRefusal: undefined, errorDetail: undefined } as const;

interface GateActionsStore {
  byGate: Record<string, GateActionState>;
}

export const useGateActionStore = create<GateActionsStore>(() => ({ byGate: {} }));

/**
 * studio#606 (3): while a gate answer is IN FLIGHT (past its undo window, the POST sent and not yet
 * answered), leaving the page asks first. The undo window itself stays unguarded on purpose (a
 * decision the operator could not see land must not land — `undoQueue.ts`), and the POST is sent
 * with `keepalive`, so this is a warning, never a flush.
 */
export function answerInFlight(): boolean {
  return Object.values(useGateActionStore.getState().byGate).some((g) => g.busy);
}
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (!answerInFlight()) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

onDecisionTestReset(() => useGateActionStore.setState({ byGate: {} }));

function patch(runId: string, part: Partial<GateActionState>): void {
  useGateActionStore.setState((s) => ({
    byGate: { ...s.byGate, [runId]: { ...(s.byGate[runId] ?? IDLE_GATE_ACTION), ...part } },
  }));
}

export interface GateInstance { ord: number; receivedAt?: number; gateSeq?: number }

const sameInstance = (a: GateInstance, b: GateInstance): boolean =>
  a.ord === b.ord && (a.receivedAt === undefined || b.receivedAt === undefined || a.receivedAt === b.receivedAt)
  // studio#1493: two openings of one gate are two instances.
  && (a.gateSeq === undefined || b.gateSeq === undefined || a.gateSeq === b.gateSeq);

function differentOpenGate(runId: string, instance: GateInstance | undefined): boolean {
  const open = useGateStore.getState().gates[runId];
  return open !== undefined && instance !== undefined && !sameInstance(open, instance);
}

// A late GET can spell out the two default answers omitted on the live frame.
function sameChoices(a: OpenGate['choices'] = ['approve', 'reject'], b: OpenGate['choices'] = ['approve', 'reject']): boolean {
  return a === b || (a !== null && b !== null && a.length === b.length && a.every((v, i) => v === b[i]));
}

// A live frame can precede the GET that first names its opening or plan revision.
// Retain that first evidence for the lifetime of the snapshots. Otherwise a card
// shown before revision 3 could also match revision 4 at the same ordinal and time.
type GateEvidence = { gateSeq: number | undefined; planRev: number | undefined };
const evidence = new WeakMap<OpenGate, GateEvidence>();
function sameEvidence(a: OpenGate, b: OpenGate): boolean {
  const left = evidence.get(a) ?? a;
  const right = evidence.get(b) ?? b;
  return (left.gateSeq === undefined || right.gateSeq === undefined || left.gateSeq === right.gateSeq)
    && (left.planRev === undefined || right.planRev === undefined || left.planRev === right.planRev);
}

/** A rendered decision (including a spoken Confirm) belongs to the opening it showed.
 *  The browser can receive two frames for the same step in one clock tick. */
export function sameGateShown(shown: OpenGate, open: OpenGate | undefined): boolean {
  return open !== undefined && open.runId === shown.runId && open.lifecycle === 'open' && shown.lifecycle === 'open'
    && open.ord === shown.ord && open.receivedAt === shown.receivedAt && sameEvidence(shown, open)
    && open.gateKind === shown.gateKind && open.prompt === shown.prompt
    && sameChoices(open.choices, shown.choices);
}

function refuseMovedGate(runId: string, instance: GateInstance | undefined, shown?: OpenGate): boolean {
  if (instance === undefined) return false;
  const open = useGateStore.getState().gates[runId];
  if (open?.runId === runId && !differentOpenGate(runId, instance) && (shown === undefined || sameGateShown(shown, open))) return false;
  reportDecision('not-sent', `Not sent: the gate on ${gateLabel(runId)} has moved on since you answered it.`, { keys: [gateKeyOf(runId)] });
  return true;
}

// A gate ARRIVING for a run (first sight, a new ord, or the same ord asked again — a new gate
// INSTANCE, studio#439) is a fresh question — drop any stale decision state so the fresh gate is
// answerable. The answered state an OPEN decision leaves behind survives its own `clearGate` prune
// (removal is not arrival), which is what keeps "approved · advancing…" on the chip until the
// daemon's frame moves the run. Re-reading the SAME instance (same ord and receivedAt) is not an
// arrival.
useGateStore.subscribe((state, prev) => {
  if (state.gates === prev.gates) return;
  for (const [runId, gate] of Object.entries(state.gates)) {
    const before = prev.gates[runId];
    if (before === undefined || before === gate || !sameGateShown(before, gate)) continue;
    const known = evidence.get(before) ?? { gateSeq: before.gateSeq, planRev: before.planRev };
    known.gateSeq ??= gate.gateSeq;
    known.planRev ??= gate.planRev;
    evidence.set(before, known);
    evidence.set(gate, known);
  }
  // Wave 2a round 3: a QUEUED decision is about one gate. If that gate leaves (answered elsewhere,
  // the run moved on) or is replaced by a new one (a new ord, or the same ord asked again), the
  // decision is dropped unsent — before the stale-state reset below re-arms the run's controls for
  // whatever is open now.
  for (const [runId, w] of watched) {
    if (w.ord === undefined) continue;
    const now = state.gates[runId];
    if (now === undefined) {
      cancelDecision(w.id, `Not sent: the gate on ${gateLabel(runId)} was answered elsewhere or the run moved on.`);
    } else if (now.ord !== w.ord) {
      cancelDecision(w.id, `Not sent: a new gate opened on ${gateLabel(runId)} — your decision was for the one before it.`);
    } else if ((w.at !== undefined && now.receivedAt !== w.at) || (w.shown !== undefined && !sameGateShown(w.shown, now))) {
      cancelDecision(w.id, `Not sent: the gate on ${gateLabel(runId)} was asked again — your decision was for the one before it.`);
    }
  }
  // A note handed back by Undo (or just now, by a cancel above) was written for one opening: a replaced one drops it.
  dropOutdatedNotes((shown) => shown.some((g) => state.gates[g.runId] !== undefined && !sameGateShown(g, state.gates[g.runId])));
  const stale = Object.entries(state.gates)
    .filter(([runId, gate]) => {
      const before = prev.gates[runId];
      return before === undefined || !sameInstance(before, gate);
    })
    .map(([runId]) => runId)
    .filter((runId) => useGateActionStore.getState().byGate[runId] !== undefined);
  if (stale.length === 0) return;
  useGateActionStore.setState((s) => {
    const byGate = { ...s.byGate };
    for (const runId of stale) delete byGate[runId];
    return { byGate };
  });
});

/**
 * Answer a gate — `{approve:true}`, or `{approve:false, amend?}` where the
 * optional amend is the reject note the daemon's gate audit durably records
 * (§2.3 wire honesty).
 *
 * Wave 2a: the decision is QUEUED for the undo window (`undoQueue.ts`), never
 * POSTed on the spot — its inline Undo can take it back, and closing the tab
 * inside the window sends nothing. The returned promise settles when the
 * decision is sent (or undone).
 *
 * Guards double submission exactly as the chip always has: a second call while
 * the first is queued, in flight, or landed is dropped rather than sent (a
 * re-sent decision is a 409 at best and a second, unintended decision at
 * worst). On failure the error is named in the shared state and the controls
 * stay live — calling again is the retry.
 */
export function decideGate(runId: string, decision: GateDecision): Promise<void> {
  // Errors are already named in the shared state (the chip renders them).
  return commitGateDecision(runId, decision).then(() => undefined, () => undefined);
}

/** How a committed decision ended: it went out; the operator undid it; the world
 *  cancelled it (its gate left or changed while queued); or the double-submit guard
 *  dropped it (already queued, in flight, or answered). Every outcome but `sent` and
 *  `undone` also reports a visible notice (`undoQueue` results) — never silent. */
export type DecisionOutcome = 'sent' | 'undone' | 'cancelled' | 'dropped';

/** Queued decisions watching their gate: run id → the decision's queue id and the gate instance
 *  (ord, and `receivedAt` — the same ord asked again is another gate, studio#439). */
const watched = new Map<string, { id: number; ord: number | undefined; at?: number; shown?: OpenGate }>();

/** Each run's work, in the Desk's words (`plainRunTitle`), as the one run list last read it
 *  (`useRuns` writes it; studio#443). Module state: the notices are made outside React. */
const workTitles = new Map<string, string>();

/** Replace the run → work-title mirror from a fresh run list. */
export function rememberWorkTitles(runs: readonly SessionView[]): void {
  workTitles.clear();
  for (const v of runs) {
    const title = jobTitle(v.session).trim();
    if (title !== '') workTitles.set(v.session.id, title);
  }
}

/** Whether the run list has read this run: what kind of run it is (a job, a chat's answer) is known from then on. */
export function runWasRead(runId: string): boolean {
  return workTitles.has(runId);
}

/**
 * The gate in words, for the undo notice and the sent / not-sent reports (studio#443): what is
 * being answered, about which piece of work — "the plan for “Fix the double charge”", "the
 * hand-over of “…”", "the review for “…”" — never the run id.
 */
/** The job a run is, in its own words ("“Fix the double charge”"), else where it is ("a run in beta", "this run"). */
export function jobLabel(runId: string): string {
  const title = workTitles.get(runId);
  if (title !== undefined) return `“${title}”`;
  const name = useMembershipStore.getState().projectNameByRun[runId];
  return name !== undefined && name !== '' ? `a run in ${name}` : 'this run';
}

export function gateLabel(runId: string): string {
  const title = workTitles.get(runId);
  const gate = useGateStore.getState().gates[runId];
  if (title !== undefined) {
    const prompt = gate?.prompt ?? '';
    if (gate?.gateKind === 'plan_approval' || /^\s*Approve plan rev \d+/i.test(prompt)) return `the plan for “${title}”`;
    if (gate?.gateKind === 'deliver' || /^\s*Approve delivery\b/i.test(prompt)) return `the hand-over of “${title}”`;
    // Any other gate: its question's noun ("Approve the review" → "the review for “…”"), when it has one.
    // The question's own "?" is not part of the noun ("Approve the schema change?" → "the schema change for …").
    const noun = gate === undefined ? undefined : /^Approve the ([^:()?]+?)\??\s*$/.exec(plainGateQuestion(gate.prompt, gate.gateKind))?.[1];
    return noun !== undefined ? `the ${noun} for “${title}”` : `“${title}”`;
  }
  // Before the run list has the run (or it has no words): the project, else "this run" — never
  // the id, which stays under technical details (studio#443, codex).
  const name = useMembershipStore.getState().projectNameByRun[runId];
  return name !== undefined && name !== '' ? `a run in ${name}` : 'this run';
}

/** True while `runId` has a decision queued, in flight, or landed — peek, triage and batch skip it. */
export function isDecisionPending(runId: string): boolean {
  const cur = useGateActionStore.getState().byGate[runId];
  return cur !== undefined && (cur.queued || cur.busy || cur.answered !== null);
}

/** Watch `runIds`' gates for a queued decision `id` (the batch's path): capture each open gate's
 *  ord now; a gate that leaves or changes before the send cancels the decision. Returns the ords. */
export function watchDecision(id: number, runIds: readonly string[]): Record<string, number | undefined> {
  const ords: Record<string, number | undefined> = {};
  for (const runId of runIds) {
    const gate = useGateStore.getState().gates[runId];
    ords[runId] = gate?.ord;
    watched.set(runId, { id, ord: gate?.ord, ...(gate !== undefined ? { at: gate.receivedAt, shown: gate } : {}) });
  }
  return ords;
}

/** Stop watching (the decision was sent, undone, or cancelled). */
export function unwatchDecision(runIds: readonly string[]): void {
  for (const runId of runIds) watched.delete(runId);
}

/** The notice for a decision the double-submit guard refused. */
function dropNotice(runId: string, cur: GateActionState): string {
  const state = cur.queued ? 'is waiting to send (undo it where you made it)' : cur.busy ? 'is being sent' : 'was already sent';
  return `Not sent: ${gateLabel(runId)} already has a decision that ${state}.`;
}

/**
 * THE decision path, for callers that own their own UI around it (the thread's
 * gate card, the dashboard, the steer composer, the reassign control, the unit
 * detail): queue behind the undo window, then send. Resolves with the outcome;
 * REJECTS with the named error when the POST fails, so a caller keeps its
 * error line. Side effects that assume the decision landed belong behind
 * `outcome === 'sent'`.
 */
export function commitGateDecision(
  runId: string, decision: GateAnswer, opts: {
    deliver?: DeliverTarget | null;
    notice?: { preview: string; sent: string };
    /** Gate kind and chosen label for the receipt stored in GateActionState (Rule 5: remount). */
    receipt?: { kind: 'plan' | 'deliver' | 'row'; chosenLabel: string };
    /** What the answer IS when the wire carries it as a plain approve (a Retry): words only, never sent. The Undo
     *  headline says "Retrying" and its result "Retried", not "Approving" / "Approved" (G20, C61). */
    says?: string;
    /** The gate instance the decision was made on, when the caller showed it earlier (a voice Confirm card): the
     *  decision is refused unsent ('cancelled') unless the run's gate is still that instance, and that instance's
     *  ord is the one sent (codex on #937: a stale card otherwise answered the CURRENT gate, delivery included). */
    expect?: OpenGate | { ord: number; receivedAt: number };
  } = {},
): Promise<DecisionOutcome> {
  const cur = useGateActionStore.getState().byGate[runId] ?? IDLE_GATE_ACTION;
  if (cur.queued || cur.busy || cur.answered !== null) {
    reportDecision('not-sent', dropNotice(runId, cur), { keys: [gateKeyOf(runId)] });
    return Promise.resolve('dropped');
  }
  const gateNow = useGateStore.getState().gates[runId];
  const ord = opts.expect?.ord ?? decision.ord ?? gateNow?.ord;
  const at = opts.expect?.receivedAt ?? (gateNow?.ord === ord ? gateNow?.receivedAt : undefined);
  // studio#1493: the opening of the gate the person decided on, bound now (before the undo window): the store's gate
  // when it is that instance. crew refuses the answer (409 gate_changed) once that opening has closed.
  const seq = gateNow !== undefined && ord !== undefined && gateNow.ord === ord && (at === undefined || gateNow.receivedAt === at) ? gateNow.gateSeq : undefined;
  const instance = ord === undefined ? undefined : { ord, ...(at !== undefined ? { receivedAt: at } : {}), ...(seq !== undefined ? { gateSeq: seq } : {}) };
  const shown = opts.expect !== undefined && 'prompt' in opts.expect ? opts.expect : undefined;
  if ((opts.expect !== undefined || decision.ord !== undefined) && refuseMovedGate(runId, instance, shown)) return Promise.resolve('cancelled');
  // DES-CATALOG-002: a run launched from a chat proposal takes a plan answer only with the revision the person was
  // shown, bound here at the moment they decided (never the newest one at send time).
  const rev = seenPlanRev(runId, decision);
  if (rev === null) {
    reportDecision('not-sent', PLAN_UNSEEN_TEXT, { keys: [gateKeyOf(runId)] });
    return Promise.resolve('cancelled');
  }
  if (rev !== undefined) decision = { ...decision, planRev: rev };
  // studio#1170: a plan gate's list says each answer names the held revision (reject included). A run that was not started
  // from a chat proposal has no shown revision on record; the gate read's own (the plan this card drew) is it.
  else if (decision.planRev === undefined) {
    const open = useGateStore.getState().gates[runId];
    if (open?.gateKind === 'plan_approval' && open.planRev !== undefined && open.actions?.some((a) => a.needsPlanRev === true)) {
      decision = { ...decision, planRev: open.planRev };
    }
  }
  patch(runId, { queued: true, ...NO_ERROR });
  // studio#368: a deliver gate's approve pushes — the host names the branch and repo when it knows
  // them; any other caller (palette, triage keys) still gets the push line off the gate's kind.
  const deliver = opts.deliver ?? (useGateStore.getState().gates[runId]?.gateKind === 'deliver' ? { branch: null, repo: null } : null);
  // ASK-S2: a card whose answers are not the wire's verbs (Not now = approve-with-amend, End = reject)
  // names the notice in its own words.
  const described = describeDecision(decision, 1, deliver);
  const verb = described.verb;
  const preview = opts.notice?.preview ?? (opts.says === 'retry' && decision.approve && (decision as { action?: string }).action === undefined
    ? 'The step runs again on the same helper; the run does not move on.' : described.preview);
  const label = gateLabel(runId);
  const amend = decision.amend ?? null;
  // Undo gives the person's words back: the note, or (DES-RULE-CHECK-001) a rule skip's reason, which rides
  // `skipRules` and never `amend`.
  const skips = (decision as { skipRules?: Array<{ reason?: unknown }> }).skipRules;
  const words = amend ?? (typeof skips?.[0]?.reason === 'string' ? skips[0].reason : null);
  const wordsFor = shown ?? gateNow;
  const giveBack = (): void => { if (words !== null) restoreNote(runId, words, wordsFor === undefined ? undefined : [wordsFor]); };
  return new Promise<DecisionOutcome>((resolve, reject) => {
    const id = queueDecision({
      verb,
      runIds: [runId],
      keys: [gateKeyOf(runId)],
      preview,
      label,
      amend,
      ...((decision as { action?: string }).action !== undefined ? { action: (decision as { action?: string }).action }
        : opts.says !== undefined ? { action: opts.says } : {}),
      commit: async () => {
        watched.delete(runId);
        patch(runId, { queued: false });
        const decidedAt = Date.now();
        const error = await sendGateDecision(runId, ord === undefined ? decision : { ...decision, ord, ...(seq !== undefined ? { gateSeq: seq } : {}) }, instance);
        if (error === null) {
          // studio#244: the diff this gate showed is now the operator's last review of the run.
          recordShown(runId, ord, at, decidedAt);
          // The answered gate is cleared by now: one that is open is a newer one, and the receipt is not its.
          if (opts.receipt !== undefined && useGateStore.getState().gates[runId] === undefined) {
            patch(runId, { receipt: { ...opts.receipt, sentAt: Date.now() } });
          }
          reportDecision('sent', opts.notice?.sent ?? decisionSent(decision, label, opts.says), { keys: [gateKeyOf(runId)] });
          resolve('sent');
        } else {
          // Refused: the words come back for the opening they were written for, unless a newer one is open by now.
          const open = useGateStore.getState().gates[runId];
          if (wordsFor === undefined || open === undefined || sameGateShown(wordsFor, open)) giveBack();
          const reread = rereads.get(runId);
          if (words !== null && wordsFor !== undefined && reread !== undefined) void keepWords(runId, words, wordsFor, reread);
          reportDecision('failed', `Not sent: ${label} — ${error}`, { keys: [gateKeyOf(runId)], qe: useGateActionStore.getState().byGate[runId]?.qeRefusal === true });
          reject(new Error(error));
        }
      },
      onUndo: () => {
        watched.delete(runId);
        patch(runId, { queued: false });
        giveBack();
        resolve('undone');
      },
      onCancel: () => {
        watched.delete(runId);
        patch(runId, { queued: false });
        giveBack();
        resolve('cancelled');
      },
    });
    watched.set(runId, { id, ord, ...(at !== undefined ? { at } : {}), ...(gateNow !== undefined ? { shown: gateNow } : {}) });
  });
}

/**
 * studio#480: "move this unit to <seat> and retry" from an escalation gate as ONE decision. crew's
 * `POST /runs/:id/reassign` on an `awaiting_human` run approves the gate and reassigns the cursor
 * unit in one call, refusing a seat outside the run's pool BEFORE it approves — so a refused move
 * leaves the gate open and the card that asked it on screen. Same undo window, same per-gate state
 * (no double submit with another approve path), and a refusal is also said as a notice.
 */
export function commitGateReassign(runId: string, cli: string, seatLabel: string, note?: string, expect?: GateInstance | OpenGate): Promise<DecisionOutcome> {
  const cur = useGateActionStore.getState().byGate[runId] ?? IDLE_GATE_ACTION;
  if (cur.queued || cur.busy || cur.answered !== null) {
    reportDecision('not-sent', dropNotice(runId, cur), { keys: [gateKeyOf(runId)] });
    return Promise.resolve('dropped');
  }
  if (refuseMovedGate(runId, expect, expect !== undefined && 'prompt' in expect ? expect : undefined)) return Promise.resolve('cancelled');
  patch(runId, { queued: true, ...NO_ERROR });
  const label = gateLabel(runId);
  const gateNow = useGateStore.getState().gates[runId];
  const ord = expect?.ord ?? gateNow?.ord;
  // studio#1493: the opening the move answers (the store's gate, when it is the one the card showed).
  const seq = gateNow !== undefined && ord !== undefined && !differentOpenGate(runId, expect ?? gateNow) && gateNow.ord === ord ? gateNow.gateSeq : undefined;
  return new Promise<DecisionOutcome>((resolve, reject) => {
    const id = queueDecision({
      verb: 'approve',
      runIds: [runId],
      keys: [gateKeyOf(runId)],
      preview: `the retry moves to ${seatLabel}`,
      label,
      commit: async () => {
        watched.delete(runId);
        patch(runId, { queued: false, busy: true });
        try {
          await api.reassignRun(runId, cli, note, ord, seq);
          patch(runId, { busy: false });
          // studio#1121: a newer gate that opened while the move was on its way is not the one it answered.
          const after = useGateStore.getState().gates[runId];
          if (after === undefined || (gateNow !== undefined ? sameGateShown(gateNow, after) : !differentOpenGate(runId, expect))) {
            patch(runId, { answered: 'approved', receipt: { kind: 'row', chosenLabel: seatLabel, sentAt: Date.now() } });
            useGateStore.getState().clearGate(runId);
          }
          reportDecision('sent', `Moved ${label} to ${seatLabel}; the retry runs there.`, { keys: [gateKeyOf(runId)] });
          resolve('sent');
        } catch (e) {
          // studio#1121: crew refused the move because the gate it named is no longer the open one: nothing moved. The
          // open gate is read again, so its card shows, with crew's words.
          if (gateMovedCode(e) !== null) {
            patch(runId, { busy: false });
            await refreshGate(runId);
          }
          const failed = failureOf(e);
          const why = failed.error;
          patch(runId, { busy: false, ...failed });
          void showQuestionNow(runId, e, failed);
          reportDecision('failed', `Not moved: ${label} — ${why}`, { keys: [gateKeyOf(runId)], qe: failed.qeRefusal === true });
          reject(new Error(why));
        }
      },
      onUndo: () => { watched.delete(runId); patch(runId, { queued: false }); resolve('undone'); },
      onCancel: () => { watched.delete(runId); patch(runId, { queued: false }); resolve('cancelled'); },
    });
    watched.set(runId, { id, ord: gateNow?.ord, ...(gateNow !== undefined ? { at: gateNow.receivedAt, shown: gateNow } : {}) });
  });
}

/**
 * The SEND half — the one `POST /runs/:id/gate` every studio gate decision goes
 * through once its undo window has closed (`decideGate` above, the batch
 * fan-out). Same double-submit guard: a call while a POST is open, or after it
 * landed, is dropped.
 */
export async function sendGateDecision(runId: string, decision: GateDecisionWire, instance?: GateInstance): Promise<string | null> {
  const cur = useGateActionStore.getState().byGate[runId] ?? IDLE_GATE_ACTION;
  if (cur.busy || cur.answered !== null) return 'not sent — already answered or still in flight';
  // A read can name the opening during Undo. Carry the first observed sequence
  // for that same instance on the wire, without changing a person's plan choice.
  const open = useGateStore.getState().gates[runId];
  if (decision.gateSeq === undefined && instance && open && sameInstance(open, instance)) {
    const seq = evidence.get(open)?.gateSeq ?? open.gateSeq;
    if (seq !== undefined) decision = { ...decision, gateSeq: seq };
  }
  // The whole opening this answer is for, with what was learned of it meanwhile: the instance may name less.
  const sentFor = open !== undefined && (instance === undefined || sameInstance(open, instance)) ? open : undefined;
  patch(runId, { busy: true, ...NO_ERROR });
  try {
    // The ONLY `confirmGate` call in studio (tests/gateWireSingleCaller.test.ts pins it). A refusal
    // (400, 409 gate_changed / gate_unknown) is never retried: the caller reports it as "Not sent".
    await api.confirmGate(runId, decision as GateDecision);
    // studio#1121: the answer landed, but a newer gate opened before its response: that gate stays, unanswered.
    const after = useGateStore.getState().gates[runId];
    if (after !== undefined && (sentFor !== undefined ? !sameGateShown(sentFor, after) : differentOpenGate(runId, instance))) return null;
    const answeredRev = (decision as { planRev?: unknown }).planRev;
    patch(runId, { answered: decision.approve ? 'approved' : 'rejected', answeredPlanRev: typeof answeredRev === 'number' ? answeredRev : undefined });
    // Prune the local gate immediately; the run's own status follows from the
    // daemon's frame, which is what actually moves the card (§1.4 live).
    useGateStore.getState().clearGate(runId);
    return null;
  } catch (e) {
    if (gateMovedCode(e) !== null) {
      // The gate this decision was made on is no longer the open one (answered elsewhere or
      // replaced), or the daemon cannot tell which is open. Never re-send: re-read the gate so the
      // person sees what is open now, and say why nothing was sent.
      patch(runId, { busy: false });
      await refreshGate(runId);
      patch(runId, { error: GATE_MOVED_TEXT });
      return GATE_MOVED_TEXT;
    }
    // Idea 15: a frozen deliver approve is refused and the gate stays open — re-read the switch
    // so the status bar's banner shows who froze it, even when someone else did.
    if (isDeliveriesFrozen(e)) void useDeliveryFreezeStore.getState().load();
    const failed = failureOf(e);
    patch(runId, failed);
    const reread = showQuestionNow(runId, e, failed);
    if (reread !== null) {
      rereads.set(runId, reread);
      void reread.finally(() => { if (rereads.get(runId) === reread) rereads.delete(runId); });
    }
    return failed.error;
  } finally {
    patch(runId, { busy: false });
  }
}

/**
 * Crew refused an answer (any 409) while its question stays open: what the question takes may have changed since it was
 * drawn (a rule switched on or off elsewhere), so it is read again and its present answers are drawn, with the reason kept
 * beside them. The reason is told at once, never after the read. Nothing is sent again. A read that fails, or that brings
 * the same question, leaves everything as it was. `null` = this failure is no such refusal: nothing is read.
 */
function showQuestionNow(runId: string, e: unknown, failed: Partial<GateActionState>): Promise<void> | null {
  if (!(e instanceof ApiError) || e.status !== 409 || gateMovedCode(e) !== null) return null;
  const ord = useGateStore.getState().gates[runId]?.ord;
  return refreshGate(runId).then(() => {
    // A question that reads as a new one starts clean: the reason is said there again, but never on another step's.
    if (ord !== undefined && useGateStore.getState().gates[runId]?.ord === ord && useGateActionStore.getState().byGate[runId] === undefined) patch(runId, failed);
  });
}
/** The read a refused answer started, for whoever holds the person's words. */
const rereads = new Map<string, Promise<void>>();

/** The words of a refused answer wait in the box. Where the question then reads differently, they are kept for the same
 *  step's question as it is now, unless the box already took them (it holds them itself). */
async function keepWords(runId: string, words: string, shown: OpenGate, reread: Promise<void>): Promise<void> {
  let taken = false;
  const off = useUndoQueue.subscribe((s) => {
    if (s.restoredNotes[runId] !== words && sameGateShown(shown, useGateStore.getState().gates[runId])) taken = true;
  });
  await reread;
  off();
  const now = useGateStore.getState().gates[runId];
  if (!taken && now !== undefined && now.ord === shown.ord && !sameGateShown(shown, now)) restoreNote(runId, words, [now]);
}

/** What a hand-over refused because QE acceptance hasn't passed says, wherever the failure is told
 *  (the card, the inline result, a batch’s failure list); the card adds the way to the setting. */
export const QE_REFUSED_TEXT = 'Not delivered: QE acceptance hasn’t passed, so nothing was pushed.';

/** A failed decision's state: crew's QE refusal in plain words (its sentence kept as the detail), else
 *  the translated refusal as it was. */
function failureOf(e: unknown): Pick<GateActionState, 'error' | 'qeRefusal' | 'errorDetail'> & { error: string } {
  if (qeRefusalOf(e) === 'delivery') return { error: QE_REFUSED_TEXT, qeRefusal: true, errorDetail: apiWire(e) ?? undefined };
  return { error: e instanceof Error ? e.message : String(e), qeRefusal: undefined, errorDetail: undefined };
}

/** What the person reads when their decision outlived its gate. */
export const GATE_MOVED_TEXT =
  'the gate moved before your decision was sent (it was answered or replaced), so nothing was sent. '
  + 'The open gate is shown again; decide again.';

/** crew's 409 code for a decision that named a gate which is no longer open, else `null`. */
export function gateMovedCode(e: unknown): 'gate_changed' | 'gate_unknown' | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const code = typeof e.body === 'object' && e.body !== null ? (e.body as Record<string, unknown>)['code'] : undefined;
  return code === 'gate_changed' || code === 'gate_unknown' ? code : null;
}

/**
 * Re-read the run's open gate (`GET /runs/:id/gate`) into the gate store: the new gate replaces
 * the old one, and no cached gate drops it. A failed read leaves the store as it was.
 *
 * F31: the answer applies only if nothing wrote the run's gate while it was on its way and no read
 * begun after it has applied (`applyGateRead`): an answer sent here, a live frame or a prune is newer
 * than the read, so a read that overlapped one never brings back a gate that is gone; and of two reads
 * the later one wins, whichever lands first.
 */
export function refreshGate(runId: string): Promise<void> {
  return startGateRead(runId).promise;
}

/** F31: a gate read is abandoned after this long, so a hung request cannot hold a run's card, or one of the runs
 *  list's read slots, forever. An abandoned read applies nothing. studio#1197: a read that misses its deadline is
 *  retried (`scheduleGateRetry`) with a longer deadline each time, up to `GATE_READ_DEADLINE_MAX_MS`: crew's gate
 *  answer takes 2.5 s on a loaded host and 15 s for a 40 KB plan gate, so a fixed 10 s never lands it. */
export const GATE_READ_DEADLINE_MS = 10_000;
export const GATE_READ_DEADLINE_MAX_MS = 60_000;
/** studio#1197: the wait before a failed read is tried again: doubles per consecutive failure, capped. */
export const GATE_RETRY_BASE_MS = 2_000;
export const GATE_RETRY_MAX_MS = 30_000;

/** studio#1197: consecutive failed (non-404) reads per run; absent = none failed since the last answer. A card
 *  with no gate in hand says so and offers a retry while this holds a count. */
export const useGateReadStore = create<{ failed: Record<string, number> }>(() => ({ failed: {} }));
function setFailed(runId: string, n: number): void {
  useGateReadStore.setState((s) => {
    if ((s.failed[runId] ?? 0) === n) return s;
    const failed = { ...s.failed };
    if (n === 0) delete failed[runId]; else failed[runId] = n;
    return { failed };
  });
}

/**
 * How many background gate reads (the late-join pass, skip-QE retries) are on their way at once. crew#1775: one. A
 * browser opens at most six connections to the daemon, and four background reads behind a slow daemon held most of
 * them, so the page's own reads (the shown run's gate, an editor's grants, `/health`) queued behind gates nobody was
 * looking at. The shown run reads its own gate outside these slots (`useOwnGateRead`). F31 chose four when 98 parked
 * runs read one by one took ~28 s. crew#1775's one-run read stops the per-read whole-store fold, but a read still
 * costs ~90 ms on a 4k-run store and seconds when the engine is busy, so the k-th waiting run's gate lands after about
 * k reads.
 */
export const GATE_READS_IN_FLIGHT = 1;

/**
 * studio#1319: how many retried gate reads (`scheduleGateRetry`, the skip-QE read's retry) are on their way at once,
 * apart from the first reads above. A retry's deadline grows to `GATE_READ_DEADLINE_MAX_MS`, so in the first reads' one
 * slot a single slow gate held every other waiting run's first read for up to a minute. Retries wait for each other
 * here, never for the first reads and never in front of them: at most two background reads hold browser connections.
 */
export const GATE_RETRY_READS_IN_FLIGHT = 1;

/**
 * F31: a set of shared read slots. At most `limit` reads are on their way across every pass (a refresh that replaces a
 * pass does not add more). A slot is held until its read ends; a read ends by its deadline at the latest, so a hung
 * request cannot stall the reads after it. A freed slot is handed to the longest waiter (first in, first out), never
 * taken by a newcomer.
 */
function readSlots(limit: number): { run: (fn: () => Promise<void>) => Promise<void>; reset: () => void } {
  let busy = 0;
  const waiters: Array<() => void> = [];
  return {
    async run(fn) {
      if (busy < limit) busy += 1;
      else await new Promise<void>((r) => waiters.push(r));
      try {
        await fn();
      } finally {
        const next = waiters.shift();
        if (next !== undefined) next();
        else busy -= 1;
      }
    },
    reset() {
      busy = 0;
      waiters.length = 0;
    },
  };
}
const firstReadSlots = readSlots(GATE_READS_IN_FLIGHT);
const retryReadSlots = readSlots(GATE_RETRY_READS_IN_FLIGHT);

// Worker questions have their own queue. Two simultaneous lookups leave room
// for decisions, the composer and the page the person actually opened.
const questionReads = readSlots(2);
export const inQuestionSlot = questionReads.run;

/** The late-join passes' first gate reads, `GATE_READS_IN_FLIGHT` at a time. */
export function inGateSlot(fn: () => Promise<void>): Promise<void> {
  return firstReadSlots.run(fn);
}

/** studio#1319: a retried gate read, `GATE_RETRY_READS_IN_FLIGHT` at a time, apart from the first reads. */
export function inGateRetrySlot(fn: () => Promise<void>): Promise<void> {
  return retryReadSlots.run(fn);
}

/** Test seam: a test that abandons a hung read must not leave its slot held for the next. */
export function resetGateSlotsForTest(): void {
  firstReadSlots.reset();
  retryReadSlots.reset();
}

const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
function clearRetry(runId: string): void {
  const t = retryTimers.get(runId);
  if (t !== undefined) { clearTimeout(t); retryTimers.delete(runId); }
}
/** Bumped when a run stops waiting: a read begun before that never schedules a retry (its failure is not news). */
const retryEpoch = new Map<string, number>();
const epochOf = (runId: string): number => retryEpoch.get(runId) ?? 0;
function scheduleGateRetry(runId: string, failures: number): void {
  clearRetry(runId);
  const wait = Math.min(GATE_RETRY_BASE_MS * 2 ** (failures - 1), GATE_RETRY_MAX_MS);
  const epoch = epochOf(runId);
  const timer = setTimeout(() => {
    // Through the retry slots (studio#1319), so many runs retrying at once never read all at once and no retry holds a
    // first read's slot; eligibility is rechecked once a slot is held (the run may have stopped waiting, or its gate
    // arrived, meanwhile). The run stays marked as retrying until its retry holds a slot, so a late-join pass leaves it
    // to the retry (`hydrateGate`) rather than starting its long-deadline read in a first read's slot.
    void inGateRetrySlot(async () => {
      if (retryTimers.get(runId) === timer) retryTimers.delete(runId);
      if (epochOf(runId) === epoch) await ensureGate(runId);
    });
  }, wait);
  retryTimers.set(runId, timer);
}
/** studio#1197: stop retrying the gate reads of every run that no longer waits on a person (`waiting` = the ids
 *  that do), and forget their failures. */
export function reconcileGateRetries(waiting: readonly string[]): void {
  const keep = new Set(waiting);
  for (const id of new Set([...retryTimers.keys(), ...Object.keys(useGateReadStore.getState().failed), ...retryEpoch.keys(), ...gateReads.keys()])) {
    if (keep.has(id)) continue;
    clearRetry(id);
    setFailed(id, 0);
    retryEpoch.set(id, epochOf(id) + 1);
  }
}

interface GateRead {
  ticket: GateReadTicket;
  promise: Promise<void>;
}
/** The newest gate read of each run while it is on its way. */
const gateReads = new Map<string, GateRead>();

/** One gate read bounded by the shared deadline (it grows with `failures`), and by `outer` when given: aborting
 *  `outer` ends the request, so a read inside a slot can always let it go (studio#1203). */
export async function getGateBounded(runId: string, failures: number, outer?: AbortSignal): Promise<GateInfo> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), Math.min(GATE_READ_DEADLINE_MS * 2 ** failures, GATE_READ_DEADLINE_MAX_MS));
  const onOuter = (): void => deadline.abort();
  if (outer?.aborted) deadline.abort(); else outer?.addEventListener('abort', onOuter);
  try {
    return await api.getGate(runId, deadline.signal);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}

function startGateRead(runId: string): GateRead {
  const ticket = beginGateRead(runId);
  const read: GateRead = { ticket, promise: Promise.resolve() };
  read.promise = (async () => {
    const store = useGateStore.getState();
    const failures = useGateReadStore.getState().failed[runId] ?? 0;
    const epoch = epochOf(runId);
    try {
      // studio#1023: a reconnect's recheck is done once a read lands (an obsolete read leaves it for the next pass).
      if (store.applyGateRead(ticket, gateFromInfo(await getGateBounded(runId, failures)))) doneRecheck(runId);
      // An answer ends the retrying only when it is the newest read's, for a run still waiting: an obsolete read's
      // answer (after a reconnect) applies by its ticket as before but must not cancel a newer read's retry.
      if (gateReads.get(runId) === read && epochOf(runId) === epoch) { clearRetry(runId); setFailed(runId, 0); }
    } catch (e) {
      // crew's 404: no open gate, an answer. Any other failure (network, the deadline) leaves the store as it was and
      // is tried again, later and for longer (studio#1197), until a read lands or the run stops waiting.
      if (e instanceof ApiError && e.status === 404) {
        if (store.applyGateRead(ticket, null)) doneRecheck(runId);
        if (gateReads.get(runId) === read && epochOf(runId) === epoch) { clearRetry(runId); setFailed(runId, 0); }
      } else if (gateReads.get(runId) === read && epochOf(runId) === epoch && useGateStore.getState().gates[runId] === undefined) {
        // Only the newest read counts, for a run still waiting that holds no gate: a read that was replaced, one begun
        // before the run stopped waiting, and a forced refresh of a gate already in hand schedule nothing.
        setFailed(runId, failures + 1);
        scheduleGateRetry(runId, failures + 1);
      }
    } finally {
      if (gateReads.get(runId) === read) gateReads.delete(runId);
    }
  })();
  gateReads.set(runId, read);
  return read;
}

/**
 * F31: make sure a run that waits on a person has its open gate in the store: nothing when one is
 * cached; else join the read on its way when it was begun at this generation (a read begun before a
 * write is obsolete: it will be dropped, so it cannot stand in); else one new read.
 */
export function ensureGate(runId: string): Promise<void> {
  if (useGateStore.getState().gates[runId] !== undefined) {
    clearRetry(runId);
    setFailed(runId, 0);
    return Promise.resolve();
  }
  if (hasNoGate(runId)) return Promise.resolve();
  const on = gateReads.get(runId);
  if (on !== undefined && on.ticket.gen === gateGen(runId)) return on.promise;
  return startGateRead(runId).promise;
}

/**
 * The late-join pass's read of one waiting run (crew#1775): its gate when none is cached, a re-read when a reconnect
 * made the cached one doubtful (studio#1023). A run whose current read is on its way, or failed and waits on its
 * retry, is left to that read: with one background slot, a run whose read keeps hanging would otherwise hold the slot
 * again on every pass and the runs after it would never be read. A read begun before a write is obsolete (it will be
 * dropped), so it does not count and the run gets a new read.
 */
export function hydrateGate(runId: string): Promise<void> {
  if (useGateStore.getState().gates[runId] !== undefined) return needsRecheck(runId) ? refreshGate(runId) : Promise.resolve();
  if (gateReads.get(runId)?.ticket.gen === gateGen(runId) || retryTimers.has(runId)) return Promise.resolve();
  return ensureGate(runId);
}

/** A gate's one honest affordance: the session thread at the gate anchor. */
export function gateOpenPath(_projectId: string, runId: string): string {
  return sessionPath('run:' + runId) + GATE_HASH;
}

/**
 * studio 0.16.4 (no invisible decisions): where a decision taken with no block on screen to show it goes — its
 * run's gate card for a gate answer, else the run's page (a Stop, a plan step, a power pause). Null for `batch` /
 * `memory-accept`, which are only ever taken in their own block.
 */
export function hostlessPathOf(keys: readonly string[]): string | null {
  // A batch (it carries its members' gates too) is only taken on its bar, so it has no single run page to go to.
  if (keys.includes('batch')) return null;
  const run = keys.map(runOfKey).find((r) => r !== null) ?? null;
  if (run === null) return null;
  return run.kind === 'gate' ? gateOpenPath('', run.runId) : sessionPath('run:' + run.runId);
}
