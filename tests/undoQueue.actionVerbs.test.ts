/**
 * The Undo banner names what the person CHOSE. The wire carries Retry, Re-check the rules and the like as
 * `approve: true` with an `action`, so the banner used to say "Approving" for all of them. Only the words moved:
 * the answer sent, the window and the send timing are the same.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import { commitGateDecision, useGateActionStore } from '../src/board/gateActions.js';
import { UNDO_WINDOW_MS, decisionSent, setUndoWindowForTest, headlineVerb, undoAnnouncement, undoHeadline, useUndoQueue, type PendingDecision } from '../src/board/undoQueue.js';
import { choicesForAction } from '../src/board/gateContract.js';
import { useGateStore } from '../src/store/gates.js';

const RUN = 'r-verbs';

const CHOICES: Array<[string, Record<string, unknown>, string]> = [
  ['Approve', { approve: true }, 'Approving'],
  ['Approve (listed)', { approve: true, action: 'approve_plan' }, 'Approving'],
  ['Retry this step with a note', { approve: true, action: 'retry', amend: 'use the fixture' }, 'Retrying this step on'],
  ['Redo the QE check', { approve: true, action: 'retry_qe' }, 'Redoing the QE check on'],
  ['Re-check the rules', { approve: true, action: 'retry_rules' }, 'Re-checking the rules on'],
  ['Send back', { approve: false, action: 'request_changes', amend: 'tighten it' }, 'Sending back'],
  ['Stop', { approve: false }, 'Rejecting'],
  ['Take the reviewer\u2019s edit', { approve: true, action: 'accept_suggestion' }, 'Sending your answer on'],
];

describe('the Undo headline says what was chosen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
    setUndoWindowForTest(null); // the real 10 s window, which the suite's setup shortens
    useGateStore.setState({ gates: {} });
    useGateActionStore.setState({ byGate: {} });
    useUndoQueue.setState({ pending: [], results: [] });
    vi.spyOn(client.api, 'confirmGate').mockResolvedValue({ status: 'ok' } as never);
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setUndoWindowForTest(0); });

  it.each(CHOICES)('%s: the headline and the announcement use its own verb, never "Approving" unless it approves', async (_name, decision, verb) => {
    const done = commitGateDecision(RUN, decision as never);
    const p = useUndoQueue.getState().pending[0]!;
    expect(headlineVerb(p)).toBe(verb);
    expect(undoHeadline(p, p.queuedAt)).toMatch(new RegExp(`^${verb}\\b`, 'u'));
    expect(undoAnnouncement(p)).toMatch(new RegExp(`^${verb}\\b`, 'u'));
    if (verb !== 'Approving') expect(undoHeadline(p, p.queuedAt)).not.toMatch(/Approving/u);
    // The window, the send timing and the answer are exactly as before.
    expect(UNDO_WINDOW_MS).toBe(10_000);
    expect(p.dueAt - p.queuedAt).toBe(UNDO_WINDOW_MS);
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS - 1);
    expect(client.api.confirmGate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(done).resolves.toBe('sent');
    expect(client.api.confirmGate).toHaveBeenCalledTimes(1);
    expect(client.api.confirmGate).toHaveBeenCalledWith(RUN, decision);
  });

  it('uses the listed retry intent for Undo and the receipt while sending a plain approval', async () => {
    const [retry, noted] = choicesForAction({ action: 'approve', intent: 'retry', note: 'optional' }, String);
    if (!retry?.decision || !retry.says) throw new Error('Missing retry choice or intent');
    expect(retry.label).toBe('Retry this step');
    expect(noted?.says).toBe('retry');
    expect(choicesForAction({ action: 'approve', intent: 'continue', note: 'none' }, String)[0]?.says).toBeUndefined();
    const done = commitGateDecision(RUN, retry.decision, { says: retry.says });
    const pending = useUndoQueue.getState().pending[0]!;
    expect(headlineVerb(pending)).toBe('Retrying this step on');
    expect(pending.preview).toContain('step runs again on the same helper');
    expect(undoAnnouncement(pending)).toContain('Retrying this step');
    expect(decisionSent(retry.decision, 'the proposal', retry.says)).toBe('Retried this step on the proposal.');
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS - 1);
    expect(client.api.confirmGate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(done).resolves.toBe('sent');
    expect(client.api.confirmGate).toHaveBeenCalledExactlyOnceWith(RUN, { approve: true });
  });

  it('describes a fresh QE review as a request through the countdown and receipt', async () => {
    const decision = { approve: true, action: 'retry_qe' } as const;
    const done = commitGateDecision(RUN, decision);
    const p = useUndoQueue.getState().pending[0]!;
    expect(p.preview).toBe('A new reviewer session checks fresh evidence. QE must still pass.');
    await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS);
    await expect(done).resolves.toBe('sent');
    expect(useUndoQueue.getState().results).toMatchObject([{ kind: 'sent', text: 'Requested a fresh QE check on this run.' }]);
  });

  it('a batch of retries says how many, with the same verb', () => {
    const p = { id: 1, verb: 'approve', action: 'retry', keys: [], origin: null, runIds: ['a', 'b', 'c'], label: null, amend: null, preview: '', queuedAt: 0, dueAt: 8_000 } as PendingDecision;
    expect(undoHeadline(p, 0)).toBe('Retrying this step on 3 gates in 8 s');
  });

  it('nothing is queued before the person acts: the headline exists only for a queued decision', () => {
    expect(useUndoQueue.getState().pending).toEqual([]);
  });

  it('the notice after sending follows the chosen action too', () => {
    expect(decisionSent({ approve: true, action: 'retry' } as never, '\u201cFix it\u201d')).toBe('Retried this step on \u201cFix it\u201d.');
    expect(decisionSent({ approve: false, action: 'request_changes' } as never, '\u201cFix it\u201d')).toBe('Sent back \u201cFix it\u201d.');
    expect(decisionSent({ approve: true } as never, '\u201cFix it\u201d')).toBe('Approved \u201cFix it\u201d.');
    expect(decisionSent({ approve: true, action: 'retry_rules' } as never, '\u201cFix it\u201d')).toMatch(/^Asked for the rule check again/u);
  });
});
