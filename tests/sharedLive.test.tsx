import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent, SessionView } from '../src/api/types.js';
import { decisionsApi, type DecisionView } from '../src/api/decisions.js';
import { insightsApi } from '../src/api/insights.js';
import { changesDocuments, sharedKinds } from '../src/api/shared-wire.js';
import { OpenDocumentList } from '../src/components/editors/OpenDocumentList.js';
import { EverythingPage } from '../src/components/everything/EverythingPage.js';
import { SchedulesSection } from '../src/components/insights/SchedulesSection.js';
import { WatchtowerPage } from '../src/components/watch/WatchtowerPage.js';
import { publishCoreEvent } from '../src/hooks/eventTap.js';
import { WaitingUpdate } from '../src/components/ui/index.js';
import { REFRESH_AFTER_MS, useSharedRefresh } from '../src/hooks/useSharedRefresh.js';
import { changesRunList } from '../src/hooks/useSharedStores.js';
import { useRunAcceptance } from '../src/hooks/useRunAcceptance.js';
import { api } from '../src/api/client.js';
import { useConnectionStore } from '../src/store/connection.js';
import { resetDecisionsStoreForTest, useDecisionsStore } from '../src/store/decisions.js';
import { useDocsCache } from '../src/store/docsCache.js';
import { resetRunAcceptanceForTest } from '../src/store/runAcceptance.js';
import { useWatchStore } from '../src/store/watch.js';
import recordedRuns from './fixtures/watch-real-runs-7701.json';
import recordedDecisions from './fixtures/watch-real-decisions-7701.json';

/** A teammate's page is already open: what the team shares appears on it with no reload, and personal work asks for nothing. */

const frame = (f: Record<string, unknown>): void => act(() => { publishCoreEvent(f as unknown as CoreEvent); });
const settle = (ms = REFRESH_AFTER_MS + 10): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const reconnect = (): void => act(() => { useConnectionStore.getState().setStatus('disconnected'); useConnectionStore.getState().setStatus('connected'); });

const runs = recordedRuns.runs as unknown as SessionView[];
const done = runs.filter((v) => v.session.status === 'completed');
const real = recordedDecisions.decisions as unknown as DecisionView[];
const answer = (choice: 'approve' | 'reject', i: number): DecisionView => {
  const d = real.find((x) => x.origin.choice === choice)!;
  return { ...d, id: `dec-${choice}-${i}`, origin: { ...d.origin, run_id: done[i]!.session.id } };
};

const doc = (name: string, versions: number): Record<string, unknown> => ({ projectId: 'team', name, kind: 'doc', style: 'web', head: versions, versions, updatedAt: '2026-12-01T10:00:00.000Z' });
let docs: Record<string, unknown>[] = [];
let unreachable: { projectId: string }[] = [];
let failDocs = false;
let docReads = 0;
const json = (body: unknown, status = 200): Promise<Response> => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const docFrame = (type: string, payload: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'interactiveEvent', event: { event_type: `wicked.interactive.${type}`, payload: { project_id: 'team', document_id: 'x', ...payload } } });

beforeEach(() => {
  vi.useFakeTimers();
  docs = [doc('roadmap', 1)];
  unreachable = [];
  failDocs = false;
  docReads = 0;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const u = String(input);
    if (u.includes('/interactive/docs')) { docReads += 1; return failDocs ? json({ error: 'down' }, 500) : json({ docs, unreachable }); }
    if (u.includes('/projects')) return json({ projects: [], members: [] });
    return json({});
  }));
  useConnectionStore.setState({ status: 'connected', epoch: 0 });
  useDocsCache.setState({ byProject: {}, unavailable: {}, census: 'opened', index: 'untried', fanoutDone: false, fanoutProgress: null });
  useWatchStore.getState().reset();
  resetDecisionsStoreForTest();
  resetRunAcceptanceForTest();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const rows = (): number => screen.queryAllByTestId('watchtower-row').length;
const openWatch = async (kind: string): Promise<void> => {
  render(<WatchtowerPage count={0} runs={runs} navigate={() => {}} now={1_791_800_000_000} search={`?filter=${kind}`} />);
  await settle();
};

describe('Approved and Rejected', () => {
  it('a new decision, then a decided one, appear on the open page', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    expect(rows()).toBe(1);
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] } as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-1', state: 'recorded', project_id: 'team' });
    await settle();
    expect(rows()).toBe(2);
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 1), answer('reject', 0)] } as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-0', state: 'undone', project_id: 'team' });
    await settle();
    expect(rows()).toBe(1);
  });

  it('two quick changes cause one read, and a change during a read causes one more', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [] } as never);
    await openWatch('rejected');
    const before = list.mock.calls.length;
    frame({ type: 'decisionChanged', id: 'a', state: 'recorded', project_id: null });
    frame({ type: 'decisionChanged', id: 'b', state: 'recorded', project_id: null });
    await settle();
    expect(list.mock.calls.length - before).toBe(1);
    let land: (answer: unknown) => void = () => undefined;
    list.mockImplementationOnce(() => new Promise((r) => { land = r; }) as never);
    frame({ type: 'decisionChanged', id: 'c', state: 'recorded', project_id: null });
    await settle();
    frame({ type: 'decisionChanged', id: 'd', state: 'recorded', project_id: null });
    frame({ type: 'decisionChanged', id: 'e', state: 'recorded', project_id: null });
    await settle(2_000);
    expect(list.mock.calls.length - before).toBe(2);
    land({ mode: 'on', decisions: [] });
    await settle();
    expect(list.mock.calls.length - before).toBe(3);
  });

  it('a lost connection catches up when it returns; a failed read keeps the rows', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] } as never);
    reconnect();
    await settle();
    expect(rows()).toBe(2);
    list.mockRejectedValue(new Error('down'));
    reconnect();
    await settle();
    expect(rows()).toBe(2);
    expect(screen.getByTestId('shared-update-show')).toBeTruthy();
  });

  it('nothing moves under the pointer: the change waits, says so, and lands when the pointer leaves', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    const feed = screen.getByTestId('watchtower-gate-feed');
    fireEvent(feed, new Event('pointerenter'));
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] } as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-1', state: 'recorded', project_id: 'team' });
    await settle(5_000);
    expect(rows()).toBe(1);
    fireEvent.click(screen.getByTestId('shared-update-show'));
    await settle();
    expect(rows()).toBe(2);
    expect(screen.queryByTestId('shared-update-show')).toBeNull();
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-1', state: 'undone', project_id: 'team' });
    await settle();
    expect(rows()).toBe(2);
    fireEvent(feed, new Event('pointerleave'));
    await settle(1_000);
    expect(rows()).toBe(1);
  });
});

describe('An answer that lands late', () => {
  it('a pointer that enters while the read is on its way holds the answer; leaving shows it with no second read', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    let land: (a: unknown) => void = () => undefined;
    list.mockImplementationOnce(() => new Promise((r) => { land = r; }) as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-1', state: 'recorded', project_id: null });
    await settle();
    const feed = screen.getByTestId('watchtower-gate-feed');
    fireEvent(feed, new Event('pointerenter'));
    land({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] });
    await settle(1_000);
    expect(rows()).toBe(1);
    expect(screen.getByTestId('shared-update-show')).toBeTruthy();
    const reads = list.mock.calls.length;
    fireEvent(feed, new Event('pointerleave'));
    await settle(1_000);
    expect(rows()).toBe(2);
    expect(list.mock.calls.length).toBe(reads);
  });

  it('a field that takes the focus while the read is on its way holds the answer too', async () => {
    let land: () => void = () => undefined;
    const Probe = (): React.ReactElement => {
      const [n, setN] = useState(1);
      const u = useSharedRefresh((e) => e.type === 'x' as never, () => new Promise<() => void>((r) => { land = () => r(() => setN((v) => v + 1)); }));
      return <div ref={u.ref}><WaitingUpdate update={u} /><input aria-label="words" /><output>{n}</output></div>;
    };
    render(<Probe />);
    frame({ type: 'x' });
    await settle();
    act(() => screen.getByLabelText('words').focus());
    land();
    await settle();
    expect(document.querySelector('output')!.textContent).toBe('1');
    act(() => screen.getByLabelText('words').blur());
    await settle();
    expect(document.querySelector('output')!.textContent).toBe('2');
  });

  it('a read that fails keeps the rows and offers to read again', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    list.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] } as never);
    frame({ type: 'decisionChanged', id: 'dec-approve-1', state: 'recorded', project_id: null });
    await settle();
    expect(rows()).toBe(1);
    fireEvent.click(screen.getByTestId('shared-update-show'));
    await settle();
    expect(rows()).toBe(2);
  });
});

describe('Documents', () => {
  const names = (): (string | undefined)[] => screen.queryAllByTestId('plugin-document').map((e) => e.dataset['doc']);

  it('a new document appears in an editor\'s list; a deleted one leaves', async () => {
    render(<OpenDocumentList kinds={['page']} navigate={() => {}} />);
    await settle();
    expect(names()).toEqual(['roadmap']);
    docs = [doc('roadmap', 1), doc('launch-plan', 1)];
    frame(docFrame('doc.created'));
    await settle();
    expect(names().sort()).toEqual(['launch-plan', 'roadmap']);
    docs = [];
    frame(docFrame('doc.retired'));
    await settle();
    expect(names()).toEqual([]);
  });

  it('a new document appears in Everything made, and a new version reaches the list it opens from', async () => {
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} search="?tab=made" navigate={() => {}} />);
    await settle();
    const made = (): (string | undefined)[] => screen.queryAllByTestId('everything-made-row').map((e) => e.dataset['name']);
    expect(made()).toEqual(['roadmap']);
    docs = [doc('roadmap', 2), doc('launch-plan', 1)];
    frame(docFrame('version.created', { version: 2 }));
    frame(docFrame('doc.created'));
    const before = docReads;
    await settle();
    expect(docReads - before).toBe(1);
    expect(made().sort()).toEqual(['launch-plan', 'roadmap']);
    expect(useDocsCache.getState().byProject['team']?.find((d) => d.name === 'roadmap')?.head).toBe(2);
  });

  const reread = async (): Promise<void> => { const show = await useDocsCache.getState().refreshIndex(); if (show !== false) show(); };
  const held = (): (string | undefined)[] => (useDocsCache.getState().byProject['team'] ?? []).map((d) => d.name);

  it('a read that fails, or a project crew could not read, takes nothing away', async () => {
    await useDocsCache.getState().loadIndex();
    failDocs = true;
    expect(await useDocsCache.getState().refreshIndex()).toBe(false);
    expect(held()).toEqual(['roadmap']);
    failDocs = false;
    docs = [];
    unreachable = [{ projectId: 'team' }];
    await reread();
    expect(held()).toEqual(['roadmap']);
    unreachable = [];
    await reread();
    expect(held()).toEqual([]);
  });

  it('a slow first read never puts an older version over a newer one, and a deleted document does not come back', async () => {
    let first: (body: unknown) => void = () => undefined;
    const slow = new Promise<Response>((r) => { first = (b) => r(new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } })); });
    const usual = fetch as unknown as ReturnType<typeof vi.fn>;
    usual.mockImplementationOnce(() => slow);
    const loading = useDocsCache.getState().loadIndex();
    docs = [doc('roadmap', 2)];
    await reread();
    first({ docs: [doc('roadmap', 1)], unreachable: [] });
    await loading;
    expect(useDocsCache.getState().byProject['team']?.[0]?.head).toBe(2);
    const late = useDocsCache.getState().refreshIndex();
    useDocsCache.getState().remove('team', 'roadmap');
    const show = await late;
    if (show !== false) show();
    expect(held()).toEqual([]);
  });

  it('an open editor outlives its row: deleted by a teammate, it stays until it is closed', async () => {
    const at = (search: string): React.ReactElement => <EverythingPage runs={[]} runsLoaded needRows={[]} search={search} navigate={() => {}} />;
    const { rerender } = render(at('?tab=made&project=team&open=roadmap'));
    await settle();
    const editor = screen.getByTestId('everything-made-open');
    docs = [];
    frame(docFrame('doc.retired'));
    await settle();
    expect(held()).toEqual([]);
    expect(screen.getByTestId('everything-made-open')).toBe(editor);
    expect(screen.getByTestId('made-open-deleted')).toBeTruthy();
    rerender(at('?tab=made&project=team'));
    rerender(at('?tab=made&project=team&open=roadmap'));
    expect(screen.queryByTestId('everything-made-open')).toBeNull();
  });

  it('a lost connection catches up when it returns', async () => {
    render(<OpenDocumentList kinds={['page']} navigate={() => {}} />);
    await settle();
    docs = [doc('roadmap', 1), doc('missed-it', 1)];
    reconnect();
    await settle();
    expect(names().sort()).toEqual(['missed-it', 'roadmap']);
  });
});

describe('Personal work asks for nothing', () => {
  const PERSONAL: Record<string, unknown>[] = [
    { type: 'chatDelta', chat: 'c1', text: 'draft' }, { type: 'chatReply', chat: 'c1', text: 'mine' }, { type: 'chatSessionReady', chat: 'c1' }, { type: 'chatClosed', chat: 'c1' },
    { type: 'chatDecisions', chat: 'c1', turn_id: 't', items: [] },
    docFrame('chat.posted'), docFrame('status.posted'), docFrame('feedback.submitted'),
  ];
  it('a chat, a draft\'s words or its progress reads no shared list', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    await openWatch('approved');
    render(<OpenDocumentList kinds={['page']} navigate={() => {}} />);
    await settle();
    const before = [list.mock.calls.length, docReads];
    for (const f of PERSONAL) frame(f);
    await settle(5_000);
    expect([list.mock.calls.length, docReads]).toEqual(before);
    for (const f of PERSONAL) {
      const e = f as unknown as CoreEvent;
      expect(changesDocuments(e) || changesRunList(e) || sharedKinds('run', 'project', 'member', 'schedule', 'rule', 'app', 'proposal', 'memory', 'knowledge')(e)).toBe(false);
    }
  });

  it('a decision crew does not serve this person adds nothing', async () => {
    vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [] } as never);
    await useDecisionsStore.getState().load();
    useDecisionsStore.getState().ingest({ type: 'decisionChanged', id: 'someone-elses', state: 'recorded', project_id: null });
    await settle();
    expect(useDecisionsStore.getState().byId).toEqual({});
  });
});

describe('Decisions, schedules and checks', () => {
  it('a decision studio never saw joins the app-wide store; quick ones share one read', async () => {
    const list = vi.spyOn(decisionsApi, 'list').mockResolvedValue({ mode: 'on', decisions: [] } as never);
    await useDecisionsStore.getState().load();
    list.mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0), answer('approve', 1)] } as never);
    for (const i of [0, 1]) useDecisionsStore.getState().ingest({ type: 'decisionChanged', id: `dec-approve-${i}`, state: 'recorded', project_id: null });
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(Object.keys(useDecisionsStore.getState().byId)).toHaveLength(2);
  });

  it('a teammate\'s schedule change shows on the open page', async () => {
    const row = { id: 'evals', workflow: 'run-evals', everyHours: 48, enabled: true, projectIds: [], nextDueAt: '2026-12-26T00:00:00.000Z', lastOutcome: null, lastNote: null };
    const read = vi.spyOn(insightsApi, 'schedules').mockResolvedValue([row] as never);
    render(<SchedulesSection navigate={() => {}} />);
    await settle();
    expect(screen.getByTestId('schedule-row').dataset['enabled']).toBe('true');
    read.mockResolvedValue([{ ...row, enabled: false }] as never);
    frame({ type: 'sharedChanged', kind: 'schedule', id: 'evals' });
    await settle();
    expect(screen.getByTestId('schedule-row').dataset['enabled']).toBe('false');
  });

  const schedule = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, workflow: 'run-evals', everyHours: 48, enabled: true, projectIds: [], nextDueAt: '2026-12-26T00:00:00.000Z', lastOutcome: null, lastNote: null, ...over });
  const switches = (): Record<string, string | undefined> => Object.fromEntries(screen.getAllByTestId('schedule-row').map((r) => [r.dataset['schedule']!, r.dataset['enabled']]));

  it('saving one schedule keeps a teammate\'s other one, and an earlier read that lands last changes nothing', async () => {
    let stored = [schedule('a'), schedule('b')];
    const read = vi.spyOn(insightsApi, 'schedules').mockImplementation(async () => stored as never);
    vi.spyOn(insightsApi, 'saveSchedule').mockImplementation(async (id, body) => {
      stored = stored.map((r) => (r['id'] === id ? { ...r, enabled: body.enabled } : r));
      return stored.find((r) => r['id'] === id) as never;
    });
    render(<SchedulesSection navigate={() => {}} />);
    await settle();
    let early: () => void = () => undefined;
    const before = stored;
    read.mockImplementationOnce(() => new Promise((r) => { early = () => r(before as never); }));
    frame({ type: 'sharedChanged', kind: 'schedule', id: 'b' });
    await settle();
    // A teammate adds one and turns another off while this person saves theirs.
    stored = [schedule('a'), schedule('b', { enabled: false }), schedule('c')];
    frame({ type: 'sharedChanged', kind: 'schedule', id: 'c' });
    fireEvent.click(within(screen.getAllByTestId('schedule-row')[0]!).getByRole('switch'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    early();
    await settle(1_000);
    expect(switches()).toEqual({ a: 'false', b: 'false', c: 'true' });
  });

  it('a decision heard during a slow first read is read once more after it', async () => {
    let first: (a: unknown) => void = () => undefined;
    const list = vi.spyOn(decisionsApi, 'list').mockImplementationOnce(() => new Promise((r) => { first = r; }) as never).mockResolvedValue({ mode: 'on', decisions: [answer('approve', 0)] } as never);
    const loading = useDecisionsStore.getState().load();
    useDecisionsStore.getState().ingest({ type: 'decisionChanged', id: 'dec-approve-0', state: 'recorded', project_id: null });
    await settle(1_000);
    expect(list).toHaveBeenCalledTimes(1);
    first({ mode: 'on', decisions: [answer('approve', 0)] });
    await loading;
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
    expect(Object.keys(useDecisionsStore.getState().byId)).toEqual(['dec-approve-0']);
  });

  it('checks on screen are read again on the run\'s own frames, and never on a timer', async () => {
    const read = vi.spyOn(api, 'getRunAcceptance').mockResolvedValue({ summary: { line: 'x' } } as never);
    const view = { session: { id: 'r1', status: 'executing', unit_ix: 0 }, units: [] } as unknown as SessionView;
    function Checks(): null { useRunAcceptance(view, { steps: [] } as never, undefined, true, true); return null; }
    render(<Checks />);
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    await settle(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    frame({ type: 'teamEvent', event: { event_type: 'wicked.team.step.completed', payload: { run_id: 'another' } } });
    await settle(3_000);
    expect(read).toHaveBeenCalledTimes(1);
    frame({ type: 'teamEvent', event: { event_type: 'wicked.team.step.completed', payload: { run_id: 'r1' } } });
    await settle(3_000);
    expect(read).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 20; i += 1) frame({ type: 'unitOutputDelta', session: 'r1', ord: 0, text: 'w' });
    await settle(11_000);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
