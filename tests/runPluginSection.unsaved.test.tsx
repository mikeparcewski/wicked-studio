import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/client.js', () => ({ api: { getRunEvents: vi.fn(async () => ({ events: [] })), listClis: vi.fn(async () => []) } }));

import { RunPluginSection } from '../src/components/session/RunThreadPlugin.js';
import { RUN_PLUGINS } from '../src/plugins/runPlugins.js';
import { pluginSections, sectionKey, type PluginSection } from '../src/board/runPluginPanels.js';
import { resetRunPluginView, useRunPluginView, type RunPhase } from '../src/store/runPluginView.js';
import { unsavedOutcome, unsavedSentence, unsavedWord } from '../src/board/unsavedRun.js';
import { RUN_TOPICS } from '../src/editors/runEvents.js';

/**
 * the phase report's sandboxed body counts the run's steps and says "Finished"; it
 * cannot know crew refused the result, and no event may carry that (no new bus topic). The host states the outcome in
 * the section, above the frame, from the same reading the run tab computes once (`unsavedOutcome`): the body's
 * "Finished" never stands alone. A saved run and a phase's own section are unchanged.
 */

const RUN = 'run-1';
const PR = 'wicked-phase-report';
const plugin = RUN_PLUGINS.find((x) => x.id === PR)!;
const WHOLE = sectionKey(PR, 'phase', null);
const REFUSED = 'the draft did not meet the document floor: claims: 6 uncited-number — notes: /work/drafts/notes.json is missing';
const phase = (key: RunPhase['key'], label: string, ords: number[], current: boolean): RunPhase => ({ key, label, ords, current });
const whole = (): PluginSection => pluginSections([plugin], [])[0]!;

beforeEach(() => {
  if (typeof URL.createObjectURL !== 'function') Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
  window.localStorage.clear();
  resetRunPluginView();
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('one shared reading, no duplicate computation, no bus topic', () => {
  it('unsavedOutcome is exactly the word and the sentence the other views use', () => {
    const s = { landing_failed: { reason: REFUSED } };
    expect(unsavedOutcome(s)).toEqual({ word: unsavedWord(s), sentence: unsavedSentence(s) });
    expect(unsavedOutcome({})).toBeNull();
    expect(unsavedOutcome({ landing_failed: null })).toBeNull();
  });

  it('still no plugin-bus topic carries the landing record', () => {
    expect(Object.keys(RUN_TOPICS).some((t) => /unsaved|landing/u.test(t))).toBe(false);
  });
});

describe('the phase report body never says Finished alone for an unsaved run', () => {
  it('an unsaved run: the host states the outcome above the frame, in safe words, open or folded', () => {
    const outcome = unsavedOutcome({ landing_failed: { reason: REFUSED } })!;
    render(<RunPluginSection runId={RUN} plugin={plugin} section={whole()} live={false} unsaved={outcome} />);
    act(() => useRunPluginView.getState().said(RUN, WHOLE, { text: 'Finished · 4 of 4 steps done', tone: 'ok' }));
    const body = screen.getByRole('region', { hidden: true });
    const line = within(body).getByTestId('run-plugin-outcome');
    expect(line.dataset['word']).toBe('Finished, not saved');
    expect(line.textContent).toBe('Finished, not saved. The job finished, but the draft was not saved: it didn’t pass the document check. 6 statements give a figure without a source. The list of its sources and assumptions is missing or not valid. The report below counts the steps that ran.');
    expect(line.textContent).not.toContain('/work/');
    expect(line.textContent).not.toContain('document floor');
    // The outcome comes before the sandboxed frame in the section's reading order.
    const frame = within(body).getByTestId('run-plugin-frame');
    expect(line.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('run-plugin-summary').dataset['tone']).toBe('fail');
  });

  it('a result that did not land for another reason says Couldn’t save, never the reason', () => {
    render(<RunPluginSection runId={RUN} plugin={plugin} section={whole()} live={false} unsaved={unsavedOutcome({ landing_failed: { reason: 'interrupted by a restart' } })} />);
    const line = screen.getByTestId('run-plugin-outcome');
    expect(line.dataset['word']).toBe('Couldn’t save');
    expect(line.textContent).not.toContain('restart');
  });

  it('a saved run: no outcome line, the plugin’s own heading (unchanged)', () => {
    render(<RunPluginSection runId={RUN} plugin={plugin} section={whole()} live={false} unsaved={null} />);
    act(() => useRunPluginView.getState().said(RUN, WHOLE, { text: 'Finished · 4 of 4 steps done', tone: 'ok' }));
    expect(screen.queryByTestId('run-plugin-outcome')).toBeNull();
    expect(screen.getByTestId('run-plugin-summary').dataset['tone']).toBe('ok');
  });

  it('a phase’s own section speaks for its phase only: no outcome line there', () => {
    const sections = pluginSections([plugin], [phase('build', 'Build', [1, 2], false), phase('review', 'Review', [3], false)]);
    const review = sections.find((s) => s.phase?.key === 'review')!;
    render(<RunPluginSection runId={RUN} plugin={plugin} section={review} live={false} unsaved={unsavedOutcome({ landing_failed: { reason: REFUSED } })} />);
    expect(screen.queryByTestId('run-plugin-outcome')).toBeNull();
  });
});
