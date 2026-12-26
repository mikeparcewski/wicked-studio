import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent, GateInfo, SessionView } from '../src/api/types.js';

/**
 * A ranked crew's decisions, answered in their row, on the Desk's ranked page and in the chat alike: only when the gate
 * this page holds is provably the one crew lists; only an ordinary decision; the row leaves with the answer and comes
 * back on Undo or a refusal. Every case runs on both surfaces. `confirmGate` is a fake.
 *
 * The two clocks are crew's: a gate read from crew's record carries the row's arrival (the list's `waitedSince`); one
 * served from its live cache carries the frame's time, a moment apart (crew `gate-cache.ts` `observedAt`,
 * `routes.ts` `recordedOpenGate` / the /system `openByRun`).
 */
vi.mock('recharts', () => Object.fromEntries(['Area', 'AreaChart', 'Bar', 'BarChart', 'CartesianGrid', 'Cell', 'Pie', 'PieChart', 'ResponsiveContainer', 'Tooltip', 'XAxis', 'YAxis'].map((key) => [key, () => null])));
vi.mock('../src/api/client.js', async (orig) => {
  const real = await orig<typeof import('../src/api/client.js')>();
  return { ...real, api: { ...real.api, confirmGate: vi.fn(), getRunEvents: vi.fn(), getUnitOutput: vi.fn(), getGate: vi.fn(), getHealth: () => new Promise(() => undefined), getRoster: vi.fn(async () => ({ roster: [] })) } };
});
vi.mock('../src/store/systemSnapshot.js', async (orig) => {
  const real = await orig<typeof import('../src/store/systemSnapshot.js')>();
  return { ...real, useSystemPoll: () => undefined };
});
const { api, ApiError } = await import('../src/api/client.js');
const { normalizeSnapshot } = await import('../src/api/system.js');
const { noteRunsKnown, resetHydrationScopeForTest } = await import('../src/board/hydrationScope.js');
const { useGateActionStore } = await import('../src/board/gateActions.js');
const { resetDecisionsForTest, setUndoWindowForTest, UNDO_WINDOW_MS, useUndoQueue } = await import('../src/board/undoQueue.js');
const { ChatNeeds } = await import('../src/components/chat/ChatNeeds.js');
const { NeedsRanked } = await import('../src/components/desk/NeedsRanked.js');
const { useAnsweredNeeds } = await import('../src/store/answeredNeeds.js');
const { useRunEventStore } = await import('../src/store/events.js');
const { beginGateRead, gateFromInfo, useGateStore } = await import('../src/store/gates.js');
const { resetSystemStore, useSystemStore } = await import('../src/store/systemSnapshot.js');

const NOW = Date.UTC(2026, 10, 25, 12);
const OPENED = NOW - 30 * 60_000;
const iso = (t: number): string => new Date(t).toISOString();
const confirmGate = vi.mocked(api.confirmGate);
const nav = vi.fn();
const refresh = vi.fn(async () => undefined);
const PROMPT = `Go on with the new pricing table? ${'It changes how every plan is billed. '.repeat(12)}End of the request.`;
const LIST: import('../src/api/types.js').GateAction[] = [{ action: 'approve', intent: 'continue', note: 'optional' }, { action: 'request_changes', intent: 'send_back', note: 'required' }, { action: 'reject', intent: 'stop', note: 'none' }];

const unit = (ord: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `r1:s${ord}`, session_id: 'r1', ord, stage: 'build', phase_ref: `s${ord}`, role: 'creator', status: ord < 2 ? 'done' : 'pending', assigned_cli: 'codex', ...over });
let units: Record<string, unknown>[] = [];
const view = (): SessionView => ({ session: { id: 'r1', status: 'awaiting_human', problem: 'Rework the pricing page', archived_at: null, unit_ix: 1, clis: ['codex'], repo_ref: 'shop' }, units } as unknown as SessionView);

interface Wire { gateSeq?: number; kind?: string; prompt?: string; since?: number; interactionId?: string; item?: Record<string, unknown>; checkedAt?: number; tookMs?: number; rows?: unknown[] }
const wire = ({ gateSeq, kind = 'def', prompt = PROMPT, since = OPENED, interactionId = 'ir_1', item = {}, checkedAt = NOW, tookMs = 800, rows }: Wire = {}): never => ({
  ...normalizeSnapshot({
    checkedAt: iso(checkedAt), budgetMs: 8000, tookMs, level: 'yellow', clis: [], infra: [], governance: [], unresolved: [], unresolvedSpend: null, toReview: 0,
    attention: rows ?? [{
      id: 'run:r1', severity: 'yellow', source: 'run', kind: 'prevents', title: 'Rework the pricing page', reason: 'Waiting for your decision', remedy: 'Answer the gate.', blocks: 1, blockedRunIds: ['r1'],
      waitedSince: iso(since), unitsLeft: 1, target: { kind: 'run', runId: 'r1', gateOrd: 2, interactionId }, action: { kind: 'open_gate', label: 'Open the gate' }, ...item,
    }],
    runs: [{ runId: 'r1', title: 'Rework the pricing page', status: 'awaiting_human', liveness: 'waiting_on_you', reason: 'waiting', phase: null, unitOrd: 2, seat: null, lastEventAt: null, evidence: null, quietForMs: null, quietAfterMs: 1, stallAfterMs: 1, createdAt: null,
      gate: { interactionId, ord: 2, kind, prompt: prompt.slice(0, 280), receivedAt: iso(since), ...(gateSeq !== undefined ? { gateSeq } : {}) } }],
  }), ranked: true,
} as never);
/** Crew's answer to `GET /runs/r1/gate`, applied as every gate read is. */
const loaded = (over: Partial<GateInfo> & Record<string, unknown> = {}): void => {
  useGateStore.getState().applyGateRead(beginGateRead('r1'), gateFromInfo({ runId: 'r1', ord: 2, prompt: PROMPT, lifecycle: 'open', receivedAt: iso(OPENED), gateKind: 'def', gateSeq: 4, ...over } as never));
};
const list = (w: Wire = {}, askedAt = NOW): void => useSystemStore.setState({ mode: 'system', health: {}, healthAt: NOW, healthError: null, snapshot: wire(w), snapshotAt: NOW, snapshotAskedAt: askedAt, snapshotError: null });
const settle = async (ms = 0): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const Desk = (): React.ReactElement | null => { const s = useSystemStore((x) => x.snapshot); return s === null ? null : <NeedsRanked snapshot={s} runs={[view()]} needRows={[]} navigate={nav} now={NOW} />; };
const SURFACES = [['the Desk', (): React.ReactElement => <Desk />], ['the chat', (): React.ReactElement => <ChatNeeds navigate={nav} form="full" />]] as const;
const link = (): string | null => screen.getByTestId('needs-item-act').textContent;
const openAnswers = async (): Promise<string[]> => { fireEvent.click(screen.getByTestId('need-answer')); await settle(); return screen.getAllByTestId('need-choice').map((c) => c.getAttribute('data-choice')!); };
const choose = (key: string): void => { fireEvent.click(screen.getAllByTestId('need-choice').find((c) => c.getAttribute('data-choice') === key)!); };

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW); setUndoWindowForTest(null);
  resetDecisionsForTest(); resetSystemStore(); resetHydrationScopeForTest();
  useAnsweredNeeds.setState({ byRun: {} });
  confirmGate.mockReset().mockResolvedValue({ status: 'resumed' } as never);
  vi.mocked(api.getRunEvents).mockReset().mockResolvedValue({ events: [] } as never);
  vi.mocked(api.getUnitOutput).mockReset().mockResolvedValue({ output: Array.from({ length: 9 }, (_, i) => `Result line ${i + 1}`).join('\n') } as never);
  nav.mockReset(); refresh.mockClear();
  units = [unit(1), unit(2)];
  noteRunsKnown([view()]);
  useGateStore.setState({ gates: {}, approaching: {} });
  useGateActionStore.setState({ byGate: {} });
  useRunEventStore.setState({ byRun: { r1: [] as CoreEvent[] } });
  useSystemStore.setState({ refresh });
});
afterEach(() => { cleanup(); resetDecisionsForTest(); vi.useRealTimers(); });

describe.each(SURFACES)('on %s', (_where, surface) => {
  it('offers what the gate allows and sends it bound to the opening shown', async () => {
    list(); loaded({ actions: LIST });
    render(surface()); await settle();
    expect(await openAnswers()).toEqual(['approve', 'send-back', 'reject']);
    choose('approve');
    expect(confirmGate).not.toHaveBeenCalled();
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate.mock.calls).toEqual([['r1', { approve: true, ord: 2, gateSeq: 4 }]]);
  });

  it('Send back needs words; Stop takes none', async () => {
    list(); loaded({ actions: LIST });
    render(surface()); await settle();
    await openAnswers();
    choose('send-back');
    const box = screen.getByTestId('need-choice-reason');
    fireEvent.keyDown(box, { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: 'keep the yearly plan' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate.mock.calls[0]).toEqual(['r1', { approve: false, action: 'request_changes', amend: 'keep the yearly plan', ord: 2, gateSeq: 4 }]);
  });

  it('a crew without the list: approve, or reject with a reason', async () => {
    list(); loaded();
    render(surface()); await settle();
    expect(await openAnswers()).toEqual(['approve', 'reject']);
    choose('reject');
    fireEvent.change(screen.getByTestId('need-choice-reason'), { target: { value: 'too risky' } });
    fireEvent.keyDown(screen.getByTestId('need-choice-reason'), { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate.mock.calls[0]).toEqual(['r1', { approve: false, amend: 'too risky', ord: 2, gateSeq: 4 }]);
  });

  it.each([
    ['the gate was never read', {}, null],
    ['a live frame alone', {}, 'live'],
    ['another step', {}, { ord: 3 }],
    ['other words', {}, { prompt: 'Something else?' }],
    ['another kind', {}, { gateKind: 'run_level' }],
    ['asked again later, same words', {}, { receivedAt: iso(OPENED + 60_000) }],
    ['a moment apart, and only the loaded gate has an opening number', {}, { receivedAt: iso(OPENED + 40), gateSeq: 7 }],
    ['a moment apart, and only the list has one', { gateSeq: 7 }, { receivedAt: iso(OPENED + 40), gateSeq: undefined }],
    ['another opening number, a moment apart', { gateSeq: 8 }, { receivedAt: iso(OPENED + 40), gateSeq: 7 }],
    ['another opening number at the same time', { gateSeq: 8 }, { gateSeq: 7 }],
    ['the list’s row names another interaction than its item', { item: { target: { kind: 'run', runId: 'r1', gateOrd: 2, interactionId: 'ir_0' } } }, {}],
    ['a cause that holds two jobs', { item: { blockedRunIds: ['r1', 'r2'], blocks: 2 } }, {}],
    ['another cause on the same job', { item: { id: 'judge:r1' } }, {}],
  ] as const)('not provably the same (%s): only the link', async (_name, w, gate) => {
    list(w as Wire);
    if (gate === 'live') useGateStore.getState().ingest({ type: 'awaitingHuman', session: 'r1', ord: 2, prompt: PROMPT, gateKind: 'def', gateSeq: 4 } as never);
    else if (gate !== null) loaded(gate as never);
    render(surface()); await settle();
    expect(screen.queryByTestId('need-answer')).toBeNull();
    expect(link()).toBeTruthy();
    fireEvent.click(screen.getByTestId('needs-item-act'));
    expect(nav).toHaveBeenCalled();
  });

  it('crew’s live cache stamps the frame’s time: the same opening number in both reads proves it is the same one', async () => {
    list({ gateSeq: 4 }); loaded({ receivedAt: iso(OPENED + 40) });
    render(surface()); await settle();
    expect(screen.getByTestId('need-answer')).toBeTruthy();
  });

  it.each([
    ['a plan', { gateKind: 'plan_approval', prompt: 'Approve plan rev 2 before unit 2 runs: build → review.' }, 'Read the plan first'],
    ['a delivery', { gateKind: 'deliver', prompt: 'deliver: push the run branch' }, 'It hands the work over'],
    ['an escalation', { gateKind: 'escalation', prompt: 'The step failed twice.' }, 'Look at the evidence first'],
    ['a team pause', { gateKind: 'team_dispute', prompt: 'They disagree.' }, 'The team paused'],
    ['a listed retry', { actions: [{ action: 'approve', intent: 'retry', note: 'optional' }, { action: 'reject', intent: 'stop', note: 'none' }] }, 'It has its own choices'],
    ['nothing to answer now', { actions: [] }, 'It takes no answer right now'],
    ['a kind nobody told studio about', { gateKind: 'merge' }, null],
  ] as const)('%s is opened, and the row says why', async (_name, over, why) => {
    const g = { prompt: PROMPT, gateKind: 'def', ...over } as { prompt: string; gateKind: string };
    list({ kind: g.gateKind, prompt: g.prompt }); loaded(over as never);
    render(surface()); await settle();
    expect(screen.queryByTestId('need-answer')).toBeNull();
    expect(screen.queryByTestId('needs-item-why')?.textContent ?? null).toBe(why);
    expect(link()).toBeTruthy();
  });

  it('a delivery step under an ordinary kind, and a log that is not read, are not answered here', async () => {
    units = [unit(1), unit(2, { id: 'r1:deliver', phase_ref: 'deliver', role: 'neutral' })];
    noteRunsKnown([view()]);
    list(); loaded();
    const first = render(surface()); await settle();
    expect(screen.queryByTestId('need-answer')).toBeNull();
    first.unmount();
    units = [unit(1), unit(2)]; noteRunsKnown([view()]);
    vi.mocked(api.getRunEvents).mockRejectedValue(new Error('down'));
    useRunEventStore.setState({ byRun: {} });
    render(surface()); await settle();
    expect(screen.queryByTestId('need-answer')).toBeNull();
  });

  it('the row leaves with the answer, Undo brings it back, and nothing was sent', async () => {
    list(); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve'); await settle();
    expect(screen.queryByTestId('needs-item')).toBeNull();
    expect(screen.getAllByTestId('inline-undo')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('inline-undo-button')); await settle();
    expect(screen.getByTestId('needs-item')).toBeTruthy();
    expect(screen.getByTestId('need-answer')).toBeTruthy();
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
  });

  it('a refused answer brings the row back with the reason said once', async () => {
    confirmGate.mockRejectedValueOnce(new ApiError(409, 'The checks are still running.', { error: 'x' } as never));
    list(); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve');
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('needs-item')).toBeTruthy();
    expect(screen.getAllByTestId('inline-undo-result')).toHaveLength(1);
  });

  it('once sent it stays away from an older list and shows again when crew, asked later, still lists it; the list is read at once', async () => {
    list(); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve');
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith({ force: true });
    // A list asked for before the answer landed.
    act(() => list({}, NOW + 5));
    expect(screen.queryByTestId('needs-item')).toBeNull();
    act(() => list({}, Date.now() + 1_000));
    expect(screen.getByTestId('needs-item')).toBeTruthy();
    expect(screen.queryByTestId('need-answer')).toBeNull();
  });

  it.each([
    ['id', { item: { id: 'judge:r1' } }], ['interaction', { interactionId: 'ir_2' }], ['step', { item: { target: { kind: 'run', runId: 'r1', gateOrd: 5, interactionId: 'ir_1' } } }], ['opening number', { gateSeq: 5 }], ['action', { item: { action: { kind: 'open_run', label: 'Open the job' } } }],
  ] as const)('another item of the job that arrived at the same time (%s) stays while the answer is on its way', async (_what, w) => {
    list({ gateSeq: 4 }); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve'); await settle();
    expect(screen.queryByTestId('needs-item')).toBeNull();
    // The refreshed list, crew still naming this item: it stays away.
    act(() => list({ gateSeq: 4 }));
    expect(screen.queryByTestId('needs-item')).toBeNull();
    act(() => list(w as Wire));
    expect(screen.getByTestId('needs-item')).toBeTruthy();
  });

  it('a refused answer keeps the typed words for the same opening, never for a newer one', async () => {
    confirmGate.mockRejectedValue(new ApiError(409, 'The checks are still running.', { error: 'x' } as never));
    const type = async (): Promise<HTMLInputElement> => { await openAnswers(); choose('reject'); return screen.getByTestId('need-choice-reason') as HTMLInputElement; };
    list(); loaded();
    render(surface()); await settle();
    let box = await type();
    fireEvent.change(box, { target: { value: 'too risky' } }); fireEvent.keyDown(box, { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    box = await type();
    expect(box.value).toBe('too risky');
    fireEvent.keyDown(box, { key: 'Enter' });
    await settle(UNDO_WINDOW_MS + 50);
    act(() => { list({ since: OPENED + 60_000 }, Date.now()); loaded({ receivedAt: iso(OPENED + 60_000), gateSeq: 5 }); }); await settle();
    expect((await type()).value).toBe('');
  });

  it('the same job’s next decision is another item, shown at once', async () => {
    list(); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve');
    await settle(UNDO_WINDOW_MS + 50);
    act(() => list({ since: OPENED + 20 * 60_000 }, NOW + 5));
    expect(screen.getByTestId('needs-item')).toBeTruthy();
  });

  it('replaced while its answer waits: not sent, and the row is only a link until crew’s list names the new one', async () => {
    list(); loaded();
    render(surface()); await settle();
    await openAnswers(); choose('approve'); await settle();
    act(() => { useGateStore.getState().ingest({ type: 'awaitingHuman', session: 'r1', ord: 2, prompt: PROMPT, gateKind: 'def', gateSeq: 5 } as never); });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
    expect(screen.getByTestId('needs-item')).toBeTruthy();
    expect(screen.queryByTestId('need-answer')).toBeNull();
  });

  it('an older list (crew’s health read failed) stays, says it may be incomplete, reads again, and answers nothing', async () => {
    list(); loaded();
    render(surface()); await settle();
    act(() => useSystemStore.setState({ healthError: 'down' })); await settle();
    expect(screen.getByTestId('needs-item')).toBeTruthy();
    expect(screen.queryByTestId('need-answer')).toBeNull();
    expect(screen.getByText(/may be incomplete|could not be read/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
    // The old empty list is no promise either.
    act(() => useSystemStore.setState({ snapshot: wire({ rows: [] }) }));
    expect(screen.getByText(/may be incomplete|could not be read/)).toBeTruthy();
    expect(screen.queryByTestId('needs-calm')).toBeNull();
    act(() => list());
    expect(screen.getByTestId('need-answer')).toBeTruthy();
    expect(screen.queryByText(/may be incomplete|could not be read/)).toBeNull();
  });
});

describe('the whole request', () => {
  it.each(SURFACES)('on %s: who asks, for what, cut with Read all in place; so is the work under review', async (_where, surface) => {
    list(); loaded();
    render(surface()); await settle();
    const row = screen.getByTestId('needs-item');
    expect(row.textContent).toContain('Rework the pricing page');
    expect(screen.getByTestId('needs-item-who').textContent).toMatch(/^codex asks:$/i);
    expect(screen.getByTestId('needs-item-text').textContent).not.toContain('End of the request.');
    fireEvent.click(screen.getByTestId('needs-item-read-all'));
    expect(screen.getByTestId('needs-item-text').textContent).toContain('End of the request.');
    await openAnswers(); await settle();
    expect(screen.getByTestId('need-preview-text').textContent).not.toContain('Result line 9');
    fireEvent.click(screen.getByTestId('need-preview-all'));
    expect(screen.getByTestId('need-preview-text').textContent).toContain('Result line 9');
    expect(nav).not.toHaveBeenCalled();
  });
});

describe('the Desk and the chat side by side', () => {
  it('an answer in one takes the row from both, with one Undo', async () => {
    list(); loaded();
    render(<><div data-testid="d"><Desk /></div><div data-testid="c"><ChatNeeds navigate={nav} form="full" /></div></>); await settle();
    expect(screen.getAllByTestId('needs-item')).toHaveLength(2);
    const chat = within(screen.getByTestId('c'));
    fireEvent.click(chat.getByTestId('need-answer')); await settle();
    fireEvent.click(chat.getAllByTestId('need-choice')[0]!); await settle();
    expect(screen.queryAllByTestId('needs-item')).toHaveLength(0);
    expect(screen.getAllByTestId('inline-undo')).toHaveLength(1);
    expect(useUndoQueue.getState().pending).toHaveLength(1);
  });

  it('a chat about the job leaves out its own decision and nothing it shares', async () => {
    const shared = { id: 'base:shop:test', severity: 'red', source: 'run', kind: 'prevents', title: 'shop’s base is red', reason: 'two jobs', remedy: null, blocks: 2, blockedRunIds: ['r1', 'r2'], waitedSince: iso(OPENED), unitsLeft: 1, target: { kind: 'run', runId: 'r1', gateOrd: 2 }, action: { kind: 'open_gate', label: 'Open the fix’s gate' } };
    list(); const own = useSystemStore.getState().snapshot!.attention;
    list({ rows: [shared] });
    useSystemStore.setState((s) => ({ snapshot: { ...s.snapshot!, attention: [...s.snapshot!.attention, ...own] } }));
    render(<ChatNeeds navigate={nav} form="full" excludeRunIds={['r1']} />); await settle();
    expect(screen.getAllByTestId('needs-item').map((x) => x.getAttribute('data-id'))).toEqual(['base:shop:test']);
    expect(screen.getByTestId('chat-needs-title-count').textContent).toBe('1');
  });

  it('a ranked crew whose read failed never becomes the other list', async () => {
    useSystemStore.setState({ mode: 'system', snapshot: null, snapshotError: 'timeout', healthAt: NOW });
    render(<ChatNeeds navigate={nav} form="full" />); await settle();
    expect(screen.getByTestId('chat-needs-partial')).toBeTruthy();
    expect(screen.queryByTestId('need-row')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-needs-retry')); await settle();
    expect(refresh).toHaveBeenCalledWith({ force: true });
  });
});
