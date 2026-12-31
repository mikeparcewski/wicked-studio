import type { OperatorPick } from '../api/types.js';

/**
 * whether a finished job owed the operator's own pick and has none on record.
 *
 * The engine stamps `team_plan.requires_operator_pick` at launch (the decide preset) and records
 * `team_plan.operator_picks` only from the operator's answer to an `ask` question. Nothing a step
 * wrote is read here: a "user answer" in a report is not a pick. A job launched before the rule
 * carries neither field and reads `false`, so its finished record shows exactly as before.
 */
export type OperatorPickRecord = OperatorPick;

/** The pick fields of a served session's plan state (absent on a run launched before the rule). */
export interface OperatorPickState {
  requires_operator_pick?: boolean;
  operator_picks?: readonly OperatorPickRecord[];
}

function stateOf(session: unknown): OperatorPickState | null {
  if (typeof session !== 'object' || session === null) return null;
  const tp = (session as { team_plan?: unknown }).team_plan;
  return typeof tp === 'object' && tp !== null ? (tp as OperatorPickState) : null;
}

/** The job owes the operator's pick and none is on record. */
export function missingOperatorPick(session: unknown): boolean {
  const tp = stateOf(session);
  if (tp === null || tp.requires_operator_pick !== true) return false;
  const picks = Array.isArray(tp.operator_picks) ? tp.operator_picks : [];
  return !picks.some((p) => typeof p?.elicitation_id === 'string' && p.elicitation_id !== '' && typeof p.answer === 'string');
}

/** The lead a finished job without its owed pick gets in place of "Done." or "Finished.". */
export const UNPICKED_LEAD = 'Finished without your pick: not counted as decided.';
