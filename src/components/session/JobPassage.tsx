import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { JobVisibilityNotice } from '../JobVisibilityNotice.js';
import { create } from 'zustand';
import { api } from '../../api/client.js';
import type { ChatPlanOffer, ProposalRevisionEdits, ProposalToken, SessionView } from '../../api/types.js';
import { ApiError } from '../../api/errors.js';
import { rigorLabel, type RigorProfile } from '../../api/rigorPreview.js';
import type { ArtifactProposal, ProposalEdits } from '../../api/chatArtifacts-wire.js';
import { proposalRefusal } from '../../board/artifactProposal.js';
import { documentCheckWords } from '../../board/documentCheckWords.js';
import { documentStandInOf } from '../../board/documentStandIn.js';
import { useDocumentStandIn } from '../../hooks/useDocumentStandIn.js';
import { inputTokenChoices, type InputTokenChoice, type InputTokenUnavailable } from '../../board/jobInputs.js';
import { commitGateDecision, gateKeyOf, type GateAnswer } from '../../board/gateActions.js';
import { gateInstance, listedGateAnswer } from '../../board/gateContract.js';
import { InlineUndo } from '../InlineUndo.js';
import { anchorOutOfView, clipAncestors, clipBounds, swapPlacement } from '../../board/swapPlacement.js';
import {
  CATALOG_CHANGED_NOTE, announceOf, changedTokenIds, foldLine, jobSettled, needsWords, proposalTarget, regionName, sentenceParts, settledLine, showsPlanRetry, withWords,
  type JobLineage, type JobReply, type JobView,
} from '../../board/jobStream.js';
import { newRequestId } from '../../board/planModel.js';
import { deliverySummary, handedOf, outcomeLine, PLAN_STOP, reportCheckOf } from '../../board/proposalCard.js';
import { seatResponder } from '../../board/responder.js';
import { workingSeat } from '../../board/silentStep.js';
import { isQueued, takeRestoredNote, useUndoQueue } from '../../board/undoQueue.js';
import { jobRunId, useJobLocal, useJobView } from '../../hooks/useJobStream.js';
import { useSessionDrafts } from '../../store/sessionDrafts.js';
import { useCapabilities } from '../../store/capabilities.js';
import { Undocked } from './DecisionDock.js';
import { jobStartPower, usePowerDefaultOn, useReviewPlan } from '../../store/reviewPlan.js';
import { completedAnswerSteps } from '../../board/runConversation.js';
import { workflowLabel } from '../../board/workflowNames.js';
import { Switch } from '../ui/Switch.js';
import { Segmented } from '../ui/Segmented.js';
import { usePressBinding } from '../../hooks/usePressBinding.js';
import { useRoster } from '../../hooks/useRoster.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useGateStore, type OpenGate } from '../../store/gates.js';
import { useRunEventStore } from '../../store/events.js';
import { failureWhy } from '../../board/failureWhy.js';
import { focusSessionComposer, useJobBinding } from '../../store/jobBinding.js';
import { openSheet, stopRun } from '../../store/sheets.js';
import { RunAssuranceLabel } from './AssuranceReceipt.js';
import { earlierInputWords } from '../../board/answerContext.js';
import { GateRow } from './GateRow.js';
import { isDemoRun } from '../../api/demo.js';
import { DemoScriptActions } from '../editorPorts/RecordingGateActions.js';
import { ProposalCard } from './ProposalCard.js';
import { useRunChain } from './ChainLine.js';
import { takesPlanEdit } from '../../board/planOrder.js';
import { gateDraftFor, usePlanDrafts } from '../../store/planDrafts.js';
import { proposalKindOf } from '../../board/proposalCard.js';
import { unitStepName } from '../../board/chainModel.js';
import { LiveActivity } from './LiveActivity.js';
import { RunQuestions } from './ThreadQuestions.js';
import { OrphanedRow } from './RunConversation.js';
import { RunArtifacts } from './RunArtifacts.js';
import { asksForProject, JobProjectChoices } from './JobProjectChoices.js';
import { askingChoicesShown, asksForRepo, JobRepoChoices } from './JobRepoChoices.js';
import { asksForRequirements, JobRequirementsChoices } from './JobRequirementsChoices.js';
import { moveOf, movedFrom, useJobMoves } from '../../store/jobMoves.js';
import { openChat } from '../../store/chatFlow.js';
import { PowerPauseCard } from './PowerMode.js';
import { usePower } from '../../hooks/usePower.js';
import { useRunAcceptance } from '../../hooks/useRunAcceptance.js';
import { useProvenanceStore } from '../../store/provenance.js';
import { consentDeclineOf, installUnitOf, type InstallRecord, type InstallWords } from '../../board/installOutcome.js';
import { useInstallOutcome, useOutcomeRead, type OutcomeRead } from './outcomeReads.js';
import { useDisplayText } from '../../hooks/useHomePath.js';
import { TechDetails } from '../ui/TechDetails.js';
import { mcpPath } from '../../api/mcp.js';
import { coverageHeadline, DOMAIN_EXTRACTION_ID, domainJobResultOf, requirementsNotGenerated, type DomainJobResult } from '../../board/requirementsState.js';
import { projectRequirementsPath } from '../../hooks/useRoute.js';
import { fetchReposCached } from '../../store/repoCache.js';
import { RequirementsModal } from '../RequirementsModal.js';
import { DomainScopeCard, domainScopeSeat } from '../launch/DomainScopeCard.js';
import { useDomainScope } from '../../hooks/useDomainScope.js';
import { domainScopeHeld } from '../../board/domainModel.js';
import { isOver } from '../../board/jobState.js';
import { missingOperatorPick, UNPICKED_LEAD } from '../../board/operatorPick.js';

/**
 * WICKED'S PASSAGE (DES-CATALOG-002 rev 7 §2.8.1, the v4 "Ink" direction, mockup new-job-v5): the job, inline in the
 * thread, with no box. A gold rule in the gutter and wicked's name, label and version in the margin; the sentence and
 * its tokens; crew's notes; the starting shape; the questions; the plan as an outline with Approve plan vN · Change;
 * while running, finished steps folded to one line, the current step with its own live report, the next step and the
 * checks; a gate unfolding under its step (GateRow, unchanged); the delivery. It changes in place.
 *
 * Every fact is crew's (§2.7.6): the passage only ever draws crew's newest record. A press counts only for what it
 * began on (§2.7.3 rule 6, `usePressBinding`); a swap, suggestion or question choice holds Start until crew answers
 * (Swap pending); `revising` holds Start; plan answers carry `ord` + `planRev`.
 */

/** studio#1239: whether a refused Go names reduced assurance as its way on (crew#1679 `retryWith.reducedAssurance`). */
export function reducedRetryOffered(body: unknown): boolean {
  const retry = typeof body === 'object' && body !== null ? (body as { retryWith?: unknown }).retryWith : undefined;
  return typeof retry === 'object' && retry !== null && (retry as { reducedAssurance?: unknown }).reducedAssurance === true;
}

/** What Start with reduced assurance does, said before it is pressed. */
export const REDUCED_GO_WORDS = 'Or start it with reduced assurance: the helpers who wrote the change review it themselves, labelled “Reduced assurance” on the job, every gate and the delivery.';

/**
 * F43: crew's helper_unavailable sentence ("opencode and pi can't work now; change who works on it", seat keys) in the
 * passage's words: the helpers by their display names, and without the "change who works on it" an interrupted job
 * can't do. A sentence of another shape is crew's, kept whole.
 */
export function helperRefusalWords(words: string, nameOf: (key: string) => string): string {
  const m = /^(.+?) can['’]t work now\b/u.exec(words);
  if (m === null) return `${words}.`;
  const names = m[1]!.split(' and ').map((k) => nameOf(k.trim()));
  const who = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${who} can’t work now.`;
}


const TOKEN_KIND: Readonly<Record<ProposalToken['kind'] | 'documents' | 'sources', string>> = {
  card: 'kind of job', option: 'kind of job', repo: 'repository', project: 'project', seats: 'who works on it',
  depth: 'how deep', checks: 'what checks it', detail: 'detail', documents: 'documents', sources: 'sources',
};

/** A new document has no edits of the person's own to release. */
const NO_EDITS: ReadonlySet<string> = new Set();

export function JobPassage({ chatId, revisionText, lineage, runs, sessionId, inline = false, settled = false, endSourceChat = false, navigate, rigorProfile, pendingJob, say, onChanged }: {
  chatId: string;
  lineage: JobLineage;
  /** Only the person's visible message answering this proposal, in the current chat. */
  revisionText?: string | undefined;
  endSourceChat?: boolean;
  /** The chat's runs (the launched run is found here, by the lineage's result or `from_proposal`). */
  runs: readonly SessionView[];
  sessionId: string;
  /** The chat workspace supplies the workflow heading and folds the completed job. */
  inline?: boolean;
  /** A later job in this chat followed this one: once it is over, it settles to one line (§2.8.1). */
  settled?: boolean;
  navigate?: Navigate;
  /** Send words to the chat as the person's message ("Something else…" on a token binds the composer to this). */
  rigorProfile?: RigorProfile | undefined;
  /** Crew can keep this proposal while a different job in the conversation is active. */
  pendingJob?: { reason: string; inspect: () => void } | undefined;
  say: (text: string) => void | boolean;
  /** Re-read the chat (a response landed; crew's frame follows too). */
  onChanged: () => void;
}): React.ReactElement {
  // The clock: a queued answer's countdown (from the queue's own deadline) and a fresh Go's starting window.
  const [now, setNow] = useState(() => Date.now());
  const ticking = useJobTicking(lineage, runs);
  useEffect(() => {
    if (!ticking) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const displayText = useDisplayText();
  const { view: v, run, inputs, planRetry, runRetry, gateRead, gateRetry } = useJobView(lineage, runs, now);
  /** Where this job went when it was moved to a new chat (F39/F41): said instead of "Not started". */
  const moved = useJobMoves((st) => movedFrom(st.moves, lineage));
  const roster = useRoster();
  const powerDefaultOn = usePowerDefaultOn();
  const jobPowerCap = useCapabilities((s) => s.chatJobPower);
  const helperGatesCap = useCapabilities((s) => s.chatHelperGates === true);
  const reviewPlan = useReviewPlan((s) => s.on);
  const setReviewPlan = useReviewPlan((s) => s.set);
  const press = usePressBinding();
  const local = useJobLocal();
  const swapToken = useJobLocal((s) => s.swapToken[lineage.lineage] ?? null);
  const binding = useJobBinding((s) => s.binding);
  const [error, setError] = useState<string | { standInChoice: string } | { outOfDate: string } | null>(null);
  /** F43: crew's refusal of Go again on an interrupted job (its sentence and code), said in place of "Interrupted". */
  const [goRefusal, setGoRefusal] = useState<{ words: string; code: string | null } | null>(null);
  // It speaks for the interrupted job only: once the job moves on (started, Not now, replaced), it goes.
  useEffect(() => { if (v.phase !== 'interrupted' && v.phase !== 'starting') setGoRefusal(null); }, [v.phase]);
  /** studio#1239: the proposal whose Start crew refused with `retryWith: { reducedAssurance: true }` (crew#1679: e.g.
   *  `no_independent_reviewer`, every helper wrote the change): its card offers Start with reduced assurance. */
  /** Bound to the version refused (its pid and {@link proposalTarget}): a re-resolution under the same pid offers none
   *  (codex r1). */
  const [reducedRetry, setReducedRetry] = useState<{ pid: string; target: string } | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  /** The run the open "Stop the job?" confirm was made for: it never stops another run. */
  const [confirmStop, setConfirmStop] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  /** (studio#1335) The proposal target whose every question choice is shown ("N more" pressed); another target folds. */
  const [allChoicesFor, setAllChoicesFor] = useState<string | null>(null);
  /** The first choice "N more" revealed: it takes the focus once drawn. */
  const revealFrom = useRef<string | null>(null);
  const repliesBox = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const id = revealFrom.current;
    if (id === null || allChoicesFor === null) return;
    revealFrom.current = null;
    repliesBox.current?.querySelector<HTMLButtonElement>(`[data-reply="${CSS.escape(id)}"]`)?.focus();
  }, [allChoicesFor]);
  const [openSwap, setOpenSwap] = useState<string | null>(null);
  const [explain, setExplain] = useState(false);
  const head = lineage.head;
  const pid = head.pid;
  const previousRunId = lineage.decisions.filter((decision) => decision.pid !== pid && decision.runId !== null).at(-1)?.runId;
  const previousLandingFailure = run === null && previousRunId !== undefined
    ? runs.find((view) => view.session.id === previousRunId)?.session.landing_failed : undefined;
  // (operator ruling 2026-11-06; api-types 0.196.0) Power mode for new jobs is on and crew says this job's Start can
  // choose (`powerChoice`): the passage offers Review plan before Start, as the chat box does. Off = a power run (no plan
  // gate), on = it stops at its plan. A job that can't choose reviews its plan and says so.
  const preStart = v.phase === 'proposed' || v.phase === 'asking' || v.phase === 'revising' || v.phase === 'swapPending' || v.phase === 'interrupted';
  const pt = proposalTarget(head.proposal);
  const [wording, setWording] = useState<{ target: string; text: string | null } | null>(null);
  const wordingKey = JSON.stringify([chatId, pid, pt, head.turnId]);
  const skipped = (note: string): boolean => note.startsWith('Not changed:') && note.includes("isn't in what you said");
  const needsWording = inline && preStart && v.notes.some(skipped) && revisionText?.trim();
  const proposedWords = wording?.target === wordingKey ? wording.text : revisionText ?? '';
  const decidingWords = Boolean(needsWording && proposedWords !== null);
  const exactWords = proposedWords?.trim() ?? '';
  const additions = v.proposal.details ?? [];
  const [reviewers, setReviewers] = useState<{ target: string; keys: string[] } | null>(null);
  const selectedReviewers = reviewers?.target === pt ? reviewers.keys : null;
  const producer = v.proposal.seats?.lead;
  const sharesCli = (a: string, b: string): boolean => {
    if (a.split('#')[0] === b.split('#')[0]) return true;
    const binary = roster?.find((seat) => seat.key === a)?.binary;
    return typeof binary === 'string' && binary === roster?.find((seat) => seat.key === b)?.binary;
  };
  // A named profile and the helper it runs on are both offered; picking one holds the other (`sharesCli`).
  const reviewerChoices = (roster ?? []).filter((seat) =>
    (producer == null || !sharesCli(seat.key, producer)) &&
    seat.seat_eligible_for_work !== false && seat.work_eligible !== false &&
    (seat.auth === 'signed_in' || seat.auth === 'not_required' || (seat.auth === undefined && seat.signed_in === true)));
  const offerGateMode = helperGatesCap && producer != null &&
    head.proposal.kind === 'job' && v.proposal.helperGateChoice === true &&
    (reviewerChoices.length > 0 || selectedReviewers !== null);
  const helperMode = offerGateMode && selectedReviewers !== null;
  const helperGateHeld = !helperMode ? null
    : selectedReviewers.length === 0 ? 'Choose at least one reviewer.'
      : selectedReviewers.some((key) => !reviewerChoices.some((seat) => seat.key === key)) ? 'A selected reviewer is unavailable.' : null;
  const startRigor = v.proposal.helperGateChoice === true && !v.proposal.rigorProfile ? rigorProfile : undefined;
  const shownRigor = v.proposal.rigorProfile ?? (v.phase === 'proposed' ? startRigor : undefined);
  const frozenHelperMode = (v.proposal.helperGateSeats?.length ?? 0) > 0;
  const canChoose = jobPowerCap && head.proposal.powerChoice === true && !helperMode && !frozenHelperMode;
  const offerReview = canChoose && preStart && powerDefaultOn === true;
  // A Start for a plan-gated run prepares the real plan. Approval is still
  // a separate version-bound decision, never submitted by this affordance.
  const preparePlan = inline && v.proposal.kind === 'job' && v.proposal.launch === 'run' &&
    (v.proposal.powerChoice !== true || (offerReview && reviewPlan));
  const draftDocument = inline && v.proposal.kind === 'create' && v.proposal.launch === 'document';
  const startLabel = preparePlan ? 'Review plan' : draftDocument ? 'Create draft' : null;
  const foldedSetup = inline && !v.tokensLive && !preStart && (
    v.phase === 'planHeld' || v.phase === 'running' || v.phase === 'replanning' || v.phase === 'planning'
    || v.phase === 'starting' || v.phase === 'delivered');
  // What a Start checks against after its reads (its own press draws "starting", so never the phase or the replies):
  // the version on screen, a change in flight, the offer and the choice, as now.
  const startNow = useRef({ selectedReviewers, helperMode, startRigor, canChoose, offer: canChoose && powerDefaultOn === true, review: reviewPlan, held: false, target: '', mounted: true });
  startNow.current = { ...startNow.current, selectedReviewers, helperMode, startRigor, canChoose, offer: canChoose && powerDefaultOn === true, review: reviewPlan, held: decidingWords || v.phase === 'revising' || v.phase === 'swapPending', target: proposalTarget(head.proposal) };
  useEffect(() => { startNow.current.mounted = true; return () => { startNow.current.mounted = false; }; }, []);
  const runId = run?.session.id ?? lineage.runId;
  // A recorded launch can arrive with the chat before its run has loaded.
  const loadingDocument = draftDocument && lineage.decision === 'go' && runId !== null && run === null;
  const gate = useGateStore((st) => (runId === null ? undefined : st.gates[runId]));
  const readingPlan = v.phase === 'planHeld' && v.plan === null && planRetry === null && inputs.pending === null && !inputs.answering;
  // G20 (C81): once an answer is queued or in flight, "couldn't be read" is no longer true of what the
  // person sees ("Approved plan v2"): the alert goes and the answer's own state is said (never both).
  const answered = inputs.pending !== null || inputs.answering;
  const showPlanRetry = showsPlanRetry({ phase: v.phase, planLoaded: v.plan !== null, gateLoaded: gate !== undefined, retry: planRetry !== null, run: inputs });
  // The retry alert replaces the loading hint, never an answer queued or in flight.
  const showReplyHold = !showPlanRetry || answered;
  const planRefusal = v.phase === 'planHeld' && gate?.gateKind === 'plan_approval'
    && (gate.planRev === undefined || gate.planRev === v.plan?.planRev)
    ? /\. The previous edit was refused: (.+?)\. Approve, approve with an edited plan, or reject\.$/s
      .exec(gate.prompt)?.[1]
    : undefined;
  const runEvents = useRunEventStore((st) => (runId === null ? undefined : st.byRun[runId]));
  // studio#1364: why a stopped job stopped, off the run's one audit read: a Decline at the install's consent is not a
  // failure or a stop (the pull request it delivered stays).
  const stoppedRun = v.phase === 'stopped' ? runId : null;
  useEffect(() => { if (stoppedRun !== null) useProvenanceStore.getState().load(stoppedRun, true); }, [stoppedRun]);
  const cancelStory = useProvenanceStore((st) => (stoppedRun === null ? null : st.cancelStories[stoppedRun] ?? null));
  const declined = run !== null && v.phase === 'stopped' ? consentDeclineOf(run, cancelStory) : null;
  // Until that read answers (or fails), a stopped job offers no way on: a Try again that a Decline then withdraws is a
  // press on the wrong thing.
  // The ENDED read: a live read from before the stop holds no Decline yet (codex r1).
  const storyRead = useProvenanceStore((st) => stoppedRun !== null && st.endedDone[stoppedRun] === true);
  const stoppedKnown = v.phase !== 'stopped' || storyRead;
  const installShown = useInstallOutcome(run !== null && v.phase === 'delivered' ? run : null).standing;
  // A confirm made for one run closes when the job's run is another.
  useEffect(() => { if (confirmStop !== null && confirmStop !== runId) setConfirmStop(null); }, [confirmStop, runId]);
  // A swap listbox open on one version closes when crew's next version lands; a press note about an old version goes.
  const clearNote = press.clearNote;
  useEffect(() => { setOpenSwap(null); clearNote(); }, [pt, v.plan?.planRev, clearNote]);
  // A list open when a change starts (crew's hold for a typed correction, or this tab's own) closes: a held token offers
  // nothing, so its list doesn't either.
  useEffect(() => { if (v.tokensHeld || !v.tokensLive) setOpenSwap(null); }, [v.tokensHeld, v.tokensLive]);
  // Leaving the passage leaves no binding behind it (a binding answers only what this passage drew).
  useEffect(() => () => { const b = useJobBinding.getState().binding; if (b !== null && b.replyKey.startsWith(`${lineage.lineage}:`)) useJobBinding.getState().clear(b.replyKey); }, [lineage.lineage]);

  // A swap this tab sent is answered once crew's newer version lands (or its refusal clears it): Swap pending ends.
  const swapPending = useJobLocal((s) => s.swapPending[lineage.lineage] ?? null);
  useEffect(() => {
    if (swapPending !== null && swapPending !== pid) local.setSwap(lineage.lineage, null);
  }, [swapPending, pid, lineage.lineage, local]);
  /** A revision whose answer never came (the connection dropped): its hold stays until crew's next version, and
   *  "Try again" re-sends it under the same request id (crew answers a repeat with the same proposal). */
  const [lost, setLost] = useState<{ body: Parameters<typeof api.reviseChatProposal>[1]; token: string | null; typed: string | null } | null>(null);
  /** Words the person typed for an answer crew refused, kept while the box holds something newer (never lost). */
  const [unsent, setUnsent] = useState<string | null>(null);
  const keepWords = (typed: string): void => {
    if (typed.trim() === '') return;
    if (composerFree()) useSessionDrafts.getState().setDraft(sessionId, typed); else setUnsent(typed);
  };

  // Only what changed moves (§2.7.3 rule 1): tokens whose label changed since the version seen when this passage
  // mounted wash; a page that opens on v2 washes nothing. Under reduced motion the wash is static and clears when the
  // person next interacts with the passage.
  const seenVersion = useRef(v.version);
  const [washFrom, setWashFrom] = useState<number | null>(null);
  useEffect(() => {
    if (v.version > seenVersion.current) setWashFrom(seenVersion.current);
    seenVersion.current = v.version;
  }, [v.version]);
  const washed = useMemo(() => (washFrom === null ? new Set<string>() : changedTokenIds(lineage.versions[washFrom - 1]?.proposal ?? null, v.proposal)), [washFrom, lineage.versions, v.proposal]);

  // One polite announcement of what changed, once (§2.8.6).
  const prevView = useRef<JobView | null>(null);
  const [announce, setAnnounce] = useState('');
  // A job the person asked for from an ended one (Try again, Fix it as a bug): this new passage says so once and takes
  // the focus (an explicit act's result; a passive arrival never moves focus).
  const passageRef = useRef<HTMLElement | null>(null);
  // Bound to the proposal crew answered with (its chat and lineage), whether its record mounted this passage before or
  // after the answer: no other passage, in this chat or another, ever claims it.
  const handOffFor = useHandOff((s) => (s.intent !== null && s.intent.chatId === chatId && s.intent.lineage === lineage.lineage ? s.intent : null));
  useEffect(() => {
    if (handOffFor === null) return;
    useHandOff.setState({ intent: null });
    setAnnounce(`wicked proposes the next job: ${v.proposal.what.label}`);
    queueMicrotask(() => (passageRef.current?.querySelector<HTMLElement>('[data-testid="job-passage-reply"]:not([disabled])') ?? passageRef.current)?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per intent
  }, [handOffFor]);
  useEffect(() => {
    const said = announceOf(prevView.current, v);
    if (said !== null) setAnnounce(said);
    prevView.current = v;
  }, [v]);

  // The reply that bound the composer is marked "· answering"; a Send after its target moved is refused there.
  const bound = binding !== null && binding.sessionId === sessionId && binding.replyKey.startsWith(`${lineage.lineage}:`) ? binding : null;

  // Who leads, from the proposal drawn (what Go accepted once started), never a version Go did not take.
  const lead = (v.proposal.seats?.lead ?? null);
  const leadName = lead !== null ? seatResponder(lead, roster).name : 'The lead';

  // J6 S1 (DES-j6-build S2): a domain model job shows, before Start, what its words cover in the code (crew's scope card
  // for these words and this repository). Start maps those words (crew's chat Start sends them as the scope).
  const domainJob = v.proposal.shape?.card === 'analyze-codebase' && v.proposal.shape.option === 'domain';
  // The words crew's Start sends (crew routes.ts, the job launcher: brief first, then words), never another version.
  const domainWords = (v.proposal.brief ?? v.proposal.words ?? '').trim();
  const chatScope = useDomainScope({ enabled: domainJob && preStart && v.phase !== 'interrupted', repoRef: v.proposal.repoRefs?.[0] ?? null, intent: domainWords, phrases: null });
  // Start maps what the preview matched. A ready preview can still have no targets.
  const scopeHeld = !domainJob ? null
    : chatScope.status === 'ready' && chatScope.card.targets === 0 ? 'Change the scope before starting.'
    : domainScopeHeld(chatScope.status);
  const startHeld = pendingJob?.reason ?? scopeHeld ?? helperGateHeld ??
    (decidingWords ? 'Choose whether to include your last edit first.' : null);
  // The held plan can be edited step by step where the engine takes an edited plan. While the editor is open, or changes
  // made in it wait, the plan's own card answers (it alone sends those steps), so the version's replies stand down.
  const planInstance = v.phase === 'planHeld' && v.plan !== null && run !== null ? gateInstance(gate) : null;
  const [editingPlan, setEditingPlan] = useState<string | null>(null);
  const planDraft = usePlanDrafts((s) => (runId === null || planInstance === null ? null : gateDraftFor(s.gate, runId, planInstance)));
  const planEditOpen = planInstance !== null && editingPlan === planInstance;
  const planOnCard = planEditOpen || planDraft !== null;
  const mayEditPlan = planInstance !== null && run !== null && takesPlanEdit(run, gate) && inputs.pending === null && !inputs.answering;
  // A document one helper both writes and checks: crew refused its Start and asks the person, for this job only.
  const standIn = useDocumentStandIn({
    // A job's own card is drawn here too; the question reads the kind and is only ever about a document.
    chatId, shown: head.proposal as ArtifactProposal, open: v.phase === 'proposed' && !v.tokensHeld, letChange: NO_EDITS, withText: true, box: passageRef,
    startSelector: '[data-reply="start"]', testId: 'job-passage-standin',
    send: (edits) => Promise.resolve(decide('go', false, edits)),
    onMoved: () => onChanged(),
  });
  const shownReplies = (planOnCard || standIn.asking ? [] : v.replies).map((r) => {
    if (r.id !== 'start') return r;
    if (r.enabled && startHeld !== null) return { ...r, enabled: false, held: startHeld };
    return helperMode ? { ...r, target: `${r.target}:helpers:${selectedReviewers.join(',')}` } : r;
  });

  // ── the routes ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** `allowed`: the person's OK that the same helper checks this document, with the words they were shown. */
  const decide = (decision: 'go' | 'not_now', reduced = false, allowed: ProposalEdits | null = null): Promise<void> | void => {
    // studio#1473: no Go (Start, or its reduced-assurance retry) while a domain job's scope is not ready.
    if (decision === 'go' && startHeld !== null && v.phase !== 'interrupted') return;
    setError(null);
    setGoRefusal(null);
    setReducedRetry(null);
    if (allowed === null) standIn.clear();
    // F43: a refusal of Go again is said where the passage says "Interrupted", in crew's words — never under a line that
    // still promises Go again resumes the job.
    const fromInterrupted = v.phase === 'interrupted';
    const refusedTarget = { pid, target: proposalTarget(head.proposal) };
    local.setDeciding(lineage.lineage, true);
    // What the passage showed at the press (Review plan offered, its choice, the version pressed), captured before any
    // read redraws it.
    const at = startNow.current;
    const checked = decision === 'go' && at.canChoose;
    const pressed = { offer: at.offer, review: at.review, target: at.target, reviewers: at.helperMode ? at.selectedReviewers : null, rigor: fromInterrupted ? undefined : at.startRigor };
    const send = (power: boolean | undefined): Promise<void> | void => {
      const now = startNow.current;
      if (decision === 'go') {
        // The reads took time: send only for what is still on screen (the same version, no change in flight, the choice
        // and its offer as pressed). Anything else starts nothing.
        if (!now.mounted) return;
        const why = now.target !== pressed.target ? 'Not started: this job changed while it was being checked. Look it over and press Start again.'
          : now.held ? 'Not started: your change is still being applied. Start waits for it.'
            : (now.helperMode ? now.selectedReviewers : null) !== pressed.reviewers ? 'Gate mode changed. Press Start again.'
              : !fromInterrupted && now.startRigor !== pressed.rigor ? 'Rigor changed. Press Start again.'
              : checked && (now.offer !== pressed.offer || now.review !== pressed.review) ? 'Not started: Review plan changed while the job was being checked. Press Start again.'
              : null;
        if (why !== null) { setError(why); return; }
      }
      return api.decideChatProposal(chatId, pid, { decision, ...(power !== undefined ? { power } : {}), ...(reduced ? { reducedAssurance: true } : {}), ...(allowed !== null ? { edits: allowed, standIns: true as const } : {}), ...(decision === 'go' && pressed.reviewers !== null ? { helperGateSeats: pressed.reviewers } : {}), ...(decision === 'go' && pressed.rigor !== undefined ? { rigorProfile: pressed.rigor } : {}) })
        .then(() => onChanged())
        .catch((e: unknown) => {
          const r = proposalRefusal(e);
          const mayAllow = decision === 'go' ? documentStandInOf(e) : null;
          if (mayAllow !== null) {
            // Asked once the card on screen is the one crew sent back.
            standIn.ask(mayAllow);
            onChanged();
            return;
          }
          // studio#1239: crew's typed launch refusal names its way on; a job's Go in reduced assurance is offered for it.
          if (decision === 'go' && pressed.reviewers === null && !reduced && e instanceof ApiError && reducedRetryOffered(e.body)) setReducedRetry(refusedTarget);
          // Only crew's own refusal (a 4xx) establishes that nothing started; a gateway or server failure (5xx) leaves the
          // outcome open, so it keeps the Interrupted line and says crew's words under it, as before (codex on F43).
          if (fromInterrupted && decision === 'go' && e instanceof ApiError && e.status >= 400 && e.status < 500) setGoRefusal({ words: r.words, code: r.code });
          // A generic catalog refresh also returns the replacement proposal. Once it
          // arrives in the thread it carries the notice. A refusal about a particular
          // check or helper is still shown in full, and no decision is replayed.
          else if (inline && r.code === 'catalog_changed' &&
            r.words === 'the catalog changed since this was proposed; check the job again and press Start') {
            setError({ outOfDate: pid });
          }
          else setError(r.code === 'stand_in_choice' ? { standInChoice: r.words } : r.words);
          onChanged();
        });
    };
    return (checked ? jobStartPower(pressed.offer, pressed.review, () => startNow.current.review) : Promise.resolve(undefined))
      // Checked at the press and refused: nothing was sent.
      .then(send, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => local.setDeciding(lineage.lineage, false));
  };
  const sendRevision = (body: Parameters<typeof api.reviseChatProposal>[1], token: string | null, typed: string | null = null): void => {
    setError(null);
    setLost(null);
    local.setSwap(lineage.lineage, body.revises, token, body.requestId);
    api.reviseChatProposal(chatId, body)
      .then(() => onChanged())
      .catch((e: unknown) => {
        if (!(e instanceof ApiError) || e.status === 0) {
          // No answer from crew: it may have taken the change. The hold stays; the next version or a retry ends it.
          // Only the request that still owns the hold offers a retry: an older one's late failure is moot.
          if (useJobLocal.getState().swapRequest[lineage.lineage] === body.requestId) setLost({ body, token, typed });
          onChanged();
          return;
        }
        // Crew's refusal restores the unchanged proposal: this request's hold ends (never a newer one's), and words the
        // person typed for it come back to a free box (a fresh answer is a fresh binding).
        local.endSwap(lineage.lineage, body.requestId);
        setError(proposalRefusal(e).words);
        if (typed !== null) keepWords(typed);
        onChanged();
      });
  };
  const revise = (edits: ProposalRevisionEdits, source: 'swap' | 'suggestion' | 'question', words?: string, token: string | null = null, typed: string | null = null): void => {
    sendRevision({ revises: pid, edits, source, requestId: newRequestId(), ...(words !== undefined ? { words } : {}) }, token, typed);
  };
  const gateExpect = (): { ord: number; receivedAt: number } | null => {
    // The store may advance between render and click, or while a Change reply
    // is being typed. Never borrow a successor's opening for the plan shown.
    if (runId === null || !inputs.plan?.fresh || v.phase !== 'planHeld' || v.plan === null || !gate) return null;
    const g = useGateStore.getState().gates[runId];
    if (!g || g.runId !== runId || g.runId !== gate.runId || g.lifecycle !== 'open' || g.lifecycle !== gate.lifecycle ||
        g.ord !== inputs.plan.ord || g.ord !== gate.ord || g.receivedAt !== gate.receivedAt || g.gateSeq !== gate.gateSeq ||
        g.gateKind !== gate.gateKind || (g.gateKind !== undefined && g.gateKind !== 'plan_approval') ||
        g.prompt !== gate.prompt || g.planRev !== gate.planRev || (g.planRev !== undefined && g.planRev !== inputs.plan.planRev)) return null;
    return { ord: gate.ord, receivedAt: gate.receivedAt };
  };
  const approve = (): void => {
    const p = inputs.plan;
    const expect = gateExpect();
    if (p === null || runId === null || expect === null) { setError('The plan isn’t open any more. Nothing was sent.'); return; }
    setError(null);
    commitGateDecision(runId, { approve: true, planRev: p.planRev } as GateAnswer, {
      expect,
      notice: { preview: `Plan v${p.planRev} runs; nothing is delivered until you say so.`, sent: `Approved plan v${p.planRev}.` },
      receipt: { kind: 'plan', chosenLabel: `Approve plan v${p.planRev}` },
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  const composerFree = (): boolean => (useSessionDrafts.getState().drafts[sessionId] ?? '').trim() === '' && useJobBinding.getState().binding === null;
  const answerPlan = (token: string, words: string, planRev: number, rebind: JobReply | null): boolean => {
    const text = words.trim();
    const expect = gateExpect();
    if ((rebind?.binds === true && rebind.optional !== true && text === '') || runId === null || expect === null || inputs.plan?.planRev !== planRev || isQueued(runId)) { setError('The plan moved on, or an answer is already queued. Nothing was sent.'); return false; }
    setError(null);
    const run0 = runId;
    const label = token === 'request_changes' ? 'Change' : token === 'reject' ? PLAN_STOP : rebind?.label ?? token;
    const notice = token === 'request_changes'
      ? { preview: `Sends plan v${planRev} back${text !== '' ? ' with your words' : ''}; nothing runs until you approve a new version.`, sent: `Sent plan v${planRev} back${text !== '' ? ' with your words' : ''}.` }
      : token === 'reject'
        ? { preview: 'The job stops before anything is built.', sent: 'Stopped the job; nothing was built.' }
        : { preview: `${label}: plan v${planRev}.`, sent: `${label}: answered plan v${planRev}.` };
    commitGateDecision(run0, { ...listedGateAnswer(token, text, expect.ord), planRev }, {
      expect,
      notice,
      receipt: { kind: 'plan', chosenLabel: label },
    }).then((outcome) => {
      if (outcome === 'sent' && token === 'request_changes') local.setSentBack(run0, planRev);
      // Undo hands the words back to the box, bound again to the SAME plan version (never a newer one), and only into an
      // empty box (a newer draft is never overwritten).
      // Undo, or the world cancelling it (the gate moved): the words come back, only into a box nobody else owns now
      // (no newer draft, no other binding); otherwise they stay where the queue left them and nothing is rebound. Only
      // an Undo rebinds, and only to the same plan version.
      if (outcome !== 'sent' && text !== '') {
        if (!composerFree()) return;
        // The queue hands an Undo's or a cancel's words back; a send refused before it queued (dropped) has them here.
        const back = takeRestoredNote(run0) || text;
        if (back !== '') useSessionDrafts.getState().setDraft(sessionId, back);
        if (outcome === 'undone' && rebind !== null && currentTarget.current.get(rebind.id) === rebind.target) {
          if (token === 'request_changes') bindChange(rebind, planRev);
          else if (rebind.binds) bindListed(rebind, token, planRev);
        }
      }
    }).catch((e: unknown) => {
      // The send failed: crew's words say why, and the person's words are not lost.
      setError(e instanceof Error ? e.message : String(e));
      takeRestoredNote(run0);
      keepWords(text);
    });
    return true;
  };
  const sendBack = (words: string, planRev: number, rebind: JobReply | null): boolean => answerPlan('request_changes', words, planRev, rebind);
  const reshape = (o: ChatPlanOffer): void => {
    const r = o.reshape;
    // Never beside an answer already queued or being sent for this plan (the reshape answers the same plan).
    if (r === undefined || runId === null || isQueued(runId) || v.offerHeld !== null || v.reshapeHeld !== null) return;
    if (gateExpect() === null) { setError('The plan moved on. Nothing was sent.'); return; }
    setError(null);
    // One reshape per offer: a retry reuses its request id (crew answers a repeat with the same result), and while it is
    // in flight every other answer to this plan is held.
    const requestId = reshapeIds.current.get(o.id) ?? newRequestId();
    reshapeIds.current.set(o.id, requestId);
    const run0 = runId;
    local.setReshaping(run0, true);
    api.reshapeRun(run0, {
      card: r.card, option: r.option, depth: r.depth, requestId, confirmLoss: [...r.lost, ...r.lostSeats], ord: o.ord, planRev: o.planRev,
    }).then(() => onChanged()).catch((e: unknown) => { setError(proposalRefusal(e).words); onChanged(); })
      .finally(() => local.setReshaping(run0, false));
  };
  const reshapeIds = useRef(new Map<string, string>());
  /** A hand-off after a stop or failure is being made (one at a time; a retry of a lost one reuses its request id). */
  const [handOff, setHandOff] = useState(false);
  /** An unresolved hand-off's request, kept whole: a retry resends exactly it (crew answers a repeat with the same
   *  proposal); only a hand-off that landed frees its key for a new request. */
  const handOffBodies = useRef(new Map<string, Parameters<typeof api.proposeInChat>[1]>());
  const handOffJob = (what: 'bug' | 'again'): void => {
    const p = v.proposal;
    if (run === null || handOff) return;
    const key = `${what}:${run.session.id}`;
    let body = handOffBodies.current.get(key);
    if (body === undefined) {
      const why = failureWhy(run, (runEvents ?? []) as unknown as Record<string, unknown>[], unitStepName).plain;
      // Bug: crew's Bug card, its intent the failed job and crew's own failure words. Again: the same shape and words.
      body = what === 'bug'
        ? { card: 'bug', option: null, depth: null, words: `${p.what.title} failed: ${why}`, source: 'pick', requestId: newRequestId() }
        : { card: p.shape!.card, option: p.shape!.option, depth: p.shape!.depth, ...(p.words !== undefined ? { words: p.words } : {}), source: 'pick', requestId: newRequestId() };
      handOffBodies.current.set(key, body);
    }
    setError(null);
    setHandOff(true);
    api.proposeInChat(chatId, body).then(async (res) => {
      handOffBodies.current.delete(key);
      // The person asked for the next job: ITS passage (the proposal crew answered with) takes the focus and says so.
      const made = (res as { view?: { proposal?: { pid?: unknown; lineage?: unknown } } } | undefined)?.view?.proposal;
      const madeLineage = typeof made?.lineage === 'string' ? made.lineage : typeof made?.pid === 'string' ? made.pid : null;
      if (madeLineage !== null) useHandOff.setState({ intent: { chatId, lineage: madeLineage } });
      const next = res.view?.proposal?.seats;
      if (what === 'again' && p.seats !== undefined && next !== undefined) {
        const oldKeys = new Set([...p.seats.keys, ...(p.seats.lead !== null ? [p.seats.lead] : [])]);
        const newKeys = new Set([...next.keys, ...(next.lead !== null ? [next.lead] : [])]);
        const addSeats = [...oldKeys].filter((seat) => !newKeys.has(seat));
        const removeSeats = [...newKeys].filter((seat) => !oldKeys.has(seat));
        if ((p.seats.lead !== null && p.seats.lead !== next.lead) || addSeats.length > 0 || removeSeats.length > 0) {
          await api.reviseChatProposal(chatId, {
            revises: res.view.proposal.pid,
            edits: {
              ...(p.seats.lead !== null && p.seats.lead !== next.lead ? { lead: p.seats.lead } : {}),
              ...(addSeats.length > 0 ? { addSeats } : {}),
              ...(removeSeats.length > 0 ? { removeSeats } : {}),
            },
            source: 'question',
            // Per proposal made: a second Try again of the same run revises its own proposal, never reuses this id.
            requestId: `${key}:${res.view.proposal.pid}:seats`,
          }).catch((e: unknown) => setError(`Your helper choice was not kept (${proposalRefusal(e).words}): change it in the job.`));
        }
      }
      onChanged();
    }).catch((e: unknown) => setError(proposalRefusal(e).words))
      .finally(() => setHandOff(false));
  };
  const bind = (reply: JobReply, label: string, placeholder: string, send: (text: string) => boolean): void => {
    const target = reply.target;
    useJobBinding.getState().bind({
      sessionId, replyKey: `${lineage.lineage}:${reply.id}`, label, placeholder, instance: target,
      ...(reply.optional === true ? { optional: true } : {}),
      current: () => currentTarget.current.get(reply.id) ?? null,
      send,
    });
    focusSessionComposer();
  };
  // The targets the replies have NOW, for a binding's Send (a binding never answers another version).
  const currentTarget = useRef(new Map<string, string>());
  // Only replies that can be pressed now: a binding to a held reply (an answer queued) sends nothing.
  currentTarget.current = new Map(shownReplies.filter((r) => r.enabled).map((r) => [r.id, r.target]));
  const bindChange = (r: JobReply, rev: number): void => {
    bind(r, `Answering: what should change in plan v${rev}`, `Tell ${leadName} what to change in plan v${rev}…`, (t) => sendBack(t, rev, r));
  };
  const bindListed = (r: JobReply, token: string, rev: number): void => {
    bind(r, `Answering: ${r.label} for plan v${rev}`, 'Your words go with this answer…', (t) => answerPlan(token, t, rev, r));
  };

  const act = (r: JobReply): void => {
    if (r.id === 'start' || r.id === 'go_again') decide('go');
    else if (r.id === 'not_now') decide('not_now');
    else if (r.id.startsWith('suggestion:')) {
      const s = head.proposal.suggestions?.[Number(r.id.slice('suggestion:'.length))];
      if (s !== undefined) revise(s.edit, 'suggestion', s.label);
    } else if (r.id.startsWith('choice:')) {
      const q = head.proposal.question;
      const c = q?.choices[Number(r.id.slice('choice:'.length))];
      if (q == null || c === undefined) return;
      if (needsWords(q, c.edit)) {
        bind(r, `Answering: ${q.input?.label ?? q.text}`, q.input?.label ?? 'Say why…', (t) => {
          if (t.trim() === '') return false;
          revise(withWords(q, c.edit, t), 'question', undefined, null, t);
          return true;
        });
      }
      else revise(c.edit, 'question');
    } else if (r.id === 'approve') approve();
    else if (r.id === 'change') {
      const rev = inputs.plan?.planRev;
      if (rev === undefined) return;
      if (r.binds) bindChange(r, rev);
      else answerPlan('request_changes', '', rev, r);
    } else if (r.id === 'reject' || r.id.startsWith('act:')) {
      const rev = inputs.plan?.planRev;
      if (rev === undefined) return;
      const token = r.id === 'reject' ? 'reject' : r.id.slice('act:'.length);
      if (r.binds) bindListed(r, token, rev);
      else answerPlan(token, '', rev, r);
    } else if (r.id === 'stop' && runId !== null) setConfirmStop(runId);
  };
  const changedWords = v.plan !== null ? `Plan changed to v${v.plan.planRev}. Read it, then approve.` : `The job changed to v${v.version}. Read it, then press again.`;

  // ── the sentence ──────────────────────────────────────────────────────────────────────────────────────────────────
  const sentence = v.proposal.sentence;
  const parts = sentence === undefined ? [] : sentenceParts(sentence.text, sentence.tokens);
  /** The version the open listbox was opened on: a pick counts only for it (§2.7.3 rule 6). */
  const swapOpenedOn = useRef<string | null>(null);
  const tokenRefs = useRef(new Map<string, HTMLSpanElement | null>());
  const pickSwap = (t: ProposalToken, choices: InputTokenChoice[], i: number | 'else'): void => {
    setOpenSwap(null);
    // Focus stays on the token the person was changing (it stays focusable while the change is in flight).
    if (swapOpenedOn.current !== pt) { press.say('The job changed while you picked. Nothing was sent.'); return; }
    // A change began while the list was open (before the close effect ran): this pick waits for it, so nothing is sent.
    if (!v.tokensLive) { press.say('The job changed while you picked. Nothing was sent.'); return; }
    if (v.tokensHeld) { press.say('A change to this job is still being applied. Nothing was sent.'); return; }
    if (i === 'else') {
      // Something else…: the composer, with the token named (a typed correction is the seat's revision).
      useJobBinding.getState().bind({
        sessionId, replyKey: `${lineage.lineage}:token:${t.id}`, label: `Answering: something else for “${t.label}”`,
        placeholder: `Say what to change about ${TOKEN_KIND[t.kind]}…`, instance: pt,
        current: () => lineageHead.current, send: (text) => text.trim() !== '' && say(text) !== false,
      });
      focusSessionComposer();
      return;
    }
    const c = choices[i];
    if (c !== undefined) revise(c.edit, 'swap', undefined, t.id);
  };
  const lineageHead = useRef<string | null>(pt);
  lineageHead.current = v.tokensLive && !v.tokensHeld ? pt : null;
  const lede = (
    <p data-testid="job-passage-sentence" className={`wk-pass-lede${v.phase === 'revising' || v.phase === 'swapPending' ? ' wk-pass-lede--wet' : ''}`}>
      {parts.map((x, i) => {
        if ('text' in x) return <Fragment key={i}>{x.text}</Fragment>;
        const t = x.token;
        const input = inputTokenChoices(t, v.proposal);
        // A documents or sources token is only ever its own list: one crew sent malformed (or none) is a plain fact,
        // never the generic swaps, so an identity the reader refused can't come back through them.
        const inputKind = (t.kind as string) === 'documents' || (t.kind as string) === 'sources';
        const choices = input?.choices ?? (inputKind ? [] : t.swap?.choices ?? []);
        const pending = v.phase === 'swapPending' && swapToken === t.id;
        const label = pending ? '…' : inline && t.kind === 'card' && t.label === v.proposal.shape?.card
          ? workflowLabel(t.label) : t.label;
        const wash = washed.has(t.id) ? ' wk-pass-tok--chg' : '';
        if (!v.tokensLive || (input === null && (inputKind || (t.swap === null && t.kind !== 'checks')))) {
          return <b key={i} data-testid="job-passage-fact" data-token={t.id} className={`wk-pass-fact${wash}`}>{label}{t.kind === 'checks' && <span aria-hidden className="wk-pass-lock" />}</b>;
        }
        return (
          <TokenButton key={i} token={t} choices={choices} unavailable={input?.unavailable ?? []} label={label} wash={wash} open={openSwap === t.id} held={v.tokensHeld}
            tokenRef={(el) => { tokenRefs.current.set(t.id, el); }} explainId={`${lineage.lineage}-why`}
            onOpen={() => {
              if (v.tokensHeld) return;
              if (t.kind === 'checks') { setExplain((e) => !e); return; }
              swapOpenedOn.current = pt;
              setOpenSwap((o) => (o === t.id ? null : t.id));
            }}
            onPick={(c) => pickSwap(t, choices, c)} onClose={() => setOpenSwap(null)} expanded={t.kind === 'checks' ? explain : openSwap === t.id} />
        );
      })}
      {v.tokensLive && sentence?.ask != null && v.question === null &&
        !(startLabel !== null && sentence.ask === 'Start?') && <> {sentence.ask}</>}
    </p>
  );

  // ── settled: one line built from the records (§2.8.1, Q45) ─────────────────────────────────────────────────────────
  if (settled && jobSettled(v.phase) && run?.session.landing_failed == null) {
    const pr = run !== null ? deliverySummary(run) : null;
    return (
      <section role="region" aria-label={regionName(v)} data-testid="job-passage" data-phase={v.phase} data-settled="true" data-lineage={lineage.lineage} className={`wk-pass wk-pass--settled${installShown === 'not-registered' ? ' wk-pass--needs' : installShown === 'failed' ? ' wk-pass--bad' : ''}`}>
        <p className="wk-pass-settled">
          {v.phase === 'notStarted' && moved !== null
            ? <>Moved to {moved.where}: {v.proposal.what.label} · <button type="button" className="wk-pass-inl" data-testid="job-passage-moved-open" onClick={() => openChat(moved.chatId)}>Open it</button></>
            : declined !== null && run !== null ? `${declinedLead(run, declined.install)} ${v.proposal.what.label}${pr !== null ? ` · ${pr}` : ''}`
              : !stoppedKnown ? `${v.proposal.what.label}${pr !== null ? ` · ${pr}` : ''}`
                // studio#1382: an older job whose install registered nothing keeps saying so; while that is read, no "Done".
                : installShown === 'not-registered' || installShown === 'failed' ? `${installLead(installShown, run !== null && handedOf(run) !== null)}. ${v.proposal.what.label}${pr !== null ? ` · ${pr}` : ''}`
                  : installShown === 'loading' ? `${v.proposal.what.label}${pr !== null ? ` · ${pr}` : ''}`
                    : settledLine(v, { pr })}
          {runId !== null && <> · <button type="button" className="wk-pass-inl" data-testid="job-passage-details" onClick={() => openSheet({ kind: 'session', sessionId: `run:${runId}` })}>Details ›</button></>}
        </p>
        <div aria-live="polite" className="wk-visually-hidden" data-testid="job-passage-live">{announce}</div>
      </section>
    );
  }

  // A repository job (a run or a compose on a repository): the one a failure hands to Bug.
  const repoJob = (v.proposal.launch === 'run' || v.proposal.launch === 'compose') && ((v.proposal.repoRefs ?? v.proposal.repos).length > 0);
  // studio#1382: a delivered job whose install registered nothing is not a plain success: it waits on the person (a token
  // to add), and a failed install is a failure. The same kept read the delivery's own lines say it from.
  const tone = v.needsYou ? ' wk-pass--needs' : installShown === 'not-registered' ? ' wk-pass--needs' : installShown === 'failed' ? ' wk-pass--bad'
    // While the install's record is read, the edge claims nothing (codex r1): not the green of a success it may not be.
    : installShown === 'loading' ? ''
    : v.phase === 'delivered' || declined !== null ? ' wk-pass--ok' : v.phase === 'failed' || (v.phase === 'stopped' && stoppedKnown) ? ' wk-pass--bad'
    : v.phase === 'revising' || v.phase === 'swapPending' || v.phase === 'planning' || v.phase === 'replanning' || v.phase === 'starting' ? ' wk-pass--busy' : '';
  // studio#1335: crew sends every repository in scope as a choice; the card shows the named ones and enough to fill the
  // chips' count, then "N more" (JobRepoChoices' rule). The others stay replies (a typed answer can still bind one).
  const shownChoices = v.phase === 'asking' && allChoicesFor !== pt ? askingChoicesShown(head.proposal) : null;
  const replies = shownChoices === null ? shownReplies : shownReplies.filter((r) => !r.id.startsWith('choice:') || shownChoices.has(Number(r.id.slice('choice:'.length))));
  const moreChoices = shownReplies.length - replies.length;
  // "N more" follows the last choice shown; pressing it moves focus to the first choice it reveals (it unmounts itself).
  const lastShownChoice = moreChoices > 0 ? replies.filter((r) => r.id.startsWith('choice:')).at(-1)?.id ?? null : null;
  const progress = v.progress;
  const stepWorker = run !== null && v.phase === 'running' && progress?.current?.ord != null
    ? workingSeat(runEvents ?? [], progress.current.ord, run.session.attempt)
    : null;
  const headQuestion = head.proposal.question ?? null;
  const requirementsQuestion = asksForRequirements(head.proposal);
  const requirementsNeed = requirementsQuestion ? head.proposal.needs?.find((n) => n.required && n.status === 'missing') : undefined;
  const textQuestion = headQuestion?.choices.length === 0 && headQuestion.input?.edit.startsWith('inputs.') === true
    && !asksForProject(head.proposal) && !asksForRepo(head.proposal) && !requirementsQuestion ? headQuestion : null;
  // Keep this form visible but disabled until crew answers the revision.
  // The repository chips stay too (held, the pressed one busy): a refusal brings them back as they were (codex r1).
  const question = v.question ?? (v.tokensHeld ? textQuestion ?? (requirementsQuestion || asksForRepo(head.proposal) ? headQuestion : null) : null);
  // Once the card shows the stand-in question and its choices, remove the duplicate refusal message.
  const errorText = typeof error === 'string' || error === null ? error
    : 'outOfDate' in error ? head.proposal.pid !== error.outOfDate
      ? null : 'The workflow catalog changed. Reload this conversation to review the updated proposal.'
    : question?.kind === 'stand_in' ? null : error.standInChoice;

  return (
    <section
      role="region" aria-label={regionName(v)} ref={passageRef} tabIndex={-1}
      data-testid="job-passage" data-undo-host="job-passage" data-phase={v.phase} data-version={v.version} data-lineage={lineage.lineage}
      {...(runId !== null ? { 'data-run-id': runId } : {})}
      className={`wk-pass${tone}${inline ? ' wk-pass--inline' : ''}`}
      onPointerDown={() => setWashFrom(null)}
      onKeyDownCapture={() => setWashFrom(null)}
      onKeyDown={(e) => { if (e.key === 'Escape') { setOpenSwap(null); setExplain(false); } }}
    >
      {/* wicked's mark: the name, the label and the version, read first (§2.8.6); the authority is in the words. */}
      <div className="wk-pass-mg" data-testid="job-passage-margin">
        <span className="wk-pass-mg-who">wicked</span>{' '}
        <span className="wk-pass-mg-label">{v.label}</span>{' '}
        <span className="wk-pass-mg-v" data-testid="job-passage-version">{v.versionLabel}</span>
      </div>

      {foldedSetup ? <details className="wk-pass-setup"><summary>Original setup</summary>{lede}</details> : lede}
      {previousLandingFailure != null && (
        <div className="wk-pass-sub" data-testid="job-passage-previous-save-failed">
          <p>{previousLandingFailure.reason === 'interrupted by a restart'
            ? 'Studio restarted before the previous draft reached the editor.'
            // The run's own recorded reason when it was stopped (a person's Stop or an exercise): the draft was not lost to
            // a save error, so "couldn't save" would claim a failure the record does not show.
            : previousLandingFailure.reason === 'the run was stopped'
              ? 'The previous draft was stopped before it reached the editor.'
              // Refused by crew's document check: the save itself worked.
              : documentCheckWords(previousLandingFailure.reason) ?? 'Studio couldn’t save the previous draft.'}</p>
          <TechDetails text={[previousLandingFailure.reason]} />
        </div>
      )}
      {inline && preStart && additions.length > 0 && <div className="wk-pass-aside">
        <strong>Included in the brief</strong>
        {additions.map((line, i) => <div key={i}>{earlierInputWords(line)}</div>)}
      </div>}
      {decidingWords && <fieldset className="wk-pass-words" disabled={v.tokensHeld || local.deciding[lineage.lineage] === true || v.phase === 'revising' || v.phase === 'swapPending'}>
        <legend>Your last edit wasn’t fully applied</legend>
        <label>Wording to include in the brief
          <textarea value={proposedWords ?? ''} rows={3}
            onChange={event => setWording({ target: wordingKey, text: event.currentTarget.value })} />
        </label>
        {exactWords.length > 200 && <p role="status">Shorten the edit to 200 characters. It has {exactWords.length}.</p>}
        <div>
          <button className="wk-pass-act wk-pass-act--go" type="button" disabled={!exactWords || exactWords.length > 200 || additions.length >= 8}
            {...press.bind('include-request', JSON.stringify([wordingKey, exactWords]), () => {
              if (exactWords && exactWords.length <= 200) revise({ detail: { add: [exactWords] } }, 'question');
            }, 'The edit changed. Check the wording and try again.')}>Apply my wording</button>
          <button className="wk-pass-act" type="button"
            {...press.bind('keep-request', wordingKey, () => setWording({ target: wordingKey, text: null }), 'The proposal changed.')}>Keep current brief</button>
        </div>
        {additions.length >= 8 && <p>The brief has eight edits. Send a combined request in chat.</p>}
      </fieldset>}
      {needsWording && <details className="wk-pass-aside">
        <summary>What was skipped</summary>
        {v.notes.filter(skipped).map((n, i) => <p key={i}>{n}</p>)}
      </details>}
      {v.notes.filter(n => !needsWording || !skipped(n)).map((n, i) => <p key={i} data-testid="job-passage-note" className="wk-pass-aside">
        {inline && n === CATALOG_CHANGED_NOTE ? 'The workflow catalog changed. Check this updated proposal before continuing.' : n}
      </p>)}
      {explain && (
        <p id={`${lineage.lineage}-why`} data-testid="job-passage-checks-why" role="note" className="wk-pass-sub">
          These checks are the job’s own and stay with it: words in the chat can’t remove them. Only your press on wicked’s question changes them.
        </p>
      )}

      {/* the starting shape: crew's composed steps, labelled as such (rev 6 §2.7.2) */}
      {v.sketch !== null && (v.phase === 'proposed' || v.phase === 'asking' || v.phase === 'revising' || v.phase === 'swapPending') && (
        <p data-testid="job-passage-sketch" className="wk-pass-then">
          <span>{inline ? 'Steps' : 'Starting shape'}</span>{' '}
          {v.sketch.map((s, i) => (
            <Fragment key={i}>
              {i > 0 && <i aria-hidden> → </i>}
              <b>{s}</b>{v.sketchAsks[i] === true && <em> (asks you)</em>}
            </Fragment>
          ))}
        </p>
      )}

      {domainJob && preStart && v.phase !== 'interrupted' && (
        <DomainScopeCard scope={chatScope} writer={domainScopeSeat(roster, 'claude', 'Claude Code')} checker={domainScopeSeat(roster, 'codex', 'Codex')} />
      )}

      {question !== null && (
        <div data-testid="job-passage-question" className="wk-pass-ask">
          <span className="wk-pass-ask-who">{question.kind === 'lost_check' ? 'wicked asks · only your press changes the checks' : 'wicked asks'}</span>
          <p>{question.text}</p>
          {/* F39: crew asks for the project with nothing to press; the passage offers the projects (a new chat there). */}
          {asksForProject(head.proposal) && <JobProjectChoices chatId={chatId} proposal={head.proposal} endSourceChat={endSourceChat} onError={setError} />}
          {/* F41: crew asks for the repository with nothing to press (a new chat has none in scope): the registered ones.
              studio#1094: the pick answers in this chat (crew#1672 sets the chat's first repository from it). */}
          {asksForRepo(head.proposal) && (
            <JobRepoChoices key={pid} chatId={chatId} proposal={head.proposal}
              disabled={v.tokensHeld || local.deciding[lineage.lineage] === true}
              onPick={(repoRef) => {
                const st = useJobLocal.getState();
                if (v.phase !== 'asking' || st.swapPending[lineage.lineage] === pid || st.deciding[lineage.lineage] === true) return false;
                revise({ repoRef }, 'question', undefined, null, null);
                return true;
              }} />
          )}
          {requirementsNeed !== undefined && (
            <JobRequirementsChoices key={`${pid}:${requirementsNeed.id}`} proposal={head.proposal} navigate={navigate}
              disabled={v.tokensHeld || local.deciding[lineage.lineage] === true}
              onPick={(refs) => {
                const st = useJobLocal.getState();
                if (v.phase !== 'asking' || st.swapPending[lineage.lineage] === pid || st.deciding[lineage.lineage] === true) return;
                revise({ inputs: { [requirementsNeed.id]: { kind: 'requirements', refs } } }, 'question', undefined, null, null);
              }} />
          )}
          {textQuestion?.input !== undefined && (
            // Keyed by the lineage and the input it fills, so a re-resolution of the same question keeps what was typed
            // (review r1); disabled while a change or a Start/Not now of this job is in flight.
            <QuestionInput key={`${lineage.lineage}:${textQuestion.input.edit}`} label={textQuestion.input.label} target={pt}
              disabled={v.tokensHeld || local.deciding[lineage.lineage] === true}
              onAnswer={(words) => {
                const st = useJobLocal.getState();
                if (v.phase !== 'asking' || st.swapPending[lineage.lineage] === pid || st.deciding[lineage.lineage] === true) return;
                // No composer recovery for a refused inline answer: the words stay in this field (review r1).
                revise(withWords(textQuestion, {}, words), 'question', undefined, null, null);
              }} />
          )}
        </div>
      )}
      {/* Power mode for new jobs is on (operator ruling 2026-11-06): the Start's choice, shown before Start; where crew
          can't take it (an older daemon) or this job can't run as a power run, say plainly that it reviews its plan. */}
      {offerGateMode && v.phase === 'proposed' && (
        <div className="wk-pass-sub wk-pass-gate-mode">
          <div className="wk-pass-gate-label">Gate mode</div>
          <Segmented label="Gate mode" value={helperMode ? 'helpers' : 'workflow'} options={[
            { value: 'workflow', label: 'Workflow gates', disabled: local.deciding[lineage.lineage] === true },
            { value: 'helpers', label: 'Helpers as gates', disabled: local.deciding[lineage.lineage] === true },
          ]} onChange={(mode) => setReviewers(mode === 'helpers' ? { target: pt, keys: selectedReviewers ?? [] } : null)} />
          {helperMode ? (
            <fieldset disabled={local.deciding[lineage.lineage] === true}>
              <legend>Reviewers</legend>
              {[...new Set([...reviewerChoices.map((seat) => seat.key), ...selectedReviewers])].map((key) => {
                const checked = selectedReviewers.includes(key);
                const sameCli = !checked && selectedReviewers.some((selected) => sharesCli(key, selected));
                return <label key={key}>
                  <input type="checkbox" checked={checked} disabled={sameCli} onChange={(event) => {
                    const keys = event.currentTarget.checked ? [...selectedReviewers, key] : selectedReviewers.filter((item) => item !== key);
                    setReviewers({ target: pt, keys });
                  }} />{' '}{seatResponder(key, roster).name}
                </label>;
              })}
              <p className="wk-field-note">Choose one reviewer per CLI.</p>
              <p className="wk-field-note">Every selected reviewer must pass alongside required workflow checks. Failed reviews go back to the builder. After three failures total, choose Approve with open findings, Keep going, or Stop.</p>
            </fieldset>
          ) : (
            <p className="wk-field-note">Use this workflow’s standard checks. Choose Helpers as gates to add CLI reviewers you select.</p>
          )}
        </div>
      )}
      {shownRigor !== undefined && (
        <p className="wk-field-note">Starting rigor · {rigorLabel[shownRigor]}</p>
      )}
      {frozenHelperMode && (
        <p className="wk-pass-sub">Helpers as gates · {v.proposal.helperGateSeats?.map((key) => seatResponder(key, roster).name).join(', ')}</p>
      )}
      {offerReview && (
        <div data-testid="job-passage-review-plan" className="wk-pass-sub">
          <Switch label="Review plan" checked={reviewPlan} onChange={setReviewPlan} data-testid="job-passage-review-plan-toggle"
            hint={reviewPlan ? 'You’ll review the plan first.' : 'Power run: no plan review.'} />
        </div>
      )}
      {!offerReview && !helperMode && powerDefaultOn === true && preStart && startLabel === null && (
        <p data-testid="job-passage-review-plan-note" className="wk-pass-sub wk-pass-grey">
          {head.proposal.kind === 'create' ? 'Start makes a draft for you to review here.'
            : !jobPowerCap ? 'You’ll review the plan first: this daemon stops a job proposed in the chat at its plan.' : 'You’ll review the plan first: this job can’t run as a power run.'}
        </p>
      )}
      {(v.phase === 'revising' || v.phase === 'swapPending') && (
        <p data-testid="job-passage-updating" className="wk-pass-sub wk-pass-grey">Updating from your {v.phase === 'revising' ? 'message' : 'change'}… Start waits until it settles.</p>
      )}
      {v.phase === 'coming' && <p className="wk-pass-sub" data-testid="job-passage-coming">{head.proposal.coming?.note ?? 'This one comes in a later release; it has no Start yet.'}</p>}
      {v.phase === 'notStarted' && (moved !== null
        ? <p className="wk-pass-sub wk-pass-grey" data-testid="job-passage-moved">This job moved to {moved.where} · <button type="button" className="wk-pass-inl" data-testid="job-passage-moved-open" onClick={() => openChat(moved.chatId)}>Open it</button></p>
        : <p className="wk-pass-sub wk-pass-grey" data-testid="job-passage-not-started">Not started. Say so in the chat to bring it back.</p>)}
      {v.phase === 'replaced' && <p className="wk-pass-sub wk-pass-grey">A newer proposal replaced this one. Nothing was started.</p>}
      {v.phase === 'starting' && !(loadingDocument && runRetry !== null) && (
        <p className="wk-pass-sub wk-pass-grey" data-testid="job-passage-starting">
          {loadingDocument ? 'Loading document status…' : preparePlan ? 'Preparing the plan…' : draftDocument ? 'Creating your draft…' : 'Starting the job…'}
        </p>
      )}
      {v.phase === 'interrupted' && (goRefusal === null
        ? <p className="wk-pass-sub" data-testid="job-passage-interrupted">Interrupted before it was recorded as started. Go again resumes the same job.</p>
        : (
          <p className="wk-pass-sub wk-pass-error" role="alert" data-testid="job-passage-refused" data-code={goRefusal.code ?? ''}>
            {/* crew resumes an interrupted job only with the helpers it was accepted with (chat-proposals Go again; crew#1426
                post-mvp): while one of them can't work, Go again is refused again. So crew's "change who works on it" is not
                offered: Not now ends it, and a new ask proposes again. */}
            {goRefusal.code === 'helper_unavailable'
              ? `Not started: ${helperRefusalWords(goRefusal.words, (k) => seatResponder(k, roster).name)} An interrupted job keeps the helpers it was accepted with, so Go again can’t change them. Not now ends it; ask again in the chat for a job with helpers who can work.`
              : `Not started: ${goRefusal.words}.`}
          </p>
        ))}
      {v.phase === 'stub' && <p className="wk-pass-sub wk-pass-grey">Test configuration: your Start was recorded, and nothing was started.</p>}

      {v.phase === 'planning' && (
        <>
          <p data-testid="job-passage-planning" className="wk-pass-sub">{head.proposal.kind === 'create'
            ? `${leadName} is preparing the draft.` : `${leadName} is planning the real steps. I’ll show you the plan before anything changes.`}</p>
          {v.sketch !== null && <ol aria-label="Starting shape" className="wk-pass-ol wk-pass-ol--ghost">{v.sketch.map((s, i) => <li key={i}><span className="n">{i + 1}</span><span className="l">{s}</span></li>)}</ol>}
        </>
      )}
      {v.plan !== null && (
        <>
          <p data-testid="job-passage-plan-head" className="wk-pass-sub">
            {v.phase === 'replanning'
              ? `${leadName} is re-planning with your words. No version can be approved while it re-plans.`
              : <>{leadName}’s plan, <b>version {v.plan.planRev}</b>, {v.plan.steps.length} steps.</>}
            {v.phase !== 'replanning' && v.plan.changed !== null && <> <span data-testid="job-passage-plan-changed" className="wk-pass-changed">{v.plan.changed}.</span></>}
          </p>
          {planRefusal !== undefined && (
            <p role="alert" className="wk-pass-sub wk-pass-error" data-testid="job-passage-plan-refusal">{planRefusal}</p>
          )}
          {planOnCard && run !== null && <PassagePlanEdit run={run} sessionId={sessionId} editing={planEditOpen}
            onEdit={() => setEditingPlan(planEditOpen ? null : planInstance)} />}
          {!planOnCard && <ol data-testid="job-passage-plan" aria-label={`Plan version ${v.plan.planRev}`} className={`wk-pass-ol${v.phase === 'replanning' ? ' wk-pass-ol--dim' : ''}`}>
            {v.plan.steps.map((s, i) => {
              const summary = (
                <>
                  <b>{s.label}</b>
                  {s.detail !== null && <span className="d"> {displayText(s.detail)}</span>}
                  {s.asks === 'always' && <em className="wk-pass-asks"> asks you</em>}
                  {s.asks === 'if-fails' && <em className="wk-pass-asks"> asks you if its check fails</em>}
                  {s.asks === 'maybe' && <em className="wk-pass-asks"> may ask you</em>}
                  {s.floor && <em className="wk-pass-floor"> added for this risk</em>}
                  {s.controls.length > 0 && <span data-testid="job-passage-plan-controls" className="wk-pass-ctl"> · {s.controls.join(' · ')}</span>}
                  {s.added && <span className="wk-visually-hidden"> (new in this version)</span>}
                </>
              );
              return (
                <li key={v.plan!.planRev + ':' + i + ':' + (s.id ?? s.label)} data-testid="job-passage-plan-step" {...(s.added ? { 'data-added': 'true' } : {})} className={s.added ? 'wk-pass-new' : undefined}>
                  <span className="n">{i + 1}</span>
                  {inline && s.instructions ? (
                    <details className="l wk-pass-instructions">
                      <summary>{summary}<span className="wk-visually-hidden"> Full instructions</span></summary>
                      <p>{displayText(s.instructions)}</p>
                    </details>
                  ) : <span className="l">{summary}</span>}
                </li>
              );
            })}
          </ol>}
          {!planOnCard && mayEditPlan && (
            <p className="wk-pass-sub">
              <button type="button" className="wk-pass-inl" data-testid="job-passage-plan-edit" title="Change, add or reorder steps. Nothing is sent until you approve."
                onClick={() => setEditingPlan(planInstance)}>Change something</button>
            </p>
          )}
        </>
      )}
      {v.phase === 'replanning' && v.plan === null && (
        <p data-testid="job-passage-replanning" className="wk-pass-sub">{leadName} is re-planning with your words. No version can be approved while it re-plans.</p>
      )}

      {progress !== null && (
        <>
          <p data-testid="job-passage-fold" className="wk-pass-fold">
            <span aria-hidden className="wk-pass-ok">✓ </span>{foldLine(progress)}
            {runId !== null && <> <button type="button" className="wk-pass-inl" data-testid="job-passage-details" onClick={() => openSheet({ kind: 'session', sessionId: `run:${runId}` })}>Details ›</button></>}
          </p>
          {progress.current !== null && run !== null && (v.phase === 'running' || v.phase === 'gate' || v.phase === 'runQuestion') && (
            <div data-testid="job-passage-now" className="wk-pass-now">
              <p><span className="n">{progress.rows.indexOf(progress.current) + 1}</span> <b>{progress.current.label}</b>{progress.current.state === 'waiting' && <em className="wk-pass-asks"> asks you</em>}
                {stepWorker !== null && stepWorker !== progress.current.seat && <> · {seatResponder(stepWorker, roster).name} is working</>}
              </p>
              {v.phase === 'running' && (
                <div className={`wk-pass-report${moreOpen ? '' : ' wk-pass-report--clamp'}`}>
                  <LiveActivity runId={run.session.id} ord={progress.current.ord} kind="step" seat={progress.current.seat} label="this step" />
                </div>
              )}
              {v.phase === 'running' && (runEvents?.length ?? 0) > 0 && (
                <button type="button" className="wk-pass-inl" data-testid="job-passage-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((m) => !m)}>{moreOpen ? 'Less' : 'More'}</button>
              )}
              {/* A gate unfolds under its step: the existing gate renderer, its replies and its 10 s undo unchanged. */}
            </div>
          )}
          {/* The gate unfolds under its step, anchored to its own ord (drawn even when no step row matches it). */}
          {run !== null && v.phase === 'gate' && (
            gateRead === 'reading' ? <p data-testid="job-passage-gate-reading" className="wk-pass-sub wk-pass-grey">Reading the question…</p>
              : gateRead === 'failed' ? (
                <p data-testid="job-passage-gate-unread" role="alert" className="wk-pass-sub wk-pass-error">
                  The question hasn’t loaded yet (the daemon is slow); it is trying again.{' '}
                  <button type="button" className="wk-pass-inl" data-testid="job-passage-gate-retry" onClick={gateRetry}>Retry</button>
                </p>
              ) : <PassageGate inline={inline} run={run} gate={gate} {...(navigate !== undefined ? { navigate } : {})} />
          )}
        </>
      )}
      {/* Scoping can stall before there is a plan or progress list. Keep its question and liveness controls in the job. */}
      {run !== null && (v.phase === 'planning' || v.phase === 'replanning' || v.phase === 'running' || v.phase === 'gate' || v.phase === 'runQuestion') && (
        <div className="wk-pass-gate" data-testid="job-passage-run-question"><Undocked><RunQuestions view={run} /></Undocked></div>
      )}
      {progress?.next != null && (v.phase === 'running' || v.phase === 'gate' || v.phase === 'runQuestion') && (
        <p data-testid="job-passage-next" className="wk-pass-next"><span>next</span> {progress.next.label}{progress.more > 0 && ` · ${progress.more} more`}</p>
      )}
      {v.checks.length > 0 && (v.phase === 'running' || v.phase === 'gate' || v.phase === 'runQuestion' || v.phase === 'planHeld') && (
        <p data-testid="job-passage-checks" className="wk-pass-checks">
          {/* The checks the job carries, by name and fixed to it. Their results are their records' (Details): none is
              claimed here, passed or not run. */}
          <span className="wk-pass-grey">checked by</span>
          {v.checks.map((c) => <span key={c.id}>{c.label}<span aria-hidden className="wk-pass-lock" /></span>)}
        </p>
      )}

      {v.phase === 'delivered' && run !== null && <Delivered run={run} inlineAnswer={inline && progress !== null && completedAnswerSteps(run).length > 0} {...(navigate !== undefined ? { navigate } : {})} />}
      {declined !== null && run !== null && <DeclinedInstall run={run} install={declined.install} />}
      {v.phase === 'stopped' && run !== null && storyRead && declined === null && (
        <p data-testid="job-passage-stopped" className="wk-pass-sub">Stopped. {progress !== null ? `${progress.done} of ${progress.total} steps had run.` : ''} {deliverySummary(run) ?? ''}</p>
      )}
      {v.phase === 'failed' && run !== null && (
        <>
          <p data-testid="job-passage-failed" className="wk-pass-sub">
            {/* Refused by the document check: the job itself finished, so it is not called failed. */}
            {documentCheckWords(run.session.landing_failed?.reason ?? '')
              ?? <>Failed. {failureWhy(run, (runEvents ?? []) as unknown as Record<string, unknown>[], unitStepName).plain} {deliverySummary(run) ?? ''}</>}{' '}
            <button type="button" className="wk-pass-inl" onClick={() => openSheet({ kind: 'session', sessionId: `run:${run.session.id}` })}>Look underneath</button>
          </p>
          {run.session.landing_failed?.reason && <TechDetails text={[run.session.landing_failed.reason]} />}
        </>
      )}
      {/* After a stop or a failure: the person's own next job, made in this chat by the existing person route
          (POST /chats/:id/proposals) and run only by its Start. */}
      {((v.phase === 'stopped' && storyRead && declined === null) || v.phase === 'failed') && run !== null && (
        <div role="group" aria-label="What next" data-testid="job-passage-after" className="wk-pass-acts">
          {v.phase === 'failed' && repoJob && (
            <button type="button" data-testid="job-passage-fix-bug" disabled={handOff} className="wk-pass-act wk-pass-act--go"
              {...press.bind('fix-bug', `ended:${run.session.id}`, () => handOffJob('bug'), 'The job changed.')}>Fix it as a bug</button>
          )}
          {v.phase === 'failed' && repoJob && v.proposal.shape !== undefined && <span aria-hidden className="wk-pass-dot">·</span>}
          {v.proposal.shape !== undefined && (
            <button type="button" data-testid="job-passage-try-again" disabled={handOff} className={`wk-pass-act${v.phase === 'stopped' ? ' wk-pass-act--go' : ''}`}
              {...press.bind('try-again', `ended:${run.session.id}`, () => handOffJob('again'), 'The job changed.')}>Try again</button>
          )}
        </div>
      )}
      {/* studio#1577: crew may take a while to make it, and nothing else on the page moves until it answers. */}
      {handOff && <p role="status" className="wk-pass-sub wk-pass-grey">Preparing a new job… It appears in this chat, and runs only when you press Start.</p>}

      {readingPlan && (
        <p data-testid="job-passage-decision-reading" role="status" className="wk-pass-sub wk-pass-grey">
          {inputs.planUnknown ? 'Reading the decision…' : 'Loading the full plan…'}
        </p>
      )}
      {showPlanRetry && (
        <p data-testid="job-passage-plan-unread" role="alert" className="wk-pass-sub wk-pass-error">
          {inputs.plan !== null && gate === undefined ? 'The plan’s gate hasn’t loaded yet (the daemon is slow); it is trying again, and nothing can be approved until it does.' : inputs.planUnknown ? 'The decision couldn’t be read.' : 'The plan couldn’t be read, so nothing can be approved yet.'}{' '}
          <button type="button" className="wk-pass-inl" data-testid="job-passage-plan-retry" onClick={planRetry ?? undefined}>Retry</button>
        </p>
      )}
      {v.phase === 'starting' && runRetry !== null && (
        <p data-testid="job-passage-run-unread" role="alert" className="wk-pass-sub wk-pass-error">
          The job’s run couldn’t be read.{' '}
          <button type="button" className="wk-pass-inl" onClick={runRetry}>Retry</button>
        </p>
      )}
      {/* What the run's block drew for it and the passage now holds: a restart's Resume, a power checkpoint's answer,
          and what the run made (a document, a deck, a walkthrough, a demo video). */}
      {run !== null && run.session.landing_failed == null && <PassageRunExtras run={run} sessionId={sessionId} gateOpen={gate !== undefined} />}

      {/* crew's offers at the plan held now (Lane D): only a press on one calls a route, bound to its version. */}
      {v.offers.filter((o) => !dismissed.has(o.id)).map((o) => (
        <div key={o.id} data-testid="job-passage-offer" data-kind={o.kind} className="wk-pass-ask">
          <span className="wk-pass-ask-who">wicked offers · plan v{o.planRev}</span>
          <p>{o.text}</p>
          <div role="group" aria-label="Answer wicked's offer" className="wk-pass-acts">
            {o.choices.map((c, i) => {
              const id = `offer:${o.id}:${c.action}` as const;
              const target = `offer:${o.id}:${o.ord}:${o.planRev}`;
              const reshapeHeld = c.action === 'dismiss' ? null : v.offerHeld !== null ? v.offerHeld
                : c.action === 'reshape' && v.reshapeHeld !== null ? v.reshapeHeld
                : c.action === 'reshape' && (o.reshape?.needs.length ?? 0) > 0 ? `it needs ${o.reshape!.needs.join(', ')}: say it in the chat` : null;
              const go = (): void => {
                if (c.action === 'dismiss') setDismissed((d) => new Set([...d, o.id]));
                else if (c.action === 'send_back') sendBack(o.note ?? '', o.planRev, null);
                else reshape(o);
              };
              return (
                <Fragment key={c.action}>
                  {i > 0 && <span aria-hidden className="wk-pass-dot">·</span>}
                  <button type="button" data-testid="job-passage-offer-choice" data-action={c.action} disabled={reshapeHeld !== null}
                    className={`wk-pass-act${i === 0 ? ' wk-pass-act--go' : ''}`} {...press.bind(id, target, go, changedWords)}>{c.label}</button>
                  {reshapeHeld !== null && <span className="wk-pass-why">{reshapeHeld}</span>}
                </Fragment>
              );
            })}
          </div>
        </div>
      ))}

      {/* studio's own receipt for an answer (or a Stop) in its undo window: never a tick, until crew records it
          (rev 6 §2.7.1). studio 0.16.4: the shared inline Undo — countdown, what happens, Undo, the result. */}
      {runId !== null && <InlineUndo host="job-passage" keys={[gateKeyOf(runId), `stop:${runId}`]} />}

      {preStart && <JobVisibilityNotice data-testid="job-passage-visibility" />}
      {!readingPlan && replies.length > 0 && confirmStop === null && (
        <div ref={repliesBox} role="group" aria-label={`Replies to the job, ${v.versionLabel}`} data-testid="job-passage-replies" className="wk-pass-acts">
          {replies.map((r, i) => {
            const binds = bound !== null && bound.replyKey === `${lineage.lineage}:${r.id}`;
            return (
              <Fragment key={r.id}>
                {i > 0 && <span aria-hidden className="wk-pass-dot">·</span>}
                <button type="button" data-testid="job-passage-reply" data-reply={r.id} disabled={!r.enabled}
                  className={`wk-pass-act wk-pass-act--${r.tone}`} {...press.bind(r.id, r.target, () => act(r), changedWords)}>
                  {r.id === 'start' && startLabel !== null
                    ? startLabel + (v.version > 1 ? ` (proposal v${v.version})` : '') : r.label}
                  {r.id === 'start' && r.enabled ? ' →' : ''}{binds ? ' · answering' : ''}
                </button>
                {showReplyHold && !r.enabled && r.held !== undefined && <span data-testid="job-passage-held" className="wk-pass-why">
                  {r.held}
                  {r.id === 'start' && pendingJob && r.held === pendingJob.reason && <>{' '}
                    <button type="button" data-studio-part="OpenBlockingJob" className="wk-chat-link" onClick={pendingJob.inspect}>View current job</button>
                  </>}
                </span>}
                {r.id === lastShownChoice && <>
                  <span aria-hidden className="wk-pass-dot">·</span>
                  <button type="button" data-testid="job-passage-choices-more" className="wk-pass-act wk-pass-act--quiet"
                    onClick={() => { revealFrom.current = v.replies.find((x) => x.id.startsWith('choice:') && !replies.includes(x))?.id ?? null; setAllChoicesFor(pt); }}>
                    {moreChoices} more
                  </button>
                </>}
              </Fragment>
            );
          })}
          {(v.phase === 'proposed') && <span className="wk-pass-why">or just say what to change</span>}
        </div>
      )}
      {confirmStop !== null && confirmStop === runId && (
        <div role="group" aria-label="Stop the job?" className="wk-pass-acts" data-testid="job-passage-stop-confirm">
          <span className="wk-pass-why">Stop the job? What it did so far is kept, and you have 10 s to undo.</span>
          <button type="button" className="wk-pass-act wk-pass-act--go" data-testid="job-passage-stop-yes"
            {...press.bind('stop-yes', `stop:${confirmStop}`, () => { const id = confirmStop; setConfirmStop(null); stopRun([id], `“${v.proposal.what.label}”`); }, 'The job’s run changed.')}>Stop the job</button>
          <span aria-hidden className="wk-pass-dot">·</span>
          <button type="button" className="wk-pass-act" onClick={() => setConfirmStop(null)}>Keep going</button>
        </div>
      )}
      {press.note !== null && <p data-testid="job-passage-press-note" role="status" className="wk-pass-why">{press.note.text}</p>}
      {unsent !== null && (
        <p data-testid="job-passage-unsent" role="status" className="wk-pass-sub">
          Not sent: “{unsent}”.{' '}
          <button type="button" className="wk-pass-inl" data-testid="job-passage-unsent-put"
            onClick={() => { const d = useSessionDrafts.getState(); const cur = d.drafts[sessionId] ?? ''; d.setDraft(sessionId, cur.trim() === '' ? unsent : `${cur}\n${unsent}`); setUnsent(null); }}>Put it in the box</button>
          {' · '}
          <button type="button" className="wk-pass-inl" onClick={() => setUnsent(null)}>Dismiss</button>
        </p>
      )}
      {lost !== null && v.phase === 'swapPending' && (
        <p data-testid="job-passage-lost" role="alert" className="wk-pass-sub wk-pass-error">
          Studio’s service didn’t answer, so your change may or may not have landed. Start waits until it does.{' '}
          <button type="button" className="wk-pass-inl" data-testid="job-passage-retry"
            onClick={() => { if (lost.body.revises === pid && useJobLocal.getState().swapRequest[lineage.lineage] === lost.body.requestId) sendRevision(lost.body, lost.token, lost.typed); else { if (lost.typed !== null) keepWords(lost.typed); setLost(null); } }}>Try again</button>
        </p>
      )}
      {standIn.card}
      {standIn.notes}
      {errorText !== null && <p data-testid="job-passage-error" role="alert" className="wk-pass-sub wk-pass-error">{errorText}</p>}
      {reducedRetry !== null && reducedRetry.pid === pid && reducedRetry.target === pt && !helperMode && preStart && v.phase !== 'revising' && v.phase !== 'swapPending' && (
        <div role="group" aria-label="Start with reduced assurance" className="wk-pass-acts" data-testid="job-passage-reduced">
          <span className="wk-pass-why">{REDUCED_GO_WORDS}</span>
          <button type="button" className="wk-pass-act" data-testid="job-passage-reduced-go" disabled={scopeHeld !== null || local.deciding[lineage.lineage] === true}
            {...press.bind('reduced-go', `reduced:${pt}`, () => decide('go', true), 'The job changed. Look it over and press again.')}>Start with reduced assurance</button>
        </div>
      )}
      <div aria-live="polite" className="wk-visually-hidden" data-testid="job-passage-live">{announce}</div>
    </section>
  );
}

/** A swappable token: an inline `role="button"` (a native button cannot break across lines, §8.7) opening a listbox
 *  of crew's choices plus "Something else…". The checks token opens an explanation instead. */
function TokenButton({ token, choices, unavailable, label, wash, open, expanded, held, tokenRef, explainId, onOpen, onPick, onClose }: {
  token: ProposalToken; label: string; wash: string; open: boolean; expanded: boolean;
  choices: InputTokenChoice[]; unavailable: InputTokenUnavailable[];
  /** A change is in flight: the token stays focusable, says it is held, and opens nothing. */
  held: boolean;
  tokenRef: (el: HTMLSpanElement | null) => void;
  /** The checks explanation's id (a disclosure, not a dialog). */
  explainId: string;
  onOpen: () => void; onPick: (i: number | 'else') => void; onClose: () => void;
}): React.ReactElement {
  const ref = useRef<HTMLSpanElement | null>(null);
  const listId = useId();
  const [cursor, setCursor] = useState(0);
  // The roving set: the choices, then the rows that can't be picked (focusable, so a keyboard or screen reader reaches
  // their reason, but never picked), then Something else….
  const elseAt = choices.length + unavailable.length;
  const count = elseAt + 1;
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const listRef = useRef<HTMLUListElement | null>(null);
  // The open list stays inside the area that shows it (a token at the end of a line on a phone pushed it past the
  // thread's edge, and the thread scrolled sideways). Placed before paint and before its first row takes focus, and
  // placed again when the thread scrolls, the window resizes, or the list or a clipping ancestor changes size. A
  // token scrolled out of that area closes its list.
  useLayoutEffect(() => {
    const ul = listRef.current;
    if (!open || ul === null) return undefined;
    const place = (): void => {
      const bounds = clipBounds(ul);
      const anchor = (ref.current ?? ul).getBoundingClientRect();
      if (anchorOutOfView(anchor, bounds)) {
        // Focus comes back to the token without scrolling the thread to it.
        if (ul.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
        onClose();
        return;
      }
      // Clearing the caps to measure resets a capped list's own scroll: keep it.
      const scrolled = ul.scrollTop;
      ul.style.transform = ''; ul.style.maxHeight = ''; ul.style.maxWidth = '';
      ul.classList.remove('wk-pass-swap--above');
      const p = swapPlacement(ul.getBoundingClientRect(), anchor, bounds);
      ul.classList.toggle('wk-pass-swap--above', p.above);
      ul.style.maxWidth = `${p.maxWidth}px`;
      if (p.maxHeight !== null) ul.style.maxHeight = `${p.maxHeight}px`;
      if (p.dx !== 0) ul.style.transform = `translateX(${p.dx}px)`;
      ul.scrollTop = scrolled;
    };
    place();
    // A scroll inside the list (a capped one) is its own: it needs no new place.
    const onScroll = (e: Event): void => { if (!(e.target instanceof Node && ul.contains(e.target))) place(); };
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, opts);
    // Rows that reflow (a late font, a longer label) or a thread that changes size (a section above it opens): place it
    // again. The first callback lands after this placement and finds the same place.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null;
    if (ro !== null) for (const el of [ul, ...clipAncestors(ul)]) ro.observe(el);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', onScroll, opts); ro?.disconnect(); };
  // onClose is the parent's fresh closure each render; the effect re-subscribes only when the list opens or its rows change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, choices.length, unavailable.length]);
  // The list is already inside the visible area, so focusing its first row must not scroll the thread under it.
  useEffect(() => { if (open) { setCursor(0); queueMicrotask(() => optionRefs.current[0]?.focus({ preventScroll: true })); } }, [open]);
  // The listbox closed (a pick, or crew's next version closed it): focus that was in it comes back to the token, never
  // to the page; focus the pick sent elsewhere (Something else… → the composer) stays there.
  const wasOpen = useRef(open);
  /** Focus is in the listbox (set on focus within it, cleared when it leaves for somewhere else). */
  const focusIn = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) {
      const a = document.activeElement;
      if (focusIn.current && (a === null || a === document.body)) ref.current?.focus();
    }
    if (!open) focusIn.current = false;
    wasOpen.current = open;
  }, [open]);
  const close = (): void => { onClose(); ref.current?.focus(); };
  const checks = token.kind === 'checks';
  return (
    <span className="wk-pass-tokwrap">
      <span
        ref={(el) => { ref.current = el; tokenRef(el); }} role="button" tabIndex={0} data-testid="job-passage-token" data-token={token.id} data-kind={token.kind}
        {...(held ? { 'aria-disabled': true } : {})}
        {...(checks ? (expanded ? { 'aria-controls': explainId } : {}) : { 'aria-haspopup': 'listbox' as const })} aria-expanded={expanded} {...(open ? { 'aria-controls': listId } : {})}
        aria-label={`${label}, ${TOKEN_KIND[token.kind]}`} aria-description={checks ? 'Why these checks stay' : 'Change it'}
        className={`wk-pass-tok${checks ? ' wk-pass-tok--chk' : ''}${wash}`}
        onClick={onOpen}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      >{label}{checks && <span aria-hidden className="wk-pass-lock" />}</span>
      {open && !checks && (
        <ul ref={listRef} id={listId} role="listbox" aria-label={`Change ${TOKEN_KIND[token.kind]}`} data-testid="job-passage-swap" className="wk-pass-swap"
          onFocus={() => { focusIn.current = true; }}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focusIn.current = false; }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); const n = (cursor + 1) % count; setCursor(n); optionRefs.current[n]?.focus(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); const n = (cursor - 1 + count) % count; setCursor(n); optionRefs.current[n]?.focus(); }
            // `cursor` follows focus (each row's onFocus), so this is the row the key was pressed on: one that can't be
            // picked picks nothing.
            else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (cursor < choices.length) onPick(cursor); else if (cursor === elseAt) onPick('else'); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
          }}>
          {choices.map((c, i) => (
            <li key={i} ref={(el) => { optionRefs.current[i] = el; }} role="option" tabIndex={-1} aria-selected={cursor === i} onFocus={() => setCursor(i)}
              data-testid="job-passage-swap-option" onClick={() => onPick(i)}>{c.label}</li>
          ))}
          {unavailable.map((c, i) => (
            <li key={`unavailable-${i}`} ref={(el) => { optionRefs.current[choices.length + i] = el; }} role="option" tabIndex={-1} onFocus={() => setCursor(choices.length + i)}
              aria-disabled="true" aria-selected="false" data-testid="job-passage-swap-unavailable">{c.reason === '' ? c.label : `${c.label} · ${c.reason}`}</li>
          ))}
          <li ref={(el) => { optionRefs.current[elseAt] = el; }} role="option" tabIndex={-1} aria-selected={cursor === elseAt} onFocus={() => setCursor(elseAt)}
            data-testid="job-passage-swap-else" onClick={() => onPick('else')}>Something else…</li>
        </ul>
      )}
    </span>
  );
}

/** A missing text input with no choices: only an explicit answer revises the job. The words are sent only for the version
 *  of the job they were typed against (`target`): when the job changed meanwhile, the press says so and the next press
 *  sends (review r2). */
function QuestionInput({ label, target, disabled, onAnswer }: { label: string; target: string; disabled: boolean; onAnswer: (words: string) => void }): React.ReactElement {
  const [words, setWords] = useState('');
  const [typedFor, setTypedFor] = useState(target);
  const [changed, setChanged] = useState(false);
  const text = words.trim();
  return (
    <form className="wk-pass-sub" onSubmit={(e) => {
      e.preventDefault();
      if (disabled || text === '') return;
      if (typedFor !== target) { setTypedFor(target); setChanged(true); return; }
      setChanged(false);
      onAnswer(text);
    }}>
      <label className="wk-field-label">
        {label}
        <input type="text" data-testid="job-passage-question-input" className="wk-field" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '4px var(--control-px)' }}
          value={words} disabled={disabled} onChange={(e) => { setWords(e.target.value); setTypedFor(target); setChanged(false); }} />
      </label>
      {changed && <p data-testid="job-passage-question-changed" role="status" className="wk-pass-grey">This job changed while you typed. Check your answer and press Answer again.</p>}
      <button type="submit" data-testid="job-passage-question-answer" className="wk-btn wk-btn--primary wk-btn--sm" disabled={disabled || text === ''}>Answer</button>
    </form>
  );
}

/** Tests: forget every kept outcome read (the reads live in ./outcomeReads.ts, shared with the session header). */
export { resetOutcomeReadsForTest } from './outcomeReads.js';

/** The repository's requirements as a finished mapping left them (the share and the business domains). */
function readDomainResult(repoId: string): Promise<DomainJobResult> {
  return api.listRequirements(repoId, { limit: 1 }).then(
    (page) => domainJobResultOf(page),
    (e: unknown) => {
      const notYet = requirementsNotGenerated(e);
      if (notYet === null) throw e;
      return { coverage: notYet.share, domains: null, built: false };
    },
  );
}

/** The delivery: what the run handed over and what was checked, each from its record (never more than it says). A domain
 *  mapping says what it mapped (studio#1365) and an MCP server's install says what it registered (studio#1367). */
function Delivered({ run, navigate, inlineAnswer }: { run: SessionView; navigate?: Navigate; inlineAnswer: boolean }): React.ReactElement {
  const handed = handedOf(run);
  const report = reportCheckOf(run);
  const pr = deliverySummary(run);
  const domain = run.session.workflow_id === DOMAIN_EXTRACTION_ID;
  const repoId = domain ? run.session.repo_ref : null;
  const domainRead = useOutcomeRead<DomainJobResult>(repoId === null ? null : `domain:${run.session.id}`, () => readDomainResult(repoId!));
  const install = installUnitOf(run);
  const { read: installRead, record, words: installWord, standing } = useInstallOutcome(run);
  // The answer and its review already follow the progress line. Keep its
  // assurance, with the one Details action on that line.
  if (inlineAnswer && !domain && install === null && handed === null && report === null && !pr) return <RunAssuranceLabel view={run} />;
  // The lead says what the job came to, once: never "Done" over an install that registered nothing, nor "nothing to
  // deliver" over a job whose result is its mapping or its install. Over an install that registered nothing it says the
  // delivery and the install in one ("Delivered, but not registered · Pull request #7", studio#1382), never "Finished"
  // twice.
  const unregistered = standing === 'not-registered' || standing === 'failed';
  // a job that owed your pick and has none on record is never called done or decided.
  const unpicked = missingOperatorPick(run.session);
  // While the record is read, the lead claims no "Done" (codex r1): "Delivered" over the pull request, else "Finished.".
  const lead = unpicked ? UNPICKED_LEAD : unregistered ? (handed !== null ? installLead(standing, true) : `${installLead(standing, false)}.`)
    : standing === 'loading' ? (handed !== null ? 'Delivered' : 'Finished.')
      : (domain || install !== null) && handed === null ? 'Finished.' : 'Done.';
  return (
    <div data-testid="job-passage-delivered" className="wk-pass-done">
      <p className="wk-pass-sub">
        <b data-testid={unpicked ? 'job-passage-unpicked' : undefined}>{lead}</b>{unpicked || unregistered || standing === 'loading' || ((domain || install !== null || report !== null) && handed === null) ? null : <> {outcomeLine(run)}</>}
        {report !== null && <> <button type="button" className="wk-pass-inl"
          onClick={() => openSheet({ kind: 'step', runId: run.session.id, ord: report.ord }, 'did')}>Read report and findings</button></>}
        {handed?.href != null && <> · <a href={handed.href} target="_blank" rel="noreferrer">{pr ?? 'the pull request'}</a></>}
        {handed?.href == null && handed?.branch != null && <> · branch <code>{handed.branch}</code></>}
      </p>
      {domain && <DomainResultLine run={run} read={domainRead} {...(navigate !== undefined ? { navigate } : {})} />}
      {install !== null && <InstallResultLine record={record} words={installWord} read={installRead} {...(navigate !== undefined ? { navigate } : {})} />}
      <RunAssuranceLabel view={run} />
      <p className="wk-pass-grey wk-pass-sub">What was checked, each from its record, is in{' '}
        <button type="button" className="wk-pass-inl" onClick={() => openSheet({ kind: 'session', sessionId: `run:${run.session.id}` })}>Details ›</button>
      </p>
    </div>
  );
}

/** A link that is a link (opens in a new tab, copies), and a navigation in place when the host can navigate. */
function InPlaceLink({ href, navigate, testId, children }: { href: string; navigate?: Navigate; testId: string; children: React.ReactNode }): React.ReactElement {
  return (
    <a className="wk-pass-inl" data-testid={testId} href={href}
      onClick={(e) => { if (navigate === undefined || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(href); }}>
      {children}
    </a>
  );
}

/** studio#1382: the lead over an install that registered nothing or failed, said once ("Delivered, but not registered"). */
function installLead(standing: 'not-registered' | 'failed', delivered: boolean): string {
  return `${delivered ? 'Delivered' : 'Finished'}, but ${standing === 'failed' ? 'the install failed' : 'not registered'}`;
}

/** studio#1364: the lead of a job ended by a consent Decline: "Delivered" only over a recorded pull request or branch. */
function declinedLead(run: SessionView, install: boolean): string {
  const delivered = handedOf(run) !== null;
  if (install) return delivered ? 'Delivered, not installed.' : 'Not installed.';
  return delivered ? 'Delivered; you declined a step.' : 'You declined a step.';
}

/** studio#1364: a job whose install (or another consent step) was declined: what was delivered stays, nothing was
 *  installed, and the job is not a failure to try again. */
function DeclinedInstall({ run, install }: { run: SessionView; install: boolean }): React.ReactElement {
  const handed = handedOf(run);
  const pr = deliverySummary(run);
  return (
    <div data-testid="job-passage-declined" className="wk-pass-done">
      <p className="wk-pass-sub">
        <b>{declinedLead(run, install)}</b>{' '}
        {install ? 'You declined the install, so nothing was installed.' : 'That step didn’t run.'}
        {handed?.href != null && <> <a href={handed.href} target="_blank" rel="noreferrer">{pr ?? 'The pull request'}</a> was delivered and stays as it is.</>}
        {handed?.href == null && handed?.branch != null && <> The branch <code>{handed.branch}</code> was pushed and stays as it is.</>}
      </p>
      <p className="wk-pass-grey wk-pass-sub">
        <button type="button" className="wk-pass-inl" onClick={() => openSheet({ kind: 'session', sessionId: `run:${run.session.id}` })}>Details ›</button>
      </p>
    </div>
  );
}

/** studio#1365: what a finished domain mapping found (the share of real requirements, an older engine's minimum, and the business
 *  domains), read once from the repository's requirements, with the way to the requirements themselves. */
function DomainResultLine({ run, read, navigate }: { run: SessionView; read: OutcomeRead<DomainJobResult>; navigate?: Navigate }): React.ReactElement | null {
  const repoId = run.session.repo_ref;
  const projectId = typeof run.session.project_id === 'string' ? run.session.project_id : null;
  const [open, setOpen] = useState(false);
  const [repoName, setRepoName] = useState<string | null>(null);
  useEffect(() => {
    if (repoId === null) return undefined;
    let live = true;
    fetchReposCached().then((repos) => { if (live) setRepoName(repos.find((r) => r.id === repoId)?.name ?? null); }, () => undefined);
    return () => { live = false; };
  }, [repoId]);
  if (repoId === null) {
    if (projectId === null) return null;
    return (
      <p data-testid="job-passage-domain-result" data-state="project" className="wk-pass-sub">
        The requirements it mapped are with the project.{' '}
        <InPlaceLink href={projectRequirementsPath(projectId)} testId="job-passage-requirements-open" {...(navigate !== undefined ? { navigate } : {})}>Open the requirements</InPlaceLink>
      </p>
    );
  }
  const result = read.value;
  const words = result === null ? 'Reading what it mapped…' : result === 'failed' ? 'What it mapped couldn’t be read just now.' : domainResultWords(result);
  return (
    <>
      <p data-testid="job-passage-domain-result" data-state={result === null ? 'loading' : result === 'failed' ? 'failed' : result.built ? 'built' : 'not-built'} className="wk-pass-sub">
        {words}{' '}
        {result === 'failed' && <><button type="button" className="wk-pass-inl" data-testid="job-passage-domain-retry" onClick={read.again}>Try again</button>{' · '}</>}
        <button type="button" className="wk-pass-inl" data-testid="job-passage-requirements-open" onClick={() => setOpen(true)}>{result !== null && result !== 'failed' && result.model != null ? 'Open the model' : 'Open the requirements'}</button>
      </p>
      {/* What the requirements view changed (a ruling, a built map) is read again once it closes. */}
      {open && <RequirementsModal repoId={repoId} repoName={repoName ?? repoId} onClose={() => { setOpen(false); read.again(); }} />}
    </>
  );
}

/** "Mapped 85% real requirements · minimum 80%, across 12 business domains." */
export function domainResultWords(r: DomainJobResult): string {
  // J6 S1: a 1.2.0 model is said as the model view's header says it; open it to read the rules and the follow-ups.
  if (r.model !== undefined && r.model !== null) return `Mapped the domain: ${r.model}.`;
  const share = r.coverage !== null ? coverageHeadline(r.coverage) : null;
  const domains = r.domains !== null && r.domains > 0 ? `${r.domains} business ${r.domains === 1 ? 'domain' : 'domains'}` : null;
  if (!r.built) {
    return share !== null
      ? `The requirements map wasn’t built: ${share}. Open the requirements to see what was found and how to go on.`
      : 'The requirements map wasn’t built. Open the requirements to see what was found and how to go on.';
  }
  if (share !== null) return `Mapped ${share}${domains !== null ? `, across ${domains}` : ''}.`;
  return domains !== null ? `Mapped the requirements across ${domains}.` : 'The requirements map is built.';
}

/** studio#1367: what the MCP server's install did, from the install step's own record (registered, waiting on a token,
 *  the CLI configurations skipped), never a plain Done over a server nobody can use. */
function InstallResultLine({ record, words, read, navigate }: {
  record: InstallRecord | null;
  words: InstallWords | null;
  read: OutcomeRead<string | null>;
  navigate?: Navigate;
}): React.ReactElement {
  const show = useDisplayText();
  if (read.pending) return <p data-testid="job-passage-install" data-state="loading" className="wk-pass-sub wk-pass-grey">Reading what the install did…</p>;
  if (read.value === 'failed') {
    return (
      <p data-testid="job-passage-install" data-state="failed" className="wk-pass-sub">
        What the install did couldn’t be read just now.{' '}
        <button type="button" className="wk-pass-inl" data-testid="job-passage-install-retry" onClick={read.again}>Try again</button>
      </p>
    );
  }
  if (record === null || words === null) {
    return (
      <p data-testid="job-passage-install" data-state="unknown" className="wk-pass-sub">
        The install left no record of what it registered.{' '}
        <InPlaceLink href={mcpPath()} testId="job-passage-install-mcp" {...(navigate !== undefined ? { navigate } : {})}>Check MCP tools</InPlaceLink> to see whether the server is there.
      </p>
    );
  }
  const href = mcpPath(words.registered ? record.key : null);
  return (
    <div data-testid="job-passage-install" data-state={words.registered ? 'registered' : record.ok ? 'not-registered' : 'failed'}>
      <p className="wk-pass-sub">{show(words.line)}</p>
      {words.todo !== null && <p data-testid="job-passage-install-todo" className="wk-pass-sub">{show(words.todo)}</p>}
      {words.clis.map((c, i) => <p key={i} data-testid="job-passage-install-clis" className="wk-pass-sub wk-pass-grey">{show(c)}</p>)}
      {words.detail.length > 0 && <TechDetails data-testid="job-passage-install-detail" text={words.detail} />}
      <p className="wk-pass-sub">
        <InPlaceLink href={href} testId="job-passage-install-mcp" {...(navigate !== undefined ? { navigate } : {})}>{words.registered ? 'Open it in MCP tools' : 'Open MCP tools'}</InPlaceLink>
      </p>
    </div>
  );
}

/** Whether the passage needs a clock: an answer of this job waits in its undo window, or a Go is starting. */
function useJobTicking(lineage: JobLineage, runs: readonly SessionView[]): boolean {
  const run = jobRunId(lineage, runs);
  const queued = useUndoQueue((s) => run !== null && s.pending.some((p) => p.runIds.includes(run)));
  return queued || lineage.state === 'accepting';
}

/** A gate under its step (§2.8.1): the existing renderers, unchanged and in place. A hand-over is the plan and
 *  hand-over card's (its consent, receipt and drift), every other gate GateRow's. */
function PassageGate({ run, gate, navigate, inline }: { inline: boolean; run: SessionView; gate: ReturnType<typeof useGateStore.getState>['gates'][string] | undefined; navigate?: Navigate }): React.ReactElement {
  const deliver = gate !== undefined && proposalKindOf(run.session.id, gate, run.units) === 'deliver';
  const recordingPlan = inline && !deliver && isDemoRun(run) && run.session.status === 'awaiting_human' &&
    gate?.runId === run.session.id && gate.lifecycle === 'open' && gate.gateKind === 'def' &&
    run.units.some((u) => u.id === run.session.id + ':plan' && u.status === 'done') &&
    run.units.some((u) => u.id === run.session.id + ':record' && (u.status === 'pending' || u.status === 'distributed'));
  // One decision renderer. The standalone recording host already draws its own plan.
  const decision = (recordingBlock?: string | null): React.ReactElement => (
    <Undocked>
      {deliver ? <PassageDeliverCard run={run} gate={gate} /> : <GateRow view={run} gate={gate} recordingBlock={recordingBlock} {...(navigate !== undefined ? { navigate } : {})} />}
    </Undocked>
  );
  return (
    <div className="wk-pass-gate" data-testid="job-passage-gate" data-kind={deliver ? 'deliver' : 'gate'}>
      {recordingPlan
        ? <DemoScriptActions key={run.session.id + ':' + gateInstance(gate)} runId={run.session.id} units={run.units} decision={decision} />
        : decision()}
    </div>
  );
}

/** The held plan's card with its step editor, as on a job's own page: Approve there sends exactly the edited steps. */
export function PassagePlanEdit({ run, sessionId, editing, onEdit }: { run: SessionView; sessionId: string; editing: boolean; onEdit: () => void }): React.ReactElement {
  const { chain } = useRunChain(run);
  return (
    <Undocked>
      <div className="wk-pass-gate" data-testid="job-passage-plan-card">
        <ProposalCard view={run} chain={chain} variant="chat" onEdit={onEdit} editing={editing} />
        {editing && <RunArtifacts view={run} composerKey={sessionId} chain={chain} only="plan" frame={(_who, _suffix, cards) => <>{cards}</>} />}
      </div>
    </Undocked>
  );
}

/** Only the hand-over consumes acceptance here; an ordinary GateRow never mounts its read. */
function PassageDeliverCard({ run, gate }: { run: SessionView; gate: OpenGate }): React.ReactElement {
  const { chain } = useRunChain(run);
  const acceptance = useRunAcceptance(run, chain, gate);
  return <ProposalCard view={run} chain={chain} acceptance={acceptance?.summary ?? null} variant="chat" />;
}

/** The run's other in-place renderers, unchanged: a daemon restart's Resume, a power checkpoint (not an engine gate:
 *  the run stays executing), and what the run made, each growing inline → pane → full as on the run's block. */
function PassageRunExtras({ run, sessionId, gateOpen }: { run: SessionView; sessionId: string; gateOpen: boolean }): React.ReactElement {
  const { chain } = useRunChain(run);
  const power = usePower(run);
  const live = !isOver(run.session);
  return (
    <Undocked>
      <OrphanedRow view={run} />
      {power?.pause != null && live && !gateOpen && <div className="wk-pass-gate" data-testid="job-passage-power"><PowerPauseCard view={run} power={power} /></div>}
      <RunArtifacts view={run} composerKey={sessionId} chain={chain} only="made" frame={(_who, _suffix, cards) => <div className="wk-pass-made" data-testid="job-passage-made">{cards}</div>} />
    </Undocked>
  );
}

/** The job a hand-off (Try again, Fix it as a bug) made: its chat and lineage, as crew answered. Claimed once, by it. */
export const useHandOff = create<{ intent: { chatId: string; lineage: string } | null }>(() => ({ intent: null }));

/** One tick of a job's history. A Not now whose job was moved to a new chat (F39/F41) says where it went instead of
 *  "You chose Not now". */
export function JobTickLine({ text, at, notNowPid }: { text: string; at: number; notNowPid: string | undefined }): React.ReactElement {
  const moved = useJobMoves((s) => (notNowPid === undefined ? null : moveOf(s.moves, notNowPid)));
  const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // The way there is the passage's own "Open it" (one link per move, pi r7).
  return <p data-testid="job-tick" {...(moved !== null ? { 'data-moved': 'true' } : {})} className="wk-pass-tick">{moved !== null ? `You moved this job to ${moved.where}` : text} · {time}</p>;
}
