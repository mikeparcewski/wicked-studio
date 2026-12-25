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
import { resetDashStore } from '../src/voice/dashboardStore.js';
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
// A gate already held on entry is not announced. A later read would be a new notice.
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
afterEach(() => { resetVoice(); resetVoiceDeps(); cleanup(); vi.unstubAllGlobals(); });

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
    useGateStore.setState({ gates: { 'r-held': gate('r-held') } });
    await enterFull();
    expect(useVoiceStore.getState().awaitingGate).toBeNull();
    noteRunsKnown([waiting('r-held'), waiting('r-unread')]);
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().lines.some((l) => /2 decisions are waiting/.test(l.text))).toBe(true));
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('the ghost window: the other run was answered here and the list has not caught up, so the one real gate is proposed', async () => {
    useGateStore.setState({ gates: { 'r-held': gate('r-held') } });
    await enterFull();
    expect(useVoiceStore.getState().awaitingGate).toBeNull();
    noteRunsKnown([waiting('r-held'), waiting('r-ghost')]);
    useGateActionStore.setState({ byGate: { 'r-ghost': { queued: false, busy: true, answered: null, error: null, receipt: null } } } as never);
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
    expect(useVoiceStore.getState().lines.some((l) => /decisions are waiting/.test(l.text))).toBe(false);
  });

  it('control: one held gate and nothing else waiting is proposed as before', async () => {
    useGateStore.setState({ gates: { 'r-held': gate('r-held') } });
    await enterFull();
    expect(useVoiceStore.getState().awaitingGate).toBeNull();
    noteRunsKnown([waiting('r-held')]);
    await holdAndSay('approve it');
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
  });
});
