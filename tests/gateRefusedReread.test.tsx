/**
 * An answer crew refuses with 409 while the question stays open: the question is read again and its present answers are
 * drawn, with the reason beside them. Nothing is sent again, and the person's words stay.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import { commitGateDecision, commitGateReassign, useGateActionStore } from '../src/board/gateActions.js';
import { flushDecisionsForTest, resetDecisionsForTest, takeRestoredNote, useUndoQueue } from '../src/board/undoQueue.js';
import { GateRow } from '../src/components/session/GateRow.js';
import { publishCoreEvent } from '../src/hooks/eventTap.js';
import { resetGateActionReadsForTest } from '../src/hooks/useGateActions.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { gateFromInfo, useGateStore } from '../src/store/gates.js';
import { makeUnit, makeView } from './factories.js';

const RUN = 'r-reread';
const WHY = 'This job waits for a review by another agent. To let it go on without one, answer its question with that choice; this answer does not do it. Nothing was changed.';
const RETRY = { action: 'approve', intent: 'retry', note: 'optional' };
const STOP = { action: 'reject', intent: 'stop', note: 'optional' };
const RELEASE = { action: 'release_review', intent: 'continue', note: 'none' };
const info = (over: Record<string, unknown> = {}) => ({ runId: RUN, ord: 2, prompt: 'The review did not happen.', gateKind: 'escalation', lifecycle: 'open', receivedAt: '2026-12-28T00:00:00Z', gateSeq: 4, actions: [RETRY, STOP], ...over }) as never;
const now = info({ actions: [RELEASE, STOP] });
const refusal = (code: string | null, error = WHY, status = 409) => new ApiError(status, error, code === null ? { error } : { error, code });
const state = () => useGateActionStore.getState().byGate[RUN];
const listed = () => useGateStore.getState().gates[RUN]?.actions?.map((a) => a.action);

let get: ReturnType<typeof vi.spyOn>;
let post: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetDecisionsForTest(); resetGateActionReadsForTest();
  useCapabilities.setState({ gateActions: true });
  useGateActionStore.setState({ byGate: {} });
  useGateStore.setState({ gates: { [RUN]: gateFromInfo(info()) } });
  get = vi.spyOn(api, 'getGate').mockResolvedValue(now);
  post = vi.spyOn(api, 'confirmGate').mockRejectedValue(refusal('release_needed'));
  vi.spyOn(api, 'getRunEvents').mockResolvedValue({ events: [] } as never);
  vi.spyOn(api, 'getRunDiff').mockResolvedValue({ diff: '', truncated: false } as never);
});
afterEach(() => { cleanup(); resetDecisionsForTest(); vi.restoreAllMocks(); useGateStore.setState({ gates: {} }); useCapabilities.setState({ gateActions: false }); });

const answer = async (decision: object): Promise<string> => {
  const done = commitGateDecision(RUN, decision as never).catch((e: Error) => `refused: ${e.message}`);
  await act(async () => { await flushDecisionsForTest(); });
  const said = await done;
  // The read runs beside the message.
  await act(async () => { await new Promise((ok) => setTimeout(ok, 10)); });
  return said;
};

describe('an answer refused with 409', () => {
  it.each([['release_needed', WHY], ['review_required', 'Another agent must review this.'], ['action_not_offered', 'Not offered.'], [null, 'the engine refused it']])(
    'reads the question again (%s), keeps the reason and sends nothing more', async (code, why) => {
      post.mockRejectedValue(refusal(code, why));
      expect(await answer({ approve: true })).toContain('refused:');
      expect(get).toHaveBeenCalledTimes(1);
      expect(listed()).toEqual(['release_review', 'reject']);
      expect(state()).toMatchObject({ busy: false, queued: false, answered: null });
      expect(state()!.error).toContain(why);
      expect(post).toHaveBeenCalledTimes(1);
    });

  it('keeps the person’s note, also where the question reads differently now', async () => {
    get.mockResolvedValue(info({ actions: [RELEASE, STOP], prompt: 'Another agent’s review is missing.', receivedAt: '2026-12-28T00:05:00Z' }));
    await answer({ approve: true, amend: 'keep the green logo' });
    expect(useUndoQueue.getState().restoredNotes[RUN]).toBe('keep the green logo');
    expect(state()!.error).toContain(WHY);
    expect(listed()).toEqual(['release_review', 'reject']);
  });

  it('does not carry the note or the reason to another step’s question', async () => {
    get.mockResolvedValue(info({ ord: 3, gateSeq: 5, prompt: 'Next?', receivedAt: '2026-12-28T00:05:00Z' }));
    await answer({ approve: true, amend: 'keep the green logo' });
    expect(useUndoQueue.getState().restoredNotes[RUN]).toBeUndefined();
    expect(state()?.error ?? null).toBeNull();
  });

  it('an unchanged question, or a read that fails: as before, the reason on the same answers', async () => {
    get.mockResolvedValue(info());
    await answer({ approve: true });
    expect([listed(), state()!.error]).toEqual([['approve', 'reject'], expect.stringContaining(WHY)]);
    get.mockRejectedValue(new Error('offline'));
    await answer({ approve: true });
    expect([listed(), state()!.error]).toEqual([['approve', 'reject'], expect.stringContaining(WHY)]);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('the reason is told before the read answers, and a box that already took the words is not given them twice', async () => {
    let land!: (v: never) => void;
    get.mockReturnValue(new Promise((ok) => { land = ok; }) as never);
    expect(await answer({ approve: true, amend: 'keep the green logo' })).toContain('refused:');
    expect(state()).toMatchObject({ busy: false, error: expect.stringContaining(WHY) as string });
    expect(takeRestoredNote(RUN)).toBe('keep the green logo');
    await act(async () => { land(info({ actions: [RELEASE, STOP], prompt: 'Another agent’s review is missing.' })); await new Promise((ok) => setTimeout(ok, 10)); });
    expect(listed()).toEqual(['release_review', 'reject']);
    expect(useUndoQueue.getState().restoredNotes[RUN]).toBeUndefined();
  });

  it('any other failure reads nothing', async () => {
    post.mockRejectedValue(refusal(null, 'forbidden', 403));
    await answer({ approve: true });
    expect(get).not.toHaveBeenCalled();
  });

  it('a retry moved to another helper: the same', async () => {
    const move = vi.spyOn(api, 'reassignRun').mockRejectedValue(refusal('release_needed'));
    const done = commitGateReassign(RUN, 'codex', 'Codex').catch(() => 'refused');
    await act(async () => { await flushDecisionsForTest(); });
    expect(await done).toBe('refused');
    await waitFor(() => expect(listed()).toEqual(['release_review', 'reject']));
    expect([move.mock.calls.length, listed(), state()!.error]).toEqual([1, ['release_review', 'reject'], expect.stringContaining(WHY)]);
  });
});

function Row(): React.ReactElement {
  const gate = useGateStore((s) => s.gates[RUN]);
  return <GateRow view={makeView({ id: RUN, status: 'awaiting_human' }, [makeUnit({ ord: 1 }), makeUnit({ ord: 2 })])} gate={gate!} navigate={vi.fn()} />;
}
const keys = () => [...document.querySelectorAll('[data-choice-key]')].map((e) => e.getAttribute('data-choice-key'));

describe('the open question on the page', () => {
  it('draws the answers it takes now, with the reason, after the refusal', async () => {
    render(<Row />);
    await waitFor(() => expect(keys().length).toBeGreaterThan(0));
    const before = keys();
    await answer({ approve: true });
    await waitFor(() => expect(keys()).not.toEqual(before));
    expect(screen.getByTestId('session-gate-error')).toHaveTextContent('waits for a review by another agent');
    expect(before).not.toContain('offer:release_review');
    expect(keys()).toContain('offer:release_review');
  });

  it('a rule switched elsewhere is heard and the question read once; another rule’s notice is not', async () => {
    render(<Row />);
    await waitFor(() => expect(keys().length).toBeGreaterThan(0));
    act(() => publishCoreEvent({ type: 'sharedChanged', kind: 'rule', id: 'POL-1' } as never));
    act(() => publishCoreEvent({ type: 'sharedChanged', kind: 'app' } as never));
    expect(get).not.toHaveBeenCalled();
    act(() => publishCoreEvent({ type: 'sharedChanged', kind: 'rule' } as never));
    await waitFor(() => expect(listed()).toEqual(['release_review', 'reject']));
    expect([get.mock.calls.length, post.mock.calls.length]).toEqual([1, 0]);
    cleanup();
    act(() => publishCoreEvent({ type: 'sharedChanged', kind: 'rule' } as never));
    expect(get).toHaveBeenCalledTimes(1);
  });
});
