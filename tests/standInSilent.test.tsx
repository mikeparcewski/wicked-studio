/** A stand-in that gave no answer never reads as one that "stood in for the review", also after a person accepted the work.
 *  The sample separates a silent evaluator from a judge that answered. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { seatedStandIns, standInUse, standInUseWords } from '../src/board/standIn.js';
import { RunTab } from '../src/components/session/RunTab.js';
import { useRunEventStore } from '../src/store/events.js';
import { setCachedRoster } from '../src/store/rosterCache.js';
import { resetRunPanel } from '../src/store/runPanel.js';

vi.mock('../src/api/client.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/api/client.js')>();
  return { ...original, api: { ...original.api, getRunEvents: vi.fn().mockResolvedValue({ events: [] }) } };
});

const REVIEW = 'Claude Code stood in for the review, using another model (claude-model-b): only Claude Code was picked for this job';
const JUDGE = 'Claude Code stood in for the judge, using another model (claude-model-a): only Claude Code was picked for this job';
const role = (name: string, seat: string, label: string, state: string) => ({ attempt: 2, filled: 'stand_in', ord: 3, role: name, seat, state, subject: null, standIn: { base: 'claude', cli: seat, label } });
const run = (evaluator: string): SessionView => ({
  session: { id: 'run-1', status: 'completed', workflow_id: 'bug', problem: 'fix it', clis: ['claude'], unit_ix: 2, attempt: 0, assurance: {
    mode: 'full', required: ['distinct_evaluator', 'judge'], standInAware: true, reviewRouting: 'automatic', standInLabel: REVIEW, roles: [],
    standIns: [{ key: 'claude~1', base: 'claude', display: 'Claude Code', role: 'evaluator', ord: 3, state: 'seated' }, { key: 'claude~7', base: 'claude', display: 'Claude Code', role: 'judge', ord: 3, state: 'answered' }],
  } },
  units: [
    { id: 'run-1:fix', session_id: 'run-1', ord: 2, title: 'fix', stage: 'build', role: 'creator', assigned_cli: 'claude', status: 'done' },
    { id: 'run-1:verify', session_id: 'run-1', ord: 3, title: 'verify', stage: 'review', role: 'evaluator', assigned_cli: 'claude~1', status: 'done', assurance: { ran: [], skipped: [], roles: [role('evaluator', 'claude~1', REVIEW, evaluator), role('judge', 'claude~7', JUDGE, 'answered')] } },
  ],
}) as unknown as SessionView;

beforeEach(() => { resetRunPanel(); useRunEventStore.setState({ byRun: {} } as never); setCachedRoster([{ key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true }] as never); });
afterEach(() => cleanup());

it('no answer: said so, and not counted as used; the judge that answered keeps its sentence', () => {
  const view = run('failed');
  expect(seatedStandIns(view).get('claude~1')?.label).toBe('Claude Code (stand-in) was asked for the review and gave no answer');
  expect(standInUse(view).used.map((s) => s.key)).toEqual(['claude~7']);
  expect(standInUseWords(standInUse(view))?.used).toBe(`Used: ${JUDGE}`);
});

it('answered: the engine\'s sentence, as before', () => {
  const view = run('answered');
  expect(seatedStandIns(view).get('claude~1')?.label).toBe(REVIEW);
  expect(standInUseWords(standInUse(view))?.used).toBe(`Used: ${JUDGE} · ${REVIEW}`);
});

it('the job page never says that it stood in for the review', () => {
  render(<RunTab runs={[run('failed')]} sessionId="run-1" title="Fix it" navigate={vi.fn()} />);
  expect(document.body.textContent).not.toContain('stood in for the review');
  expect(screen.getAllByText(/was asked for the review and gave no answer/).length).toBeGreaterThan(0);
});
