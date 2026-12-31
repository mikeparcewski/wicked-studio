/** A deck's rewrite whose job waits for a person: the open deck says so, with the question and one press that leads to it. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const AT = '2026-12-28T06:00:00Z';
vi.mock('../src/api/interactive.js', () => ({
  HeadMovedError: class extends Error {}, interactiveDocUrl: (_p: string, _d: string, v: number) => `/doc/${v}`,
  getDeckReview: vi.fn(async () => ({ version: 1, head: 1, audience: null, slides: [], proposal: { base: 1, preset: 'exec', label: null, at: AT } })),
  getVersions: vi.fn(async () => { throw new Error('not read'); }),
  postSlideDecision: vi.fn(), putDeckAudience: vi.fn(), openDeckProposal: vi.fn(), closeDeckProposal: vi.fn(async () => ({})), postEvent: vi.fn(), postFork: vi.fn(async () => ({ version: 2, parent: 1 })),
}));

import { api } from '../src/api/client.js';
import { rewriteJob } from './deckRewriteJobs.js';
import { closeDeckProposal } from '../src/api/interactive.js';
import { noteRunsKnown, noteRunsRead, resetHydrationScopeForTest } from '../src/board/hydrationScope.js';
import { DeckReview } from '../src/components/session/DeckReview.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useGateStore } from '../src/store/gates.js';

const RUN = 'edit-run';
// The job as crew serves it: the reserved number (2) over the version it adapts (1), and no start.
const view = (status: string, over: Record<string, unknown> = {}) => ({ session: { ...rewriteJob('q3', 'notes', 2, { id: RUN, status, ...(status === 'failed' ? { ended_at: Date.parse(AT) / 1000 + 9 } : {}) }), ...over }, units: [] }) as never;
const known = (status: string, over?: Record<string, unknown>) => act(() => noteRunsKnown([view(status, over)]));
const info = (over: Record<string, unknown> = {}) => ({ runId: RUN, ord: 2, prompt: 'Approve plan rev 1 (standard): draft → review', gateKind: 'plan_approval', lifecycle: 'open', receivedAt: AT, ...over }) as never;
const box = () => screen.getByTestId('deck-proposal');
const open = async () => { render(<DeckReview projectId="notes" docId="q3" head={1} onForked={() => {}} />); await screen.findByTestId('deck-proposal'); };

let gate: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '' })));
  useConnectionStore.setState({ status: 'connected' });
  useCapabilities.setState({ runChatId: true });
  useGateStore.setState({ gates: {} });
  gate = vi.spyOn(api, 'getGate').mockResolvedValue(info());
  noteRunsKnown([view('executing')]);
  history.replaceState(null, '', '/deck');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); act(() => noteRunsRead(false)); resetHydrationScopeForTest(); useGateStore.setState({ gates: {} }); useConnectionStore.setState({ status: 'connecting' }); useCapabilities.setState({ runChatId: false }); });

describe('a rewrite that waits for a person', () => {
  it('says so as soon as the job waits, asks its question once, and is a helper’s work again after the answer', async () => {
    await open();
    await waitFor(() => expect(box()).toHaveTextContent('a helper is working on it'));
    expect(screen.queryByTestId('deck-proposal-answer')).toBeNull();
    known('awaiting_human');
    await waitFor(() => expect(screen.getByTestId('deck-proposal-needs-you')).toHaveTextContent('This rewrite is waiting for you: Approve the plan (2 steps). It goes on only after your answer.'));
    expect(box()).not.toHaveTextContent(/helper is working|Rewriting version/);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('deck-proposal-drop')).toHaveTextContent('Drop it');
    known('executing');
    expect(box()).toHaveTextContent('a helper is working on it');
    expect(screen.queryByTestId('deck-proposal-needs-you')).toBeNull();
  });

  it.each([{}, { chat_id: 'c-1' }])('one press leads to the question (%o)', async (over) => {
    noteRunsKnown([view('awaiting_human', over)]);
    await open();
    fireEvent.click(await screen.findByTestId('deck-proposal-answer'));
    expect(location.hash).toBe('#gate');
    expect(decodeURIComponent(location.pathname)).toContain('chat_id' in over ? 'c-1' : RUN);
    expect(closeDeckProposal).not.toHaveBeenCalled();
  });

  it('a question that is not read yet: it still says that it waits', async () => {
    gate.mockReturnValue(new Promise(() => {}) as never);
    noteRunsKnown([view('awaiting_human')]);
    await open();
    expect(await screen.findByTestId('deck-proposal-needs-you')).toHaveTextContent('This rewrite is waiting for you. It goes on only after your answer.');
    expect(screen.getByTestId('deck-proposal-answer')).toBeEnabled();
  });

  it('shows no home folder of the machine in the question', async () => {
    gate.mockResolvedValue(info({ gateKind: 'consent', prompt: 'Write to /Users/ann/deck?' }));
    noteRunsKnown([view('awaiting_human')]);
    await open();
    await waitFor(() => expect(box()).toHaveTextContent('waiting for you:'));
    expect(box()).not.toHaveTextContent('/Users/ann');
  });

  it('ended, failed or an old job list: the words there were before', async () => {
    noteRunsKnown([view('failed')]);
    await open();
    expect(await screen.findByTestId('deck-proposal-stopped')).toHaveTextContent('was failed before a new version landed');
    cleanup();
    noteRunsKnown([view('awaiting_human')]);
    await open();
    await screen.findByTestId('deck-proposal-needs-you');
    act(() => useConnectionStore.setState({ status: 'disconnected' }));
    expect(box()).toHaveTextContent('it is not known if the rewrite is still running');
    expect(screen.queryByTestId('deck-proposal-answer')).toBeNull();
  });
});
