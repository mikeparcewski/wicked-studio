// "Show me this job", then "tell it …" in the page (lane voice-jobs), with a FAKE MIC and a STUB speech-to-text: the
// spoken reference resolves to a job (focused, only running, fuzzy, ambiguous → choose-one), a live preview tile
// opens on the dashboard (phase, rigor, checks, newest line, decision waiting), and "tell it …" maps to one action
// that is confirmed on screen before anything is sent.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import { normalizeSnapshot } from '../src/api/system.js';
import type { MicFrame, MicSource } from '../src/voice/io.js';
import { closeVoice, hear, holdToTalk, openVoice, resetVoice, resetVoiceDeps, setReadAloud, setVoiceDeps } from '../src/voice/controller.js';
import { resetDashStore, useDashStore } from '../src/voice/dashboardStore.js';
import { useVoiceStore } from '../src/store/voice.js';
import { beginGateRead, gateFromInfo, useGateStore } from '../src/store/gates.js';
import { useRuntimeStore } from '../src/store/runtime.js';
import type { UnitInspection } from '../src/api/inspect.js';
import type { Rigor } from '../src/voice/jobs.js';

class FakeMic implements MicSource {
  onFrame: ((f: MicFrame) => void) | null = null;
  recording = false;
  live = false;
  async start(cb: (f: MicFrame) => void): Promise<void> { this.onFrame = cb; this.live = true; }
  record(): void { this.recording = true; }
  peek(): Blob | null { return null; }
  take(): Blob | null { const r = this.recording; this.recording = false; return r ? new Blob(['turn'], { type: 'audio/wav' }) : null; }
  stop(): void { this.recording = false; this.live = false; }
}

let mic: FakeMic;
let heard: string[];
const said: string[] = [];
const sent: Array<[string, ...unknown[]]> = [];
const classified: string[] = [];
let rigor: { power: boolean; rigor: Rigor | null; why: string | null } = { power: false, rigor: null, why: null };
let inspection: Partial<UnitInspection> = {};
let classifyReply = 'steer';

const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x/whisper-cli', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 1, source: 'x', download: null } };
const run = (runId: string, title: string, liveness: string, phase: string, unitOrd: number) => ({ runId, title, status: 'executing', liveness, reason: '', phase, unitOrd, seat: 'claude', lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null });
const SYSTEM = {
  checkedAt: '2026-10-31T10:00:00Z', budgetMs: 1, tookMs: 1, level: 'green', attention: [], clis: [], infra: [], governance: [],
  runs: [run('r-dark', 'Dark mode for settings', 'working', 'build', 2), run('r-hook', 'Retry failed webhook sends', 'working', 'build', 3)],
};
const VIEW = (id: string) => ({ run: { session: { id, status: 'executing', unit_ix: 1, problem: id, power: null }, units: [{ ord: 2, status: 'distributed', phase_ref: 'build', stage: 'build' }, { ord: 3, status: 'distributed', phase_ref: 'build', stage: 'build' }] } });
const EVENTS = { runId: 'r-hook', total: 1, returned: 1, events: [
  { type: 'repoChecksEvaluated', session: 'r-hook', passed: false, criterion: 'x', checks: [
    { name: 'lint', argv: [], source: 'x', exitCode: 0, timedOut: false, spawnError: null, durationMs: 1 },
    { name: 'test', argv: [], source: 'x', exitCode: 1, timedOut: false, spawnError: null, durationMs: 1 },
  ], seq: 1, ts: 1 },
] };

function respond(url: string): Response {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.endsWith('/voice/status')) return json(STATUS);
  if (url.endsWith('/voice/dashboard')) return json({ layout: null, widgets: [], updatedAt: null });
  if (url.endsWith('/system')) return json(SYSTEM);
  const ev = /\/runs\/([^/?]+)\/events/.exec(url);
  if (ev !== null) return json({ ...EVENTS, runId: ev[1], events: ev[1] === 'r-hook' ? EVENTS.events : [] });
  const one = /\/runs\/([^/?]+)$/.exec(url);
  if (one !== null) {
    const id = decodeURIComponent(one[1]!);
    if (id === 'r-gone') return json({ error: 'Not found' }, 404);
    if (id === 'r-mismatch') return json(VIEW('r-dark'));
    const view = VIEW(id);
    if (id === 'r-completed' || id === 'r-cancelled' || id === 'r-failed') {
      view.run.session.status = id.slice(2);
      view.run.session.problem = 'Workshop notes';
      view.run.units = [];
    }
    return json(view);
  }
  return json({ error: 'Not Found' }, 404);
}

/** Space bar: hold, the stub hears `words`, release. */
async function say(words: string): Promise<void> {
  heard.push(words);
  const full = screen.getByTestId('voice-full');
  await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
  await act(async () => { fireEvent.keyUp(full, { key: ' ' }); await new Promise((r) => setTimeout(r, 0)); });
}

beforeEach(() => {
  heard = []; said.length = 0; sent.length = 0; classified.length = 0;
  rigor = { power: false, rigor: null, why: null }; inspection = {}; classifyReply = 'steer';
  mic = new FakeMic();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => respond(url)));
  setVoiceDeps({
    mic: () => mic,
    stt: { transcribe: async () => heard.shift() ?? '' },
    speaker: { available: true, say: async (t) => { said.push(t); }, cancel: () => undefined },
    ask: async () => 'An answer.',
    steer: async (runId, text) => { sent.push(['steer', runId, text]); },
    editDoc: async (runId, section, text) => { sent.push(['doc', runId, section, text]); },
    stop: (runId, title, reason) => { sent.push(['stop', runId, reason]); },
    rigorOf: async () => rigor,
    raiseRigor: async (runId, to, reason) => { sent.push(['rigor', runId, to, reason]); },
    inspect: async (runId) => { sent.push(['inspect', runId]); return { id: 'i1', runId, ord: 3, attempt: 0, state: 'done', verdict: 'looping', doing: 'It keeps rerunning the same failing test.', progress: null, evidence: [], action: 'steer', note: 'Fix the fixture path first', why: null, ...inspection } as UnitInspection; },
    classify: async (words) => { classified.push(words); return classifyReply; },
    recent: async () => [{ runId: 'r-hookdocs', title: 'Document the webhook payloads', running: false }],
    decide: async (runId, d) => { sent.push(['gate', runId, d]); return 'sent'; },
    endChat: () => undefined,
    now: () => 0,
  });
  useGateStore.setState({ gates: {} });
  resetDashStore();
});

afterEach(() => {
  cleanup();
  resetVoice();
  resetVoiceDeps();
  vi.unstubAllGlobals();
});

async function enterFull(focus: string | null = null, keepFocus = false): Promise<void> {
  render(<VoiceRoot />);
  await act(async () => { await openVoice({ focus, keepFocus }); });
  fireEvent.click(within(screen.getByTestId('voice-entry-ask')).getByText('Yes, go to voice'));
  await waitFor(() => expect(screen.getByTestId('voice-full')).toBeTruthy());
  await act(async () => { await hear('space bar', 'typed'); });
  expect(useVoiceStore.getState().mode).toBe('space');
  await act(async () => { useDashStore.setState({ system: normalizeSnapshot(SYSTEM), raw: { system: SYSTEM, diagnostics: null } }); });
}

describe('show me this job', () => {
  it('a name opens the live preview: phase, rigor, checks, newest line, a decision waiting; then pin, other, close', async () => {
    await enterFull();
    await act(async () => { useRuntimeStore.setState((s) => ({ outputs: { ...s.outputs, 'r-hook:u3': 'Reading the retry queue\nAdding a backoff to sendWebhook()' } })); });
    await act(async () => { useGateStore.setState({ gates: {} }); });
    await say('show me the webhook retries job');
    const tile = await screen.findByTestId('voice-job');
    expect(tile.getAttribute('data-run')).toBe('r-hook');
    expect(within(tile).getByTestId('voice-job-title').textContent).toMatch(/Retry failed webhook sends/);
    expect(within(tile).getByTestId('voice-job-phase').textContent).toBe('build');
    await waitFor(() => expect(within(tile).getByTestId('voice-job-rigor').textContent).toBe('phased run'));
    await waitFor(() => expect(within(tile).getByTestId('voice-job-checks').textContent).toBe('1 of 2 passed · test failed'));
    expect(within(tile).getByTestId('voice-job-said').textContent).toMatch(/Adding a backoff to sendWebhook\(\)/);
    expect(within(tile).getByTestId('voice-job-gates').textContent).toBe('nothing on you');
    expect(said.some((s) => /Here’s “Retry failed webhook sends”\. Build phase, working\./.test(s))).toBe(true);
    // A decision arriving shows on the tile.
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    expect(within(screen.getByTestId('voice-job')).getByTestId('voice-job-gates').textContent).toMatch(/a decision/);
    await say('pin it');
    expect(screen.getByTestId('voice-job').getAttribute('data-pinned')).toBe('true');
    expect(localStorage.getItem('studio.voice.pinnedJob')).toBe('r-hook');
    await say('show me the other one');
    await waitFor(() => expect(screen.getByTestId('voice-job').getAttribute('data-run')).toBe('r-dark'));
    await say('close it');
    expect(screen.queryByTestId('voice-job')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('uses the focused live job without loading recent jobs', async () => {
    const recent = vi.fn(async () => []);
    setVoiceDeps({ recent });
    await enterFull('r-dark');
    await say('show me this job');
    const tile = await screen.findByTestId('voice-job');
    expect(tile.getAttribute('data-run')).toBe('r-dark');
    expect(tile.textContent).toContain('“stop it”');
    expect(said.at(-1)).toContain('“stop it”');
    expect(recent).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it.each([['completed', 'Finished'], ['cancelled', 'Stopped'], ['failed', 'Failed']] as const)(
    'reads the exact %s job and offers only a supported way to dismiss the preview',
    async (status, word) => {
      const recent = vi.fn(async () => [{ runId: 'r-hookdocs', title: 'Document the webhook payloads', running: false }]);
      setVoiceDeps({ recent });
      await enterFull(`r-${status}`, true);
      await say('Show me this job.');
      const tile = await screen.findByTestId('voice-job');
      expect(tile.getAttribute('data-run')).toBe(`r-${status}`);
      await waitFor(() => expect(within(tile).getByTestId('voice-job-state').textContent).toBe(word));
      expect(recent).not.toHaveBeenCalled();
      expect(said.at(-1)).toContain('Workshop notes');
      for (const text of [said.at(-1), tile.textContent]) {
        expect(text).toContain('“close it”');
        expect(text).not.toMatch(/stop it|start it|tell it|check on it|raise rigor|Job · live/i);
      }
      await say('close it');
      expect(screen.queryByTestId('voice-job')).toBeNull();
      expect(said.at(-1)).toContain('Workshop notes');
      // A single detail read must not make the complete list appear cached.
      await say('show me the webhook job');
      const pick = await screen.findByTestId('voice-ask-pickJob');
      expect(pick.textContent).toContain('Document the webhook payloads');
      expect(recent).toHaveBeenCalledTimes(1);
      expect(sent).toEqual([]);
    },
  );

  it.each(['r-gone', 'r-mismatch'])('does not substitute the only running job if the focus read fails for %s', async (id) => {
    const recent = vi.fn(async () => []);
    setVoiceDeps({ recent });
    await enterFull(id, true);
    await act(async () => { useDashStore.setState({ system: normalizeSnapshot({ ...SYSTEM, runs: SYSTEM.runs.slice(0, 1) }) }); });
    await say('show me this job');
    await waitFor(() => expect(said.at(-1)).toBe('I couldn’t load this job.'));
    expect(screen.queryByTestId('voice-job')).toBeNull();
    expect(recent).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('keeps the finished focus for a later action instead of steering a live job', async () => {
    await enterFull('r-completed', true);
    await say('show me this job');
    await screen.findByTestId('voice-job');
    await say('stop it');
    await waitFor(() => expect(said.at(-1)).toMatch(/Workshop notes.*nothing to stop/));
    expect(screen.queryByTestId('voice-ask-stop')).toBeNull();
    expect(screen.queryByTestId('voice-ask-stopReason')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('keeps a finished preview outside recent jobs with the default composer focus', async () => {
    await enterFull('r-completed');
    await act(async () => { useDashStore.setState({ system: normalizeSnapshot({ ...SYSTEM, runs: SYSTEM.runs.slice(0, 1) }) }); });
    await say('show me this job');
    expect((await screen.findByTestId('voice-job')).getAttribute('data-run')).toBe('r-completed');
    await say('stop it');
    expect(screen.queryByTestId('voice-ask-stopReason')).toBeNull();
    expect(screen.getByTestId('voice-job').getAttribute('data-run')).toBe('r-completed');
    expect(said.at(-1)).toMatch(/Workshop notes.*nothing to stop/);
    expect(sent).toEqual([]);
  });

  it.each(['r-gone', 'r-mismatch'])('never offers the only running job when the action target is unavailable for %s', async (id) => {
    await enterFull(id);
    await act(async () => { useDashStore.setState({ system: normalizeSnapshot({ ...SYSTEM, runs: SYSTEM.runs.slice(0, 1) }) }); });
    await say('stop it');
    expect(screen.queryByTestId('voice-ask-stopReason')).toBeNull();
    expect(screen.queryByTestId('voice-job')).toBeNull();
    expect(said.at(-1)).toMatch(/name the job/i);
    expect(sent).toEqual([]);
  });

  it.each([
    ['r-hook', 'approve it'], ['r-dark', 'approve it'], ['r-hook', 'stop it'],
    ['r-hook', 'approve the dark mode job'], ['r-hook', 'the other one'],
  ] as const)('reports a decision for %s interrupting “%s” during recent-job lookup', async (runId, words) => {
    let finish!: () => void;
    const recent = vi.fn(() => new Promise<never[]>((resolve) => { finish = () => resolve([]); }));
    setVoiceDeps({ recent });
    await enterFull('r-dark');
    await say('show me this job');
    expect((await screen.findByTestId('voice-job')).getAttribute('data-run')).toBe('r-dark');
    expect(recent).not.toHaveBeenCalled();
    let turn!: Promise<void>;
    await act(async () => { turn = hear(words); });
    expect(recent).toHaveBeenCalledTimes(1);
    await act(async () => {
      useGateStore.setState({ gates: { [runId]: { runId, ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } });
    });
    expect(screen.getByTestId('voice-job').getAttribute('data-run')).toBe(runId);
    await act(async () => { finish(); await turn; });
    expect(said.at(-1)).toContain('Nothing was sent');
    expect(screen.queryByTestId('voice-ask-gate')).toBeNull();
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
  });

  it.each(['replaced', 'reopened', 'first read', 'enriched'] as const)('binds speech across a reconnect read (%s)', async change => {
    const runId = 'r-dark';
    const read = (ord: number, at: number, details: { gateSeq?: number; planRev?: number }) => {
      const gate = gateFromInfo({
        runId, ord, lifecycle: 'open', gateKind: 'plan_approval', receivedAt: new Date(at).toISOString(),
        prompt: ord === 2 ? 'Approve the first plan?' : 'Approve the second plan?', ...details,
      } as never);
      expect(useGateStore.getState().applyGateRead(beginGateRead(runId), gate)).toBe(true);
    };
    // Both decisions predate Voice. Reconnect delivers the second read during the lookup.
    const before = Date.now() - 60_000;
    if (change !== 'first read') read(2, before, change === 'enriched' ? {} : { gateSeq: 5, planRev: 2 });
    let finish!: () => void;
    const recent = vi.fn(() => new Promise<never[]>(resolve => { finish = () => resolve([]); }));
    setVoiceDeps({ recent });
    await enterFull(runId);
    await say('show me this job');
    expect((await screen.findByTestId('voice-job')).getAttribute('data-run')).toBe(runId);
    expect(useVoiceStore.getState().awaitingGate).toBeNull();
    let turn!: Promise<void>;
    await act(async () => { turn = hear('approve it'); });
    expect(recent).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (change === 'replaced') read(3, before + 1000, { gateSeq: 6, planRev: 3 });
      else read(2, before, { gateSeq: change === 'reopened' ? 6 : 5, planRev: 2 });
    });
    expect(useGateStore.getState().gates[runId]).toMatchObject({
      fromRead: true, gateSeq: change === 'replaced' || change === 'reopened' ? 6 : 5, planRev: change === 'replaced' ? 3 : 2,
    });
    expect(useVoiceStore.getState().awaitingGate).toBe(change === 'enriched' ? null : runId);
    await act(async () => { finish(); await turn; });
    expect(sent).toEqual([]);
    if (change === 'enriched') {
      expect(screen.getByTestId('voice-ask-gate')).toBeTruthy();
      await say('confirm');
      await waitFor(() => expect(sent).toEqual([['gate', runId, { approve: true, input: 'voice' }]]));
    } else {
      expect(said.at(-1)).toContain('Nothing was sent');
      expect(screen.queryByTestId('voice-ask-gate')).toBeNull();
      expect(useVoiceStore.getState().openAsk).toBeNull();
    }
  });

  it.each(['plain', 'pinned', 'muted', 'same timestamp', 'two to one'] as const)(
    'guards an answer from a session mic when a different job changes during transcription (%s)', async variant => {
      const before = Date.now() - 60_000;
      const read = (runId: string, replacement = false) => {
        const later = replacement && variant !== 'same timestamp';
        const gate = gateFromInfo({
          runId, ord: later ? 3 : 2, gateSeq: replacement ? 6 : 5, gateKind: 'plan_approval',
          prompt: 'Approve the plan?', lifecycle: 'open', receivedAt: new Date(before + (later ? 1000 : 0)).toISOString(),
        } as never);
        expect(useGateStore.getState().applyGateRead(beginGateRead(runId), gate)).toBe(true);
      };
      read('r-hook');
      if (variant === 'two to one') read('r-third');
      await enterFull('r-dark');
      if (variant === 'pinned') {
        await say('show me this job');
        await say('pin it');
        expect(useVoiceStore.getState().preview?.pinned).toBe(true);
      }
      if (variant === 'muted') await act(async () => { setReadAloud(false); });
      let release!: (words: string) => void;
      setVoiceDeps({ stt: { transcribe: () => new Promise<string>(resolve => { release = resolve; }) } });
      await act(async () => { holdToTalk(true); holdToTalk(false); });
      await act(async () => {
        if (variant === 'two to one') {
          expect(useGateStore.getState().applyGateRead(beginGateRead('r-third'), null)).toBe(true);
        } else read('r-hook', true);
        release('approve');
      });
      await waitFor(() => expect(useVoiceStore.getState().lines.some(l => l.text.includes('Nothing was sent'))).toBe(true));
      const state = useVoiceStore.getState();
      const announced = variant !== 'two to one';
      expect(state.awaitingGate).toBe(announced ? 'r-hook' : null);
      expect(state.preview?.runId).toBe(variant === 'pinned' ? 'r-dark' : announced ? 'r-hook' : undefined);
      expect(state.lines.filter(l => l.text.includes('is waiting on you'))).toHaveLength(announced ? 1 : 0);
      expect(said.filter(t => t.includes('is waiting on you'))).toHaveLength(announced && variant !== 'muted' ? 1 : 0);
      expect(state.openAsk).toBeNull();
      expect(sent).toEqual([]);
      if (variant === 'plain') {
        await act(async () => { await hear('approve', 'typed'); });
        expect(screen.getByTestId('voice-ask-gate')).toBeTruthy();
        expect(sent).toEqual([]);
      }
    },
  );

  it.each(['r-hook', 'r-dark'])('keeps a named stop when the decision on %s changes during lookup', async runId => {
    let finish!: () => void;
    const recent = vi.fn(() => new Promise<never[]>(resolve => { finish = () => resolve([]); }));
    setVoiceDeps({ recent });
    useGateStore.setState({ gates: { [runId]: { runId, ord: 2, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 1 } } });
    await enterFull();
    let turn!: Promise<void>;
    await act(async () => { turn = hear('stop the dark mode job'); });
    expect(recent).toHaveBeenCalledTimes(1);
    await act(async () => {
      useGateStore.setState({ gates: { [runId]: { runId, ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 2 } } });
      finish();
      await turn;
    });
    expect(screen.getByTestId('voice-ask-stopReason')).toBeTruthy();
    expect(useVoiceStore.getState().preview?.runId).toBe('r-dark');
    expect(sent).toEqual([]);
    await say('because it is obsolete');
    const ask = await screen.findByTestId('voice-ask-stop');
    expect(sent).toEqual([]);
    fireEvent.click(within(ask).getByText('Stop it'));
    await waitFor(() => expect(sent).toEqual([['stop', 'r-dark', 'It is obsolete']]));
  });

  it('announces a pinned job’s first decision during lookup and drops the earlier approval', async () => {
    let finish!: () => void;
    const recent = vi.fn(() => new Promise<never[]>(resolve => { finish = () => resolve([]); }));
    setVoiceDeps({ recent });
    await enterFull('r-dark');
    await say('show me this job');
    await say('pin it');
    await act(async () => {
      useGateStore.getState().setGate({ runId: 'r-hook', ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 });
    });
    expect(useVoiceStore.getState().awaitingGate).toBe('r-hook');
    expect(useVoiceStore.getState().preview).toEqual({ runId: 'r-dark', pinned: true });
    let turn!: Promise<void>;
    await act(async () => { turn = hear('approve'); });
    expect(recent).toHaveBeenCalledTimes(1);
    await act(async () => {
      const gate = gateFromInfo({
        runId: 'r-dark', ord: 2, gateSeq: 5, gateKind: 'plan_approval', prompt: 'Approve the plan?', lifecycle: 'open',
        receivedAt: new Date(Date.now() - 60_000).toISOString(),
      } as never);
      expect(useGateStore.getState().applyGateRead(beginGateRead('r-dark'), gate)).toBe(true);
      finish();
      await turn;
    });
    expect(said.filter(line => line.includes('is waiting on you')).map(line => line.split(' is waiting')[0]))
      .toEqual(['Retry failed webhook sends', 'Dark mode for settings']);
    expect(said.at(-1)).toContain('Nothing was sent');
    expect(useVoiceStore.getState().awaitingGate).toBe('r-dark');
    expect(useVoiceStore.getState().preview).toEqual({ runId: 'r-dark', pinned: true });
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
  });

  it.each(['r-hook', 'r-dark'])('keeps a named stop when a decision for %s arrives during transcription', async runId => {
    await enterFull();
    let release!: (words: string) => void;
    setVoiceDeps({ stt: { transcribe: () => new Promise<string>(resolve => { release = resolve; }) } });
    await act(async () => { holdToTalk(true); holdToTalk(false); });
    await act(async () => {
      useGateStore.getState().setGate({ runId, ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 });
      release('stop the dark mode job');
    });
    expect(await screen.findByTestId('voice-ask-stopReason')).toBeTruthy();
    expect(useVoiceStore.getState().preview?.runId).toBe('r-dark');
    expect(sent).toEqual([]);
    await act(async () => { await hear('because it is obsolete', 'typed'); });
    expect(await screen.findByTestId('voice-ask-stop')).toBeTruthy();
    expect(sent).toEqual([]);
    await act(async () => { await hear('confirm', 'typed'); });
    await waitFor(() => expect(sent).toEqual([['stop', 'r-dark', 'It is obsolete']]));
  });

  it.each(['stop it', 'stop the dark mode job'])('drops “%s” during lookup after Voice closes', async words => {
    let finish!: () => void;
    const recent = vi.fn(() => new Promise<never[]>((resolve) => { finish = () => resolve([]); }));
    setVoiceDeps({ recent });
    await enterFull('r-dark');
    let turn!: Promise<void>;
    await act(async () => { turn = hear(words); });
    expect(recent).toHaveBeenCalledTimes(1);
    const before = said.length;
    await act(async () => { closeVoice(); finish(); await turn; });
    expect(said).toHaveLength(before);
    expect(useVoiceStore.getState().preview).toBeNull();
    expect(useVoiceStore.getState().openAsk).toBeNull();
    expect(sent).toEqual([]);
  });

  it('keeps the choice when there is no focused job and several jobs are running', async () => {
    await enterFull();
    await say('show me this job');
    const pick = await screen.findByTestId('voice-ask-pickJob');
    expect(pick.textContent).toContain('Dark mode for settings');
    expect(pick.textContent).toContain('Retry failed webhook sends');
    expect(screen.queryByTestId('voice-job')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('ignores a delayed focused lookup after leaving Voice', async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finish = resolve; });
    const fetch = vi.fn(async (url: string) => url.endsWith('/runs/r-completed') ? pending : respond(url));
    vi.stubGlobal('fetch', fetch);
    await enterFull('r-completed', true);
    let showing!: Promise<void>;
    await act(async () => { showing = hear('show me this job', 'typed'); });
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.endsWith('/runs/r-completed'))).toBe(true));
    await act(async () => {
      closeVoice();
      finish(respond('/runs/r-completed'));
      await showing;
    });
    expect(useVoiceStore.getState().preview).toBeNull();
    expect(said.some((line) => line.includes('Workshop notes'))).toBe(false);
    expect(sent).toEqual([]);
  });

  it('several matches ask which, with a guided choose-one; "the second one" picks', async () => {
    await enterFull();
    await say('show me the webhook job');
    const pick = await screen.findByTestId('voice-ask-pickJob');
    expect(within(pick).getAllByText('Retry failed webhook sends').length).toBeGreaterThan(0);
    expect(within(pick).getAllByText('Document the webhook payloads').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('voice-job')).toBeNull();
    await say('the second one');
    await waitFor(() => expect(screen.getByTestId('voice-job').getAttribute('data-run')).toBe('r-hookdocs'));
  });

  it('a job it cannot find says what is running', async () => {
    await enterFull();
    await say('show me the database migration job');
    await waitFor(() => expect(said.some((s) => /couldn’t find a job called “database migration”.*Running now/.test(s))).toBe(true));
    expect(screen.queryByTestId('voice-job')).toBeNull();
  });
});

describe('tell it …', () => {
  it('a steer is confirmed on screen first; nothing is sent until Confirm', async () => {
    await enterFull();
    await say('show me the webhook retries job');
    await screen.findByTestId('voice-job');
    await say('tell it to keep the old URL working');
    const ask = await screen.findByTestId('voice-ask-steer');
    expect(within(ask).getByText('Send to “Retry failed webhook sends”: “Keep the old URL working”?')).toBeTruthy();
    expect(sent).toEqual([]);
    await say('hmm');
    expect(sent).toEqual([]);
    await say('confirm');
    await waitFor(() => expect(sent).toEqual([['steer', 'r-hook', 'Keep the old URL working']]));
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toBe('Sent to Retry failed webhook sends · by voice'));
  });

  it('"not that" sends nothing', async () => {
    await enterFull('r-dark');
    await say('tell it to use CSS variables');
    await screen.findByTestId('voice-ask-steer');
    await say('not that');
    await waitFor(() => expect(screen.getAllByTestId('voice-ask-record').at(-1)?.textContent).toMatch(/Not sent/));
    expect(sent).toEqual([]);
  });

  it('stop asks for a reason when none was said, then confirms; the stop goes through the ordinary Stop', async () => {
    await enterFull('r-hook');
    await say('stop it');
    await screen.findByTestId('voice-ask-stopReason');
    expect(sent).toEqual([]);
    await say('because it is pointed at the wrong repo');
    const ask = await screen.findByTestId('voice-ask-stop');
    expect(within(ask).getByText('Stop “Retry failed webhook sends” because “It is pointed at the wrong repo”?')).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.click(within(ask).getByText('Stop it'));
    await waitFor(() => expect(sent).toEqual([['stop', 'r-hook', 'It is pointed at the wrong repo']]));
  });

  it('raise rigor: a phased job says it has none; a power job is raised one level after Confirm', async () => {
    await enterFull('r-hook');
    await say('raise the rigor');
    await waitFor(() => expect(said.some((s) => /runs phased, so it has no rigor to raise/.test(s))).toBe(true));
    rigor = { power: true, rigor: 'standard', why: null };
    await say('raise the rigor');
    const ask = await screen.findByTestId('voice-ask-rigor');
    expect(within(ask).getByText('Raise “Retry failed webhook sends”’s rigor from standard to high?')).toBeTruthy();
    await say('confirm');
    await waitFor(() => expect(sent).toEqual([['rigor', 'r-hook', 'high', 'Asked by voice: “raise the rigor”']]));
  });

  it('check on it: confirmed, then the verdict is said and its suggested steer offered, never sent on its own', async () => {
    await enterFull('r-hook');
    await say('check on it');
    await screen.findByTestId('voice-ask-check');
    expect(sent).toEqual([]);
    await say('confirm');
    await waitFor(() => expect(said.some((s) => /looks like it’s looping\. It keeps rerunning the same failing test\./.test(s))).toBe(true));
    const offer = await screen.findByTestId('voice-ask-steer');
    expect(within(offer).getByText('Send to “Retry failed webhook sends”: “Fix the fixture path first”?')).toBeTruthy();
    expect(sent).toEqual([['inspect', 'r-hook']]);
  });

  it('a constraint goes to the working document after Confirm', async () => {
    await enterFull('r-hook');
    await say('add a constraint: keep /v1/hooks working');
    const ask = await screen.findByTestId('voice-ask-doc');
    fireEvent.click(within(ask).getByText('Add the constraint'));
    await waitFor(() => expect(sent).toEqual([['doc', 'r-hook', 'constraints', 'Keep /v1/hooks working']]));
  });

  it('words that match nothing, with a job in view, get one classification, then the same confirm', async () => {
    await enterFull();
    await say('show me the dark mode job');
    await screen.findByTestId('voice-job');
    await say('make the toggle remember its state');
    await screen.findByTestId('voice-ask-steer');
    expect(classified).toEqual(['make the toggle remember its state']);
    expect(sent).toEqual([]);
    // A question is not classified: it goes to the system chat.
    await say('what is it working on?');
    expect(classified).toHaveLength(1);
  });

  it('a decision on the job in view is answered through the gate confirm, with input voice', async () => {
    await enterFull('r-dark');
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    // The job that needs you comes into view.
    await waitFor(() => expect(screen.getByTestId('voice-job').getAttribute('data-run')).toBe('r-hook'));
    await say('approve it');
    await screen.findByTestId('voice-ask-gate');
    expect(sent).toEqual([]);
    await say('confirm');
    await waitFor(() => expect(sent).toEqual([['gate', 'r-hook', { approve: true, input: 'voice' }]]));
  });

  it('keeps voice opened from a workflow job on that job when another decision arrives', async () => {
    await enterFull('r-dark', true);
    await act(async () => { useGateStore.setState({ gates: { 'r-hook': { runId: 'r-hook', ord: 3, prompt: 'Approve the review', lifecycle: 'open', receivedAt: 1 } } }); });
    expect(screen.queryByTestId('voice-job')).toBeNull();
    await say('approve it');
    expect(screen.queryByTestId('voice-ask-gate')).toBeNull();
    expect(sent).toEqual([]);
    await say('show me this job');
    expect((await screen.findByTestId('voice-job')).getAttribute('data-run')).toBe('r-dark');
  });

  it('a finished job cannot be steered', async () => {
    await enterFull();
    await say('tell the webhook payloads job to add an example');
    await waitFor(() => expect(said.some((s) => /has finished, so there’s nothing to steer/.test(s))).toBe(true));
    expect(sent).toEqual([]);
  });
});
