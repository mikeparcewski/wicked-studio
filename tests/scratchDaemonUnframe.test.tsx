import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { askScratchDaemon, framedNow, framing, isScratchDaemon, resetScratchDaemonForTest, useFramed } from '../src/store/scratchDaemon.js';
import { framing as reportFraming } from '../src/store/reportShown.js';

// Studio's S8 rule (a framed studio changes nothing) is lifted ONLY when the daemon that served it proves it is a
// recording's throwaway copy: a normal daemon has no GET /scratch/attest.
const HERE = { hostname: '127.0.0.1', origin: window.location.origin };
const GOOD = { scratch: true, id: 'abc12345', origin: window.location.origin, auth: 'off', sig: 'x' };
const answer = (status: number, body?: unknown): typeof fetch => (async () => new Response(body === undefined ? null : JSON.stringify(body), { status })) as typeof fetch;

function Probe(): JSX.Element { return <p data-testid="f">{useFramed() ? 'framed' : 'free'}</p>; }

beforeEach(() => { resetScratchDaemonForTest(); vi.spyOn(framing, 'raw').mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('un-framing is narrow (R-B F7)', () => {
  it('not on a named host, not when the answer names another origin, not when the api base is another origin', async () => {
    await askScratchDaemon(answer(200, GOOD), { hostname: 'localhost', origin: HERE.origin });
    expect(framedNow()).toBe(true);
    resetScratchDaemonForTest();
    await askScratchDaemon(answer(200, { ...GOOD, origin: 'http://127.0.0.1:1' }), HERE);
    expect(framedNow()).toBe(true);
    resetScratchDaemonForTest();
    await askScratchDaemon(answer(200, GOOD), { hostname: '127.0.0.1', origin: 'http://127.0.0.1:65000' });
    expect(framedNow()).toBe(true);
  });
  it('not through a redirect to another url', async () => {
    const f = (async () => Object.defineProperty(new Response(JSON.stringify(GOOD), { status: 200 }), 'url', { value: 'http://127.0.0.1:9/x' })) as unknown as typeof fetch;
    await askScratchDaemon(f, HERE);
    expect(framedNow()).toBe(true);
  });
});

describe('scratch daemon lifts the framed refusal', () => {
  it('a normal daemon (404) stays framed', async () => {
    expect(await askScratchDaemon(answer(404, { error: 'not found' }), HERE)).toBe(false);
    expect(framedNow()).toBe(true);
    expect(reportFraming.framed()).toBe(true);
  });
  it('a network error, a throwing body, a redirect and an auth refusal stay framed', async () => {
    for (const f of [(async () => { throw new Error('down'); }) as typeof fetch, answer(200), answer(401, {}), answer(302)]) {
      resetScratchDaemonForTest();
      await askScratchDaemon(f, HERE);
      expect(isScratchDaemon()).toBe(false);
      expect(framedNow()).toBe(true);
    }
  });
  it('a 200 that is not scratch (or has auth on) stays framed', async () => {
    await askScratchDaemon(answer(200, { scratch: false, auth: 'off', origin: HERE.origin }), HERE);
    expect(framedNow()).toBe(true);
    resetScratchDaemonForTest();
    await askScratchDaemon(answer(200, { ...GOOD, auth: 'required' }), HERE);
    expect(framedNow()).toBe(true);
  });
  it('only a scratch answer frees it, and a mounted page re-renders; an unframed page is never framed', async () => {
    render(<Probe />);
    expect(screen.getByTestId('f').textContent).toBe('framed');
    await act(async () => { await askScratchDaemon(answer(200, GOOD), HERE); });
    expect(screen.getByTestId('f').textContent).toBe('free');
    expect(framedNow()).toBe(false);
    expect(reportFraming.framed()).toBe(false);
  });
  it('asks once (a second call does not fetch again) and never sends credentials', async () => {
    const seen: RequestInit[] = [];
    const f = (async (_u: string, init: RequestInit) => { seen.push(init); return new Response('{}', { status: 404 }); }) as unknown as typeof fetch;
    await askScratchDaemon(f, HERE);
    await askScratchDaemon(f, HERE);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.credentials).toBe('omit');
  });
});
