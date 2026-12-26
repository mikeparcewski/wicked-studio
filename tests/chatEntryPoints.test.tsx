/**
 * Studio has one chat. Every way into it opens that chat with the project, app, document or job the person is on, and
 * sends nothing. Old chat addresses land there too, and no part of the earlier chat window is ever drawn.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { App } from '../src/App.js';
import { askAbout } from '../src/board/askAbout.js';
import { seedNewChat } from '../src/board/chatMoves.js';
import { openAskDock, useAskDock } from '../src/store/askDock.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { freshChat, openChat, openChatFlow, resetChatFlow } from '../src/store/chatFlow.js';
import { useChatWindow } from '../src/store/chatWindow.js';
import { useJobBinding } from '../src/store/jobBinding.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { useProjectsStore } from '../src/store/projects.js';
import { clearCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { makeUnit, makeView } from './factories.js';
import { READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';
import { openEveryHeading } from './sidebarOpen.js';

vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));
const shared = vi.hoisted(() => ({ runs: [] as unknown[] }));
vi.mock('../src/hooks/useRuns.js', async (original) => {
  const refresh = (): void => undefined;
  return { ...await original<typeof import('../src/hooks/useRuns.js')>(), useRuns: () => ({ runs: shared.runs, loaded: true, error: null, refresh }) };
});

const initial = useCapabilities.getState();
const PROJECT = { id: 'notes', name: 'Notes', description: null, status: 'active', scope: 'project:notes', created_at: 1, updated_at: 2 };
/** Every part of the earlier chat: its window, its dock and its tray. */
const EARLIER = '[data-testid="ask-panel"], [data-testid="chat-tray"], [data-testid="chat-resize"], [data-testid="chat-fullsize"], [data-testid^="assist-"]';
let crew: ChatCrew;
let drawn: string[];
let watching: MutationObserver;

const job = (id: string, chat: string | null, over: Record<string, unknown> = {}): SessionView =>
  makeView({ id, status: 'completed', problem: `Work of ${id}`, project_id: 'notes', created_at: Math.floor(Date.now() / 1000) - 60, ...(chat === null ? {} : { chat_id: chat }), ...over } as never,
    [makeUnit({ id: `${id}:u1`, session_id: id, ord: 1, status: 'done' } as never)]);

function phone(on: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('767'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  shared.runs = [job('r1', 'c1'), job('r2', null)];
  useCapabilities.setState(initial, true);
  useChatWindow.setState({ mode: 'closed' });
  useAskDock.setState({ request: null });
  crew = stubChatCrew({ projects: [PROJECT], runs: shared.runs, answer: (path) => {
    if (path === '/health') return Response.json({ status: 'ok', version: '1', ping: 'pong', capabilities: { ...READY_CHAT_CAPS, runChatId: true, chatArtifacts: { context: true } } });
    if (path === '/projects/notes') return Response.json({ project: PROJECT });
    return null;
  } });
  phone(false);
  // Drawn at any moment, not only at the end.
  drawn = [];
  watching = new MutationObserver(() => { document.querySelectorAll(EARLIER).forEach((el) => drawn.push(el.getAttribute('data-testid')!)); });
  watching.observe(document.body, { childList: true, subtree: true });
});
afterEach(() => {
  watching.disconnect();
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useSessionDrafts.setState({ drafts: {} });
  useComposerChips.setState({ byComposer: {} });
  useProjectsStore.setState({ projects: [] });
  useCapabilities.setState(initial, true);
  window.history.replaceState(null, '', '/');
});

async function open(path: string): Promise<void> {
  window.history.replaceState(null, '', path);
  await act(async () => { render(<App />); });
  await waitFor(() => expect(useCapabilities.getState().loaded).toBe(true));
  useProjectsStore.setState({ projects: [PROJECT] as never });
}
const query = () => new URLSearchParams(window.location.search);
/** The chat is on screen as an unsent draft, in this project, with these words, and nothing was sent. */
async function newChat(project: string | null, words = ''): Promise<void> {
  const box = await screen.findByTestId('session-composer-input');
  expect(window.location.pathname).toBe('/');
  expect(query().get('workspace')).toBe('chat');
  expect(query().get('conversation')).toBeNull();
  expect(query().get('project')).toBe(project);
  expect(freshChat(query().get('draft') ?? '')?.projectId ?? null).toBe(project);
  await waitFor(() => expect(box).toHaveValue(words));
  // The words never go into the address.
  if (words !== '') expect(decodeURIComponent(window.location.href)).not.toContain(words);
  await quiet();
}
async function savedChat(id: string, run: string | null = null): Promise<void> {
  await waitFor(() => expect(query().get('conversation')).toBe(id));
  expect(window.location.pathname).toBe('/');
  expect(query().get('workspace')).toBe('chat');
  expect(query().get('job')).toBe(run);
  await screen.findByTestId('session-composer-input');
  await quiet();
}
async function quiet(): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(crew.writes.filter((w) => w.path.startsWith('/chats') || w.path.startsWith('/runs'))).toEqual([]);
  expect(drawn).toEqual([]);
}

describe('starting a chat', () => {
  it('opens at /', async () => {
    await open('/');
    await screen.findByTestId('session-composer-input');
    await quiet();
  });

  it.each([['/repos', null], ['/projects/notes', 'notes'], ['/jobs?project=notes', 'notes']])('from the sidebar on %s', async (path, project) => {
    await open(path);
    fireEvent.click(await screen.findByTestId('desk-rail-chat'));
    await newChat(project);
  });

  it('from the phone’s bubble', async () => {
    phone(true);
    await open('/projects/notes');
    fireEvent.click(await screen.findByTestId('ask-launcher'));
    await newChat('notes');
    // The chat has its own message box, so the bubble stands down.
    expect(screen.queryByTestId('ask-launcher')).toBeNull();
  });

  it('from the keyboard shortcut', async () => {
    await open('/projects/notes');
    await act(async () => { fireEvent.keyDown(document.body, { key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true }); });
    await newChat('notes');
  });

  it('from letters typed outside a box, with every letter kept once', async () => {
    await open('/projects/notes');
    await act(async () => { for (const key of 'why') fireEvent.keyDown(document.body, { key }); });
    await newChat('notes', 'why');
  });

  it('from the Desk’s box, with the words typed there', async () => {
    await open('/?workspace=desk');
    fireEvent.change(await screen.findByTestId('desk-ask-input'), { target: { value: 'Fix the flaky test' } });
    fireEvent.click(screen.getByTestId('desk-ask-start'));
    await newChat(null, 'Fix the flaky test');
  });

  it('from the search window’s New chat', async () => {
    await open('/projects/notes');
    await act(async () => { fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true }); });
    fireEvent.change(await screen.findByTestId('palette-input'), { target: { value: '> new chat' } });
    const row = await waitFor(() => {
      const found = screen.getAllByTestId('palette-row').find((r) => (r.textContent ?? '').includes('New Chat'));
      expect(found).toBeDefined();
      return found!;
    });
    fireEvent.click(row);
    await newChat('notes');
  });

  it('from New job’s “Start with chat”, with its words', async () => {
    await open('/projects/notes');
    act(() => { openChatFlow({ projectId: 'notes', seedText: 'Plan the release' }); });
    await newChat('notes', 'Plan the release');
  });

  it('from anything that still asks for the app-wide chat', async () => {
    await open('/repos');
    act(() => { openAskDock({ projectId: 'notes', fresh: true }); });
    await newChat('notes');
  });

  it('keeps an unsent draft apart from the next one', async () => {
    await open('/repos');
    act(() => { seedNewChat('notes', 'First'); });
    await newChat('notes', 'First');
    const first = query().get('draft');
    act(() => { seedNewChat(null); });
    await waitFor(() => expect(query().get('draft')).not.toBe(first));
    await newChat(null);
    expect(useSessionDrafts.getState().drafts[first!]).toBe('First');
  });
});

describe('asking about something on screen', () => {
  it('a document opens a new chat in its project with the document attached', async () => {
    await open('/projects/notes');
    await act(async () => {
      await askAbout({ artifactKey: 'made:notes/plan', composerKey: 'made:notes/plan', kind: 'deck', source: 'interactive-doc', title: 'April plan', projectId: 'notes', docId: 'plan' });
    });
    await newChat('notes');
    expect(screen.getByTestId('composer')).toHaveTextContent('April plan');
  });

  it('a page’s own Ask opens the same chat beside the page, without leaving it', async () => {
    await open('/repos');
    fireEvent.click(await screen.findByTestId('repos-page-ask'));
    expect(await screen.findByTestId('session-composer-input')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/repos');
    expect(document.querySelectorAll('.wk-chatws')).toHaveLength(1);
    await quiet();
  });
});

describe('a project named on a job’s page', () => {
  const OTHER = { ...PROJECT, id: 'garden', name: 'Garden', scope: 'project:garden' };
  async function askFrom(projectId: string): Promise<void> {
    crew.projects = [PROJECT, OTHER];
    await open('/s/run%3Ar2');
    const input = await screen.findByTestId('session-composer-input');
    act(() => useComposerChips.setState({ byComposer: { 'run:r2': [{ kind: 'project', key: 'p:' + projectId, label: projectId, projectId }] } }));
    fireEvent.change(input, { target: { value: 'Plan the week' } });
    fireEvent.click(screen.getByTestId('session-composer-send'));
    await waitFor(() => expect(crew.writes.filter((w) => w.path.endsWith('/messages'))).toHaveLength(1));
  }
  const opened = () => crew.writes.find((w) => w.path === '/chats')!.body as { projectId?: string };
  const message = () => JSON.stringify(crew.writes.find((w) => w.path.endsWith('/messages'))!.body);

  it('wins over the job that was open: nothing of that job goes along', async () => {
    await askFrom('garden');
    expect(opened().projectId).toBe('garden');
    expect(message()).toContain('Plan the week');
    expect(message()).not.toMatch(/r2|Work of/);
  });

  it('keeps the job when it is the job’s own project', async () => {
    await askFrom('notes');
    expect(opened().projectId).toBe('notes');
    expect(message()).toMatch(/r2/);
  });
});

describe('asking from an archived job (the job list leaves it out)', () => {
  const read = (answer: () => Response) => {
    crew.answer = ((prior) => (path, init, url) => (path === '/runs/r-old' ? answer() : prior(path, init, url)))(crew.answer);
  };
  async function ask(): Promise<void> {
    const input = await screen.findByTestId('session-composer-input');
    fireEvent.change(input, { target: { value: 'What changed here?' } });
    fireEvent.click(screen.getByTestId('session-composer-send'));
  }

  it('keeps the job’s own project for the new chat', async () => {
    read(() => Response.json({ run: job('r-old', null, { archived_at: 1_759_601_000 }) }));
    await open('/s/run%3Ar-old');
    await screen.findByTestId('session-run-archived');
    await ask();
    await waitFor(() => expect(crew.writes.filter((w) => w.path.endsWith('/messages'))).toHaveLength(1));
    expect((crew.writes.find((w) => w.path === '/chats')!.body as { projectId?: string }).projectId).toBe('notes');
    expect(JSON.stringify(crew.writes.find((w) => w.path.endsWith('/messages'))!.body)).toMatch(/r-old/);
  });

  it('goes to the chat the job came from, with the words in its box and nothing sent', async () => {
    read(() => Response.json({ run: job('r-old', 'c1', { archived_at: 1_759_601_000 }) }));
    await open('/s/run%3Ar-old');
    await screen.findByTestId('session-run-archived');
    await ask();
    await savedChat('c1');
    expect(screen.getByTestId('session-composer-input')).toHaveValue('What changed here?');
    expect(screen.queryByTestId('job-link-missing')).toBeNull();
  });

  it('sends nothing while the job cannot be read, says so, and keeps the words', async () => {
    read(() => Response.json({ error: 'busy' }, { status: 500 }));
    await open('/s/run%3Ar-old');
    await screen.findByTestId('session-run-detail-error');
    await ask();
    fireEvent.submit(screen.getByTestId('session-composer-input').closest('form')!);
    expect(screen.getByTestId('session-composer-scope')).toHaveTextContent('Studio could not read this job, so it does not know the job’s project. To ask a question, name a project with @.');
    expect(screen.getByTestId('session-composer-input')).toHaveValue('What changed here?');
    expect(window.location.pathname).toBe('/s/run%3Ar-old');
    await quiet();
  });

  // `default` is the project of work that is in no project: an unread job must not pass for one of those.
  it.each(['notes', 'default'])('sends it once the person names a project (%s): a new chat there, without the job that was not read', async (projectId) => {
    read(() => Response.json({ error: 'busy' }, { status: 500 }));
    await open('/s/run%3Ar-old');
    await screen.findByTestId('session-run-detail-error');
    act(() => useComposerChips.setState({ byComposer: { 'run:r-old': [{ kind: 'project', key: 'p:' + projectId, label: projectId, projectId }] } }));
    await ask();
    await waitFor(() => expect(crew.writes.filter((w) => w.path.endsWith('/messages'))).toHaveLength(1));
    expect((crew.writes.find((w) => w.path === '/chats')!.body as { projectId?: string }).projectId).toBe(projectId === 'default' ? undefined : projectId);
    expect(JSON.stringify(crew.writes.filter((w) => w.path.startsWith('/chats')))).not.toMatch(/r-old/);
  });

  it('waits while the job is still being read, and sends when it is there', async () => {
    let arrive!: () => void;
    const reading = new Promise<void>((done) => { arrive = done; });
    read(() => reading.then(() => Response.json({ run: job('r-old', null, { archived_at: 1_759_601_000 }) })) as unknown as Response);
    await open('/s/run%3Ar-old');
    await ask();
    expect(screen.getByTestId('session-composer-scope')).toHaveTextContent('Studio is still reading this job.');
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    await act(async () => { arrive(); await reading; });
    await screen.findByTestId('session-run-archived');
    expect(screen.getByTestId('session-composer-input')).toHaveValue('What changed here?');
    fireEvent.click(screen.getByTestId('session-composer-send'));
    await waitFor(() => expect(crew.writes.filter((w) => w.path.endsWith('/messages'))).toHaveLength(1));
    expect((crew.writes.find((w) => w.path === '/chats')!.body as { projectId?: string }).projectId).toBe('notes');
  });

  it('an answer to the job that this box is bound to is not held', async () => {
    read(() => Response.json({ error: 'busy' }, { status: 500 }));
    await open('/s/run%3Ar-old');
    await screen.findByTestId('session-run-detail-error');
    const sent = vi.fn(() => true);
    act(() => useJobBinding.setState({ binding: { sessionId: 'run:r-old', replyKey: 'k', instance: 'i', current: () => 'i', send: sent, label: 'Answering the job', placeholder: 'Your answer' } as never }));
    await ask();
    expect(sent).toHaveBeenCalledWith('What changed here?');
    act(() => useJobBinding.getState().clear());
  });
});

describe('opening a saved chat', () => {
  it('from the store’s open request', async () => {
    await open('/repos');
    act(() => { openChat('c1'); });
    await savedChat('c1');
  });

  it('from the sidebar’s recent list', async () => {
    openEveryHeading();
    await open('/repos');
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLAnchorElement>('[data-testid="rail-session"][href*="conversation=c1"]');
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.click(row);
    await savedChat('c1', new URLSearchParams(row.getAttribute('href')!.split('?')[1]).get('job'));
  });

  it.each([
    ['/s/c1', 'c1', null],
    ['/s/c1?project=notes', 'c1', null],
    ['/s/run%3Ar1', 'c1', 'r1'],
    ['/s/c1?source=bookmark', 'c1', null],
    ['/s/c1#top', 'c1', null],
    ['/s/run%3Ar1?source=bookmark', 'c1', 'r1'],
    ['/chat/c1', 'c1', null],
    ['/p/notes/chat/c1', 'c1', null],
  ])('from the address %s', async (path, id, run) => {
    await open(path);
    await savedChat(id, run);
  });

  it.each([
    ['/chat/new', null], ['/vibe', null], ['/chats', null],
    ['/p/notes/chat', 'notes'], ['/p/notes/chat/new', 'notes'],
  ])('the old address %s opens the chat with nothing in it', async (path, project) => {
    await open(path);
    await screen.findByTestId('session-composer-input');
    expect(window.location.pathname).toBe('/');
    expect(query().get('workspace')).toBe('chat');
    expect(query().get('conversation')).toBeNull();
    expect(query().get('project')).toBe(project);
    await quiet();
  });
});

describe('what keeps its own page', () => {
  /** A job left out of the job list (archived): only its own read finds it. It came from the chat `c1`. */
  const archived = () => {
    crew.answer = ((prior) => (path, init, url) => (path === '/runs/r-old' ? Response.json({ run: job('r-old', 'c1', { archived_at: 1_759_601_000 }) }) : prior(path, init, url)))(crew.answer);
  };
  it.each(['/s/run%3Ar-old', '/s/run%3Ar-old#governance'])('an archived job of a chat stays on its record (%s)', async (path) => {
    archived();
    await open(path);
    expect(await screen.findByTestId('session-run-archived')).toBeInTheDocument();
    await quiet();
    expect(window.location.pathname + window.location.hash).toBe(path);
  });

  it('a chat address naming an archived job says it is not here, and opens its record', async () => {
    archived();
    await open('/?workspace=chat&conversation=c1&job=r-old');
    expect(await screen.findByTestId('job-link-missing')).toBeVisible();
    fireEvent.click(screen.getByRole('link', { name: 'Open the job’s record' }));
    expect(await screen.findByTestId('session-run-archived')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/s/run%3Ar-old');
  });

  it.each(['/s/run%3Ar2', '/s/run%3Ar2#gate', '/runs/r1/events'])('%s', async (path) => {
    await open(path);
    await quiet();
    expect(window.location.pathname + window.location.hash).toBe(path);
    expect(query().get('workspace')).toBeNull();
  });

  it.each(['/work', '/p/notes', '/p/notes/build/r1', '/runs/r1'])('the retired address %s stays not found', async (path) => {
    await open(path);
    expect(window.location.pathname).toBe(path);
    expect(await screen.findByTestId('not-found')).toBeInTheDocument();
    await quiet();
  });

  it('a retired address never carries an action into the chat', async () => {
    await open('/chat/c1?submit=1&redirect=https://other.test/');
    await savedChat('c1');
    expect(window.location.search).not.toMatch(/submit|other\.test/);
  });
});
