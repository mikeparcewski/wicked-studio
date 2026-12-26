/** Where "Needs you" stands in the chat: all of it on the empty start screen, one line above the box of a running chat. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { useGateActionStore } from '../src/board/gateActions.js';
import { noteRunsKnown, resetHydrationScopeForTest } from '../src/board/hydrationScope.js';
import { needsYouRows } from '../src/board/needsYou.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { flushDecisionsForTest, resetDecisionsForTest } from '../src/board/undoQueue.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { PageChat } from '../src/components/chat/PageChat.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { prepareChatDraft, resetChatFlow } from '../src/store/chatFlow.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useGateStore } from '../src/store/gates.js';
import { useNeedsCount } from '../src/store/needsCount.js';
import { usePageChat } from '../src/store/pageChat.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { resetSystemStore, useSystemStore } from '../src/store/systemSnapshot.js';
import { chooseGate } from './askGateHelpers.js';
import { makeUnit, makeView } from './factories.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';

vi.mock('../src/store/systemSnapshot.js', async (original) => ({ ...await original<typeof import('../src/store/systemSnapshot.js')>(), useSystemPoll: () => undefined }));

const CHAT = 'chat-here';
const original = useCapabilities.getState();
const job = (id: string, chat: string | null): SessionView => makeView({ id, status: 'awaiting_human', problem: `Work of ${id}`, ...(chat === null ? {} : { chat_id: chat }) } as never,
  [makeUnit({ id: `${id}:u1`, session_id: id, ord: 1, status: 'distributed' } as never)]);
const RUNS = [job('mine', CHAT), job('other', null), job('third', 'another-chat')];
let crew: ChatCrew;

function publish(runs = RUNS): void {
  noteRunsKnown(runs);
  useGateStore.setState({ gates: Object.fromEntries(runs.map((run) => [run.session.id,
    { runId: run.session.id, ord: 1, prompt: `Approve ${run.session.id}?`, lifecycle: 'open' as const, receivedAt: Date.now() - 60_000, gateKind: run.session.id === 'third' ? 'escalation' : 'def' }])) as never });
  const rows = needsYouRows({ runs, gates: useGateStore.getState().gates, failedAt: {}, attachedAt: {}, projectIds: {}, chats: [], repos: [], campaigns: [], now: Date.now() });
  useNeedsCount.setState({ phase: 'complete', count: rows.length, rows });
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetDecisionsForTest();
  resetHydrationScopeForTest();
  resetSystemStore();
  useSystemStore.setState({ mode: 'fallback' });
  useGateActionStore.setState({ byGate: {} });
  crew = stubChatCrew({ records: { [CHAT]: [{ kind: 'user', turnId: 't1', at: 1000, text: 'Hello there', seats: ['codex'] }, { kind: 'seat', turnId: 't1', at: 1010, cliKey: 'codex', text: 'Hello.', ok: true, usage: null }] },
    answer: (path, init) => (init?.method === 'POST' && path.endsWith('/gate') ? Response.json({ status: 'resumed' })
      : /^\/runs\/[^/]+\/events$/.test(path) ? Response.json({ events: [] }) : null) });
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS, runChatId: true });
});
afterEach(() => {
  cleanup();
  resetDecisionsForTest();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useSessionDrafts.setState({ drafts: {} });
  useGateStore.setState({ gates: {} });
  useNeedsCount.setState({ phase: 'loading', count: null, rows: [] });
  usePageChat.setState({ open: {}, focus: {}, seed: {}, gen: {} });
  useCapabilities.setState(original, true);
  window.history.replaceState(null, '', '/');
});
const box = () => screen.getByTestId('session-composer-input') as HTMLTextAreaElement;
const needs = () => screen.queryAllByTestId('chat-needs');
const listed = () => screen.queryAllByTestId('need-row').map((row) => row.dataset['key']);
function start(navigate = vi.fn()) {
  const draft = prepareChatDraft({});
  window.history.replaceState(null, '', conversationPath({ draft }));
  render(<ChatWorkspace navigate={navigate} runs={RUNS} runsLoaded runChatId draftId={draft} />);
  return navigate;
}
async function running() {
  window.history.replaceState(null, '', conversationPath({ conversation: CHAT }));
  render(<ChatWorkspace navigate={vi.fn()} runs={RUNS} runsLoaded runChatId />);
  await screen.findByText('Hello.');
}

describe('the empty start screen', () => {
  it('lists everything that waits, under the greeting, and leads to all of it', async () => {
    publish();
    const navigate = start();
    const list = await screen.findByTestId('chat-needs');
    expect(list).toHaveAttribute('data-form', 'full');
    expect(screen.getByText('What would you like to work on?').compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The two ordinary approvals stand together; three things wait in all.
    expect(listed().sort()).toEqual(['gate:third', 'group:approval']);
    expect(within(list).getByTestId('chat-needs-title-count')).toHaveTextContent('3');
    // Not in the footer: a longer list never moves the message box.
    expect(list.closest('.wk-chatws-timeline')).not.toBeNull();
    fireEvent.click(within(list).getByTestId('chat-needs-desk'));
    expect(navigate).toHaveBeenLastCalledWith('/needs');
  });

  it('shows no list when nothing waits', async () => {
    publish([]);
    start();
    await screen.findByText('What would you like to work on?');
    expect(needs()).toEqual([]);
  });

  it('stays at its greeting: a list that arrives late does not scroll it away or offer a latest message', async () => {
    start();
    const page = screen.getByRole('region', { name: 'Conversation' });
    Object.defineProperty(page, 'scrollHeight', { value: 900, configurable: true });
    await act(async () => { publish(); });
    await screen.findByTestId('chat-needs');
    expect(page.scrollTop).toBe(0);
    Object.defineProperty(page, 'clientHeight', { value: 400, configurable: true });
    page.scrollTop = 40;
    fireEvent.scroll(page);
    expect(screen.queryByText('Jump to latest')).toBeNull();
  });
});

describe('a running chat', () => {
  it('has one line above the box, without the question this chat already asks', async () => {
    publish();
    await running();
    expect(needs()).toHaveLength(1);
    const line = needs()[0]!;
    expect(line).toHaveAttribute('data-form', 'compact');
    expect(line.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(line).getByTestId('chat-needs-count')).toHaveTextContent('2');
    fireEvent.click(within(line).getByTestId('chat-needs-toggle'));
    expect(listed().sort()).toEqual(['gate:other', 'gate:third']);
  });

  it('another job is answered in its row while the chat, the typed words and the focus stay', async () => {
    publish();
    await running();
    fireEvent.change(box(), { target: { value: 'Half a thought' } });
    fireEvent.click(screen.getByTestId('chat-needs-toggle'));
    const row = screen.getAllByTestId('need-row').find((r) => r.dataset['key'] === 'gate:other')!;
    fireEvent.click(within(row).getByTestId('need-answer'));
    fireEvent.click((await screen.findAllByTestId('need-choice')).find((c) => c.dataset['choice'] === 'approve')!);
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(crew.writes.map((w) => w.path)).toEqual(['/runs/other/gate']));
    expect(crew.writes[0]!.body).toMatchObject({ approve: true });
    expect(box()).toHaveValue('Half a thought');
    expect(screen.getByText('Hello.')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get('conversation')).toBe(CHAT);
  });

  it('a page’s own chat carries no second list', async () => {
    publish();
    window.history.replaceState(null, '', '/repos');
    usePageChat.setState({ open: { repos: true } });
    render(<PageChat kind="repos" runs={RUNS} navigate={vi.fn()} variant="inline" provider={{ knows: 'Repositories', data: () => [] }} />);
    await screen.findByTestId('session-composer-input');
    expect(needs()).toEqual([]);
  });
});

describe('this chat’s own job, the ninth that waits after a reload', () => {
  const ahead = Array.from({ length: 8 }, (_, i) => job(`ahead-${i}`, null));
  const all = [...ahead, job('mine', CHAT)];
  const connection = useConnectionStore.getState();
  let gateRead: () => Response | Promise<Response>;
  afterEach(() => { useConnectionStore.setState(connection, true); });

  /** The page’s shared read covers the first eight jobs: this chat’s own has no question in the store yet. */
  async function reload(): Promise<void> {
    useConnectionStore.setState({ status: 'connected' });
    crew.answer = ((prior) => (path, init, url) => (path === '/runs/mine/gate' && (init?.method ?? 'GET') === 'GET' ? gateRead() : prior(path, init, url)))(crew.answer);
    publish(ahead);
    noteRunsKnown(all);
    const rows = needsYouRows({ runs: all, gates: useGateStore.getState().gates, failedAt: {}, attachedAt: {}, projectIds: {}, chats: [], repos: [], campaigns: [], now: Date.now() });
    useNeedsCount.setState({ phase: 'complete', count: rows.length, rows });
    window.history.replaceState(null, '', conversationPath({ conversation: CHAT }));
    render(<ChatWorkspace navigate={vi.fn()} runs={all} runsLoaded runChatId />);
    await screen.findByText('Hello.');
  }
  const inNeeds = () => useNeedsCount.getState().rows.some((row) => row.key.endsWith(':mine')) && listed().some((key) => key?.endsWith(':mine'));

  it('draws its question above the box, once, and it can be answered there', async () => {
    gateRead = () => Response.json({ runId: 'mine', ord: 1, prompt: 'Approve mine?', lifecycle: 'open', gateKind: 'def', choices: ['approve', 'reject'], receivedAt: new Date(Date.now() - 1000).toISOString() });
    await reload();
    const approve = await waitFor(() => {
      const found = screen.getAllByTestId('session-gate-choice').filter((el) => el.dataset['choiceKey'] === 'approve');
      expect(found).toHaveLength(1);
      return found[0]!;
    });
    fireEvent.click(screen.getByTestId('chat-needs-toggle'));
    expect(inNeeds()).toBe(false);
    chooseGate(approve);
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(crew.writes.map((w) => w.path)).toEqual(['/runs/mine/gate']));
  });

  it('stays in Needs you while its question could not be read here', async () => {
    gateRead = () => Response.json({ error: 'busy' }, { status: 503 });
    await reload();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(screen.queryAllByTestId('session-gate-choice')).toEqual([]);
    expect(screen.getByTestId('chat-needs-count')).toHaveTextContent('9');
  });
});
