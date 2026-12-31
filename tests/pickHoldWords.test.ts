import { describe, expect, it } from 'vitest';
import { PICK_REQUIRED_QUESTION, plainGateQuestion } from '../src/board/deskWords.js';

/** the engine's PICK_REQUIRED hold is told as the operator's missing pick, never as a review. */
const PICK_PROMPT = 'PICK_REQUIRED: this decision has no pick from you on record, so it cannot finish. A plan approval, a note, or an answer written in a step\'s report is not your pick. Send the scoring step back so it asks you to pick, or stop this job.';

describe('the pick hold says what is missing', () => {
  it('names your pick and the way on, not a review', () => {
    const q = plainGateQuestion(PICK_PROMPT, 'review_required');
    expect(q).toBe(PICK_REQUIRED_QUESTION);
    expect(q).toMatch(/your pick/);
    expect(q).toMatch(/Send the scoring step back/);
    expect(q).not.toMatch(/review/i);
  });

  it('a real review hold keeps its review wording', () => {
    expect(plainGateQuestion('Step 2 needs an independent review by another agent.', 'review_required'))
      .toBe('This job needs a review by another agent before it can go on. Decide what happens next.');
  });

  it('the words only count at the start: a report quoting them is not the hold', () => {
    expect(plainGateQuestion('The note said PICK_REQUIRED: earlier.', 'review_required')).not.toBe(PICK_REQUIRED_QUESTION);
  });
});
