import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DES-CATALOG-002 §2.7.6: a run launched from a chat proposal takes a plan answer only with the plan revision the person
 * was shown — on every path, not only the passage: a gate card's Approve (`decideGate`), the session
 * sheet's plan card (`commitGateDecision`) and batch approval (`runBatchDecision`). Unknown → refused unsent.
 */

const { decideGate, commitGateDecision } = await import('../src/board/gateActions.js');
const { retryBatchOne, runBatchDecision, toggleBatchSelect, useBatchGateStore } = await import('../src/board/batchGates.js');
const { flushDecisionsForTest, resetDecisionsForTest, useUndoQueue } = await import('../src/board/undoQueue.js');
const { useGateStore } = await import('../src/store/gates.js');
const { teamPlanApi } = await import('../src/api/teamPlan.js');
const { loadPlanGate, usePlanGateStore } = await import('../src/store/planGates.js');
const { markProposalRunForTest, seenPlanRev } = await import('../src/board/planRevBinding.js');

const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
const ok = (b: unknown): Response => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
const gate = (runId: string, prompt: string, gateKind?: string): void => useGateStore.setState((s) => ({
  gates: { ...s.gates, [runId]: { runId, ord: 1, prompt, lifecycle: 'open', receivedAt: 5, ...(gateKind !== undefined ? { gateKind } : {}) } },
}));

beforeEach(() => {
  posts.length = 0;
  resetDecisionsForTest();
  useGateStore.setState({ gates: {}, approaching: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
  useBatchGateStore.setState({ selected: [], running: false, queued: false, done: 0, total: 0, failures: [], lastDecision: null });
  markProposalRunForTest('r-job');
  markProposalRunForTest('r-plain', false);
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return Promise.resolve(ok({ status: 'ok' })); }
    if (path.endsWith('/team')) return Promise.resolve(new Response('{}', { status: 500 }));
    return Promise.resolve(ok({}));
  }));
});
afterEach(() => { vi.unstubAllGlobals(); resetDecisionsForTest(); });

describe('planRev on every approve path', () => {
  it('a gate card’s Approve (decideGate) names the revision the gate showed', async () => {
    gate('r-job', 'Approve plan rev 3 before unit 2 runs: build → review', 'plan_approval');
    void decideGate('r-job', { approve: true });
    await flushDecisionsForTest();
    expect(posts).toEqual([{ path: '/runs/r-job/gate', body: { approve: true, planRev: 3, ord: 1 } }]);
  });

  it('the sheet’s plan card names the plan read for this gate when the prompt doesn’t', async () => {
    gate('r-job', 'Approve the plan', 'plan_approval');
    usePlanGateStore.setState({ byRun: { 'r-job': { gateId: 'g', ord: 1, planRev: 4, band: '', highRisk: false, reason: '', score: null, reasons: [], floorAdded: [], editSeed: [], planSteps: [] } }, readFor: { 'r-job': '1:5' } });
    void commitGateDecision('r-job', { approve: false, action: 'request_changes', amend: 'add a rollback' } as never);
    await flushDecisionsForTest();
    expect(posts[0]?.body).toMatchObject({ action: 'request_changes', planRev: 4, ord: 1 });
  });

  it('a plan whose version wasn’t read here is refused unsent, said', async () => {
    gate('r-job', 'Approve the plan', 'plan_approval');
    const outcome = await commitGateDecision('r-job', { approve: true });
    expect(outcome).toBe('cancelled');
    await flushDecisionsForTest();
    expect(posts).toEqual([]);
    expect(useUndoQueue.getState().results.at(-1)?.text).toMatch(/plan hasn’t been read here/);
  });

  it('a run not launched from a proposal, a plain reject and another gate kind are unchanged', () => {
    gate('r-plain', 'Approve plan rev 3 before unit 2 runs', 'plan_approval');
    expect(seenPlanRev('r-plain', { approve: true })).toBeUndefined();
    gate('r-job', 'Approve plan rev 3', 'plan_approval');
    expect(seenPlanRev('r-job', { approve: false })).toBeUndefined();
    gate('r-job', 'Cut over?', 'run_level');
    expect(seenPlanRev('r-job', { approve: true })).toBeUndefined();
  });

  it('batch approval binds each job’s plan to its revision and leaves out one it can’t name', async () => {
    gate('r-job', 'Approve plan rev 2 before unit 2 runs', 'plan_approval');
    gate('r-job2', 'Approve the plan', 'plan_approval');
    markProposalRunForTest('r-job2');
    toggleBatchSelect('r-job');
    toggleBatchSelect('r-job2');
    const done = runBatchDecision({ approve: true });
    await flushDecisionsForTest();
    await done;
    expect(posts).toEqual([{ path: '/runs/r-job/gate', body: { approve: true, planRev: 2, ord: 1 } }]);
  });
  it('a gate crew classified as another kind needs no revision, whatever plan read is cached', () => {
    gate('r-job', 'Deliver?', 'deliver');
    usePlanGateStore.setState({ byRun: { 'r-job': { gateId: 'g', ord: 1, planRev: 4, band: '', highRisk: false, reason: '', score: null, reasons: [], floorAdded: [], editSeed: [], planSteps: [] } }, readFor: { 'r-job': '0:1' } });
    expect(seenPlanRev('r-job', { approve: true })).toBeUndefined();
  });

  it('an unclassified gate with an empty (failed or stale) read is held unsent', () => {
    gate('r-job', 'Approve?');
    usePlanGateStore.setState({ byRun: { 'r-job': null }, readFor: { 'r-job': '1:5' } });
    expect(seenPlanRev('r-job', { approve: true })).toBeNull();
  });

  it('a batch retry answers only the plan version the batch decided on', async () => {
    gate('r-job', 'Approve plan rev 2 before unit 2 runs', 'plan_approval');
    let fail = true;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Promise.resolve(fail ? new Response('{"error":"down"}', { status: 500 }) : ok({ status: 'ok' }));
      }
      return Promise.resolve(ok({}));
    }));
    toggleBatchSelect('r-job');
    const done = runBatchDecision({ approve: true });
    await flushDecisionsForTest();
    await done;
    expect(useBatchGateStore.getState().failures.map((f) => f.runId)).toEqual(['r-job']);
    // The plan was revised meanwhile: the retry is refused, never sent as an approve of v3.
    gate('r-job', 'Approve plan rev 3 before unit 2 runs', 'plan_approval');
    fail = false;
    await retryBatchOne('r-job');
    expect(posts.map((x) => x.body['planRev'])).toEqual([2]);
    // Back on v2 (the same plan), the retry sends exactly what the batch sent.
    gate('r-job', 'Approve plan rev 2 before unit 2 runs', 'plan_approval');
    await retryBatchOne('r-job');
    expect(posts.map((x) => x.body['planRev'])).toEqual([2, 2]);
  });
});

describe('a specific decision cannot borrow a replacement opening', () => {
  const prompt = 'Approve plan rev 3 before unit 1 runs: build → review.';
  const shown = { runId: 'r-job', ord: 1, prompt, receivedAt: 5, lifecycle: 'open', gateKind: 'plan_approval', gateSeq: 7, planRev: 3 };
  it.each([
    { gateSeq: 8 },
    { gateKind: 'deliver', prompt: 'Deliver?', gateSeq: 8 },
    { prompt: 'Approve this other plan?' },
    { planRev: 4, prompt: 'Approve plan rev 4 before unit 1 runs: check.' },
  ])('refuses the rendered answer for %j at the same time', async (change) => {
    useGateStore.setState({ gates: { 'r-job': { ...shown, ...change } } });
    const done = commitGateDecision('r-job', { approve: true }, { expect: shown });
    await flushDecisionsForTest();
    expect(posts).toEqual([]);
    expect(await done).toBe('cancelled');
  });
  it('keeps the expected version when the gate gets an equivalent metadata refresh', async () => {
    useGateStore.setState({ gates: { 'r-job': { ...shown, actionsRead: true } } });
    const done = commitGateDecision('r-job', { approve: true }, { expect: shown });
    await flushDecisionsForTest();
    expect(await done).toBe('sent');
    expect(posts[0]?.body).toEqual({ approve: true, ord: 1, gateSeq: 7, planRev: 3 });
  });
  it('cancels during Undo if only the prompt changes', async () => {
    useGateStore.setState({ gates: { 'r-job': shown } });
    const done = commitGateDecision('r-job', { approve: true }, { expect: shown });
    useGateStore.setState({ gates: { 'r-job': { ...shown, prompt: 'Review the delivery?' } } });
    await flushDecisionsForTest();
    expect(await done).toBe('cancelled');
    expect(posts).toEqual([]);
  });
  it('does not treat a live numbered plan before the run index arrives as a legacy approval', async () => {
    useGateStore.setState({ gates: { late: { ...shown, runId: 'late' } } });
    const done = commitGateDecision('late', { approve: true });
    await flushDecisionsForTest();
    expect(await done).toBe('cancelled');
    expect(posts).toEqual([]);
  });
  it('binds the actual action contract even in batch without a run list entry', async () => {
    const OPEN = { ...shown, runId: 'late', actions: [{ needsPlanRev: true } as never], actionsRead: true as const };
    useGateStore.setState({ gates: { late: OPEN } });
    toggleBatchSelect('late');
    const done = runBatchDecision({ approve: true });
    await flushDecisionsForTest();
    await done;
    expect(posts).toEqual([{ path: '/runs/late/gate', body: { approve: true, ord: 1, gateSeq: 7, planRev: 3 } }]);
  });
  it('refuses a contradiction between the held and displayed revisions', () => {
    useGateStore.setState({ gates: { 'r-job': { ...shown, planRev: 4 } } });
    expect(seenPlanRev('r-job', { approve: true })).toBeNull();
  });
  it('does not reuse the cached revision for a different prompt with the same opening', async () => {
    const current = { runId: 'r-job', ord: 1, prompt: 'Approve the plan?', receivedAt: 5, lifecycle: 'open', gateKind: 'plan_approval', gateSeq: 7 };
    useGateStore.setState({ gates: { 'r-job': current } });
    const row = (event_id: number, type: string, payload: Record<string, unknown>) => ({ event_id, event_type: 'wicked.team.' + type, payload });
    const spy = vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ runId: 'r-job', teamed: true, ended: false, units: [], rows: [
      row(1, 'plan.proposed', { proposal_id: 'p', steps: [{ id: 'build', catalog: 'build' }] }),
      row(2, 'gate.opened', { gate_id: 'g', kind: 'plan_approval', ord: 1, plan_rev: 3, diff: { from_rev: null, added: [] } }),
    ] } as never);
    try {
      await loadPlanGate('r-job');
      expect(seenPlanRev('r-job', { approve: true })).toBe(3);
      useGateStore.setState({ gates: { 'r-job': { ...current, prompt: 'Approve a revised plan?' } } });
      expect(seenPlanRev('r-job', { approve: true })).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});
