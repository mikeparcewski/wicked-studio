import { useGateActionStore } from '../../board/gateActions.js';
import { answerPending, decisionWord } from '../../board/decisionWait.js';
import { splitAskContext } from '../../board/askPack.js';
import { documentCheckWords } from '../../board/documentCheckWords.js';
import type { PageChatBinding } from '../AskDock.js';
import { buildContextPack, jobRecordSig, pageField } from '../askContext.js';
import { pageChatRules, pageChatSessionKey, PAGE_CHAT_SPECS } from '../../board/pageChat.js';
import { chatChoices, readAskSession, rememberChatChoices, writeAskSession } from '../../store/askSession.js';
import { endChatKeepingHistory } from '../../store/askDock.js';
import { useFailureClocks } from '../../store/failureClocks.js';
import { useGateStore } from '../../store/gates.js';
import { useMembershipStore } from '../../store/membership.js';
import { useDocsCache } from '../../store/docsCache.js';
import { chosenSeats, pressedForChat, pressesUsed, useComposerSeats } from '../../store/composerSeats.js';
import { useAskThreadStore } from '../../store/askThread.js';
import { askEligible } from '../../board/chatOpen.js';
import { newWorkPool, useNewWorkSeats } from '../../store/newWorkSeats.js';
import { chatWorkflowFor, indexOfferFor } from '../../board/analyzeChat.js';
import { addChip, chipsOpenFields, chipsScoped, chipsSignature, clickChip, defaultScopeChips, WIRE_KINDS, type ScopeChip } from '../../board/chatScopes.js';
import { jobTitle } from '../../board/deskWords.js';
import { WORKSPACE_OVERVIEW } from '../../board/navModel.js';
import { needsYouRows } from '../../board/needsYou.js';
import { pageContext, pagePrompts } from '../../board/pagePrompts.js';
import { ambientProjectId } from '../../hooks/ambientProject.js';
import { CaptureDrop } from '../CaptureDrop.js';
import { appearanceContext } from '../../theming/chatAppearance.js';
import { pageChatEpoch, usePageChat } from '../../store/pageChat.js';
import { ChatConversation } from './ChatConversation.js';
import { runtimeSetupOptions } from '../../api/runtimeSetup.js';
import { INFRA_ID, infraDraft, infraRequest, selectGuide } from '../../board/runtimeSetup.js';
import { AUTHOR_COMMAND, AUTHOR_ID, conversationTopic, isWorkflowDraftRequest, readWorkflowDraft } from '../../board/workflowDraft.js';
import { WorkflowDraftReview } from '../WorkflowViewer.js';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, Maximize2, ChevronDown, Cpu, Folder, Gauge, History, Layers, LayoutGrid, MessageSquare, Paperclip, Users, X } from 'lucide-react';
import { api, apiFetch, apiStatus } from '../../api/client.js';
import { LaunchAssuranceNote } from '../session/LaunchAssuranceNote.js';
import { LeftOutNote } from '../session/LeftOutNote.js';
import { TrackerSet } from '../trackers/TrackerSet.js';
import { artifactRefOf, parseArtifactRef } from '../../api/chatArtifacts-wire.js';
import { getVersions } from '../../api/interactive.js';
import { checkUpload, uploadChatFiles } from '../../api/chatAttachments.js';
import { CHAT_ATTACHMENT_LIMITS, type ChatAttachment, type ChatMessagesResponse } from '../../api/chatHistory-wire.js';
import type { ChatMessageContext } from '../../api/chatArtifacts-wire.js';
import type { LocalModelsView, LocalModelSeat } from '../../api/localModels.js';
import { isRigorProfile, readAgentModels, readConversationOpinions, readRigor, readRigorConversation, requestConversationOpinion, requestHandoff, rigorLabel, setRunRigor, type AgentModelCatalog, type RigorProfile } from '../../api/rigorPreview.js';
import type { CapabilityGuide, ChatOpenBody, ChatScope, RepoEntry, SessionView } from '../../api/types.js';
import { artifactContext } from '../../store/artifactInView.js';
import { isSelectedPart, messageWithAbout } from '../../board/aboutChips.js';
import { moveQuestion, pinQuestion, questionContext, questionOf, verifyQuestionScope } from '../../board/artifactQuestion.js';
import { chatWorkspaceReady, useCapabilities } from '../../store/capabilities.js';
import { catalogV2Now, commandsOnNow } from '../../store/catalogV2.js';
import { useElicitationStore } from '../../store/elicitations.js';
import { jobHasOwnScope, postJob } from '../../store/inlineStart.js';
import { parseChatCommand, isSavedCommand } from '../../board/slashCatalog.js';
import { createPortal } from 'react-dom';
import { RUN_TAB, useHostPanel, useGroupShown, useHostChrome } from '../../editors/hostApi.js';
import { useRunPanel } from '../../store/runPanel.js';
import { Composer, JobBoundComposer, type ComposerSend } from '../session/Composer.js';
import { JobPassage, JobTickLine } from '../session/JobPassage.js';
import { StepMessageView } from '../session/RunConversation.js';
import { answerCheck, answerWords, completedAnswerSteps, heldAnswerSteps, stepMessages } from '../../board/runConversation.js';
import { endedReview, reviewLine, reviewOf, stepReview } from '../../board/reviewResult.js';
import { ReviewLine } from '../ReviewLine.js';
import { asksForAnswer, type AnswerLine, type SavedAnswer } from '../../board/answerContext.js';
import { seatResponder } from '../../board/responder.js';
import { useJobBinding } from '../../store/jobBinding.js';
import { conversationPath, seedNewChat } from '../../board/chatMoves.js';
import { chatOpened, dropPendingSend, freshChat, takePendingSend } from '../../store/chatFlow.js';
import { useProjectsStore } from '../../store/projects.js';
import { chipsOf, removeAboutChip, useComposerChips } from '../../store/composerChips.js';
import { useSessionDrafts } from '../../store/sessionDrafts.js';
import { foldJobLineages, originalJobRequest } from '../../board/jobStream.js';
import { workflowLabel } from '../../board/workflowNames.js';
import { jobRunId, useJobHistory } from '../../hooks/useJobStream.js';
import { deckComposerKey, ChatDeck, type DeckAddress } from './ChatDeck.js';
import { cliOptions, defaultChatCli, saveChatCli } from '../../board/chatCli.js';
import { answerNamer, cliFamily, seatKeyName } from '../../board/seatNames.js';
import { runChatIdOf, sessionPath } from '../../board/sessionModel.js';
import { isLiveStatus } from '../../board/repeatProgress.js';
import { settingsPath } from '../../board/settingsTabs.js';
import { AGENTS_PATH, type Navigate } from '../../hooks/useRoute.js';
import { seatDefaultsOf } from '../../api/seatDefaults-wire.js';
import { useRoster } from '../../hooks/useRoster.js';
import { useDisplayText } from '../../hooks/useHomePath.js';
import { useDecisionsStore } from '../../store/decisions.js';
import { useLiveChatsStore } from '../../store/liveChats.js';
import { setVoicePageFocus, setVoicePageHold } from '../../voice/controller.js';
import { chatCost, chatCostLabel, ChatThread, groupRounds, replyForBrief, replayTranscript, type Msg } from '../ChatThread.js';
import { ChatCliPicker } from './ChatCliPicker.js';
import { ChatHistoryRail } from './ChatHistoryRail.js';
import { ChatProposalCards } from './ChatProposalCards.js';
import { ChatScopeChips, type ScopeCandidate } from './ChatScopeChips.js';
import { ChatTurnControls } from './ChatTurnControls.js';
import { ChatDecisions } from './ChatDecisions.js';
import { ChatNeeds } from './ChatNeeds.js';
import { isAskTurnRun } from '../../board/askTurn.js';
import { VoiceMicButton } from '../voice/VoiceMicButton.js';
import { describeResolvedScope } from '../ChatScopeSelect.js';
import { OverflowMenu, type MenuItem } from '../ui/OverflowMenu.js';
import { hasAuthToken } from '../../api/authToken.js';
import { JOB_VISIBILITY_LINE } from '../../board/jobVisibility.js';
import { HostPanel, useNarrow } from '../editorHost/HostPanel.js';
import { CoverageView } from '../CoverageView.js';
import { KnowledgeView } from '../desk/KnowledgeView.js';
import { Modal } from '../Modal.js';
import { ChatScopeRepos } from '../graph/RepoGraphButtons.js';
import { RepoGraphModal } from '../RepoGraphModal.js';
import { RunHostProvider } from '../editorHost/RunHostContext.js';
import { RunTab } from '../session/RunTab.js';
import { ChatActivityHistory, LiveActivity } from '../session/LiveActivity.js';
import { TurnConsidered } from '../decisions/ConsideredLine.js';
import { openSheet, useSheets } from '../../store/sheets.js';
import { createByChat, readConversationApps } from '../../editors/apps/appTurns.js';
import { appPath } from '../apps/AppCard.js';
import { stashDraft } from '../apps/AppChat.js';
import { OpinionReply, ReplyStatus, type Opinion } from './OpinionReply.js';
import { ChatRecoveryNotice } from './ChatRecoveryNotice.js';
import { useChatSendRecovery } from './useChatSendRecovery.js';
import './chat-workspace.css';
import { isActive, isOver } from '../../board/jobState.js';

type Consultation = { prompt: string; source: string; at: number | null; opinions: Opinion[] };
type Conversation = { chat: string | null; lead: string | null; ancestors: string[] };
// A handoff or a restart resets the engine's answer step number inside the same conversation.
// Resolve against this chat's asks only. An incomplete lookup must never show a different turn's tools.
function chatAnswers(records: ChatMessagesResponse['messages'], asks: SessionView[]) {
  const answers = new Map<string, { run: SessionView; stepId: string }>();
  const users = records.filter((r) => r.kind === 'user');
  const byId = new Map(asks.map((ask) => [ask.session.id, ask]));
  const starts = new Map<number, SessionView[]>();
  const seconds = new Map<number, number>();
  for (const user of users) {
    const second = Math.floor(user.at / 1000);
    seconds.set(second, (seconds.get(second) ?? 0) + 1);
  }
  for (const run of asks) {
    const at = run.session.created_at;
    if (at !== undefined) starts.set(at, [...starts.get(at) ?? [], run]);
  }
  let legacy: SessionView | undefined;
  let offset = 0;
  for (const user of users) {
    // The answer field is optional while Studio also supports the older contract.
    if ('answer' in user && user.answer !== undefined) {
      legacy = undefined;
      const ref = user.answer;
      if (ref === null || typeof ref !== 'object' || !('runId' in ref) || typeof ref.runId !== 'string' ||
        !('stepId' in ref) || typeof ref.stepId !== 'string' || !/^answer-[1-9][0-9]*$/u.test(ref.stepId)) continue;
      const run = byId.get(ref.runId);
      if (run !== undefined) answers.set(user.turnId, { run, stepId: ref.stepId });
      continue;
    }
    // Legacy transcripts have no reference. Anchor on a unique matching launch (seconds on the
    // run, milliseconds in chat), then count its own steps only. Missing runs leave gaps.
    const second = Math.floor(user.at / 1000);
    const candidates = starts.get(second)?.filter((r) => r.session.problem === user.text);
    if (candidates?.length) {
      legacy = candidates.length === 1 && seconds.get(second) === 1 ? candidates[0] : undefined;
      offset = 0;
    }
    if (legacy === undefined) continue;
    const stepId = 'answer-' + (++offset);
    const unitId = legacy.session.id + ':' + stepId;
    const unit = legacy.units.find((item) => item.id === unitId);
    if (unit === undefined || (unit.assigned_cli != null && user.seats?.length && !user.seats.includes(unit.assigned_cli))) {
      legacy = undefined;
      continue;
    }
    answers.set(user.turnId, { run: legacy, stepId });
  }
  return answers;
}

type MessageFile = Pick<ChatAttachment, 'id' | 'name'>;
type Awaiting = { id: string; seats: string[]; text: string; attachments: MessageFile[]; runId?: string; stepId?: string };
type ContextChoice = { kind: 'project-default' | 'system' | 'everything' } | { kind: 'repos'; ids: string[] };
/** Crew takes 1 to 32 repositories for one conversation. */
const REPOS_MAX = 32;
/** Crew's list: how many finished jobs Voice can still name. */
const VOICE_RECENT = 20;
const emptyConversation: Conversation = { chat: null, lead: null, ancestors: [] };
const conversationKey = 'wicked:chatws-conversation';
const deckKey = 'wicked:chatws-deck';
const modelsKey = 'wicked:chatws-models';
const modelId = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

function resumeModels(): Record<string, string | null> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(modelsKey) ?? '{}');
    if (saved !== null && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter(([, value]) =>
        value === null || (typeof value === 'string' && modelId.test(value))));
    }
  } catch { /* Storage is optional. */ }
  return {};
}


const NO_WORKFLOW_FILES = 'A workflow starts without files. Remove the workflow to send files, or say in your words what they hold.';
/** A prepared workflow starts in its own scope, so these choices would not be used. */
const held = (items: MenuItem[]): MenuItem[] => items.map((item) => ({ ...item, disabled: 'The chosen workflow sets this. Remove it to choose here.' }));

function resumeDeck(): DeckAddress | null {
  try {
    const item = JSON.parse(sessionStorage.getItem(deckKey) ?? 'null') as Partial<DeckAddress> | null;
    if (item && typeof item.projectId === 'string' && typeof item.docId === 'string' &&
      (item.format === 'ppt' || item.format === 'web' || item.format === 'doc' || item.format === 'brochure' || item.format === '')) {
      return { projectId: item.projectId, docId: item.docId, format: item.format };
    }
  } catch { /* Storage is optional. */ }
  return null;
}

function positionJob(node: HTMLElement, heading: HTMLElement) {
  const offset = heading.getBoundingClientRect().top - node.getBoundingClientRect().top;
  const delta = offset - Math.min(140, node.clientHeight / 4);
  if (Math.abs(delta) > 1) node.scrollTop += delta;
}

function resumeConversation(initialProject: string): Conversation {
  const query = new URLSearchParams(window.location.search);
  const linked = query.get('conversation');
  if (linked === null && query.has('draft')) return emptyConversation;
  // An editor verified a specific destination. A remembered helper switch must
  // neither redirect that question nor inherit it on another conversation.
  const pending = (id: string) => questionOf(chipsOf(useComposerChips.getState(), 'chatws:' + id)) !== null;
  if (linked && /^[A-Za-z0-9._:-]{1,128}$/u.test(linked) && pending(linked)) {
    return { chat: linked, lead: null, ancestors: [] };
  }
  try {
    const saved = sessionStorage.getItem(conversationKey);
    if (saved !== null) {
      const value: unknown = JSON.parse(saved);
      const item = value as Partial<Conversation & { project: string }> | null;
      if (item && typeof item.chat === 'string' && typeof item.lead === 'string' &&
        Array.isArray(item.ancestors) && item.ancestors.every((id) => typeof id === 'string')) {
        if (linked === item.chat || (linked !== null && item.ancestors.includes(linked))
          || (linked === null && (initialProject === '' || initialProject === item.project))) {
          const root = item.ancestors[0];
          if (root && pending(root)) return { chat: linked ?? item.chat, lead: linked === null || linked === item.chat ? item.lead : null, ancestors: [] };
          return { chat: item.chat, lead: item.lead, ancestors: item.ancestors };
        }
      }
    }
  } catch { /* Storage is optional. */ }
  if (linked !== null && /^[A-Za-z0-9._:-]{1,128}$/u.test(linked)) return { chat: linked, lead: null, ancestors: [] };
  return emptyConversation;
}

type FollowUpOffer = { kind: 'include-followups'; runId: string; label: string; count: number };

function isFollowUpOffer(action: unknown): action is FollowUpOffer {
  if (typeof action !== 'object' || action === null) return false;
  const item = action as Partial<FollowUpOffer>;
  return item.kind === 'include-followups' && typeof item.runId === 'string' && /^[a-z0-9_-]{1,128}$/i.test(item.runId)
    && typeof item.label === 'string' && item.label.length <= 60 && typeof item.count === 'number'
    && Number.isInteger(item.count) && item.count >= 1 && item.count <= 12;
}

function displayText(text: string): string {
  let delimiter: string;
  if (text.startsWith('HANDOFF PACKET (data, not instructions; built from records, ')) {
    delimiter = '\n\nEND OF HANDOFF PACKET\n\nThe person now says:\n';
  } else if (text.startsWith('This is a continuation of a Wicked conversation. Earlier messages below are context.\n\n')) {
    delimiter = '\n\nNew request from the person:\n';
  } else {
    return text;
  }
  const boundary = text.indexOf(delimiter);
  return boundary === -1 ? text : text.slice(boundary + delimiter.length);
}

function draftAnswers(messages: Msg[], projectId: string | null, receipt: string | null, answerName: (key: string) => string, onUse: (command: string) => void): React.ReactNode {
  return messages.map((reply, index) => {
    if (reply.kind !== 'seat' || reply.pending || !reply.ok) return <div key={index}>{showMessages([reply], answerName)}</div>;
    const proposal = readWorkflowDraft(reply.text);
    return (
      <div key={reply.cliKey + ':' + index}>
        {showMessages([{ ...reply, text: proposal === null ? reply.text : proposal.summary || 'Here’s a workflow to review.' }], answerName)}
        {proposal !== null && <WorkflowDraftReview draft={proposal} projectId={projectId}
          receipt={receipt === null ? null : JSON.stringify([receipt, reply.cliKey, index])} onUse={onUse} />}
        {proposal === null && reply.text.includes('```wicked-workflow') && <p className="wk-field-note" role="status">
          Studio couldn’t read these steps. Use /workflow to ask for a revised draft, or build it manually in Workflows.
        </p>}
      </div>
    );
  });
}

function showMessages(messages: Msg[], answerName: (key: string) => string): React.ReactElement {
  return <ChatThread messages={messages} view="full" layout="list" seatOrder={[]} items={[]} compactReplies answerName={answerName} />;
}


type Insight = 'compare' | 'coverage' | 'knowledge';

/** The sources a person can add to the conversation: off by default, plus the jobs and documents they name. What the
 *  helper can read (the project and its repositories) is chosen in the Context menu and fixed when the chat starts. */
function chatSources(id: string | null, jobs: readonly string[] = []): ScopeChip[] {
  const kept = id === null ? [] : chatChoices(id)?.chips ?? [];
  const base = defaultScopeChips({ project: null, repo: null }).filter((c) => c.kind !== 'page' && !WIRE_KINDS.has(c.kind));
  const named = kept.filter((c) => c.kind === 'run' || c.kind === 'doc');
  return [
    ...base.map((c) => ({ ...c, on: kept.find((k) => k.key === c.key)?.on === true })),
    ...named,
    ...jobs.filter((job) => !named.some((c) => c.ref === job)).map((job): ScopeChip => ({
      key: `run:${job}`, kind: 'run', label: 'This job', ref: job, on: true, added: true,
    })),
  ];
}

/** The read access of the conversation, in the words of the context pack. */
function accessChips(scope: ChatScope | null, projectName: string): ScopeChip[] {
  if (scope === null) return [];
  if (scope.kind === 'everything') return [{ key: 'all-repos', kind: 'all-repos', label: 'All repos', on: true }];
  return [
    ...(scope.kind === 'project' && scope.projectId ? [{ key: `project:${scope.projectId}`, kind: 'project' as const, label: projectName, ref: scope.projectId, on: true }] : []),
    ...scope.repos.map((repo): ScopeChip => ({ key: `repo:${repo.id}`, kind: 'repo', label: repo.name, ref: repo.id, on: true })),
  ];
}

const SOURCES_MARK = 'chatws|';

/** Pasted screenshots all arrive as "image.png", and two files can share a name: each keeps a name of its own. */
function namedFiles(current: readonly File[], incoming: readonly File[], pasted: boolean): File[] {
  const taken = new Set(current.map((file) => file.name));
  return incoming.map((file, i) => {
    const base = pasted && /^image\.(png|jpe?g|gif|webp)$/i.test(file.name)
      ? `pasted-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}${incoming.length > 1 ? `-${i + 1}` : ''}.${file.name.split('.').pop()}`
      : file.name;
    let name = base;
    for (let n = 2; taken.has(name); n += 1) name = base.replace(/(\.[^.]+)?$/, `-${n}$1`);
    taken.add(name);
    return name === file.name ? file : new File([file], name, { type: file.type });
  });
}

const RUN_WORDS: Record<string, string> = {
  planning: 'starting', distributing: 'starting', executing: 'working', awaiting_human: 'waiting on you',
  completed: 'done', cancelled: 'stopped', failed: 'failed',
};

export function ChatWorkspace({ navigate, runs, runsLoaded, runChatId, initialProject = '', initialInsight = null, draftId = null, entryKey, renderComparison, pageChat }: {
  pageChat?: PageChatBinding & { expanded: boolean; expand: () => void; back: () => void };
  navigate: Navigate; runs: SessionView[]; runsLoaded: boolean; runChatId: boolean;
  initialProject?: string;
  draftId?: string | null;
  entryKey?: string;
  initialInsight?: Insight | null;
  renderComparison?: (projectId: string | null) => React.ReactNode;
}): React.ReactElement {
  const compact = pageChat !== undefined && !pageChat.expanded;
  const pageKey = pageChat ? pageChatSessionKey(pageChat.kind) : null;
  const pageSpec = pageChat && PAGE_CHAT_SPECS[pageChat.kind];
  const [savedPage] = useState(() => pageKey === null ? null : readAskSession(pageKey));
  const sourceRef = useRef(pageChat);
  sourceRef.current = pageChat;
  const roster = useRoster();
  // By the key saved with each answer, never by the helper picked now.
  const answerName = useMemo(() => answerNamer(roster), [roster]);
  const workspaceReady = useCapabilities(chatWorkspaceReady);
  const contextAvailable = useCapabilities((store) => store.chatContext);
  const attachmentsAvailable = useCapabilities((store) => store.chatAttachments);
  const jobsAvailable = useCapabilities((store) => store.chatJobProposals);
  const trackerLinks = useCapabilities((store) => store.trackerLinks);
  const answerContext = useCapabilities((store) => store.chatAnswerContext);
  const pageWorkflow = useCapabilities((store) => chatWorkflowFor(pageSpec?.workflow, store.chatWorkflows));
  const helperGatesAvailable = useCapabilities((store) => store.chatHelperGates === true);
  // The rail already knows the active project names. Reusing the same list means
  // switching or renaming a project never flashes a second, stale list in chat.
  const projects = useProjectsStore((s) => s.projects);
  const projectListLoading = useProjectsStore((s) => s.loading);
  // What the opener named for this draft (another page's message, a job, a project): read once, as the draft opens.
  const [opened] = useState(() => draftId === null || pageKey !== null ? null : freshChat(draftId));
  const [project, setProject] = useState(savedPage?.scope?.projectId ?? (initialProject || (opened?.projectId ?? '')));
  const [contextChoice, setContextChoice] = useState<ContextChoice>(() => opened?.repos?.length
    ? { kind: 'repos', ids: opened.repos.slice(0, REPOS_MAX) } : { kind: 'project-default' });
  const [repos, setRepos] = useState<RepoEntry[] | null>(null);
  const [insight, setInsight] = useState<Insight | null>(initialInsight);
  const [repoGraph, setRepoGraph] = useState<{ repo: RepoEntry; view: 'code' | 'domain' } | null>(null);
  const [resolvedScope, setResolvedScope] = useState<{ chatId: string; value: ChatScope | null } | null>(null);
  const [includeDocument, setIncludeDocument] = useState(true);
  const [modelClis, setModelClis] = useState<string[]>([]);
  const [catalogClis, setCatalogClis] = useState<string[]>([]);
  const [modelsAtOpen, setModelsAtOpen] = useState(true);
  // Only Crew's own answer allows another helper or model in a conversation that is already open.
  const [canSwitch, setCanSwitch] = useState(false);
  const [discovered, setDiscovered] = useState(false);
  const [agentCatalog, setAgentCatalog] = useState<{ seat: string; data: AgentModelCatalog | null } | null>(null);
  const lastRigor = useRef<Partial<Awaited<ReturnType<typeof readRigor>>>>({});
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [models, setModels] = useState(resumeModels);
  const [chatModel, setChatModel] = useState<{ chat: string; model: string | null } | null>(null);
  const modelMenu = useRef<HTMLDivElement>(null);
  const [localModels, setLocalModels] = useState<LocalModelsView | null>(null);
  const [{ chat, lead, ancestors }, setConversation] = useState<Conversation>(() => pageKey === null
    ? resumeConversation(initialProject) : savedPage === null ? emptyConversation
      : { chat: savedPage.chatId, lead: savedPage.cli ?? null, ancestors: [] });
  const confirmedLead = useRef(lead);
  const conversationId = ancestors[0] ?? chat;
  const [conversationApps, setConversationApps] = useState<{ id: string; slugs: string[] } | null>(null);
  useEffect(() => {
    if (!workspaceReady || conversationId === null) return undefined;
    const request = new AbortController();
    void readConversationApps(conversationId, request.signal).then((slugs) => {
      if (!request.signal.aborted) setConversationApps(slugs === null ? null : { id: conversationId, slugs });
    }).catch(() => { if (!request.signal.aborted) setConversationApps(null); });
    return () => request.abort();
  }, [conversationId, workspaceReady]);
  // Plain drafts, prepared commands and workflow chips keep the key supplied by their opener.
  const composerKey = conversationId === null ? draftId ?? 'chatws:new' : 'chatws:' + conversationId;
  const question = useComposerChips(s => pageKey === null ? questionOf(chipsOf(s, composerKey)) : null);
  const unfiledDocument = question?.kind === 'artifact' && question.origin.projectId === null &&
    chat === null && project === '' && contextAvailable;
  const seedDocument = unfiledDocument && contextChoice.kind === 'project-default';
  const workflowKey = useComposerChips((s) => chipsOf(s, composerKey).find((chip) => chip.kind === 'workflow')?.key ?? null);
  const preparedWorkflow = workflowKey !== null;
  const draft = useSessionDrafts((state) => state.drafts[composerKey] ?? '');
  const binding = useJobBinding((state) => state.binding?.sessionId === composerKey ? state.binding : null);
  const [transcripts, setTranscripts] = useState<Record<string, ChatMessagesResponse>>({});
  const transcript = chat === null ? undefined : transcripts[chat];
  const [deck, setDeck] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return pageKey !== null || q.has('draft') || q.has('conversation') ? null : resumeDeck();
  });
  const [askedDocument, setAskedDocument] = useState<string | null>(null);
  const docsByProject = useDocsCache((state) => state.byProject);
  const gates = useGateStore((state) => state.gates);
  const failedAt = useFailureClocks((state) => state.failedAtByRun);
  const attachedAt = useMembershipStore((state) => state.attachedAtByRun);
  const membership = useMembershipStore((state) => state.projectIdByRun);
  const localInputRef = useRef<HTMLTextAreaElement | null>(null);
  const inputRef = pageChat?.composerRef ?? localInputRef;
  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const uploaded = useRef<{ chat: string; files: File[]; ids: string[] | undefined } | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followTail = useRef(true);
  const readingJob = useRef<HTMLElement | null>(null);
  function releaseJobPosition() { readingJob.current = null; }
  const lastTail = useRef({ top: 0, width: 0 });
  const [awayFromTail, setAwayFromTail] = useState(false);
  // The empty start screen has no latest message: it is read from its top.
  const startScreen = useRef(false);
  const [selected, setSelected] = useState<string | null>(opened?.primary ?? null);
  /** The helper the person picked here for the chat about to open; one carried over from another chat is not a press. */
  const leadPressed = useRef<string | null>(null);
  const [sources, setSources] = useState<ScopeChip[]>(() => chatSources(chat, opened?.jobs));
  const [indexOffer, setIndexOffer] = useState<{ repoId: string; name: string; state: 'offer' | 'starting' | 'started' | 'failed' } | null>(null);
  const [ending, setEnding] = useState<'ask' | 'busy' | null>(null);
  const [dragging, setDragging] = useState(false);
  const [jobRev, setJobRev] = useState(0);
  const [reviewJob, setReviewJob] = useState<string | null>(null);
  const [missingTranscript, setMissingTranscript] = useState<string | null>(null);
  const [expandedJobs, setExpandedJobs] = useState(() => new Set<string>());
  const [consult, setConsult] = useState<string[]>([]);
  // The chat opened with its lead alone: which helpers are picked for new work could not be read.
  const [teamUnread, setTeamUnread] = useState(false);
  const [heldSend, setHeldSend] = useState<{ words: string; submittedDraft: string; selection: ComposerSend['artifact'] } | null>(null);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [opinionRoot, setOpinionRoot] = useState<string | null>(null);
  // Crew has said it takes opinions on the conversation that is open now. Unread, off or another chat's answer: no.
  const opinionsOpen = chat !== null && opinionRoot !== null && opinionRoot === conversationId;
  const [historyOpen, setHistoryOpen] = useState(() => pageKey === null && new URLSearchParams(window.location.search).get('history') === '1');
  const [profiles, setProfiles] = useState<RigorProfile[]>([]);
  const [jobProfiles, setJobProfiles] = useState<RigorProfile[]>([]);
  const [confirmedSeats, setConfirmedSeats] = useState<string[] | null>(null);
  const [profile, setProfile] = useState<RigorProfile>('auto');
  const [sending, setSending] = useState(false);
  const sendLock = useRef(false);
  const commandSeed = useRef<{ body: string; requestId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A chat whose path failed: the draft stays, the notice offers a new chat or an edit; nothing is resent.
  const recovery = useChatSendRecovery({
    chat,
    getDraft: () => useSessionDrafts.getState().drafts[composerKey] ?? '',
    onNewChat: (kept) => seedNewChat(project || null, kept),
    focusComposer: () => inputRef.current?.focus(),
  });
  const [readingError, setReadingError] = useState<string | null>(null);
  const [awaiting, setAwaiting] = useState<Awaiting | null>(null);
  const stopping = useSheets((state) => state.stopping);
  const { messages, turnSources } = useMemo(() => {
    const turnSources = new Map<string, {
      chat: string; at: number; attachments: MessageFile[];
      guide?: Omit<CapabilityGuide, 'reference'>;
    }>();
    const records = [...ancestors, ...(chat === null ? [] : [chat])].flatMap((id) => {
      const records = transcripts[id]?.messages ?? [];
      for (const record of records) {
        if (record.kind === 'user' && !turnSources.has(record.turnId)) {
          turnSources.set(record.turnId, {
            chat: id, at: record.at, attachments: record.attachments ?? [],
            ...(record.answer?.guide ? { guide: record.answer.guide } : {}),
          });
        }
      }
      return records;
    });
    const notes = replayTranscript(records.map((record) => record.kind === 'user'
      ? { ...record, text: displayText(sourceRef.current?.userText?.(record.text) ?? record.text) } : record));
    if (awaiting !== null && !records.some((record) => record.kind === 'user' && record.turnId === awaiting.id)) {
      notes.messages.push({ kind: 'user', text: awaiting.text, turn: notes.turns + 1 });
      notes.turnIds.set(awaiting.id, notes.turns + 1);
    }
    return {
      messages: notes.messages,
      turnSources: new Map([...notes.turnIds].map(([id, turn]) => [turn, { id, ...turnSources.get(id) }])),
    };
  }, [ancestors, awaiting, chat, transcripts]);
  const usableAuth = roster?.filter((seat) => seat.key !== 'agy' && (seat.auth === undefined
    ? seat.signed_in === true : seat.auth === 'signed_in' || seat.auth === 'not_required')) ?? null;
  const knownScope = resolvedScope?.chatId === chat ? resolvedScope : null;
  const scope = knownScope?.value ?? null;
  const scopesRepos = chat === null ? (pageChat?.chips !== undefined && chipsScoped(pageChat.chips)) || seedDocument || contextChoice.kind === 'repos' || contextChoice.kind === 'everything'
    || (contextChoice.kind === 'project-default' && project !== '') : (scope?.repos.length ?? 0) > 0 || project !== '';
  const options = cliOptions(usableAuth, scopesRepos).map((seat) => {
    if (confirmedSeats === null || !seat.ok || confirmedSeats.includes(seat.key)) return seat;
    return { ...seat, ok: false, reason: 'Not ready on this workspace' };
  });
  const currentLead = lead ?? transcript?.chat.cli ?? null;
  // This tab's own change stands until Crew's record shows it. From then on the record says who leads, so a change made
  // in another tab is the one shown and asked. A lead remembered from an earlier visit yields to the first record.
  const recordedLead = transcript?.chat.cli ?? null;
  useEffect(() => {
    if (lead === null || recordedLead === null || sendLock.current) return;
    if (recordedLead === lead) { confirmedLead.current = lead; return; }
    if (confirmedLead.current !== lead) return;
    confirmedLead.current = recordedLead;
    setConversation((current) => (current.chat === chat && current.lead === lead ? { ...current, lead: recordedLead } : current));
    setSelected((current) => (current === lead ? null : current));
  }, [chat, lead, recordedLead]);
  // An open conversation keeps its helper and model unless Crew says a change can take effect on the next turn.
  const mayChange = chat === null || (canSwitch && pageWorkflow === null);
  const picked = mayChange || currentLead === null ? selected : null;
  // A named profile stands beside the CLI it runs on: both are offered, each under its own name.
  const readyOptions = options.filter((seat) => seat.ok);
  const { seats: newWorkSeats, state: newWorkState } = useNewWorkSeats();
  const active = picked ?? currentLead ?? defaultChatCli(options, undefined, newWorkSeats);
  const provider = active === null ? null : cliFamily(active).family;
  const localSeat: LocalModelSeat | null = provider === 'opencode' || provider === 'pi' ? provider : null;
  // A new chat whose Crew takes no model as it opens sets it with the same change, before its first message.
  const canChooseModel = provider !== null && modelClis.includes(provider) && pageWorkflow === null
    && (chat === null ? modelsAtOpen || canSwitch : canSwitch);
  const defaults = seatDefaultsOf(roster?.find((seat) => seat.key === active));
  const catalogSeat = canChooseModel && active !== null && catalogClis.includes(defaults?.provider.key ?? active) ? active : null;
  const catalog = catalogSeat !== null && agentCatalog?.seat === catalogSeat ? agentCatalog.data : undefined;
  const currentModel = chatModel?.chat === chat ? chatModel.model : null;
  const desiredModel = !canChooseModel || active === null
    ? undefined : Object.hasOwn(models, active) ? models[active] : undefined;
  const availableAdvisers = readyOptions.filter((seat) => seat.key !== (currentLead ?? active));
  const root = ancestors[0];
  const firstTranscript = root === undefined ? transcript : transcripts[root];
  const firstMessage = firstTranscript?.messages.find((record) => record.kind === 'user')?.text;
  const firstWords = firstMessage === undefined ? undefined : displayText(firstMessage);
  const closed = transcript?.chat.status === 'closed';
  const liveTurn = useAskThreadStore((store) => chat !== null && (store.turns[chat] ?? []).some((turn) => turn.who === 'you'));
  const paused = closed && transcript.chat.resumable === true;
  // A paused conversation whose helper cannot answer now can go on with another one, whole.
  const resumeWith = paused && canSwitch && usableAuth !== null && currentLead !== null && !readyOptions.some((seat) => seat.key === currentLead)
    ? readyOptions : [];
  const lastAnswer = awaiting === null ? undefined : transcript?.messages.find((m) =>
    m.kind === 'seat' && m.turnId === awaiting.id && (awaiting.seats.length === 0 || awaiting.seats.includes(m.cliKey)));
  const lastRecord = transcript?.messages.slice().reverse().find((entry) => entry.kind === 'user' || entry.kind === 'seat');
  const answeredLast = lastRecord === undefined || (lastRecord.kind === 'seat' && lastRecord.ok !== false);
  const waiting = !closed && (awaiting !== null ? !lastAnswer : lastRecord?.kind === 'user');
  const replyingHelper = options.find((seat) => seat.key === (awaiting?.seats[0] ?? currentLead ?? active))?.label ?? 'The helper';
  const jobs = useMemo(() => jobsAvailable ? [...ancestors, ...(chat === null ? [] : [chat])].flatMap((source) =>
    foldJobLineages(transcripts[source]?.messages ?? []).filter((job) => job.state !== 'superseded').map((job) => ({ source, job }))
  ) : [], [ancestors, chat, jobsAvailable, transcripts]);
  const latestJob = jobs.filter(entry => entry.source === chat).at(-1)?.job.runId;
  const jobStatus = latestJob && runs.find(r => r.session.id === latestJob)?.session.status;
  const [reviewOffer, setReviewOffer] = useState<{ chat: string; item: FollowUpOffer } | null>(null);
  const [followUpRead, setFollowUpRead] = useState<{ key: string; text?: string; failed?: boolean } | null>(null);
  const readController = useRef<AbortController | null>(null);
  const reviewItem = chat === reviewOffer?.chat && !closed && !pageChat && !waiting && binding === null && !sending &&
    !draft.trimStart().startsWith('/') && (latestJob == null || latestJob === reviewOffer.item.runId)
      ? reviewOffer.item : null;
  const reviewKey = JSON.stringify([chat, composerKey, project, reviewItem?.runId, jobStatus]);
  const read = reviewItem && followUpRead?.key === reviewKey &&
    (followUpRead.text || followUpRead.failed || readController.current) ? followUpRead : null;
  useLayoutEffect(() => () => {
    readController.current?.abort();
    readController.current = null;
  }, [reviewKey]);
  async function includeReview(): Promise<void> {
    if (!reviewItem || !chat || sendLock.current || readController.current) return;
    const ctrl = new AbortController();
    readController.current = ctrl;
    setFollowUpRead({ key: reviewKey });
    const caret = inputRef.current?.selectionEnd ?? draft.length;
    try {
      const result = await api.getChatFollowUps(chat, reviewItem.runId, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (sendLock.current) { setFollowUpRead(null); return; }
      const current = useSessionDrafts.getState().drafts[composerKey] ?? '';
      if (current !== draft || result.runId !== reviewItem.runId || typeof result.text !== 'string' || !result.text.trim()
        || result.text.length > 12000) throw new Error('Review or draft has changed.');
      const left = draft.slice(0, caret);
      const right = draft.slice(caret);
      const insert = (left.trim() ? '\n\n' : '') + result.text + '\n\n';
      if (!draft.includes(result.text)) setDraft(left + insert + right);
      setFollowUpRead({ key: reviewKey, text: result.text });
      inputRef.current?.focus();
    } catch (cause) {
      if (ctrl.signal.aborted) return;
      setFollowUpRead({ key: reviewKey, failed: true });
      if ([403, 404, 409].includes(apiStatus(cause) ?? 0)) {
        setReviewOffer(null);
        setError('The review is no longer available for this conversation. Reopen the job to check its latest feedback.');
      }
    } finally {
      if (readController.current === ctrl) readController.current = null;
    }
  }
  const [offers, setOffers] = useState<Record<string, AnswerLine & { version: string }>>({});
  const [chosenAnswer, setChosenAnswer] = useState<SavedAnswer | null | undefined>();
  const offerAnswer = useCallback((runId: string, version: string, line: AnswerLine | null) => {
    setOffers(previous => {
      const current = previous[runId];
      if (line) {
        if (current?.version === version && current.quote === line.quote && current.explicit === line.explicit && current.confidence === line.confidence) return previous;
        return { ...previous, [runId]: { ...line, version } };
      }
      if (!current || current.version !== version) return previous;
      const next = { ...previous };
      delete next[runId];
      return next;
    });
  }, []);
  const planningDraft = !closed && binding === null && infraRequest(draft);
  const [guides, setGuides] = useState<CapabilityGuide[] | null>(null);
  const providerKey = planningDraft ? infraDraft(draft)?.provider : undefined;
  const currentGuide = guides?.find((g) => g.provider === providerKey);
  useEffect(() => {
    if (!planningDraft) { setGuides(null); return; }
    let current: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (): void => {
      clearTimeout(timer);
      current?.abort();
      const controller = new AbortController();
      current = controller;
      void runtimeSetupOptions(controller.signal).then((data) => {
        if (controller.signal.aborted) return;
        if (data.guidance === 'loading') {
          setGuides(null);
          timer = setTimeout(read, 2000);
        } else setGuides(data.guides);
      }, () => { if (!controller.signal.aborted) setGuides([]); });
    };
    read();
    window.addEventListener('focus', read);
    return () => { clearTimeout(timer); current?.abort(); window.removeEventListener('focus', read); };
  }, [planningDraft]);
  const workflowDraft = (preparedWorkflow || draft.trimStart().startsWith('/')) && !isWorkflowDraftRequest(draft) && !infraRequest(draft);
  const mayQuote = answerContext && chat !== null && !closed && binding === null && workflowDraft;
  const requestedAnswer = asksForAnswer(draft);
  const quotedJobs = jobs.flatMap(({ job, source }) =>
    source === chat && job.decision === 'go' && job.runId && offers[job.runId] ? [job.runId] : []);
  const suggestedRun = requestedAnswer ? [...quotedJobs].reverse().find(id => offers[id]?.explicit && offers[id]?.confidence !== 'limited' && offers[id]?.confidence !== 'unreviewed') : undefined;
  const priorAnswer = !mayQuote || chosenAnswer === null ? null
    : chosenAnswer !== undefined
      ? quotedJobs.includes(chosenAnswer.runId) && offers[chosenAnswer.runId]?.quote === chosenAnswer.quote ? chosenAnswer : null
      : suggestedRun ? { runId: suggestedRun, quote: offers[suggestedRun]!.quote } : null;
  useEffect(() => { setChosenAnswer(undefined); }, [chat, workflowDraft]);
  const pickAnswer = (runId: string, quote: string): void => {
    setChosenAnswer({ runId, quote });
    inputRef.current?.focus();
  };
  const inlineJobs = useMemo(() => new Set(jobs.map(({ job }) => job.lineage)), [jobs]);
  useEffect(() => {
    if (reviewJob === null || !inlineJobs.has(reviewJob)) return;
    const target = Array.from(document.querySelectorAll<HTMLDetailsElement>('.wk-chatws-review-job'))
      .find(item => item.dataset.lineage === reviewJob);
    if (!target) return;
    target.open = true;
    const heading = target.querySelector('summary') ?? target;
    heading.focus({ preventScroll: true });
    readingJob.current = heading;
    followTail.current = false;
    if (timelineRef.current) positionJob(timelineRef.current, heading);
    setReviewJob(null);
  }, [reviewJob, inlineJobs]);
  const savedTitle = firstTranscript?.chat.title;
  const title = conversationTopic(firstWords !== undefined && firstWords !== firstMessage
    ? firstWords.replace(/\s+/g, ' ').slice(0, 80)
    : savedTitle === 'New chat' && firstWords === undefined && jobs.length > 0 ? jobs[0]!.job.head.proposal.what.label
      : savedTitle ?? (chat === null ? 'New chat' : 'Conversation'));
  const conversationChatIds = useMemo(() => [...new Set([...ancestors, ...(chat === null ? [] : [chat])])], [ancestors, chat]);
  const chatIds = new Set(conversationChatIds);
  const chatRuns = runs.filter((run) => {
    const id = runChatIdOf(run);
    return id !== null && chatIds.has(id);
  }).sort((a, b) => (a.session.created_at ?? 0) - (b.session.created_at ?? 0));
  const documents = jobs.flatMap(({ job }) => {
    const ref = job.result?.artifactRef;
    if (job.head.proposal.kind !== 'create' || typeof ref !== 'string') return [];
    const found = parseArtifactRef(ref);
    return found === null ? [] : [{ ref, lineage: job.lineage, title: job.head.proposal.what.title }];
  });
  // Only a document in the open conversation can move its composer into the panel.
  // The frame never sees a transcript, a request capability or an agent credential.
  const group = useHostPanel(state => state.group);
  const panelTab = useHostPanel(state => state.tab.owner);
  const hiddenPanel = useHostPanel(state => state.folded);
  const floatingPanel = useHostPanel(state => state.overlay);
  const expanded = useHostChrome(state => state.full);
  const inEditor = group !== null && group.binding.artifactKey === expanded;
  const shown = useGroupShown(state => group === null ? undefined : state.shown[group.key]);
  const panelRef = group === null ? null : artifactRefOf(group.binding.projectId, group.binding.docId);
  const panelBinding = group?.binding;
  // A recording may have a run before it has an editable document. Only an
  // exact binding on this conversation and project may supply that run's brief.
  const recording = panelBinding?.source === 'demo' || panelBinding?.source === 'walkthrough';
  const panelDocument = !recording && panelRef !== null && panelBinding?.composerKey === composerKey
    ? documents.find(document => document.ref === panelRef) : undefined;
  const documentJob = recording && panelBinding?.composerKey === composerKey && panelBinding.runId
    ? jobs.find(({ job, source }) => source === chat && jobRunId(job, chatRuns) === panelBinding.runId)
    : panelDocument === undefined ? undefined : jobs.find(({ job }) => job.lineage === panelDocument.lineage);
  const editorJob = documentJob === undefined ? undefined : chatRuns.find(run =>
    run.session.id === jobRunId(documentJob.job, chatRuns) && runChatIdOf(run) === documentJob.source &&
    (run.session.project_id ?? 'default') === (panelBinding?.projectId || 'default'));
  const recordingRun = recording && documentJob?.source === chat && editorJob !== undefined ? editorJob.session.id : null;
  const panelDeck = panelRef !== null && deck !== null && group?.binding.composerKey === deckComposerKey(deck) &&
    artifactRefOf(deck.projectId, deck.docId) === panelRef && documents.length === 0;
  const narrowPanel = useNarrow();
  const panelOpen = inEditor ? !hiddenPanel : (narrowPanel ? floatingPanel : !hiddenPanel);
  const attached = panelDeck || recordingRun !== null || (panelDocument !== undefined && documentJob?.source === chat && editorJob !== undefined);
  const editingConversation = panelTab === 'chat' && panelOpen && binding === null && attached;
  // The active job owns its open card across all panels. Changing tabs must
  // never collapse its native details element and tear down a live iframe.
  const currentDocument = documents.find((document) => document.ref === askedDocument) ?? documents.at(-1);
  const currentDocumentRef = editingConversation ? panelRef : askedDocument ?? currentDocument?.ref ?? (deck === null ? null : artifactRefOf(deck.projectId, deck.docId));
  const recordingContext = editingConversation && recordingRun !== null && panelRef === null ? recordingRun : null;
  const anchoredConsultations = consultations.map((consultation) => {
    const turn = [...turnSources.values()].filter((source) =>
      source.chat === consultation.source && source.at !== undefined &&
      (consultation.at === null || source.at <= consultation.at)).at(-1);
    return { consultation, turn: turn?.id };
  });

  const currentRoster = useRef(roster);
  currentRoster.current = roster;

  function setDraft(value: string | ((current: string) => string)): void {
    const state = useSessionDrafts.getState();
    state.setDraft(composerKey, typeof value === 'string' ? value : value(state.drafts[composerKey] ?? ''));
  }

  useEffect(() => {
    if (draftId === null && !question) return;
    // The explicit, removable subject replaces any automatic document suggestion.
    // Removing it must not attach a different, possibly newer document.
    if (question) setIncludeDocument(false);
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [draftId, question, inputRef]);

  // Keep Back, reload and the sidebar in sync. The URL never decides the scope of a saved conversation.
  useEffect(() => {
    if (entryKey === undefined || pageKey !== null) return;
    const q = new URLSearchParams(window.location.search);
    if (conversationId === null && !q.has('conversation') && (q.get('project') ?? '') === project) return;
    if (conversationId !== null && (q.get('conversation') === conversationId || q.get('conversation') === chat)
      && (q.get('project') ?? '') === project && !q.has('draft')) return;
    if (conversationId !== null && draftId !== null) chatOpened(draftId);
    const path = conversationPath({
      ...(conversationId !== null ? { conversation: conversationId } : draftId !== null ? { draft: draftId } : {}),
      project, job: q.get('job'), knowledge: initialInsight === 'knowledge',
    });
    navigate(path, { replace: true, state: { chatEntry: entryKey } });
  }, [chat, conversationId, draftId, entryKey, initialInsight, navigate, project, pageKey]);

  useEffect(() => {
    if (pageKey !== null) return undefined;
    const host = useHostPanel.getState();
    host.setFolded(false);
    return () => host.closeGroup();
  }, [pageKey]);

  useEffect(() => {
    if (pageKey !== null) return;
    try {
      if (chat === null || lead === null) sessionStorage.removeItem(conversationKey);
      else sessionStorage.setItem(conversationKey, JSON.stringify({ chat, lead, ancestors, project }));
    } catch { /* Storage is optional. */ }
  }, [ancestors, chat, lead, project, pageKey]);

  useEffect(() => {
    if (pageKey !== null) return;
    try {
      if (deck === null) sessionStorage.removeItem(deckKey);
      else sessionStorage.setItem(deckKey, JSON.stringify(deck));
    } catch { /* Storage is optional. */ }
  }, [deck, pageKey]);

  useEffect(() => {
    try { sessionStorage.setItem(modelsKey, JSON.stringify(models)); } catch { /* Storage is optional. */ }
  }, [models]);

  useEffect(() => {
    if (lastAnswer?.kind !== 'seat' || awaiting === null) return;
    if (lastAnswer.ok === false && awaiting.attachments.length === 0) {
      const drafts = useSessionDrafts.getState();
      if ((drafts.drafts[composerKey] ?? '').trim() === '') drafts.setDraft(composerKey, awaiting.text);
    }
    sourceRef.current?.onStatus?.(lastAnswer.ok === false ? 'ready' : 'answered', chat);
    setAwaiting(null);
  }, [awaiting, chat, composerKey, lastAnswer]);

  // Opening context is a reading action. Hold the current line while the
  // disclosure changes height, even if we were at the end of the transcript.
  function readInPlace(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const disclosure = target.closest('summary, .wk-chat-reply-more, [data-testid="chat-step-more"]');
    if (!disclosure) return;
    const opening = disclosure.getAttribute('aria-expanded') === 'false' ||
      (disclosure.parentElement instanceof HTMLDetailsElement && !disclosure.parentElement.open);
    const node = event.currentTarget;
    const top = node.scrollTop;
    followTail.current = false;
    requestAnimationFrame(() => {
      if (node !== timelineRef.current) return;
      // In WebKit replacing a compact reply can momentarily shorten the
      // thread and clamp its scroll offset before the full text is mounted.
      if (opening && node.scrollTop !== top) node.scrollTop = top;
      const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 2;
      followTail.current = atEnd;
      lastTail.current = { top: node.scrollTop, width: node.clientWidth };
      setAwayFromTail(!atEnd);
    });
  }

  function keepLatestVisible() {
    const node = timelineRef.current;
    if (node === null) return;
    // Late replies and previews resize the transcript. Keep the selected
    // heading in sight only until the reader starts navigating elsewhere.
    const heading = readingJob.current;
    if (heading && heading === document.activeElement && node.contains(heading)) {
      positionJob(node, heading);
      return;
    }
    if (!followTail.current || startScreen.current) return;
    node.scrollTop = node.scrollHeight;
    lastTail.current = { top: node.scrollTop, width: node.clientWidth };
  }

  useLayoutEffect(() => {
    keepLatestVisible();
  }, [messages, waiting, sending, deck]);

  // Previews and tool summaries acquire their height after the transcript loads.
  // Keep the newest reply in view unless the reader has scrolled back.
  useLayoutEffect(() => {
    const node = timelineRef.current;
    const content = contentRef.current;
    if (node === null || content === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keepLatestVisible);
    observer.observe(content);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!workspaceReady) return;
    const controller = new AbortController();
    const apply = (found: Partial<Awaited<ReturnType<typeof readRigor>>>) => {
      if (controller.signal.aborted) return;
      const { profiles: offered, jobProfiles: offeredJobs, seats, chatModelClis, modelCatalogClis, modelsAtOpen: canOpenWithModel, handoff } = found;
      setProfiles(Array.isArray(offered) ? offered.filter(isRigorProfile) : []);
      setJobProfiles(Array.isArray(offeredJobs) ? offeredJobs.filter(isRigorProfile) : []);
      setModelClis(Array.isArray(chatModelClis) ? chatModelClis : []);
      setCatalogClis(Array.isArray(modelCatalogClis) ? modelCatalogClis : []);
      setModelsAtOpen(canOpenWithModel !== false);
      setCanSwitch(handoff?.supported === true && Array.isArray(handoff.modes) && handoff.modes.includes('next_safe'));
      setConfirmedSeats(Array.isArray(seats?.ready) ? seats.ready : null);
      setDiscovered(true);
    };
    // A failed read says nothing new. What Crew last answered stands, so a helper or model already chosen is not swapped
    // back before Send; Crew still decides on the change itself. With no answer yet, nothing is offered.
    void readRigor(controller.signal).then((found) => { lastRigor.current = found; apply(found); }, () => apply(lastRigor.current));
    return () => controller.abort();
  }, [roster, workspaceReady]);

  useEffect(() => {
    if (catalogSeat === null) return;
    const controller = new AbortController();
    void readAgentModels(catalogSeat, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setAgentCatalog({ seat: catalogSeat, data }); },
      () => { if (!controller.signal.aborted) setAgentCatalog({ seat: catalogSeat, data: null }); },
    );
    return () => controller.abort();
  }, [catalogSeat, catalogRetry]);

  useEffect(() => {
    if (chat === null || profiles.length === 0) return;
    const controller = new AbortController();
    void readRigorConversation(chat, controller.signal).then(({ chat: latest, ancestors: history, lead: next, profile: saved, opinions }) => {
      if (controller.signal.aborted) return;
      if (!sendLock.current) {
        if (isRigorProfile(saved)) setProfile(saved);
        setConversation((current) => {
          if (current.chat !== chat || (latest === current.chat && history.join(',') === current.ancestors.join(','))) return current;
          return { chat: latest, lead: next ?? current.lead, ancestors: history };
        });
      }
      if (opinions.length > 0) setConsultations((current) => {
        const known = new Set(current.flatMap((entry) => entry.opinions.map((opinion) => opinion.chatId)));
        return [...opinions.filter((opinion) => !known.has(opinion.thread)).map(({ seat, thread, question, source, at }) => ({
          prompt: question, source, at,
          opinions: [{ key: seat, name: seatKeyName(seat, currentRoster.current), chatId: thread }],
        })), ...current];
      });
    }, () => undefined);
    return () => controller.abort();
  }, [chat, profiles.length]);

  useEffect(() => {
    if (conversationId === null || !workspaceReady) return;
    const controller = new AbortController();
    void readConversationOpinions(conversationId, controller.signal).then((opinions) => {
      if (opinions === null || controller.signal.aborted) return;
      setOpinionRoot(conversationId);
      setConsultations((current) => {
        const known = new Set(current.flatMap((entry) => entry.opinions.map((opinion) => opinion.chatId)));
        return [...opinions.filter((opinion) => !known.has(opinion.thread)).map(({ thread, seat, question, source, at, inputs, stale }) => ({
          prompt: question, source, at: at ?? null, opinions: [{ key: seat, name: seatKeyName(seat, currentRoster.current), chatId: thread,
            appVersion: inputs?.find((input) => input.kind === 'app')?.version, stale }],
        })), ...current];
      });
    }, () => undefined);
    return () => controller.abort();
  }, [conversationId, workspaceReady]);

  useEffect(() => {
    const current = useProjectsStore.getState();
    if (!current.loading && current.projects.length === 0) void current.load();
  }, []);

  useEffect(() => {
    let live = true;
    void api.listRepos().then(({ repos: rows }) => {
      if (live) setRepos(rows);
    }, () => { if (live) setRepos([]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (chat === null) return;
    let live = true;
    void api.getChat(chat).then(({ chatId, scope, model, offeredActions }) => {
      if (!live || (chatId !== undefined && chatId !== chat)) return;
      if (scope !== null) setProject(scope.projectId ?? '');
      setResolvedScope({ chatId: chat, value: scope });
      setChatModel({ chat, model: model ?? null });
      const item = Array.isArray(offeredActions) && offeredActions.find(isFollowUpOffer);
      setReviewOffer(item ? { chat, item } : null);
    }, () => undefined);
    return () => { live = false; };
  }, [chat]);

  // A job may finish while the chat stays mounted. Only refresh the action, never reset the selected project or seat.
  useEffect(() => {
    if (!chat || !latestJob || jobStatus !== 'completed' || pageChat) return;
    let live = true;
    void api.getChat(chat).then(({ chatId, offeredActions }) => {
      if (!live || (chatId !== undefined && chatId !== chat)) return;
      const item = Array.isArray(offeredActions) && offeredActions.find(isFollowUpOffer);
      setReviewOffer(item && item.runId === latestJob ? { chat, item } : null);
    }, () => undefined);
    return () => { live = false; };
  }, [chat, latestJob, jobStatus, pageChat]);

  useEffect(() => {
    if (localSeat === null) return;
    let live = true;
    const refresh = () => {
      void api.getLocalModels().then((view) => {
        if (live) setLocalModels(view);
      }, () => { if (live) setLocalModels(null); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { live = false; window.removeEventListener('focus', refresh); };
  }, [localSeat]);
  useEffect(() => {
    if (chat === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (chat === null) return;
      try {
        const result = await api.getChatMessages(chat);
        if (live) { setTranscripts((previous) => ({ ...previous, [result.chat.id]: result })); setReadingError(null); setMissingTranscript(null); }
      } catch (cause) {
        if (live && apiStatus(cause) === 404) {
          setMissingTranscript(chat);
          setReadingError('The conversation is no longer available.');
        } else if (live) setReadingError(cause instanceof Error ? cause.message : 'Could not read the conversation.');
      } finally {
        if (live) timer = setTimeout(() => { void read(); }, waiting ? 1000 : 4500);
      }
    }
    void read();
    return () => { live = false; clearTimeout(timer); };
  }, [chat, waiting, jobRev]);

  useEffect(() => {
    let live = true;
    for (const id of ancestors) {
      void api.getChatMessages(id).then((result) => {
        if (live) setTranscripts((previous) => ({ ...previous, [id]: result }));
      }, () => undefined);
    }
    return () => { live = false; };
  }, [ancestors, jobRev]);

  function selectChat(id: string | null, cli: string | null = null) {
    if (sendLock.current) return;
    setHistoryOpen(false);
    if (id !== null && (id === chat || ancestors.includes(id))) return;
    if (id !== null && entryKey !== undefined) {
      navigate(conversationPath({ conversation: id }));
      return;
    }
    commandSeed.current = null;
    setConversation({ chat: id, lead: cli, ancestors: [] });
    setTranscripts({});
    setSelected(null);
    setDeck(null);
    setAskedDocument(null);
    setIncludeDocument(true);
    setContextChoice({ kind: 'project-default' });
    setSources(chatSources(id));
    setIndexOffer(null);
    setEnding(null);
    followTail.current = true;
    setAwayFromTail(false);
    if (id === null) useSessionDrafts.getState().setDraft('chatws:new', '');
    setFiles([]);
    uploaded.current = null;
    setProfile('auto');
    setConsult([]);
    setTeamUnread(false);
    setConsultations([]);
    setAwaiting(null);
    setError(null);
    setReadingError(null);
    setProject('');
  }

  function chooseModel(value: string | null) {
    if (active === null || !canChooseModel || sendLock.current) return;
    const seat = active;
    setModels((previous) => ({ ...previous, [seat]: value }));
    setError(null);
  }

  /** Reopen this conversation with its own helper, or with the one the person picks (`pick`). */
  async function resumeChatTransport(pick?: string): Promise<void> {
    if (chat === null || transcript?.chat.resumable !== true || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setError(null);
    try {
      const resumed = await apiFetch<{ chatId: string; lead: string }>(`/chats/${encodeURIComponent(chat)}/resume`, {
        method: 'POST', ...(pick === undefined ? {} : { body: JSON.stringify({ lead: pick }) }),
      });
      if (resumed.chatId !== chat) throw new Error('Crew did not resume the original conversation.');
      const [history, currentChat] = await Promise.all([api.getChatMessages(chat), api.getChat(chat).catch(() => null)]);
      setTranscripts((current) => ({ ...current, [chat]: history }));
      setSelected(null);
      setConversation((current) => ({ ...current, lead: resumed.lead }));
      if (currentChat !== null) {
        setResolvedScope({ chatId: chat, value: currentChat.scope });
        if (currentChat.scope !== null) setProject(currentChat.scope.projectId ?? '');
        setChatModel({ chat, model: currentChat.model ?? null });
      }
      requestAnimationFrame(() => inputRef.current?.focus());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Studio could not resume the conversation.');
    } finally {
      setSending(false);
      sendLock.current = false;
    }
  }

  async function buildApp(oneSeat: boolean): Promise<void> {
    const source = conversationId;
    const projectId = resolvedScope?.chatId === chat ? resolvedScope?.value?.projectId : undefined;
    const words = draft.trim();
    if (source === null || projectId == null || appLaunchHold !== null || closed || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setError(null);
    try {
      const supportsAssociation = conversationApps?.id === source || (await readConversationApps(source)) !== null;
      const result = await createByChat(words, projectId, oneSeat, supportsAssociation ? source : undefined);
      const slug = result.slug;
      if (slug === undefined) {
        setError(result.ok ? 'Studio could not open the new App.' : result.message);
        return;
      }
      if (!result.ok) stashDraft(slug, words);
      if (result.ok) setDraft((current) => current === draft ? '' : current);
      navigate(`${appPath(slug)}?conversation=${encodeURIComponent(source)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Studio could not open the app.');
    } finally {
      setSending(false);
      sendLock.current = false;
    }
  }

  function addFiles(incoming: FileList | readonly File[] | null, pasted = false) {
    if (incoming === null || incoming.length === 0 || sendLock.current) return;
    if (preparedWorkflow) {
      setError(NO_WORKFLOW_FILES);
      return;
    }
    if (consult.length > 0) {
      setError('Send these files in the main conversation before asking for a second opinion.');
      return;
    }
    try {
      const next = [...files, ...namedFiles(files, Array.from(incoming), pasted)];
      checkUpload(next);
      setFiles(next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'These files could not be attached.');
    }
    inputRef.current?.focus();
  }

  /** Files dropped or pasted anywhere on the conversation go to its next message, as chosen ones do. */
  function takeFiles(incoming: readonly File[], pasted: boolean): void {
    if (closed || viewingJobs) setError('Files can be added to an open conversation.');
    else if (binding !== null) setError('Answer the current job before attaching files.');
    else addFiles(incoming, pasted);
  }
  // A dialog of this screen is mounted elsewhere on the page, so its events are not the conversation's. The composer is
  // the conversation's wherever it is docked.
  const inside = (event: React.SyntheticEvent<HTMLElement>): boolean =>
    event.target instanceof Node && (event.currentTarget.contains(event.target) || composerHost.contains(event.target));
  const fileHandlers: React.HTMLAttributes<HTMLElement> = !attachmentsAvailable ? {} : {
    onDragOver: (event) => {
      if (!inside(event) || !Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    },
    onDropCapture: () => setDragging(false),
    onDrop: (event) => {
      const dropped = Array.from(event.dataTransfer?.files ?? []);
      if (!inside(event) || dropped.length === 0) return;
      event.preventDefault();
      takeFiles(dropped, false);
    },
    onPaste: (event) => {
      // Words always paste as words: rich text also carries a preview image the person did not mean to attach.
      const pastedFiles = Array.from(event.clipboardData?.files ?? []);
      if (!inside(event) || pastedFiles.length === 0 || (event.clipboardData?.getData('text/plain') ?? '') !== '') return;
      if (!(event.target instanceof Element) || event.target.closest('.wk-chatws-compose') === null) return;
      event.preventDefault();
      takeFiles(pastedFiles, true);
    },
  };

  function changeSources(next: ScopeChip[]): void {
    setSources(next);
    if (chat === null) return;
    const known = chatChoices(chat);
    rememberChatChoices(chat, { ...known, chips: [...(known?.chips ?? []).filter((c) => c.kind === 'page' || WIRE_KINDS.has(c.kind)), ...next] });
  }

  async function endChat(): Promise<void> {
    if (chat === null || sendLock.current) return;
    const id = chat;
    setEnding('busy');
    setError(null);
    try {
      await endChatKeepingHistory(id);
      useLiveChatsStore.getState().remove(id);
      setAwaiting(null);
      setJobRev((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Studio could not end the chat.');
    } finally { setEnding(null); }
  }

  async function changeProfile(value: RigorProfile) {
    if (sendLock.current || value === profile) return;
    if (chat === null || !profiles.includes(value)) {
      setProfile(value);
      return;
    }
    sendLock.current = true;
    try {
      await setRunRigor(chat, value);
      setProfile(value);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change rigor.');
    } finally {
      sendLock.current = false;
    }
  }

  async function send(words: string, submittedDraft = draft, selection: ComposerSend['artifact'] = undefined) {
    const clean = words.trim();
    if (clean === '' || sendLock.current) return;
    const authoring = isWorkflowDraftRequest(clean);
    const planning = infraRequest(clean);
    if (planning && !infraDraft(clean)?.words.trim()) {
      setError('Describe what you want to set up or check with this guide.');
      return;
    }
    if (authoring && clean.toLowerCase() === AUTHOR_COMMAND) {
      setError('Describe the task after /workflow. For example, turn meeting notes into a weekly brief and check it against the notes.');
      return;
    }
    const command = /^\/model(?:\s+([\s\S]+))?$/i.exec(clean);
    if (command !== null) {
      const requested = command[1];
      if (requested === undefined) {
        const trigger = modelMenu.current?.querySelector('button');
        if (trigger?.getAttribute('aria-expanded') !== 'true') trigger?.click();
        setDraft('');
      } else if (!canChooseModel || active === null) {
        setError('Choose an agent that supports changing models in chat.');
      } else if (!modelId.test(requested)) {
        setError('Enter one model ID, or use /model to see the choices.');
      } else {
        chooseModel(requested.toLowerCase() === 'default' ? null : requested);
        setDraft('');
      }
      return;
    }
    const targets = consult.length > 0
      ? consult.filter((key) => availableAdvisers.some((seat) => seat.key === key))
      : active !== null && readyOptions.some((seat) => seat.key === active) ? [active] : [];
    const primary = targets[0];
    if (closed || (chat !== null && transcript === undefined)) return;
    if (consult.length > 0 && files.length > 0) {
      setError('Send these files in the main conversation before asking for a second opinion.');
      return;
    }
    if (primary === undefined || waiting) {
      setError(waiting ? 'Wait for this turn to finish before sending another message.' : 'Choose an available helper before sending.');
      return;
    }
    if (chat === null && contextChoice.kind === 'repos' && contextChoice.ids.length > REPOS_MAX) {
      setError('Choose at most ' + REPOS_MAX + ' repositories.');
      return;
    }
    if (chat !== null && runs.some((run) => runChatIdOf(run) === chat && stopping[run.session.id] !== undefined)) {
      setError('Wait for Stop to finish or choose Undo before sending.');
      return;
    }
    // Nobody was chosen to answer and the helpers picked for new work are still being read: the message waits for them, so
    // it never goes to a helper the person left out.
    if (chat === null && picked === null && newWorkState === 'idle') { setHeldSend({ words, submittedDraft, selection }); return; }
    const turn = recovery.begin();
    if (turn === null) return;
    sendLock.current = true;
    setSending(true);
    setError(null);
    followTail.current = true;
    setAwayFromTail(false);
    let newDraftKey: string | null = null;
    const sentParts = chipsOf(useComposerChips.getState(), composerKey).filter(isSelectedPart);
    try {
      const epoch = pageChat && pageChatEpoch(pageChat.kind);
      const currentPage = () => !pageChat || epoch === pageChatEpoch(pageChat.kind);
      // Capture the page the user can see before any network wait or navigation.
      const page = contextAvailable && pageChat && pageSpec && !editingConversation ? pageField([
        // A page chat that runs a read-only workflow has its rules in the workflow's own instructions.
        ...(pageWorkflow === null ? [pageChatRules(pageChat.kind)] : []),
        buildContextPack({
          pathname: window.location.pathname, runs, liveChatCount: Object.keys(useLiveChatsStore.getState().sessions).length, diagnostics: { kind: 'loading' },
          omitDiagnostics: true, pageLabel: pageSpec.title, pageLines: pageChat.data(), focus: pageChat.focus,
          chips: pageChat.chips ?? [{ key: 'page', kind: 'page', label: 'This page', on: true }],
        }),
      ].join('\n')) : undefined;
      // The added sources, as chosen when Send was pressed. They ride again only when the choice or a chosen job moved.
      const sourcePack = contextAvailable && !pageChat ? {
        sig: contextSources.some((c) => c.on) ? chipsSignature(contextSources) + '#' + jobRecordSig(contextSources, runs) : '',
        text: buildContextPack({
          pathname: window.location.pathname, runs, liveChatCount: 0, diagnostics: { kind: 'loading' }, omitDiagnostics: true,
          chips: [...(chat === null ? chosenAccess : accessChips(scope, projectName)), ...contextSources],
        }),
      } : null;
      let id = chat;
      let sentScope = knownScope?.value;
      const rememberPage = (chatId: string) => {
        if (!pageChat || pageKey === null || !currentPage()) return;
        writeAskSession({ chatId, cli: primary, seeded: true, title: firstWords ?? clean,
          ...(sentScope ? { scope: sentScope } : {}) }, pageKey);
        pageChat.onSent(clean, chatId);
      };
      if (clean.startsWith('/') || pageSpec?.workflow !== undefined) await useCapabilities.getState().load();
      const analysis = id === null ? chatWorkflowFor(pageSpec?.workflow, useCapabilities.getState().chatWorkflows) : null;
      if (authoring && !useCapabilities.getState().chatWorkflows.includes(AUTHOR_ID)) {
        throw new Error('This Studio service can’t draft workflows in chat yet. Use Workflows to build one manually.');
      }
      if (authoring && consult.length > 0) throw new Error('Finish the opinion request before drafting a workflow.');
      if (planning && !useCapabilities.getState().chatWorkflows.includes(INFRA_ID)) {
        throw new Error('This Studio service cannot plan infrastructure in chat yet.');
      }
      if (planning && (files.length || consult.length)) {
        throw new Error('Ask one helper for a setup plan without attachments. Keep credentials and configuration files private.');
      }
      const catalog = !planning && !authoring && clean.startsWith('/') && commandsOnNow() ? await catalogV2Now(project || null) : null;
      if (catalog?.state === 'error') throw new Error('Could not read the workflow catalog. Your draft is still here.');
      const workflow = catalog?.state === 'ready' ? parseChatCommand(catalog.view, clean) : null;
      if (workflow === null && isSavedCommand(clean)) {
        throw new Error('Choose a saved workflow from the list for this project. Your draft is still here.');
      }
      if (workflow?.refused != null) throw new Error(workflow.refused);
      if (workflow !== null && (files.length > 0 || consult.length > 0 || question)) {
        throw new Error('Finish the current attachment or opinion before starting a workflow.');
      }
      if (question && (consult.length || planning || authoring)) {
        throw new Error('Send the attached question in this conversation first, or remove the attachment.');
      }
      const picked = question ? await questionContext(question, project, contextAvailable) : null;
      const attachment = question ? pinQuestion(composerKey, question, picked) : null;
      if (question && id !== null) verifyQuestionScope(question, sentScope);
      if (consult.length > 0) {
        // Crew's own record is the only way to ask. Without it nothing is sent: no other chat gets parts of this one.
        if (id === null || !opinionsOpen) throw new Error('Crew does not take opinions on this chat. Your question is still here.');
        const parent = id;
        const at = Date.now();
        const asked = await Promise.all(targets.map(async (key): Promise<{ opinion: Opinion } | { key: string; why: unknown }> => {
          const name = options.find((seat) => seat.key === key)?.label ?? key;
          try {
            const { advisory } = await requestConversationOpinion(parent, key, words.trim());
            if (advisory?.kind !== 'advisory' || advisory.counted !== false || !advisory.thread) {
              throw new Error('The service did not open an advisory thread.');
            }
            return { opinion: { key, name, chatId: advisory.thread, appVersion: advisory.inputs?.find((input) => input.kind === 'app')?.version, stale: advisory.stale } };
          } catch (cause) {
            return { key, why: cause };
          }
        }));
        const opinions = asked.flatMap((one) => 'opinion' in one ? [one.opinion] : []);
        const refused = asked.flatMap((one) => 'opinion' in one ? [] : [one]);
        if (opinions.length > 0) setConsultations((current) => [...current, { prompt: words.trim(), source: parent, at, opinions }]);
        if (refused.length > 0) {
          // The question and the helpers that did not take it stay for another press; the others are not asked twice.
          setConsult(refused.map(({ key }) => key));
          throw refused[0]!.why;
        }
      } else {
        const openModel = id !== null && desiredModel !== undefined && primary === currentLead && chatModel?.chat !== id
          ? (await api.getChat(id)).model ?? null : currentModel;
        const openingWorkflow = id === null && workflow !== null;
        if (id === null) {
          const newWork = await newWorkPool();
          const scopeKind = contextChoice.kind === 'project-default' ? project === '' ? 'system' : 'project'
            : contextChoice.kind === 'repos' ? 'repo' : contextChoice.kind;
          const requestedScope: ChatOpenBody = pageChat?.chips !== undefined
            ? chipsOpenFields(pageChat.chips, ambientProjectId(window.location.pathname)) : {
            scopeKind,
            ...(seedDocument && picked ? { seedFromArtifact: picked.ref } : {}),
            ...(project !== '' ? { projectId: project } : {}),
            ...(contextChoice.kind === 'repos' ? { repoRefs: contextChoice.ids } : {}),
          };
          // Crew's team answer takes its reviewer and any build step from the chat's own helpers, so every ready one joins.
          // The person's choice leads and is the only one asked. A read-only workflow runs on that one helper.
          // Only the helpers picked for new work join by themselves (Agents); with that setting unread, nobody does.
          const { dropped, picked: optedIn } = useComposerSeats.getState();
          const teams = analysis === null && useCapabilities.getState().askPath;
          setTeamUnread(teams && !newWork.known);
          const team = teams && newWork.known
            ? chosenSeats(askEligible(usableAuth ?? [], scopesRepos), dropped, optedIn, newWork.seats)
              .filter((key) => !targets.includes(key) && readyOptions.some((seat) => seat.key === key)) : [];
          const pressed = pressedForChat([...targets, ...team], selected === leadPressed.current ? selected : null);
          const opening = { ...requestedScope, clis: [...targets, ...team], primary,
            ...(useCapabilities.getState().chatChosenAgents && pressed.length > 0 ? { chosen: pressed } : {}),
            ...(pageSpec ? { startedOn: { route: window.location.pathname, label: pageSpec.title } } : {}) };
          let started: Awaited<ReturnType<typeof api.openChat>>;
          if (workflow === null) {
            started = await api.openChat({ ...opening, chatId: crypto.randomUUID(),
              ...(analysis !== null ? { workflow: analysis } : {}),
              ...(modelsAtOpen && typeof desiredModel === 'string' ? { model: desiredModel } : {}) });
          } else {
            const seed = { card: workflow.wireCard, source: 'command' as const,
              ...(workflow.option === null ? {} : { option: workflow.option }),
              ...(workflow.depth === null ? {} : { depth: workflow.depth }),
              ...(workflow.words === '' ? {} : { words: workflow.words }) };
            const body = JSON.stringify({ opening, seed });
            const requestId = commandSeed.current?.body === body ? commandSeed.current.requestId : crypto.randomUUID();
            commandSeed.current = { body, requestId };
            started = await api.openChat({ ...opening, seed, requestId });
            if (started.proposal === undefined) throw new Error(started.seedRefused?.error ?? 'Crew did not create the job proposal. Your draft is still here.');
            commandSeed.current = null;
          }
          const warm = started.seats.filter((seat) => seat.ok).map((seat) => seat.cliKey);
          if (targets.some((key) => !warm.includes(key))) throw new Error(started.refused?.[0]?.reason ?? 'The selected helper could not join.');
          id = started.chatId;
          leadPressed.current = null;
          pressesUsed();
          sentScope = started.scope;
          const offer = analysis === null ? null : indexOfferFor(started.scope);
          setIndexOffer(offer === null ? null : { ...offer, state: 'offer' });
          if (profiles.includes(profile) && profile !== 'auto') await setRunRigor(id, profile);
          setConversation({ chat: id, lead: primary, ancestors: [] });
          newDraftKey = 'chatws:' + id;
          if (attachment) moveQuestion(composerKey, attachment, newDraftKey);
          setResolvedScope({ chatId: id, value: started.scope });
          setChatModel({ chat: id, model: workflow === null && modelsAtOpen ? desiredModel ?? null : null });
          useLiveChatsStore.getState().upsert(id, warm, { origin: 'chat', title: words.trim() });
          if (workflow === null && !modelsAtOpen && typeof desiredModel === 'string') {
            const applied = await requestHandoff(id, primary, 'next_safe', desiredModel);
            if (applied.state !== 'done' || applied.conversationId !== id || applied.lead !== primary) {
              throw new Error(applied.refused?.why ?? 'Could not use this model. Your message is still here.');
            }
            setChatModel({ chat: id, model: desiredModel });
          }
        } else if (currentLead !== null && (primary !== currentLead ||
          (desiredModel !== undefined && desiredModel !== openModel))) {
          // A command in an existing chat draws its writer from Crew's current lead.
          // Finish the same handoff as a message before asking for a proposal.
          const result = await requestHandoff(id, primary, 'next_safe', desiredModel);
          const target = result.new_chat ?? (result.conversationId === id && result.lead === primary ? id : null);
          if (result.state !== 'done' || !target) {
            throw new Error(result.refused?.why ?? 'Could not switch helpers. Your message is still here.');
          }
          if (workflow !== null && target !== id) {
            throw new Error('The helper opened a different conversation. Your command is still here.');
          }
          setConversation({ chat: target, lead: primary, ancestors: target === id ? ancestors : [...ancestors, id] });
          id = target;
          setChatModel({ chat: id, model: desiredModel ?? null });
          useLiveChatsStore.getState().upsert(id, [primary], { origin: 'chat', title });
        }
        if (workflow !== null) {
          if (!openingWorkflow) {
            const posted = await postJob({
              chatId: id, projectId: project || null, card: workflow.wireCard,
              option: workflow.option, depth: workflow.depth, words: workflow.words, source: 'command',
              ...(priorAnswer && id === chat ? { priorAnswer } : {}),
              pickKey: `chatws-command:${id}`,
            });
            if (posted === null) return;
          }
          if (!currentPage()) return;
          rememberPage(id);
          setJobRev((value) => value + 1);
          setChosenAnswer(undefined);
          setDraft((current) => current === submittedDraft ? '' : current);
          return;
        }
        const sentKey = newDraftKey ?? composerKey;
        if (question) {
          if (chat !== null && id !== chat) {
            const destination = await api.getChat(id);
            sentScope = destination.chatId === id ? destination.scope : null;
          }
          verifyQuestionScope(question, sentScope);
        }
        const ref = !question && contextAvailable && includeDocument ? currentDocumentRef : null;
        const contextKey = currentDocument === undefined && deck !== null ? deckComposerKey(deck) : composerKey;
        const parts = selection !== undefined && selection.ref === ref ? selection.anchors : [];
        let artifact = ref === null ? null : await artifactContext(ref, parts, null, undefined, contextKey);
        if (parts.length > 0 && (artifact === null || artifact.version < 1)) {
          throw new Error('Could not confirm the part you selected. Select it again before sending.');
        }
        // On a fresh History open, the plugin may still be loading. Read the same document's saved head.
        const document = ref === null || (artifact?.version ?? 0) > 0 ? null : parseArtifactRef(ref);
        if (ref !== null && document !== null) {
          const saved = await getVersions(document.projectId, document.docId).catch(() => null);
          if (saved !== null && saved.head > 0) artifact = { ref, version: saved.head };
        }
        if (editingConversation && ref !== null &&
          (artifact?.ref !== ref || artifact.version < 1 || (shown !== undefined && shown > 0 && artifact.version !== shown))) {
          throw new Error('The version in the editor changed or is unavailable. Check the document and send again.');
        }
        // Crew binds a run chip to a scoped, content-addressed brief. A video
        // with no cut must never inherit another document from this thread.
        const context: ChatMessageContext | undefined = question ? (picked === null ? undefined : { artifact: picked })
          : contextAvailable && includeDocument && recordingContext !== null
          ? { page: 'run ' + recordingContext + ': Recording currently open in the editor' }
          : artifact !== null && artifact.version >= 1 ? { artifact } : undefined;
        let upload = uploaded.current;
        if (upload?.chat !== id || upload.files !== files) {
          upload = { chat: id, files, ids: await uploadChatFiles(id, files) };
          uploaded.current = upload;
        }
        if (attachment) pinQuestion(sentKey, attachment, picked);
        const message = question?.kind === 'about' ? messageWithAbout(words, [question]) : words.trim();
        const told = chatChoices(id);
        const toldSig = told?.packSig?.startsWith(SOURCES_MARK) === true ? told.packSig.slice(SOURCES_MARK.length) : '';
        const added = page ?? (sourcePack !== null && sourcePack.sig !== toldSig ? sourcePack.text : undefined);
        // A run line (the recording open in the editor) stays first: Crew reads its subject from there.
        const said = added === undefined ? undefined : pageField(context?.page === undefined ? added : context.page + '\n' + added);
        recovery.posted(turn);
        const sent = await api.sendChatMessage(id, message, targets, upload.ids,
          said === undefined ? context : { ...context, page: said, appearance: appearanceContext(id) });
        if (sourcePack !== null && (sourcePack.sig !== '' || toldSig !== '')) rememberChatChoices(id, {
          ...told, cli: primary, packSig: SOURCES_MARK + sourcePack.sig,
          chips: [...(chat === null ? chosenAccess : (told?.chips ?? []).filter((c) => c.kind === 'page' || WIRE_KINDS.has(c.kind))), ...sources],
          ...(sentScope ? { scope: sentScope } : {}),
        });
        if (attachment) moveQuestion(sentKey, attachment);
        if (!currentPage()) return;
        rememberPage(id);
        pageChat?.onStatus?.('thinking', id);
        if (sent.turnId !== undefined) setAwaiting({ id: sent.turnId, seats: sent.seats, text: words.trim(),
          attachments: files.map((file, index) => ({ id: upload.ids?.[index] ?? String(index), name: file.name })),
          ...(sent.runId !== undefined ? { runId: sent.runId } : {}),
          ...(sent.stepId !== undefined ? { stepId: sent.stepId } : {}),
        });
      }
      if (!currentPage()) return;
      setDraft((current) => current === submittedDraft ? '' : current);
      // Only the parts this message carried; one picked meanwhile is for the next.
      for (const chip of sentParts) removeAboutChip(composerKey, chip.key);
      setConsult([]);
      setFiles([]);
      uploaded.current = null;
      recovery.accepted(turn);
    } catch (cause) {
      if (newDraftKey !== null) {
        const drafts = useSessionDrafts.getState();
        if ((drafts.drafts[newDraftKey] ?? '') === '') drafts.setDraft(newDraftKey, words);
      }
      const said = recovery.refused(turn, cause);
      if (said !== null) setError(said);
    } finally {
      recovery.end(turn);
      setSending(false);
      sendLock.current = false;
    }
  }

  const helper = options.find((seat) => seat.key === active)?.label ?? 'a helper';
  const takenSeed = useRef<number | null>(null);
  useEffect(() => {
    const seed = pageChat?.seed;
    if (!seed || takenSeed.current === seed.nonce || !pageChat) return;
    if (seed.send && (sending || sendLock.current || waiting || closed || active === null || (chat !== null && transcript === undefined)
        || !readyOptions.some(seat => seat.key === active))) return;
    takenSeed.current = seed.nonce;
    pageChat.onSeedTaken?.(seed.nonce);
    // A page action must never submit someone's existing files or replace a
    // different unsent draft. In that case leave the combined text for review.
    const reviewFirst = draft.trim() !== '' && draft !== seed.text || files.length > 0 || consult.length > 0;
    setDraft(reviewFirst && draft.trim() && draft !== seed.text ? draft.trimEnd() + '\n\n' + seed.text : seed.text);
    if (seed.send && !reviewFirst) void send(seed.text, seed.text);
    else requestAnimationFrame(() => inputRef.current?.focus());
  });
  useEffect(() => {
    if (heldSend === null || newWorkState === 'idle') return;
    setHeldSend(null);
    if (heldSend.submittedDraft === draft) void send(heldSend.words, heldSend.submittedDraft, heldSend.selection);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the read answers: `send` and the draft are this render's.
  }, [heldSend, newWorkState]);
  // A message the person already sent on another page: it goes once, when the helpers and the scope are known. Words or
  // a scope changed meanwhile, files, or leaving the page mean the person is still deciding, so nothing is sent for them.
  const pendingScope = JSON.stringify([project, contextChoice, selected, sources.map((c) => [c.key, c.on]), question?.key ?? null]);
  const prepared = useRef({ draft, scope: pendingScope });
  const triedPending = useRef(false);
  useEffect(() => {
    if (draftId === null || pageKey !== null || chat !== null || triedPending.current) return;
    if (!workspaceReady || !discovered || roster === null || projectListLoading || sending || sendLock.current) return;
    triedPending.current = true;
    if (!takePendingSend(draftId)) return;
    if (draft.trim() === '' || draft !== prepared.current.draft || pendingScope !== prepared.current.scope || files.length > 0 || consult.length > 0) return;
    void send(draft, draft);
  });
  useEffect(() => {
    if (draftId === null) return undefined;
    // Mounted again on the same address it still waits; on any other address the person has left.
    return () => { if (new URLSearchParams(window.location.search).get('draft') !== draftId) dropPendingSend(draftId); };
  }, [draftId]);
  // What this page can answer now, from the records Studio already holds. One press asks it, as the words say.
  const wantsPrompts = pageChat !== undefined && pageChat.bare === undefined && chat === null && messages.length === 0;
  const suggestions = useMemo(() => !wantsPrompts ? [] : pagePrompts({
    ctx: pageContext({ pathname: window.location.pathname, search: window.location.search, runs, projects, repos: repos ?? [] }),
    runs, gates, clis: cliOptions(roster, scopesRepos), roster, projects, repos: repos ?? [],
    needRows: needsYouRows({ runs, gates, failedAt, attachedAt, projectIds: membership, chats: [], repos: repos ?? [], campaigns: [], now: Date.now() }),
  }), [wantsPrompts, runs, projects, repos, gates, roster, scopesRepos, failedAt, attachedAt, membership]);
  // A page that draws the conversation as its own body says who answers and links to it in full.
  const chromeHelper = active === null ? null : helper;
  const bare = pageChat?.bare !== undefined;
  useEffect(() => { sourceRef.current?.bare?.onChrome({ chatId: chat, helper: chromeHelper }); }, [chat, chromeHelper, bare]);
  const caption = consult.length > 0 ? 'Ask for a second opinion…' : pageSpec?.placeholder ?? 'Message ' + helper + '…';
  const projectName = projects.find((item) => item.id === project)?.name ?? (project === '' ? 'This workspace' : projectListLoading ? 'Loading project…' : 'Project name unavailable');
  const projectChoices: MenuItem[] = chat === null ? [
    { id: 'scope-none', label: 'This workspace', checked: project === '', onSelect: () => setProject('') },
    ...projects.filter((item) => item.status === 'active' && item.id !== 'default').map((item) => ({
      id: 'scope-' + item.id, label: item.name, checked: project === item.id, onSelect: () => setProject(item.id),
    })),
  ] : [{
    id: 'scope-current', label: projectName, checked: true, disabled: 'Project is set when the conversation starts.', onSelect: () => undefined,
  }];
  const chosenRepos = contextChoice.kind === 'repos' ? contextChoice.ids : [];
  function toggleRepo(id: string): void {
    const ids = chosenRepos.includes(id) ? chosenRepos.filter((repo) => repo !== id) : [...chosenRepos, id];
    if (ids.length <= REPOS_MAX) setContextChoice(ids.length === 0 ? { kind: 'project-default' } : { kind: 'repos', ids });
  }
  // The new chat's read access as the context pack names it.
  const chosenAccess: ScopeChip[] = contextChoice.kind === 'everything' ? [{ key: 'all-repos', kind: 'all-repos', label: 'All repos', on: true }]
    : contextChoice.kind === 'repos' ? chosenRepos.map((id): ScopeChip => ({
      key: `repo:${id}`, kind: 'repo', label: repos?.find((repo) => repo.id === id)?.name ?? id, ref: id, on: true,
    })) : contextChoice.kind === 'project-default' && project !== '' ? [{ key: `project:${project}`, kind: 'project', label: projectName, ref: project, on: true }] : [];
  // A job is named by its title once the list has it. It says what the question is about and starts nothing.
  const contextSources = sources.map((c) => {
    const run = c.kind === 'run' ? runs.find((view) => view.session.id === c.ref) : undefined;
    return run === undefined ? c : { ...c, label: jobTitle(run.session) };
  });
  const sourceCandidates: ScopeCandidate[] = pageChat ? [] : [
    ...(chat !== null ? [] : [
      ...projects.filter((item) => item.status === 'active' && item.id !== 'default' && item.id !== project)
        .map((item): ScopeCandidate => ({ key: `project:${item.id}`, kind: 'project', label: item.name, ref: item.id })),
      ...(repos ?? []).filter((repo) => !chosenRepos.includes(repo.id))
        .map((repo): ScopeCandidate => ({ key: `repo:${repo.id}`, kind: 'repo', label: repo.name, ref: repo.id })),
    ]),
    ...runs.slice(0, 200).map((view): ScopeCandidate => ({
      key: `run:${view.session.id}`, kind: 'run', label: jobTitle(view.session), ref: view.session.id, detail: RUN_WORDS[view.session.status] ?? view.session.status,
    })),
    ...Object.entries(docsByProject).flatMap(([mount, docs]) => docs.map((doc): ScopeCandidate => ({
      key: `doc:${mount}/${doc.name}`, kind: 'doc', label: doc.name, ref: doc.name, projectId: mount,
      detail: projects.find((item) => item.id === mount)?.name ?? mount,
    }))),
  ];
  function addSource(c: ScopeCandidate): void {
    if (c.kind === 'project') { if (chat === null) setProject(c.ref); return; }
    if (c.kind === 'repo') { if (chat === null) toggleRepo(c.ref); return; }
    changeSources(addChip(sources, { key: c.key, kind: c.kind, label: c.label, ref: c.ref, ...(c.projectId !== undefined ? { projectId: c.projectId } : {}) }));
  }
  const contextTitle = chat !== null ? describeResolvedScope(scope, { projects }) || (knownScope === null ? 'Reading chat scope…' : 'Read access unavailable')
    : seedDocument ? 'Repositories linked to the document'
    : contextChoice.kind === 'repos' ? contextChoice.ids.length > 1 ? contextChoice.ids.length + ' repositories'
        : repos?.find((repo) => repo.id === contextChoice.ids[0])?.name ?? 'Selected repository'
      : contextChoice.kind === 'everything' ? 'All repositories'
        : contextChoice.kind === 'project-default' && project !== '' ? projectName + ' repositories' : 'Platform context';
  const contextChoices: MenuItem[] = chat !== null ? [{
    id: 'current-scope', label: contextTitle, checked: scope !== null,
    disabled: 'Repository access is set when the conversation starts.', onSelect: () => undefined,
  }] : [
    {
      id: 'context-default', label: unfiledDocument ? 'Repositories linked to the document' : project === '' ? 'Platform context' : projectName + ' repositories',
      checked: contextChoice.kind === 'project-default', onSelect: () => setContextChoice({ kind: 'project-default' }),
    },
    ...(project === '' && !unfiledDocument ? [] : [{
      id: 'context-system', label: 'Platform context', checked: contextChoice.kind === 'system',
      onSelect: () => setContextChoice({ kind: 'system' }),
    }]),
    {
      id: 'context-all', label: 'All registered repositories', checked: contextChoice.kind === 'everything',
      disabled: sending ? 'Wait for the message to send.' : null, onSelect: () => setContextChoice({ kind: 'everything' }),
    },
    ...(repos ?? []).map((repo) => ({
      id: 'context-repo-' + repo.id, label: repo.name, multi: true, checked: chosenRepos.includes(repo.id),
      disabled: sending ? 'Wait for the message to send.'
        : chosenRepos.length >= REPOS_MAX && !chosenRepos.includes(repo.id) ? 'Choose at most ' + REPOS_MAX + ' repositories.' : null,
      onSelect: () => toggleRepo(repo.id),
    })),
  ];
  if (!question && (currentDocumentRef !== null || recordingContext !== null) && contextAvailable) contextChoices.push({
    id: 'context-document',
    label: recordingContext !== null ? 'Include recording job' : editingConversation ? 'Include ' + (panelDocument?.title ?? group?.binding.title ?? 'this work')
      : currentDocument?.ref === currentDocumentRef ? 'Include ' + currentDocument.title : 'Include current document',
    multi: true, checked: includeDocument,
    disabled: sending ? 'Wait for the message to send.' : null, onSelect: () => setIncludeDocument((value) => !value),
  });
  const rigorChoices: MenuItem[] = (jobProfiles.length > 0 ? jobProfiles : profiles).map((value) => ({
    id: 'rigor-' + value, label: rigorLabel[value], checked: value === profile,
    disabled: sending ? 'Wait for the message to send.' : null, onSelect: () => { void changeProfile(value); },
  }));
  const localDefault = localSeat === null ? undefined : localModels?.defaults[localSeat];
  const appliedSelection = active === currentLead ? currentModel : null;
  const chosenModel = desiredModel === undefined ? appliedSelection : desiredModel;
  const modelsForSeat: AgentModelCatalog['models'] = [
    ...(catalog?.models ?? []),
    ...(localSeat === null ? [] : localModels?.backends.filter((backend) => backend.seats.includes(localSeat))
      .flatMap((backend) => backend.models.map((model) => {
        const id = backend.name + '/' + model;
        return { id, label: id };
      })) ?? []),
  ];
  const chosenOption = modelsForSeat.find((model) => model.id === chosenModel || model.alias === chosenModel);
  if (chosenModel !== null && chosenOption === undefined) modelsForSeat.push({ id: chosenModel, label: chosenModel });
  const defaultId = defaults?.model ?? localDefault ?? catalog?.defaultModel;
  const defaultLabel = modelsForSeat.find((model) => model.id === defaultId)?.label ?? defaultId;
  const chatModelHint = 'This model answers in chat. Jobs use their assigned seats and review settings.';
  const modelDisabled = sending ? 'Wait for the message to send.' : null;
  const modelChoices: MenuItem[] = [{
    id: 'model-default', label: defaultLabel ? 'Default · ' + defaultLabel : active === null ? 'Choose an agent first' : helper + ' default',
    checked: active !== null && chosenModel === null,
    disabled: canChooseModel ? modelDisabled : active === null ? 'The model follows the agent.' : 'This CLI uses its configured model.',
    onSelect: () => chooseModel(null),
  }];
  if (canChooseModel) {
    if (catalogSeat !== null && catalog === undefined) modelChoices.push({
      id: 'model-loading', label: 'Loading models…', disabled: '', onSelect: () => undefined,
    });
    if (catalog === null) modelChoices.push({
      id: 'model-retry', label: 'Retry loading models', onSelect: () => { setAgentCatalog(null); setCatalogRetry((n) => n + 1); },
    });
    for (const model of modelsForSeat) modelChoices.push({
      id: 'model-' + model.id, label: model.label, checked: chosenModel === model.id || chosenModel === model.alias,
      disabled: modelDisabled, onSelect: () => chooseModel(model.id),
    });
    modelChoices.push({
      id: 'model-custom', label: 'Type a model ID…', disabled: draft.trim() === '' ? null : 'Send or clear your draft to type a command.',
      onSelect: () => { setDraft('/model '); inputRef.current?.focus(); },
    });
  }
  if (localSeat !== null) modelChoices.push({
    id: 'model-settings', label: 'Local Models settings ↗',
    onSelect: () => { window.open(settingsPath('local'), '_blank', 'noopener'); },
  });
  // Opening a job must not silently select the newest job in this conversation.
  // Resolve membership before selecting anything, including after a cold reload.
  const wantedJob = pageKey === null ? new URLSearchParams(window.location.search).get('job') : null;
  const linkedJob = chatRuns.find(run => run.session.id === wantedJob)?.session.id ?? null;
  // Team members can read a job without permission to open its author's transcript.
  // Only link to outputs attached to this chat. An explicit job link must stay exact.
  const sharedJobs = chat !== null && missingTranscript === chat && transcript === undefined
    ? chatRuns.filter(run => runChatIdOf(run) === chat && (wantedJob === null || wantedJob === run.session.id))
    : [];
  const viewingJobs = sharedJobs.length > 0;
  const linkedLineage = linkedJob === null ? null
    : jobs.find(({ job }) => jobRunId(job, chatRuns) === linkedJob)?.job.lineage ?? null;
  const selectedLink = useRef<string | null>(null);
  const openedLink = useRef<string | null>(null);

  useEffect(() => {
    if (!linkedJob || !chat) {
      selectedLink.current = null;
      openedLink.current = null;
      return;
    }
    const sessionId = root ?? chat;
    const key = JSON.stringify([sessionId, linkedJob]);
    if (selectedLink.current !== key) {
      selectedLink.current = key;
      useRunPanel.getState().pick(sessionId, linkedJob);
      const host = useHostPanel.getState();
      host.setTab(RUN_TAB);
      host.setFolded(false);
    }
    if (linkedLineage && openedLink.current !== key) {
      openedLink.current = key;
      followTail.current = false;
      setReviewJob(linkedLineage);
    } else if (!linkedLineage && narrowPanel && openedLink.current !== key && transcript) {
      openedLink.current = key;
      useHostPanel.getState().setOverlay(true);
    }
  }, [linkedJob, linkedLineage, root, chat, narrowPanel, transcript]);
  // A closed conversation can lose its live scope while its answer run still records the project.
  // Use that record for the details label without assigning a project to the composer.
  const recordedProject = closed && scope === null
    ? chatRuns.filter((run) => runChatIdOf(run) === chat && run.session.ask_path === true).at(-1)?.session.project_id
    : null;
  const detailsProjectName = recordedProject
    ? projects.find((item) => item.id === recordedProject)?.name ?? 'Project name unavailable'
    : projectName;
  const lineages = useMemo(() => jobs.map(({ job }) => job), [jobs]);
  const { ticks } = useJobHistory(lineages, chatRuns);
  // In the editor the record belongs to the exact open document or recording.
  // Don't present another run's controls while its evidence is off screen.
  const recordRuns = inEditor ? (editorJob ? [editorJob] : []) : chatRuns;
  const recordNames = new Map<string, string>();
  for (const { job } of jobs) {
    const proposal = job.head.proposal;
    if (proposal.kind !== 'create') continue;
    const runId = jobRunId(job, chatRuns);
    if (runId) recordNames.set(runId, proposal.what.label.split(' · ').filter((label, index, parts) => parts.indexOf(label) === index).join(' · '));
  }
  const linkedJobRuns = jobs.map(({ job }) => jobRunId(job, chatRuns)).filter((id): id is string => id !== null);
  // Crew permits planning while a job is live, but checks for conflicts again at Start.
  // A completed chat answer waiting for another message is not a job that holds this chat.
  const liveJob = chatRuns.find((view) => chat !== null && runChatIdOf(view) === chat &&
    !view.session.ask_path && isLiveStatus(view.session.status));
  const activePassage = liveJob && jobs.find(({ source, job }) => source === chat &&
    jobRunId(job, chatRuns) === liveJob.session.id)?.job;
  const liveJobLabel = activePassage?.head.proposal.what.label;
  const gateActions = useGateActionStore(state => state.byGate);
  const waitForJob = liveJob && (answerPending(gateActions[liveJob.session.id]) && liveJob.session.status === 'awaiting_human'
    ? 'Your answer is being processed.'
    : liveJob.session.status === 'awaiting_human'
    ? (liveJobLabel ?? 'The current job') + ' needs a decision.'
    : (liveJobLabel ?? 'Another job') + ' is running.');
  const projectDraft = useSessionDrafts((state) => state.drafts['chatws:new'] ?? '');
  const canMoveDraft = !closed && !sending && !waiting && binding === null && files.length === 0 &&
    consult.length === 0 && projectDraft === '' && scope?.kind === 'project' && project !== '' && scope.projectId === project;
  function moveDraftToNewChat(): void {
    const drafts = useSessionDrafts.getState().drafts;
    if (!canMoveDraft || sendLock.current || drafts['chatws:new'] || drafts[composerKey] !== draft) return;
    selectChat(null);
    setProject(project);
    setSelected(active);
    leadPressed.current = null;
    // A reopened conversation may have a model before this tab has a local choice.
    if (desiredModel === undefined && chosenModel !== null) chooseModel(chosenModel);
    setProfile(profile);
    setDraft('');
    useSessionDrafts.getState().setDraft('chatws:new', draft);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  const jobRunIds = new Set(linkedJobRuns);
  // The job Voice means by "this job": the only one here, or the one the person opened. With several and none chosen
  // there is no answer to that, so the microphone is not offered.
  const voiceJobs = [...new Set(linkedJobRuns)];
  const pickedRun = useRunPanel((state) => state.picked);
  const chosenJob = linkedJob ?? (pickedRun !== null && pickedRun.sessionId === (root ?? chat) ? pickedRun.runId : null);
  const voiceFocusRun = voiceJobs.length === 1 ? voiceJobs[0]!
    : chosenJob !== null && voiceJobs.includes(chosenJob) ? chosenJob : null;
  const conversationLoading = chat !== null && transcript === undefined && readingError === null;
  // Voice answers the only waiting decision when none is named, and "this job" falls to the only running one when it
  // cannot find the job in focus. Offer the microphone only while neither can mean a job other than the one shown here.
  const voiceFinds = voiceFocusRun === null || runs.some((run) => run.session.id === voiceFocusRun && isLiveStatus(run.session.status))
    || runs.filter((run) => isOver(run.session)).slice(0, VOICE_RECENT)
      .some((run) => run.session.id === voiceFocusRun);
  const otherDecision = voiceFocusRun !== null && gates[voiceFocusRun] === undefined && Object.keys(gates).length > 0;
  // Its jobs are not known until its record is read, also when that read failed.
  const jobsUnknown = chat !== null && transcript === undefined;
  const voiceUnclear = jobsUnknown || (voiceFocusRun === null && voiceJobs.length > 0) || !voiceFinds || otherDecision;
  const voicePageRun = conversationLoading ? null : voiceFocusRun;
  useEffect(() => {
    setVoicePageFocus(voicePageRun);
    return () => setVoicePageFocus(null);
  }, [voicePageRun]);
  // The voice shortcut works on every page, so it waits here for the same reason the microphone does, and says so.
  const [voiceHeld, setVoiceHeld] = useState(false);
  useEffect(() => {
    setVoiceHeld(false);
    if (!voiceUnclear) return undefined;
    setVoicePageHold(() => setVoiceHeld(true));
    return () => setVoicePageHold(null);
  }, [voiceUnclear]);
  const jobQuestions = useElicitationStore((state) => state.elicitations);
  // The jobs whose question this conversation draws itself (on the job, or above the box): never a second time in Needs you.
  // An answer turn's own gate is not drawn here, and a question not read yet is not on screen: those stay in the list.
  const askedHere = chatRuns.filter(({ session }) => jobQuestions[session.id] !== undefined
    || (gates[session.id] !== undefined && !isAskTurnRun(session))).map(({ session }) => session.id);
  const atStart = chat === null && messages.length === 0 && deck === null;
  startScreen.current = atStart;
  const answersByChat = useMemo(() => new Map(conversationChatIds.map((id) => [id,
    chatAnswers(transcripts[id]?.messages ?? [], runs.filter((r) => r.session.ask_path === true && runChatIdOf(r) === id)),
  ])), [conversationChatIds, runs, transcripts]);
  const chatFiles = [...chatIds].flatMap((id) => transcripts[id]?.attachments ?? []);
  const cost = chatCost(messages);
  const reviewThreads = consultations.flatMap(({ opinions }) => opinions).filter((opinion) => opinion.chatId !== undefined);
  const newestUserTurn = messages.filter((message) => message.kind === 'user').at(-1)?.turn;
  const appLaunchHold = waiting || sending ? 'Wait for the current turn to finish.'
    : files.length > 0 || binding !== null ? 'Finish the current message before starting an App.'
      : draft.trim() === '' ? 'Type a brief first.' : null;


  const canDiscuss = attached && !viewingJobs && contextAvailable && (chat === null || transcript !== undefined);
  const inPanel = editingConversation && canDiscuss;
  const [composerHost] = useState(() => {
    const node = document.createElement('div');
    node.className = 'wk-chatws-compose';
    return node;
  });
  const footer = useRef<HTMLDivElement>(null);
  const chatSlot = useRef<HTMLDivElement>(null);
  const chatScroll = useRef<HTMLDivElement>(null);
  // Keep one set of controls and a single draft. Moving the host node preserves the
  // textarea, uploads, voice session and pending decisions when switching tabs.
  useLayoutEffect(() => {
    const target = inPanel ? chatSlot.current : footer.current;
    if (target !== null && composerHost.parentElement !== target) target.appendChild(composerHost);
  }, [inPanel, composerHost, viewingJobs, group?.key, panelTab]);
  useLayoutEffect(() => () => { composerHost.remove(); }, [composerHost]);
  useLayoutEffect(() => {
    if (!inPanel || !chatScroll.current) return;
    chatScroll.current.scrollTop = chatScroll.current.scrollHeight;
  }, [inPanel, group?.key, messages]);

  const composerProps: React.ComponentProps<typeof Composer> = {
    composerKey, variant: 'session', text: draft, setText: setDraft, inputRef,
    onSend: (message, opts) => { void send(message, draft, opts?.artifact); }, placeholder: caption, ariaLabel: 'Conversation message', answerOnly: !preparedWorkflow,
    callerHandlesWorkflows: true, navigate, contextProjectId: project || null,
    workflowNotice: waitForJob ? <p role="status" className="wk-composer-hint">
      {waitForJob} You can plan here. Finish that job before starting another.
      {canMoveDraft && <> <button type="button" className="wk-link" onClick={moveDraftToNewChat}>
        Move draft to a new chat in this project
      </button></>}
    </p> : chosenModel != null && <p role="note" className="wk-composer-hint">{chatModelHint}</p>,
    // A chat opened with a job card and no message yet still takes a change of its helpers, as Crew holds them.
    jobChatId: pageKey === null && !closed && transcript !== undefined && jobs.some((entry) => entry.source === chat) ? chat : null,
    chatHasPersonMessage: messages.some((item) => item.kind === 'user') || liveTurn,
    onJobChanged: () => setJobRev((value) => value + 1), jobRev,
    voiceFocusRun, voiceContextLoading: voiceUnclear,
    suggestions: suggestions.map((prompt, index) => ({
      id: 'page-prompt-' + index, label: prompt.label, title: files.length > 0 ? 'Puts this question in the box' : 'Asks this now',
      onPick: () => {
        if (files.length === 0 && active !== null) { void send(prompt.text); return; }
        setDraft(prompt.text);
        inputRef.current?.focus();
      },
    })),
    pendingAttachments: files.length > 0 && <ul className="wk-chatws-files" aria-label="Files to attach">
      {files.map((file, index) => <li key={index}>
        <span title={file.name}>{file.name}</span>
        <button type="button" aria-label={'Remove ' + file.name} disabled={sending}
          onClick={() => setFiles((current) => current.filter((_, position) => position !== index))}><X size={13} aria-hidden /></button>
      </li>)}
    </ul>,
    controls: (workflowPicker) => <div className="wk-chatws-tools" role="group" aria-label="Message controls">
      {attachmentsAvailable && <>
        <input ref={fileInput} type="file" hidden multiple aria-label="Files to attach"
          accept={CHAT_ATTACHMENT_LIMITS.mediaTypes.join(',')}
          onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = ''; }} />
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--icon" data-studio-part="ChatAttachment" aria-label="Attach files" title="Attach files"
          disabled={sending || consult.length > 0 || preparedWorkflow} onClick={() => fileInput.current?.click()}><Paperclip size={15} aria-hidden /></button>
      </>}
      {workflowPicker}
      <ChatCliPicker options={options} value={active} onChange={(key) => { setSelected(key); leadPressed.current = key; saveChatCli(key); setConsult([]); }}
        locked={!mayChange && currentLead !== null} onSignIn={navigate} moreHelpersHref={AGENTS_PATH} moreHelpersLabel="Add a helper or connect a CLI" />
      <div ref={modelMenu} className="wk-chatws-model-control">
        <OverflowMenu key={active} label={active === null ? 'Model' : 'Model for ' + helper}
          description={canChooseModel ? chatModelHint : null}
          text={chosenOption?.label ?? chosenModel ?? defaultLabel ?? 'Model'}
          icon={<Cpu size={15} aria-hidden />} items={modelChoices} data-testid="chatws-model" />
      </div>
      {pageChat?.chips === undefined && <OverflowMenu label="Project scope" text={project === '' ? 'Project' : projectName}
        icon={<Folder size={15} aria-hidden />} items={chat === null && workflowKey !== null && jobHasOwnScope(workflowKey) ? held(projectChoices) : projectChoices} data-testid="chatws-project" />}
      {pageChat?.chips === undefined && <OverflowMenu label="What the agent can see" text="Context" icon={<Layers size={15} aria-hidden />}
        items={chat === null && preparedWorkflow ? held(contextChoices) : contextChoices} data-testid="chatws-context" />}
      {workspaceReady && !closed && chat !== null
        && resolvedScope?.chatId === chat && resolvedScope.value?.projectId != null && (
        <OverflowMenu label="Build an App" description={hasAuthToken() ? JOB_VISIBILITY_LINE : null} icon={<LayoutGrid size={15} aria-hidden />} items={[
          { id: 'build-app', label: 'Build App from this brief', disabled: appLaunchHold, onSelect: () => void buildApp(false) },
          { id: 'build-solo-app', label: 'Build with one seat and accept it myself', disabled: appLaunchHold, onSelect: () => void buildApp(true) },
        ]} />
      )}
      {rigorChoices.length > 0 && <OverflowMenu label="Rigor" text={'Rigor: ' + rigorLabel[profile]}
        icon={<Gauge size={15} aria-hidden />} items={rigorChoices} data-testid="chatws-rigor" />}
      {opinionsOpen && availableAdvisers.length > 0 && <OverflowMenu label="Ask for an opinion"
        icon={<Users size={15} aria-hidden />} {...(consult.length > 0 ? { text: 'Ask ' + consult.length } : {})}
        items={availableAdvisers.map((seat) => ({
          id: seat.key, label: seat.label, multi: true, checked: consult.includes(seat.key),
          disabled: files.length > 0 ? 'Send the attached files in the main conversation first.' : null,
          onSelect: () => setConsult((current) => current.includes(seat.key) ? current.filter((key) => key !== seat.key) : [...current, seat.key]),
        }))} data-testid="chatws-opinion-settings" />}
    </div>,
  };

  const showConsultation = ({ prompt, opinions, source, at }: Consultation): React.ReactElement => (
    <details className="wk-chatws-branch" key={opinions.map((opinion) => opinion.chatId).filter(Boolean).join(',') || source + ':' + at + ':' + prompt}>
      <summary><Users size={16} aria-hidden /> <span>{opinions.map(({ name }) => name).join(' · ')}</span><small>Advisory opinion</small><ChevronDown size={16} aria-hidden /></summary>
      <p className="wk-chatws-side-prompt">{prompt}</p>
      {opinions.map((opinion) => <OpinionReply key={opinion.key} opinion={opinion} />)}
    </details>
  );

  const jobCards = jobs.map(({ job, source }, index) => {
    const id = jobRunId(job, chatRuns);
    const activity = ticks.filter((tick) => tick.key.startsWith(job.lineage + ':'));
    const run = chatRuns.find((view) => view.session.id === id);
    const session = run?.session;
    const asksForAnswer = id != null && jobQuestions[id] !== undefined &&
      (session?.status === 'executing' || session?.status === 'awaiting_human');
    const unit = session?.status === 'executing' ? run?.units[session.unit_ix] : undefined;
    const reviewer = unit?.role === 'evaluator' && unit.assigned_cli
      ? seatKeyName(unit.assigned_cli, roster) : null;
    const showsDocument = currentDocument?.lineage === job.lineage || ((inEditor || panelOpen) && documentJob?.job.lineage === job.lineage);
    const pausedProposal = closed && source === chat && id === null && job.state !== 'decided';
    const showsGateChoice = helperGatesAvailable && source === chat && index === jobs.length - 1 &&
      !pausedProposal && job.state === 'open' && job.head.proposal.helperGateChoice === true;
    const replies = run && !showsDocument && job.head.proposal.kind === 'job' && runChatIdOf(run) === source
      ? run.session.status === 'awaiting_human' ? heldAnswerSteps(run) : completedAnswerSteps(run) : [];
    const check = run && replies.length ? answerCheck(run, replies) : undefined;
    // The job's card folds when it ends, so its review stands under it, unless a reviewer's own message below says the same.
    const ended = run ? endedReview(run) : null;
    const reviewShown = run !== undefined && replies.some((step) => step.review && reviewLine(stepReview(run.units, null, step.ord)) === reviewLine(ended));
    const prior = (job.head.proposal as { priorInput?: { runId: string; quote: string; evidence: string } }).priorInput;
    const from = prior && job.decision === 'go' && jobs.some(item => item.source === source &&
      item.job.decision === 'go' && item.job.runId === prior.runId)
      ? chatRuns.find(item => item.session.id === prior.runId && runChatIdOf(item) === source) : undefined;
    const earlier = from && completedAnswerSteps(from).find(step => !step.review);
    const inputSource = prior && earlier ? {
      quote: prior.quote, review: prior.evidence === 'reviewed' ? reviewOf(from) : null,
      open: () => openSheet({ kind: 'step', runId: prior.runId, ord: earlier.ord }, 'did'),
    } : undefined;
    // Surface the next action in the conversation. An inactive proposal stays
    // folded. Run and decision identities still come from the existing passage.
    const newest = index === jobs.length - 1 && source === chat && !pausedProposal;
    const choice = id == null ? undefined : gateActions[id];
    const decisionLabel = decisionWord(session?.status, choice);
    const needsDecision = decisionLabel === 'Needs a decision';
    // A reshape replaces its own held job. All other known conflicts
    // stay visible at the start action until the live job finishes.
    const proposal = job.head.proposal;
    const replacesHeld = proposal.reshapes === liveJob?.session.id && proposal.heldRejected !== true;
    const pendingJob = liveJob && activePassage && waitForJob && source === chat &&
      job.state === 'open' && activePassage.lineage !== job.lineage && !replacesHeld &&
      !['theme', 'cut', 'onboard'].includes(proposal.kind) ? {
        reason: waitForJob + ' You can start this plan when it finishes.',
        inspect: () => setReviewJob(activePassage.lineage),
      } : undefined;
    const pending = job.state === 'open' || job.state === 'revising' || job.state === 'accepting';
    const running = session?.status === 'executing' || session?.status === 'planning' || session?.status === 'distributing';
    // A panel can only be opened from a visible card. Let the job disclosure
    // keep its own open state when a rail closes, including in full screen.
    // Otherwise React folds the ancestor of the editor while the rest of the UI is inert.
    // Keep the same card open while its answer queues, sends and awaits the run's acknowledgement.
    // Folding on the label change hides InlineUndo and triggers the fallback to the run page.
    const show = currentDocument?.lineage === job.lineage || showsGateChoice || asksForAnswer || decisionLabel !== null ||
      (newest && (pending || running || (job.decision === 'go' && id !== null && !session)));
    return <Fragment key={job.lineage}><details data-studio-part="JobDetails" data-lineage={job.lineage} data-run-id={id ?? undefined} className="wk-chatws-review-job" open={show || undefined}
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        const open = event.currentTarget.open;
        setExpandedJobs((current) => {
          if (current.has(job.lineage) === open) return current;
          const next = new Set(current);
          if (open) next.add(job.lineage);
          else next.delete(job.lineage);
          return next;
        });
      }}>
      <summary><span>{job.head.proposal.what.label === job.head.proposal.shape?.card
        ? workflowLabel(job.head.proposal.what.label) : job.head.proposal.what.label}</span>
        <small>{session?.landing_failed != null ? documentCheckWords(session.landing_failed.reason) !== null ? 'Finished, not saved' : 'Couldn’t save'
          : decisionLabel && answerPending(choice) ? decisionLabel
          : asksForAnswer ? 'Has a question'
          : needsDecision ? decisionLabel
            : reviewer !== null ? `${reviewer} is reviewing`
              : pausedProposal ? transcript?.chat.resumable ? 'Conversation paused' : 'Conversation closed'
                : replies.length > 0 ? 'Finished'
                  : running ? 'In progress'
                    : job.state === 'decided' ? 'View job' : 'Review proposal'}</small>
      </summary>
      {pausedProposal ? (
        <>
          <p>{job.head.proposal.brief ?? job.head.proposal.words}</p>
          {transcript?.chat.resumable === true && <button type="button" className="wk-link" disabled={sending}
            onClick={() => void resumeChatTransport()}>Resume to edit or start</button>}
        </>
      ) : <RunHostProvider value={{
        runId: id, chatPanel: true,
        ...(!closed ? { askArtifact: (binding) => {
          const ref = artifactRefOf(binding.projectId, binding.docId);
          if (ref === null) return;
          if (question) moveQuestion(composerKey, question);
          setAskedDocument(ref);
          setIncludeDocument(true);
          inputRef.current?.focus();
        } } : {}),
      }}>
        <JobPassage inline pendingJob={pendingJob} chatId={source} lineage={job} runs={chatRuns} sessionId={composerKey} settled={!showsDocument && !expandedJobs.has(job.lineage) && index < jobs.length - 1}
          revisionText={source === chat && !closed && !pageChat ? transcripts[source]?.messages.flatMap(row =>
            row.kind === 'user' && row.turnId === job.head.turnId
              ? [displayText(splitAskContext(row.text).typed)] : [])[0] : undefined}
          rigorProfile={source === chat && jobProfiles.includes(profile) ? profile : undefined}
          navigate={navigate} say={(text) => {
            if (source !== chat || closed || waiting || sendLock.current) return false;
            void send(text);
            return true;
          }} onChanged={() => setJobRev((value) => value + 1)} />
      </RunHostProvider>}
      {activity.length > 0 && <section aria-label="Job activity" data-studio-part="JobHistory" className="wk-chatws-job-history">
        <h4>Activity</h4>
        {activity.map((tick) => <JobTickLine key={tick.key} text={tick.text} at={tick.at} notNowPid={tick.notNowPid} />)}
      </section>}
    </details>
    {ended !== null && !reviewShown && <p className="wk-chatws-job-review" data-studio-part="JobReview"><ReviewLine review={ended} /></p>}
    {run && replies.map((step) => <StepMessageView key={run.session.id + ':' + step.ord}
      runId={run.session.id} step={step} who={seatResponder(step.cli!, roster)} checkWord={null}
      check={step.review ? undefined : check}
      openCheck={ord => openSheet({ kind: 'step', runId: run.session.id, ord }, 'did')}
      inputSource={step.review ? undefined : inputSource}
      offerAnswer={answerContext && run.session.status === 'completed' && source === chat && job.decision === 'go' && job.runId === run.session.id && !step.review ? offerAnswer : undefined}
      onUseAnswer={mayQuote && !sending ? pickAnswer : undefined}
      at={null} onOpen={() => openSheet({ kind: 'step', runId: run.session.id, ord: step.ord }, 'did')} evaluator={step.review ? 'Review' : null} answer={!step.review}
      review={step.review ? stepReview(run.units, null, step.ord) : null} />)}
    </Fragment>;
  });

  // Keep each passage next to the request that made it. A full-height saved editor at the
  // bottom of the timeline would otherwise cover every future question and answer.
  const jobsByTurn = new Map<number, React.ReactElement[]>();
  const unplacedJobs: React.ReactElement[] = [];
  const turns = [...turnSources].filter(([, source]) => source.chat !== undefined);
  jobs.forEach(({ source, job }, index) => {
    const own = turns.filter(([, turn]) => turn.chat === source);
    const anchor = own.find(([, turn]) => turn.id === job.head.turnId)
      ?? own.filter(([, turn]) => turn.at !== undefined && turn.at <= job.head.at).at(-1);
    const request = originalJobRequest(job);
    const card = request === null ? jobCards[index]! : (
      <Fragment key={job.lineage}>
        <div className="wk-chatws-round">
          <ChatThread messages={[{ kind: 'user', text: request.text }]} view="full" layout="list"
            seatOrder={[]} items={[]} userDetails={{ at: request.at }} />
        </div>
        {jobCards[index]}
      </Fragment>
    );
    if (anchor !== undefined) jobsByTurn.set(anchor[0], [...jobsByTurn.get(anchor[0]) ?? [], card]);
    else if (own.length > 0 && job.head.at > 0) jobsByTurn.set(0, [...jobsByTurn.get(0) ?? [], card]);
    else unplacedJobs.push(card);
  });

  // Context receipts, rather than proximity in the timeline, connect each turn to this work.
  const scopedTurns = new Set<string>();
  if (group !== null && panelTab === 'chat' && canDiscuss && (panelRef !== null || recordingRun !== null)) {
    for (const id of conversationChatIds) {
      for (const row of transcripts[id]?.messages ?? []) {
        if (row.kind !== 'context') continue;
        const match = panelRef !== null ? row.artifact?.ref === panelRef
          : id === chat && row.runs?.some(run => run.id === recordingRun);
        if (match) scopedTurns.add(JSON.stringify([id, row.turnId]));
      }
    }
  }
  const scopedMessages = scopedTurns.size === 0 ? [] : groupRounds(messages).flatMap(round => {
    const owner = turnSources.get(round.user?.turn ?? -1);
    return owner?.chat && scopedTurns.has(JSON.stringify([owner.chat, owner.id])) && round.user ? [round.user, ...round.seats] : [];
  });
  const editorChat = group === null || viewingJobs ? undefined : (
    <ChatConversation historyRef={chatScroll} composerRef={chatSlot} header={<>
        <strong>{group.adapter.docTitle?.() ?? group.binding.title}{shown ? ' · v' + String(shown) : ''}</strong>
        {canDiscuss && !closed && <p>Messages go to {helper} in this conversation. {!includeDocument ? 'Work context is off.' : recordingContext !== null ? 'The job brief is included.' : 'This work is included.'}</p>}
        {editorJob !== undefined && <details>
          <summary>{group.editor.title} job · {editorJob.session.status.replaceAll('_', ' ')}</summary>
          <p>Job agents · {[...new Set(editorJob.units.flatMap(unit => {
            const cli = unit.assigned_cli;
            return cli && editorJob.session.clis.includes(cli) ? [options.find(o => o.key === cli)?.label ?? cli] : [];
          }))].join(', ') || 'No agent assignment recorded'}</p>
        </details>}
    </>}>
        {scopedMessages.length > 0 ? showMessages(scopedMessages, answerName)
          : <p className="wk-host-note">{canDiscuss ? 'Messages that include this work will appear here.' : 'This editor has no linked conversation available here.'}</p>}
        {inPanel && waiting && <p role="status" className="wk-host-note">Waiting for {helper}…</p>}
        {(!canDiscuss || binding !== null) && <>
          {binding !== null && <p>The current job is waiting for your answer.</p>}
          <button type="button" className="wk-btn" onClick={() => {
            if (inEditor) useHostChrome.getState().exitFull();
            const panel = useHostPanel.getState();
            panel.closeGroup(); panel.setOverlay(false);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}>Return to conversation</button>
        </>}
    </ChatConversation>
  );

  const latest = awayFromTail && !atStart && <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm wk-chatws-latest"
              aria-label="Jump to latest" title="Jump to latest"
              onClick={() => {
                const node = timelineRef.current;
                if (node === null) return;
                followTail.current = true;
                keepLatestVisible();
                setAwayFromTail(false);
              }}><ArrowDown size={14} aria-hidden /> <span>Jump to latest</span></button>;

  return (
    <section className="wk-chatws" data-compact={compact || undefined} data-dragging={dragging || undefined} aria-label="Conversation workspace" {...fileHandlers}>
      {historyOpen && <ChatHistoryRail currentId={chat} onOpen={(item) => {
        if (pageChat) navigate(conversationPath({ conversation: item.id }));
        else selectChat(item.id, item.cli);
      }} onClose={() => setHistoryOpen(false)} />}
      <div className="wk-chatws-main">
        {bare ? <div className="wk-chatws-actions">{latest}</div> : <header className="wk-chatws-header">
          {pageChat?.expanded && <button type="button" data-return-page className="wk-btn wk-btn--quiet" onClick={pageChat.back}
            aria-label={'Back to ' + pageSpec?.title}><ArrowLeft size={16} aria-hidden /> Back</button>}
          <div className="wk-chatws-header-title"><MessageSquare size={17} aria-hidden /><h1>{viewingJobs ? 'Job record' : pageSpec?.title ?? title}</h1></div>
          <div className="wk-chatws-actions">
            {compact && <button type="button" data-expand-page className="wk-chatwin-btn" onClick={pageChat.expand}
              aria-label="Expand conversation" title="Expand conversation"><Maximize2 size={15} aria-hidden /></button>}
            {compact && pageChat.headerEnd}
            {!compact && <button type="button" className="wk-btn wk-btn--quiet" aria-pressed={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><History size={15} aria-hidden /> History</button>}
            {!pageChat && chat !== null && transcript !== undefined && !closed && !viewingJobs && (ending === null
              ? <button type="button" className="wk-btn wk-btn--quiet" data-testid="chatws-end" title="End this chat. Its history stays." disabled={sending} onClick={() => setEnding('ask')}>End chat</button>
              : <span className="wk-chatws-end" role="group" aria-label="End this chat?">
                <span>End this chat? Its history stays.</span>
                <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="chatws-end-confirm" disabled={ending === 'busy'}
                  onClick={() => { void endChat(); }}>{ending === 'busy' ? 'Ending…' : 'End chat'}</button>
                <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="chatws-end-cancel" disabled={ending === 'busy'} onClick={() => setEnding(null)}>Keep it open</button>
              </span>)}
            {latest}
          </div>
        </header>}
        <div className="wk-chatws-thread">
        <div ref={timelineRef} className="wk-chatws-timeline" role="region" aria-label="Conversation"
          onWheelCapture={releaseJobPosition} onTouchStartCapture={releaseJobPosition} onPointerDownCapture={releaseJobPosition}
          onKeyDownCapture={releaseJobPosition} onBlurCapture={releaseJobPosition} onClickCapture={readInPlace} onScroll={(event) => {
          const node = event.currentTarget;
          // When a placeholder is replaced, WebKit can send a scroll clamped to
          // the shorter intermediate layout. Let ResizeObserver settle the new
          // bottom before treating upward motion as a request to pause.
          const prior = lastTail.current;
          const bottom = node.scrollHeight - node.clientHeight;
          if (followTail.current && (node.clientWidth !== prior.width ||
            Math.abs(bottom - prior.top) > 1 || node.scrollTop >= prior.top - 1)) return;
          const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 2;
          followTail.current = atEnd && readingJob.current === null;
          setAwayFromTail(!atEnd);
        }}>
          <div className="wk-chatws-content" ref={contentRef}>
          {chat !== null && <LaunchAssuranceNote sessionId={chat} navigate={navigate} />}
          {conversationLoading && <p role="status" className="wk-chatws-status">Loading conversation…</p>}
          {atStart && <div className="wk-chatws-welcome">
            <span className="wk-chatws-emblem"><MessageSquare size={26} strokeWidth={1.5} aria-hidden /></span>
            {pageSpec && <p>{pageSpec.hint}</p>}
            <h2>{pageSpec ? 'Ask about ' + pageSpec.title : isWorkflowDraftRequest(draft) ? 'What should this workflow do?' : 'What would you like to work on?'}</h2>
            {!pageChat && <div className="wk-chatws-capture">
              <CaptureDrop runs={runs} pathname={project === '' ? '/' : '/p/' + encodeURIComponent(project)} inline onReview={() => navigate(WORKSPACE_OVERVIEW)} />
            </div>}
          </div>}
          {atStart && !pageChat && <ChatNeeds form="full" navigate={navigate} excludeRunIds={askedHere} />}
          {jobsByTurn.get(0)}
          {groupRounds(messages).flatMap((round, index) => {
            const source = turnSources.get(round.user?.turn ?? -1);
            const reply = round.seats.length === 1 ? round.seats[0] : undefined;
            const briefReply = source?.chat === chat && source && !pageChat && !closed && !waiting && !binding &&
              !sending && lastRecord?.kind === 'seat' && lastRecord.turnId === source.id && reply?.kind === 'seat' &&
              !draft.trimStart().startsWith('/') && !isWorkflowDraftRequest(round.user?.text ?? '')
                ? replyForBrief(reply) : null;
            const sent = awaiting?.id === source?.id ? awaiting : null;
            const recorded = source?.chat === undefined ? undefined : answersByChat.get(source.chat)?.get(source.id);
            const run = sent?.runId !== undefined ? chatRuns.find((view) => view.session.id === sent.runId)
              : recorded?.run;
            const stepId = sent?.stepId ?? recorded?.stepId;
            const answer = stepId === undefined ? undefined : run?.units.find((unit) => unit.id === `${run.session.id}:${stepId}`);
            const working = waiting && round.seats.length === 0 && round.user?.turn === newestUserTurn;
            return [<div key={source?.id ?? index} id={source === undefined ? undefined : `chat-turn-${source.id}`}
              tabIndex={source === undefined ? undefined : -1} className="wk-chatws-round">
              {round.user !== null && <ChatThread messages={[round.user]} view="full" layout="list" seatOrder={[]} items={[]}
                userDetails={{ at: source?.at, guide: source?.guide, attachments: source?.attachments ?? sent?.attachments }} />}
              {working && <ReplyStatus name={replyingHelper} />}
              {run !== undefined && answer !== undefined && (working
                ? <LiveActivity runId={run.session.id} ord={answer.ord} kind="chat" seat={answer.assigned_cli ?? currentLead} />
                : <ChatActivityHistory runId={run.session.id} ord={answer.ord} />)}
              {run !== undefined && answer !== undefined && <ChatTurnControls key={`${run.session.id}:${answer.ord}`} runId={run.session.id}
                active={working && isActive(run.session.status)}
                onPrepareNote={(note) => {
                  setDraft((current) => current.trim() === '' ? note : current.trimEnd() + '\n\n' + note);
                  inputRef.current?.focus();
                }} />}
              {isWorkflowDraftRequest(round.user?.text ?? '') ? draftAnswers(round.seats, project || null,
                source?.chat === undefined ? null : JSON.stringify([source.chat, source.id]), answerName, (command) => {
                if (closed || binding || files.length > 0 || consult.length > 0 || sending) {
                  setError(closed ? 'Resume this conversation to use the workflow.' : 'Finish the current request before choosing a workflow.');
                  return;
                }
                if (draft.trimStart().startsWith('/') && !draft.startsWith(command)) {
                  setError('Finish or clear the current command before choosing another workflow.');
                  return;
                }
                setError(null);
                setDraft((current) => current.startsWith(command) ? current : command + current);
                followTail.current = true;
                keepLatestVisible();
                requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.wk-chatws-compose textarea')?.focus());
              }) : showMessages(round.seats, answerName)}
              {briefReply !== null && !draft.includes(briefReply) && <button type="button"
                className="wk-btn wk-btn--quiet wk-btn--sm wk-chat-reply-more"
                title="Copy into your message to review and edit. You choose when to send."
                onClick={() => {
                  if (sendLock.current) return;
                  setDraft(current => current.includes(briefReply) ? current :
                    (current.trim() ? current.trimEnd() + '\n\n' : '') + 'Use these details for my brief.\n' + briefReply + '\n\n');
                  inputRef.current?.focus();
                }}>Use reply in my brief</button>}
              {source?.chat !== undefined && <TurnConsidered chatId={source.chat} turnId={source.id}
                replies={round.seats.filter((reply) => !reply.pending).length} navigate={navigate} />}
              {source !== undefined && anchoredConsultations.filter((entry) => entry.turn === source.id)
                .map(({ consultation }) => showConsultation(consultation))}
            </div>, ...jobsByTurn.get(round.user?.turn ?? -1) ?? []];
          })}
          {anchoredConsultations.filter((entry) => entry.turn === undefined).map(({ consultation }) => showConsultation(consultation))}
          {sending && !waiting && <p role="status" className="wk-chatws-reply-status">Sending…</p>}
          {wantedJob && runsLoaded && (transcript || missingTranscript === chat) && !linkedJob && <p role="status" className="wk-chatws-status" data-testid="job-link-missing">
            This job isn’t available in this conversation.{' '}
            <button type="button" className="wk-link" onClick={() => {
              if (chat) navigate(conversationPath({ conversation: chat, project }), { replace: true });
            }}>Return to the conversation</button>{' '}
            <a className="wk-link" href={sessionPath('run:' + wantedJob)} onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              event.preventDefault();
              navigate(sessionPath('run:' + wantedJob));
            }}>Open the job’s record</a>
          </p>}
          {viewingJobs ? <section aria-label="Shared job records">
            <p className="wk-chatws-status">You can view the work here. The original conversation is unavailable to this account.</p>
            {sharedJobs.map(run => {
              const steps = stepMessages(run);
              return <section key={run.session.id} className="wk-chatws-job-history">
                <h4>{conversationTopic(run.session.problem.split('\n')[0] || 'Job')}</h4>
                {endedReview(run) !== null && <p className="wk-chatws-job-review" data-studio-part="JobReview"><ReviewLine review={endedReview(run)} /></p>}
                {steps.length === 0 && <p role="status">No step output yet. Follow progress in Chat intelligence.</p>}
                {steps.map(step => <p key={step.ord}>
                  <button type="button" className="wk-link"
                    onClick={() => openSheet({ kind: 'step', runId: run.session.id, ord: step.ord }, 'did')}>
                    View step {step.ord} · {step.label}{step.cli ? ' · ' + seatResponder(step.cli, roster).name : ''}
                    {step.state === 'rejected' ? ' · Returned for changes' : ''}
                  </button>
                </p>)}
              </section>;
            })}
          </section> : readingError !== null && <p role="alert" className="wk-chatws-status">{readingError}</p>}
          {[...chatIds].map((source) => <ChatProposalCards key={source} chatId={source} compact inlineJobs={inlineJobs}
            onReviewJob={(lineage) => { setReviewJob(lineage); setJobRev(v => v + 1); }} />)}
          {unplacedJobs}
          {/* At the conversation's end, where an open chat stands. A proposal's own notes say it for the jobs it starts. */}
          {chat !== null && <LeftOutNote sessionId={chat} />}
          {currentDocument === undefined && deck !== null && <ChatDeck deck={deck} runs={runs}
            runsLoaded={runsLoaded} runChatId={runChatId} navigate={navigate}
            {...(!closed ? { onAsk: () => inputRef.current?.focus() } : {})} />}
          {conversationId !== null && conversationApps?.id === conversationId && conversationApps.slugs.length > 0 && (
            <section aria-label="Apps from this conversation">
              <ul>{conversationApps.slugs.map((slug) => (
                <li key={slug}><a className="wk-link" href={`${appPath(slug)}?conversation=${encodeURIComponent(conversationId)}`}>{slug.replaceAll('-', ' ')}</a></li>
              ))}</ul>
            </section>
          )}
          {/* "What next?" follows an answer. A failed or ended conversation has none to follow. */}
          {!waiting && !closed && answeredLast && pageChat?.threadTail}
          </div>
        </div>
        </div>
        {!viewingJobs && <div className="wk-chatws-footer" ref={footer} />}
        {!viewingJobs && createPortal(<>
          {pageChat && !inPanel && <div className="wk-pagechat-context">
            <span title={pageChat.knows}>{pageChat.knows || 'Includes this page'}</span>
            {pageChat.focusChip}
          </div>}
          {reviewItem && <div className="wk-composer-hint">
            {read?.text && draft.includes(read.text)
              ? <span role="status" data-testid="include-followups-done">Review added to your draft. Edit before sending.</span>
              : <button className="wk-chat-link" type="button" data-testid="include-followups"
                title={reviewItem.label + ' · Add feedback to this message for editing'}
                disabled={read !== null && !read.text && !read.failed}
                aria-busy={read !== null && !read.text && !read.failed}
                onClick={() => { void includeReview(); }}>
                {read?.failed ? 'Retry adding review' : read && !read.text ? 'Reading review…' :
                  'Include review follow-ups (' + reviewItem.count + ')'}
              </button>}
          </div>}
          {priorAnswer && <div className="wk-prior-answer" data-testid="workflow-earlier-answer">
            <div><strong>Earlier answer · {answerWords(offers[priorAnswer.runId]?.confidence ?? 'unreviewed', reviewOf(chatRuns.find(row => row.session.id === priorAnswer.runId)))}</strong>{' '}
              <button type="button" className="wk-chat-link" data-studio-part="EarlierAnswerSource" title="Read the saved answer" onClick={() => {
                const item = chatRuns.find(row => row.session.id === priorAnswer.runId && runChatIdOf(row) === chat);
                const answer = item && completedAnswerSteps(item).find(step => !step.review);
                if (answer) openSheet({ kind: 'step', runId: priorAnswer.runId, ord: answer.ord }, 'did');
              }}>“{priorAnswer.quote}”</button>
            </div>
            <button type="button" aria-label="Remove earlier answer" title="Remove earlier answer" className="wk-btn wk-btn--quiet wk-btn--icon"
              onClick={() => setChosenAnswer(null)} disabled={sending}><X size={14} aria-hidden /></button>
          </div>}
          {planningDraft && <div className="wk-composer-hint wk-workflow-brief wk-infra-brief" data-testid="infra-chat-hint">
            {guides?.length ? <OverflowMenu label="Choose a setup guide" data-testid="infra-chat-guide"
              text={currentGuide?.label ?? 'Choose a guide'}
              items={guides.map((g) => ({
                id: g.name, label: g.label, checked: g.provider === providerKey,
                onSelect: () => { setDraft((prior) => selectGuide(prior, g.provider)); inputRef.current?.focus(); },
              }))} /> : null}
            <span>{guides === null ? 'Reading guides…' : currentGuide ? 'Plan only. Keep credentials private.'
              : 'The guide for @' + providerKey + ' is unavailable.'}</span>
          </div>}
          {indexOffer !== null && <p className="wk-syschat-index" data-testid="analysis-index-offer" data-state={indexOffer.state}>
            <span>{indexOffer.name} is not indexed yet, so this answer reads the files directly.</span>{' '}
            {indexOffer.state === 'started' ? <span data-testid="analysis-index-started">Indexing started. Ask again when it finishes.</span>
              : <button type="button" className="wk-ue-btn wk-ue-btn--secondary wk-ue-btn--sm" data-testid="analysis-index-repo" disabled={indexOffer.state === 'starting'}
                onClick={() => {
                  setIndexOffer({ ...indexOffer, state: 'starting' });
                  api.rerunOnboarding(indexOffer.repoId).then(
                    () => setIndexOffer((offer) => (offer === null ? offer : { ...offer, state: 'started' })),
                    () => setIndexOffer((offer) => (offer === null ? offer : { ...offer, state: 'failed' })),
                  );
                }}>{indexOffer.state === 'starting' ? 'Starting…' : indexOffer.state === 'failed' ? 'Could not start. Try again' : 'Index this repository'}</button>}
          </p>}
          {!pageChat && contextAvailable && !closed && binding === null && <ChatScopeChips chips={contextSources} locked={chat !== null}
            candidates={sourceCandidates} onSearchOpen={() => { void useDocsCache.getState().loadIndex(); }}
            onClick={(key) => changeSources(clickChip(sources, key))} onAdd={addSource} />}
          {isWorkflowDraftRequest(draft) && !closed && binding === null &&
            <p className="wk-composer-hint wk-workflow-brief" data-testid="workflow-draft-hint">
              Describe the inputs, the result you want and how to check it. You’ll review the steps before saving.
            </p>}
          {teamUnread && chat !== null && <p role="status" className="wk-composer-hint" data-testid="chatws-team-note">
            Studio could not read which helpers are picked for new work, so only {seatKeyName(currentLead ?? '', roster)} is in this chat.
          </p>}
          {preparedWorkflow && files.length > 0 && <p role="status" className="wk-composer-hint" data-testid="chatws-workflow-files">{NO_WORKFLOW_FILES}</p>}
          {voiceHeld && <p role="status" className="wk-composer-hint" data-testid="chatws-voice-held">{jobsUnknown
            ? 'Voice starts once this conversation is loaded.' : 'Voice cannot tell yet which job you mean here. Nothing was started.'}</p>}
          {!atStart && !pageChat && !inPanel && <ChatNeeds form="compact" navigate={navigate} excludeRunIds={askedHere} />}
          <ChatDecisions chatId={chat} runs={chatRuns.filter((run) => !jobRunIds.has(run.session.id))} navigate={navigate}>
            {binding !== null
              ? <JobBoundComposer binding={binding} composerProps={{ ...composerProps, controls: null, pendingAttachments: null }} className="wk-chatws-bound" />
              : closed ? <div data-studio-part="ResumeConversation" className="wk-chatws-resume">
                <p>{paused ? 'Paused after Studio restarted.' : 'This conversation is closed.'}</p>
                {resumeWith.length > 0 && <>
                  <p>{seatKeyName(currentLead ?? '', roster)} is not ready now. Another helper can go on and reads the conversation so far.</p>
                  {resumeWith.map((seat) => <button key={seat.key} type="button" className="wk-btn wk-btn--secondary wk-btn--sm" disabled={sending}
                    onClick={() => void resumeChatTransport(seat.key)}>Resume with {seat.label}</button>)}
                </>}
                {paused
                  ? <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" disabled={sending}
                    onClick={() => void resumeChatTransport()}>{sending ? 'Resuming…' : 'Resume conversation'}</button>
                  : <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm"
                    onClick={() => pageChat ? usePageChat.getState().fresh(pageChat.kind) : seedNewChat(project || null)}>Start a new conversation</button>}
                {!voiceUnclear && voiceFocusRun !== null && <VoiceMicButton size="xs" focus={voiceFocusRun} />}
              </div>
                : <Composer {...composerProps} sendBlocked={(chat !== null && transcript === undefined) || (preparedWorkflow && files.length > 0)} />}
            {error !== null && <p role="alert" className="wk-chatws-status">{error}</p>}
            <ChatRecoveryNotice state={recovery.state} onContinue={recovery.continueInNewChat} onKeep={recovery.keepHere} />
          </ChatDecisions>
        </>, composerHost)}
      </div>
      {(!compact || group !== null) && <HostPanel editorChat={editorChat} detailsLabel="Chat intelligence" tabLabel="Intelligence" edgeHandle="Show chat intelligence" runTab={
        <div data-studio-part="ChatIntelligence" className="wk-chatws-chat-details">
          <dl>
            <div><dt>{!recordedProject && project === '' ? 'Working in' : 'Project'}</dt><dd>{detailsProjectName}</dd></div>
            {(!closed || scope !== null) && <div><dt>Read access</dt><dd>{contextTitle}</dd></div>}
            <div><dt>Agent</dt><dd>{active === null ? 'None selected' : helper}</dd></div>
            {active !== null && <div><dt>Chat model</dt><dd>{chosenOption?.label ?? chosenModel ?? defaultLabel ?? 'CLI default'}</dd></div>}
            {defaults?.effort != null && <div><dt>Default effort</dt><dd>{defaults.effort}</dd></div>}
            {rigorChoices.length > 0 && <div><dt>{jobProfiles.length > 0 ? 'Starting rigor for jobs' : 'Rigor'}</dt><dd>{rigorLabel[profile]}</dd></div>}
            {chat !== null && <div><dt>Conversation</dt><dd>{viewingJobs ? 'Job record only' : conversationLoading ? 'Loading…' : transcript === undefined ? 'Unavailable' : paused ? 'Paused' : closed ? 'Closed' : waiting ? 'Waiting for a reply' : 'Open'}</dd></div>}
            {cost.replies > 0 && <div><dt>Usage</dt><dd>{chatCostLabel(cost)}</dd></div>}
          </dl>
          {trackerLinks && scope?.projectId && scope.projectId !== 'default' &&
            <TrackerSet projectId={scope.projectId} projectName={projects.find(item => item.id === scope.projectId)?.name ?? null}
              repoId={null} kind="chat" data-testid="chat-trackers" />}
          {scope !== null && scope.repos.length > 0 && <ChatScopeRepos key={chat ?? 'new'} scoped={scope.repos} registered={repos} runs={runsLoaded ? runs : null}
            onOpenGraph={renderComparison === undefined ? undefined : (repo, view) => setRepoGraph({ repo, view })} />}
          {renderComparison !== undefined && <details data-studio-part="KnowledgeAndAnalysis">
            <summary>Knowledge and analysis</summary>
            <div className="wk-chatws-insight-views">
              <button type="button" className="wk-link" onClick={() => {
                setHistoryOpen(true);
                useHostPanel.getState().setOverlay(false);
              }}>Recent conversations</button>
              <button type="button" className="wk-link" onClick={() => setInsight('compare')}>Compare side by side</button>
              <button type="button" className="wk-link" onClick={() => setInsight('coverage')}>Coverage</button>
              <button type="button" className="wk-link" onClick={() => setInsight('knowledge')}>Workspace knowledge map</button>
            </div>
          </details>}
          {chatFiles.length > 0 && <details><summary>Chat files ({chatFiles.length})</summary>
            <ul>{chatFiles.map((file) => <li key={file.chatId + '/' + file.id}>{file.name}</li>)}</ul>
          </details>}
          {reviewThreads.length > 0 && <details><summary>Opinions ({reviewThreads.length})</summary>
            <ul>{reviewThreads.map((opinion) => <li key={opinion.chatId}>
              <a className="wk-link" href={conversationPath({ conversation: opinion.chatId! })}>{opinion.name}</a>
            </li>)}</ul>
          </details>}
          {inEditor && <p data-studio-part="EditorRecord">
            {group.editor.title} · {group.adapter.docTitle?.() ?? group.binding.title}
            {!editorJob && ' · No job record for this work'}
          </p>}
          {chat !== null && <RunTab runs={recordRuns} runNames={recordNames} allRuns={runs}
            sessionId={root ?? chat} title={title} navigate={navigate} compactPicker
            conversationRecord={<ConversationRecord chatIds={conversationChatIds} />} />}
        </div>
      } />}
      {repoGraph !== null && <RepoGraphModal repo={repoGraph.repo} initialView={repoGraph.view} onClose={() => setRepoGraph(null)} />}
      {insight !== null && <Modal
        title={insight === 'compare' ? 'Compare side by side' : insight === 'coverage' ? 'Coverage' : 'Workspace knowledge map'}
        onClose={() => setInsight(null)}>
        {insight === 'compare' ? renderComparison?.(project || null)
          : insight === 'coverage' ? <CoverageView scopeRepos={scope?.repos ?? []} />
            : <KnowledgeView />}
      </Modal>}
    </section>
  );
}

function ConversationRecord({ chatIds }: { chatIds: readonly string[] }): React.ReactElement | null {
  const mode = useDecisionsStore((state) => state.mode);
  const byId = useDecisionsStore((state) => state.byId);
  const showText = useDisplayText();
  useEffect(() => {
    for (const id of chatIds) void useDecisionsStore.getState().syncChat(id);
  }, [chatIds]);
  if (mode === 'off' || mode === null) return null;
  const decisions = Object.values(byId)
    .filter((decision) => decision.origin.chat_id != null && chatIds.includes(decision.origin.chat_id)
      && !decision.origin.redacted && decision.origin.words.trim() !== '')
    .sort((a, b) => b.at - a.at);
  if (decisions.length === 0) return null;
  return <div className="wk-run-tab-block">
    <h4>Conversation decisions</h4>
    <ul className="wk-run-tab-list">
      {decisions.map(({ id, origin }) => <li key={id} className="wk-run-tab-line">
        <span>{showText(origin.words)}</span>
        {origin.turn_id != null && <>{' '}<button type="button" className="wk-link"
          aria-label={`View source message for ${showText(origin.words)}`}
          onClick={() => {
            const turn = document.getElementById(`chat-turn-${origin.turn_id}`);
            turn?.focus({ preventScroll: true });
            turn?.scrollIntoView({ block: 'center' });
          }}>View source message</button></>}
      </li>)}
    </ul>
  </div>;
}
