import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { commitGateDecision } from '../src/board/gateActions.js';
import { isQueued, resetDecisionsForTest, setUndoWindowForTest, undoDecision, useUndoQueue } from '../src/board/undoQueue.js';
import { useElicitationStore } from '../src/store/elicitations.js';
import { makeView } from './factories.js';
import { LIST_READ_STALE_MS, useRuns } from '../src/hooks/useRuns.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useGateStore } from '../src/store/gates.js';

const connect = (): void => { act(() => useConnectionStore.getState().setStatus('connected')); };
const advance = async (ms: number): Promise<void> => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
};

beforeEach(() => {
  vi.useFakeTimers();
  useCapabilities.setState({ loaded: true, askPath: false });
  useConnectionStore.setState({ status: 'disconnected' });
  useGateStore.setState({ gates: {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('a connection reads immediately and covers the queued refresh, but only those queued before that read', async () => {
  const list = vi.spyOn(api, 'listRuns').mockResolvedValue({ runs: [] });
  const { result } = renderHook(() => useRuns());
  act(() => result.current.refresh());
  await advance(300);
  connect();
  expect(list).toHaveBeenCalledTimes(1);
  await advance(450);
  expect(list).toHaveBeenCalledTimes(1);
  act(() => { result.current.refresh(); result.current.refresh(); });
  await advance(399);
  expect(list).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(list).toHaveBeenCalledTimes(2);
});

it.each(['snapshot', 'live'])('supersedes a slow %s list at the normal deadline, preserving the new gate', async (source) => {
  const requests: AbortSignal[] = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    const signal = init!.signal!;
    requests.push(signal);
    if (requests.length === 1) {
      return new Promise<Response>((_, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Superseded', 'AbortError')));
      });
    }
    return new Response(JSON.stringify({ runs: [{ session: { id: 'new', status: 'awaiting_human' }, units: [] }] }));
  });
  vi.stubGlobal('fetch', fetch);
  const gate = vi.spyOn(api, 'getGate').mockResolvedValue({
    runId: 'new', ord: 7, lifecycle: 'open', prompt: 'Is this ready?', receivedAt: new Date(1000).toISOString(),
  });
  vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
  const decide = vi.spyOn(api, 'confirmGate');
  const { result } = renderHook(() => useRuns());
  if (source === 'snapshot') await advance(850);
  else connect();
  expect(requests).toHaveLength(1);
  if (source === 'snapshot') connect();
  else {
    act(() => result.current.refresh());
    await advance(399);
    expect(requests[0]?.aborted).toBe(false);
    await advance(1);
    // G19: a read that is merely slow is waited for, not restarted (each restart cost another full list); only one
    // that has hung past the stale age is given up when the next refresh comes.
    expect(requests[0]?.aborted).toBe(false);
    expect(requests).toHaveLength(1);
    await advance(LIST_READ_STALE_MS);
    act(() => result.current.refresh());
    await advance(400);
  }
  await advance(5);
  expect(requests[0]?.aborted).toBe(true);
  expect(requests[1]?.aborted).toBe(false);
  expect(result.current.runs[0]?.session.id).toBe('new');
  expect(result.current.error).toBeNull();
  expect(gate).toHaveBeenCalledTimes(1);
  expect(useGateStore.getState().gates.new?.ord).toBe(7);
  await advance(5000);
  expect(requests).toHaveLength(2);
  expect(decide).not.toHaveBeenCalled();
});


it('keeps page cancellation for list reads on browsers without AbortSignal.any', async () => {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response('{"runs":[]}'));
  vi.stubGlobal('fetch', fetch);
  const caller = new AbortController();
  vi.stubGlobal('AbortSignal', {});
  try {
    await api.listRuns(false, caller.signal);
    const read = fetch.mock.calls[0]?.[1]?.signal;
    expect(read?.aborted).toBe(false);
    window.dispatchEvent(new Event('pagehide'));
    expect(read?.aborted).toBe(true);
    expect(caller.signal.aborted).toBe(false);
  } finally { window.dispatchEvent(new Event('pageshow')); }
});

it('a failed reconnect still gets its queued refresh', async () => {
  const list = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new Error('interrupted')).mockResolvedValue({ runs: [] });
  const { result } = renderHook(() => useRuns());
  act(() => result.current.refresh());
  connect();
  await advance(100);
  expect(result.current.error).toBe('interrupted');
  await advance(300);
  expect(list).toHaveBeenCalledTimes(2);
  expect(result.current.error).toBeNull();
});

it('a successful read cannot swallow a refresh queued after that read started', async () => {
  let finish!: () => void;
  const list = vi.spyOn(api, 'listRuns')
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ runs: [] }); }))
    .mockResolvedValue({ runs: [] });
  const { result } = renderHook(() => useRuns());
  act(() => result.current.refresh());
  connect();
  await advance(30);
  act(() => result.current.refresh());
  await act(async () => { finish(); });
  await advance(400);
  expect(list).toHaveBeenCalledTimes(2);
});

it.each([50, 500])('an old list cannot withdraw a new gate, its Undo or a question after %i ms', async (delay) => {
  const gates = useGateStore.getState();
  const questions = useElicitationStore.getState();
  const open = (session: string, ord: number) => gates.ingest({ type: 'awaitingHuman', session, ord, prompt: 'Continue?' } as never);
  const ask = (session: string) => questions.ingest({ type: 'elicitationCreated', session, elicitationId: 'q1', message: 'Which branch?' } as never);
  open('stale', 1);
  ask('stale');
  open('active', 1);
  const settle: Array<() => void> = [];
  const list = vi.spyOn(api, 'listRuns').mockImplementation(() => new Promise((resolve) => {
    settle.push(() => resolve({ runs: [makeView({ id: 'active', status: 'executing' })] }));
  }));
  vi.spyOn(api, 'getElicitation').mockResolvedValue(null);
  const send = vi.spyOn(api, 'confirmGate').mockRejectedValue(new Error('Unexpected gate answer'));
  const { result } = renderHook(() => useRuns());
  try {
    setUndoWindowForTest(null);
    connect();
    expect(list).toHaveBeenCalledTimes(1);
    open('active', 2);
    open('new', 3);
    ask('new');
    const decision = commitGateDecision('active', { approve: true });
    expect(isQueued('active')).toBe(true);
    act(() => result.current.refresh());
    await advance(delay);
    await act(async () => { settle[0]!(); });
    expect(useGateStore.getState().gates.active?.ord).toBe(2);
    expect(useGateStore.getState().gates.new?.ord).toBe(3);
    expect(useElicitationStore.getState().elicitations.new?.elicitationId).toBe('q1');
    expect(isQueued('active')).toBe(true);
    expect(useGateStore.getState().gates.stale).toBeUndefined();
    expect(useElicitationStore.getState().elicitations.stale).toBeUndefined();
    // Once a newer read begins with these same entries, it can retire them normally.
    await advance(400);
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => { settle[1]!(); });
    expect(await decision).toBe('cancelled');
    expect(isQueued('active')).toBe(false);
    expect(useGateStore.getState().gates.active).toBeUndefined();
    expect(useGateStore.getState().gates.new).toBeUndefined();
    expect(useElicitationStore.getState().elicitations.new).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  } finally {
    for (const item of useUndoQueue.getState().pending) undoDecision(item.id);
    resetDecisionsForTest();
    setUndoWindowForTest(0);
    questions.clearElicitation('new');
    questions.clearElicitation('stale');
  }
});

it.each(['disconnect', 'unmount', 'reconnect', 'two reconnects', 'same tick'])('discards a shared list even if the transport ignores abort (%s)', async (exit) => {
  const pending: Array<{ signal: AbortSignal | undefined; finish: () => void }> = [];
  const list = vi.spyOn(api, 'listRuns').mockImplementation((_archived, signal) => new Promise((resolve) => {
    const id = pending.length === 0 ? 'old' : 'current';
    pending.push({ signal, finish: () => resolve({ runs: [makeView({ id, status: 'completed' })] }) });
  }));
  const send = vi.spyOn(api, 'confirmGate');
  const gates = useGateStore.getState();
  const questions = useElicitationStore.getState();
  gates.setGate({ runId: 'waiting', ord: 3, prompt: 'Continue?', receivedAt: 10, lifecycle: 'open' });
  questions.ingest({ type: 'elicitationCreated', session: 'waiting', elicitationId: 'q1', message: 'Which branch?' } as never);
  const { result, unmount } = renderHook(() => useRuns());
  const drop = (): void => useConnectionStore.getState().setStatus('disconnected');
  try {
    setUndoWindowForTest(null);
    connect();
    const answer = commitGateDecision('waiting', { approve: true });
    act(() => result.current.refresh());
    await advance(401);
    expect(list).toHaveBeenCalledTimes(1);
    if (exit === 'unmount') unmount();
    else if (exit === 'same tick') {
      await act(async () => {
        pending[0]!.finish();
        drop();
        useConnectionStore.getState().setStatus('connected');
      });
    } else {
      act(drop);
      if (exit !== 'disconnect') connect();
      if (exit === 'two reconnects') { act(drop); connect(); }
    }
    const live = exit !== 'unmount' && exit !== 'disconnect';
    expect(list).toHaveBeenCalledTimes(exit === 'two reconnects' ? 3 : live ? 2 : 1);
    expect(pending[0]!.signal?.aborted).toBe(true);
    if (exit === 'two reconnects') expect(pending[1]!.signal?.aborted).toBe(true);
    await act(async () => {
      if (exit !== 'same tick') pending[0]!.finish();
      if (exit === 'two reconnects') pending[1]!.finish();
    });
    expect(result.current.runs).toEqual([]);
    expect(useGateStore.getState().gates.waiting?.ord).toBe(3);
    expect(useElicitationStore.getState().elicitations.waiting?.elicitationId).toBe('q1');
    expect(isQueued('waiting')).toBe(true);
    act(() => undoDecision(useUndoQueue.getState().pending[0]!.id));
    expect(await answer).toBe('undone');
    if (live) {
      await act(async () => { pending.at(-1)!.finish(); });
      expect(result.current.runs[0]?.session.id).toBe('current');
    }
    expect(send).not.toHaveBeenCalled();
  } finally {
    for (const item of useUndoQueue.getState().pending) undoDecision(item.id);
    resetDecisionsForTest();
    setUndoWindowForTest(0);
    questions.clearElicitation('waiting');
  }
});

it('cancels the old retry delay and reads on the new connection', async () => {
  const list = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new TypeError('interrupted')).mockResolvedValue({ runs: [] });
  const { result } = renderHook(() => useRuns());
  connect();
  await advance(5);
  act(() => result.current.refresh());
  await advance(401);
  act(() => useConnectionStore.getState().setStatus('disconnected'));
  await advance(250);
  expect(list).toHaveBeenCalledTimes(1);
  connect();
  await advance(10);
  expect(list).toHaveBeenCalledTimes(2);
  expect(result.current.loaded).toBe(true);
  expect(result.current.error).toBeNull();
});

it.each(['success', 'failure'])('runs one queued refresh after a slow list ends in %s', async (outcome) => {
  let finish!: () => void;
  const list = vi.spyOn(api, 'listRuns').mockImplementationOnce(() => new Promise((resolve, reject) => {
    finish = () => outcome === 'success' ? resolve({ runs: [] }) : reject(new Error('interrupted'));
  })).mockResolvedValue({ runs: [makeView({ id: 'fresh', status: 'completed' })] });
  const { result } = renderHook(() => useRuns());
  connect();
  for (let i = 0; i < 2; i++) {
    act(() => result.current.refresh());
    await advance(401);
    expect(list).toHaveBeenCalledTimes(1);
  }
  await act(async () => { finish(); });
  await advance(1000);
  expect(list).toHaveBeenCalledTimes(2);
  expect(result.current.runs[0]?.session.id).toBe('fresh');
  expect(result.current.error).toBeNull();
});
