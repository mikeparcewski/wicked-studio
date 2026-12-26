import { isAskPathRun, isAskTurnRun } from './askTurn.js';
import { isHeldRun } from './heldRuns.js';
import type { SessionView } from '../api/types.js';
import { jobTitle, plainRunTitle } from './deskWords.js';
import { endedAtMs } from './needsYou.js';

/**
 * SESSIONS (DES-STUDIO-REBUILD-001 §5.2-§5.3, slice S6a): a session is a chat plus the runs
 * launched from it. Pure: the rail, the Desk cards and `/s/:id` render what this returns.
 *
 *  - The runs of a chat are `GET /runs` filtered by `chat_id` (C1). A daemon that does not say
 *    `GET /health.capabilities.runChatId` gets one session per run, `run:<id>` (§7 "chat_id
 *    absent"): nothing is lost, nothing is guessed.
 *  - The goal sentence is the chat's first operator turn, else the first run's intent (R1).
 *  - A chat this daemon reclaimed (its transcript gone: `GET /chats/:id` answers `scope: null`,
 *    `messages: []`) is `conversation: 'closed'`; its thread renders from the runs with one honest
 *    line. A run with no chat has no conversation at all (`'none'`).
 *  - `progress.checked` stays `null`: "checked" needs the acceptance read's `check_state` (WT).
 */

export type SessionState = 'working' | 'waiting' | 'blocked' | 'done' | 'quiet';

export function sessionState(status: string): SessionState {
  switch (status) {
    case 'awaiting_human': return 'waiting';
    case 'failed': return 'blocked';
    case 'completed': return 'done';
    case 'cancelled': return 'quiet';
    default: return 'working';
  }
}

/** A run's session state: its status's, except a live run Needs you holds, which waits (studio#805). */
export function runState(view: Pick<SessionView, 'session'>): SessionState {
  return isHeldRun(view.session) ? 'waiting' : sessionState(view.session.status);
}

/** The chat a run was launched from (C1, api-types 0.71.0), or `null` (absent, or an older daemon). */
export function runChatIdOf(view: SessionView): string | null {
  const v = (view.session as unknown as { chat_id?: unknown }).chat_id;
  return typeof v === 'string' && v !== '' ? v : null;
}

/** The session a run belongs to: its chat when the daemon stamps `chat_id`, else itself. */
export function sessionIdOf(view: SessionView, runChatId: boolean): string {
  const chat = runChatId ? runChatIdOf(view) : null;
  return chat ?? `run:${view.session.id}`;
}

export type SessionRef = { kind: 'run'; runId: string } | { kind: 'chat'; chatId: string };

export function parseSessionId(id: string): SessionRef {
  return id.startsWith('run:') ? { kind: 'run', runId: id.slice(4) } : { kind: 'chat', chatId: id };
}

/** A draft only lives in this tab. Its text and attachments never go in the URL. */
export function conversationPath(args: {
  conversation?: string; draft?: string; job?: string | null; project?: string | null; knowledge?: boolean;
} = {}): string {
  const q = new URLSearchParams({ workspace: 'chat' });
  if (args.conversation) q.set('conversation', args.conversation);
  else if (args.draft) q.set('draft', args.draft);
  if (args.project && args.project !== 'default') q.set('project', args.project);
  if (args.conversation && args.job) q.set('job', args.job);
  if (args.knowledge) q.set('view', 'knowledge');
  return '/?' + q.toString();
}

/** The composer of a conversation that is already open. An unsent draft's composer is keyed by the draft id itself. */
export function chatComposerKey(conversationId: string): string {
  return 'chatws:' + conversationId;
}

// Where a conversation is read. Keep sessionPath for editor, gate, version and
// source links, which have a specific destination. A run opens its job page.
export function readingPath(id: string, job?: string): string {
  return parseSessionId(id).kind === 'chat' ? conversationPath({ conversation: id, job: job ?? null }) : sessionPath(id);
}

export function sessionPath(id: string): string {
  return `/s/${encodeURIComponent(id)}`;
}

/** A run's own clock: its end when the daemon recorded one, else its launch (both unix seconds). */
function runClockMs(v: SessionView): number {
  const ended = endedAtMs(v);
  if (ended !== null) return ended;
  const c = (v.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : 0;
}

function launchedMs(v: SessionView): number {
  const c = (v.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : 0;
}

// Live work first; then the newest run's own state.
function aggregateState(runs: readonly SessionView[]): SessionState {
  const states = runs.map((v) => runState(v));
  if (states.includes('waiting')) return 'waiting';
  if (states.includes('working')) return 'working';
  return states[states.length - 1] ?? 'quiet';
}

export interface SessionSummary {
  id: string;
  ref: SessionRef;
  projectId: string | null;
  title: string;
  state: SessionState;
  progress: { done: number; total: number; checked: number | null };
  lastChangeAt: number;
  /** Oldest launch first. */
  runIds: string[];
  /** Needs-you items that name any of its runs. */
  badge: number;
  path: string;
}

function projectOf(v: SessionView): string | null {
  const p = (v.session as unknown as { project_id?: unknown }).project_id;
  return typeof p === 'string' && p !== '' ? p : null;
}

/** Every session over the run list, in first-seen order of the input. */
export function groupSessions(
  runs: readonly SessionView[],
  opts: { runChatId: boolean; badges: Record<string, number> },
): SessionSummary[] {
  const byId = new Map<string, SessionView[]>();
  for (const v of runs) {
    const id = sessionIdOf(v, opts.runChatId);
    const list = byId.get(id);
    if (list === undefined) byId.set(id, [v]);
    else list.push(v);
  }
  return [...byId.entries()].map(([id, list]) => summarize(id, list, opts.badges));
}

export function summarize(id: string, list: readonly SessionView[], badges: Record<string, number>): SessionSummary {
  const ordered = [...list].sort((a, b) => launchedMs(a) - launchedMs(b));
  let done = 0;
  let total = 0;
  for (const v of ordered) {
    total += v.units.length;
    done += v.units.filter((u) => u.status === 'done').length;
  }
  return {
    id,
    ref: parseSessionId(id),
    projectId: ordered.map(projectOf).find((p) => p !== null) ?? null,
    title: sessionTitle([], ordered),
    state: aggregateState(ordered),
    progress: { done, total, checked: null },
    lastChangeAt: Math.max(0, ...ordered.map(runClockMs)),
    runIds: ordered.map((v) => v.session.id),
    badge: ordered.reduce((n, v) => n + (badges[v.session.id] ?? 0), 0),
    path: sessionPath(id),
  };
}

// ── The goal sentence and the conversation ──────────────────────────────────────────────────

interface TranscriptLike {
  kind: string;
  text?: unknown;
  /** When it was said (unix millis), when the transcript says. */
  at?: unknown;
}

/**
 * studio#1442: the runs a session's page is about. A question asked on a job's page starts an ask turn
 * (`ask_path`) in the job's chat; it is answered beside the job, never in its place. A session that holds a job is
 * about its jobs; a chat of asks only is about its asks. `runs` in launch order.
 */
export function headlinePool<T extends Pick<SessionView, 'session'>>(runs: readonly T[]): readonly T[] {
  const jobs = runs.filter((v) => !isAskPathRun(v.session));
  if (jobs.length === 0) return runs;
  // Round 1 and its delta (codex P1): an ask that waits on the person stays in the header's and Details' reading beside
  // the job: a gate they must answer (no `ask_turn`: Continue in Build, a creator step) or one held for them while it
  // executes (an open question: `runState` reads the hold). Only an answered turn or a live answer steps aside.
  return runs.filter((v) => !isAskPathRun(v.session)
    || (runState(v) === 'waiting' && !(v.session.status === 'awaiting_human' && isAskTurnRun(v.session))));
}

const launchedAt = (v: SessionView): number => {
  const c = (v.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : 0;
};

/** R1: the chat's first operator turn, else the first run's intent. studio#1442: a job launched before anything was
 *  said in its chat (New job, then a question on its page) is titled by the job, not by the question. */
export function sessionTitle(messages: readonly TranscriptLike[], runs: readonly SessionView[]): string {
  const first = messages.find((m) => m.kind === 'user' && typeof m.text === 'string' && m.text.trim() !== '');
  const job = runs.find((v) => !isAskPathRun(v.session));
  // crew's `created_at` is whole seconds: a job counts as launched first only a full second before the message.
  if (job !== undefined && first !== undefined && typeof first.at === 'number' && launchedAt(job) > 0 && launchedAt(job) + 1000 <= first.at) {
    return jobTitle(job.session);
  }
  if (first !== undefined) return plainRunTitle(String(first.text));
  const v = runs[0];
  return v === undefined ? 'A session' : jobTitle(v.session);
}

export type Conversation = 'live' | 'closed' | 'none';

/** A chat is live while the daemon still holds it (a scope, or a transcript); else it was closed. */
export function conversationOf(
  ref: SessionRef,
  detail: { scope?: unknown; messages?: readonly unknown[] } | null,
): Conversation {
  if (ref.kind === 'run') return 'none';
  if (detail === null) return 'closed';
  const held = detail.scope !== null && detail.scope !== undefined;
  return held || (detail.messages?.length ?? 0) > 0 ? 'live' : 'closed';
}

export const CLOSED_LINE = 'The conversation before this was closed. The work is below.';

// ── studio#545: a run the daemon restart orphaned ───────────────────────────────────────────

/** The row's one line: the engine's `runOrphaned` report — the daemon died mid-step and restored no
 *  worker for the run, which stays `executing` (crew#830). */
export const ORPHANED_LINE = 'The daemon restarted while this step was running; nothing is working on it.';

/** The frame fields the orphan verdict reads (a `CoreEvent`, live or from the durable trail). */
export interface OrphanFrame { type: string; ord?: number; ts?: number }

/**
 * studio#545 / crew#830: at boot the engine writes `runOrphaned{session, ord}` to the trail of every
 * `executing` run it restored no worker for — a REPORT, not a terminal: the run stays `executing` and
 * resumable. A resume (the daemon's own at boot, or `POST /runs/:id/resume`) dispatches the unit
 * again, so a trail whose newest orphan-or-dispatch frame is the orphan is a run nobody is running.
 * `null` for a run not `executing`, a trail not yet read (`undefined` — no verdict without the
 * evidence), or one that moved on.
 */
export function orphanedOf(status: string, frames: readonly OrphanFrame[] | undefined): { ord: number | null; at: number | null } | null {
  if (status !== 'executing' || frames === undefined) return null;
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i]!;
    if (f.type === 'unitDispatched') return null;
    if (f.type === 'runOrphaned') return { ord: typeof f.ord === 'number' ? f.ord : null, at: typeof f.ts === 'number' ? f.ts : null };
  }
  return null;
}

const LIVE_RUN_ENDS = new Set(['completed', 'failed', 'cancelled']);

/**
 * studio#606 (4): what the session composer's Send does while the session holds a live run. Free
 * text is handed to Ask, which starts its OWN run — the daemon has no free-text steer for a running
 * run — so a "Stop this run …" typed here used to start a second run and steer nothing. The
 * composer says so before Send, and names what does change this run. `null` when nothing is live,
 * and on a live chat's own session (the text replies into that chat).
 */
export const SEPARATE_ASK_NOTE =
  // (review of the dock) One line naming what Send does; the ways to change the run are where they are used.
  'Send asks a separate question; it does not steer this one.';

/** The working step's ⋯ (the thread's "Working on …" line) opens with this choice — what the note above names
 *  (rig 0.15.8: the note named a ⋯ that row did not have). It opens the step's sheet with its message box. */
export const MESSAGE_STEP_LABEL = 'Message this step';

/** studio#1442: the button beside the note that opens the job's working step to message it (`openSheet` compose). */
export const MESSAGE_JOB_LABEL = 'Message the job';

/** studio#1442: while a job here is live the note is said in a live chat too (the box's words start an ask beside the
 *  job, never reach it); the page puts a way to message the job's working step beside it when it has one. */
export function composerScopeNote(runs: readonly SessionView[], repliesIntoChat: boolean): string | null {
  const live = runs.filter((v) => !LIVE_RUN_ENDS.has(v.session.status));
  if (live.some((v) => !isAskPathRun(v.session))) return SEPARATE_ASK_NOTE;
  if (repliesIntoChat) return null;
  return live.length > 0 ? SEPARATE_ASK_NOTE : null;
}
