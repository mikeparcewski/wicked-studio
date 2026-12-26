/**
 * Voice in the chat, with the product's own voice controller (only the microphone, the speech engine and the final
 * send are stand-ins). In every case the job on screen is the job that receives the answer, or nothing is sent.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeSnapshot } from '../src/api/system.js';
import type { SessionView } from '../src/api/types.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { useGateStore, type OpenGate } from '../src/store/gates.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { useVoiceStore } from '../src/store/voice.js';
import { hear, resetVoice, resetVoiceDeps, setVoiceDeps } from '../src/voice/controller.js';
import { resetDashStore, useDashStore } from '../src/voice/dashboardStore.js';
import type { MicSource } from '../src/voice/io.js';
import { makeUnit, makeView } from './factories.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';
import { jobProposal } from './jobFixtures.js';

class FakeMic implements MicSource {
  live = false;
  async start(): Promise<void> { this.live = true; }
  record(): void { /* none */ }
  peek(): Blob | null { return null; }
  take(): Blob | null { return null; }
  stop(): void { this.live = false; }
}

const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x/whisper-cli', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 1, source: 'x', download: null } };
const original = useCapabilities.getState();
/** The run id of every answer that left the browser. */
const sent: string[] = [];
let crew: ChatCrew;
let running: string[];

/** The records of a conversation that started one job. */
const startedJob = (chat: string, run: string): unknown[] => {
  const proposal = jobProposal({ chatId: chat, pid: `${chat}:t1`, lineage: `${chat}:t1` });
  return [
    { kind: 'user', turnId: 't1', at: 1000, text: 'Please do the work', seats: ['codex'] },
    { kind: 'proposal', turnId: 't1', at: 1001, proposal },
    { kind: 'proposal_decided', turnId: 't1', at: 1002, pid: proposal.pid, decision: 'go', result: { runId: run, artifactRef: null, adopted: false, stub: false } },
  ];
};
const job = (id: string, chat: string | null, status: string): SessionView =>
  makeView({ id, status, problem: `Work of ${id}`, ...(chat === null ? {} : { chat_id: chat }) } as never, [makeUnit({ id: `${id}:u1`, session_id: id, ord: 1, status: 'distributed' } as never)]);
const gate = (runId: string, receivedAt = 5): OpenGate => ({ runId, ord: 1, prompt: 'Approve this step?', lifecycle: 'open', receivedAt, gateSeq: 3 });
const system = () => ({
  checkedAt: '2026-10-31T10:00:00Z', budgetMs: 1, tookMs: 1, level: 'green', attention: [], clis: [], infra: [], governance: [],
  runs: running.map((runId) => ({ runId, title: `Work of ${runId}`, status: 'executing', liveness: 'working', reason: '', phase: 'build', unitOrd: 1, seat: 'claude', lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null })),
});

beforeEach(() => {
  sent.length = 0;
  running = [];
  localStorage.clear();
  sessionStorage.clear();
  crew = stubChatCrew({ answer: (path, init) => {
    if ((init?.method ?? 'GET') !== 'GET') return null;
    if (path === '/voice/status') return Response.json(STATUS);
    if (path === '/voice/dashboard') return Response.json({ layout: null, widgets: [], updatedAt: null });
    if (path === '/system') return Response.json(system());
    const events = /^\/runs\/([^/]+)\/events$/.exec(path);
    if (events) return Response.json({ runId: events[1], total: 0, returned: 0, events: [] });
    const one = /^\/runs\/([^/]+)$/.exec(path);
    if (one) return Response.json({ run: job(one[1]!, null, 'executing') });
    return null;
  } });
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ loaded: true, voice: true, runChatId: true, ...READY_CHAT_CAPS });
  useGateStore.setState({ gates: {} });
  resetDashStore();
  setVoiceDeps({
    mic: () => new FakeMic(),
    stt: { transcribe: async () => '' },
    speaker: { available: true, say: async () => undefined, cancel: () => undefined },
    ask: async () => 'An answer.', classify: async () => 'question',
    decide: async (runId) => { sent.push(runId); return 'sent'; },
    steer: async (runId) => { sent.push(runId); },
    stop: (runId) => { sent.push(runId); },
    endChat: () => undefined,
  });
});
afterEach(() => {
  resetVoice();
  resetVoiceDeps();
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useSessionDrafts.setState({ drafts: {} });
  useGateStore.setState({ gates: {} });
  useCapabilities.setState(original, true);
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

function chat(id: string, runs: SessionView[], runsLoaded = true): React.ReactElement {
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id);
  return <><ChatWorkspace key={id} entryKey={id} navigate={vi.fn()} runs={runs} runsLoaded={runsLoaded} runChatId /><VoiceRoot /></>;
}
const loaded = () => screen.findByText('Please do the work');
const micButton = () => screen.queryByTestId('session-composer-voice');

/** Open voice with the chat's microphone when it is offered, else with its shortcut, which works on every page. */
async function speak(): Promise<void> {
  const mic = micButton();
  await act(async () => {
    if (mic !== null) fireEvent.click(mic);
    else fireEvent.keyDown(document.body, { key: '√', code: 'KeyV', altKey: true });
  });
  fireEvent.click(within(await screen.findByTestId('voice-entry-ask')).getByText('Yes, go to voice'));
  await screen.findByTestId('voice-full');
  await act(async () => { await hear('space bar', 'typed'); });
  await act(async () => { useDashStore.setState({ system: normalizeSnapshot(system()), raw: { system: system(), diagnostics: null } }); });
}
/** Neither way in starts voice while the chat cannot say which job is meant; the shortcut says why. */
async function held(): Promise<void> {
  expect(micButton()).toBeNull();
  fireEvent.keyDown(document.body, { key: '√', code: 'KeyV', altKey: true });
  expect(useVoiceStore.getState().phase).toBe('off');
  expect(screen.getByTestId('chatws-voice-held')).toBeVisible();
}
const say = (words: string) => act(async () => { await hear(words, 'typed'); });
const openCard = (): string | null => {
  const { lines, openAsk } = useVoiceStore.getState();
  return lines.find((line) => line.id === openAsk)?.ask?.context.kind ?? null;
};
/** The job on screen: the live tile's. A card about a job must agree with the tile when there is one. */
function shown(): string | null {
  const tile = screen.queryByTestId('voice-job')?.getAttribute('data-run') ?? null;
  const { lines, openAsk } = useVoiceStore.getState();
  const context = lines.find((line) => line.id === openAsk)?.ask?.context as { runId?: string } | undefined;
  const card = context?.runId ?? null;
  if (tile !== null && card !== null) expect(card).toBe(tile);
  if (card !== null) expect(screen.getByTestId('voice-trans').textContent).toContain(`Work of ${card}`);
  return card ?? tile;
}
/** Say it and confirm whatever is offered. What was sent went to the job on screen. */
async function answer(words: string): Promise<string[]> {
  const before = sent.length;
  await say(words);
  const onScreen = shown();
  if (openCard() === 'stopReason') await say('no reason');
  if (openCard() !== null) await say('confirm');
  const went = sent.slice(before);
  for (const id of went) expect(id).toBe(onScreen);
  return went;
}

const WORDS = ['approve it', 'send it back with a note fix the title', 'stop it because the tests are wrong', 'tell it to use the shared list'];
/** A decision the job on screen does not have is never sent to another job; words for the job itself reach it. */
const reaches = (words: string, run: string): string[] => (/^(stop|tell)/.test(words) ? [run] : []);

describe('the job on screen is the job that is answered', () => {
  it('offers the microphone on the chat’s own job and answers that job', async () => {
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-one'];
    useGateStore.setState({ gates: { 'run-one': gate('run-one') } });
    render(chat('one', [job('run-one', 'one', 'awaiting_human')]));
    await loaded();
    expect(await screen.findByTestId('session-composer-voice')).toBeVisible();
    await speak();
    expect(useVoiceStore.getState().pageFocus).toBe('run-one');
    expect(await answer('approve it')).toEqual(['run-one']);
  });

  it('waits while the job list is still loading', async () => {
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-other'];
    useGateStore.setState({ gates: { 'run-other': gate('run-other') } });
    render(chat('one', [], false));
    await loaded();
    expect(micButton()).toBeNull();
    await held();
  });

  it('waits when the conversation could not be read', async () => {
    crew.answer = ((prior) => (path, init, url) => (path === '/chats/one/messages' ? Response.json({ error: 'down' }, { status: 503 }) : prior(path, init, url)))(crew.answer);
    running = ['run-other'];
    render(chat('one', [job('run-other', null, 'executing')]));
    await screen.findByText(/down/);
    await held();
  });

  it.each(WORDS)('after the person switches to another chat (%s)', async (words) => {
    crew.records.one = startedJob('one', 'run-one');
    crew.records.two = startedJob('two', 'run-two');
    running = ['run-one', 'run-two'];
    const runs = [job('run-one', 'one', 'awaiting_human'), job('run-two', 'two', 'awaiting_human')];
    useGateStore.setState({ gates: { 'run-one': gate('run-one'), 'run-two': gate('run-two') } });
    const view = render(chat('one', runs));
    await loaded();
    view.rerender(chat('two', runs));
    // The first chat's job is dropped at once, before the second chat has loaded.
    expect(micButton()).toBeNull();
    await held();
    await loaded();
    await screen.findByTestId('session-composer-voice');
    expect(screen.queryByTestId('chatws-voice-held')).toBeNull();
    await speak();
    expect(useVoiceStore.getState().pageFocus).toBe('run-two');
    expect(await answer(words)).toEqual(reaches(words, 'run-two'));
  });

  it.each(WORDS)('when another job asks for a decision while a pinned job stays in view (%s)', async (words) => {
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-one', 'run-other'];
    render(chat('one', [job('run-one', 'one', 'executing')]));
    await loaded();
    await speak();
    await say('show me this job');
    await say('pin it');
    expect(shown()).toBe('run-one');
    await act(async () => { useGateStore.setState({ gates: { 'run-other': gate('run-other', Date.now() + 1000) } }); });
    expect(screen.getByTestId('voice-job')).toHaveAttribute('data-run', 'run-one');
    expect(await answer(words)).toEqual(reaches(words, 'run-one'));
  });

  it.each(WORDS)('when another job asks and nothing is pinned (%s)', async (words) => {
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-one', 'run-other'];
    render(chat('one', [job('run-one', 'one', 'executing')]));
    await loaded();
    await speak();
    await say('show me this job');
    await act(async () => { useGateStore.setState({ gates: { 'run-other': gate('run-other', Date.now() + 1000) } }); });
    expect(await answer(words)).toEqual(['run-other']);
  });

  it('waits when the chat’s job is not among the 20 recent ones and exactly one other job runs', async () => {
    crew.records.one = startedJob('one', 'run-old');
    running = ['run-other'];
    const recent = Array.from({ length: 20 }, (_, i) => job(`run-recent-${i}`, null, 'completed'));
    const runs = [job('run-other', null, 'awaiting_human'), ...recent, job('run-old', 'one', 'completed')];
    crew.runs = runs;
    useGateStore.setState({ gates: { 'run-other': gate('run-other') } });
    render(chat('one', runs));
    await loaded();
    await waitFor(() => expect(screen.getByTestId('session-composer-input')).toBeVisible());
    expect(micButton()).toBeNull();
    await held();
  });

  it.each(WORDS)('when a job pinned last time comes back into view (%s)', async (words) => {
    localStorage.setItem('studio.voice.pinnedJob', 'run-pinned');
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-one', 'run-pinned'];
    useGateStore.setState({ gates: { 'run-one': gate('run-one') } });
    render(chat('one', [job('run-one', 'one', 'awaiting_human'), job('run-pinned', null, 'executing')]));
    await loaded();
    await speak();
    expect(shown()).toBe('run-pinned');
    expect(await answer(words)).toEqual(reaches(words, 'run-pinned'));
  });

  it('sends nothing without a confirmation on screen', async () => {
    crew.records.one = startedJob('one', 'run-one');
    running = ['run-one'];
    useGateStore.setState({ gates: { 'run-one': gate('run-one') } });
    render(chat('one', [job('run-one', 'one', 'awaiting_human')]));
    await loaded();
    await speak();
    await say('approve it');
    expect(shown()).toBe('run-one');
    expect(sent).toEqual([]);
    await say('not that');
    expect(sent).toEqual([]);
  });
});
