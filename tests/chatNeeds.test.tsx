import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import type { NeedRow } from '../src/board/needsYou.js';

/**
 * Needs you in the chat (components/chat/ChatNeeds): the Desk's list, order, moves, requests, undo and refusals, in
 * the page's flow on the start screen and behind one quiet line in a running conversation. Each action is compared
 * with the same action on the Desk's own queue over the same store state.
 */
vi.mock('recharts', () => Object.fromEntries(['Area', 'AreaChart', 'Bar', 'BarChart', 'CartesianGrid', 'Cell', 'Pie', 'PieChart', 'ResponsiveContainer', 'Tooltip', 'XAxis', 'YAxis'].map((key) => [key, () => null])));
vi.mock('../src/api/client.js', async (orig) => {
  const real = await orig<typeof import('../src/api/client.js')>();
  return { ...real, api: { ...real.api, confirmGate: vi.fn(), getRunEvents: vi.fn(), archiveRun: vi.fn(), getUnitOutput: vi.fn(), getHealth: () => new Promise(() => undefined), getRoster: vi.fn(async () => ({ roster: [] })) } };
});
vi.mock('../src/store/systemSnapshot.js', async (orig) => {
  const real = await orig<typeof import('../src/store/systemSnapshot.js')>();
  return { ...real, useSystemPoll: () => undefined };
});

const { api, ApiError } = await import('../src/api/client.js');
const { normalizeSnapshot } = await import('../src/api/system.js');
const { noteRunsKnown, noteRunsRead, registerRunsRefresh, resetHydrationScopeForTest } = await import('../src/board/hydrationScope.js');
const { needsYouRows } = await import('../src/board/needsYou.js');
const { useGateActionStore } = await import('../src/board/gateActions.js');
const { useBatchGateStore } = await import('../src/board/batchGates.js');
const { resetDecisionsForTest, setUndoWindowForTest, UNDO_WINDOW_MS, useUndoQueue } = await import('../src/board/undoQueue.js');
const { parseRoute } = await import('../src/hooks/useRoute.js');
const { ALL_NEEDS_PATH, ChatNeeds, CHAT_NEEDS_SHOWN } = await import('../src/components/chat/ChatNeeds.js');
const { NeedsQueueSurface } = await import('../src/components/NeedsYouQueue.js');
const { NeedsRanked } = await import('../src/components/desk/NeedsRanked.js');
const { useGateStore } = await import('../src/store/gates.js');
const { useNeedsCount } = await import('../src/store/needsCount.js');
const { useFocusLockStore } = await import('../src/store/focusLock.js');
const { useNeedsSources } = await import('../src/store/needsSources.js');
const { resetDeskSnoozes } = await import('../src/store/deskSnoozes.js');
const { resetSystemStore, useSystemStore } = await import('../src/store/systemSnapshot.js');

const NOW = Date.UTC(2026, 10, 25, 12);
const MIN = 60_000;
const confirmGate = vi.mocked(api.confirmGate);
const archiveRun = vi.mocked(api.archiveRun);
const nav = vi.fn();
let puts: Array<{ url: string; body: unknown }>;

const run = (id: string, status: string, extra: Record<string, unknown> = {}): SessionView =>
  ({ session: { id, status, problem: `Job ${id}`, archived_at: null, unit_ix: 0, clis: [], created_at: NOW / 1000 - 9000, ...extra }, units: [] }) as unknown as SessionView;

let runs: SessionView[] = [];
/** What App does with the run list and the gate store: one fold, published. */
function publish(phase: 'loading' | 'complete' | 'partial' = 'complete'): void {
  noteRunsKnown(runs);
  const rows: NeedRow[] = needsYouRows({
    runs, gates: useGateStore.getState().gates, failedAt: {}, attachedAt: {}, projectIds: {}, chats: [], repos: [], campaigns: [], now: NOW,
  });
  useNeedsCount.setState({ phase, count: phase === 'loading' ? null : rows.length, rows });
}
const gate = (runId: string, over: Record<string, unknown> = {}): void =>
  useGateStore.getState().setGate({ runId, ord: 3, prompt: `Approve ${runId}?`, lifecycle: 'open', receivedAt: NOW - 5 * MIN, gateKind: 'def', ...over } as never);
const waiting = (...ids: string[]): void => { runs = [...runs, ...ids.map((id) => run(id, 'awaiting_human'))]; ids.forEach((id) => gate(id)); };
const failed = (n: number): void => { runs = [...runs, ...Array.from({ length: n }, (_, i) => run(`f${i}`, 'failed', { problem: `Broken ${i}`, ended_at: NOW / 1000 - 600 * (i + 1) }))]; };

const Desk = (): React.ReactElement => <NeedsQueueSurface rows={useNeedsCount((s) => s.rows) as NeedRow[]} runs={runs} navigate={nav} now={NOW} />;
const chat = (props: Partial<React.ComponentProps<typeof ChatNeeds>> = {}): React.ReactElement => <ChatNeeds navigate={nav} form="full" {...props} />;
const order = (): Array<string | null> => screen.queryAllByTestId('need-row').map((r) => r.getAttribute('data-key'));
const settle = async (ms = 0): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const answer = async (choice: 'approve' | 'reject'): Promise<void> => {
  fireEvent.click(screen.getByTestId('need-answer'));
  await settle();
  fireEvent.click(screen.getAllByTestId('need-choice').find((c) => c.getAttribute('data-choice') === choice)!);
};
const results = (): string[] => useUndoQueue.getState().results.map((r) => `${r.kind}: ${r.text}`);

beforeEach(() => {
  setUndoWindowForTest(null);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  resetDecisionsForTest(); resetDeskSnoozes(); resetSystemStore(); resetHydrationScopeForTest();
  confirmGate.mockReset().mockResolvedValue({ status: 'resumed' } as never);
  archiveRun.mockReset().mockResolvedValue({} as never);
  vi.mocked(api.getRunEvents).mockReset().mockResolvedValue({ events: [] } as never);
  vi.mocked(api.getUnitOutput).mockReset().mockResolvedValue({ output: '' } as never);
  nav.mockReset(); localStorage.clear();
  puts = []; runs = [];
  useGateStore.setState({ gates: {}, approaching: {} });
  useGateActionStore.setState({ byGate: {} });
  useBatchGateStore.setState({ selected: [], shown: {}, running: false, queued: false, done: 0, total: 0, failures: [], lastDecision: null });
  useNeedsCount.setState({ phase: 'loading', count: null, rows: [] });
  useFocusLockStore.setState({ on: false, pinnedKey: null });
  useSystemStore.setState({ mode: 'fallback' });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const kept = (url: string): unknown => ({ key: decodeURIComponent(url.split('/desk/snoozes/')[1]!), until: new Date(NOW + 60 * MIN).toISOString(), severity: 1000, at: '', by: 'operator' });
    if (init?.method === 'PUT') puts.push({ url, body: JSON.parse(String(init.body)) });
    const body = init?.method === 'PUT' ? kept(url) : { snoozes: puts.map((p) => kept(p.url)) };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); resetDecisionsForTest(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the list is the Desk’s', () => {
  it('the same rows in the same order, at most five, and the rest counted (a group counts its members)', async () => {
    waiting('g1', 'g2'); failed(7); publish();
    const desk = render(<Desk />);
    const theirs = order();
    expect(theirs.length).toBeGreaterThan(CHAT_NEEDS_SHOWN);
    desk.unmount();
    render(chat()); await settle();
    expect(order()).toEqual(theirs.slice(0, CHAT_NEEDS_SHOWN));
    expect(screen.getByTestId('chat-needs-title').textContent).toBe('Needs you9');
    // Shown: the two approvals as one row, and four failures.
    expect(screen.getByTestId('chat-needs-more').textContent).toBe('3 more on the Desk');
    fireEvent.click(screen.getByTestId('chat-needs-desk'));
    // The Desk's inbox page, the whole list (App: panel `needs` is DeskV2's `inbox` view), never the landing's one card.
    expect(nav).toHaveBeenCalledWith('/needs');
    expect(parseRoute(ALL_NEEDS_PATH).panel).toBe('needs');
  });

  it('neither follows nor lets go of the Desk’s “only the most urgent” switch', async () => {
    waiting('g1'); failed(2); publish();
    useFocusLockStore.setState({ on: true, pinnedKey: 'gate:g1' });
    render(chat({ excludeRunIds: ['g1'] })); await settle();
    expect(order()).toHaveLength(2);
    expect(useFocusLockStore.getState()).toMatchObject({ on: true, pinnedKey: 'gate:g1' });
  });

  it('a ranked crew: its list in the ranked page’s order, the same links, never joined with the fold’s rows', async () => {
    const item = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
      id: `run:${id}`, severity: 'red', source: 'run', kind: 'prevents', title: `Item ${id}`, reason: 'held', remedy: null, blocks: 1, blockedRunIds: [id],
      waitedSince: new Date(NOW - 60 * MIN).toISOString(), unitsLeft: 1, target: { kind: 'run', runId: id, gateOrd: 3 }, action: { kind: 'open_gate', label: 'Open the gate' }, ...over,
    });
    const snapshot = { ...normalizeSnapshot({
      checkedAt: new Date(NOW).toISOString(), budgetMs: 1, tookMs: 1, level: 'red', clis: [], runs: [], infra: [], governance: [], unresolved: [], unresolvedSpend: null, toReview: 0,
      attention: [item('a'), item('b'), item('wide', { blocks: 2, blockedRunIds: ['x', 'y'] }), item('c'), item('d'), item('e')],
    }), ranked: true } as never;
    waiting('a', 'b'); failed(3); publish();
    useSystemStore.setState({ mode: 'system', snapshot, snapshotAt: NOW, snapshotAskedAt: NOW, snapshotError: null });
    const read = (): Array<Array<string | null>> => screen.getAllByTestId('needs-item').map((el) => [el.getAttribute('data-id'), within(el).getByTestId('needs-item-act').getAttribute('href'), el.textContent]);
    const desk = render(<NeedsRanked snapshot={snapshot} runs={runs} needRows={[]} navigate={nav} now={NOW} />); await settle();
    const theirs = read();
    desk.unmount();
    render(chat()); await settle();
    expect(read()).toEqual(theirs.slice(0, 5));
    expect(theirs[0]![0]).toBe('run:wide');
    expect(screen.queryByTestId('need-row')).toBeNull();
    expect(screen.getByTestId('chat-needs-title-count').textContent).toBe('6');
    expect(screen.getByTestId('chat-needs-more').textContent).toBe('1 more on the Desk');
    cleanup();
    render(chat({ excludeRunIds: ['a'] })); await settle();
    expect(screen.getAllByTestId('needs-item').map((el) => el.getAttribute('data-id'))).toEqual(['run:wide', 'run:b', 'run:c', 'run:d', 'run:e']);
  });

  it('nothing waiting: nothing at all', async () => {
    publish();
    const { container } = render(chat()); await settle();
    expect(container.innerHTML).toBe('');
  });

  it('a read still out, or one that failed, never reads as nothing waiting', async () => {
    publish('loading');
    const { unmount } = render(chat()); await settle();
    expect(screen.getByTestId('chat-needs-checking')).toBeTruthy();
    expect(screen.queryByTestId('chat-needs-title-count')).toBeNull();
    act(() => publish('partial'));
    expect(screen.getByTestId('chat-needs-partial').textContent).toMatch(/could not be read/);
    const load = vi.fn(async () => undefined);
    const real = useNeedsSources.getState().load;
    useNeedsSources.setState({ load });
    fireEvent.click(screen.getByTestId('chat-needs-retry')); await settle();
    expect(load).toHaveBeenCalledWith(0);
    useNeedsSources.setState({ load: real });
    failed(2); act(() => publish('partial'));
    expect(screen.getByTestId('chat-needs-title-count').textContent).toBe('2+');
    unmount();
    // Which crew this is is not known: its own list may be on its way, so the fold is not said for it.
    resetSystemStore(); publish('complete');
    render(chat({ form: 'compact' })); await settle();
    expect(screen.getByTestId('chat-needs-toggle').textContent).toBe('Checking what needs you');
    cleanup();
    // The job list itself could not be read again: the older rows stay, the number is a floor.
    useSystemStore.setState({ mode: 'fallback' });
    act(() => noteRunsRead(true));
    render(chat()); await settle();
    expect(screen.getByTestId('chat-needs-title-count').textContent).toBe('2+');
    const refresh = vi.fn();
    const off = registerRunsRefresh(refresh);
    fireEvent.click(screen.getByTestId('chat-needs-retry')); await settle();
    expect(refresh).toHaveBeenCalled();
    off();
  });

  it('a job’s other things to do stay: only the decision its chat shows is left out', async () => {
    waiting('g1'); failed(1); publish();
    const extra = (key: string, kind: 'elicitation' | 'steer-request'): NeedRow => ({
      key, kind, severity: 90, stakes: 1, subject: 'Job g1', text: `${kind} words`, tone: 'human', at: NOW, subjectPath: '/s/g1', action: { kind: 'open', path: '/s/g1', label: 'Answer' },
    } as NeedRow);
    act(() => useNeedsCount.setState((s) => ({ rows: [...s.rows, extra('elicit:g1', 'elicitation'), extra('steer:g1', 'steer-request')] })));
    render(chat({ excludeRunIds: ['g1', 'f0'] })); await settle();
    expect(order().sort()).toEqual(['elicit:g1', 'fail:f0', 'steer:g1']);
    // No gate open: the question is the one decision the conversation shows.
    act(() => useNeedsCount.setState((s) => ({ rows: s.rows.filter((r) => r.key !== 'gate:g1') })));
    expect(order().sort()).toEqual(['fail:f0', 'steer:g1']);
  });

  it('left-out jobs are in neither the list, the groups nor the count', async () => {
    waiting('g1', 'g2'); publish();
    render(chat({ excludeRunIds: ['g1'] })); await settle();
    expect(order()).toEqual(['gate:g2']);
    expect(screen.getByTestId('chat-needs-title-count').textContent).toBe('1');
    cleanup();
    const { container } = render(chat({ excludeRunIds: ['g1', 'g2'] })); await settle();
    expect(container.innerHTML).toBe('');
  });
});

describe('each action sends what the Desk’s row sends', () => {
  const both = async (doIt: () => Promise<void> | void): Promise<unknown[][]> => {
    const sent: unknown[][] = [];
    for (const surface of [<Desk key="d" />, chat()]) {
      confirmGate.mockClear();
      runs = []; useGateStore.setState({ gates: {} }); useGateActionStore.setState({ byGate: {} }); resetDecisionsForTest();
      waiting('g1'); if (group) waiting('g2'); publish();
      const { unmount } = render(surface); await settle();
      await doIt();
      expect(confirmGate).not.toHaveBeenCalled();
      await settle(UNDO_WINDOW_MS + 50);
      sent.push(confirmGate.mock.calls.map((c) => [...c]));
      unmount();
    }
    return sent;
  };
  let group = false;
  beforeEach(() => { group = false; });

  it.each(['approve', 'reject'] as const)('%s', async (choice) => {
    const [desk, mine] = await both(async () => {
      await answer(choice);
      if (choice === 'reject') {
        fireEvent.change(screen.getByTestId('need-choice-reason'), { target: { value: 'too wide' } });
        fireEvent.keyDown(screen.getByTestId('need-choice-reason'), { key: 'Enter' });
      }
    });
    expect(mine).toEqual(desk);
    expect(mine).toHaveLength(1);
    expect(mine![0]).toMatchObject(['g1', choice === 'approve' ? { approve: true, ord: 3 } : { approve: false, amend: 'too wide', ord: 3 }]);
  });

  it('Approve all and Reject all', async () => {
    group = true;
    for (const id of ['need-group-approve-all', 'need-group-reject-all']) {
      const [desk, mine] = await both(() => { fireEvent.click(screen.getByTestId(id)); });
      expect(mine).toEqual(desk);
      expect(mine).toHaveLength(2);
    }
  });

  it('a decision with its own card (a delivery, a team pause, a plan in a group) is opened, never answered here', async () => {
    waiting('g1'); gate('g1', { gateKind: 'team_dispute' }); publish();
    render(chat()); await settle();
    expect(screen.queryByTestId('need-answer')).toBeNull();
    fireEvent.click(screen.getByTestId('need-act'));
    expect(nav.mock.calls[0]![0]).toContain('g1');
    cleanup();
    waiting('g2', 'g3'); gate('g1', { gateKind: 'plan_approval' }); publish();
    render(chat()); await settle();
    expect(order().sort()).toEqual(['gate:g1', 'group:approval']);
    fireEvent.click(screen.getByTestId('need-group-approve-all'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate.mock.calls.map(([id]) => id).sort()).toEqual(['g2', 'g3']);
  });

  it('a failure: See why, Retry as a prefill, and Mark done, which reads the job list again so the row leaves', async () => {
    failed(1); publish();
    const off = registerRunsRefresh(() => { runs = []; publish(); });
    render(chat()); await settle();
    expect(screen.getByTestId('need-why-toggle')).toBeTruthy();
    expect(screen.getByTestId('need-act').getAttribute('data-act')).toBe('retry-prefill');
    fireEvent.click(screen.getByTestId('desk-inbox-done'));
    fireEvent.click(screen.getByTestId('desk-inbox-done-confirm')); await settle();
    expect(archiveRun).toHaveBeenCalledWith('f0', true, 'Marked done from the Desk');
    expect(screen.queryByTestId('chat-needs')).toBeNull();
    off();
  });

  it('a refused archive keeps the row and asks for no reread', async () => {
    failed(1); publish();
    archiveRun.mockRejectedValueOnce(new Error('no'));
    const refresh = vi.fn();
    const off = registerRunsRefresh(refresh);
    render(chat()); await settle();
    fireEvent.click(screen.getByTestId('desk-inbox-done'));
    fireEvent.click(screen.getByTestId('desk-inbox-done-confirm')); await settle();
    expect(screen.getByText(/Couldn’t archive it/)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    off();
  });

  it('a failure can be snoozed, with the Desk’s key and end', async () => {
    failed(1); publish();
    render(chat()); await settle();
    fireEvent.click(screen.getByTestId('desk-inbox-snooze'));
    fireEvent.click(screen.getByTestId('desk-inbox-snooze-hour')); await settle();
    expect(puts).toHaveLength(1);
    expect(decodeURIComponent(puts[0]!.url)).toContain('fail:f0@ended:');
    expect(screen.queryByTestId('chat-needs')).toBeNull();
  });
});

describe('the decision that was shown, or none', () => {
  it('the same step asked again: the open answer closes, typed words go with it, and nothing is sent', async () => {
    waiting('g1'); publish();
    render(chat()); await settle();
    await answer('reject');
    fireEvent.change(screen.getByTestId('need-choice-reason'), { target: { value: 'about the old one' } });
    act(() => { gate('g1', { prompt: 'Approve something else?', receivedAt: NOW - 5 * MIN }); publish(); });
    expect(screen.queryByTestId('need-choice-reason')).toBeNull();
    expect(screen.queryByTestId('need-choices')).toBeNull();
    fireEvent.click(screen.getByTestId('need-answer')); await settle();
    expect(screen.queryByTestId('need-choice-reason')).toBeNull();
    fireEvent.click(screen.getAllByTestId('need-choice')[1]!);
    expect((screen.getByTestId('need-choice-reason') as HTMLInputElement).value).toBe('');
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
  });

  it.each([{ receivedAt: NOW - MIN }, { prompt: 'Another question?' }, { gateSeq: 9 }])('replaced at the same step inside the undo window (%j): not sent', async (delta) => {
    waiting('g1'); gate('g1', { gateSeq: 8 }); publish();
    render(chat()); await settle();
    await answer('approve');
    act(() => { gate('g1', { gateSeq: 8, ...delta }); publish(); });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
    expect(screen.getByTestId('need-answer')).toBeTruthy();
  });

  it('a read that only adds to the same decision keeps the open answer', async () => {
    waiting('g1'); publish();
    render(chat()); await settle();
    fireEvent.click(screen.getByTestId('need-answer')); await settle();
    act(() => { gate('g1', { gateSeq: 4 }); publish(); });
    expect(screen.getByTestId('need-choices')).toBeTruthy();
  });

  it('answered in a second tab: the row goes, the queued answer is not sent, and nothing reads as a failure', async () => {
    waiting('g1'); publish();
    render(chat()); await settle();
    await answer('approve');
    act(() => { useGateStore.getState().ingest({ type: 'resumed', session: 'g1' } as never); runs = [run('g1', 'executing')]; publish(); });
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
    expect(order()).toEqual([]);
    expect(results().filter((r) => r.startsWith('failed'))).toEqual([]);
  });

  it('answered elsewhere with nothing queued: gone without a word', async () => {
    waiting('g1'); publish();
    const { container } = render(chat()); await settle();
    act(() => { useGateStore.getState().ingest({ type: 'resumed', session: 'g1' } as never); runs = []; publish(); });
    expect(container.innerHTML).toBe('');
  });

  it('refused by the service (a team pause took the job over): said once, and the decision can be answered again', async () => {
    waiting('g1'); publish();
    confirmGate.mockRejectedValueOnce(new ApiError(409, 'the team paused this job', { code: 'team_dispute' } as never));
    render(chat()); await settle();
    await answer('approve');
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('inline-undo-result')).toHaveLength(1);
    // As on the Desk: the answers are still open under the refusal, and the next press sends again.
    fireEvent.click(screen.getAllByTestId('need-choice')[0]!);
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).toHaveBeenCalledTimes(2);
  });
});

describe('undo', () => {
  it('Undo sends nothing and gives the row back; the Desk beside it never shows a second one', async () => {
    waiting('g1'); publish();
    render(<><Desk />{chat()}</>); await settle();
    const mine = within(screen.getByTestId('chat-needs'));
    fireEvent.click(mine.getByTestId('need-answer')); await settle();
    fireEvent.click(mine.getAllByTestId('need-choice')[0]!);
    await settle();
    expect(screen.getAllByTestId('inline-undo')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('inline-undo-button'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
    expect(mine.getByTestId('need-answer')).toBeTruthy();
  });

  it('leaving the page inside the window neither sends early nor twice, and Undo is there on coming back', async () => {
    waiting('g1'); publish();
    const first = render(chat()); await settle();
    await answer('approve'); await settle(2_000);
    first.unmount(); await settle(1_000);
    expect(confirmGate).not.toHaveBeenCalled();
    const second = render(chat()); await settle();
    expect(screen.getAllByTestId('inline-undo')).toHaveLength(1);
    second.unmount();
    await settle(UNDO_WINDOW_MS);
    expect(confirmGate).toHaveBeenCalledTimes(1);
  });

  it('with the list closed the compact form still shows the one Undo', async () => {
    waiting('g1'); publish();
    render(chat({ form: 'compact' })); await settle();
    fireEvent.click(screen.getByTestId('chat-needs-toggle')); await settle();
    await answer('approve'); await settle();
    expect(screen.getAllByTestId('inline-undo')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('chat-needs-toggle')); await settle();
    expect(screen.queryByTestId('chat-needs-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('inline-undo-button'));
    await settle(UNDO_WINDOW_MS + 50);
    expect(confirmGate).not.toHaveBeenCalled();
  });
});

describe('in a running conversation', () => {
  /** A press as a browser does it: the focus moves only when the press was not refused. */
  const press = (el: HTMLElement): void => { if (fireEvent.mouseDown(el)) el.focus(); fireEvent.click(el); };

  it('opens and closes without taking the focus or the draft; Escape inside it goes back to its button', async () => {
    waiting('g1'); publish();
    render(<>{chat({ form: 'compact' })}<textarea data-testid="draft" defaultValue="half a thought" /></>); await settle();
    const draft = screen.getByTestId('draft') as HTMLTextAreaElement;
    const button = screen.getByTestId('chat-needs-toggle');
    draft.focus();
    press(button); await settle();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(order()).toEqual(['gate:g1']);
    expect(document.activeElement).toBe(draft);
    press(button); await settle();
    expect(screen.queryByTestId('chat-needs-panel')).toBeNull();
    expect(document.activeElement).toBe(draft);
    expect(draft.value).toBe('half a thought');
    press(button); await settle();
    act(() => screen.getByTestId('need-answer').focus());
    fireEvent.keyDown(screen.getByTestId('need-answer'), { key: 'Escape' });
    expect(screen.queryByTestId('chat-needs-panel')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('says a new item once, politely; not the ones already there, a falling count, or a job left out', async () => {
    failed(2); publish('loading');
    render(chat({ form: 'compact', excludeRunIds: ['own'] })); await settle();
    const said = (): string => screen.getByTestId('chat-needs-live').textContent!.trim();
    const live = screen.getByTestId('chat-needs-live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    act(() => publish());
    expect(said()).toBe('');
    waiting('own'); act(() => publish());
    expect(said()).toBe('');
    waiting('g1'); act(() => publish());
    expect(said()).toBe('Something new needs you.');
    expect(screen.getByTestId('chat-needs-count').textContent).toBe('3');
    const first = live.textContent;
    act(() => publish());
    act(() => { runs = runs.filter((v) => v.session.id !== 'f0'); publish(); });
    act(() => { gate('g1', { gateSeq: 2 }); publish(); });
    expect(live.textContent).toBe(first);
    // The same job asks again: new to the person, and a new change for the live region.
    act(() => { gate('g1', { gateSeq: 3, receivedAt: NOW }); publish(); });
    expect(said()).toBe('Something new needs you.');
    expect(live.textContent).not.toBe(first);
  });

  it('keeps its line when nothing waits, says nothing there, and does not reopen by itself', async () => {
    waiting('g1'); publish();
    render(chat({ form: 'compact' })); await settle();
    fireEvent.click(screen.getByTestId('chat-needs-toggle')); await settle();
    act(() => { runs = []; useGateStore.setState({ gates: {} }); publish(); });
    expect(screen.getByTestId('chat-needs').textContent).toBe('');
    waiting('g2'); act(() => publish());
    expect(screen.getByTestId('chat-needs-toggle').getAttribute('aria-expanded')).toBe('false');
  });
});
