import { describe, expect, it } from 'vitest';
import { answeredBeforeRestart, closedByRestartBeforeAnswer } from '../src/board/askTurn.js';
import type { CancelStory } from '../src/store/provenance.js';
import type { SessionView } from '../src/api/types.js';
import { makeUnit, makeView } from './factories.js';

/**
 * Crew's boot close (`run.cancelled {via: 'boot', reason: 'ask_turn_orphaned'}`) ends a chat turn the restart interrupted.
 * A turn that had answered reads "answered before the restart" (existing); one that had NOT answered is said as ended by
 * the restart, never as a Stop; anything the audit does not prove (a person's stop, a rejection, a timeout, no story) keeps
 * "Cancelled". Real data on the G9 daemon: 143 audited restart closes, all answered; 8 cancelled ask turns with an unfinished
 * unit and no audit entry at all (those are deliberately NOT matched).
 */
const story = (over: Partial<CancelStory> = {}): CancelStory => ({
  stop: { reason: 'ask_turn_orphaned', byPerson: false }, rejected: null, rejectNote: null, sendBackNote: null, engineTimedOut: false, ...over,
} as CancelStory);
const ask = (done: boolean, extra: Record<string, unknown> = {}): SessionView =>
  makeView({ id: 'a1', status: 'cancelled', ask_path: true, ...extra } as never, [makeUnit({ status: done ? 'done' : 'distributed' })]);

describe('a chat turn closed by the restart before it answered', () => {
  it('matches only the audited restart cleanup of an unanswered ask turn', () => {
    expect(closedByRestartBeforeAnswer(ask(false), story())).toBe(true);
    expect(closedByRestartBeforeAnswer(makeView({ id: 'a2', status: 'cancelled', ask_path: true } as never, []), story())).toBe(true);
  });
  it('is the complement of answeredBeforeRestart for the same audited cleanup', () => {
    for (const done of [true, false]) {
      const v = ask(done);
      expect(closedByRestartBeforeAnswer(v, story())).toBe(!done);
      expect(answeredBeforeRestart(v, story())).toBe(done);
    }
  });
  it.each([
    ['a person stopped it', story({ stop: { reason: 'ask_turn_orphaned', byPerson: true } as never })],
    ['another reason', story({ stop: { reason: 'cancelled_by_operator', byPerson: false } as never })],
    ['a rejection is on record', story({ rejected: {} as never })],
    ['an engine timeout', story({ engineTimedOut: true })],
    ['no audit story', undefined],
  ])('keeps Cancelled when %s', (_name, s) => {
    expect(closedByRestartBeforeAnswer(ask(false), s)).toBe(false);
  });
  it('never applies to a job or a run that is not cancelled', () => {
    expect(closedByRestartBeforeAnswer(makeView({ id: 'j', status: 'cancelled' } as never, [makeUnit({ status: 'distributed' })]), story())).toBe(false);
    expect(closedByRestartBeforeAnswer(ask(false, { status: 'awaiting_human' }), story())).toBe(false);
  });
});
