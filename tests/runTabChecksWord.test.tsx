// @vitest-environment jsdom
/**
 * The Run panel's "Checks and evidence" said "Not passed" for every acceptance answer that was not satisfied, also when
 * nothing had failed. The answers here have the shape a real Crew sends (tests/fixtures/run-acceptance-no-verdict.json);
 * a case changes only the field it is about.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent, RunAcceptanceView, SessionView } from '../src/api/types.js';
import * as client from '../src/api/client.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { RunTab } from '../src/components/session/RunTab.js';
import { useGateStore } from '../src/store/gates.js';
import { resetRunAcceptanceForTest, useRunAcceptanceStore } from '../src/store/runAcceptance.js';
import { useRunEventStore } from '../src/store/events.js';
import { resetRunPanel } from '../src/store/runPanel.js';
import recorded from './fixtures/run-acceptance-no-verdict.json';
import { makeUnit, makeView } from './factories.js';

type Body = { runId: string; acceptance: Record<string, unknown>; gate: Record<string, unknown>; summary: Record<string, unknown>; walkthrough?: unknown; conformance: Record<string, unknown> };
const answer = (change?: (b: Body) => void, from: 'noLedger' | 'noVerdict' = 'noVerdict'): RunAcceptanceView => {
  const b = structuredClone(recorded[from]) as unknown as Body;
  change?.(b);
  return b as unknown as RunAcceptanceView;
};
const settled = (verdict: 'PASS' | 'FAIL') => (b: Body): void => {
  const ok = verdict === 'PASS';
  Object.assign(b.acceptance, { ledgerVerdicts: 1, attributedVerdicts: 1, attribution: { kind: 'stamped' }, verdict: { id: 'v-1', verdict, reviewer: 'qe', reason: null, createdAt: '2026-12-20T20:20:00Z', qeRunId: 'q-1' } });
  Object.assign(b.gate, { verdict, runStatus: ok ? 'passed' : 'failed', satisfied: ok, reason: `${verdict} — verdict v-1 by qe` });
  Object.assign(b.summary, { satisfied: ok, line: ok ? 'Required acceptance checks passed.' : 'Not accepted yet: FAIL — verdict v-1 by qe' });
};
const reason = (text: string) => (b: Body): void => { b.gate['reason'] = text; b.summary['line'] = `Not accepted yet: ${text}`; };

type Status = SessionView['session']['status'];
const job = (status: Status, done: number, second = 'pending'): SessionView => makeView({ status, unit_ix: done }, [
  makeUnit({ id: 'run-1:build', ord: 1, stage: 'build', status: done > 0 ? 'done' : 'distributed', assigned_cli: 'claude' }),
  makeUnit({ id: 'run-1:check', ord: 2, stage: 'review', role: 'evaluator', status: second as never, assigned_cli: 'codex' }),
]);
const decided = (status: string, why: string, score: number | null = null): CoreEvent => ({
  type: 'qeAcceptanceDecided', session: 'run-1', seq: 5, ts: 5, ord: 2,
  qe: { status, basis: status === 'skipped' ? 'operator' : 'diff', score, threshold: 20, ord: 2, tree: null, reason: why, reasons: [] },
}) as unknown as CoreEvent;
const OFF = decided('skipped', "QE acceptance is off on this daemon (Settings: QE acceptance off, qeAcceptance: 'off')");
const WAIVED = decided('waived', 'waived: impact score 12 is at or below the waiver line 20', 12);
const REQUIRED = decided('required', 'required: impact score 55 above the waiver line 20', 55);
const gateFrame = (ord: number, combined: boolean, attempt = 0): CoreEvent => ({
  type: 'gateEvaluated', session: 'run-1', ord, attempt, combined, denial: combined ? null : { source: 'judge', reason: 'no', claimId: null, ruleIds: [], deniedTool: null, phase: 'check' },
  hasDeterministicFloor: true, deterministicPass: combined, evaluatorPolicies: [],
}) as unknown as CoreEvent;

const dispatched = (ord: number, attempt: number): CoreEvent => ({ type: 'unitDispatched', session: 'run-1', ord, attempt }) as unknown as CoreEvent;

let events: CoreEvent[] = [];
beforeEach(() => {
  resetRunPanel();
  events = [];
  useGateStore.setState({ gates: {}, approaching: {} });
  useRunEventStore.setState({ byRun: {} });
  resetRunAcceptanceForTest();
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] } as never);
  vi.spyOn(client.api, 'getRunEvents').mockImplementation(() => Promise.resolve({ events } as never));
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected transport read')));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function show(view: SessionView, read: RunAcceptanceView | Error, log: CoreEvent[] = []): Promise<HTMLElement> {
  events = log;
  useRunEventStore.setState({ byRun: { 'run-1': log } });
  const spy = vi.spyOn(client.api, 'getRunAcceptance');
  if (read instanceof Error) spy.mockRejectedValue(read); else spy.mockResolvedValue(read);
  await act(async () => { render(<RunTab runs={[view]} sessionId="chat-1" title="Fix the widget" />); });
  openChecks();
  return section();
}
const section = (): HTMLElement => screen.getAllByTestId('run-panel-section').find((x) => x.dataset['section'] === 'checks')!;
const openChecks = (): void => {
  const toggle = within(section()).getByTestId('run-panel-toggle');
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
};
const label = (): string => within(section()).getByTestId('run-panel-summary').textContent ?? '';
const line = (): string => within(section()).getByTestId('run-tab-acceptance').textContent ?? '';

describe('Checks and evidence: "Not passed" only when something did not pass', () => {
  it.each([
    ['running, QE owed', 'executing', [REQUIRED], 'No QE verdict yet', 'QE acceptance has no verdict for this job yet.'],
    ['running, the job does not say whether QE is owed', 'executing', [], 'No QE verdict yet', 'QE acceptance has no verdict for this job yet.'],
    ['waiting for a decision', 'awaiting_human', [REQUIRED], 'No QE verdict yet', 'QE acceptance has no verdict for this job yet.'],
    ['finished, QE owed', 'completed', [REQUIRED], 'No QE verdict', 'No QE verdict that counts for this job is recorded.'],
    ['finished, the job does not say', 'completed', [], 'No QE verdict', 'No QE verdict that counts for this job is recorded.'],
    ['stopped', 'cancelled', [REQUIRED], 'No QE verdict', 'No QE verdict that counts for this job is recorded.'],
    ['running, waived', 'executing', [WAIVED], 'QE acceptance not needed', 'This change didn’t need QE acceptance, so there is no QE verdict.'],
    ['finished, waived', 'completed', [WAIVED], 'QE acceptance not needed', 'This change didn’t need QE acceptance, so there is no QE verdict.'],
    ['running, off', 'executing', [OFF], 'QE acceptance off', 'QE acceptance is off for this job, so there is no QE verdict.'],
    ['finished, off', 'completed', [OFF], 'QE acceptance off', 'QE acceptance is off for this job, so there is no QE verdict.'],
    ['a waiver that was taken back', 'executing', [WAIVED, REQUIRED], 'No QE verdict yet', 'QE acceptance has no verdict for this job yet.'],
  ] as const)('%s', async (_name, status, log, word, sentence) => {
    for (const from of ['noLedger', 'noVerdict'] as const) {
      const c = await show(job(status, 1), answer(undefined, from), [...log]);
      expect(label()).toBe(word);
      expect(line()).toBe(sentence);
      // Crew's own line stays readable, folded; nothing on the panel says a check did not pass.
      expect(within(c).getByTestId('run-tab-acceptance-detail')).toHaveTextContent('Not accepted yet:');
      expect(c.textContent).not.toMatch(/not passed|did not pass/i);
      cleanup();
      useRunAcceptanceStore.setState({ byRun: {} });
    }
  });

  it('the decision on the job itself counts as well as the one in its log', async () => {
    const view = job('completed', 1);
    Object.assign(view.session, { assurance: { mode: 'full', required: ['qe_acceptance'], qe: (WAIVED as unknown as { qe: unknown }).qe } });
    await show(view, answer());
    expect(label()).toBe('QE acceptance not needed');
  });

  it.each([
    ['a recorded FAIL', settled('FAIL'), [REQUIRED]],
    ['a FAIL although QE is off', settled('FAIL'), [OFF]],
    ['a FAIL although QE was waived', settled('FAIL'), [WAIVED]],
    ...(['PARTIAL', 'CONDITIONAL', 'INCONCLUSIVE', 'N-A', 'SKIP'] as const).map((v) => [`a recorded ${v}`, (b: Body) => { b.gate['verdict'] = v; }, [WAIVED]] as const),
    ['an answer without a gate', (b: Body) => { delete (b as Partial<Body>).gate; b.summary['line'] = 'Not accepted yet: QE FAIL.'; }, [OFF]],
    ['a failed walkthrough', (b: Body) => { b.summary['walkthrough'] = { checked: 1, failed: 1, ownedByYou: 0, steps: 2, sealed: true, tree: 'a1' }; }, [REQUIRED]],
    ['walkthrough evidence that was changed', (b: Body) => { b.walkthrough = { sealed: false, steps: [], roots: [{ stepId: 's', sealed: false, satisfied: false, reason: 'walkthrough evidence changed after it was sealed (x) (tampered ⇒ deny)' }] }; }, [REQUIRED]],
    ['a rule that denied', (b: Body) => { b.conformance['denied'] = true; }, [REQUIRED]],
  ] as const)('"Not passed" stays for %s', async (_name, change, log) => {
    for (const status of ['executing', 'completed'] as const) {
      await show(job(status, 1), answer(change), [...log]);
      expect(label()).toBe('Not passed');
      expect(line()).toMatch(/^Not accepted yet:/);
      cleanup();
      useRunAcceptanceStore.setState({ byRun: {} });
    }
  });

  it.each(['awaiting_human', 'failed', 'cancelled'] as const)('"Not passed" stays for a rejected step (%s), whatever was decided about QE', async (status) => {
    await show(job(status, 1, 'rejected'), answer(), [OFF]);
    expect(label()).toBe('Not passed');
  });

  it('a step whose check failed stays "Not passed" while it is tried again, until the check passes', async () => {
    await show(job('executing', 1, 'distributed'), answer(), [REQUIRED, gateFrame(2, false)]);
    expect(label()).toBe('Not passed');
    act(() => useRunEventStore.setState({ byRun: { 'run-1': [REQUIRED, gateFrame(2, false), gateFrame(2, true, 1)] } }));
    expect(label()).toBe('No QE verdict yet');
  });

  it.each([
    ['a ledger', (b: Body) => { b.acceptance['error'] = 'locked'; }],
    ['a verdict', (b: Body) => { b.acceptance['verdict'] = { id: 'v-1', verdict: 'X', reviewer: 'qe', reason: null, createdAt: '2026-12-20T20:20:00Z', qeRunId: 'q-1' }; }],
    ['the requirement', reason('the workflow is no longer registered (unknown ⇒ deny)')],
  ])('%s that could not be read says so, also with QE off', async (_name, change) => {
    await show(job('completed', 1), answer(change), [OFF]);
    expect(label()).toBe('Status unavailable');
    expect(line()).toBe('The QE result couldn’t be read.');
  });

  it('an answer that did not arrive says so, and asks no second time', async () => {
    const c = await show(job('completed', 1), new Error('500'));
    expect(label()).toBe('Status unavailable');
    expect(line()).toBe('The QE result couldn’t be read.');
    expect(c.textContent).not.toContain('No acceptance check recorded.');
  });

  it('an earlier answer does not stand once a new read failed', async () => {
    await show(job('executing', 1), answer(settled('PASS')));
    act(() => useRunAcceptanceStore.setState({ byRun: { 'run-1': null } }));
    expect(label()).toBe('Status unavailable');
  });

  it('while the answer is on its way nothing is claimed in the summary', async () => {
    vi.spyOn(client.api, 'getRunAcceptance').mockReturnValue(new Promise(() => {}));
    await act(async () => { render(<RunTab runs={[job('completed', 1)]} sessionId="chat-1" title="Fix the widget" />); });
    expect(within(section()).queryByTestId('run-panel-summary')).toBeNull();
  });

  it.each([
    ['executing', 'No QE verdict yet', 'QE acceptance has no verdict for this job yet.'],
    ['completed', 'No QE verdict', 'No QE verdict that counts for this job is recorded.'],
  ] as const)('a ledger with other jobs’ verdicts only (%s)', async (status, word, sentence) => {
    await show(job(status, 1), answer((b) => {
      b.acceptance['ledgerVerdicts'] = 3;
      b.gate['reason'] = 'QE ledger at /home/demo/evidence/.wicked-qe holds no verdict attributed to this run — none (unattributed ⇒ deny)';
    }), [REQUIRED]);
    expect(label()).toBe(word);
    expect(line()).toBe(sentence);
  });

  it.each(['executing', 'completed'] as const)('a pass of an earlier attempt is said as an earlier one, never as "Passed" (%s)', async (status) => {
    await show(job(status, 1), answer((b) => {
      settled('PASS')(b);
      const text = 'The current QE attempt has no recorded verdict. The displayed PASS belongs to an earlier attempt.';
      Object.assign(b.gate, { verdict: null, runStatus: null, satisfied: false, reason: text });
      Object.assign(b.summary, { satisfied: false, line: `Not accepted yet: ${text}` });
    }), [REQUIRED]);
    expect(label()).toBe('Earlier QE result');
    expect(line()).toBe('An earlier QE check recorded PASS. The latest attempt has no verdict.');
  });

  it.each([
    ['skipped, but not by the operator', { status: 'skipped', basis: 'plan', reason: 'x' }],
    ['skipped without a reason', { status: 'skipped', basis: 'operator', reason: ' ' }],
    ['waived, but not from the change', { status: 'waived', basis: 'operator', reason: 'x' }],
    ['waived without a reason', { status: 'waived', basis: 'diff', reason: '' }],
  ])('a decision Crew would not accept is not repeated: %s', async (_name, qe) => {
    await show(job('completed', 1), answer(), [{ type: 'qeAcceptanceDecided', session: 'run-1', ord: 2, qe } as unknown as CoreEvent]);
    expect(label()).toBe('No QE verdict');
  });

  it.each([
    ['refused', 'walkthrough `review`: sealed FAIL: checkout FAIL (not a pass)', true, 'Not passed'],
    ['altered', 'walkthrough evidence changed after it was sealed (x) (tampered ⇒ deny)', false, 'Not passed'],
    ['never verified', 'not sealed — its recorder’s output carries no well-formed WALKTHROUGH-SEAL line (missing ⇒ deny)', false, 'Walkthrough not verified'],
  ])('a walkthrough that was %s stays visible at the end, whatever was decided about QE', async (_name, why, sealed, word) => {
    const read = answer((b) => {
      b.walkthrough = { sealed, steps: [], roots: [{ stepId: 'check', sealed, satisfied: false, reason: why }] };
      reason(why)(b);
    });
    for (const log of [[OFF], [REQUIRED]]) {
      await show(job('completed', 1, 'done'), read, log);
      expect(label()).toBe(word);
      cleanup();
      resetRunAcceptanceForTest();
    }
    // Its step has not run: only pending. Its step is done and still nothing is verified: said at once.
    await show(job('executing', 1), read, [REQUIRED]);
    expect(label()).toBe(word === 'Not passed' ? word : 'No QE verdict yet');
    cleanup();
    resetRunAcceptanceForTest();
    await show(job('executing', 1, 'done'), read, [REQUIRED]);
    expect(label()).toBe(word);
  });

  it.each([
    ['names no place to look', (b: Body) => { (b as unknown as Record<string, unknown>)['acceptance'] = null; }],
    ['is about another job', (b: Body) => { b.runId = 'run-elsewhere'; }],
  ])('a running job whose answer %s is not said to be waiting for its check', async (_name, change) => {
    await show(job('executing', 1), answer(change), [REQUIRED]);
    expect(label()).toBe('No QE verdict');
  });

  it('a step’s failed repository checks read "Not passed" from the job itself, until a new attempt passes', async () => {
    for (const status of ['executing', 'completed'] as const) {
      const view = job(status, 1);
      Object.assign(view.units[0]!, { repo_checks: { passed: false } });
      await show(view, answer(), [OFF]);
      expect(label()).toBe('Not passed');
      cleanup();
      useRunAcceptanceStore.setState({ byRun: {} });
      // A passed attempt replaces the step's report; a pass in the log alone does not set a failed report aside,
      const log = [REQUIRED, dispatched(1, 0), gateFrame(1, false), dispatched(1, 1), gateFrame(1, true, 1)];
      await show(view, answer(), log);
      expect(label()).toBe('Not passed');
      cleanup();
      resetRunAcceptanceForTest();
      // …unless it is known to be about the step's last attempt.
      Object.assign(view.units[0]!, { last_attempt: 1 });
      await show(view, answer(), log);
      expect(label()).not.toBe('Not passed');
      cleanup();
      resetRunAcceptanceForTest();
      Object.assign(view.units[0]!, { last_attempt: 2 });
      await show(view, answer(), log);
      expect(label()).toBe('Not passed');
      cleanup();
      resetRunAcceptanceForTest();
      Object.assign(view.units[0]!, { repo_checks: { passed: true } });
      await show(view, answer(), log);
      expect(label()).not.toBe('Not passed');
      cleanup();
      useRunAcceptanceStore.setState({ byRun: {} });
    }
  });

  it('with a reason nobody knows it stays neutral', async () => {
    await show(job('completed', 1), answer(reason('something new')), [REQUIRED]);
    expect(label()).toBe('No QE verdict');
  });

  it('a recorded override reads "Overridden by you", with the missing verdict said beside it; every real failure leads', async () => {
    const view = job('completed', 1);
    Object.assign(view.session, { assurance: { mode: 'full', required: ['judge'], floorOverrides: [{ at: 1, by: 'local (human)', note: 'base red',
      floorOverride: { layer: 'repo_checks', resultId: 'run-1:unit-1:attempt-0:repo_checks', ord: 1, attempt: 0, label: 'floor overridden by operator' } }] } });
    const c = await show(view, answer(), [dispatched(1, 0), gateFrame(1, false)]);
    expect(label()).toBe('Overridden by you');
    expect(within(c).getByTestId('run-tab-overridden')).toBeInTheDocument();
    expect(line()).toBe('No QE verdict that counts for this job is recorded.');
    expect(within(c).getByTestId('run-tab-acceptance-detail')).toHaveTextContent('Not accepted yet:');
    act(() => useRunAcceptanceStore.setState({ byRun: { 'run-1': answer(settled('FAIL')) } }));
    expect(label()).toBe('Not passed');
    act(() => useRunAcceptanceStore.setState({ byRun: { 'run-1': answer((b) => { b.summary['walkthrough'] = { checked: 0, failed: 1, ownedByYou: 0, steps: 1, sealed: true, tree: 'a1' }; }) } }));
    expect(label()).toBe('Not passed');
    // A check that failed again after the override is not covered by it.
    act(() => {
      useRunAcceptanceStore.setState({ byRun: { 'run-1': answer() } });
      useRunEventStore.setState({ byRun: { 'run-1': [dispatched(1, 0), gateFrame(1, false), dispatched(1, 1), gateFrame(1, false, 1)] } });
    });
    expect(label()).toBe('Not passed');
    cleanup();
    resetRunAcceptanceForTest();
    const other = job('completed', 1, 'done');
    Object.assign(other.session, view.session);
    Object.assign(other.units[1]!, { repo_checks: { passed: false } });
    await show(other, answer(), [dispatched(1, 0), gateFrame(1, false)]);
    expect(label()).toBe('Not passed');
  });

  it.each([
    ['the log is not there yet, the job carries failed checks', { repo_checks: { passed: false } }, []],
    ['the log starts after the step was handed out', {}, [gateFrame(1, false, 1)]],
  ])('an override does not cover a failure whose attempt is unknown: %s', async (_name, unit, log) => {
    const view = job('completed', 1);
    Object.assign(view.units[0]!, unit);
    Object.assign(view.session, { assurance: { mode: 'full', required: ['judge'], floorOverrides: [{ at: 1, by: 'local (human)', note: 'base red',
      floorOverride: { layer: 'repo_checks', resultId: 'run-1:unit-1:attempt-0:repo_checks', ord: 1, attempt: 0, label: 'floor overridden by operator' } }] } });
    const c = await show(view, answer(), log);
    expect(label()).toBe('Not passed');
    expect(within(c).getByTestId('run-tab-overridden')).toBeInTheDocument();
  });

  it.each([['PASS', /^(Passed|Acceptance passed)/], ['FAIL', /^Not passed$/], [null, /^No QE verdict$/]] as const)('live, from no step done to the end: %s', async (verdict, last) => {
    const read = vi.spyOn(client.api, 'getRunAcceptance').mockResolvedValue(answer(undefined, 'noLedger'));
    let view!: ReturnType<typeof render>;
    const at = async (v: SessionView): Promise<void> => {
      await act(async () => { if (view === undefined) view = render(<RunTab runs={[v]} sessionId="chat-1" title="Fix the widget" />); else view.rerender(<RunTab runs={[v]} sessionId="chat-1" title="Fix the widget" />); });
    };
    await at(job('executing', 0));
    openChecks();
    expect(label()).toBe('Nothing checked yet');
    await at(job('executing', 1));
    expect(label()).toBe('No QE verdict yet');
    if (verdict !== null) read.mockResolvedValue(answer(settled(verdict)));
    else read.mockResolvedValue(answer());
    await at(job('completed', 1, 'done'));
    expect(label()).toMatch(last);
  });

  it('a finished job that was opened again reads "No QE verdict yet"', async () => {
    const flagged = answer((b) => { b.summary['separateQeLedger'] = true; b.summary['line'] = 'The job completed.'; });
    const c = await show(job('completed', 1), flagged);
    expect(label()).toBe('No QE verdict');
    expect(line()).toBe('The job completed.');
    cleanup();
    await show(job('executing', 1), flagged);
    expect(label()).toBe('No QE verdict yet');
    expect(section().textContent).not.toContain('The job completed.');
    expect(c).toBeDefined();
  });

  const due = (b: Body): void => {
    settled('PASS')(b);
    const why = 'no proof root on this run — nothing was recorded there (missing ⇒ deny)';
    b.gate['satisfied'] = false;
    Object.assign(b.summary, { satisfied: false, line: `Not accepted yet: ${why}` });
    b.walkthrough = { sealed: false, steps: [], roots: [{ stepId: 'check', sealed: false, satisfied: false, reason: why }] };
  };
  it('a QE pass with the walkthrough still to come says both, and only while it can still come', async () => {
    await show(job('executing', 1), answer(due), [REQUIRED]);
    expect(label()).toBe('Walkthrough still to come');
    expect(line()).toBe('QE acceptance passed. The walkthrough this job needs is still to come.');
    for (const view of [job('executing', 1, 'done'), job('completed', 1, 'done'), job('cancelled', 1)]) {
      cleanup();
      resetRunAcceptanceForTest();
      await show(view, answer(due), [REQUIRED]);
      expect(label()).toBe('Walkthrough not verified');
      expect(line()).toBe('QE acceptance passed. The walkthrough this job needs was not verified.');
    }
  });

  const SCOPING = "the run's plan is still being scoped by its PA, so its steps are not decided yet (unknown ⇒ deny)";
  it('while the plan is being worked out nothing sounds like a fault', async () => {
    await show(job('executing', 0), answer(reason(SCOPING)));
    expect(label()).toBe('Nothing checked yet');
    expect(line()).toBe('Nothing has been checked yet.');
    cleanup();
    resetRunAcceptanceForTest();
    await show(job('executing', 1), answer(reason(SCOPING)));
    expect(label()).toBe('No QE verdict yet');
    expect(line()).toBe('QE acceptance has no verdict for this job yet.');
  });

  const NOT_ACCEPTED = "the run's plan is not accepted yet, so which of its steps re-verify evidence cannot be read (unknown ⇒ deny)";
  const NO_STEPS = "the run's plan has no planned steps yet (unknown ⇒ deny)";
  const plan = (v: SessionView, team_plan: unknown): SessionView => { Object.assign(v.session, { team_plan }); return v; };
  const open = { pending: { steps: [] }, accepted: null };
  it.each([
    ['the plan waits for approval', NOT_ACCEPTED, () => plan(job('awaiting_human', 0), open)],
    ['the plan has no steps yet', NO_STEPS, () => makeView({ status: 'executing', unit_ix: 0 }, [])],
  ])('an ordinary start sounds like no fault: %s', async (_name, why, view) => {
    await show(view(), answer(reason(why)));
    expect(label()).toBe('Nothing checked yet');
    expect(line()).toBe('Nothing has been checked yet.');
  });

  it.each([
    ['another reason, plan waiting', "the engine's phase catalog does not say which entries declare verified evidence (unknown ⇒ deny)", () => plan(job('awaiting_human', 0), open)],
    ['a step is done', NOT_ACCEPTED, () => plan(job('awaiting_human', 1), open)],
    ['the plan was accepted and cannot be read', NOT_ACCEPTED, () => plan(job('executing', 0), { pending: null, accepted: { steps: { steps: 'x' } } })],
    ['the job is over', NOT_ACCEPTED, () => plan(job('cancelled', 0), open)],
    ['the job does have steps', NO_STEPS, () => job('executing', 0)],
    ['the sentence with something added', NOT_ACCEPTED.replace('yet,', 'yet (damaged),'), () => plan(job('awaiting_human', 0), open)],
  ])('anything else that cannot be read is still said: %s', async (_name, why, view) => {
    await show(view(), answer(reason(why)));
    expect(line()).toBe('The QE result couldn’t be read.');
  });

  it.each([
    ['another requirement that cannot be read', answer(reason('the workflow is no longer registered (unknown ⇒ deny)'))],
    ['a request that failed', new Error('500')],
  ])('at the start too, %s is said', async (_name, read) => {
    await show(job('executing', 0), read);
    expect(line()).toBe('The QE result couldn’t be read.');
  });

  it.each([
    ['a refused step', () => job('failed', 1, 'rejected')],
    ['failed repository checks', () => { const v = job('executing', 1); Object.assign(v.units[0]!, { repo_checks: { passed: false } }); return v; }],
  ])('%s leads although the acceptance answer did not arrive', async (_name, view) => {
    await show(view(), new Error('500'));
    expect(label()).toBe('Not passed');
    expect(line()).toBe('A check of this job did not pass. The QE result couldn’t be read.');
  });

  it('checks that failed again are not covered by the pass of an earlier attempt', async () => {
    const view = job('cancelled', 1, 'distributed');
    Object.assign(view.units[1]!, { repo_checks: { passed: false } });
    await show(view, answer(), [dispatched(2, 0), gateFrame(2, true), dispatched(2, 1)]);
    expect(label()).toBe('Not passed');
  });

  it.each([
    ['a QE reviewer', { attempt: 1, reviews: [{ role: 'qe_reviewer', ord: 2, attempt: 1, outcome: 'changes_requested' }] }, null, 1, 'Not passed'],
    ['a reviewer', { attempt: 0, reviews: [{ role: 'evaluator', ord: 2, attempt: 0, outcome: 'changes_requested' }] }, null, 0, 'Not passed'],
    ['a reviewer of an earlier attempt only', { attempt: 1, reviews: [{ role: 'evaluator', ord: 2, attempt: 0, outcome: 'changes_requested' }] }, null, 1, 'No QE verdict'],
    ['the QE record of the only attempt', { attempt: 0 }, { outcome: 'fail', verdict: 'FAIL' }, 0, 'Not passed'],
    ['a QE record that may be from an earlier attempt', { attempt: 1 }, { outcome: 'fail', verdict: 'FAIL' }, 1, 'No QE verdict'],
  ])('what the step itself recorded counts when its attempt is certain: %s', async (_name, assurance, qe_review, last_attempt, word) => {
    const view = job('completed', 1, 'done');
    Object.assign(view.units[1]!, { assurance, qe_review, last_attempt });
    await show(view, answer(), []);
    expect(label()).toBe(word);
  });

  it.each([
    ['all three numbers agree with the override', { attempt: 0, repoChecksAttempt: 0 }, 0, 'Overridden by you'],
    ['all three agree, on a later attempt than the override', { attempt: 1, repoChecksAttempt: 1 }, 1, 'Not passed'],
    ['the attempt of the checks is missing (a partial re-run)', { attempt: 0 }, 0, 'Not passed'],
    ['the attempt of the checks is null', { attempt: 0, repoChecksAttempt: null }, 0, 'Not passed'],
    ['a newer report stands beside an older number', { attempt: 0, repoChecksAttempt: 0 }, 1, 'Not passed'],
    ['the receipt is about another attempt than the checks', { attempt: 1, repoChecksAttempt: 0 }, 0, 'Not passed'],
    ['the step has no receipt', null, 0, 'Not passed'],
  ])('an override covers failed repository checks only on a proved attempt: %s', async (_name, assurance, last_attempt, word) => {
    for (const log of [[], [dispatched(1, 0), gateFrame(1, false)]]) {
      const view = job('completed', 1);
      Object.assign(view.units[0]!, { repo_checks: { passed: false }, assurance, last_attempt });
      Object.assign(view.session, { assurance: { mode: 'full', required: ['judge'], floorOverrides: [{ at: 1, by: 'local (human)', note: 'base red',
        floorOverride: { layer: 'repo_checks', resultId: 'run-1:unit-1:attempt-0:repo_checks', ord: 1, attempt: 0, label: 'floor overridden by operator' } }] } });
      const c = await show(view, answer(), log);
      expect(label()).toBe(word);
      expect(within(c).getByTestId('run-tab-overridden')).toBeInTheDocument();
      cleanup();
      resetRunAcceptanceForTest();
    }
  });

  it.each([
    ['an overridden failure', false],
    ['a pass', true],
  ])('a log that lags behind at %s of attempt 0 does not hide the failed checks of attempt 1', async (_name, passed) => {
    const view = job('executing', 1);
    Object.assign(view.units[1]!, { last_attempt: 1, repo_checks: { passed: false }, assurance: { attempt: 1, repoChecksAttempt: 1 } });
    Object.assign(view.session, { assurance: { mode: 'full', required: ['judge'], floorOverrides: passed ? [] : [{ at: 1, by: 'local (human)', note: 'base red',
      floorOverride: { layer: 'repo_checks', resultId: 'run-1:unit-2:attempt-0:repo_checks', ord: 2, attempt: 0, label: 'floor overridden by operator' } }] } });
    await show(view, answer(), [dispatched(2, 0), gateFrame(2, passed)]);
    expect(label()).toBe('Not passed');
  });

  it('a FAIL in an answer about another job says nothing about this one', async () => {
    await show(job('executing', 1), answer((b) => { settled('FAIL')(b); b.runId = 'run-elsewhere'; }));
    expect(label()).toBe('No QE verdict');
  });
});
