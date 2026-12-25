import type { AskTurn } from '../store/askThread.js';

/**
 * A parked ask turn ("Answered") whose NEXT reply is already being written. The run view still says awaiting_human (the
 * engine plans the next answer unit a moment after the person's message), so a label derived from the run alone keeps
 * saying "Answered, N of N done" while the chat shows "is answering". The chat's own turn record knows: its last turn is
 * a reply still streaming, or the person's message with no reply yet (bounded by `graceMs`, so a message that never got
 * a reply cannot read as "writing" forever). Pure; reads nothing but what it is given.
 */
export const REPLY_GRACE_MS = 120_000;
export const REPLY_IN_FLIGHT_WORDS = 'Writing the next answer';

export function replyInFlight(turns: readonly AskTurn[] | undefined, now: number, graceMs: number = REPLY_GRACE_MS): boolean {
  const last = turns?.[turns.length - 1];
  if (last === undefined) return false;
  if (last.pending) return true;
  return last.who === 'you' && now - last.at < graceMs;
}

/** The ask turn's status line or word with its leading "Answered" said as the reply being written; anything else is untouched. */
export function whileReplying(text: string, replying: boolean): string {
  return replying ? text.replace(/^Answered\b/, REPLY_IN_FLIGHT_WORDS) : text;
}
