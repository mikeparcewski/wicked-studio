import type { ChatSystemStatus } from '../api/types.js';

/** A failed reply has a separate status supplied by Crew. Preserve the model's original text. */
export type SystemStatus = ChatSystemStatus;

/** A system status crew writes, by code; anything else is not one. */
export function systemStatusOf(value: unknown): SystemStatus | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as { code?: unknown; reason?: unknown };
  return v.code === 'empty_reply' && typeof v.reason === 'string' && v.reason.trim() !== '' ? { code: 'empty_reply', reason: v.reason } : null;
}

/** The status of a `seat` transcript record that failed (`ok: false`), else `null`. */
export function seatSystemStatus(record: { ok?: boolean; system_status?: unknown }): SystemStatus | null {
  return record.ok === false ? systemStatusOf(record.system_status) : null;
}

/**
 * A parked ask turn whose latest recorded answer failed with crew's system status: the turn is NOT answered. `null` for
 * every other run (a real answer, a gate, a job), so they read as before.
 */
export function askTurnSystemStatus(s: {
  status?: unknown;
  ask_turn?: unknown;
  ask_turn_system_status?: unknown;
}): SystemStatus | null {
  return s.status === 'awaiting_human' && s.ask_turn === true ? systemStatusOf(s.ask_turn_system_status) : null;
}

/** The words of the job's status for such a turn: crew's reason, said as the job's state. */
export function notAnsweredSentence(status: SystemStatus): string {
  return `Not answered: ${status.reason}`;
}
