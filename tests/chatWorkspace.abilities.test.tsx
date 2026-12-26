/** What a person can do in the chat, each case read off the wire: what was sent, once, and what was kept when it was not. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageChat, askPage } from '../src/components/chat/PageChat.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { openChatFlow, prepareChatDraft, resetChatFlow } from '../src/store/chatFlow.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { resetComposerSeats, useComposerSeats } from '../src/store/composerSeats.js';
import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';
import { useLiveChatsStore } from '../src/store/liveChats.js';
import { usePageChat } from '../src/store/pageChat.js';
import { useProjectsStore } from '../src/store/projects.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { clearRepoCache } from '../src/store/repoCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { makeUnit, makeView } from './factories.js';
import { jobProposal } from './jobFixtures.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';

const original = useCapabilities.getState();
const id = 'saved-chat';
const PROJECT = { id: 'notes', name: 'Notes', description: null, status: 'active', scope: 'project:notes', created_at: 1, updated_at: 2 };
const REPOS = ['alpha', 'beta', 'gamma'].map((name) => ({ id: name, name, root_path: '/code/' + name, default_branch: 'main', registered_at: 1 }));
const RECORDS = [
  { kind: 'user', turnId: 't1', at: 1000, text: 'What changed last week?', seats: ['codex'] },
  { kind: 'seat', turnId: 't1', at: 1010, cliKey: 'codex', text: 'Two releases went out.', ok: true, usage: null },
];
let crew: ChatCrew;
/** `GET /rigor`: what Crew says it can do with a chat that is already open. `null`: the read fails. */
let discovery: Record<string, unknown> | null;
let handoff: () => Response;
/** `null`: this Crew keeps no record of opinions. */
let advisories: unknown[] | null;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  discovery = { profiles: [], handoff: { supported: true, modes: ['next_safe'] }, modelsAtOpen: false };
  handoff = () => Response.json({ state: 'done', conversationId: id, lead: 'claude', new_chat: null });
  advisories = null;
  crew = stubChatCrew({ projects: [PROJECT], repos: REPOS, records: { [id]: RECORDS }, answer: (path, init) => {
    const post = init?.method === 'POST';
    if (path === '/rigor') return discovery === null ? Response.json({ error: 'down' }, { status: 503 }) : Response.json(discovery);
    if (post && path === `/rigor/jobs/${id}/handoff`) return handoff();
    if (path === `/conversations/${id}/advisories`) {
      if (advisories === null) return Response.json({}, { status: 404 });
      return post ? Response.json({ advisory: { thread: 'thread-1', seat: 'claude', question: 'q', kind: 'advisory', counted: false } }) : Response.json({ advisory: advisories });
    }
    return null;
  } });
  setCachedRoster(CHAT_ROSTER);
  resetComposerSeats();
  // Read already, and nobody picked for new work: every ready helper may join.
  useNewWorkSeatsStore.setState({ seats: null, state: 'ok', loaded: true, saving: false, error: null });
  clearRepoCache();
  useProjectsStore.setState({ projects: [PROJECT] as never });
  useLiveChatsStore.setState({ sessions: {}, retired: new Set() });
  usePageChat.setState({ open: {}, focus: {}, seed: {}, gen: {} });
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS, chatContext: true, chatAttachments: true, chatAnswerContext: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useSessionDrafts.setState({ drafts: {} });
  useComposerChips.setState({ byComposer: {} });
  useProjectsStore.setState({ projects: [] });
  useCapabilities.setState(original, true);
  window.history.replaceState(null, '', '/');
});

const box = () => screen.getByTestId('session-composer-input') as HTMLTextAreaElement;
const sends = () => crew.writes.filter((w) => w.path.endsWith('/messages')).map((w) => ({ path: w.path, body: w.body as { text: string; targets?: string[]; attachments?: string[]; context?: { page?: string } } }));
const opened = () => crew.writes.filter((w) => w.path === '/chats').map((w) => w.body as Record<string, unknown>);
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });

function fresh(project = '', draft?: string, runs: ReturnType<typeof makeView>[] = []) {
  const chat = draft ?? prepareChatDraft({ projectId: project });
  window.history.replaceState(null, '', conversationPath({ draft: chat, project }));
  return render(<ChatWorkspace navigate={vi.fn()} runs={runs} runsLoaded runChatId draftId={chat} initialProject={project} />);
}
async function saved(navigate = vi.fn()) {
  window.history.replaceState(null, '', conversationPath({ conversation: id }));
  const view = render(<ChatWorkspace navigate={navigate} runs={[]} runsLoaded runChatId />);
  await screen.findByText('Two releases went out.');
  return view;
}
async function say(words: string): Promise<void> {
  fireEvent.change(box(), { target: { value: words } });
  await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
  fireEvent.click(screen.getByTestId('session-composer-send'));
}
const picker = () => screen.getByTestId('chat-cli');
async function choose(helper: string): Promise<void> {
  await waitFor(() => expect(picker()).toBeEnabled());
  fireEvent.click(picker());
  fireEvent.click(screen.getAllByTestId('chat-cli-option').find((b) => b.dataset['key'] === helper)!);
}
const note = (name = 'notes.txt', type = 'text/plain') => new File(['words'], name, { type });
const transfer = (files: File[], text = '') => ({ files, types: files.length > 0 ? ['Files'] : ['text/plain'], getData: (kind: string) => (kind === 'text/plain' ? text : ''), items: [] });
const attached = () => within(screen.getByRole('list', { name: 'Files to attach' })).getAllByRole('listitem').map((li) => li.textContent);

describe('files', () => {
  it('takes files dropped on the conversation, and sends their ids once with the message', async () => {
    await saved();
    fireEvent.drop(screen.getByRole('region', { name: 'Conversation' }), { dataTransfer: transfer([note(), note()]) });
    // Two files of one name stay two files.
    await waitFor(() => expect(attached()).toEqual(['notes.txt', 'notes-2.txt']));
    expect(crew.writes).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove notes-2.txt' }));
    await say('Read this');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(crew.writes.filter((w) => w.path.endsWith('/attachments'))).toHaveLength(1);
    expect(sends()[0]).toMatchObject({ path: `/chats/${id}/messages`, body: { text: 'Read this', attachments: ['att-1'] } });
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull());
  });

  it('takes a pasted file, and leaves pasted words as words', async () => {
    await saved();
    fireEvent.paste(box(), { clipboardData: transfer([note('image.png', 'image/png')], 'copied words') });
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
    fireEvent.paste(box(), { clipboardData: transfer([note('image.png', 'image/png')]) });
    await waitFor(() => expect(attached()[0]).toMatch(/^pasted-.*\.png$/));
    expect(crew.writes).toEqual([]);
  });

  it('keeps the words and the files when the upload is refused', async () => {
    crew.answer = ((prior) => (path, init, url) => (path.endsWith('/attachments') ? Response.json({ error: 'That file is not readable' }, { status: 415 }) : prior(path, init, url)))(crew.answer);
    await saved();
    fireEvent.drop(screen.getByRole('region', { name: 'Conversation' }), { dataTransfer: transfer([note()]) });
    await say('Read this');
    expect(await screen.findByText(/That file is not readable/)).toBeVisible();
    expect(box()).toHaveValue('Read this');
    expect(attached()).toEqual(['notes.txt']);
    expect(sends()).toEqual([]);
  });

  it('offers no files on a Crew that takes none', async () => {
    useCapabilities.setState({ chatAttachments: false });
    await saved();
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    fireEvent.drop(screen.getByRole('region', { name: 'Conversation' }), { dataTransfer: transfer([note()]) });
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
  });
});

describe('what the chat can read', () => {
  it('opens on several repositories, chosen before the first message', async () => {
    fresh();
    const menu = await screen.findByRole('button', { name: 'What the agent can see' });
    await waitFor(() => { if (screen.queryByRole('menu') === null) fireEvent.click(menu); expect(screen.getByRole('menuitemcheckbox', { name: 'alpha' })).toBeInTheDocument(); });
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'alpha' }));
    if (screen.queryByRole('menu') === null) fireEvent.click(menu);
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'gamma' }));
    expect(crew.writes).toEqual([]);
    await say('Compare them');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opened()).toHaveLength(1);
    expect(opened()[0]).toMatchObject({ scopeKind: 'repo', repoRefs: ['alpha', 'gamma'] });
  });

  it('starts with the repositories, the helper and the job its opener named', async () => {
    const job = makeView({ id: 'run-1', status: 'failed', problem: 'Fix the login' } as never, [makeUnit({ id: 'run-1:u1', session_id: 'run-1' } as never)]);
    const chat = prepareChatDraft({ projectId: 'notes', repos: ['alpha', 'beta'], primary: 'claude', jobs: ['run-1'] });
    fresh('notes', chat, [job]);
    await waitFor(() => expect(picker()).toHaveAccessibleName(/claude/i));
    expect(screen.getByTestId('chat-scope')).toHaveTextContent(/login/i);
    await say('Why did it fail?');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opened()[0]).toMatchObject({ projectId: 'notes', repoRefs: ['alpha', 'beta'], primary: 'claude' });
    expect(sends()[0]!.body.context?.page).toContain('run-1');
  });

  it('adds a source with its chip, says it with the message, and only when it is on', async () => {
    await saved();
    await say('Without a source');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.context?.page).toBeUndefined();
    cleanup();
    await saved();
    const chip = screen.getAllByTestId('chat-scope-chip')[0]!;
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(screen.getAllByTestId('chat-scope-chip')[0]).toHaveAttribute('aria-pressed', 'true');
    await say('With a source');
    await waitFor(() => expect(sends()).toHaveLength(2));
    expect(sends()[1]!.body.context?.page).toBeTruthy();
  });
});

describe('a proposed job on screen', () => {
  it('Enter in the box sends a message, never an answer to the proposal, and the card never takes the focus', async () => {
    const proposal = jobProposal({ chatId: id, pid: `${id}:t1`, lineage: `${id}:t1` });
    crew.records[id] = [...RECORDS, { kind: 'proposal', turnId: 't1', at: 1011, proposal }];
    await saved();
    await screen.findByTestId('job-passage');
    box().focus();
    fireEvent.change(box(), { target: { value: 'Actually, one more question' } });
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(sends()).toHaveLength(1));
    await settle();
    expect(crew.writes.map((w) => w.path)).toEqual([`/chats/${id}/messages`]);
    expect(screen.getByTestId('job-passage')).toHaveAttribute('data-phase', 'proposed');
  });
});

describe('a chat that opened with a job and no message yet', () => {
  it('still lets the person choose who takes part, and tells Crew', async () => {
    const proposal = jobProposal({ chatId: id, pid: `${id}:t1`, lineage: `${id}:t1` });
    crew.records[id] = [{ kind: 'proposal', turnId: 't1', at: 1011, proposal }];
    crew.answer = ((prior) => (path, init, url) => (path === `/chats/${id}` && (init?.method ?? 'GET') === 'GET'
      ? Response.json({ chatId: id, seats: ['codex', 'claude'], scope: { kind: 'system', repos: [] } })
      : path === `/chats/${id}/seats` ? Response.json({ chatId: id, seats: [{ cliKey: 'codex', ok: true }], refused: [] }) : prior(path, init, url)))(crew.answer);
    window.history.replaceState(null, '', conversationPath({ conversation: id }));
    render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
    await screen.findByTestId('composer-seats');
    fireEvent.click(screen.getAllByTestId('composer-seat').find((b) => b.dataset['key'] === 'claude')!);
    await waitFor(() => expect(crew.writes).toEqual([{ method: 'POST', path: `/chats/${id}/seats`, body: { clis: ['codex'] } }]));
  });
});

describe('a part selected in the document open in this chat', () => {
  it('goes with the message as the exact element', async () => {
    const { registerInView, resetInView } = await import('../src/store/artifactInView.js');
    const { chipsToComposer } = await import('../src/components/editorHost/composerBridge.js');
    const ref = 'notes/launch-note';
    const proposal = { ...jobProposal({ chatId: id, pid: `${id}:t1`, lineage: `${id}:t1` }), kind: 'create' as never };
    crew.records[id] = [...RECORDS, { kind: 'proposal', turnId: 't1', at: 1011, proposal },
      { kind: 'proposal_decided', turnId: 't1', at: 1012, pid: proposal.pid, decision: 'go', result: { runId: 'run-doc', artifactRef: ref, adopted: false, stub: false } }];
    await saved();
    await settle();
    const binding = { artifactKey: 'doc', composerKey: `chatws:${id}`, kind: 'page', source: 'interactive-doc', title: 'Launch note', projectId: 'notes', docId: 'launch-note' };
    registerInView({ key: 'doc', ref, composerKey: binding.composerKey, title: 'Launch note', surface: () => 'pane', shown: () => 6, flush: async () => 6 });
    act(() => chipsToComposer(binding as never, [{ label: 'Buy', anchor: { kind: 'element', id: 'buy-2' } }]));
    await say('Make this one blue');
    await waitFor(() => expect(sends()).toHaveLength(1));
    resetInView();
    expect(sends()[0]!.body.context).toMatchObject({ artifact: { ref, version: 6, anchors: ['buy-2'] } });
    expect(sends()[0]!.body.text).toBe('About Buy: Make this one blue');
    await waitFor(() => expect(useComposerChips.getState().byComposer[binding.composerKey] ?? []).toEqual([]));
  });
});

describe('a prepared workflow', () => {
  const chip = { kind: 'workflow' as const, key: 'job:own', label: 'Domain model', workflowId: 'domain-extraction', job: true as const, card: 'analyze', option: null, depth: null };
  it('takes no files, and never drops one that is already there', async () => {
    const chat = prepareChatDraft({ projectId: 'notes' });
    fresh('notes', chat);
    fireEvent.drop(screen.getByRole('region', { name: 'Conversation' }), { dataTransfer: transfer([note()]) });
    await waitFor(() => expect(attached()).toEqual(['notes.txt']));
    act(() => useComposerChips.setState({ byComposer: { [chat]: [chip] } }));
    fireEvent.change(box(), { target: { value: 'Cover billing' } });
    expect(screen.getByTestId('chatws-workflow-files')).toBeVisible();
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    fireEvent.keyDown(box(), { key: 'Enter' });
    await settle();
    expect(crew.writes).toEqual([]);
    expect(attached()).toEqual(['notes.txt']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove notes.txt' }));
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled();
    fireEvent.drop(screen.getByRole('region', { name: 'Conversation' }), { dataTransfer: transfer([note()]) });
    expect(await screen.findByText(/A workflow starts without files/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Files to attach' })).toBeNull();
  });

  it('that came with its own repository keeps its project and context', async () => {
    const { startInChat } = await import('../src/store/inlineStart.js');
    const { useChatFlow } = await import('../src/store/chatFlow.js');
    await act(async () => { await startInChat({ workflowId: 'domain-extraction', askWords: 'What should the model cover?', repoRef: 'alpha', projectId: 'notes' }); });
    fresh('notes', useChatFlow.getState().request!.chatId);
    for (const name of ['Project scope', 'What the agent can see']) {
      fireEvent.click(await screen.findByRole('button', { name }));
      const items = [...screen.getByRole('menu').querySelectorAll('[role^="menuitem"]')];
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) expect(item).toHaveAttribute('aria-disabled', 'true');
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    }
  });
});

describe('ending and keeping', () => {
  it('ends the chat only when confirmed, and keeps its history', async () => {
    await saved();
    fireEvent.click(await screen.findByTestId('chatws-end'));
    fireEvent.click(screen.getByTestId('chatws-end-cancel'));
    expect(crew.writes).toEqual([]);
    fireEvent.click(screen.getByTestId('chatws-end'));
    fireEvent.click(screen.getByTestId('chatws-end-confirm'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a new conversation' })).toBeVisible());
    expect(crew.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST /chats/${id}/close`]);
    expect(screen.getByText('What changed last week?')).toBeInTheDocument();
    expect(screen.getByText('Two releases went out.')).toBeInTheDocument();
    expect(screen.queryByTestId('chatws-end')).toBeNull();
  });

  it('takes a capture on the empty chat', async () => {
    fresh('notes');
    expect(await screen.findByTestId('capture')).toBeInTheDocument();
    expect(crew.writes).toEqual([]);
  });
});

describe('a repository that is not indexed', () => {
  it('is said with the first question, and is indexed only when asked', async () => {
    const scope = { kind: 'repos', repos: [{ id: 'alpha', name: 'alpha' }], graph: { bound: false, reason: 'not indexed' }, dangling: [] };
    crew.answer = ((prior) => (path, init, url) => {
      if (init?.method === 'POST' && path === '/chats') {
        const { chatId } = JSON.parse(String(init.body)) as { chatId: string };
        return Response.json({ chatId, seats: [{ cliKey: 'codex', ok: true }], scope });
      }
      if (init?.method === 'POST' && path.startsWith('/repos/alpha')) return Response.json({ runId: 'r-index' });
      return prior(path, init, url);
    })(crew.answer);
    useCapabilities.setState({ chatWorkflows: ['analyze'] });
    window.history.replaceState(null, '', '/understand');
    const chips = [{ key: 'repo:alpha', kind: 'repo' as const, label: 'alpha', ref: 'alpha', on: true }];
    render(<PageChat kind="understand" runs={[]} navigate={vi.fn()} variant="inline" chips={chips} provider={{ knows: 'Reads alpha', data: () => [] }} />);
    act(() => askPage('understand', { text: 'Who calls deliver?', send: true, fresh: true }));
    const offer = await screen.findByTestId('analysis-index-offer');
    expect(opened()[0]).toMatchObject({ workflow: 'analyze' });
    expect(offer).toHaveTextContent('alpha is not indexed yet');
    expect(crew.writes.some((w) => w.path.startsWith('/repos/'))).toBe(false);
    fireEvent.click(screen.getByTestId('analysis-index-repo'));
    expect(await screen.findByTestId('analysis-index-started')).toBeVisible();
    expect(crew.writes.filter((w) => w.path.startsWith('/repos/'))).toHaveLength(1);
  });
});

describe('a message already sent on another page', () => {
  it('goes once as the chat opens, and never again after a reload', async () => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'Why did it fail?', send: true });
    const first = fresh('notes', chat);
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.text).toBe('Why did it fail?');
    await settle();
    expect(opened()).toHaveLength(1);
    first.unmount();
    fresh('notes', chat);
    await settle();
    expect(sends()).toHaveLength(1);
  });

  it('is not sent again by a reload that came before it left', async () => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'Why did it fail?', send: true });
    // A reload starts Studio again: only what the tab stored is left.
    const { takePendingSend } = await import('../src/store/chatFlow.js');
    takePendingSend(chat);
    fresh('notes', chat);
    await waitFor(() => expect(box()).toHaveValue('Why did it fail?'));
    await settle();
    expect(crew.writes).toEqual([]);
  });

  /** Crew is slow to say what it serves, so the message waits. */
  function hold(): () => void {
    let go!: () => void;
    const ready = new Promise<void>((resolve) => { go = resolve; });
    crew.answer = ((prior) => (path, init, url) => (path === '/rigor' ? ready.then(() => Response.json(discovery)) as never : prior(path, init, url)))(crew.answer);
    return go;
  }

  it.each(['Why did it fail? And who should look', 'Why did it fail?'])('is not sent for the person who left before it went and came Back (box: %s)', async (left) => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'Why did it fail?', send: true });
    const go = hold();
    const first = fresh('notes', chat);
    await waitFor(() => expect(box()).toHaveValue('Why did it fail?'));
    fireEvent.change(box(), { target: { value: left } });
    window.history.pushState(null, '', '/projects');
    first.unmount();
    fresh('notes', chat);
    await act(async () => { go(); });
    await settle();
    expect(box()).toHaveValue(left);
    expect(crew.writes).toEqual([]);
  });

  it('is not sent once the person edited it, also when the first words are back', async () => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'Why did it fail?', send: true });
    const go = hold();
    fresh('notes', chat);
    fireEvent.change(box(), { target: { value: 'Why did it' } });
    fireEvent.change(box(), { target: { value: 'Why did it fail?' } });
    await act(async () => { go(); });
    await settle();
    expect(crew.writes).toEqual([]);
  });

  it('is not sent into another project chosen while it waited', async () => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'Why did it fail?', send: true });
    const go = hold();
    fresh('notes', chat);
    fireEvent.click(await screen.findByRole('button', { name: 'Project scope' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'This workspace' }));
    await act(async () => { go(); });
    await settle();
    expect(box()).toHaveValue('Why did it fail?');
    expect(crew.writes).toEqual([]);
  });

  it('words that only wait in the box are never sent', async () => {
    const chat = openChatFlow({ projectId: 'notes', seedText: 'A draft' });
    fresh('notes', chat);
    await waitFor(() => expect(box()).toHaveValue('A draft'));
    await settle();
    expect(crew.writes).toEqual([]);
  });
});

describe('who answers', () => {
  it.each([['fails', null], ['offers no handoff', { profiles: [], handoff: { supported: false, modes: [] } }]])('an open chat keeps its helper when discovery %s', async (_name, answer) => {
    discovery = answer;
    await saved();
    await settle();
    expect(picker()).toBeDisabled();
    expect(picker()).toHaveAccessibleName(/codex.*set for this chat/i);
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.targets).toEqual(['codex']);
    expect(crew.writes.some((w) => w.path.includes('/handoff'))).toBe(false);
  });

  it('a new chat can still choose its helper when discovery fails', async () => {
    discovery = null;
    fresh();
    await choose('claude');
    await say('Hello');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opened()[0]).toMatchObject({ primary: 'claude' });
  });

  it('on a Crew that answers with a team, every helper that can chat joins and the chosen one leads', async () => {
    useCapabilities.setState({ askPath: true });
    fresh();
    await choose('claude');
    await say('Hello');
    await waitFor(() => expect(sends()).toHaveLength(1));
    // Without the others there is nobody to review the answer or to build what it proposes.
    expect(opened()[0]).toMatchObject({ primary: 'claude', clis: ['claude', 'codex'] });
  });

  /** Settings > "Use <helper> for new work", as Crew answers it. `null` seats: nothing picked. */
  function picks(answer: () => Response | Promise<Response>): void {
    useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false });
    crew.answer = ((prior) => (path, init, url) => (path === '/settings' ? answer() : prior(path, init, url)))(crew.answer);
    useCapabilities.setState({ askPath: true });
  }
  const setting = (seats: string[] | null) => () => Response.json({ settings: { newWorkSeats: seats } });
  async function team(lead?: string): Promise<unknown> {
    if (lead !== undefined) await choose(lead);
    await say('Hello');
    await waitFor(() => expect(sends()).toHaveLength(1));
    return opened()[0]!['clis'];
  }

  it.each([
    ['only Claude is picked', ['claude'], undefined, ['claude']],
    ['both are picked', ['claude', 'codex'], 'claude', ['claude', 'codex']],
    ['Codex was chosen to answer and only Claude is picked', ['claude'], 'codex', ['codex', 'claude']],
    ['the setting names a helper that is gone', ['old-helper'], 'claude', ['claude']],
  ])('only the helpers picked for new work join by themselves: %s', async (_name, seats, lead, joined) => {
    picks(setting(seats));
    fresh();
    expect(await team(lead)).toEqual(joined);
    expect(screen.queryByTestId('chatws-team-note')).toBeNull();
  });

  it('a helper switched off here stays off, and one added by hand joins though it is not picked', async () => {
    picks(setting(['claude', 'codex']));
    useComposerSeats.setState({ dropped: ['codex'], picked: [] });
    fresh();
    expect(await team('claude')).toEqual(['claude']);
    cleanup();
    crew.writes.length = 0;
    useNewWorkSeatsStore.setState({ seats: ['claude'] });
    useComposerSeats.setState({ dropped: [], picked: ['codex'] });
    fresh();
    expect(await team('claude')).toEqual(['claude', 'codex']);
  });

  it('waits for a setting that is still being read, and then follows it', async () => {
    let go!: () => void;
    const ready = new Promise<void>((resolve) => { go = resolve; });
    picks(() => ready.then(() => setting(['claude'])()) as never);
    fresh();
    await choose('claude');
    await say('Hello');
    await settle();
    expect(crew.writes).toEqual([]);
    await act(async () => { go(); });
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opened()[0]!['clis']).toEqual(['claude']);
  });

  it('with nobody chosen, the message waits for the setting too, and goes to a picked helper, once', async () => {
    let go!: () => void;
    const ready = new Promise<void>((resolve) => { go = resolve; });
    picks(() => ready.then(() => setting(['claude'])()) as never);
    fresh();
    await say('Hello');
    await settle();
    expect(crew.writes).toEqual([]);
    expect(box()).toHaveValue('Hello');
    await act(async () => { go(); });
    await waitFor(() => expect(sends()).toHaveLength(1));
    await settle();
    expect(opened()).toHaveLength(1);
    expect(opened()[0]).toMatchObject({ primary: 'claude', clis: ['claude'] });
  });

  it('adds nobody when the setting could not be read, and says so', async () => {
    picks(() => Response.json({ error: 'busy' }, { status: 503 }));
    fresh();
    expect(await team('claude')).toEqual(['claude']);
    expect(await screen.findByTestId('chatws-team-note')).toHaveTextContent(/could not read which helpers are picked/i);
  });

  it.each([['codex', 'codex'], ['codex#studio_0123456789abcdef0123456789abcdef', 'Codex for docs']])('Codex and a named Codex profile are both offered under their own names, and %s is the one sent', async (key, name) => {
    const profile = { ...CHAT_ROSTER[0]!, key: 'codex#studio_0123456789abcdef0123456789abcdef', name: 'Codex for docs', display_name: 'Codex for docs',
      seat_defaults: { name: 'Codex for docs', provider: { kind: 'cli', key: 'codex' }, model: null, effort: null } } as never;
    setCachedRoster([...CHAT_ROSTER, profile]);
    picks(setting([key]));
    fresh();
    await waitFor(() => expect(picker()).toBeEnabled());
    fireEvent.click(picker());
    expect(screen.getAllByTestId('chat-cli-option').map((b) => b.dataset['key'])).toEqual(['codex', 'claude', 'codex#studio_0123456789abcdef0123456789abcdef']);
    fireEvent.click(screen.getAllByTestId('chat-cli-option').find((b) => b.dataset['key'] === key)!);
    expect(picker()).toHaveAccessibleName(new RegExp(name, 'i'));
    await say('Hello');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opened()[0]).toMatchObject({ primary: key, clis: [key] });
    expect(sends()[0]!.body.targets).toEqual([key]);
  });

  const DOCS = 'codex#studio_0123456789abcdef0123456789abcdef';
  it.each([
    ['nothing is picked: the profile waits to be asked', null, ['claude', 'codex']],
    ['Claude and Codex are picked, the profile is not', ['claude', 'codex'], ['claude', 'codex']],
    ['the profile is picked and Codex is not', ['claude', DOCS], ['claude', DOCS]],
    ['both are picked', ['claude', 'codex', DOCS], ['claude', 'codex', DOCS]],
  ])('a chat and a job opened beside it take the same helpers when %s', async (_name, seats, joined) => {
    setCachedRoster([...CHAT_ROSTER, { ...CHAT_ROSTER[0]!, key: DOCS, name: 'Codex for docs', display_name: 'Codex for docs',
      seat_defaults: { name: 'Codex for docs', provider: { kind: 'cli', key: 'codex' }, model: null, effort: null } } as never].map((seat) => ({ ...seat, binary: seat.key.split('#')[0]! })) as never);
    picks(setting(seats));
    fresh();
    expect(await team('claude')).toEqual(joined);
    expect(opened()[0]!['primary']).toBe('claude');
    expect(picker()).toHaveAccessibleName(/claude/i);
    crew.writes.length = 0;
    const { postJob } = await import('../src/store/inlineStart.js');
    await act(async () => { await postJob({ card: 'bug', option: null, depth: null, words: 'Fix it', source: 'pick', chatId: null, projectId: null, pickKey: 'same' + String(seats), lead: 'claude' }).catch(() => undefined); });
    expect(opened()[0]!['clis']).toEqual(joined);
  });

  it('a remembered Codex is not swapped for its profile', async () => {
    localStorage.setItem('wicked.chat.cli', JSON.stringify('codex'));
    setCachedRoster([{ ...CHAT_ROSTER[0]!, key: 'codex#studio_0123456789abcdef0123456789abcdef', display_name: 'Codex for docs', seat_defaults: { name: 'Codex for docs', provider: { kind: 'cli', key: 'codex' }, model: null, effort: null } } as never, ...CHAT_ROSTER]);
    fresh();
    await say('Hello');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.targets).toEqual(['codex']);
  });

  it('a page’s own chat follows the same setting', async () => {
    picks(setting(['claude']));
    window.history.replaceState(null, '', '/repos');
    render(<PageChat kind="repos" runs={[]} navigate={vi.fn()} variant="inline" provider={{ knows: 'Repositories', data: () => [] }} />);
    await screen.findByTestId('session-composer-input');
    expect(await team('claude')).toEqual(['claude']);
  });

  it('hands the chat over before the message, in the same conversation', async () => {
    await saved();
    await choose('claude');
    expect(crew.writes).toEqual([]);
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(crew.writes.map((w) => w.path)).toEqual([`/rigor/jobs/${id}/handoff`, `/chats/${id}/messages`]);
    expect(sends()[0]!.body.targets).toEqual(['claude']);
  });

  it.each([
    ['refuses', () => Response.json({ state: 'refused', refused: { why: 'Wait for the current answer.' } })],
    ['fails', () => Response.json({ error: 'Handoff failed' }, { status: 409 })],
  ])('keeps the draft and the current helper when the handoff %s', async (_name, answer) => {
    handoff = answer;
    await saved();
    await choose('claude');
    await say('Go on');
    expect(await screen.findByText(/Wait for the current answer|Handoff failed/)).toBeVisible();
    expect(box()).toHaveValue('Go on');
    expect(sends()).toEqual([]);
    // The chat is still its helper's: choosing that one again sends without a handoff.
    await choose('codex');
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.targets).toEqual(['codex']);
    expect(crew.writes.filter((w) => w.path.includes('/handoff'))).toHaveLength(1);
  });
});

describe('the helper shown is the helper used', () => {
  it('a chosen next helper is not silently replaced when the helper list is read again and Crew fails to answer', async () => {
    await saved();
    await choose('claude');
    expect(picker()).toHaveAccessibleName(/claude/i);
    discovery = null;
    await act(async () => { setCachedRoster([...CHAT_ROSTER]); });
    await settle();
    const shown = /claude/i.test(picker().getAttribute('aria-label') ?? picker().textContent ?? '') ? 'claude' : 'codex';
    await say('Go on');
    await waitFor(() => expect(crew.writes.length).toBeGreaterThan(0));
    await settle();
    const handed = crew.writes.some((w) => w.path.endsWith('/handoff'));
    expect({ shown, handed, targets: sends()[0]?.body.targets }).toEqual({ shown: 'claude', handed: true, targets: ['claude'] });
  });

  it('a lead changed in another tab is the one shown and the one asked', async () => {
    let lead = 'codex';
    crew.answer = ((prior) => (path, init, url) => (path === `/chats/${id}/messages` && (init?.method ?? 'GET') === 'GET'
      ? Response.json({ chat: { id, cli: lead, title: 'Lantern', status: 'open' }, messages: RECORDS, attachments: [] }) : prior(path, init, url)))(crew.answer);
    await saved();
    expect(picker()).toHaveAccessibleName(/codex/i);
    lead = 'claude';
    await waitFor(() => expect(picker()).toHaveAccessibleName(/claude/i), { timeout: 8000 });
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body.targets).toEqual(['claude']);
    expect(crew.writes.some((w) => w.path.endsWith('/handoff'))).toBe(false);
  }, 15_000);
});

describe('a lead changed elsewhere after this tab changed it', () => {
  it('is followed once Crew has confirmed this tab’s own change', async () => {
    let lead = 'codex';
    handoff = () => { lead = 'claude'; return Response.json({ state: 'done', conversationId: id, lead: 'claude', new_chat: null }); };
    crew.answer = ((prior) => (path, init, url) => (path === `/chats/${id}/messages` && (init?.method ?? 'GET') === 'GET'
      ? Response.json({ chat: { id, cli: lead, title: 'Lantern', status: 'open' }, messages: RECORDS, attachments: [] }) : prior(path, init, url)))(crew.answer);
    await saved();
    await choose('claude');
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    const reads = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).includes(`/chats/${id}/messages`) && (init?.method ?? 'GET') === 'GET').length;
    const seen = reads();
    await waitFor(() => expect(reads()).toBeGreaterThan(seen + 1), { timeout: 12_000 });
    expect(picker()).toHaveAccessibleName(/claude/i);
    lead = 'codex';
    await waitFor(() => expect(picker()).toHaveAccessibleName(/codex/i), { timeout: 8000 });
  }, 25_000);
});

describe('a second opinion', () => {
  const offer = () => screen.queryByRole('button', { name: 'Ask for an opinion' });
  async function pickAdviser(): Promise<void> {
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for an opinion' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /claude/i }));
  }

  it('is not offered when Crew keeps no opinions, also on a Crew with rigor profiles', async () => {
    discovery = { ...discovery, profiles: ['auto'] };
    await saved();
    await settle();
    expect(offer()).toBeNull();
    // An ordinary message still goes to the chat's own helper, and only there.
    await say('Go on');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]).toMatchObject({ path: `/chats/${id}/messages`, body: { targets: ['codex'] } });
    expect(opened()).toEqual([]);
  });

  it('is not offered when Crew could not say', async () => {
    crew.answer = ((prior) => (path, init, url) => (path.endsWith('/advisories') ? Response.json({ error: 'down' }, { status: 503 }) : prior(path, init, url)))(crew.answer);
    await saved();
    await settle();
    expect(offer()).toBeNull();
  });

  it('is offered only once Crew has answered for this chat, and not for the next one', async () => {
    let answer!: (response: Response) => void;
    const late = new Promise<Response>((resolve) => { answer = resolve; });
    crew.answer = ((prior) => (path, init, url) => (path === `/conversations/${id}/advisories` ? late.then((r) => r.clone()) as never : prior(path, init, url)))(crew.answer);
    const view = await saved();
    await settle();
    expect(offer()).toBeNull();
    // Another chat, whose Crew answer is no: the first chat's late yes is not its own.
    window.history.replaceState(null, '', conversationPath({ conversation: 'other-chat' }));
    view.rerender(<ChatWorkspace key="other" navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
    await act(async () => { answer(Response.json({ advisory: [] })); });
    await settle();
    expect(offer()).toBeNull();
    cleanup();
    await saved();
    expect(await screen.findByRole('button', { name: 'Ask for an opinion' })).toBeVisible();
    expect(crew.writes).toEqual([]);
  });

  it('keeps the question and the helper when Crew refuses, and opens no other chat', async () => {
    advisories = [];
    crew.answer = ((prior) => (path, init, url) => (path.endsWith('/advisories') && init?.method === 'POST'
      ? Response.json({ error: 'Crew could not open the read-only advisor.' }, { status: 409 }) : prior(path, init, url)))(crew.answer);
    await saved();
    await pickAdviser();
    await say('Is that right?');
    expect(await screen.findByText(/could not open the read-only advisor/)).toBeVisible();
    await settle();
    expect(box()).toHaveValue('Is that right?');
    expect(offer()).toHaveTextContent('Ask 1');
    expect(crew.writes.map((w) => w.path)).toEqual([`/conversations/${id}/advisories`]);
    expect(screen.queryByText('Advisory opinion')).toBeNull();
  });

  it('asks through Crew’s own record, and copies nothing, when Crew keeps opinions', async () => {
    advisories = [];
    await saved();
    await settle();
    await pickAdviser();
    await say('Is that right?');
    await waitFor(() => expect(crew.writes).toHaveLength(1));
    await settle();
    expect(crew.writes).toEqual([{ method: 'POST', path: `/conversations/${id}/advisories`, body: { seat: 'claude', question: 'Is that right?' } }]);
    expect(await screen.findByText('Advisory opinion')).toBeInTheDocument();
  });
});
