import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import {
  busyWords, classifySendRefusal, notReadyWords, recoveryKeepHint, createTurnGuard, recoveryContinueHint, recoveryContinueLabel, recoveryDetail, recoveryHeadline,
} from '../src/board/chatRecovery.js';

const FIXTURE_RUN_ID = '00000000-0000-4000-8000-000000000001';
const refusal = (body: Record<string, unknown>) => new ApiError(409, String(body['error'] ?? ''), body);
const terminal = (status: string) => refusal({
  code: 'turn_in_flight', chatId: 'c1', runId: FIXTURE_RUN_ID, status,
  error: `chat 'c1': its path ${FIXTURE_RUN_ID} is ${status}, not waiting for your turn — nothing was sent`,
});

describe('classifySendRefusal', () => {
  it.each(['failed', 'cancelled', 'completed'])('a %s path run is a path failure', (status) => {
    expect(classifySendRefusal(terminal(status)).kind).toBe('path_failed');
  });
  it('the race response without a status field is read by its sentence', () => {
    const e = refusal({ code: 'turn_in_flight', error: `chat 'c1': its path ${FIXTURE_RUN_ID} is failed, not waiting for your turn — nothing was sent` });
    expect(classifySendRefusal(e)).toEqual({ kind: 'path_failed', ended: 'failed' });
  });
  it('a gone path is a path failure', () => {
    expect(classifySendRefusal(refusal({ error: `chat 'c1': its path ${FIXTURE_RUN_ID} is gone — open a new chat` }))).toEqual({ kind: 'path_failed', ended: 'gone' });
  });
  it('a busy turn is NOT labelled a failed path', () => {
    for (const status of ['executing', 'running', 'planning', 'distributing']) {
      expect(classifySendRefusal(refusal({ code: 'turn_in_flight', status, error: 'claude is still answering the previous message in this chat — wait for the reply. Nothing was sent.' })).kind).toBe('busy');
    }
    expect(classifySendRefusal(refusal({ code: 'turn_in_flight', turn: { turnId: 't', busy: ['claude'] }, error: 'claude is still answering the previous message' })).kind).toBe('busy');
  });
  it('other 409s and other statuses are not mislabelled', () => {
    expect(classifySendRefusal(refusal({ code: 'chat_scope_changed', error: 'This chat’s repositories changed' })).kind).toBe('other');
    expect(classifySendRefusal(refusal({ error: "chat 'c1' was closed while the message was in flight; nothing was sent" })).kind).toBe('other');
    expect(classifySendRefusal(new ApiError(500, 'boom', { code: 'turn_in_flight', status: 'failed' })).kind).toBe('other');
    expect(classifySendRefusal(new Error('network')).kind).toBe('other');
    expect(classifySendRefusal(refusal({ code: 'turn_in_flight', status: 'awaiting_human', error: 'x' })).kind).toBe('other');
    expect(classifySendRefusal(refusal({ code: 'turn_in_flight', status: 'paused', error: `its path ${FIXTURE_RUN_ID} is paused` })).kind).toBe('not_ready');
  });
});

describe('plain words', () => {
  it('carry no ids, paths or wire text', () => {
    for (const e of ['failed', 'cancelled', 'completed', 'gone'] as const) {
      const w = recoveryHeadline(e);
      expect(recoveryDetail()).not.toMatch(/[0-9a-f]{8}-/);
      expect(w).toMatch(/Nothing was sent/);
      expect(w).not.toMatch(/[0-9a-f]{8}-|\/|path [0-9a-f]{8}/i);
    }
    expect(busyWords()).not.toMatch(/[0-9a-f]{8}-/);
  });
});

describe('turn guard (bookkeeping, not an idempotency key)', () => {
  it('allows one press open at a time: a repeat press gets no id', () => {
    const g = createTurnGuard(() => `t${Math.random()}`);
    const a = g.begin();
    expect(a).not.toBeNull();
    expect(g.begin()).toBeNull();
    expect(g.settle(a!, 'accepted')).toBe(true);
    expect(g.begin()).not.toBeNull();
  });
  it('a settled press cannot be settled twice', () => {
    const g = createTurnGuard();
    const a = g.begin()!;
    expect(g.settle(a, 'answered')).toBe(true);
    expect(g.settle(a, 'lost')).toBe(false);
    expect(g.earlierUnknown()).toBe(false);
  });
  it('remembers a lost press until something is accepted or the chat changes', () => {
    const g = createTurnGuard();
    const a = g.begin()!;
    g.posted(a);
    expect(g.wasPosted(a)).toBe(true);
    g.settle(a, 'lost');
    expect(g.earlierUnknown()).toBe(true);
    g.settle(g.begin()!, 'answered'); // a later refusal does not clear it
    expect(g.earlierUnknown()).toBe(true);
    g.forgetEarlier();
    expect(g.earlierUnknown()).toBe(false);
    g.settle(g.begin()!, 'lost');
    g.settle(g.begin()!, 'accepted');
    expect(g.earlierUnknown()).toBe(false);
  });
});

describe('earlier-unknown words never promise "nothing was sent"', () => {
  it('says may-or-may-not and does not present a hand-over as safe', () => {
    expect(recoveryHeadline('failed', true)).toMatch(/may or may not have been sent/);
    expect(recoveryHeadline('failed', true)).not.toMatch(/Nothing was sent/);
    expect(recoveryDetail(true)).toMatch(/do not send it again/);
    expect(recoveryContinueLabel(true)).not.toBe(recoveryContinueLabel(false));
    expect(recoveryContinueHint(true)).toMatch(/delivers it again/);
    expect(recoveryContinueHint(false)).toMatch(/without this chat’s repositories, helper and model/);
  });
});

describe('busy and not-ready words after a lost response', () => {
  it('never tell the person to wait and send the same text again', () => {
    for (const w of [busyWords(true), notReadyWords(true)]) {
      expect(w).toMatch(/earlier message may have reached it/);
      expect(w).toMatch(/check the conversation/);
      expect(w).not.toMatch(/press Send\.|Try again in a moment/);
    }
    expect(busyWords(false)).toMatch(/Wait for the reply, then press Send/);
    expect(recoveryKeepHint(true)).toMatch(/check the conversation first/);
    expect(recoveryKeepHint(false)).not.toMatch(/check the conversation/);
  });
});
