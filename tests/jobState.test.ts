import { describe, expect, it } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { canRetry, isActive, isOver, waitsOnYou } from '../src/board/jobState.js';

const s = (o: Record<string, unknown>): SessionView['session'] => o as unknown as SessionView['session'];

describe('the one reading of a job state (item 73)', () => {
  it.each([
    ['planning', false, true], ['distributing', false, true], ['executing', false, true], ['awaiting_human', false, false],
    ['completed', true, false], ['failed', true, false], ['cancelled', true, false], ['something_new', false, false],
  ])('an older Crew, %s: over %s, active %s', (status, over, active) => {
    expect([isOver(status), isOver(s({ status })), isActive(status)]).toEqual([over, over, active]);
  });

  it('a missing status is neither', () => {
    expect([isOver(null), isOver(undefined), isActive(null), isActive(undefined)]).toEqual([false, false, false, false]);
  });

  it('reads what Crew sends for this status', () => {
    const job_state = { status: 'something_new', over: true, waits_for: null, who: null, answers: ['retry'] };
    expect(isOver(s({ status: 'something_new', job_state }))).toBe(true);
    expect(canRetry(s({ status: 'something_new', job_state }))).toBe(true);
    expect(waitsOnYou(s({ status: 'awaiting_human', job_state: { status: 'awaiting_human', over: false, waits_for: 'next_message', answers: [] } }))).toBe(false);
  });

  it('leaves a reading that a live event has overtaken', () => {
    const job_state = { status: 'executing', over: false, waits_for: null, who: 'agents', answers: ['stop'] };
    expect(isOver(s({ status: 'failed', job_state }))).toBe(true);
    expect(canRetry(s({ status: 'failed', job_state }))).toBe(true);
    expect(waitsOnYou(s({ status: 'awaiting_human', job_state }))).toBe(true);
  });

  it('an answered question asks nothing; a gate does', () => {
    expect(waitsOnYou(s({ status: 'awaiting_human' }))).toBe(true);
    expect(waitsOnYou(s({ status: 'awaiting_human', ask_turn: true }))).toBe(false);
  });
});
