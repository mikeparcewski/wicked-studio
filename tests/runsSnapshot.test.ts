import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/api/client.js';
import type { SessionView } from '../src/api/types.js';
import { useRuns } from '../src/hooks/useRuns.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useConnectionStore } from '../src/store/connection.js';

const snapshot = { runs: [{ session: { id: 'saved', status: 'awaiting_human' }, units: [] } as unknown as SessionView] };
beforeEach(() => {
  useCapabilities.setState({ loaded: true, askPath: false });
  useConnectionStore.setState({ status: 'disconnected' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
describe('reading job history while the live stream is unavailable', () => {
  it('fetches one HTTP snapshot and leaves decision state alone', async () => {
    vi.useFakeTimers();
    const read = vi.spyOn(api, 'listRuns').mockResolvedValue(snapshot);
    const gate = vi.spyOn(api, 'getGate');
    const write = vi.spyOn(api, 'confirmGate');
    const { result } = renderHook(() => useRuns());
    expect(read).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(result.current.runs).toEqual(snapshot.runs);
    expect(result.current.loaded).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(read).toHaveBeenCalledTimes(1);
    expect(gate).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
  it('drops a late snapshot after the normal stream connects', async () => {
    let complete!: (v: typeof snapshot) => void;
    const read = vi.spyOn(api, 'listRuns').mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValue({ runs: [] });
    const { result } = renderHook(() => useRuns());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1), { timeout: 3500 });
    act(() => { useConnectionStore.setState({ status: 'connected' }); });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => { complete(snapshot); await Promise.resolve(); });
    expect(result.current.runs).toEqual([]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('opening a saved job after an interrupted first read', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useConnectionStore.setState({ status: 'connected' });
  });
  async function pass(ms = 1500): Promise<void> {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  }
  it.each([
    new TypeError('Failed to fetch'),
    new SyntaxError('Unexpected end of JSON input'),
    new ApiError(502, 'bad gateway'),
    new ApiError(503, 'temporarily unavailable'),
    new ApiError(504, 'gateway timeout'),
  ])('retries the initial job list once on %s', async (failure) => {
    const read = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(failure).mockResolvedValue({ runs: [] });
    const write = vi.spyOn(api, 'confirmGate');
    const { result } = renderHook(() => useRuns());
    await pass(25);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBeNull();
    expect(result.current.loaded).toBe(false);
    await pass(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.loaded).toBe(true);
    expect(result.current.error).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
  it('recovers an initial snapshot while disconnected without touching decisions', async () => {
    useConnectionStore.setState({ status: 'disconnected' });
    const read = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValue(snapshot);
    const gate = vi.spyOn(api, 'getGate');
    const { result } = renderHook(() => useRuns());
    await pass(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.runs).toEqual(snapshot.runs);
    expect(gate).not.toHaveBeenCalled();
  });
  it('leaves the last error and the manual Retry available after two failures', async () => {
    const read = vi.spyOn(api, 'listRuns')
      .mockRejectedValueOnce(new TypeError('Load failed'))
      .mockRejectedValueOnce(new Error('still unavailable'))
      .mockResolvedValue({ runs: [] });
    const { result } = renderHook(() => useRuns());
    await pass(30_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.loaded).toBe(false);
    expect(result.current.error).toBe('still unavailable');
    act(() => result.current.refresh());
    await pass();
    expect(read).toHaveBeenCalledTimes(3);
    expect(result.current.error).toBeNull();
    expect(result.current.loaded).toBe(true);
  });
  it.each([new ApiError(401, 'sign in'), new ApiError(403, 'forbidden'), new ApiError(429, 'slow down'),
    new DOMException('Page closed', 'AbortError'), new Error('unknown failure')])('does not repeat %s', async (failure) => {
    const read = vi.spyOn(api, 'listRuns').mockRejectedValue(failure);
    const { result } = renderHook(() => useRuns());
    await pass(20_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(failure instanceof Error ? failure.message : 'the daemon did not answer');
    expect(result.current.loaded).toBe(false);
  });
  it('cancels a scheduled retry on unmount', async () => {
    const read = vi.spyOn(api, 'listRuns').mockRejectedValue(new TypeError('Failed to fetch'));
    const { unmount } = renderHook(() => useRuns());
    await pass(50);
    unmount();
    await pass();
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('drops a scheduled snapshot retry when a reconnect wins', async () => {
    useConnectionStore.setState({ status: 'disconnected' });
    const read = vi.spyOn(api, 'listRuns').mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ runs: [] });
    const { result } = renderHook(() => useRuns());
    await pass(900);
    act(() => useConnectionStore.setState({ status: 'connected' }));
    await pass();
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.loaded).toBe(true);
  });
  it('does not amplify refresh traffic after the first successful read', async () => {
    const read = vi.spyOn(api, 'listRuns').mockResolvedValueOnce({ runs: [] }).mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useRuns());
    await pass();
    act(() => result.current.refresh());
    await pass();
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.loaded).toBe(true);
    expect(result.current.error).toBe('Failed to fetch');
  });
});
