import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch } from '../src/api/client.js';

afterEach(() => {
  window.dispatchEvent(new Event('pageshow'));
  vi.unstubAllGlobals();
});

it('stops background reads on page teardown, permits decisions and resumes on history restoration', async () => {
  const fetch = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  await apiFetch('/health');
  const before = fetch.mock.calls[0]![1]?.signal;
  expect(before?.aborted).toBe(false);
  window.dispatchEvent(new Event('pagehide'));
  expect(before?.aborted).toBe(true);
  await expect(apiFetch('/chats/example/messages')).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
  await apiFetch('/decision', { method: 'POST', keepalive: true });
  expect(fetch.mock.calls[1]![1]?.signal).toBeUndefined();
  window.dispatchEvent(new Event('pageshow'));
  await apiFetch('/health');
  expect(fetch.mock.calls[2]![1]?.signal?.aborted).toBe(false);
});

it('holds queued reads while the browser exits and never delays a submitted decision', async () => {
  const fetch = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  window.dispatchEvent(new Event('beforeunload'));
  const waiting = apiFetch('/runs/queued/gate');
  await apiFetch('/decision', { method: 'POST' });
  expect(fetch).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event('pagehide'));
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('recovers queued work if the user stays on the page', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    window.dispatchEvent(new Event('beforeunload'));
    const waiting = apiFetch('/runs/current/gate');
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_001);
    await waiting;
    expect(fetch).toHaveBeenCalledTimes(1);
    await apiFetch('/health');
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it('holds reads throughout a slow departure and releases the queue when this page is used again', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    for (const resume of ['pointerdown', 'keydown', 'pageshow']) {
      window.dispatchEvent(new Event('beforeunload'));
      const waiting = apiFetch('/runs/current/elicitation');
      await vi.advanceTimersByTimeAsync(2_500);
      expect(fetch).not.toHaveBeenCalled();
      window.dispatchEvent(new Event(resume));
      await waiting;
      expect(fetch).toHaveBeenCalledTimes(1);
      fetch.mockClear();
      expect(vi.getTimerCount()).toBe(0);
    }
  } finally { vi.useRealTimers(); }
});

it('does not release queued reads into a closing document after a slow navigation', async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    window.dispatchEvent(new Event('beforeunload'));
    const queued = Promise.allSettled(Array.from({ length: 67 }, (_, i) => apiFetch(`/runs/${i}/gate`)));
    await vi.advanceTimersByTimeAsync(1_500);
    await apiFetch('/decision', { method: 'POST' });
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
    const results = await queued;
    expect(results.every(r => r.status === 'rejected' && r.reason instanceof DOMException && r.reason.name === 'AbortError')).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    await apiFetch('/health');
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
