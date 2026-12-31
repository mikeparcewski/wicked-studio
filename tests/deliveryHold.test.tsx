// Finished work no other agent reviewed: crew holds it (409), Studio shows exactly what would be sent, and the
// person's press approves that and nothing else. The same in all three places a delivery can be pressed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as client from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import { sourceAgentsApi } from '../src/api/sourceAgents.js';
import type { SessionWithDelivery } from '../src/api/types.js';
import { RunDelivery } from '../src/components/RunDelivery.js';
import { StrandedCard } from '../src/components/session/StrandedCard.js';
import { deliveryHeldOf } from '../src/store/deliveryHeld.js';
import { usePostHocDeliverStore } from '../src/store/postHocDeliver.js';
import { useRedeliverStore } from '../src/store/redeliver.js';
import { makeView } from './factories.js';

const ID = 'r-held';
const PR = 'https://github.com/o/r/pull/42';
const STATE = { action: 'deliver', commit: 'c'.repeat(40), tree: 'a'.repeat(40), base: 'b'.repeat(40), destination: 'https://github.com/o/r.git refs/heads/wicked/r-held' };
const asks = (approvalId = 'question-1') => new ApiError(409, 'A person has to approve it.', { ...STATE, code: 'delivery_approval_required', approvalId, error: 'A person has to approve it.' });
const blocks = () => new ApiError(409, 'Needs a review.', { ...STATE, code: 'review_required', error: 'Needs a review.' });

function view(delivery: 'stranded' | 'delivered') {
  const v = makeView({ id: ID, status: 'completed', workflow_id: 'feature', repo_ref: 'repo', workdir: '/w/r-held' });
  (v.session as SessionWithDelivery).delivery = delivery;
  if (delivery === 'delivered') (v.session as SessionWithDelivery).deliverUrl = PR;
  return v;
}

beforeEach(() => {
  vi.restoreAllMocks();
  usePostHocDeliverStore.setState({ byRun: {} });
  useRedeliverStore.setState({ byRun: {} });
  vi.spyOn(client.api, 'listWorkflows').mockResolvedValue({ workflows: [] });
  vi.spyOn(sourceAgentsApi, 'runDataUse').mockRejectedValue(new ApiError(404, 'not found'));
  vi.spyOn(client.api, 'runPullRequest').mockResolvedValue({ number: 42, url: PR, state: 'OPEN', mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', baseRefName: 'main', headRefName: 'wicked/r-held', headSha: 'd'.repeat(40), deliveredHead: 'd'.repeat(40), headMoved: false, failingChecks: [] });
});
afterEach(cleanup);

const PLACES = [
  ['the card in the thread', 'session-stranded-deliver', 'deliverRun', () => <StrandedCard view={view('stranded')} />, { prUrl: PR }],
  ['the delivery panel', 'run-deliver-button', 'deliverRun', () => <RunDelivery view={view('stranded')} />, { prUrl: PR }],
  ['a repeated delivery', 'run-redeliver-button', 'redeliverRun', () => <RunDelivery view={view('delivered')} />, { prUrl: PR, oldHead: 'd'.repeat(40), newHead: STATE.commit, checks: { passed: true, count: 1, names: ['unit'] }, conflictsResolved: [] }],
] as const;

describe.each(PLACES)('%s', (_name, door, call, place, done) => {
  it('shows exactly what would go where; the press approves that question', async () => {
    const post = vi.spyOn(client.api, call as 'deliverRun').mockRejectedValueOnce(asks()).mockResolvedValueOnce(done as never);
    render(place());
    await userEvent.click(await screen.findByTestId(door));
    const hold = await screen.findByTestId('delivery-hold');
    expect(hold).toHaveTextContent('Nothing has been sent');
    expect(screen.getByTestId('delivery-hold-what')).toHaveTextContent(`Commit ${'c'.repeat(10)} to ${STATE.destination}`);
    expect(hold).toHaveTextContent(STATE.tree);
    expect(document.body.textContent).not.toMatch(/failed|refused/i);
    expect(post).toHaveBeenCalledExactlyOnceWith(ID);
    await userEvent.click(screen.getByRole('button', { name: 'Approve and send' }));
    expect(post).toHaveBeenLastCalledWith(ID, 'question-1');
    await waitFor(() => { expect(screen.queryByTestId('delivery-hold')).toBeNull(); });
  });

  it('says how many commits leave, and which files only the earlier ones still hold', async () => {
    const more = new ApiError(409, 'x', { ...(asks().body as object), bound: { history: 'h', commits: '3', onlyInHistory: '["key.txt","old/b.txt"]' } });
    vi.spyOn(client.api, call as 'deliverRun').mockRejectedValue(more);
    render(place());
    await userEvent.click(await screen.findByTestId(door));
    expect(await screen.findByTestId('delivery-hold-history')).toHaveTextContent('3 commits are sent with everything in them');
    expect(screen.getByTestId('delivery-hold-gone')).toHaveTextContent('still sent with the earlier commits: key.txt, old/b.txt');
    expect(screen.getByTestId('delivery-hold')).toHaveTextContent('No other agent has reviewed this work');
    cleanup();
    usePostHocDeliverStore.setState({ byRun: {} });
    useRedeliverStore.setState({ byRun: {} });
    vi.spyOn(client.api, call as 'deliverRun').mockRejectedValue(new ApiError(409, 'x', { ...(more.body as object), reviewed: true }));
    render(place());
    await userEvent.click(await screen.findByTestId(door));
    expect(await screen.findByTestId('delivery-hold')).toHaveTextContent('Another agent reviewed the final state, but not files that only earlier commits still hold.');
    expect(screen.getByRole('button', { name: 'Approve and send' })).toBeEnabled();
  });

  it('a changed state is a new question: the old answer is never sent again', async () => {
    const post = vi.spyOn(client.api, call as 'deliverRun').mockRejectedValueOnce(asks()).mockRejectedValueOnce(asks('question-2')).mockResolvedValueOnce(done as never);
    render(place());
    await userEvent.click(await screen.findByTestId(door));
    await userEvent.click(await screen.findByTestId('delivery-hold-approve'));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    await userEvent.click(await screen.findByTestId('delivery-hold-approve'));
    expect(post.mock.calls.map((c) => c[1])).toEqual([undefined, 'question-1', 'question-2']);
  });

  it('a required review has no approve button and says plainly that a separate one can’t count yet', async () => {
    vi.spyOn(client.api, call as 'deliverRun').mockRejectedValue(blocks());
    render(place());
    await userEvent.click(await screen.findByTestId(door));
    const hold = await screen.findByTestId('delivery-hold');
    expect(hold).toHaveTextContent('needs a review by another agent');
    expect(hold).toHaveTextContent('can’t be counted yet');
    expect(hold).toHaveTextContent('the work stays saved');
    expect(hold.querySelector('button')).toBeNull();
    expect(screen.getByTestId(door)).toBeEnabled();
  });
});

describe('what counts as a question', () => {
  it('never one that cannot show commit, tree and destination', () => {
    expect(deliveryHeldOf(asks())).toMatchObject({ kind: 'approval', approvalId: 'question-1' });
    for (const gone of ['commit', 'tree', 'destination', 'approvalId']) {
      const body = { ...(asks().body as Record<string, unknown>) };
      delete body[gone];
      expect(deliveryHeldOf(new ApiError(409, 'x', body)), gone).toBeNull();
    }
    expect(deliveryHeldOf(new ApiError(409, 'the script refused'))).toBeNull();
    expect(deliveryHeldOf(new Error('x'))).toBeNull();
    expect(deliveryHeldOf(blocks())).toMatchObject({ kind: 'review', commits: null, onlyInHistory: [] });
    for (const bound of [null, 'x', { commits: '0', onlyInHistory: 'x' }, { commits: 3, onlyInHistory: '{}' }]) expect(deliveryHeldOf(new ApiError(409, 'x', { ...(asks().body as object), bound }))).toMatchObject({ kind: 'approval', commits: null, onlyInHistory: [] });
    expect(screen.queryByTestId('delivery-hold-gone')).toBeNull();
  });
});
