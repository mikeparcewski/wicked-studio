// Two ways back to a person's answer: the watchdog's reminder of an open question, and voice when its own chat waits for one.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';
import { VoiceRoot } from '../src/components/voice/VoiceRoot.js';
import { NeedsYouCard } from '../src/components/NeedsYouCard.js';
import { setCachedRoster, clearCachedRoster } from '../src/store/rosterCache.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { needsYouOf, useStallEscalationStore } from '../src/store/stallEscalations.js';
import { useAskThreadStore } from '../src/store/askThread.js';
import { useVoiceStore } from '../src/store/voice.js';
import { hear, openVoice, resetVoice, resetVoiceDeps, setVoiceDeps } from '../src/voice/controller.js';
import { resetDashStore } from '../src/voice/dashboardStore.js';
import type { MicSource } from '../src/voice/io.js';
import { makeUnit, makeView } from './factories.js';

const MIN = 60_000;
const ev = (type: string, more: Record<string, unknown> = {}): CoreEvent => ({ type, session: 'r1', ord: 2, ts: 1, ...more }) as unknown as CoreEvent;
const reminder = ev('workerStallEscalated', { action: 'notify', outcome: 'ok', needsYou: true, reason: 'open_question', quietForMs: 30 * MIN });

describe('the reminder of an open question', () => {
  afterEach(() => { cleanup(); useStallEscalationStore.setState({ escalations: {} }); });

  it('says that the step asked, not that it is silent or lost', () => {
    const view = makeView({ id: 'r1', status: 'executing' } as never, [makeUnit({ id: 'r1:build', session_id: 'r1', ord: 2, stage: 'build' })]);
    render(<NeedsYouCard view={view} state={needsYouOf([reminder])!} />);
    expect(screen.getByTestId('needs-you-headline')).toHaveTextContent('Needs you: unit 2 (build) asked you a question 30 min ago and waits for your answer');
    const card = screen.getByTestId('needs-you-card');
    expect(card).toHaveTextContent('Nothing is wrong. The step goes on when you answer the question.');
    expect(card.textContent).not.toMatch(/silent|could not recover/);
    expect(screen.getByTestId('needs-you-reassign')).toBeEnabled();
  });
  it('goes with the question, live and after a reload; another reason stays', () => {
    const answered = ev('elicitationResolved', { elicitationId: 'ask-1' });
    expect(needsYouOf([reminder, answered])).toBeNull();
    const silent = ev('workerStallEscalated', { action: 'reassign', outcome: 'exhausted', needsYou: true, quietForMs: 30 * MIN });
    expect(needsYouOf([silent, answered])).not.toBeNull();
    const { ingest } = useStallEscalationStore.getState();
    ingest(reminder);
    expect(useStallEscalationStore.getState().escalations['r1']).toMatchObject({ reason: 'open_question' });
    ingest(answered);
    expect(useStallEscalationStore.getState().escalations['r1']).toBeUndefined();
    ingest(silent);
    ingest(answered);
    expect(useStallEscalationStore.getState().escalations['r1']).toBeDefined();
  });
});

describe('voice, when its own chat waits for a decision', () => {
  const mic = { start: async () => undefined, record: () => undefined, peek: () => null, take: () => null, stop: () => undefined } as unknown as MicSource;
  const STATUS = { local: true, ready: true, engine: { name: 'whisper.cpp', found: true, path: '/x', install: null }, model: { name: 'base.en', present: true, bytes: 1, approxBytes: 1, source: 'x', download: null } };
  const spoken: string[] = [];
  let opened: string[] = [];
  let sent: Array<{ chat: string; text: string }> = [];
  let refuse: (chat: string, n: number) => { code: string; error: string } | null;
  const original = useCapabilities.getState();
  const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 5)); });
  const type = async (words: string) => { await act(async () => { await hear(words, 'typed'); }); await settle(); };

  beforeEach(async () => {
    spoken.length = 0; opened = []; sent = [];
    localStorage.clear();
    setCachedRoster([{ key: 'claude', name: 'claude', signed_in: true, work_eligible: true, enabled_for_council: true, chat_admission: { scoped: { ok: true }, unscoped: { ok: true } } }] as never);
    useCapabilities.setState({ loaded: true, chatContext: true } as never);
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/voice/status') return json(STATUS);
      if (path === '/voice/dashboard') return json({ layout: null, widgets: [], updatedAt: null });
      if (init?.method === 'POST' && path === '/chats') {
        const { chatId } = JSON.parse(String(init.body)) as { chatId: string };
        opened.push(chatId);
        return json({ chatId, seats: [{ cliKey: 'claude', ok: true }] }, 201);
      }
      const chat = /^\/chats\/([^/]+)\/messages$/.exec(path)?.[1];
      if (init?.method === 'POST' && chat !== undefined) {
        const no = refuse(chat, sent.filter((s) => s.chat === chat).length);
        sent.push({ chat, text: (JSON.parse(String(init.body)) as { text: string }).text });
        if (no !== null) return json(no, 409);
        const turnId = `t${sent.length}`;
        setTimeout(() => { useAskThreadStore.setState((s) => ({ turns: { ...s.turns, [chat]: [{ who: 'claude', turnId, text: `Answer ${sent.length}.`, ok: true, pending: false }] } }) as never); }, 5);
        return json({ seats: ['claude'], turnId }, 202);
      }
      return json({ error: 'Not Found' }, 404);
    }));
    setVoiceDeps({ mic: () => mic, stt: { transcribe: async () => '' }, speaker: { available: true, say: async (t: string) => { spoken.push(t); }, cancel: () => undefined }, recent: async () => [], classify: async () => 'question' } as never);
    resetDashStore();
    render(<VoiceRoot />);
    await act(async () => { await openVoice(); });
    await type('yes');
    await type('space bar');
  });
  afterEach(() => {
    resetVoice(); resetVoiceDeps(); cleanup(); vi.unstubAllGlobals(); clearCachedRoster();
    useCapabilities.setState(original, true);
    useAskThreadStore.setState({ turns: {} });
  });
  const lines = () => useVoiceStore.getState().lines.map((l) => l.text).join(' ');

  it.each(['chat_decision_open', 'engine_update_needed'])('%s: the next question is asked in a new chat of its own, and is answered', async (code) => {
    refuse = (chat, n) => (chat === opened[0] && n > 0 ? { code, error: 'This conversation is waiting for your decision.' } : null);
    await type('What is a harbor?');
    expect(lines()).toContain('Answer 1.');
    await type('And a quay?');
    expect(opened).toHaveLength(2);
    expect(sent.map((s) => s.chat)).toEqual([opened[0], opened[0], opened[1]]);
    expect(lines()).toContain('Answer 3.');
    await type('And a pier?');
    expect(opened).toHaveLength(2);
    expect(sent.at(-1)!.chat).toBe(opened[1]);
  });
  it('any other refusal is said and opens nothing; a new chat that is refused too is not repeated', async () => {
    refuse = () => ({ code: 'turn_in_flight', error: 'claude is still answering.' });
    await type('What is a harbor?');
    expect(opened).toHaveLength(1);
    expect(sent).toHaveLength(1);
    refuse = () => ({ code: 'chat_decision_open', error: 'This conversation is waiting for your decision.' });
    await type('And a quay?');
    expect(opened).toHaveLength(2);
    expect(sent).toHaveLength(3);
    expect(lines()).toContain('waiting for your decision');
  });
});
