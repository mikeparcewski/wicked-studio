/**
 * A job started through `POST /runs` with a `chatId` opens in the chat, so the chat says which helper crew left off it,
 * once, until it is closed. A job started from a proposal says it in the proposal's notes and nowhere else.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { useLaunchNotices } from '../src/store/launchNotices.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { jobProposal } from './jobFixtures.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew } from './fixtures/chatWorkspace.js';

const original = useCapabilities.getState();
const CHAT = 'chat-1';
const WHY = 'Claude 2 runs the same CLI as Claude, so Crew does not count it as an independent reviewer and it is not on this job.';
const SAID = [
  { kind: 'user', turnId: 't1', at: 1000, text: 'What changed last week?', seats: ['codex'] },
  { kind: 'seat', turnId: 't1', at: 1010, cliKey: 'codex', text: 'Two releases went out.', ok: true, usage: null },
];
let records: Record<string, unknown[]>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useLaunchNotices.setState({ bySession: {}, relaunching: {}, leftOut: {} });
  records = { [CHAT]: [...SAID], 'chat-2': SAID };
  stubChatCrew({ records, answer: (path, init) => (init?.method === 'POST' && path === '/runs'
    ? Response.json({ runId: 'r1', leftOut: [{ seat: 'claude-2', sharesWith: 'claude', why: WHY }] }, { status: 201 }) : null) });
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useCapabilities.setState(original, true);
  window.history.replaceState(null, '', '/');
});

async function open(id = CHAT): Promise<void> {
  window.history.replaceState(null, '', conversationPath({ conversation: id }));
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  await screen.findByText('Two releases went out.');
}

it('the chat the job went into says it once, after the newest message, and Close ends it', async () => {
  await api.launchRun({ problem: 'x', chatId: CHAT } as never);
  await open();
  expect(screen.getAllByText(WHY)).toHaveLength(1);
  // Where the person reads: an open chat stands at its end.
  expect(screen.getByText('Two releases went out.').compareDocumentPosition(screen.getByText(WHY)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText(WHY)).toBeNull();
  cleanup();
  await open();
  expect(screen.queryByText(WHY)).toBeNull();
});

it('another chat says nothing', async () => {
  await api.launchRun({ problem: 'x', chatId: CHAT } as never);
  await open('chat-2');
  expect(screen.queryByTestId('session-left-out')).toBeNull();
});

it('a proposal keeps its own note, once', async () => {
  const pid = `${CHAT}:t1`;
  const proposal = jobProposal({ chatId: CHAT, pid, lineage: pid });
  proposal.sentence!.notes = [WHY];
  records[CHAT]!.push({ kind: 'proposal', turnId: 't1', at: 1020, pid, proposal });
  await open();
  await waitFor(() => expect(screen.getAllByText(WHY)).toHaveLength(1));
  expect(screen.getByText(WHY)).toHaveAttribute('data-testid', 'job-passage-note');
  expect(screen.queryByTestId('session-left-out')).toBeNull();
});
