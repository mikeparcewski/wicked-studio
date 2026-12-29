import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNewWorkSeats, useNewWorkSeatsStore } from '../store/newWorkSeats.js';
import { chatOpened, chatOpenFailed } from '../store/chatFlow.js';
import { api } from '../api/client.js';
import { getDiagnostics, isDiagnosticsUnsupported } from '../api/diagnostics.js';
import type { ChatOpenBody, ChatScope, ChatSeatOutcome, ChatSeatRefusal, RepoEntry, SessionView } from '../api/types.js';
import { healthText } from '../board/rowHeadline.js';
import { needsYouRows } from '../board/needsYou.js';
import { useFailureClocks } from '../store/failureClocks.js';
import { chatChoices, forgetAskSession, readAskSession, rememberChatChoices, writeAskSession, type AskSession } from '../store/askSession.js';
import { useGateStore } from '../store/gates.js';
import { useLiveChatsStore } from '../store/liveChats.js';
import { useMembershipStore } from '../store/membership.js';
import { useProjectsStore } from '../store/projects.js';
import { fetchReposCached, getCachedRepos } from '../store/repoCache.js';
import { getCachedRoster, setCachedRoster } from '../store/rosterCache.js';
import { chosenSeats, pressedForChat, pressesUsed, useComposerSeats } from '../store/composerSeats.js';
import { useRoster } from '../hooks/useRoster.js';
import {
  buildContextPack,
  PACK_JOIN,
  type DiagnosticsState,
} from './askContext.js';
import { AssistDock, type AssistVerbs } from './AssistDock.js';
import { TurnInFlightError } from '../board/turnInFlight.js';
import { CaptureDrop } from './CaptureDrop.js';
import { describeResolvedScope } from './ChatScopeSelect.js';
import { askEligible, describeChatOpenRefusal } from '../board/chatOpen.js';
import { ApiError, apiStatus, apiWire } from '../api/errors.js';
import { ambientProjectId } from '../hooks/ambientProject.js';
import { peekTypedSeed, takeTypedSeed } from '../hooks/useTypeToComposer.js';
import { useAskThreadStore } from '../store/askThread.js';
import { useCapabilities } from '../store/capabilities.js';
import { analysisScopeChips, chatWorkflowFor, indexOfferFor } from '../board/analyzeChat.js';
import { addChip, chipsOpenFields, chipsScoped, chipsSignature, chosenChips, clickChip, defaultScopeChips, type ScopeChip } from '../board/chatScopes.js';
import { cliOptions, defaultChatCli, saveChatCli, type CliOption } from '../board/chatCli.js';
import { NO_HELPER_AVAILABLE, NO_HELPER_SIGNED_IN, SIGN_ONE_IN } from '../board/launchModel.js';
import { AGENTS_PATH } from '../hooks/useRoute.js';
import { cliName, pageContext, pagePlaceholder, pagePrompts } from '../board/pagePrompts.js';
import { jobTitle } from '../board/deskWords.js';
import { reopenSystemChat, systemChatEpoch } from '../store/askDock.js';
import { useChatWindow } from '../store/chatWindow.js';
import { useDocsCache } from '../store/docsCache.js';
import { useChatChrome } from './chat/ChatWindow.js';
import { ChatCliPicker } from './chat/ChatCliPicker.js';
import { ChatScopeChips, type ScopeCandidate } from './chat/ChatScopeChips.js';
import { ChatHistoryRail } from './chat/ChatHistoryRail.js';
import { History } from 'lucide-react';
import { ASK_SESSION_KEY, PAGE_SEND_SESSION_KEY } from '../store/askSession.js';
import { PAGE_CHAT_SPECS, pageChatRules, pageChatSessionKey, type PageChatKind, type PageFocus } from '../board/pageChat.js';
import { pageChatEpoch } from '../store/pageChat.js';
import { focusPack, jobRecordSig } from './askContext.js';
import { CHAT_ATTACHMENT_LIMITS, type ChatAttachmentError, type ChatStartedOn } from '../api/chatHistory-wire.js';
import { artifactRefOf, CONTEXT_PAGE_MAX, parseArtifactRef, type ChatContextAppearance, type ChatMessageContext } from '../api/chatArtifacts-wire.js';
import { effectiveAppearance, useAppearanceStore } from '../theming/appearance.js';
import { artifactContext, FLUSH_WAIT_MS, inViewAnywhere, peekAskAboutSeed, shownForRef, takeAskAboutSeed, type AskAboutSeed } from '../store/artifactInView.js';

/**
 * ASK — the app-wide binding of the ASSIST DOCK (DES-ASSIST-DOCK §5: "the dock becomes
 * 'ask for work from anywhere'"), opened from the rail's Ask button or Ctrl/⌘+Shift+A.
 *
 * A question launches a governed CHAT SESSION over the retired chat page's seat machinery
 * (`POST /chats` warms the chat-capable roster, `POST /chats/:id/messages` fans the
 * question out) — the seats carry the estate/garden tooling that can actually look at
 * the databases, the code graph, and the run record. The FIRST message rides with the
 * context pack (`buildContextPack`): the current route/section, counts from the runs
 * fold the app already holds, and `GET /api/v1/diagnostics` CITED when the daemon
 * serves it — when it does not (older crews), the pack says so honestly.
 *
 * Opening the dock fires READS only (diagnostics + the session repo/project caches, to
 * seed honest quick prompts). NOTHING launches until the user sends — the quick-prompt
 * chips prefill the composer, never submit it.
 *
 * ASK-S1 (DES-ASK-TEAM-CHAT-001 §5.1): under `capabilities.askPath` the same two calls start a
 * TEAM PATH — `POST /chats` records the eligible seats (no seat is warmed), the first message
 * launches the run and later ones continue it; the 202 names the turn and the run. The dock
 * deposits each turn in the ask-thread store so the session thread shows the question at once,
 * passes the one seat the operator named (`primary`) when they named one, and says in plain words
 * when the PA is still answering (409 `turn_in_flight`) or the chat's repositories changed since
 * it started (409 `chat_scope_changed`, crew#1020) — the draft is kept.
 */

/** The persisted scope rides only when the daemon stated one (a missing key reads as not stated). */
function scopeField(scope: ChatScope | null): { scope?: ChatScope } {
  return scope !== null ? { scope } : {};
}

/** ASK-S1: the 202's turn (and, on a path, its run and answer step) lands in the ask-thread store, so
 *  the session thread shows the operator's words at once — what they typed, never the context pack. */
function deposit(chatId: string, typed: string, res: { turnId?: string; runId?: string; stepId?: string }): void {
  useAskThreadStore.getState().sent(chatId, {
    turnId: res.turnId ?? `local:${Date.now()}`, text: typed,
    ...(res.runId !== undefined ? { runId: res.runId } : {}),
    ...(res.stepId !== undefined ? { stepId: res.stepId } : {}),
  });
}

/**
 * DES-CHAT-ARTIFACTS-001 §5.1: one send, with `context` only when there is some (and only when the daemon takes it —
 * the caller decides). Without it the call is exactly what it was, so an older daemon sees no change.
 */
function postMessage(chatId: string, message: string, ids: string[] | undefined, context: ChatMessageContext | undefined) {
  if (context !== undefined) return api.sendChatMessage(chatId, message, undefined, ids, context);
  return ids === undefined ? api.sendChatMessage(chatId, message) : api.sendChatMessage(chatId, message, undefined, ids);
}

/** `context.appearance`: the five scalars the tab shows (a theme preview included), and the preview's name. */
export function appearanceContext(): ChatContextAppearance {
  const st = useAppearanceStore.getState();
  const a = effectiveAppearance(st);
  return {
    theme: a.theme, accent_h: a.accent_h, accent_s: a.accent_s, accent_l: a.accent_l,
    ambient: a.ambient === true, ambient_still: a.ambient_still === true,
    ...(st.preview !== null ? { previewOf: st.preview.name.slice(0, 120) } : {}),
  };
}

/** The page summary as `context.page`, within crew's cap (cut, and said to be cut, rather than refused). */
function pageField(pack: string | null): string | undefined {
  if (pack === null || pack.trim() === '') return undefined;
  if (pack.length <= CONTEXT_PAGE_MAX) return pack;
  const note = '\n[the rest of studio\u2019s page summary was cut]';
  let end = CONTEXT_PAGE_MAX - note.length;
  // Never between the two halves of a surrogate pair.
  const last = pack.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return pack.slice(0, end) + note;
}

/** A document's latest version as the docs list last read it, for a doc chip whose card is not on screen. */
function headOf(ref: string): number | null {
  const p = parseArtifactRef(ref);
  if (p === null) return null;
  const head = (useDocsCache.getState().byProject[p.projectId] ?? []).find((d) => d.name === p.docId)?.head;
  return typeof head === 'number' && Number.isInteger(head) && head >= 0 ? head : null;
}

/** The doc chip "Ask about this" adds for a document (one spelling, so a resumed chat can be given it too). */
function askAboutDocChip(seed: AskAboutSeed): ScopeChip {
  const mount = seed.projectId ?? 'default';
  return { key: `doc:${mount}/${seed.docId}`, kind: 'doc', label: seed.label, ref: seed.docId, projectId: mount, on: true, added: true };
}

/** The chips a chat opened by "Ask about this" starts with: its project (or none, for an Unfiled document, whose
 *  repositories crew seeds from its binding), and the document itself. */
export function askAboutChips(seed: AskAboutSeed, projectName: string | null): ScopeChip[] {
  const base = defaultScopeChips({ project: seed.projectId === null ? null : { id: seed.projectId, name: projectName ?? seed.projectId }, repo: null });
  // Seeded: no "All repos" — the chat reads the repositories the document was made about.
  const chips = seed.seed ? base.map((c) => (c.kind === 'all-repos' ? { ...c, on: false } : c)) : base;
  return [...chips, askAboutDocChip(seed)];
}

/** The document an active doc chip names, as an artifact ref (the newest one on, when several are). */
export function docChipArtifact(chips: readonly ScopeChip[]): { ref: string; chipKey: string } | null {
  for (let i = chips.length - 1; i >= 0; i -= 1) {
    const c = chips[i]!;
    if (c.kind !== 'doc' || !c.on || c.ref === undefined) continue;
    const ref = artifactRefOf(c.projectId ?? 'default', c.ref);
    if (ref !== null) return { ref, chipKey: c.key };
  }
  return null;
}

/** §8 F6, crew#1020: a 409 `turn_in_flight` (the PA is still answering) or `chat_scope_changed`
 *  (the chat's repositories changed since it started) is said in plain words; the dock keeps the
 *  draft. Anything else is rethrown as it came. */
function plainSendRefusal(chatId: string): (e: unknown) => never {
  return (e: unknown) => {
    if (apiStatus(e) === 409) {
      const wire = apiWire(e) ?? '';
      const body = e instanceof ApiError && typeof e.body === 'object' && e.body !== null
        ? (e.body as { code?: unknown; error?: unknown })
        : null;
      if (body?.code === 'chat_scope_changed' || /repositories changed since it started/i.test(wire)) {
        const sentence = typeof body?.error === 'string' && body.error !== '' ? body.error : wire;
        throw new Error(sentence);
      }
      if (/turn_in_flight|in flight|still answering/i.test(wire)) {
        const pa = useAskThreadStore.getState().paByChat[chatId] ?? 'The helper';
        // Typed: the composer keeps the draft and holds Send until the turn closes (artifact-runs-fix).
        const runId = typeof (body as { runId?: unknown } | null)?.runId === 'string'
          ? (body as { runId: string }).runId
          : useAskThreadStore.getState().runByChat[chatId] ?? null;
        throw new TurnInFlightError(pa, runId);
      }
    }
    throw e;
  };
}

/** A run's state in + Add's list, in plain words. */
const RUN_WORDS: Record<string, string> = {
  planning: 'starting', distributing: 'starting', executing: 'working', awaiting_human: 'waiting on you',
  completed: 'done', cancelled: 'stopped', failed: 'failed',
};

/** The one line an older crew gets in place of past chats and uploads (DES-SYSTEM-CHAT §9). */
export const OLDER_CREW_NOTE = 'Past chats and file uploads need a newer wicked-crew.';

/** Past chats sit beside the conversation as a column from this chat-window width; below it (and on a
 *  phone) they lie over it, as `.wk-chathist`'s container query does. */
export const PAST_CHATS_COLUMN_MIN_PX = 520;

/** Refuse an upload crew would refuse, before anything is opened: too many, too big, or a type the
 *  seat cannot read (images, UTF-8 text and pdfs). The daemon still decides. */
export function checkUpload(files: readonly File[], limits = CHAT_ATTACHMENT_LIMITS): void {
  if (files.length > limits.maxFiles) throw new Error(`Attach at most ${limits.maxFiles} files to one message (${files.length} attached).`);
  // Rounded UP, so a file just over a limit never reads as exactly the limit.
  const mb = (n: number): string => `${Math.ceil((n / (1024 * 1024)) * 10) / 10} MB`;
  const big = files.find((f) => f.size > limits.maxFileBytes);
  if (big !== undefined) throw new Error(`${big.name} is ${mb(big.size)}; one file can be at most ${mb(limits.maxFileBytes)}.`);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > limits.maxMessageBytes) throw new Error(`These files come to ${mb(total)}; one message can carry at most ${mb(limits.maxMessageBytes)}.`);
  const readable = (t: string): boolean => /^image\/(png|jpeg|gif|webp)$/.test(t) || t.startsWith('text/') || t === 'application/pdf';
  const odd = files.find((f) => f.type !== '' && !readable(f.type));
  if (odd !== undefined) throw new Error(`${odd.name} can't be read by the chat: attach an image, a text file or a pdf.`);
}

/** Upload a message's files to its chat; their ids ride the send. A refusal reads in crew's words. */
async function upload(chatId: string, files: readonly File[]): Promise<string[] | undefined> {
  if (files.length === 0) return undefined;
  const res = await api.uploadChatAttachments(chatId, files).catch((e: unknown) => {
    const body = e instanceof ApiError && typeof e.body === 'object' && e.body !== null ? (e.body as Partial<ChatAttachmentError>) : null;
    throw new Error(typeof body?.error === 'string' && body.error !== '' ? `The upload was refused — ${body.error}` : `The upload failed — ${e instanceof Error ? e.message : String(e)}`);
  });
  return res.attachments.map((a) => a.id);
}

/** The footer under a landed answer: who answered and how many chosen sources it could see. */
export function answerFooterWords(cli: string, sources: number): string {
  return `Answered by ${cli} · saw ${sources} source${sources === 1 ? '' : 's'}`;
}

/**
 * B-C6a: when NO helper can answer a chat, studio says it in ONE plain line — never a red per-helper
 * paragraph repeated once per helper. All signed out → "No helper is signed in yet."; a mix of signed-out
 * and benched → "No helper can answer right now." The per-helper reasons ride a disclosure, never the line.
 * `null` when at least one helper can answer (or none is set up at all — a different surface says that).
 */
export function noHelperNotice(clis: readonly CliOption[]): { line: string; reasons: string[] } | null {
  if (clis.length === 0) return null;
  const unavailable = clis.filter((o) => !o.ok);
  if (unavailable.length !== clis.length) return null;
  const allSignedOut = unavailable.every((o) => o.signInPath !== null);
  return {
    line: allSignedOut ? NO_HELPER_SIGNED_IN : NO_HELPER_AVAILABLE,
    // B-P1 (privacy): a per-helper reason may carry a home path — sanitize every reason that reaches
    // the disclosure's DOM, closed or not.
    reasons: unavailable.map((o) => healthText(`${o.label}: ${o.reason ?? 'unavailable'}`)),
  };
}

/**
 * B-1: when the roster admitted a helper but the open itself refused every seat (`ChatSeatOutcome.ok:
 * false`, and the response's `refused[]`), keep each failed start's reason — sanitized — for the drawer's
 * disclosure, beside the plain "No helper can answer right now." line. The `label` maps a seat key to
 * its one helper name. Deduped by key (the warm-outcome error wins over a `refused` row for the same
 * seat); empty when nothing carried a reason.
 */
export function startFailureReasons(
  seats: readonly ChatSeatOutcome[],
  refused: readonly ChatSeatRefusal[] | undefined,
  label: (key: string) => string,
): string[] {
  const rows: string[] = [];
  const seen = new Set<string>();
  for (const s of seats) {
    if (!s.ok && typeof s.error === 'string' && s.error.trim() !== '') {
      rows.push(healthText(`${label(s.cliKey)}: ${s.error}`));
      seen.add(s.cliKey);
    }
  }
  for (const r of refused ?? []) {
    if (!seen.has(r.cliKey) && r.reason.trim() !== '') rows.push(healthText(`${label(r.cliKey)}: ${r.reason}`));
  }
  return rows;
}

/**
 * A PAGE CHAT (DES-LEARN §6.2): this dock drawn inside a page instead of the floating window. It keeps its own
 * conversation (per page), tells the chat what the page shows, asks about the item the person clicked, and
 * follows each answer with the page's guided "What next?" (the `threadTail`, drawn by `PageChat`).
 */
export interface PageChatBinding {
  kind: PageChatKind;
  /** The scope line: "Knows this page: 4 numbers, the throughput chart, 35 jobs behind them." */
  knows: string;
  /** What the page shows, as pack lines, read at send time. */
  data: () => string[];
  /** The item the next question is about. */
  focus: PageFocus | null;
  /** A message was sent (its words, its chat): the page clears the focus it carried. */
  onSent: (text: string, chatId: string) => void;
  /** The chat's scope (Understand: the repositories chosen); absent: the page's defaults. */
  chips?: ScopeChip[];
  seed?: { nonce: number; text: string; send: boolean } | null;
  onSeedTaken?: (nonce: number) => void;
  threadTail?: React.ReactNode;
  onStatus?: (status: 'ready' | 'thinking' | 'answered', chatId: string | null) => void;
  composerRef?: React.MutableRefObject<HTMLTextAreaElement | null>;
  /** The header's end: New, close. */
  headerEnd?: React.ReactNode;
  /** The focus chip above the box (removable). */
  focusChip?: React.ReactNode;
  /** crew-0183: the page IS the conversation (Understand): no inner header row or scope line; the page draws the scope,
   *  the answering helper and the open-in-full action from what this reports. */
  bare?: { onChrome: (c: { chatId: string | null; helper: string | null }) => void };
  /** How the person's own words are shown (a page strips what it appended for the seat). */
  userText?: (text: string) => string;
}

/** studio#1443: at most this many of a chat's jobs ride a page's send (the newest). */
const PAGE_JOBS_MAX = 3;

export function AskDock({ runs, pathname, onClose, navigate, sendText, onHandoffTaken, sendProjectId, sendFresh = false, sendPrimary, sendChatId, sendOpenChatId, sendWorkflow, sendRepos, sendArtifact, startProjectId, startText, startFresh = false, page, headless }: {
  runs: SessionView[];
  pathname: string;
  /** Collapsing the dock closes Ask entirely — the launcher bubble/shortcut reopen it. */
  onClose: () => void;
  /** The promote door (studio#323 R3): "Open in full chat" routes to `/chat/:id`. */
  navigate?: (path: string) => void;
  /** A message the operator already SENT from another composer (the Desk's, skin `desk`): the
   *  dock opens with it and sends it as the operator's own question. Absent ⇒ nothing is sent. */
  sendText?: string;
  /** Called once the dock has taken `sendText` (it is in the dock's own state and being sent):
   *  the caller drops it, so nothing can hand it over a second time. */
  onHandoffTaken?: () => void;
  /** S7: the project an `@project` chip named — the handed-over message's chat is scoped to it. */
  sendProjectId?: string;
  /** S7: the handed-over message starts a NEW session (an `@project` after the first send), never
   *  the one this dock would resume. */
  sendFresh?: boolean;
  /** ASK-S1: the helper the operator named with `@` to answer — the path's `primary` (chosen) when
   *  this send opens a new chat on a daemon with `capabilities.askPath`. */
  sendPrimary?: string;
  /** S16a-4e: the handoff is a reply into THIS chat (the chat session on screen): the dock resumes
   *  it (and stores it as its session) instead of its own stored chat. */
  sendChatId?: string;
  /** The chat flow (2026-10-16): the handoff is the FIRST message of a fresh chat whose page is on
   *  screen (`openChatFlow` minted its id): the chat opens under THIS id, so its page becomes it. */
  sendOpenChatId?: string;
  /** crew#1157 (Understand's Ask): the read-only workflow the handed-over question's NEW chat runs
   *  (`analyze`) — sent only when `capabilities.chatWorkflows` names it; otherwise a plain chat. */
  sendWorkflow?: string;
  /** The repositories that question is about: the new chat's scope. */
  sendRepos?: Array<{ id: string; name: string }>;
  /** DES-CHAT-ARTIFACTS-001 §5.1: the artifact the handed-over message is about (its composer's chip or surface). */
  sendArtifact?: { ref: string; anchors: string[]; composerKey: string };
  /** Concept A (`openAskDock`): open a FRESH chat scoped to this project, nothing sent. */
  startProjectId?: string;
  /** Words placed in the box when the dock opens, never sent (⌘K "New demo"). */
  startText?: string;
  /** Open a FRESH chat (the Desk's Chat): the stored chat is not resumed. */
  startFresh?: boolean;
  /** Drawn inside a page as its own chat (DES-LEARN §6.2). */
  page?: PageChatBinding;
  /**
   * crew-0183 (operator: "opens ask, then redirects to inline chat"): a send from the page that SHOWS the chat (its own
   * session page) runs this engine's open-and-send with nothing drawn — the floating window never mounts. The handed-over
   * message is sent once at mount; `onDone` gets `null` once it is accepted, else the reason (the page shows it); the
   * engine then closes itself. Its session is kept under its own key, so the system chat's stored chat is untouched.
   */
  headless?: { onDone: (failed: string | null, turnInFlight?: boolean) => void };
}): React.ReactElement {
  // Each page chat keeps its own conversation; the system chat keeps the one it always had.
  const sessKey = page !== undefined ? pageChatSessionKey(page.kind) : headless !== undefined ? PAGE_SEND_SESSION_KEY : ASK_SESSION_KEY;
  const pageRef = useRef(page);
  pageRef.current = page;
  // The letters that opened the dock (type-to-composer, §5.6 rule 4): read on mount, cleared
  // in an effect (a StrictMode double initializer must not read an already-emptied seed).
  // A headless send never takes the letters typed to open the dock (they are the dock's, not this send's).
  const [typedSeed] = useState(() => (headless !== undefined ? '' : peekTypedSeed()));
  useEffect(() => { if (headless === undefined) takeTypedSeed(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, at mount
  // A Desk handoff is read once, at mount, like the seed: later props never re-send it.
  const [handoff] = useState(() => sendText);
  // DES-CHAT-ARTIFACTS-001: the artifact the handed-over message is about rides that ONE send; an "Ask about this" seed
  // (read once, like the typed seed) is the artifact this chat is about for as long as its chip stays on.
  const handoffArtifact = useRef<{ ref: string; anchors: string[]; composerKey: string; lastVersion?: number } | null>(sendText !== undefined ? sendArtifact ?? null : null);
  const [aboutSeed] = useState(() => (page === undefined && sendText === undefined ? peekAskAboutSeed() : null));
  useEffect(() => { if (aboutSeed !== null) takeAskAboutSeed(); }, [aboutSeed]);
  const tookRef = useRef(onHandoffTaken);
  useEffect(() => { if (handoff !== undefined) tookRef.current?.(); }, [handoff]);
  const [diag, setDiag] = useState<DiagnosticsState>({ kind: 'loading' });
  const [repos, setRepos] = useState<RepoEntry[]>(() => getCachedRepos() ?? []);
  const projects = useProjectsStore((s) => s.projects);
  const liveChats = useLiveChatsStore((s) => s.sessions);
  // The needs-you fold's inputs, from the stores the app already holds (all
  // written elsewhere — the gate stream, the board model's mirrors): zero
  // requests ride on reading them here.
  const gates = useGateStore((s) => s.gates);
  const failedAt = useFailureClocks((s) => s.failedAtByRun);
  const attachedAt = useMembershipStore((s) => s.attachedAtByRun);
  const projectIds = useMembershipStore((s) => s.projectIdByRun);
  const docsByProject = useDocsCache((s) => s.byProject);
  // DES-SYSTEM-CHAT §9: past chats and uploads need crew's chat list and attachments.
  const chatList = useCapabilities((s) => s.chatList);
  const chatAttachments = useCapabilities((s) => s.chatAttachments);
  const capsLoaded = useCapabilities((s) => s.loaded);
  // The floating window's chrome (drag handle, minimize / full size / close) — absent in a bare render.
  const chrome = useChatChrome();
  // A send that settles after Close ended this chat must not re-persist it.
  // A headless send belongs to no window: closing the system chat does not end it.
  const epochNow = (): number => (pageRef.current !== undefined ? pageChatEpoch(pageRef.current.kind) : headless !== undefined ? 0 : systemChatEpoch());
  const [epoch] = useState(epochNow);
  const ended = (): boolean => epochNow() !== epoch;

  // The diagnostics read — presence-gated: absence is an ANSWER (older crew), never an error.
  useEffect(() => {
    let cancelled = false;
    getDiagnostics()
      .then((d) => {
        if (!cancelled) setDiag({ kind: 'present', diagnostics: d });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (isDiagnosticsUnsupported(e)) setDiag({ kind: 'unsupported' });
        else setDiag({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Prompt seeds: the session repo cache (one GET per session, shared with the palette/rail)
  // and the projects store (loaded here only if nothing has loaded it yet). Opening Ask is
  // the user gesture that pays for these reads.
  useEffect(() => {
    fetchReposCached()
      .then((rs) => setRepos([...rs].sort((a, b) => b.registered_at - a.registered_at)))
      .catch(() => {
        /* prompt seed only — the chip is omitted, never fabricated */
      });
    if (useProjectsStore.getState().projects.length === 0) void useProjectsStore.getState().load();
  }, []);

  // DES-SYSTEM-CHAT §7: the page the chat is seeing — its words, its project and repo (the chips'
  // defaults) and the run on screen.
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const ctx = useMemo(
    () => pageContext({ pathname, search, runs, projects, repos }),
    [pathname, search, runs, projects, repos],
  );

  // The send verb closes over LIVE state via refs — the pack is assembled AT SEND TIME,
  // so it cites what the app knows at that moment (not at mount).
  const packInputs = useRef({ pathname, runs, liveChatCount: 0, diagnostics: diag as DiagnosticsState, pageLabel: ctx.label });
  packInputs.current = {
    pathname,
    runs,
    liveChatCount: Object.keys(liveChats).length,
    diagnostics: diag,
    pageLabel: ctx.label,
  };

  /** The session this dock RESUMES (studio#323 R3): the dock unmounts on close, so the
   *  id lives in sessionStorage — reopening Ask rejoins it instead of minting a second
   *  session and orphaning the first. Read once per mount. */
  // A fresh handoff (S7) forgets the stored session first, so its message opens a new one. A
  // handoff naming a project is always fresh: an open chat's scope cannot change, so the project
  // is honoured by a chat opened in it (before the composer's first send that IS its chat).
  const [resumed] = useState(() => {
    if ((sendText !== undefined && (sendFresh || sendProjectId !== undefined)) || (sendText === undefined && (startProjectId !== undefined || startFresh))) {
      forgetAskSession(undefined, sessKey);
      return null;
    }
    if (sendText !== undefined && sendChatId !== undefined) {
      const stored = readAskSession(sessKey);
      // crew-0183 (codex r1, r2): a page send keeps the chat's OWN choices, read fresh every time from the per-chat record
      // every surface writes (so a source turned off in the dock since stays off), else the system chat's record of it
      // (read, never written), else this engine's own cache; with no record, nothing is claimed as chosen.
      if (headless !== undefined) {
        const cached = stored !== null && stored.chatId === sendChatId ? stored : null;
        const sys = readAskSession(ASK_SESSION_KEY);
        const known = sys !== null && sys.chatId === sendChatId ? sys : null;
        const ch = chatChoices(sendChatId);
        const chips = ch?.chips !== undefined && ch.chips.length > 0 ? ch.chips
          : known?.chips !== undefined && known.chips.length > 0 ? known.chips
            : cached?.chips !== undefined && cached.chips.length > 0 ? cached.chips : undefined;
        const base: AskSession = cached ?? known ?? { chatId: sendChatId, title: '', seeded: true, scope: null };
        const rest: AskSession = { ...base };
        delete rest.chips;
        delete rest.chipsUnknown;
        const session: AskSession = {
          ...rest,
          scope: ch?.scope ?? base.scope ?? null,
          ...(chips !== undefined ? { chips } : { chipsUnknown: true as const }),
          ...(ch?.cli !== undefined ? { cli: ch.cli } : {}),
          ...(ch?.packSig !== undefined ? { packSig: ch.packSig } : {}),
        };
        writeAskSession(session, sessKey);
        return session;
      }
      if (stored !== null && stored.chatId === sendChatId) return stored;
      // The chat on screen, opened elsewhere: its context pack rode its own first send.
      const session: AskSession = { chatId: sendChatId, title: '', seeded: true, scope: null };
      writeAskSession(session, sessKey);
      return session;
    }
    return readAskSession(sessKey);
  });
  /** The live chat session this dock opened — later sends reuse its warm seats. */
  const chatIdRef = useRef<string | null>(resumed?.chatId ?? null);
  /** The chat on screen, for past chats' highlight: the live one, or an ended one shown from its history
   *  (which `chatIdRef` lets go of, since the next question starts a new chat). */
  const [shownId, setShownId] = useState<string | null>(resumed?.chatId ?? null);
  /** A fresh chat page's own id (the chat flow), used once: the first open takes it. */
  const openIdRef = useRef<string | null>(sendText !== undefined && sendFresh ? sendOpenChatId ?? null : null);
  /** True once the context pack LANDED with a message — it seeds the first successful
   *  send only. A resumed session carries its persisted flag: a first send that failed
   *  leaves it unseeded, so the pack still rides the next question. */
  const seededRef = useRef(resumed?.seeded === true);
  /** crew#1157: the read-only workflow a NEW chat opened by this dock runs, decided at the open (`null`
   *  = a plain chat: none asked, or this crew does not run it). */
  const workflowAsk = useRef<string | undefined>(resumed === null ? sendWorkflow ?? (page !== undefined ? PAGE_CHAT_SPECS[page.kind].workflow : undefined) : undefined);
  const [workflowRun, setWorkflowRun] = useState<string | null>(null);
  /** The workflow the open chat runs, read by the pack builder in the same send (state lands a render later). */
  const openedWorkflowRef = useRef<string | null>(null);
  /** The repository the analysis could not ground (no code graph): "Index this repository". */
  const [indexOffer, setIndexOffer] = useState<{ repoId: string; name: string; state: 'offer' | 'starting' | 'started' | 'failed' } | null>(null);
  /** B-1: the per-helper reasons the last chat open refused with (sanitized), for the drawer's disclosure
   *  beside "No helper can answer right now.". Cleared at the next send; `null` when no open has refused. */
  const [startFail, setStartFail] = useState<string[] | null>(null);
  /** The session's first question — its /chats handle, re-persisted with the flag. */
  const titleRef = useRef(resumed?.title ?? '');

  // DES-SYSTEM-CHAT §6 — "What the chat can see": the scope chips. Untouched, they follow the page on
  // screen (Ask stays mounted across navigation); a click makes them the user's, and they survive
  // navigation. Once the chat opens they are frozen with it (its read roots cannot change) and
  // persisted with the session, so a reopened chat shows what it was opened with.
  // A chat started in the project on screen (the rail's Chat) simply follows the page; one started in a
  // project from elsewhere (⌘K "Chat in this project") is held to that project, with the page's repo.
  const startProject = sendProjectId ?? startProjectId;
  // studio#1443: a page's own send (headless, into the chat on screen) carries the job(s) that chat holds, on: the
  // question was asked on the job's page. A job the chat's record already names keeps its choice (one turned off in the
  // dock stays off); an ask turn in the chat is not a job.
  const withPageJobs = (base: ScopeChip[] | null): ScopeChip[] | null => {
    if (headless === undefined || sendChatId === undefined || sendText === undefined) return base;
    const jobs = runs.filter((v) => (v.session as { chat_id?: string | null }).chat_id === sendChatId
      && (v.session as { ask_path?: unknown }).ask_path !== true)
      .sort((a, b) => Number((b.session as { created_at?: number }).created_at ?? 0) - Number((a.session as { created_at?: number }).created_at ?? 0))
      .slice(0, PAGE_JOBS_MAX);
    if (jobs.length === 0) return base;
    const newest = new Set(jobs.map((v) => `run:${v.session.id}`));
    // An earlier automatic choice still on is let go once its job is no longer among the newest (round 1, codex P2);
    // one the person turned off stays, as their choice.
    let out = (base ?? defaultScopeChips(ctx)).filter((c) => !(c.auto === true && c.on && !newest.has(c.key)));
    for (const v of jobs) {
      const key = `run:${v.session.id}`;
      // Not an `added` chip: a click on it in the dock turns it off (kept), never removes it to be chosen again here.
      if (!out.some((c) => c.key === key)) out = [...out, { key, kind: 'run', label: jobTitle(v.session), ref: v.session.id, on: true, auto: true }];
    }
    return out;
  };
  const [chipEdits, setChipEdits] = useState<ScopeChip[] | null>(() => withPageJobs((() => {
    if (aboutSeed !== null && resumed === null) {
      return askAboutChips(aboutSeed, aboutSeed.projectId === null ? null : useProjectsStore.getState().projects.find((p) => p.id === aboutSeed.projectId)?.name ?? null);
    }
    // The chat the document was made in, brought back by Ask about this: its own chips, plus the document.
    if (aboutSeed !== null && resumed !== null) {
      // Its own chips as this browser knows them; with no record, nothing is claimed as chosen (all off).
      const own = resumed.chips !== undefined && resumed.chips.length > 0 ? resumed.chips
        : resumed.chipsUnknown === true ? defaultScopeChips(ctx).map((c) => ({ ...c, on: false }))
          : defaultScopeChips(ctx);
      const doc = askAboutDocChip(aboutSeed);
      return [...own.filter((c) => c.key !== doc.key), doc];
    }
    if (resumed?.chips !== undefined && resumed.chips.length > 0) return resumed.chips;
    // A past chat reopened from history whose choices this browser never saw: nothing is claimed as
    // chosen — every chip starts off, and the user turns on what the chat may see now.
    if (resumed?.chipsUnknown === true) return defaultScopeChips(ctx).map((c) => ({ ...c, on: false }));
    // A page chat reads what its page chose (Understand: the repositories asked about); else the page's defaults.
    if (resumed === null && page !== undefined) return page.chips ?? null;
    // crew#1157: an analysis question (Understand's Ask) reads exactly the repositories it was asked about.
    if (resumed === null && sendWorkflow !== undefined) {
      const pid = sendProjectId ?? null;
      const pname = pid === null ? null : useProjectsStore.getState().projects.find((p) => p.id === pid)?.name ?? pid;
      return analysisScopeChips(sendRepos ?? [], pid === null ? null : { id: pid, name: pname! });
    }
    if (startProject === undefined || startProject === ctx.project?.id) return null;
    const name = useProjectsStore.getState().projects.find((p) => p.id === startProject)?.name ?? startProject;
    return defaultScopeChips({ project: { id: startProject, name }, repo: ctx.repo });
  })()));
  const chips = useMemo(() => chipEdits ?? defaultScopeChips(ctx), [chipEdits, ctx]);
  const chipsRef = useRef(chips);
  chipsRef.current = chips;
  /** `undefined` = no chat open yet (the chips are a choice); `null` = open, scope not stated. */
  const [openedScope, setOpenedScope] = useState<ChatScope | null | undefined>(() =>
    resumed === null ? undefined : (resumed.scope ?? null));
  const scopeRef = useRef<ChatScope | null>(resumed?.scope ?? null);
  /** What the last message's pack carried (the chips that were on, and the page): a later message
   *  carries a pack again only when that changed. */
  // A resumed chat restores what its last delivered pack carried; unknown (an older session) means the
  // next message carries a fresh one — never a page the chat was not told about.
  const lastPackRef = useRef<string | null>(resumed?.packSig ?? null);
  /** The diagnostics ride the first pack that carries This page — not merely the first message. */
  const diagSentRef = useRef(resumed?.diagSent === true || (resumed?.seeded === true && resumed.packSig === undefined));

  // DES-SYSTEM-CHAT §5 — the ONE answering CLI: the user's pick, else the default rule. Fixed once
  // the chat is open (a resumed chat keeps the CLI it was opened with).
  const roster = useRoster();
  const { seats: newWorkSeats, loaded: newWorkSeatsLoaded } = useNewWorkSeats();
  // An Unfiled document's chat whose repositories crew will seed is admitted as the scoped chat it will be.
  const seedPlanned = aboutSeed !== null && aboutSeed.projectId === null && aboutSeed.seed && chips.some((c) => c.key === askAboutDocChip(aboutSeed).key && c.on);
  const scoped = chipsScoped(chips) || seedPlanned;
  const clis = useMemo(() => cliOptions(roster, scoped), [roster, scoped]);
  const [cliPick, setCliPick] = useState<string | null>(() => sendPrimary ?? resumed?.cli ?? null);
  // review r2: a failed start belongs to the helper and scope it tried; another pick or scope starts clean.
  useEffect(() => { setStartFail(null); }, [cliPick, pathname]);
  const defaultCli = newWorkSeatsLoaded ? defaultChatCli(clis, undefined, newWorkSeats) : null;
  const cli = openedScope !== undefined
    ? cliPick
    : cliPick !== null && clis.some((o) => o.key === cliPick && o.ok) ? cliPick : defaultCli;
  const cliRef = useRef(cli);
  cliRef.current = cli;
  /** The helper the person picked for the chat about to open; the default and a resumed chat's are nobody's press. */
  const leadPressed = useRef<string | null>(sendPrimary ?? null);
  const cliLabel = cli === null ? null : cliName(cli, roster);
  // crew-0183: a bare page chat shows its answering helper in the page's own line.
  const cliLabelRef = useRef(cliLabel);
  cliLabelRef.current = cliLabel;
  const bareChat = useRef<string | null>(null);
  useEffect(() => { if (page?.bare !== undefined) page.bare.onChrome({ chatId: bareChat.current, helper: cliLabel }); }, [cliLabel]); // eslint-disable-line react-hooks/exhaustive-deps -- the page's binding is fixed for the mount
  useEffect(() => { if (pageRef.current === undefined && headless === undefined) useChatWindow.getState().setCli(cliLabel); }, [cliLabel]); // eslint-disable-line react-hooks/exhaustive-deps -- headless is fixed for the mount

  // ASK-S1 (Amendment 6 decision 5: studio renders ONE thread): on the chat's own session page the
  // session thread shows every turn as it happens, so once a send is accepted the dock steps aside
  // instead of showing the conversation a second time beside it. Anywhere else (the Desk, a page with
  // no thread) the dock stays — it is where the reply shows.
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const stepAside = useCallback((chatId: string) => {
    if (pageRef.current !== undefined || !useCapabilities.getState().askPath) return;
    const m = /^\/s\/([^/]+)/.exec(pathnameRef.current);
    if (m !== null && decodeURIComponent(m[1]!) === chatId) onCloseRef.current();
  }, []);

  /** How many chosen sources the latest message was sent with (a resumed chat: the chips it shows). */
  const sentSourcesRef = useRef(chosenChips(chips).length);

  /** Persist the open chat: its current chips (the user's choices now) apart from the signature of
   *  the last pack that LANDED (what the chat has actually been told). Never after Close ended it. */
  const persist = useCallback((id: string) => {
    if (ended()) return;
    rememberChatChoices(id, {
      chips: chipsRef.current, ...scopeField(scopeRef.current),
      ...(cliRef.current !== null ? { cli: cliRef.current } : {}),
      ...(lastPackRef.current !== null ? { packSig: lastPackRef.current } : {}),
      ...(diagSentRef.current ? { diagSent: true } : {}),
    });
    writeAskSession({
      chatId: id, title: titleRef.current, seeded: seededRef.current, ...scopeField(scopeRef.current),
      chips: chipsRef.current,
      ...(cliRef.current !== null ? { cli: cliRef.current } : {}),
      ...(lastPackRef.current !== null ? { packSig: lastPackRef.current } : {}),
      ...(diagSentRef.current ? { diagSent: true } : {}),
    }, sessKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ended` reads the module epoch
  }, []);

  /** The message as sent: what was typed, plus the pack when it is owed — the full one (diagnostics
   *  included) on the first message, a fresh one later only when the chips or the page changed. The
   *  chips and page are SNAPSHOT here, so the acknowledgement records exactly what this message carried
   *  (a chip changed while it is in flight is still owed to the next one). */
  // DES-CHAT-ARTIFACTS-001 §5.1: on a daemon that takes `context`, the pack rides as `context.page` (studio's summary,
  // labelled as studio's) instead of inside the person's words; a page chat's rules stay in the text (they are how to
  // answer, not what the page shows).
  const withPack = useCallback((text: string, split = false): { message: string; sig: string; diag: boolean; page: string | null } => {
    const chipsNow = chipsRef.current;
    // What this turn's answer will say it saw: the chips on when it was sent.
    sentSourcesRef.current = chosenChips(chipsNow).length;
    // studio#1443: a chosen job's record rides the pack, so a job that moved since is told again.
    const jobs = jobRecordSig(chipsNow, packInputs.current.runs);
    const sig = `${chipsSignature(chipsNow)}@${packInputs.current.pathname}${jobs !== '' ? `#${jobs}` : ''}`;
    const pg = pageRef.current;
    const focus = pg?.focus ?? null;
    if (seededRef.current && lastPackRef.current === sig) {
      // A page chat's question about an item carries that item, even when the page itself already rode.
      if (split) return { message: text, sig, diag: false, page: focus !== null ? focusPack(focus) : null };
      return { message: focus !== null ? `${text}${PACK_JOIN}${focusPack(focus)}` : text, sig, diag: false, page: null };
    }
    const diag = !diagSentRef.current && chipsNow.some((c) => c.kind === 'page' && c.on);
    const pack = buildContextPack({
      ...packInputs.current, chips: chipsNow, omitDiagnostics: !diag,
      ...(pg !== undefined ? { pageLines: pg.data(), focus } : {}),
    });
    // crew-0183: a chat that runs a read-only workflow (Understand's `analyze`) has its rules in the workflow's own
    // instructions, so studio's page rules do not ride the person's words (they leaked into crew's chat title).
    const rules = pg !== undefined && openedWorkflowRef.current === null ? pageChatRules(pg.kind) : null;
    if (split) return { message: rules !== null ? `${text}\n\n${rules}` : text, sig, diag, page: pack };
    return { message: `${text}${PACK_JOIN}${pack}${rules !== null ? `\n${rules}` : ''}`, sig, diag, page: null };
  }, []);
  /** The handed-over message is still owed (its artifact rides it until a send of it lands). */
  const handoffOwed = useRef(sendText !== undefined);
  /** Documents whose chip the person removed or turned off: the chat is not about them, even while one is on screen. */
  const dismissed = useRef(new Set<string>());
  const docChipsBefore = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const now = new Map<string, string>();
    for (const c of chips) {
      if (c.kind !== 'doc' || c.ref === undefined) continue;
      const ref = artifactRefOf(c.projectId ?? 'default', c.ref);
      if (ref === null) continue;
      if (c.on) {
        now.set(c.key, ref);
        dismissed.current.delete(ref);
      } else dismissed.current.add(ref);
    }
    for (const [key, ref] of docChipsBefore.current) if (!now.has(key)) dismissed.current.add(ref);
    docChipsBefore.current = now;
  }, [chips]);

  /**
   * DES-CHAT-ARTIFACTS-001 §5.1: what a message is about, chosen when its send BEGINS (before opening the chat or
   * uploading), so navigating meanwhile changes nothing: the handed-over message's own artifact (and nothing else for
   * it); else the document a doc chip names (Ask about this, + Add, a resumed chat's); else the artifact open in full
   * screen, a pane or Made beside the chat — unless the person turned that document's chip off. The version shown is
   * read now as the fallback for a card that closes before the send.
   */
  const pickArtifact = useCallback((): { ref: string; anchors: string[]; fallback: number | null; composerKey?: string } | null => {
    // Chosen whatever the daemon is yet known to take: whether it rides is decided when the message is serialized.
    if (handoffOwed.current) {
      const h = handoffArtifact.current;
      return h === null ? null : { ref: h.ref, anchors: h.anchors, fallback: shownForRef(h.ref, h.composerKey) ?? h.lastVersion ?? headOf(h.ref), composerKey: h.composerKey };
    }
    const chosen = docChipArtifact(chipsRef.current);
    if (chosen !== null) {
      const fallback = shownForRef(chosen.ref) ?? (aboutSeed?.ref === chosen.ref ? aboutSeed.version : null) ?? headOf(chosen.ref);
      return { ref: chosen.ref, anchors: [], fallback };
    }
    const beside = inViewAnywhere();
    if (beside === null || dismissed.current.has(beside.ref)) return null;
    return { ref: beside.ref, anchors: [], fallback: beside.shown() };
  }, [aboutSeed]);

  /** The `context` of a message: its picked artifact at the version shown once its editor's writes settled, and the page. */
  const contextFor = useCallback(async (page: string | null, picked: ReturnType<typeof pickArtifact>): Promise<ChatMessageContext | undefined> => {
    if (!useCapabilities.getState().chatContext) return undefined;
    const artifact = picked === null ? null : await artifactContext(picked.ref, picked.anchors, picked.fallback, FLUSH_WAIT_MS, picked.composerKey);
    // A handed-over message that fails keeps the version it was about, for a retry after its card has closed.
    if (artifact !== null && handoffOwed.current && handoffArtifact.current !== null && handoffArtifact.current.ref === artifact.ref) handoffArtifact.current.lastVersion = artifact.version;
    const pageText = pageField(page);
    // DES-CHAT-ARTIFACTS-001 §9 (A7): the tab's effective appearance (with an active preview) rides every message, so a
    // theme proposal is a patch on what the person sees: a key it doesn't name keeps their value.
    const appearance = appearanceContext();
    return { ...(artifact !== null ? { artifact } : {}), ...(pageText !== undefined ? { page: pageText } : {}), appearance };
  }, []);

  /** A message landed: the pack it carried is what the chat has seen. */
  const packLanded = useCallback((id: string, out: { sig: string; diag: boolean }) => {
    // The handed-over message landed: its artifact has ridden it, and later messages choose their own.
    handoffOwed.current = false;
    handoffArtifact.current = null;
    lastPackRef.current = out.sig;
    if (out.diag) diagSentRef.current = true;
    seededRef.current = true;
    persist(id);
  }, [persist]);

  // The user's chip choices for an OPEN chat are persisted as they change, so a resumed chat shows (and
  // its next pack carries) what the user chose last — not what it was opened with.
  useEffect(() => {
    if (openedScope === undefined || chatIdRef.current === null) return;
    persist(chatIdRef.current);
  }, [chips, openedScope, persist]);

  const verbs: AssistVerbs = useMemo(
    () => ({
      send: async (text, _documents, files = []) => {
        // A fresh send clears any stale open-failure reasons (B-1): the next open decides anew.
        setStartFail(null);
        // Uploads (DES-SYSTEM-CHAT §8) are checked against crew's caps before anything is opened.
        if (files.length > 0) checkUpload(files);
        // What this message is about is chosen now, before anything below awaits; then the daemon's capabilities are
        // known before the message is serialized (a send at startup may beat the health read).
        const picked = pickArtifact();
        if (!useCapabilities.getState().loaded) await useCapabilities.getState().load().catch(() => undefined);
        let id = chatIdRef.current;
        if (id !== null && resumed !== null && id === resumed.chatId) {
          try {
            const out = withPack(text, useCapabilities.getState().chatContext);
            const ids = await upload(id, files);
            const context = await contextFor(out.page, picked);
            if (ended()) throw new Error('This chat was closed; nothing was sent.');
            const sent = await postMessage(id, out.message, ids, context).catch(plainSendRefusal(id));
            deposit(id, text, sent);
            packLanded(id, out);
            pageRef.current?.onSent(text, id);
            stepAside(id);
            return { chatId: id, ...(sent.turnId !== undefined ? { turnId: sent.turnId } : {}) };
          } catch (sendErr) {
            // A failed send is NOT proof the session is gone — a 5xx or a network blip
            // against a still-warm chat must not orphan it. Ask the daemon, as the retired chat page's
            // rejoin does: ONLY an empty seat list (a 200) means reclaimed. Anything else —
            // warm seats, or a probe that itself fails ("do not know") — keeps the id and
            // surfaces the send's own error.
            const gone = await api
              .getChat(id)
              .then((detail) => detail.seats.length === 0)
              .catch(() => false);
            if (!gone) throw sendErr;
            // crew-0183 (codex r1): a page's own send never opens a replacement chat behind the page — the page would show
            // neither the question nor its answer. It fails, saying so, and the page keeps the words.
            if (headless !== undefined) throw new Error('This chat has ended, so nothing was sent. Start a new chat to go on.');
            // Reclaimed (idle reaper, pool cap, a daemon restart) — forget it and open a
            // fresh session for this question below.
            forgetAskSession(id, sessKey);
            chatIdRef.current = null;
            seededRef.current = false;
            lastPackRef.current = null;
            diagSentRef.current = false;
            id = null;
            // The fresh session below opens with the scope chosen now (the one on record stands
            // for the reclaimed chat only).
          }
        }
        if (id === null) {
          // codex r1: a fresh chat page's open that fails anywhere here (no CLI, the roster, the
          // open itself, no helper able to answer) frees the page's Send; the panel says why.
          try {
            const settings = useNewWorkSeatsStore.getState();
            if (!settings.loaded) await settings.load();
            const savedSettings = useNewWorkSeatsStore.getState();
            const savedSeats = savedSettings.loaded ? savedSettings.seats : null;
            // The chat-capable roster (EC44's derivation, reused verbatim) — cached when any
            // surface already fetched it; one GET /roster otherwise.
            let roster = getCachedRoster();
            if (roster === null) {
              const { roster: fetched } = await api.getRoster();
              setCachedRoster(fetched);
              roster = fetched;
            }
            const chosen = chipsRef.current;
            const scoped = chipsScoped(chosen) || (aboutSeed !== null && aboutSeed.projectId === null && aboutSeed.seed && chosen.some((c) => c.key === askAboutDocChip(aboutSeed).key && c.on));
            // DES-SYSTEM-CHAT §5: ONE CLI answers — the picker's. A CLI that cannot answer is never
            // sent; when none can, the refusal says why (the daemon's own words per CLI).
            const options = cliOptions(roster, scoped);
            const pick = cliRef.current !== null && options.some((o) => o.key === cliRef.current && o.ok) ? cliRef.current : defaultChatCli(options, undefined, savedSeats);
            if (pick === null) {
              // B-C6a: ONE plain line, no per-helper list in the words (the drawer's notice carries the
              // Sign-one-in link and the reasons under a disclosure); nothing is sent.
              const notice = noHelperNotice(options);
              throw new Error(notice?.line ?? 'No helper is set up to answer yet — add one on the Helpers page.');
            }
            // Under the team path the chat records the eligible seats (studio#631's composer choice) and
            // the picked CLI is its primary; without it every seat sent answers, so only the pick is sent.
            const askPath = useCapabilities.getState().askPath;
            const eligible = askEligible(roster, scoped);
            const { dropped, picked } = useComposerSeats.getState();
            // crew#1157: an analysis chat runs on ONE seat, the picked CLI (crew narrows to it too).
            const workflow = chatWorkflowFor(workflowAsk.current, useCapabilities.getState().chatWorkflows);
            const seats = askPath && workflow === null ? [pick, ...(savedSettings.loaded ? chosenSeats(eligible, dropped, picked, savedSeats) : []).filter((k) => k !== pick)] : [pick];
            // A failed open keeps the page's id for the retry; only a chat the daemon opened spends it.
            id = openIdRef.current ?? crypto.randomUUID();
            // DES-CHAT-ARTIFACTS-001 §6.3: "Ask about this" on an Unfiled document opens a chat in NO project — never the
            // project of the page it happens to be on — and, while its document chip is on and the daemon takes it,
            // crew seeds the chat's repositories from the document's binding.
            const unfiledAsk = aboutSeed !== null && aboutSeed.projectId === null;
            const seedDocOn = aboutSeed !== null && chosen.some((c) => c.key === askAboutDocChip(aboutSeed).key);
            const body: ChatOpenBody & { chosen?: string[]; startedOn?: ChatStartedOn; workflow?: string; seedFromArtifact?: string } = { chatId: id, ...chipsOpenFields(chosen, unfiledAsk ? null : ambientProjectId(packInputs.current.pathname)), clis: seats };
            if (workflow !== null) body.workflow = workflow;
            if (unfiledAsk && seedDocOn && useCapabilities.getState().chatContext) body.seedFromArtifact = aboutSeed.ref;
            // The page it started on, for past chats (`chatList` only: an older crew's strict schema refuses it).
            if (useCapabilities.getState().chatList) body.startedOn = { route: packInputs.current.pathname, label: packInputs.current.pageLabel };
            if (askPath) body.primary = pick;
            const pressed = pressedForChat(seats, leadPressed.current);
            if (useCapabilities.getState().chatChosenAgents && workflow === null && pressed.length > 0) body.chosen = pressed;
            // A refused open reads as the retired chat page's does (codex on #327): a pre-0.39.0 daemon's
            // "unknown field `scopeKind`" names the upgrade, never the raw wire.
            const { seats: warmed, scope, refused } = await api.openChat(body).catch((e: unknown) => {
              throw new Error(describeChatOpenRefusal(apiStatus(e), apiWire(e), e instanceof Error ? e.message : String(e)));
            });
            // Closed while the open was in flight: end the chat it opened (keeping its history) and send
            // nothing into it.
            if (ended()) {
              if (useCapabilities.getState().chatList) void api.endChat(id).catch(() => undefined);
              throw new Error('This chat was closed before it opened; nothing was sent.');
            }
            const ready = warmed.filter((s) => s.ok).map((s) => s.cliKey);
            if (ready.length === 0) {
              // B-1/B-C6a: one plain line in the words; the roster admitted a helper but the open refused
              // every seat — keep each failed start's reason (sanitized) under the drawer's disclosure.
              const reasons = startFailureReasons(warmed, refused, (k) => cliName(k, roster));
              setStartFail(reasons);
              // A headless send draws no drawer: the reasons ride the error to the page (codex r1).
              throw new Error(headless !== undefined && reasons.length > 0 ? `${NO_HELPER_AVAILABLE} ${reasons.join(' ')}` : NO_HELPER_AVAILABLE);
            }
            leadPressed.current = null;
            pressesUsed();
            // The open seated a helper: any stale open-failure reasons stand down.
            setStartFail(null);
            chatIdRef.current = id;
            setShownId(id);
            workflowAsk.current = undefined;
            openedWorkflowRef.current = workflow;
            setWorkflowRun(workflow);
            const offer = workflow !== null ? indexOfferFor(scope) : null;
            setIndexOffer(offer === null ? null : { ...offer, state: 'offer' });
            // The chat flow: a fresh chat page's chat is open on the daemon now — an ordinary chat from here.
            openIdRef.current = null;
            chatOpened(id);
            scopeRef.current = scope ?? null;
            setOpenedScope(scope ?? null);
            // The chips and the CLI are this chat's now: frozen, whatever the page does next.
            setChipEdits(chosen);
            setCliPick(pick);
            cliRef.current = pick;
            // Persist for the tab — a close/reopen (or reload) resumes THIS session.
            titleRef.current = text;
            if (!ended()) writeAskSession({ chatId: id, title: text, seeded: false, ...scopeField(scopeRef.current), chips: chosen, cli: pick }, sessKey);
            // The session is live — make it findable on the rail (the J4 live row) and on
            // /chats, labelled with where it came from and what was asked (studio#323 R2).
            useLiveChatsStore.getState().upsert(id, ready, { origin: 'ask', title: text });
          } catch (openErr) {
            if (openIdRef.current !== null) chatOpenFailed(openIdRef.current);
            throw openErr;
          }
        }
        const out = withPack(text, useCapabilities.getState().chatContext);
        const ids = await upload(id, files);
        const context = await contextFor(out.page, picked);
        if (ended()) throw new Error('This chat was closed; nothing was sent.');
        const sent = await postMessage(id, out.message, ids, context).catch(plainSendRefusal(id));
        deposit(id, text, sent);
        packLanded(id, out);
        pageRef.current?.onSent(text, id);
        stepAside(id);
        return { chatId: id, ...(sent.turnId !== undefined ? { turnId: sent.turnId } : {}) };
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ended` reads the module epoch
    [resumed, stepAside, withPack, packLanded, contextFor, pickArtifact],
  );

  const needRows = useMemo(
    () =>
      // THE home-queue fold (needsYouRows — DES-HOME-COMMAND-CENTER §3), so the failed-run prompt
      // seeds the SAME newest failed run the queue shows (E1) — never a second recency derivation.
      needsYouRows({ runs, gates, failedAt, attachedAt, projectIds, chats: [], repos, campaigns: [], now: Date.now() }),
    [runs, gates, failedAt, attachedAt, projectIds, repos],
  );
  const prompts = useMemo(
    () => pagePrompts({ ctx, runs, needRows, gates, clis, roster, projects, repos }),
    [ctx, runs, needRows, gates, clis, roster, projects, repos],
  );

  // + Add's corpus: every repo, project, run and document the app already holds (no request per key).
  const candidates = useMemo<ScopeCandidate[]>(() => {
    const out: ScopeCandidate[] = [];
    for (const p of projects) if (p.id !== 'default') out.push({ key: `project:${p.id}`, kind: 'project', label: p.name, ref: p.id });
    for (const r of repos) out.push({ key: `repo:${r.id}`, kind: 'repo', label: r.name, ref: r.id });
    for (const v of runs.slice(0, 200)) out.push({ key: `run:${v.session.id}`, kind: 'run', label: jobTitle(v.session), ref: v.session.id, detail: RUN_WORDS[v.session.status] ?? v.session.status });
    for (const [pid, docs] of Object.entries(docsByProject)) {
      for (const d of docs) out.push({ key: `doc:${pid}/${d.name}`, kind: 'doc', label: d.name, ref: d.name, projectId: pid, detail: projects.find((p) => p.id === pid)?.name ?? pid });
    }
    return out;
  }, [projects, repos, runs, docsByProject]);

  const locked = openedScope !== undefined;
  // B-C6a: before a chat is open, say in ONE plain line when no helper can answer (with a Sign-one-in link);
  // once the chat is open its one helper is fixed, so the notice stands down.
  // B-1: once a chat is open its one helper is fixed, so no notice; before that, the roster notice, else
  // the last open-failure's reasons under the plain line (the open refused every admitted seat).
  const noHelper = openedScope === undefined
    ? (noHelperNotice(clis) ?? (startFail !== null && startFail.length > 0 ? { line: NO_HELPER_AVAILABLE, reasons: startFail } : null))
    : null;
  const noHelperNode = noHelper === null ? null : (
    <p data-testid="ask-no-helper" className="wk-syschat-nohelper">
      {noHelper.line}{' '}
      <a
        href={AGENTS_PATH}
        data-testid="ask-no-helper-signin"
        className="wk-link"
        onClick={(e) => {
          if (navigate === undefined || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          navigate(AGENTS_PATH);
        }}
      >
        {SIGN_ONE_IN}
      </a>
      {noHelper.reasons.length > 0 && (
        <details data-testid="ask-no-helper-why" className="wk-syschat-nohelper-why">
          <summary>Details</summary>
          {noHelper.reasons.map((r) => <span key={r} className="wk-syschat-nohelper-row">{r}</span>)}
        </details>
      )}
    </p>
  );
  // A replayed answer says who answered; how much it saw is not on record, so it is not claimed.
  const answerFooter = useCallback((key: string, replayed?: boolean) => (replayed === true
    ? `Answered by ${cliName(key, getCachedRoster())}`
    : answerFooterWords(cliName(key, getCachedRoster()), sentSourcesRef.current)), []);
  const onStatus = useCallback((s: 'ready' | 'thinking' | 'answered') => {
    const pg = pageRef.current;
    if (pg !== undefined) pg.onStatus?.(s, chatIdRef.current);
    else useChatWindow.getState().setStatus(s);
  }, []);

  const resolvedScope = openedScope === undefined ? '' : describeResolvedScope(openedScope, { projects });
  const notice = !capsLoaded ? undefined
    : !chatList && !chatAttachments ? OLDER_CREW_NOTE
      : !chatList ? 'Past chats need a newer wicked-crew.'
        : !chatAttachments ? 'File uploads need a newer wicked-crew.' : undefined;
  const [historyOpen, setHistoryOpen] = useState(false);
  // Wide enough for the column? Measured on the chat's body (the window's inner width) and kept current as
  // the window is resized, minimized or made full size. A phone always overlays.
  const bodyRef = useRef<HTMLDivElement>(null);
  const phone = chrome?.phone === true;
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el === null) return undefined;
    const measure = (): void => setWide(!phone && el.clientWidth >= PAST_CHATS_COLUMN_MIN_PX);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone]);
  // The column starts open in a wide window (or as last toggled there); an overlay starts closed. A layout
  // effect, so a window that opens wide never paints a frame without its column.
  useLayoutEffect(() => {
    if (chatList) setHistoryOpen(wide ? (useChatWindow.getState().pastChats ?? true) : false);
  }, [chatList, wide]);
  const toggleHistory = (): void => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (wide) useChatWindow.getState().setPastChats(next);
  };
  const closeHistory = (): void => {
    setHistoryOpen(false);
    if (wide) useChatWindow.getState().setPastChats(false);
  };
  const loadHistory = useMemo(() => (chatList
    ? (id: string) => api.getChatMessages(id).then((r) => ({ records: r.messages, closed: r.chat.status === 'closed' }))
    : undefined), [chatList]);

  const picker = (
    <ChatCliPicker
      options={clis}
      value={cli}
      locked={locked}
      onChange={(k) => { setCliPick(k); leadPressed.current = k; saveChatCli(k); }}
      {...(navigate !== undefined ? { onSignIn: (path: string) => navigate(path) } : {})}
    />
  );

  // crew-0183: the headless send — once, at mount, through the same verbs the drawer's Send uses; then the engine closes.
  const headlessRef = useRef(headless);
  const headlessSent = useRef(false);
  useEffect(() => {
    const h = headlessRef.current;
    if (h === undefined || headlessSent.current) return;
    headlessSent.current = true;
    const body = (handoff ?? '').trim();
    if (body === '') { onCloseRef.current(); return; }
    void verbs.send(body, []).then(
      () => h.onDone(null),
      (e: unknown) => h.onDone(
        e instanceof TurnInFlightError ? 'the answer to the last message is still being written. Send it again when it has finished.' : e instanceof Error ? e.message : String(e),
        e instanceof TurnInFlightError,
      ),
    ).finally(() => onCloseRef.current());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount, with the handed-over text
  }, []);
  if (headless !== undefined) return <></>;

  return (
    <div ref={bodyRef} data-testid={page !== undefined ? 'page-chat-engine' : 'system-chat'} data-past-chats={page === undefined && chatList && historyOpen ? (wide ? 'column' : 'overlay') : undefined} className="wk-syschat">
      {page === undefined && chatList && historyOpen && (
        <ChatHistoryRail
          currentId={shownId}
          // A column stays beside the reopened chat; an overlay steps aside to show it.
          onOpen={(entry) => { setShownId(entry.id); if (!wide) setHistoryOpen(false); reopenSystemChat(entry); }}
          onClose={closeHistory}
        />
      )}
      <AssistDock
        context={page !== undefined ? {
          surface: `page-${page.kind}`,
          title: `${workflowRun !== null ? 'Analysis' : 'Chat'} · ${PAGE_CHAT_SPECS[page.kind].title}`,
          contextLabel: page.knows,
          placeholder: PAGE_CHAT_SPECS[page.kind].placeholder,
          hint: PAGE_CHAT_SPECS[page.kind].hint,
          prompts,
          composerControls: (
            <>
              {/* review r2: a page chat says the same one line (and its reasons) as the floating chat. */}
              {noHelperNode}
              {indexOffer !== null && (
                <p className="wk-syschat-index" data-testid="analysis-index-offer" data-state={indexOffer.state}>
                  <span>{indexOffer.name} is not indexed yet, so this answer reads the files directly.</span>{' '}
                  {indexOffer.state === 'started' ? <span data-testid="analysis-index-started">Indexing started. Ask again when it finishes.</span> : (
                    <button type="button" className="wk-ue-btn wk-ue-btn--secondary wk-ue-btn--sm" data-testid="analysis-index-repo" disabled={indexOffer.state === 'starting'}
                      onClick={() => {
                        setIndexOffer({ ...indexOffer, state: 'starting' });
                        api.rerunOnboarding(indexOffer.repoId).then(
                          () => setIndexOffer((o) => (o === null ? o : { ...o, state: 'started' })),
                          () => setIndexOffer((o) => (o === null ? o : { ...o, state: 'failed' })),
                        );
                      }}>
                      {indexOffer.state === 'starting' ? 'Starting…' : indexOffer.state === 'failed' ? 'Could not start. Try again' : 'Index this repository'}
                    </button>
                  )}
                </p>
              )}
              {page.focusChip}
            </>
          ),
        } : {
          surface: 'ask',
          title: workflowRun !== null ? 'Analysis' : 'Chat',
          contextLabel: resolvedScope === '' ? `Seeing: ${ctx.label}` : `Seeing: ${ctx.label} · ${resolvedScope}`,
          placeholder: pagePlaceholder(ctx),
          hint:
            'Ask about what you are looking at. The answer comes from your code, your jobs and studio’s own records, ' +
            'within what the chat can see. Nothing changes until you say so.',
          prompts,
          controls:
            openedScope === undefined ? (
              /* Behaviour 8: or drop notes / a photo instead — the proposals land in Home's Needs You. */
              <CaptureDrop
                runs={runs}
                pathname={pathname}
                inline
                onReview={navigate === undefined ? undefined : () => { navigate('/'); onClose(); }}
              />
            ) : undefined,
          composerControls: (
            <>
              {noHelperNode}
              {/* crew#1157: an analysis that could not ground its one repository offers to index it. */}
              {indexOffer !== null && (
              <p className="wk-syschat-index" data-testid="analysis-index-offer" data-state={indexOffer.state}>
                <span>{indexOffer.name} is not indexed yet, so this answer reads the files directly.</span>{' '}
                {indexOffer.state === 'started' ? (
                  <span data-testid="analysis-index-started">Indexing started. Ask again when it finishes.</span>
                ) : (
                  <button
                    type="button"
                    className="wk-ue-btn wk-ue-btn--secondary wk-ue-btn--sm"
                    data-testid="analysis-index-repo"
                    disabled={indexOffer.state === 'starting'}
                    onClick={() => {
                      setIndexOffer({ ...indexOffer, state: 'starting' });
                      api.rerunOnboarding(indexOffer.repoId).then(
                        () => setIndexOffer((o) => (o === null ? o : { ...o, state: 'started' })),
                        () => setIndexOffer((o) => (o === null ? o : { ...o, state: 'failed' })),
                      );
                    }}
                  >
                    {indexOffer.state === 'starting' ? 'Starting…' : indexOffer.state === 'failed' ? 'Could not start. Try again' : 'Index this repository'}
                  </button>
              )}
                </p>
            )}
            <ChatScopeChips
              chips={chips}
              locked={locked}
              candidates={candidates}
              onSearchOpen={() => { void useDocsCache.getState().loadIndex(); }}
              onClick={(key) => {
                // studio#1443 (round 2): a job of this chat that was added here and is now let go is kept as off, not
                // removed, so the job page's next send does not choose it again.
                const c = chips.find((x) => x.key === key);
                const ownJob = c !== undefined && c.kind === 'run' && c.added === true && c.on && chatIdRef.current !== null
                  && runs.some((v) => v.session.id === c.ref && (v.session as { chat_id?: string | null }).chat_id === chatIdRef.current);
                setChipEdits(ownJob ? chips.map((x) => (x.key === key ? { ...x, on: false, added: false } : x)) : clickChip(chips, key));
              }}
              onAdd={(c) => setChipEdits(addChip(chips, { key: c.key, kind: c.kind, label: c.label, ref: c.ref, ...(c.projectId !== undefined ? { projectId: c.projectId } : {}) }))}
            />
            </>
          ),
        }}
        verbs={verbs}
        resumeChatId={resumed?.chatId ?? null}
        onResumeGone={(chatId) => {
          // studio#328: the daemon reclaimed it — forget the stored id so no reopen
          // repeats the dead session, and the next send opens a fresh one.
          forgetAskSession(chatId, sessKey);
          useLiveChatsStore.getState().remove(chatId);
          if (chatIdRef.current === chatId) {
            chatIdRef.current = null;
            seededRef.current = false;
            lastPackRef.current = null;
            diagSentRef.current = false;
            // No chat is open any more: the next send opens a fresh one, so the scope is a choice again.
            scopeRef.current = null;
            setOpenedScope(undefined);
          }
        }}
        fill
        typeTarget={page !== undefined ? 'page' : 'ask'}
        initialText={page !== undefined ? '' : handoff ?? (typedSeed !== '' ? typedSeed : startText ?? '')}
        sendOnOpen={page === undefined && handoff !== undefined && handoff.trim() !== ''}
        {...(page !== undefined ? {
          variant: 'page' as const, threadTail: page.threadTail, seed: page.seed ?? null, onSeedTaken: page.onSeedTaken,
          sendChip: page.focus?.label ?? null, composerRef: page.composerRef,
        } : { variant: 'window' as const })}
        onExpandChat={
          navigate === undefined
            ? undefined
            : (chatId) => {
                // ASK-S1 (codex #8): under the capability the chat IS a path and its thread is the session;
                // the legacy fan-out surface (`/chat/:id`) would draw a pending bubble per eligible seat.
                // S16a-4e: a chat is its session — the promote door is always `/s/<id>`.
                navigate(`/s/${encodeURIComponent(chatId)}`);
                onClose();
              }
        }
        open
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        headerProps={page !== undefined ? undefined : chrome?.dragProps}
        headerExtra={picker}
        compactHeader
        {...(page?.bare !== undefined ? { bare: true, onLatestChat: (id: string | null) => { bareChat.current = id; page.bare?.onChrome({ chatId: id, helper: cliLabelRef.current }); } } : {})}
        {...(page?.userText !== undefined ? { userText: page.userText } : {})}
        headerEnd={page !== undefined ? page.headerEnd : chrome?.controls}
        onStatus={onStatus}
        // Uploads ride crew's attachments route; without it the paperclip stays away rather than attach a
        // file the send would drop.
        allowAttach={chatAttachments}
        fileMode={chatAttachments}
        loadHistory={loadHistory}
        headerStart={chatList && page === undefined ? (
          <button
            type="button"
            data-testid="chat-history-toggle"
            className="wk-chatwin-btn"
            aria-pressed={historyOpen}
            aria-label={historyOpen ? 'Hide past chats' : 'Past chats'}
            title={historyOpen ? 'Hide past chats' : 'Past chats'}
            onClick={toggleHistory}
          >
            <History size={15} aria-hidden />
          </button>
        ) : undefined}
        answerFooter={answerFooter}
        promptsSend
        notice={notice}
      />
    </div>
  );
}
