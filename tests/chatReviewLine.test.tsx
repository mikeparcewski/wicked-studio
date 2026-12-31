/** One agent runs every job, clearly marked: who reviewed a finished result, and the level, stand open in the chat. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { makeUnit, makeView } from './factories.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew } from './fixtures/chatWorkspace.js';
import { jobProposal } from './jobFixtures.js';

const CHAT = 'chat-one';
const RUN = 'r-one';
const original = useCapabilities.getState();
// Words and levels no service ever shipped: the page must show them as sent.
const wire = (words: string, rating: string | null, over: Record<string, unknown> = {}) => ({
  reviewed: true, independent: false, checked: true, level: 2, words, rating, explanation: '', verdict: null, tone: 'warn', required: null, judge: null, attempt: 0, policy: { version: 9 }, ...over });
const SAME = wire('Selbst geprüft von Kim', 'Stufe 2 von 10');

/** `job` builds; `decision` is a read-only comparison and its check, whose own message says it; `answer` is one read-only reply; `document` makes a saved document. */
type Kind = 'job' | 'decision' | 'answer' | 'document';
const STEPS: Record<Kind, [string, string][]> = {
  job: [['build', 'creator'], ['review', 'evaluator']], decision: [['understand', 'neutral'], ['critique', 'evaluator']],
  answer: [['understand', 'neutral']],
  document: [['draft', 'creator'], ['review', 'evaluator']],
};
async function show(kind: Kind, review: unknown, status = 'completed'): Promise<void> {
  const base = jobProposal({ chatId: CHAT, turnId: 't1', pid: 'p1', lineage: 'l1' });
  const proposal = kind === 'document' ? { ...base, kind: 'create', what: { ...base.what, title: 'April plan' } } : base;
  stubChatCrew({ records: { [CHAT]: [
    { kind: 'user', turnId: 't1', at: 1000, text: 'Please do it', seats: ['claude'] },
    { kind: 'seat', turnId: 't1', at: 1010, cliKey: 'claude', text: 'Here is the plan.', ok: true, usage: null },
    { kind: 'proposal', at: 1020, turnId: 't1', proposal },
    { kind: 'proposal_decided', at: 1030, turnId: 't1', pid: 'p1', decision: 'go', result: { runId: RUN, artifactRef: kind === 'document' ? 'p/april' : null, adopted: false, stub: false } },
  ] } });
  const units = STEPS[kind].map(([catalog, role], i) => ({ ...makeUnit({ id: `${RUN}:${catalog}`, session_id: RUN, ord: i + 1, status: 'done', catalog, role, assigned_cli: 'claude' } as never),
    review: role === 'evaluator' ? review : null }));
  const run = { ...makeView({ id: RUN, status, chat_id: CHAT, problem: 'Please do it', unit_ix: units.length - 1 } as never, units as never), ...(review === undefined ? {} : { review }) } as SessionView;
  window.history.replaceState(null, '', conversationPath({ conversation: CHAT }));
  render(<ChatWorkspace navigate={vi.fn()} runs={[run]} runsLoaded runChatId />);
  await screen.findByText('Here is the plan.');
  await waitFor(() => expect(document.querySelector(`[data-run-id="${RUN}"]`)).not.toBeNull());
}
/** Every place that says `text` without anything having to be opened. */
const open = (text: string) => screen.queryAllByText(text).filter((el) => {
  for (let d = el.closest('details'); d !== null; d = d.parentElement?.closest('details') ?? null) if (!d.open && el.closest('summary')?.parentElement !== d) return false;
  return true;
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS, runChatId: true });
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

describe('a finished result in the chat', () => {
  it.each<Kind>(['job', 'decision', 'answer', 'document'])('%s: the same agent checked it, in the open, the level in its own field', async (kind) => {
    await show(kind, SAME);
    expect(open(SAME.words)).toHaveLength(1);
    expect(open(SAME.rating!)).toHaveLength(1);
    expect(open(SAME.rating!)[0]).toHaveClass('wk-review-rating');
  });

  it.each([
    ['not reviewed', wire('Ungeprüft', 'Stufe 0 von 10', { reviewed: false, checked: false })],
    ['asked for changes', wire('Kim will Änderungen', null, { reviewed: false })],
  ])('%s stands open too', async (_name, review) => {
    await show('job', review);
    expect(open(review.words)).toHaveLength(1);
    if (review.rating !== null) expect(open(review.rating)).toHaveLength(1);
  });

  it('a refusal stays readable on a job that failed; one stopped before any check, or still running, has no line', async () => {
    await show('job', wire('Kim will Änderungen', null, { reviewed: false }), 'failed');
    expect(open('Kim will Änderungen')).toHaveLength(1);
    cleanup();
    for (const status of ['cancelled', 'executing']) {
      await show('job', wire('Ungeprüft', 'Stufe 0 von 10', { reviewed: false, checked: false }), status);
      expect(document.querySelector('[data-studio-part="JobReview"]')).toBeNull();
      cleanup();
    }
  });

  it('a review by another agent adds no line; an older service says it does not know', async () => {
    await show('job', wire('Zweitblick von Kim', 'Stufe 7 von 10', { independent: true }));
    expect(document.querySelector('[data-studio-part="JobReview"]')).toBeNull();
    cleanup();
    await show('job', undefined);
    expect(open('Review level not available')).toHaveLength(1);
  });
});
