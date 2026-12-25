import { describe, expect, it } from 'vitest';
import { REPLY_GRACE_MS, REPLY_IN_FLIGHT_WORDS, replyInFlight, whileReplying } from '../src/board/askReply.js';
import type { AskTurn } from '../src/store/askThread.js';

const turn = (over: Partial<AskTurn>): AskTurn => ({ turnId: 't', who: 'claude', text: '', pending: false, ok: true, at: 1_000, ...over });
const NOW = 10_000;

describe('a parked ask turn whose next reply is being written', () => {
  it('is in flight while a reply streams, or right after the person sent a message with no reply yet', () => {
    expect(replyInFlight([turn({ pending: true })], NOW)).toBe(true);
    expect(replyInFlight([turn({}), turn({ who: 'you', at: NOW - 5_000 })], NOW)).toBe(true);
  });
  it('is not in flight when the last turn is a finished reply, or nothing is known', () => {
    expect(replyInFlight([turn({ who: 'you' }), turn({ at: 2_000 })], NOW)).toBe(false);
    expect(replyInFlight(undefined, NOW)).toBe(false);
    expect(replyInFlight([], NOW)).toBe(false);
  });
  it('gives up on a message that never got a reply (the grace is bounded)', () => {
    expect(replyInFlight([turn({ who: 'you', at: NOW - REPLY_GRACE_MS - 1 })], NOW)).toBe(false);
    expect(replyInFlight([turn({ who: 'you', at: NOW - REPLY_GRACE_MS + 1 })], NOW)).toBe(true);
  });
  it('says the reply is being written instead of Answered, and leaves every other word alone', () => {
    expect(whileReplying('Answered · 3 of 3 done', true)).toBe(`${REPLY_IN_FLIGHT_WORDS} · 3 of 3 done`);
    expect(whileReplying('Answered · 3 of 3 done', false)).toBe('Answered · 3 of 3 done');
    expect(whileReplying('Waiting on you · 1 of 2 done', true)).toBe('Waiting on you · 1 of 2 done');
    expect(whileReplying('Cancelled', true)).toBe('Cancelled');
  });
});
