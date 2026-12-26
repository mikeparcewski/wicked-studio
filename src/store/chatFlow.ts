import { create } from 'zustand';
import type { QuestionChip } from '../board/aboutChips.js';
import { chatComposerKey } from '../board/sessionModel.js';
import { addAboutChip } from './composerChips.js';
import { useSessionDrafts } from './sessionDrafts.js';

/**
 * THE CHAT FLOW (operator 2026-10-16: "it should bring to chat flow"; "No option in new job modal for
 * just starting with chat"). Every way to start a chat goes to the one chat, at `/?workspace=chat`: an unsent
 * draft by its id (`draft`), a saved conversation by its own (`conversation`).
 *
 * `openChatFlow` is the one way in: New job's "Start with chat" card, the "Don't show this again —
 * start in chat" box, and a New job while that choice is saved. It mints the chat's id up front and
 * marks it FRESH (no message yet, nothing opened on the daemon); App navigates to it. The first Send
 * opens the conversation on the daemon and `chatOpened` retires the mark. Words the opener brings wait
 * in the composer, unsent, unless the person already pressed Send elsewhere (`send`).
 *
 * Fresh marks live in sessionStorage too, so a reload of the empty page is still a new chat.
 */
export interface FreshChat {
  /** The project the chat starts in; null = not in a project. */
  projectId: string | null;
  /** The repositories (ids) the opener names; absent = the project's own. */
  repos?: string[];
  /** The helper the opener asks to answer. */
  primary?: string;
  /** The jobs (run ids) the first message is about. */
  jobs?: string[];
}

export interface ChatFlowRequest {
  nonce: number;
  chatId: string;
}

interface ChatFlowStore {
  /** The latest open: App navigates to its page once per nonce. */
  request: ChatFlowRequest | null;
  fresh: Readonly<Record<string, FreshChat>>;
  /** Fresh chats whose first Send is being opened on the daemon (codex r1: one open per chat — a second
   *  Send waits for it). In memory only: a reload forgets an open in flight. */
  opening: Readonly<Record<string, true>>;
}

const FRESH_KEY = 'studio.chat.fresh';

const ID_MAX = 256;
const isId = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= ID_MAX;
const idsOf = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter(isId))].slice(0, 50) : []);

/** The scope an opener gave, with only what it named: absent keys stay absent. */
function freshOf(v: { projectId?: unknown; repos?: unknown; primary?: unknown; jobs?: unknown } | null): FreshChat {
  const repos = idsOf(v?.repos);
  const jobs = idsOf(v?.jobs);
  return {
    projectId: isId(v?.projectId) && v.projectId !== 'default' ? v.projectId : null,
    ...(repos.length > 0 ? { repos } : {}),
    ...(isId(v?.primary) ? { primary: v.primary } : {}),
    ...(jobs.length > 0 ? { jobs } : {}),
  };
}

function readFresh(): Record<string, FreshChat> {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(FRESH_KEY) ?? '{}');
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, FreshChat> = {};
    for (const [id, f] of Object.entries(v as Record<string, unknown>)) {
      out[id] = freshOf(typeof f === 'object' && !Array.isArray(f) ? f as FreshChat | null : null);
    }
    return out;
  } catch { return {}; }
}

function writeFresh(fresh: Record<string, FreshChat>): void {
  try { sessionStorage.setItem(FRESH_KEY, JSON.stringify(fresh)); } catch { /* private mode: this tab only */ }
}

export const useChatFlow = create<ChatFlowStore>(() => ({ request: null, fresh: readFresh(), opening: {} }));

function newChatId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ChatDraftOptions {
  projectId?: string | null;
  seedText?: string;
  repos?: readonly string[];
  primary?: string;
  jobs?: readonly string[];
}

/** Prepare an unsent local draft. Redirects can replace a bookmark with this
 * address without creating a daemon chat or adding another history entry. */
export function prepareChatDraft(opts: ChatDraftOptions = {}): string {
  const chatId = newChatId();
  const fresh = { ...useChatFlow.getState().fresh, [chatId]: freshOf(opts) };
  writeFresh(fresh);
  const seed = opts.seedText ?? '';
  if (seed.trim() !== '') useSessionDrafts.getState().setDraft(chatId, seed);
  useChatFlow.setState({ fresh });
  return chatId;
}

/** Drafts whose words the person already sent on another page, with those exact words. In memory only: a reload shows
 *  the draft, unsent. Any edit of the draft takes the press back: only the person's own Send sends changed words. */
const pendingSends = new Map<string, string>();
useSessionDrafts.subscribe(({ drafts }) => {
  for (const [id, words] of pendingSends) if (drafts[id] !== words) pendingSends.delete(id);
});

/** The person left the draft before it went: it waits in the box for their own Send. */
export function dropPendingSend(chatId: string): void {
  pendingSends.delete(chatId);
}

/** Whether this draft's words are to be sent as it opens. True once, so a remount or a reload never sends again. */
export function takePendingSend(chatId: string): boolean {
  return pendingSends.delete(chatId);
}

/** Open a new conversation in the chat. `send`: the person already pressed Send, so its composer sends the words once. */
export function openChatFlow(opts: ChatDraftOptions & { send?: boolean; question?: QuestionChip } = {}): string {
  const chatId = prepareChatDraft(opts);
  if (opts.question !== undefined) addAboutChip(chatId, opts.question);
  if (opts.send === true && (opts.seedText ?? '').trim() !== '') pendingSends.set(chatId, opts.seedText ?? '');
  openChat(chatId);
  return chatId;
}

/** Attach only to the chosen composer. Keep the subject in memory and out of URLs,
 * persisted draft words and unrelated page chats. */
export function openArtifactQuestion(chatId: string | null, chip: QuestionChip): void {
  const id = chatId ?? prepareChatDraft({ projectId: chip.origin.projectId });
  addAboutChip(chatId === null ? id : chatComposerKey(id), chip);
  openChat(id);
}

/**
 * Go to a chat the daemon already holds (DES-CATALOG-002 §4.6, the adopt path): a seeded chat whose id crew derived
 * (`POST /chats {seed}`). Unlike {@link openChatFlow} it mints no id and marks nothing fresh: the page reads the chat
 * (and its proposal) back from the daemon.
 */
export function openChat(chatId: string): void {
  useChatFlow.setState((s) => ({ request: { nonce: (s.request?.nonce ?? 0) + 1, chatId } }));
}

/** The fresh chat this id names (opened by `openChatFlow`, no message sent yet), or null. */
export function freshChat(chatId: string): FreshChat | null {
  return useChatFlow.getState().fresh[chatId] ?? null;
}

/** A fresh chat's first Send was handed over: its open is in flight. False when one already is. */
export function beginChatOpen(chatId: string): boolean {
  if (useChatFlow.getState().opening[chatId] === true) return false;
  useChatFlow.setState((s) => ({ opening: { ...s.opening, [chatId]: true } }));
  return true;
}

/** The open failed (the Ask panel says why): the page's Send is free again. */
export function chatOpenFailed(chatId: string): void {
  if (useChatFlow.getState().opening[chatId] !== true) return;
  useChatFlow.setState((s) => { const opening = { ...s.opening }; delete opening[chatId]; return { opening }; });
}

/** The daemon opened the chat (or a read found it live): it is an ordinary chat from here on. */
export function chatOpened(chatId: string): void {
  const { fresh: cur, opening: busy } = useChatFlow.getState();
  if (!(chatId in cur) && busy[chatId] !== true) return;
  const fresh = { ...cur };
  delete fresh[chatId];
  const opening = { ...busy };
  delete opening[chatId];
  writeFresh(fresh);
  useChatFlow.setState({ fresh, opening });
}

/**
 * crew-0183: why a chat page's own send failed (the headless engine's reason; the floating window that used to say it no
 * longer opens). The page shows it under its composer until the next send.
 */
export const usePageSendFailure = create<{ failed: Readonly<Record<string, string>> }>(() => ({ failed: {} }));

export function pageSendFailed(chatId: string, reason: string | null): void {
  usePageSendFailure.setState((s) => {
    const failed = { ...s.failed };
    if (reason === null) delete failed[chatId];
    else failed[chatId] = reason;
    return { failed };
  });
}

/** Test hook. */
export function resetChatFlow(): void {
  pendingSends.clear();
  writeFresh({});
  useChatFlow.setState({ request: null, fresh: {}, opening: {} });
}
