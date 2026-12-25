// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { api } from '../src/api/client.js';
import { useTeamFold } from '../src/hooks/useTeamFold.js';
import { useTeamPlanStore } from '../src/store/teamPlan.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { loadPlanGate, planGateFresh, usePlanGateStore } from '../src/store/planGates.js';
import { useGateStore } from '../src/store/gates.js';

function open(id: string, receivedAt: number, prompt = 'Approve the plan'): void {
  useGateStore.setState(({ gates }) => ({ gates: {
    ...gates, [id]: { runId: id, ord: 1, prompt, lifecycle: 'open', receivedAt, gateKind: 'plan_approval' },
  } }));
}

function deferred() {
  const responses: Array<(rev: number) => void> = [];
  const rejectors: Array<(e: Error) => void> = [];
  const fetch = vi.fn(() => new Promise<Response>((resolve, reject) => {
    rejectors.push(reject);
    responses.push((rev) => resolve(new Response(JSON.stringify({
      teamed: true, units: [], planRev: rev, rows: [
        { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
        { event_id: rev + 2, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g' + rev, ord: 1, plan_rev: rev } },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  }));
  vi.stubGlobal('fetch', fetch);
  return { responses, fetch, rejectors };
}

afterEach(() => {
  vi.unstubAllGlobals();
  useGateStore.setState({ gates: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
});

describe('team reads belong to the gate that was open when the request began', () => {
  for (const late of [false, true]) {
    it('keeps a replacement at the same ordinal separate when the older answer lands ' + (late ? 'last' : 'first'), async () => {
      const id = late ? 'older-last' : 'older-first';
      const { responses, fetch } = deferred();
      open(id, 7);
      const first = loadPlanGate(id);
      const twin = teamPlanApi.team(id);
      const same = teamPlanApi.team(id);
      open(id, 9);
      const second = loadPlanGate(id);
      const count = fetch.mock.calls.length;
      responses[late ? 1 : 0]?.(late ? 3 : 2);
      if (count === 2) {
        await (late ? second : first);
        if (!late) expect(usePlanGateStore.getState().byRun[id]).toBeUndefined();
        expect(planGateFresh(usePlanGateStore.getState().readFor[id], useGateStore.getState().gates[id])).toBe(late);
      }
      const secondTwin = teamPlanApi.team(id);
      responses.forEach((send, n) => send(n === 0 ? 2 : 3));
      await Promise.all([first, second, twin, same, secondTwin]);
      expect(count).toBe(2);
      expect(twin).toBe(same);
      expect(await twin).not.toBe(await secondTwin);
      expect(fetch).toHaveBeenCalledTimes(late ? 3 : 2);
      expect(usePlanGateStore.getState().byRun[id]?.planRev).toBe(3);
      expect(planGateFresh(usePlanGateStore.getState().readFor[id], useGateStore.getState().gates[id])).toBe(true);
    });
  }

  it('isolates a refined prompt even with the same ordinal and time, without disturbing other runs or sending prompt text', async () => {
    const { fetch, responses } = deferred();
    const id = 'prompt-change';
    open(id, 10);
    const other = teamPlanApi.team('unrelated');
    const a = teamPlanApi.team(id);
    open(id, 10, 'Private refinement');
    const b = teamPlanApi.team(id);
    const c = teamPlanApi.team('unrelated');
    responses.forEach((send) => send(2));
    await Promise.all([a, b, c, other]);
    expect(a).not.toBe(b);
    expect(c).toBe(other);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(fetch.mock.calls)).not.toContain('Private refinement');
  });

  it('partitions ordinary event reads and always re-reads when classifying a decision', async () => {
    const { fetch, responses } = deferred();
    const id = 'events';
    open(id, 7);
    const first = api.getRunEvents(id);
    const together = api.getRunEvents(id);
    open(id, 8);
    const next = api.getRunEvents(id);
    const fresh = api.getRunEvents(id, undefined, { fresh: true });
    responses.forEach((send) => send(2));
    await Promise.all([first, together, next, fresh]);
    expect(first).toBe(together);
    expect(first).not.toBe(next);
    expect(next).not.toBe(fresh);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  for (const late of [false, true]) {
    it('ignores a displaced failure that lands ' + (late ? 'last' : 'first'), async () => {
      const { responses, rejectors } = deferred();
      const id = late ? 'failed-last' : 'failed-first';
      open(id, 7);
      const old = loadPlanGate(id);
      open(id, 9);
      const current = loadPlanGate(id);
      expect(responses).toHaveLength(2);
      if (late) {
        responses[1]!(3);
        await current;
      }
      rejectors[0]!(new Error('old connection ended'));
      await old;
      if (!late) {
        expect(usePlanGateStore.getState().byRun[id]).toBeUndefined();
        responses[1]!(3);
      }
      await current;
      expect(usePlanGateStore.getState().byRun[id]?.planRev).toBe(3);
    });
  }

  it('drops an obsolete team snapshot, and drops the replacement too if the last reader unmounts', async () => {
    const id = 'unmount';
    const { responses } = deferred();
    open(id, 7);
    const hook = renderHook(() => useTeamFold(id));
    const first = teamPlanApi.team(id);
    act(() => open(id, 8));
    const count = responses.length;
    const next = teamPlanApi.team(id);
    await act(async () => { responses[0]!(2); await first; });
    const snapshot = hook.result.current.fold?.snapshot;
    hook.unmount();
    responses[1]?.(3);
    await next;
    expect(count).toBe(2);
    expect(snapshot).toBeNull();
    expect(useTeamPlanStore.getState().byRun[id]).toBeUndefined();
  });
});
