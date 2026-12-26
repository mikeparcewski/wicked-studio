import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageChat, askPage, useAskableItems } from '../src/components/chat/PageChat.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { useLiveChatsStore } from '../src/store/liveChats.js';
import { usePageChat } from '../src/store/pageChat.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';

/**
 * PAGE CHATS (DES-LEARN §6.2; mockup learn-and-panels state f): Studio's chat inside a page. A click on an item puts
 * a question about it in the box (sent only by the person); the page's data and the item ride the message's context;
 * the answer is followed by a guided "What next?" (no buttons in the bubble); a follow-up sits above its own answer;
 * each page keeps its own conversation, apart from the main chat's.
 */
const original = useCapabilities.getState();
let crew: ChatCrew;
let filed: string[];
let turn: number;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  clearCachedRoster();
  setCachedRoster(CHAT_ROSTER);
  useLiveChatsStore.setState({ sessions: {}, retired: new Set() });
  usePageChat.setState({ open: {}, focus: {}, seed: {}, gen: {} });
  useCapabilities.setState({ loaded: true, askPath: false, ...READY_CHAT_CAPS, chatContext: true, chatAttachments: false, chatWorkflows: ['analyze'] });
  filed = [];
  turn = 0;
  crew = stubChatCrew({ answer: (path, init) => {
    if (init?.method !== 'POST') return null;
    if (path === '/proposals') { filed.push((JSON.parse(String(init.body)) as { content: string }).content); return Response.json({ id: `p-${filed.length}` }); }
    const chat = /^\/chats\/([^/]+)\/messages$/.exec(path)?.[1];
    if (chat === undefined) return null;
    // Crew keeps the person's message, and answers for each its own turn.
    turn += 1;
    crew.records[chat] = [...crew.records[chat] ?? [], { kind: 'user', turnId: `t-${turn}`, at: turn * 1000, text: (JSON.parse(String(init.body)) as { text: string }).text, seats: ['codex'] }];
    return Response.json({ seats: ['codex'], turnId: `t-${turn}` }, { status: 202 });
  } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetCatalogV2();
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
});

const opens = () => crew.writes.filter((w) => w.path === '/chats').map((w) => w.body as { chatId: string; workflow?: string; clis: string[]; repoRefs?: string[] });
const sends = () => crew.writes.filter((w) => w.path.endsWith('/messages')).map((w) => ({ chat: w.path.split('/')[2]!, ...(w.body as { text: string; context?: { page?: string } }) }));
/** The helper's answer to the last message, as the chat reads it back (it reads once a second while it waits). */
function answer(text: string, more: unknown[] = []): void {
  const chat = sends().at(-1)!.chat;
  crew.records[chat] = [...crew.records[chat]!, { kind: 'seat', turnId: `t-${turn}`, at: turn * 1000 + 10, cliKey: 'codex', text, ok: true, usage: null }, ...more];
}
const SOON = { timeout: 4000 };
const send = () => screen.findByTestId('session-composer-send');

const REPORT = { knows: 'Knows this page: the 4 headline numbers', data: () => ['period: Last 7 days', '35 jobs finished'] };
const FOCUS = { key: 'report-tile-firstpass', label: '68% passed first time · Last 7 days', lines: ['68%', 'of 177 checked steps'] };

describe('a page chat', () => {
  it('asks about a clicked item: the question waits in the box with the item as a chip; nothing is sent', async () => {
    render(<PageChat kind="report" runs={[]} navigate={() => undefined} variant="column" provider={REPORT} />);
    act(() => askPage('report', { focus: FOCUS, text: 'What’s behind 68% passed first time?' }));
    expect(await screen.findByTestId('page-chat-focus')).toHaveTextContent('About: 68% passed first time · Last 7 days');
    expect(screen.getByTestId('session-composer-input')).toHaveValue('What’s behind 68% passed first time?');
    expect(screen.getByTestId('page-chat')).toHaveTextContent('Knows this page: the 4 headline numbers');
    expect(crew.writes).toEqual([]);
  });

  it('sends the page’s data and the item with the message, keeps its own session, and lets the item go', async () => {
    const user = userEvent.setup();
    render(<PageChat kind="report" runs={[]} navigate={() => undefined} variant="column" provider={REPORT} />);
    act(() => askPage('report', { focus: FOCUS, text: 'Why did first-time pass drop?' }));
    await screen.findByTestId('page-chat-focus');
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
    await user.click(await send());
    await waitFor(() => expect(sends()).toHaveLength(1));
    const [sent] = sends();
    expect(sent!.text).toBe('Why did first-time pass drop?');
    expect(sent!.context?.page).toContain('what this page shows:\n  period: Last 7 days\n  35 jobs finished');
    expect(sent!.context?.page).toContain('the question is about: 68% passed first time · Last 7 days');
    expect(sent!.context?.page).toContain('change nothing from this chat');
    // One seat, a plain chat (Report runs no workflow).
    expect(opens()[0]!.workflow).toBeUndefined();
    expect(opens()[0]!.clis).toEqual(['codex']);
    // Its own conversation: the main chat's is untouched.
    expect(sessionStorage.getItem('wicked.pagechat.report.session')).toContain(opens()[0]!.chatId);
    expect(sessionStorage.getItem('wicked.ask.session')).toBeNull();
    // The item rode that message; the next one is about the page again.
    await waitFor(() => expect(screen.queryByTestId('page-chat-focus')).toBeNull());
  });

  it('an answer is followed by "What next?" (a guided ask), which collapses into what was chosen', async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<PageChat kind="report" runs={[]} navigate={navigate} variant="column" provider={REPORT} />);
    act(() => askPage('report', { text: 'What changed most?', send: true }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(screen.queryByTestId('page-chat-next')).toBeNull();
    answer('Most of the drop is one repository. `alpha/src/x.ts:3`');
    const next = await screen.findByTestId('page-chat-next', undefined, SOON);
    expect(within(next).getByTestId('ask-question')).toHaveTextContent('What next?');
    // The guided ask is never inside the answer.
    for (const m of screen.getAllByTestId('seat-bubble')) expect(m.contains(next)).toBe(false);
    const jobs = within(next).getAllByTestId('ask-option').find((o) => o.getAttribute('data-ask-option') === 'jobs')!;
    await user.click(jobs);
    await user.click(within(next).getByTestId('ask-confirm'));
    expect(navigate).toHaveBeenCalledWith('/jobs');
    expect(await screen.findByTestId('page-chat-record')).toHaveTextContent('You chose: Open the jobs behind it');
  });

  it('a follow-up joins the same conversation above its own answer', async () => {
    const user = userEvent.setup();
    render(<PageChat kind="nerve" runs={[]} navigate={() => undefined} variant="column" provider={{ knows: 'Knows system state', data: () => [] }} />);
    act(() => askPage('nerve', { text: 'What is slowing the machine?', send: true }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    answer('Two builds.');
    await screen.findByTestId('page-chat-next', undefined, SOON);
    await user.type(screen.getByTestId('session-composer-input'), 'Which builds?');
    await user.click(await send());
    await waitFor(() => expect(sends()).toHaveLength(2));
    expect(sends()[1]!.chat).toBe(sends()[0]!.chat);
    expect(opens()).toHaveLength(1);
    answer('The rust ones.');
    await screen.findByText('The rust ones.', undefined, SOON);
    const words = ['What is slowing the machine?', 'Two builds.', 'Which builds?', 'The rust ones.'].map((t) => screen.getByText(t));
    for (const [i, el] of words.slice(1).entries()) {
      expect(words[i]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  }, 12_000);

  it('a page’s own move (Check again) is the page’s to make', async () => {
    const user = userEvent.setup();
    const onMove = vi.fn(() => true);
    render(<PageChat kind="nerve" runs={[]} navigate={() => undefined} variant="column" provider={{ knows: 'k', data: () => [], onMove }} />);
    act(() => askPage('nerve', { text: 'Is it healthy?', send: true }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    answer('Mostly.');
    const next = await screen.findByTestId('page-chat-next', undefined, SOON);
    await user.click(within(next).getAllByTestId('ask-option').find((o) => o.getAttribute('data-ask-option') === 'recheck')!);
    await user.click(within(next).getByTestId('ask-confirm'));
    expect(onMove).toHaveBeenCalledWith('recheck', null);
  });

  it('Memory: the "Remember:" lines it would keep are a pick-several, filed as proposals (never written directly)', async () => {
    const user = userEvent.setup();
    render(<PageChat kind="memory" runs={[]} navigate={() => undefined} variant="column" provider={{ knows: 'Knows Memory', data: () => [] }} />);
    act(() => askPage('memory', { text: 'We cut releases on Thursdays.', send: true }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.context?.page).toContain('Remember: ');
    // A citations record comes after the words, with no text of its own.
    answer('I’d remember two things.\nRemember: Releases cut on Thursdays.\nRemember: Hotfixes need a second reviewer.',
      [{ kind: 'citations', turnId: 't-1', at: 1020, cliKey: 'codex', verified: 0, items: [] }]);
    // DES-LEARN §6.3 (operator 2026-10-31): what it would keep IS the next question, the pick-several straight away.
    const keep = await screen.findByText('Which should helpers remember?', undefined, SOON);
    expect(screen.queryByText('What next?')).toBeNull();
    expect(filed).toEqual([]);
    await user.click(within(keep.closest('[data-testid="ask-card"]') as HTMLElement).getByTestId('ask-confirm'));
    await waitFor(() => expect(filed).toEqual(['Releases cut on Thursdays.', 'Hotfixes need a second reviewer.']));
    expect(await screen.findByTestId('page-chat-record')).toHaveTextContent('filed 2 for your approval in Suggested');
  });

  it('Understand runs the analyze workflow on the repositories it was given', async () => {
    const chips = [{ key: 'page', kind: 'page' as const, label: 'This page', on: false }, { key: 'repo:r1', kind: 'repo' as const, label: 'alpha', ref: 'r1', on: true }];
    render(<PageChat kind="understand" runs={[]} navigate={() => undefined} variant="inline" chips={chips} provider={{ knows: 'Reads alpha · read-only', data: () => [] }} />);
    act(() => askPage('understand', { text: 'Who calls deliver?', send: true, fresh: true }));
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(opens()[0]!.workflow).toBe('analyze');
    expect(opens()[0]!.repoRefs).toEqual(['r1']);
  });

  it('grows to the full chat and back without losing the page or the draft', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/report');
    render(<><main data-testid="the-page">Report</main><PageChat kind="report" runs={[]} navigate={() => undefined} variant="column" provider={REPORT} /></>);
    await user.type(await screen.findByTestId('session-composer-input'), 'Half a thought');
    await user.click(screen.getByRole('button', { name: 'Expand conversation' }));
    expect(screen.getByTestId('page-chat')).toHaveAttribute('data-expanded', 'true');
    expect(screen.getByTestId('the-page').inert).toBe(true);
    expect(screen.getByTestId('session-composer-input')).toHaveValue('Half a thought');
    await user.click(screen.getByRole('button', { name: /^Back to/ }));
    await waitFor(() => expect(screen.getByTestId('page-chat')).not.toHaveAttribute('data-expanded'));
    expect(screen.getByTestId('the-page').inert).toBeFalsy();
    expect(screen.getByTestId('session-composer-input')).toHaveValue('Half a thought');
    expect(window.location.pathname).toBe('/report');
    expect(crew.writes).toEqual([]);
    window.history.replaceState(null, '', '/');
  });
});

describe('askable items', () => {
  function Page(): React.ReactElement {
    const ref = React.useRef<HTMLDivElement | null>(null);
    const h = useAskableItems('report', ref, () => ['period: Last 7 days']);
    return (
      <div ref={ref} onClick={h.onClick} onKeyDown={h.onKeyDown}>
        <div data-testid="tile" data-askable="35 jobs finished · Last 7 days" data-ask-key="tile" tabIndex={0}>35 <span>jobs finished</span> <a href="/jobs" data-testid="link">jobs</a></div>
      </div>
    );
  }

  it('a click (or Enter) on an item asks about it with its data; a link inside it stays a link', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByTestId('link'));
    expect(usePageChat.getState().focus.report ?? null).toBeNull();
    await user.click(screen.getByTestId('tile'));
    const s = usePageChat.getState();
    expect(s.open.report).toBe(true);
    expect(s.focus.report).toMatchObject({ key: 'tile', label: '35 jobs finished · Last 7 days' });
    expect(s.focus.report!.lines[0]).toBe('period: Last 7 days');
    expect(s.seed.report).toMatchObject({ text: 'What’s behind 35 jobs finished?', send: false });
    await waitFor(() => expect(screen.getByTestId('tile')).toHaveAttribute('data-asked', 'true'));
    act(() => usePageChat.getState().clearFocus('report'));
    screen.getByTestId('tile').focus();
    await user.keyboard('{Enter}');
    expect(usePageChat.getState().focus.report?.key).toBe('tile');
  });
});
