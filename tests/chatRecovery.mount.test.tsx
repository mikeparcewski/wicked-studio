/**
 * The failed-path recovery as the real workspace wires it: ChatWorkspace mounted on a saved chat, the daemon
 * stubbed at fetch. Each case counts the POSTs to /chats/:id/messages, so "one send per press" and "nothing sent
 * on its own" are read off the wire, not off a harness.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow, useChatFlow } from '../src/store/chatFlow.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const id = 'failed-chat';
const RUN = '5f28def3-7c6a-4612-9416-2a20a9e78a6e';
const original = useCapabilities.getState();
const posts: unknown[] = [];
/** What the daemon answers to the next message POSTs, in order; the last one repeats. */
let answers: Array<() => Response | Promise<Response>>;
const refused = (body: Record<string, unknown>) => () => Response.json(body, { status: 409 });
const pathFailed = refused({
  code: 'turn_in_flight', chatId: id, runId: RUN, status: 'failed',
  error: `chat '${id}': its path ${RUN} is failed, not waiting for your turn — nothing was sent`,
});
const busy = refused({
  code: 'turn_in_flight', chatId: id, runId: RUN, status: 'executing',
  error: 'codex is still answering the previous message in this chat — wait for the reply. Nothing was sent.',
});
const accepted = () => Response.json({ seats: ['codex'], turnId: 't-new' }, { status: 202 });
const records = [
  { kind: 'user', turnId: 't1', at: 1000, text: 'Please condense the attached notes', seats: ['codex'] },
  { kind: 'seat', turnId: 't1', at: 1070, cliKey: 'codex', text: 'The seat could not start.', ok: false, usage: null },
];

beforeEach(() => {
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id);
  posts.length = 0;
  answers = [pathFailed];
  const admission = { scoped: { ok: true }, unscoped: { ok: true } };
  const roster = ['codex', 'claude'].map((key) => ({
    key, name: key, signed_in: true, work_eligible: true, enabled_for_council: true, chat_admission: admission,
  }));
  setCachedRoster(roster as unknown as RosterSeat[]);
  useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, window.location.href).pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST' && path === '/chats/' + id + '/messages') {
      posts.push(JSON.parse(String(init.body)) as unknown);
      const next = answers[Math.min(posts.length - 1, answers.length - 1)]!;
      return next();
    }
    if (path === '/workflows/catalog') return Response.json(catalog);
    if (path === '/chats/' + id + '/messages') return Response.json({
      chat: { id, cli: 'codex', title: 'Condense', status: 'open' }, messages: records, attachments: [],
    });
    if (path === '/chats/' + id) return Response.json({ seats: [], scope: { kind: 'project', projectId: 'p', repos: [] } });
    if (path === '/roster') return Response.json({ roster });
    if (path === '/projects') return Response.json({ projects: [] });
    if (path === '/repos') return Response.json({ repos: [] });
    if (path === '/system/cluster/options') return Response.json({ access: 'admin', guidance: 'available', status: null, guides: [] });
    return Response.json({}, { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
  resetCatalogV2();
  resetChatFlow();
  clearCachedRoster();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

async function mount() {
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  await screen.findByText('The seat could not start.');
  const box = await screen.findByRole('textbox', { name: 'Conversation message' }) as HTMLTextAreaElement;
  const send = screen.getByTestId('session-composer-send');
  return { box, send };
}
async function press(box: HTMLTextAreaElement, send: HTMLElement, words: string) {
  fireEvent.change(box, { target: { value: words } });
  await waitFor(() => expect(send).toBeEnabled());
  await act(async () => { fireEvent.click(send); });
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

it('shows the recovery for a failed path, keeps the draft and the history, and posts once', async () => {
  const { box, send } = await mount();
  const history = document.body.innerHTML.includes('Please condense the attached notes');
  expect(history).toBe(true);
  await press(box, send, 'Now list two headings');
  const notice = await screen.findByTestId('chat-recovery');
  expect(notice.textContent).toMatch(/helper path failed\. Nothing was sent\./);
  expect(document.body.textContent).not.toContain(RUN);
  expect(box.value).toBe('Now list two headings');
  expect(screen.getByText('Please condense the attached notes')).toBeInTheDocument();
  expect(screen.getByText('The seat could not start.')).toBeInTheDocument();
  expect(screen.queryByText('Now list two headings', { selector: 'p,li,div,span' })).toBeNull();
  await settle();
  expect(posts).toHaveLength(1); // no automatic retry
});

it('moves nothing until a button is pressed; Continue carries the draft unsent, once', async () => {
  const { box, send } = await mount();
  await press(box, send, 'Now list two headings');
  await screen.findByTestId('chat-recovery');
  await settle();
  expect(useChatFlow.getState().request).toBeNull();
  const go = screen.getByTestId('chat-recovery-new');
  await act(async () => { go.click(); go.click(); });
  const request = useChatFlow.getState().request!;
  expect(useSessionDrafts.getState().drafts[request.chatId]).toBe('Now list two headings');
  expect(posts).toHaveLength(1);
});

it('is one POST per press even on a double click, and a second press is a second send', async () => {
  let release!: () => void;
  answers = [() => new Promise<Response>((resolve) => { release = () => resolve(pathFailed()); }), pathFailed];
  const { box, send } = await mount();
  fireEvent.change(box, { target: { value: 'Now list two headings' } });
  await waitFor(() => expect(send).toBeEnabled());
  await act(async () => { send.click(); send.click(); });
  expect(posts).toHaveLength(1);
  await act(async () => { release(); });
  await screen.findByTestId('chat-recovery');
  await act(async () => { send.click(); });
  await waitFor(() => expect(posts).toHaveLength(2));
});

it('does not call a busy 409 a failed path, and a busy answer replaces a stale notice', async () => {
  answers = [pathFailed, busy];
  const { box, send } = await mount();
  await press(box, send, 'Now list two headings');
  await screen.findByTestId('chat-recovery');
  await act(async () => { send.click(); });
  expect((await screen.findByRole('alert')).textContent).toMatch(/still answering your previous message/);
  expect(screen.queryByTestId('chat-recovery')).toBeNull();
  expect(document.body.textContent).not.toContain(RUN);
  expect(box.value).toBe('Now list two headings');
  expect(posts).toHaveLength(2);
});

it('after a lost response, a busy 409 does not tell the person to wait and send the same text again', async () => {
  answers = [() => { throw new TypeError('Failed to fetch'); }, busy];
  const { box, send } = await mount();
  await press(box, send, 'Now list two headings');
  await screen.findByRole('alert');
  await act(async () => { send.click(); });
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/earlier message may have reached it/));
  expect(screen.getByRole('alert').textContent).not.toMatch(/Wait for the reply, then press Send/);
  expect(screen.queryByTestId('chat-recovery')).toBeNull();
  expect(posts).toHaveLength(2);
});

it('a success after the notice clears it and the draft', async () => {
  answers = [pathFailed, accepted];
  const { box, send } = await mount();
  await press(box, send, 'Now list two headings');
  await screen.findByTestId('chat-recovery');
  await act(async () => { send.click(); });
  await waitFor(() => expect(screen.queryByTestId('chat-recovery')).toBeNull());
  expect(posts).toHaveLength(2);
  await waitFor(() => expect(box.value).toBe(''));
});

it('after a lost response, a later failed-path 409 does not say nothing was sent', async () => {
  answers = [() => { throw new TypeError('Failed to fetch'); }, pathFailed];
  const { box, send } = await mount();
  await press(box, send, 'Now list two headings');
  expect((await screen.findByRole('alert')).textContent).toMatch(/may or may not have been sent/);
  await act(async () => { send.click(); });
  const notice = await screen.findByTestId('chat-recovery');
  expect(notice.textContent).toMatch(/may or may not have been sent/);
  expect(notice.textContent).not.toMatch(/Nothing was sent/);
  expect(screen.getByTestId('chat-recovery-new').textContent).toBe('Copy my message to a new chat');
  expect(posts).toHaveLength(2);
});
