import type { SessionView } from '../api/types.js';
import type { CancelStory } from '../store/provenance.js';

/**
 * studio#588 (crew#854): crew's own word that a run waits at an ask path's TURN gate —
 * `AgentSession.ask_turn: true` (wicked-crew#863; typed in wicked-crew-api-types 0.96.0, read here
 * through a narrow cast while the pin is older). The engine parks an answered ask `awaiting_human`
 * at its terminal HumanConfirm; the next chat message is the answer, so no counter treats it as a
 * gate needing you — whatever the gate store holds after a reload. ABSENT on every real gate (a
 * creator or research step, Continue in Build): fail closed, the gate counts.
 */
export function isAskTurnRun(session: SessionView['session']): boolean {
  return (session as unknown as { ask_turn?: unknown }).ask_turn === true;
}

/** An ask turn's run (`ask_path: true`): a question asked in a chat, answered by its seats. Absent on a job. */
export function isAskPathRun(session: SessionView['session']): boolean {
  return (session as unknown as { ask_path?: unknown }).ask_path === true;
}

/** On restart Crew closes the turn it was holding for a follow-up. Only the
 *  audited cleanup of a fully answered chat qualifies. A human stop, an
 *  incomplete step, an unanswered decision or a job keeps its own status. */
export function answeredBeforeRestart(view: SessionView, story: CancelStory | undefined): boolean {
  return view.session.status === 'cancelled' && isAskPathRun(view.session)
    && story?.stop?.reason === 'ask_turn_orphaned' && !story.stop.byPerson
    && story.rejected === null && story.rejectNote === null && !story.engineTimedOut
    && view.units.length > 0 && view.units.every((unit) => unit.status === 'done');
}

/** The same audited restart cleanup, but of a turn that had NOT been answered (a unit not done, or none): Crew's boot close
 *  ended it (`ask_turn_orphaned`, not by a person) while it waited or was being worked on. It was not the person's Stop and
 *  not a failure, so it is said as what it was. A person's stop, a rejection, an engine timeout or a job keep "Cancelled".
 *  A cancelled ask turn with NO audit story is not matched either: nothing on record says who ended it. */
export function closedByRestartBeforeAnswer(view: SessionView, story: CancelStory | undefined): boolean {
  return view.session.status === 'cancelled' && isAskPathRun(view.session)
    && story?.stop?.reason === 'ask_turn_orphaned' && !story.stop.byPerson
    && story.rejected === null && story.rejectNote === null && !story.engineTimedOut
    && (view.units.length === 0 || view.units.some((unit) => unit.status !== 'done'));
}

export const RESTART_CLOSED_WORDS = 'Ended by the restart before it answered';
