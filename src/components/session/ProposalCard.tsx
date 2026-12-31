import { Markdown } from '../Markdown.js';
import { useGateActions } from '../../hooks/useGateActions.js';
import { choicesForAction, listedGateAnswer } from '../../board/gateContract.js';
import { noteOption } from '../../board/askModel.js';
import { gateOffers, offerActions, OFFER_APPROVE, OFFER_REJECT, OFFER_REQUEST_CHANGES } from '../../board/gateOffers.js';
import { useGateSkipQe } from '../../hooks/useGateSkipQe.js';
import { SKIP_QE_ACTION, SKIP_QE_CONSEQUENCE, SKIP_QE_SEND } from '../../board/qeSkip.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TechDetails } from '../ui/TechDetails.js';
import type { SessionView } from '../../api/types.js';
import type { RunDiff } from '../../api/wave6-wire.js';
import type { ChainModel } from '../../board/chainModel.js';
import { api } from '../../api/client.js';
import { commitGateDecision, refreshGate, GATE_HASH, IDLE_GATE_ACTION, gateKeyOf, useGateActionStore, type GateAnswer } from '../../board/gateActions.js';
import { InlineUndo } from '../InlineUndo.js';
import { afterDeliveryChecks, deliverCardOf, deliverFailureOf, deliverLine, gateInstance, PLAN_STOP, proposalCard, proposalKindOf, type ProposalKind } from '../../board/proposalCard.js';
import { useDisplayText } from '../../hooks/useHomePath.js';
import { RELEASE_AT_DELIVERY, REVIEW_HELD_DELIVERY, REVIEW_HELD_DELIVERY_WHY, REVIEW_LAPSED_DELIVERY_WHY, REVIEW_LAPSED_HEADLINE, REVIEW_UNSURE_HEADLINE, RULE_TURNED_OFF, repoNameOf } from '../../board/deskWords.js';
import type { AskProposal } from '../../board/askThread.js';
import { deliverAcceptance, ownEvidenceOf } from '../../board/checkState.js';
import { overriddenFloorsOf } from '../../board/failingChecks.js';
import type { RunAcceptanceSummary } from '../../api/types.js';
import { useGateStore } from '../../store/gates.js';
import { restoreNote, takeRestoredNote, useUndoQueue } from '../../board/undoQueue.js';
import { useCapabilities } from '../../store/capabilities.js';
import { useOfferReply } from './DecisionDock.js';
import { useRunEvents } from '../../hooks/useRunEvents.js';
import { Tech } from '../Tech.js';
import { amendHeldPlan, draftLine } from '../../board/planDraft.js';
import { planStepWords, plannedRun } from '../../board/planOrder.js';
import { loadPlanGate, usePlanGate } from '../../store/planGates.js';
import { dropGateDraft, gateDraftFor, usePlanDrafts } from '../../store/planDrafts.js';
import { gateVerdictFor, checkOutcome, runBenchesOf } from '../gateVerdictModel.js';
import { deliverIdentityOf, diffstatOf, unitAmendmentsOf } from '../gateMoveModel.js';
import { PlanGateSummary } from '../PlanGateSummary.js';
import { useSeatTrust } from './GateDepth.js';
import { DriftLine } from './GateRow.js';
import { useDiffDrift } from '../../store/gateDiffSeen.js';
import { deliveryAssuranceOf, deliveryReceiptOf, sessionQe } from '../../board/assuranceModel.js';
import { usePostHocDeliverStore } from '../../store/postHocDeliver.js';
import { AssuranceReceipt, DeliveryAssuranceLines } from './AssuranceReceipt.js';
import { jobReview, lapsedReview } from '../../board/reviewResult.js';
import { ReviewLine } from '../ReviewLine.js';
import { actionJobTitle, TrackerActions } from '../trackers/TrackerActions.js';
import { RunDataUse } from './RunDataUse.js';
import { QeDeliveryFixLine, QeRefusalWarning } from '../QeRefusalWarning.js';
import { useRerunFromHere } from '../../hooks/useRerunFromHere.js';
import { retryPrefillOf } from '../../board/needsYou.js';
import { setRetryPrefill } from '../../store/retryPrefill.js';
import { QE_REFUSED_DELIVER } from '../../board/gateHeadline.js';
import { AskCard, type AskReason } from '../ask/AskCard.js';
import type { Ask, AskOption } from '../../api/ask.js';
import { passedUnlessUnsaved } from '../../board/unsavedRun.js';

/** Open a studio route from a card that is handed no navigate (the router listens for popstate). */
/** The answers this card draws with its own ways; every other listed one gets a generic way (studio#1113). */
const DRAWN_HERE: ReadonlySet<string> = new Set(['approve', 'reject', 'request_changes', 'skip_qe', 'edit_plan', 'reassign']);

function goTo(path: string): void {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * THE PROPOSAL CARD (DES-STUDIO-REBUILD-001 §3 scenes 07/08/24/42, slice S6b): a run's plan or
 * hand-over asked once, in one sentence, inside the session thread — then its progress, then its
 * receipt. Render only: the states and words are `board/proposalCard.ts`.
 *
 * Go and "Yes, deliver" go through `commitGateDecision`, the one decision path (10 s undo, one
 * decision per gate). A second click while the first is pending is ignored here as well, so the
 * gate is posted once. "Not now" sends nothing.
 */
/** The proposal each run last asked, kept outside the card so a remount (switching sessions and
 *  back) still knows an accepted hand-over was one (Copilot). A reload starts empty: the run's own
 *  deliver unit then says so (`proposalCard`'s late-join evidence). */
const lastKinds = new Map<string, ProposalKind>();
/** The primary button, when it can take the focus: disabled (nothing is chosen yet), the card itself takes it. */
const GO_ENABLED = '[data-testid="session-proposal-go"]:not(:disabled)';
/** studio#992 (xreview r2): the note a plan approval was sent with, per `<run>:<gate instance>`, so Try again carries it
 *  even after the card remounts (the refusal itself lives in the shared gate-action store). */
const sentPlanNotes = new Map<string, string>();
/** studio#992: where an undone plan note waits for the reply box (never the run's shared `restoreNote` slot, which other
 *  gate choices use). */
export function planNoteKey(runId: string, instance: string | null): string {
  return `plan-note:${runId}:${instance ?? '-'}`;
}

export { PLAN_STOP } from '../../board/proposalCard.js';
/** studio#992: the plan gate's note choice, as the reply box names it ("Replies to this decision (…)"). */
export const PLAN_NOTE_REPLY = 'Approve plan with your note';
/** studio#992: the reply box's words while the plan gate takes a note. */
export const PLAN_NOTE_PLACEHOLDER = 'Type a note to approve the plan with…';

export function ProposalCard({ view, chain, acceptance = null, ask = null, onBringBack, handedOver = false, variant = 'card', onEdit, editing = false }: {
  view: SessionView;
  chain: ChainModel;
  /** WT-U2 / WT-W3: crew's acceptance summary for the run — the deliver card's one line, verbatim. */
  acceptance?: RunAcceptanceSummary | null;
  /** ASK-S2 (§4.7): the ask path's pending proposal to build — Continue in Build / Not now / End. */
  ask?: AskProposal | null;
  /** ASK-S2: "Bring it back" prefills the composer with the operator's own words, so the PA re-proposes. */
  onBringBack?: (() => void) | undefined;
  /** S16a-1a: the run finished with a hand-over on record (delivered / pushed) and this browser holds
   *  no receipt — the card is that hand-over's receipt, read off the run's delivery verdict. */
  handedOver?: boolean;
  /** DES-CHAT-NATIVE-RUN: `chat` — the card is the body of an assistant message (no box of its own); a plan card
   *  adds "Edit" (the plan editor under the message). */
  variant?: 'card' | 'chat';
  /** chat: "Edit" opens the plan editor under the message (the plan's own artifact). */
  onEdit?: () => void;
  editing?: boolean;
}): React.ReactElement | null {
  const runId = view.session.id;
  const showText = useDisplayText();
  const gate = useGateStore((s) => s.gates[runId]);
  const action = useGateActionStore((s) => s.byGate[runId] ?? IDLE_GATE_ACTION);
  // studio#574: the plan gate's view (the editor's seed) — read only while a plan proposal is open,
  // through the same store `PlanOrderEditor` reads (one read per gate instance).
  const planGate = usePlanGate(runId, view.session.status === 'awaiting_human' && gate !== undefined && proposalKindOf(runId, gate, view.units) === 'plan');
  const [ui, setUi] = useState<{ dismissed: string | null; confirming: string | null }>({ dismissed: null, confirming: null });
  const sending = useRef(false);
  // Fetch events for deliver cards — fallback file count from repoChecksEvaluated.changed.
  // studio#558: the session page's one run-event read (shared with GateRow / OrphanedRow).
  const eventsRaw = useRunEvents(runId).events ?? undefined;
  // core#850: the delivery's assurance receipt — what the run required, what its gates ran and
  // skipped, who built and checked it, the tree delivered.
  // EX-03 / EX-04: crew's record of the hand-over (unverified post-hoc, the QE check).
  const postHocNow = usePostHocDeliverStore((s) => s.byRun[runId]);
  const recordedDelivery = deliveryAssuranceOf(view, postHocNow?.phase === 'delivered' ? { raw: postHocNow.assurance, delivered: true } : undefined);
  const unverified = recordedDelivery !== null && !recordedDelivery.verified;
  const deliveryReceipt = deliveryReceiptOf(view, eventsRaw ?? null, recordedDelivery);
  const jobMark = jobReview(view, eventsRaw);
  // studio#577: the acceptance line, with the run's own evidence when crew's gate has no verdict; a floor
  // the operator overrode is said as that, never as green "passed" (rig 0.15.8).
  const accept = deliverAcceptance(acceptance, ownEvidenceOf(eventsRaw ?? []), sessionQe(view, eventsRaw ?? null)?.status === 'required',
    overriddenFloorsOf(deliveryReceipt, eventsRaw ?? null, view));
  // Fetch the diff for deliver cards — primary diffstat source (GET /runs/:id/diff?base=merge-base).
  // Keyed by runId so a run change re-fetches and stale responses are discarded.
  const [runDiffState, setRunDiffState] = useState<{ runId: string; data: RunDiff } | null>(null);
  const fetchedDiffRef = useRef<string | null>(null);
  useEffect(() => {
    if (fetchedDiffRef.current === runId) return;
    fetchedDiffRef.current = runId;
    const capturedRunId = runId;
    api.getRunDiff(runId, undefined, 'merge-base')
      .then((d) => {
        setRunDiffState((prev) => fetchedDiffRef.current === capturedRunId ? { runId: capturedRunId, data: d } : prev);
      })
      .catch(() => { /* diff unavailable — the fallback event count takes over */ });
  }, [runId]);
  // Diff for the current run only; null while loading or when the fetch failed.
  const runDiff = runDiffState?.runId === runId ? runDiffState.data : null;
  // S16a-1b: the creator seat's record rides the deliver card's primary button (never an offer:
  // a deliver gate is not orderable); a plan gate reads no trust.
  const openKind = proposalKindOf(runId, gate, view.units);
  // studio#244: the hand-over says whether the diff moved since the operator's last decision.
  const drift = useDiffDrift(runId, openKind === 'deliver' ? gate : undefined);
  const seat = useSeatTrust(view, openKind === 'deliver' ? gate : undefined, { isPlanGate: openKind === 'plan', isDeliverGate: openKind === 'deliver', isEscalation: false });
  const deliverFailure = openKind === 'deliver' ? deliverFailureOf(eventsRaw ?? [], gate?.ord) : null;
  const card = proposalCard({ view, gate, chain, action, ui, lastKind: lastKinds.get(runId) ?? (handedOver ? 'deliver' : null), ask, deliverFailure: deliverFailure === null ? null : showText(deliverFailure) });
  // studio#1102: the answers this card draws are the gate's own list — its `choices` and, on a hand-over QE refused,
  // crew's `skipQe` offer (kept on the gate when it was read, else read now) — never a template per card kind.
  // What stays here is wording, and the client-side moves that answer nothing (Run QE again, Not now, Edit, Drop).
  const readSkipQe = useGateSkipQe(runId, gateInstance(gate), gate?.ord, card?.kind === 'deliver' && gate !== undefined && gate.skipQe === undefined);
  const skipQeOffer = gate?.skipQe ?? readSkipQe;
  // Crew withdraws skipQe once acceptance passes. A passing summary wins over a cached offer; while the
  // acceptance read is pending or failed, the current gate's offer still says this delivery is refused.
  const deliverRefused = card?.kind === 'deliver' && (accept?.blocksDeliver === true ||
    (skipQeOffer != null && (acceptance === null || (acceptance.required && !acceptance.satisfied))));
  // The rule was turned off meanwhile, and a person may let the job go on: the question is that, never "ready to hand it over".
  const releaseOffered = card?.kind === 'deliver' && card.state === 'ask' && gate?.actions?.some((a) => a.action === 'release_review') === true;
  const releaseText = RULE_TURNED_OFF.test(gate?.prompt ?? '') ? gate!.prompt : RELEASE_AT_DELIVERY;
  // The engine takes no approval of this hand-over, because another agent's review is missing: the card says so first.
  const heldForReview = card?.kind === 'deliver' && card.state === 'ask' && gate?.deliveryHeld === 'review_required';
  // Another agent's review is on record and does not count for the work as it is now (or nobody can say): delivering stays
  // possible, but this card does not recommend it, and says so in the open, in the service's words.
  const lapsed = card?.kind === 'deliver' && (card.state === 'ask' || card.state === 'confirm') && !releaseOffered ? lapsedReview(view, eventsRaw) : null;
  // Only "Ready to hand it over." gives way to it: a hand-over that failed, or is blocked, keeps its own headline.
  const lapsedHeadline = lapsed === null || heldForReview || deliverRefused || deliverFailure !== null || card?.deliveryTargetBlocked === true ? null
    : lapsed.review.checked === false ? REVIEW_LAPSED_HEADLINE : REVIEW_UNSURE_HEADLINE;
  // A `null` list (`options: null` on the gate read) marks a COMPLEX gate answered on its card, not a free-text-only
  // gate: this card has no free-text answer, and the daemon takes approve / reject on every gate (as before #1102).
  // studio#1170: when crew's gate read lists every answer the engine takes now, THAT is the card's list (crew drops a
  // hand-over approve its delivery checks refuse, keeping the in-place skip). Without it, the gate's own offers, as before.
  // A QE acceptance that passes (or stops passing) changes what the hand-over takes: it re-reads the list.
  const served = useCapabilities((c) => c.gateActions);
  const listed = useGateActions(runId, gate, `${acceptance?.required ?? ''}:${acceptance?.satisfied ?? ''}`);
  const offered = listed !== undefined ? new Set(listed.map((a) => a.action))
    : new Set(offerActions(gateOffers(gate === undefined ? {} : { choices: gate.choices ?? undefined, skipQe: deliverRefused ? skipQeOffer : undefined })));
  // Approval and a typed approval note both require the current opening. A live frame can
  // precede both the plan rows and the server's list of allowed answers.
  const listPending = listed === undefined && served && gate?.actionsRead !== true;
  const needsPlan = card?.kind === 'plan' && gate !== undefined
    && (served || gate.gateSeq !== undefined || gate.planRev !== undefined || listed?.some((a) => a.needsPlanRev === true) === true);
  const waiting = needsPlan && (listPending || planGate.pending || planGate.reading);
  const planUnavailable = needsPlan && (!planGate.fresh || !planGate.view?.planSteps.length);
  const asked = card !== null && gate !== undefined ? card.kind : null;
  useEffect(() => { if (asked !== null) lastKinds.set(runId, asked); }, [runId, asked]);
  // The one "Are you sure?" takes focus when it opens; Cancel gives it back to Deliver (Copilot).
  const yesRef = useRef<HTMLButtonElement | null>(null);
  const goRef = useRef<HTMLButtonElement | null>(null);
  const confirmOpen = card?.state === 'confirm';
  const wasConfirm = useRef(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (confirmOpen) yesRef.current?.focus();
    // Leaving the confirm: Cancel returns to Deliver; "Yes, deliver" leaves no button, so the card
    // itself takes focus and keyboard users keep their place (Copilot).
    else if (wasConfirm.current) (cardRef.current?.querySelector<HTMLElement>(GO_ENABLED) ?? cardRef.current)?.focus();
    wasConfirm.current = confirmOpen;
  }, [confirmOpen]);
  // S15e Item 4: arriving at the session with #gate focuses the deliver card's primary button so
  // keyboard users land on the actionable control (same affordance as GateRow's rowRef.focus).
  useLayoutEffect(() => {
    if (window.location.hash === GATE_HASH) (goRef.current ?? cardRef.current?.querySelector<HTMLElement>(GO_ENABLED) ?? (lapsed !== null ? cardRef.current : null))?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- on mount only
  // S7 (§5.7): a `/` command made while the plan question is open is a DRAFT on this card. Only
  // "Approve with these changes" sends it — as the gate's answer, through the one decision path.
  const drafts = usePlanDrafts((s) => s.gate);
  const instance = gateInstance(gate);
  // A refused approval that can be tried again keeps the plan's draft too (codex r2 #2: an Edit made after the
  // refusal must ride the retry).
  const draft = card?.kind === 'plan' && (card.state === 'ask' || (card.state === 'fail' && card.canRetry)) ? gateDraftFor(drafts, runId, instance) : null;
  const amendment = draft === null ? null : amendHeldPlan(draft, planGate.fresh ? planGate.view : null);
  const planHold = waiting ? 'Loading the full plan…' : planUnavailable || (draft !== null && amendment === null)
    ? 'Reload the plan before approving.' : null;
  // (guided asks, mockup learn-and-panels h) The card's ways on are option cards; the one you are on names the primary.
  // A refused hand-over's "Run QE again" is the run's own rewind (the engine re-runs from its last creator step, so QE
  // checks the new result), through the gate's undo window.
  const [picked, setPicked] = useState<string | null>(null);
  const rerun = useRerunFromHere(view);
  // studio#992 (crew#1139): at an open plan gate on an engine that lands plan-gate notes, a reply typed in the docked
  // reply box is the approval's note — sent as `amend` beside `approve: true` (and the edited plan, if any), through
  // the same answer and undo window as Approve plan. The card keeps its quick replies; without the capability nothing
  // is offered and the approve is unchanged.
  const planGateNote = useCapabilities((s) => s.planGateNote);
  const answerRef = useRef<(note?: string) => void>(() => undefined);
  // A card way with its own reason box (Don't start) stands it down: one note input per choice (as GateRow does).
  // A refused approval that can be tried again takes a (new) note too (xreview r1).
  const noteChoice = planHold === null && offered.has(OFFER_APPROVE) && planGateNote && card !== null && card.kind === 'plan' && ask === null && gate !== undefined
    && (card.state === 'ask' || (card.state === 'fail' && card.canRetry))
    && (picked === null || picked === 'go');
  useOfferReply(runId, noteChoice
    ? { label: PLAN_NOTE_REPLY, placeholder: PLAN_NOTE_PLACEHOLDER, raw: true, restoreKey: planNoteKey(runId, gateInstance(gate)), ...(gate !== undefined ? { instance: `${runId}:${gateInstance(gate)!}` } : {}), send: (t) => answerRef.current(t) }
    : null);
  if (card === null) return null;
  const afterDelivery = afterDeliveryChecks(gate?.prompt ?? '');
  const chat = variant === 'chat';
  // studio#574: the draft's order line names each step as the editor's rows do — from the SAME
  // plan-gate view the draft was seeded from (`planGate.view.planSteps`), never the chain's steps,
  // whose floor insertions can shift the `<catalog>#<n>` keys (codex r1) — so the card and the
  // editor list read one vocabulary.
  const planWords = draft !== null && planGate.view !== null ? planStepWords(planGate.view.planSteps) : undefined;

  const answer = (note?: string): void => {
    if (deliverRefused || planHold !== null) return; // crew refuses it: never send a delivery that cannot land
    if (sending.current || gate === undefined) return; // double clicks are ignored
    sending.current = true;
    setUi((u) => ({ ...u, confirming: null }));
    // studio#444: the undo notice repeats the card's plain sentence, never the engine's card.
    const deliver = card.kind === 'deliver'
      ? { deliver: { branch: (view.session as unknown as { run_branch?: string }).run_branch ?? null, repo: null, card: deliverLine(view, gate) } }
      : {};
    // The pressed button goes away as the card becomes progress: the card keeps keyboard focus.
    requestAnimationFrame(() => cardRef.current?.focus());
    // A draft answers only the gate it was made on: if the gate moved under it, nothing is sent
    // and the card re-renders for the new gate (codex on S7).
    if (draft !== null && gateInstance(useGateStore.getState().gates[runId]) !== draft.gateKey) { sending.current = false; return; }
    const base: GateAnswer = amendment !== null ? { approve: true, plan: amendment } : { approve: true };
    // studio#992: the note rides only a plan approval on an engine that lands it (a blank one is no note). A retry of a
    // refused send on the same gate carries the note that send had (xreview r1).
    const typed = noteChoice ? (note ?? '').trim() : '';
    const noteKey = `${runId}:${instance ?? '-'}`;
    const kept = noteChoice && note === undefined && card.state === 'fail' ? sentPlanNotes.get(noteKey) ?? '' : '';
    const amend = typed !== '' ? typed : kept;
    // The note of THIS attempt, or none: a retry carries exactly what the failed attempt carried (xreview r3).
    if (amend !== '') sentPlanNotes.set(noteKey, amend); else sentPlanNotes.delete(noteKey);
    const answer: GateAnswer = amend !== '' ? { ...base, amend } : base;
    // studio#1121: every answer names the gate the card showed.
    const expect = { expect: { ord: gate.ord, receivedAt: gate.receivedAt } };
    commitGateDecision(runId, answer, { ...deliver, ...expect, receipt: { kind: card.kind === 'deliver' ? 'deliver' : 'plan', chosenLabel: card.act ?? 'Approve' } })
      .then((outcome) => {
        if (outcome === 'sent' && draft !== null) dropGateDraft(runId, draft.gateKey);
        if (outcome !== 'dropped') sentPlanNotes.delete(noteKey);
        // A plan note never waits in the run's shared slot, which a rejection reason reads (xreview r2/r3): an Undo hands
        // it back to the reply box under its own run + gate key; a cancel (the gate moved on) refills nothing.
        if ((outcome === 'undone' || outcome === 'cancelled') && amend !== '') {
          if (useUndoQueue.getState().restoredNotes[runId] === amend) takeRestoredNote(runId);
          if (outcome === 'undone') restoreNote(planNoteKey(runId, instance), amend);
        }
      })
      .catch(() => {
        // The retry has the note already (`sentPlanNotes`): it never waits in the shared slot.
        if (amend !== '' && useUndoQueue.getState().restoredNotes[runId] === amend) takeRestoredNote(runId);
        // The refusal is in the shared action state, which the card renders.
      })
      .finally(() => { sending.current = false; });
  };
  answerRef.current = (note) => answer(note);
  const go = (): void => {
    if (deliverRefused || planHold !== null) return;
    if (card.kind === 'deliver' && card.state !== 'confirm') { setUi((u) => ({ ...u, confirming: instance })); return; }
    answer();
  };
  const notNow = (): void => {
    if (ask === null) { setUi({ dismissed: instance, confirming: null }); return; }
    // §4.7 Not now = approve-with-amend whose steps are the ACCEPTED rev's: the proposal was never
    // accepted, so nothing accepted is removed; the floor stays the accepted rev's (empty). Posted
    // through the one decision path; the card then keeps the proposal with "Bring it back".
    if (sending.current || gate === undefined) return;
    sending.current = true;
    commitGateDecision(runId, { approve: true, plan: { steps: ask.acceptedSteps.map((s) => ({ catalog: s.catalog, id: s.id })) } },
      { expect: { ord: gate.ord, receivedAt: gate.receivedAt }, notice: { preview: 'The conversation goes on; nothing is built. The proposal stays in the thread.', sent: 'Not now — the conversation goes on; nothing was built.' }, receipt: { kind: 'plan', chosenLabel: 'Not now' } })
      .then((outcome) => { if (outcome === 'sent') setUi({ dismissed: instance, confirming: null }); })
      .catch(() => { /* the refusal is in the shared action state, which the card renders */ })
      .finally(() => { sending.current = false; });
  };
  // studio#923: a hand-over QE refused takes the skip IN PLACE (crew's gate action `skip_qe`, a required reason, the
  // gate's undo window), never only by starting the job again.
  const skipQe = (why: string): void => {
    const reason = why.trim();
    if (reason === '' || sending.current || gate === undefined) return;
    sending.current = true;
    const deliver = { deliver: { branch: (view.session as unknown as { run_branch?: string }).run_branch ?? null, repo: null, card: deliverLine(view, gate) } };
    // crew#1181's offer (`GET /runs/:id/gate .skipQe`, action `skip_qe`, a reason required); the gate's `ord` pins the
    // answer to this hand-over (a moved gate is a 409, never a skip somewhere else).
    commitGateDecision(runId, { approve: true, action: SKIP_QE_ACTION, amend: reason, ord: gate.ord } as unknown as GateAnswer,
      { ...deliver, expect: { ord: gate.ord, receivedAt: gate.receivedAt }, receipt: { kind: 'deliver', chosenLabel: SKIP_QE_SEND } })
      .catch(() => { /* the refusal is in the shared action state, which the card renders */ })
      .finally(() => { sending.current = false; });
  };
  // studio#1113: any other listed answer, by its token, with the person's words when given.
  const listedAnswer = (token: string, why?: string): void => {
    if (sending.current || gate === undefined) return;
    sending.current = true;
    commitGateDecision(runId, listedGateAnswer(token, why, gate.ord),
      { expect: { ord: gate.ord, receivedAt: gate.receivedAt }, receipt: { kind: card.kind === 'deliver' ? 'deliver' : 'plan', chosenLabel: token } })
      .catch(() => { /* said in the shared action state */ })
      .finally(() => { sending.current = false; });
  };
  // The listed send-back carries words when the person gives them.
  const sendBack = (why: string): void => {
    const note = why.trim();
    if (sending.current || gate === undefined) return;
    sending.current = true;
    commitGateDecision(runId, listedGateAnswer(OFFER_REQUEST_CHANGES, note, gate.ord),
      { expect: { ord: gate.ord, receivedAt: gate.receivedAt }, receipt: { kind: card.kind === 'deliver' ? 'deliver' : 'plan', chosenLabel: 'Sent back' } })
      .catch(() => { /* said in the shared action state */ })
      .finally(() => { sending.current = false; });
  };
  // §4.7 End = reject: the path is cancelled, the conversation is over.
  const end = (why?: string): void => {
    if (sending.current || gate === undefined) return;
    sending.current = true;
    // studio#606 (1): on a deliver card the same reject is "Stop the run" — the run is cancelled.
    const notice = card.kind === 'deliver'
      ? { preview: 'The run stops here; nothing is pushed.', sent: 'Stopped the run; nothing was pushed.' }
      : ask === null
        ? { preview: 'The job stops before anything is built.', sent: 'Stopped the job; nothing was built.' }
        : { preview: 'The conversation ends; the helpers stand down.', sent: 'Ended the conversation.' };
    // Stop asks why (DES-GUIDED-CHAT §4): the words ride the reject into the Decisions ledger.
    commitGateDecision(runId, listedGateAnswer(OFFER_REJECT, why, gate.ord), { expect: { ord: gate.ord, receivedAt: gate.receivedAt }, notice, receipt: { kind: card.kind === 'deliver' ? 'deliver' : 'plan', chosenLabel: card.end ?? PLAN_STOP } })
      .catch(() => { /* said in the shared action state */ })
      .finally(() => { sending.current = false; });
  };

  // (mockup learn-and-panels h) The plan or the hand-over as a guided ask: every way on is a card, the move recommended
  // and preselected, the one you are on says what happens, and one primary takes it — through the same handlers (and
  // the same 10 s undo) the buttons had. A hand-over crew refuses keeps Deliver as a card, disabled, with why.
  type Way = AskOption & { testid: string; run: (reason?: string) => void };
  const ways: Way[] = [];
  // Held for a review that another agent of this job already gave once: it can give it again, where the engine takes the work
  // back. Not where that agent is benched, or QE refuses the delivery as well.
  const benched = new Set(runBenchesOf(view.session).map((b) => b.cli));
  const sendBackHelps = heldForReview && !deliverRefused && offered.has(OFFER_REQUEST_CHANGES) && lapsed?.by.some((seat) => !benched.has(seat)) === true;
  // "Run QE again" is a send-back (the rewind): with the engine's list, only where the list takes one.
  if (deliverRefused && rerun.offer !== null && (listed === undefined || offered.has(OFFER_REQUEST_CHANGES))) {
    ways.push({ id: 'qe-again', token: 'qe-again', label: 'Run QE again', consequence: rerun.offer.consequence, recommended: true, testid: 'session-proposal-qe-again',
      ...(rerun.state.kind === 'sending' ? { disabled: 'Starting it again…' } : {}), run: () => { void rerun.rerun(); } });
  }
  if (offered.has(SKIP_QE_ACTION)) {
    ways.push({ id: 'skip-qe', token: SKIP_QE_ACTION, label: 'Skip QE with a reason…', consequence: SKIP_QE_CONSEQUENCE,
      ...noteOption(listed?.find((a) => a.action === SKIP_QE_ACTION)?.note ?? 'required'), testid: 'session-proposal-skip-qe',
      ...(rerun.offer === null && deliverRefused ? { recommended: true } : {}), run: (r) => skipQe(r ?? '') });
  }
  if (offered.has(OFFER_APPROVE)) ways.push({
    id: 'go', token: 'approve', label: draft !== null ? 'Approve with these changes' : card.act, testid: deliverRefused ? 'session-proposal-go' : 'session-proposal-option',
    consequence: card.kind === 'deliver'
      ? `${card.why ?? 'Hands the work over.'} You confirm once more before it leaves studio.`
      : draft !== null ? 'Your changes go with the approval; the helpers build the plan as you edited it. You can undo for 10 s.'
        : ask !== null ? 'The conversation becomes a build with these steps; review runs on a different helper.'
          : 'The helpers start on this plan; nothing is delivered until you say so.',
    ...(deliverRefused ? { disabled: 'Refused until QE acceptance passes' }
      : planHold !== null ? { disabled: planHold } : lapsed !== null ? {} : { recommended: true }),
    run: () => go(),
  });
  // studio#1113: a send-back the gate lists (a plan gate's: the plan goes back to its lead with your note) is drawn too.
  // studio#1114: a gate whose payload `choices` name it (no list yet: a live frame before its read) draws it too.
  if (offered.has(OFFER_REQUEST_CHANGES)) {
    ways.push({ id: 'send-back', ...(sendBackHelps ? { recommended: true } : {}), token: OFFER_REQUEST_CHANGES, label: card.kind === 'plan' ? 'Send the plan back…' : 'Send back…',
      ...noteOption(listed?.find((a) => a.action === OFFER_REQUEST_CHANGES)?.note ?? 'required'),
      testid: 'session-proposal-send-back',
      consequence: card.kind === 'plan' ? 'The plan goes back to its lead with your note, and comes back here as a new revision. Nothing runs meanwhile.'
        : 'The work goes back to the builder with your note.',
      run: (r) => sendBack(r ?? '') });
  }
  // studio#1113: every other answer the gate lists is drawn too (an intent amendment on a hand-over, a named arm), worded
  // by its intent and sent as `{approve: true, action}` with the person's words where it takes them. An edited plan needs
  // the plan editor (`onEdit`, drawn below when `edit_plan` is listed).
  for (const a of listed ?? []) {
    if (DRAWN_HERE.has(a.action)) continue;
    const [c] = choicesForAction(a, (cli) => cli);
    if (c === undefined) continue;
    ways.push({ id: `act:${a.action}`, token: a.action, label: c.label, consequence: c.title, testid: `session-proposal-act-${a.action}`,
      ...noteOption(a.note),
      run: (r) => listedAnswer(a.action, r) });
  }
  if (draft !== null) {
    ways.push({ id: 'drop', token: 'drop', label: 'Drop the changes', consequence: 'Your edits are dropped and the plan stays as proposed. Nothing is sent.', testid: 'session-proposal-drop-draft',
      run: () => dropGateDraft(runId, draft.gateKey) });
  }
  // studio#1175: the plan editor is offered exactly where the engine lists `edit_plan` (no list, an older daemon: as before).
  // While a capable daemon's list is still being read the control waits (it never flashes for a gate that will not list it); a
  // run that is not a planned one needs the held plan read first (when the engine lists the edit), or the editor would only say it cannot open.
  const editListed = listed !== undefined ? offered.has('edit_plan') : !listPending;
  if (chat && planHold === null && card.kind === 'plan' && onEdit !== undefined && (editing || (editListed && (plannedRun(view) || listed === undefined || planGate.view !== null)))) {
    ways.push({ id: 'edit', token: 'edit', label: editing ? 'Done editing' : 'Change something', testid: 'session-proposal-edit',
      consequence: editing ? 'Closes the plan editor; your changes stay on this card until you approve or drop them.'
        : 'Opens the plan editor under this message: change, add or reorder steps. Nothing is sent until you approve.',
      run: () => onEdit() });
  }
  if (heldForReview) {
    ways.push({ id: 'relaunch-review', token: 'relaunch-review', label: 'Start again with another agent…', ...(deliverRefused || sendBackHelps ? {} : { recommended: true }), testid: 'session-proposal-relaunch-review',
      consequence: 'Opens the launch form with this job’s brief. Choose two agents there; this job and its work stay here.',
      run: () => { setRetryPrefill(retryPrefillOf(view)); goTo('/runs/new'); } });
  }
  if (deliverRefused) {
    ways.push({ id: 'relaunch', token: 'relaunch', label: 'Start again with QE skipped…', testid: 'session-proposal-relaunch-skip-qe',
      consequence: 'Opens the launch form with this job’s brief and Skip QE acceptance ticked; this job stays here.',
      run: () => { setRetryPrefill({ ...retryPrefillOf(view), skipQe: true }); goTo('/runs/new'); } });
  }
  ways.push({ id: 'not-now', token: 'not-now', label: 'Not now', testid: 'session-proposal-not-now',
    consequence: ask === null ? 'Hides this here. Nothing is sent: the question stays open and the run waits for you.' : 'The conversation goes on; nothing is built. The proposal stays here.',
    run: () => notNow() });
  // (mockup learn-and-panels h: "Don't start") A plan gate's own reject arm is a card too: the job stops before anything
  // is built. The ask path's End and the hand-over's Stop the run are the card's own words.
  const endLabel = card.end ?? (card.kind === 'plan' && ask === null && gate !== undefined ? PLAN_STOP : undefined);
  if (endLabel !== undefined && offered.has(OFFER_REJECT)) {
    ways.push({ id: 'end', token: 'reject', label: endLabel, tone: 'danger',
      ...noteOption(listed?.find((a) => a.action === OFFER_REJECT)?.note ?? 'required'), testid: 'session-proposal-end',
      consequence: card.kind === 'deliver' ? 'The job stops here; nothing is pushed.'
        : ask === null ? 'The job stops before anything is built; nothing changes in the repository.' : 'The conversation ends; the helpers stand down.',
      run: (r) => end(r) });
  }
  const proposalAsk: Ask = {
    id: `${runId}:${instance}`, host: 'gate', from: { kind: 'engine', id: 'engine', label: card.kind === 'deliver' ? 'Hand-over' : 'Plan approval' },
    prompt: lapsedHeadline ?? card.text, kind: 'choose', answeredBy: 'person', undoMs: 10_000, record: 'You chose: {label}',
    // The ask carries the options only; each way's test id and handler stay with `ways`.
    options: ways.map((w): AskOption => {
      const o: Partial<Way> = { ...w };
      delete o.testid;
      delete o.run;
      return o as AskOption;
    }),
  };
  const primaryId = deliverRefused ? 'session-proposal-primary' : 'session-proposal-go';
  const reasonOf = (o: AskOption): AskReason => o.id === 'skip-qe'
    ? { label: 'Why QE acceptance is skipped', placeholder: 'Why QE acceptance is skipped (the seats couldn’t run the tests, you checked it yourself)…', send: SKIP_QE_SEND,
      consequenceTestId: /* testid */ 'session-proposal-skip-qe-consequence' }
    // studio#1170 review r1: a listed answer's box is worded for what it sends, never as a Stop.
    : o.id === 'send-back'
      ? { label: card.kind === 'plan' ? 'What should change in the plan' : 'What to change', placeholder: 'Say what to change…', send: card.kind === 'plan' ? 'Send the plan back' : 'Send it back' }
    : o.id.startsWith('act:')
      ? { label: 'Your words (they go with the answer)', placeholder: 'Say it in a line or two…', send: o.label.replace(/…$/u, '') }
    : { label: card.kind === 'deliver' || ask === null ? 'Why stop? (kept with the record)' : 'Why end it? (kept with the record)', placeholder: 'One line is enough',
      send: card.kind === 'deliver' || ask === null ? 'Stop with this reason' : 'End with this reason' };
  const waysCard = (
    <>
      {planHold !== null && (
        <p className="wk-prop-why" role="status">
          {planHold}{' '}
          {(!waiting || listPending) && <button type="button" onClick={() => {
            if (listPending) void refreshGate(runId);
            else void loadPlanGate(runId);
          }}>Reload plan</button>}
        </p>
      )}
      <AskCard
        // Editor, draft or refusal changes put the selection back on the recommended move.
        key={`${instance}:${planHold === null ? 'ready' : 'reading'}:${editing ? 'e' : ''}:${draft !== null ? 'd' : ''}:${deliverRefused ? 'refused' : ''}`}
        ask={proposalAsk}
        header={false}
        busy={action.busy}
        // The review can be read after the card is drawn: what was preselected then gives way (a person's own pick stays).
        {...(sendBackHelps ? { start: 'send-back' } : lapsed !== null && !heldForReview && !deliverRefused ? { start: null } : {})}
        onSelect={setPicked}
        testIds={{ root: /* testid */ 'session-proposal-ask', group: /* testid */ 'session-proposal-choices', option: /* testid */ 'session-proposal-option',
          consequence: /* testid */ 'session-proposal-consequence', confirm: primaryId,
          send: picked === 'skip-qe' ? /* testid */ 'session-proposal-skip-qe-send' : primaryId,
          reason: picked === 'skip-qe' ? /* testid */ 'session-proposal-skip-qe-reason' : /* testid */ 'session-proposal-reason-text' }}
        optionProps={(o) => {
          const w = ways.find((x) => x.id === o.id);
          return { 'data-testid': w?.testid, 'data-option': o.id, ...(o.id === 'edit' ? { 'aria-expanded': String(editing) } : {}),
            ...(o.id === 'go' && deliverRefused ? { 'aria-describedby': `${runId}-go-why` } : {}) };
        }}
        confirmProps={(o) => (o?.id === 'go' ? { 'data-draft': draft !== null ? 'true' : 'false' } : {})}
        confirmExtra={(o) => (o?.id === 'go' && card.kind === 'deliver' && seat.record !== null
          ? <span data-testid="session-proposal-track-record" className="wk-session-gate-record">{seat.record}</span> : null)}
        reasonFor={reasonOf}
        // The undo window is said only for a way on that answers the gate (Change something, Drop the changes and a
        // relaunch send nothing).
        footnote={picked === 'go' && card.kind === 'deliver' ? 'Deliver asks once more before anything leaves studio.'
          : picked === 'go' || picked === 'end' || picked === 'skip-qe' || (picked === 'not-now' && ask !== null) ? 'You can undo for 10 s after you continue.' : null}
        onAnswer={(a) => ways.find((w) => w.id === a.option)?.run(a.reason)}
      />
    </>
  );

  return (
    <div ref={cardRef} tabIndex={-1} data-testid="session-proposal" data-undo-host="proposal-card" data-run-id={runId} data-kind={card.kind} data-state={card.state} data-variant={variant} className={`wk-prop wk-prop--${card.state}${chat ? ' wk-prop--chat' : ''}`}>
      {(card.state === 'ask' || card.state === 'confirm') && (
        <>
          {/* (mockup ui-v2-gate) The cause as the headline: a hand-over QE refused says that, first. */}
          <h2 data-testid="session-proposal-text" className="wk-prop-text wk-gate2-q">{releaseOffered ? releaseText : heldForReview ? REVIEW_HELD_DELIVERY : deliverRefused && card.state === 'ask' ? QE_REFUSED_DELIVER : lapsedHeadline ?? card.text}</h2>
          {releaseOffered ? null : heldForReview
            ? <p data-testid="session-proposal-why" className="wk-prop-why wk-gate2-p">{sendBackHelps ? REVIEW_LAPSED_DELIVERY_WHY : REVIEW_HELD_DELIVERY_WHY}</p>
            : deliverRefused && card.state === 'ask'
            ? <p data-testid="session-proposal-why" className="wk-prop-why wk-gate2-p">Delivery is refused until QE acceptance passes. {offered.has(SKIP_QE_ACTION)
              ? (rerun.offer !== null ? 'Run it again so QE checks it, or skip QE here with a reason.' : 'Skip QE here with a reason, or stop it.')
              : (rerun.offer !== null ? 'Run it again so QE checks it, or stop it.' : 'Start it again with QE skipped, or stop it.')}</p>
            : card.why !== null && card.state === 'ask' && <p data-testid="session-proposal-why" className="wk-prop-why wk-gate2-p">{card.why}</p>}
          {lapsed !== null && !heldForReview && <p data-testid="session-proposal-review-lapsed" className="wk-prop-why wk-gate2-p"><b><ReviewLine review={lapsed.review} /></b></p>}
          {/* studio#891 (wicked-core#1045): what the review deferred to the opened pull request, before the choices. */}
          {card.kind === 'deliver' && card.state === 'ask' && afterDelivery.length > 0 && (
            <div data-testid="session-proposal-after-delivery" className="wk-prop-why wk-gate2-p">
              <p>After delivery, check these on the pull request before you merge:</p>
              <ul className="list-disc pl-5">{afterDelivery.map((item, i) => <li key={i}><Markdown>{showText(item)}</Markdown></li>)}</ul>
            </div>
          )}
          {card.state === 'confirm' && card.confirm !== null ? (
            <div data-testid="session-proposal-confirm" role="alertdialog" aria-label={`Are you sure? ${card.confirm.q}`} className="wk-prop-confirm">
              <p className="wk-prop-why"><b>Are you sure? {card.confirm.q}</b> {card.confirm.w}</p>
              <div className="wk-prop-btns">
                <button ref={yesRef} type="button" data-testid="session-proposal-confirm-yes" onClick={() => answer()} disabled={deliverRefused} className="wk-prop-btn wk-prop-btn--danger">{card.confirm.a}</button>
                <button type="button" data-testid="session-proposal-confirm-cancel" onClick={() => setUi((u) => ({ ...u, confirming: null }))} className="wk-prop-btn wk-prop-btn--ghost">Cancel</button>
              </div>
            </div>
          ) : (
            <>
              {draft !== null && <p data-testid="session-proposal-draft" className="wk-prop-why"><b>{draftLine(draft, planWords)}</b> Approving sends your changes with it; nothing has been sent yet.</p>}
              <div className="wk-gate2-decide">{waysCard}</div>
              {/* The disabled Deliver's reason (read by assistive tech; the headline and sentence already say it). */}
              {deliverRefused && <p id={`${runId}-go-why`} data-testid="session-proposal-go-why" className="wk-visually-hidden">Delivery is refused until QE acceptance passes.</p>}
            </>
          )}
          {/* (DES-PM-001 §5) The deliver gate: what crew would post to the issues this job addresses, each confirmed or skipped. */}
          {card.kind === 'deliver' && card.state === 'ask' && <TrackerActions runId={runId} stage="gate" title={actionJobTitle(view.session.problem)} data-testid="session-proposal-tracker-actions" />}
          {/* (review of the dock) Compact by default: the why of the plan, what QE recorded, the receipt and the
              delivery's own details are behind one "More about this". */}
          <details data-testid="session-proposal-more-about" className="wk-gate2-about">
            <summary className="wk-gate2-link wk-gate2-about-sum">More about this</summary>
            <div className="wk-gate2-about-body">
              {card.kind === 'deliver' && drift !== null && <DriftLine drift={drift} />}
              {/* S16a-1b: the plan gate's score, band, the score's reasons and the floor's additions (PlanGateSummary's own testids kept). */}
              {card.kind === 'plan' && card.state === 'ask' && ask === null && gate !== undefined && (
                <details data-testid="session-proposal-plan-why" className="wk-prop-deliver-detail">
                  <summary className="wk-prop-deliver-summary">Why this plan</summary>
                  <PlanGateSummary view={planGate.view} />
                </details>
              )}
              {/* WT-U2: what the acceptance gate says before the hand-over — crew's line, studio's tone. */}
              {card.kind === 'deliver' && accept !== null && (
                <p data-testid="session-proposal-acceptance" data-tone={accept.tone} className={`wk-prop-why wk-prop-accept wk-prop-accept--${accept.tone}`}>{accept.text}</p>
              )}
              {card.kind === 'deliver' && accept !== null && accept.detail !== undefined && (
                <TechDetails data-testid="session-proposal-acceptance-detail" summary="What QE acceptance recorded" text={accept.detail} />
              )}
              {/* A re-opened deliver gate after a failed hand-over: what checked the work, never "accepted". */}
              {card.kind === 'deliver' && deliveryReceipt !== null && <AssuranceReceipt receipt={deliveryReceipt} review={jobMark} passed={passedUnlessUnsaved(view.session, deliverFailure === null ? true : null)} testId="session-proposal-assurance" />}
              {/* (DES-KNOWLEDGE-DATA-001 §7.9) Which data sources the job's agents read, on the plan and hand-over gates too. */}
              {card.state === 'ask' && <RunDataUse runId={runId} refresh={eventsRaw?.length ?? 0} testId="session-proposal-data-use" />}
              {/* The way on: turn QE acceptance off for later jobs (the link lands on the switch), or what else. */}
              {deliverRefused && card.state === 'ask' && <QeDeliveryFixLine refusalKey={`${runId}:parked`} testId="session-proposal-qe-fix" />}
          {/* The engine's own card (the origin's path, the run branch): underneath only (studio#444). */}
              {card.kind === 'deliver' && (() => {
                // Branch: prefer session.run_branch; fall back to the diff's branch field (source:'branch').
                const branch = (view.session as unknown as { run_branch?: string }).run_branch ?? runDiff?.branch;
                const repoName = repoNameOf(view);
                const identity = deliverIdentityOf(view.units, gate?.ord);
                // Primary diffstat: parse GET /runs/:id/diff?base=merge-base (files changed / +lines / −lines).
                // Fallback: changed-file count from repoChecksEvaluated event when diff is unavailable.
                let diffstatText: string | null = runDiff !== null && typeof runDiff.diff === 'string' ? diffstatOf(runDiff.diff) : null;
                if (diffstatText === null) {
                  // Fallback: event-based changed-file count when diff is unavailable, empty, or parsed to 0.
                  const events = eventsRaw ?? [];
                  const deliverOrd = gate?.ord;
                  const repoChecksEv = deliverOrd !== undefined
                    ? [...events].reverse().find(
                        (e) => (e as unknown as { type?: string; ord?: number }).type === 'repoChecksEvaluated'
                          && (e as unknown as { ord?: number }).ord === deliverOrd,
                      )
                    : undefined;
                  const changedFiles = repoChecksEv !== undefined
                    ? ((repoChecksEv as unknown as { changed?: unknown }).changed)
                    : undefined;
                  const changedCount = Array.isArray(changedFiles) ? changedFiles.length : null;
                  if (changedCount !== null && changedCount > 0) {
                    diffstatText = `${changedCount} file${changedCount === 1 ? '' : 's'} changed`;
                  }
                }
                const floorView = gate !== undefined
                  ? (gateVerdictFor(eventsRaw ?? [], gate.ord, gate.prompt)?.floor ?? null)
                  : null;
                return (
                  <details data-testid="session-proposal-deliver-detail" className="wk-prop-deliver-detail">
                    <summary className="wk-prop-deliver-summary">Delivery details</summary>
                    {diffstatText !== null && (
                      <p data-testid="session-proposal-deliver-diffstat">
                        {diffstatText}
                      </p>
                    )}
                    {branch !== undefined && (
                      <p data-testid="session-proposal-deliver-branch">Branch: <code>{branch}</code></p>
                    )}
                    {repoName !== null && (
                      <p data-testid="session-proposal-deliver-repo">Repository: <code>{repoName}</code></p>
                    )}
                    {identity !== null && (
                      <p data-testid="session-proposal-deliver-identity">
                        {identity.login !== null
                          ? <>Pushes as: <code>{identity.login}</code> ({identity.source})</>
                          : identity.text}
                      </p>
                    )}
                    {floorView !== null && (floorView.checks.length > 0 || floorView.skipped.length > 0) && (
                      <div data-testid="session-proposal-deliver-checks">
                        {floorView.checks.map((c, i) => {
                          const o = checkOutcome(c);
                          return <p key={i} data-testid="session-proposal-deliver-check">{c.name} · {o.ok ? 'passed' : 'failed'} · {o.word} · {Math.round(c.durationMs / 1000)} s</p>;
                        })}
                        {floorView.skipped.map((name, i) => (
                          <p key={`skip-${i}`} data-testid="session-proposal-deliver-check">{name} · skipped</p>
                        ))}
                      </div>
                    )}
                    {/* core#686: the approved intent amendments the hand-over carries, off the unit's own field. */}
                    {unitAmendmentsOf(view.units, gate?.ord).map((a, i) => (
                      <p key={`amend-${i}`} data-testid="session-proposal-deliver-amendment">Approved amendment: {showText(a)}</p>
                    ))}
                    <Tech data-testid="tech-proposal-deliver-card" parts={[deliverCardOf(view, gate)]} block />
                  </details>
                );
              })()}
            </div>
          </details>
        </>
      )}
      {card.state === 'run' && (
        <p className="wk-prop-status">
          <span aria-hidden className="wk-desk-dot wk-desk-dot--working" />
          <b>{card.runLabel}</b>
          <span data-testid="session-proposal-live" className="wk-prop-live">{card.live}</span>
        </p>
      )}
      {/* studio 0.16.4: the answer's countdown, what happens, Undo and the result, on this card. */}
      {/* A failed send is the card's own "Didn't work" (or the QE refusal), beside Try again: not said twice. */}
      <InlineUndo host="proposal-card" keys={[gateKeyOf(runId)]} ownFailure />
      {card.state === 'cancelled' && (
        <p className="wk-prop-status">
          <b>Cancelled</b>
          <span data-testid="session-proposal-outcome" className="wk-prop-live">{card.out}</span>
        </p>
      )}
      {card.state === 'done' && (
        <p className="wk-prop-status">
          <span aria-hidden className="wk-prop-tick">✓</span>
          <b>Done</b>
          {(card.handed === null || (card.handed.href === null && card.handed.branch === null)) && <span data-testid="session-proposal-outcome" className="wk-prop-live">{card.out}</span>}
          {/* studio#575: where the work went, on the card the operator approved it from — the same
              `Pull request ↗` the Handed-over row carries; the branch when no PR was opened. */}
          {card.handed !== null && card.handed.href !== null && (
            <span className="wk-prop-live"> · <a href={card.handed.href} target="_blank" rel="noreferrer" data-testid="session-proposal-pr">Pull request ↗</a></span>
          )}
          {card.handed !== null && card.handed.href === null && card.handed.branch !== null && (
            <span data-testid="session-proposal-branch" className="wk-prop-live"> · branch <code>{card.handed.branch}</code></span>
          )}
        </p>
      )}
      {card.state === 'done' && card.kind === 'deliver' && deliveryReceipt !== null && <AssuranceReceipt receipt={deliveryReceipt} review={jobMark} passed={passedUnlessUnsaved(view.session, unverified ? null : true)} testId="session-proposal-assurance" />}
      {card.state === 'done' && card.kind === 'deliver' && <DeliveryAssuranceLines recorded={recordedDelivery} testIdPrefix="session-proposal" />}
      {card.state === 'fail' && (
        <>
          {/* crew refused the hand-over because QE acceptance hasn't passed: why, and the way to the setting. */}
          {action.qeRefusal === true
            ? <QeRefusalWarning kind="delivery" refusalKey={runId} detail={action.errorDetail ?? null} testId="session-proposal-qe-refused" />
            : (
              <p className="wk-prop-status">
                <b className="wk-prop-bad">Didn’t work</b>
                <span data-testid="session-proposal-reason" className="wk-prop-live">{card.reason}</span>
              </p>
            )}
          {card.canRetry && (
            <>
              {draft !== null && <p data-testid="session-proposal-draft" className="wk-prop-why"><b>{draftLine(draft, planWords)}</b> Approving sends your changes with it; nothing has been sent yet.</p>}
              <div className="wk-gate2-decide">{waysCard}</div>
            </>
          )}
        </>
      )}
      {card.state === 'no' && (
        <p className="wk-prop-status">
          <span data-testid="session-proposal-no" className="wk-prop-live">{card.text}</span>
          <button type="button" data-testid="session-proposal-bring-back" onClick={() => { if (ask !== null) onBringBack?.(); else setUi({ dismissed: null, confirming: null }); }} className="wk-since-toggle">Bring it back</button>
        </p>
      )}
    </div>
  );
}
