/**
 * VOICE MODE, PHASE 1 (program DES-VOICE §2a; mockup learn-and-panels state g; operator-approved 2026-10-31).
 *
 *  1. The modal: the mic in a composer (or ⌥V) opens a centred modal that asks, aloud and on
 *     screen, "Do you want to enter voice mode?". A question about voice is answered, then asked again. No (typed,
 *     tapped or Esc) closes it; Yes starts the mic and opens full screen.
 *  2. Full screen: the transcript in the middle, the live system dashboard around it, and the second question:
 *     streaming, or space bar (push-to-talk).
 *  3. Speech to text on this machine (crew's whisper.cpp), read-aloud by the browser's speechSynthesis; captions
 *     are always on.
 *  4. Questions go to the system chat. A steer is proposed with Send / Not that. A gate answer by voice ALWAYS stops
 *     at an on-screen Confirm, then the usual 10 s undo, and carries `input: "voice"`.
 *
 * Privacy: the mic starts on Yes and is on only while voice mode is open (the header and the browser both say so); samples live in
 * page memory, go to crew once and are dropped; nothing is written to disk.
 *
 * This module is the behaviour; `store/voice.ts` is the state; components render it. Every edge (mic, speech to
 * text, speaker, chat, gate, steer) is injectable, so the journeys run with a fake audio stream and a stub STT.
 */

import type { Ask, AskAnswer } from '../api/ask.js';
import { api } from '../api/client.js';
import { ApiError, apiStatus } from '../api/errors.js';
import { ensureWorkingDoc, getWorkingDoc, proposeWorkingDoc, type WorkingDocSectionId } from '../api/workingDoc.js';
import { powerApi, powerOf } from '../api/power.js';
import type { UnitInspection } from '../api/inspect.js';
import { jobTitle } from '../board/deskWords.js';
import { stopRun, useSheets } from '../store/sheets.js';
import { useUndoQueue } from '../board/undoQueue.js';
import { actionWords, CLASSIFY_PROMPT, nextRigor, otherJob, parseJobWords, readClass, resolveJob, type JobAction, type JobRef, type Rigor } from './jobs.js';
import type { RosterSeat } from '../api/types.js';
import { downloadVoiceModel, getVoiceStatus, isVoiceUnsupported, voiceErrorCode, type VoiceStatus } from '../api/voice.js';
import { defaultSelection } from '../board/chatOpen.js';
import { offByDefault } from '../store/composerSeats.js';
import { newWorkPool } from '../store/newWorkSeats.js';
import { commitGateDecision, gateLabel, runWasRead, type GateAnswer } from '../board/gateActions.js';
import { looksLikeTurnGate } from '../board/askThread.js';
import { plainGateQuestion, REVIEW_LAPSED_HEADLINE, REVIEW_UNSURE_HEADLINE, RULE_TURNED_OFF } from '../board/deskWords.js';
import { useAskThreadStore } from '../store/askThread.js';
import { useRunEventStore } from '../store/events.js';
import { useGateStore, type OpenGate } from '../store/gates.js';
import { knownRun, runsFromPage, unreadWaitingIds } from '../board/hydrationScope.js';
import { lapsedReview } from '../board/reviewResult.js';
import { getCachedRoster, setCachedRoster } from '../store/rosterCache.js';
import { useNeedsCount } from '../store/needsCount.js';
import { NEEDS_SETTLE_MS } from '../hooks/useNeedsRows.js';
import { useSystemStore } from '../store/systemSnapshot.js';
import type { SystemSnapshot } from '../api/system.js';
import { loadDashboard, readDashboardData, useDashStore } from './dashboardStore.js';
import { INITIAL_VOICE, lineId, useVoiceStore, type ListenMode, type VoiceAskContext, type VoiceLine } from '../store/voice.js';
import { isLeave, parseConfirm, parseEntry, parseGateAnswer, parseMode, startsWithConfirmation } from './intent.js';
import { BrowserMic, BrowserSpeaker, crewStt, type MicFrame, type MicSource, type Speaker, type SttEngine } from './io.js';
import { CONFIRM_END_MS, Vad } from './vad.js';
import { dashboardWidgets, isRunningJob, jobsOnTile, loadWord } from './widgets.js';
import { voiceGround } from './ground.js';
import { needsSource } from '../board/attention.js';
import { STALE_MS } from '../board/nerveCenter.js';
import { PACK_JOIN } from '../board/askPack.js';
import type { ChatMessageContext } from '../api/chatArtifacts-wire.js';
import { useCapabilities } from '../store/capabilities.js';
import { useConnectionStore } from '../store/connection.js';
import { isOver } from '../board/jobState.js';

// ── The edges ─────────────────────────────────────────────────────────────────────────────────

export interface VoiceDeps {
  mic: () => MicSource;
  stt: SttEngine;
  speaker: Speaker;
  /** Ask the system chat one question, with what voice mode shows around it (`ground`, studio#1438); resolves with the
   *  reply's words. */
  ask: (question: string, ground?: string) => Promise<string>;
  /** Send a steer note to a running job (said by voice: `input: "voice"`). */
  steer: (runId: string, text: string) => Promise<void>;
  /** Add to a job's working document (Constraints or Next), as the person, said by voice. */
  editDoc: (runId: string, section: 'constraints' | 'next', text: string) => Promise<void>;
  /** Stop a job through the ordinary Stop (10 s undo), with the reason. */
  /** Resolves when it can no longer be undone: true once it stopped, false when it was undone or refused. */
  stop: (runId: string, title: string, reason: string | null) => Promise<boolean> | void;
  /** The job's rigor now, or `power: false` when it runs phased (no rigor to raise). */
  rigorOf: (runId: string) => Promise<{ power: boolean; rigor: Rigor | null; why: string | null }>;
  raiseRigor: (runId: string, to: Rigor, reason: string) => Promise<void>;
  /** Check on the job's current step (crew's in-flight analyzer); resolves once the check is done. */
  inspect: (runId: string) => Promise<UnitInspection>;
  /** One cheap classification of words that matched nothing (the system chat, asked for one word). */
  classify: (words: string, title: string) => Promise<string>;
  /** Recent jobs (finished ones too), for "show me the … job". */
  recent: () => Promise<JobRef[]>;
  /** Answer a gate (through the undo window), for the gate instance the answer was heard for (`expect`): refused
   *  unsent when the run's gate is another instance by then. */
  decide: (runId: string, decision: GateAnswer, receipt: string, expect: { ord: number; receivedAt: number }) => Promise<string>;
  /** End the voice session's chat (history kept). */
  endChat: () => void;
  now: () => number;
  /** Wait before asking a busy speech engine again (tests make it instant). */
  wait: (ms: number) => Promise<void>;
}

let chatId: string | null = null;
let chatOpening: Promise<string> | null = null;

async function chatSeats(): Promise<string[]> {
  let roster: RosterSeat[] | null = getCachedRoster();
  if (roster === null) {
    const { roster: fetched } = await api.getRoster();
    setCachedRoster(fetched);
    roster = fetched;
  }
  // One helper answers: the first one picked for new work, when some are.
  const able = defaultSelection(roster, false);
  const { seats } = await newWorkPool();
  return [able.find((key) => !offByDefault(key, seats)) ?? able[0]].filter((key) => key !== undefined);
}

async function openVoiceChat(): Promise<string> {
  if (chatId !== null) return chatId;
  chatOpening ??= (async () => {
    const clis = await chatSeats();
    if (clis.length === 0) throw new Error('No helper is signed in and able to chat, so nothing can answer.');
    const id = crypto.randomUUID();
    const opened = await api.openChat({ chatId: id, scopeKind: 'system', clis });
    if (!opened.seats.some((s) => s.ok)) throw new Error('No helper came up to answer.');
    chatId = id;
    return id;
  })().finally(() => { chatOpening = null; });
  return chatOpening;
}

/** The system chat, kept open for the voice session: one question in, the reply's words out. What voice mode shows
 *  (`ground`) rides as `context.page` on a crew that takes a message context, else after the words (Ask's two routes). */
async function askSystemChat(question: string, ground?: string): Promise<string> {
  const id = await openVoiceChat();
  try {
    return await askIn(id, question, ground);
  } catch (e) {
    // Voice's own chat waits for a decision (its last answer was held), or this Crew cannot go on with it: nothing was sent.
    // That chat stays as it is, its question under Needs you; the person asked by voice, so voice goes on in a new one, once.
    const code = e instanceof ApiError && e.status === 409 ? (e.body as { code?: unknown } | null)?.code : undefined;
    if (code !== 'chat_decision_open' && code !== 'engine_update_needed') throw e;
    if (chatId === id) chatId = null;
    return askIn(await openVoiceChat(), question, ground);
  }
}

async function askIn(id: string, question: string, ground?: string): Promise<string> {
  let context: ChatMessageContext | undefined;
  let text = question;
  if (ground !== undefined) {
    if (!useCapabilities.getState().loaded) await useCapabilities.getState().load().catch(() => undefined);
    if (useCapabilities.getState().chatContext) context = { page: ground };
    else text = `${question}${PACK_JOIN}${ground}`;
  }
  const sent = context !== undefined ? await api.sendChatMessage(id, text, undefined, undefined, context) : await api.sendChatMessage(id, text);
  const turnId = sent.turnId;
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => { unsub(); reject(new Error('No answer after 3 minutes.')); }, 180_000);
    const read = (): void => {
      const turns = useAskThreadStore.getState().turns[id] ?? [];
      const reply = [...turns].reverse().find((t) => t.who !== 'you' && (turnId === undefined || t.turnId === turnId));
      if (reply === undefined || reply.pending) return;
      clearTimeout(timer);
      unsub();
      if (reply.ok === false) reject(new Error(reply.text.trim() !== '' ? reply.text : 'The helper could not answer.'));
      else resolve(reply.text);
    };
    const unsub = useAskThreadStore.subscribe(read);
    read();
  });
}

/** The step a job is on now: the system read's, else the run's own cursor. */
async function currentOrd(runId: string): Promise<number | null> {
  const raw = useDashStore.getState().raw.system as { runs?: Array<{ runId?: unknown; unitOrd?: unknown }> } | null;
  const ord = raw?.runs?.find((r) => r.runId === runId)?.unitOrd;
  if (typeof ord === 'number') return ord;
  const { run } = await api.getRun(runId);
  const live = run.units.find((u) => u.status === 'distributed');
  return live?.ord ?? run.units[run.session.unit_ix]?.ord ?? null;
}

/** Ask crew to check on the job's current step and wait (at most ~5 min) for the answer. */
async function inspectNow(runId: string): Promise<UnitInspection> {
  const ord = await currentOrd(runId);
  if (ord === null) throw new Error('It is not working on a step right now, so there is nothing to check.');
  let rec = (await api.inspectUnit(runId, ord)).inspection;
  for (let i = 0; i < 60 && rec.state !== 'done'; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const mine = (await api.getInspections(runId, ord)).inspections.find((x) => x.id === rec.id);
    if (mine !== undefined) rec = mine;
  }
  if (rec.state !== 'done') throw new Error('The check is still running; its answer will show on the job’s page.');
  return rec;
}

/** Queue a Stop, and wait until its undo is over: sent, refused or undone. One already queued for the job is waited for. */
function stopSettled(runId: string, queue: () => number | null): Promise<boolean> {
  const before = new Set(useUndoQueue.getState().results.map((r) => r.id));
  const id = queue() ?? useSheets.getState().stopping[runId];
  if (id === undefined) return Promise.resolve(false);
  return new Promise((resolve) => {
    const look = (): void => {
      const { pending, results } = useUndoQueue.getState();
      if (pending.some((p) => p.id === id)) return;
      const undone = useSheets.getState().unsentStops[id] === true;
      const result = results.find((r) => !before.has(r.id) && r.kind !== 'not-sent' && r.keys.includes(`stop:${runId}`));
      if (!undone && result === undefined) return; // on its way
      offQueue();
      offSheets();
      resolve(!undone && result?.kind === 'sent');
    };
    const offQueue = useUndoQueue.subscribe(look);
    const offSheets = useSheets.subscribe(look);
  });
}

const defaults = (): VoiceDeps => ({
  mic: () => new BrowserMic(),
  stt: crewStt,
  speaker: new BrowserSpeaker(),
  ask: askSystemChat,
  steer: async (runId, text) => {
    try {
      await api.injectMessage(runId, text, 'all', { input: 'voice' });
    } catch (e) {
      // A crew older than api-types 0.161.0 refuses the unknown field (400): the note still goes, unlabelled.
      if (apiStatus(e) !== 400) throw e;
      await api.injectMessage(runId, text, 'all');
    }
  },
  editDoc: async (runId, section, text) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      let view = await getWorkingDoc(runId);
      if (view === null) throw new Error('This version of studio’s service has no context documents.');
      if (view.doc === null) view = await ensureWorkingDoc(runId);
      if (view.doc === null || view.sections === null) throw new Error('The job’s context document could not be made.');
      const now = view.sections[section as WorkingDocSectionId].trim();
      try {
        await proposeWorkingDoc(runId, { base: view.doc.head, author: 'operator', input: 'voice', sections: { [section]: now === '' ? text : `${now}\n${text}` } });
        return;
      } catch (e) {
        // Someone else edited it meanwhile: read it again and add to what is there now, once.
        if (apiStatus(e) !== 409 || attempt === 1) throw e;
      }
    }
  },
  stop: (runId, title, reason) => stopSettled(runId, () => stopRun([runId], `“${title}”`, reason !== null ? { reason, input: 'voice' } : { input: 'voice' })),
  rigorOf: async (runId) => {
    const { run } = await api.getRun(runId);
    const p = powerOf(run.session);
    if (p === null || !p.on) return { power: false, rigor: null, why: p?.refusedReason ?? null };
    return { power: true, rigor: p.rigor, why: null };
  },
  raiseRigor: async (runId, to, reason) => { await powerApi.raise(runId, to, reason); },
  inspect: inspectNow,
  classify: async (words, title) => askSystemChat(CLASSIFY_PROMPT(words, title)),
  recent: async () => {
    const runs = await runsFromPage(); // the page's own list: Voice no longer reads the whole list again per turn
    return runs
      .filter((r) => isOver(r.session))
      .slice(0, 20)
      .map((r) => ({ runId: r.session.id, title: jobTitle(r.session), running: false }));
  },
  decide: async (runId, decision, receipt, expect) => commitGateDecision(runId, decision, { receipt: { kind: 'row', chosenLabel: receipt }, expect }),
  endChat: () => {
    const id = chatId;
    chatId = null;
    if (id !== null) void api.endChat(id).catch(() => api.closeChat(id).catch(() => undefined));
  },
  now: () => Date.now(),
  wait: (ms) => new Promise((r) => { setTimeout(r, ms); }),
});

let deps: VoiceDeps = defaults();

/** Tests: swap any edge (a fake mic, a stub STT, a silent speaker, a recording chat). */
export function setVoiceDeps(d: Partial<VoiceDeps>): void { deps = { ...deps, ...d }; }
/** Test seam: the real defaults, for a test that pins what they read. */
export function voiceDefaultsForTest(): VoiceDeps { return defaults(); }
export function resetVoiceDeps(): void { deps = defaults(); }

// ── Session state outside React ───────────────────────────────────────────────────────────────

let mic: MicSource | null = null;
const vad = new Vad();
let partialTimer: ReturnType<typeof setInterval> | null = null;
let partialBusy = false;
/** The turn being recorded: one the detector began (a mode that listens by pauses), one held (Space or the mic button),
 *  or none. The mic keeps samples only while a turn is open (studio#1400: Space bar hears nothing between holds). */
let turn: 'pause' | 'hold' | null = null;
/** Bumped by every turn that starts or is dropped, so a partial transcribed for an older turn shows nothing. */
let turnSeq = 0;
let gateUnsub: (() => void) | null = null;
let summaryUnsub: (() => void) | null = null;
let generation = 0;

const S = useVoiceStore;
/** The newest system read: voice's own poll, else the Nerve Center's. */
const snapshotNow = (): SystemSnapshot | null => useDashStore.getState().system ?? useSystemStore.getState().snapshot;
const set = (p: Partial<ReturnType<typeof S.getState>>): void => S.setState(p);
const READ_ALOUD_KEY = 'studio.voice.readAloud';

function savedReadAloud(): boolean {
  try { return localStorage.getItem(READ_ALOUD_KEY) !== 'off'; } catch { return true; }
}

export function setReadAloud(on: boolean): void {
  set({ readAloud: on });
  try { localStorage.setItem(READ_ALOUD_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  if (!on) deps.speaker.cancel();
}

// ── Asks (drawn by the guided-ask renderer) ───────────────────────────────────────────────────

/** "Do you want to enter voice mode?" (the modal draws it). */
export const ENTRY_ASK: Ask = {
  id: 'voice-entry', host: 'chat', from: { kind: 'studio', id: 'voice', label: 'Voice' },
  prompt: 'Do you want to enter voice mode?', kind: 'confirm', answeredBy: 'person', record: 'You said: {label}',
  options: [
    { id: 'yes', label: 'Yes, go to voice', token: 'yes', tone: 'primary', recommended: true },
    { id: 'no', label: 'No', token: 'no', tone: 'neutral' },
  ],
};

const MODE_ASK: Ask = {
  id: 'voice-mode', host: 'chat', from: { kind: 'studio', id: 'voice', label: 'Voice' },
  prompt: 'How should I listen?', kind: 'choose', answeredBy: 'person', record: 'Listening: {label}',
  options: [
    { id: 'stream', label: 'Streaming', sub: 'always listening while voice is on', token: 'stream', consequence: 'The mic stays on; I answer when you pause. The red dot shows I’m listening. Best when your hands are busy.' },
    { id: 'space', label: 'Space bar', sub: 'hold Space to talk', token: 'space', recommended: true, consequence: 'I only hear you while you hold Space (or the mic button). Nothing between. Best in a shared room.' },
  ],
};

function pushLine(l: Omit<VoiceLine, 'id'>): number {
  const id = lineId();
  S.setState((s) => ({ lines: [...s.lines, { id, ...l }] }));
  return id;
}

function patchLine(id: number, p: Partial<VoiceLine>): void {
  S.setState((s) => ({ lines: s.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
}

function openAsk(ask: Ask, context: VoiceAskContext, text = ''): number {
  // One question at a time: the one asked last is the one words go to, so an earlier one still open is closed.
  const before = openCard();
  if (before !== null) patchLine(before.id, { record: 'Not sent · another question came up' });
  const id = pushLine({ who: 'it', text, ask: { ask, context } });
  set({ openAsk: id });
  const run = runOf(context);
  if (run !== null) turnTo(run);
  return id;
}

/** Say it (captions are the transcript line; read aloud unless turned off). */
async function say(text: string): Promise<void> {
  if (!S.getState().readAloud || text.trim() === '') return;
  set({ speaking: 'it' });
  try { await deps.speaker.say(text); } finally { if (S.getState().speaking === 'it') set({ speaking: 'idle' }); }
}

async function itSays(text: string): Promise<void> {
  pushLine({ who: 'it', text });
  await say(text);
}

// ── One job at a time (studio#1658) ───────────────────────────────────────────────────────────
//
// The job shown, the job spoken about and the job an answer goes to are the same one. While the person has a question
// open, or has pinned a job, a decision that arrives on another job is kept here and said nothing about: a bare
// "confirm" would otherwise go to the open question while the last words heard named the other job. It is offered once
// that job is settled, unpinned or closed.

/** Decisions (by run) held back and not said yet, oldest first. */
let waiting: string[] = [];
/** The job whose matter was settled last: its pin no longer holds others back. */
let settledRun: string | null = null;
/** Answers on their way and words still being acted on: nothing is offered in the middle of one. */
let settling = 0;
/** Of these, the answers that can still be undone: the Undo on screen is about their job, so no other one is named. */
let undoable = 0;
let offerSoon = false;

/** The job a question is about, or null (the listening mode, which job). */
function runOf(c: VoiceAskContext): string | null {
  return c.kind === 'gate' || c.kind === 'job' || c.kind === 'steer' || c.kind === 'stopReason' ? c.runId : null;
}

/** The unanswered question about a job (or which job) on screen; the listening-mode question is not one. */
function openCard(): VoiceLine | null {
  const s = S.getState();
  const line = s.openAsk === null ? undefined : s.lines.find((l) => l.id === s.openAsk);
  return line?.ask === undefined || line.record !== undefined || line.ask.context.kind === 'mode' ? null : line;
}

/** Pauses that may be the end of a chat's answer, on a run Studio has not read yet: the read drops them or says they are a
 *  job's. Said after a moment if it does not come. */
const unread = new Map<string, ReturnType<typeof setTimeout>>();
const UNREAD_MS = 5_000;

function holdUntilRead(g: OpenGate): void {
  if (unread.has(g.runId) || !useCapabilities.getState().askPath || runWasRead(g.runId) || !looksLikeTurnGate(g.gateKind, g.prompt)) return;
  const began = Date.now();
  const look = (): void => {
    if (useGateStore.getState().gates[g.runId] !== undefined && !runWasRead(g.runId) && Date.now() - began < UNREAD_MS) {
      unread.set(g.runId, setTimeout(look, 100));
      return;
    }
    unread.delete(g.runId);
    offerNext();
  };
  unread.set(g.runId, setTimeout(look, 100));
}

/** Whether a decision on `runId` has to wait: for its run to be read, or for the job the person is with. */
function heldBack(runId: string): boolean {
  if (unread.has(runId)) return true;
  if (openCard() !== null || undoable > 0) return true;
  const p = S.getState().preview;
  if (p === null || !p.pinned || p.runId === runId || p.runId === settledRun) return false;
  // A pinned job that ended holds nothing back.
  const snap = snapshotNow();
  return snap === null || snap.runs.some((r) => r.runId === p.runId);
}

/** The person is with `runId` now: a decision read out for another job no longer takes the next answer. */
function turnTo(runId: string): void {
  waiting = waiting.filter((id) => id !== runId);
  const { awaitingGate } = S.getState();
  if (awaitingGate !== null && awaitingGate !== runId) set({ awaitingGate: null });
}

/** A question about a decision that was answered elsewhere, or asked again, meanwhile: another job's decision no longer
 *  waits behind it. With nothing waiting it stays, and answering it says that it has moved on. */
function closeSettledCard(): void {
  const card = openCard();
  if (card === null || card.ask!.context.kind !== 'gate') return;
  const { runId } = card.ask!.context;
  if (sameOpening(confirmationOpening.get(card.ask!.ask), useGateStore.getState().gates[runId])) return;
  patchLine(card.id, { record: 'Not sent · that gate has moved on' });
  set({ openAsk: null });
  void itSays(`The decision for “${titleOf(runId)}” has moved on; nothing was sent.`);
}

/** At a delivery whose review no longer counts, what its card says first; `''` everywhere else. Off the page's job list. */
function reviewFirst(g: OpenGate): string {
  const view = g.gateKind === 'deliver' && g.deliveryHeld === undefined && !RULE_TURNED_OFF.test(g.prompt.trim()) ? knownRun(g.runId) : undefined;
  const lapsed = view === undefined ? null : lapsedReview(view, useRunEventStore.getState().byRun[g.runId]);
  return lapsed === null ? '' : `${lapsed.review.checked === false ? REVIEW_LAPSED_HEADLINE : REVIEW_UNSURE_HEADLINE} `;
}

/** Read a decision out: from here it is the one in view, and the one an answer goes to. */
function announce(g: OpenGate): void {
  turnTo(g.runId);
  const title = snapshotNow()?.runs.find((r) => r.runId === g.runId)?.title ?? 'A job';
  const shown = S.getState().preview;
  if (shown !== null && shown.pinned && shown.runId !== g.runId) {
    // The pinned job stays in view, so this one is only named: answering it starts with going to it.
    void itSays(`${title} is waiting on you too. “${titleOf(shown.runId)}” stays pinned. To answer the other one, say “show me” and its name first.`);
    return;
  }
  set({ awaitingGate: g.runId });
  // The job that needs you comes into view.
  if (shown === null || shown.runId !== g.runId) showJob(g.runId, { quiet: true });
  void itSays(`${title} is waiting on you: ${reviewFirst(g)}${plainGateQuestion(g.prompt, g.gateKind)}${g.gateKind === 'review_required' || RULE_TURNED_OFF.test(g.prompt.trim()) ? '' : ' You can say approve, or send it back with a note.'}`);
}

/** Offer the next waiting decision, when nothing holds it back. After the turn at hand: one question can lead to another. */
function offerNext(): void {
  if (offerSoon) return;
  offerSoon = true;
  const gen = generation;
  setTimeout(() => {
    offerSoon = false;
    const s = S.getState();
    if (gen !== generation || s.phase !== 'full' || settling > 0 || s.awaitingGate !== null) return;
    const { gates } = useGateStore.getState();
    waiting = waiting.filter((id) => gates[id] !== undefined);
    if (waiting.length === 0) return;
    closeSettledCard();
    const next = waiting.find((id) => !heldBack(id));
    if (next !== undefined) announce(gates[next]!);
  }, 0);
}

/** Hold offers back until `p` is done. */
function until(p: Promise<unknown>): void {
  const gen = generation;
  settling += 1;
  const done = (): void => {
    if (gen !== generation) return;
    settling -= 1;
    offerNext();
  };
  p.then(done, done);
}

/** An answer about `runId` was confirmed and can be undone: every other job waits until it is sent (`p` is true), undone
 *  or refused. */
function untilUndoOver(runId: string, p: Promise<boolean>): void {
  const gen = generation;
  undoable += 1;
  until(p.then((settled) => settled, () => false).then((settled) => {
    if (gen !== generation) return;
    undoable -= 1;
    if (settled) settledRun = runId;
  }));
}

function resetTurns(): void {
  waiting = [];
  for (const timer of unread.values()) clearTimeout(timer);
  unread.clear();
  settledRun = null;
  settling = 0;
  undoable = 0;
}

// ── Listening ─────────────────────────────────────────────────────────────────────────────────

/** Streaming listens by pauses: the modal, the mode question, and streaming mode. Space bar listens while held. */
function listensByPause(): boolean {
  const s = S.getState();
  if (s.phase === 'ask') return true;
  return s.phase === 'full' && s.mode !== 'space';
}

/** A spoken "yes" would send something now: the pause that ends a turn is longer, so one in mid-sentence is not taken for
 *  the end (studio#1659). A pause of that length or longer still ends it, and a "yes" before it still counts. */
function confirmsNext(): boolean {
  const kind = openCard()?.ask?.context.kind;
  return kind === 'gate' || kind === 'job' || kind === 'steer';
}

function onFrame({ level, bars, chunk }: MicFrame): void {
  const s = S.getState();
  // Never hear ourselves: the detector rests while the reply is read aloud.
  const listening = s.speaking !== 'it' && s.status?.ready === true && (listensByPause() || s.holding);
  // A turn the detector began ends here, unsent, once nothing listens by pauses (Space bar chosen mid-sentence, or a
  // reply read aloud): its samples are dropped, not left to grow into the next turn.
  if (!listening) { set({ bars }); dropPauseTurn(); return; }
  set({ bars, speaking: level > 0.02 ? 'you' : s.speaking === 'you' ? 'idle' : s.speaking });
  if (!listensByPause()) { dropPauseTurn(); return; }
  const streaming = s.phase === 'full' && s.mode === 'stream' && s.micOn;
  const ev = vad.feed(level, deps.now(), confirmsNext() ? CONFIRM_END_MS : undefined, streaming ? chunk : undefined);
  if (ev === 'start') {
    turn = 'pause'; turnSeq += 1; recordingAsk = S.getState().openAsk; recordingGates = gateTurn();
    mic?.record(vad.takeOnset());
    startPartials();
  }
  // The turn is over: a partial still on its way for it shows nothing (the final words replace it).
  if (ev === 'end' && turn === 'pause') { turn = null; turnSeq += 1; stopPartials(); void finishTurn('pause'); }
}

/** End a turn the detector began without sending it: the partials stop, the kept samples and the partial line go. */
function dropPauseTurn(): void {
  vad.reset();
  if (turn !== 'pause') return;
  turn = null;
  turnSeq += 1;
  stopPartials();
  mic?.take();
  recordingAsk = null;
  recordingGates = undefined;
  dropPartial();
}

function startPartials(): void {
  stopPartials();
  if (S.getState().phase !== 'full') return;
  partialTimer = setInterval(() => { void partial(); }, 1500);
}

function stopPartials(): void {
  if (partialTimer !== null) clearInterval(partialTimer);
  partialTimer = null;
}

/** A streaming partial: the turn so far, shown as a muted line with a caret. A busy engine just skips a beat, and a
 *  finished recording waiting its turn goes first (the engine takes one at a time, and one waiting). */
async function partial(): Promise<void> {
  // Only a turn the detector began shows partials; a held turn is written down once, on release.
  if (turn !== 'pause' || partialBusy || mic === null || finals.length > 0) return;
  const wav = mic.peek();
  if (wav === null) return;
  partialBusy = true;
  const gen = generation;
  const seq = turnSeq;
  try {
    const text = (await deps.stt.transcribe(wav)).trim();
    if (gen !== generation || seq !== turnSeq || text === '') return;
    const s = S.getState();
    const last = s.lines.at(-1);
    if (last?.who === 'you' && last.partial === true) patchLine(last.id, { text });
    else pushLine({ who: 'you', text, partial: true, spoken: true });
  } catch { /* a skipped partial says nothing; the final transcription reports */ } finally { partialBusy = false; }
}

/** Finished recordings not yet turned into text, oldest first: kept until transcribed or reported lost. The queue is
 *  the current voice session's: opening or closing voice empties it. */
const finals: Array<{ wav: Blob; ask: number | null; start: GateTurn | undefined; kind: 'pause' | 'hold'; dropped?: true }> = [];
/** The question on screen when the current recording STARTED: words are for the card they were begun under. */
let recordingAsk: number | null = null;
// Keep the opening the person could answer when they began, across transcription and job lookup.
// The store replaces its gate table on writes. Take the reference, including for named jobs.
function gateTurn() {
  const { gates } = useGateStore.getState();
  const { preview, awaitingGate } = S.getState();
  const ids = Object.keys(gates);
  const id = preview?.runId ?? awaitingGate ?? (ids.length === 1 ? ids[0] : undefined);
  return { gates, shown: id === undefined ? undefined : gates[id], focus: focused() };
}
type GateTurn = ReturnType<typeof gateTurn>;
const pickOpenings = new WeakMap<Ask, GateTurn['gates']>();
const confirmationOpening = new WeakMap<Ask, OpenGate>();
// A read may fill in a missing sequence or revision for the same live opening. When both carry a sequence it names the
// opening, and the time may differ: a restarted crew reports another one for the same decision.
function sameOpening(seen: OpenGate | undefined, gate: OpenGate | undefined): boolean {
  return seen !== undefined && gate !== undefined && seen.runId === gate.runId
    && seen.ord === gate.ord && seen.prompt === gate.prompt
    && (seen.receivedAt === gate.receivedAt || (seen.gateSeq !== undefined && seen.gateSeq > 0 && seen.gateSeq === gate.gateSeq))
    && seen.gateKind === gate.gateKind && seen.choices === undefined && gate.choices === undefined
    && (seen.gateSeq === undefined || seen.gateSeq === gate.gateSeq)
    && (seen.planRev === undefined || seen.planRev === gate.planRev);
}
let recordingGates: GateTurn | undefined;
const BUSY_NOTE = 'The speech engine is busy. Holding on to what you said…';
/** The session whose queue is being drained, or null. */
let drainingGen: number | null = null;
/** How often, and how long apart, a busy speech engine is asked again for one recording. */
const BUSY_TRIES = 4;
const BUSY_WAIT_MS = 1500;

/** The turn ended (a pause, or Space released): queue its recording, then transcribe each in turn and act on it. */
async function finishTurn(kind: 'pause' | 'hold'): Promise<void> {
  const wav = mic?.take() ?? null;
  if (wav === null) return;
  // The question words were said under: the one on screen when the recording started, and still on screen when it
  // ended. A card that came or went mid-sentence leaves the words for no card (-1 never matches one).
  const endAsk = S.getState().openAsk;
  finals.push({ wav, ask: recordingAsk === endAsk ? endAsk : -1, start: recordingGates, kind });
  recordingGates = undefined;
  set({ transcribing: true });
  await drainFinals();
}

/**
 * Turn the queued recordings into text, one at a time, in order. crew's speech engine takes one transcription and one
 * waiting (429 voice_busy past that): a busy answer keeps the recording and asks again a little later; when the engine
 * stays busy the person is told the words were lost and asked to say them again, never silently dropped (codex on
 * #937). The words each recording held are acted on without waiting for that action (a chat answer, a read-aloud), so
 * the next recording, "stop listening" included, is never held up behind it. A drain belongs to one session: once
 * voice closes or opens again it touches nothing more.
 */
async function drainFinals(): Promise<void> {
  const gen = generation;
  if (drainingGen === gen) return;
  drainingGen = gen;
  try {
    while (finals.length > 0) {
      const item = finals[0]!;
      const wav = item.wav;
      let text: string | null = null;
      let failure: string | null = null;
      for (let tries = 1; ; tries++) {
        // Dropped (a listening mode was chosen after it was recorded): never sent, or not sent again.
        if (item.dropped === true) break;
        try {
          text = (await deps.stt.transcribe(wav)).trim();
        } catch (e) {
          if (gen !== generation) return;
          if (voiceErrorCode(e) === 'voice_busy') {
            if (tries < BUSY_TRIES) {
              if (tries === 1) set({ heard: BUSY_NOTE });
              await deps.wait(BUSY_WAIT_MS * tries);
              if (gen !== generation) return;
              continue;
            }
            failure = 'The speech engine stayed busy, so I lost what you just said. Please say it again.';
          } else {
            failure = `I couldn’t turn that into text: ${e instanceof Error ? e.message : String(e)}`;
          }
        }
        break;
      }
      // Voice closed (or opened again) while this was being transcribed: its words act on nothing now.
      if (gen !== generation) return;
      if (finals[0] === item) finals.shift();
      set({ transcribing: finals.length > 0 });
      if (S.getState().heard === BUSY_NOTE) set({ heard: null });
      if (item.dropped === true) { dropPartial(); continue; }
      if (failure !== null) {
        dropPartial();
        void sayError(failure);
        continue;
      }
      // Words act only under the question they were said under: one answered, replaced, opened or closed while they
      // were spoken or waited answers nothing (codex + agy r2/r3 on #937), never whatever card is up now. Leaving
      // voice always works.
      const askNow = S.getState().openAsk;
      if (askNow !== item.ask && (text ?? '') !== '' && !isLeave(text ?? '')) {
        dropPartial();
        void itSays(askNow === null
          ? 'That was said while a question was on screen that is gone now, so it did nothing. Say it again.'
          : 'That was said while another question was on screen, so it answered nothing. Say it again.');
        continue;
      }
      void hearTurn(text ?? '', 'spoken', item.start).catch(() => undefined);
    }
  } finally {
    if (drainingGen === gen) drainingGen = null;
  }
}

function dropPartial(): void {
  S.setState((s) => ({ lines: s.lines.filter((l) => !(l.who === 'you' && l.partial === true)) }));
}

async function sayError(text: string): Promise<void> {
  set({ error: text });
  if (S.getState().phase === 'ask') { set({ heard: text }); await say(text); return; }
  await itSays(text);
}

// ── Hearing: what the words do ────────────────────────────────────────────────────────────────

/** Words heard (spoken, or typed in the "type instead" box): the one entry for both. */
export async function hear(raw: string, how: 'spoken' | 'typed' = 'spoken'): Promise<void> {
  return hearTurn(raw, how, gateTurn());
}

function hearTurn(raw: string, how: 'spoken' | 'typed', start: GateTurn | undefined): Promise<void> {
  const p = actOn(raw, how, start);
  until(p);
  return p;
}

async function actOn(raw: string, how: 'spoken' | 'typed', start: GateTurn | undefined): Promise<void> {
  const text = raw.trim();
  const s = S.getState();
  if (s.phase === 'off') return;
  if (s.phase === 'ask') { await hearInModal(text); return; }
  // The full screen: settle the partial line into the final words.
  const last = s.lines.at(-1);
  if (text === '') { dropPartial(); return; }
  if (last?.who === 'you' && last.partial === true) patchLine(last.id, { text, partial: false });
  else pushLine({ who: 'you', text, spoken: how === 'spoken' });

  if (isLeave(text)) { closeVoice(); return; }

  const open = s.openAsk !== null ? s.lines.find((l) => l.id === s.openAsk) : undefined;
  let replacesCard = false;
  if (open?.ask !== undefined && open.record === undefined) {
    const ctx = open.ask.context;
    if (ctx.kind === 'mode') {
      const m = parseMode(text);
      if (m !== null) { answerAsk(open.id, { askId: open.ask.ask.id, option: m }); return; }
      await itSays('Say “streaming” or “space bar”, or tap one.');
      return;
    }
    if (ctx.kind === 'gate' || ctx.kind === 'steer' || ctx.kind === 'job') {
      const c = parseConfirm(text);
      if (c !== null) { answerAsk(open.id, { askId: open.ask.ask.id, option: c === 'confirm' ? 'yes' : 'no' }); return; }
      // A reply that opens like a confirmation and says more (“send it back …”, “okay, reject the other job”) neither
      // confirms nor starts something else: its job can no longer be told for certain, so the card stays. Any other
      // instruction replaces the card.
      if (startsWithConfirmation(text) || isQuestion(text) || parseJobWords(text) === null) {
        await itSays(`Say “confirm” or “not that”, or tap one. Nothing is sent until you confirm.${ctx.kind === 'gate' ? ' To send it back, say “not that” first.' : ''}`);
        return;
      }
      patchLine(open.id, { record: 'Not sent · you said something else' });
      set({ openAsk: null });
      replacesCard = true;
    }
    if (ctx.kind === 'pickJob') {
      const runIds = ctx.runIds;
      const picked = pickFrom(text, runIds);
      if (picked !== null) { answerAsk(open.id, { askId: open.ask.ask.id, option: picked }); return; }
      if (parseConfirm(text) === 'cancel') { answerAsk(open.id, { askId: open.ask.ask.id, option: 'none' }); return; }
      await itSays('Say its name, or “the first one”, “the second one”, or tap one.');
      return;
    }
    if (ctx.kind === 'stopReason') {
      answerAsk(open.id, { askId: open.ask.ask.id, option: 'reason', text });
      return;
    }
  }

  // “How do I approve a plan?” asks about deciding; it decides nothing.
  const asks = isQuestion(text);
  if (!asks && await hearJobWords(text, start)) return;

  // A decision read out, or the only one waiting: a spoken answer proposes it, never sends it.
  const words = asks ? null : parseGateAnswer(text);
  const held = useGateStore.getState().gates;
  const gates = Object.values(held);
  // A waiting run can still be loading. A single loaded decision is not necessarily the only one.
  const unread = words === null ? 0 : unreadWaitingIds(held).length;
  const count = gates.length + unread;
  const target = s.awaitingGate !== null ? gates.find((g) => g.runId === s.awaitingGate) : count === 1 ? gates[0] : undefined;
  // A decision held back was not said yet: no answer goes to it, and nothing points to it.
  const heldOnly = target !== undefined && waiting.includes(target.runId);
  if (words !== null && heldOnly) { await itSays('There is nothing to answer here, so nothing was sent.'); return; }
  if (words !== null && target !== undefined) { await proposeGate(target, text, words, start?.shown); return; }
  if (words !== null && count > 1) { await itSays(`${count} decisions are waiting. Open one and say your answer there, or tell me which job.`); return; }
  if (words !== null && unread === 1) { await itSays('One decision is waiting. Open it and say your answer there, or tell me which job.'); return; }
  // An answer to a decision, with no decision left to take it: it was answered elsewhere, or never waited. It is not a
  // question for the chat, and its note stays here (studio#1660).
  if (words !== null) { await itSays('No decision is waiting. Nothing was sent. Check the job if you meant one that was already answered.'); return; }
  // "Confirm" with no question open answers nothing, whatever was read out last: it is never a guess.
  if (!replacesCard && parseConfirm(text) === 'confirm') {
    const only = target ?? (count === 1 ? gates[0] : undefined);
    const inView = S.getState().preview?.runId;
    const elsewhere = only !== undefined && (waiting.includes(only.runId) || (inView !== undefined && inView !== only.runId));
    await itSays(elsewhere ? 'There is nothing to confirm here, so nothing was sent.' : only !== undefined
      ? `There is nothing to confirm yet, so nothing was sent. “${titleOf(only.runId)}” is waiting on you: ${only.gateKind === 'review_required' || RULE_TURNED_OFF.test(only.prompt.trim()) ? 'answer it on its page, or stop it.' : 'say “approve”, or send it back with a note.'}`
      : 'There is nothing to confirm, so nothing was sent. Which job do you mean? Say its name and what to do.');
    return;
  }
  // The words answered a card. With nothing left for them to act on they are not a question for the chat.
  if (replacesCard) { await itSays('That is no longer waiting. Nothing was sent. Check the job and try again.'); return; }

  // Words that matched nothing, said while a job is in view: one cheap classification, then the same confirm.
  const shown = S.getState().preview;
  if (shown !== null && !QUESTION_WORDS.test(text.trim().toLowerCase())) {
    const job = jobRefs().find((j) => j.runId === shown.runId) ?? { runId: shown.runId, title: titleOf(shown.runId), running: true };
    let kind: ReturnType<typeof readClass> = null;
    try { kind = readClass(await deps.classify(text, job.title)); } catch { kind = null; }
    if (kind === 'steer') { await proposeJobAction(job, { kind: 'steer', note: capFirst(text) }, text); return; }
    if (kind === 'stop') { await proposeJobAction(job, { kind: 'stop', reason: null }, text); return; }
    if (kind === 'rigor') { await proposeJobAction(job, { kind: 'rigor', to: null }, text); return; }
    if (kind === 'check') { await proposeJobAction(job, { kind: 'check' }, text); return; }
  }

  await askChat(text);
}

/** Words that open a question about how something works, never an instruction (“can you approve it” is one). */
const ASKING = /^(?:(?:so|and|ok|okay|hey|please)[ ,]+)*(?:how|what|why|when|where|who|which|tell me (?:how|what|why|when|where|who|which|about)|explain)\b/;
/** One of these that is no command: “how is it going” checks on the job, as it always did. */
function isQuestion(text: string): boolean {
  if (!ASKING.test(text.trim().toLowerCase())) return false;
  const w = parseJobWords(text);
  return !(w?.kind === 'act' && w.action.kind === 'check');
}
const QUESTION_WORDS = /\?$|^(what|how|is|are|does|do|can|could|will|why|where|who|when|which|tell me about)\b/;
const capFirst = (t: string): string => { const x = t.trim().replace(/[.!]+$/, ''); return x.charAt(0).toUpperCase() + x.slice(1); };

// ── Jobs: "show me this job", "tell it …" ───────────────────────────────────────────────────────

let recentCache: { at: number; jobs: JobRef[] } | null = null;

/** Running jobs (the system read) and the recent ones last read; a job in both is running. */
function jobRefs(): JobRef[] {
  const running = (snapshotNow()?.runs ?? []).map((r) => ({ runId: r.runId, title: r.title, running: true }));
  const ids = new Set(running.map((j) => j.runId));
  return [...running, ...(recentCache?.jobs ?? []).filter((j) => !ids.has(j.runId))];
}

async function jobsForNaming(): Promise<JobRef[]> {
  if (recentCache === null || deps.now() - recentCache.at > 60_000) {
    try { recentCache = { at: deps.now(), jobs: await deps.recent() }; } catch { recentCache ??= { at: deps.now(), jobs: [] }; }
  }
  return jobRefs();
}

function titleOf(runId: string): string {
  return jobRefs().find((j) => j.runId === runId)?.title ?? gateLabel(runId);
}

/** The page's job when voice opened. The page can move to another job (or none) while voice is open. */
let pageAtOpen: string | null = null;
const focused = (): string | null => S.getState().preview?.runId ?? (pageRun === pageAtOpen ? S.getState().pageFocus : pageRun);

const ORDINALS: Record<string, number> = { first: 0, one: 0, '1': 0, second: 1, two: 1, '2': 1, third: 2, three: 2, '3': 2, fourth: 3, four: 3, '4': 3, last: -1 };

/** A spoken pick among offered jobs: "the second one", "two", or (part of) its name. */
function pickFrom(text: string, runIds: readonly string[]): string | null {
  const t = text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(?:the\s+)?(first|second|third|fourth|last|[1-4])(?:\s+(?:one|job|run))?$/.exec(t) ?? /^(?:number\s+)?(one|two|three|four)$/.exec(t);
  if (m !== null) {
    const i = ORDINALS[m[1]!]!;
    const id = i === -1 ? runIds.at(-1) : runIds[i];
    if (id !== undefined) return id;
  }
  const offered = runIds.map((id) => jobRefs().find((j) => j.runId === id) ?? { runId: id, title: titleOf(id), running: true });
  const r = resolveJob(text, offered, null);
  return r.kind === 'one' && r.how === 'named' ? r.job.runId : null;
}

const PIN_KEY = 'studio.voice.pinnedJob';

function savePin(runId: string | null): void {
  try { if (runId === null) localStorage.removeItem(PIN_KEY); else localStorage.setItem(PIN_KEY, runId); } catch { /* private mode */ }
}

function savedPin(): string | null {
  try { return localStorage.getItem(PIN_KEY); } catch { return null; }
}

/** One line about a job, for the spoken "here it is". */
function describeJob(runId: string): string {
  const r = snapshotNow()?.runs.find((x) => x.runId === runId);
  const gate = useGateStore.getState().gates[runId];
  if (r === undefined) return 'It isn’t running now; this is its last state.';
  const state = r.liveness === 'waiting_on_you' ? 'waiting on you' : r.liveness === 'stalled' ? 'stalled' : r.liveness === 'held' ? 'held' : r.liveness === 'quiet' ? 'quiet' : 'working';
  return `${r.phase !== null ? `${r.phase.charAt(0).toUpperCase()}${r.phase.slice(1)} phase, ` : ''}${state}${gate !== undefined ? ', with a decision waiting' : ''}.`;
}

/** Open (or swap) the live preview. */
export function showJob(runId: string, opts: { quiet?: boolean; pinned?: boolean } = {}): void {
  const cur = S.getState().preview;
  const pinned = opts.pinned ?? (cur?.runId === runId ? cur.pinned : false);
  // Turning to another job closes a question about the one before: a "confirm" said next never answers that.
  const card = openCard();
  const about = card === null ? null : runOf(card.ask!.context);
  if (card !== null && about !== null && about !== runId) {
    patchLine(card.id, { record: 'Not sent · you went to another job' });
    set({ openAsk: null });
  }
  if (opts.quiet !== true) { turnTo(runId); settledRun = null; }
  set({ preview: { runId, pinned } });
  if (pinned) savePin(runId);
  else if (savedPin() === runId || cur?.pinned === true) savePin(null);
  if (opts.quiet !== true) void itSays(`Here’s “${titleOf(runId)}”. ${describeJob(runId)} You can say “tell it …”, “stop it”, “check on it”, or “close it”.`);
}

export function closeJob(): void {
  const cur = S.getState().preview;
  if (cur === null) return;
  if (cur.pinned) savePin(null);
  set({ preview: null });
}

export function pinJob(on: boolean): void {
  const cur = S.getState().preview;
  if (cur === null) return;
  if (on) settledRun = null;
  set({ preview: { ...cur, pinned: on } });
  savePin(on ? cur.runId : null);
}

/** "show me …", "the other one", "close it", "pin it", "tell it …": true when the words were about a job. */
async function hearJobWords(text: string, start: GateTurn | undefined): Promise<boolean> {
  const w = parseJobWords(text);
  if (w === null) return false;
  if (w.kind === 'close') {
    if (S.getState().preview === null) await itSays('No job is open.');
    else { const t = titleOf(S.getState().preview!.runId); closeJob(); await itSays(`Closed “${t}”.`); }
    return true;
  }
  if (w.kind === 'pin') {
    if (S.getState().preview === null) { await itSays('No job is open to pin. Say “show me” and its name first.'); return true; }
    pinJob(w.on);
    await itSays(w.on ? 'Pinned. It stays here, even when another job needs you. I’ll tell you about that one when this is settled or unpinned.' : 'Unpinned.');
    return true;
  }
  const jobs = await jobsForNaming();
  if (w.kind === 'other') {
    const next = otherJob(S.getState().preview?.runId ?? null, S.getState().lastChoice, jobs);
    if (next === null) { await itSays(jobs.some((j) => j.running) ? 'There’s no other running job.' : 'No job is running.'); return true; }
    showJob(next.runId);
    return true;
  }
  // A gate answer that names no job, with no job in view, is the waiting decision's (the gate logic after this).
  if (w.kind === 'act' && w.action.kind === 'gate' && w.job === '' && S.getState().preview === null) return false;
  const r = resolveJob(w.job, jobs, focused());
  if (r.kind === 'none') { await itSays(r.why); return true; }
  if (r.kind === 'choose') {
    const then = w.kind === 'show' ? { kind: 'show' as const } : { kind: 'act' as const, action: w.action };
    openPick(r.jobs, r.why, then, text, start);
    return true;
  }
  if (w.kind === 'show') { showJob(r.job.runId); return true; }
  // "Stop it" said about the job in view, while another one came into view: it is for neither.
  if (r.how !== 'named' && start !== undefined && start.focus !== null && start.focus !== r.job.runId) {
    await itSays('Another job came up while you were speaking, so nothing was sent. Which job do you mean? Say its name.');
    return true;
  }
  await proposeJobAction(r.job, w.action, text, r.how === 'named' ? start?.gates[r.job.runId] : start?.shown);
  return true;
}

function openPick(jobs: readonly JobRef[], why: string, then: { kind: 'show' } | { kind: 'act'; action: JobAction }, heard: string, start: GateTurn | undefined): void {
  set({ lastChoice: jobs.map((j) => j.runId) });
  const ask: Ask = {
    id: `voice-pick-${lineId()}`, host: 'chat',
    from: { kind: 'studio', id: 'voice', label: `Which job? · heard by voice · “${heard}”` },
    prompt: why, kind: 'choose', answeredBy: 'person', record: 'You chose: {label}',
    options: [
      ...jobs.map((j, i) => ({ id: j.runId, label: j.title, sub: j.running ? (snapshotNow()?.runs.find((r) => r.runId === j.runId)?.phase ?? 'running') : 'finished', token: j.runId, ...(i === 0 ? { recommended: true } : {}) })),
      { id: 'none', label: 'None of these', token: 'none', tone: 'neutral' as const },
    ],
  };
  if (then.kind === 'act' && then.action.kind === 'gate' && start) pickOpenings.set(ask, start.gates);
  openAsk(ask, { kind: 'pickJob', runIds: jobs.map((j) => j.runId), then, heard });
  void say(`${why} ${jobs.map((j, i) => `${['First', 'Second', 'Third', 'Fourth'][i]}: ${j.title}.`).join(' ')}`);
}

/** One action on one job → an on-screen confirm (always). Rigor and stop may ask first. */
async function proposeJobAction(job: JobRef, action: JobAction, heard: string, seen?: OpenGate): Promise<void> {
  if (action.kind === 'gate') {
    const gate = useGateStore.getState().gates[job.runId];
    if (gate === undefined) {
      if (unreadWaitingIds(useGateStore.getState().gates, job.runId).length > 0) {
        // Show the pending decision. Never carry this answer over to an opening we have not read.
        const preview = S.getState().preview;
        if (preview === null || !preview.pinned) showJob(job.runId, { quiet: true });
        await itSays(`I haven’t read the decision for “${job.title}” yet. Review it first, then say your answer again.`);
      } else {
        await itSays(`“${job.title}” has no decision waiting. Nothing was sent.`);
      }
      return;
    }
    if (S.getState().preview?.runId !== job.runId) showJob(job.runId, { quiet: true });
    await proposeGate(gate, heard, action.words, seen);
    return;
  }
  if (!job.running && action.kind !== 'check') {
    await itSays(`“${job.title}” has finished, so there’s nothing to ${action.kind === 'stop' ? 'stop' : 'steer'}.`);
    return;
  }
  if (action.kind === 'check' && !job.running) { await itSays(`“${job.title}” has finished, so there’s nothing to check on.`); return; }
  if (S.getState().preview?.runId !== job.runId) showJob(job.runId, { quiet: true });
  if (action.kind === 'stop' && action.reason === null) {
    const ask: Ask = {
      id: `voice-stopwhy-${lineId()}`, host: 'chat',
      from: { kind: 'studio', id: 'voice', label: `Stop · heard by voice · ${job.title}` },
      prompt: `Why stop “${job.title}”? Say the reason, or tap Stop without a reason.`,
      kind: 'choose', answeredBy: 'person', record: 'Reason: {label}',
      options: [
        { id: 'none', label: 'Stop without a reason', token: 'none', tone: 'neutral' },
        { id: 'cancel', label: 'Don’t stop it', token: 'cancel', tone: 'neutral' },
      ],
    };
    openAsk(ask, { kind: 'stopReason', runId: job.runId, title: job.title });
    await say(`Why stop ${job.title}? Say the reason, or say no reason.`);
    return;
  }
  let rigorNow: Rigor | null = null;
  if (action.kind === 'rigor') {
    let r: Awaited<ReturnType<VoiceDeps['rigorOf']>>;
    try { r = await deps.rigorOf(job.runId); } catch (e) { await itSays(`I couldn’t read its rigor: ${e instanceof Error ? e.message : String(e)}`); return; }
    if (!r.power) { await itSays(`“${job.title}” runs phased, so it has no rigor to raise. You can steer it, stop it, or check on it.`); return; }
    rigorNow = r.rigor;
    const to = action.to ?? nextRigor(r.rigor);
    if (to === null) { await itSays(`“${job.title}” is already at the highest rigor.`); return; }
    if (r.rigor !== null && ['light', 'standard', 'high', 'highest'].indexOf(to) <= ['light', 'standard', 'high', 'highest'].indexOf(r.rigor)) {
      await itSays(`“${job.title}” is already at ${r.rigor}. Rigor can only go up.`);
      return;
    }
    action = { kind: 'rigor', to };
  }
  const w = actionWords(action, job.title, { rigor: rigorNow });
  const tone = action.kind === 'stop' ? 'danger' as const : 'primary' as const;
  const ask: Ask = {
    id: `voice-job-${job.runId}-${lineId()}`, host: 'chat',
    from: { kind: 'studio', id: 'voice', label: `${ACTION_LABEL[action.kind]} · heard by voice · ${job.title}` },
    prompt: w.prompt, detail: `${w.detail} Nothing is sent until you confirm.`,
    kind: 'confirm', answeredBy: 'person', record: w.record,
    options: [
      { id: 'yes', label: w.confirm, token: 'confirm', tone, recommended: true },
      { id: 'no', label: 'Not that', token: 'cancel', tone: 'neutral' },
    ],
  };
  openAsk(ask, { kind: 'job', runId: job.runId, title: job.title, action, heard });
  await say(`${w.prompt} Say confirm, or not that.`);
}

const ACTION_LABEL: Record<JobAction['kind'], string> = { steer: 'Steer', doc: 'Context document', stop: 'Stop', rigor: 'Rigor', gate: 'Decision', check: 'Check on it' };

/** A confirmed job action, sent. Resolves with the record line. */
async function runJobAction(lineIdOf: number, ctx: Extract<VoiceAskContext, { kind: 'job' }>): Promise<void> {
  const { runId, title, action } = ctx;
  const done = (record: string): void => patchLine(lineIdOf, { record });
  const fail = (e: unknown): void => done(`Not sent: ${e instanceof Error ? e.message : String(e)}`);
  switch (action.kind) {
    case 'steer':
      done(`Sending to ${title}…`);
      try { await deps.steer(runId, action.note); done(`Sent to ${title} · by voice`); void say('Sent.'); } catch (e) { fail(e); }
      return;
    case 'doc':
      done(`Adding to ${title}’s context document…`);
      try { await deps.editDoc(runId, action.section, action.text); done(actionWords(action, title).record); void say('Added.'); } catch (e) { fail(e); }
      return;
    case 'stop':
      untilUndoOver(runId, Promise.resolve(deps.stop(runId, title, action.reason === null || action.reason.trim() === '' ? null : action.reason)).then((stopped) => stopped !== false));
      done(`Stopping ${title} in 10 s · by voice, confirmed (Undo below)`);
      void say('Confirmed. It stops in 10 seconds unless you undo it.');
      return;
    case 'rigor':
      if (action.to === null) return;
      done(`Raising ${title}’s rigor…`);
      try { await deps.raiseRigor(runId, action.to, `Asked by voice: “${ctx.heard}”`); done(actionWords(action, title).record); void say(`Rigor raised to ${action.to}.`); } catch (e) { fail(e); }
      return;
    case 'check': {
      done(`Checking on ${title}…`);
      const gen = generation;
      let rec: UnitInspection;
      try { rec = await deps.inspect(runId); } catch (e) { if (gen === generation) done(`Not checked: ${e instanceof Error ? e.message : String(e)}`); return; }
      if (gen !== generation) return;
      done(`Checked ${title} · by voice`);
      const verdict = rec.verdict === null ? 'It could not tell' : { progressing: 'It’s progressing', looping: 'It looks like it’s looping', stuck: 'It looks stuck', wasteful: 'It’s wasting tokens' }[rec.verdict];
      const elsewhere = S.getState().preview?.runId !== runId || openCard() !== null;
      const words = `${elsewhere ? `“${title}”: ` : ''}${verdict}.${rec.doing !== null ? ` ${rec.doing}` : ''}${rec.progress !== null ? ` ${rec.progress}` : ''}`;
      await itSays(words);
      // The check's recommended move is offered, never taken: the same confirm.
      const job = { runId, title, running: true };
      if (openCard() !== null) return; // it would take the place of a question the person is on
      if (rec.action === 'steer' && rec.note !== null && rec.note.trim() !== '') await proposeJobAction(job, { kind: 'steer', note: rec.note.trim() }, 'the check’s suggestion');
      else if (rec.action === 'stop') await proposeJobAction(job, { kind: 'stop', reason: rec.why ?? `The check found it ${rec.verdict ?? 'not progressing'}` }, 'the check’s suggestion');
      return;
    }
    case 'gate':
      return;
  }
}

async function hearInModal(text: string): Promise<void> {
  if (text === '') return;
  set({ heard: `Heard: “${text}”` });
  const r = parseEntry(text);
  if (r.kind === 'yes') { enterFull(); return; }
  if (r.kind === 'no') { closeVoice(); return; }
  if (r.kind === 'question') {
    S.setState((st) => ({ modal: [...st.modal, { id: lineId(), who: 'you', text, spoken: true }, { id: lineId(), who: 'it', text: r.answer }] }));
    await say(r.answer);
    await say('Do you want to enter voice mode?');
    return;
  }
  await say('Say yes or no, or ask me about voice mode.');
}

/** A spoken answer to a decision → an on-screen Confirm (always). */
async function proposeGate(gate: OpenGate, heard: string, words: NonNullable<ReturnType<typeof parseGateAnswer>>, seen: OpenGate | undefined): Promise<void> {
  if (gate.choices !== undefined) {
    await itSays('That decision has its own choices. Answer it on screen; voice can only approve, send back or reject a plain decision.');
    return;
  }
  if (words.action === 'request_changes' && words.note === '') {
    await itSays('What should change? Say “send it back with a note”, then the note.');
    return;
  }
  if (!sameOpening(seen, gate) || !sameOpening(gate, useGateStore.getState().gates[gate.runId])) {
    await itSays('That decision changed. Nothing was sent. Check the current decision and try again.');
    return;
  }
  const title = snapshotNow()?.runs.find((r) => r.runId === gate.runId)?.title;
  const label = title !== undefined ? `“${title}”` : gateLabel(gate.runId);
  const deliver = gate.gateKind === 'deliver';
  const q = words.action === 'approve' ? (deliver ? 'Approve and deliver?' : 'Approve?')
    : words.action === 'reject' ? 'Reject it? This cancels the job.'
      : `Send it back: “${words.note}”?`;
  const confirmLabel = words.action === 'approve' ? (deliver ? 'Confirm: approve and deliver' : 'Confirm: approve')
    : words.action === 'reject' ? 'Confirm: reject' : 'Confirm: send it back';
  const record = words.action === 'approve' ? 'Approved by you · by voice, confirmed'
    : words.action === 'reject' ? 'Rejected by you · by voice, confirmed' : 'Sent back by you · by voice, confirmed';
  const decision = words.action === 'approve' ? { approve: true }
    : words.action === 'reject' ? { approve: false, action: 'reject' as const }
      : { approve: false, action: 'request_changes' as const, amend: words.note };
  const ask: Ask = {
    id: `voice-gate-${gate.runId}-${gate.ord}`, host: 'gate',
    from: { kind: 'studio', id: 'voice', label: `${deliver ? 'Deliver' : 'Decision'} · heard by voice · ${label}` },
    prompt: `Heard “${heard}”: ${q}`,
    detail: 'A spoken answer to a decision always waits for this. Tap, or say “confirm”. Then you have 10 s to undo.',
    kind: 'confirm', answeredBy: 'person', record,
    options: [
      { id: 'yes', label: confirmLabel, token: 'confirm', tone: words.action === 'reject' ? 'danger' : 'primary', recommended: true },
      { id: 'no', label: 'Not that', token: 'cancel', tone: 'neutral' },
    ],
  };
  confirmationOpening.set(ask, gate);
  openAsk(ask, { kind: 'gate', runId: gate.runId, ord: gate.ord, receivedAt: gate.receivedAt, heard, decision, record });
  await say(`${label}: ${words.action === 'approve' ? reviewFirst(gate) : ''}${q} Say confirm, or not that.`);
}

/** The system read voice shows (its own poll first, as {@link snapshotNow}), only while it is fresh enough to call
 *  now: its latest poll answered and it is no older than the Nerve Center trusts (round 1 and its delta: a kept read went
 *  out as now after voice reopened, or after a poll failed). */
function freshSnapshot(now: number): SystemSnapshot | null {
  const d = useDashStore.getState();
  if (d.system !== null && d.readError === null && d.readAt !== null && now - d.readAt <= STALE_MS) return d.system;
  const s = useSystemStore.getState();
  if (s.snapshot !== null && s.snapshotError === null && s.healthError === null && s.snapshotAt !== null && now - s.snapshotAt <= STALE_MS) return s.snapshot;
  return null;
}

/** What voice mode shows now, for a question (studio#1438): read when it is asked. */
function groundNow(): string {
  const now = Date.now();
  const { phase, count, rows } = useNeedsCount.getState();
  const needs = needsSource(useSystemStore.getState(), useConnectionStore.getState().status, rows, now);
  // The tiles on the person's screen now: the full voice screen renders the saved layout once it is loaded
  // (VoiceFullScreen); anywhere else no tile shows (codex delta on studio#1450).
  const d = useDashStore.getState();
  const tiles = useVoiceStore.getState().phase === 'full' && d.loaded ? dashboardWidgets(d.layout, d.widgets).map((w) => w.id) : [];
  // The jobs the tile lists, off the read the tile renders (the dashboard's own, even when its latest poll failed and
  // the pack reads the app-wide one): a job is called shown only when it is one of them (codex-check on studio#1450).
  const onTile = jobsOnTile(d.system?.runs ?? []).map((r) => r.runId);
  return voiceGround({ snapshot: freshSnapshot(now), needs, needsPhase: phase, count, now, tiles, onTile });
}

async function askChat(question: string): Promise<void> {
  const id = pushLine({ who: 'it', text: '…', partial: true });
  const gen = generation;
  try {
    const reply = await deps.ask(question, groundNow());
    if (gen !== generation) return;
    patchLine(id, { text: reply, partial: false });
    await say(reply);
  } catch (e) {
    if (gen !== generation) return;
    const why = e instanceof Error ? e.message : String(e);
    patchLine(id, { text: `I couldn’t get an answer: ${why}`, partial: false });
    await say(`I couldn’t get an answer. ${why}`);
  }
}

/** An ask in the transcript was answered (tapped, or said). */
export function answerAsk(lineIdOf: number, answer: AskAnswer): void {
  const s = S.getState();
  const line = s.lines.find((l) => l.id === lineIdOf);
  if (line?.ask === undefined || line.record !== undefined) return;
  const { ask, context } = line.ask;
  const opt = (ask.options ?? []).find((o) => o.id === answer.option);
  if (s.openAsk === lineIdOf) set({ openAsk: null });
  if (context.kind === 'mode') {
    const mode: ListenMode = answer.option === 'stream' ? 'stream' : 'space';
    patchLine(lineIdOf, { record: `Listening: ${opt?.label ?? mode}` });
    chooseMode(mode);
    return;
  }
  if (context.kind === 'gate') {
    if (answer.option !== 'yes') {
      patchLine(lineIdOf, { record: 'Not sent · you said not that' });
      // Another job waits behind this one: it is offered now. This decision stays open, to be named again.
      if (waiting.length > 0) set({ awaitingGate: null });
      void say('Okay, nothing was sent.');
      return;
    }
    // The card is for ONE gate instance: once the run's gate is another (answered elsewhere, the run moved on, the
    // same ord asked again), confirming it sends nothing rather than answering whatever is open now.
    const now = useGateStore.getState().gates[context.runId];
    if (now === undefined || now.ord !== context.ord || now.receivedAt !== context.receivedAt
      || !sameOpening(confirmationOpening.get(ask), now)) {
      patchLine(lineIdOf, { record: 'Not sent · that gate has moved on' });
      set({ awaitingGate: null });
      void say('That gate has moved on; nothing was sent.');
      return;
    }
    patchLine(lineIdOf, { record: `${context.record} · sending in 10 s (Undo below)` });
    set({ awaitingGate: null });
    const decision = { ...context.decision, input: 'voice' } as GateAnswer;
    // The next decision is offered once this one is sent, undone or refused: until then Undo is about this job.
    const deciding = deps.decide(context.runId, decision, context.record, { ord: context.ord, receivedAt: context.receivedAt });
    untilUndoOver(context.runId, deciding.then((outcome) => outcome === 'sent' || outcome === 'cancelled'));
    void deciding.then(
      (outcome) => patchLine(lineIdOf, { record: outcome === 'sent' ? context.record : outcome === 'undone' ? 'Undone · nothing was sent' : outcome === 'cancelled' ? 'Not sent · that gate has moved on' : `Not sent (${outcome})` }),
      (e: unknown) => patchLine(lineIdOf, { record: `Not sent: ${e instanceof Error ? e.message : String(e)}` }),
    );
    void say('Confirmed. It sends in 10 seconds unless you undo it.');
    return;
  }
  if (context.kind === 'pickJob') {
    const pick = answer.option ?? 'none';
    if (pick === 'none' || !context.runIds.includes(pick)) { patchLine(lineIdOf, { record: 'None of these' }); void say('Okay. Say its name when you know it.'); return; }
    const job = jobRefs().find((j) => j.runId === pick) ?? { runId: pick, title: titleOf(pick), running: true };
    patchLine(lineIdOf, { record: `You chose: ${job.title}` });
    if (context.then.kind === 'show') showJob(pick);
    else until(proposeJobAction(job, context.then.action, context.heard, pickOpenings.get(ask)?.[pick]));
    return;
  }
  if (context.kind === 'stopReason') {
    if (answer.option === 'cancel' || (answer.option === 'reason' && parseConfirm(answer.text ?? '') === 'cancel' && !/^no reason\b/i.test(answer.text ?? ''))) {
      patchLine(lineIdOf, { record: 'Not stopped · you said not that' });
      return;
    }
    const said = answer.option === 'reason' ? (answer.text ?? '').trim().replace(/^(?:because|since|the reason is)\s+/i, '') : '';
    const reason = said === '' || /^(?:no reason|none|nothing|no|skip|without a reason)\b/i.test(said) ? null : capFirst(said);
    patchLine(lineIdOf, { record: reason !== null ? `Reason: ${reason}` : 'No reason given' });
    const job = { runId: context.runId, title: context.title, running: true };
    until(proposeJobAction(job, { kind: 'stop', reason: reason ?? '' }, said));
    return;
  }
  if (context.kind === 'job') {
    if (answer.option !== 'yes') { patchLine(lineIdOf, { record: 'Not sent · you said not that' }); void say('Okay, nothing was sent.'); return; }
    void runJobAction(lineIdOf, context);
    return;
  }
  if (context.kind === 'steer') {
    if (answer.option !== 'yes') { patchLine(lineIdOf, { record: 'Not sent · you said not that' }); return; }
    patchLine(lineIdOf, { record: `Sending to ${context.title}…` });
    void deps.steer(context.runId, context.message).then(
      () => { patchLine(lineIdOf, { record: `Sent to ${context.title} · by voice` }); void say('Sent.'); },
      (e: unknown) => patchLine(lineIdOf, { record: `Not sent: ${e instanceof ApiError ? e.message : String(e)}` }),
    );
  }
}

// ── Gates arriving while voice mode is open ────────────────────────────────────────────────────

function watchGates(): void {
  gateUnsub?.();
  resetTurns();
  const openedAt = Date.now();
  const offGates = useGateStore.subscribe((st, prev) => {
    if (S.getState().phase !== 'full' || st.gates === prev.gates) return;
    // Re-reading a gate replaces the table even when the whole opening is unchanged.
    // Compare every wire field, including choices and sequence, before keeping a pending word.
    if (vad.pendingOnset && JSON.stringify(st.gates) !== JSON.stringify(prev.gates)) vad.interruptOnset();
    // The decision read out was answered elsewhere (or left): a spoken answer no longer goes to it.
    const awaiting = S.getState().awaitingGate;
    if (awaiting !== null && st.gates[awaiting] === undefined) set({ awaitingGate: null });
    const inView = S.getState().preview?.runId;
    if (inView !== undefined && prev.gates[inView] !== undefined && st.gates[inView] === undefined) settledRun = inView;
    for (const g of Object.values(st.gates)) {
      // A delayed page read can include a decision that predates this Voice session.
      if (g.fromRead && g.receivedAt < openedAt) continue;
      const before = prev.gates[g.runId];
      if (before !== undefined && ((before.ord === g.ord && before.receivedAt === g.receivedAt) || sameOpening(before, g))) continue;
      if (settledRun === g.runId) settledRun = null;
      holdUntilRead(g);
      if (!heldBack(g.runId)) announce(g);
      else if (!waiting.includes(g.runId)) waiting.push(g.runId);
    }
    offerNext();
  });
  // Offers wait for the question, the pin and the job in view; each can end on its own.
  const offs = [
    offGates,
    S.subscribe((s, p) => {
      // A brief interruption can begin and end between two audio callbacks.
      if (s.mode === 'stream' && ((s.speaking === 'it' && p.speaking !== 'it') || (p.status?.ready && !s.status?.ready))) dropPauseTurn();
      if (s.openAsk !== p.openAsk || s.preview?.runId !== p.preview?.runId || s.awaitingGate !== p.awaitingGate) vad.interruptOnset();
      if (s.openAsk !== p.openAsk || s.preview !== p.preview || s.awaitingGate !== p.awaitingGate) offerNext();
    }),
    useDashStore.subscribe((s, p) => { if (s.system !== p.system) offerNext(); }),
    useSystemStore.subscribe((s, p) => { if (s.snapshot !== p.snapshot) offerNext(); }),
  ];
  gateUnsub = () => { for (const off of offs) off(); };
}

// ── Open, enter, choose, leave ─────────────────────────────────────────────────────────────────

/** The run page a composer is on ("this job" before anything is previewed): set while it is mounted. */
let pageRun: string | null = null;
export function setVoicePageFocus(runId: string | null): void {
  if (pageRun !== runId) vad.interruptOnset();
  pageRun = runId;
}

/** Set while the page cannot say which job "this job" is. Voice does not open then; the page is told of the press. */
let pageHold: (() => void) | null = null;
export function setVoicePageHold(pressed: (() => void) | null): void { pageHold = pressed; }

/** Open the modal (the composer's mic, or ⌥V). `focus`: the job the mic was pressed on. */
export async function openVoice(opts: { focus?: string | null } = {}): Promise<void> {
  if (S.getState().phase !== 'off') return;
  if (pageHold !== null) { pageHold(); return; }
  generation += 1;
  finals.length = 0;
  recentCache = null;
  set({ ...INITIAL_VOICE, phase: 'ask', readAloud: savedReadAloud(), heard: null, pageFocus: opts.focus ?? pageRun });
  pageAtOpen = pageRun;
  // The dashboard's first read starts now, so full screen opens on the live system (and says what it sees).
  void loadDashboard().then(() => readDashboardData());
  await refreshStatus();
  if (S.getState().phase === 'ask') await say('Do you want to enter voice mode?');
}

export async function refreshStatus(): Promise<VoiceStatus | null> {
  try {
    const status = await getVoiceStatus();
    set({ status, statusError: null });
    return status;
  } catch (e) {
    set({ status: null, statusError: isVoiceUnsupported(e) ? 'This crew has no voice service yet. Upgrade wicked-crew to use voice.' : e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** The person said yes to fetching the speech model. Polls until it lands or fails. */
export async function consentToModel(): Promise<void> {
  try {
    set({ status: await downloadVoiceModel(), statusError: null });
  } catch (e) {
    set({ statusError: e instanceof Error ? e.message : String(e) });
    return;
  }
  const gen = generation;
  for (let i = 0; i < 900 && gen === generation; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = await refreshStatus();
    if (st === null || st.model.present || st.model.download?.state === 'failed') break;
  }
}

async function startMic(): Promise<void> {
  if (mic !== null) return;
  const m = deps.mic();
  mic = m;
  try {
    await m.start((f) => { if (mic === m) onFrame(f); });
    if (mic !== m) { m.stop(); return; }
    set({ micOn: true, micError: null });
  } catch (e) {
    // Permission can succeed and audio setup still fail. Release the granted tracks in either case.
    m.stop();
    if (mic !== m) return;
    mic = null;
    const name = (e as { name?: string } | null)?.name;
    set({ micOn: false, micError: name === 'NotAllowedError' ? 'The browser was not allowed to use the microphone. You can still tap and type.' : name === 'NotFoundError' ? 'No microphone was found. You can still tap and type.' : `The microphone could not start: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/** Answer the modal's question (tapped, or said). */
export function answerEntry(yes: boolean): void {
  if (yes) enterFull(); else closeVoice();
}

function describeNow(): string | null {
  const snap = snapshotNow();
  const { phase, count } = useNeedsCount.getState();
  if (snap === null || phase !== 'complete' || count === null) return null;
  const working = snap.runs.filter(isRunningJob).length;
  const load = snap.infra.find((i) => i.key === 'load');
  const loadDescription = loadWord(load);
  const busy = loadDescription === 'not read' ? '' : `, the machine ${loadDescription}`;
  const jobs = working === 0 ? 'no jobs running' : working === 1 ? 'one job running' : `${working} jobs running`;
  const wait = count === 0 ? 'nothing needs you' : count === 1 ? 'one thing needs you' : `${count} things need you`;
  return `You’re in voice mode. Around us is what’s happening now: ${jobs}, ${wait}${busy}.`;
}

function enterFull(): void {
  if (S.getState().phase !== 'ask') return;
  deps.speaker.cancel();
  set({ phase: 'full', heard: null, lines: [], openAsk: null });
  watchGates();
  // A job pinned last time is shown again while it is still running.
  const pinned = savedPin();
  if (pinned !== null) {
    const snap = snapshotNow();
    if (snap === null || snap.runs.some((r) => r.runId === pinned)) set({ preview: { runId: pinned, pinned: true } });
    else savePin(null);
  }
  const summary = describeNow();
  const id = pushLine({ who: 'it', text: summary ?? "Reading what's happening around us…" });
  void startMic();
  const modeAskId = openAsk(MODE_ASK, { kind: 'mode' });
  const ask = 'How should I listen? Streaming, or space bar?';
  if (summary !== null) {
    void say(`${summary} ${ask}`);
    return;
  }
  // Replace this turn's first line once both shared reads are ready. Leaving voice cancels the wait.
  const finish = (text: string): void => {
    summaryUnsub?.();
    summaryUnsub = null;
    patchLine(id, { text });
    const s = S.getState();
    void say(s.openAsk === modeAskId && s.mode === null ? `${text} ${ask}` : text);
  };
  const ready = (): void => {
    const text = describeNow();
    if (text !== null) finish(text);
  };
  const unsubs = [useNeedsCount.subscribe(ready), useDashStore.subscribe(ready), useSystemStore.subscribe(ready)];
  const deadline = setTimeout(() => finish("I couldn't read yet what's waiting on you; the Desk has it."), NEEDS_SETTLE_MS + 5000);
  summaryUnsub = () => { unsubs.forEach((unsubscribe) => unsubscribe()); clearTimeout(deadline); };
}

export function chooseMode(mode: ListenMode): void {
  // Words the detector heard under the mode question and not yet acted on when it is answered are for no card: the
  // turn still going, the recordings waiting to be written down (one in flight acts on nothing), any partial on its
  // way and the partial line shown are all dropped, never sent.
  dropPauseTurn();
  for (const f of finals) if (f.kind === 'pause') f.dropped = true;
  for (let i = finals.length - 1; i >= 1; i--) if (finals[i]!.dropped === true) finals.splice(i, 1);
  set({ transcribing: finals.some((f) => f.dropped !== true) });
  turnSeq += 1;
  dropPartial();
  set({ mode });
  const words = mode === 'stream'
    ? 'Streaming. I’m listening; I answer when you pause. Say “stop listening” or press Esc to leave.'
    : 'Space bar. Hold Space, or the mic button, while you talk. Press Esc to leave.';
  void itSays(words);
}

/** Losing the window while holding Space is not a request to send the audio. */
export function cancelHeldTurn(): void {
  if (turn !== 'hold') return;
  turn = null;
  turnSeq += 1;
  mic?.take();
  recordingAsk = null;
  recordingGates = undefined;
  set({ holding: false, speaking: 'idle' });
}

/** Space (or the mic button) pressed or released, in space-bar mode. */
export function holdToTalk(down: boolean): void {
  const s = S.getState();
  if (s.phase !== 'full' || s.mode !== 'space' || mic === null) return;
  if (down) {
    if (s.holding) return;
    deps.speaker.cancel();
    set({ holding: true, speaking: 'you' });
    // A held turn holds only what is said from the press: anything kept before it is dropped first.
    dropPauseTurn();
    mic.take();
    turn = 'hold';
    turnSeq += 1;
    recordingAsk = S.getState().openAsk; recordingGates = gateTurn();
    mic.record();
    return;
  }
  if (!s.holding) return;
  set({ holding: false, speaking: 'idle' });
  turn = null;
  void finishTurn('hold');
}

/** Leave voice mode (No, Esc, "leave voice", the button). The mic is released and nothing is kept. */
export function closeVoice(): void {
  generation += 1;
  finals.length = 0;
  recordingAsk = null;
  recordingGates = undefined;
  turn = null;
  turnSeq += 1;
  stopPartials();
  vad.reset();
  mic?.stop();
  mic = null;
  gateUnsub?.();
  gateUnsub = null;
  resetTurns();
  summaryUnsub?.();
  summaryUnsub = null;
  deps.speaker.cancel();
  deps.endChat();
  set({ ...INITIAL_VOICE, readAloud: S.getState().readAloud });
}

/** Tests. */
export function resetVoice(): void {
  closeVoice();
  useVoiceStore.setState({ ...INITIAL_VOICE });
  chatId = null;
}

