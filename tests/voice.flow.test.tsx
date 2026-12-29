// Voice mode end to end in the page (DES-VOICE §2a; mockup state g), with a FAKE AUDIO STREAM and a STUB
// speech-to-text: the modal asks, answers a question about voice, then asks again; Yes opens full screen; the
// second question picks the listening mode; a question goes to the system chat; a steer is proposed and sent only
// on Send; a gate answer by voice stops at Confirm and goes out through the undo window with input "voice"; Esc
// leaves and releases the mic. The dashboard's widgets can be removed, added and made.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import { Modal } from '../src/components/Modal.js';
import { normalizeSnapshot } from '../src/api/system.js';
import { BrowserMic, type MicFrame, type MicSource } from '../src/voice/io.js';
import { closeVoice, hear, holdToTalk, openVoice, resetVoice, resetVoiceDeps, setVoiceDeps } from '../src/voice/controller.js';
import { resetDashStore, useDashStore } from '../src/voice/dashboardStore.js';
import { useVoiceStore } from '../src/store/voice.js';
import { useLayerStore } from '../src/store/layers.js';
import { useGateStore } from '../src/store/gates.js';
import { ApiError } from '../src/api/errors.js';

/** A fake microphone: the test speaks into it frame by frame; a turn's audio is a stand-in blob. */
class FakeMic implements MicSource {
  onFrame: ((f: MicFrame) => void) | null = null;
  recording = false;
  starts = 0;
  stops = 0;
  live = false;
  async start(cb: (f: MicFrame) => void): Promise<void> { this.starts += 1; this.onFrame = cb; this.live = true; }
  record(): void { this.recording = true; }
  peek(): Blob | null { return this.recording ? new Blob(['partial'], { type: 'audio/wav' }) : null; }
  take(): Blob | null { const r = this.recording; this.recording = false; return r ? new Blob(['turn'], { type: 'audio/wav' }) : null; }
  stop(): void { this.stops += 1; this.live = false; this.recording = false; }
}

let clock = 0;
let mic: FakeMic;
let heard: string[];
const said: string[] = [];
const asked: string[] = [];
const steered: Array<[string, string]> = [];
const decided: Array<[string, unknown]> = [];
const expects: unknown[] = [];
let ended = 0;
let puts: unknown[] = [];

const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x/whisper-cli', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 148897792, source: 'huggingface.co/ggerganov/whisper.cpp', download: null } };
const SYSTEM = {
  checkedAt: '2026-10-31T10:00:00Z', budgetMs: 1, tookMs: 1, level: 'green', attention: [], clis: [],
  runs: [
    { runId: 'r-dark', title: 'Dark mode for settings', status: 'executing', liveness: 'working', reason: '', phase: 'build', unitOrd: 2, seat: 'claude', lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null },
    { runId: 'r-hook', title: 'Retry failed webhook sends', status: 'awaiting_human', liveness: 'waiting_on_you', reason: '', phase: 'deliver', unitOrd: 5, seat: null, lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null },
  ],
  infra: [{ key: 'load', label: 'Load', state: 'degraded', reason: 'load 31 on 14 cores', remedy: null, checkedAt: '2026-10-31T10:00:00Z', durationMs: 1, details: { load1: 31, cores: 14 } }],
  governance: [],
};

let status: unknown = STATUS;
const modelPosts: unknown[] = [];

function respond(url: string, init?: RequestInit): Response {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.endsWith('/voice/model') && init?.method === 'POST') { modelPosts.push(JSON.parse(String(init.body))); return json(status, 202); }
  if (url.endsWith('/voice/status')) return json(status);
  if (url.endsWith('/voice/dashboard') && init?.method === 'PUT') { const b = JSON.parse(String(init.body)) as object; puts.push(b); return json({ ...b, updatedAt: 'now' }); }
  if (url.endsWith('/voice/dashboard')) return json({ layout: null, widgets: [], updatedAt: null });
  if (url.endsWith('/system')) return json(SYSTEM);
  if (url.includes('/roster/record')) return json({ seats: [{ cli: 'claude', units: 3, costUsd: 4.2 }], truncated: false });
  return json({ error: 'Not Found' }, 404);
}

/** Speak into the fake mic: a sustained voice, then a pause long enough to end the turn. */
async function speak(words: string): Promise<void> {
  heard.push(words);
  await act(async () => {
    for (let t = 0; t <= 300; t += 50) { clock += 50; mic.onFrame?.({ level: 0.3, bars: [0.6, 0.4] }); }
    for (let t = 0; t <= 1100; t += 100) { clock += 100; mic.onFrame?.({ level: 0.001, bars: [0, 0] }); }
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** Space bar: hold, (the stub hears `words`), release. */
async function holdAndSay(words: string): Promise<void> {
  heard.push(words);
  const full = screen.getByTestId('voice-full');
  await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
  await act(async () => { fireEvent.keyUp(full, { key: ' ' }); await new Promise((r) => setTimeout(r, 0)); });
}

beforeEach(() => {
  status = STATUS; modelPosts.length = 0;
  clock = 0; heard = []; said.length = 0; asked.length = 0; steered.length = 0; decided.length = 0; expects.length = 0; ended = 0; puts = [];
  mic = new FakeMic();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => respond(url, init)));
  setVoiceDeps({
    mic: () => mic,
    stt: { transcribe: async () => heard.shift() ?? '' },
    speaker: { available: true, say: async (t) => { said.push(t); }, cancel: () => undefined },
    ask: async (q) => { asked.push(q); return 'Two jobs. Dark mode is on build; the webhook retries wait on you.'; },
    steer: async (runId, text) => { steered.push([runId, text]); },
    decide: async (runId, d, _receipt, expectGate) => { decided.push([runId, d]); expects.push(expectGate); return 'sent'; },
    endChat: () => { ended += 1; },
    now: () => clock,
  });
  useGateStore.setState({ gates: {} });
  resetDashStore();
});

afterEach(() => {
  resetVoice();
  resetVoiceDeps();
  cleanup();
  vi.unstubAllGlobals();
});

async function enterFull(): Promise<void> {
  render(<VoiceRoot />);
  await act(async () => { await openVoice(); });
  await act(async () => { await hear('yes', 'typed'); });
  await waitFor(() => expect(screen.getByTestId('voice-full')).toBeTruthy());
}

describe('voice mode', () => {
  it('stops the granted track if setting up the audio graph fails', async () => {
    const stop = vi.fn();
    vi.stubGlobal('navigator', Object.create(navigator, { mediaDevices: { value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop }] }),
    } } }));
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('Audio unavailable'); } });
    const browser = new BrowserMic();
    setVoiceDeps({ mic: () => browser });
    await enterFull();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(browser.live).toBe(false);
    expect(useVoiceStore.getState()).toMatchObject({ micOn: false, micError: expect.stringContaining('Audio unavailable') });
  });

  it('releases a Space press over a text field but leaves normal typing alone', async () => {
    await enterFull();
    await speak('space bar');
    const input = screen.getByTestId('voice-type-input');
    fireEvent.keyDown(screen.getByTestId('voice-trans'), { key: ' ' });
    expect(mic.recording).toBe(true);
    input.focus();
    await act(async () => { fireEvent.keyUp(input, { key: ' ' }); });
    expect(mic.recording).toBe(false);
    expect(useVoiceStore.getState().holding).toBe(false);
    expect(fireEvent.keyDown(input, { key: ' ' })).toBe(true);
    expect(mic.recording).toBe(false);
  });

  it('discards a held press when the window loses focus', async () => {
    await enterFull();
    await speak('space bar');
    const transcribe = vi.fn(async () => '');
    setVoiceDeps({ stt: { transcribe } });
    fireEvent.keyDown(screen.getByTestId('voice-trans'), { key: ' ' });
    expect(mic.recording).toBe(true);
    fireEvent.blur(window);
    expect(mic.recording).toBe(false);
    expect(useVoiceStore.getState().holding).toBe(false);
    fireEvent.keyUp(document.body, { key: ' ' });
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('does not start a recording behind shortcut help', async () => {
    await enterFull();
    await speak('space bar');
    useLayerStore.getState().setShortcutOverlayOpen(true);
    try {
      fireEvent.keyDown(screen.getByTestId('voice-trans'), { key: ' ' });
      fireEvent.keyDown(screen.getByTestId('voice-hold'), { key: 'Enter' });
      expect(mic.recording).toBe(false);
    } finally {
      useLayerStore.getState().setShortcutOverlayOpen(false);
    }
  });

  it.each(['resolve', 'reject'] as const)('stops a mic whose start finishes after voice closes (%s)', async (result) => {
    let release!: () => void;
    const starting = new Promise<void>((resolve, reject) => {
      release = () => result === 'resolve' ? resolve() : reject(new Error('late failure'));
    });
    mic.start = async () => { mic.starts += 1; await starting; mic.live = true; };
    await enterFull();
    act(() => closeVoice());
    const stops = mic.stops;
    await act(async () => { release(); });
    expect(mic.stops).toBe(stops + 1);
    expect(mic.live).toBe(false);
    expect(useVoiceStore.getState()).toMatchObject({ phase: 'off', micOn: false, micError: null });
  });

  it('starts the mic only after Yes, never after No', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    fireEvent.click(within(screen.getByTestId('voice-entry-ask')).getByText('No'));
    expect(mic.starts).toBe(0);
    await act(async () => { await openVoice(); });
    await act(async () => { fireEvent.click(within(screen.getByTestId('voice-entry-ask')).getByText('Yes, go to voice')); });
    expect(mic.starts).toBe(1);
  });

  it('says voice is not listening yet and shows an idle wave before consent', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-mic-state').textContent).toBe('Voice · not listening yet');
    expect(screen.getByTestId('voice-wave').getAttribute('data-who')).toBe('idle');
    expect(screen.getByTestId('voice-tip').textContent).toBe('Tap Yes or No, or type. Esc closes.');
    expect(screen.getByTestId('voice-modal').querySelector('.wk-voice-micdot')?.getAttribute('data-on')).toBe('false');
  });

  it('the modal answers typed questions about voice without starting the mic', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByRole('dialog', { name: 'Voice mode' })).toBeTruthy();
    expect(screen.getByTestId('voice-mic-state').textContent).toBe('Voice · not listening yet');
    expect(screen.getByText('Do you want to enter voice mode?')).toBeTruthy();
    expect(said).toContain('Do you want to enter voice mode?');
    await act(async () => { await hear('What happens to my voice? Is it recorded?', 'typed'); });
    expect(screen.getByTestId('voice-heard').textContent).toMatch(/what happens to my voice/i);
    expect(within(screen.getByTestId('voice-modal-thread')).getByText(/Nothing is recorded or sent anywhere/)).toBeTruthy();
    expect(said.at(-1)).toBe('Do you want to enter voice mode?');
    // No closes it without starting the mic.
    await act(async () => { await hear('no', 'typed'); });
    expect(useVoiceStore.getState().phase).toBe('off');
    expect(screen.queryByTestId('voice-modal')).toBeNull();
    expect(mic.starts).toBe(0);
  });

  it('Esc closes the modal; tapping Yes opens full screen with the listening question', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    fireEvent.keyDown(screen.getByTestId('voice-modal'), { key: 'Escape' });
    expect(useVoiceStore.getState().phase).toBe('off');
    await act(async () => { await openVoice(); });
    fireEvent.click(within(screen.getByTestId('voice-entry-ask')).getByText('Yes, go to voice'));
    await waitFor(() => expect(screen.getByTestId('voice-full')).toBeTruthy());
    expect(screen.getByTestId('voice-ask-mode')).toBeTruthy();
    expect(screen.getByText('How should I listen?')).toBeTruthy();
    expect(screen.getByTestId('voice-mode').textContent).toBe('Mode not chosen');
  });

  it('streaming: a partial line while you speak, then the question goes to the system chat and the reply is captioned and read aloud', async () => {
    await enterFull();
    await speak('streaming');
    expect(useVoiceStore.getState().mode).toBe('stream');
    expect(screen.getByTestId('voice-mode').textContent).toBe('● Streaming');
    // Speak without pausing yet: a partial transcription shows as a muted line.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      heard.push('what is running');
      await act(async () => { for (let t = 0; t < 4; t++) { clock += 50; mic.onFrame?.({ level: 0.3, bars: [0.5] }); } });
      await act(async () => { vi.advanceTimersByTime(1600); await new Promise((r) => setTimeout(r, 0)); });
      const partial = useVoiceStore.getState().lines.at(-1);
      expect(partial).toMatchObject({ who: 'you', partial: true, text: 'what is running' });
      heard.push('What is running right now?');
      await act(async () => { for (let t = 0; t <= 1100; t += 100) { clock += 100; mic.onFrame?.({ level: 0.001, bars: [0] }); } await new Promise((r) => setTimeout(r, 0)); });
    } finally { vi.useRealTimers(); }
    await waitFor(() => expect(asked).toEqual(['What is running right now?']));
    await waitFor(() => expect(screen.getByText(/Dark mode is on build/)).toBeTruthy());
    expect(useVoiceStore.getState().lines.filter((l) => l.partial === true)).toEqual([]);
    expect(said).toContain('Two jobs. Dark mode is on build; the webhook retries wait on you.');
  });

  it('space bar: it hears only while Space is held; a steer is proposed and sent only on Send', async () => {
    await enterFull();
    await speak('space bar');
    expect(useVoiceStore.getState().mode).toBe('space');
    expect(screen.getByTestId('voice-ask-record').textContent).toMatch(/Listening: Space bar/);
    // A pause without Space held hears nothing.
    heard.push('ignored');
    await act(async () => { for (let t = 0; t < 30; t++) { clock += 100; mic.onFrame?.({ level: t < 5 ? 0.3 : 0.001, bars: [0] }); } });
    expect(heard).toEqual(['ignored']);
    heard.length = 0;
    await act(async () => { useDashStore.setState({ system: normalizeSnapshot(SYSTEM) }); });
    await holdAndSay('tell the dark mode job to use CSS variables');
    await waitFor(() => expect(screen.getByTestId('voice-ask-steer')).toBeTruthy());
    expect(screen.getByText('Send to “Dark mode for settings”: “Use CSS variables”?')).toBeTruthy();
    expect(steered).toEqual([]);
    fireEvent.click(within(screen.getByTestId('voice-ask-steer')).getByText('Send'));
    await waitFor(() => expect(steered).toEqual([['r-dark', 'Use CSS variables']]));
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toMatch(/Sent to Dark mode for settings · by voice/));
  });

  it('a gate arriving is read out; a spoken answer stops at Confirm, and only "confirm" sends it, with input voice', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useDashStore.setState({ system: normalizeSnapshot(SYSTEM) }); });
    await act(async () => {
      useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 5, prompt: 'Approve delivery?', lifecycle: 'open', receivedAt: 1, gateKind: 'deliver' } } });
    });
    await waitFor(() => expect(said.some((s) => /Retry failed webhook sends is waiting on you/.test(s))).toBe(true));
    expect(screen.getByTestId('voice-widget-builtin.gates').getAttribute('data-alert')).toBe('true');
    await holdAndSay('approve it and ship it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    expect(screen.getByText('Heard “approve it and ship it”: Approve and deliver?')).toBeTruthy();
    expect(decided).toEqual([]);
    await holdAndSay('hmm maybe');
    expect(decided).toEqual([]);
    await holdAndSay('confirm');
    await waitFor(() => expect(decided).toEqual([['r-hook', { approve: true, input: 'voice' }]]));
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toBe('Approved by you · by voice, confirmed'));
  });

  it('a Confirm card is for its own gate: once the run moved on to another, confirming sends nothing (codex on #937)', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    // another tab answers the review; the run reaches its delivery gate while this card is still on screen
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 9, prompt: 'Approve delivery?', lifecycle: 'open', receivedAt: 2, gateKind: 'deliver' } } }); });
    await holdAndSay('confirm');
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toBe('Not sent · that gate has moved on'));
    expect(decided).toEqual([]);
    expect(said.some((t) => /That gate has moved on; nothing was sent/.test(t))).toBe(true);
  });

  it('a confirmed answer names the gate instance it was heard for', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 7 } } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    await holdAndSay('confirm');
    await waitFor(() => expect(expects).toEqual([{ ord: 2, receivedAt: 7 }]));
  });

  it('"not that" sends nothing; a send-back without a note asks for one', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 5, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    await holdAndSay('send it back');
    await waitFor(() => expect(said.some((s) => /What should change/.test(s))).toBe(true));
    await holdAndSay('reject it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    await holdAndSay('not that');
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toMatch(/Not sent/));
    expect(decided).toEqual([]);
  });

  it('Esc leaves full screen: the mic is released and the voice chat ended', async () => {
    await enterFull();
    fireEvent.keyDown(screen.getByTestId('voice-full'), { key: 'Escape' });
    expect(useVoiceStore.getState().phase).toBe('off');
    expect(mic.stops).toBe(1);
    expect(ended).toBe(1);
    expect(mic.live).toBe(false);
  });

  it.each(['Streaming', 'Space bar'])('restores focus after choosing %s and releases the mic even if focus drops again', async (label) => {
    await enterFull();
    const card = within(screen.getByTestId('voice-ask-mode'));
    fireEvent.click(within(card.getByRole('radiogroup')).getByText(label));
    const confirm = card.getByTestId('ask-confirm');
    confirm.focus();
    fireEvent.click(confirm);
    const transcript = screen.getByTestId('voice-trans');
    expect(document.activeElement).toBe(transcript);
    expect(mic.live).toBe(true);
    transcript.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('voice-full')).toBeNull();
    expect(useVoiceStore.getState()).toMatchObject({ phase: 'off', micOn: false });
    expect(mic.live).toBe(false);
    expect(mic.stops).toBe(1);
    expect(ended).toBe(1);
  });

  it('respects a handled Escape, the widget picker and focus outside Voice', async () => {
    await enterFull();
    const input = screen.getByTestId('voice-type-input');
    input.focus();
    input.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('voice-widget-add'));
    const close = screen.getByTestId('voice-picker-close');
    close.focus();
    close.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('voice-picker')).toBeNull();
    expect(mic.live).toBe(true);
    fireEvent.click(screen.getByTestId('voice-widget-add'));
    fireEvent.keyDown(screen.getByTestId('voice-picker-close'), { key: 'Escape' });
    expect(screen.queryByTestId('voice-picker')).toBeNull();
    const outside = render(<button>Outside</button>).getByText('Outside');
    outside.focus();
    fireEvent.keyDown(outside, { key: 'Escape' });
    expect(mic.live).toBe(true);
    expect(mic.stops).toBe(0);
  });

  it('gives one Escape to the topmost modal only', async () => {
    const older = vi.fn();
    const newer = vi.fn();
    render(<Modal title="Under Voice" onClose={older}>Older</Modal>);
    await enterFull();
    const top = render(<Modal title="Over Voice" onClose={newer}>Newer</Modal>);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(newer).toHaveBeenCalledTimes(1);
    expect(mic.live).toBe(true);
    top.unmount();
    fireEvent.keyDown(screen.getByTestId('voice-trans'), { key: 'Escape' });
    expect(mic.stops).toBe(1);
    expect(older).not.toHaveBeenCalled();
  });

  it('a busy speech engine keeps the recording and asks again; nothing said is silently dropped (codex on #937)', async () => {
    const busy = (): ApiError => new ApiError(429, 'voice busy', { code: 'voice_busy' });
    let calls = 0;
    const waits: number[] = [];
    await enterFull();
    await speak('space bar');
    setVoiceDeps({
      stt: { transcribe: async () => { calls += 1; if (calls <= 2) throw busy(); return heard.shift() ?? ''; } },
      wait: async (ms) => { waits.push(ms); },
    });
    await holdAndSay('What is running right now?');
    await waitFor(() => expect(asked).toEqual(['What is running right now?']));
    expect(calls).toBe(3);
    expect(waits).toEqual([1500, 3000]);
  });

  it('when the engine stays busy, the person is told the words were lost and asked to say them again', async () => {
    await enterFull();
    await speak('space bar');
    setVoiceDeps({ stt: { transcribe: async () => { throw new ApiError(429, 'voice busy', { code: 'voice_busy' }); } }, wait: async () => undefined });
    await holdAndSay('What is running right now?');
    await waitFor(() => expect(said.some((t) => /stayed busy, so I lost what you just said\. Please say it again/.test(t))).toBe(true));
    expect(asked).toEqual([]);
    // the 'holding on' notice does not outlive the attempt (agy r2)
    expect(useVoiceStore.getState().heard).not.toBe('The speech engine is busy. Holding on to what you said…');
  });

  it('an old session\u2019s "leave voice" landing late does not close the new session (codex r4)', async () => {
    await enterFull();
    await speak('space bar');
    let releaseOld!: (t: string) => void;
    setVoiceDeps({ stt: { transcribe: async () => { heard.shift(); return new Promise<string>((r) => { releaseOld = r; }); } } });
    await holdAndSay('leave voice');
    await act(async () => { closeVoice(); });
    setVoiceDeps({ stt: { transcribe: async () => heard.shift() ?? '' } });
    await act(async () => { await openVoice(); });
    await act(async () => { await hear('yes', 'typed'); });
    await waitFor(() => expect(useVoiceStore.getState().phase).toBe('full'));
    await act(async () => { releaseOld('leave voice'); await new Promise((r) => setTimeout(r, 0)); });
    expect(useVoiceStore.getState().phase).toBe('full');
  });

  it('words transcribed after voice closed act on nothing, and the next session keeps its own recording (codex + agy on the fix)', async () => {
    await enterFull();
    await speak('space bar');
    let release!: (t: string) => void;
    const calls: string[] = [];
    setVoiceDeps({ stt: { transcribe: async () => {
      calls.push('t');
      const words = heard.shift() ?? '';
      if (calls.length === 1) return new Promise<string>((r) => { release = r; });
      return words;
    } } });
    await holdAndSay('What is running right now?');
    await waitFor(() => expect(calls.length).toBe(1));
    await act(async () => { closeVoice(); });
    await act(async () => { await openVoice(); });
    // the new session's own "yes" is recorded while the old transcription is still out
    await act(async () => { await hear('yes', 'typed'); });
    await act(async () => { release('What is running right now?'); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(useVoiceStore.getState().phase).toBe('full'));
    expect(asked).toEqual([]);
  });

  it('two recordings finished while the first is being transcribed are both heard, in order', async () => {
    await enterFull();
    await speak('space bar');
    const gates: Array<() => void> = [];
    const order: string[] = [];
    setVoiceDeps({ stt: { transcribe: async () => {
      const words = heard.shift() ?? '';
      order.push(words);
      if (order.length === 1) await new Promise<void>((r) => { gates.push(r); });
      return words;
    } } });
    await holdAndSay('What is running right now?');
    await holdAndSay('What failed today?');
    await waitFor(() => expect(order).toEqual(['What is running right now?']));
    await act(async () => { gates[0]!(); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(order).toEqual(['What is running right now?', 'What failed today?']));
    await waitFor(() => expect(asked).toEqual(['What is running right now?', 'What failed today?']));
  });

  it('a slow chat answer does not hold up the next recording: "leave voice" still leaves', async () => {
    await enterFull();
    await speak('space bar');
    setVoiceDeps({ ask: async (q) => { asked.push(q); return new Promise<string>(() => undefined); } });
    await holdAndSay('What is running right now?');
    await waitFor(() => expect(asked).toEqual(['What is running right now?']));
    await holdAndSay('leave voice');
    await waitFor(() => expect(useVoiceStore.getState().phase).toBe('off'));
  });

  it('a "confirm" held by a busy engine while its card is replaced answers nothing (codex r2 on #937)', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    let calls = 0;
    let retry!: () => void;
    setVoiceDeps({
      stt: { transcribe: async () => { calls += 1; if (calls === 1) throw new ApiError(429, 'voice busy', { code: 'voice_busy' }); return heard.shift() ?? ''; } },
      wait: () => new Promise<void>((r) => { retry = r; }),
    });
    await holdAndSay('confirm');
    await waitFor(() => expect(calls).toBe(1));
    // while it waits: card A is dismissed by typing, the run moves to delivery, and a new card B is opened by typing
    const cardA = useVoiceStore.getState().openAsk;
    expect(cardA).not.toBeNull();
    await act(async () => { await hear('not that', 'typed'); });
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 9, prompt: 'Approve delivery?', lifecycle: 'open', receivedAt: 2, gateKind: 'deliver' } } }); });
    await act(async () => { await hear('approve it', 'typed'); });
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
    expect(useVoiceStore.getState().openAsk).not.toBe(cardA);
    await act(async () => { retry(); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(said.some((t) => /said while another question was on screen/.test(t))).toBe(true));
    expect(decided).toEqual([]);
  });

  it('a card replaced WHILE the words are being spoken: the words answer nothing (codex r3)', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    const full = screen.getByTestId('voice-full');
    heard.push('confirm');
    await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
    // mid-sentence: card A goes, the run reaches delivery, card B opens
    await act(async () => { await hear('not that', 'typed'); });
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 9, prompt: 'Approve delivery?', lifecycle: 'open', receivedAt: 2, gateKind: 'deliver' } } }); });
    await act(async () => { await hear('approve it', 'typed'); });
    await act(async () => { fireEvent.keyUp(full, { key: ' ' }); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(said.some((t) => /answered nothing/.test(t))).toBe(true));
    expect(decided).toEqual([]);
  });

  it('a card dismissed while its "confirm" waits: the words do nothing (agy r3)', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    await holdAndSay('approve it');
    await waitFor(() => expect(screen.getByTestId('voice-ask-gate')).toBeTruthy());
    let release!: (t: string) => void;
    setVoiceDeps({ stt: { transcribe: async () => { heard.shift(); return new Promise<string>((r) => { release = r; }); } } });
    await holdAndSay('confirm');
    await act(async () => { await hear('not that', 'typed'); });
    expect(useVoiceStore.getState().openAsk).toBeNull();
    await act(async () => { release('approve it'); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(said.some((t) => /question was on screen that is gone now/.test(t))).toBe(true));
    expect(decided).toEqual([]);
    // nothing new was proposed from the stale words either
    expect(useVoiceStore.getState().openAsk).toBeNull();
  });

  it('"leave voice" still leaves when a card opened while it was being transcribed (codex r3)', async () => {
    await enterFull();
    await speak('space bar');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 2, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    let release!: (t: string) => void;
    setVoiceDeps({ stt: { transcribe: async () => { heard.shift(); return new Promise<string>((r) => { release = r; }); } } });
    await holdAndSay('leave voice');
    await act(async () => { await hear('approve it', 'typed'); });
    await waitFor(() => expect(useVoiceStore.getState().openAsk).not.toBeNull());
    await act(async () => { release('leave voice'); await new Promise((r) => setTimeout(r, 0)); });
    await waitFor(() => expect(useVoiceStore.getState().phase).toBe('off'));
  });

  it('typing reaches everything: words typed go where spoken words go', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    fireEvent.change(screen.getByTestId('voice-modal-type-input'), { target: { value: 'yes' } });
    await act(async () => { fireEvent.submit(screen.getByTestId('voice-modal-type')); });
    await waitFor(() => expect(screen.getByTestId('voice-full')).toBeTruthy());
    fireEvent.click(within(screen.getByTestId('voice-ask-mode')).getByText('Streaming'));
    fireEvent.click(within(screen.getByTestId('voice-ask-mode')).getByTestId('ask-confirm'));
    fireEvent.change(screen.getByTestId('voice-type-input'), { target: { value: 'how busy is the machine?' } });
    await act(async () => { fireEvent.submit(screen.getByTestId('voice-type')); });
    await waitFor(() => expect(asked).toEqual(['how busy is the machine?']));
    expect(screen.getAllByTestId('voice-line-you').at(-1)?.textContent).toMatch(/^You/);
  });
});

describe('voice setup: what it needs before it can hear', () => {
  describe.each([
    ['model missing', { ...STATUS, ready: false, model: { ...STATUS.model, present: false, bytes: null } }],
    ['engine missing', { ...STATUS, ready: false, engine: { ...STATUS.engine, found: false, install: 'brew install whisper-cpp' } }],
  ] as const)('%s', (_name, notReady) => {
    beforeEach(() => { status = notReady; });

    it('the modal offers tapping or typing while it cannot hear', async () => {
      render(<VoiceRoot />);
      await act(async () => { await openVoice(); });
      expect(screen.getByTestId('voice-mic-state').textContent).toBe('Voice · not listening yet');
      expect(screen.getByTestId('voice-modal').querySelector('.wk-voice-tip')?.textContent).not.toMatch(/\bsay\b/i);
      expect(screen.getByTestId('voice-modal').querySelector('.wk-voice-tip')?.textContent).toMatch(/tap.*type/i);
    });

    it('full screen offers tapping or typing and keeps listening indicators off', async () => {
      render(<VoiceRoot />);
      await act(async () => { await openVoice(); await hear('yes', 'typed'); });
      expect(screen.getByTestId('voice-foot').textContent).not.toMatch(/\bsay\b/i);
      expect(screen.getByTestId('voice-foot').textContent).toMatch(/tap.*type/i);
      expect(screen.getByTestId('voice-mic-state').textContent).toBe('Microphone on, not hearing yet');
      expect(screen.getByTestId('voice-full').querySelector('.wk-voice-micdot')?.getAttribute('data-on')).toBe('false');
      expect(screen.getByTestId('voice-mode').textContent).toBe('Not listening');
      await act(async () => { await hear('streaming', 'typed'); });
      expect(screen.getByTestId('voice-mode').textContent).toBe('Not listening');
      expect(screen.getByTestId('voice-mode').getAttribute('data-on')).toBe('false');
      expect(screen.getByTestId('voice-foot').textContent).not.toMatch(/\bsay\b/i);
      expect(screen.getByTestId('voice-foot').textContent).toMatch(/type/i);
    });
  });

  it('keeps the spoken prompts and listening indicators when ready', async () => {
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-modal').querySelector('.wk-voice-tip')?.textContent).toBe('Tap Yes or No, or type. Esc closes.');
    await act(async () => { await hear('yes', 'typed'); });
    expect(screen.getByTestId('voice-foot').textContent).toMatch(/Say or tap how I should listen/);
    expect(screen.getByTestId('voice-mic-state').textContent).toBe('Microphone on');
    expect(screen.getByTestId('voice-full').querySelector('.wk-voice-micdot')?.getAttribute('data-on')).toBe('true');
    await act(async () => { await hear('streaming', 'typed'); });
    expect(screen.getByTestId('voice-mode').textContent).toBe('● Streaming');
    expect(screen.getByTestId('voice-mode').getAttribute('data-on')).toBe('true');
  });

  it.each([false, true])('explains the model consent after engine setup (engine found: %s)', async (found) => {
    status = { ...STATUS, ready: false, engine: { ...STATUS.engine, found, supported: false, install: 'brew install whisper-cpp' }, model: { ...STATUS.model, present: false, bytes: null } };
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-engine-then-model').textContent).toMatch(/one more step.*speech model.*base\.en.*142 MB/);
    expect(screen.getByTestId('voice-engine-then-model').textContent).toMatch(/ask before downloading/);
    expect(modelPosts).toEqual([]);
  });

  it('does not promise a model download after engine setup when the model is present', async () => {
    status = { ...STATUS, ready: false, engine: { ...STATUS.engine, found: false, install: 'brew install whisper-cpp' } };
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-engine-missing')).toBeTruthy();
    expect(screen.queryByTestId('voice-engine-then-model')).toBeNull();
  });

  it('a missing model is fetched only on Download, with consent; nothing listens until it is here', async () => {
    status = { ...STATUS, ready: false, model: { ...STATUS.model, present: false, bytes: null } };
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-model-consent').textContent).toMatch(/base\.en, about 142 MB, from huggingface\.co\/ggerganov\/whisper\.cpp.*never recorded or sent anywhere/);
    expect(screen.getByTestId('voice-mic-state').textContent).toBe('Voice · not listening yet');
    expect(modelPosts).toEqual([]);
    heard.push('yes');
    await act(async () => { for (let t = 0; t < 20; t++) { clock += 100; mic.onFrame?.({ level: t < 5 ? 0.3 : 0.001, bars: [0] }); } });
    expect(useVoiceStore.getState().phase).toBe('ask');
    expect(heard).toEqual(['yes']);
    await act(async () => { fireEvent.click(screen.getByTestId('voice-model-download')); await new Promise((r) => setTimeout(r, 0)); });
    expect(modelPosts).toEqual([{ consent: true }]);
    closeVoice();
  });

  it('an engine too old (or missing) says how to fix it', async () => {
    status = { ...STATUS, ready: false, engine: { ...STATUS.engine, version: null, supported: false, install: 'whisper.cpp at /x/whisper-cli is too old for voice: it needs 1.8.0 or later. Upgrade it: brew upgrade whisper-cpp.' } };
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expect(screen.getByTestId('voice-engine-missing').textContent).toMatch(/too old for voice.*brew upgrade whisper-cpp/);
    closeVoice();
  });
});

describe('voice dashboard widgets', () => {
  it('shows the six built-ins, removes one from its header, adds it back from the picker, and saves the layout per person', async () => {
    await enterFull();
    await waitFor(() => expect(screen.getByTestId('voice-widget-builtin.load')).toBeTruthy());
    for (const id of ['load', 'health', 'helpers', 'jobs', 'gates', 'spend']) expect(screen.getByTestId(`voice-widget-builtin.${id}`)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('voice-widget-builtin.load').textContent).toMatch(/load 31/));
    fireEvent.click(screen.getByTestId('voice-widget-remove-builtin.spend'));
    await waitFor(() => expect(screen.queryByTestId('voice-widget-builtin.spend')).toBeNull());
    expect(puts.at(-1)).toMatchObject({ layout: ['builtin.load', 'builtin.health', 'builtin.helpers', 'builtin.jobs', 'builtin.gates'], widgets: [] });
    fireEvent.click(screen.getByTestId('voice-widget-add'));
    const picker = screen.getByTestId('voice-picker');
    fireEvent.click(within(picker).getByText('Today'));
    fireEvent.click(within(picker).getByTestId('ask-confirm'));
    await waitFor(() => expect(screen.getByTestId('voice-widget-builtin.spend')).toBeTruthy());
    expect((puts.at(-1) as { layout: string[] }).layout.at(-1)).toBe('builtin.spend');
  });

  it('makes a metric widget from a /system field (a user plugin in the voice-dashboard slot)', async () => {
    await enterFull();
    await waitFor(() => expect(useDashStore.getState().raw.system).not.toBeNull());
    fireEvent.click(screen.getByTestId('voice-widget-add'));
    fireEvent.click(screen.getByTestId('voice-make-widget'));
    fireEvent.change(screen.getByTestId('voice-builder-filter'), { target: { value: 'load1' } });
    fireEvent.change(screen.getByTestId('voice-builder-field'), { target: { value: 'infra[key=load].details.load1' } });
    expect((screen.getByTestId('voice-builder-title') as HTMLInputElement).value).toBe('Load1');
    fireEvent.change(screen.getByTestId('voice-builder-title'), { target: { value: 'Load now' } });
    fireEvent.click(screen.getByTestId('voice-builder-chart'));
    expect(screen.getByTestId('voice-builder-preview').textContent).toBe('Load now: 31');
    fireEvent.click(screen.getByTestId('voice-builder-save'));
    await waitFor(() => expect(screen.getByTestId('voice-widget-user.load-now')).toBeTruthy());
    expect(screen.getByTestId('voice-widget-user.load-now').textContent).toMatch(/31/);
    const saved = puts.at(-1) as { layout: string[]; widgets: Array<Record<string, unknown>> };
    expect(saved.layout.at(-1)).toBe('user.load-now');
    expect(saved.widgets[0]).toMatchObject({ id: 'user.load-now', kind: 'metric', panels: [{ slot: 'voice-dashboard' }], metric: { source: 'system', path: 'infra[key=load].details.load1', display: 'chart' } });
    closeVoice();
  });
});

describe('holdToTalk outside space mode', () => {
  it('does nothing', () => {
    holdToTalk(true);
    expect(useVoiceStore.getState().holding).toBe(false);
  });
});

describe('voice says it is a beta', () => {
  const NOTE = 'Voice is in beta. When you stream, a pause of 2 seconds after “yes” confirms before you finish speaking. Check the job and the decision on the screen, and use the on-screen buttons for decisions.';
  /** One note, in the accessibility tree, read as the dialog's description, and never the focused element. */
  function expectNote(): void {
    const note = within(screen.getByRole('dialog', { name: 'Voice mode' })).getByRole('note');
    expect(note.textContent).toBe(NOTE);
    expect(screen.getByRole('dialog', { name: 'Voice mode', description: NOTE })).toBeTruthy();
    expect(note.hasAttribute('tabindex')).toBe(false);
    expect(note.querySelector('button, a, input, [tabindex]')).toBeNull();
    expect(note.contains(document.activeElement)).toBe(false);
  }

  it('in the window (⌥V), and focus still goes to Yes', async () => {
    render(<VoiceRoot />);
    await act(async () => { fireEvent.keyDown(window, { key: 'v', code: 'KeyV', altKey: true }); });
    expect(screen.getByTestId('voice-modal')).toBeTruthy();
    expectNote();
    expect(document.activeElement?.getAttribute('data-ask-option')).toBe('yes');
    expect(screen.queryByTestId('voice-setup-beta')).toBeNull();
  });

  it.each(['streaming', 'space bar'])('in full screen, before and after choosing %s', async (mode) => {
    await enterFull();
    expectNote();
    expect(screen.getByTestId('voice-full').contains(document.activeElement)).toBe(true);
    await speak(mode);
    expect(useVoiceStore.getState().mode).not.toBeNull();
    expect(screen.getByTestId('voice-full').contains(document.activeElement)).toBe(true);
    expectNote();
  });

  it.each([
    ['engine missing', { ...STATUS, ready: false, engine: { ...STATUS.engine, found: false, install: 'brew install whisper-cpp' } }],
    ['model missing', { ...STATUS, ready: false, model: { ...STATUS.model, present: false, bytes: null } }],
  ])('on the first-use setup too (%s)', async (_name, notReady) => {
    status = notReady;
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    expectNote();
    expect(within(screen.getByTestId('voice-setup')).getByText('Voice is in beta. You can type or tap instead of speaking.')).toBeTruthy();
  });
});
