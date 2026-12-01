import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from '../src/api/errors.js';
import { trackerActionRefusal } from '../src/api/trackers.js';
import { proposalsFor, TrackerActions } from '../src/components/trackers/TrackerActions.js';
import { useCapabilities } from '../src/store/capabilities.js';

/**
 * DES-PM-001 §5 in studio: the Tracker actions card on the deliver gate and the delivery, over crew's
 * `GET/POST /runs/:id/tracker-actions` (pm-crew, api-types 0.187.0). Negative controls, each RED without its fix:
 *  - hidden (and reading nothing) on a crew without tracker links;
 *  - Confirm sends exactly the shown action (the card's body and hash) and nothing else;
 *  - Skip sends nothing;
 *  - the result shows as crew answers it, never before (no optimistic "posted");
 *  - an agent-kind 403 (`tracker_actions_human_only`) reads in plain words.
 */

const HASH = 'a'.repeat(64);
const HASH_T = 'b'.repeat(64);
const card = (over: Record<string, unknown> = {}) => ({
  runId: 'r1', source: 'acme-jira', system: 'jira', tenant: 'cloud-1', tenantLabel: 'acme.atlassian.net', issue: 'BILL-142',
  title: 'Proration rounds annual plans down', identity: 'crew-bot@acme.example', admittedBy: { kind: 'project', id: 'proj_billing' }, ...over,
});
const ISSUES = { runId: 'r1', issues: [
  { issue: 'BILL-142', ref: 'BILL-142', source: 'acme-jira', system: 'jira', trackerId: 'trk_bill', admittedBy: { kind: 'project', id: 'proj_billing' } },
  { issue: 'OPS-9', ref: 'OPS-9', source: 'acme-jira', system: 'jira', trackerId: 'trk_ops', admittedBy: null },
] };

let calls: Array<{ path: string; method: string; body: Record<string, unknown> | undefined }> = [];
let confirmImpl: (body: Record<string, unknown>) => Promise<unknown>;
beforeEach(() => {
  calls = [];
  useCapabilities.setState({ loaded: true, trackerLinks: true });
  confirmImpl = async (b) => ({ done: true, card: card(b['comment'] !== undefined ? { comment: b['comment'] } : {}), at: '2026-11-05T01:00:00Z', results: [{ part: b['comment'] !== undefined ? 'comment' : 'transition', ok: true }] });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    calls.push({ path, method, body });
    if (path === '/runs/r1/tracker-actions' && method === 'GET') return Promise.resolve(ISSUES);
    if (path === '/runs/r1/tracker-actions' && method === 'POST') {
      if (body?.['confirm'] !== undefined) return confirmImpl(body);
      if (body?.['comment'] !== undefined) return Promise.resolve({ done: false, card: card({ comment: body['comment'] }), actionHash: HASH });
      return Promise.resolve({ done: false, card: card({ transition: { from: 'In Progress', to: 'In Review', mapped: { from: 'doing', to: 'doing' } } }), actionHash: HASH_T });
    }
    return Promise.reject(new ApiError(404, 'not found'));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

const confirms = () => calls.filter((c) => c.method === 'POST' && c.body?.['confirm'] !== undefined);
const renderCard = async (): Promise<HTMLElement[]> => {
  render(<TrackerActions runId="r1" stage="gate" title="Fix the proration rounding" />);
  await waitFor(() => expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(2));
  return screen.getAllByTestId('tracker-actions-row');
};

describe('Tracker actions (deliver gate and delivery)', () => {
  it('hidden on a crew without tracker links, and reads nothing', async () => {
    useCapabilities.setState({ trackerLinks: false });
    const { container } = render(<TrackerActions runId="r1" stage="gate" title="t" />);
    await act(async () => { await Promise.resolve(); });
    expect(container).toBeEmptyDOMElement();
    expect(calls).toEqual([]);
  });

  it('lists crew’s card for each action on each issue crew still admits: the exact text, the move, the account and the link', async () => {
    const rows = await renderCard();
    expect(rows.map((r) => r.dataset.part)).toEqual(['comment', 'transition']);
    expect(within(rows[0]!).getByTestId('tracker-actions-comment')).toHaveTextContent('A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.');
    expect(rows[1]).toHaveTextContent('Move BILL-142 from In Progress (doing) to In Review (doing)');
    expect(within(rows[0]!).getByTestId('tracker-actions-who')).toHaveTextContent('As crew-bot@acme.example on acme-jira · acme.atlassian.net · linked to proj_billing');
    // OPS-9 is no longer admitted: no card is even asked for.
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body?.['issue'])).toEqual(['BILL-142', 'BILL-142']);
    // Asking for the cards sends nothing: no confirm yet.
    expect(confirms()).toEqual([]);
  });

  it('Confirm sends exactly the shown action and nothing else, and the result is crew’s answer', async () => {
    let land!: (v: unknown) => void;
    confirmImpl = () => new Promise((r) => { land = r; });
    const rows = await renderCard();
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    await waitFor(() => expect(confirms()).toHaveLength(1));
    expect(confirms()[0]!.body).toEqual({ issue: 'BILL-142', comment: 'A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.', confirm: HASH });
    // Not shown as posted until crew says so.
    expect(within(rows[0]!).getByTestId('tracker-actions-confirm')).toHaveTextContent('Posting…');
    expect(within(rows[0]!).queryByTestId('tracker-actions-result')).toBeNull();
    await act(async () => { land({ done: true, card: card({ comment: 'A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.' }), at: '2026-11-05T01:00:00Z', results: [{ part: 'comment', ok: false, error: 'the tool refused it: 403' }] }); });
    const result = await within(rows[0]!).findByTestId('tracker-actions-result');
    expect(result).toHaveTextContent('Comment not posted: the tool refused it: 403.');
    // The move was not touched.
    expect(confirms()).toHaveLength(1);
    expect(within(rows[1]!).getByTestId('tracker-actions-confirm')).toHaveTextContent('Confirm');
  });

  it('Skip sends nothing', async () => {
    const rows = await renderCard();
    const before = calls.length;
    fireEvent.click(within(rows[1]!).getByTestId('tracker-actions-skip'));
    expect(within(rows[1]!).getByTestId('tracker-actions-skipped')).toHaveTextContent('Skipped: nothing was sent.');
    await act(async () => { await Promise.resolve(); });
    expect(calls.length).toBe(before);
    expect(confirms()).toEqual([]);
  });

  it('an agent-kind 403 reads in plain words', async () => {
    const refusal = { error: 'only a person approves an action on a tracker; you are agent/operator', code: 'tracker_actions_human_only' };
    confirmImpl = async () => { throw new ApiError(403, refusal.error, refusal); };
    const rows = await renderCard();
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    const words = await within(rows[0]!).findByTestId('tracker-actions-refused');
    expect(words).toHaveTextContent('Only a person signed in to studio as an operator can approve an action on a tracker. A job’s or a plugin’s token can’t, so nothing was sent.');
    expect(words.textContent).not.toContain('the daemon refused this');
  });

  it('an AB# card crew refuses with pm_writes_unavailable says so, and that nothing was sent (studio#1538)', async () => {
    // crew 0.25.0 knowledge/trackers/actions.ts:143 and :331: the card ask for an Azure DevOps issue is a 409 with this body.
    const refusal = { error: 'acme-ado: its MCP server names no signed-in account, so no card can say who would post: crew offers no governed comment or transition on it yet', code: 'pm_writes_unavailable' };
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      calls.push({ path, method, body });
      if (method === 'GET') return Promise.resolve({ runId: 'r1', issues: [{ issue: 'AB#2', ref: 'AB#2', source: 'acme-ado', system: 'ado', trackerId: 'trk_ado', admittedBy: { kind: 'project', id: 'proj_billing' } }] });
      return Promise.reject(new ApiError(409, refusal.error, refusal));
    });
    render(<TrackerActions runId="r1" stage="gate" title="Fix the proration rounding" />);
    const words = await screen.findByTestId('tracker-actions-refused');
    expect(words).toHaveTextContent('crew can’t comment on or move issues in this tracker yet: its tool doesn’t name a signed-in account, so no card could say who would post. Nothing was sent.');
    expect(words.textContent).not.toContain('didn’t say whether');
    expect(screen.queryByTestId('tracker-actions-confirm')).toBeNull();
    // Only the card was asked for (AB# gets a comment, no move): no confirm went out.
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ issue: 'AB#2', comment: expect.any(String) }]);
    expect(confirms()).toEqual([]);
  });

  it('a crew with no tracker registry says so on the issue list (503 registry_unavailable on the GET)', async () => {
    const refusal = { error: 'this daemon has no tracker registry', code: 'registry_unavailable' };
    apiFetch.mockImplementation(() => Promise.reject(new ApiError(503, refusal.error, refusal)));
    render(<TrackerActions runId="r1" stage="gate" title="t" />);
    expect(await screen.findByTestId('tracker-actions-unreadable')).toHaveTextContent('Tracker actions: This crew has no tracker registry, so it offers no tracker actions. Nothing was sent.');
  });

  it('crew’s other named action refusals read in plain words and say nothing was sent', () => {
    // crew 0.25.0 knowledge/trackers/actions.ts:278/:311 (503 registry_unavailable) and :310 (400 bad_request).
    expect(trackerActionRefusal(new ApiError(503, 'this daemon has no tracker registry', { error: 'this daemon has no tracker registry', code: 'registry_unavailable' })))
      .toBe('This crew has no tracker registry, so it offers no tracker actions. Nothing was sent.');
    expect(trackerActionRefusal(new ApiError(400, 'comment: Required', { error: 'comment: Required', code: 'bad_request' })))
      .toBe('crew couldn’t read what studio asked for (comment: Required). Nothing was sent.');
    expect(trackerActionRefusal(new ApiError(400, '', { code: 'bad_request' }))).toBe('crew couldn’t read what studio asked for. Nothing was sent.');
  });

  it('a card that changed since it was shown comes back as crew’s new card, and a new click sends the same action with the new hash', async () => {
    let n = 0;
    confirmImpl = async (b) => {
      n += 1;
      if (n === 1) throw new ApiError(409, 'the card changed', { code: 'card_changed', card: card({ comment: b['comment'], identity: 'other@acme.example' }), actionHash: 'c'.repeat(64) });
      return { done: true, card: card({ comment: b['comment'] }), at: '2026-11-05T01:00:00Z', results: [{ part: 'comment', ok: true }] };
    };
    const rows = await renderCard();
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    expect(await within(rows[0]!).findByTestId('tracker-actions-note')).toHaveTextContent('The card changed since it was shown');
    expect(within(rows[0]!).getByTestId('tracker-actions-who')).toHaveTextContent('As other@acme.example');
    expect(confirms()).toHaveLength(1);
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    await within(rows[0]!).findByTestId('tracker-actions-result');
    expect(confirms().map((c) => c.body)).toEqual([
      { issue: 'BILL-142', comment: 'A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.', confirm: HASH },
      { issue: 'BILL-142', comment: 'A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.', confirm: 'c'.repeat(64) },
    ]);
  });

  it('a changed card for ANOTHER action (other text) can’t be confirmed from this row', async () => {
    confirmImpl = async () => { throw new ApiError(409, 'the card changed', { code: 'card_changed', card: card({ comment: 'something else' }), actionHash: 'c'.repeat(64) }); };
    const rows = await renderCard();
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    expect(await within(rows[0]!).findByTestId('tracker-actions-refused')).toHaveTextContent('crew’s card doesn’t show exactly this action');
    expect(within(rows[0]!).queryByTestId('tracker-actions-confirm')).toBeNull();
  });

  it('proposes a comment for every admitted issue, a move only for Jira (In Review at the gate, Done once delivered)', () => {
    const issues = [{ issue: 'BILL-1', ref: 'BILL-1', source: 'j', system: 'jira', admittedBy: { kind: 'project', id: 'p' } }, { issue: '#4', ref: 'acme/a#4', source: 'g', system: 'github', admittedBy: { kind: 'repo', id: 'a' } }, { issue: 'X-1', ref: 'X-1', source: 'j', system: 'jira', admittedBy: null }];
    expect(proposalsFor(issues, 'delivery', { title: 'T', prUrl: 'https://github.com/acme/a/pull/7' }).map((p) => p.body)).toEqual([
      { issue: 'BILL-1', comment: 'Delivered in https://github.com/acme/a/pull/7 (job “T”).' },
      { issue: 'BILL-1', transition: 'Done' },
      { issue: 'acme/a#4', comment: 'Delivered in https://github.com/acme/a/pull/7 (job “T”).' },
    ]);
    expect(proposalsFor(issues, 'gate', { title: 'T', prUrl: null }).filter((p) => p.part === 'transition').map((p) => p.body.transition)).toEqual(['In Review']);
  });

  it('a card that leaves the comment out (or names another issue) gets no Confirm', async () => {
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      calls.push({ path, method, body });
      if (method === 'GET') return Promise.resolve(ISSUES);
      // The comment's card without its text; the move's card for another issue.
      return Promise.resolve(body?.['comment'] !== undefined ? { done: false, card: card(), actionHash: HASH } : { done: false, card: card({ issue: 'OPS-9', transition: { from: null, to: 'In Review', mapped: { from: null, to: 'doing' } } }), actionHash: HASH_T });
    });
    render(<TrackerActions runId="r1" stage="gate" title="t" />);
    await waitFor(() => expect(screen.getAllByTestId('tracker-actions-refused')).toHaveLength(2));
    expect(screen.queryByTestId('tracker-actions-confirm')).toBeNull();
    expect(screen.getAllByTestId('tracker-actions-refused')[0]).toHaveTextContent('crew’s card doesn’t show exactly this action');
  });

  it('a hash that isn’t a hash, or an empty result, claims nothing', async () => {
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      calls.push({ path, method, body });
      if (method === 'GET') return Promise.resolve(ISSUES);
      if (body?.['confirm'] !== undefined) return Promise.resolve({ done: true, card: card({ comment: body['comment'] }), at: 'not a date', results: [] });
      return Promise.resolve(body?.['comment'] !== undefined ? { done: false, card: card({ comment: body['comment'] }), actionHash: HASH } : { done: false, card: card({ transition: { from: null, to: 'In Review', mapped: { from: null, to: 'doing' } } }), actionHash: { toString: null } });
    });
    render(<TrackerActions runId="r1" stage="gate" title="t" />);
    await waitFor(() => expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(1));
    const rows = screen.getAllByTestId('tracker-actions-row');
    expect(within(rows[1]!).getByTestId('tracker-actions-refused')).toHaveTextContent('crew answered in a form this studio can’t read');
    fireEvent.click(within(rows[0]!).getByTestId('tracker-actions-confirm'));
    expect(await within(rows[0]!).findByTestId('tracker-actions-result-unknown')).toHaveTextContent('whether anything was posted is not known');
  });

  it('a late answer for another job never lands on this one', async () => {
    let land!: (v: unknown) => void;
    confirmImpl = () => new Promise((r) => { land = r; });
    const ISSUES2 = { ...ISSUES, runId: 'r2' };
    const base0 = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/runs/r2/tracker-actions' && (init?.method ?? 'GET') === 'GET') return Promise.resolve(ISSUES2);
      if (path === '/runs/r2/tracker-actions') {
        const b = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Promise.resolve({ done: false, card: card({ runId: 'r2', ...(b['comment'] !== undefined ? { comment: b['comment'] } : { transition: { from: null, to: 'In Review', mapped: { from: null, to: 'doing' } } }) }), actionHash: HASH });
      }
      return base0(path, init);
    });
    const view = render(<TrackerActions runId="r1" stage="gate" title="Fix the proration rounding" />);
    await waitFor(() => expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('tracker-actions-confirm')[0]!);
    await waitFor(() => expect(confirms()).toHaveLength(1));
    view.rerender(<TrackerActions runId="r2" stage="gate" title="Fix the proration rounding" />);
    await waitFor(() => expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(2));
    await act(async () => { land({ done: true, card: card({ comment: 'A change for this is waiting at the deliver gate of the job “Fix the proration rounding”.' }), at: '2026-11-05T01:00:00Z', results: [{ part: 'comment', ok: true }] }); });
    expect(screen.queryByTestId('tracker-actions-result')).toBeNull();
    expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(2);
  });

  it('a crew whose action route is absent shows no card; the account is shown whole, with the site when it has no label', async () => {
    const LONG = `${'crew-bot-'.repeat(20)}one@acme.example`;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      if (method === 'GET') return Promise.resolve(ISSUES);
      return Promise.resolve({ done: false, card: card({ identity: LONG, tenantLabel: undefined, ...(body?.['comment'] !== undefined ? { comment: body['comment'] } : { transition: { from: null, to: 'In Review', mapped: { from: null, to: 'doing' } } }) }), actionHash: HASH });
    });
    const view = render(<TrackerActions runId="r1" stage="delivery" title="T" prUrl="https://github.com/acme/a/pull/7" />);
    await waitFor(() => expect(screen.getAllByTestId('tracker-actions-confirm')).toHaveLength(2));
    expect(screen.getAllByTestId('tracker-actions-who')[0]).toHaveTextContent(`As ${LONG} on acme-jira · cloud-1 · linked to proj_billing`);
    expect(screen.getAllByTestId('tracker-actions-comment')[0]).toHaveTextContent('Delivered in https://github.com/acme/a/pull/7 (job “T”).');
    view.unmount();
    let posts = 0;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return Promise.resolve(ISSUES);
      posts += 1;
      return Promise.reject(new ApiError(404, 'not found'));
    });
    const { container } = render(<TrackerActions runId="r1" stage="gate" title="t" />);
    // The issues land (the card shows while its cards are asked for), then the action route answers absent: it goes.
    await waitFor(() => expect(posts).toBe(2));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByTestId('tracker-actions-refused')).toBeNull();
  });
});
