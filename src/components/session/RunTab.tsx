import { useDisplayText } from '../../hooks/useHomePath.js';
import { healthText } from '../../board/rowHeadline.js';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SessionView } from '../../api/types.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { cursorUnit, stepAtOrd, stepNow, type ChainModel, type ChainStep } from '../../board/chainModel.js';
import { jobTitle } from '../../board/deskWords.js';
import { deriveRunCost } from '../runIdentity.js';
import { workflowLabel } from '../../board/workflowNames.js';
import { chatStatusWord, statusWord } from '../../board/statusWords.js';
import { useInstallOutcome } from './outcomeReads.js';
import { seatKeyName, standInBase } from '../../board/seatNames.js';
import { seatedStandIns, standInUse, standInUseWords } from '../../board/standIn.js';
import { headlinePool, ORPHANED_LINE, orphanedOf } from '../../board/sessionModel.js';
import { finishedDeliveryArm, proposalKindOf } from '../../board/proposalCard.js';
import { useRoster } from '../../hooks/useRoster.js';
import { isCommandPath, isHelperSeat, isReviewUnit } from '../../board/responder.js';
import { liveExecutingOrd } from '../../api/run-state.js';
import { turnStart } from '../../board/liveTurn.js';
import { replyInFlight, whileReplying } from '../../board/askReply.js';
import { useAskThreadStore } from '../../store/askThread.js';
import { useRunAcceptance } from '../../hooks/useRunAcceptance.js';
import { useRunAcceptanceStore } from '../../store/runAcceptance.js';
import { FAILED_UNREAD, stepFailed, uncheckedLine, uncheckedWord, unsatisfiedChecks } from '../../board/checksWord.js';
import { useRunEvents } from '../../hooks/useRunEvents.js';
import { overriddenFloorsOf, overriddenLine, toolCheckOverrideLines } from '../../board/failingChecks.js';
import { isAnswerRun, stepWord } from '../../board/runConversation.js';
import { useGateStore } from '../../store/gates.js';
import { openSheet, stopRun, useSheets } from '../../store/sheets.js';
import { useRunChain } from './ChainLine.js';
import { RulesChecked, RunAssuranceLabel } from './AssuranceReceipt.js';
import { CodebaseDownload, DeliverCredentialsNotice } from './CodebaseDownload.js';
import { AssuranceReceipt, DeliveryAssuranceLines } from './AssuranceReceipt.js';
import { jobReview } from '../../board/reviewResult.js';
import { passedUnlessUnsaved, runOutcomeNote, unsavedOutcome } from '../../board/unsavedRun.js';
import { RunHowItWent } from './RunHowItWent.js';
import { consentDeclineWord, RunRecordLines, RunStory, useConsentDecline } from './RunRecord.js';
import { useProvenanceStore } from '../../store/provenance.js';
import { RecoveryRow } from './RunConversation.js';
import { SheetRunActions } from './RunActions.js';
import { IDLE_GATE_ACTION, useGateActionStore } from '../../board/gateActions.js';
import { useUndoQueue } from '../../board/undoQueue.js';
import { useJobLocal } from '../../hooks/useJobStream.js';
import { ANSWER_QUEUED, ANSWER_SENDING, answerState } from '../../board/jobStream.js';
import { deliverySummary, outcomeLine, statusSentence } from '../../board/proposalCard.js';
import { useSilentStep } from '../../hooks/useSilentStep.js';
import { silentWords } from '../../board/silentStep.js';
import { retryBadge } from '../../board/stepRetry.js';
import { useStepRetry } from '../../hooks/useStepRetry.js';
import { useRunningFloor } from '../../hooks/useRunningFloor.js';
import { useScriptedStep } from '../../hooks/useScriptedStep.js';
import { scriptedWords } from '../../board/scriptedStep.js';
import { floorWords } from '../../board/floorRun.js';
import { deliveryAssuranceOf, deliveryReceiptOf, passedWord, runRuleRows } from '../../board/assuranceModel.js';
import { deliveryOf, isPrUrl, prNumberOf } from '../delivery.js';
import { useDeliveryStore } from '../../store/delivery.js';
import { useRunCoverage } from '../../hooks/useRunCoverage.js';
import { endedAtMs, finishedAtMs } from '../../board/needsYou.js';
import { ago } from '../AgeStamp.js';
import { TechDetails } from '../ui/index.js';
import { useHostPanel } from '../../editors/hostApi.js';
import { useNarrow } from '../editorHost/HostPanel.js';
import { isDeliverGate } from '../gateMoveModel.js';
import { runSections } from '../RightPanel.js';
import { ProductPublish } from '../product/ProductPublish.js';
import { looksComposed } from '../../api/productPublish.js';
import { useIsSystemWorkflow } from '../../store/workflowCache.js';
import { FileViewer } from '../FileViewer.js';
import { ActivityTail, EvidenceTab, GoalBrief, HelpersList, RunSection, SignIns, StepsList } from '../sheets/ObjectSheet.js';
import { PANEL_SECTIONS, panelStateKind, quietSections, sectionOpen, type PanelSectionId } from '../../board/runPanelModel.js';
import { useRunPanel } from '../../store/runPanel.js';
import { useHeldMarkedView } from '../../hooks/useHeldMarked.js';
import { isHeldRun } from '../../board/heldRuns.js';
import { RESTART_CLOSED_WORDS, answeredBeforeRestart, closedByRestartBeforeAnswer, isAskTurnRun } from '../../board/askTurn.js';
import { TeamRosterLines } from './TeamRosterLines.js';
import { panelRows, pluginSections } from '../../board/runPluginPanels.js';
import { useRunPlugins } from '../../store/runPlugins.js';
import { useRunPhases } from '../../hooks/useRunPhases.js';
import { useRunPluginView } from '../../store/runPluginView.js';
import { RunPluginSection } from './RunThreadPlugin.js';
import { TrackerSet } from '../trackers/TrackerSet.js';
import { useMembershipStore } from '../../store/membership.js';
import { useProjectsStore } from '../../store/projects.js';
import { InlineUndo } from '../InlineUndo.js';
import { OverflowMenu } from '../ui/OverflowMenu.js';
import { isOver, waitsOnYou } from '../../board/jobState.js';

function isTerminal(view: SessionView): boolean {
  return isOver(view.session);
}

/** Nothing to stop: the run ended, or it is an answered ask parked at its turn (`ask_turn`), as the header says (e2e-1105). */
function nothingToStop(view: SessionView): boolean {
  return isTerminal(view) || (view.session.status === 'awaiting_human' && isAskTurnRun(view.session));
}

/** The run Details opens on: the newest live one, else the newest, of the runs the page is about (studio#1442: a job's,
 *  not an ask answered beside it). */
function primaryRun(runs: SessionView[]): SessionView | undefined {
  const pool = headlinePool(runs);
  return [...pool].reverse().find((view) => !isTerminal(view)) ?? pool[pool.length - 1];
}

/** The step the run is on: the running one, else (a live run waiting or between steps) the first step
 *  not yet finished — a step waiting on you at its gate is not "done", and the next one is not "now". */
function currentStep(view: SessionView, chain: ChainModel): ChainStep | undefined {
  return isTerminal(view) ? undefined : stepNow(chain);
}

function assignedClis(view: SessionView): string[] {
  // A program's path (crew's tool step runs a binary) is not an agent, and its path is never shown as a name.
  return [...new Set(view.units.map((unit) => unit.assigned_cli)
    .filter((cli): cli is string => typeof cli === 'string' && cli.trim() !== '' && !isCommandPath(cli)))];
}

/** How many helpers worked: a helper checking its own work in a second session (`claude~1`) is the same one. A second
 *  sign-in or a named profile the person set up (`claude#2`) is one of its own. */
export function helperCount(clis: readonly string[]): number {
  return new Set(clis.map((cli) => standInBase(cli) ?? cli)).size;
}

function agentsWord(n: number): string {
  return n === 1 ? '1 helper' : `${n} helpers`;
}

function spendWords(view: SessionView): string | null {
  const cost = deriveRunCost(view.session);
  return cost.text === 'cost not in run record' ? null : cost.text;
}

function startedMs(view: SessionView): number | null {
  const c = (view.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : null;
}

/** The question a run is waiting on, as the thread draws it (the plan, a step's question, the hand-over). */
const ASKING = '[data-testid="chat-plan"][data-open="true"], [data-testid="chat-gate"], [data-testid="chat-final"][data-kind="deliver"], [data-testid="decision-marker"]';

/**
 * THE RUN PANEL (src/board/runPanelModel.ts): the run page's one right panel — what the Details panel's Run tab and
 * the ⋯ session sheet showed, in six folding sections. `allRuns` is the whole index (a run's retries can sit in
 * another session: What and where names them).
 */
export function RunTab({ runs, allRuns = runs, sessionId, title, navigate, compactPicker = false, runNames, conversationRecord }: {
  runs: SessionView[];
  allRuns?: readonly SessionView[];
  sessionId: string;
  title: string;
  navigate?: Navigate;
  compactPicker?: boolean;
  runNames?: ReadonlyMap<string, string>;
  conversationRecord?: React.ReactNode;
}): React.ReactElement {
  const showText = useDisplayText();
  const names = runs.map(run => showText(runNames?.get(run.session.id) ?? jobTitle(run.session)));
  const choiceLabel = (run: SessionView): string => {
    const at = runs.indexOf(run);
    const name = names[at] ?? showText(jobTitle(run.session));
    return names.indexOf(name) === names.lastIndexOf(name) ? name : `Job ${at + 1} · ${name}`;
  };
  const picked = useRunPanel((s) => (s.picked?.sessionId === sessionId ? s.picked.runId : null));
  const view = (picked !== null ? runs.find((run) => run.session.id === picked) : undefined) ?? primaryRun(runs);
  if (view === undefined) return conversationRecord === undefined
    ? <p data-testid="run-tab-empty" className="wk-run-tab-muted">No run in this session yet.</p>
    : <details className="wk-run-tab"><summary>Record</summary>{conversationRecord}</details>;
  return (
    <div data-testid="run-tab" data-run-id={view.session.id} className="wk-run-tab">
      {runs.length > 1 && (compactPicker ? (
        <OverflowMenu label="Which run" text={choiceLabel(view)}
          items={runs.map((run) => ({
            id: run.session.id, label: choiceLabel(run), checked: run.session.id === view.session.id,
            onSelect: () => useRunPanel.getState().pick(sessionId, run.session.id),
          }))} />
      ) : (
        <select data-testid="run-tab-run-pick" aria-label="Which run" className="wk-run-tab-pick" value={view.session.id}
          onChange={(e) => useRunPanel.getState().pick(sessionId, e.target.value)}>
          {runs.map((run) => <option key={run.session.id} value={run.session.id}>{choiceLabel(run)}</option>)}
        </select>
      ))}
      {/* A confirmation belongs to one run; changing the pick starts a fresh confirmation. */}
      <RunTabDetails key={view.session.id} view={view} allRuns={allRuns} sessionId={sessionId} title={title}
        conversationRecord={conversationRecord} {...(navigate !== undefined ? { navigate } : {})} />
    </div>
  );
}

const NO_NAVIGATE: Navigate = () => {};
const sentence = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

function RunTabDetails({ view, allRuns, sessionId, title, navigate, conversationRecord }: {
  view: SessionView; allRuns: readonly SessionView[]; sessionId: string; title: string;
  navigate?: Navigate; conversationRecord?: React.ReactNode;
}): React.ReactElement {
  const showText = useDisplayText();
  const id = view.session.id;
  const { chain } = useRunChain(view);
  const gate = useGateStore((s) => s.gates[id]);
  const narrow = useNarrow();
  const panelShown = useHostPanel((st) => (narrow ? st.overlay : !st.folded));
  const kind = panelStateKind(view, gate === undefined ? undefined : { gateKind: isDeliverGate(id, view.units, gate.ord) ? 'deliver' : gate.gateKind, prompt: gate.prompt });
  const quiet = quietSections(view);
  const remembered = useRunPanel((s) => s.remembered);
  const focus = useRunPanel((s) => s.focus);
  const open = (section: PanelSectionId): boolean => sectionOpen(section, kind, remembered, quiet, focus?.section ?? null);
  const fold = { kind, open, quiet };
  // The panel's Checks line is on screen with the panel, also while its section is closed.
  const acceptance = useRunAcceptance(view, chain, gate, true, panelShown);
  // `null` in the store = the read failed; not asked yet is `undefined`.
  const readFailed = useRunAcceptanceStore((s) => s.byRun[id] === null);
  // The whole log (not only while executing): a finished run's delivery receipt reads it too.
  const { events, log: logRead } = useRunEvents(id);
  const action = useGateActionStore((s) => s.byGate[id] ?? IDLE_GATE_ACTION);
  // G20 (C24): Progress and the passage's replies read ONE answer state (`answerState`): queued while an answer waits out its
  // Undo, sending while it goes, else the plan's own wait.
  const reshaping = useJobLocal((s) => s.reshaping[id] === true);
  const queuedHere = useUndoQueue((s) => s.pending.some((p) => p.runIds.includes(id)));
  const planAnswer = answerState({ pending: queuedHere ? { id: 0, queuedAt: 0, dueAt: 0, verb: 'approve' } : null, answering: action.busy || action.answered !== null || reshaping });
  // (crew#1042) Held by a Needs-you row (an orphan, a stall): the status line, the plan's marker and the helpers
  // read the view marked from the shared held set (subscribed).
  const shown = useHeldMarkedView(view);
  const held = isHeldRun(shown.session);
  // (J4 0.16.6) The step silent past crew's quiet mark: the Now section says so, as the header does.
  const silent = useSilentStep(view);
  const floor = useRunningFloor(view);
  // studio#1499: a scripted (Tool) step is working, not silent: "Domain run is working · 31 min".
  const scripted = useScriptedStep(view);
  // studio#1489: a step that failed and is being tried again: the Now section says so, as the header does. A running
  // checks floor is the engine's work now and keeps its own words (codex r1).
  const retryRead = useStepRetry(view);
  const retry = floor === null ? retryRead : null;
  const retryWord = retry !== null && !held ? retryBadge(retry, silent?.minutes ?? null) : null;
  const coverage = useRunCoverage(view);
  const delivery = deliveryOf(view);
  // studio#1454: crew records the PR url only once the run ends; a deliver step that is done already printed it, so a
  // later gate (an install's consent) shows the PR now. The one per-run read RunDelivery makes too (deduped per run).
  const readUrl = useDeliveryStore((s) => s.byRun[id]?.url ?? null);
  const deliverRead = delivery.state === 'delivered' && delivery.url === null ? delivery.unitId : null;
  useEffect(() => { if (deliverRead !== null) useDeliveryStore.getState().load(id, deliverRead); }, [id, deliverRead]);
  const prUrl = delivery.url ?? (delivery.state === 'delivered' && readUrl !== null && isPrUrl(readUrl) ? readUrl : null);
  const recorded = deliveryAssuranceOf(view);
  const runReceipt = deliveryReceiptOf(view, events ?? null, recorded);
  const verdict = passedWord(runReceipt, logRead);
  const acceptanceWord = coverage?.unavailable ? verdict.replace(/^Passed\b/, 'Acceptance passed') : verdict;
  const jobMark = jobReview(view, events);
  const receipt = view.session.status === 'completed' ? runReceipt : null;
  // computed once for every surface this tab draws (the delivery line and the phase report's section).
  const unsavedRun = unsavedOutcome(view.session);
  const unsaved = unsavedRun?.sentence ?? null;
  // (DES-RULE-CHECK-001) The run's rule verdicts whenever any gate carried them: a completed run says them on its
  // delivery receipt; any other run says them under Checks ("So far, …" while it is still going).
  const rulesRows = receipt === null ? runRuleRows(view, events ?? null, recorded) : [];
  // rig 0.15.8: a failed floor the operator overrode is said as that — the deliver card's words — never "Passed".
  const overridden = overriddenFloorsOf(runReceipt, events ?? null, view);
  // wicked-core#1318: a failed tool check the operator counted as done, said while the run is still going.
  const toolOverrides = toolCheckOverrideLines(view, (ord) => {
    const u = view.units.find((x) => x.ord === ord);
    if (u === undefined) return null;
    const key = u.id.includes(':') ? u.id.slice(u.id.indexOf(':') + 1) : String(u.stage ?? '');
    return key === '' ? null : stepWord(key);
  });
  const started = startedMs(view);
  const ended = isTerminal(view) ? (endedAtMs(view) ?? finishedAtMs(view)) : null;
  const doneSteps = chain.steps.filter((s) => s.state === 'done' || s.state === 'checked').length;
  const summary = acceptance?.summary as unknown;
  const runningOrd = held ? null : liveExecutingOrd(view.session, view.units, events ?? []);
  const stepStarted = runningOrd === null ? null : (turnStart(events, runningOrd)?.at ?? null);
  const verdictTime = Date.parse(acceptance?.acceptance?.verdict?.createdAt ?? '');
  const qeVerdict = acceptance?.gate?.required === true ? acceptance.gate.verdict : null;
  const earlierQeResult = stepStarted !== null && verdictTime < stepStarted && (qeVerdict === 'PASS' || qeVerdict === 'FAIL');
  const ongoingQePassed = view.session.status === 'executing' && qeVerdict === 'PASS' && acceptance?.gate.satisfied === true;
  // The acceptance endpoint can be satisfied without requiring evidence. A rejected
  // step still blocks the job, even when QE passed or no QE check was required.
  const waitingStep = view.session.status !== 'awaiting_human' ? null
    : gate?.ord == null ? cursorUnit(view) : view.units.find((u) => u.ord === gate.ord);
  const recordedSummary = typeof summary === 'string' ? summary
    : summary !== null && typeof summary === 'object' && typeof (summary as { line?: unknown }).line === 'string' ? (summary as { line: string }).line : null;
  const satisfied = summary !== null && typeof summary === 'object' && typeof (summary as { satisfied?: unknown }).satisfied === 'boolean'
    ? (summary as { satisfied: boolean }).satisfied : null;
  const rejected = waitingStep?.status === 'rejected';
  // crew marks a finished job whose separate QE ledger is simply empty (summary.separateQeLedger). The mark is used only
  // when this read is for THIS job, the job is finished, the gate still says required-and-not-satisfied with no verdict,
  // and the step did not fail. An older read of a job that was reopened since says nothing here.
  const ledgerNotice = summary !== null && typeof summary === 'object' &&
    'separateQeLedger' in summary && summary.separateQeLedger === true;
  const ledgerRead = ledgerNotice && !rejected && view.session.status === 'completed' &&
    acceptance?.runId === view.session.id && acceptance?.gate?.required === true &&
    acceptance.gate.satisfied === false && qeVerdict === null && satisfied === false;
  // The quiet label also needs that nobody overrode a check: an override reads "Overridden by you".
  const separateLedger = ledgerRead && overridden === null && toolOverrides.length === 0;
  const summaryLine = ledgerNotice && !ledgerRead ? null : recordedSummary;
  // crew's own reason for the empty read, kept verbatim. Only a string is drawn.
  const ledgerReason = ledgerRead && typeof acceptance?.gate?.reason === 'string' ? acceptance.gate.reason : null;
  // "Not satisfied" is also crew's answer where nothing failed: only a recorded failure reads "Not passed" (checksWord.ts).
  const overrode = overridden !== null || toolOverrides.length > 0;
  const unsatisfied = rejected || earlierQeResult || satisfied !== false || acceptance === null ? null
    : unsatisfiedChecks(view, acceptance, events, runReceipt);
  // The finished job with its own ledger notice keeps crew's words for the line, and its own label.
  const failedUnread = readFailed && !rejected && stepFailed(view, events ?? [], runReceipt);
  const unchecked = rejected || ledgerRead || failedUnread ? null : readFailed ? (overrode ? null : 'unavailable') : unsatisfied === 'failed' ? null : unsatisfied;
  // Under an override, a missing result is still said beside it; a pass there is QE acceptance's word only.
  const acceptanceLeads = overridden === null || satisfied === false || failedUnread;
  const acceptanceLine = rejected ? [`Step ${waitingStep.ord} did not pass.`, satisfied === false ? summaryLine : null].filter(Boolean).join(' ')
    : failedUnread ? FAILED_UNREAD
    : unchecked !== null ? uncheckedLine(unchecked, { nothingYet: quiet.has('checks'), qePassed: qeVerdict === 'PASS' })
    : earlierQeResult ? `An earlier QE check recorded ${qeVerdict}. The current step is running.`
    : ongoingQePassed ? 'The recorded QE check passed.' : summaryLine;
  const acceptancePassed = rejected || failedUnread ? false : satisfied === false && unsatisfied !== null && unsatisfied !== 'failed' ? null : satisfied;
  const prNumber = prUrl === null ? null : ((n) => (n === null ? null : String(n)))(prNumberOf(prUrl));
  const roster = useRoster();
  const stopping = useSheets((s) => s.stopping[id] !== undefined);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopReason, setStopReason] = useState('');
  const [glanceStop, setGlanceStop] = useState(false);
  // A parked chat turn whose next reply is already being written is not "Answered" any more (the chat's own turns know).
  const replying = useAskThreadStore((st) => isAskTurnRun(view.session) && replyInFlight(view.session.chat_id == null ? undefined : st.turns[view.session.chat_id], Date.now()));
  // studio#1364: a declined install is said as what happened, not why a job stopped.
  const declined = useConsentDecline(view);
  const answered = useProvenanceStore((st) => answeredBeforeRestart(view, st.cancelStories[id]));
  // Crew's restart cleanup of a chat turn that had not answered: said as that, never as a Stop (askTurn.ts).
  const restartClosed = useProvenanceStore((st) => closedByRestartBeforeAnswer(view, st.cancelStories[id]));
  const endedKnown = useProvenanceStore((st) => view.session.status !== 'cancelled' || st.endedDone[view.session.id] === true);
  // studio#1382 (coord r2): a finished MCP-server job whose install registered nothing, or failed, says so here too, as
  // the header and the passage do: the one kept read of the install's record (outcomeReads.ts), never a second.
  const installed = useInstallOutcome(view.session.status === 'completed' && statusWord(view).word !== 'Archived' ? view : null).standing;
  const stop = (): void => {
    if (stopping) return;
    const reason = stopReason.trim();
    if (reason !== '') stopRun([id], `“${title}”`, { reason });
    else stopRun([id], `“${title}”`);
    setGlanceStop(false);
    setConfirmStop(false);
  };
  const runningStep = runningOrd === null ? undefined : stepAtOrd(chain, view.units, runningOrd);
  const current = runningStep ?? currentStep(view, chain);
  const clis = assignedClis(view);
  // studio#1437: the run's seated stand-ins, each with the engine's own sentence ("Claude Code stood in for the review, …").
  const standIns = seatedStandIns(view, roster);
  // G20 (C30): what the consent set up is not what the run used.
  const standInUsage = standInUse(view, roster);
  const standInWords = standInUseWords(standInUsage);
  const usedStandIns = new Set(standInUsage.used.map((s) => s.key));
  const session = view.session;
  const spend = spendWords(view);
  const isSystem = useIsSystemWorkflow();
  const extra = runSections(view, isSystem);
  const planItem = extra.some((s) => s.id === 'plan');
  const deliveryItem = extra.some((s) => s.id === 'delivery');
  const go = navigate ?? NO_NAVIGATE;
  // The job's project: its own claim, else the membership the board read (unlisted = none).
  const claimedProject = (session as { project_id?: unknown }).project_id;
  const joinedProject = useMembershipStore((st) => st.projectIdByRun[id]);
  const runProject = typeof claimedProject === 'string' && claimedProject !== '' ? claimedProject : claimedProject === undefined ? joinedProject ?? null : null;
  const runProjectName = useProjectsStore((st) => (runProject === null ? null : st.projects.find((p) => p.id === runProject)?.name ?? null));

  const delivered = (delivery.state !== 'none' && delivery.state !== 'in-flight') || receipt !== null;

  const goToQuestion = (): void => {
    const block = [...document.querySelectorAll<HTMLElement>('[data-testid="session-run"], [data-testid="job-passage"]')].find((b) => b.dataset['runId'] === id);
    const asking = block?.querySelector<HTMLElement>(ASKING) ?? block;
    if (asking === undefined) return;
    // The question is docked above the composer: its marker in the thread focuses the dock.
    if (asking.dataset['testid'] === 'decision-marker') { if (narrow) useHostPanel.getState().setOverlay(false); asking.click(); return; }
    if (narrow) useHostPanel.getState().setOverlay(false);
    asking.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };

  // (mockup ui-v2-gate) The panel's glance: progress, changes, helpers, three ways in, and Stop job — the folding
  // sections below keep everything else.
  const total = chain.steps.length;
  const stepAt = current !== undefined ? chain.steps.indexOf(current) + 1 : doneSteps;
  // (crew#1042) A held run has no helper "building" or "reviewing": nothing is working on it.
  const readOnlyAnswer = isAnswerRun(view);
  const helpers = clis.filter(isHelperSeat).map((cli) => {
    const name = seatKeyName(cli, roster);
    if (readOnlyAnswer) {
      const mine = view.units.filter((unit) => unit.assigned_cli === cli);
      if (mine.length === 0) return name;
      const activity = [...new Set(mine.map((unit) => {
        const checking = unit.catalog === 'critique';
        if (runningOrd === unit.ord) return checking ? 'reviewing' : 'answering';
        if (unit.status === 'done') return checking ? 'reviewed' : 'answered';
        return checking ? 'reviews' : 'answers';
      }))];
      return name + ' ' + activity.join(' and ');
    }
    const running = runningOrd !== null && view.units.some((u) => u.ord === runningOrd && u.assigned_cli === cli);
    const reviews = view.units.some((unit) => unit.assigned_cli === cli && isReviewUnit(unit));
    const making = view.units.filter((unit) => unit.assigned_cli === cli && (unit.role === 'creator' || (unit.role == null && !isReviewUnit(unit))));
    return `${name} ${running ? (reviews ? 'reviewing' : 'building') : making.length > 0 ? (making.every((unit) => unit.status === 'done') ? 'built it' : 'builds') : reviews ? 'reviews' : 'builds'}`;
  });
  const deliveredSummary = deliverySummary(view, prUrl);
  const readOnly = readOnlyAnswer && deliveredSummary == null;
  const changesWord = deliveredSummary ?? (readOnly ? 'Read-only' : delivered ? 'Nothing pushed' : 'Nothing delivered yet');
  const glance = (
    <div data-testid="run-tab-glance" data-undo-host="run-tab" className="wk-run-glance">
      <div className="wk-run-glance-item">
        <span className="wk-run-glance-label">Progress</span>
        <span data-testid="run-tab-glance-progress" className="wk-run-glance-value">{proposalKindOf(id, gate, view.units) === 'plan' ? (planAnswer === 'queued' ? sentence(ANSWER_QUEUED) : planAnswer === 'sending' ? sentence(ANSWER_SENDING) : 'Waiting for your plan approval') : total === 0 ? 'No steps yet' : `Step ${Math.max(1, stepAt)} of ${total}${current !== undefined ? ` · ${current.label}` : ''}`}</span>
        {total > 0 && <span aria-hidden className="wk-run-glance-bar" data-tone={waitsOnYou(session) ? 'waiting' : nothingToStop(view) ? 'done' : 'run'}><span style={{ width: `${Math.round((doneSteps / total) * 100)}%` }} /></span>}
      </div>
      <div className="wk-run-glance-item">
        <span className="wk-run-glance-label">{readOnly ? 'Access' : 'Changes'}</span>
        <span data-testid="run-tab-glance-changes" className="wk-run-glance-value">{changesWord}</span>
      </div>
      {helpers.length > 0 && (
        <div className="wk-run-glance-item">
          <span className="wk-run-glance-label">Helpers</span>
          <span data-testid="run-tab-glance-helpers" className="wk-run-glance-value">{[...new Set(helpers)].join(' · ')}</span>
        </div>
      )}
      {standInWords !== null && (
        <div className="wk-run-glance-item">
          <span className="wk-run-glance-label">Stand-ins</span>
          <span data-testid="run-tab-glance-standins" className="wk-run-glance-value">
            {standInWords.setUp !== null && <span data-testid="run-tab-glance-standins-set-up">{standInWords.setUp}. </span>}
            <span data-testid="run-tab-glance-standins-used">{standInWords.used}</span>
          </span>
        </div>
      )}
      <nav aria-label="About this job" className="wk-run-glance-links">
        <button type="button" data-testid="run-tab-glance-asked" className="wk-run-glance-link" onClick={() => useRunPanel.getState().focusOn('now', 'goal')}>What you asked for</button>
        <button type="button" data-testid="run-tab-glance-plan" className="wk-run-glance-link" onClick={() => useRunPanel.getState().focusOn('plan', 'steps')}>Plan and steps</button>
        <button type="button" data-testid="run-tab-glance-evidence" className="wk-run-glance-link" onClick={() => useRunPanel.getState().focusOn('checks', 'evidence')}>Evidence and record</button>
      </nav>
      {!nothingToStop(view) && !glanceStop && (
        <button type="button" data-testid="run-tab-glance-stop" className="wk-run-tab-button wk-stop-btn wk-run-glance-stop" disabled={stopping} onClick={() => { setStopReason(''); setGlanceStop(true); }}>{stopping ? 'Stopping…' : 'Stop job'}</button>
      )}
      {!nothingToStop(view) && glanceStop && (
        <div data-testid="run-tab-glance-stop-confirm-row" className="wk-run-tab-confirm">
          <span>Stop this job? What it did so far is kept.</span>
          <label className="wk-stop-reason">Why? (optional, kept with the record)<input type="text" data-testid="run-tab-glance-stop-reason" value={stopReason} maxLength={2000} placeholder="One line is enough" onChange={(e) => setStopReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); stop(); } }} /></label>
          <button type="button" data-testid="run-tab-glance-stop-confirm" className="wk-run-tab-button wk-stop-btn wk-stop-btn--confirm" disabled={stopping} onClick={stop}>Stop this job</button>
          <button type="button" className="wk-run-tab-button" onClick={() => setGlanceStop(false)}>Keep going</button>
        </div>
      )}
      {/* studio 0.16.4: the Stop's countdown, Undo and result, where it was pressed. */}
      <InlineUndo host="run-tab" keys={[`stop:${id}`]} />
    </div>
  );

  // The panel's rows: the core sections at their places (Now first), the run plugins' sections between them by their
  // manifest's `order`, a pinned plugin section at the top (DES-LEARN §1.2).
  // studio#1383: a run a consent Decline ended reads as the header does (Not installed / Declined), never Cancelled: the
  // engine cancels the run on any gate's reject, so its status alone can't tell a Decline from a Stop. Until the run's
  // ended audit read answers (or fails), a cancelled run says only that it ended: a Cancelled a Decline then replaces is
  // the wrong word on screen (codex r1).
  const declinedWord = declined !== null ? consentDeclineWord(declined) : !endedKnown ? 'Ended' : null;
  const installWord = installed === 'not-registered' ? 'Not registered' : installed === 'failed' ? 'Install failed' : null;
  // studio#1500: a gate is open while the run view still says executing (it lags the gate store): the word says waiting,
  // as the status sentence does (statusSentence's open-gate branch), never "Working" beside "Waiting on you".
  const gatedWord = gate !== undefined && shown.session.status === 'executing' ? 'Waiting on you' : null;
  const nowWord = whileReplying(answered ? 'Answered' : declinedWord ?? installWord ?? gatedWord ?? (held ? chatStatusWord([shown]).word : retryWord ?? (silent !== null ? silentWords(silent) : floor !== null ? floorWords(floor) : scripted !== null ? scriptedWords(scripted) : chatStatusWord([view]).word)), replying);
  const statusLine = whileReplying(statusSentence(shown, chain, gate, action, silent?.minutes ?? null, { retry, gatewayBlocked: silent?.gatewayBlocked === true }), replying);
  const shownStatus = answered ? 'The reply was saved before Studio restarted.'
    : restartClosed ? statusLine.replace(/^Cancelled\b/, RESTART_CLOSED_WORDS)
    : declinedWord !== null ? statusLine.replace(/^Cancelled\b/, declinedWord)
    : installWord !== null ? statusLine.replace(/^Finished\b/, installWord) : statusLine;
  const core: Record<PanelSectionId, React.ReactElement> = {
    now: (
      <Section id="now" {...fold} summary={nowWord}>
        <div data-testid="run-tab-now" className="wk-run-tab-block">
          <p data-testid="run-tab-status" role="status" className="wk-run-tab-line">{shownStatus}</p>
          {(started !== null || ended !== null) && (
            <p data-testid="run-tab-times" className="wk-run-tab-muted">
              {started !== null && `Started ${ago(started)} ago`}{started !== null && ended !== null && ' · '}{ended !== null && `ended ${ago(ended)} ago`}
            </p>
          )}
          {gate !== undefined && session.status === 'awaiting_human' && (
            <button type="button" data-testid="run-tab-goto-question" className="wk-run-tab-button wk-run-tab-button--lead" onClick={goToQuestion}>Go to the question</button>
          )}
        </div>
        <div data-testid="run-tab-workflow" className="wk-run-tab-block">
          <p className="wk-run-tab-line">{workflowLabel(session.workflow_id)}{' '}
            <span className="wk-run-tab-pill" data-testid="run-tab-pill">{answered ? 'Answered' : restartClosed ? 'Ended' : declinedWord ?? installWord ?? gatedWord ?? retryWord ?? (silent !== null && !held ? silentWords(silent) : scripted !== null && !held ? scriptedWords(scripted) : chatStatusWord([shown]).word)}</span>
          </p>
          {typeof session.repo_ref === 'string' && session.repo_ref.trim() !== '' && (
            <p data-testid="run-tab-repo" className="wk-run-tab-line"><code>{session.repo_ref}</code></p>
          )}
        </div>
        {panelShown && open('now') && !answered && (session.status === 'failed' || session.status === 'cancelled') && (
          <div data-testid="run-tab-story" className="wk-run-tab-block">
            <h4 className="wk-run-tab-heading">{declined !== null ? 'What happened' : 'Why it stopped'}</h4>
            <RunStory view={view} events={events ?? []} {...(navigate !== undefined ? { navigate } : {})} />
            <RecoveryRow view={view} {...(navigate !== undefined ? { navigate } : {})} />
          </div>
        )}
        {orphanedOf(session.status, events ?? undefined) !== null && <p data-testid="run-tab-orphaned" role="status" className="wk-run-tab-warning">{ORPHANED_LINE}</p>}
        {finishedDeliveryArm(view, gate) === 'stranded' && (
          <p data-testid="run-tab-stranded" role="status" className="wk-run-tab-warning">Nobody has taken this work yet: its delivery card is in the thread.</p>
        )}
        <div data-undo-host="run-tab" className="wk-undo-scope">
        <div data-testid="run-tab-actions" className="wk-run-tab-actions">
          {!nothingToStop(view) && (
            <button type="button" data-testid="run-tab-stop" className="wk-run-tab-button wk-stop-btn" disabled={stopping} onClick={() => { setStopReason(''); setConfirmStop(true); }}>{stopping ? 'Stopping…' : 'Stop'}</button>
          )}
          {panelShown && <SheetRunActions view={view} />}
        </div>
        {!nothingToStop(view) && confirmStop && (
          <div data-testid="run-tab-stop-confirm-row" className="wk-run-tab-confirm">
            <span>Stop this run?</span>
            <label className="wk-stop-reason">Why? (optional, kept with the record)<input type="text" data-testid="run-tab-stop-reason" value={stopReason} maxLength={2000} placeholder="One line is enough" onChange={(e) => setStopReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); stop(); } }} /></label>
            <button type="button" data-testid="run-tab-stop-confirm" className="wk-run-tab-button wk-stop-btn wk-stop-btn--confirm" disabled={stopping} onClick={stop}>Stop this run</button>
            <button type="button" data-testid="run-tab-stop-keep" className="wk-run-tab-button" onClick={() => setConfirmStop(false)}>Keep going</button>
          </div>
        )}
        <InlineUndo host="run-tab" keys={[`stop:${id}`]} />
        </div>
        {/* (DES-PM-001 §3.2) The trackers this job's agents may read: crew's tracker set for its project and repo. */}
        <TrackerSet projectId={runProject} projectName={runProjectName} repoId={typeof session.repo_ref === 'string' && session.repo_ref.trim() !== '' ? session.repo_ref : null} data-testid="run-tab-trackers" />
        <Item section="now" id="goal">{() => <div data-testid="sheet-goal" className="wk-sheet-section"><GoalBrief problem={session.problem} /></div>}</Item>
      </Section>
    ),
    plan: (
      <Section id="plan" {...fold} summary={chain.steps.length === 0 ? 'No steps yet' : `${doneSteps} of ${chain.steps.length} done${current !== undefined ? ` · ${current.label}` : ''}`}>
        <div data-testid="run-tab-phases" className="wk-run-tab-block">
          {chain.transportLine !== null && <p data-testid="run-tab-transport" className="wk-run-tab-warning">{chain.transportLine}</p>}
          {chain.steps.length === 0 ? <p className="wk-run-tab-muted">No phases yet.</p> : (
            <ol className="wk-run-tab-list">
              {chain.steps.map((step) => {
                const state = step === runningStep ? 'running' : step.state;
                return (
                  <li key={step.id} data-testid="run-tab-phase" data-state={state} data-current={step === current ? 'true' : 'false'} className="wk-run-tab-phase">
                    {(state === 'done' || state === 'checked') && <span aria-label="Done">✓ </span>}
                    {step.label}{state === 'checked' && <span className="wk-run-tab-pill">checked</span>}{state === 'failed' && <span className="wk-run-tab-pill">failed</span>}{step === current && <span className="wk-run-tab-pill">{view.session.status === 'awaiting_human' || held ? 'waiting on you' : 'now'}</span>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        {planItem && <Item section="plan" id="plan">{() => <RunSection id="plan" view={view} runs={allRuns} navigate={go} />}</Item>}
        <Item section="plan" id="steps">{() => <StepsList view={view} />}</Item>
      </Section>
    ),
    changes: (
      <Section id="changes" {...fold} summary={deliverySummary(view, prUrl) ?? (delivered ? 'Nothing pushed' : quiet.has('changes') ? 'Nothing changed yet' : 'Nothing delivered yet')}>
        {/* A run still going has nothing delivered to say ("in-flight" is only "it has a deliver step"). */}
        {delivered && (
          <div data-testid="run-tab-delivery" className="wk-run-tab-block">
            <p data-testid="run-tab-delivery-outcome" className="wk-run-tab-line">{view.session.status === 'completed' ? outcomeLine(view, prUrl) : prUrl !== null ? 'Pull request opened · the job is still going' : 'Not delivered'}</p>
            {prUrl !== null && <p className="wk-run-tab-line"><a data-testid="run-tab-pr" href={prUrl} target="_blank" rel="noreferrer">Pull request{prNumber !== null ? ` #${prNumber}` : ''} ↗</a></p>}
            {delivery.pushed !== undefined && <p data-testid="run-tab-branch" className="wk-run-tab-line">Branch <code>{delivery.pushed.branch}</code></p>}
            {delivery.reason !== null && delivery.state !== 'delivered' && <p data-testid="run-tab-delivery-reason" className="wk-run-tab-muted">{showText(delivery.reason)}</p>}
            {/* a result crew did not land (a draft the document check refused) is said in the check's own words, never
                crew's raw reason, and its receipt claims no acceptance: what checked it, not "accepted". */}
            {unsaved !== null && <p data-testid="run-tab-unsaved" className="wk-run-tab-warning">{unsaved}</p>}
            {receipt !== null && <AssuranceReceipt receipt={receipt} review={jobMark} passed={passedUnlessUnsaved(view.session, recorded !== null && !recorded.verified ? null : true)} testId="run-tab-assurance" units={view.units} />}
            <DeliveryAssuranceLines recorded={recorded} testIdPrefix="run-tab" />
            {panelShown && <DeliverCredentialsNotice view={view} />}
          </div>
        )}
        {/* wicked-crew#372: a finished Compose run's plan, published as GitHub issues (crew says up front when it can't be). */}
        {session.status === 'completed' && runProject !== null && looksComposed(session.problem) && <ProductPublish projectId={runProject} runId={id} />}
        <div data-testid="run-tab-download" className="wk-run-tab-download"><CodebaseDownload view={view} /></div>
        <Item section="changes" id="changes">{(close) => <ChangesItem runId={id} close={close} />}</Item>
        {deliveryItem && <Item section="changes" id="delivery">{() => <RunSection id="delivery" view={view} runs={allRuns} navigate={go} />}</Item>}
        <Item section="changes" id="files">{() => <RunSection id="files" view={view} runs={allRuns} navigate={go} />}</Item>
      </Section>
    ),
    checks: (
      <Section id="checks" {...fold} summary={earlierQeResult ? 'Earlier QE result' : separateLedger ? 'No QE verdict' : quiet.has('checks') ? 'Nothing checked yet' : acceptancePassed === false ? 'Not passed' : overridden !== null || toolOverrides.length > 0 ? 'Overridden by you' : unchecked !== null ? uncheckedWord(unchecked) : acceptancePassed === true ? [acceptanceWord, jobMark?.line].filter((x) => x !== undefined).join(' · ') : ''}>
        <div data-testid="run-tab-checks" className="wk-run-tab-block">
          <RunAssuranceLabel view={view} />
          {rulesRows.length > 0 && <RulesChecked rows={rulesRows} testId="run-tab-rules" soFar={!isTerminal(view)} />}
          {/* crew's acceptance line (WT-W3 `summary.line`; a bare string from an older read). An acceptance not passed leads;
              a passed one under an override is QE acceptance's word only, so it goes behind Technical details. With no
              result, the plain sentence leads and crew's own line stays behind Technical details. */}
          {acceptanceLine !== null && (acceptanceLeads || rejected) && <p data-testid="run-tab-acceptance" className="wk-run-tab-line">{showText(acceptanceLine)}</p>}
          {unchecked !== null && summaryLine !== null && <TechDetails data-testid="run-tab-acceptance-detail" summary="What QE acceptance recorded" text={summaryLine} />}
          {ledgerReason !== null && <TechDetails summary="QE ledger details" text={ledgerReason} />}
          {overridden !== null && overridden.floors !== 0 && <p data-testid="run-tab-overridden" className="wk-run-tab-line wk-prop-accept--overridden">{overriddenLine(overridden)}</p>}
          {toolOverrides.map((line, i) => <p key={i} data-testid="run-tab-tool-check-overridden" className="wk-run-tab-line wk-prop-accept--overridden">{line}</p>)}
          {acceptanceLine !== null && !acceptanceLeads && !rejected && <TechDetails data-testid="run-tab-acceptance-detail" summary="What QE acceptance recorded" text={acceptanceLine} />}
          {coverage !== null && <p data-testid="run-tab-coverage" className="wk-run-tab-line">{healthText(coverage.line)}</p>}
          {coverage !== null && coverage.reasons.length > 0 && <TechDetails data-testid="run-tab-coverage-why" summary="Coverage details" text={coverage.reasons.map(healthText)} />}
          {acceptanceLine === null && coverage === null && overridden === null && toolOverrides.length === 0 && rulesRows.length === 0 && <p className="wk-run-tab-muted">{quiet.has('checks') ? 'Nothing has been checked yet.' : 'No acceptance check recorded.'}</p>}
        </div>
        <Item section="checks" id="evidence">{() => <EvidenceTab runId={id} />}</Item>
        <Item section="checks" id="governance">{() => <RunSection id="governance" view={view} runs={allRuns} navigate={go} />}</Item>
        <Item section="checks" id="steering">{() => <RunSection id="steering" view={view} runs={allRuns} navigate={go} />}</Item>
      </Section>
    ),
    agents: (
      <Section id="agents" {...fold} summary={`${agentsWord(helperCount(clis))}${spend !== null ? ` · ${spend}` : ''}`}>
        <div data-testid="run-tab-agents" className="wk-run-tab-block">
          <TeamRosterLines runId={id} roster={roster} />
          {clis.length === 0 ? <p className="wk-run-tab-muted">No helper has been assigned yet.</p> : (
            <ul className="wk-run-tab-list">
              {clis.map((cli) => {
                const reviews = view.units.some((unit) => unit.assigned_cli === cli && isReviewUnit(unit));
                return (
                  <li key={cli} data-testid="run-tab-agent" data-cli={cli} className="wk-run-tab-agent">
                    <button type="button" className="wk-run-tab-name" onClick={() => openSheet({ kind: 'helper', runId: id, cli })}>
                      {seatKeyName(cli, roster)}
                    </button>{' '}<span className="wk-run-tab-muted">{reviews ? 'reviews' : 'builds'}</span>
                    {(usedStandIns.has(cli) || standIns.get(cli)?.silent === true) && standIns.get(cli)?.label != null && <span data-testid="run-tab-agent-standin" className="wk-run-tab-muted wk-run-tab-standin">{standIns.get(cli)!.label}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {/* studio#1437: a stand-in no step is assigned to (the judge) is still one of the run's checkers. */}
          {[...standIns.values()].some((s) => !clis.includes(s.key)) && (
            <ul className="wk-run-tab-list">
              {[...standIns.values()].filter((s) => !clis.includes(s.key)).map((s) => (
                <li key={s.key} data-testid="run-tab-agent" data-cli={s.key} className="wk-run-tab-agent">
                  <span className="wk-run-tab-name">{s.name}</span>{' '}<span className="wk-run-tab-muted">{s.role === 'judge' ? 'judges' : 'checks'}</span>
                  {(usedStandIns.has(s.key) || s.silent === true) && s.label !== null && <span data-testid="run-tab-agent-standin" className="wk-run-tab-muted wk-run-tab-standin">{s.label}</span>}
                </li>
              ))}
            </ul>
          )}
          <p data-testid="run-tab-spend" className="wk-run-tab-line">Spend: {spend ?? 'Not reported'}</p>
        </div>
        <Item section="agents" id="helpers">{() => <HelpersList runs={[view]} sessionId={sessionId} roster={roster} onSignIn={() => useRunPanel.getState().focusOn('agents', 'signins')} />}</Item>
        <Item section="agents" id="signins">{() => <SignIns roster={roster} navigate={go} />}</Item>
        <Item section="agents" id="burn">{() => <RunSection id="burn" view={view} runs={allRuns} navigate={go} />}</Item>
      </Section>
    ),
    record: (
      <Section id="record" {...fold} summary="">
        {panelShown && open('record') && (
          <div data-testid="run-tab-record" className="wk-run-tab-block">
            <RunRecordLines view={view} jumped={false} withStory={false} {...(navigate !== undefined ? { navigate } : {})} />
            <RunHowItWent view={view} />
          </div>
        )}
        <Item section="record" id="activity">{() => <ActivityTail view={view} />}</Item>
        <Item section="record" id="decisions">{() => <>
          {conversationRecord}
          <RunSection id="decisions" view={view} runs={allRuns} navigate={go} />
        </>}</Item>
        <Item section="record" id="assumptions">{() => <RunSection id="assumptions" view={view} runs={allRuns} navigate={go} />}</Item>
        <Item section="record" id="data">{() => <RunSection id="data" view={view} runs={allRuns} navigate={go} />}</Item>
        <Item section="record" id="whatwhere">{() => <RunSection id="whatwhere" view={view} runs={allRuns} navigate={go} />}</Item>
        <details data-testid="run-tab-tech" className="wk-run-tab-tech">
          <summary>Tech details</summary>
          <p className="wk-run-tab-line">Run: <code>{id}</code></p>
          {typeof session.base_commit === 'string' && <p className="wk-run-tab-line">Base commit: <code>{session.base_commit}</code></p>}
          <p className="wk-run-tab-line">Helpers: <code>{session.clis.join(', ')}</code></p>
        </details>
      </Section>
    ),
  };

  return (
    <>
      {glance}
      <RunPanelRows view={view} core={core} />
    </>
  );
}

/**
 * The panel's sections in order: Now, the run plugins' sections (a power build's Phase report: one per phase), then the
 * core sections; a plugin may sit between core ones by its `order`, and a pinned plugin section leads.
 */
function RunPanelRows({ view, core }: { view: SessionView; core: Record<PanelSectionId, React.ReactElement> }): React.ReactElement {
  const id = view.session.id;
  const phases = useRunPhases(view);
  const runPlugins = useRunPlugins();
  const sections = useMemo(() => pluginSections(runPlugins, phases), [runPlugins, phases]);
  const blocks = useRunPluginView((s) => s.blocks);
  const pinned = (key: string): boolean => blocks[`${id}::${key}`]?.pinned ?? useRunPluginView.getState().view(id, key).pinned;
  const rows = panelRows(sections, pinned);
  const live = !isTerminal(view);
  // the run view's recorded state the phase report cannot hear (`runOutcomeNote`: a result that did not land, or a
  // chat turn crew recorded as not answered), read once and handed to its sections.
  const unsavedRun = runOutcomeNote(view.session);
  return (
    <>
      {rows.map((r) => (r.kind === 'core'
        ? <Fragment key={r.id}>{core[r.id]}</Fragment>
        : <RunPluginSection key={`${id}:${r.section.key}:${pinned(r.section.key) ? 'pin' : 'place'}`} runId={id} plugin={runPlugins.find((p) => p.id === r.section.pluginId)!} section={r.section} live={live} unsaved={unsavedRun} />))}
    </>
  );
}

/**
 * One folding section: its header is a button (aria-expanded) naming the section and a one-line summary. The body's
 * light content stays mounted while closed (hidden); the heavier items inside mount on first open ({@link Item}).
 */
function Section({ id, kind, open, quiet, summary, children }: {
  id: PanelSectionId;
  kind: ReturnType<typeof panelStateKind>;
  open: (s: PanelSectionId) => boolean;
  quiet: ReadonlySet<PanelSectionId>;
  summary: string;
  children: React.ReactNode;
}): React.ReactElement {
  const label = PANEL_SECTIONS.find((s) => s.id === id)!.label;
  const isOpen = open(id);
  const body = `run-panel-${id}`;
  const ref = useRef<HTMLElement | null>(null);
  // A link that sent the operator here (⌘K, a sign-in line, `#governance`) brings the section into view.
  const focus = useRunPanel((s) => s.focus);
  useEffect(() => {
    if (focus === null || focus.section !== id || focus.item !== null) return;
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, [focus, id]);
  return (
    <section ref={ref} data-testid="run-panel-section" data-section={id} data-open={isOpen ? 'true' : 'false'} data-quiet={quiet.has(id) ? 'true' : 'false'} className="wk-rp-section">
      <h3 className="wk-rp-heading">
        <button type="button" data-testid="run-panel-toggle" data-section={id} aria-expanded={isOpen} aria-controls={body}
          onClick={() => useRunPanel.getState().setOpen(kind, id, !isOpen)} className="wk-rp-toggle">
          <span aria-hidden className="wk-rp-chevron" />
          <span className="wk-rp-label">{label}</span>
          {summary !== '' && <span data-testid="run-panel-summary" className="wk-rp-summary">{summary}</span>}
        </button>
      </h3>
      <div id={body} role="region" aria-label={label} hidden={!isOpen} className="wk-rp-body">{children}</div>
    </section>
  );
}

/**
 * One of the old sheet's tabs inside a section: a smaller fold, mounted on first open (its reads — the diff, the run
 * model, the events — start only then). A link naming it (`openSheet(…, tab)`) opens it and brings it into view.
 */
function Item({ section, id, children }: { section: PanelSectionId; id: string; children: (close: () => void) => React.ReactNode }): React.ReactElement {
  const label = PANEL_SECTIONS.find((s) => s.id === section)!.items.find((i) => i.id === id)!.label;
  const focus = useRunPanel((s) => s.focus);
  const sent = focus !== null && focus.section === section && focus.item === id;
  const [open, setOpen] = useState(sent);
  const [mounted, setMounted] = useState(sent);
  const ref = useRef<HTMLDivElement | null>(null);
  const uid = useId();
  useEffect(() => {
    if (!sent) return;
    setOpen(true);
    setMounted(true);
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, [sent, focus?.seq]);
  const toggle = (): void => { setOpen((o) => !o); setMounted(true); };
  const body = useMemo(() => `${uid}-body`, [uid]);
  return (
    <div ref={ref} data-testid="run-panel-item" data-item={id} data-open={open ? 'true' : 'false'} className="wk-rp-item">
      <button type="button" data-testid="run-panel-item-toggle" data-item={id} aria-expanded={open} aria-controls={body} onClick={toggle} className="wk-rp-item-toggle">
        <span aria-hidden className="wk-rp-chevron" />{label}
      </button>
      <div id={body} hidden={!open} className="wk-rp-item-body">{mounted && children(() => setOpen(false))}</div>
    </div>
  );
}

/** The run's changes: the diff reads only on a click, in the viewer's own overlay (code needs more than 400 px). */
function ChangesItem({ runId, close }: { runId: string; close: () => void }): React.ReactElement {
  const [viewing, setViewing] = useState(false);
  return (
    <div data-testid="sheet-session-changes" className="wk-sheet-section">
      <p className="wk-sheet-line">What this run changed, against where it started.</p>
      <button type="button" data-testid="run-tab-changes-open" onClick={() => setViewing(true)} className="wk-run-tab-button">Show the changes</button>
      {viewing && <FileViewer runId={runId} defaultTab="diff" base="merge-base" onClose={() => setViewing(false)} onUnsupported={() => { setViewing(false); close(); }} />}
    </div>
  );
}

/** The panel's one-line ribbon (below 1200 px, or folded). HostPanel draws the button around it, so this is text. */
export function RunRibbon({ runs }: { runs: SessionView[] }): React.ReactElement {
  const view = primaryRun(runs);
  if (view === undefined) return <span data-testid="run-ribbon-line" className="wk-run-tab-ribbon">No run in this session yet.</span>;
  return <RunRibbonLine view={view} />;
}

function RunRibbonLine({ view }: { view: SessionView }): React.ReactElement {
  const { chain } = useRunChain(view);
  // (crew#1042) Its status word follows the shared held set, as the rest of the run page does.
  const shown = useHeldMarkedView(view);
  const spend = spendWords(view);
  return (
    <span data-testid="run-ribbon-line" className="wk-run-tab-ribbon">
      {workflowLabel(view.session.workflow_id)} · {currentStep(view, chain)?.label ?? chatStatusWord([shown]).word} · {agentsWord(helperCount(assignedClis(view)))}{spend !== null && ` · ${spend}`}
    </span>
  );
}
