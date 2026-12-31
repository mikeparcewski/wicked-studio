import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/client.js', () => ({ api: { getRunEvents: vi.fn(async () => ({ events: [] })), listClis: vi.fn(async () => []) } }));

import type { SessionView } from '../src/api/types.js';
import type { TopicRow } from '../src/editors/runEvents.js';
import { emptyReport, foldRows, panelLine } from '../src/plugins/wicked-phase-report/model.js';
import { RunPluginSection } from '../src/components/session/RunThreadPlugin.js';
import { RUN_PLUGINS } from '../src/plugins/runPlugins.js';
import { pluginSections, sectionKey } from '../src/board/runPluginPanels.js';
import { resetRunPluginView, useRunPluginView } from '../src/store/runPluginView.js';
import { runOutcomeNote } from '../src/board/unsavedRun.js';
import { statusWord } from '../src/board/statusWords.js';
import { outcomeLine, statusSentence } from '../src/board/proposalCard.js';
import { outcomeOf as deskOutcomeOf } from '../src/board/deskInsights.js';
import type { ChainModel } from '../src/board/chainModel.js';
import { makeView } from './factories.js';

/**
 * the two recorded results the phase report cannot hear, end to end:
 * the real plugin model folds the run's events into its own line, the host section reads the run view's shared state
 * (the same `runOutcomeNote` the run tab hands it), and the status views read the same record.
 *  1. a measured document run, document check refused, NOT saved (`landing_failed`).
 *  2. a chat turn whose latest answer failed empty (`ask_turn_system_status`).
 *  3. A real success of each shape: a saved document run and a real answer. Unchanged.
 * The Failed status group stays for filtering; the item says its own words.
 */

const RUN = 'run-i';
const plugin = RUN_PLUGINS.find((x) => x.id === 'wicked-phase-report')!;
const WHOLE = sectionKey('wicked-phase-report', 'phase', null);
const REFUSED = 'the draft did not meet the document floor: claims: 6 uncited-number — notes: /work/drafts/notes.json is missing';
const EMPTY = { code: 'empty_reply', reason: 'The helper finished without writing an answer.' };

const row = (id: string, topic: string, at: number, ord: number | null, data: Record<string, unknown> = {}): TopicRow => ({ id, topic, runId: RUN, seq: null, at, ord, data } as TopicRow);
const steps = (names: string[]): TopicRow[] => names.flatMap((n, i) => [
  row(`p${i}`, 'wicked.run.unit.planned', i + 1, i + 1, { step: n }),
  row(`s${i}`, 'wicked.run.unit.started', 10 + i, i + 1),
  row(`f${i}`, 'wicked.run.unit.finished', 20 + i, i + 1, { outcome: 'done' }),
]);
const documentRows = (): TopicRow[] => [...steps(['scope', 'draft', 'measure', 'review']), row('end', 'wicked.run.session.finished', 40, null, { outcome: 'completed' })];
const answerRows = (): TopicRow[] => [...steps(['answer-1']), row('g', 'wicked.run.human.awaited', 30, 1, { kind: 'question' })];

/** The plugin's own line, from its real model over the run's events. */
function pluginLine(rows: TopicRow[]): { text: string; tone: 'none' | 'run' | 'wait' | 'ok' | 'fail' } {
  const r = emptyReport();
  r.loaded = true;
  foldRows(r, rows);
  return panelLine(r, null);
}

/** The host section as the run tab draws it: the plugin's line said, the run view's shared note handed in. */
function section(view: SessionView, rows: TopicRow[]): { heading: HTMLElement; outcome: HTMLElement | null } {
  render(<RunPluginSection runId={RUN} plugin={plugin} section={pluginSections([plugin], [])[0]!} live={false} unsaved={runOutcomeNote(view.session)} />);
  act(() => useRunPluginView.getState().said(RUN, WHOLE, pluginLine(rows)));
  return { heading: screen.getByTestId('run-plugin-summary'), outcome: screen.queryByTestId('run-plugin-outcome') };
}

const chain = (n: number): ChainModel => ({ total: n, done: n, proposed: false, steps: [], source: 'units' } as unknown as ChainModel);
const documentRun = (saved: boolean): SessionView => makeView({ id: RUN, status: 'completed', workflow_id: 'interactive-draft', ...(saved ? {} : { landing_failed: { reason: REFUSED, at: 41 } }) } as never);
const answerTurn = (empty: boolean): SessionView => makeView({ id: RUN, status: 'awaiting_human', ask_turn: true, ...(empty ? { ask_turn_system_status: EMPTY } : {}) } as never);

beforeEach(() => {
  if (typeof URL.createObjectURL !== 'function') Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
  window.localStorage.clear();
  resetRunPluginView();
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('an unsaved document check', () => {
  it('the plugin alone would say Finished; the phase report and every view say it was not saved', () => {
    expect(pluginLine(documentRows())).toEqual({ text: 'Finished · 4 of 4 steps done', tone: 'ok' });
    const v = documentRun(false);
    const { heading, outcome } = section(v, documentRows());
    expect(heading.textContent).toBe('did not pass: Finished, not saved · 4 of 4 steps done');
    expect(heading.dataset['tone']).toBe('fail');
    expect(outcome!.textContent).toMatch(/^Finished, not saved\. The job finished, but the draft was not saved: it didn’t pass the document check\./u);
    expect(outcome!.textContent).not.toContain('/work/');
    expect(statusWord(v)).toEqual({ word: 'Finished, not saved', tone: 'fail' });
    expect(statusSentence(v, chain(4), undefined)).toBe('Finished, not saved · 4 of 4 done');
    expect(outcomeLine(v)).toBe('Finished, not saved');
    expect(deskOutcomeOf(v)).toBe('Failed');
  });
});

describe('an empty answer', () => {
  it('the plugin alone would say Answered; the phase report says Not answered with crew’s reason, the group stays Failed', () => {
    expect(pluginLine(answerRows())).toEqual({ text: 'Answered · 1 of 1 step done', tone: 'ok' });
    const v = answerTurn(true);
    const { heading, outcome } = section(v, answerRows());
    expect(heading.textContent).toBe('did not pass: Not answered · 1 of 1 step done');
    expect(heading.dataset['tone']).toBe('fail');
    expect(outcome!.dataset['word']).toBe('Not answered');
    expect(outcome!.textContent).toBe('Not answered: The helper finished without writing an answer. The report below counts the steps that ran.');
    // The other views read the same recorded status.
    expect(statusWord(v)).toEqual({ word: 'Failed', tone: 'fail' });
    expect(statusSentence(v, chain(1), undefined)).toBe('Not answered: The helper finished without writing an answer.');
    expect(deskOutcomeOf(v)).toBe('Failed');
  });
});

describe('real successes are unchanged', () => {
  it('a saved document run: Finished everywhere, no note', () => {
    const v = documentRun(true);
    const { heading, outcome } = section(v, documentRows());
    expect(heading.textContent).toBe('done: Finished · 4 of 4 steps done');
    expect(heading.dataset['tone']).toBe('ok');
    expect(outcome).toBeNull();
    expect(statusWord(v)).toEqual({ word: 'Finished', tone: 'ok' });
    expect(outcomeLine(v)).toBe('Finished');
    expect(deskOutcomeOf(v)).toBe('Finished');
  });

  it('a real answer: Answered everywhere, no note', () => {
    const v = answerTurn(false);
    const { heading, outcome } = section(v, answerRows());
    expect(heading.textContent).toBe('done: Answered · 1 of 1 step done');
    expect(outcome).toBeNull();
    expect(statusWord(v)).toEqual({ word: 'Answered', tone: 'ok' });
    expect(statusSentence(v, chain(1), undefined)).toBe('Answered · 1 of 1 done');
    expect(deskOutcomeOf(v)).toBe('Answered');
  });
});
