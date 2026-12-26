import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import captures from './fixtures/held-plans.1653.json';
import { makeView } from './factories.js';
import type { GateInfo, SessionView } from '../src/api/types.js';
import type { RunTeamResponse, TeamRow } from '../src/api/teamPlan.js';
import { heldPlanGate, planGateOf } from '../src/board/planModel.js';
import { gateInstance } from '../src/board/proposalCard.js';
import { gateRows } from '../src/board/planOrder.js';
import { flushDecisionsForTest, resetDecisionsForTest } from '../src/board/undoQueue.js';
import { ProposalCard } from '../src/components/session/ProposalCard.js';
import { useGateStore } from '../src/store/gates.js';
import { addGateDraftStep, usePlanDrafts } from '../src/store/planDrafts.js';
import { loadPlanGate, usePlanGateStore } from '../src/store/planGates.js';

/**
 * studio#1653. The captures are the run, its events and its prompt as wicked-core's own re-plan
 * tests left them at an open plan gate (synthetic runs). The gate's list of answers is written here.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- the wire is changed field by field

function wire(name: string) {
  const c = structuredClone(captures.find(x => x.name === name)!) as Any;
  const gate = { ...c.gate, runId: 'job', lifecycle: 'open', gateKind: 'plan_approval', receivedAt: new Date(12).toISOString(),
    actions: [{ action: 'approve', intent: 'approve_plan', needsPlanRev: true, note: 'optional' },
      { action: 'edit_plan', intent: 'edit_plan', needsPlanRev: true, note: 'optional' },
      { action: 'reject', intent: 'reject', note: 'optional' }] };
  const rows = c.rows as TeamRow[];
  const team = { runId: 'job', teamed: true, transport: 'bus', ended: false, planRev: c.session.team.plan_rev,
    rows: rows.filter(r => r.payload.ord == null),
    units: c.units.map((u: Any) => ({ ord: u.ord, rows: rows.filter(r => r.payload.ord === u.ord) })) };
  const run = { session: c.session, units: c.units };
  const pending = c.session.team_plan.pending;
  const opening = rows.filter(r => r.event_type === 'wicked.team.gate.opened').at(-1)!.payload as Any;
  return { gate, team, run, pending, opening, steps: pending.steps.steps as Any[] };
}
type Wire = ReturnType<typeof wire>;
const EDITED = 'an edit that names a required step, then a change';
const live = (w: Wire) => ({ ...w.gate, receivedAt: 12, actionsRead: true as const });
const held = (w: Wire) => heldPlanGate(w.team as RunTeamResponse, w.run as SessionView, w.gate as GateInfo);
const events = (w: Wire) => planGateOf(w.team as RunTeamResponse, w.gate);

let posts: Array<{ path: string; body: Any }> = [];
let reads: string[] = [];
function serve(w: Wire, onRun: () => void = () => {}) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://test.invalid').pathname.replace('/api/v1', '');
    if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) }); return Response.json({ status: 'ok' }); }
    reads.push(path);
    if (path === '/runs/job/team') return Response.json(w.team);
    if (path === '/runs/job/gate') return Response.json(w.gate);
    if (path === '/runs/job') { const body = Response.json({ run: w.run }); onRun(); return body; }
    return Response.json({});
  });
}
const shown = () => usePlanGateStore.getState().byRun['job'];

function reset() {
  posts = [];
  reads = [];
  resetDecisionsForTest();
  useGateStore.setState({ gates: {}, approaching: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
  usePlanDrafts.setState({ gate: {} });
}
beforeEach(reset);
afterEach(() => { cleanup(); reset(); vi.unstubAllGlobals(); });

describe('a later plan the service holds (studio#1653)', () => {
  it.each(captures.map(c => [c.name, c.eventsAlone] as const))('shows the exact plan after %s', async (name, eventsAlone) => {
    const w = wire(name);
    // The history alone decides wherever it can. The other captures were blocked before.
    expect(events(w) !== null).toBe(eventsAlone);
    if (eventsAlone) expect(held(w)).toEqual(events(w));
    serve(w);
    useGateStore.setState({ gates: { job: live(w) } });
    await loadPlanGate('job');
    const view = shown()!;
    const chain = w.gate.prompt.split('): ')[1].split('. ')[0];
    expect(view.planSteps.map(s => s.id + (s.floor ? ' (floor)' : '')).join(' → ')).toBe(chain);
    expect(view).toMatchObject({ gateId: w.pending.gate_id, ord: w.gate.ord, planRev: w.gate.planRev, floorAdded: w.pending.floor_added });
    expect(view.editSeed).toEqual(w.run.units.map((u: Any) => u.catalog));
    expect(reads.includes('/runs/job')).toBe(!eventsAlone);
  });

  it('keeps completed and required steps fixed, and each step its own pool', () => {
    const w = wire('an edit that names a required step, then a higher score');
    w.steps.find(s => s.id === 'critique').pool = 2;
    const view = held(w)!;
    expect(view.editPools).toEqual([null, null, null, null, 2, null]);
    expect(gateRows(view, null).map(r => r.fixed)).toEqual(['done', 'floor', 'floor', 'floor', null, null]);
  });

  const differs: Record<string, (w: Wire) => void> = {
    'another run': w => { w.run.session.id = 'other'; },
    'a run that no longer waits': w => { w.run.session.status = 'executing'; },
    'the cursor': w => { w.run.session.unit_ix = 2; },
    'a send-back in progress': w => { w.run.session.team_plan.send_back = { from_rev: 3 }; },
    'an older service that sends no held plan': w => { delete w.run.session.team_plan.pending; },
    'the last revision': w => { w.run.session.team_plan.rev = 4; },
    'the held revision': w => { w.pending.rev = 2; },
    'the accepted revision': w => { w.run.session.team_plan.accepted_rev = 1; },
    'the accepted revision in the team record': w => { w.team.planRev = 1; },
    'the opening': w => { w.pending.gate_id = 'g-job-1'; },
    'a reopened plan with no opening yet': w => { w.pending.gate_id = null; },
    'the event revision': w => { w.opening.plan_rev = 4; },
    'the event unit': w => { w.opening.ord = 3; },
    'the event run': w => { w.opening.run_id = 'other'; },
    'the reviewed unit': w => { w.pending.reviewing_ord = 2; },
    'the band': w => { w.pending.band = '70-100'; },
    'the risk': w => { w.pending.high_risk = true; },
    'the reason': w => { w.pending.reason = 'override'; },
    'the added requirements': w => { w.pending.floor_added = ['review']; },
    'a requirement no step carries': w => { w.pending.floor_added = ['test']; w.opening.diff.added = ['test']; },
    'the step order': w => { w.steps.reverse(); },
    'a step missing': w => { w.steps.pop(); },
    'a step repeated': w => { w.steps.push({ ...w.steps[0] }); },
    'a step with another catalog': w => { w.steps[0].catalog = 'build'; },
    'a step newly required': w => { w.steps[0].added_by = 'floor'; },
    'a step of unknown origin': w => { delete w.steps[0].added_by; },
    'an impossible pool': w => { w.steps[0].pool = 0; },
    'a completed step missing': w => { w.pending.done = ['gone']; },
    'too many completed steps': w => { w.pending.done = ['produce', 'design']; },
    'a planned unit': w => { w.run.units[1].id = 'job:other'; },
    'a unit missing': w => { w.run.units.pop(); },
    'a second open plan gate': w => { w.team.units[0].rows.unshift({ event_id: 1, event_type: 'wicked.team.gate.opened',
      payload: { ...w.opening, gate_id: 'orphan' } }); },
    'an opening already answered': w => { w.team.units[1].rows.push({ event_id: 999, event_type: 'wicked.team.gate.decided',
      payload: { ...w.opening, decision: 'human_approved' } }); },
    'an opening not recorded yet': w => { for (const u of w.team.units) u.rows = u.rows.filter((r: Any) => r.payload.gate_id !== w.pending.gate_id); },
    'a gate that takes no plan approval': w => { w.gate.actions = w.gate.actions.slice(1); },
    'a gate of another kind': w => { w.gate.gateKind = 'escalation'; },
    'a closed gate': w => { w.gate.lifecycle = 'closed'; },
    'the prompt revision': w => { w.gate.prompt = w.gate.prompt.replace('rev 3', 'rev 2'); },
    'the prompt unit': w => { w.gate.prompt = w.gate.prompt.replace('unit 2', 'unit 3'); },
    'the prompt band': w => { w.gate.prompt = w.gate.prompt.replace('band 0-19', 'band 20-39'); },
    'the prompt steps': w => { w.gate.prompt = w.gate.prompt.replace(' → review', ''); },
    'an extra step in the prompt': w => { w.gate.prompt = w.gate.prompt.replace(' → review.', ' → review → deliver.'); },
  };
  it.each(Object.entries(differs))('stays blocked when the records differ on %s', async (_what, change) => {
    const w = wire(EDITED);
    expect(held(w)).not.toBeNull();
    change(w);
    expect(held(w)).toBeNull();
    serve(w);
    useGateStore.setState({ gates: { job: live(w) } });
    await loadPlanGate('job');
    expect(shown()).toBeNull();
  });

  it.each(['gateSeq', 'planRev', 'ord', 'prompt'] as const)('stays blocked when the gate read again has another %s', async field => {
    const w = wire(EDITED);
    const before = live(w);
    serve(w, () => { w.gate[field] = field === 'prompt' ? w.gate.prompt + ' ' : w.gate[field] + 1; });
    useGateStore.setState({ gates: { job: before } });
    await loadPlanGate('job');
    expect(reads).toContain('/runs/job/gate');
    expect(shown()).toBeNull();
  });

  it('never gives a plan to a gate that opened during the read', async () => {
    const w = wire(EDITED);
    serve(w, () => useGateStore.setState({ gates: { job: { ...live(w), gateSeq: 9 } } }));
    useGateStore.setState({ gates: { job: live(w) } });
    await loadPlanGate('job');
    expect(shown()).toBeUndefined();
  });

  it.each([false, true])('sends exactly the plan on the card (edited %s)', async edited => {
    const w = wire(EDITED);
    serve(w);
    const gate = live(w);
    useGateStore.setState({ gates: { job: gate } });
    const chain = { source: 'units' as const, steps: [], proposed: false, transportLine: null, done: 0, total: 0, checked: null };
    render(<ProposalCard view={makeView({ id: 'job', status: 'awaiting_human', problem: 'Write the page' })} chain={chain} />);
    await waitFor(() => expect(shown()?.gateId).toBe('g-job-3'));
    if (edited) act(() => addGateDraftStep('job', gateInstance(gate)!, shown()!.editSeed, 'test'));
    const go = screen.getByTestId('session-proposal-go');
    await waitFor(() => expect(go).toBeEnabled());
    if (edited) expect(go.textContent).toBe('Approve with these changes');
    expect(screen.queryByText('Reload the plan before approving.')).toBeNull();
    fireEvent.click(go);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: '/runs/job/gate', body: { approve: true, planRev: 3, ord: 2, gateSeq: 2 } });
    expect(posts[0]!.body.plan?.steps).toEqual(edited
      ? ['produce', 'design', 'critique', 'review', 'test'].map(catalog => ({ catalog })) : undefined);
  });
});

/**
 * A run with no team bus publishes no plan event, and its accepted revision never reaches the team
 * record. `rows` are what an earlier bus left behind before the operator continued without the team.
 */
function unteamed(name: string, rows: 'none' | 'older') {
  const w = wire(name);
  w.run.session.team.transport = w.team.transport = 'none';
  const keep = (r: TeamRow) => rows === 'older' && r.payload.gate_id !== w.pending.gate_id;
  w.team.rows = w.team.rows.filter(keep);
  for (const u of w.team.units) u.rows = u.rows.filter(keep);
  if (rows === 'none') w.team.planRev = null;
  else w.team.planRev = Math.min(w.team.planRev ?? 0, 1);
  w.pending.band_why = ['score 0'];
  return w;
}
async function load(w: Wire) {
  serve(w);
  useGateStore.setState({ gates: { job: live(w) } });
  await loadPlanGate('job');
  return shown();
}

describe('a plan held by a job with no team bus (studio#1653)', () => {
  it.each(captures.flatMap(c => [[c.name, 'none'], [c.name, 'older']] as const))('shows the exact plan after %s (%s rows)', async (name, rows) => {
    const w = unteamed(name, rows);
    const view = (await load(w))!;
    const chain = w.gate.prompt.split('): ')[1].split('. ')[0];
    // The first plan of a job with no event at all keeps its own, older reading, which marks no step.
    const first = rows === 'none' && w.gate.ord === 1 && w.run.session.team_plan.accepted_rev === 0;
    expect(view.planSteps.map(s => s.id + (s.floor ? ' (floor)' : '')).join(' → ')).toBe(first ? chain.replaceAll(' (floor)', '') : chain);
    expect(view).toMatchObject({ gateId: w.pending.gate_id, ord: w.gate.ord, planRev: w.gate.planRev, band: w.pending.band,
      highRisk: w.pending.high_risk, reason: w.pending.reason, floorAdded: w.pending.floor_added, score: null, reasons: ['score 0'] });
    expect(view.editSeed).toEqual(w.run.units.map((u: Any) => u.catalog));
  });

  it('shows a first plan held after the scope step', async () => {
    const w = unteamed(EDITED, 'none');
    w.pending.done = [];
    w.run.session.team_plan.accepted_rev = 1;
    w.run.session.team_plan.rev = w.pending.rev = w.gate.planRev = 2;
    // Nothing is marked done on a first plan, so the plan itself is in running order.
    w.steps.sort((x, y) => Number(y.id === 'produce') - Number(x.id === 'produce'));
    Object.assign(w.steps[0], { id: 'pa-scope', catalog: 'understand' });
    Object.assign(w.run.units[0], { id: 'job:pa-scope', catalog: 'understand' });
    w.gate.prompt = w.gate.prompt.replace('rev 3', 'rev 2').replace('): produce', '): pa-scope');
    const view = (await load(w))!;
    expect(view.planSteps[0]).toEqual({ id: 'pa-scope', catalog: 'understand' });
    expect(view.editSeed).toEqual(['design', 'critique', 'review']);
  });

  it('is not held back by an older opening whose answer never reached the bus', async () => {
    const w = unteamed(EDITED, 'older');
    const stale = { event_id: 500, event_type: 'wicked.team.gate.opened', payload: { ...w.opening, gate_id: 'g-job-1', plan_rev: 1, ord: 1 } };
    for (const u of w.team.units) u.rows = u.rows.filter((r: Any) => r.payload.gate_id !== 'g-job-1');
    w.team.units[0].rows.push(stale);
    expect((await load(w))?.gateId).toBe('g-job-3');
  });

  const differs: Record<string, (w: Wire) => void> = {
    'the transport in the run': w => { w.run.session.team.transport = 'bus'; },
    'the transport in the team record': w => { w.team.transport = 'bus'; },
    'a team record ahead of the run': w => { w.team.planRev = 3; },
    'another run': w => { w.run.session.id = 'other'; },
    'a run that no longer waits': w => { w.run.session.status = 'executing'; },
    'the cursor': w => { w.run.session.unit_ix = 2; },
    'a send-back in progress': w => { w.run.session.team_plan.send_back = { from_rev: 3 }; },
    'a plan with no opening yet': w => { w.pending.gate_id = null; },
    'an opening already answered': w => { w.team.units[1].rows.push({ event_id: 999, event_type: 'wicked.team.gate.decided',
      payload: { ...w.opening, decision: 'human_approved' } }); },
    'the last revision': w => { w.run.session.team_plan.rev = 4; },
    'the held revision': w => { w.pending.rev = 2; },
    'the accepted revision': w => { w.run.session.team_plan.accepted_rev = 3; },
    'the reason': w => { w.pending.reason = null; },
    'the band': w => { w.pending.band = '70-100'; },
    'the risk': w => { w.pending.high_risk = true; },
    'a requirement no step carries': w => { w.pending.floor_added = ['test']; },
    'a requirement the prompt does not name': w => { w.pending.floor_added = ['critique']; },
    'the step order': w => { w.steps.reverse(); },
    'a step newly required': w => { w.steps[0].added_by = 'floor'; },
    'too many completed steps': w => { w.pending.done = ['produce', 'design']; },
    'a planned unit': w => { w.run.units[1].id = 'job:other'; },
    'a gate that takes no plan approval': w => { w.gate.actions = w.gate.actions.slice(1); },
    'a gate of another kind': w => { w.gate.gateKind = 'escalation'; },
    'the prompt revision': w => { w.gate.prompt = w.gate.prompt.replace('rev 3', 'rev 2'); },
    'the prompt steps': w => { w.gate.prompt = w.gate.prompt.replace(' → review', ''); },
  };
  it.each(Object.entries(differs))('stays blocked when the records differ on %s', async (what, change) => {
    const w = unteamed(EDITED, 'older');
    if (what === 'a requirement the prompt does not name') {
      w.steps.find(s => s.id === 'critique').added_by = 'floor';
      w.gate.prompt = w.gate.prompt.replace('critique', 'critique (floor)');
    }
    expect(held(w)).not.toBeNull();
    change(w);
    expect(held(w)).toBeNull();
    expect(await load(w)).toBeNull();
  });

  it.each(['gateSeq', 'planRev', 'ord', 'prompt'] as const)('stays blocked when the gate read again has another %s', async field => {
    const w = unteamed(EDITED, 'none');
    const before = live(w);
    serve(w, () => { w.gate[field] = field === 'prompt' ? w.gate.prompt + ' ' : w.gate[field] + 1; });
    useGateStore.setState({ gates: { job: before } });
    await loadPlanGate('job');
    expect(shown()).toBeNull();
  });

  it.each([false, true])('sends exactly the plan on the card (edited %s)', async edited => {
    const w = unteamed(EDITED, 'none');
    serve(w);
    const gate = live(w);
    useGateStore.setState({ gates: { job: gate } });
    const chain = { source: 'units' as const, steps: [], proposed: false, transportLine: null, done: 0, total: 0, checked: null };
    render(<ProposalCard view={makeView({ id: 'job', status: 'awaiting_human', problem: 'Write the page' })} chain={chain} />);
    await waitFor(() => expect(shown()?.gateId).toBe('g-job-3'));
    if (edited) act(() => addGateDraftStep('job', gateInstance(gate)!, shown()!.editSeed, 'test'));
    const go = screen.getByTestId('session-proposal-go');
    await waitFor(() => expect(go).toBeEnabled());
    fireEvent.click(go);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: '/runs/job/gate', body: { approve: true, planRev: 3, ord: 2, gateSeq: 2 } });
    expect(posts[0]!.body.plan?.steps).toEqual(edited
      ? ['produce', 'design', 'critique', 'review', 'test'].map(catalog => ({ catalog })) : undefined);
  });
});
