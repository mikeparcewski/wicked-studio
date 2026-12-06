import { intentOf } from '../../board/problemIntent.js';
import { useSilentStep } from '../../hooks/useSilentStep.js';
import { useStepRetry } from '../../hooks/useStepRetry.js';
import { retryBadge } from '../../board/stepRetry.js';
import { silentWords } from '../../board/silentStep.js';
import { useRunningFloor } from '../../hooks/useRunningFloor.js';
import { floorBadge, floorWords } from '../../board/floorRun.js';
import { scriptedWords } from '../../board/scriptedStep.js';
import { useScriptedStep } from '../../hooks/useScriptedStep.js';
import { beginChatOpen, chatOpened, useChatFlow, usePageSendFailure } from '../../store/chatFlow.js';
import { moveOf, useJobMoves } from '../../store/jobMoves.js';
import { useProjectsStore } from '../../store/projects.js';
import { Fragment, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ApiError, api } from '../../api/client.js';
import type { ChatPathView, SessionView as RunView } from '../../api/types.js';
import { needsByRun } from '../../board/deskModel.js';
import type { NeedRow } from '../../board/needsYou.js';
import { CLOSED_LINE, MESSAGE_JOB_LABEL, MESSAGE_STEP_LABEL, composerScopeNote, conversationOf, headlinePool, parseSessionId, runChatIdOf, sessionPath, runState, sessionTitle, type Conversation, type SessionState } from '../../board/sessionModel.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { proposalIsStub, useCapabilities } from '../../store/capabilities.js';
import { useConnectionStore } from '../../store/connection.js';
import { useSessionDrafts } from '../../store/sessionDrafts.js';
import { isChatScopeProblem, plainRunTitle } from '../../board/deskWords.js';
import type { ChatCitations } from '../../api/chat-wire.js';
import { useGateStore } from '../../store/gates.js';
import { useRunChain } from './ChainLine.js';
import { ProposalCard } from './ProposalCard.js';
import { ArtifactProposalCard } from '../chat/ArtifactProposalCard.js';
import { JobPassage } from './JobPassage.js';
import { chatHoldsOnlyJob, foldJobLineages, jobTicks, type JobLineage, type JobTick } from '../../board/jobStream.js';
import { useTeamPlanStore } from '../../store/teamPlan.js';
import { jobRunId } from '../../hooks/useJobStream.js';
import { useJobBinding } from '../../store/jobBinding.js';
import { foldChatProposals, reconcileProposals, type ProposalEntry } from '../../board/artifactProposal.js';
import { ArtifactAddressProvider, useArtifactMissing } from './ArtifactAddress.js';
import { chatPromotePrefill } from '../../board/chatPromote.js';
import { setRetryPrefill } from '../../store/retryPrefill.js';
import { ChatQuestions } from './ThreadQuestions.js';
import { SourceChips } from './SourceChips.js';
import { NeedsBanner } from './NeedsBanner.js';
import { statusWord } from '../../board/statusWords.js';
import { arrivals, atEnd, headerBadge, heldArrivals, jumpLabel, newEntries, QUESTION_KINDS, readDetailsOpen, needsForSession, writeDetailsOpen, type WaitingItem } from '../../board/runHeader.js';
import { needsSource } from '../../board/attention.js';
import { Composer, type ComposerSend, type ComposerSuggestion } from './Composer.js';
import { quoteLabel } from '../../board/aboutChips.js';
import { addAboutChip } from '../../store/composerChips.js';
import { claimSessionSheet, openSheet, stopRun, useSheets } from '../../store/sheets.js';
import { stepLabelOf } from '../../board/chainModel.js';
import { OverflowMenu } from '../ui/OverflowMenu.js';

/** The working step in the chain's own word (`walkthrough_review#2` → its step word: a repeat's `#n` is the unit
 *  key's, never the step's name). */
function workingStepWord(key: string): string {
  return stepLabelOf(key.replace(/#\d+$/, ''));
}
import type { DecisionView } from '../../api/decisions.js';
import { DECISION_READ_DELAYS, decisionChecks, turnKey, useDecisionsStore } from '../../store/decisions.js';
import { DecisionLine } from '../decisions/DecisionLine.js';
import { TurnConsidered } from '../decisions/ConsideredLine.js';
import { collapseArtifacts, paneOpen, useArtifactSizes } from '../../store/artifactSizes.js';
import { demoVideoProjectOf, RunArtifacts, useRunDocs } from './RunArtifacts.js';
import { olderSlotLine, proposalSlots, type ProposalSlot } from '../../board/proposalSlots.js';
import { DEMO_VIDEO_ID, openLaunchWizard } from '../../store/launchWizard.js';
import { OperatorMessage } from '../OperatorMessage.js';
import { Markdown } from '../Markdown.js';
import { CitationStrip, citationLabel, citationMarks } from '../citations.js';
import { askAnswerOrds, askCompletedAt, askLines, askPathOf, askProposal, askShapeFooter, askThinking, isAskTurnGate, type AskLine, type AskProposal } from '../../board/askThread.js';
import { useAskAnswers } from '../../hooks/useAskAnswers.js';
import { useAskThreadStore } from '../../store/askThread.js';
import { useTeamFold } from '../../hooks/useTeamFold.js';
import { AskLineView, AskTyping } from './AskThread.js';
import { LaunchAssuranceNote } from './LaunchAssuranceNote.js';
import { Skeleton, StateBanner, TechDetails } from '../ui/index.js';
import { readErrorKind } from '../../api/errors.js';
import { splitToolFailures } from '../../board/askThread.js';
import { useRoster } from '../../hooks/useRoster.js';
import { isHeldRun } from '../../board/heldRuns.js';
import { executingOrd } from '../../api/run-state.js';
import { phaseLabel } from '../gateVerdictModel.js';
import { CREW, isHelperSeat, responderKey, turnResponder, type Responder } from '../../board/responder.js';
import { isToolUnitGate } from '../../board/gateRowModel.js';
import { TurnWho } from './TurnWho.js';
import { PowerSwitchButton, RigorChipButton } from './PowerMode.js';
import { LiveActivity } from './LiveActivity.js';
import { usePower, usePowerLocal } from '../../hooks/usePower.js';
import { powerOf } from '../../api/power.js';
import { mergePower, pauseCause } from '../../board/powerMode.js';
import { TrackerSet } from '../trackers/TrackerSet.js';
import { useTrackerLinksSupported } from '../../api/trackers.js';
import { RunRibbon, RunTab } from './RunTab.js';
import { useRunHostValue } from './RunHost.js';
import { HostPanel, useNarrow } from '../editorHost/HostPanel.js';
import { RUN_TAB, useHostPanel } from '../../editors/hostApi.js';
import { panelPlaceOf, publishAskOf } from '../../board/runPanelModel.js';
import { useRunPanel } from '../../store/runPanel.js';
import { RunHostProvider } from '../editorHost/RunHostContext.js';
import { RunBlock } from './RunConversation.js';
import { useConsentDecline } from './RunRecord.js';
import { useInstallOutcome } from './outcomeReads.js';
import { DecisionDockFrame, type DockItem, type DockReply } from './DecisionDock.js';
import { takeRestoredNote, useUndoQueue } from '../../board/undoQueue.js';
import { switchWords, useReplyRoute } from '../../board/replyRoute.js';
import { useDraftRouter } from '../../hooks/useDraftRouter.js';
import { useElicitationStore } from '../../store/elicitations.js';
import { useSystemPoll, useSystemStore } from '../../store/systemSnapshot.js';
import { askingResponder, builderResponder, seatResponder } from '../../board/responder.js';
import { useRunEventStore } from '../../store/events.js';
import { headlineProgress } from '../../board/repeatProgress.js';
import { plainGateQuestion } from '../../board/deskWords.js';
import { needTone } from '../../board/needTone.js';
import { displayText } from '../../board/homePath.js';
import { isAskPathRun, isAskTurnRun } from '../../board/askTurn.js';
import { InlineUndo } from '../InlineUndo.js';

/** The project a chat's scope (`GET /chats/:id` `scope.projectId`) files it in, or null. */
function chatScopeProject(scope: unknown): string | null {
  const p = scope !== null && typeof scope === 'object' ? (scope as { projectId?: unknown }).projectId : undefined;
  return typeof p === 'string' && p !== '' && p !== 'default' ? p : null;
}

/** S16a-2c: the hash that lands a run's session on its sheet's Governance tab. */
export const GOVERNANCE_HASH = '#governance';

/**
 * A SESSION (`/s/:id`, DES-STUDIO-REBUILD-001 §5.4, slice S6a): the goal sentence, the thread (the
 * chat's turns and the runs launched from it, in time order), each run's chain line, and the
 * session's composer.
 *
 *  - The runs are `GET /runs` filtered by `chat_id` (C1). Without `capabilities.runChatId` the only
 *    sessions are single runs (`run:<id>`), so a chat id finds none and says so.
 *  - A chat the daemon reclaimed renders its runs under one honest line (§5.3), never an empty
 *    thread that looks like nothing happened.
 *  - R4: the draft and the thread's scroll survive switching sessions and coming back.
 *  - The header is the title and one state badge, with Stop (a destructive control) while work is live. What waits on
 *    the operator is a banner directly below it (operator 2026-10-18), and a thread scrolled up from its newest
 *    message offers a jump back to it.
 *  - The composer (S7) hands the message to the Ask dock (as the Desk's does), led by its
 *    about-chips; its `/` adds a step to the newest live run as a plan draft, and a selection in
 *    the thread becomes an "about: “…”" chip.
 *  - ASK-S1 (DES-ASK-TEAM-CHAT-001 §4.8): under `capabilities.askPath` an ask is a team PATH — the
 *    chat's run. The thread folds THREE sources into one list in time order: the transcript (and the
 *    live turns this client deposited or streamed before the transcript has them), the path's
 *    `wicked.team.*` rows as quiet lines (who answers and why; the reviewer; a finding on the
 *    answer; help asked and whether it came; a re-pick; a timeout; the end) and the other runs'
 *    blocks. Only the PA's reply is a bubble; the ask run's own block (chain line, proposal card)
 *    stays hidden while its plan has no creator step — the thread IS the chain — and appears once
 *    one is accepted, or when the run opened a gate the composer cannot answer (a hand-over, an
 *    escalation), or stopped. Without the capability the thread renders as before and says so.
 */

interface ChatDetail {
  scope?: unknown;
  /** (api-types 0.92.0) The chat's ask path once its first message launched it. */
  path?: ChatPathView;
  messages?: Array<{
    at?: number; kind: string; text?: string; cliKey?: string; ok?: boolean; turnId?: string;
    /** A `citations` record (crew#561, api-types 0.68.0): the verdicts of the earlier reply with the same turn + seat;
     *  a `decisions` record (DC-S4b, api-types 0.84.0): what crew recorded from the turn's operator message. */
    verified?: number; unverifiable?: number; corrected?: number; unchecked?: number; items?: ChatCitations['items'] | DecisionView[];
  }>;
}

type ThreadEntry =
  | { kind: 'turn'; key: string; at: number; who: 'you' | string; text: string; ok: boolean; citations?: ChatCitations; turnId: string | null; pending?: boolean; kickoff?: boolean;
    /** The time its speaker line shows when `at` is only an ordering key (a restored answer placed by step order, the
     *  kickoff placed before the run): the recorded time, or null for none. Absent: `at` is the recorded time. */
    clock?: number | null }
  | { kind: 'run'; key: string; at: number; view: RunView }
  | { kind: 'line'; key: string; at: number; line: AskLine }
  | { kind: 'typing'; key: string; at: number; who: string; ord: number }
  /** A run's step is executing: the helper on it is working now (studio: the thread shows it). */
  | { kind: 'working'; key: string; at: number; who: string; runId: string; ord: number; step: string }
  | { kind: 'proposal'; key: string; at: number; view: RunView; ask: AskProposal }
  /** DES-CHAT-ARTIFACTS-001 §4.2 (A2): a seat's proposal to make an artifact, as crew resolved it. */
  | { kind: 'artifact'; key: string; at: number; entry: ProposalEntry }
  /** DES-CATALOG-002 rev 7 §2.8.1: a job, as wicked's passage (its proposals, then the run it launched). */
  | { kind: 'job'; key: string; at: number; lineage: JobLineage; settled: boolean }
  /** rev 6 §2.7.1: one dim line for a state the job reached or the person's act, from its record. */
  | { kind: 'tick'; key: string; at: number; text: string; notNowPid?: string };


/** How long a just-decided proposal keeps the run's block away while the daemon's status catches up. */
const JUST_DECIDED_MS = 15_000;
/** How long an open proposal with NO cached gate keeps the block away (the reconcile reads the gate back). */
const OPEN_GRACE_MS = 60_000;


/** studio#663: a kickoff longer than this shows its first lines with Show all (DES-CHAT-NATIVE-RUN: a chat bubble
 *  holds the rest of a goal in full — `.wk-session-turn--kickoff` clamps at 8 lines, about this many characters). */
const KICKOFF_LONG = 600;

/** A session's state over some of its runs: any waiting, else any working, else the newest's. */
function sessionStateOf(runs: readonly RunView[]): SessionState {
  return runs.some((v) => runState(v) === 'waiting') ? 'waiting'
    : runs.some((v) => runState(v) === 'working') ? 'working'
      : runs.length > 0 ? runState(runs[runs.length - 1]!) : 'quiet';
}

function launchedMs(v: RunView): number {
  const c = (v.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : 0;
}

/** studio#834: how long after the operator's own input (a wheel, a touch, a key) a scroll is still theirs. */
const OPERATOR_SCROLL_MS = 1000;
/** How long a jump's smooth scroll is the thread's own (its scroll events are not the operator's). */
const GLIDE_MS = 700;
/** DES-CHAT-NATIVE-RUN: the message inside a run's conversation that asks the operator something. */
const ASKING_SELECTOR = '[data-testid="chat-plan"][data-open="true"], [data-testid="chat-gate"], [data-testid="chat-final"][data-kind="deliver"], [data-testid="decision-marker"], [data-testid="job-passage-gate"], [data-testid="job-passage-replies"]';

export function SessionPage({ sessionId, runs, runsLoaded, runsError = null, onRetryRuns, needRows, navigate, onAsk, artifactKey = null, artifactSize = 'pane', artifactVersion = null }: {
  /** The runs read's failure (App's `useRuns`): said with Retry, never an endless skeleton. */
  runsError?: string | null;
  onRetryRuns?: () => void;
  sessionId: string;
  /** S16a-4a: the artifact the address grows (`/s/:id/a/:key`) and its size (`?size=`). */
  artifactKey?: string | null;
  artifactSize?: 'pane' | 'full';
  /** S16a-4b: `?v=N` — the version picked to look at. */
  artifactVersion?: number | null;
  runs: RunView[];
  runsLoaded: boolean;
  needRows: NeedRow[];
  navigate: Navigate;
  onAsk: (text: string, opts: ComposerSend) => void;
}): React.ReactElement {
  const ref = useMemo(() => parseSessionId(sessionId), [sessionId]);
  const runChatId = useCapabilities((s) => s.runChatId);
  // studio#675: a run: address the live index lacks (crew#265 leaves archived runs out of GET /runs) is
  // read through GET /runs/:id. The read belongs to its address; while the index holds the run there is
  // no read, so a run that later leaves the index (archived) is read afresh.
  const runInIndex = ref.kind === 'run' && runs.some((v) => v.session.id === ref.runId);
  const [detail, setDetail] = useState<{ id: string; run: RunView | null; error: string | null } | null>(null);
  const [detailTry, setDetailTry] = useState(0);
  const detailOwn = detail !== null && ref.kind === 'run' && detail.id === ref.runId ? detail : null;
  const detailRun = detailOwn?.run ?? null;
  const detailError = detailOwn?.error ?? null;
  // With C1, a run launched from a chat belongs to that chat's session: a `run:<id>` address for
  // it (followed while `/health` was still loading) is replaced by the chat's (Copilot).
  useEffect(() => {
    if (ref.kind !== 'run' || !runChatId) return;
    // studio#888: an archived run (left out of GET /runs, crew#265) is found through its detail read.
    const v = runs.find((r) => r.session.id === ref.runId) ?? detailRun ?? undefined;
    const chat = v === undefined ? null : runChatIdOf(v);
    // The address's search and hash ride along (a Watchtower `?jump=`, a `#gate`), so the moment the
    // operator was sent to survives the move onto the chat's thread.
    if (chat === null) return;
    // A jump names a moment of THIS run: on the chat's thread (many runs) it is pinned to the run.
    const q = new URLSearchParams(window.location.search);
    if (q.has('jump')) q.set('jumpRun', ref.runId);
    const search = q.toString();
    // S16a-4a: a grown artifact's segment rides along too (`/a/<key>`).
    const grownAt = artifactKey !== null ? `/a/${encodeURIComponent(artifactKey)}` : '';
    navigate(`${sessionPath(chat)}${grownAt}${search !== '' ? `?${search}` : ''}${window.location.hash}`, { replace: true });
  }, [ref, runChatId, runs, detailRun, navigate, artifactKey]);

  const mine = useMemo(() => {
    const fromIndex = ref.kind === 'run'
      ? runs.filter((v) => v.session.id === ref.runId)
      : runChatId ? runs.filter((v) => runChatIdOf(v) === ref.chatId) : [];
    // Only this address's own detail read: a late answer for the previous address never shows here.
    const base = fromIndex.length === 0 && detailRun !== null ? [detailRun]
      : fromIndex;
    return [...base].sort((a, b) => launchedMs(a) - launchedMs(b));
  }, [ref, runs, runChatId, detailRun]);

  // The chat's transcript (and whether the daemon still holds it). Crew answers an unknown or
  // reclaimed chat with 200 `scope: null, messages: []`, so only that answer means "closed"; a
  // failed read says it failed (with a retry) and claims nothing about the conversation.
  // `at`: the read's try, so a page waiting for the read after its chat opened knows which answer is new.
  const [chat, setChat] = useState<
    { id: string; at: number; detail: ChatDetail } | { id: string; at: number; error: string } | null
  >(null);
  const [chatTry, setChatTry] = useState(0);
  useEffect(() => {
    if (ref.kind !== 'chat') return;
    let cancelled = false;
    api.getChat(ref.chatId)
      .then((d) => { if (!cancelled) setChat({ id: ref.chatId, at: chatTry, detail: d as unknown as ChatDetail }); })
      .catch((e: unknown) => {
        if (!cancelled) setChat({ id: ref.chatId, at: chatTry, error: e instanceof Error ? e.message : String(e) });
      });
    return () => { cancelled = true; };
  }, [ref, chatTry]);
  const mineChat = ref.kind === 'chat' && chat?.id === ref.chatId ? chat : null;
  const chatDetail = mineChat !== null && 'detail' in mineChat ? mineChat.detail : null;
  const chatError = mineChat !== null && 'error' in mineChat ? mineChat.error : null;
  const chatLoaded = ref.kind !== 'chat' || mineChat !== null;
  // The chat flow (2026-10-16): a chat `openChatFlow` started and nothing has been sent yet — its page is
  // "New chat" with its composer; the first Send opens it on the daemon under this id.
  const fresh = useChatFlow((s) => (ref.kind === 'chat' ? s.fresh[ref.chatId] ?? null : null));
  const freshProjectName = useProjectsStore((s) => (fresh?.projectId == null ? null : s.projects.find((p) => p.id === fresh.projectId)?.name ?? null));
  // The project a live chat is filed in, as crew recorded its scope (`ChatScope.projectId`).
  const chatScope = chatDetail?.scope;
  const chatProjectId = typeof chatScope === 'object' && chatScope !== null && typeof (chatScope as { projectId?: unknown }).projectId === 'string' && (chatScope as { projectId: string }).projectId !== 'default'
    ? (chatScope as { projectId: string }).projectId : null;
  const chatProjectName = useProjectsStore((s) => (chatProjectId === null ? null : s.projects.find((p) => p.id === chatProjectId)?.name ?? null));
  const trackerLinks = useTrackerLinksSupported();
  const freshOpening = useChatFlow((s) => (ref.kind === 'chat' && s.opening[ref.chatId] === true));
  // crew-0183: a send from this page runs headless (no floating window to say why it failed), so the reason shows here.
  const sendFailure = usePageSendFailure((s) => (ref.kind === 'chat' ? s.failed[ref.chatId] ?? null : null));
  // Opened on the daemon: read the chat again, and until THAT read answers the page stays the new chat
  // (codex r1: the read from before the open said "closed", which is not what the page now is).
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  // studio#663: a kickoff line longer than its one line opens in full on a click / Enter (the run's
  // goal and instructions are one step away, not only on hover).
  const [kickoffOpen, setKickoffOpen] = useState<string | null>(null);
  const wasFresh = useRef(fresh !== null);
  const chatTryRef = useRef(chatTry);
  chatTryRef.current = chatTry;
  useEffect(() => {
    if (wasFresh.current && fresh === null) {
      const next = chatTryRef.current + 1;
      setOpenedAt(next);
      setChatTry(next);
    }
    wasFresh.current = fresh !== null;
  }, [fresh]);
  useEffect(() => { setOpenedAt(null); }, [sessionId]);
  const awaitingOpenRead = openedAt !== null && (mineChat === null || mineChat.at < openedAt);
  // codex r1: a fresh mark another tab (or a lost answer) left behind never outranks the daemon — a read
  // that finds the chat held retires it, and the page is that conversation.
  const readLive = ref.kind === 'chat' && chatDetail !== null && conversationOf(ref, chatDetail) === 'live';
  useEffect(() => { if (fresh !== null && readLive && ref.kind === 'chat') chatOpened(ref.chatId); }, [fresh, readLive, ref]);
  const conversation: Conversation | 'pending' | 'unreadable' | 'fresh' = ref.kind === 'run' ? 'none'
    : (fresh !== null && !readLive) || awaitingOpenRead ? 'fresh'
    : chatError !== null ? 'unreadable'
      : chatDetail === null ? 'pending' : conversationOf(ref, chatDetail);
  const messages = useMemo(() => chatDetail?.messages ?? [], [chatDetail]);
  // DES-CHAT-ARTIFACTS-001 §4 (A2): the chat's proposal cards, from the transcript's proposal records. A CLOSED chat's
  // live transcript is gone, but its kept history holds them (an open proposal stays answerable after it ends).
  const proposalsOn = useCapabilities((s) => s.chatProposals);
  const proposalsStub = useCapabilities((s) => s.chatArtifactsStub);
  const proposalsStubOps = useCapabilities((s) => s.chatArtifactsStubOps);
  const historyOn = useCapabilities((s) => s.chatList);
  const [kept, setKept] = useState<{ id: string; records: readonly unknown[]; error: string | null } | null>(null);
  const keptChat = ref.kind === 'chat' && proposalsOn && historyOn && conversation === 'closed' ? ref.chatId : null;
  // A proposal record on an ended chat (another tab's answer) ticks the chat's re-read too.
  const keptSeq = useAskThreadStore((s) => (keptChat === null ? 0 : s.replySeq[keptChat] ?? 0));
  useEffect(() => {
    if (keptChat === null) return;
    let cancelled = false;
    api.getChatMessages(keptChat)
      .then((r) => { if (!cancelled) setKept({ id: keptChat, records: r.messages as readonly unknown[], error: null }); })
      // A failed read is said (with Retry) and keeps whatever this chat's cards last showed; a 404 is no kept history.
      .catch((e: unknown) => {
        if (cancelled) return;
        const gone = e instanceof ApiError && e.status === 404;
        setKept((k) => ({ id: keptChat, records: gone ? [] : k?.id === keptChat ? k.records : [], error: gone ? null : e instanceof Error ? e.message : String(e) }));
      });
    return () => { cancelled = true; };
  }, [keptChat, chatTry, keptSeq]);
  // While an ended chat's kept history is being read, the cards it last showed stay (never a blank flash that would
  // drop what a card just answered); a settled card never reopens on an older read (`reconcileProposals`).
  const lastEntries = useRef<{ chatId: string; entries: ProposalEntry[] } | null>(null);
  const waitingForKept = keptChat !== null && kept?.id !== keptChat;
  const keptError = keptChat !== null && kept?.id === keptChat ? kept.error : null;
  const proposalEntries = useMemo<ProposalEntry[]>(() => {
    if (!proposalsOn || ref.kind !== 'chat') return [];
    const source = keptChat !== null && kept?.id === keptChat ? kept.records : messages;
    const folded = foldChatProposals(source);
    // Only THIS chat's earlier cards stand in while its kept history loads (never another chat's).
    const held = lastEntries.current?.chatId === ref.chatId ? lastEntries.current.entries : [];
    // While a read is pending, or after one failed (the kept history, or the chat's own status), this chat's cards stay
    // as they were, beside the error and Retry: only a read that answered replaces them.
    // (A Retry clears the status read while it runs: that pending read holds them too.)
    const unread = waitingForKept || keptError !== null || chatError !== null || mineChat === null;
    return reconcileProposals(ref.chatId, unread && folded.length === 0 ? held : folded);
  }, [proposalsOn, ref, keptChat, kept, messages, waitingForKept, keptError, chatError, mineChat]);
  useEffect(() => { if (ref.kind === 'chat') lastEntries.current = { chatId: ref.chatId, entries: proposalEntries }; }, [ref, proposalEntries]);
  // DES-CATALOG-002 rev 7 (§2.8): under `capabilities.chatJobProposals` a chat's job proposals (and v2 creates) are
  // wicked's passage, one per lineage, folded from the same records. An older daemon has none: today's flow.
  const jobsOn = useCapabilities((s) => s.chatJobProposals);
  const lastJobs = useRef<{ chatId: string; lineages: JobLineage[] } | null>(null);
  const jobRecords = keptChat !== null && kept?.id === keptChat ? kept.records : messages;
  const jobLineages = useMemo<JobLineage[]>(() => {
    if (!jobsOn || ref.kind !== 'chat') return [];
    const folded = foldJobLineages(jobRecords);
    const unread = waitingForKept || keptError !== null || chatError !== null || mineChat === null;
    // While a read is pending or failed, this chat's passages stay as they were (never a blank flash).
    return unread && folded.length === 0 && lastJobs.current?.chatId === ref.chatId ? lastJobs.current.lineages : folded;
  }, [jobsOn, ref, jobRecords, waitingForKept, keptError, chatError, mineChat]);
  useEffect(() => { if (ref.kind === 'chat') lastJobs.current = { chatId: ref.chatId, lineages: jobLineages }; }, [ref, jobLineages]);
  // The runs the passages hold: their block, working line and dock item are the passage's (§2.8.1).
  const jobRunIds = useMemo(() => {
    // Only the run each job's CURRENT version launched: a run a reshape replaced keeps its own block as history.
    const out = new Set<string>();
    for (const l of jobLineages) {
      const id = jobRunId(l, mine);
      if (id !== null) out.add(id);
    }
    return out;
  }, [jobLineages, mine]);
  // The proposals a passage owns: never drawn again as a card.
  const jobPids = useMemo(() => new Set(jobLineages.flatMap((l) => l.versions.map((v) => v.pid))), [jobLineages]);
  // A4 (DES-CHAT-ARTIFACTS-001 §7, PLAN S1 G1): the run each drawn proposal card started, drawn under the card; its own
  // block then leaves out what it made, so each artifact shows once.
  const slots = useMemo(() => proposalSlots(
    proposalEntries.filter((p) => !(jobPids.has(p.pid) || (jobsOn && (p.proposal as { sentence?: unknown }).sentence !== undefined)))
      .map((p) => ({ pid: p.pid, result: p.result ?? null })),
    mine, launchedMs), [proposalEntries, jobPids, jobsOn, mine]);
  const slotRunIds = useMemo(() => new Set([...slots.values()].map((x) => x.run.session.id)), [slots]);
  // The ticks: the job's states and the person's acts, each from its record (the run's team record is the one the
  // passage folds), in time order among the messages.
  const teamByRun = useTeamPlanStore((s) => s.byRun);
  const rosterForTicks = useRoster();
  // Every run a lineage launched (a reshape's predecessor included): their team records are kept while this page shows them.
  const tickRuns = useMemo(() => [...new Set(jobLineages.flatMap((l) => [...l.decisions.map((d) => d.runId), jobRunId(l, mine)]).filter((x): x is string => x !== null))], [jobLineages, mine]);
  const ticks = useMemo<JobTick[]>(() => jobLineages.flatMap((l) => {
    const ids = [...new Set([...l.decisions.map((d) => d.runId), jobRunId(l, mine)].filter((x): x is string => x !== null))];
    const lead = l.head.proposal.seats?.lead ?? null;
    // Each run's lead is the one of the version that launched it (a reshape may name another).
    const leadOf = (runId: string): string | undefined => {
      const d = l.decisions.find((x) => x.runId === runId);
      const ver = d === undefined ? undefined : l.versions.find((x) => x.pid === d.pid);
      const key = ver?.proposal.seats?.lead ?? null;
      return key === null ? undefined : seatResponder(key, rosterForTicks).name;
    };
    return jobTicks(l, ids.map((runId) => ({ runId, rows: teamByRun[runId]?.rows ?? [], ...(leadOf(runId) !== undefined ? { lead: leadOf(runId)! } : {}) })), lead !== null ? seatResponder(lead, rosterForTicks).name : 'The lead');
  }), [jobLineages, mine, teamByRun, rosterForTicks]);
  // The change marks under the person's messages (rev 6 §2.7.1): "↳ Changed the job to v2: a move".
  const jobMarks = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const l of jobLineages) for (const m of l.marks) out.set(m.turnId, [...(out.get(m.turnId) ?? []), m.text]);
    return out;
  }, [jobLineages]);
  // `/ws` replays nothing: a proposal crew resolved (or another tab answered) while this tab was disconnected is read
  // back on reconnect.
  const wsStatus = useConnectionStore((st) => st.status);
  const wasConnected = useRef(wsStatus === 'connected');
  useEffect(() => {
    const now = wsStatus === 'connected';
    if (now && !wasConnected.current && ref.kind === 'chat') {
      if (proposalsOn) setChatTry((n) => n + 1);
      const decisions = useDecisionsStore.getState();
      if (decisions.mode === 'on') void decisions.syncChat(ref.chatId, { force: true });
    }
    wasConnected.current = now;
  }, [wsStatus, proposalsOn, ref]);
  // studio#606 (4): on a live chat's own session the text replies into that chat; anywhere else a
  // live run here is NOT what Send reaches (it starts a separate Ask), and the composer says so.
  const scopeNote = composerScopeNote(mine, ref.kind === 'chat' && conversation === 'live');

  // ── ASK-S1: the ask path behind this chat ──────────────────────────────────────────────────
  const askPathOn = useCapabilities((s) => s.askPath);
  const chatId = ref.kind === 'chat' ? ref.chatId : null;
  const liveTurns = useAskThreadStore((s) => (chatId === null ? undefined : s.turns[chatId]));
  // A chat whose transcript has not been read back yet (just opened from its fresh page) is titled by
  // the operator's first live words; a fresh chat with nothing said is "New chat".
  const firstLiveWords = messages.length === 0 && mine.length === 0 ? liveTurns?.find((t) => t.who === 'you' && t.text.trim() !== '')?.text ?? null : null;
  // Privacy (e2e-1105): a title cut from crew's intent never names a home folder.
  const title = displayText(firstLiveWords !== null ? plainRunTitle(firstLiveWords) : fresh !== null && messages.length === 0 && mine.length === 0 ? 'New chat' : sessionTitle(messages, mine));
  const replySeq = useAskThreadStore((s) => (chatId === null ? 0 : s.replySeq[chatId] ?? 0));
  const linkedRun = useAskThreadStore((s) => (chatId === null ? undefined : s.runByChat[chatId]));
  const askRunsKnown = useAskThreadStore((s) => s.runs);
  const creatorAcceptedKnown = useAskThreadStore((s) => s.creatorAccepted);
  const answerOrdsKnown = useAskThreadStore((s) => s.answerOrds);
  const chatClosedKnown = useAskThreadStore((s) => s.chatClosed);
  const askKnow = useMemo(() => ({ runs: askRunsKnown, creatorAccepted: creatorAcceptedKnown, answerOrds: answerOrdsKnown, chatClosed: chatClosedKnown }), [askRunsKnown, creatorAcceptedKnown, answerOrdsKnown, chatClosedKnown]);
  const turnGates = useAskThreadStore((s) => s.turnGates);
  // A finished reply re-reads the transcript: its `seat`, `citations` and `decisions` records and
  // the path's reviewer / helpers land there; the live turn then yields to the record.
  const seenReply = useRef(replySeq);
  useEffect(() => {
    if (replySeq === seenReply.current) return;
    seenReply.current = replySeq;
    setChatTry((n) => n + 1);
  }, [replySeq]);
  // Under the capability only: an older daemon's chat is a plain transcript, whatever it carries (F13; r3).
  const askRunId = askPathOn ? chatDetail?.path?.runId ?? linkedRun ?? null : null;
  useEffect(() => {
    if (askPathOn && chatId !== null && chatDetail?.path?.runId !== undefined) useAskThreadStore.getState().linkRun(chatId, chatDetail.path.runId);
  }, [askPathOn, chatId, chatDetail?.path?.runId]);
  // studio#631: the session knows its own runs. On a first turn the chat's record has no `path` yet
  // (crew learns it from `path.started`, after the first read) and nothing re-reads the chat until a
  // reply lands — a PA that never answers left the thread with no ask lines at all, its takeover
  // included. The same rule the runs poller applies (`learnRuns`) links the chat's ask run from here.
  useEffect(() => {
    if (askPathOn && chatId !== null && mine.length > 0) useAskThreadStore.getState().learnRuns(mine);
  }, [askPathOn, chatId, mine]);
  const askView = askRunId === null ? null : mine.find((v) => v.session.id === askRunId) ?? null;
  const { fold: askFold, error: askTeamError, retry: askTeamRetry } = useTeamFold(askRunId, askView === null ? '' : `${askView.session.status}:${askView.session.unit_ix}`);
  const askRows = useMemo(() => askFold?.rows ?? [], [askFold]);
  const askPath = useMemo(() => askPathOf(askRows), [askRows]);
  // The hydrate's knowledge reaches the gate filter too (a late join learns the creator step here) —
  // positive knowledge only: an empty fold on a remount never resets it (codex r2 #1).
  useEffect(() => {
    if (askRunId !== null && askPath.creatorAccepted) useAskThreadStore.getState().markCreatorAccepted(askRunId);
  }, [askRunId, askPath.creatorAccepted]);
  // The fold's `step.claimed{answer-N}` rows name the answer units — the ords a turn gate may sit at —
  // for a late join whose plan mixes research or build steps between the answers (codex r4 #2).
  useEffect(() => {
    if (askRunId === null) return;
    const ords = askAnswerOrds(askRows);
    if (ords.length === 0) return;
    useAskThreadStore.getState().learnAnswerOrds(askRunId, ords);
    useGateStore.getState().reclassifyAskGates();
  }, [askRunId, askRows]);
  // Run clarity: a CLOSED conversation's composer starts a separate ask — it can no longer answer the
  // path's turn gate. The run is marked (a fact, like creatorAccepted) so its turn gate is a gate like
  // any other: kept in the gate store, drawn on the run's block and answered there — never a "Waiting on
  // you" header with nothing on the page to answer. The gate itself comes from the runs list's own gate
  // read (asked for here, once): no cached question is replayed, so nothing spent is ever drawn (codex r5).
  useEffect(() => {
    if (!askPathOn || askRunId === null || conversation !== 'closed') return;
    const ask = useAskThreadStore.getState();
    if (ask.chatClosed[askRunId] === true) return;
    ask.markChatClosed(askRunId);
    if (askView?.session.status === 'awaiting_human') onRetryRuns?.();
  }, [askPathOn, askRunId, askView?.session.status, conversation, onRetryRuns]);
  // What the thread and the fold know between them: the stored fact survives an empty fold (r3 #3).
  const creatorAccepted = askPath.creatorAccepted || (askRunId !== null && creatorAcceptedKnown[askRunId] === true);
  const lines = useMemo(() => {
    const out = askLines(askRows);
    // §8 F7: the path ran un-teamed (no team transport) — said in the thread, since the chain line that
    // carries the banner is hidden here; a failed team read is said with a retry (codex on ASK-S1 #7).
    const snap = askFold?.snapshot ?? null;
    if (snap !== null && snap.teamed && snap.transport === 'none') {
      out.unshift({ key: 'transport', at: 0, kind: 'transport', text: `Un-teamed: the team transport was unavailable${snap.reason !== null ? ` — ${snap.reason}` : ''}. The answer still comes; no reviewer or helpers this time.`, detail: [], tone: 'problem', ord: null });
    }
    if (askTeamError !== null) {
      out.unshift({ key: 'team-error', at: 0, kind: 'transport', text: 'Couldn\u2019t read the team\u2019s rows; the conversation shows without them.', detail: [askTeamError], tone: 'problem', ord: null, action: 'retry' });
    }
    return out;
  }, [askRows, askFold, askTeamError]);
  const thinking = useMemo(() => askThinking(askRows), [askRows]);
  // studio#816: a closed chat's answers, read back from its runs (the transcript holds none).
  const askAnswers = useAskAnswers(mine, askPathOn && conversation === 'closed');
  // S2 (§4.7): the PA's pending proposal to build — its card sits in the thread, not in a run block.
  const proposal = useMemo(() => askProposal(askRows), [askRows]);
  const askGate = useGateStore((s) => (askRunId === null ? undefined : s.gates[askRunId]));
  // Rule 3: the ask run's block stays hidden while the thread is its chain. It comes back when a
  // creator step is accepted, when the run stopped, or when a gate the composer cannot answer is open
  // (a hand-over, an escalation). An UNKNOWN gate on a waiting run is shown, not hidden: only a turn
  // gate the gate store positively recorded keeps the block away (codex #2). The plan approval of a
  // pending BUILD proposal is the proposal card's (S2, §4.7) — drawn in the thread, so the block stays
  // hidden while that gate is open.
  // The cached gate, when it is THIS card's plan gate: a deliver, escalation or any other gate on the
  // run takes precedence — the block (and its controls) shows (codex on ASK-S2 #2).
  // …and THIS proposal's plan gate, not another revision's: when the prompt names a rev it must be the
  // proposal's (a stale card never answers a newer question with its own words — codex on ASK-S2 r3 #1).
  const promptRev = askGate === undefined ? null : (/^\s*Approve plan rev (\d+)\b/i.exec(askGate.prompt)?.[1] ?? null);
  const askGateIsPlan = askGate !== undefined && (askGate.gateKind === 'plan_approval' || promptRev !== null)
    && (promptRev === null || proposal === null || proposal.planRev === null || Number(promptRev) === proposal.planRev);
  // With no cached gate at all, the rows' open proposal keeps the block away only for a while: a gate
  // the daemon still holds is read back by the runs reconcile; past the grace the run's own block shows.
  const openAgo = proposal === null ? null : Date.now() - proposal.at;
  const proposalOpen = proposal !== null && proposal.gateOpen && (askGate !== undefined ? askGateIsPlan : openAgo !== null && openAgo < OPEN_GRACE_MS);
  // The proposal's gate was just answered (its `gate.decided` row is in) and the daemon's run status has
  // not caught up: for a few seconds the card says what was answered and the block waits for the run to
  // move. Bounded: past that an unknown waiting gate is shown, not hidden (the runs reconcile reads it).
  const [, tickDecided] = useReducer((n: number) => n + 1, 0);
  const decidedAgo = proposal?.decidedAt === null || proposal?.decidedAt === undefined ? null : Date.now() - proposal.decidedAt;
  const proposalJustDecided = proposal !== null && !proposal.gateOpen && proposal.decision !== null && askGate === undefined
    && askView?.session.status === 'awaiting_human' && decidedAgo !== null && decidedAgo < JUST_DECIDED_MS;
  useEffect(() => {
    const waits: number[] = [];
    if (proposalJustDecided && decidedAgo !== null) waits.push(JUST_DECIDED_MS - decidedAgo + 20);
    if (proposalOpen && askGate === undefined && openAgo !== null) waits.push(OPEN_GRACE_MS - openAgo + 20);
    if (waits.length === 0) return;
    const id = setTimeout(tickDecided, Math.max(0, Math.min(...waits)));
    return () => clearTimeout(id);
  }, [proposalJustDecided, decidedAgo, proposalOpen, askGate, openAgo]);
  const askBlockHidden = askRunId !== null && !creatorAccepted && askView?.session.status !== 'failed'
    && (proposalOpen || proposalJustDecided || (askGate !== undefined
      ? isAskTurnGate(askKnow, askRunId, askGate.gateKind, askGate.prompt, askGate.ord)
      : askView?.session.status !== 'awaiting_human' || askRunId in turnGates));

  // H3: who responded, per thread entry (the roster names the seats).
  const roster = useRoster();
  const whoOfEntry = (e: ThreadEntry): Responder => (e.kind === 'turn' || e.kind === 'typing' || e.kind === 'working' ? turnResponder(e.who, roster)
    : e.kind === 'proposal' ? turnResponder(e.ask.by, roster) : e.kind === 'artifact' ? turnResponder(e.entry.proposal.seat, roster) : CREW);
  // (rev 7) A passage carries wicked's own mark in its margin: no speaker line above it.
  // The closed line above the entries is crew's: the first crew entry under it needs no second label.
  const leadWho: Responder | null = conversation === 'closed' && mine.length > 0 ? CREW : null;
  const badges = useMemo(() => needsByRun(needRows), [needRows]);
  const state: SessionState = sessionStateOf(mine);
  // studio#1442: the header, its badge and Details are about the job; an ask turn asked on its page is answered beside
  // it in the thread (`headlinePool`). The session's `data-state` stays the engine's, over every run.
  const head = headlinePool(mine);
  const headState: SessionState = sessionStateOf(head);
  // An answered ask parked at its turn (`ask_turn`) waits on no one: when it is all that waits here, the header's word
  // is its own ("Answered"), never "Waiting" (e2e-1105: "Waiting" beside a red Stop run). The session's state stays the
  // engine's (`data-state`, the rail's ring and the ask journeys read it).
  const answeredOnly = headState === 'waiting' && head.every((v) => runState(v) !== 'waiting' || (v.session.status === 'awaiting_human' && isAskTurnRun(v.session)));
  // (J4 0.16.6) A step silent past crew's quiet mark is not "Working": the header says how long it has said nothing.
  const silent = useSilentStep(head.length > 0 ? head[head.length - 1] : undefined);
  const silentRunId = silent !== null ? head[head.length - 1]!.session.id : null;
  // studio#1489: the newest run's step failed and is being tried again: the header says so (closed words).
  const retryRead = useStepRetry(head.length > 0 ? head[head.length - 1] : undefined);
  // The engine's checks floor is running: the seat is idle on purpose; the page says what runs (retime 0.16.11).
  const floor = useRunningFloor(head.length > 0 ? head[head.length - 1] : undefined);
  const floorRunId = floor !== null ? head[head.length - 1]!.session.id : null;
  // studio#1499: a scripted (Tool) step is working, not silent: the header says "Domain run is working · 31 min".
  const scripted = useScriptedStep(head.length > 0 ? head[head.length - 1] : undefined);
  const scriptedRunId = scripted !== null ? head[head.length - 1]!.session.id : null;
  // A running checks floor is the engine's work now: it keeps its own words over a retry (codex r1).
  const retry = floor === null ? retryRead : null;
  // Power mode (DES-POWER-MODE §2): the switch beside a run's name and its rigor chip — on a session of one run.
  const powerRun = head.length === 1 ? head[0]! : null;
  const power = usePower(powerRun);
  // studio#1364: the newest run ended at a consent Decline (the install, after its pull request was delivered): the
  // badge says what that is, in a calm tone, never a red "Cancelled".
  const declined = useConsentDecline(head.length > 0 ? head[head.length - 1] : undefined);
  // studio#1382: the newest run finished, but its MCP install registered nothing (a token to add) or failed: not a green
  // "Finished". The passage's own kept read of the install record; nothing else is read.
  const lastRun = head.length > 0 ? head[head.length - 1]! : null;
  // An archived run keeps its Archived badge (statusWord's archived-first precedence, codex r2).
  const installed = useInstallOutcome(lastRun !== null && lastRun.session.status === 'completed' && statusWord(lastRun).word !== 'Archived' ? lastRun : null).standing;
  const settledHere = headState !== 'waiting' && headState !== 'working';
  // studio#1500: a head run's gate is open while its view still says executing: the header says Waiting (the gate store's
  // word, as the Now sentence says it), never Working.
  const headGated = useGateStore((s) => head.some((v) => s.gates[v.session.id] !== undefined));
  const badge = declined !== null && settledHere ? { word: declined.install ? 'Not installed' : 'Declined', tone: 'quiet' as const }
    : installed === 'not-registered' && settledHere ? { word: 'Not registered', tone: 'gate' as const }
    : installed === 'failed' && settledHere ? { word: 'Install failed', tone: 'danger' as const }
    // While the install's record is read, Finished claims no success colour (codex r1).
    : installed === 'loading' && settledHere ? { word: 'Finished', tone: 'quiet' as const }
    : head.length > 0 ? (headState === 'working' && (headGated || (powerRun !== null && power?.pause != null)) ? { word: 'Waiting', tone: 'gate' as const } : headState === 'working' && retry !== null ? { word: retryBadge(retry, silent?.minutes ?? null), tone: 'gate' as const } : headState === 'working' && silent !== null ? { word: silentWords(silent), tone: 'gate' as const } : headState === 'working' && floor !== null ? { word: floorBadge(floor), tone: 'run' as const } : headState === 'working' && scripted !== null ? { word: scriptedWords(scripted), tone: 'run' as const } : headerBadge(head, answeredOnly ? 'done' : headState)) : null;
  // The banner takes this session's slice of the same source as the brand badge.
  const gates = useGateStore((s) => s.gates);
  useSystemPoll();
  const signals = useSystemStore();
  const waiting = useMemo(() => {
    const now = Date.now();
    return needsForSession(needsSource(signals, wsStatus, needRows, now), needRows, mine, gates, now);
  }, [signals, wsStatus, needRows, mine, gates]);
  useEffect(() => {
    if (ref.kind !== 'run' || !runsLoaded || runInIndex) { setDetail(null); return; }
    const id = ref.runId;
    let cancelled = false;
    api.getRun(id)
      .then(({ run }) => { if (!cancelled) setDetail({ id, run, error: null }); })
      .catch((e: unknown) => {
        if (cancelled) return;
        // A 404: the daemon does not serve this id, and the pending line says so. Any other failure is a
        // failed read, said with a retry.
        const gone = e instanceof ApiError && e.status === 404;
        setDetail({ id, run: null, error: gone ? null : e instanceof Error ? e.message : String(e) });
      });
    return () => { cancelled = true; };
  }, [ref, runsLoaded, runInIndex, detailTry]);

  // Power mode: a run paused at a checkpoint ("this grew") waits on you, though it stays executing and no engine gate
  // opens for it — the dock holds its decision, the header says Waiting, and no "working" line runs under it.
  const powerCap = useCapabilities((s) => s.powerMode);
  const eventsByRun = useRunEventStore((s) => s.byRun);
  const powerLocal = usePowerLocal((s) => s.byRun);
  // domain-graph-3: a job that keeps going (page after page) says where it got to in its headline — the step's own
  // line, "Mapping wicked-crew · 3% → 12% → 19% · target 80% · page 4 · about 2 h left" — not only in its details.
  // Only a run still going says it, the newest first (a finished one's badge says it ended).
  const progressLine = useMemo(() => headlineProgress(mine, eventsByRun), [mine, eventsByRun]);
  const pauses = useMemo(() => {
    const out = new Map<string, { at: number; who: string | null; question: string }>();
    if (!powerCap) return out;
    for (const v of mine) {
      if (['completed', 'cancelled', 'failed'].includes(v.session.status)) continue;
      const p = mergePower(powerOf(v.session), eventsByRun[v.session.id]);
      if (p?.pause != null) out.set(v.session.id, { at: p.pause.at, who: p.orchestrator.cli !== null ? seatResponder(p.orchestrator.cli, roster).name : null, question: pauseCause(p).question });
    }
    return out;
  }, [powerCap, mine, eventsByRun, roster]);
  const entries = useMemo<ThreadEntry[]>(() => {
    const out: ThreadEntry[] = [];
    const seatAt = new Map<string, number>(); // `${turnId}:${cliKey}` → the reply's index in `out`
    messages.forEach((m, i) => {
      if (m.kind === 'citations') {
        // S6b: the verdicts land after their reply (append-only); fold them onto it. A record with
        // no reply to fold onto is dropped, never rendered alone.
        const at = seatAt.get(`${m.turnId ?? ''}:${m.cliKey ?? ''}`);
        const e = at === undefined ? undefined : out[at];
        if (e !== undefined && e.kind === 'turn') {
          e.citations = {
            verified: m.verified ?? 0, unverifiable: m.unverifiable ?? 0, corrected: m.corrected ?? 0,
            unchecked: m.unchecked ?? 0, items: (m.items ?? []) as ChatCitations['items'],
          };
        }
        return;
      }
      // DC-S6: a `decisions` record is folded onto its turn through the decisions store (below), so
      // the line under the operator's message is the same whether it came from a reload or live.
      if (m.kind === 'decisions') return;
      if ((m.kind !== 'user' && m.kind !== 'seat') || typeof m.text !== 'string') return;
      if (m.kind === 'seat') seatAt.set(`${m.turnId ?? ''}:${m.cliKey ?? ''}`, out.length);
      out.push({
        kind: 'turn', key: `m${i}`, at: typeof m.at === 'number' ? m.at : 0,
        who: m.kind === 'user' ? 'you' : (m.cliKey ?? 'helper'), text: m.text, ok: m.ok !== false,
        turnId: typeof m.turnId === 'string' ? m.turnId : null,
      });
    });
    // ASK-S1: the turns this client knows before the transcript does — the question just sent, the
    // reply streaming in. A turn the transcript now carries is the record's, once. Without the
    // capability the thread is the transcript alone (an older daemon's frames carry no turn ids to
    // reconcile by — §8 F13; codex on ASK-S1 #5).
    const have = new Set(out.filter((e): e is Extract<ThreadEntry, { kind: 'turn' }> => e.kind === 'turn' && e.turnId !== null).map((e) => `${e.turnId}:${e.who === 'you' ? 'you' : e.who}`));
    const liveOrd = new Map<string, number>(); // a live reply's entry key → its unit ord (from the relay's frame)
    for (const t of askPathOn ? liveTurns ?? [] : []) {
      if (have.has(`${t.turnId}:${t.who}`)) continue;
      const key = `live:${t.turnId}:${t.who}`;
      if (t.ord !== undefined) liveOrd.set(key, t.ord);
      out.push({ kind: 'turn', key, at: t.at, who: t.who, text: t.text, ok: t.ok, turnId: t.turnId, ...(t.pending ? { pending: true } : {}) });
    }
    // studio#816: a CLOSED chat's transcript is gone (crew drops it on close and at boot), but each
    // answer is still its run's answer step output — read back (`useAskAnswers`) and shown as the
    // reply it was, unless this client still holds that reply live.
    // Placed when its step completed (the team row); else right after the question this client
    // still holds for that step; else in step order after the run's launch (codex r1 on #818). Its
    // unit ord rides along, so a finding attaches under ITS reply, not by position.
    const liveReplied = new Set(liveOrd.values());
    const completedAt = askCompletedAt(askRows);
    for (const a of askAnswers) {
      if (liveReplied.has(a.ord)) continue;
      const run = mine.find((v) => v.session.id === a.runId);
      const asked = (liveTurns ?? []).find((t) => t.who === 'you' && t.runId === a.runId && t.stepId === a.key);
      const at = (a.runId === askRunId ? completedAt.get(a.ord) : undefined)
        ?? (asked !== undefined ? asked.at + 1 : undefined)
        ?? (run !== undefined ? launchedMs(run) + a.ord : a.ord);
      const key = `answer:${a.runId}:${a.ord}`;
      liveOrd.set(key, a.ord);
      // Only a completion row is a recorded time; a placement after the question or by step order is not.
      const recorded = a.runId === askRunId ? completedAt.get(a.ord) : undefined;
      out.push({ kind: 'turn', key, at, who: a.by ?? 'helper', text: a.text, ok: true, turnId: null, clock: recorded ?? null });
    }
    // A line marked `under` (a finding on the answer, a help exchange) goes right after the reply bubble
    // of ITS answer step — matched by unit, not by time (codex on ASK-S1 #4): a live reply carries the
    // relay's `ord`; the transcript's k-th PA reply is the k-th answer step's (`step.claimed` order).
    const answerOrds = askAnswerOrds(askRows);
    const replyAtByOrd = new Map<number, number>();
    const settled = out.filter((e): e is Extract<ThreadEntry, { kind: 'turn' }> => e.kind === 'turn' && e.who !== 'you' && e.pending !== true).sort((a, b) => a.at - b.at);
    let k = 0;
    for (const e of settled) {
      const ord = liveOrd.get(e.key) ?? answerOrds[k];
      k += 1;
      if (ord !== undefined && !replyAtByOrd.has(ord)) replyAtByOrd.set(ord, e.at);
    }
    lines.forEach((line, i) => {
      let at = line.at;
      if (line.under === true && line.ord !== null) {
        // Wherever the row landed in time (a slow final pass publishes a finding after later turns),
        // the line sits under ITS reply.
        const reply = replyAtByOrd.get(line.ord);
        if (reply !== undefined) at = reply + 0.5 + i * 1e-4;
      }
      out.push({ kind: 'line', key: line.key, at, line });
    });
    const streaming = (liveTurns ?? []).some((t) => t.who !== 'you' && t.pending);
    if (!streaming) {
      for (const th of thinking) {
        if ((liveTurns ?? []).some((t) => t.who !== 'you' && t.ord === th.ord)) continue;
        out.push({ kind: 'typing', key: `typing:${th.ord}`, at: th.at, who: th.by, ord: th.ord });
      }
    }
    // What started each run, as the operator's own bubble: a run launched from New job (or a step
    // added) has no chat, so no message of yours, and the thread opened on a status card. A chat's
    // transcript is where your words are — but a CLOSED chat (crew reclaimed it: no scope, no
    // messages) has none left, so its runs' own words stand in and the thread never opens on a card
    // alone. A live chat's empty transcript is left as it is.
    // "None of yours" is judged on the MERGED thread (codex chat-r1): a question just sent is a live
    // turn before the transcript records it, and must not gain a second bubble. An Ask run's problem
    // is crew's scope briefing, never your words (askTitle; crew#823), so it never stands in.
    const transcriptLacksYou = conversation === 'closed' && !out.some((e) => e.kind === 'turn' && e.who === 'you');
    for (const v of mine) {
      const problem = intentOf(v.session.problem ?? '').trim();
      if (problem !== '' && !isChatScopeProblem(problem) && (runChatIdOf(v) === null || transcriptLacksYou)) {
        out.push({ kind: 'turn', key: `kick:${v.session.id}`, at: launchedMs(v) - 1, who: 'you', text: problem, ok: true, turnId: null, kickoff: true, clock: launchedMs(v) > 0 ? launchedMs(v) : null });
      }
      // A run a job launched is drawn inside its passage (§2.8.1): no block of its own.
      if (jobRunIds.has(v.session.id)) continue;
      if (askBlockHidden && v.session.id === askRunId) {
        if (proposal !== null) out.push({ kind: 'proposal', key: `p:${proposal.proposalId}`, at: proposal.at, view: v, ask: proposal });
        continue;
      }
      out.push({ kind: 'run', key: `r:${v.session.id}`, at: launchedMs(v), view: v });
    }
    // A2: each proposal card sits where crew recorded it (after the reply that carried its block).
    for (const p of proposalEntries) {
      // A v2 proposal (it carries wicked's sentence) is the passage's, never a second card.
      if (jobPids.has(p.pid) || (jobsOn && (p.proposal as { sentence?: unknown }).sentence !== undefined)) continue;
      out.push({ kind: 'artifact', key: `ap:${p.pid}`, at: p.at, entry: p });
    }
    // A job's ticks read as its history: the passage sits after the newest of them (and after the newest message that
    // changed it), so its own story is above it and the conversation continues below.
    jobLineages.forEach((l, i) => {
      const own = ticks.filter((t) => t.key.startsWith(`${l.lineage}:`)).reduce((m, t) => Math.max(m, t.at), 0);
      out.push({ kind: 'job', key: `job:${l.lineage}`, at: Math.max(l.at, own + 1), lineage: l, settled: i < jobLineages.length - 1 });
    });
    for (const t of ticks) out.push({ kind: 'tick', key: `tick:${t.key}`, at: t.at, text: t.text, ...(t.notNowPid !== undefined ? { notNowPid: t.notNowPid } : {}) });
    // Something visible while a helper works: a step executing (and not held by Needs you) gets a
    // live line at the thread's foot, so nobody types again or clicks because nothing seems to move.
    // A chat's own "thinking" line already says it for the answering step.
    if (!out.some((e) => e.kind === 'typing')) {
      for (const v of mine) {
        if (isHeldRun(v.session) || pauses.has(v.session.id) || jobRunIds.has(v.session.id)) continue;
        const ord = executingOrd(v.session, v.units);
        if (ord === null) continue;
        const unit = v.units.find((u) => u.ord === ord);
        out.push({
          kind: 'working', key: `working:${v.session.id}`, at: Number.MAX_SAFE_INTEGER,
          who: unit?.assigned_cli ?? 'helper', runId: v.session.id, ord, step: phaseLabel(v.session.id, v.units, ord),
        });
      }
    }
    return out.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i).map((x) => x.e);
  }, [messages, conversation, mine, liveTurns, lines, thinking, askBlockHidden, askRunId, askRows, askPathOn, proposal, askAnswers, pauses, proposalEntries, jobPids, jobsOn, jobLineages, jobRunIds, ticks]);

  // DC-S8: the considered line sits under the LAST reply of each turn (one Consideration per turn,
  // whatever the number of seats); it is re-read when the turn gains a reply.
  const replies = useMemo(() => {
    const last = new Map<string, string>();
    const count = new Map<string, number>();
    for (const e of entries) {
      if (e.kind !== 'turn' || e.who === 'you' || e.turnId === null) continue;
      last.set(e.turnId, e.key);
      count.set(e.turnId, (count.get(e.turnId) ?? 0) + 1);
    }
    return { last, count };
  }, [entries]);

  // DC-S6: the transcript's `decisions` records (one per operator turn crew read) feed the store,
  // so a reload restores every decision line; live `chatDecisions` frames land in the same place.
  useEffect(() => {
    if (ref.kind !== 'chat') return;
    let any = false;
    for (const m of messages) {
      if (m.kind === 'decisions' && typeof m.turnId === 'string' && Array.isArray(m.items)) {
        useDecisionsStore.getState().ingestTurn(ref.chatId, m.turnId, m.items as DecisionView[]);
        any = true;
      }
    }
    // The records hold the state at recording time; the ledger's current views win (remembered,
    // undone, dismissed since) — one read per chat.
    if (any) void useDecisionsStore.getState().syncChat(ref.chatId);
  }, [ref, messages]);

  const decisionsMode = useDecisionsStore((s) => s.mode);
  const decisionsByTurn = useDecisionsStore((s) => s.byTurn);
  // Turns this mount saw happen: unanswered, answering, or a reply that came in as a live frame. Only those settle
  // here, so only those wait for the recorder. A replayed past turn settled before the page read it; its record came
  // with the transcript (and the one read above).
  const liveDecisionTurns = useRef(new Set<string>());
  useEffect(() => { liveDecisionTurns.current.clear(); }, [chatId]);
  useEffect(() => {
    if (chatId === null || decisionsMode !== 'on') return;
    const operators = new Set<string>();
    const pending = new Set<string>();
    const replied = new Set<string>();
    for (const e of entries) {
      if (e.kind !== 'turn' || e.turnId === null) continue;
      if (e.key.startsWith('live:')) liveDecisionTurns.current.add(turnKey(chatId, e.turnId));
      if (e.who === 'you') operators.add(e.turnId);
      else {
        replied.add(e.turnId);
        if (e.pending === true) pending.add(e.turnId);
      }
    }
    for (const turnId of operators) {
      if (pending.has(turnId) || !replied.has(turnId)) liveDecisionTurns.current.add(turnKey(chatId, turnId));
    }
    const settled = new Set<string>();
    for (const e of entries) {
      if (e.kind !== 'turn' || e.who === 'you' || e.pending === true || e.turnId === null || !operators.has(e.turnId) || pending.has(e.turnId)) continue;
      const key = turnKey(chatId, e.turnId);
      if (liveDecisionTurns.current.has(key)) settled.add(key);
    }
    for (const [key, check] of decisionChecks) {
      if (key.startsWith(turnKey(chatId, '')) && !settled.has(key)) check.at = null;
    }
    // The recorder runs after the replies. Keep both deadlines through transcript re-reads and remounts; turns that
    // settled together share one read per deadline.
    const now = Date.now();
    const due = new Map<number, [key: string, stage: number][]>();
    for (const key of settled) {
      if ((decisionsByTurn[key]?.length ?? 0) > 0) continue;
      const check = decisionChecks.get(key) ?? { at: null, reads: 0 };
      const at = check.at ?? now;
      check.at = at;
      decisionChecks.set(key, check);
      for (const [i, delay] of DECISION_READ_DELAYS.entries()) {
        if (i < check.reads) continue;
        // A deadline already past (a remount after it) is due now, with the others past it.
        const when = Math.max(at + delay, now);
        due.set(when, [...(due.get(when) ?? []), [key, i]]);
      }
    }
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const [when, owed] of due) {
      timers.push(setTimeout(() => {
        const store = useDecisionsStore.getState();
        const waiting = owed.some(([key]) => (store.byTurn[key]?.length ?? 0) === 0);
        for (const [key, stage] of owed) {
          const check = decisionChecks.get(key);
          if (check !== undefined) check.reads = Math.max(check.reads, stage + 1);
        }
        if (store.mode === 'on' && waiting) void store.syncChat(chatId, { force: true });
      }, Math.max(0, when - Date.now())));
    }
    return () => { for (const timer of timers) clearTimeout(timer); };
  }, [chatId, entries, decisionsMode, decisionsByTurn]);

  // R4: scroll and draft per session.
  const scroller = useRef<HTMLDivElement | null>(null);
  const setScroll = useSessionDrafts((s) => s.setScroll);
  const clearScroll = useSessionDrafts((s) => s.clearScroll);
  const draft = useSessionDrafts((s) => s.drafts[sessionId] ?? '');
  const setDraft = useSessionDrafts((s) => s.setDraft);
  // Not ready until `/health` answered too: before it, "no runs in this chat" could be false (Copilot).
  const capsLoaded = useCapabilities((s) => s.loaded);
  const ready = runsLoaded && chatLoaded && capsLoaded;
  // ASK-S1: a running conversation keeps its newest line in view. While the operator is at (or near)
  // the bottom, growth — their own turn, the typing line, a reply streaming in, a quiet line — scrolls
  // the thread to it; once they have scrolled up to read, nothing moves under them. R4: a returning
  // visitor's saved place is restored and RE-APPLIED while the thread is still filling (a thread
  // shorter than the saved place clamps it; the transcript and the team rows land after it is ready),
  // and a saved place means they were reading there — nothing follows until they scroll again. The
  // thread's own scrolls are told apart from the operator's, so a restore or a follow never saves
  // itself as their place or re-reads "near the bottom" off a half-filled thread (codex r2 #4, #5).
  const nearBottom = useRef(true);
  const newestKey = useRef<string | null>(null);
  const lastHeight = useRef(0);
  // Where the thread's OWN last scroll put it: a scroll event landing there is the thread's, not the operator's.
  // A position, not a flag — a first visit scrolls more than once before the events arrive (to the newest message,
  // then to an open gate's run), and a browser may fold several assignments into one event.
  const programmatic = useRef<number | null>(null);
  const restore = useRef<{ top: number; pending: boolean }>({ top: 0, pending: false });
  // studio#834: a scroll is the operator's only when their own input made it — a wheel, a touch, a key, or the
  // pointer held on the thread (its scrollbar). The browser scrolls the thread on its own too, as the run's words
  // fill in (scroll anchoring keeps a line in place, a shrinking block clamps the position), and reading those as
  // "they scrolled up to read" stopped the follow on a first visit (a finished run opened 753 px above its summary)
  // and saved that spot as their place (every later open came back 269 px short).
  const operatorUntil = useRef(0);
  const pointerHeld = useRef(false);
  // Jump to latest (operator 2026-10-18): away from the newest message the thread offers a way back, counting what
  // arrived meanwhile. A jump glides there (no glide under reduced motion); while it glides the thread's own scroll
  // events are not read as the operator's, and the operator's own input ends the glide's hold at once.
  const [away, setAway] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const glideUntil = useRef(0);
  const glideSettle = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Called from layout effects that run on every thread change: it sets state only when the answer changed, so it can
  // never feed a render loop.
  const awayNow = useRef(false);
  const unseenNow = useRef(0);
  awayNow.current = away;
  unseenNow.current = unseen;
  const syncEnd = (el: HTMLDivElement): void => {
    const end = atEnd(el);
    if (awayNow.current === end) { awayNow.current = !end; setAway(!end); }
    if (end && unseenNow.current !== 0) { unseenNow.current = 0; setUnseen(0); }
  };
  const operatorInput = (): void => { operatorUntil.current = Date.now() + OPERATOR_SCROLL_MS; glideUntil.current = 0; };
  useEffect(() => {
    const release = (): void => {
      if (!pointerHeld.current) return;
      pointerHeld.current = false;
      operatorInput();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => { window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release); };
  }, []);
  const scrollThread = (el: HTMLDivElement, top: number): void => {
    const before = el.scrollTop;
    el.scrollTop = top;
    if (el.scrollTop !== before) programmatic.current = el.scrollTop;
  };
  const glide = (el: HTMLDivElement, top: number): void => {
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof el.scrollTo !== 'function') { scrollThread(el, top); return; }
    glideUntil.current = Date.now() + GLIDE_MS;
    el.scrollTo({ top, behavior: 'smooth' });
  };
  useEffect(() => () => { if (glideSettle.current !== null) clearTimeout(glideSettle.current); }, []);
  const jumpToLatest = (): void => {
    const el = scroller.current;
    if (el === null) return;
    // Back at the newest message the thread follows again, and a later visit opens there (no saved place).
    nearBottom.current = true;
    restore.current.pending = false;
    setUnseen(0);
    clearScroll(sessionId);
    glide(el, el.scrollHeight);
    if (glideSettle.current !== null) clearTimeout(glideSettle.current);
    // Words that landed while it glided: the end is wherever the thread ends now.
    glideSettle.current = setTimeout(() => {
      glideSettle.current = null;
      if (nearBottom.current && scroller.current !== null) { scrollThread(scroller.current, scroller.current.scrollHeight); syncEnd(scroller.current); }
    }, GLIDE_MS + 20);
  };
  // The banner's "Go to it": the waiting run's question (its plan card, a step's question, the hand-over) comes into
  // view and takes the focus, and the thread stops following — the operator is reading there now.
  const jumpToItem = (item: WaitingItem): void => {
    const el = scroller.current;
    if (el === null) return;
    const block = [...el.querySelectorAll<HTMLElement>('[data-testid="session-run"], [data-testid="session-ask-proposal"], [data-testid="job-passage"]')].find((b) => b.dataset['runId'] === item.runId);
    if (block === undefined) return;
    // A step's question (or a stalled step handed to you) is answered in the run's question card, not its plan or final.
    const question = QUESTION_KINDS.has(item.kind) ? block.querySelector<HTMLElement>('[data-testid="session-run-questions"]') : null;
    const target = question ?? block.querySelector<HTMLElement>(ASKING_SELECTOR) ?? block.querySelector<HTMLElement>('[data-testid="chat-final"]') ?? block;
    nearBottom.current = false;
    restore.current.pending = false;
    const top = Math.max(0, el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8);
    setScroll(sessionId, top);
    glide(el, top);
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!ready) return;
    const el = scroller.current;
    const saved = useSessionDrafts.getState().scroll[sessionId];
    // DES-CHAT-NATIVE-RUN: a first visit opens where a chat app opens — at the newest message, following the thread
    // as it fills (a step's words land after the page). A SAVED place — the top included — means they were reading
    // there: nothing follows until they scroll again (r3 #5). The scroller is reused across sessions (Copilot).
    const top = saved ?? 0;
    restore.current = { top, pending: top > 0 };
    if (el !== null) {
      scrollThread(el, saved === undefined ? el.scrollHeight : top);
      nearBottom.current = saved === undefined;
      lastHeight.current = el.scrollHeight;
    }
  }, [sessionId, ready]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const last = entries.length > 0 ? entries[entries.length - 1]!.key : null;
    const grew = last !== newestKey.current || (el !== null && el.scrollHeight !== lastHeight.current);
    newestKey.current = last;
    if (el !== null) lastHeight.current = el.scrollHeight;
    if (!ready || el === null) return;
    if (restore.current.pending) {
      // Their place, as far as the thread reaches so far; settled once the thread holds it.
      const max = el.scrollHeight - el.clientHeight;
      if (max >= restore.current.top) { scrollThread(el, restore.current.top); restore.current.pending = false; }
      else scrollThread(el, max);
      return;
    }
    if (grew && nearBottom.current) scrollThread(el, el.scrollHeight);
    // Growth below a thread that is not following fires no scroll event: the jump button is decided here too.
    syncEnd(el);
  }, [entries, ready]);
  // DES-CHAT-NATIVE-RUN: a run's messages fill in after their entry lands (each step's words are read on demand),
  // so growth INSIDE an entry follows too while the operator is at the newest message.
  useEffect(() => {
    const el = scroller.current;
    if (!ready || el === null || typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(() => {
      if (el.scrollHeight === lastHeight.current) return;
      lastHeight.current = el.scrollHeight;
      // A returning visitor's place is finished here too: it may need words that land after the entries (codex r1 #4).
      if (restore.current.pending) {
        const max = el.scrollHeight - el.clientHeight;
        if (max >= restore.current.top) { scrollThread(el, restore.current.top); restore.current.pending = false; }
        else scrollThread(el, max);
        return;
      }
      if (nearBottom.current) scrollThread(el, el.scrollHeight);
      syncEnd(el);
    });
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [entries, ready]);
  // What arrived while the operator reads above the newest message: the jump button counts it (a typing or working
  // line is not a message).
  // History that lands after the page is ready (the transcript, the team rows, a restored place's thread) is not new:
  // only entries dated after this session was opened count.
  // studio#858: output that lands inside a block already on screen (a run's step finishing, a seat's second message in
  // the same turn) counts once too: each entry is held with its parts.
  const seenKeys = useRef<{ session: string; opened: number; keys: Map<string, ReadonlySet<string>> } | null>(null);
  useEffect(() => {
    const now = arrivals(entries.filter((e) => e.kind !== 'typing' && e.kind !== 'working'));
    const prev = seenKeys.current;
    const same = prev !== null && prev.session === sessionId;
    const opened = same ? prev.opened : Date.now();
    // What this session's thread has shown is kept: an entry that blinks out (a live reply cleared before its record
    // lands) is not new again when it comes back.
    seenKeys.current = { session: sessionId, opened, keys: heldArrivals(now, same ? prev.keys : undefined) };
    if (!ready || prev === null || prev.session !== sessionId || nearBottom.current || restore.current.pending) return;
    const n = newEntries(prev.keys, now, opened);
    if (n > 0) setUnseen((u) => u + n);
  }, [entries, ready, sessionId]);
  useEffect(() => { awayNow.current = false; unseenNow.current = 0; setUnseen(0); setAway(false); }, [sessionId]);

  // Run clarity: the action first. On a first visit (no saved place — a saved place means they were
  // reading there) a run of this session with an open gate brings its block — the card leads it — into
  // view once, and the thread stops following: a block that grows below (a plan pane, the step list)
  // never pulls the question off screen. The thread's own scroll, so it is never saved as their place.
  const gatedRunId = useGateStore((s) => mine.find((v) => s.gates[v.session.id] !== undefined)?.session.id ?? null);
  const shownGate = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!ready || gatedRunId === null || el === null) return;
    const key = `${sessionId}:${gatedRunId}`;
    if (shownGate.current === key || useSessionDrafts.getState().scroll[sessionId] !== undefined) return;
    const block = [...el.querySelectorAll<HTMLElement>('[data-testid="session-run"], [data-testid="job-passage"]')].find((b) => b.dataset['runId'] === gatedRunId);
    if (block === undefined) return;
    shownGate.current = key;
    nearBottom.current = false;
    restore.current.pending = false;
    // DES-CHAT-NATIVE-RUN: the question is a message inside the run's conversation (the plan, a step's question,
    // the hand-over) — that message is what comes into view, not the run's first message.
    const asking = block.querySelector<HTMLElement>(ASKING_SELECTOR) ?? block;
    const view = el.getBoundingClientRect();
    const at = asking.getBoundingClientRect().top;
    if (at < view.top || at > view.bottom - 160) scrollThread(el, Math.max(0, el.scrollTop + at - view.top - 8));
    syncEnd(el);
  }, [ready, gatedRunId, sessionId, entries]);

  // Where a source's passage can be read from: the session's runs with a worktree, newest first.
  const readers = useMemo(() => [...mine].reverse().map((v) => ({
    id: v.session.id, workdir: typeof v.session.workdir === 'string' ? v.session.workdir : null,
  })).filter((r) => r.workdir !== null), [mine]);
  // An ended chat whose kept history still holds its proposal cards is not "nothing here".
  const missing = ready && mine.length === 0 && (conversation === 'closed' || conversation === 'none') && proposalEntries.length === 0 && jobLineages.length === 0
    && !waitingForKept && keptError === null;
  // studio#631 (2): a chat's thread has its own Stop — the same 10 s-undo stop ⌘K offers ("Stop this
  // session"), on every run of the chat still going. Hidden when nothing in it is running.
  // An answered ask parked at its turn (`ask_turn`) is not work going on: nothing to stop (e2e-1105).
  const stopKeys = useMemo(() => mine.map((v) => `stop:${v.session.id}`), [mine]);
  // Where a gate card, a power pause or a plan step WAS (it left: answered elsewhere, the pause cleared): its result.
  const gateKeys = useMemo(() => mine.flatMap((v) => [`gate:${v.session.id}`, `power:${v.session.id}`, `plan:${v.session.id}`]), [mine]);
  const liveRuns = useMemo(() => mine.filter((v) => !['completed', 'cancelled', 'failed'].includes(v.session.status)
    && !(v.session.status === 'awaiting_human' && isAskTurnRun(v.session))).map((v) => v.session.id), [mine]);
  const stopping = useSheets((s) => liveRuns.length > 0 && liveRuns.every((id) => s.stopping[id] !== undefined));
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopReason, setStopReason] = useState('');
  const stopWords = liveRuns.length > 1 ? `Stop ${liveRuns.length} runs` : 'Stop run';
  const confirmRunStop = (): void => {
    setConfirmStop(false);
    const reason = stopReason.trim();
    if (reason !== '') stopRun(liveRuns, `“${title}”`, { reason });
    else stopRun(liveRuns, `“${title}”`);
  };
  useEffect(() => { setConfirmStop(false); }, [sessionId]);
  // A runs read still pending after 15 s (host load) is said, with Retry — never a silent skeleton.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (runsLoaded) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(t);
  }, [runsLoaded, sessionId]);
  // S8: an artifact open as a pane sits beside the thread; the thread and composer make room.
  // Leaving the session (or switching to another) folds them back: a remembered pane from
  // another session must not narrow this one.
  const pane = useArtifactSizes(paneOpen);
  const artifactMissing = useArtifactMissing(artifactKey, ready && mine.length > 0);
  useEffect(() => () => collapseArtifacts(), [sessionId]);
  // Leaving the session leaves no Options group behind for the next page (codex h4-fix r1 P2: a Made-list card
  // would read it as its own).
  useEffect(() => () => { useHostPanel.getState().closeGroup(); }, [sessionId]);
  // Open is the panel beside the chat (wide) or over it (below 1200 px).
  const panelNarrow = useNarrow();
  // Operator 2026-10-18: the details panel is open by default beside the chat; its own close folds it to a handle at
  // the right edge, and this browser remembers which the operator left it. Below 1200 px it would cover the chat, so
  // there it starts closed behind the handle (the overlay is HostPanel's, closed on every mount).
  useEffect(() => {
    if (useHostPanel.getState().group === null) useHostPanel.getState().setFolded(!readDetailsOpen());
  }, []);
  // The run panel IS this session's look-underneath (src/board/runPanelModel.ts): while this page is up, a session
  // sheet asked for it or one of its runs (⌘K, a sign-in line, `#governance`) opens the panel at the same content.
  const claim = useRef({ mine, narrow: panelNarrow });
  claim.current = { mine, narrow: panelNarrow };
  useEffect(() => claimSessionSheet({
    // A session with no run here has no panel to hold it: its sheet opens as before.
    owns: (id) => claim.current.mine.length > 0 && (id === sessionId || claim.current.mine.some((v) => `run:${v.session.id}` === id)),
    open: (id, tab) => {
      const place = panelPlaceOf(tab);
      const rp = useRunPanel.getState();
      if (id.startsWith('run:') && claim.current.mine.length > 1) rp.pick(sessionId, id.slice(4));
      rp.focusOn(place.section, place.item);
      const hp = useHostPanel.getState();
      hp.setTab(RUN_TAB);
      if (claim.current.narrow) hp.setOverlay(true); else hp.setFolded(false);
    },
  }), [sessionId]);
  // S16a-2c: a run address with `#governance` (the MCP usage page's link) opens that run's Governance on arrival — in
  // the run panel, after its closed default above, once the run is here to hold it (until then it is the sheet's).
  const governed = useRef<string | null>(null);
  const runHere = ref.kind === 'run' && mine.some((v) => v.session.id === ref.runId);
  useEffect(() => {
    if (ref.kind !== 'run' || window.location.hash !== GOVERNANCE_HASH || governed.current === ref.runId) return;
    if (!runHere && !runsLoaded) return;
    governed.current = ref.runId;
    openSheet({ kind: 'session', sessionId: `run:${ref.runId}` }, 'governance');
  }, [ref, runHere, runsLoaded]);
  // studio#1552: `?publish=<run>` (a PM source sheet's "Plans ready to publish" link) opens that run's panel at Changes
  // and delivery, where its "Publish the plan" block is (closed by default on a narrow screen), once this page holds the
  // run: its own page, or the chat's page a run launched from a chat moves to (the address's search rides along). Once
  // per mount: a closed panel stays closed when the runs are read again.
  const publishAsk = publishAskOf(window.location.search)?.runId ?? null;
  const publishHeld = publishAsk !== null && mine.some((v) => v.session.id === publishAsk);
  const publishing = useRef<string | null>(null);
  // A remount (React's StrictMode check included) closes the overlay as it leaves (HostPanel): the ask is taken again.
  useEffect(() => () => { publishing.current = null; }, []);
  useEffect(() => {
    if (publishAsk === null || !publishHeld || publishing.current === publishAsk) return;
    publishing.current = publishAsk;
    openSheet({ kind: 'session', sessionId: `run:${publishAsk}` });
    useRunPanel.getState().focusOn('changes', null);
  }, [publishAsk, publishHeld]);

  // DES §7.4: the retired "Demo video" header button is an ordinary turn suggestion — a run here that made a deck or a
  // document offers "Make a demo video of this", which opens the New job form's demo video in its project.
  const newest = mine.length > 0 ? mine[mine.length - 1] : null;
  const madeDocs = useRunDocs(newest);
  const suggestions = useMemo<ComposerSuggestion[]>(() => {
    const projectId = demoVideoProjectOf(newest, madeDocs);
    if (projectId === null) return [];
    return [{ id: 'demo-video', label: 'Make a demo video of this', title: 'A demo video of the running app, as a new job',
      onPick: () => openLaunchWizard({ workflowId: DEMO_VIDEO_ID, projectId, composerKey: sessionId }) }];
  }, [madeDocs, newest, sessionId]);

  // The decision dock (mockup ui-v2-gate + addendum): the session's open decisions, in the thread's order — a run's
  // gate (not an ask turn's, which the composer answers), a run's question, the chat's own gate or question.
  const elicitations = useElicitationStore((s) => s.elicitations);
  const attention = useSystemStore((s) => (s.snapshot?.ranked === true ? s.snapshot.attention : null));
  const dockItems = useMemo<DockItem[]>(() => {
    const out: DockItem[] = [];
    // The rail's red follows the one dot rule (board/needTone): red when the item blocks other work.
    const blocking = (id: string): boolean => (attention ?? []).some((a) => (a.runId === id || (a.blockedRunIds ?? []).includes(id)) && needTone(a) === 'fail');
    for (const v of mine) {
      const id = v.session.id;
      if (['completed', 'cancelled', 'failed'].includes(v.session.status)) continue;
      if (askBlockHidden && id === askRunId) continue;
      // A job's own decisions draw in its passage, not the dock (§2.8.1).
      if (jobRunIds.has(id)) continue;
      const g = gates[id];
      const el = elicitations[id];
      if (g !== undefined) {
        // The builder the job waits with (the newest creator step), never a hand-over's script.
        // A plan question is crew's own (nothing is built yet): "the job is waiting".
        const who = g.gateKind === 'plan_approval' ? null : builderResponder(v, g.ord, roster);
        out.push({ key: id, who: who?.name ?? null, since: g.receivedAt ?? null, question: plainGateQuestion(g.prompt, g.gateKind), tone: blocking(id) ? 'blocking' : 'waiting' });
      } else if (el !== undefined) {
        const who = askingResponder(v, roster, el);
        out.push({ key: id, who: who.role === 'seat' ? who.name : null, since: null, question: el.message, tone: blocking(id) ? 'blocking' : 'waiting' });
      } else if (pauses.has(id)) {
        const pz = pauses.get(id)!;
        out.push({ key: id, who: pz.who, since: pz.at > 0 ? pz.at : null, question: pz.question, tone: blocking(id) ? 'blocking' : 'waiting' });
      }
    }
    if (ref.kind === 'chat') {
      const g = gates[ref.chatId];
      const el = elicitations[ref.chatId];
      if (g !== undefined || el !== undefined) out.push({ key: ref.chatId, who: null, since: g?.receivedAt ?? null, question: g !== undefined ? plainGateQuestion(g.prompt, g.gateKind) : el!.message, tone: 'waiting' });
    }
    return out;
  }, [mine, gates, elicitations, roster, attention, askBlockHidden, askRunId, ref, pauses, jobRunIds]);
  const dockWho = dockItems[0]?.who ?? null;

  // studio#1442 (round 1): the job's working step to message, beside the note: the newest job here with an executing
  // step that is not held or paused (the thread's working row draws its ⋯ under the same guards, but a passage's
  // working step and an answering ask do not draw it, so the note carries its own way there).
  const messageJob = useMemo(() => {
    for (const v of [...mine].reverse()) {
      if (isAskPathRun(v.session) || isHeldRun(v.session) || pauses.has(v.session.id)) continue;
      const ord = executingOrd(v.session, v.units);
      if (ord === null) continue;
      // Delta (codex P2): only a helper's step reads a message; crew's own machinery (a tool command, a program path)
      // has no one to read it, and the sheet would send it there. Such a job is passed over, not the end of the search.
      const unit = v.units.find((u) => u.ord === ord);
      // studio#1458: a step dispatched on this attempt reads no new message until it is dispatched again; only a power
      // build reads one between its turns (wicked-core#1967: the engine refuses any other, crew answers 409).
      // Round 1 (codex P2): the power state as this page holds it now (a live toggle frame, this page's own answer), as
      // the power controls read it (usePower), not only the run list's last read.
      const p = mergePower(powerOf(v.session), eventsByRun[v.session.id], powerLocal[v.session.id] ?? null);
      const hears = p !== null && p.on && p.orchestrator.ord === ord;
      if (hears && unit !== undefined && isHelperSeat(unit.assigned_cli) && !isToolUnitGate(v.units, ord)) return { runId: v.session.id, ord };
    }
    return null;
  }, [mine, pauses, eventsByRun, powerLocal]);

  // H3: the composer's props, shared by the thread's composer and the full-screen chat drawer's (one draft).
  const composerProps = {
    suggestions,
    composerKey: sessionId,
    // DES-CATALOG-002 §4.6 (Lane E2): a job picked here is posted into this chat while it is live on the daemon; a fresh
    // chat's page (nothing opened yet) seeds a new chat instead.
    jobChatId: ref.kind === 'chat' && (conversation === 'live' || awaitingOpenRead) ? ref.chatId : null,
    // studio#1483: a helper chip re-versioned the job card; read the transcript again, as the card's own edits do.
    onJobChanged: () => setChatTry((n) => n + 1),
    jobRev: chatTry,
    // studio#606 (4): while a run here is live, Send starts a separate Ask — say so before Send.
    footer: scopeNote !== null ? (
      <p data-testid="session-composer-scope" role="note" className="wk-composer-hint">
        {scopeNote}
        {messageJob !== null && (
          <>{' '}<button type="button" data-testid="session-composer-message-job" className="wk-link"
            onClick={() => openSheet({ kind: 'step', runId: messageJob.runId, ord: messageJob.ord }, undefined, { compose: true })}>{MESSAGE_JOB_LABEL}</button></>
        )}
      </p>
    ) : null,
    text: draft,
    setText: (t: string) => setDraft(sessionId, t),
    // S16a-4e: on a live chat's own session the composer replies into THAT chat.
    // The chat flow: a fresh chat's first Send opens it under this page's id, in the project it started in.
    // codex r1: one open per fresh chat — a Send while it is opening waits (the page says so); once it is
    // open (even before its read lands) a Send replies into it.
    onSend: (text: string, opts: ComposerSend) => {
      if (ref.kind === 'chat' && fresh !== null && conversation === 'fresh') {
        if (!beginChatOpen(ref.chatId)) return;
        onAsk(text, { ...opts, fresh: true, openChatId: ref.chatId, ...(opts.projectId === undefined && fresh.projectId !== null ? { projectId: fresh.projectId } : {}) });
        return;
      }
      onAsk(text, ref.kind === 'chat' && (conversation === 'live' || awaitingOpenRead) && opts.fresh !== true && opts.projectId === undefined ? { ...opts, chatId: ref.chatId } : opts);
    },
    runs: mine,
    started: entries.length > 0,
    // A run launched in the chat (its kickoff) fixes the seats as a first message does.
    chatHasPersonMessage: mine.length > 0 || entries.some((e) => e.kind === 'turn' && e.who === 'you'),
    navigate,
    // ux-tonight: a card started on this chat's composer files its job in the chat's project: the fresh mark before
    // the daemon knows the chat, then the scope crew answered with (codex r1 on #982).
    contextProjectId: fresh?.projectId ?? chatScopeProject(chatDetail?.scope) ?? null,
    ariaLabel: 'Ask or tell studio what to do next',
    placeholder: "Ask about this, or say what's next — / adds a step, @ a helper",
    variant: 'session' as const,
  };
  const renderArtifactProposal = (e: Extract<ThreadEntry, { kind: 'artifact' }>): React.ReactNode => ref.kind === 'chat'
    ? <ArtifactProposalCard chatId={ref.chatId} entry={e.entry} seatName={whoOfEntry(e).name} stub={proposalIsStub(proposalsStub, proposalsStubOps, e.entry.proposal.kind)} onChanged={() => setChatTry((n) => n + 1)}
        run={slots.get(e.entry.pid)?.run ?? null} />
    : null;
  // H3 (HOST-API §6): full screen's chat drawer is this run's own thread, compact — the last 12 turns and,
  // for a chat, artifact proposal cards, in thread order, with the same composer. Job passages and the made
  // artifacts stay in the thread behind it; the artifact already has its full-size editor here.
  // The drawer's composer is the same box: a job binding answers there as it does in the thread.
  const drawerBinding = useJobBinding((st) => (st.binding !== null && st.binding.sessionId === sessionId ? st.binding : null));
  // The last 12, plus any card still waiting on the person (open, or an interrupted Go) however far back it is (review r1).
  const drawerAll = entries.filter((e): e is Extract<ThreadEntry, { kind: 'turn' | 'artifact' }> =>
    e.kind === 'turn' || (ref.kind === 'chat' && e.kind === 'artifact'));
  const drawerEntries = drawerAll.filter((e, i) => i >= drawerAll.length - 12
    || (e.kind === 'artifact' && (e.entry.state === 'open' || e.entry.state === 'accepting')));
  const renderChat = (): React.ReactNode => (
    <div data-testid="run-chat-drawer" className="wk-run-chat">
      <div className="wk-run-chat-thread">
        {drawerEntries.length === 0 && <p className="wk-session-grey">Nothing has been said in this run yet.</p>}
        {drawerEntries.map((e) => e.kind === 'artifact'
          ? <Fragment key={e.key}>{renderArtifactProposal(e)}</Fragment>
          : (
          <div key={e.key} data-testid="run-chat-turn" className="wk-run-chat-turn">
            <TurnWho who={turnResponder(e.who, roster)} at={e.clock !== undefined ? e.clock : e.at} />
            <p className="wk-session-text">{e.text}</p>
          </div>
        ))}
      </div>
      {/* The SAME composer key: the "about:" chip a plugin's selection puts on the run's composer, and a
          typed character it forwards, land here while the drawer is the composer in view (DES §7.3). */}
      {drawerBinding !== null
        ? <JobBoundComposer binding={drawerBinding} composerProps={composerProps} className="wk-run-chat-composer" />
        : <Composer {...composerProps} className="wk-run-chat-composer" />}
    </div>
  );
  const runHost = useRunHostValue(mine, renderChat);

  return (
    <ArtifactAddressProvider sessionId={sessionId} routeKey={artifactKey} routeSize={artifactSize} routeVersion={artifactVersion} navigate={navigate}>
    <RunHostProvider value={runHost}>
    {/* H3 (run page option B): the thread and, beside it, the ONE host panel — the run's details as its
        Run tab, a plugin's Options tabs added on demand; below 1200 px a one-line ribbon. */}
    <div data-testid="session-frame" className="wk-session-frame">
    <div data-testid="session" data-object={`session:${sessionId}`} data-session-id={sessionId} data-conversation={conversation} data-state={state} data-pane={pane} className={`wk-session${pane ? ' wk-session--pane' : ''}`}>
      {/* Operator 2026-10-18: the header is the title and one state badge — Stop is its only action while work is live. */}
      <div data-undo-host="session-header" className="wk-undo-scope">
      <header className="wk-session-head wk-measure wk-measure--thread">
        <div className="wk-session-head-body">
          {/* Audit row 62: until the session's reads settle, the title is a skeleton and no state word
              is said — never the placeholder "A session · Quiet · Loading…". */}
          {ready || mine.length > 0 || conversation === 'fresh'
            ? <h1 data-testid="session-title" className="wk-session-title">{title}</h1>
            : <div data-testid="session-title-loading" className="wk-session-title-skeleton"><Skeleton rows={1} variant="line" /></div>}
          {powerRun !== null && power !== null && <PowerSwitchButton view={powerRun} power={power} />}
          {/* UI-CONTRACT §5: the one status vocabulary (never "Quiet" for a cancelled run); a failed, stopped or cancelled
              run reads red. "Waiting on you" is the banner's, below. */}
          {badge !== null && (
            <span data-testid="session-status" data-tone={badge.tone} className={`wk-state-badge wk-state-badge--${badge.tone}`}>
              {badge.word}
            </span>
          )}
          {powerRun !== null && power !== null && <RigorChipButton view={powerRun} power={power} />}
          {conversation === 'fresh' && mine.length === 0 && (
            <span data-testid="session-status" data-tone="quiet" className="wk-state-badge wk-state-badge--quiet">
              <span data-testid="session-fresh-status">{freshOpening || awaitingOpenRead || (fresh === null) ? 'Starting the chat…'
                : fresh.projectId !== null ? `New · in ${freshProjectName ?? 'a project'}` : 'New · not in a project'}</span>
            </span>
          )}
        </div>
        {/* S16a-4e: a chat off the ask path promotes into Build from its own session (the retired chat page's door). */}
        {ref.kind === 'chat' && !askPathOn && conversation === 'live' && messages.some((m) => m.kind === 'user') && (
          <button type="button" data-testid="session-chat-promote" title="Open the Build composer prefilled with this conversation as context — editable before launch" onClick={() => { setRetryPrefill(chatPromotePrefill(ref.chatId, messages, mine[0] !== undefined && typeof mine[0].session.project_id === 'string' ? mine[0].session.project_id : null)); navigate('/runs/new'); }} className="wk-prop-btn wk-prop-btn--ghost">Continue in Build</button>
        )}
        {/* studio#631 (2) + rig 863167a2: ANY session with live work has its Stop — a run's session as
            well as a chat's — the same 10 s-undo stop ⌘K offers, behind one confirm step. A destructive control:
            red, and it says what it stops. */}
        {liveRuns.length > 0 && !confirmStop && (
          <button
            type="button"
            data-testid="session-stop"
            disabled={stopping}
            title={stopping ? 'Stopping — Undo is under the header' : 'Stop this work — you confirm first, then 10 s to undo; what it did so far is kept'}
            onClick={() => { setStopReason(''); setConfirmStop(true); }}
            className="wk-btn wk-btn--sm wk-stop-btn"
          >
            {stopping ? 'Stopping…' : stopWords}
          </button>
        )}
        {liveRuns.length > 0 && confirmStop && (
          <span data-testid="session-stop-confirm-row" role="group" aria-label={`${stopWords}?`} className="wk-session-stop-confirm">
            <span className="wk-session-grey">{`${stopWords}?`}</span>
            <label className="wk-stop-reason">Why? (optional, kept with the record)<input type="text" data-testid="session-stop-reason" value={stopReason} maxLength={2000} placeholder="One line is enough" onChange={(e) => setStopReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); confirmRunStop(); } }} /></label>
            <button type="button" data-testid="session-stop-confirm" autoFocus onClick={confirmRunStop} className="wk-btn wk-btn--sm wk-stop-btn wk-stop-btn--confirm">{stopWords}</button>
            <button type="button" data-testid="session-stop-keep" onClick={() => setConfirmStop(false)} className="wk-btn wk-btn--quiet wk-btn--sm">Keep going</button>
          </span>
        )}
      </header>
      {/* studio 0.16.4: a Stop's countdown, what happens, Undo and the result, right under the header it was pressed in. */}
      {mine.length > 0 && <InlineUndo host="session-header" keys={stopKeys} className="wk-measure wk-measure--thread wk-session-undo" />}
      {/* …and where a gate's card WAS: its decision's result once the card has gone (answered elsewhere). */}
      {mine.length > 0 && <InlineUndo host="session-gates" fallback keys={gateKeys} className="wk-measure wk-measure--thread wk-session-undo" />}
      </div>
      {/* domain-graph-3: a job that keeps going says where it got to, on its own line under the header (the header row
          stays one line at desk widths). */}
      {progressLine !== null && <p data-testid="session-progress-line" className="wk-session-progress wk-measure wk-measure--thread">{progressLine}</p>}
      {/* studio#1239: crew started this session's job with no seat that can judge another's work (`assuranceNotice`). */}
      <LaunchAssuranceNote sessionId={sessionId} navigate={navigate} />
      {/* (DES-PM-001 §3.2) A chat in a project: the trackers its answers may read, crew's tracker set for that project. */}
      {chatProjectId !== null && trackerLinks && (
        <details className="wk-trk-chat wk-measure wk-measure--thread" data-testid="session-chat-trackers">
          <summary>Trackers this chat can read</summary>
          <TrackerSet projectId={chatProjectId} projectName={chatProjectName} repoId={null} kind="chat" data-testid="chat-trackers" />
        </details>
      )}
      {/* Operator 2026-10-18: what waits on you is a banner below the header, in the page's flow (the thread reflows). */}
      {/* What the dock already holds is not said again above the thread. */}
      {ready && <NeedsBanner items={waiting.filter((w) => !dockItems.some((d) => d.key === w.runId))} onJump={jumpToItem} />}

      <DecisionDockFrame items={dockItems} composer={(reply, docked) => (
        // The measure sits on a wrapper: the composer's own box (its `/` and `@` menus anchor to it) stays the input's width.
        <div className="wk-session-composer-wrap wk-measure wk-measure--thread">
          {/* crew-0183: why this page's last send failed, beside the box whatever the box's own footer is (a docked
              decision replaces that footer; codex r3). */}
          {sendFailure !== null && <p data-testid="session-send-failed" role="alert" className="wk-composer-hint wk-composer-hint--bad">That wasn’t sent: {sendFailure}</p>}
          <DockedComposer reply={reply} docked={docked} composerProps={composerProps} who={dockWho} />
        </div>
      )}>
      <div className="wk-session-body">
        {/* S16a-4a: an address naming an artifact this session does not hold grows nothing and says so. */}
        {artifactMissing && <p data-testid="session-artifact-missing" className="wk-session-grey">That artifact is not in this session any more.</p>}
        <div
          ref={scroller}
          data-testid="session-thread"
          className="wk-session-thread wk-measure wk-measure--thread"
          onScroll={(e) => {
            const el = e.currentTarget;
            syncEnd(el);
            // A jump gliding to its place: the thread's own scroll, until it lands (or the operator takes over).
            if (Date.now() < glideUntil.current) return;
            // The thread's own scroll (a restore, a follow) is not the operator's place.
            if (programmatic.current !== null && Math.abs(el.scrollTop - programmatic.current) < 2) return;
            // studio#834: a scroll the operator did not make is not their place; a thread that is following
            // its newest message goes back to it.
            if (!pointerHeld.current && Date.now() > operatorUntil.current) {
              if (nearBottom.current && !restore.current.pending) scrollThread(el, el.scrollHeight);
              return;
            }
            programmatic.current = null;
            restore.current.pending = false;
            nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            setScroll(sessionId, el.scrollTop);
          }}
          // DESIGN-interaction rule 2: selecting a sentence in the work makes it the subject of the
          // next message — an "about: “…”" chip on the composer (never a button row).
          onWheel={operatorInput}
          onTouchMove={operatorInput}
          onKeyDown={operatorInput}
          onPointerDown={() => { pointerHeld.current = true; operatorInput(); }}
          onMouseUp={(e) => {
            const sel = window.getSelection();
            const node = sel?.anchorNode ?? null;
            if (sel === null || node === null || !e.currentTarget.contains(node)) return;
            const label = quoteLabel(sel.toString());
            if (label !== null) addAboutChip(sessionId, { kind: 'about', key: `q:${label}`, label });
          }}
        >
          {conversation === 'fresh' && liveTurns === undefined && mine.length === 0 && (
            <p data-testid="session-fresh" className="wk-session-grey wk-session-fresh">Ask anything, or say what you want done. Your first message starts this chat; a job starts only when you choose one.</p>
          )}
          {conversation === 'closed' && mine.length > 0 && (
            // DES-CHAT-NATIVE-RUN: a quiet divider, not a speaker — what follows is rebuilt from the work itself.
            <p data-testid="session-closed-line" role="note" className="wk-chat-divider">{CLOSED_LINE}</p>
          )}
          {chatError !== null && (
            <StateBanner data-testid="session-chat-error" kind={readErrorKind(chatError)} what="this conversation" error={chatError}
              onRetry={() => { setChat(null); setChatTry((n) => n + 1); }} />
          )}
          {/* S16a-2d: a run address the index has not resolved (a just-launched run, landed on from the
              launch form or a moved /runs/:id) says so honestly — the run page's pending view. */}
          {missing && ref.kind === 'run' && (
            <p data-testid="session-run-pending" data-run-id={ref.runId} className="wk-session-grey">
              {detailError !== null ? 'This run couldn’t be opened.' : 'This run isn’t on Studio’s service yet. A run that just started shows up here in a few seconds.'}
            </p>
          )}
          {missing && ref.kind === 'run' && detailError !== null && (
            <StateBanner data-testid="session-run-detail-error" kind={readErrorKind(detailError)} what="this run" error={detailError}
              onRetry={() => setDetailTry((n) => n + 1)} />
          )}
          {missing && ref.kind !== 'run' && (
            <p data-testid="session-missing" className="wk-session-grey">
              {ref.kind === 'chat' && !runChatId
                ? 'Studio’s service can’t link runs to this conversation, so there are no runs to show.'
                : 'Nothing in this session is on Studio’s service any more.'}
            </p>
          )}
          {!runsLoaded && runsError !== null && (
            <StateBanner data-testid="session-runs-error" kind={readErrorKind(runsError)} what="this session" error={runsError} {...(onRetryRuns !== undefined ? { onRetry: onRetryRuns } : {})} />
          )}
          {!runsLoaded && runsError === null && slow && (
            <div data-testid="session-runs-slow" role="status" className="wk-session-slow">
              <p className="wk-session-grey">This session is taking longer than usual to load.</p>
              {onRetryRuns !== undefined && <button type="button" data-testid="session-runs-slow-retry" onClick={onRetryRuns} className="wk-btn wk-btn--secondary wk-btn--sm">Retry</button>}
            </div>
          )}
          {!ready && !(runsError !== null && !runsLoaded) && <div data-testid="session-loading"><Skeleton rows={3} variant="card" /></div>}
          {/* §8 F13: an older daemon has no team path — every helper answers at once; said once, in grey. */}
          {ready && ref.kind === 'chat' && !askPathOn && conversation === 'live' && messages.length > 0 && (
            <p data-testid="session-ask-older" className="wk-session-grey">Every helper answers at once in this conversation: this version of Studio’s service has no reviewer or help requests.</p>
          )}
          {entries.map((e, i) => {
            // H3: who responded. A turn says it in its own bubble; any other entry gets the line when the
            // responder changes (consecutive crew lines share one), so the thread reads as a conversation.
            const who = whoOfEntry(e);
            const prev = i === 0 ? leadWho : whoOfEntry(entries[i - 1]!);
            // DES-CHAT-NATIVE-RUN: a run's messages carry their own speakers, and the working line names its helper.
            // A proposal card names its seat in its own header (no second speaker line above it).
            const label = e.kind !== 'turn' && e.kind !== 'run' && e.kind !== 'working' && e.kind !== 'artifact' && e.kind !== 'job' && e.kind !== 'tick' && (prev === null || responderKey(prev) !== responderKey(who))
              ? <TurnWho who={who} runId={e.kind === 'proposal' ? e.view.session.id : askRunId} {...(e.kind === 'typing' ? { suffix: 'thinking' } : {})} at={e.kind === 'line' ? e.line.at : e.kind === 'proposal' ? e.at : null} />
              : null;
            const node = (e.kind === 'line'
            ? <AskLineView key={e.key} line={e.line} onSignIn={() => openSheet({ kind: 'session', sessionId }, 'signins')} onRetry={askTeamRetry} />
            : e.kind === 'typing'
              ? (
                <Fragment key={e.key}>
                  <AskTyping who={e.who} />
                  {/* A chat turn says what it is doing while it works (operator 2026-10-30), not a bare "thinking". */}
                  {askRunId !== null && <LiveActivity runId={askRunId} ord={e.ord} kind="chat" seat={e.who} label="this answer" />}
                </Fragment>
              )
              : e.kind === 'working'
              ? (
                <Fragment key={e.key}>
                <div data-testid="session-working" data-run-id={e.runId} data-object={`step:${e.runId}:${e.ord}`} className="wk-chat-working">
                  <span aria-hidden className="wk-chat-working-dots"><i /><i /><i /></span>
                  {/* rig 0.15.8: the step in the chain's own word ("Check", never "Verify" beside it). */}
                  <span data-testid="session-working-text" data-silent={e.runId === silentRunId ? 'true' : 'false'} aria-live="polite"><span className="wk-chat-working-who">{who.role === 'crew' || (e.runId === floorRunId && floor !== null && floor.ord === e.ord) || (e.runId === scriptedRunId && scripted !== null && scripted.ord === e.ord) ? 'studio' : who.name}</span> {e.runId === floorRunId && floor !== null && floor.ord === e.ord ? <span data-testid="session-working-floor">· {floorWords(floor)}</span> : e.runId === scriptedRunId && scripted !== null && scripted.ord === e.ord ? <span data-testid="session-working-scripted">· {scriptedWords(scripted)}</span> : e.runId === silentRunId && silent !== null ? `· ${silentWords(silent, { bare: true })} on ${workingStepWord(e.step)}${silent.reconnecting === true ? ' · reconnecting' : ''}` : `Working on ${workingStepWord(e.step)}…`}</span>
                  {/* rig 0.15.8: the composer says "message a working step from its ⋯" — this is that ⋯. */}
                  <OverflowMenu label={`More for ${workingStepWord(e.step)}`} data-testid="session-working-menu"
                    items={[{ id: 'message', label: MESSAGE_STEP_LABEL, onSelect: () => openSheet({ kind: 'step', runId: e.runId, ord: e.ord }, undefined, { compose: true }) }]} />
                </div>
                {/* What it is doing right now, live (operator 2026-10-30). */}
                <LiveActivity runId={e.runId} ord={e.ord} kind={ref.kind === 'chat' ? 'chat' : 'step'} seat={e.who === 'helper' ? null : e.who} label={ref.kind === 'chat' ? 'this step' : 'the job'} />
                </Fragment>
              )
              : e.kind === 'proposal'
                ? <AskProposalBlock key={e.key} view={e.view} ask={e.ask} onBringBack={() => setDraft(sessionId, 'Go ahead with the plan you proposed.')} />
              : e.kind === 'artifact' && ref.kind === 'chat'
                ? (
                  <Fragment key={e.key}>
                    {renderArtifactProposal(e)}
                    {slots.has(e.entry.pid) && <ProposalSlotView slot={slots.get(e.entry.pid)!} sessionId={sessionId} />}
                  </Fragment>
                )
              : e.kind === 'artifact'
                ? null
              : e.kind === 'job' && ref.kind === 'chat'
                ? <JobPassage key={e.key} chatId={ref.chatId} lineage={e.lineage} endSourceChat={!waitingForKept && keptError === null && chatError === null && mineChat !== null && chatHoldsOnlyJob(jobRecords, e.lineage)} runs={mine} sessionId={sessionId} settled={e.settled}
                    navigate={navigate} say={(t) => composerProps.onSend(t, {})} onChanged={() => setChatTry((n) => n + 1)} />
              : e.kind === 'job'
                ? null
              : e.kind === 'tick'
                ? <JobTickLine key={e.key} text={e.text} at={e.at} notNowPid={e.notNowPid} />
                : e.kind === 'turn'
            ? (
              <div key={e.key} data-testid="session-turn" data-who={e.who === 'you' ? 'you' : 'helper'} {...(e.pending ? { 'data-pending': 'true' } : {})}
                {...(e.kickoff ? { 'data-kickoff': 'true', title: displayText(e.text) } : {})}
                className={`wk-session-turn wk-session-turn--${e.who === 'you' ? 'you' : 'helper'}${e.pending ? ' wk-session-turn--pending' : ''}${e.kickoff ? ' wk-session-turn--kickoff' : ''}${e.kickoff && kickoffOpen === e.key ? ' wk-session-turn--kickoff-open' : ''}`}>
                {/* DES-CHAT-NATIVE-RUN: what started the run is your first message, a bubble like any other; a very long
                    one shows its first lines with Show all (studio#663). */}
                <TurnWho who={who} runId={askRunId} {...(e.pending ? { suffix: 'answering' } : {})} at={e.pending ? null : e.clock !== undefined ? e.clock : e.at} />
                {e.who === 'you'
                  ? <>
                    <p id={e.kickoff ? `kickoff-${e.key}` : undefined} className={`wk-session-text${e.ok ? '' : ' wk-session-grey'}`}><OperatorMessage text={e.text} /></p>
                    {/* studio#663 (codex r1): its own button, so selecting the words or using a link in them never toggles it. */}
                    {e.kickoff && e.text.length > KICKOFF_LONG && (
                      <button type="button" data-testid="session-kickoff-toggle" className="wk-btn wk-btn--quiet wk-btn--sm wk-session-kickoff-toggle"
                        aria-expanded={kickoffOpen === e.key} aria-controls={`kickoff-${e.key}`}
                        onClick={() => setKickoffOpen((k) => (k === e.key ? null : e.key))}>
                        {kickoffOpen === e.key ? 'Show less' : 'Show all'}
                      </button>
                    )}
                  </>
                  : (
                    // S16a-4e (crew#561): a helper's reply on the session wears the daemon's verdicts where
                    // it cited — the marks and the strip the retired chat page's thread had — so a fabricated SHA is
                    // never read as a confirmed one here either. Mark, never edit.
                    <HelperReply who={e.who} text={e.text} ok={e.ok} citations={e.citations} />
                  )}
                {e.who !== 'you' && <SourceChips citations={e.citations} runs={readers} />}
                {/* DC-S8: the rules the turn's seats were given — considered · set aside · cited (unchecked). */}
                {e.who !== 'you' && ref.kind === 'chat' && e.turnId !== null && replies.last.get(e.turnId) === e.key && (
                  <TurnConsidered chatId={ref.chatId} turnId={e.turnId} replies={replies.count.get(e.turnId) ?? 0} navigate={navigate} />
                )}
                {/* DC-S6: what crew made of the operator's words — remembered, offered, or nothing. */}
                {e.who === 'you' && ref.kind === 'chat' && e.turnId !== null && <TurnDecisions chatId={ref.chatId} turnId={e.turnId} navigate={navigate} />}
                {/* rev 6 §2.7.1: what the person's words did to the job, one line, drawn from crew's records. */}
                {e.who === 'you' && e.turnId !== null && (jobMarks.get(e.turnId) ?? []).map((m, k) => (
                  <p key={k} data-testid="job-change-mark" className="wk-pass-mark"><span aria-hidden>↳ </span>{m}</p>
                ))}
              </div>
            )
            : <RunBlock key={e.key} view={e.view} badge={badges[e.view.session.id] ?? 0} sessionId={sessionId} navigate={navigate} solo={mine.length === 1 ? title : null} madeElsewhere={slotRunIds.has(e.view.session.id)} />);
            return <Fragment key={e.key}>{label}{node}</Fragment>;
          })}
          {/* A2: an ended chat's proposal cards come from its kept history; a failed read says so, with Retry. */}
          {keptError !== null && (
            <StateBanner data-testid="artifact-proposals-read-error" kind={readErrorKind(keptError)} what="this chat's proposals" error={keptError} onRetry={() => setChatTry((n) => n + 1)} />
          )}
          {/* The team records the ticks read, kept for every run a job launched (nothing is drawn by these). */}
          {tickRuns.map((id) => <TrackTeamFold key={id} runId={id} />)}
          {/* S16a-4g: the chat's own question and gate (keyed by the chat id) at the thread's foot. */}
          {ref.kind === 'chat' && <ChatQuestions chatId={ref.chatId} />}
        </div>
        {/* Jump to latest: away from the newest message, a way back (with what arrived meanwhile). */}
        {ready && away && entries.length > 0 && (
          <button type="button" data-testid="session-jump-latest" data-unseen={unseen} aria-label={jumpLabel(unseen)} title={jumpLabel(unseen)}
            onClick={jumpToLatest} className="wk-jump-latest">
            <span aria-hidden>↓</span>
            {unseen > 0 && <span data-testid="session-jump-unseen" aria-hidden className="wk-jump-latest-count">{unseen > 99 ? '99+' : unseen}</span>}
          </button>
        )}
      </div>
      {/* Rule 3: while the thread is the chain, the shape line names the path's steps for the operator. */}
      {askBlockHidden && askPath.shape.length > 0 && (
        <p data-testid="session-ask-shape" className="wk-session-grey wk-session-shape wk-measure wk-measure--thread">{askShapeFooter(askPath)}</p>
      )}

      </DecisionDockFrame>
    </div>
    <HostPanel edgeHandle="Show the run’s details" onToggle={writeDetailsOpen} runTab={<RunTab runs={mine} allRuns={runs} sessionId={sessionId} title={title} navigate={navigate} />} ribbon={<RunRibbon runs={mine} />} />
    </div>
    </RunHostProvider>
    </ArtifactAddressProvider>
  );
}

/**
 * A helper's reply in the thread. Studio#682 row 6: a reply that is only a failed tool call ("[tool
 * call failed] grep: The user has specified a rule … [{"permission":…}]") is one plain line — who
 * could not do what — with the raw text (rulesets, home and temp paths) behind Technical details.
 */
function HelperReply({ who, text, ok, citations }: { who: string; text: string; ok: boolean; citations: ChatCitations | undefined }): React.ReactElement {
  const split = useMemo(() => splitToolFailures(text), [text]);
  const failed = split.failures.length > 0 ? (
    <div data-testid="session-tool-failure" className="wk-session-tool-failures">
      {/* One line per distinct fact (two identical refusals read once). */}
      {[...new Set(split.failures.map((f) => `${who} couldn’t ${f.verb}: ${f.why}.`))].map((line) => (
        <p key={line} className="wk-session-grey wk-session-tool-failure">{line}</p>
      ))}
      <TechDetails data-testid="session-tool-failure-detail" text={split.failures.map((f) => f.raw)} />
    </div>
  ) : null;
  return (
    <div className={`wk-session-text${ok ? '' : ' wk-session-grey'}`}>
      {split.text !== '' && <Markdown marks={citationMarks(citations)}>{split.text}</Markdown>}
      {failed}
      {/* The daemon's citation verdicts: one quiet count line; the flagged list opens under it (the
          marks on the text above stay where they sit). */}
      {citations !== undefined && citations.items.length > 0 && (
        <details data-testid="seat-citations-details" className="wk-tech-details wk-session-citations">
          <summary data-testid="seat-citations-toggle" className="wk-tech-details-summary">Citations: {citationLabel(citations)}</summary>
          <CitationStrip citations={citations} />
        </details>
      )}
    </div>
  );
}

/** A4 (DES-CHAT-ARTIFACTS-001 §7): a proposal's slot under its card — what the run its Go started made (the run's own
 *  `RunArtifacts`, the one renderer), or, for an older attempt at an artifact a newer slot shows, one line. */
function ProposalSlotView({ slot, sessionId }: { slot: ProposalSlot; sessionId: string }): React.ReactElement | null {
  if (slot.older) return <p data-testid="proposal-slot-older" data-run-id={slot.run.session.id} className="wk-session-grey wk-proposal-slot-line">{olderSlotLine(slot.run)}</p>;
  return <ProposalSlotArtifacts run={slot.run} sessionId={sessionId} />;
}

/** The slot's renderer, with the run's chain (a walkthrough step is the chain's, as in the run block: review r1). */
function ProposalSlotArtifacts({ run, sessionId }: { run: RunView; sessionId: string }): React.ReactElement | null {
  const { chain } = useRunChain(run);
  return (
    <RunArtifacts view={run} composerKey={sessionId} chain={chain} only="made"
      frame={(_who, _suffix, cards) => <div data-testid="proposal-slot" data-run-id={run.session.id} className="wk-proposal-slot">{cards}</div>} />
  );
}

/** ASK-S2 (§4.7): the ask path's Continue in Build card, in the thread where the proposal landed —
 *  the run's own block stays hidden until the work is accepted (rule 3). */
function AskProposalBlock({ view, ask, onBringBack }: { view: RunView; ask: AskProposal; onBringBack: () => void }): React.ReactElement {
  const { chain } = useRunChain(view);
  return (
    <div data-testid="session-ask-proposal" data-run-id={view.session.id} data-proposal-id={ask.proposalId} data-first-creator={ask.firstCreator ? 'true' : 'false'} className="wk-session-ask-proposal">
      {/* A re-proposal is a new row: the card's own state (Not now, the confirm) starts over with it. */}
      <ProposalCard key={`${ask.proposalId}:${ask.at}`} view={view} chain={chain} ask={ask} onBringBack={onBringBack} />
    </div>
  );
}

/** DC-S6: the decisions crew recorded from one operator turn, live or from the transcript. */
function TurnDecisions({ chatId, turnId, navigate }: { chatId: string; turnId: string; navigate: Navigate }): React.ReactElement | null {
  const ids = useDecisionsStore((s) => s.byTurn[turnKey(chatId, turnId)]);
  const byId = useDecisionsStore((s) => s.byId);
  const decisions = useMemo(() => (ids ?? []).map((id) => byId[id]).filter((d): d is DecisionView => d !== undefined), [ids, byId]);
  if (decisions.length === 0) return null;
  return <DecisionLine decisions={decisions} navigate={navigate} />;
}

/** The run's block in the thread is its conversation (DES-CHAT-NATIVE-RUN): see RunConversation. */
export { RunBlock };

/**
 * The session composer while a decision is docked (operator 2026-10-27): the reply box answers the decision through
 * its note choice, or asks a separate question — the draft's intent picks which (the platform's prompt routing; none
 * on today's crew, so it replies, and says so), and one click on the switch overrides it for that draft.
 */
/** Keeps one run's team record folded while the thread shows the job it belongs to (its ticks read it). */
function TrackTeamFold({ runId }: { runId: string }): null {
  useTeamFold(runId);
  return null;
}

/**
 * The composer while a job's reply binds it (the thread's and full screen's chat drawer alike): "Answering: …" with ×,
 * and Send hands the typed words alone to the job, only while its target is what the binding was made on and its
 * reply can still be pressed. A refused Send keeps the words in the box and says why.
 */
function JobBoundComposer({ binding, composerProps, className }: {
  binding: NonNullable<ReturnType<typeof useJobBinding.getState>['binding']>;
  composerProps: React.ComponentProps<typeof Composer>;
  className: string;
}): React.ReactElement {
  const [refused, setRefused] = useState<string | null>(null);
  const leave = (): void => { useJobBinding.getState().clear(); setRefused(null); };
  // A binding is made by a press in the passage: the box it becomes takes the caret (it is a new box).
  const box = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { box.current?.focus(); setRefused(null); }, [binding.replyKey]);
  return (
    <Composer {...composerProps} inputRef={box} answerOnly answerOptional={binding.optional === true} placeholder={binding.placeholder}
      footer={(
        <p data-testid="job-binding" role="note" className="wk-composer-hint wk-reply-switch">
          {/* One stable polite region: a refused Send is announced, not only drawn. */}
          <span role="status" aria-live="polite" className="wk-reply-why">{refused !== null && <span data-testid="job-binding-moved">{refused} · </span>}</span>
          <span data-testid="job-binding-label">{binding.label}{binding.optional === true ? ' (words optional)' : ''}</span>{' '}
          <button type="button" data-testid="job-binding-leave" aria-label="Stop answering the job" onClick={leave} className="wk-reply-flip">×</button>
        </p>
      )}
      onSend={(text) => {
        if (binding.current() !== binding.instance) {
          setRefused('Not sent: the job changed since you began. Read it, then answer again, or leave with ×');
          return;
        }
        if (!binding.send(text)) {
          setRefused('Not sent: the job can’t take this answer now. Read it, then answer again, or leave with ×');
          return;
        }
        setRefused(null);
        composerProps.setText?.('');
        useJobBinding.getState().clear(binding.replyKey);
      }}
      className={className} />
  );
}

function DockedComposer({ reply, docked, composerProps, who }: {
  reply: DockReply | null;
  /** A decision is docked: with no note choice to reply through, the box says plainly that Send asks separately. */
  docked: boolean;
  composerProps: React.ComponentProps<typeof Composer>;
  who: string | null;
}): React.ReactElement {
  const router = useDraftRouter();
  const { route, flip } = useReplyRoute(reply === null ? '' : composerProps.text ?? '', router);
  // studio#992 (xreview r1): a note an Undo handed back returns to the box while it is empty (never over a new draft).
  const restoreKey = reply?.restoreKey ?? null;
  const restored = useUndoQueue((s) => (restoreKey === null ? '' : s.restoredNotes[restoreKey] ?? ''));
  const setText = composerProps.setText;
  const empty = (composerProps.text ?? '').trim() === '';
  useEffect(() => {
    if (restoreKey === null || restored === '' || !empty) return;
    setText?.(takeRestoredNote(restoreKey));
  }, [restoreKey, restored, empty, setText]);
  // studio#992 (xreview r2): the decision instance the draft was begun under. A draft started at another instance (or
  // before this decision opened) is not sent to it by one Send: the box says so, and the next Send is the person's own.
  const bound = useRef<string | null>(null);
  useEffect(() => {
    if (empty) bound.current = reply?.instance ?? null;
  }, [empty, reply?.instance]);
  // The draft a Send was held back for: the box says why while it still holds that text.
  const [movedFor, setMovedFor] = useState<string | null>(null);
  const moved = movedFor !== null && movedFor === (composerProps.text ?? '');
  // DES-CATALOG-002 §2.4: a job's reply that takes words (Change, a typed answer) binds this box, one at a time. An
  // explicit job binding (a press in the passage) is the box's destination, ahead of any docked note reply.
  const jobBinding = useJobBinding((s) => (s.binding !== null && s.binding.sessionId === composerProps.composerKey ? s.binding : null));
  if (jobBinding !== null) return <JobBoundComposer binding={jobBinding} composerProps={composerProps} className="wk-session-composer" />;
  if (reply === null && docked) {
    // The docked decision takes no note (a hand-over, a plan, a question from a run): Send asks a separate question.
    return (
      <Composer {...composerProps} placeholder="Ask a separate question about this job…"
        footer={<p data-testid="session-reply-switch" data-to="ask" data-why="no-note" role="note" className="wk-composer-hint wk-reply-switch"><span data-testid="session-reply-dest">Send asks a separate question</span></p>}
        className="wk-session-composer" />
    );
  }
  if (reply === null) return <Composer {...composerProps} className="wk-session-composer" />;
  const words = switchWords(route, reply.label);
  const footer = (
    <p data-testid="session-reply-switch" data-to={route.to} data-why={route.why} role="note" className="wk-composer-hint wk-reply-switch">
      {moved && <span data-testid="session-reply-moved" className="wk-reply-why">Not sent: this decision changed since you began typing. Read it, then Send again. · </span>}
      <span data-testid="session-reply-dest">{words.dest}</span>
      {words.why !== null && <span className="wk-reply-why"> · {words.why}</span>}
      {' · '}
      <button type="button" data-testid="session-reply-flip" onClick={flip} className="wk-reply-flip">{words.flip}</button>
    </p>
  );
  return (
    <Composer
      {...composerProps}
      placeholder={reply.placeholder ?? `Or tell ${who ?? 'the job'} what to do…`}
      footer={footer}
      onSend={(text, opts) => {
        // A raw choice (the plan gate's note) takes what the person typed, never the about chips' context.
        if (route.to === 'reply') {
          if (reply.instance !== undefined && bound.current !== reply.instance) {
            bound.current = reply.instance;
            // Composer clears its box after a send: put the draft back so nothing the person typed is lost.
            const keep = composerProps.text ?? text;
            setMovedFor(keep);
            queueMicrotask(() => composerProps.setText?.(keep));
            return;
          }
          reply.send(reply.raw === true ? (composerProps.text ?? text) : text);
        } else composerProps.onSend(text, opts);
      }}
      className="wk-session-composer"
    />
  );
}

/** One tick of a job's history. A Not now whose job was moved to a new chat (F39/F41) says where it went instead of
 *  "You chose Not now". */
function JobTickLine({ text, at, notNowPid }: { text: string; at: number; notNowPid: string | undefined }): React.ReactElement {
  const moved = useJobMoves((s) => (notNowPid === undefined ? null : moveOf(s.moves, notNowPid)));
  const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // The way there is the passage's own "Open it" (one link per move, pi r7).
  return <p data-testid="job-tick" {...(moved !== null ? { 'data-moved': 'true' } : {})} className="wk-pass-tick">{moved !== null ? `You moved this job to ${moved.where}` : text} · {time}</p>;
}
