// A new chat opens Studio's chat as an unsent draft in the named project, and sends nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { conversationPath, handToChat, seedNewChat } from '../src/board/chatMoves.js';
import { useAskDock } from '../src/store/askDock.js';
import { freshChat, resetChatFlow, takePendingSend, useChatFlow } from '../src/store/chatFlow.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';

afterEach(() => { resetChatFlow(); useSessionDrafts.setState({ drafts: {} }); useAskDock.setState({ request: null }); vi.unstubAllGlobals(); });
const asked = () => useChatFlow.getState().request!.chatId;

describe('S16a-4e — a new chat', () => {
  it('opens the chat in the project, with nothing typed and nothing sent', () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    seedNewChat('notes');
    expect(freshChat(asked())).toEqual({ projectId: 'notes' });
    expect(useSessionDrafts.getState().drafts[asked()]).toBeUndefined();
    expect(takePendingSend(asked())).toBe(false);
    expect(useAskDock.getState().request).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('outside a project (or Unfiled) it opens the chat in none, and each press starts another', () => {
    seedNewChat('default');
    const first = asked();
    expect(freshChat(first)).toEqual({ projectId: null });
    seedNewChat(null);
    expect(asked()).not.toBe(first);
    expect(freshChat(asked())).toEqual({ projectId: null });
  });

  it('keeps words from the opener in the box, never in the address', () => {
    seedNewChat('notes', 'Why did it fail?');
    expect(useSessionDrafts.getState().drafts[asked()]).toBe('Why did it fail?');
    expect(takePendingSend(asked())).toBe(false);
    expect(conversationPath({ draft: asked(), project: 'notes' })).toBe(`/?workspace=chat&draft=${asked()}&project=notes`);
  });
});

describe('a question from a job’s page', () => {
  it('waits in the box of the job’s own chat, after anything already typed there', () => {
    useSessionDrafts.getState().setDraft('chatws:c1', 'An earlier note');
    handToChat('Why did it fail?', { chatId: 'c1' });
    expect(asked()).toBe('c1');
    expect(freshChat('c1')).toBeNull();
    expect(useSessionDrafts.getState().drafts['chatws:c1']).toBe('An earlier note\n\nWhy did it fail?');
    expect(takePendingSend('c1')).toBe(false);
  });

  it('of a job with no chat opens a new one with its scope, and is sent once', () => {
    handToChat('Why did it fail?', { projectId: 'notes', primary: 'codex', repos: [{ id: 'r1', name: 'alpha' }] as never, jobId: 'run-1' });
    const id = asked();
    expect(freshChat(id)).toEqual({ projectId: 'notes', repos: ['r1'], primary: 'codex', jobs: ['run-1'] });
    expect(useSessionDrafts.getState().drafts[id]).toBe('Why did it fail?');
    expect(takePendingSend(id)).toBe(true);
    expect(takePendingSend(id)).toBe(false);
  });
});
