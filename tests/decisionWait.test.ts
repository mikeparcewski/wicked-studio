import { describe, expect, it } from 'vitest';
import { ANSWER_TAKEN_WORDS, answerPending, decisionWord } from '../src/board/decisionWait.js';
import { IDLE_GATE_ACTION } from '../src/board/gateActions.js';

describe('"Needs a decision" once the person has already chosen', () => {
  it('is still a decision while nothing is queued, sent or landed', () => {
    expect(decisionWord('awaiting_human', undefined)).toBe('Needs a decision');
    expect(decisionWord('awaiting_human', IDLE_GATE_ACTION)).toBe('Needs a decision');
    expect(answerPending(IDLE_GATE_ACTION)).toBe(false);
  });
  it.each([
    ['queued in the undo window', { queued: true, busy: false, answered: null }],
    ['being sent', { queued: false, busy: true, answered: null }],
    ['landed, the run not yet advanced', { queued: false, busy: false, answered: 'approved' as const }],
  ])('says the run is taking the answer while it is %s', (_n, a) => {
    expect(answerPending(a)).toBe(true);
    expect(decisionWord('awaiting_human', a)).toBe(ANSWER_TAKEN_WORDS);
    expect(decisionWord('awaiting_human', a)).not.toBe('Needs a decision');
  });
  it('says nothing for a run that is not on a person at all', () => {
    expect(decisionWord('executing', { queued: true, busy: false, answered: null })).toBeNull();
    expect(decisionWord(undefined, undefined)).toBeNull();
  });
});
