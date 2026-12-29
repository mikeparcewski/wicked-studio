// New document starts with ONE helper where crew says a start needs no answer; and one helper checking itself is one helper.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';

const caps = { oneAgentStarts: true as boolean | undefined };
const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, { get: (_t, k) => () => Promise.resolve(k === 'getHealth' ? { capabilities: caps } : k === 'getSettings' ? { settings: { newWorkSeats: null } } : k === 'getRoster' ? { roster: [] } : {}) }),
  apiFetch: (url: string, init?: { method?: string; body?: string }) => { if (init?.method === 'POST') posts.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> }); return Promise.resolve({ name: 'offsite', repos: [], members: [] }); },
}));
vi.mock('../src/hooks/useBoardModel.js', () => ({ useBoardModel: () => ({ items: [], unfiled: [], loading: true, error: null, failedAt: null }) }));
const { EverythingPage } = await import('../src/components/everything/EverythingPage.js');
const { helperCount } = await import('../src/components/session/RunTab.js');
const { setCachedRoster, clearCachedRoster } = await import('../src/store/rosterCache.js');
const seat = (key: string, auth = 'signed_in') => ({ key, display_name: key === 'claude' ? 'Claude' : 'Codex', enabled_for_council: true, seat_eligible_for_work: true, council_eligible: auth === 'signed_in', signed_in: auth === 'signed_in', auth }) as unknown as RosterSeat;
beforeEach(() => { posts.length = 0; caps.oneAgentStarts = true; clearCachedRoster(); });
afterEach(() => cleanup());
const form = async (roster: RosterSeat[]) => {
  setCachedRoster(roster);
  render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={() => {}} search="?tab=made&kind=documents&new=document&format=doc" />);
  await userEvent.setup().type(await screen.findByTestId('made-new-document-brief'), 'A one-page brief for the offsite');
  await waitFor(() => expect(screen.getByTestId('made-new-document-seats')).toBeInTheDocument());
};
const line = () => screen.getByTestId('made-new-document-council').textContent;

describe('New document with one helper', () => {
  it('can be created, and says who checks', async () => {
    await form([seat('claude'), seat('codex', 'signed_out')]);
    await waitFor(() => expect(line()).toBe('Helpers: Claude. A fresh session of the same helper checks the work. That is not an independent review.'));
    await waitFor(() => expect(screen.getByTestId('made-new-document-create')).toBeEnabled());
  });
  it.each([false, undefined])('where a question is left, or an older crew (%s): two are needed, as before', async (v) => {
    caps.oneAgentStarts = v; await form([seat('claude'), seat('codex', 'signed_out')]); await new Promise((r) => setTimeout(r, 30));
    expect(line()).toBe('A document needs two helpers that can work now: one writes it and another checks it. Only one can work now.');
    expect(screen.getByTestId('made-new-document-create')).toBeDisabled();
  });
  it('two helpers are as before', async () => { await form([seat('claude'), seat('codex')]); await waitFor(() => expect(line()).toBe('Helpers: Claude · Codex')); });
});

describe('how many helpers worked', () => {
  it.each<[string[], number]>([[['claude', 'claude~1', 'claude~2'], 1], [['claude', 'claude#2'], 2], [['claude', 'claude#studio_0123456789abcdef0123456789abcdef'], 2], [['claude#2', 'claude#2~1'], 1], [['claude', 'codex'], 2], [[], 0]])('%j: %i', (clis, n) => { expect(helperCount(clis)).toBe(n); });
});
