import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ArtifactProposal } from '../src/api/chatArtifacts-wire.js';

/** A document made from a chat's job sentence is answered in wicked's passage: the same question, for the same rule. */
vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));
const { SessionPage } = await import('../src/components/session/SessionView.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useAskThreadStore } = await import('../src/store/askThread.js');
const { resetJobLocal } = await import('../src/hooks/useJobStream.js');
const { setCachedRoster } = await import('../src/store/rosterCache.js');
const { resetSettledProposals } = await import('../src/board/artifactProposal.js');
const { DOCUMENT_CHANGED } = await import('../src/board/documentStandIn.js');
const { jobProposal } = await import('./jobFixtures.js');

const CHAT = 'chat-j';
const ID = 'job-passage-standin';
const ONE = { seats: ['claude'], label: 'Claude Code: writes, then a same CLI / different-model check of the page', check: { kind: 'same_cli_different_model' as const, writerModel: 'a', reviewerModel: 'b' } };
const made = (brief = 'The first text.'): ArtifactProposal => ({ ...jobProposal(), kind: 'create', what: { entry: 'report', title: 'Plan', label: 'Report · Plan', outcome: null }, brief, helpers: ONE, blocked: null, question: null, launch: 'document' } as unknown as ArtifactProposal);
const json = (b: unknown, status = 200): Response => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

let at = 100;
let messages: Array<Record<string, unknown>> = [];
let holdReads: Promise<void> | null = null;
const posts: Array<Record<string, unknown>> = [];
const propose = (p: ArtifactProposal): void => { messages = [...messages, { at: ++at, turnId: 't1', kind: 'proposal', proposal: p }]; };
const current = (): ArtifactProposal => messages.filter((m) => m['kind'] === 'proposal').at(-1)!['proposal'] as ArtifactProposal;

beforeEach(() => {
  at = 100; posts.length = 0; holdReads = null;
  messages = [{ at: 1, turnId: 't1', kind: 'user', seats: ['claude'], text: 'write the plan' }, { at: 2, turnId: 't1', kind: 'seat', cliKey: 'claude', ok: true, text: 'Yes.' }];
  resetJobLocal(); resetSettledProposals();
  useCapabilities.setState({ loaded: true, gateActions: false, runChatId: true, askPath: false, chatProposals: true, chatList: true, chatJobProposals: true });
  useAskThreadStore.setState({ turns: {}, runByChat: {}, runs: new Set(), creatorAccepted: {}, chatClosed: {}, turnGates: {}, replySeq: {}, paByChat: {}, retiredByChat: {}, answerOrds: {} });
  setCachedRoster([{ key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true } as never]);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST' && path.includes('/proposals/')) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      const p = current();
      const accepting = ++at;
      messages = [...messages, { at: accepting, turnId: 't1', kind: 'proposal_accepting', pid: p.pid, actor: 'me', edits: null, resolution: p, identity: { artifactRef: null, runId: 'r' } }];
      if (body['standIns'] !== true) {
        propose(p);
        return json({ code: 'stand_in_choice', error: 'needs your OK', acceptingAt: accepting, retryWith: { standIns: true }, view: { proposal: p, state: 'open' } }, 409);
      }
      const result = { runId: 'r', artifactRef: null, adopted: false, stub: false };
      messages = [...messages, { at: ++at, turnId: 't1', kind: 'proposal_decided', pid: p.pid, actor: 'me', decision: 'go', result }];
      return json({ view: { proposal: p, state: 'decided', decision: 'go', result } });
    }
    if (path === '/settings') return json({ settings: {} });
    if (path.startsWith('/chats/') && !path.includes('/considered')) {
      const now = messages;
      await holdReads;
      return json({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages: now });
    }
    if (path.endsWith('/events')) return json({ events: [] });
    return json({}, 404);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const page = () => render(<SessionPage sessionId={CHAT} runs={[]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
const reply = (id: string) => screen.queryAllByTestId('job-passage-reply').find((b) => b.dataset['reply'] === id);
const start = async () => { await waitFor(() => expect(reply('start')).toBeEnabled()); fireEvent.click(reply('start')!); };

it('asks in the passage with the text that would start, in place of Start; the press starts it once', async () => {
  propose(made());
  page();
  await start();
  const q = await screen.findByTestId(ID);
  expect(q).toHaveTextContent('Crew asks for a different model for that check.');
  expect(screen.getByTestId(`${ID}-text`)).toHaveTextContent('What would start: Plan: The first text.');
  expect(reply('start')).toBeUndefined();
  expect(screen.queryByTestId('job-passage-error')).toBeNull();
  expect(posts).toEqual([{ decision: 'go' }]);
  fireEvent.click(screen.getByTestId(`${ID}-job`));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]).toEqual({ decision: 'go', standIns: true, edits: { title: 'Plan', brief: 'The first text.' } });
});

it('a text changed in another tab: no question about the old one, and the press waits for the new one on screen', async () => {
  propose(made());
  page();
  await waitFor(() => expect(reply('start')).toBeEnabled());
  propose(made('The other tab’s text.'));
  let release!: () => void;
  holdReads = new Promise((r) => { release = r; });
  fireEvent.click(reply('start')!);
  await waitFor(() => expect(posts).toHaveLength(1));
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  expect(screen.queryByTestId(ID)).toBeNull(); // crew's text is not on screen yet
  await act(async () => { release(); holdReads = null; await new Promise((r) => setTimeout(r, 30)); });
  await screen.findByTestId(ID);
  expect(screen.getByTestId(`${ID}-text`)).toHaveTextContent('The other tab’s text.');
});

it('changed while the question shows: nothing starts, and the person is told', async () => {
  propose(made());
  page();
  await start();
  await screen.findByTestId(ID);
  propose(made('Changed since.'));
  fireEvent.click(screen.getByTestId(`${ID}-job`));
  expect(await screen.findByTestId(`${ID}-said`)).toHaveTextContent(DOCUMENT_CHANGED);
  expect(posts).toHaveLength(1);
});
