import type { GateActionState } from './gateActions.js';

/**
 * "Needs a decision" is the run's server-side hold: the engine reports awaiting_human until it has taken the answer. Between
 * the person's choice and that moment (the 10 s undo window, the POST, the engine resuming) the hold is still on the wire but
 * nothing is waiting on the person any more, so a label that reads the wire alone keeps saying "Needs a decision" beside
 * "You chose ...". The client already records the answer's state per run (`useGateActionStore`: queued, in flight, landed);
 * this says whether a decision is in that state. Words only: nothing is sent, held or released by it.
 */
export const ANSWER_TAKEN_WORDS = 'Waiting for the run to take your answer';

/** True while an answer is queued (undo window), being sent, or sent and not yet reflected in the run. */
export function answerPending(action: Pick<GateActionState, 'queued' | 'busy' | 'answered'> | undefined): boolean {
  return action !== undefined && (action.queued || action.busy || action.answered !== null);
}

/** The compact card's progress word for a run that waits on a person: the hold, unless the person has already answered. */
export function decisionWord(status: string | undefined, action: Pick<GateActionState, 'queued' | 'busy' | 'answered'> | undefined): string | null {
  if (status !== 'awaiting_human') return null;
  return answerPending(action) ? ANSWER_TAKEN_WORDS : 'Needs a decision';
}
