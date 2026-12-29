import type { SessionView } from '../api/types.js';
import { isAskTurnRun } from './askTurn.js';

/**
 * The one reading of a job's state in Studio (item 73). Crew derives it and sends it as `session.job_state`
 * (`core/job-state.ts`); this only reads it. Where a caller holds a bare status, where an older Crew sends no reading, or
 * where a live event has moved `status` on since it was sent, Studio's own rule answers, as it always did.
 * Never write the list of ended statuses out again: ask {@link isOver}.
 */
const ENDED: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);
const ACTIVE: ReadonlySet<string> = new Set(['planning', 'distributing', 'executing']);

type Session = { status: string };

interface SentState { status: string; over: boolean; waits_for: string | null; answers: readonly string[] }

/** Crew's reading, while it is still about this status. */
function sent(session: Session): SentState | null {
  const s = (session as unknown as { job_state?: SentState | null }).job_state;
  return typeof s === 'object' && s !== null && s.status === session.status ? s : null;
}

/** Is the job over? An unknown or missing status is not. */
export function isOver(job: Session | string | null | undefined): boolean {
  if (job === null || job === undefined) return false;
  if (typeof job === 'string') return ENDED.has(job);
  const over = sent(job)?.over;
  return typeof over === 'boolean' ? over : ENDED.has(job.status);
}

/** Is it being planned, handed out or worked on? */
export function isActive(status: string | null | undefined): boolean {
  return typeof status === 'string' && ACTIVE.has(status);
}

/** Does it wait for a person's decision? An answered question (`ask_turn`) does not: nothing is asked. */
export function waitsOnYou(session: SessionView['session']): boolean {
  const s = sent(session);
  if (s !== null && s.waits_for !== undefined) return s.waits_for === 'decision';
  return session.status === 'awaiting_human' && !isAskTurnRun(session);
}

/** Can it be started again? Only a failed or a stopped job. */
export function canRetry(session: Session): boolean {
  const answers = sent(session)?.answers;
  return Array.isArray(answers) ? answers.includes('retry') : session.status === 'failed' || session.status === 'cancelled';
}
