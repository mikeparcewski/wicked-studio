// One job at a time in Voice (studio#1658): the job shown, the job spoken about and the job an answer goes to are the same
// one. With it, the pause that ends a "yes" (studio#1659) and an answer that comes after its decision has closed
// (studio#1660). A fake mic with a fake clock, a stub speech engine that writes down exactly what was said in a turn.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import { normalizeSnapshot } from '../src/api/system.js';
import type { MicFrame, MicSource } from '../src/voice/io.js';
import { api } from '../src/api/client.js';
import { resetDecisionsForTest, setUndoWindowForTest, undoDecision, useUndoQueue } from '../src/board/undoQueue.js';
import { closeVoice, hear, openVoice, pinJob, resetVoice, resetVoiceDeps, setReadAloud, setVoiceDeps, setVoicePageFocus, showJob, voiceDefaultsForTest } from '../src/voice/controller.js';
import { resetDashStore, useDashStore } from '../src/voice/dashboardStore.js';
import { useVoiceStore } from '../src/store/voice.js';
import { useGateStore, type OpenGate } from '../src/store/gates.js';
import { useRunEventStore } from '../src/store/events.js';
import { noteRunsKnown, resetHydrationScopeForTest } from '../src/board/hydrationScope.js';
import { LET_THROUGH, dispatches, makeMemberStep, makeUnit, makeView } from './factories.js';

const cancelRun = vi.spyOn(api, 'cancelRun');
let clock = 0;
/** What is being said into the open turn, and the turns recorded so far. */
let buffer: string[] = [];
let turns: string[] = [];
class FakeMic implements MicSource {
  onFrame: ((f: MicFrame) => void) | null = null;
  recording = false;
  live = false;
  async start(cb: (f: MicFrame) => void): Promise<void> { this.onFrame = cb; }
  record(): void { this.recording = true; }
  peek(): Blob | null { return null; }
  take(): Blob | null {
    const r = this.recording;
    this.recording = false;
    const words = buffer.join(' ');
    buffer = [];
    if (!r) return null;
    turns.push(words);
    return new Blob(['turn'], { type: 'audio/wav' });
  }
  stop(): void { this.recording = false; }
}
let mic: FakeMic;
let read = 0;
const spoken: string[] = [];
const asked: string[] = [];
const sent: Array<[string, ...unknown[]]> = [];
let decideWith: (runId: string) => Promise<string>;
let stopWith: () => Promise<boolean>;

const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 1, source: 'x', download: null } };
const run = (runId: string, title: string) => ({ runId, title, status: 'executing', liveness: 'working', reason: '', phase: 'build', unitOrd: 2, seat: 'claude', lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null });
const A = 'r-dark';
const B = 'r-hook';
const TITLE_B = 'Retry failed webhook sends';
const RUNS = [run(A, 'Dark mode for settings'), run(B, TITLE_B)];
const system = (runs: unknown[] = RUNS) => ({ checkedAt: '2026-10-31T10:00:00Z', budgetMs: 1, tookMs: 1, level: 'green', attention: [], clis: [], infra: [], governance: [], runs });
const gate = (runId: string, over: Partial<OpenGate> = {}): OpenGate => ({ runId, ord: 2, prompt: `Go on with ${runId}?`, lifecycle: 'open', receivedAt: 100, ...over });
const gates = (...g: OpenGate[]): void => { act(() => { useGateStore.setState({ gates: Object.fromEntries(g.map((x) => [x.runId, x])) }); }); };
const st = () => useVoiceStore.getState();
const settle = async (): Promise<void> => { await act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); }); };
const type = async (words: string): Promise<void> => { await act(async () => { await hear(words, 'typed'); }); await settle(); };
/** Every line Voice has written that is about B, its own words only. */
const aboutB = (): string[] => st().lines.filter((l) => l.who === 'it' && `${l.text} ${l.ask?.ask.prompt ?? ''} ${l.ask?.ask.from.label ?? ''}`.includes(TITLE_B)).map((l) => l.text);
const card = () => { const l = st().lines.find((x) => x.id === st().openAsk); return l?.ask?.context as { kind: string; runId?: string } | undefined; };
const showsSnapshot = async (runs: unknown[] = RUNS): Promise<void> => { await act(async () => { useDashStore.setState({ system: normalizeSnapshot(system(runs)), raw: { system: system(runs), diagnostics: null } }); }); };

async function enter(mode: 'space bar' | 'streaming' = 'space bar', focus: string | null = null): Promise<void> {
  await act(async () => { await openVoice({ focus }); });
  await type('yes');
  await type(mode);
  await showsSnapshot();
}

beforeEach(() => {
  clock = 0; buffer = []; turns = []; read = 0; spoken.length = 0; asked.length = 0; sent.length = 0;
  decideWith = async () => 'sent';
  stopWith = async () => true;
  mic = new FakeMic();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/voice/status')) return json(STATUS);
    if (url.endsWith('/voice/dashboard')) return json({ layout: null, widgets: [], updatedAt: null });
    if (url.endsWith('/system')) return json(system());
    return json({ error: 'Not Found' }, 404);
  }));
  setVoiceDeps({
    mic: () => mic,
    stt: { transcribe: async () => turns[read++] ?? '' },
    speaker: { available: true, say: async (t) => { spoken.push(t); }, cancel: () => undefined },
    ask: async (q) => { asked.push(q); return 'An answer.'; },
    steer: async (runId, text) => { sent.push(['steer', runId, text]); },
    stop: (runId, _t, reason) => { sent.push(['stop', runId, reason]); return stopWith(); },
    inspect: async (runId) => { sent.push(['inspect', runId]); return { id: 'i1', runId, ord: 2, attempt: 0, state: 'done', verdict: 'progressing', doing: null, progress: null, evidence: [], action: 'none', note: null, why: null } as never; },
    classify: async () => 'question',
    recent: async () => [],
    decide: async (runId, d) => { sent.push(['gate', runId, d.approve]); return decideWith(runId); },
    endChat: () => undefined,
    now: () => clock,
  });
  useGateStore.setState({ gates: {} });
  resetDashStore();
  setVoicePageFocus(null);
  render(<VoiceRoot />);
});
afterEach(() => { resetVoice(); resetVoiceDeps(); cleanup(); setVoicePageFocus(null); vi.unstubAllGlobals(); });

describe.each([['on', true], ['off', false]] as const)('one job at a time, read-aloud %s (studio#1658)', (_name, readAloud) => {
  beforeEach(async () => { await enter(); act(() => setReadAloud(readAloud)); spoken.length = 0; });

  it('a job that waits for another agent is named without offering an approval nobody can give', async () => {
    gates(gate(B)); await settle();
    expect(aboutB().at(-1)).toContain('You can say approve, or send it back with a note.');
    gates(); await settle();
    gates(gate(B, { gateKind: 'review_required', receivedAt: 200 })); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: This job needs a review before it can go on. Decide what happens next.`);
    await type('confirm');
    expect(sent).toEqual([]);
    expect(st().lines.at(-1)!.text).toMatch(/nothing was sent.*answer it on its page, or stop it\.$/);
  });

  // The jobs as crew lists them (`GET /runs`): its own record of the review, and what it is worth now.
  const listed = (now: 'counts' | 'outdated' | 'unknown', before: ReturnType<typeof makeUnit>[] = []) => act(() => noteRunsKnown([{ ...makeView({ id: B, status: 'awaiting_human' }, [
    ...before,
    { ...makeUnit({ id: `${B}:review`, session_id: B, ord: 1, role: 'evaluator', status: 'done' }), review: { words: 'x', reviewed: now === 'counts', independent: now === 'counts', checked: true, attempt: 1 },
      assurance: { reviews: [{ role: 'evaluator', outcome: 'pass', accepted: true, method: 'other_agent', seat: 'beta' }] } } as never]),
    review: { words: 'x', reviewed: now === 'counts', independent: now === 'counts', checked: now === 'counts' ? true : now === 'outdated' ? false : null } } as never]));
  afterEach(() => resetHydrationScopeForTest());

  it.each([
    ['outdated', 'This work has changed since its review. '], ['unknown', 'It isn’t known if the last review still counts. '], ['counts', ''],
  ] as const)('a delivery whose review is %s: said when it is read out, and again before “confirm”', async (now, first) => {
    listed(now);
    gates(gate(B, { gateKind: 'deliver', prompt: 'Approve delivery before unit 2 runs.' })); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: ${first}Approve the hand-over You can say approve, or send it back with a note.`);
    await type('approve it');
    // The card keeps its words; the page beside it already shows the warning.
    expect(st().lines.find((l) => l.id === st().openAsk)!.ask!.ask).toMatchObject({ prompt: 'Heard “approve it”: Approve and deliver?', from: { label: `Deliver · heard by voice · “${TITLE_B}”` } });
    if (readAloud) expect(spoken.at(-1)).toBe(`“${TITLE_B}”: ${first}Approve and deliver? Say confirm, or not that.`);
    expect(sent).toEqual([]);
    await type('confirm');
    expect(sent).toEqual([['gate', B, true]]);
  });

  it('the reviewer has just run again, and the job list is from before: nothing is said of the old review', async () => {
    listed('outdated');
    act(() => useRunEventStore.setState({ byRun: { [B]: [{ type: 'unitDispatched', session: B, ord: 1, attempt: 2 } as never] } }));
    gates(gate(B, { gateKind: 'deliver', prompt: 'Approve delivery before unit 2 runs.' })); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: Approve the hand-over You can say approve, or send it back with a note.`);
    spoken.length = 0;
    await type('approve it');
    expect(spoken.join(' ')).not.toMatch(/review/);
    act(() => useRunEventStore.setState({ byRun: {} }));
  });

  it.each(['the lead', 'a council'] as const)('%s let another agent\'s step count: the lead\'s check does not silence the warning, a real restart does', async (by) => {
    listed('outdated', [makeMemberStep(B, 0, LET_THROUGH[by])]);
    const deliver = { gateKind: 'deliver', prompt: 'Approve delivery before unit 2 runs.' } as const;
    act(() => useRunEventStore.setState({ byRun: { [B]: dispatches(B, 0, [0, 1]) } }));
    gates(gate(B, deliver)); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: This work has changed since its review. Approve the hand-over You can say approve, or send it back with a note.`);
    gates(); await settle();
    act(() => useRunEventStore.setState({ byRun: { [B]: dispatches(B, 0, [0, 1, 2]) } }));
    gates(gate(B, { ...deliver, receivedAt: 200 })); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: Approve the hand-over You can say approve, or send it back with a note.`);
    act(() => useRunEventStore.setState({ byRun: {} }));
  });

  it('a delivery blocked for a missing review keeps its own words, and offers no approval', async () => {
    listed('outdated');
    gates(gate(B, { gateKind: 'review_required', deliveryHeld: 'review_required', prompt: 'REVIEW_REQUIRED: step 2 needs an independent review by another agent for this version.' })); await settle();
    expect(aboutB().at(-1)).toBe(`${TITLE_B} is waiting on you: This job needs a review by another agent before it can go on. Decide what happens next.`);
  });

  it('nothing is said of a review at another question, or when the delivery is sent back', async () => {
    listed('outdated');
    gates(gate(B)); await settle();
    expect(aboutB().at(-1)).not.toMatch(/review/);
    gates(); await settle();
    gates(gate(B, { gateKind: 'deliver', receivedAt: 300, prompt: 'Approve delivery before unit 2 runs.' })); await settle();
    spoken.length = 0;
    await type('send it back with a note add a test');
    if (readAloud) expect(spoken.at(-1)).toMatch(/Send it back/);
    expect(spoken.join(' ')).not.toMatch(/review/);
  });

  it.each([['approve it', true], ['reject it', false]] as const)('A’s “%s” card is open when B arrives: B is not named, “confirm” goes to A, then B is offered', async (words, approve) => {
    gates(gate(A)); await settle();
    await type(words);
    expect(card()).toMatchObject({ kind: 'gate', runId: A });
    gates(gate(A), gate(B)); await settle();
    expect(aboutB()).toEqual([]);
    expect(spoken.join(' ')).not.toContain(TITLE_B);
    expect(st()).toMatchObject({ awaitingGate: A, preview: { runId: A } });
    await type('confirm');
    expect(sent).toEqual([['gate', A, approve]]);
    // A is settled: now B is shown, said and the one an answer goes to.
    expect(aboutB().at(-1)).toMatch(new RegExp(`^${TITLE_B} is waiting on you: `));
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
    expect(spoken.some((s) => s.startsWith(TITLE_B))).toBe(readAloud);
    await type('confirm');
    expect(sent).toHaveLength(1);
    expect(st().lines.at(-1)!.text).toMatch(new RegExp(`nothing was sent.*${TITLE_B}.*say “approve”`));
    await type('approve it');
    await type('confirm');
    expect(sent.slice(1)).toEqual([['gate', B, true]]);
  });

  it.each(['stop it', 'tell it to use CSS variables'])('the same with A’s “%s” card', async (words) => {
    act(() => showJob(A, { quiet: true }));
    await type(words);
    if (words === 'stop it') await type('no reason');
    expect(card()).toMatchObject({ kind: 'job', runId: A });
    gates(gate(B)); await settle();
    expect(aboutB()).toEqual([]);
    await type('confirm');
    expect(sent.map((x) => x[1])).toEqual([A]);
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
  });

  it('A pinned when B arrives: A’s answer is A’s; afterwards B is only named, the pin stays, and it takes going to B to answer it', async () => {
    act(() => showJob(A, { quiet: true, pinned: true }));
    gates(gate(A)); await settle();
    gates(gate(A), gate(B)); await settle();
    expect(aboutB()).toEqual([]);
    expect(st()).toMatchObject({ awaitingGate: A, preview: { runId: A, pinned: true } });
    await type('confirm');
    expect(sent).toEqual([]);
    await type('approve it');
    await type('confirm');
    expect(sent).toEqual([['gate', A, true]]);
    expect(aboutB().at(-1)).toMatch(/is waiting on you too.*stays pinned.*say “show me”/);
    expect(st()).toMatchObject({ awaitingGate: null, preview: { runId: A, pinned: true } });
    await type('confirm');
    await type('approve it');
    expect(card()?.runId).not.toBe(B);
    expect(sent).toHaveLength(1);
    await type('show me the webhook job');
    expect(st().preview).toEqual({ runId: B, pinned: false });
    await type('approve it');
    await type('confirm');
    expect(sent.slice(1)).toEqual([['gate', B, true]]);
  });

  it('A pinned with nothing to decide: B waits without a word until A is unpinned', async () => {
    act(() => showJob(A, { quiet: true, pinned: true }));
    gates(gate(B)); await settle();
    expect(aboutB()).toEqual([]);
    expect(st()).toMatchObject({ awaitingGate: null, preview: { runId: A } });
    await type('approve it');
    expect(st().lines.at(-1)!.text).toMatch(/Dark mode for settings” has no decision waiting\. Nothing was sent/);
    // A bare “confirm” is about what is on screen: it does not point to the hidden job either.
    await type('confirm');
    expect(st().lines.at(-1)!.text).toBe('There is nothing to confirm here, so nothing was sent.');
    expect(aboutB()).toEqual([]);
    expect(spoken.join(' ')).not.toContain(TITLE_B);
    expect(sent).toEqual([]);
    act(() => pinJob(false)); await settle();
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
  });

  it('a pinned job that ends holds nothing back', async () => {
    act(() => showJob(A, { quiet: true, pinned: true }));
    gates(gate(B)); await settle();
    await showsSnapshot([RUNS[1]]); await settle();
    expect(aboutB().at(-1)).toMatch(/is waiting on you too/);
  });

  it('the other order: B was read out, then the person answers A by name: “confirm” is A’s', async () => {
    gates(gate(A)); await settle();
    gates(gate(A), gate(B)); await settle();
    expect(st().awaitingGate).toBe(B);
    await type('approve the dark mode job');
    expect(card()).toMatchObject({ runId: A });
    expect(st()).toMatchObject({ awaitingGate: null, preview: { runId: A } });
    await type('confirm');
    expect(sent).toEqual([['gate', A, true]]);
    await type('confirm');
    expect(sent).toHaveLength(1);
  });

  it('A is answered elsewhere while its card is open and B waits: the card closes, B is offered, “confirm” sends nothing', async () => {
    gates(gate(A)); await settle();
    await type('approve it');
    gates(gate(A), gate(B)); await settle();
    gates(gate(B)); await settle();
    expect(st().openAsk).toBeNull();
    expect(st().lines.some((l) => l.record === 'Not sent · that gate has moved on')).toBe(true);
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
    await type('confirm');
    expect(sent).toEqual([]);
  });

  it('A pinned and answered elsewhere: B is named, and nothing goes to it unasked', async () => {
    act(() => showJob(A, { quiet: true, pinned: true }));
    gates(gate(A)); await settle();
    gates(gate(A), gate(B)); await settle();
    gates(gate(B)); await settle();
    expect(aboutB()).toHaveLength(1);
    await type('reject it');
    expect(card()).toBeUndefined();
    expect(sent).toEqual([]);
  });

  it('B arrives and is answered elsewhere while A’s card is open: it is never mentioned', async () => {
    gates(gate(A)); await settle();
    await type('approve it');
    gates(gate(A), gate(B)); await settle();
    gates(gate(A)); await settle();
    await type('confirm');
    expect(sent).toEqual([['gate', A, true]]);
    expect(aboutB()).toEqual([]);
  });

  it('going to B closes A’s card: a “confirm” after it answers neither', async () => {
    gates(gate(A)); await settle();
    await type('approve it');
    gates(gate(A), gate(B)); await settle();
    await type('show me the webhook job');
    expect(st()).toMatchObject({ openAsk: null, preview: { runId: B } });
    await type('confirm');
    expect(sent).toEqual([]);
    await type('approve it');
    expect(card()).toMatchObject({ runId: B });
  });

  it('B is offered only once A’s ten seconds to undo are over, also when A was undone', async () => {
    let finish: (o: string) => void = () => undefined;
    decideWith = () => new Promise((r) => { finish = r; });
    gates(gate(A)); await settle();
    await type('approve it');
    gates(gate(A), gate(B)); await settle();
    await type('confirm');
    expect(aboutB()).toEqual([]);
    finish('undone'); await settle();
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
  });

  it.each(['sent', 'undone'])('B arrives while A’s approval can still be undone: not a word until A is %s, then once', async (outcome) => {
    let finish: (o: string) => void = () => undefined;
    decideWith = () => new Promise((r) => { finish = r; });
    gates(gate(A)); await settle();
    await type('approve it');
    await type('confirm');
    expect(sent).toEqual([['gate', A, true]]);
    gates(gate(A), gate(B)); await settle();
    expect(aboutB()).toEqual([]);
    expect(spoken.join(' ')).not.toContain(TITLE_B);
    expect(st()).toMatchObject({ awaitingGate: null, preview: { runId: A } });
    if (outcome === 'sent') gates(gate(B));
    await settle();
    expect(aboutB()).toEqual([]);
    finish(outcome); await settle();
    expect(aboutB()).toHaveLength(1);
    expect(spoken.filter((x) => x.startsWith(TITLE_B))).toHaveLength(readAloud ? 1 : 0);
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
    expect(sent).toHaveLength(1);
  });

  it.each(['approve', 'reject it', 'confirm'])('“%s” said while A can still be undone, with no job in view, does not reach B', async (words) => {
    let finish: (o: string) => void = () => undefined;
    decideWith = () => new Promise((r) => { finish = r; });
    gates(gate(A)); await settle();
    await type('approve it');
    await type('confirm');
    gates(gate(A), gate(B)); await settle();
    gates(gate(B));
    act(() => { useVoiceStore.setState({ preview: null }); });
    await type(words);
    expect(card()).toBeUndefined();
    expect(aboutB()).toEqual([]);
    expect(st().lines.at(-1)!.text).toMatch(/nothing was sent/i);
    finish('sent'); await settle();
    expect(aboutB()).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it.each([['before', true], ['before', false], ['after', true], ['after', false]] as const)('B arrives %s the confirm of a stop of A (stopped: %s): not a word until the ten seconds are over, then once', async (when, stopped) => {
    let finish: (o: boolean) => void = () => undefined;
    stopWith = () => new Promise((r) => { finish = r; });
    act(() => showJob(A, { quiet: true }));
    await type('stop it');
    await type('no reason');
    if (when === 'before') { gates(gate(B)); await settle(); }
    await type('confirm');
    expect(sent).toEqual([['stop', A, null]]);
    if (when === 'after') { gates(gate(B)); await settle(); }
    expect(aboutB()).toEqual([]);
    expect(st()).toMatchObject({ awaitingGate: null, preview: { runId: A } });
    finish(stopped); await settle();
    expect(aboutB()).toHaveLength(1);
    expect(st()).toMatchObject({ awaitingGate: B, preview: { runId: B } });
  });

  it('a bare “confirm” with several or no decisions sends nothing and asks which job', async () => {
    await type('confirm');
    expect(st().lines.at(-1)!.text).toMatch(/nothing was sent\. Which job do you mean\?/);
    act(() => { useVoiceStore.setState({ preview: null }); });
    gates(gate(A, { fromRead: true, receivedAt: 1 }), gate(B, { fromRead: true, receivedAt: 1 })); await settle();
    await type('yes');
    expect(st().lines.at(-1)!.text).toMatch(/Which job do you mean\?/);
    expect(sent).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('Voice stopped and started again: the pinned job is back, nothing from before can be confirmed', async () => {
    act(() => showJob(A, { quiet: true, pinned: true }));
    gates(gate(A)); await settle();
    await type('approve it');
    gates(gate(A), gate(B)); await settle();
    act(() => closeVoice());
    await enter();
    expect(st()).toMatchObject({ preview: { runId: A, pinned: true }, awaitingGate: null, openAsk: null });
    expect(aboutB()).toEqual([]);
    await type('confirm');
    expect(sent).toEqual([]);
    await type('approve it');
    await type('confirm');
    expect(sent).toEqual([['gate', A, true]]);
  });

  it('a reconnect that reads the same decisions again announces none of them twice and keeps the card', async () => {
    gates(gate(A, { gateSeq: 1 })); await settle();
    await type('approve it');
    gates(gate(A, { gateSeq: 1 }), gate(B, { gateSeq: 1 })); await settle();
    const lines = st().lines.length;
    gates(gate(A, { gateSeq: 1, receivedAt: 900 }), gate(B, { gateSeq: 1, receivedAt: 900 })); await settle();
    expect(st().lines).toHaveLength(lines);
    expect(card()).toMatchObject({ runId: A });
    await type('not that');
    expect(aboutB()).toHaveLength(1);
  });
});

describe('what the page is on', () => {
  it('“stop it” is for the page’s job; once the page moved on, never for the one before', async () => {
    setVoicePageFocus(A);
    await enter('space bar', null);
    await type('stop it');
    expect(card()).toMatchObject({ kind: 'stopReason', runId: A });
    await type('cancel');
    // While the job is shown it is “it”; once it is closed, the page's own job is.
    await type('close it');
    setVoicePageFocus(B);
    await type('stop it');
    expect(card()).toMatchObject({ kind: 'stopReason', runId: B });
    await type('cancel');
    await type('close it');
    setVoicePageFocus(null);
    await type('stop it');
    expect(card()?.kind).toBe('pickJob');
    expect(sent).toEqual([]);
  });

  it('“stop it” begun with A in view, finished with B in view, is for neither', async () => {
    await enter();
    act(() => showJob(A, { quiet: true }));
    const full = screen.getByTestId('voice-full');
    await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
    buffer.push('stop it');
    gates(gate(B)); await settle();
    await act(async () => { fireEvent.keyUp(full, { key: ' ' }); }); await settle();
    expect(card()).toBeUndefined();
    expect(st().lines.at(-1)!.text).toMatch(/Another job came up while you were speaking.*Which job/);
    expect(sent).toEqual([]);
  });
});

describe('the ordinary Stop, with its own undo', () => {
  beforeEach(() => { resetDecisionsForTest(); setUndoWindowForTest(150); cancelRun.mockReset().mockResolvedValue({} as never); });
  afterEach(() => { resetDecisionsForTest(); setUndoWindowForTest(null); });
  const later = async (ms: number): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); await settle(); };

  it.each(['runs out', 'is undone', 'is refused'])('B waits for it: the stop %s', async (how) => {
    setVoiceDeps({ stop: voiceDefaultsForTest().stop });
    if (how === 'is refused') cancelRun.mockRejectedValue(new Error('no'));
    await enter();
    act(() => showJob(A, { quiet: true }));
    await type('stop it because the tests are wrong');
    await type('confirm');
    gates(gate(B)); await settle();
    expect(useUndoQueue.getState().pending).toHaveLength(1);
    expect(aboutB()).toEqual([]);
    if (how === 'is undone') { act(() => undoDecision(useUndoQueue.getState().pending[0]!.id)); await settle(); } else await later(200);
    expect(cancelRun).toHaveBeenCalledTimes(how === 'is undone' ? 0 : 1);
    expect(aboutB()).toHaveLength(1);
  });
});

describe('a check on the job is still a command', () => {
  it.each(['how is it doing', 'How is it going?', "how's it going"])('“%s” checks on the job in view, after a confirm', async (words) => {
    await enter();
    act(() => showJob(A, { quiet: true }));
    await type(words);
    expect(card()).toMatchObject({ kind: 'job', runId: A });
    await type('confirm');
    expect(sent).toEqual([['inspect', A]]);
    expect(asked).toEqual([]);
  });

  it('said while a card is open, it takes the card’s place as any other command does', async () => {
    await enter();
    gates(gate(A)); await settle();
    await type('approve it');
    await type('how is it going');
    expect(card()).toMatchObject({ kind: 'job', runId: A, action: { kind: 'check' } });
    expect(sent).toEqual([]);
  });
});

/** Say `parts` into the detector, with `gapMs` of quiet between them, then a long enough quiet to end the turn. */
async function streamed(parts: string[], gapMs: number): Promise<void> {
  const frame = (level: number): void => { mic.onFrame?.({ level, bars: [level] }); };
  for (const [i, words] of parts.entries()) {
    await act(async () => { for (let t = 0; t < 6; t++) { clock += 50; frame(0.3); } });
    buffer.push(words);
    const quiet = i === parts.length - 1 ? 2600 : gapMs;
    if (quiet > 0) {
      clock += 1;
      const from = clock;
      await act(async () => { frame(0.001); for (let t = 50; t < quiet; t += 50) { clock = from + t; frame(0.001); } clock = from + quiet; frame(0.001); });
      // The next word starts after the quiet, not during it.
      clock += 1;
    }
    await settle();
  }
}

describe.each([['on', true], ['off', false]] as const)('a pause after “yes”, read-aloud %s (studio#1659)', (_name, readAloud) => {
  const open = async (mode: 'streaming' | 'space bar'): Promise<void> => {
    await enter(mode);
    act(() => setReadAloud(readAloud));
    gates(gate(A)); await settle();
    await type('approve it');
    expect(card()).toMatchObject({ kind: 'gate', runId: A });
  };

  // The trials of the fault report: at 900 ms and more the "yes" used to be sent on its own.
  it.each([0, 899, 900, 901, 1500])('streaming, %i ms: heard as one sentence, nothing is sent', async (gapMs) => {
    await open('streaming');
    await streamed(['yes', 'but not yet'], gapMs);
    expect(turns).toEqual(['yes but not yet']);
    expect(sent).toEqual([]);
    expect(card()).toMatchObject({ runId: A });
  });

  it('holding Space through 1500 ms: one sentence, nothing is sent', async () => {
    await open('space bar');
    const full = screen.getByTestId('voice-full');
    await act(async () => { fireEvent.keyDown(full, { key: ' ' }); });
    buffer.push('yes'); clock += 1500; buffer.push('but not yet');
    await act(async () => { fireEvent.keyUp(full, { key: ' ' }); }); await settle();
    expect(turns).toEqual(['yes but not yet']);
    expect(sent).toEqual([]);
  });

  it('just below two seconds: nothing is sent', async () => {
    await open('streaming');
    await streamed(['yes', 'but not yet'], 1999);
    expect(turns).toEqual(['yes but not yet']);
    expect(sent).toEqual([]);
  });

  it.each([2000, 2001])('what remains: at %i ms the “yes” is confirmed before the rest is heard', async (gapMs) => {
    await open('streaming');
    await streamed(['yes', 'but not yet'], gapMs);
    expect(turns).toEqual(['yes', 'but not yet']);
    expect(sent).toEqual([['gate', A, true]]);
  });

  it('a “yes” alone still confirms, and with no card a turn still ends after 0.9 seconds', async () => {
    await enter('streaming');
    act(() => setReadAloud(readAloud));
    await streamed(['what is running', 'and since when'], 900);
    expect(turns).toEqual(['what is running', 'and since when']);
    gates(gate(A)); await settle();
    await type('approve it');
    await streamed(['yes'], 0);
    expect(sent).toEqual([['gate', A, true]]);
  });
});

describe('an answer when no decision is left (studio#1660)', () => {
  beforeEach(async () => { await enter(); });

  it.each(['reject it', 'approve', 'approve it', 'send it back with a note the key is in the log'])('“%s” with no card, no job in view and no decision: said so, never sent to the chat', async (words) => {
    await type(words);
    expect(asked).toEqual([]);
    expect(sent).toEqual([]);
    expect(st().lines.at(-1)!.text).toMatch(/^No decision is waiting\. Nothing was sent\./);
  });

  it('also when the decision was there when Voice opened and closed since', async () => {
    gates(gate(A)); await settle();
    act(() => { useVoiceStore.setState({ preview: null }); });
    gates(); await settle();
    await type('reject it');
    expect(asked).toEqual([]);
    expect(st().lines.at(-1)!.text).toMatch(/Nothing was sent/);
  });

  it.each(['How do I approve a plan?', 'what happens when I reject it', 'tell me how to deliver'])('“%s” is a question, with or without a decision waiting', async (words) => {
    await type(words);
    expect(asked).toEqual([words]);
    gates(gate(A)); await settle();
    await type(words);
    expect(asked).toEqual([words, words]);
    expect(card()).toBeUndefined();
    await type('approve it');
    await type(words);
    expect(card()).toMatchObject({ runId: A });
    expect(sent).toEqual([]);
  });
});
