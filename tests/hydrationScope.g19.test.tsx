/**
 * G19 request volume: a page load read the gate and the open question of every parked run in a shared daemon (91% of the
 * page's responses). Hydration is scoped now: the first waiting runs of the daemon's order, runs a worker may ask
 * from, and runs a surface asks for. The Needs-you rows and counts come from the `/runs` list's status, so they do not
 * depend on it; a decision's choices are read when shown; two surfaces share one in-flight `/team` or `/events` read.
 */
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useMemo, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, apiFetch } from '../src/api/client.js';
import type { GateInfo } from '../src/api/types.js';
import { reconcileGateRetries, refreshGate, resetGateSlotsForTest, useGateActionStore, useGateReadStore } from '../src/board/gateActions.js';
import { ApiError } from '../src/api/errors.js';
import { useAskThreadStore } from '../src/store/askThread.js';
import { GateNotifications, resetToastLedger } from '../src/components/GateNotifications.js';
import { NeedsQueueSurface } from '../src/components/NeedsYouQueue.js';
import { QuestionRow } from '../src/components/desk/QuestionRow.js';
import { EAGER_RUNS, noteRunsKnown, resetHydrationScopeForTest, runsFromPage, unreadWaitingIds } from '../src/board/hydrationScope.js';
import { needsYouRows, type NeedsYouInputs } from '../src/board/needsYou.js';
import { needCount } from '../src/board/needsQueue.js';
import { useHydrateRuns, useHydrateVisibleRows } from '../src/hooks/useHydrateRuns.js';
import { FRESH_READ_SETTLE_MS, useOwnGateRead } from '../src/hooks/useOwnGateRead.js';
import { SAVED_READ_AFTER_CONNECTING_MS, hydrateRunsOnDemand, resetElicitationProbes, useRuns } from '../src/hooks/useRuns.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useElicitationStore } from '../src/store/elicitations.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useGateStore } from '../src/store/gates.js';
import { voiceDefaultsForTest } from '../src/voice/controller.js';
import { makeView } from './factories.js';
import type { NeedRow } from '../src/board/needsYou.js';

const NOW = 1_700_000_000_000;
const info = (runId: string, prompt = 'Proceed?'): GateInfo => ({ runId, ord: 2, prompt, lifecycle: 'open', receivedAt: new Date(200).toISOString() });
let n = 0;
const ids = (tag: string, count: number): string[] => Array.from({ length: count }, (_, i) => `g19-${tag}-${++n}-${i}`);
const waiting = (id: string) => makeView({ id, status: 'awaiting_human', problem: `run ${id}` } as never);

beforeEach(() => {
  useGateStore.getState().reconcile([]);
  useGateStore.setState({ gates: {}, approaching: {} });
  useElicitationStore.setState({ elicitations: {}, generations: {} });
  useConnectionStore.setState({ status: 'connected' } as never);
  resetHydrationScopeForTest();
  resetElicitationProbes();
});
afterEach(() => { reconcileGateRetries([]); resetGateSlotsForTest(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('page load reads only what is shown or needed', () => {
  it('reads the gate of the first waiting runs only, and no question of a parked run', async () => {
    const runIds = ids('load', 40);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    const ask = vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    renderHook(() => useRuns());
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(EAGER_RUNS));
    await new Promise((r) => setTimeout(r, 50));
    expect(gate.mock.calls.map((c) => c[0])).toStrictEqual(runIds.slice(0, EAGER_RUNS));
    expect(gate).toHaveBeenCalledTimes(EAGER_RUNS);
    expect(ask.mock.calls.map((c) => c[0])).toStrictEqual(runIds.slice(0, EAGER_RUNS)); // eager runs only; none of the other 32
  });

  it('still reads the question of a run whose worker is live, however far down the list', async () => {
    const parked = ids('park', 20);
    const live = 'g19-live-run';
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [...parked.map(waiting), makeView({ id: live, status: 'executing' } as never)] });
    vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    const ask = vi.spyOn(api, 'getElicitation').mockImplementation(async (id: string) => (id === live
      ? { runId: id, elicitationId: 'q1', message: 'Which branch?', options: ['a', 'b'], receivedAt: '2026-12-22T00:00:00Z' }
      : null) as never);
    renderHook(() => useRuns());
    await waitFor(() => expect(useElicitationStore.getState().elicitations[live]?.elicitationId).toBe('q1'));
    expect(ask.mock.calls.map((c) => c[0])).toContain(live);
    expect(ask.mock.calls.map((c) => c[0]).filter((id) => parked.slice(EAGER_RUNS).includes(id))).toHaveLength(0);
  });

  it('a later refresh does not re-read the runs it already read', async () => {
    const runIds = ids('again', 12);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    const { result } = renderHook(() => useRuns());
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(EAGER_RUNS));
    act(() => { result.current.refresh(); });
    await new Promise((r) => setTimeout(r, 600));
    expect(gate).toHaveBeenCalledTimes(EAGER_RUNS);
  });
});

describe('lazy hydration on open or scroll', () => {
  it('a run asked for on demand reads its gate and question; a run not asked for stays unread', async () => {
    const runIds = ids('demand', 20);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id, `prompt ${id}`));
    const ask = vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    renderHook(() => useRuns());
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(EAGER_RUNS));
    const far = runIds[19]!;
    expect(useGateStore.getState().gates[far]).toBeUndefined();
    await act(async () => { await hydrateRunsOnDemand([far]); });
    expect(useGateStore.getState().gates[far]?.prompt).toBe(`prompt ${far}`);
    expect(ask.mock.calls.map((c) => c[0])).toContain(far);
    expect(useGateStore.getState().gates[runIds[10]!]).toBeUndefined();
  });

  it('a request that arrives before the list is read is honoured when the list lands', async () => {
    const runIds = ids('early', 20);
    const far = runIds[18]!;
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    renderHook(() => { useRuns(); useHydrateRuns([far]); });
    await waitFor(() => expect(useGateStore.getState().gates[far]).toBeDefined());
  });

  it('rows scrolling into view ask for their runs, and only then (IntersectionObserver)', async () => {
    const runIds = ids('scroll', 14);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    let fire: (els: Element[]) => void = () => undefined;
    class FakeIO {
      constructor(cb: (e: Array<{ target: Element; isIntersecting: boolean }>) => void) { fire = (els) => cb(els.map((target) => ({ target, isIntersecting: true }))); }
      observe(): void { /* test */ }
      unobserve(): void { /* test */ }
      disconnect(): void { /* test */ }
    }
    vi.stubGlobal('IntersectionObserver', FakeIO);
    const rows = runIds.map((id) => ({ key: `gate:${id}` }) as NeedRow);
    function Probe(): React.ReactElement {
      const root = useRef<HTMLDivElement>(null);
      useRuns();
      useHydrateVisibleRows(root, rows.map((row) => ({ row })));
      return <div ref={root}>{rows.map((r) => <div key={r.key} data-queue-item={r.key} data-testid={r.key} />)}</div>;
    }
    const { getByTestId } = render(<Probe />);
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(EAGER_RUNS));
    const last = runIds[13]!;
    expect(useGateStore.getState().gates[last]).toBeUndefined();
    act(() => { fire([getByTestId(`gate:${last}`)]); });
    await waitFor(() => expect(useGateStore.getState().gates[last]).toBeDefined());
    expect(gate).toHaveBeenCalledTimes(EAGER_RUNS + 1);
  });
});

describe('counts and urgent decisions do not depend on the lazy reads', () => {
  const base = { failedAt: {}, attachedAt: {}, chats: [], repos: [], campaigns: [], now: NOW, deliveryAttempted: new Set<string>(), deliveredNow: new Set<string>() };

  it('every waiting run is one Needs-you row with no gate read: the count equals the list, hydrated or not', () => {
    const runs = ids('count', 40).map(waiting);
    const projectIds = Object.fromEntries(runs.map((v, i) => [v.session.id, i % 2 === 0 ? 'proj-a' : 'proj-b']));
    const unread = needsYouRows({ ...base, runs, gates: {}, projectIds } as unknown as NeedsYouInputs);
    const gate = (id: string) => ({ runId: id, ord: 2, prompt: 'Proceed?', lifecycle: 'open', receivedAt: NOW - 1000 });
    const read = needsYouRows({ ...base, runs, gates: Object.fromEntries(runs.map((v) => [v.session.id, gate(v.session.id)])), projectIds } as unknown as NeedsYouInputs);
    expect(needCount(unread)).toBe(40);
    expect(needCount(read)).toBe(40);
    expect(unread.filter((r) => r.kind === 'gate')).toHaveLength(40);
  });

  it('a waiting run of another project far down the list is still a row, and its gate reads when it is shown', async () => {
    const runIds = ids('xproj', 30);
    const far = runIds[29]!; // another project's, past the eager runs
    const runs = runIds.map(waiting);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs });
    vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id, 'Approve the production release?'));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    const projectIds = { [far]: 'proj-other' };
    const rows = needsYouRows({ ...base, runs, gates: {}, projectIds } as unknown as NeedsYouInputs);
    expect(rows.some((r) => r.key === `gate:${far}`)).toBe(true); // listed and counted before any read
    renderHook(() => useRuns());
    await waitFor(() => expect(useGateStore.getState().gates[runIds[0]!]).toBeDefined());
    expect(useGateStore.getState().gates[far]).toBeUndefined();
    await act(async () => { await hydrateRunsOnDemand([far]); });
    const after = needsYouRows({ ...base, runs, gates: useGateStore.getState().gates, projectIds } as unknown as NeedsYouInputs);
    expect(after.find((r) => r.key === `gate:${far}`)?.question).toContain('production release');
    expect(needCount(after)).toBe(30);
  });

  it('an unread gate is never offered to a batch: only a gate this page has read can be answered in a group', async () => {
    const { groupAnswerable } = await import('../src/board/batchGates.js');
    expect(groupAnswerable(undefined)).toBe(false);
  });
});

describe('the decision is read fresh when shown', () => {
  it('a gate this page only read earlier is read again as its run is shown; the new choices replace the old', async () => {
    const id = ids('fresh', 1)[0]!;
    useGateStore.getState().setGate({ runId: id, ord: 2, prompt: 'old prompt', lifecycle: 'open', receivedAt: 1 });
    useGateStore.setState((s) => ({ gates: { ...s.gates, [id]: { ...s.gates[id]!, fromRead: true } } }));
    const gate = vi.spyOn(api, 'getGate').mockResolvedValue({ ...info(id, 'new prompt'), receivedAt: new Date(900).toISOString() });
    renderHook(() => useOwnGateRead(id, 'awaiting_human'));
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(useGateStore.getState().gates[id]?.prompt).toBe('new prompt'));
  });

  it('a gate a live frame put here is event-sourced and is not read again', async () => {
    const id = ids('live', 1)[0]!;
    useGateStore.getState().ingest({ type: 'awaitingHuman', session: id, ord: 1, prompt: 'live prompt' } as never);
    const gate = vi.spyOn(api, 'getGate').mockResolvedValue(info(id));
    renderHook(() => useOwnGateRead(id, 'awaiting_human'));
    await new Promise((r) => setTimeout(r, 30));
    expect(gate).not.toHaveBeenCalled();
  });

  it('no stale gate after the state changes: the answer to a re-read of a decided gate clears it', async () => {
    const id = ids('moved', 1)[0]!;
    useGateStore.getState().setGate({ runId: id, ord: 2, prompt: 'Proceed?', lifecycle: 'open', receivedAt: 1 });
    useGateStore.setState((s) => ({ gates: { ...s.gates, [id]: { ...s.gates[id]!, fromRead: true } } }));
    const { ApiError } = await import('../src/api/errors.js');
    vi.spyOn(api, 'getGate').mockRejectedValue(new ApiError(404, 'no open gate'));
    renderHook(() => useOwnGateRead(id, 'awaiting_human'));
    await waitFor(() => expect(useGateStore.getState().gates[id]).toBeUndefined());
  });

  it('a run that stopped waiting is not read', async () => {
    const id = ids('done', 1)[0]!;
    const gate = vi.spyOn(api, 'getGate').mockResolvedValue(info(id));
    renderHook(() => useOwnGateRead(id, 'executing'));
    await new Promise((r) => setTimeout(r, 20));
    expect(gate).not.toHaveBeenCalled();
  });
});

describe('in-flight coalescing of /team and /events', () => {
  function stubFetch(): { calls: string[]; release: () => void } {
    const calls: string[] = [];
    const waiters: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      calls.push(url);
      return new Promise<Response>((resolve) => { waiters.push(() => resolve(new Response(JSON.stringify({ events: [], url }), { status: 200, headers: { 'Content-Type': 'application/json' } }))); });
    }));
    return { calls, release: () => { while (waiters.length > 0) waiters.shift()!(); } };
  }

  it('the same /events asked while pending shares one request and one answer', async () => {
    const f = stubFetch();
    const a = api.getRunEvents('r1');
    const b = api.getRunEvents('r1');
    expect(f.calls).toHaveLength(1);
    f.release();
    expect(await a).toBe(await b);
  });

  it('nothing is kept after it settles: the next read is a new request', async () => {
    const f = stubFetch();
    const first = api.getRunEvents('r2');
    f.release();
    await first;
    const second = api.getRunEvents('r2');
    expect(f.calls).toHaveLength(2);
    f.release();
    await second;
  });

  it('a failed read is not remembered either', async () => {
    let fail = true;
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return fail ? Promise.reject(new TypeError('down')) : Promise.resolve(new Response('{"events":[]}', { status: 200 })); }));
    await expect(apiFetch('/runs/r3/team')).rejects.toThrow();
    fail = false;
    await expect(apiFetch('/runs/r3/team')).resolves.toEqual({ events: [] });
    expect(calls).toHaveLength(2);
  });

  it('different runs, different filters and different routes do not share', async () => {
    const f = stubFetch();
    void api.getRunEvents('r4');
    void api.getRunEvents('r5');
    void api.getRunEvents('r4', ['stepFailed']);
    void apiFetch('/runs/r4/team');
    void apiFetch('/runs/r4/gate');
    void apiFetch('/runs/r4/gate');
    expect(f.calls).toHaveLength(6); // the decision-bearing gate read is never shared
    f.release();
  });

  it('a read asked after a decision was sent does not join a read begun before it', async () => {
    const f = stubFetch();
    void api.getRunEvents('r6');
    void apiFetch('/runs/r6/gate', { method: 'POST', body: '{}' });
    void api.getRunEvents('r6');
    expect(f.calls.filter((u) => u.endsWith('/runs/r6/events'))).toHaveLength(2);
    f.release();
  });

  it('studio#1664: a read asked after a reconnect does not join one begun before the connection dropped', async () => {
    const f = stubFetch();
    act(() => { useConnectionStore.getState().setStatus('connected'); });
    // No decision of r8 was ever read.
    for (const read of [() => api.getRunEvents('r8'), () => apiFetch('/runs/r8/team')]) {
      const before = f.calls.length;
      void read();
      act(() => { useConnectionStore.getState().setStatus('disconnected'); useConnectionStore.getState().setStatus('connected'); });
      void read();
      void read(); // the same connection: shared
      expect(f.calls.length - before).toBe(2);
    }
    f.release();
  });

  it('a caller with its own signal gets its own request', async () => {
    const f = stubFetch();
    void apiFetch('/runs/r7/events');
    void apiFetch('/runs/r7/events', { signal: new AbortController().signal });
    expect(f.calls).toHaveLength(2);
    f.release();
  });
});

describe('the runs list is read once per connect, not once more by the saved-jobs fallback', () => {
  it('a socket that connects within the grace period makes one list read, not two', async () => {
    vi.useFakeTimers();
    try {
      useCapabilities.setState({ loaded: true } as never);
      useConnectionStore.setState({ status: 'connecting' } as never);
      const list = vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [waiting('g19-late-1')] });
      vi.spyOn(api, 'getGate').mockResolvedValue(info('g19-late-1'));
      vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
      renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(list).not.toHaveBeenCalled(); // 3 s in, still connecting: the old 850 ms read would have gone out
      act(() => { useConnectionStore.setState({ status: 'connected' } as never); });
      await act(async () => { await vi.advanceTimersByTimeAsync(SAVED_READ_AFTER_CONNECTING_MS + 1_000); });
      expect(list).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('a socket that is down still gets the saved list at once, and one that never connects gets it after the grace', async () => {
    vi.useFakeTimers();
    try {
      useCapabilities.setState({ loaded: true } as never);
      useConnectionStore.setState({ status: 'disconnected' } as never);
      const list = vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [waiting('g19-down-1')] });
      const { result, unmount } = renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(900); });
      expect(list).toHaveBeenCalledTimes(1);
      expect(result.current.loaded).toBe(true);
      unmount();
      list.mockClear();
      useConnectionStore.setState({ status: 'connecting' } as never);
      const again = renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(SAVED_READ_AFTER_CONNECTING_MS - 500); });
      expect(list).not.toHaveBeenCalled(); // not at the old 850 ms, not before the grace
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(list).toHaveBeenCalledTimes(1);
      expect(again.result.current.loaded).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

describe('the optimisations keep what a person must see and what authorises an action', () => {
  const base = { failedAt: {}, attachedAt: {}, chats: [], repos: [], campaigns: [], now: NOW, deliveryAttempted: new Set<string>(), deliveredNow: new Set<string>() };
  const fold = (extra: Record<string, unknown>): NeedRow[] => needsYouRows({ ...base, gates: {}, projectIds: {}, ...extra } as unknown as NeedsYouInputs);

  it('actual pending decisions: every awaiting run across projects is a row and a count with nothing hydrated; settled runs add none', () => {
    const runs = [...ids('pa', 25).map(waiting), makeView({ id: 'g19-done', status: 'completed' } as never), makeView({ id: 'g19-exec', status: 'executing' } as never)];
    const projectIds = Object.fromEntries(runs.map((v, i) => [v.session.id, `proj-${i % 3}`]));
    const rows = fold({ runs, projectIds });
    expect(rows.filter((r) => r.kind === 'gate')).toHaveLength(25);
    expect(needCount(rows)).toBe(25);
    expect(rows.some((r) => r.key === 'gate:g19-done' || r.key === 'gate:g19-exec')).toBe(false);
  });

  it('steering: a steer request on a run nobody read is a row, and the run needs no gate or question read to show it', () => {
    const run = makeView({ id: 'g19-steer', status: 'executing' } as never);
    const rows = fold({ runs: [run], steerRequests: [{ id: 'n1', runId: 'g19-steer', message: 'Which way?', ts: NOW - 5_000 }] });
    expect(rows.filter((r) => r.kind === 'steer-request')).toHaveLength(1);
  });

  it('learn: a Learn run waiting on a person is a row and reads its gate when shown (learning proposals are read by `GET /proposals`, which this patch does not touch)', async () => {
    const learn = makeView({ id: 'g19-learn', status: 'awaiting_human', workflow_id: 'learn', problem: 'Learn from this week' } as never);
    const others = ids('lo', 12).map(waiting);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [...others, learn] });
    vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id, id === 'g19-learn' ? 'Accept these learnings?' : 'Proceed?'));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    renderHook(() => useRuns());
    await waitFor(() => expect(useGateStore.getState().gates[others[0]!.session.id]).toBeDefined());
    expect(fold({ runs: [...others, learn] }).some((r) => r.key === 'gate:g19-learn')).toBe(true);
    await act(async () => { await hydrateRunsOnDemand(['g19-learn']); });
    expect(fold({ runs: [...others, learn], gates: useGateStore.getState().gates }).find((r) => r.key === 'gate:g19-learn')?.question).toContain('learnings');
  });

  it('authorisation: grants, consent, privacy, acceptance and every gate or question read are never shared or kept, whoever asks', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return new Promise<Response>(() => undefined); }));
    for (const path of ['/editors/e1/grants', '/runs/r1/gate', '/runs/r1/elicitation', '/runs/r1/acceptance', '/consent/c1', '/privacy/state', '/runs/r1']) {
      void apiFetch(path);
      void apiFetch(path);
    }
    expect(calls).toHaveLength(14); // two asks, two requests, each
  });

  it('no new endpoint and no wider read: a page load and a lazy read touch only the list, the gate and the question routes', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      seen.push(path);
      const body = path === '/runs' ? { runs: ids('ep', 12).map(waiting) } : path.endsWith('/gate') ? info(path.split('/')[2]!) : null;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    renderHook(() => useRuns());
    await waitFor(() => expect(seen.filter((p) => p.endsWith('/gate'))).toHaveLength(EAGER_RUNS));
    expect(seen.every((p) => p === '/runs' || /^\/runs\/[^/]+\/(gate|elicitation)$/.test(p))).toBe(true);
  });
});

describe('review findings: groups, classification reads, counts, failures, cleanup', () => {
  const base = { failedAt: {}, attachedAt: {}, chats: [], repos: [], campaigns: [], now: NOW, deliveryAttempted: new Set<string>(), deliveredNow: new Set<string>() };

  function QueuePage(): React.ReactElement {
    const { runs } = useRuns();
    const gates = useGateStore((g) => g.gates);
    const rows = useMemo(() => needsYouRows({ ...base, runs, gates, projectIds: {} } as unknown as NeedsYouInputs), [runs, gates]);
    return <NeedsQueueSurface rows={rows} runs={runs} navigate={() => undefined} now={NOW} />;
  }

  it('the queue with 40 waiting runs reads about 8 gates, not 40: unread gates form no approval group that reads its members', async () => {
    vi.stubGlobal('IntersectionObserver', class { observe(): void { /* never scrolls */ } unobserve(): void { /* test */ } disconnect(): void { /* test */ } });
    const runIds = ids('q40', 40);
    vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
    const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id));
    vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
    render(<QueuePage />);
    await waitFor(() => expect(gate).toHaveBeenCalledTimes(EAGER_RUNS));
    await waitFor(() => expect(screen.getAllByTestId('need-row').length).toBeGreaterThan(30));
    await new Promise((r) => setTimeout(r, 700));
    expect(gate).toHaveBeenCalledTimes(EAGER_RUNS);
    // No row folds an unread run: any group is only the (at most 8) runs whose gate was read, the rest are single rows.
    const counts = screen.getAllByTestId('need-row').map((r) => Number(r.getAttribute('data-count')));
    expect(Math.max(...counts)).toBeLessThanOrEqual(EAGER_RUNS);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(40); // and every one of the 40 is still a row or a group member
  });

  it('an unread gate is not a simple gate: no group; a read simple gate still is', () => {
    const run = waiting('g19-grp');
    expect(needsYouRows({ ...base, runs: [run], gates: {}, projectIds: {} } as unknown as NeedsYouInputs)[0]?.groupKey).toBeUndefined();
    const gates = { 'g19-grp': { runId: 'g19-grp', ord: 1, prompt: 'Proceed?', lifecycle: 'open', receivedAt: NOW, gateKind: 'def' } };
    expect(needsYouRows({ ...base, runs: [run], gates, projectIds: {} } as unknown as NeedsYouInputs)[0]?.groupKey).toBe('approval');
  });

  it('a classifying events read (fresh) is never joined to a read begun before it', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return new Promise<Response>(() => undefined); }));
    void api.getRunEvents('esc1'); // another surface's read, begun before the gate escalated
    void api.getRunEvents('esc1', undefined, { fresh: true });
    void api.getRunEvents('esc1', undefined, { fresh: true });
    expect(calls).toHaveLength(3); // the two fresh reads are their own, and are not shared with each other either
  });

  it('QuestionRow reads the run trail fresh when it opens', async () => {
    useGateStore.getState().setGate({ runId: 'esc2', ord: 1, prompt: 'Proceed?', lifecycle: 'open', receivedAt: 5 });
    const events = vi.spyOn(api, 'getRunEvents').mockResolvedValue({ events: [] });
    render(<QuestionRow runId="esc2" units={[]} openPath="/runs/esc2#gate" openLabel="Open gate" onOpen={() => undefined} />);
    act(() => { screen.getByTestId('need-answer').click(); });
    await waitFor(() => expect(events).toHaveBeenCalledWith('esc2', undefined, { fresh: true }));
  });

  it('a read begun while a write is in flight is not joined by a read begun after the write settled', async () => {
    const calls: string[] = [];
    const settle: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return new Promise<Response>((resolve) => { settle.push(() => resolve(new Response('{"events":[]}', { status: 200 }))); });
    }));
    const write = apiFetch('/runs/mw1/gate', { method: 'POST', body: '{}' });
    const during = api.getRunEvents('mw1'); // begun mid-write
    settle[0]!(); await write; // the decision landed
    void api.getRunEvents('mw1'); // must see the world after it
    expect(calls.filter((c) => c.startsWith('GET'))).toHaveLength(2);
    settle.slice(1).forEach((f) => f());
    await during;
  });

  it('the toast strip counts waiting runs it has not read: +N includes them', () => {
    resetToastLedger();
    const runs = ids('toast', 5).map(waiting);
    noteRunsKnown(runs);
    useGateStore.getState().setGate({ runId: runs[0]!.session.id, ord: 1, prompt: 'Proceed?', lifecycle: 'open', receivedAt: NOW });
    render(<GateNotifications onSelect={() => undefined} runs={runs} />);
    expect(screen.getByTestId('gate-toast-overflow').textContent).toBe('+4 more waiting for you on the Desk');
  });

  it('"the only one waiting" needs no unread waiting run: unreadWaitingIds drives the voice rule', () => {
    const [a, b] = ids('voice', 2);
    const turn = makeView({ id: 'g19-turn', status: 'awaiting_human', ask_path: true, ask_turn: true } as never);
    noteRunsKnown([waiting(a!), waiting(b!), turn, makeView({ id: 'g19-x', status: 'executing' } as never)]);
    expect(unreadWaitingIds({})).toStrictEqual([a, b]); // never the ask turn, never a run that is not waiting
    expect(unreadWaitingIds({ [a!]: {} })).toStrictEqual([b]); // one held gate with another waiting is not "the only one"
    expect(unreadWaitingIds({ [a!]: {} }, a!)).toStrictEqual([]); // a mic on that one job: nothing else to count
  });

  it('a lazy read that fails is retried and lands; the run shows as failed meanwhile', async () => {
    vi.useFakeTimers();
    try {
      const runIds = ids('retry', 12);
      const far = runIds[11]!;
      vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: runIds.map(waiting) });
      let tries = 0;
      vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => {
        if (id === far && ++tries === 1) throw new TypeError('down');
        return info(id, 'Proceed?');
      });
      vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
      renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      await act(async () => { await hydrateRunsOnDemand([far]); });
      expect(useGateStore.getState().gates[far]).toBeUndefined();
      expect(useGateReadStore.getState().failed[far]).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
      expect(useGateStore.getState().gates[far]?.ord).toBe(2);
      expect(tries).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it('the row observer is disconnected when the surface unmounts', () => {
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class { observe(): void { /* test */ } unobserve(): void { /* test */ } disconnect = disconnect; });
    const rows = [{ row: { key: 'gate:g19-un' } as NeedRow }];
    function Probe(): React.ReactElement {
      const root = useRef<HTMLDivElement>(null);
      useHydrateVisibleRows(root, rows);
      return <div ref={root}><div data-queue-item="gate:g19-un" /></div>;
    }
    const { unmount } = render(<Probe />);
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it('arrowing past rows reads only the one the person stops on', async () => {
    vi.useFakeTimers();
    try {
      const [a, b, c] = ids('arrow', 3);
      for (const id of [a!, b!, c!]) {
        useGateStore.getState().setGate({ runId: id, ord: 1, prompt: 'old', lifecycle: 'open', receivedAt: 1 });
        useGateStore.setState((st) => ({ gates: { ...st.gates, [id]: { ...st.gates[id]!, fromRead: true } } }));
      }
      const gate = vi.spyOn(api, 'getGate').mockImplementation(async (id: string) => info(id, 'new'));
      const { rerender } = renderHook(({ id }) => useOwnGateRead(id, 'awaiting_human'), { initialProps: { id: a! } });
      rerender({ id: b! });
      rerender({ id: c! });
      await act(async () => { await vi.advanceTimersByTimeAsync(FRESH_READ_SETTLE_MS + 50); });
      expect(gate.mock.calls.map((x) => x[0])).toStrictEqual([c]);
    } finally { vi.useRealTimers(); }
  });
});

describe('v3: the unread count skips runs that are no longer waiting on a person', () => {
  it('ghost window: a run answered here (still awaiting_human in the list), a run with no open gate and a recorded turn gate are not counted', async () => {
    const [a, b, c, d] = ids('ghost', 4);
    noteRunsKnown([a!, b!, c!, d!].map(waiting));
    expect(unreadWaitingIds({})).toStrictEqual([a, b, c, d]);
    // a decision sent from here: the gate left the store at once, the list says waiting until its next read
    useGateActionStore.setState({ byGate: { [a!]: { queued: false, busy: true, answered: null, error: null, receipt: null } } } as never);
    // a read that found no open gate
    vi.spyOn(api, 'getGate').mockRejectedValue(new ApiError(404, 'no open gate'));
    await refreshGate(b!);
    // the ask store recorded this run's turn gate
    useAskThreadStore.getState().recordTurnGate(c!, 1);
    expect(unreadWaitingIds({})).toStrictEqual([d]);
    useGateActionStore.setState({ byGate: {} });
  });

  it('the toast strip shows no "+1" for an answered ghost', () => {
    resetToastLedger();
    const runs = ids('ghost-toast', 2).map(waiting);
    noteRunsKnown(runs);
    useGateActionStore.setState({ byGate: { [runs[1]!.session.id]: { queued: false, busy: false, answered: 'approved', error: null, receipt: null } } } as never);
    useGateStore.getState().setGate({ runId: runs[0]!.session.id, ord: 1, prompt: 'Proceed?', lifecycle: 'open', receivedAt: NOW });
    render(<GateNotifications onSelect={() => undefined} runs={runs} />);
    expect(screen.queryByTestId('gate-toast-overflow')).toBeNull();
    useGateActionStore.setState({ byGate: {} });
  });

  it('a list read from another API base is not this page\'s list', async () => {
    const list = vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [makeView({ id: 'other-base', status: 'completed' } as never)] });
    noteRunsKnown([makeView({ id: 'mine', status: 'completed' } as never)]);
    expect((await runsFromPage()).map((v) => v.session.id)).toStrictEqual(['mine']);
    vi.stubGlobal('location', { ...window.location, origin: 'http://another-daemon.test' });
    expect((await runsFromPage()).map((v) => v.session.id)).toStrictEqual(['other-base']);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('a cold page: lookups that arrive together share one wire read', async () => {
    let release: () => void = () => undefined;
    const list = vi.spyOn(api, 'listRuns').mockImplementation(() => new Promise((r) => { release = () => r({ runs: [] }); }));
    const a = runsFromPage();
    const b = runsFromPage();
    expect(list).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([a, b]);
  });

  it('the saved-jobs path leaves its list for the lookups (no second wire read)', async () => {
    vi.useFakeTimers();
    try {
      useCapabilities.setState({ loaded: true } as never);
      useConnectionStore.setState({ status: 'disconnected' } as never);
      const list = vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [waiting('g19-saved')] });
      renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(900); });
      expect((await runsFromPage()).map((v) => v.session.id)).toStrictEqual(['g19-saved']);
      expect(list).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('v3: a streaming-voice visit makes the connected read plus one read per burst of real state changes', () => {
  it('six lifecycle refreshes and five turns of name lookups while a list read is on its way: 2 reads in all, the second begun after the first settled', async () => {
    vi.useFakeTimers();
    try {
      const events: string[] = [];
      const settle: Array<() => void> = [];
      const signals: AbortSignal[] = [];
      const list = vi.spyOn(api, 'listRuns').mockImplementation((_arch, signal) => {
        events.push(`start${settle.length + 1}`);
        if (signal !== undefined) signals.push(signal);
        return new Promise((resolve) => { settle.push(() => { events.push(`end${settle.length}`); resolve({ runs: [waiting('g19-voice-1'), makeView({ id: 'g19-voice-done', status: 'completed', title: 'Old brochure' } as never)] }); }); });
      });
      vi.spyOn(api, 'getGate').mockResolvedValue(info('g19-voice-1'));
      vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
      const { result } = renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(list).toHaveBeenCalledTimes(1);
      // the voice turns' own ask runs send lifecycle frames, one after another, each past the 400 ms debounce
      for (let i = 0; i < 6; i += 1) {
        act(() => { result.current.refresh(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      }
      expect(list).toHaveBeenCalledTimes(1); // none restarted or stacked the read on its way
      expect(signals[0]!.aborted).toBe(false);
      await act(async () => { settle[0]!(); await vi.advanceTimersByTimeAsync(50); });
      expect(list).toHaveBeenCalledTimes(2); // ONE trailing read for the whole burst
      // five turns name a finished job: from the page list, no read
      const recent = voiceDefaultsForTest().recent;
      for (let i = 0; i < 5; i += 1) await recent();
      await act(async () => { settle[1]!(); await vi.advanceTimersByTimeAsync(2_000); });
      expect(list).toHaveBeenCalledTimes(2);
      expect(events).toStrictEqual(['start1', 'end1', 'start2', 'end2']);
      expect(result.current.runs.map((v) => v.session.id)).toContain('g19-voice-done');
    } finally { vi.useRealTimers(); }
  });

  it('a socket that drops mid-read still aborts it, and the reconnect reads again', async () => {
    vi.useFakeTimers();
    try {
      const signals: AbortSignal[] = [];
      const list = vi.spyOn(api, 'listRuns').mockImplementation((_a, signal) => new Promise((_resolve, reject) => { if (signal !== undefined) { signals.push(signal); signal.addEventListener('abort', () => reject(new DOMException('Superseded', 'AbortError'))); } }));
      renderHook(() => useRuns());
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(list).toHaveBeenCalledTimes(1);
      act(() => { useConnectionStore.setState({ status: 'disconnected' } as never); });
      expect(signals[0]!.aborted).toBe(true);
      act(() => { useConnectionStore.setState({ status: 'connected' } as never); });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(list).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
});
