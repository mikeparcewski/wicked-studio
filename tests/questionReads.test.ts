import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { noteRunsKnown, requestRuns, resetHydrationScopeForTest } from '../src/board/hydrationScope.js';
import { hydrateElicitations, hydrateRunsOnDemand, resetElicitationProbes } from '../src/hooks/useRuns.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useElicitationStore } from '../src/store/elicitations.js';
import { makeView } from './factories.js';

const view = (id: string) => makeView({ id, status: 'executing' });
const question = (runId: string) => ({
  runId, elicitationId: 'q1', message: 'Which branch?', options: ['a', 'b'], receivedAt: '2026-12-22T00:00:00Z',
});

beforeEach(() => {
  vi.useFakeTimers();
  useConnectionStore.setState({ status: 'connected' });
  useElicitationStore.setState({ elicitations: {}, generations: {} });
  resetHydrationScopeForTest();
  resetElicitationProbes();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function slowRead(ms: number) {
  return vi.spyOn(api, 'getElicitation').mockImplementation((id, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(question(id)), ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Timed out', 'AbortError'));
    });
  }));
}

it('recovers a 12 s question on an otherwise idle page without another list refresh', async () => {
  const read = slowRead(12_000);
  const pass = hydrateElicitations([view('slow')]);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[0]?.[1]?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(12_000);
  await pass;
  expect(useElicitationStore.getState().elicitations.slow?.elicitationId).toBe('q1');
});

it.each(['resolved', 'reconnected', 'cancelled'])('drops a retry superseded while in flight (%s)', async (change) => {
  const read = slowRead(12_000);
  let cancelled = false;
  const pass = hydrateElicitations([view('slow')], () => cancelled);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(read).toHaveBeenCalledTimes(2);
  if (change === 'resolved') useElicitationStore.getState().clearElicitation('slow');
  if (change === 'cancelled') cancelled = true;
  if (change === 'reconnected') {
    useConnectionStore.getState().setStatus('disconnected');
    useConnectionStore.getState().setStatus('connected');
  }
  await vi.advanceTimersByTimeAsync(12_000);
  await pass;
  expect(useElicitationStore.getState().elicitations.slow).toBeUndefined();
});

it('does not retry after the question was answered during the first attempt', async () => {
  const read = slowRead(12_000);
  const pass = hydrateElicitations([view('slow')]);
  useElicitationStore.getState().clearElicitation('slow');
  await vi.advanceTimersByTimeAsync(10_000);
  await pass;
  expect(read).toHaveBeenCalledTimes(1);
  expect(useElicitationStore.getState().elicitations.slow).toBeUndefined();
});

it('bounds the retry, and leaves non-timeout failures to the next pass', async () => {
  const read = slowRead(100_000);
  const pass = hydrateElicitations([view('hung')]);
  await vi.advanceTimersByTimeAsync(41_000);
  await pass;
  expect(read).toHaveBeenCalledTimes(2);
  read.mockRejectedValueOnce(new Error('Unavailable'));
  await hydrateElicitations([view('broken')]);
  expect(read).toHaveBeenCalledTimes(3);
  expect(useElicitationStore.getState().elicitations).toEqual({});
});

it('reads an already requested job first and gives a newly opened one the next slot', async () => {
  const runs = ['a', 'b', 'c', 'd', 'shown', 'opened'].map(view);
  noteRunsKnown(runs);
  requestRuns(['shown']);
  const read = slowRead(100);
  const pass = hydrateElicitations(runs);
  expect(read.mock.calls.map(([id]) => id)).toEqual(['shown', 'a']);
  const foreground = hydrateRunsOnDemand(['opened']);
  expect(read).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(100);
  expect(read.mock.calls[2]?.[0]).toBe('opened');
  await vi.advanceTimersByTimeAsync(500);
  await Promise.all([pass, foreground]);
  expect(useElicitationStore.getState().elicitations.opened?.elicitationId).toBe('q1');
  expect(read).toHaveBeenCalledTimes(runs.length);
});
