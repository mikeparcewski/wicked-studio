import { describe, expect, it } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { statusWord } from '../src/board/statusWords.js';
import { outcomeLine, statusSentence } from '../src/board/proposalCard.js';
import { outcomeOf } from '../src/board/deskInsights.js';
import { documentCheckWords } from '../src/board/documentCheckWords.js';
import { unsavedSentence, unsavedWord } from '../src/board/unsavedRun.js';
import type { ChainModel } from '../src/board/chainModel.js';
import { makeView } from './factories.js';

/**
 * a measured meeting-brief run finished its 4 steps, crew's document check refused the draft
 * and it was NOT saved (`session.landing_failed`). Four Studio status views still said "Finished · 4 of 4 done"; only
 * the chat card said "Finished, not saved". Every view now reads the recorded failure as the chat card does, and a real
 * success (check passed, saved: no `landing_failed`) still reads Finished.
 */

// The shape crew writes (crew draft-events: `the draft did not meet the document floor: ${breaches}`), with a path in it
// that must never reach a reader.
const REFUSED = 'the draft did not meet the document floor: claims: 6 uncited-number — notes: /work/drafts/notes.json is missing';
const NOT_LANDED = 'interrupted by a restart';
const CHECK_WORDS = 'The job finished, but the draft was not saved: it didn’t pass the document check. 6 statements give a figure without a source. The list of its sources and assumptions is missing or not valid.';

const measuredUnsaved = (): SessionView => makeView({ status: 'completed', workflow_id: 'interactive-draft', landing_failed: { reason: REFUSED, at: 1_000 } } as never);
const savedSuccess = (): SessionView => makeView({ status: 'completed', workflow_id: 'interactive-draft' } as never);
const otherNotLanded = (): SessionView => makeView({ status: 'completed', landing_failed: { reason: NOT_LANDED, at: 1_000 } } as never);
const fourOfFour = { total: 4, done: 4, proposed: false, steps: [], source: 'units' } as unknown as ChainModel;

/** The chat card's own expression (ChatWorkspace.tsx job summary), kept here verbatim as the reference behaviour. */
const chatCardWord = (session: { landing_failed?: { reason: string } | null }): string | null =>
  session?.landing_failed != null ? documentCheckWords(session.landing_failed.reason) !== null ? 'Finished, not saved' : 'Couldn’t save' : null;

describe('the chat card', () => {
  it('the shared helper says exactly what the chat card says, for every recorded outcome', () => {
    for (const v of [measuredUnsaved(), otherNotLanded(), savedSuccess()]) {
      expect(unsavedWord(v.session)).toBe(chatCardWord(v.session as never));
    }
    expect(chatCardWord(measuredUnsaved().session as never)).toBe('Finished, not saved');
    expect(chatCardWord(otherNotLanded().session as never)).toBe('Couldn’t save');
    expect(chatCardWord(savedSuccess().session as never)).toBeNull();
  });

  it('the sentence is the document check’s own privacy-safe words, never crew’s raw reason', () => {
    expect(unsavedSentence(measuredUnsaved().session)).toBe(CHECK_WORDS);
    expect(unsavedSentence(measuredUnsaved().session)).not.toContain('/work/');
    expect(unsavedSentence(otherNotLanded().session)).not.toContain('restart');
    expect(unsavedSentence(savedSuccess().session)).toBeNull();
  });
});

describe('statusWords.statusWord', () => {
  it('a measured run that was NOT saved, with a recorded check failure, does not read Finished', () => {
    const w = statusWord(measuredUnsaved());
    expect(w.word).not.toBe('Finished');
    expect(w).toEqual({ word: 'Finished, not saved', tone: 'fail' });
    expect(statusWord(otherNotLanded())).toEqual({ word: 'Couldn’t save', tone: 'fail' });
  });
  it('a real success (check passed and saved) reads Finished', () => {
    expect(statusWord(savedSuccess())).toEqual({ word: 'Finished', tone: 'ok' });
  });
  it('archived still wins over everything', () => {
    expect(statusWord(makeView({ status: 'completed', archived_at: 5, landing_failed: { reason: REFUSED, at: 1 } } as never)).word).toBe('Archived');
  });
});

describe('proposalCard.statusSentence / outcomeLine', () => {
  it('a measured run that was NOT saved does not read "Finished · 4 of 4 done"', () => {
    const s = statusSentence(measuredUnsaved(), fourOfFour, undefined);
    expect(s).toBe('Finished, not saved · 4 of 4 done');
    expect(s.startsWith('Finished ·')).toBe(false);
    expect(outcomeLine(measuredUnsaved())).toBe('Finished, not saved');
    expect(outcomeLine(otherNotLanded())).toBe('Couldn’t save');
  });
  it('a real success reads Finished with its count', () => {
    expect(statusSentence(savedSuccess(), fourOfFour, undefined)).toBe('Finished · 4 of 4 done');
    expect(outcomeLine(savedSuccess())).toBe('Finished');
  });
});

describe('deskInsights.outcomeOf', () => {
  it('a measured run that was NOT saved is never counted Finished (the chat card’s own phase: failed)', () => {
    expect(outcomeOf(measuredUnsaved())).toBe('Failed');
    expect(outcomeOf(otherNotLanded())).toBe('Failed');
  });
  it('a real success is Finished; a cancelled run stays Stopped', () => {
    expect(outcomeOf(savedSuccess())).toBe('Finished');
    expect(outcomeOf(makeView({ status: 'cancelled' }))).toBe('Stopped');
  });
});
