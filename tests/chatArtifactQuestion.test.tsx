import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';
import { askAbout } from '../src/board/askAbout.js';
import { handToChat } from '../src/board/chatMoves.js';
import { artifactOfChips, messageWithAbout } from '../src/board/aboutChips.js';
import { chipsToComposer } from '../src/components/editorHost/composerBridge.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import type { ArtifactBinding } from '../src/editors/hostApi.js';
import { registerInView, resetInView, peekAskAboutSeed } from '../src/store/artifactInView.js';
import { useAskDock } from '../src/store/askDock.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { freshChat, resetChatFlow, useChatFlow } from '../src/store/chatFlow.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { useLiveChatsStore } from '../src/store/liveChats.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const original = useCapabilities.getState();
const deck: ArtifactBinding = {
  artifactKey: 'made:p/deck', composerKey: 'made:p/deck', kind: 'deck',
  source: 'interactive-doc', title: 'April plan', projectId: 'p', docId: 'deck',
};
const unfiled = { ...deck, projectId: 'default', artifactKey: 'made:default/deck', composerKey: 'made:default/deck' };
const admission = { scoped: { ok: true }, unscoped: { ok: true } };
const roster = [{ key: 'codex', name: 'Codex', signed_in: true, work_eligible: true, enabled_for_council: true, chat_admission: admission }];
const opens: Record<string, unknown>[] = [];
const sent: { path: string; body: { text: string; context?: unknown } }[] = [];
const checked: string[] = [];
let runs: { session: { chat_id: string; project_id: string; created_at: number } }[];
let project: string | null;
let head: number | null;
let failMessage: boolean;
let lastOpen: string;
let recipient: string | undefined;

function place(binding: ArtifactBinding, before: number, after = before) {
  let shown = before;
  return registerInView({
    key: binding.artifactKey, ref: (binding.projectId === 'default' ? '_unfiled' : binding.projectId) + '/deck',
    composerKey: binding.composerKey, title: binding.title, surface: () => 'full',
    shown: () => shown, flush: async () => { shown = after; return after; },
  });
}

beforeEach(() => {
  resetChatFlow();
  window.history.replaceState(null, '', '/projects/p/made');
  sessionStorage.clear();
  localStorage.clear();
  opens.length = sent.length = checked.length = 0;
  runs = [];
  project = 'p';
  head = null;
  failMessage = false;
  lastOpen = '';
  recipient = undefined;
  useAskDock.setState({ request: null });
  useLiveChatsStore.setState({ sessions: {}, retired: new Set() });
  setCachedRoster(roster as unknown as RosterSeat[]);
  useCapabilities.setState({ loaded: true, chatList: true, chatContext: true, chatJobProposals: true, workflowCatalogV2: true });
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, window.location.href).pathname.replace(/^\/api\/v1/, '');
    const body = JSON.parse(String(init?.body ?? '{}'));
    const scope = { kind: project ? 'project' : 'system', repos: [], ...(project ? { projectId: project } : {}) };
    if (init?.method === 'POST' && path === '/chats') {
      opens.push(body);
      lastOpen = body.chatId;
      return Response.json({ chatId: lastOpen, scope, seats: [{ cliKey: 'codex', ok: true }] });
    }
    if (init?.method === 'POST' && path.endsWith('/messages')) {
      sent.push({ path, body });
      if (failMessage) return Response.json({ error: 'Message failed' }, { status: 409 });
      return Response.json({ seats: ['codex'], turnId: 'turn-1' });
    }
    if (path === '/runs') return Response.json({ runs });
    if (path === '/roster') return Response.json({ roster });
    if (path === '/projects') return Response.json({ projects: [{ id: 'p', name: 'April', status: 'active' }] });
    if (path === '/repos') return Response.json({ repos: [] });
    if (path === '/workflows/catalog') return Response.json(catalog);
    if (path.endsWith('/messages')) return Response.json({
      chat: { id: path.split('/')[2], cli: 'codex', title: 'Project discussion', status: 'open' },
      messages: [], attachments: [],
    });
    if (path.startsWith('/chats/')) {
      const id = path.split('/')[2]!;
      checked.push(id);
      return Response.json({ chatId: recipient ?? id, seats: ['codex'], scope });
    }
    if (path.endsWith('/api/versions') && head !== null) return Response.json({ head, versions: [] });
    return Response.json({}, { status: 404 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetInView();
  useComposerChips.setState({ byComposer: {} });
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
  resetCatalogV2();
  clearCachedRoster();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

function openDestination(id: string, overrideProject?: string) {
  const fresh = freshChat(id);
  const route = conversationPath(fresh ? { draft: id, project: fresh.projectId } : { conversation: id });
  window.history.replaceState(null, '', route);
  return render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId entryKey={route}
    initialProject={overrideProject ?? fresh?.projectId ?? ''} draftId={fresh ? id : null} />);
}
const destination = () => useChatFlow.getState().request!.chatId;
const input = () => screen.getByTestId('session-composer-input');
async function submit(words = 'Which total is correct?') {
  fireEvent.change(input(), { target: { value: words } });
  const button = screen.getByTestId('session-composer-send');
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

it('waits for this placement and opens only the verified chat without replacing its draft or posting', async () => {
  runs = [
    { session: { chat_id: 'foreign', project_id: 'elsewhere', created_at: 4 } },
    { session: { chat_id: 'owner', project_id: 'p', created_at: 1 } },
  ];
  useSessionDrafts.getState().setDraft('chatws:owner', 'Earlier note');
  const unmount = place(deck, 3, 4);
  place({ ...deck, artifactKey: 'other', composerKey: 'other' }, 9);
  await askAbout(deck);
  unmount();
  expect(checked).toEqual(['owner']);
  expect(destination()).toBe('owner');
  expect(peekAskAboutSeed()).toBeNull();
  expect(useAskDock.getState().request).toBeNull();
  expect(freshChat('owner')).toBeNull();
  openDestination('owner');
  expect(await screen.findByText('about: April plan · v4')).toBeVisible();
  expect(input()).toHaveValue('Earlier note');
  await screen.findByText('Project discussion');
  expect(opens).toHaveLength(0);
  expect(sent).toHaveLength(0);
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({ path: '/chats/owner/messages', body: { context: { artifact: { ref: 'p/deck', version: 4 } } } });
  expect(screen.queryByText('about: April plan · v4')).toBeNull();
});

it('an Unfiled pick keeps version zero and seeds only its own document on the first deliberate send', async () => {
  project = null;
  const unmount = place(unfiled, 0);
  await askAbout(unfiled);
  unmount();
  const draft = destination();
  expect(freshChat(draft)).toEqual({ projectId: null });
  expect(JSON.stringify(sessionStorage)).not.toContain('April plan');
  expect(JSON.stringify(sessionStorage)).not.toContain('_unfiled/deck');
  openDestination(draft);
  expect(screen.getByText('about: April plan · v0')).toBeVisible();
  expect(opens).toEqual([]);
  expect(sent).toEqual([]);
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(opens[0]).toMatchObject({ scopeKind: 'system', seedFromArtifact: '_unfiled/deck' });
  expect(opens[0]).not.toHaveProperty('projectId');
  expect(opens[0]).not.toHaveProperty('repoRefs');
  expect(sent[0]?.body.context).toEqual({ artifact: { ref: '_unfiled/deck', version: 0 } });
});

it.each(['owner', 'later-helper'])('a remembered helper switch cannot misdirect a fresh pick for %s', async (latest) => {
  const ancestors = latest === 'owner' ? ['older-chat'] : ['owner'];
  sessionStorage.setItem('wicked:chatws-conversation', JSON.stringify({ chat: latest, ancestors, lead: 'codex', project: 'p' }));
  runs = [{ session: { chat_id: 'owner', project_id: 'p', created_at: 1 } }];
  place(deck, 5);
  await askAbout(deck);
  openDestination(destination());
  expect(screen.getByText('about: April plan · v5')).toBeVisible();
  await screen.findByText('Project discussion');
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.path).toBe('/chats/owner/messages');
});

it('removal discards the attachment and its scope seed', async () => {
  project = null;
  place(unfiled, 4);
  await askAbout(unfiled);
  openDestination(destination());
  fireEvent.click(screen.getByRole('button', { name: 'Remove about: April plan · v4' }));
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(opens[0]).not.toHaveProperty('seedFromArtifact');
  expect(sent[0]?.body.context).toBeUndefined();
});

it('choosing platform-only access on an Unfiled draft keeps the version without adding repository access', async () => {
  project = null;
  place(unfiled, 3);
  await askAbout(unfiled);
  openDestination(destination());
  fireEvent.click(screen.getByRole('button', { name: 'What the agent can see' }));
  expect(screen.getAllByText('Repositories linked to the document').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText('Platform context'));
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(opens[0]?.scopeKind).toBe('system');
  expect(opens[0]).not.toHaveProperty('seedFromArtifact');
  expect(sent[0]?.body.context).toEqual({ artifact: { ref: '_unfiled/deck', version: 3 } });
});

it('the on-screen chat composer keeps the picked document instead of opening a second chat', async () => {
  openDestination('owner');
  await screen.findByText('Project discussion');
  const showing = { ...deck, composerKey: 'chatws:owner' };
  place(showing, 6);
  await act(async () => { await askAbout(showing); });
  expect(useChatFlow.getState().request).toBeNull();
  expect(input()).toHaveFocus();
  expect(screen.getByText('about: April plan · v6')).toBeVisible();
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body.context).toEqual({ artifact: { ref: 'p/deck', version: 6 } });
});

it('a separately reopened child of a remembered switch never inherits the owner’s pending attachment', async () => {
  sessionStorage.setItem('wicked:chatws-conversation', JSON.stringify({ chat: 'sibling', ancestors: ['owner'], lead: 'codex', project: 'p' }));
  runs = [{ session: { chat_id: 'owner', project_id: 'p', created_at: 1 } }];
  place(deck, 5);
  await askAbout(deck);
  openDestination('sibling');
  await screen.findByText('Project discussion');
  expect(screen.queryByText('about: April plan · v5')).toBeNull();
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.path).toBe('/chats/sibling/messages');
  expect(sent[0]?.body.context).toBeUndefined();
  expect(useComposerChips.getState().byComposer['chatws:owner']).toHaveLength(1);
});

it.each(['foreign', 'wrong-id'])('ignores unverified origin %s and keeps the new draft in its own project', async (why) => {
  runs = [{ session: { chat_id: 'owner', project_id: 'p', created_at: 1 } }];
  if (why === 'foreign') project = 'elsewhere';
  else recipient = 'different';
  await askAbout(deck);
  expect(destination()).not.toBe('owner');
  expect(freshChat(destination())).toEqual({ projectId: 'p' });
  expect(useComposerChips.getState().byComposer['chatws:owner']).toBeUndefined();
  expect(opens).toEqual([]);
  expect(sent).toEqual([]);
});

it('does not send an attachment into a different project or attach it to another draft', async () => {
  place(deck, 8);
  await askAbout(deck);
  const id = destination();
  const first = openDestination(id, 'elsewhere');
  await submit();
  expect(await screen.findByText(/belongs to another project/)).toBeVisible();
  expect(input()).toHaveValue('Which total is correct?');
  expect(opens).toEqual([]);
  expect(sent).toEqual([]);
  first.unmount();
  openDestination('unrelated');
  expect(screen.queryByText('about: April plan · v8')).toBeNull();
});

it('a failed first send keeps both the chip and the question for a retry on the open conversation', async () => {
  failMessage = true;
  head = 7;
  await askAbout(deck);
  openDestination(destination());
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  await waitFor(() => expect(input()).toHaveValue('Which total is correct?'));
  expect(screen.getByText('about: April plan · v7')).toBeVisible();
  head = 8;
  failMessage = false;
  await submit();
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(opens).toHaveLength(1);
  expect(sent[1]?.path).toBe('/chats/' + lastOpen + '/messages');
  expect(sent[1]?.body.context).toEqual({ artifact: { ref: 'p/deck', version: 7 } });
});

it('unreadable version stays unsent, and a new read of this exact document can recover', async () => {
  await askAbout(deck);
  openDestination(destination());
  await submit();
  expect(await screen.findByText(/Could not confirm the document version/)).toBeVisible();
  expect(opens).toEqual([]);
  expect(sent).toEqual([]);
  head = 3;
  await submit();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body.context).toEqual({ artifact: { ref: 'p/deck', version: 3 } });
});

it('a service without artifact context receives only the visible subject and question', async () => {
  useCapabilities.setState({ chatContext: false });
  await askAbout(deck);
  openDestination(destination());
  expect(screen.getByText('about: April plan (title only)')).toBeVisible();
  await submit('Check totals');
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]?.body.text).toBe('About April plan: Check totals');
  expect(sent[0]?.body.context).toBeUndefined();
  expect(opens[0]).not.toHaveProperty('seedFromArtifact');
});

it('leaving the page while an edit settles cancels the delayed navigation', async () => {
  let settle!: (value: number) => void;
  const edit = new Promise<number>(resolve => { settle = resolve; });
  registerInView({ key: deck.artifactKey, composerKey: deck.composerKey, title: deck.title, ref: 'p/deck',
    surface: () => 'full', shown: () => 3, flush: () => edit });
  const asking = askAbout(deck);
  window.history.replaceState(null, '', '/projects/elsewhere');
  await act(async () => { settle(4); await asking; });
  expect(useChatFlow.getState().request).toBeNull();
  expect(useAskDock.getState().request).toBeNull();
});

describe('a part selected in a job’s document', () => {
  const job: ArtifactBinding = { ...deck, artifactKey: 'run:r1:deck', composerKey: 'run:r1' };
  // Two buttons, both named "Buy": only the element says which one.
  const pick = (id: string) => chipsToComposer(job, [{ label: 'Buy', anchor: { kind: 'element', id } }]);
  function hand(opts: { chatId?: string } = {}) {
    const chips = useComposerChips.getState().byComposer[job.composerKey]!;
    handToChat(messageWithAbout('Make this one blue', chips), { projectId: 'p', ...opts, artifact: { ...artifactOfChips(chips)!, composerKey: job.composerKey } });
  }

  it('goes to a new chat as the exact element, at the version shown', async () => {
    place(job, 4);
    pick('buy-1');
    pick('buy-2');
    hand();
    await waitFor(() => expect(useChatFlow.getState().request).not.toBeNull());
    openDestination(destination());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body.context).toEqual({ artifact: { ref: 'p/deck', version: 4, anchors: ['buy-2'] } });
  });

  it('waits in the job’s own chat with its part named, and goes with the message', async () => {
    place(job, 4);
    pick('buy-2');
    hand({ chatId: 'owner' });
    await waitFor(() => expect(useChatFlow.getState().request).not.toBeNull());
    openDestination('owner');
    expect(await screen.findByText('about: April plan · v4 · 1 part selected')).toBeVisible();
    await screen.findByText('Project discussion');
    expect(sent).toEqual([]);
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
    fireEvent.click(screen.getByTestId('session-composer-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body.context).toEqual({ artifact: { ref: 'p/deck', version: 4, anchors: ['buy-2'] } });
  });

  it('stays unsent, words kept, when the version it was picked in cannot be read', async () => {
    head = 9;
    pick('buy-2');
    hand();
    await waitFor(() => expect(useChatFlow.getState().request).not.toBeNull());
    openDestination(destination());
    expect(await screen.findByText(/Could not confirm the part you selected/)).toBeVisible();
    expect(input()).toHaveValue('About Buy: Make this one blue');
    expect(opens).toEqual([]);
    expect(sent).toEqual([]);
  });
});
