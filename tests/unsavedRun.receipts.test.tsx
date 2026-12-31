import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { SessionView, SessionWithDelivery } from '../src/api/types.js';
import { statusWord } from '../src/board/statusWords.js';
import { outcomeLine } from '../src/board/proposalCard.js';
import { outcomeOf as deskOutcomeOf } from '../src/board/deskInsights.js';
import { outcomeOf as metricsOutcomeOf, outcomeTotals24h } from '../src/board/metrics.js';
import { passedUnlessUnsaved, unsavedSummary } from '../src/board/unsavedRun.js';
import { RUN_TOPICS, toRow } from '../src/editors/runEvents.js';
import { RunDelivery } from '../src/components/RunDelivery.js';
import { useDeliveryStore } from '../src/store/delivery.js';
import { usePostHocDeliverStore } from '../src/store/postHocDeliver.js';
import { useRunEventStore } from '../src/store/events.js';
import { clearCachedWorkflows } from '../src/store/workflowCache.js';
import { makeUnit, makeView } from './factories.js';

/**
 * (a) Failed bucket, "Finished, not saved" label; (b) local Studio state only, no
 * plugin-bus event; (c) RunDelivery and metrics read the same record, old records load unchanged, transitions tested;
 * (d) no receipt path says "Accepted" for a result crew did not land.
 */

const REFUSED = 'the draft did not meet the document floor: claims: 6 uncited-number — notes: /work/drafts/notes.json is missing';

/** One run's record as crew reports it over time: running, then ended (saved, or refused and not saved). */
function running(id = 'run-t'): SessionView { return makeView({ id, status: 'executing', workflow_id: 'interactive-draft' } as never); }
function ended(v: SessionView, saved: boolean): SessionView {
  return { ...v, session: { ...v.session, status: 'completed', ...(saved ? {} : { landing_failed: { reason: REFUSED, at: 2_000 } }) } as never };
}

/** Deep-freeze: any write by a reader throws (ES modules are strict). */
function frozen<T>(x: T): T {
  if (x !== null && typeof x === 'object') { for (const v of Object.values(x as object)) frozen(v); Object.freeze(x); }
  return x;
}

describe('local Studio state only, no plugin-bus event', () => {
  it('no run topic carries a landing record, and crew’s landingFailed frame builds no plugin row', () => {
    expect(Object.keys(RUN_TOPICS)).not.toContain('wicked.run.session.unsaved');
    expect(Object.values(RUN_TOPICS).flat()).not.toContain('landingFailed');
    expect(toRow({ type: 'landingFailed', session: 'run-1', reason: REFUSED } as never, 'run-1', 1, 'x')).toBeNull();
  });

  it('the phase report’s folded line in the host chrome reads the unsaved word over a leading Finished, tone fail', () => {
    const line = { text: 'Finished · 4 of 4 steps done · checks: 1 passed', tone: 'ok' as const };
    expect(unsavedSummary(line, 'Finished, not saved')).toEqual({ text: 'Finished, not saved · 4 of 4 steps done · checks: 1 passed', tone: 'fail' });
    expect(unsavedSummary({ text: 'Review · step 4 of 4', tone: 'run' as const }, 'Couldn’t save')).toEqual({ text: 'Couldn’t save · Review · step 4 of 4', tone: 'fail' });
    expect(unsavedSummary(line, null)).toBe(line);
    expect(unsavedSummary(null, 'Finished, not saved')).toBeNull();
  });
});

describe('transitions and old records', () => {
  it('running → finished, not saved: every status view moves from Working to the unsaved word, never Finished', () => {
    const r = running();
    expect(statusWord(r).word).toBe('Working');
    expect(deskOutcomeOf(r)).toBe('Working');
    expect(metricsOutcomeOf(r.session.status, r.session)).toBe('run');
    const e = ended(r, false);
    expect(statusWord(e)).toEqual({ word: 'Finished, not saved', tone: 'fail' });
    expect(outcomeLine(e)).toBe('Finished, not saved');
    expect(deskOutcomeOf(e)).toBe('Failed');
    expect(metricsOutcomeOf(e.session.status, e.session)).toBe('fail');
  });

  it('running → finished, saved: every status view moves from Working to Finished', () => {
    const e = ended(running(), true);
    expect(statusWord(e)).toEqual({ word: 'Finished', tone: 'ok' });
    expect(outcomeLine(e)).toBe('Finished');
    expect(deskOutcomeOf(e)).toBe('Finished');
    expect(metricsOutcomeOf(e.session.status, e.session)).toBe('done');
  });

  it('old stored records load unchanged: no field, a null field, or the status-only call', () => {
    const noField = frozen(makeView({ id: 'old-1', status: 'completed' }));
    const nullField = frozen(makeView({ id: 'old-2', status: 'completed', landing_failed: null } as never));
    const before = JSON.stringify([noField, nullField]);
    for (const v of [noField, nullField]) {
      expect(statusWord(v)).toEqual({ word: 'Finished', tone: 'ok' });
      expect(outcomeLine(v)).toBe('Finished');
      expect(deskOutcomeOf(v)).toBe('Finished');
      expect(metricsOutcomeOf(v.session.status, v.session)).toBe('done');
    }
    expect(metricsOutcomeOf('completed')).toBe('done');
    expect(metricsOutcomeOf('failed')).toBe('fail');
    expect(metricsOutcomeOf('cancelled')).toBe('cancelled');
    expect(JSON.stringify([noField, nullField])).toBe(before);
  });

  it('the 24 h outcome totals count an unsaved run as failed and a saved one as done', () => {
    const now = 10_000_000;
    const runs = [ended(running('a'), false), ended(running('b'), true), makeView({ id: 'c', status: 'completed' })];
    const t = outcomeTotals24h(runs, { a: now - 1, b: now - 1, c: now - 1 }, now);
    expect(t).toMatchObject({ fail: 1, done: 2 });
  });
});

describe('no receipt says Accepted for a result crew did not land', () => {
  it('every receipt caller’s passed: true becomes not known; false stays false; landed runs are untouched', () => {
    const unsaved = ended(running(), false).session;
    const saved = ended(running(), true).session;
    expect(passedUnlessUnsaved(unsaved, true)).toBeNull();
    expect(passedUnlessUnsaved(unsaved, false)).toBe(false);
    expect(passedUnlessUnsaved(unsaved, null)).toBeNull();
    expect(passedUnlessUnsaved(saved, true)).toBe(true);
    expect(passedUnlessUnsaved(null, true)).toBe(true);
  });

  describe('the run delivery panel', () => {
    const RECEIPT = { mode: 'full', required: ['judge'], ran: ['judge'], skipped: [], creator: 'pi', evaluator: null, judge: 'pi', tree: 'bbbbbbbbbb', attempt: 0 };
    function delivered(id: string, landing: boolean): SessionView {
      const v = makeView(
        { id, workflow_id: 'interactive-draft', status: 'completed', workdir: `/w/trees/${id}`, ...(landing ? { landing_failed: { reason: REFUSED, at: 2 } } : {}) } as never,
        [makeUnit({ id: `${id}:build`, session_id: id, ord: 0, status: 'done' }), makeUnit({ id: `${id}:deliver`, session_id: id, ord: 1, status: 'done' })],
      );
      const s = v.session as SessionWithDelivery;
      s.delivery = 'pushed';
      s.deliverBranch = `wicked/${id}`;
      s.deliverRemote = 'https://example.invalid/x.git';
      (s as unknown as { delivery_assurance?: unknown }).delivery_assurance = { verified: true, via: 'deliver_lift', receipt: RECEIPT, treeBefore: null, treeAfter: null, qeAcceptance: null };
      return v;
    }
    beforeEach(() => {
      vi.restoreAllMocks();
      clearCachedWorkflows();
      useDeliveryStore.setState({ byRun: {} });
      usePostHocDeliverStore.setState({ byRun: {} });
      useRunEventStore.setState({ byRun: {} });
    });
    afterEach(() => { cleanup(); clearCachedWorkflows(); });

    it('an unsaved, refused run: the receipt checks, never accepts', () => {
      render(<RunDelivery view={delivered('r-uns', true)} />);
      const kind = screen.getByTestId('run-delivery-assurance').querySelector('[data-testid="assurance-kind"]')!;
      expect(kind.textContent).not.toMatch(/accepted/i);
      expect(kind.textContent).toBe('Checked on the creator\'s own seat');
      expect(screen.getByTestId('run-delivery-assurance').textContent).not.toContain('/work/');
    });

    it('a saved run keeps its acceptance (unchanged)', () => {
      render(<RunDelivery view={delivered('r-ok', false)} />);
      expect(screen.getByTestId('run-delivery-assurance').querySelector('[data-testid="assurance-kind"]')!.textContent).toBe('Accepted on the creator\'s own seat');
    });
  });
});
