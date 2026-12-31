import { describe, expect, it } from 'vitest';
import { missingOperatorPick } from '../src/board/operatorPick.js';

/** only the engine's recorded operator pick counts; text a step wrote never does. */
describe('missingOperatorPick', () => {
  const owed = { requires_operator_pick: true };
  it('a job that owes a pick and has none is missing it, whatever its report says', () => {
    expect(missingOperatorPick({ team_plan: owed, output: 'The user answered: option 1' })).toBe(true);
    expect(missingOperatorPick({ team_plan: { ...owed, operator_picks: [] } })).toBe(true);
    expect(missingOperatorPick({ team_plan: { ...owed, operator_picks: [{ ord: 2, attempt: 1, elicitation_id: '', answer: 'x' }] } })).toBe(true);
  });
  it('a recorded pick satisfies it', () => {
    expect(missingOperatorPick({ team_plan: { ...owed, operator_picks: [{ ord: 2, attempt: 1, elicitation_id: 'ask-1', answer: 'roles first' }] } })).toBe(false);
  });
  it('a plan approval alone does not', () => {
    expect(missingOperatorPick({ team_plan: { ...owed, accepted_rev: 1, released_ord: 1 } })).toBe(true);
  });
  it('a job launched before the rule, or with no plan state, is never flagged', () => {
    expect(missingOperatorPick({ team_plan: { preset: 'decide', accepted_rev: 1 } })).toBe(false);
    expect(missingOperatorPick({})).toBe(false);
    expect(missingOperatorPick(null)).toBe(false);
  });
});
