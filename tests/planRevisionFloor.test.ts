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

// Core replan_tests: the author's mid-run addition is accepted on its own.
// A diff or a PA request can still require approval at the very same boundary.
describe('a human mid-run edit before a held revision', () => {
  function research(sameBoundary = true) {
    const step = (id: string) => ({ id, catalog: id, added_by: 'plan' });
    const initial = [step('produce'), step('critique')];
    const proposal = row(1, 'plan.proposed', { by: 'human', kind: 'initial', proposal_id: 'start', base_rev: null,
      steps: initial.map(({ id, catalog }) => ({ id, catalog })) });
    const first = row(3, 'plan.accepted', { by: 'engine', mode: 'auto', proposal_id: 'start',
      plan_rev: 1, band: '0-19', high_risk: false, steps: initial });
    const request = row(10, 'plan.proposed', { by: 'human', kind: 'edit', proposal_id: 'research', base_rev: 1,
      steps: [{ id: '', catalog: 'understand' }] });
    const accepted = [step('understand'), ...initial];
    const receipt = row(sameBoundary ? 14 : 11, 'plan.accepted', { by: 'human', mode: 'auto', proposal_id: 'research',
      plan_rev: 2, band: '0-19', high_risk: false, steps: accepted });
    const required = ['test_plan', 'design', 'architecture'];
    const revision = row(13, 'plan.revised', { by: 'engine', reason: 'floor_raised', proposal_id: null, plan_rev: 3,
      from_band: '0-19', to_band: '70-100', high_risk: true,
      added: required.map(id => ({ ...step(id), added_by: 'floor', late: true })) });
    const opening = row(15, 'gate.opened', { kind: 'plan_approval', by: 'engine', gate_id: 'raised', ord: 2,
      reviewing_ord: 1, plan_rev: 3, band: '70-100', high_risk: true, diff: { from_rev: 2, added: required } });
    const team: RunTeamResponse = { runId: 'job', planRev: 2, rows: [proposal, first, request, receipt, revision],
      units: [{ ord: 2, rows: [opening] }] };
    const gate = { ord: 2, planRev: 3, prompt: 'Approve plan rev 3 before unit 2 runs (the plan moved into high risk; '
      + 'band 70-100, high risk; auto mode): produce → understand → test_plan (floor) → design (floor) → '
      + 'architecture (floor) → critique. Floor added: test_plan, design, architecture.' };
    return { team, gate, request, receipt, accepted, revision, opening };
  }

  it.each([true, false])('keeps the completed prefix, research and every check (same boundary %s)', same => {
    const { team, gate } = research(same);
    const view = planGateOf(team, gate);
    expect(view?.editSeed).toEqual(['produce', 'understand', 'test_plan', 'design', 'architecture', 'critique']);
    expect(gateRows(view!, null).map(s => s.fixed)).toEqual(['done', null, 'floor', 'floor', 'floor', null]);
  });

  it('still holds the separate PA addition in manual mode', () => {
    const { team, gate, receipt, revision, opening } = research();
    receipt.payload.mode = 'manual';
    team.rows.push(row(12, 'plan.proposed', { by: 'pa', kind: 'change', base_rev: 2, proposal_id: 'pa',
      steps: [{ id: '', catalog: 'design' }] }));
    Object.assign(revision.payload, { reason: 'pa_added', proposal_id: 'pa', to_band: '0-19', high_risk: false,
      added: [{ id: 'design', catalog: 'design', added_by: 'plan', late: true }] });
    Object.assign(opening.payload, { band: '0-19', high_risk: false, diff: { from_rev: 2, added: [] } });
    gate.prompt = 'Approve plan rev 3 before unit 2 runs (manual mode; band 0-19; manual mode): produce → understand → design → critique.';
    expect(planGateOf(team, gate)?.editSeed).toEqual(['produce', 'understand', 'design', 'critique']);
  });

  it('cannot discard or relabel a previously required step, even with a matching prompt', () => {
    const { team, gate, accepted, acceptedSteps, revised, current } = fixture();
    accepted.payload.high_risk = false;
    const extra = { id: 'follow', catalog: 'review', pool: 2 };
    const steps = [...acceptedSteps.map(s => ({ ...s })), { ...extra, added_by: 'plan' }];
    team.rows.push(row(41, 'plan.proposed', { by: 'human', kind: 'edit', proposal_id: 'more', base_rev: 2, steps: [extra] }),
      row(42, 'plan.accepted', { by: 'human', proposal_id: 'more', plan_rev: 3, mode: 'manual',
        band: '40-69', high_risk: false, steps }));
    team.planRev = 3;
    gate.planRev = current.payload.plan_rev = revised.payload.plan_rev = 4;
    current.payload.diff = { from_rev: 3, added: ['architecture'] };
    gate.prompt = gate.prompt.replace('rev 3', 'rev 4').replace('write.', 'write → follow.');
    expect(planGateOf(team, gate)?.editPools?.at(-1)).toBe(2);
    steps[1]!.added_by = 'plan';
    gate.prompt = gate.prompt.replace('test_plan (floor)', 'test_plan');
    expect(planGateOf(team, gate)).toBeNull();
    steps.splice(1, 1);
    gate.prompt = gate.prompt.replace('test_plan → ', '');
    expect(planGateOf(team, gate)).toBeNull();
  });

  // Revisions two and three share a dispatch. Core publishes just one
  // receipt, after all the facts, and only for the last accepted revision.
  function together(kind: 'edits' | 'edit-floor' | 'floor-pa' | 'held') {
    const f = research();
    const { team, gate, receipt, opening, revision, accepted } = f;
    const step = (id: string, added_by = 'plan') => ({ id, catalog: id, added_by });
    const edit = kind === 'edits';
    const held = kind === 'held';
    const pa = held || kind === 'floor-pa';
    const prior = edit ? [step('test_plan')] : [step('test_plan', 'floor'), step('design', 'floor')];
    const raised = row(pa ? 10 : 11, 'plan.revised', { by: 'engine', reason: 'floor_raised', proposal_id: null,
      plan_rev: pa ? 2 : 3, from_band: '0-19', to_band: '40-69', high_risk: false,
      added: prior.map(s => ({ ...s, late: true })) });
    const extra = row(11, 'plan.proposed', { by: edit ? 'human' : 'pa', kind: edit ? 'edit' : 'change',
      base_rev: held ? 1 : 2, proposal_id: 'extra', steps: [{ id: '', catalog: edit ? 'test_plan' : 'understand' }] });
    const change = row(12, 'plan.revised', { by: 'engine', reason: 'pa_added', proposal_id: 'extra', plan_rev: 3,
      from_band: held ? '70-100' : '40-69', to_band: held ? '70-100' : '40-69', high_risk: held,
      added: [{ ...step('understand'), late: true }] });
    team.rows.splice(2);
    if (held) {
      revision.event_id = 10;
      revision.payload.plan_rev = 2;
      team.rows.push(revision, extra, change);
      team.planRev = 1;
      opening.payload.diff = { from_rev: 1, added: ['test_plan', 'design', 'architecture'] };
    } else {
      const required = edit ? ['design', 'architecture'] : ['architecture'];
      team.rows.push(...(pa ? [raised, extra, change] : [f.request, edit ? extra : raised]), receipt, revision);
      receipt.event_id = edit ? 14 : 13;
      const band = edit ? '0-19' : '40-69';
      accepted.splice(1, 0, ...prior);
      Object.assign(receipt.payload, { plan_rev: 3, band, by: edit ? 'human' : 'engine',
        proposal_id: edit || pa ? 'extra' : null });
      Object.assign(revision.payload, { plan_rev: 4, from_band: band,
        added: required.map(id => ({ ...step(id, 'floor'), late: true })) });
      team.planRev = 3;
      gate.planRev = opening.payload.plan_rev = 4;
      opening.payload.diff = { from_rev: 3, added: required };
      gate.prompt = gate.prompt.replace('rev 3', 'rev 4').replace('test_plan, design, architecture', required.join(', '));
      if (edit) gate.prompt = gate.prompt.replace('test_plan (floor)', 'test_plan');
      else {
        revision.event_id = 14;
        gate.ord = team.units[0]!.ord = opening.payload.ord = 3;
        opening.payload.reviewing_ord = 2;
        gate.prompt = gate.prompt.replace('unit 2', 'unit 3');
      }
    }
    return { ...f, raised, extra, change };
  }

  it.each(['edits', 'edit-floor', 'floor-pa', 'held'] as const)('replays all changes in order (%s)', kind => {
    const { team, gate } = together(kind);
    const view = planGateOf(team, gate);
    expect(view?.editSeed).toEqual(['produce', 'understand', 'test_plan', 'design', 'architecture', 'critique']);
    expect(view?.planSteps.filter(s => s.floor).map(s => s.id)).toEqual(
      kind === 'edits' ? ['design', 'architecture'] : ['test_plan', 'design', 'architecture']);
  });

  it('requires every addition, the linked bases and the final receipt', () => {
    const a = together('edits');
    a.receipt.payload.proposal_id = 'research';
    expect(planGateOf(a.team, a.gate)).toBeNull();
    const b = together('edit-floor');
    b.accepted[1]!.added_by = 'plan';
    expect(planGateOf(b.team, b.gate)).toBeNull();
    const c = together('floor-pa');
    c.extra.payload.base_rev = 1;
    expect(planGateOf(c.team, c.gate)).toBeNull();
    const d = together('held');
    d.team.rows.splice(2, 1);
    expect(planGateOf(d.team, d.gate)).toBeNull();
    const e = together('edit-floor');
    e.receipt.payload.by = 'human';
    expect(planGateOf(e.team, e.gate)).toBeNull();
    const f = together('edits');
    f.extra.payload.steps = [{ id: '', catalog: 'understand' }];
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('keeps the floor activated by a first creator and still holds the next PA change', () => {
    const f = research();
    const step = (id: string) => ({ id, catalog: id, added_by: 'plan' });
    const initial = [step('understand'), step('critique')];
    const first = f.team.rows[1]!.payload;
    f.team.rows[0]!.payload.steps = initial.map(({ id, catalog }) => ({ id, catalog }));
    Object.assign(first, { steps: initial, band: '70-100', by: 'human', mode: 'manual' });
    f.team.rows[1]!.event_id = 4;
    f.team.units.unshift({ ord: 1, rows: [
      row(2, 'gate.opened', { kind: 'plan_approval', gate_id: 'first', ord: 1, plan_rev: 1, band: '70-100',
        diff: { from_rev: null, added: [] } }),
      row(3, 'gate.decided', { kind: 'plan_approval', gate_id: 'first', ord: 1, by: 'human',
        re: 'gate.opened#first', decision: 'human_approved' }),
    ] });
    f.receipt.payload.mode = 'manual';
    f.request.payload.steps = [{ id: '', catalog: 'produce' }];
    const required = ['test_plan', 'design', 'architecture'].map(id => ({ ...step(id), added_by: 'floor' }));
    Object.assign(f.receipt.payload, { high_risk: true, band: '70-100',
      steps: [initial[0], ...required, step('produce'), initial[1]] });
    f.team.rows.push(row(12, 'plan.proposed', { by: 'a', kind: 'change', proposal_id: 'extra', base_rev: 2,
      steps: [{ id: '', catalog: 'test' }] }));
    Object.assign(f.revision.payload, { reason: 'member_request', proposal_id: 'extra', from_band: '70-100',
      added: [{ ...step('test'), late: false }] });
    f.opening.payload.diff = { from_rev: 2, added: [] };
    f.gate.prompt = 'Approve plan rev 3 before unit 2 runs (manual mode; band 70-100, high risk; manual mode): '
      + 'understand → test_plan (floor) → design (floor) → architecture (floor) → produce → test → critique.';
    const view = planGateOf(f.team, f.gate);
    expect(view?.floorAdded).toEqual([]);
    expect(view?.planSteps.filter(s => s.floor).map(s => s.id)).toEqual(required.map(s => s.id));
    f.gate.prompt = f.gate.prompt.replace('architecture (floor)', 'architecture');
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  it('checks the exact accepted base of each refusal before, inside and after a batch', () => {
    const f = together('edits');
    for (const e of [...f.team.rows, f.opening]) e.event_id *= 10;
    function refused(n: number, base_rev: number, human: boolean) {
      const proposal_id = 'skip-' + n;
      const q = row(n, 'plan.proposed', { by: human ? 'human' : 'a', kind: human ? 'edit' : 'change',
        proposal_id, base_rev, steps: [{ id: '', catalog: 'understand' }] });
      const r = row(n + 1, 'plan.refused', { by: 'engine', proposal_id, base_rev,
        reason: n < 100 ? 'the revision could not be planned' : 'the proposal adds no step' });
      f.team.rows.push(q, r);
      return { q, r };
    }
    refused(41, 1, true);
    refused(43, 1, true);
    refused(45, 1, false);
    const middle = refused(101, 2, true);
    const last = refused(131, 3, false);
    expect(planGateOf(f.team, f.gate)?.editSeed).toEqual(['produce', 'understand', 'test_plan', 'design', 'architecture', 'critique']);
    middle.q.payload.base_rev = middle.r.payload.base_rev = 1;
    expect(planGateOf(f.team, f.gate)).toBeNull();
    middle.q.payload.base_rev = middle.r.payload.base_rev = 2;
    last.r.payload.by = 'a';
    expect(planGateOf(f.team, f.gate)).toBeNull();
    last.r.payload.by = 'engine';
    last.r.payload.proposal_id = 'different';
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });

  const broken: Record<string, (f: ReturnType<typeof research>) => void> = {
    'a missing edit': f => { f.team.rows.splice(2, 1); },
    'a PA proposal': f => { f.request.payload.by = 'pa'; },
    'a gate answer without its decision': f => { f.receipt.payload.plan_rev = 3; },
    'a different proposal': f => { f.receipt.payload.proposal_id = 'other'; },
    'a different base': f => { f.request.payload.base_rev = 2; },
    'a different kind': f => { f.request.payload.kind = 'change'; },
    'an unrequested addition': f => { f.request.payload.steps = [{ id: '', catalog: 'review' }]; },
    'a missing original step': f => { f.accepted.pop(); },
    'a changed risk': f => { f.receipt.payload.high_risk = true; },
    'a missing check': f => { f.gate.prompt = f.gate.prompt.replace('design (floor) → ', ''); },
    'a displaced completed step': f => { f.gate.prompt = f.gate.prompt.replace('produce → understand', 'understand → produce'); },
    'a late check behind pending work': f => { f.gate.prompt = f.gate.prompt.replace('architecture (floor) → critique', 'critique → architecture (floor)'); },
  };
  it.each(Object.entries(broken))('refuses %s', (_reason, change) => {
    const f = research();
    change(f);
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });
});

// Core revise_with_ran, Gate source. The first decision can change a held
// proposal. A second PLAN+ must use the accepted result of that decision.
describe('the next plan after a mid-run gate', () => {
  function second(outcome: string) {
    const named = (id: string) => ({ id, catalog: id });
    const step = (id: string) => ({ ...named(id), added_by: 'plan' });
    const state = { mode: 'manual', band: '0-19', high_risk: false };
    const human = { ...state, by: 'human' };
    const engine = { ...state, by: 'engine', kind: 'plan_approval', attempt: 0 };
    const answer = { kind: 'plan_approval', by: 'human', attempt: 0, decision: 'human_approved' };
    const change = { by: 'engine', reason: 'pa_added', high_risk: false, from_band: state.band, to_band: state.band };
    const proposed = { by: 'pa', kind: 'change' };
    const required = { ...step('critique'), added_by: 'floor' };
    const original = [step('produce'), required];
    const rows = [
      row(1, 'plan.proposed', { by: 'human', kind: 'initial', base_rev: null, proposal_id: 'start', steps: [named('produce')] }),
      row(4, 'plan.accepted', { ...human, proposal_id: 'start', plan_rev: 1, steps: original }),
      row(5, 'plan.proposed', { ...proposed, proposal_id: 'held', base_rev: 1, steps: [{ id: '', catalog: 'design' }] }),
      row(6, 'plan.revised', { ...change, proposal_id: 'held', plan_rev: 2, added: [{ ...step('design'), late: true }] }),
    ];
    const units = [{ ord: 1, rows: [
      row(2, 'gate.opened', { ...engine, gate_id: 'first', ord: 1, plan_rev: 1, diff: { from_rev: null, added: ['critique'] } }),
      row(3, 'gate.decided', { ...answer, gate_id: 'first', ord: 1, re: 'gate.opened#first' }),
    ] }];
    const middle = { ...engine, gate_id: 'middle', ord: 2, reviewing_ord: 1, plan_rev: 2, diff: { from_rev: 1, added: [] } };
    const amended = outcome !== 'approved' && outcome !== 'refused';
    const decision = row(8, 'gate.decided', { ...answer, gate_id: 'middle', re: 'gate.opened#middle', ord: 2,
      decision: outcome === 'approved' ? 'human_approved' : 'human_amended' });
    const gateRows = [row(7, 'gate.opened', middle), decision];
    units.push({ ord: 2, rows: gateRows });
    const extra = { id: '', catalog: 'test_plan' };
    const all = [named('produce'), named('critique')];
    const fields = { pool: 2, instructions: 'Review the alternatives' };
    const request = row(9, 'plan.proposed', { by: 'human', kind: 'edit', base_rev: 1, proposal_id: 'edit',
      steps: outcome === 'added' ? [extra] : outcome === 'whole' ? [...all, named('design'), extra] :
        outcome === 'declined' ? all : outcome === 'refused' ? [{ ...named('produce'), ...fields }] :
          [{ ...named('design'), ...fields }] });
    if (outcome !== 'approved') rows.push(request);
    if (outcome === 'refused') {
      rows.push(row(10, 'plan.refused', { by: 'engine', base_rev: 1, proposal_id: 'edit', reason: 'already ran' }));
      gateRows.push(row(11, 'gate.opened', { ...middle, gate_id: 'again' }),
        row(12, 'gate.decided', { ...answer, gate_id: 'again', re: 'gate.opened#again', ord: 2 }));
    }
    const base = amended ? 3 : 2;
    const design = { ...step('design'), ...(outcome === 'fields' ? fields : {}) };
    const steps = [...(['added', 'whole'].includes(outcome) ? [step('test_plan')] : []),
      ...(outcome === 'declined' ? [] : [design]), step('produce'), { ...required }];
    const receipt = row(13, 'plan.accepted', { ...human, plan_rev: base, proposal_id: amended ? 'edit' : 'held', steps });
    rows.push(receipt, row(14, 'plan.proposed', { ...proposed, proposal_id: 'next', base_rev: base, steps: [named('test')] }),
      row(15, 'plan.revised', { ...change, proposal_id: 'next', plan_rev: base + 1,
        added: [{ ...step('test'), late: outcome === 'declined' }] }));
    units.push({ ord: 3, rows: [row(16, 'gate.opened', { ...engine, gate_id: 'next', ord: 3, reviewing_ord: 2,
      plan_rev: base + 1, diff: { from_rev: base, added: [] } })] });
    const team: RunTeamResponse = { runId: 'job', planRev: base, rows, units };
    const chain = ['produce', ...(['added', 'whole'].includes(outcome) ? ['test_plan'] : []),
      ...(outcome === 'declined' ? ['critique (floor)', 'test'] : ['design', 'test', 'critique (floor)'])];
    const gate = { planRev: base + 1, ord: 3, prompt: `Approve plan rev ${base + 1} before unit 3 runs (manual mode; `
      + 'band 0-19; manual mode): ' + chain.join(' → ') + '.' };
    return { team, gate, steps, decision, request, receipt, design, chain };
  }

  it.each(['approved', 'added', 'whole', 'declined', 'fields', 'refused'])('retains the actual %s plan', outcome => {
    const f = second(outcome);
    const v = planGateOf(f.team, f.gate);
    expect(v?.editSeed).toEqual(f.chain.map(s => s.split(' ')[0]));
    expect(v?.planSteps.filter(s => s.floor).map(s => s.id)).toEqual(['critique']);
    if (outcome === 'fields') expect(v?.editPools?.[1]).toBe(2);
  });

  const changed: Record<string, (f: ReturnType<typeof second>) => void> = {
    'an approval in place of the amendment': f => { f.decision.payload.decision = 'human_approved'; },
    'a linked but stale edit': f => { f.request.payload.base_rev = 2; },
    'an edit from a helper': f => { f.request.payload.by = 'pa'; },
    'a receipt for the held proposal': f => { f.receipt.payload.proposal_id = 'held'; },
    'a dropped requirement': f => { f.steps.pop(); },
    'an unrelated amendment': f => { f.design.instructions = 'different'; },
    'a changed pool': f => { f.design.pool = 3; },
    'a change to a completed step': f => {
      f.request.payload.steps = [{ id: 'produce', catalog: 'produce', pool: 4 },
        { id: 'design', catalog: 'design', pool: 2, instructions: f.design.instructions }];
      Object.assign(f.steps.find(s => s.id === 'produce')!, { pool: 4 });
    },
  };
  it.each(Object.entries(changed))('does not arm %s', (_name, breakLink) => {
    const f = second('fields');
    breakLink(f);
    expect(planGateOf(f.team, f.gate)).toBeNull();
  });
});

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
    const { amendHeldPlan } = await import('../src/board/planDraft.js');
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
      const amend = amendHeldPlan({ seed: view!.editSeed, added: ['review'], order: null }, view!)!;
      const outcome = commitGateDecision('job', editing ? { approve: true, plan: amend } : { approve: true }, { expect: gate });
      await flushDecisionsForTest();
      expect(await outcome).toBe('sent');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ path: '/api/v1/runs/job/gate', body: { approve: true, planRev: 3, ord: 7, gateSeq } });
      const body = (posts[0] as { body: { plan?: { steps: Array<{ catalog: string }> } } }).body;
      if (editing) expect(body.plan?.steps).toStrictEqual([
        ...def.slice(1).map(([id, catalog]) => id === catalog ? { catalog } : { catalog, id }),
        { catalog: 'review', id: 'review-2' },
      ]);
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
          { catalog: 'test_plan' }, { catalog: 'build', id: 'work', pool: 2 }, { catalog: 'architecture' },
          { catalog: 'test', id: 'verify' }, { catalog: 'run', id: 'write' }, { catalog: 'review' },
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
