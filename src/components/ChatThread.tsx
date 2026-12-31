import { conversationTopic } from '../board/workflowDraft.js';
import { containsFigure } from '../board/answerContext.js';
import { missingEvidence } from '../board/runConversation.js';
import { OperatorMessage } from './OperatorMessage.js';
import { seatSystemStatus, type SystemStatus } from '../board/systemStatus.js';
import { SystemStatusLine } from './SystemStatusLine.js';
import { useState } from 'react';
import type { ChatTranscriptRecord, ChatUsage } from '../api/types.js';
import type { ChatCitations, ChatCitationsRecord } from '../api/chat-wire.js';
import { CitationStrip, citationMarks } from './citations.js';
import { Markdown } from './Markdown.js';
import { ArtifactCard } from './ArtifactCard.js';
import { Paperclip } from 'lucide-react';
import { CopyButton } from './CopyButton.js';
import { replyPreview } from '../board/runConversation.js';
import { splitAskContext } from '../board/askPack.js';
import {
  cleanChatReply,
  TONE_COLOR,
  TONE_GLYPH,
  type ChatFeedItem,
  type NarrationTone,
} from './narrator.js';

/**
 * The chat transcript renderer (DES-RUN-NARRATOR §11), extracted from
 * the retired chat page so the surface component holds the machinery and this module holds
 * the pixels. Two views over ONE message log:
 *
 * - `narrated` (§11.1, the default): the user's messages and the crew's direct
 *   conversational replies stay first-class chat turns; a seat's still-
 *   streaming worker output, over-long output dumps, failed replies and seat
 *   lifecycle moments collapse into short narration lines — seat identity as a
 *   chip on the line, the raw bytes behind an expander (the same idiom the run
 *   feed ships). The classification lives in narrator.ts (`buildChatFeed`);
 *   this module only renders its items.
 * - `full` (§11.6): the old transcript, verbatim — every bubble, in the list or
 *   columns arrangement (DES-FEEDBACK-002 §6, slice K, unchanged).
 */

// ── Message log types (moved from the retired chat page — same shapes, same contracts) ──

export interface UserMsg {
  kind: 'user';
  text: string;
  /** The send ordinal this message opened (1-based) — §7.9-3 turn identity. */
  turn?: number;
}
export interface SeatMsg {
  kind: 'seat';
  cliKey: string;
  text: string;
  pending: boolean;
  ok: boolean;
  /** The send ordinal this reply answers — chunk routing keys on seat+turn. */
  turn?: number;
  /**
   * The turn's token/cost burn (DES-L5 — `chatReply.usage`, api-types 0.38.0):
   * `null` when the seat's bridge emits no usage (pi, agy); absent while the
   * reply is still streaming or on a daemon predating the field. Rendered as
   * the bubble's footer — never a run-keyed `cliUsage` claim.
   */
  usage?: ChatUsage | null;
  /**
   * What the daemon made of this reply's citations (crew#561 — the `chatCitations` frame). Absent
   * while the reply streams, for a reply that cited nothing, for a chat with no read roots to
   * verify against, and on a daemon predating the frame — all of which read as "not stated", never
   * as "verified".
   */
  citations?: ChatCitations;
  /** When the answer was saved. Absent while it streams. */
  at?: number;
  /** crew's system status of a failed answer (the empty reply), shown as a status, never as this seat's words. */
  systemStatus?: SystemStatus;
}
/** A surface-recorded moment (§11.1: seat joined / could not join) — already
 *  narration; it never renders as a bubble in either view. */
export interface SysMsg {
  kind: 'sys';
  text: string;
  tone: NarrationTone;
  seat: string | null;
}
export type Msg = UserMsg | SeatMsg | SysMsg;

/**
 * Finalize-time retention (E4: "claude's complete plan was lost to the
 * collapse"). The chat wire keeps NO history — what the client streamed is the
 * ONLY copy — so a terminal `chatReply` that arrives SHORTER than the
 * accumulated deltas (an upstream output cap trimming older text, a failure
 * reframed as its reason line) must never clobber them. The LONGER text
 * stands; at equal length the terminal reply is authoritative — which also
 * keeps the §7.9-3 healing intact: a block mounted mid-stream holds partial
 * deltas, and the (longer) terminal reply still replaces them whole.
 */
export function retainOnFinalize(streamed: string, terminal: string): string {
  return terminal.length >= streamed.length ? terminal : streamed;
}

/** `12300` → `12.3k`, `800` → `800` — the footer's compact token count. */
function compactTokens(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k >= 100 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}k`;
}

/**
 * The seat bubble's usage footer (DES-L5 §4): `12.3k in · 800 out · $0.04`.
 * The cost is omitted — not shown as `$0.00` — when the engine knows no price
 * (`costUsd: null`); cache tokens ride the title, not the line.
 */
export function usageLabel(u: ChatUsage): string {
  const parts = [`${compactTokens(u.inputTokens)} in`, `${compactTokens(u.outputTokens)} out`];
  if (u.costUsd !== null) parts.push(`$${u.costUsd.toFixed(2)}`);
  return parts.join(' · ');
}

/** What a chat's finished replies cost (studio#277): the priced sum, and what it leaves out. */
export interface ChatCost {
  /** Finished seat replies counted. */
  replies: number;
  /** Sum of the replies' `costUsd` where the engine knew a price. */
  usd: number;
  /** Replies that carried a price. */
  priced: number;
  /** Answers with no usage at all (`usage: null`, `ok`) — the seat reported nothing. */
  unmetered: number;
}

export function chatCost(messages: readonly Msg[]): ChatCost {
  const out: ChatCost = { replies: 0, usd: 0, priced: 0, unmetered: 0 };
  for (const m of messages) {
    if (m.kind !== 'seat' || m.pending || m.usage === undefined) continue;
    // A failed turn counts only when it reported usage — it spent that; with none it is a failure,
    // not an unmetered answer.
    if (m.usage === null && !m.ok) continue;
    out.replies += 1;
    if (m.usage === null) out.unmetered += 1;
    else if (m.usage.costUsd !== null) {
      out.usd += m.usage.costUsd;
      out.priced += 1;
    }
  }
  return out;
}

/** The chat header's total: `$0.12 so far · 2 unmetered`, or `unmetered` when nothing was priced. */
export function chatCostLabel(c: ChatCost): string {
  const parts: string[] = [];
  if (c.priced > 0) parts.push(`$${c.usd.toFixed(2)} so far`);
  const unpriced = c.replies - c.priced - c.unmetered;
  if (unpriced > 0) parts.push(`${unpriced} unpriced`);
  if (c.unmetered > 0) parts.push(c.priced === 0 && unpriced === 0 ? 'unmetered' : `${c.unmetered} unmetered`);
  return parts.join(' · ');
}

/**
 * A rejoin's replay (DES-L5 §5-i): the daemon's persisted transcript
 * (`GET /chats/:id` → `messages`, api-types 0.38.0, append order) becomes the
 * message log this surface would have built had it watched the wire — every
 * record a finished bubble (`pending: false`), the send ordinal assigned by
 * FIRST-SEEN `turnId` so a later send continues the count (§7.9-3 turn
 * identity survives a reload). Pure: no request, no dedup beyond the ordinal.
 */
export function replayTranscript(
  records: readonly (ChatTranscriptRecord | ChatCitationsRecord)[],
): { messages: Msg[]; turns: number; turnIds: Map<string, number> } {
  const ordinal = new Map<string, number>();
  const messages: Msg[] = [];
  for (const r of records) {
    let turn = ordinal.get(r.turnId);
    if (turn === undefined) {
      turn = ordinal.size + 1;
      ordinal.set(r.turnId, turn);
    }
    if (r.kind === 'user') {
      messages.push({ kind: 'user', text: r.text, turn });
    } else if (r.kind === 'citations') {
      // crew#561 (api-types 0.68.0): the verdicts of an earlier reply, appended after it — the
      // transcript is append-only and verification finishes after the reply is stored. FOLD it onto
      // that reply (same turn + seat), which is what keeps a fabricated SHA marked across a reload.
      // A record with no reply to fold onto (a torn transcript) is dropped, never rendered alone.
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m === undefined || m.kind !== 'seat' || m.cliKey !== r.cliKey || m.turn !== turn) continue;
        messages[i] = {
          ...m,
          citations: {
            verified: r.verified,
            unverifiable: r.unverifiable,
            corrected: r.corrected,
            unchecked: r.unchecked,
            items: r.items,
          },
        };
        break;
      }
    } else if (r.kind === 'seat') {
      const systemStatus = seatSystemStatus(r as { ok?: boolean; system_status?: unknown });
      messages.push({ kind: 'seat', cliKey: r.cliKey, text: r.text, pending: false, ok: r.ok, turn, usage: r.usage, ...(Number.isFinite(r.at) ? { at: r.at } : {}), ...(systemStatus !== null ? { systemStatus } : {}) });
    }
    // `decisions` and `system` records (api-types 0.84.0 / 0.85.0) are folded by their own readers.
  }
  // The daemon's `turnId` → the local ordinal, so a frame stamped with a turn this surface only
  // ever saw in the transcript (a reload, a second tab) still finds its reply (crew#561).
  return { messages, turns: ordinal.size, turnIds: ordinal };
}

/**
 * Seat identity under the token contract (DES-VISION-001 §2.11): every chip and
 * avatar wears the SAME surface/ink pair, and identity rides the monogram +
 * name, not a per-CLI hue. Color is reserved for signal (§1.5 rule 2).
 */
export const SEAT_CHIP = { bg: 'var(--surface-raised)', fg: 'var(--ink-body)' } as const;

// ── Chat layout: list vs columns (DES-FEEDBACK-002 §6, slice K) ──────────────
//
// A round = a user message plus every seat message before the next user message
// (§6.1: the flat `messages` array already groups naturally — a send appends one
// UserMsg then N pending SeatMsgs that fill in place). Columns mode re-renders
// each round as a grid; the grouping below is PURE derivation over transcript
// state — it can never fire a request (§6.3: the toggle reads and re-arranges
// `messages` only).

export type ChatLayout = 'list' | 'columns';
/** §11.6: which rendering of the log — the narrated feed or the full transcript. */
export type ChatView = 'narrated' | 'full';

export interface ChatRound {
  user: UserMsg | null;
  seats: SeatMsg[];
}

/** §6.1's grouping rule: a new round starts at each user message; replies to
 *  DIFFERENT prompts (non-siblings) land in different rounds and stay linear —
 *  only same-round (same-prompt) replies ever sit side by side. Sys narration
 *  is a §11 feed concern, not a bubble — rounds skip it. */
export function groupRounds(messages: Msg[]): ChatRound[] {
  const rounds: ChatRound[] = [];
  for (const m of messages) {
    if (m.kind === 'sys') continue;
    if (m.kind === 'user') {
      rounds.push({ user: m, seats: [] });
    } else {
      let last = rounds[rounds.length - 1];
      if (last === undefined) {
        // Defensive: a seat message with no user message before it (cannot
        // happen via `send`, but the grouping must not throw on it).
        last = { user: null, seats: [] };
        rounds.push(last);
      }
      last.seats.push(m);
    }
  }
  return rounds;
}

/** §6.2: column order is stable across rounds — first-seen seat order — so the
 *  same agent is always in the same column. */
export function seatColumnOrder(messages: Msg[]): string[] {
  const order: string[] = [];
  for (const m of messages) {
    if (m.kind === 'seat' && !order.includes(m.cliKey)) order.push(m.cliKey);
  }
  return order;
}

/** §6.2: the choice persists per-session — a reading posture, not configuration,
 *  so it is deliberately NOT a crew setting (a settings write would violate the
 *  surface's request frugality). sessionStorage, wrapped: private-mode browsers
 *  degrade to per-mount state, never to a broken surface. */
const CHAT_LAYOUT_KEY = 'wicked.chat.layout';
const CHAT_VIEW_KEY = 'wicked.chat.view';
export function readStoredLayout(): ChatLayout {
  try {
    return sessionStorage.getItem(CHAT_LAYOUT_KEY) === 'columns' ? 'columns' : 'list';
  } catch {
    return 'list';
  }
}
export function writeStoredLayout(layout: ChatLayout): void {
  try {
    sessionStorage.setItem(CHAT_LAYOUT_KEY, layout);
  } catch {
    /* non-fatal — see readStoredLayout */
  }
}
/**
 * §11.6: narrated is the default; a stored view wins, and — for continuity with
 * transcripts arranged before the narrated view existed — a stored LAYOUT
 * preference with no stored view reads as "the full transcript, as arranged".
 */
export function readStoredView(): ChatView {
  try {
    const v = sessionStorage.getItem(CHAT_VIEW_KEY);
    if (v === 'narrated' || v === 'full') return v;
    return sessionStorage.getItem(CHAT_LAYOUT_KEY) !== null ? 'full' : 'narrated';
  } catch {
    return 'narrated';
  }
}
export function writeStoredView(view: ChatView): void {
  try {
    sessionStorage.setItem(CHAT_VIEW_KEY, view);
  } catch {
    /* non-fatal */
  }
}

// ── Bubbles (§5.3 token usage — moved verbatim from the retired chat page) ───────────────

/** §5.3 token usage: user messages are transparent — the hairline keeps the
 *  bubble shape without claiming a surface of its own. */
const messageClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

interface UserMessageDetails {
  /** Recorded by the host when a thread can also contain other contributors. */
  author?: string;
  guide?: NonNullable<Extract<ChatTranscriptRecord, { kind: 'user' }>['answer']>['guide'];
  at?: number | undefined;
  attachments?: readonly { id: string; name: string }[] | undefined;
}

function userBubble(m: UserMsg, key: React.Key, details?: UserMessageDetails): React.ReactElement {
  return (
    <div
      key={key}
      data-testid="user-bubble"
      data-turn={m.turn}
      className={details === undefined ? 'self-end max-w-[70%] rounded-xl px-4 py-2 text-sm' : 'wk-chatws-you'}
      style={details === undefined ? { background: 'transparent', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' } : undefined}
    >
      {details === undefined ? <OperatorMessage text={m.text} /> : <>
        <div className="wk-chatws-you-head">
          <span>{details.author ?? 'You'}</span>
          {details.guide && <span className="wk-guide-version" data-testid="chat-guide-used"
            title={details.guide.name + ' · SHA-256 ' + details.guide.sha256}>
            {details.guide.label} · Guide {details.guide.generation}
          </span>}
          {details.at !== undefined && <time dateTime={new Date(details.at).toISOString()}>{messageClock.format(details.at)}</time>}
          <CopyButton command={splitAskContext(m.text).typed} label={details.author && details.author !== 'You' ? 'Copy message' : 'Copy your message'} />
        </div>
        <div className="wk-chatws-you-text"><OperatorMessage text={details.guide ? conversationTopic(m.text) : m.text} compact /></div>
        {details.attachments !== undefined && details.attachments.length > 0 && (
          <ul className="wk-chatws-files" aria-label="Files sent with this message">
            {details.attachments.map((file) => <li key={file.id}><Paperclip size={12} aria-hidden /> <span>{file.name}</span></li>)}
          </ul>
        )}
      </>}
    </div>
  );
}

// Keep a bounded list or comparison visible when the introduction alone would hide the decision.
export function replyForBrief(message: SeatMsg): string | null {
  if (!message.ok || message.pending) return null;
  const text = cleanChatReply(message.text).trim();
  if (!text || text.length > 3200 || text.includes('```') || /[\u202a-\u202e\u2066-\u2069]/u.test(text)) return null;
  const lines = text.split('\n');
  return lines.length <= 40 && lines.filter(line => /^\s*(?:\d+[.)]\s|[-*•]\s|\|.+\|)/u.test(line)).length >= 2
    ? text : null;
}

function CompactReply({ message }: { message: SeatMsg }): React.ReactElement {
  const [expanded, setExpanded] = useState(false);
  const text = cleanChatReply(message.text);
  const long = text.length > 800 || text.split('\n').filter((line) => line.trim() !== '').length > 10;
  if (message.pending || !long || replyForBrief(message) !== null) return <Markdown marks={citationMarks(message.citations)}>{text}</Markdown>;
  const preview = replyPreview(text);
  if (preview === text.trim()) return <Markdown marks={citationMarks(message.citations)}>{text}</Markdown>;
  return <>
    {expanded ? <Markdown marks={citationMarks(message.citations)}>{text}</Markdown> : <Markdown>{preview}</Markdown>}
    <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm wk-chat-reply-more" aria-expanded={expanded}
      onClick={() => setExpanded((value) => !value)}>{expanded ? 'Show less' : 'Show full reply'}</button>
  </>;
}

function bubbleBody(m: SeatMsg, compactReplies = false, name?: string): React.ReactElement {
  if (m.systemStatus !== undefined && !m.pending) return <SystemStatusLine status={m.systemStatus} who={name ?? m.cliKey} />;
  const figures = compactReplies && !m.pending && m.ok && containsFigure(m.text);
  const qualified = figures && missingEvidence(m.text);
  return (
    <div
      // §5.3 token usage: agent bubbles sit on --surface-card; the
      // border speaks status while a reply is pending or failed.
      // §7.9-3: the bubble WEARS its seat+turn identity, so chunk routing
      // is assertable in the DOM (data-turn matches the causing send).
      data-testid="seat-bubble"
      data-agent={m.cliKey}
      data-turn={m.turn}
      data-pending={m.pending}
      className="rounded-xl px-4 py-2 text-sm min-w-[60px]"
      style={{
        background: 'var(--surface-card)',
        border: `1px solid ${m.pending ? 'var(--status-run-dim)' : m.ok ? 'var(--surface-raised)' : 'var(--status-fail-dim)'}`,
      }}
    >
      {name !== undefined && (
        <div className="wk-chatws-you-head" data-testid="seat-name">
          <span>{name}</span>
          {m.at !== undefined && <time dateTime={new Date(m.at).toISOString()}>{messageClock.format(m.at)}</time>}
        </div>
      )}
      {figures &&
        <details className="wk-answer-evidence" data-studio-part="AnswerConfidence" data-confidence={qualified ? 'limited' : 'one'}>
          <summary>Confidence · {qualified ? 'Limited evidence' : 'Single answer'}</summary>
          <div>{qualified
            ? 'This reply identifies a gap in its supporting information. Check that input before relying on these figures.'
            : 'These figures come from this helper’s reply. No separate review of this reply is recorded.'}</div>
        </details>}
      {m.pending && m.text === '' ? (
        <span className="opacity-50 font-mono text-xs animate-pulse">thinking…</span>
      ) : (
        // crew#561: the seat's text, unedited — with the daemon's verdicts marked ON the citations
        // it backticked (`marks`), so a fabricated SHA cannot be read as a confirmed one.
        compactReplies ? <CompactReply message={m} /> : <Markdown marks={citationMarks(m.citations)}>{cleanChatReply(m.text)}</Markdown>
      )}
      {!m.pending && m.citations !== undefined && <CitationStrip citations={m.citations} />}
      {!m.pending && m.ok && m.usage === null && (
        // studio#277: an answer whose seat reports no usage (pi, agy — or a daemon predating the
        // field) says so. A blank footer would read as "free"; "unmetered" is what is known. A
        // failed turn already says it failed and claims nothing about cost.
        <div
          data-testid="seat-usage"
          data-metered="false"
          className="mt-1.5 font-mono text-xs"
          style={{ color: 'var(--ink-dim)' }}
          title="This seat reported no token usage for the turn, so its cost is not known"
        >
          unmetered
        </div>
      )}
      {!m.pending && m.usage !== undefined && m.usage !== null && (
        // DES-L5 §4: what the turn cost, on the bubble that cost it — mono, dim,
        // below the reply. Only a FINISHED reply carries usage; a pending bubble
        // never shows a number it does not have yet.
        <div
          data-testid="seat-usage"
          data-metered="true"
          className="mt-1.5 font-mono text-xs"
          style={{ color: 'var(--ink-dim)' }}
          title={`cache read ${m.usage.cacheReadTokens} · cache creation ${m.usage.cacheCreationTokens}`}
        >
          {usageLabel(m.usage)}
        </div>
      )}
    </div>
  );
}

/** The seat avatar + bubble row — a seat turn in list/narrated dress. With a `name` the two letters are decoration. */
function seatRow(m: SeatMsg, key: React.Key, compactReplies = false, name?: string): React.ReactElement {
  // crew's status of a failed answer is not the seat speaking: no avatar, no bubble.
  if (m.systemStatus !== undefined && !m.pending) return <div key={key} className="self-start max-w-[80%]">{bubbleBody(m, compactReplies, name)}</div>;
  return (
    <div key={key} className="self-start max-w-[80%] flex gap-2">
      <span
        aria-hidden={name !== undefined ? true : undefined}
        className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold mt-0.5"
        style={{ background: SEAT_CHIP.bg, color: SEAT_CHIP.fg }}
      >
        {m.cliKey.slice(0, 2).toUpperCase()}
      </span>
      {bubbleBody(m, compactReplies, name)}
    </div>
  );
}

/** §6.2 column header: the seat chip in the existing chip dress — monogram
 *  avatar + cliKey, SEAT_CHIP tokens verbatim. */
function columnHeader(cliKey: string): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      <span
        className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center text-xs font-mono font-bold"
        style={{ background: SEAT_CHIP.bg, color: SEAT_CHIP.fg }}
      >
        {cliKey.slice(0, 2).toUpperCase()}
      </span>
      <span className="truncate text-xs font-mono" style={{ color: 'var(--ink-muted)' }}>{cliKey}</span>
    </span>
  );
}

// ── The thread ────────────────────────────────────────────────────────────────

interface Props {
  messages: Msg[];
  view: ChatView;
  layout: ChatLayout;
  /** First-seen seat order (the caller's derivation — §6.2). */
  seatOrder: string[];
  /** The §11 narrated feed over `messages` (the caller's `buildChatFeed` memo —
   *  shared with its now-bar derivations, computed once). */
  items: ChatFeedItem[];
  compactReplies?: boolean;
  userDetails?: UserMessageDetails;
  /** Names the helper on each answer of the list, by the key saved with it. Left out where the host names it beside the
   *  answer (an opinion, an app's change). Columns have their own header. */
  answerName?: (cliKey: string) => string;
}

/**
 * Renders as a fragment INSIDE the caller's one scrolling region — the retired chat page
 * keeps the container (and its boundary notes) so the dock stays a structural
 * sibling of the scroll region.
 */
export function ChatThread({ messages, view, layout, seatOrder, items, compactReplies = false, userDetails, answerName }: Props): React.ReactElement {
  // §11.1 expanders: which narration lines have their raw output open. Keyed by
  // message index — stable, because the log is append-only. Collapsed default:
  // the narration is the headline; the bytes are one click below it. The raw
  // body stays MOUNTED (hidden) so streaming keeps flowing into it.
  const [openRaw, setOpenRaw] = useState<Record<number, boolean>>({});

  const narrationLine = (item: Extract<ChatFeedItem, { kind: 'narration' }>): React.ReactElement => {
    const expandable = item.index !== null;
    const msg = expandable ? messages[item.index as number] : undefined;
    const open = expandable ? openRaw[item.index as number] === true : false;
    return (
      <div key={item.key} className="flex flex-col gap-1.5">
        <div
          data-testid="chat-narration-line"
          data-tone={item.tone}
          {...(item.marker !== undefined ? { 'data-marker': item.marker } : {})}
          {...(item.seat !== null ? { 'data-agent': item.seat } : {})}
          className="flex items-center gap-2 px-1"
        >
          <span aria-hidden="true" className="shrink-0 text-xs font-mono" style={{ color: TONE_COLOR[item.tone] }}>
            {TONE_GLYPH[item.tone]}
          </span>
          {item.seat !== null && (
            <span
              data-testid="chat-narration-seat"
              className="shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-xs font-mono"
              style={{ background: SEAT_CHIP.bg, color: SEAT_CHIP.fg }}
            >
              {item.seat}
            </span>
          )}
          <span
            className="text-xs font-mono leading-relaxed min-w-0"
            style={{ color: item.tone === 'info' ? 'var(--ink-muted)' : 'var(--ink-body)' }}
          >
            {item.text}
          </span>
          {expandable && (
            <button
              type="button"
              data-testid={`chat-narration-toggle-${item.index}`}
              aria-expanded={open}
              onClick={() =>
                setOpenRaw((prev) => ({ ...prev, [item.index as number]: !(prev[item.index as number] === true) }))}
              className="shrink-0 text-xs font-medium font-mono hover:underline"
              style={{ color: 'var(--accent)', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              {open ? '▾ Hide output' : '▸ Show output'}
            </button>
          )}
        </div>
        {expandable && msg !== undefined && msg.kind === 'seat' && (
          <div
            data-testid={`chat-narration-raw-${item.index}`}
            // Inline display toggle, NOT unmounting: the live stream keeps
            // accumulating in the (hidden) bubble, and tests/readers can reach
            // the bytes without a click.
            style={open ? undefined : { display: 'none' }}
          >
            {seatRow(msg, `raw${item.index}`)}
          </div>
        )}
      </div>
    );
  };

  if (view === 'narrated') {
    return (
      <>
        {items.map((item) => {
          if (item.kind === 'artifact') {
            return <ArtifactCard key={item.key} artifact={item.artifact} />;
          }
          if (item.kind === 'narration') return narrationLine(item);
          const m = messages[item.index];
          if (m === undefined || m.kind === 'sys') return null;
          return m.kind === 'user' ? userBubble(m, item.key) : seatRow(m, item.key);
        })}
      </>
    );
  }

  // ── The full transcript (§11.6) — the old rendering, verbatim ──────────────
  const transcript = messages.filter((m): m is UserMsg | SeatMsg => m.kind !== 'sys');
  if (layout === 'columns' && seatOrder.length >= 2) {
    // §6.2 columns mode: each round renders its user bubble (unchanged) then a
    // grid of the round's replies — one column per seat, order stable across
    // rounds (first-seen), an empty dimmed cell where a seat did not answer
    // this round (absence is information). The grid scrolls horizontally
    // INSIDE its round container past 3 columns — the page never scrolls
    // horizontally. No motion is added here, so the arrangement is
    // reduced-motion safe by construction.
    return (
      <>
        {groupRounds(transcript).map((round, ri) => (
          <div key={ri} data-testid="chat-round" className="flex flex-col gap-3">
            {round.user !== null && userBubble(round.user, 'u')}
            <div
              data-testid="chat-round-grid"
              data-columns={seatOrder.length}
              style={{
                display: 'grid',
                gap: '8px',
                gridTemplateColumns: `repeat(${seatOrder.length}, minmax(260px, 1fr))`,
                overflowX: 'auto',
              }}
            >
              {seatOrder.map((cliKey) => {
                const reply = round.seats.find((s) => s.cliKey === cliKey);
                return reply === undefined ? (
                  <div
                    key={cliKey}
                    data-testid="chat-cell-empty"
                    data-agent={cliKey}
                    className="flex flex-col gap-1.5 min-w-0"
                  >
                    {columnHeader(cliKey)}
                    <div
                      className="rounded-xl px-4 py-2 text-sm font-mono"
                      style={{ border: '1px dashed var(--surface-raised)', color: 'var(--ink-dim)' }}
                    >
                      —
                    </div>
                  </div>
                ) : (
                  <div
                    key={cliKey}
                    data-testid="chat-cell"
                    data-agent={cliKey}
                    className="flex flex-col gap-1.5 min-w-0"
                  >
                    {columnHeader(cliKey)}
                    {bubbleBody(reply)}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </>
    );
  }
  return (
    <>
      {transcript.map((m, i) => (m.kind === 'user' ? userBubble(m, i, userDetails) : seatRow(m, i, compactReplies, answerName?.(m.cliKey))))}
    </>
  );
}
