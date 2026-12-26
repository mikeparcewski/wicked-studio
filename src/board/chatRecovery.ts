/**
 * A chat whose PATH failed (crew's 409 on `POST /chats/:id/messages`), said in plain words.
 *
 * What the daemon means by that 409 (routes.ts, the send route):
 *  - `code: 'turn_in_flight'` with a run `status` that is still working (`executing`, `running`, ...) or with a
 *    `turn` body: the previous turn is still being answered. Wait; the same chat takes the message later.
 *  - `code: 'turn_in_flight'` with a TERMINAL run `status` (`failed`, `cancelled`, `completed`) or a path that is
 *    gone: the chat's path run is over and will never take another turn. The route answers this BEFORE it proposes
 *    the step or confirms the gate, so nothing reached the engine ("nothing was sent" holds for exactly these
 *    answers). Sending the same words to the same chat again can only be refused again.
 *  - Any other 409 (`chat_scope_changed`, "closed while the message was in flight", ...) is a different refusal
 *    and keeps its own words; it is never called a failed path here.
 *
 * Nothing in this file sends anything. The recovery is a person's new turn (a new chat with the draft carried
 * over, unsent, or an edit in place followed by their own press of Send).
 *
 * "Nothing was sent" is true of THE REQUEST THAT WAS REFUSED. It is not proof about an EARLIER press whose answer
 * never came back (a dropped connection after the daemon took the message). When one is on record the words say
 * so (see `TurnGuard.earlierUnknown`), and a hand-over to a new chat is not presented as safe.
 */
import { ApiError } from '../api/errors.js';
import { turnStillOpen } from './turnInFlight.js';

export type PathEnd = 'failed' | 'cancelled' | 'completed' | 'gone';

export type SendRefusal =
  | { kind: 'path_failed'; ended: PathEnd }
  | { kind: 'busy' }
  /** `turn_in_flight` for a run state this file has no words for: said generally, never with the daemon's ids. */
  | { kind: 'not_ready' }
  | { kind: 'other' };

const ENDED: Readonly<Record<string, PathEnd>> = { failed: 'failed', cancelled: 'cancelled', canceled: 'cancelled', completed: 'completed' };

/** Reads the refusal by its code and status field first; the sentence is only a fallback for the one race
 *  response that carries no status field, and for the code-less "path is gone" 409. */
export function classifySendRefusal(e: unknown): SendRefusal {
  if (!(e instanceof ApiError) || e.status !== 409) return { kind: 'other' };
  const body = typeof e.body === 'object' && e.body !== null ? (e.body as Record<string, unknown>) : {};
  const wire = e.wire;
  if (body['code'] === 'turn_in_flight') {
    const status = body['status'];
    if (typeof status === 'string') {
      if (turnStillOpen(status)) return { kind: 'busy' };
      const ended = ENDED[status];
      if (ended !== undefined) return { kind: 'path_failed', ended };
      return status === 'awaiting_human' ? { kind: 'other' } : { kind: 'not_ready' };
    }
    if (typeof body['turn'] === 'object' && body['turn'] !== null) return { kind: 'busy' };
    const m = /\bis (failed|cancelled|canceled|completed|gone), not waiting for your turn/i.exec(wire);
    if (m !== null) return { kind: 'path_failed', ended: m[1]!.toLowerCase() === 'gone' ? 'gone' : ENDED[m[1]!.toLowerCase()]! };
    return /still answering/i.test(wire) ? { kind: 'busy' } : { kind: 'not_ready' };
  }
  if (body['code'] === undefined && /\bits path \S+ is gone\b/i.test(wire)) return { kind: 'path_failed', ended: 'gone' };
  return { kind: 'other' };
}

const SAVED = 'Your message is kept in the box while this page stays open (a reload clears it).';

/** The headline. Plain words: no run or chat ids, no paths, no wire text. */
export function recoveryHeadline(ended: PathEnd, earlierUnknown = false): string {
  const what = ended === 'failed' || ended === 'gone' ? 'failed' : 'has ended';
  return earlierUnknown
    ? `This chat’s helper path ${what}. Your earlier message may or may not have been sent.`
    : `This chat’s helper path ${what}. Nothing was sent.`;
}

export function recoveryDetail(earlierUnknown = false): string {
  return earlierUnknown
    ? `Check the conversation above before you send it anywhere else: if it is already there, do not send it again. ${SAVED}`
    : `Your earlier messages are unchanged. ${SAVED} Nothing is sent again unless you choose to.`;
}

const NEW_CHAT_CARRY = 'The new chat starts without this chat’s repositories, helper and model: check them before you send, and attach any files again.';

export function recoveryContinueLabel(earlierUnknown = false): string {
  return earlierUnknown ? 'Copy my message to a new chat' : 'Continue in a new chat';
}
export function recoveryContinueHint(earlierUnknown = false): string {
  return earlierUnknown
    ? `Only if it is not already in this conversation: sending it in the new chat delivers it again. ${NEW_CHAT_CARRY}`
    : `Your message moves to a new chat and waits there; you press Send. ${NEW_CHAT_CARRY}`;
}

export const RECOVERY_KEEP = 'Keep editing here';
export function recoveryKeepHint(earlierUnknown = false): string {
  return earlierUnknown
    ? 'Or choose a different helper in the helper menu, but check the conversation first: your earlier message may already be there. Each press is one new message.'
    : 'Or choose a different helper in the helper menu, then press Send yourself. Each press is one new message.';
}

/** Said when an earlier press may have reached the daemon: the "busy" reply may be to THAT message. */
const MAYBE_BUSY_WITH_EARLIER =
  ' Your earlier message may have reached it and may be the one being answered: check the conversation and wait for that reply before you send anything again.';

/** A busy refusal is not a failure: the chat is fine and will take the message when the reply has landed. */
export function busyWords(earlierUnknown = false): string {
  return earlierUnknown
    ? 'The helper is still answering, so this press was not sent.' + MAYBE_BUSY_WITH_EARLIER
    : 'The helper is still answering your previous message, so this one was not sent. Wait for the reply, then press Send.';
}

export function notReadyWords(earlierUnknown = false): string {
  return earlierUnknown
    ? 'This chat is not ready for another message right now, so this press was not sent.' + MAYBE_BUSY_WITH_EARLIER
    : 'This chat is not ready for another message right now, so this one was not sent. Try again in a moment, or start a new chat.';
}

/** What an error that is neither of the above says when the press may have reached the daemon. */
export const MAYBE_SENT_SUFFIX =
  ' Your message may or may not have been sent: check the conversation before you send it again.';

/**
 * Bookkeeping for one press of Send. It is NOT an idempotency key: the id is never transmitted (crew's strict
 * message body has no field for it), and the one-POST-per-press behaviour is also held by the workspace's own
 * send lock. What the guard adds is the record `earlierUnknown()` keeps: an earlier press in this chat was
 * POSTed and ended with no answer (network loss, a 5xx), and nothing has been accepted since, so that
 * message may be in the history.
 *
 * Outcomes: `accepted` (the daemon took the message), `answered` (the daemon refused it with a definite
 * answer, or the press failed before anything was POSTed), `lost` (it was POSTed and no definite answer came).
 */
export type TurnOutcome = 'accepted' | 'answered' | 'lost';

export interface TurnGuard {
  /** A new turn id, or null while another press is still open. */
  begin(): string | null;
  /** The request is about to be made: from here an error without an answer is `lost`, not `answered`. */
  posted(id: string): void;
  wasPosted(id: string): boolean;
  /** Closes the press; true when it was still open (it had not been settled by `accepted` or `refused`). */
  settle(id: string, outcome: TurnOutcome): boolean;
  inFlight(): boolean;
  earlierUnknown(): boolean;
  /** A different conversation: earlier presses are another chat's business. */
  forgetEarlier(): void;
}

export function createTurnGuard(mint: () => string = () => crypto.randomUUID()): TurnGuard {
  let current: string | null = null;
  let posted = false;
  let unknown = false;
  return {
    begin() {
      if (current !== null) return null;
      current = mint();
      posted = false;
      return current;
    },
    posted(id) { if (current === id) posted = true; },
    wasPosted: (id) => current === id && posted,
    settle(id, outcome) {
      if (current !== id) return false;
      current = null;
      if (outcome === 'accepted') unknown = false;
      else if (outcome === 'lost') unknown = true;
      return true;
    },
    inFlight: () => current !== null,
    earlierUnknown: () => unknown,
    forgetEarlier() { unknown = false; },
  };
}
