import { describe, expect, it, vi } from 'vitest';
import type { RunTeamResponse, TeamRow } from '../src/api/teamPlan.js';
import { floorAddedText, planGateOf } from '../src/board/planModel.js';
import { gateRows, moveStep, orderContext } from '../src/board/planOrder.js';

function row(event_id: number, type: string, payload: TeamRow['payload']): TeamRow {
  return { event_id, event_type: 'wicked.team.' + type, payload: { run_id: 'job', ...payload } };
}

function fixture() {
  const steps = [
    { id: 'pa-scope', catalog: 'understand' }, { id: 'work', catalog: 'build', pool: 2 },
    { id: 'verify', catalog: 'test' }, { id: 'write', catalog: 'run' },
  ];
  const proposal = row(10, 'plan.proposed', { proposal_id: 'p', base_rev: 1, steps });
  const prior = row(20, 'gate.opened', {
    kind: 'plan_approval', gate_id: 'first', ord: 2, reviewing_ord: 1, plan_rev: 2,
    band: '40-69', diff: { from_rev: 1, added: ['test_plan'] },
  });
  const decision = row(30, 'gate.decided', {
    kind: 'plan_approval', gate_id: 'first', ord: 2, by: 'human',
    re: 'gate.opened#first', decision: 'human_approved',
  });
  const acceptedSteps = [
    { ...steps[0]!, added_by: 'plan' }, { id: 'test_plan', catalog: 'test_plan', added_by: 'floor' },
    ...steps.slice(1).map(step => ({ ...step, added_by: 'plan' })),
  ];
  const accepted = row(40, 'plan.accepted', {
    proposal_id: 'p', by: 'human', plan_rev: 2, band: '40-69', steps: acceptedSteps,
  });
  const added = { id: 'architecture', catalog: 'architecture', added_by: 'floor', late: true };
  const revised = row(50, 'plan.revised', {
    plan_rev: 3, by: 'engine', proposal_id: null, reason: 'floor_raised', from_band: '40-69',
    to_band: '70-100', high_risk: true, added: [added],
  });
  const current = row(60, 'gate.opened', {
    kind: 'plan_approval', gate_id: 'second', ord: 4, reviewing_ord: 3, plan_rev: 3,
    band: '70-100', high_risk: true, diff: { from_rev: 2, added: ['architecture'] },
  });
  const team: RunTeamResponse = {
    runId: 'job', planRev: 2, rows: [proposal, accepted, revised],
    units: [{ ord: 2, rows: [prior, decision] }, { ord: 4, rows: [current] }],
  };
  const gate = {
    planRev: 3, ord: 4, prompt: 'Approve plan rev 3 before unit 4 runs (manual mode; band 70-100, high risk; manual mode): '
      + 'pa-scope → test_plan (floor) → work → architecture (floor) → verify → write. Floor added: architecture. Approve, approve with an edited plan, or reject.',
  };
  return { team, gate, proposal, prior, decision, accepted, acceptedSteps, revised, added, current };
}

describe('a higher floor after a previously approved plan', () => {
  it('shows both requirements, but names only this revision’s addition and keeps the held order and pool', () => {
    const { team, gate } = fixture();
    const view = planGateOf(team, gate);
    expect(view).toMatchObject({
      gateId: 'second', ord: 4, planRev: 3, floorAdded: ['architecture'],
      editSeed: ['test_plan', 'build', 'architecture', 'test', 'run'], editPools: [null, 2, null, null, null],
    });
    expect(view!.planSteps.filter(s => s.floor).map(s => s.id)).toEqual(['test_plan', 'architecture']);
    expect(floorAddedText(view!)).not.toContain('test_plan');
    expect(gateRows(view!, null).map(r => r.fixed)).toEqual(['scope', 'done', 'done', 'floor', null, null]);
  });

  it('keeps an earlier required step fixed even when it is still ahead of the cursor', () => {
    const { team, gate, acceptedSteps } = fixture();
    acceptedSteps.splice(3, 0, acceptedSteps.splice(1, 1)[0]!);
    gate.prompt = gate.prompt.replace('test_plan (floor) → ', '').replace('work → architecture (floor) → verify',
      'work → verify → architecture (floor) → test_plan (floor)');
    const view = planGateOf(team, gate);
    expect(view).not.toBeNull();
    const rows = gateRows(view!, null, new Map([['test_plan', 4]]));
    expect(rows.map(r => r.fixed)).toEqual(['scope', 'done', 'done', 'floor', 'floor', null]);
    expect(rows[4]!.pool).toBeNull();
    const draft = view!.editSeed.map(catalog => ({ id: catalog + '#1', catalog, added: false }));
    expect(moveStep(draft, 3, 1, orderContext(view!))).toHaveProperty('refused');
    expect(moveStep(draft, 4, -1, orderContext(view!))).toHaveProperty('refused');
  });

  it('keeps the ordinary first approval readable', () => {
    const { team, gate } = fixture();
    team.planRev = 1;
    team.rows.splice(1);
    team.units.pop();
    team.units[0]!.rows.pop();
    const view = planGateOf(team, { ...gate, ord: 2, planRev: 2,
      prompt: 'Approve plan rev 2 before unit 2 runs (manual mode): pa-scope → test_plan (floor) → work → verify → write.' });
    expect(view).toMatchObject({ ord: 2, planRev: 2, floorAdded: ['test_plan'], editSeed: ['test_plan', 'build', 'test', 'run'] });
  });

  function withoutPriorFloor(f: ReturnType<typeof fixture>) {
    f.gate.prompt = f.gate.prompt.replace('test_plan (floor) → ', '');
    f.acceptedSteps.splice(1, 1);
    f.prior.payload.diff = { from_rev: 1, added: [] };
    f.gate.prompt = f.gate.prompt.replace('unit 4', 'unit 3');
    f.gate.ord = f.team.units[1]!.ord = 3;
    Object.assign(f.current.payload, { ord: 3, reviewing_ord: 2 });
  }

  function fourth(f: ReturnType<typeof fixture>) {
    f.team.planRev = 3;
    f.revised.payload.plan_rev = f.current.payload.plan_rev = f.gate.planRev = 4;
    f.gate.prompt = f.gate.prompt.replace('rev 3', 'rev 4');
    f.current.payload.diff = { from_rev: 3, added: ['architecture'] };
  }

  function edited(f: ReturnType<typeof fixture>) {
    fourth(f);
    f.decision.payload.decision = 'human_amended';
    const edit = row(35, 'plan.proposed', {
      by: 'human', kind: 'edit', proposal_id: 'edit', base_rev: 1,
      steps: [{ id: '', catalog: 'build', pool: 2 }, { id: '', catalog: 'test' }, { id: '', catalog: 'run' },
        { id: '', catalog: 'review' }],
    });
    f.team.rows.push(edit);
    f.accepted.payload.plan_rev = 3;
    f.accepted.payload.proposal_id = 'edit';
    f.acceptedSteps.push({ id: 'review', catalog: 'review', added_by: 'plan' });
    f.gate.prompt = f.gate.prompt.replace('write.', 'write → review.');
  }

  it.each([false, true])('reconciles a plain approval or an on-gate edit without an inherited requirement (edit %s)', editing => {
    const f = fixture();
    withoutPriorFloor(f);
    if (editing) {
      edited(f);
      f.team.rows.at(-1)!.payload.steps = f.acceptedSteps.map(({ id, catalog }) => ({ id, catalog }));
    }
    const view = planGateOf(f.team, f.gate);
    expect(view?.editSeed).toEqual(['build', 'architecture', 'test', 'run', ...(editing ? ['review'] : [])]);
    expect(view?.floorAdded).toEqual(['architecture']);
  });

  it('follows an explicit edit before a raise without losing an earlier requirement', () => {
    const f = fixture();
    edited(f);
    expect(planGateOf(f.team, f.gate)?.editSeed).toEqual(['test_plan', 'build', 'architecture', 'test', 'run', 'review']);
    f.decision.payload.decision = 'human_approved';
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it.each(['pa_added', 'member_request', 'floor_raised'])('keeps a prior accepted %s revision and reconciles the next change', reason => {
    const f = fixture();
    fourth(f);
    const mandatory = reason === 'floor_raised';
    const id = mandatory ? 'design' : 'proof';
    const addition = { id, catalog: mandatory ? 'design' : 'review', added_by: mandatory ? 'floor' : 'plan' };
    const proposal_id = mandatory ? null : 'extra';
    if (!mandatory) f.team.rows.push(row(41, 'plan.proposed', { proposal_id, base_rev: 2, kind: 'change',
      steps: [{ id, catalog: 'review' }] }));
    const change = row(42, 'plan.revised', { reason, by: 'engine', proposal_id, plan_rev: 3,
      from_band: '40-69', to_band: '40-69', high_risk: false, added: [{ ...addition, late: mandatory }] });
    const steps = [...f.acceptedSteps];
    steps.splice(mandatory ? 2 : 4, 0, addition);
    const receipt = row(47, 'plan.accepted', { steps, proposal_id, plan_rev: 3, band: '40-69', high_risk: false, by: 'human' });
    f.team.rows.push(change, receipt);
    f.team.units[1]!.rows.unshift(
      row(44, 'gate.opened', { kind: 'plan_approval', gate_id: 'extra', ord: 4, reviewing_ord: 3, plan_rev: 3,
        band: '40-69', high_risk: false, diff: { from_rev: 2, added: mandatory ? ['design'] : [] } }),
      row(46, 'gate.decided', { kind: 'plan_approval', gate_id: 'extra', ord: 4, by: 'human',
        decision: 'human_approved', re: 'gate.opened#extra' }),
    );
    if (mandatory) {
      f.gate.prompt = f.gate.prompt.replace('unit 4', 'unit 5').replace('work →', 'work → design (floor) →');
      f.team.units[1]!.rows.pop();
      f.gate.ord = 5;
      Object.assign(f.current.payload, { ord: 5, reviewing_ord: 4 });
      f.team.units.push({ ord: 5, rows: [f.current] });
    } else f.gate.prompt = f.gate.prompt.replace('verify → write', 'verify → proof → write');
    const view = planGateOf(f.team, f.gate);
    expect(view?.planSteps.map(s => s.id)).toEqual(mandatory
      ? ['pa-scope', 'test_plan', 'work', 'design', 'architecture', 'verify', 'write']
      : ['pa-scope', 'test_plan', 'work', 'architecture', 'verify', 'proof', 'write']);
    expect(view?.floorAdded).toEqual(['architecture']);
    expect(view?.planSteps.filter(s => s.floor)).toHaveLength(mandatory ? 3 : 2);
    change.payload.plan_rev = 2;
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('uses required identity with a parity alias and preserves a separate test with the same catalog', () => {
    const f = fixture();
    Object.assign(f.added, { id: 'parity', catalog: 'test' });
    f.current.payload.diff = { from_rev: 2, added: ['test'] };
    f.gate.prompt = f.gate.prompt.replace('architecture (floor)', 'parity (floor)').replace('added: architecture', 'added: test');
    const view = planGateOf(f.team, f.gate);
    expect(view?.planSteps[3]).toMatchObject({ id: 'parity', catalog: 'test', floor: true });
    expect(gateRows(view!, null).map(r => r.fixed)).toEqual(['scope', 'done', 'done', 'floor', null, null]);
  });

  it('resolves a reserved -floor-N id only when every lower name is occupied', () => {
    const f = fixture();
    const proposal = f.proposal.payload.steps as Array<{ id: string }>;
    proposal[2]!.id = f.acceptedSteps[3]!.id = 'architecture';
    proposal[3]!.id = f.acceptedSteps[4]!.id = 'architecture-floor';
    f.added.id = 'architecture-floor-2';
    f.gate.prompt = f.gate.prompt.replace('architecture (floor) → verify → write', 'architecture-floor-2 (floor) → architecture → architecture-floor');
    expect(planGateOf(f.team, f.gate)?.planSteps[3]).toMatchObject({ id: 'architecture-floor-2', catalog: 'architecture', floor: true });
    f.added.id = 'architecture-floor-3';
    f.gate.prompt = f.gate.prompt.replace('floor-2', 'floor-3');
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('keeps a proposal-only text preview while refusing an actionable view on broken history', () => {
    const f = fixture();
    f.team.rows.splice(1, 1);
    const preview = planGateOf(f.team, f.gate.prompt);
    expect(preview?.planSteps.map(s => s.id)).toEqual(['pa-scope', 'work', 'verify', 'write']);
    expect(preview?.editSeed).toEqual([]);
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('uses the accepted plan when a PA proposes only an extra step, with no new mandatory step', () => {
    const f = fixture();
    const pa = row(42, 'plan.proposed', { proposal_id: 'pa', base_rev: 2, kind: 'change',
      steps: [{ id: '', catalog: 'review' }] });
    f.team.rows.push(pa);
    Object.assign(f.added, { id: 'review', catalog: 'review', added_by: 'plan', late: false });
    Object.assign(f.revised.payload, { reason: 'pa_added', proposal_id: 'pa' });
    f.current.payload.diff = { from_rev: 2, added: [] };
    f.gate.prompt = f.gate.prompt.replace('architecture (floor)', 'review').replace('. Floor added: architecture', '');
    const view = planGateOf(f.team, f.gate);
    expect(view?.floorAdded).toEqual([]);
    expect(view?.editSeed).toEqual(['test_plan', 'build', 'review', 'test', 'run']);
    pa.payload.steps = [{ id: 'review', catalog: 'deliver' }];
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('requires an explicit automatic acceptance when the earlier human gate is absent', () => {
    const f = fixture();
    f.team.units.shift();
    Object.assign(f.accepted.payload, { by: 'engine', mode: 'auto' });
    expect(planGateOf(f.team, f.gate)?.floorAdded).toEqual(['architecture']);
    f.accepted.payload.mode = 'manual';
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('does not let disagreement about a recorded band turn a plain no-floor request into permission', () => {
    const f = fixture();
    withoutPriorFloor(f);
    f.revised.payload.from_band = '0-19';
    expect(planGateOf(f.team, f.gate)).toBeNull();
    f.revised.payload.from_band = '40-69';
    f.team.planRev = 1;
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  function refuseAt(f: ReturnType<typeof fixture>, earlier = false) {
    const opening = earlier ? f.prior : f.current;
    const previous = opening.payload;
    const base_rev = earlier ? 1 : 2;
    const id = opening.event_id;
    const gateId = String(previous.gate_id);
    const ord = previous.ord;
    const unit = f.team.units.find(u => u.ord === ord)!;
    Object.assign(previous, { attempt: 0, by: 'engine', mode: 'manual', reason: 'manual_mode' });
    const answer = row(id + 1, 'gate.decided', {
      by: 'human', kind: 'plan_approval', gate_id: gateId, ord, attempt: 0,
      re: 'gate.opened#' + gateId, decision: 'human_amended',
    });
    const edit = row(id + 2, 'plan.proposed', {
      by: 'human', kind: 'edit', base_rev, proposal_id: 'declined',
      steps: [{ id: 'unavailable', catalog: 'unavailable' }],
    });
    const refusal = row(id + 4, 'plan.refused', { by: 'engine', base_rev, proposal_id: 'declined', reason: 'unknown phase' });
    const next = row(id + 5, 'gate.opened', { ...previous, gate_id: gateId + '-reopened' });
    unit.rows.push(answer, next);
    f.team.rows.push(edit, row(id + 3, 'path.scored', { score: 99, score_source: 'intent:declined' }), refusal);
    if (earlier) Object.assign(f.decision.payload, { gate_id: next.payload.gate_id, re: 'gate.opened#' + next.payload.gate_id, attempt: 0 });
    else f.gate.prompt = f.gate.prompt.replace('. Approve,', '. The previous edit was refused: unknown phase. Approve,');
    return { opening, answer, edit, refusal, next };
  }

  it('uses only the new opening after an edit is refused at a raised gate', () => {
    const f = fixture();
    refuseAt(f);
    expect(planGateOf(f.team, f.gate)).toMatchObject({
      gateId: 'second-reopened', planRev: 3, ord: 4, score: null, floorAdded: ['architecture'],
      editSeed: ['test_plan', 'build', 'architecture', 'test', 'run'],
    });
  });

  it('keeps the earlier approval of a reopened plan, even if its floor was empty', () => {
    const f = fixture();
    withoutPriorFloor(f);
    refuseAt(f, true);
    expect(planGateOf(f.team, f.gate)).toMatchObject({
      gateId: 'second', planRev: 3, score: null, editSeed: ['build', 'architecture', 'test', 'run'],
    });
  });

  it('does not erase an approval disguised as a refused amendment', () => {
    const f = fixture();
    withoutPriorFloor(f);
    const { answer } = refuseAt(f, true);
    answer.payload.decision = 'human_approved';
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  const mismatched: Record<string, (group: ReturnType<typeof refuseAt>) => void> = {
    'missing prior opening': g => { g.opening.event_type = 'unknown'; },
    'non-amendment decision': g => { g.answer.payload.decision = 'human_rejected'; },
    'different decision reference': g => { g.answer.payload.re = 'gate.opened#other'; },
    'different attempt': g => { g.answer.payload.attempt = 1; },
    'different author': g => { g.edit.payload.by = 'agent'; },
    'non-edit proposal': g => { g.edit.payload.kind = 'change'; },
    'different base': g => { g.edit.payload.base_rev = 1; },
    'decision after proposal': g => { g.answer.event_id = g.edit.event_id + 1; },
    'missing refusal': g => { g.refusal.event_type = 'unknown'; },
    'unrelated refusal': g => { g.refusal.payload.proposal_id = 'unrelated'; },
    'reused proposal identity': g => { g.edit.payload.proposal_id = g.refusal.payload.proposal_id = 'p'; },
    'non-engine refusal': g => { g.refusal.payload.by = 'agent'; },
    'different refusal revision': g => { g.refusal.payload.base_rev = 1; },
    'reused gate identity': g => { g.next.payload.gate_id = g.opening.payload.gate_id; },
    'different old gate revision': g => { g.opening.payload.plan_rev = 2; },
    'changed old delta': g => { g.opening.payload.diff = { from_rev: 2, added: ['test_plan'] }; },
    'different old band': g => { g.opening.payload.band = '40-69'; },
    'different old unit': g => { g.opening.payload.ord = 3; },
  };
  it.each(Object.entries(mismatched))('refuses to skip a group with %s', (_reason, change) => {
    const f = fixture();
    change(refuseAt(f));
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it.each([[false, false], [true, false], [false, true]])('posts the redacted twelve-step approval (editing %s, reopened %s)', async (editing, reopened) => {
    const f = fixture();
    const def = [
      ['pa-scope', 'understand'], ['scope', 'understand'], ['source-discovery', 'understand'],
      ['test_plan', 'test_plan'], ['design', 'design'], ['build', 'build'], ['architecture', 'architecture'],
      ['test', 'test'], ['security-review', 'security_review'], ['observability-review', 'review'],
      ['install-plan', 'run'], ['install', 'run'],
    ] as const;
    const all = def.map(([id, catalog]) => ({ id, catalog, added_by: id === 'test_plan' || id === 'architecture' ? 'floor' : 'plan' }));
    const mutable = all.filter(s => s.added_by === 'plan');
    f.proposal.payload.steps = mutable.map(({ id, catalog }) => ({ id, catalog }));
    f.accepted.payload.steps = all.filter(s => s.id !== 'architecture');
    const seed = row(1, 'plan.accepted', { by: 'engine', proposal_id: null, plan_rev: 1, steps: [{ id: 'pa-scope', catalog: 'understand' }] });
    f.team.rows.unshift(seed);
    [f.prior.event_id, f.decision.event_id, f.accepted.event_id, f.revised.event_id, f.current.event_id] =
      [146397, 146471, 146472, 151527, 151529];
    Object.assign(f.current.payload, { ord: 7, reviewing_ord: 6 });
    f.gate.ord = f.team.units[1]!.ord = 7;
    f.gate.prompt = 'Approve plan rev 3 before unit 7 runs (manual mode; band 70-100, high risk; manual mode): '
      + 'pa-scope → scope → source-discovery → test_plan (floor) → design → build → architecture (floor) → test → security-review → observability-review → install-plan → install. Floor added: architecture. Approve, approve with an edited plan, or reject.';
    if (reopened) refuseAt(f);
    const gateSeq = reopened ? 7 : 6;
    const { useGateStore } = await import('../src/store/gates.js');
    const { loadPlanGate, usePlanGateStore } = await import('../src/store/planGates.js');
    const { gateDraftPlan } = await import('../src/board/planDraft.js');
    const { commitGateDecision } = await import('../src/board/gateActions.js');
    const { markProposalRunForTest } = await import('../src/board/planRevBinding.js');
    const { flushDecisionsForTest, resetDecisionsForTest } = await import('../src/board/undoQueue.js');
    const gate = { ...f.gate, runId: 'job', receivedAt: 12, lifecycle: 'open' as const, gateKind: 'plan_approval', gateSeq };
    const posts: unknown[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://test.invalid').pathname;
      if (init?.method === 'POST') posts.push({ path, body: JSON.parse(String(init.body)) });
      return Response.json(path.endsWith('/team') ? f.team : { status: 'ok' });
    });
    try {
      resetDecisionsForTest();
      markProposalRunForTest('job');
      useGateStore.setState({ gates: { job: gate } });
      await loadPlanGate('job');
      const view = usePlanGateStore.getState().byRun.job;
      expect(view?.gateId).toBe(reopened ? 'second-reopened' : 'second');
      expect(view?.planSteps.map(s => [s.id, s.catalog])).toEqual(def);
      expect(view?.planSteps.filter(s => s.floor).map(s => s.id)).toEqual(['test_plan', 'architecture']);
      expect(view?.floorAdded).toEqual(['architecture']);
      const amend = gateDraftPlan({ seed: view!.editSeed, added: ['review'], order: null });
      const outcome = commitGateDecision('job', editing ? { approve: true, plan: amend } : { approve: true }, { expect: gate });
      await flushDecisionsForTest();
      expect(await outcome).toBe('sent');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ path: '/api/v1/runs/job/gate', body: { approve: true, planRev: 3, ord: 7, gateSeq } });
      const body = (posts[0] as { body: { plan?: { steps: Array<{ catalog: string }> } } }).body;
      if (editing) expect(body.plan?.steps.map(s => s.catalog)).toEqual([...def.slice(1).map(s => s[1]), 'review']);
      else expect(body.plan).toBeUndefined();
    } finally {
      resetDecisionsForTest();
      markProposalRunForTest('job', false);
      useGateStore.setState({ gates: {}, approaching: {} });
      usePlanGateStore.setState({ byRun: {}, readFor: {} });
      vi.unstubAllGlobals();
    }
  });

  it.each(['refresh', 'reopen', 'plain'] as const)('binds plan changes to the complete gate read (%s)', async scenario => {
    const f = fixture();
    const gate = { ...f.gate, runId: 'job', receivedAt: 12, lifecycle: 'open', gateKind: 'plan_approval', gateSeq: 6 };
    const { createElement } = await import('react');
    const { act, cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react');
    const { makeView } = await import('./factories.js');
    const { ProposalCard } = await import('../src/components/session/ProposalCard.js');
    const { useGateStore } = await import('../src/store/gates.js');
    const { loadPlanGate, usePlanGateStore, planGateFresh } = await import('../src/store/planGates.js');
    const { addGateDraftStep, usePlanDrafts } = await import('../src/store/planDrafts.js');
    const { gateInstance } = await import('../src/board/proposalCard.js');
    const { markProposalRunForTest } = await import('../src/board/planRevBinding.js');
    const { flushDecisionsForTest, resetDecisionsForTest } = await import('../src/board/undoQueue.js');
    const run = makeView({ id: 'job', status: 'awaiting_human', problem: 'Build and verify' });
    const chain = { source: 'units' as const, steps: [], proposed: false, transportLine: null, done: 0, total: 0, checked: null };
    const posts: Array<{ path: string; body: { plan?: { steps: Array<{ catalog: string; pool?: number }> } } }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://test.invalid').pathname;
      if (init?.method === 'POST') posts.push({ path, body: JSON.parse(String(init.body)) });
      return Response.json(path.endsWith('/team') ? f.team : { status: 'ok' });
    });
    try {
      resetDecisionsForTest();
      markProposalRunForTest('job');
      useGateStore.setState({ gates: { job: gate } });
      render(createElement(ProposalCard, { view: run, chain }));
      const current = () => usePlanGateStore.getState().byRun.job;
      await waitFor(() => expect(current()?.gateId).toBe('second'));
      if (scenario !== 'plain') {
        act(() => addGateDraftStep('job', gateInstance(gate)!, current()!.editSeed, 'review'));
        expect(screen.getByTestId('session-proposal-go').textContent).toBe('Approve with these changes');
      }
      if (scenario === 'refresh') {
        // Same opening, but a partial refresh no longer proves the accepted steps or pool.
        f.team.rows.splice(1, 1);
        await act(async () => { await loadPlanGate('job'); });
        expect(current()).toBeNull();
        expect(planGateFresh(usePlanGateStore.getState().readFor.job, gate)).toBe(true);
        fireEvent.click(screen.getByTestId('session-proposal-option'));
        const amend = screen.queryByRole('button', { name: 'Approve with these changes' });
        if (amend) fireEvent.click(amend);
        await act(async () => { await flushDecisionsForTest(); });
        expect(posts).toEqual([]);
        expect(screen.getByTestId('session-proposal-option')).toBeDisabled();
        expect(usePlanDrafts.getState().gate.job?.added).toEqual(['review']);
        f.team.rows.splice(1, 0, f.accepted);
        fireEvent.click(screen.getByRole('button', { name: 'Reload plan' }));
        await waitFor(() => expect(screen.getByTestId('session-proposal-go').textContent).toBe('Approve with these changes'));
      } else if (scenario === 'reopen') {
        // A new opening can have the same ordinal and browser timestamp.
        const next = { ...gate, gateSeq: 7 };
        act(() => useGateStore.setState({ gates: { job: next } }));
        await waitFor(() => expect(planGateFresh(usePlanGateStore.getState().readFor.job, next)).toBe(true));
        expect(screen.queryByTestId('session-proposal-draft')).toBeNull();
      }
      fireEvent.click(screen.getByTestId('session-proposal-go'));
      expect(posts).toEqual([]);
      await act(async () => { await flushDecisionsForTest(); });
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ path: '/api/v1/runs/job/gate', body: {
        approve: true, planRev: 3, ord: 4, gateSeq: scenario === 'reopen' ? 7 : 6,
      } });
      if (scenario === 'refresh') {
        expect(posts[0]!.body.plan?.steps).toEqual([
          { catalog: 'test_plan' }, { catalog: 'build', pool: 2 }, { catalog: 'architecture' },
          { catalog: 'test' }, { catalog: 'run' }, { catalog: 'review' },
        ]);
      } else expect(posts[0]!.body.plan).toBeUndefined();
    } finally {
      cleanup();
      resetDecisionsForTest();
      markProposalRunForTest('job', false);
      useGateStore.setState({ gates: {}, approaching: {} });
      usePlanGateStore.setState({ byRun: {}, readFor: {} });
      vi.unstubAllGlobals();
    }
  });

  const corrupt: Record<string, (f: ReturnType<typeof fixture>) => void> = {
    'missing proposal': f => f.team.rows.shift(),
    'unrelated proposal': f => { f.proposal.payload.proposal_id = 'other'; },
    'not approved': f => { f.decision.payload.decision = 'human_rejected'; },
    'wrong decision': f => { f.decision.payload.gate_id = 'unrelated'; },
    'wrong opening reference': f => { f.decision.payload.re = 'gate.opened#second'; },
    'missing decision': f => f.team.units[0]!.rows.pop(),
    'missing approval opening': f => f.team.units[0]!.rows.shift(),
    'disconnected run': f => { f.accepted.payload.run_id = 'another'; },
    'additional unresolved plan gate': f => f.team.units[0]!.rows.unshift({ ...f.prior, event_id: 5,
      payload: { ...f.prior.payload, gate_id: 'orphan' } }),
    'different gate reusing an id': f => f.team.units[0]!.rows.unshift({ ...f.prior, event_id: 5,
      payload: { ...f.prior.payload, kind: 'unit_review' } }),
    'wrong decision sequence': f => { f.decision.event_id = 40; },
    'extra approval': f => f.team.units[0]!.rows.push({ ...f.decision, event_id: 31 }),
    'previous gate ordinal': f => { f.prior.payload.ord = 1; },
    'current gate ordinal': f => { f.gate.ord = 2; },
    'wrong current revision': f => { f.gate.planRev = 4; },
    'missing acceptance': f => f.team.rows.splice(1, 1),
    'stale acceptance': f => { f.accepted.payload.plan_rev = 1; },
    'wrong accepted revision': f => { f.team.planRev = 3; },
    'wrong prior diff': f => { f.prior.payload.diff = { from_rev: 1, added: [] }; },
    'truncated history and dropped requirement': f => {
      f.team.rows.splice(1);
      f.team.units.shift();
      f.gate.prompt = f.gate.prompt.replace('test_plan (floor) → ', '');
    },
    'later substituted proposal': f => {
      f.team.rows.push({ ...f.proposal, event_id: 55, payload: { ...f.proposal.payload, base_rev: 2 } });
      f.gate.prompt = f.gate.prompt.replace('test_plan (floor) → ', '');
    },
    'no source and dropped requirement': f => {
      f.team.rows.shift();
      f.gate.prompt = f.gate.prompt.replace('pa-scope → test_plan (floor) → work → ', '').replace(' → verify → write', '');
    },
    'pool substitution': f => { Object.assign(f.acceptedSteps[2]!, { pool: 3 }); },
    'proposal substitution': f => { f.acceptedSteps[2]!.catalog = 'deliver'; },
    'substituted requirement': f => { f.acceptedSteps[1]!.catalog = 'review'; },
    'duplicate step': f => f.acceptedSteps.push(f.acceptedSteps[1]!),
    'missing revision': f => f.team.rows.pop(),
    'wrong revision': f => { f.revised.payload.reason = 'pa_added'; },
    'wrong base': f => { f.current.payload.diff = { from_rev: 1, added: ['architecture'] }; },
    'mismatched delta': f => { f.added.id = 'different'; },
    'substituted delta': f => { f.added.catalog = 'deliver'; },
    'unverified delta': f => { f.added.added_by = 'plan'; },
    'invalid delta': f => { f.revised.payload.added = [null]; },
    'wrong unit': f => { f.team.units[1]!.ord = 2; },
    'already decided': f => f.team.units[1]!.rows.push({ ...f.decision, event_id: 70,
      payload: { ...f.decision.payload, gate_id: 'second', ord: 4, re: 'gate.opened#second' } }),
  };
  it.each(Object.entries(corrupt))('refuses %s', (_reason, change) => {
    const f = fixture();
    change(f);
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it.each([
    ['band 70-100', 'band 40-69'], ['high risk', 'low risk'], ['work →', 'work → →'],
    ['before unit 4', 'before unit 3'], ['rev 3', 'rev 2'], ['test_plan (floor) → ', ''],
    ['test_plan (floor)', 'test_plan'], ['work →', 'work (floor) →'], ['verify → write', 'write → verify'],
    ['test_plan (floor) → work', 'work → test_plan (floor)'], ['architecture (floor)', 'architecture'],
    ['architecture (floor) → verify', 'verify → architecture (floor)'], ['Floor added: architecture', 'Floor added: test_plan'],
  ])('refuses a prompt substituting %s with %s', (from, to) => {
    const { team, gate } = fixture();
    expect(gate.prompt).toContain(from);
    expect(planGateOf(team, { ...gate, prompt: gate.prompt.replace(from, to) })).toBeNull();
  });
});
