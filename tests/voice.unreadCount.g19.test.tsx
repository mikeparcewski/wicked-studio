/**
 * G19: gates beyond the first few are read when shown, so the gate store alone can hold ONE gate while more wait. Voice
 * must not read that single held gate as "the only one waiting" (a spoken "approve it" would propose it), and must not
 * count a run that was answered here and merely still listed as waiting.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import type { MicFrame, MicSource } from '../src/voice/io.js';
import { hear, openVoice, resetVoice, resetVoiceDeps, setVoiceDeps } from '../src/voice/controller.js';
import { normalizeSnapshot } from '../src/api/system.js';
import { useConnectionStore } from '../src/store/connection.js';
import { resetDashStore, useDashStore } from '../src/voice/dashboardStore.js';
import { useVoiceStore } from '../src/store/voice.js';
import { useGateStore } from '../src/store/gates.js';
import { useGateActionStore } from '../src/board/gateActions.js';
import { noteRunsKnown, resetHydrationScopeForTest } from '../src/board/hydrationScope.js';
import { makeView } from './factories.js';

class FakeMic implements MicSource {
  onFrame: ((f: MicFrame) => void) | null = null;
  recording = false;
  live = false;
  async start(cb: (f: MicFrame) => void): Promise<void> { this.onFrame = cb; this.live = true; }
  record(): void { this.recording = true; }
  peek(): Blob | null { return this.recording ? new Blob(['partial'], { type: 'audio/wav' }) : null; }
  take(): Blob | null { const r = this.recording; this.recording = false; return r ? new Blob(['turn'], { type: 'audio/wav' }) : null; }
  stop(): void { this.live = false; this.recording = false; }
}

let clock = 0;
let mic: FakeMic;
const heard: string[] = [];

/** Speak into the fake mic (as voice.flow does): a sustained voice, then a pause that ends the turn. */
async function speak(words: string): Promise<void> {
  heard.push(words);
  await act(async () => {
    for (let t = 0; t <= 300; t += 50) { clock += 50; mic.onFrame?.({ level: 0.3, bars: [0.6, 0.4] }); }
    for (let t = 0; t <= 1100; t += 100) { clock += 100; mic.onFrame?.({ level: 0.001, bars: [0, 0] }); }
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const said: string[] = [];
const run = (runId: string) => ({ runId, title: `Job ${runId}`, status: 'awaiting_human', liveness: 'waiting_on_you', reason: '', phase: 'deliver', unitOrd: 5, seat: null, lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null });
const SYSTEM = { checkedAt: '2026-10-31T10:00:00Z', budgetMs: 1, tookMs: 1, level: 'green', attention: [], clis: [], runs: [run('r-held'), run('r-unread'), run('r-ghost')], infra: [], governance: [] };
const waiting = (id: string) => makeView({ id, status: 'awaiting_human', problem: id } as never);
// A gate read on a page load (`fromRead`, older than the voice session): it is not announced, so nothing is "the one just heard".
const gate = (runId: string) => ({ runId, ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1, fromRead: true as const });

beforeEach(() => {
  said.length = 0; heard.length = 0; clock = 0; mic = new FakeMic();
  resetDashStore();
  resetHydrationScopeForTest();
  useGateStore.setState({ gates: {} });
  useGateActionStore.setState({ byGate: {} });
  const json = (b: unknown, status = 200): Response => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).endsWith('/voice/status')) return json({ local: true, ready: true, engine: { name: 'w', found: true, path: '/x', install: null }, model: { name: 'b', present: true, bytes: 1, approxBytes: 1, source: 's', download: null } });
    if (String(url).endsWith('/voice/dashboard')) return json({ layout: null, widgets: [], updatedAt: null });
    if (String(url).endsWith('/system')) return json(SYSTEM);
    return json({ error: 'Not Found' }, 404);
  }));
  setVoiceDeps({
    mic: () => mic, stt: { transcribe: async () => heard.shift() ?? '' },
    speaker: { available: true, say: async (t) => { said.push(t); }, cancel: () => undefined },
    ask: async () => 'ok', steer: async () => undefined, decide: async () => 'sent', endChat: () => undefined, now: () => clock,
  });
});
afterEach(() => {
  resetVoice(); resetVoiceDeps(); cleanup(); vi.unstubAllGlobals();
  useConnectionStore.setState({ status: 'connecting' });
});

/** Space bar: hold, (the stub hears `words`), release, as voice.flow does. */
async function holdAndSay(words: string): Promise<void> {
  heard.push(words);
  const full = screen.getByTestId('voice-full');
  await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
  await act(async () => { fireEvent.keyUp(full, { key: ' ' }); await new Promise((r) => setTimeout(r, 0)); });
}

async function enterFull(): Promise<void> {
  render(<VoiceRoot />);
  await act(async () => { await openVoice(); });
  await act(async () => { await hear('yes', 'typed'); });
  await waitFor(() => expect(screen.getByTestId('voice-full')).toBeTruthy());
  await speak('space bar'); // answers the listening-mode question, as voice.flow does
  expect(useVoiceStore.getState().openAsk).toBeNull(); // so a card that opens later is a decision's
}

describe('voice counts decisions beyond the gates it holds', () => {
  it('one held gate and one waiting run with no read gate: "approve it" is not proposed; it says 2 are waiting', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-held'), waiting('r-unread')]);
    await act(async () => { useGateStore.setState({ gates: { 'r-held': gate('r-held') } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => /2 decisions are waiting/.test(l.text))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('asks for the only waiting decision to be opened while its details are loading', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-unread')]);
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => /One decision is waiting/.test(l.text))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('counts all unread decisions without loading them to answer a voice request', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-held'), waiting('r-unread'), waiting('r-other')]);
    await act(async () => { useGateStore.setState({ gates: { 'r-held': gate('r-held') } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => /3 decisions are waiting/.test(l.text))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('counts an unread run when the other decision was held before opening Voice', async () => {
    noteRunsKnown([waiting('r-held'), waiting('r-unread')]);
    useGateStore.setState({ gates: { 'r-held': gate('r-held') } });
    await enterFull();
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => /2 decisions are waiting/.test(l.text))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('keeps a new decision that Voice announced as the explicit target', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-held'), waiting('r-unread')]);
    const next = { ...gate('r-held'), receivedAt: Date.now() + 1 };
    await act(async () => { useGateStore.setState({ gates: { 'r-held': next } }); });
    expect(useVoiceStore.getState().awaitingGate).toBe('r-held');
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
  });

  async function ninthJob(connected: boolean) {
    await enterFull();
    const ids = [...Array.from({ length: 8 }, (_, i) => 'busy-' + i), 'r-unread'];
    noteRunsKnown(ids.map(waiting));
    const system = { ...SYSTEM, runs: [{ ...run('r-unread'), title: 'Dark mode for settings' }, run('r-held')] };
    const sent: string[] = [];
    const reads: string[] = [];
    const prior = globalThis.fetch;
    let release!: () => void;
    const pause = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const match = /\/runs\/([^/]+)\/gate$/.exec(path);
      if (!match) return prior(input, init);
      reads.push(match[1]!);
      await pause;
      return new Response(JSON.stringify({ ...gate('r-unread'), receivedAt: new Date(1).toISOString() }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    setVoiceDeps({ recent: async () => [], decide: async (id) => { sent.push(id); return 'sent'; } });
    await act(async () => {
      useDashStore.setState({ system: normalizeSnapshot(system), raw: { system, diagnostics: null } });
      useConnectionStore.setState({ status: connected ? 'connected' : 'disconnected' });
    });
    return { reads, sent, release };
  }

  it('opens only the named unread job and requires a fresh answer and confirmation', async () => {
    const { reads, sent, release } = await ninthJob(true);
    await holdAndSay('approve the dark mode job');
    await waitFor(() => expect(reads).toEqual(['r-unread']));
    expect(screen.getByTestId('voice-job-gates').textContent).toBe('decision details pending');
    expect(useVoiceStore.getState().lines.some((l) => l.text.includes('Review it first'))).toBe(true);
    expect(useVoiceStore.getState().openAsk).toBeNull();
    await act(async () => { release(); });
    await waitFor(() => expect(screen.getByTestId('voice-job-gates').textContent?.includes('a decision')).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
    await holdAndSay('approve it');
    await screen.findByTestId('voice-ask-gate');
    expect(sent).toEqual([]);
    await act(async () => { await hear('confirm', 'typed'); });
    expect(sent).toEqual(['r-unread']);
    expect(reads).toEqual(['r-unread']);
  });

  it('shows the unread status offline and reads just this decision on reconnect', async () => {
    const { reads, sent, release } = await ninthJob(false);
    await holdAndSay('show me the dark mode job');
    await waitFor(() => expect(screen.getByTestId('voice-job-gates').textContent).toBe('decision details pending'));
    expect(reads).toEqual([]);
    await act(async () => { useConnectionStore.setState({ status: 'connected' }); });
    await waitFor(() => expect(reads).toEqual(['r-unread']));
    await act(async () => { release(); });
    await waitFor(() => expect(screen.getByTestId('voice-job-gates').textContent?.includes('a decision')).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
  });

  it('keeps the no-decision message when this job is absent from the waiting list', async () => {
    const { reads, sent, release } = await ninthJob(true);
    release();
    noteRunsKnown([waiting('r-held')]);
    await holdAndSay('approve the dark mode job');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => l.text.includes('has no decision waiting'))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('the ghost window: the other run was answered here and the list has not caught up, so the one real gate is proposed', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-held'), waiting('r-ghost')]);
    useGateActionStore.setState({ byGate: { 'r-ghost': { queued: false, busy: true, answered: null, error: null, receipt: null } } } as never);
    await act(async () => { useGateStore.setState({ gates: { 'r-held': gate('r-held') } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
    expect(useVoiceStore.getState().lines.some((l) => /decisions are waiting/.test(l.text))).toBe(false);
  });

  it('control: one held gate and nothing else waiting is proposed as before', async () => {
    await enterFull();
    noteRunsKnown([waiting('r-held')]);
    await act(async () => { useGateStore.setState({ gates: { 'r-held': gate('r-held') } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
  });
});
