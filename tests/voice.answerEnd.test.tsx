// A plain question asked by voice: its answer ends in a pause that the next question continues. Studio can see that pause
// before it has read the run. Voice then says nothing; a real decision is still said, also when the read never comes.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import type { MicSource } from '../src/voice/io.js';
import type { CoreEvent, SessionView } from '../src/api/types.js';
import { rememberWorkTitles } from '../src/board/gateActions.js';
import { hear, openVoice, resetVoice, resetVoiceDeps, setVoiceDeps } from '../src/voice/controller.js';
import { resetDashStore } from '../src/voice/dashboardStore.js';
import { useAskThreadStore } from '../src/store/askThread.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useGateStore } from '../src/store/gates.js';
import { useVoiceStore } from '../src/store/voice.js';

const capabilities = useCapabilities.getState();
const threads = useAskThreadStore.getState();
const spoken: string[] = [];
const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 1, source: 'x', download: null } };
const mic: MicSource = { start: async () => undefined, record: () => undefined, peek: () => null, take: () => null, stop: () => undefined } as unknown as MicSource;
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const type = async (words: string) => { await act(async () => { await hear(words, 'typed'); }); await tick(20); };
const pause = (session: string) => act(() => { useGateStore.getState().ingest({ type: 'awaitingHuman', session, ord: 1, gateKind: 'terminal', prompt: 'Approve completion after the final phase (unit 1): answer-1 — What time is it?' } as unknown as CoreEvent); });
/** The run list arrives, as `useRuns` hands it on. */
const readRun = (id: string, chat: boolean) => act(() => {
  const view = { session: { id, problem: 'What time is it?', status: 'awaiting_human', ...(chat ? { chat_id: 'c1' } : {}) }, units: [{ id: `${id}:x`, ord: 1, status: 'done', description: chat ? 'answer-1 — What time is it?' : 'Build it' }] } as unknown as SessionView;
  rememberWorkTitles([view]);
  useAskThreadStore.getState().learnRuns([view]);
  useGateStore.getState().reclassifyAskGates();
});
const said = () => `${spoken.join(' ')} ${useVoiceStore.getState().lines.map((l) => l.text).join(' ')}`;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  localStorage.clear();
  spoken.length = 0;
  rememberWorkTitles([]);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/voice/status')) return json(STATUS);
    if (url.endsWith('/voice/dashboard')) return json({ layout: null, widgets: [], updatedAt: null });
    return json({ error: 'Not Found' }, 404);
  }));
  setVoiceDeps({ mic: () => mic, stt: { transcribe: async () => '' }, speaker: { available: true, say: async (t: string) => { spoken.push(t); }, cancel: () => undefined }, recent: async () => [], endChat: () => undefined } as never);
  useCapabilities.setState({ askPath: true });
  useGateStore.setState({ gates: {} });
  resetDashStore();
  render(<VoiceRoot />);
  await act(async () => { await openVoice(); });
  await type('yes');
  await type('space bar');
});
afterEach(() => {
  resetVoice(); resetVoiceDeps(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers();
  useCapabilities.setState(capabilities, true);
  useAskThreadStore.setState(threads, true);
  useGateStore.setState({ gates: {} });
});

it('the end of an answer is not said as a decision', async () => {
  pause('run-answer');
  await tick(1_500);
  readRun('run-answer', true);
  await tick(6_000);
  expect(said()).not.toContain('is waiting on you');
  expect(useVoiceStore.getState().awaitingGate).toBeNull();
});

it('a job that pauses the same way is said as soon as it is read', async () => {
  pause('run-job');
  await tick(1_500);
  expect(said()).not.toContain('is waiting on you');
  readRun('run-job', false);
  await tick(300);
  expect(said()).toContain('is waiting on you');
  expect(useVoiceStore.getState().awaitingGate).toBe('run-job');
});

it('a run that is never read is said after five seconds, not lost', async () => {
  pause('run-lost');
  await tick(4_500);
  expect(said()).not.toContain('is waiting on you');
  await tick(1_000);
  expect(said()).toContain('is waiting on you');
});

it('any other decision is said at once', async () => {
  act(() => { useGateStore.getState().ingest({ type: 'awaitingHuman', session: 'run-check', ord: 2, gateKind: 'escalation', prompt: 'Unit 2 was DENIED' } as unknown as CoreEvent); });
  await tick(50);
  expect(said()).toContain('is waiting on you');
});
