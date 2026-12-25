// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { loadPlanGate, usePlanGateStore, planGateFresh } from '../src/store/planGates.js';
import { useGateStore } from '../src/store/gates.js';

function setup() {
  const gate = {
    runId: 'r1', ord: 1, lifecycle: 'open', gateKind: 'plan_approval', gateSeq: 2, planRev: 1,
    prompt: 'Approve plan rev 1 before unit 1 runs (manual mode): gather → synthesize → check. Approve, edit or reject.',
    actions: [{ action: 'approve', intent: 'approve_plan', needsPlanRev: true, note: 'optional' }],
  };
  const team = {
    runId: 'r1', teamed: true, transport: 'none', ended: false, rows: [],
    units: [1, 2, 3].map(ord => ({ ord, rows: [] })),
  };
  const steps = [{ id: 'gather', catalog: 'understand' }, { id: 'synthesize', catalog: 'understand' },
    { id: 'check', catalog: 'critique' }];
  const pending = {
    gate_id: 'g-r1-1', rev: 1, steps: { steps }, floor_added: [] as string[], band: '0-19', band_why: ['score 0'],
    high_risk: false, reason: 'manual_mode',
  };
  const run = {
    session: { id: 'r1', status: 'awaiting_human', unit_ix: 0, team: { transport: 'none' },
      team_plan: { rev: 1, accepted_rev: 0, pending } },
    units: steps.map((s, i) => ({ id: 'r1:' + s.id, catalog: s.catalog, status: 'pending', ord: i + 1 })),
  };
  const open = { ...gate, receivedAt: 100 };
  useGateStore.setState({ gates: { r1: open } } as never);
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue(team);
  vi.spyOn(api, 'getRun').mockResolvedValue({ run } as never);
  vi.spyOn(api, 'getGate').mockImplementation(async () => ({ ...gate, receivedAt: new Date(100).toISOString() }) as never);
  return { open, gate, team, run, pending, steps };
}

afterEach(() => {
  vi.restoreAllMocks();
  useGateStore.setState({ gates: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
});

describe('an approval held across a restart before the first team event', () => {
  it('reads the persisted plan, verifies its opening and keeps the exact steps', async () => {
    const { open, steps } = setup();
    await loadPlanGate('r1');
    const { byRun, readFor } = usePlanGateStore.getState();
    expect(byRun['r1']).toMatchObject({
      gateId: 'g-r1-1', ord: 1, planRev: 1, reason: 'manual_mode', band: '0-19', highRisk: false,
      score: null, reasons: ['score 0'], floorAdded: [], editSeed: ['understand', 'understand', 'critique'],
      planSteps: steps,
    });
    expect(planGateFresh(readFor['r1'], open)).toBe(true);
    const newer = { ...open, gateSeq: 3 };
    expect(planGateFresh(readFor['r1'], newer)).toBe(false);
    expect(api.getGate).toHaveBeenCalledWith('r1');
  });

  it('reads a first plan that already has seat assignments and no dispatched work', async () => {
    const { run, steps } = setup();
    for (const unit of run.units) unit.status = 'distributed';
    await loadPlanGate('r1');
    expect(usePlanGateStore.getState().byRun['r1']?.planSteps).toEqual(steps);
  });

  it.each(['bus', 'unavailable', 'pending'])('keeps the team path for %s', async transport => {
    const { team } = setup();
    team.transport = transport;
    await loadPlanGate('r1');
    expect(api.getRun).not.toHaveBeenCalled();
    expect(usePlanGateStore.getState().byRun['r1']).toBeNull();
  });

  it.each(['id', 'cursor', 'accepted', 'steps', 'open', 'gate', 'sequence', 'revision', 'order', 'action', 'kind', 'terminal', 'unready', 'authored', 'prompt', 'floor'])(
    'fails closed when the %s no longer matches', async k => {
      const { gate, run, pending, steps, open } = setup();
      if (k === 'id') run.session.id = 'r2';
      if (k === 'cursor') run.session.unit_ix = 1;
      if (k === 'accepted') run.session.team_plan.accepted_rev = 1;
      if (k === 'steps') run.units[1]!.catalog = 'build';
      if (k === 'open') gate.lifecycle = 'closed';
      if (k === 'gate') pending.gate_id = '';
      if (k === 'sequence') gate.gateSeq += 1;
      if (k === 'revision') pending.rev = 2;
      if (k === 'order') steps.reverse();
      if (k === 'action') gate.actions.length = 0;
      if (k === 'kind') gate.gateKind = 'escalation';
      if (k === 'terminal') run.session.status = 'completed';
      if (k === 'unready') open.gateSeq = 0;
      if (k === 'authored') run.units[0]!.status = 'done';
      if (k === 'prompt') gate.prompt = open.prompt = gate.prompt.replace('rev 1', 'rev 2');
      if (k === 'floor') pending.floor_added.push('check');
      await loadPlanGate('r1');
      expect(usePlanGateStore.getState().byRun['r1']).toBeNull();
    },
  );
});
