/** Who answered, on the answer itself: named by the key saved with it, never by the helper picked now. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';
import { answerNamer } from '../src/board/seatNames.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { ChatThread, type Msg } from '../src/components/ChatThread.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { OpinionReply } from '../src/components/chat/OpinionReply.js';
import { askPage, PageChat } from '../src/components/chat/PageChat.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { usePageChat } from '../src/store/pageChat.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';

const original = useCapabilities.getState();
const id = 'saved-chat';
const WORK = 'claude#studio_' + 'a1'.repeat(16);
const HOME = 'claude#studio_' + 'b2'.repeat(16);
const seat = (key: string, display_name: string, over: Partial<RosterSeat> = {}): RosterSeat => ({ ...CHAT_ROSTER[0]!, key, display_name, ...over });
const profile = (key: string, display_name: string, name: string): RosterSeat =>
  seat(key, display_name, { seat_defaults: { name, provider: { kind: 'cli', key: 'claude' }, model: null, effort: null } });
const BASE = [seat('codex', 'Codex'), seat('claude', 'Claude Code')];
const AT = new Date(2026, 11, 26, 7, 54).getTime();
const asked = (n: number) => ({ kind: 'user', turnId: `t${n}`, at: AT + n * 60_000, text: `Question ${n}`, seats: ['codex'] });
const answered = (n: number, cliKey: string) => ({ kind: 'seat', turnId: `t${n}`, at: AT + n * 60_000 + 10, cliKey, text: `Answer ${n}`, ok: true, usage: null });

let crew: ChatCrew;
let roster: RosterSeat[] | null;
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  clearCachedRoster();
  roster = BASE;
  crew = stubChatCrew({ answer: (path) => {
    if (path === '/rigor') return Response.json({ profiles: [], handoff: { supported: true, modes: ['next_safe'] }, modelsAtOpen: false });
    if (path !== '/roster') return null;
    return roster === null ? Response.json({ error: 'busy' }, { status: 503 }) : Response.json({ roster });
  } });
  usePageChat.setState({ open: {}, focus: {}, seed: {}, gen: {} });
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
  window.history.replaceState(null, '', '/');
});

async function open(): Promise<() => void> {
  window.history.replaceState(null, '', conversationPath({ conversation: id }));
  const { unmount } = render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  await screen.findByText('Answer 1');
  return unmount;
}
/** A reload: nothing in memory is kept, everything is read again. */
async function reload(close: () => void): Promise<() => void> {
  close();
  clearCachedRoster();
  return open();
}
const names = () => screen.getAllByTestId('seat-bubble').map((b) => within(b).getByTestId('seat-name').querySelector('span')!.textContent);

describe('an answer says who gave it', () => {
  it('one helper: its name and the saved time, like the line of a question; the two letters are decoration', async () => {
    crew.records[id] = [asked(1), answered(1, 'claude')];
    await open();
    await waitFor(() => expect(names()).toEqual(['Claude Code']));
    const line = screen.getByTestId('seat-name');
    const time = line.querySelector('time')!;
    expect(time.dateTime).toBe(new Date(AT + 60_010).toISOString());
    expect(time.textContent).toBe(screen.getByTestId('user-bubble').querySelector('time')!.textContent);
    expect(line.className).toBe(screen.getByTestId('user-bubble').firstElementChild!.className);
    expect(screen.getByText('CL')).toHaveAttribute('aria-hidden', 'true');
  });

  it('two profiles of one tool are told apart, also when both carry the same name', async () => {
    roster = [...BASE, profile(WORK, 'Work', 'Work'), profile(HOME, 'Home', 'Home')];
    crew.records[id] = [asked(1), answered(1, WORK), asked(2), answered(2, HOME), asked(3), answered(3, 'claude')];
    const close = await open();
    await waitFor(() => expect(names()).toEqual(['Work', 'Home', 'Claude Code']));
    roster = [...BASE, profile(WORK, 'Claude Code', 'Work'), profile(HOME, 'Claude Code', 'Home')];
    await reload(close);
    await waitFor(() => expect(names()).toEqual(['Claude Code (Work)', 'Claude Code (Home)', 'Claude Code']));
  });

  it('keeps the name after the person picks another helper, and after a reload', async () => {
    crew.records[id] = [asked(1), answered(1, 'codex')];
    const close = await open();
    await waitFor(() => expect(screen.getByTestId('chat-cli')).toBeEnabled());
    fireEvent.click(screen.getByTestId('chat-cli'));
    fireEvent.click(screen.getAllByTestId('chat-cli-option').find((b) => b.dataset['key'] === 'claude')!);
    await waitFor(() => expect(screen.getByTestId('chat-cli')).toHaveTextContent('Claude Code'));
    expect(names()).toEqual(['Codex']);
    crew.records[id] = [...crew.records[id]!, asked(2), answered(2, 'claude')];
    await reload(close);
    await waitFor(() => expect(names()).toEqual(['Codex', 'Claude Code']));
  });

  it('a helper that is no longer installed is named by its saved key', async () => {
    crew.records[id] = [asked(1), answered(1, 'house-bot'), asked(2), answered(2, 'claude#2')];
    await open();
    await waitFor(() => expect(names()).toEqual(['house-bot', 'Claude Code (2)']));
  });

  it('a helper renamed after its answer has its present name', async () => {
    crew.records[id] = [asked(1), answered(1, WORK)];
    roster = [...BASE, profile(WORK, 'Work', 'Work')];
    await open();
    await waitFor(() => expect(names()).toEqual(['Work']));
    act(() => setCachedRoster([...BASE, profile(WORK, 'Office', 'Office')]));
    expect(names()).toEqual(['Office']);
  });

  it('without any helper list the name comes from the key alone', async () => {
    roster = null;
    crew.records[id] = [asked(1), answered(1, 'claude'), asked(2), answered(2, 'house-bot')];
    await open();
    expect(names()).toEqual(['Claude Code', 'house-bot']);
  });

  it('in a closed conversation', async () => {
    crew.records[id] = [asked(1), answered(1, 'claude')];
    crew.status[id] = 'closed';
    await open();
    await waitFor(() => expect(names()).toEqual(['Claude Code']));
  });

  it('in a page’s own chat', async () => {
    let chat = '';
    const prior = crew.answer;
    crew.answer = (path, init, url) => {
      const sent = /^\/chats\/([^/]+)\/messages$/.exec(path);
      if (sent === null || init?.method !== 'POST') return prior(path, init, url);
      chat = decodeURIComponent(sent[1]!);
      crew.records[chat] = [asked(1), answered(1, 'claude')];
      return Response.json({ seats: ['claude'], turnId: 't1' }, { status: 202 });
    };
    render(<PageChat kind="report" runs={[]} navigate={() => undefined} variant="column" provider={{ knows: 'Knows this page', data: () => [] }} />);
    act(() => askPage('report', { text: 'Question 1', send: true }));
    await screen.findByText('Answer 1', undefined, { timeout: 4000 });
    expect(names()).toEqual(['Claude Code']);
  });
});

describe('where the helper is named already, it is not named twice', () => {
  const ANSWERS: Msg[] = [
    { kind: 'user', text: 'Q', turn: 1 },
    { kind: 'seat', cliKey: 'claude', text: 'A', pending: false, ok: true, turn: 1 }, { kind: 'seat', cliKey: 'codex', text: 'B', pending: false, ok: true, turn: 1 },
  ];
  it('an opinion, whose heading and link name it', async () => {
    crew.records['side'] = [asked(1), answered(1, 'claude')];
    render(<OpinionReply opinion={{ key: 'o', name: 'Claude Code', chatId: 'side' }} />);
    await screen.findByText('Answer 1');
    expect(screen.queryByTestId('seat-name')).toBeNull();
    expect(screen.getByText('CL')).not.toHaveAttribute('aria-hidden');
  });
  it('columns, which have their own header, and a host that gives no names', () => {
    const { rerender } = render(<ChatThread messages={ANSWERS} view="full" layout="columns" seatOrder={['claude', 'codex']} items={[]} answerName={answerNamer(BASE)} />);
    expect(screen.getAllByTestId('chat-cell')).toHaveLength(2);
    expect(screen.queryByTestId('seat-name')).toBeNull();
    rerender(<ChatThread messages={ANSWERS} view="full" layout="list" seatOrder={[]} items={[]} />);
    expect(screen.queryByTestId('seat-name')).toBeNull();
  });
  it('an answer without a saved time shows the name alone', () => {
    render(<ChatThread messages={ANSWERS} view="full" layout="list" seatOrder={[]} items={[]} answerName={answerNamer(BASE)} />);
    expect(screen.getAllByTestId('seat-name').map((l) => l.textContent)).toEqual(['Claude Code', 'Codex']);
  });
});

describe('answerNamer', () => {
  it('names a stand-in as one, and falls back to the end of the key when nothing else tells two helpers apart', () => {
    expect(answerNamer(BASE)('claude~1')).toBe('Claude Code (stand-in)');
    const twins = answerNamer([seat('claude', 'Claude Code'), seat('claude#2', 'Claude Code'), profile(WORK, 'Claude Code', 'Claude Code')]);
    expect([twins('claude'), twins('claude#2'), twins(WORK)]).toEqual(['Claude Code', 'Claude Code (2)', 'Claude Code (studio_a1a1a1a1)']);
  });
});
