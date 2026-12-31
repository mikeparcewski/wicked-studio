import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { RunAcceptanceView, SessionView } from '../src/api/types.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import * as client from '../src/api/client.js';
import { RunRibbon, RunTab } from '../src/components/session/RunTab.js';
import * as chainLine from '../src/components/session/ChainLine.js';
import { chainFromUnits } from '../src/board/chainModel.js';
import { ORPHANED_LINE } from '../src/board/sessionModel.js';
import { useGateStore } from '../src/store/gates.js';
import { useUndoQueue } from '../src/board/undoQueue.js';
import { usePlanCatalog } from '../src/store/planCatalog.js';
import { useTeamPlanStore } from '../src/store/teamPlan.js';
import { useRunEventStore } from '../src/store/events.js';
import { useRunAcceptanceStore } from '../src/store/runAcceptance.js';
import { setCachedRoster } from '../src/store/rosterCache.js';
import * as sheets from '../src/store/sheets.js';
import { makeUnit, makeView } from './factories.js';
import { resetRunPanel } from '../src/store/runPanel.js';
import { useProvenanceStore } from '../src/store/provenance.js';
import { useHeldRuns } from '../src/store/heldRuns.js';
import { RUN_PANEL_KEY } from '../src/board/runPanelModel.js';
import ledgerFixture from './fixtures/suite-ledger-acceptance.json';

/** Open one of the panel's folding sections (only Now and the state's own section start open). */
function openSection(id: string): void {
  const toggle = screen.getAllByTestId('run-panel-toggle').find((t) => t.dataset['section'] === id)!;
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}

vi.mock('../src/api/client.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/api/client.js')>();
  return {
    ...original,
    api: { ...original.api, getRunEvents: vi.fn().mockResolvedValue({ events: [] }) },
  };
});

beforeEach(() => {
  localStorage.removeItem(RUN_PANEL_KEY);
  resetRunPanel();
  sheets.useSheets.setState({ open: null, pointed: null, stopping: {} });
  useGateStore.setState({ gates: {}, approaching: {} });
  useUndoQueue.setState({ pending: [], results: [] });
  useTeamPlanStore.setState({ byRun: {}, refs: {} });
  usePlanCatalog.setState({ catalog: 'ready', entries: [] });
  useRunEventStore.setState({ byRun: {} });
  useRunAcceptanceStore.setState({ byRun: {} });
  setCachedRoster([{ key: 'claude', display_name: 'Claude Code (judge)', binary: 'claude', enabled_for_council: true }]);
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] });
  // Catch accidental transport calls; all intentional reads use the mocks above or cached stores.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected transport read')));
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function tab(runs: SessionView[] = [makeView()]): Promise<ReturnType<typeof render>> {
  let result!: ReturnType<typeof render>;
  await act(async () => { result = render(<RunTab runs={runs} sessionId="chat-1" title="Fix the widget" />); });
  return result;
}

function phases(status: SessionView['session']['status'] = 'executing'): SessionView {
  return makeView({ status, unit_ix: 1, workflow_id: 'mcp-server' }, [
    makeUnit({ ord: 0, stage: 'recon', status: 'done' }),
    makeUnit({ ord: 1, stage: 'build', status: 'distributed', assigned_cli: 'claude' }),
    makeUnit({ ord: 2, stage: 'review', assigned_cli: 'codex' }),
  ]);
}

describe('RunTab', () => {
  it.each([
    { ask: true, done: true, byPerson: false, reason: 'ask_turn_orphaned', saved: true },
    { ask: false, done: true, byPerson: false, reason: 'ask_turn_orphaned', saved: false },
    { ask: true, done: false, byPerson: false, reason: 'ask_turn_orphaned', saved: false, restart: true },
    { ask: true, done: true, byPerson: true, reason: 'ask_turn_orphaned', saved: false },
    { ask: true, done: true, byPerson: false, reason: 'cancelled_by_operator', saved: false },
  ])('restart at a completed chat turn only, $ask $done $byPerson $reason', async ({ ask, done, byPerson, reason, saved, restart = false }) => {
    const id = 'restored-answer';
    const view = makeView({ id, status: 'cancelled', ...(ask ? { ask_path: true } : {}) }, [
      makeUnit({ status: done ? 'done' : 'distributed', role: 'neutral', catalog: 'understand' }),
    ]);
    vi.spyOn(useProvenanceStore.getState(), 'load').mockImplementation(() => {});
    useProvenanceStore.setState({
      endedDone: { [id]: true },
      cancelStories: { [id]: { stop: { reason, byPerson }, rejected: null, rejectNote: null, sendBackNote: null, engineTimedOut: false } },
    });
    await tab([view]);
    openSection('now');
    expect(screen.getByTestId('run-tab-pill')).toHaveTextContent(saved ? 'Answered' : restart ? 'Ended' : 'Cancelled');
    if (saved) {
      expect(screen.getByTestId('run-tab-status')).toHaveTextContent('reply was saved');
      expect(screen.queryByTestId('run-tab-story')).toBeNull();
    } else if (restart) {
      // The audited restart cleanup of a turn that had not answered is not a Stop: the panel says what it was.
      expect(screen.getByTestId('run-tab-status')).toHaveTextContent('Ended by the restart before it answered');
      expect(screen.getByTestId('run-tab-status')).not.toHaveTextContent('Cancelled');
    } else expect(screen.getByTestId('run-tab-status')).toHaveTextContent('Cancelled');
    expect(screen.queryByTestId('run-tab-stop')).toBeNull();
    useProvenanceStore.setState({ endedDone: {}, cancelStories: {} });
  });

  function bugPlan(fixDone = false, plan = true): SessionView {
    const view = makeView({ status: 'awaiting_human', unit_ix: 0 }, [
      makeUnit({ ord: 2, phase_ref: 'fix', role: 'creator', assigned_cli: 'claude', status: fixDone ? 'done' : 'pending' }),
      makeUnit({ ord: 0, phase_ref: 'triage', role: 'neutral', assigned_cli: 'codex' }),
      makeUnit({ ord: 1, phase_ref: 'reproduce', role: 'neutral', assigned_cli: 'codex' }),
      makeUnit({ ord: 3, phase_ref: 'verify', role: 'evaluator', assigned_cli: 'codex' }),
    ]);
    setCachedRoster([
      { key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true },
      { key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true },
    ]);
    const id = view.session.id;
    useGateStore.setState({ gates: { [id]: { runId: id, ord: 0, prompt: plan ? 'Approve plan rev 1' : 'Check this step', gateKind: plan ? 'plan_approval' : 'unit_review', lifecycle: 'open', receivedAt: 1 } } });
    return view;
  }

  it('describes an answer and its reviewer without claiming a build or a push', async () => {
    const view = bugPlan();
    view.units = [
      makeUnit({ ord: 1, phase_ref: 'notes', catalog: 'understand', role: 'neutral', assigned_cli: 'claude', status: 'done' }),
      makeUnit({ ord: 2, phase_ref: 'check', catalog: 'critique', role: 'evaluator', assigned_cli: 'codex', status: 'done' }),
    ];
    await tab([view]);
    expect(screen.getByTestId('run-tab-glance-helpers')).toHaveTextContent('Claude Code answered · Codex reviewed');
    expect(screen.getByTestId('run-tab-glance-changes')).toHaveTextContent('Read-only');
  });

  it('a plan gate names pending creators as builds and neutral/checking seats as reviews', async () => {
    await tab([bugPlan()]);
    expect(screen.getByTestId('run-tab-glance-helpers').textContent).toBe('Claude Code builds · Codex reviews');
    expect(screen.getByTestId('run-tab-glance-helpers')).not.toHaveTextContent('built it');
  });

  it('a seat built it only when all its making units are done', async () => {
    await tab([bugPlan(true)]);
    expect(screen.getByTestId('run-tab-glance-helpers').textContent).toBe('Claude Code built it · Codex reviews');
  });

  it('plan approval progress waits for approval before counting steps', async () => {
    await tab([bugPlan()]);
    expect(screen.getByTestId('run-tab-glance-progress').textContent).toBe('Waiting for your plan approval');
    expect(screen.getByTestId('run-tab-glance-progress')).not.toHaveTextContent(/Step \d+ of/);
  });

  it('Progress says the answer is queued or being sent, not that the plan still waits', async () => {
    const view = bugPlan();
    const id = view.session.id;
    useUndoQueue.setState({ pending: [{ id: 1, verb: 'approve', keys: [`gate:${id}`], origin: null, runIds: [id], label: null, amend: null, preview: '', queuedAt: Date.now(), dueAt: Date.now() + 10_000 }], results: [] });
    await tab([view]);
    expect(screen.getByTestId('run-tab-glance-progress').textContent).toBe('Your answer is queued');
    expect(screen.getByTestId('run-tab-glance-progress')).not.toHaveTextContent(/Waiting for your plan approval/);
    cleanup();
    useUndoQueue.setState({ pending: [], results: [] });
    await tab([view]);
    expect(screen.getByTestId('run-tab-glance-progress').textContent).toBe('Waiting for your plan approval');
  });

  it('a non-plan gate keeps step progress', async () => {
    await tab([bugPlan(false, false)]);
    expect(screen.getByTestId('run-tab-glance-progress')).toHaveTextContent(/Step 1 of 4/);
  });

  it('shows the empty session without a picker', async () => {
    await tab([]);
    expect(screen.getByTestId('run-tab-empty')).toHaveTextContent('No run in this session yet.');
    expect(screen.queryByTestId('run-tab')).toBeNull();
    expect(screen.queryByTestId('run-tab-run-pick')).toBeNull();
  });

  it('chooses the newest live run over a newer finished run, and lists every run by title', async () => {
    await tab([
      makeView({ id: 'old', problem: 'Old work' }),
      makeView({ id: 'live', problem: 'Live work', status: 'awaiting_human' }),
      makeView({ id: 'finished', problem: 'Finished work', status: 'completed' }),
    ]);
    expect(screen.getByTestId('run-tab')).toHaveAttribute('data-run-id', 'live');
    expect(screen.getByRole('combobox', { name: 'Which run' })).toHaveValue('live');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Old work', 'Live work', 'Finished work']);
    fireEvent.change(screen.getByTestId('run-tab-run-pick'), { target: { value: 'finished' } });
    expect(screen.getByTestId('run-tab')).toHaveAttribute('data-run-id', 'finished');
    expect(screen.getByTestId('run-tab-workflow')).toHaveTextContent('Finished');
    expect(screen.queryByTestId('run-tab-stop')).toBeNull();
  });

  it('chooses the newest run when all runs are terminal', async () => {
    await tab([makeView({ id: 'old', status: 'completed' }), makeView({ id: 'new', status: 'failed' })]);
    expect(screen.getByTestId('run-tab')).toHaveAttribute('data-run-id', 'new');
  });

  it('omits the picker for one run and renders workflow, status and repo', async () => {
    await tab([makeView({ workflow_id: 'mcp-server', repo_ref: 'repo:widget' })]);
    expect(screen.queryByTestId('run-tab-run-pick')).toBeNull();
    expect(screen.getByTestId('run-tab-workflow')).toHaveTextContent('MCP server Working');
    expect(screen.getByTestId('run-tab-repo').querySelector('code')).toHaveTextContent('repo:widget');
  });

  it.each([null, '', '   '])('omits an empty repo ref (%s)', async (repo_ref) => {
    await tab([makeView({ repo_ref })]);
    expect(screen.queryByTestId('run-tab-repo')).toBeNull();
  });

  it('marks only the first running phase as now and shows done steps with a check', async () => {
    await tab([phases()]);
    const rows = screen.getAllByTestId('run-tab-phase');
    expect(rows.map((row) => row.getAttribute('data-state'))).toEqual(['done', 'running', 'todo']);
    expect(rows[0]).toHaveTextContent('✓');
    expect(rows[1]).toHaveAttribute('data-current', 'true');
    expect(rows[1]).toHaveTextContent('now');
    expect(rows.filter((row) => row.getAttribute('data-current') === 'true')).toHaveLength(1);
  });

  it('crew#1042: a run the shared held set holds waits on you: the status line, the plan and the workflow pill, and back when the hold clears', async () => {
    const run = phases();
    await tab([run]);
    expect(screen.getAllByTestId('run-tab-phase')[1]).toHaveTextContent('now');
    expect(screen.getByTestId('run-tab-status')).not.toHaveTextContent('Waiting on you');
    act(() => useHeldRuns.getState().setHeld(new Set([run.session.id])));
    expect(screen.getAllByTestId('run-tab-phase')[1]).toHaveTextContent('waiting on you');
    expect(screen.getAllByTestId('run-tab-phase')[1]).not.toHaveTextContent('now');
    expect(screen.getByTestId('run-tab-status')).toHaveTextContent('Waiting on you — see Needs you');
    expect(screen.getByTestId('run-tab-workflow')).toHaveTextContent('Waiting on you');
    act(() => useHeldRuns.getState().setHeld(new Set()));
    expect(screen.getAllByTestId('run-tab-phase')[1]).toHaveTextContent('now');
    expect(screen.getByTestId('run-tab-status')).not.toHaveTextContent('Waiting on you');
  });

  it('uses the first todo phase when a live run has no running phase', async () => {
    await tab([phases('awaiting_human')]);
    expect(screen.getAllByTestId('run-tab-phase')[1]).toHaveAttribute('data-current', 'true');
  });

  it('never marks an unfinished phase as now in a terminal run', async () => {
    await tab([phases('completed')]);
    expect(screen.getAllByTestId('run-tab-phase').every((row) => row.getAttribute('data-current') === 'false')).toBe(true);
  });

  it('shows checked phases with a check and prefers the first of multiple running phases', async () => {
    const view = phases();
    const chain = chainFromUnits(view);
    chain.steps[0]!.state = 'checked';
    chain.steps[2]!.state = 'running';
    vi.spyOn(chainLine, 'useRunChain').mockReturnValue({ chain, teamError: null, retry: vi.fn() });
    await tab([view]);
    const rows = screen.getAllByTestId('run-tab-phase');
    expect(rows[0]).toHaveAttribute('data-state', 'checked');
    expect(rows[0]).toHaveTextContent('✓');
    expect(rows[1]).toHaveAttribute('data-current', 'true');
    expect(rows[2]).toHaveAttribute('data-current', 'false');
  });

  it('says when phases and agents are absent', async () => {
    await tab();
    expect(screen.getByTestId('run-tab-phases')).toHaveTextContent('No phases yet.');
    expect(screen.getByTestId('run-tab-agents')).toHaveTextContent('No helper has been assigned yet.');
  });

  it('dedupes agents, uses roster names, aggregates roles and opens a helper sheet', async () => {
    await tab([makeView({}, [
      makeUnit({ ord: 0, assigned_cli: 'claude' }),
      makeUnit({ ord: 1, assigned_cli: 'claude', role: 'evaluator' }),
      makeUnit({ ord: 2, assigned_cli: 'codex' }),
      makeUnit({ ord: 3, assigned_cli: 'reviewer', stage: 'review' }),
      makeUnit({ ord: 4, assigned_cli: '' }),
      makeUnit({ ord: 5, assigned_cli: ' ' }),
    ])]);
    openSection('agents');
    const rows = screen.getAllByTestId('run-tab-agent');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute('data-cli', 'claude');
    expect(rows[0]).toHaveTextContent('Claude Code reviews');
    expect(rows[1]).toHaveTextContent('codex builds');
    expect(rows[2]).toHaveTextContent('reviewer reviews');
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Claude Code' }));
    expect(sheets.useSheets.getState().open?.ref).toEqual({ kind: 'helper', runId: 'run-1', cli: 'claude' });
  });

  it.each([['reviewer'], ['JUDGE'], ['evaluation']])('recognizes the %s role as reviews', async (role) => {
    await tab([makeView({}, [Object.assign(makeUnit({ assigned_cli: 'claude' }), { role })])]);
    expect(screen.getByTestId('run-tab-agent')).toHaveTextContent('reviews');
  });

  it.each([[12.345, '$12.35'], [0, '$0.00'], [undefined, 'Not reported'], [NaN, 'Not reported'], [Infinity, 'Not reported'], ['12', 'Not reported']])('renders spend %s as %s', async (cost, words) => {
    const view = makeView();
    Object.assign(view.session, { cost_usd: cost });
    await tab([view]);
    expect(screen.getByTestId('run-tab-spend')).toHaveTextContent(words as string);
  });

  // W19 v2: a finished suite-health job whose separate QE ledger is empty. The bodies come from crew's real route
  // (tests/fixtures/suite-ledger-acceptance.json, made by crew's tests/suite-checks-acceptance-route.test.ts); only
  // the one field a case is about is changed here, on a copy.
  describe('a finished job with an empty separate QE ledger', () => {
    const NOTICE = 'The job completed.';
    type Body = { runId: string; gate: Record<string, unknown>; summary: Record<string, unknown> };
    const body = (name: 'flagged' | 'requiresQe' | 'negativeVerdict', change?: (b: Body) => void): RunAcceptanceView => {
      const b = structuredClone(ledgerFixture[name]) as unknown as Body;
      change?.(b);
      return b as unknown as RunAcceptanceView;
    };
    const finished = (): SessionView => makeView({ id: 'run-suite-1', status: 'completed', unit_ix: 1 }, [
      makeUnit({ id: 'run-suite-1:verify', ord: 1, stage: 'test', status: 'done', assigned_cli: 'codex' }),
    ]);
    const REASON = 'QE ledger at /work/evidence/.wicked-qe records no verdict (missing ⇒ deny)';
    async function checks(read: RunAcceptanceView, runs: SessionView[] = [finished()]): Promise<HTMLElement> {
      vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue(read);
      await tab(runs);
      openSection('checks');
      return screen.getAllByTestId('run-panel-section').find((x) => x.dataset['section'] === 'checks')!;
    }
    const label = (c: HTMLElement): string => within(c).getByTestId('run-panel-summary').textContent ?? '';
    const overrideFloor = (view: SessionView): void => {
      Object.assign(view.session, { assurance: { mode: 'full', required: ['distinct_evaluator', 'judge'], floorOverrides: [{ at: 1, by: 'local (human)', note: 'base red',
        floorOverride: { layer: 'repo_checks', resultId: 'run-suite-1:unit-1:attempt-0:repo_checks', ord: 1, attempt: 0, label: 'floor overridden by operator' } }] } });
      useRunEventStore.setState({ byRun: { 'run-suite-1': [{ type: 'repoChecksEvaluated', session: 'run-suite-1', ord: 1, attempt: 0, passed: false, criterion: '', skipped: [],
        checks: [{ name: 'test', argv: [], source: '', exitCode: 1, timedOut: false, spawnError: null, durationMs: 1, stdoutTail: '', stderrTail: '', classification: 'base_red_unseparated', preExisting: [], regressions: [], failureIds: [] }] }] } });
    };

    it('says "No QE verdict", keeps crew’s own reason under details, and never says Passed', async () => {
      const c = await checks(body('flagged'));
      expect(label(c)).toBe('No QE verdict');
      expect(within(c).getByTestId('run-tab-acceptance')).toHaveTextContent(NOTICE);
      expect(within(c).getByText('QE ledger details')).toBeInTheDocument();
      expect(within(c).getByText(REASON)).toBeInTheDocument();
      expect(c.textContent).not.toMatch(/passed/i);
    });

    it.each([
      ['"No QE verdict" when one is required and missing (the same job, original body)', 'requiresQe', 'No QE verdict'],
      ['"Not passed" when a negative verdict is recorded', 'negativeVerdict', 'Not passed'],
    ] as const)('says %s', async (_name, which, word) => {
      const c = await checks(body(which));
      expect(label(c)).toBe(word);
      expect(within(c).queryByText('QE ledger details')).toBeNull();
      expect(c.textContent).not.toContain(NOTICE);
    });

    it('shows nothing of the notice when the read is for another job', async () => {
      const c = await checks(body('flagged', (b) => { b.runId = 'run-elsewhere'; }));
      expect(label(c)).toBe('No QE verdict');
      expect(within(c).queryByText('QE ledger details')).toBeNull();
      expect(c.textContent).not.toContain(NOTICE);
    });

    it('does not use an older completed read once the job is running or waiting again', async () => {
      const waiting = makeView({ id: 'run-suite-1', status: 'awaiting_human', unit_ix: 1 }, [makeUnit({ id: 'run-suite-1:verify', ord: 1, stage: 'test', status: 'done', assigned_cli: 'codex' })]);
      useGateStore.setState({ gates: { 'run-suite-1': { runId: 'run-suite-1', ord: 2, gateKind: 'deliver', prompt: 'Deliver?', lifecycle: 'open', receivedAt: 1 } } });
      const c = await checks(body('flagged'), [waiting]);
      expect(label(c)).not.toBe('No QE verdict');
      expect(within(c).queryByText('QE ledger details')).toBeNull();
      expect(c.textContent).not.toContain(NOTICE);
    });

    it('does not use the notice on a step that did not pass', async () => {
      const view = makeView({ id: 'run-suite-1', status: 'awaiting_human', unit_ix: 1 }, [
        makeUnit({ id: 'run-suite-1:verify', ord: 1, stage: 'test', status: 'rejected', role: 'evaluator', assigned_cli: 'codex' }),
      ]);
      useGateStore.setState({ gates: { 'run-suite-1': { runId: 'run-suite-1', ord: 1, gateKind: 'escalation', prompt: 'Unit 1 verdict is NOT PASS', lifecycle: 'open', receivedAt: 1 } } });
      const c = await checks(body('flagged'), [view]);
      expect(label(c)).toBe('Not passed');
      expect(within(c).getByTestId('run-tab-acceptance')).toHaveTextContent('Step 1 did not pass.');
      expect(c.textContent).not.toContain(NOTICE);
      expect(within(c).queryByText('QE ledger details')).toBeNull();
    });

    it('does not use the notice when the gate says satisfied', async () => {
      const c = await checks(body('flagged', (b) => { b.gate['satisfied'] = true; b.summary['satisfied'] = true; }));
      expect(label(c)).not.toBe('No QE verdict');
      expect(within(c).queryByText('QE ledger details')).toBeNull();
      expect(c.textContent).not.toContain(NOTICE);
    });

    it('does not use the notice when the read names a verdict', async () => {
      const c = await checks(body('flagged', (b) => { b.gate['verdict'] = 'FAIL'; }));
      expect(label(c)).toBe('Not passed');
      expect(c.textContent).not.toContain(NOTICE);
    });

    it.each([
      ['no reason', (b: Body) => { delete b.gate['reason']; }],
      ['a reason that is not text', (b: Body) => { b.gate['reason'] = 42; }],
      ['an empty reason', (b: Body) => { b.gate['reason'] = ''; }],
    ])('does not break the pane with %s', async (_name, change) => {
      const c = await checks(body('flagged', change));
      expect(label(c)).toBe('No QE verdict');
      expect(within(c).getByTestId('run-tab-acceptance')).toHaveTextContent(NOTICE);
      expect(within(c).queryByText('QE ledger details')).toBeNull();
    });

    it('a check the person overrode says so, with its override line, and crew’s reason', async () => {
      const view = finished();
      overrideFloor(view);
      const c = await checks(body('flagged'), [view]);
      // Nothing else failed and no QE run judged: the recorded override is what is known.
      expect(label(c)).toBe('Overridden by you');
      expect(within(c).getByTestId('run-tab-overridden')).toHaveTextContent('Overridden by you: test failed on this change and its base.');
      expect(within(c).getByTestId('run-tab-acceptance')).toHaveTextContent(NOTICE);
      expect(within(c).getByText(REASON)).toBeInTheDocument();
    });

    it('a tool check the person overrode says so, with its line', async () => {
      const view = finished();
      Object.assign(view.session, { assurance: { mode: 'full', required: ['distinct_evaluator', 'judge'], floorOverrides: [{ by: 'local (human)', at: 1, note: 'known flaky check',
        floorOverride: { layer: 'tool_check', resultId: 'run-suite-1:unit-1:attempt-0:tool_check', ord: 1, attempt: 0, tree: null, label: 'tool check overridden by operator' } }] } });
      const c = await checks(body('flagged'), [view]);
      expect(label(c)).toBe('Overridden by you');
      expect(within(c).getByTestId('run-tab-tool-check-overridden')).toHaveTextContent('Tool check overridden by operator');
      expect(within(c).getByTestId('run-tab-acceptance')).toHaveTextContent(NOTICE);
    });
  });

  it('renders a string acceptance summary, and a structured summary’s line (DES-CHAT-NATIVE-RUN: nothing the thread used to say is lost)', async () => {
    const acceptance = { runId: 'run-1', summary: 'All checks passed.' } as unknown as RunAcceptanceView;
    useRunAcceptanceStore.setState({ byRun: { 'run-1': acceptance } });
    // The open panel reads the checks itself, for a job still going too.
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue(acceptance);
    await tab();
    expect(screen.getByTestId('run-tab-acceptance')).toHaveTextContent('All checks passed.');
    act(() => useRunAcceptanceStore.setState({ byRun: { 'run-1': { ...acceptance, summary: { required: true, satisfied: true, line: 'Checked', walkthrough: null } } } }));
    expect(screen.getByTestId('run-tab-acceptance')).toHaveTextContent('Checked');
  });

  it.each([false, true])('shows the rejected step even with a satisfied acceptance summary (QE required %s)', async (required) => {
    const view = makeView({ status: 'awaiting_human', unit_ix: 1 }, [
      makeUnit({ id: 'run-1:map', ord: 1, status: 'done' }),
      makeUnit({ id: 'run-1:check', ord: 2, stage: 'review', status: 'rejected', role: 'evaluator', assigned_cli: 'claude~1' }),
    ]);
    useGateStore.setState({ gates: { 'run-1': { runId: 'run-1', ord: 2, gateKind: 'escalation', prompt: 'Unit 2 verdict is NOT PASS', lifecycle: 'open', receivedAt: 1 } } });
    const line = required ? 'All acceptance checks passed.' : 'No acceptance evidence was required.';
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue({
      runId: 'run-1', summary: { required, satisfied: true, line, walkthrough: null },
    } as unknown as RunAcceptanceView);
    await tab([view]);
    openSection('checks');
    const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
    expect(within(checks).getByTestId('run-panel-summary')).toHaveTextContent('Not passed');
    expect(within(checks).getByTestId('run-tab-acceptance')).toHaveTextContent('Step 2 did not pass.');
    expect(within(checks).queryByText(line)).toBeNull();
  });

  it.each([
    { status: 'awaiting_human', cursor: 0, gateOrd: 3, blocked: false },
    { status: 'awaiting_human', cursor: 1, gateOrd: null, blocked: false },
    { status: 'awaiting_human', cursor: 0, gateOrd: null, blocked: true },
    { status: 'executing', cursor: 1, gateOrd: null, blocked: false },
  ] as const)('uses the current gate or cursor for a rejected step ($status, cursor $cursor, gate $gateOrd)', async ({ status, cursor, gateOrd, blocked }) => {
    const view = makeView({ status, unit_ix: cursor }, [
      makeUnit({ id: 'run-1:check', ord: 2, status: 'rejected' }),
      makeUnit({ id: 'run-1:deliver', ord: 3, status: 'done' }),
    ]);
    if (gateOrd !== null) useGateStore.setState({ gates: { 'run-1': {
      runId: 'run-1', ord: gateOrd, gateKind: 'terminal', prompt: 'Finish?', lifecycle: 'open', receivedAt: 1,
    } } });
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue({
      runId: 'run-1', summary: { required: true, satisfied: true, line: 'QE passed.', walkthrough: null },
    } as unknown as RunAcceptanceView);
    await tab([view]);
    await act(async () => { openSection('checks'); });
    expect(screen.getByTestId('run-tab-acceptance')).toHaveTextContent(blocked ? 'Step 2 did not pass.' : 'QE passed.');
  });

  it('keeps a failed QE summary visible alongside the blocked step', async () => {
    const view = makeView({ status: 'awaiting_human', unit_ix: 0 }, [makeUnit({ id: 'run-1:check', ord: 2, status: 'rejected' })]);
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue({
      runId: 'run-1', summary: { required: true, satisfied: false, line: 'Not accepted yet: QE FAIL.', walkthrough: null },
    } as unknown as RunAcceptanceView);
    await tab([view]);
    await act(async () => { openSection('checks'); });
    expect(screen.getByTestId('run-tab-acceptance')).toHaveTextContent('Step 2 did not pass. Not accepted yet: QE FAIL.');
  });

  it('labels a recorded QE failure from before the active retry', async () => {
    const verify = makeUnit({ ord: 2, id: 'run-1:verify', status: 'pending' });
    const view = makeView({ status: 'executing', unit_ix: 0 }, [verify]);
    const started = Date.parse('2026-12-20T20:30:00Z');
    vi.mocked(client.api.getRunEvents).mockResolvedValueOnce({
      events: [{ type: 'unitDispatched', session: 'run-1', ord: 2, ts: started, attempt: 4 }] as never,
    });
    const acceptance = {
      runId: 'run-1',
      gate: { required: true, satisfied: false, verdict: 'FAIL', runStatus: 'failed', reason: 'Earlier verdict' },
      acceptance: { verdict: { createdAt: '2026-12-20T20:20:00Z' } },
      summary: { required: true, satisfied: false, line: 'Not accepted yet: QE FAIL.', walkthrough: null },
    };
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue(acceptance);
    await tab([view]);
    await act(async () => { openSection('checks'); });
    const checks = screen.getAllByTestId('run-panel-section').find((section) => section.dataset['section'] === 'checks')!;
    expect(within(checks).getByTestId('run-panel-summary')).toHaveTextContent('Earlier QE result');
    expect(within(checks).getByTestId('run-tab-acceptance')).toHaveTextContent('An earlier QE check recorded FAIL. The current step is running.');
  });

  it('rig 0.15.8: a floor the operator overrode reads "Overridden by you", never "Passed" — the deliver card\'s words', async () => {
    const view = makeView({ status: 'awaiting_human' }, [makeUnit({ ord: 2, stage: 'build', status: 'done', assigned_cli: 'claude' })]);
    Object.assign(view.session, { assurance: { mode: 'full', required: ['qe_acceptance'], floorOverrides: [{ at: 1, by: 'local (human)', note: 'base red',
      floorOverride: { layer: 'repo_checks', resultId: 'run-1:unit-2:attempt-0:repo_checks', ord: 2, attempt: 0, label: 'floor overridden by operator' } }] } });
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'repoChecksEvaluated', session: 'run-1', ord: 2, attempt: 0, passed: false, criterion: '', skipped: [],
      checks: [{ name: 'test', argv: [], source: '', exitCode: 1, timedOut: false, spawnError: null, durationMs: 1, stdoutTail: '', stderrTail: '', classification: 'base_red_unseparated', preExisting: [], regressions: [], failureIds: [] }] }] } });
    useRunAcceptanceStore.setState({ byRun: { 'run-1': { runId: 'run-1', summary: { required: true, satisfied: true, line: 'Accepted: the checks this run had to pass have passed.', walkthrough: null } } as unknown as RunAcceptanceView } });
    await tab([view]);
    openSection('checks');
    const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
    expect(within(checks).getByTestId('run-panel-summary')).toHaveTextContent('Overridden by you');
    expect(within(checks).getByTestId('run-tab-overridden')).toHaveTextContent('Overridden by you: test failed on this change and its base.');
    expect(within(checks).queryByTestId('run-tab-acceptance')).toBeNull();
    expect(within(checks).getByTestId('run-panel-summary').textContent).not.toBe('Passed');
    // a required acceptance that has not passed leads over the override (pr-xreview #899)
    act(() => useRunAcceptanceStore.setState({ byRun: { 'run-1': { runId: 'run-1', summary: { required: true, satisfied: false, line: 'Not accepted yet: QE FAIL.', walkthrough: null } } as unknown as RunAcceptanceView } }));
    expect(within(checks).getByTestId('run-panel-summary')).toHaveTextContent('Not passed');
    expect(within(checks).getByTestId('run-tab-acceptance')).toHaveTextContent('Not accepted yet: QE FAIL.');
    expect(within(checks).getByTestId('run-tab-overridden')).toBeTruthy();
  });

  it.each([
    ['nothing ran', { ran: [], skipped: [] }, 'Nothing verified'],
    ['nothing ran and the distinct evaluator was skipped', { ran: [], skipped: [{ instrument: 'distinct_evaluator', reason: 'no_distinct_seat', detail: null }] }, 'Nothing verified'],
    ['the judge was skipped under reduced assurance', { mode: 'reduced', ran: ['repo_checks'], skipped: [{ instrument: 'judge', reason: 'reduced_assurance', detail: null }] }, 'Judge skipped (reduced assurance)'],
    ['no distinct judge seat', { ran: ['repo_checks'], skipped: [{ instrument: 'judge', reason: 'no_distinct_seat', detail: null }] }, 'No judge ran'],
    ['a judge on another seat ran', { ran: ['judge'], skipped: [], judge: 'codex' }, 'Passed'],
  ])('studio#1348: a passed acceptance where %s is summed up from the receipt, not as "Passed" by default', async (_what, over, word) => {
    vi.spyOn(client.api, 'getWatch').mockResolvedValue({ findings: [], coverage: [{ entry_id: 'scope', state: 'checked' }] });
    // The receipt as the engine's gateEvaluated carries it (the rule-verdict fixture below; core assurance receipt).
    const assurance = { mode: 'full', required: ['judge'], creator: 'pi', evaluator: null, judge: null, tree: 't', attempt: 1, ...over };
    const view = makeView({ status: 'completed' }, [makeUnit({ ord: 2, stage: 'review', status: 'done', assigned_cli: 'pi' })]);
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'gateEvaluated', session: 'run-1', ord: 2, ts: 1, combined: true, denial: null, assurance }] as never } });
    // A finished run reads crew's acceptance (`GET /runs/:id/acceptance`): it passed.
    vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue({ runId: 'run-1', summary: { required: true, satisfied: true, line: 'Accepted: the checks this run had to pass have passed.', walkthrough: null } } as unknown as RunAcceptanceView);
    await tab([view]);
    openSection('checks');
    const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
    expect((await within(checks).findByTestId('run-panel-summary')).textContent).toBe(word);
  });

  it('shows the exported orphan warning only while the event trail says it is orphaned', async () => {
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'runOrphaned', session: 'run-1', ord: 1, ts: 123 }] } });
    await tab();
    expect(screen.getByTestId('run-tab-orphaned')).toHaveTextContent(ORPHANED_LINE);
    expect(screen.getByTestId('run-tab-orphaned')).toHaveAttribute('role', 'status');
    act(() => useRunEventStore.setState({ byRun: { 'run-1': [] } }));
    expect(screen.queryByTestId('run-tab-orphaned')).toBeNull();
  });

  it('shows the stranded warning for a completed delivery', async () => {
    await tab([makeView({ status: 'completed', delivery: 'stranded' })]);
    expect(screen.getByTestId('run-tab-stranded')).toHaveTextContent('Nobody has taken this work yet: its delivery card is in the thread.');
    expect(screen.getByTestId('run-tab-stranded')).toHaveAttribute('role', 'status');
  });

  it('holds what the ⋯ sheet held: its steps fold mounts on first open, in the panel (no sheet opens)', async () => {
    await tab([phases()]);
    expect(screen.queryByTestId('sheet-steps')).toBeNull();
    const item = screen.getAllByTestId('run-panel-item-toggle').find((t) => t.dataset['item'] === 'steps')!;
    expect(item).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(item);
    expect(item).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('sheet-step-row')).toHaveLength(3);
    expect(sheets.useSheets.getState().open).toBeNull();
  });

  it('keeps going without stopping, and calls stopRun only on confirmation', async () => {
    const stop = vi.spyOn(sheets, 'stopRun').mockImplementation((ids) => {
      sheets.useSheets.setState({ stopping: { [ids[0]!]: 1 } });
      return 1;
    });
    await tab();
    fireEvent.click(screen.getByTestId('run-tab-stop'));
    expect(screen.getByTestId('run-tab-stop-confirm-row')).toBeInTheDocument();
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('run-tab-stop-keep'));
    expect(screen.queryByTestId('run-tab-stop-confirm-row')).toBeNull();
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('run-tab-stop'));
    fireEvent.click(screen.getByTestId('run-tab-stop-confirm'));
    expect(stop).toHaveBeenCalledExactlyOnceWith(['run-1'], '“Fix the widget”');
    expect(screen.queryByTestId('run-tab-stop-confirm-row')).toBeNull();
    expect(screen.getByTestId('run-tab-stop')).toBeDisabled();
    expect(screen.getByTestId('run-tab-stop')).toHaveTextContent('Stopping…');
  });

  it('discards a confirmation when the run picker changes', async () => {
    await tab([makeView({ id: 'one' }), makeView({ id: 'two' })]);
    fireEvent.click(screen.getByTestId('run-tab-stop'));
    fireEvent.change(screen.getByTestId('run-tab-run-pick'), { target: { value: 'one' } });
    expect(screen.queryByTestId('run-tab-stop-confirm-row')).toBeNull();
  });

  it.each(['completed', 'cancelled', 'failed'] as const)('hides Stop for a %s run', async (status) => {
    await tab([makeView({ status })]);
    expect(screen.queryByTestId('run-tab-stop')).toBeNull();
  });

  it('always includes plain code text in tech details and wraps the code download', async () => {
    await tab([makeView({ base_commit: 'abc123', clis: ['claude', 'codex'], codebase_archive: {
      url: '/archive/run-1.zip', sha256: 'abc1234567890123', bytes: 1024, source: 'branch',
      tree: 'abc123', commit: 'abc123', created_at: 123, trigger: 'run_end',
    } })]);
    openSection('changes');
    expect(screen.getByTestId('run-tab-tech').querySelector('summary')).toHaveTextContent('Tech details');
    expect([...screen.getByTestId('run-tab-tech').querySelectorAll('code')].map((code) => code.textContent)).toEqual(['run-1', 'abc123', 'claude, codex']);
    expect(within(screen.getByTestId('run-tab-download')).getByRole('link', { name: 'Download code (.zip)' })).toHaveAttribute('download', 'run-1-codebase.zip');
  });

  it('falls back to the primary after the selected run disappears', async () => {
    const result = await tab([makeView({ id: 'one' }), makeView({ id: 'two' })]);
    fireEvent.change(screen.getByTestId('run-tab-run-pick'), { target: { value: 'one' } });
    await act(async () => result.rerender(<RunTab runs={[makeView({ id: 'two' })]} sessionId="chat-1" title="Fix the widget" />));
    expect(screen.getByTestId('run-tab')).toHaveAttribute('data-run-id', 'two');
    expect(screen.queryByTestId('run-tab-run-pick')).toBeNull();
  });
});

describe('RunRibbon', () => {
  it('summarizes the primary workflow, current phase, distinct agents and spend as plain text (the panel draws the button)', async () => {
    const view = phases();
    Object.assign(view.session, { cost_usd: 1.25 });
    view.units.push(makeUnit({ ord: 3, assigned_cli: 'claude' }));
    await act(async () => render(<RunRibbon runs={[view, makeView({ id: 'finished', status: 'completed' })]} />));
    const line = screen.getByTestId('run-ribbon-line');
    expect(line).toHaveTextContent('MCP server · Build · 2 helpers · $1.25');
    expect(line.tagName).toBe('SPAN');
  });

  it('uses the status without a current phase and omits unreported spend', async () => {
    await act(async () => render(<RunRibbon runs={[makeView({ status: 'completed', workflow_id: 'qe-author-tests' })]} />));
    expect(screen.getByTestId('run-ribbon-line').textContent).toBe('Write tests · Finished · 0 helpers');
  });

  it('uses the next todo phase of a live run', async () => {
    await act(async () => render(<RunRibbon runs={[phases('awaiting_human')]} />));
    expect(screen.getByTestId('run-ribbon-line')).toHaveTextContent('MCP server · Build · 2 helpers');
  });

  it('handles a session without runs', () => {
    render(<RunRibbon runs={[]} />);
    expect(screen.getByTestId('run-ribbon-line')).toHaveTextContent('No run in this session yet.');
  });
});

describe('(s4-ui-fix) the run\'s rule verdicts under Checks', () => {
  const rules = [
    { ruleId: 'A', status: 'kept', how: 'judge', reason: 'cited', ruleKey: 'k' },
    { ruleId: 'B', status: 'skipped', how: 'operator', reason: 'skipped by you: covered elsewhere', ruleKey: 'k' },
  ];
  const assurance = { mode: 'full', required: ['judge'], ran: ['judge', 'rule_check'], skipped: [], creator: 'pi', evaluator: 'claude', judge: 'codex', tree: 't', attempt: 1, rules };

  it('a live run whose rules hold was answered says them, "So far"', async () => {
    const view = makeView({ status: 'executing' }, [makeUnit({ ord: 2, stage: 'review', status: 'done', assigned_cli: 'claude' }), makeUnit({ ord: 3, stage: 'test', status: 'distributed', assigned_cli: 'codex' })]);
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'gateEvaluated', session: 'run-1', ord: 2, ts: 1, combined: true, denial: null, assurance }] as never } });
    await tab([view]);
    openSection('checks');
    const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
    expect(within(checks).getByTestId('run-tab-rules-line')).toHaveTextContent('So far, 2 rules checked: 1 kept, 0 broken, 0 not applicable, 1 skipped by the operator');
  });

  it('a failed run says them without "So far"', async () => {
    const view = makeView({ status: 'failed' }, [makeUnit({ ord: 2, stage: 'review', status: 'done', assigned_cli: 'claude' })]);
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'gateEvaluated', session: 'run-1', ord: 2, ts: 1, combined: true, denial: null, assurance }] as never } });
    await tab([view]);
    openSection('checks');
    const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
    expect(within(checks).getByTestId('run-tab-rules-line').textContent).toBe('2 rules checked: 1 kept, 0 broken, 0 not applicable, 1 skipped by the operator');
  });
});

it.each([
  ['fetch error', true, 'Acceptance passed, no record of what was checked', 'Couldn’t read what was checked on this run.'],
  ['lost', true, 'Acceptance passed, no record of what was checked', 'Watch coverage for this run is unavailable'],
  ['lost', false, 'Not passed', 'Watch coverage for this run is unavailable'],
  ['checked', false, 'Not passed', 'Watch evaluated 1 check.'],
  ['checked', true, 'Passed, no record of what was checked', 'Watch evaluated 1 check.'],
] as const)('Watch %s and recorded acceptance %s remain distinct', async (state, satisfied, verdict, coverage) => {
  const view = makeView({ status: 'completed' }, [makeUnit({ status: 'done' })]);
  const line = satisfied ? 'Acceptance tests passed.' : 'Acceptance tests failed.';
  vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue({ runId: 'run-1', summary: { required: true, satisfied, line, walkthrough: null } } as unknown as RunAcceptanceView);
  const lost = { entry_id: 'scope', state: 'not_checked' as const, reason: 'History unavailable', history_unavailable: true as const };
  const get = vi.spyOn(client.api, 'getWatch');
  if (state === 'fetch error') get.mockRejectedValue(new Error('Watch read failed'));
  else get.mockResolvedValue({ findings: [], coverage: state === 'lost' ? [lost] : [{ entry_id: 'scope', state: 'checked' }] });
  await tab([view]);
  openSection('checks');
  const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
  expect(within(checks).getByTestId('run-panel-summary').textContent).toBe(verdict);
  expect(within(checks).getByTestId('run-tab-acceptance')).toHaveTextContent(line);
  expect(within(checks).getByTestId('run-tab-coverage')).toHaveTextContent(coverage);
});

it.each([
  ['nothing yet', undefined], ['only live frames, the tail of the log', [{ type: 'sessionCompleted', session: 'x' }]],
])('says "no record of what was checked" only once the whole log was read (%s)', async (name, tail) => {
  vi.spyOn(client.api, 'getRunAcceptance').mockImplementation((runId) => Promise.resolve({ runId, summary: { required: true, satisfied: true, line: 'Acceptance tests passed.', walkthrough: null } } as unknown as RunAcceptanceView));
  vi.spyOn(client.api, 'getWatch').mockResolvedValue({ findings: [], coverage: [{ entry_id: 'scope', state: 'checked' }] });
  const summary = (): string | null => within(screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!).getByTestId('run-panel-summary').textContent;
  const open = async (id: string): Promise<void> => {
    useRunEventStore.setState({ byRun: tail === undefined ? {} : { [id]: tail as never } });
    await tab([makeView({ id, status: 'completed' }, [makeUnit({ session_id: id, status: 'done' })])]);
  };
  let answer!: (v: { events: never[] }) => void;
  vi.mocked(client.api.getRunEvents).mockReturnValueOnce(new Promise<{ events: never[] }>((r) => { answer = r; }) as never);
  await open(`read-${name.length}`);
  expect(summary()).toBe('Passed, loading what was checked…');
  await act(async () => { answer({ events: [] }); });
  expect(summary()).toBe('Passed, no record of what was checked');
  cleanup();
  vi.mocked(client.api.getRunEvents).mockRejectedValueOnce(new Error('no answer'));
  await open(`failed-${name.length}`);
  expect(summary()).toBe('Passed, what was checked could not be read');
});

it('(s4-ui-fix r3) a run whose store holds only live frames says the units\' persisted rule rows', async () => {
  const assurance = { mode: 'full', required: ['judge'], ran: ['judge', 'rule_check'], skipped: [], creator: 'pi', evaluator: 'claude', judge: 'codex', tree: 't', attempt: 1,
    rules: [{ ruleId: 'U', status: 'unchecked', how: 'none', reason: 'no judge could rule', ruleKey: 'k' }] };
  const review = { ...makeUnit({ ord: 2, stage: 'review', status: 'rejected', assigned_cli: 'claude' }), assurance };
  const view = makeView({ status: 'awaiting_human' }, [review as never]);
  useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'awaitingHuman', session: 'run-1', ord: 2, gateKind: 'escalation', prompt: 'x' }] as never } });
  await tab([view]);
  openSection('checks');
  const checks = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'checks')!;
  expect(within(checks).getByTestId('run-tab-rules-line')).toHaveTextContent('So far, 1 rule checked: 0 kept, 0 broken, 0 not applicable, 1 unchecked');
});

it('(s4-ui-fix r3) a completed run says its rules once, on the delivery receipt', async () => {
  const assurance = { mode: 'full', required: ['judge'], ran: ['judge', 'rule_check'], skipped: [], creator: 'pi', evaluator: 'claude', judge: 'codex', tree: 't', attempt: 1,
    rules: [{ ruleId: 'A', status: 'kept', how: 'judge', reason: 'cited', ruleKey: 'k' }] };
  const view = makeView({ status: 'completed' }, [makeUnit({ ord: 2, stage: 'review', status: 'done', assigned_cli: 'claude' })]);
  useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'gateEvaluated', session: 'run-1', ord: 2, ts: 1, combined: true, denial: null, assurance }] as never } });
  await tab([view]);
  openSection('checks');
  openSection('changes');
  expect(screen.queryByTestId('run-tab-rules')).toBeNull();
  expect(screen.getAllByTestId('assurance-rules-line')).toHaveLength(1);
});

it('studio#932: the Now pill says how long a running step has been silent', async () => {
  const v = phases();
  useRunEventStore.setState({ byRun: { [v.session.id]: [{ type: 'unitDispatched', session: v.session.id, ord: 1, ts: Date.now() - 19 * 60_000 } as never] } });
  await tab([v]);
  expect(screen.getByTestId('run-tab-pill')).toHaveTextContent('No output for 19 min');
});

describe('how this job went (crew’s counts, in the record section)', () => {
  it('is read only when the record is open, and stands beside what is there; an older crew leaves the section as it was', async () => {
    const view = makeView({ status: 'completed' });
    const read = vi.spyOn(client.api, 'getRun').mockResolvedValue({ run: { ...view, signals: { version: 1, lines: ['Took 12 minutes.'], empty: { tokens: 'not_recorded' } } } } as never);
    await tab([view]);
    expect(read).not.toHaveBeenCalled();
    openSection('record');
    const facts = await screen.findByTestId('run-signals');
    expect(screen.getByTestId('run-tab-record')).toContainElement(facts);
    expect(facts).toHaveTextContent('Took 12 minutes.');
    expect(facts).toHaveTextContent('Not recorded: tokens.');
    expect(screen.getByTestId('run-tab-tech')).toBeInTheDocument();

    cleanup();
    resetRunPanel();
    read.mockResolvedValue({ run: view } as never);
    await tab([view]);
    openSection('record');
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId('run-tab-record')).toBeInTheDocument();
    expect(screen.queryByTestId('run-signals')).toBeNull();
  });
});

describe('the run tab’s delivery receipt honours a result crew did not land', () => {
  const REFUSED = 'the draft did not meet the document floor: claims: 6 uncited-number — notes: /work/drafts/notes.json is missing';
  // live34: the same agent built and checked it (a fresh session of the same seat), so a passed decision reads "Accepted
  // on the creator's own seat" and an unknown one "Checked on the creator's own seat".
  const assurance = { mode: 'full', required: ['judge'], ran: ['judge'], skipped: [], creator: 'pi', evaluator: null, judge: 'pi', tree: 't', attempt: 1 };
  async function completed(session: Record<string, unknown>): Promise<HTMLElement> {
    const view = makeView({ status: 'completed', ...session } as never, [makeUnit({ ord: 2, stage: 'review', status: 'done', assigned_cli: 'claude' })]);
    useRunEventStore.setState({ byRun: { 'run-1': [{ type: 'gateEvaluated', session: 'run-1', ord: 2, ts: 1, combined: true, denial: null, assurance }] as never } });
    await tab([view]);
    openSection('changes');
    return screen.getByTestId('run-tab-delivery');
  }

  it('an unsaved draft (document check refused) gives no false assurance and shows the check’s safe words only', async () => {
    const box = await completed({ workflow_id: 'interactive-draft', landing_failed: { reason: REFUSED, at: 2 } });
    expect(within(box).getByTestId('run-tab-unsaved')).toHaveTextContent('The job finished, but the draft was not saved: it didn’t pass the document check. 6 statements give a figure without a source.');
    expect(within(box).getByTestId('run-tab-delivery-outcome')).toHaveTextContent(/^Finished, not saved$/);
    const receipt = within(box).getByTestId('run-tab-assurance');
    expect(receipt.textContent).not.toMatch(/accepted/i);
    expect(within(receipt).getByTestId('assurance-kind')).toHaveTextContent('Checked on the creator\'s own seat');
    expect(box.textContent).not.toContain('/work/');
    expect(box.textContent).not.toContain('document floor');
  });

  it('a successful document run (check passed and saved) keeps its assurance', async () => {
    const box = await completed({ workflow_id: 'interactive-draft' });
    expect(within(box).queryByTestId('run-tab-unsaved')).toBeNull();
    expect(within(within(box).getByTestId('run-tab-assurance')).getByTestId('assurance-kind')).toHaveTextContent('Accepted on the creator\'s own seat');
    expect(within(box).getByTestId('run-tab-delivery-outcome').textContent).toMatch(/^Finished/);
  });

  it('a successful non-document run is unchanged', async () => {
    const box = await completed({});
    expect(within(box).queryByTestId('run-tab-unsaved')).toBeNull();
    expect(within(within(box).getByTestId('run-tab-assurance')).getByTestId('assurance-kind')).toHaveTextContent('Accepted on the creator\'s own seat');
  });
});
