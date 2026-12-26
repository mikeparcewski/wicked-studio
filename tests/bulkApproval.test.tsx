import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView, WorkUnit } from '../src/api/types.js';
import type { NeedRow } from '../src/board/needsYou.js';

/**
 * "Approve all" and "Reject all" answer ordinary approvals only, recognized as such. A delivery, a plan, a team pause, an
 * escalation, a retry, and any gate of a kind that is unknown or was not read keeps its own card: it is not in the group,
 * not in the button's number, and never sent, also when it turns into one during the undo window or before a retry.
 * `confirmGate` is a fake throughout: nothing here delivers.
 */
vi.mock('../src/api/client.js', async (orig) => {
  const real = await orig<typeof import('../src/api/client.js')>();
  return { ...real, api: { ...real.api, confirmGate: vi.fn(), getRunEvents: vi.fn() } };
});
const { api } = await import('../src/api/client.js');
const { groupAnswerable, retryBatchOne, runBatchDecision, useBatchGateStore } = await import('../src/board/batchGates.js');
const { decideGate, sendGateDecision, useGateActionStore } = await import('../src/board/gateActions.js');
const { noteRunsKnown, resetHydrationScopeForTest } = await import('../src/board/hydrationScope.js');
const { needsYouRows } = await import('../src/board/needsYou.js');
const { resetDecisionsForTest, undoDecision, UNDO_WINDOW_MS, setUndoWindowForTest, useUndoQueue } = await import('../src/board/undoQueue.js');
const { NeedsQueueSurface } = await import('../src/components/NeedsYouQueue.js');
const { ApprovalGroupActions } = await import('../src/components/desk/ApprovalGroupActions.js');
const { QuestionRow } = await import('../src/components/desk/QuestionRow.js');
const { useRunEventStore } = await import('../src/store/events.js');
const { useGateStore } = await import('../src/store/gates.js');

const NOW = Date.UTC(2026, 10, 25, 12);
const confirmGate = vi.mocked(api.confirmGate);
type Gate = Parameters<ReturnType<typeof useGateStore.getState>['setGate']>[0];
const base = (runId: string, over: Partial<Gate> = {}): Gate => ({ runId, ord: 2, prompt: 'Go on?', lifecycle: 'open', receivedAt: NOW - 1000, gateKind: 'def', ...over });
const DELIVER = { gateKind: 'deliver', prompt: 'deliver: push the run branch and open a PR on origin — confirm to deliver, reject to keep it local' };
const PLAN = { gateKind: 'plan_approval', prompt: 'Approve plan rev 2 before unit 2 runs: build → review.' };
const TEAM = { gateKind: 'team_dispute', prompt: 'The team disagrees.' };
const view = (id: string, units: unknown[] = []): SessionView => ({ session: { id, status: 'awaiting_human', problem: `Job ${id}`, archived_at: null, unit_ix: 0, clis: [] }, units } as unknown as SessionView);
const rowsOf = (views: SessionView[]): NeedRow[] => needsYouRows({ runs: views, gates: useGateStore.getState().gates, failedAt: {}, attachedAt: {}, projectIds: {}, chats: [], repos: [], campaigns: [], now: NOW });
const settle = async (ms = 0): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const sent = (): string[] => confirmGate.mock.calls.map(([id]) => id);

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW); setUndoWindowForTest(null);
  resetDecisionsForTest(); resetHydrationScopeForTest();
  confirmGate.mockReset().mockResolvedValue({ status: 'resumed' } as never);
  vi.mocked(api.getRunEvents).mockReset().mockResolvedValue({ events: [] } as never);
  useRunEventStore.setState({ byRun: {} });
  useGateStore.setState({ gates: {}, approaching: {} });
  useGateActionStore.setState({ byGate: {} });
  useBatchGateStore.setState({ selected: [], shown: {}, running: false, queued: false, done: 0, total: 0, failures: [], lastDecision: null });
});
afterEach(() => { cleanup(); resetDecisionsForTest(); vi.useRealTimers(); });

describe('which gates a group may answer', () => {
  it.each([
    ['a delivery', DELIVER], ['a delivery with no kind on it', { prompt: DELIVER.prompt, gateKind: undefined }], ['a delivery’s words under another kind', { prompt: 'Approve delivery before unit 3 runs.' }],
    ['a plan', PLAN], ['a team pause', TEAM], ['a team transport pause', { gateKind: 'team_transport' }], ['an escalation', { gateKind: 'escalation' }],
    ['a failed review', { prompt: 'Unit 2 verdict is NOT PASS: approve to retry' }], ['the last step', { gateKind: 'terminal' }], ['a kind nobody told studio about', { gateKind: 'merge' }],
    ['a gate read without a kind', { gateKind: undefined }], ['free text', { choices: null }], ['its own answers', { choices: ['approve', 'request_changes', 'reject'] }],
    ['a listed retry', { actions: [{ action: 'approve', intent: 'retry', note: 'optional' }, { action: 'reject', intent: 'stop', note: 'none' }] }],
    ['a listed delivery', { actions: [{ action: 'approve', intent: 'deliver', note: 'none' }, { action: 'reject', intent: 'stop', note: 'none' }] }],
    ['no listed way to say no', { actions: [{ action: 'approve', intent: 'continue', note: 'none' }] }],
  ] as ReadonlyArray<readonly [string, Record<string, unknown>]>)('not %s', (_name, over) => {
    const g = base('r', over as Partial<Gate>);
    if (over['gateKind'] === undefined && 'gateKind' in over) delete g.gateKind;
    expect(groupAnswerable(g)).toBe(false);
  });

  const LISTED = [{ action: 'approve', intent: 'continue', note: 'optional' }, { action: 'reject', intent: 'stop', note: 'none' }] as const;
  const kindless = (over: Partial<Gate> = {}): Gate => { const g = base('r', { actions: [...LISTED], ...over }); delete g.gateKind; return g; };
  const opened = (gateKind: string | null): void => useRunEventStore.setState({ byRun: { r: [{ type: 'awaitingHuman', session: 'r', ord: 2, prompt: 'Go on?', ...(gateKind !== null ? { gateKind } : {}) }] as never } });

  it('not a gate whose kind nobody named, whatever it lists', () => {
    expect(groupAnswerable(kindless())).toBe(false);
    opened(null);
    expect(groupAnswerable(kindless())).toBe(false);
  });

  it('not a gate the log calls a plan, nor one whose log and read disagree or whose frame names no kind', () => {
    opened('plan_approval');
    expect(groupAnswerable(kindless())).toBe(false);
    expect(groupAnswerable(base('r'))).toBe(false);
    opened('run_level');
    expect(groupAnswerable(base('r'))).toBe(false);
    opened(null);
    expect(groupAnswerable(base('r'))).toBe(false);
  });

  it.each(['Unit 2 failed its deterministic floor (repo_checks): 3 tests failed. Confirm to retry the phase.', 'Unit 2 failed and triage escalated'])('not an escalation by its own words, before any log is read: %s', (prompt) => {
    expect(groupAnswerable(base('r', { prompt }))).toBe(false);
    const rows = rowsOf([view('r')]);
    expect(rows[0]?.groupKey).toBeUndefined();
    useGateStore.getState().setGate(base('r', { prompt }));
    expect(rowsOf([view('r')])[0]?.groupKey).toBeUndefined();
  });

  it('an ordinary one, by the kind its read or its log names; never when the step is the delivery', () => {
    expect(groupAnswerable(base('r'))).toBe(true);
    expect(groupAnswerable(base('r', { gateKind: 'run_level' }))).toBe(true);
    expect(groupAnswerable(base('r', { actions: [...LISTED] }))).toBe(true);
    opened('def');
    expect(groupAnswerable(base('r'))).toBe(true);
    expect(groupAnswerable(kindless())).toBe(true);
    const unit = { id: 'r:deliver', session_id: 'r', ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' } as unknown as WorkUnit;
    noteRunsKnown([view('r', [unit])]);
    expect(groupAnswerable(base('r'))).toBe(false);
  });
});

describe('a mixed list: ordinary, delivery, plan and team pause', () => {
  const views = ['ok1', 'ok2', 'ship', 'plan', 'team'].map((id) => view(id));
  beforeEach(() => {
    for (const [id, over] of [['ok1', {}], ['ok2', {}], ['ship', DELIVER], ['plan', PLAN], ['team', TEAM]] as const) useGateStore.getState().setGate(base(id, over));
  });

  it.each([['need-group-approve-all', 'Approve all 2', true], ['need-group-reject-all', 'Reject all 2', false]] as const)('%s counts and sends the ordinary two; the others keep their rows', async (button, label, approve) => {
    render(<NeedsQueueSurface rows={rowsOf(views)} runs={views} navigate={() => {}} now={NOW} />);
    const keys = screen.getAllByTestId('need-row').map((r) => r.getAttribute('data-key'));
    expect(keys).toEqual(expect.arrayContaining(['group:approval', 'gate:ship', 'gate:plan', 'gate:team']));
    expect(screen.getByTestId(button).textContent).toBe(label);
    fireEvent.click(screen.getByTestId(button));
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent().sort()).toEqual(['ok1', 'ok2']);
    expect(confirmGate.mock.calls.every(([, d]) => d.approve === approve)).toBe(true);
  });

  it('handed the whole mixed group, the bar still counts and sends one', async () => {
    render(<ApprovalGroupActions runIds={['ok1', 'ship', 'plan', 'team']} label="Approve all 4" navigate={() => {}} />);
    expect(screen.getByTestId('need-group-approve-all').textContent).toBe('Approve 1 eligible');
    expect(screen.getByTestId('need-group-review').textContent).toBe('Review first of 3');
    fireEvent.click(screen.getByTestId('need-group-approve-all'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
  });

  it('a caller that passes a delivery anyway sends nothing at all', async () => {
    await runBatchDecision({ approve: true }, [useGateStore.getState().gates['ok1']!, useGateStore.getState().gates['ship']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual([]);
  });

  it('a member answered on its own leaves the number', async () => {
    render(<ApprovalGroupActions runIds={['ok1', 'ok2']} label="Approve all 2" navigate={() => {}} />);
    act(() => { void decideGate('ok1', { approve: true }); });
    expect(screen.getByTestId('need-group-approve-all').textContent).toBe('Approve all 1');
    undoDecision(useUndoQueue.getState().pending[0]!.id);
  });

  it('checked again at the fan-out and on a retry: a gate that became a delivery is not sent', async () => {
    confirmGate.mockImplementation(async (id: string) => {
      // While the first member is on its way, the second one's gate is replaced by a delivery.
      if (id === 'ok1') useGateStore.getState().setGate(base('ok2', DELIVER));
      return { status: 'resumed' } as never;
    });
    void runBatchDecision({ approve: true }, [useGateStore.getState().gates['ok1']!, useGateStore.getState().gates['ok2']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
    expect(useBatchGateStore.getState().failures.map((f) => f.runId)).toEqual(['ok2']);
    await act(async () => { await retryBatchOne('ok2'); });
    expect(sent()).toEqual(['ok1']);
  });

  it.each([
    ['a gate no read names, a plan in its own frame', { kindless: true, frame: 'plan_approval' }],
    ['an escalation by its own words', { prompt: 'Unit 2 failed its deterministic floor (repo_checks): 3 tests failed. Confirm to retry the phase.' }],
  ] as ReadonlyArray<readonly [string, { kindless?: boolean; frame?: string; prompt?: string }]>)('%s: not taken, not sent after it turned into one, not on a retry; the ordinary one beside it goes', async (_name, o) => {
    const LISTED = [{ action: 'approve', intent: 'continue', note: 'optional' }, { action: 'reject', intent: 'stop', note: 'none' }] as const;
    const gates = (): Record<string, Gate> => useGateStore.getState().gates;
    const turn = (): void => {
      const g = base('ok2', { actions: [...LISTED], ...(o.prompt !== undefined ? { prompt: o.prompt } : {}) });
      if (o.kindless === true) delete g.gateKind;
      if (o.frame !== undefined) useRunEventStore.setState({ byRun: { ok2: [{ type: 'awaitingHuman', session: 'ok2', ord: 2, prompt: g.prompt, gateKind: o.frame }] as never } });
      useGateStore.getState().setGate(g);
    };
    const back = (): void => { useRunEventStore.setState({ byRun: {} }); useGateStore.getState().setGate(base('ok2')); };
    turn();
    for (const approve of [true, false]) { void runBatchDecision({ approve }, [gates()['ok1']!, gates()['ok2']!]); await settle(UNDO_WINDOW_MS + 50); }
    expect(sent()).toEqual([]);
    back();
    confirmGate.mockImplementation(async (id: string) => { if (id === 'ok1') turn(); return { status: 'resumed' } as never; });
    void runBatchDecision({ approve: true }, [gates()['ok1']!, gates()['ok2']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
    back();
    confirmGate.mockReset().mockRejectedValue(new Error('down'));
    useBatchGateStore.setState({ selected: [], shown: {}, failures: [] });
    void runBatchDecision({ approve: true }, [gates()['ok2']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok2']);
    turn();
    await act(async () => { await retryBatchOne('ok2'); });
    expect(sent()).toEqual(['ok2']);
    // Ordinary again: the retry answers it.
    back();
    await act(async () => { await retryBatchOne('ok2'); });
    expect(sent()).toEqual(['ok2', 'ok2']);
  });

  it('the same gate, now known to retry or deliver, is not sent at the fan-out or on a retry', async () => {
    const special = (intent: string): void => useGateStore.getState().setGate(base('ok2', { actions: [{ action: 'approve', intent, note: 'none' }, { action: 'reject', intent: 'stop', note: 'none' }] }));
    confirmGate.mockImplementation(async (id: string) => { if (id === 'ok1') special('deliver'); return { status: 'resumed' } as never; });
    void runBatchDecision({ approve: true }, [useGateStore.getState().gates['ok1']!, useGateStore.getState().gates['ok2']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
    // Sent once and refused by the service; before the retry the same gate turns out to be a step that runs again.
    confirmGate.mockReset().mockRejectedValue(new Error('down'));
    useBatchGateStore.setState({ selected: [], shown: {}, failures: [] });
    useGateStore.getState().setGate(base('ok2'));
    void runBatchDecision({ approve: true }, [useGateStore.getState().gates['ok2']!]);
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok2']);
    special('retry');
    await act(async () => { await retryBatchOne('ok2'); });
    expect(sent()).toEqual(['ok2']);
  });
});

describe('a job of the group that asks again (studio#1662)', () => {
  const setGate = (g: Gate): void => { act(() => { useGateStore.getState().setGate(g); }); };
  const bar = (ids: string[]): React.ReactElement => <ApprovalGroupActions runIds={ids} label={`Approve all ${ids.length}`} navigate={() => {}} />;
  beforeEach(() => { for (const id of ['ok1', 'ok2']) useGateStore.getState().setGate(base(id)); });

  it.each(['stays in the list', 'leaves the list'])('joins as a normal member once its first question is gone, when the job %s meanwhile', async (how) => {
    const shown = render(bar(['ok1', 'ok2']));
    act(() => { useGateStore.getState().clearGate('ok2'); });
    if (how === 'leaves the list') shown.rerender(bar(['ok1']));
    setGate(base('ok2', { ord: 3, prompt: 'And now?', receivedAt: NOW }));
    shown.rerender(bar(['ok1', 'ok2']));
    expect(screen.queryByTestId('need-group-review')).toBeNull();
    expect(screen.getByTestId('need-group-approve-all').textContent).toBe('Approve all 2');
    fireEvent.click(screen.getByTestId('need-group-approve-all'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent().sort()).toEqual(['ok1', 'ok2']);
    expect(confirmGate.mock.calls.find(([id]) => id === 'ok2')?.[1]).toMatchObject({ approve: true, ord: 3 });
  });

  it.each([false, true])('replaced with no gap, it goes to separate review and is not sent (out of the list for a moment: %s)', async (out) => {
    const shown = render(bar(['ok1', 'ok2']));
    if (out) shown.rerender(bar(['ok1']));
    setGate(base('ok2', { ord: 3, prompt: 'And now?', receivedAt: NOW }));
    if (out) shown.rerender(bar(['ok1', 'ok2']));
    expect(screen.getByTestId('need-group-review').textContent).toBe('Review separately');
    fireEvent.click(screen.getByTestId('need-group-approve-all'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
  });

  it.each([['a delivery', DELIVER], ['a plan', PLAN], ['a kind nobody knows', { gateKind: 'merge' }]] as const)('a second question that is %s never joins', async (_name, over) => {
    render(bar(['ok1', 'ok2']));
    act(() => { useGateStore.getState().clearGate('ok2'); });
    setGate(base('ok2', { ord: 3, receivedAt: NOW, ...over }));
    fireEvent.click(screen.getByTestId('need-group-approve-all'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(sent()).toEqual(['ok1']);
  });
});

describe('words handed back belong to the opening they were written for', () => {
  const row = (): React.ReactElement => <QuestionRow runId="r1" units={[]} openPath="/s/r1#gate" openLabel="Open" onOpen={() => {}} />;
  const reject = async (): Promise<HTMLInputElement> => {
    fireEvent.click(screen.getByTestId('need-answer')); await settle();
    fireEvent.click(screen.getAllByTestId('need-choice').find((c) => c.getAttribute('data-choice') === 'reject')!);
    return screen.getByTestId('need-choice-reason') as HTMLInputElement;
  };
  const submit = (box: HTMLInputElement, words: string): void => { fireEvent.change(box, { target: { value: words } }); fireEvent.keyDown(box, { key: 'Enter' }); };

  it.each(['cancelled by the replacement', 'undone, then replaced'])('a submitted reason %s never reaches the next opening', async (how) => {
    useGateStore.getState().setGate(base('r1', { gateSeq: 8 }));
    render(row());
    submit(await reject(), 'wrong for opening 8');
    if (how.startsWith('undone')) act(() => { undoDecision(useUndoQueue.getState().pending[0]!.id); });
    act(() => { useGateStore.getState().setGate(base('r1', { gateSeq: 9 })); });
    await settle();
    expect((await reject()).value).toBe('');
    fireEvent.keyDown(screen.getByTestId('need-choice-reason'), { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate.mock.calls).toEqual([['r1', { approve: false, ord: 2, gateSeq: 9 }]]);
  });

  it('Undo on the same opening still gives the reason back, also after a read that only adds its number', async () => {
    useGateStore.getState().setGate(base('r1'));
    render(row());
    submit(await reject(), 'needs the numbers');
    act(() => { undoDecision(useUndoQueue.getState().pending[0]!.id); });
    act(() => { useGateStore.getState().setGate(base('r1', { gateSeq: 8 })); });
    await settle();
    expect((await reject()).value).toBe('needs the numbers');
  });

  it('a group’s submitted reason is not offered to a group with another member or opening', async () => {
    const bar = (ids: string[]): React.ReactElement => <ApprovalGroupActions runIds={ids} label="Approve all" navigate={() => {}} />;
    for (const id of ['a', 'b', 'c']) useGateStore.getState().setGate(base(id, { gateSeq: 1 }));
    const first = render(bar(['a', 'b']));
    const write = (): void => {
      fireEvent.click(screen.getByTestId('need-group-reject'));
      submit(screen.getByTestId('need-group-reject-reason') as HTMLInputElement, 'about a and b');
      act(() => { undoDecision(useUndoQueue.getState().pending[0]!.id); });
    };
    write();
    fireEvent.click(screen.getByTestId('need-group-reject'));
    expect((screen.getByTestId('need-group-reject-reason') as HTMLInputElement).value).toBe('about a and b');
    fireEvent.keyDown(screen.getByTestId('need-group-reject-reason'), { key: 'Escape' });
    write();
    first.rerender(bar(['a', 'c']));
    fireEvent.click(screen.getByTestId('need-group-reject'));
    expect((screen.getByTestId('need-group-reject-reason') as HTMLInputElement).value).toBe('');
    first.unmount();
    render(bar(['a', 'b']));
    write();
    act(() => { useGateStore.getState().setGate(base('b', { gateSeq: 2 })); });
    cleanup();
    render(bar(['a', 'b']));
    fireEvent.click(screen.getByTestId('need-group-reject'));
    expect((screen.getByTestId('need-group-reject-reason') as HTMLInputElement).value).toBe('');
  });
});

describe('an answer that lands late', () => {
  it('leaves a replacement at the same step and time open, with no receipt of the old answer', async () => {
    useGateStore.getState().setGate(base('r1'));
    void decideGate('r1', { approve: true });
    // The opening's number is learned during the window.
    useGateStore.getState().setGate(base('r1', { gateSeq: 7 }));
    let land: () => void = () => undefined;
    confirmGate.mockImplementation(() => new Promise((resolve) => { land = () => resolve({ status: 'resumed' } as never); }));
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).toHaveBeenCalledWith('r1', { approve: true, ord: 2, gateSeq: 7 });
    useGateStore.getState().setGate(base('r1', { gateSeq: 8 }));
    land(); await settle();
    expect(useGateStore.getState().gates['r1']?.gateSeq).toBe(8);
    expect(useGateActionStore.getState().byGate['r1']).toMatchObject({ answered: null, busy: false, receipt: null });
  });

  it('the plain case still clears its own gate', async () => {
    useGateStore.getState().setGate(base('r1', { gateSeq: 7 }));
    expect(await sendGateDecision('r1', { approve: true, ord: 2 }, { ord: 2 })).toBeNull();
    expect(useGateStore.getState().gates['r1']).toBeUndefined();
    expect(useGateActionStore.getState().byGate['r1']?.answered).toBe('approved');
  });
});
