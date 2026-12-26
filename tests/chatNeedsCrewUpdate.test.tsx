/** What a person sees when the connected Crew cannot serve the chat: one plain sentence, and the Desk and jobs as usual. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { clearCachedRoster } from '../src/store/rosterCache.js';
import { READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';

vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));
vi.mock('../src/hooks/useRuns.js', async (original) => {
  const { makeView } = await import('./factories.js');
  const state = { runs: [makeView({ id: 'newest', status: 'completed', problem: 'Newest work', chat_id: 'old', created_at: 9 } as never)], loaded: true, error: null, refresh: () => undefined };
  return { ...await original<typeof import('../src/hooks/useRuns.js')>(), useRuns: () => state };
});

const initial = useCapabilities.getState();
const NOTICE = 'Update wicked-crew to use chat.';
let health: () => Response | Promise<Response>;
let crew: ChatCrew;
const saying = (capabilities: Record<string, unknown>) => () => Response.json({ status: 'ok', version: '1', ping: 'pong', capabilities });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useCapabilities.setState(initial, true);
  crew = stubChatCrew({ answer: (path) => (path === '/health' ? health() : null) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useCapabilities.setState(initial, true);
  window.history.replaceState(null, '', '/');
});

async function open(path: string): Promise<void> {
  window.history.replaceState(null, '', path);
  await act(async () => { render(<App />); });
}
const go = (path: string) => act(async () => {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
});

describe('a Crew that lacks what the chat needs', () => {
  it.each(Object.keys(READY_CHAT_CAPS))('says to update Crew when only %s is missing', async (missing) => {
    health = saying({ ...READY_CHAT_CAPS, [missing]: false });
    await open('/?workspace=chat');
    const notice = await screen.findByTestId('chatws-unavailable');
    expect(notice).toHaveAttribute('data-state', 'update');
    expect(notice).toHaveTextContent(NOTICE);
    expect(screen.queryByTestId('chatws-retry')).toBeNull();
    expect(screen.queryByTestId('session-composer-input')).toBeNull();
    expect(crew.writes.filter((w) => w.path.startsWith('/chats'))).toEqual([]);
  });

  it.each(['/s/old-chat', '/chat/old-chat', '/chat/new', '/?workspace=chat&conversation=old-chat'])('says the same on %s, with no other chat behind it', async (path) => {
    health = saying({});
    await open(path);
    expect(await screen.findByTestId('chatws-unavailable')).toHaveTextContent(NOTICE);
    expect(document.querySelector('[data-testid="ask-panel"], [data-testid="assist-dock"]')).toBeNull();
  });

  it('opens the named job, never another one, when it is not in the list', async () => {
    health = saying({ runChatId: true });
    await open('/?workspace=chat&conversation=old&job=gone');
    await waitFor(() => expect(window.location.pathname).toBe('/s/run%3Agone'));
    expect(document.getElementById('main')).not.toHaveTextContent('Newest work');
  });

  it('opens the newest job of a chat when none is named', async () => {
    health = saying({ runChatId: true });
    await open('/?workspace=chat&conversation=old');
    await waitFor(() => expect(window.location.pathname).toBe('/s/run%3Anewest'));
  });

  it('keeps the Desk and the jobs usable', async () => {
    health = saying({});
    await open('/');
    expect(await screen.findByTestId('desk-ask')).toBeVisible();
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
    await go('/jobs');
    expect(window.location.pathname).toBe('/jobs');
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
    expect(document.getElementById('main')).toHaveTextContent(/job/i);
    await go('/s/run%3Asome-job');
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
    expect(await screen.findByTestId('session')).toBeInTheDocument();
  });

  it('opens the Desk from the notice', async () => {
    health = saying({});
    await open('/?workspace=chat');
    fireEvent.click(await screen.findByTestId('chatws-open-desk'));
    expect(window.location.search).toBe('?workspace=desk');
    expect(await screen.findByTestId('desk-ask')).toBeVisible();
  });
});

describe('a Crew that has not answered', () => {
  it('claims nothing while health is still being read', async () => {
    let answer!: () => void;
    const pending = new Promise<void>((resolve) => { answer = resolve; });
    health = () => pending.then(saying(READY_CHAT_CAPS));
    await open('/?workspace=chat');
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByTestId('session-composer-input')).toBeNull();
    await act(async () => { answer(); await pending; });
    expect(await screen.findByTestId('session-composer-input')).toBeVisible();
  });

  it('says it could not read Crew after a failed read, and tries again', async () => {
    health = () => { throw new Error('offline'); };
    await open('/?workspace=chat');
    const notice = await screen.findByTestId('chatws-unavailable');
    expect(notice).toHaveAttribute('data-state', 'unread');
    expect(notice).not.toHaveTextContent(NOTICE);
    health = saying(READY_CHAT_CAPS);
    fireEvent.click(screen.getByTestId('chatws-retry'));
    expect(await screen.findByTestId('session-composer-input')).toBeVisible();
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
  });
});

describe('a Crew that serves the chat', () => {
  it('opens it at / and shows no notice', async () => {
    health = saying(READY_CHAT_CAPS);
    await open('/');
    await waitFor(() => expect(screen.getByTestId('session-composer-input')).toBeVisible());
    expect(screen.queryByTestId('chatws-unavailable')).toBeNull();
    expect(crew.writes.filter((w) => w.path.startsWith('/chats'))).toEqual([]);
    await go('/?workspace=desk');
    expect(await screen.findByTestId('desk-ask')).toBeVisible();
  });
});
