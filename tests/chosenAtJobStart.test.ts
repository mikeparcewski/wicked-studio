/** A job started into a NEW chat uses up the presses of the helpers row, like any chat that opens: they never reach the next one. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';

const openChat = vi.fn();
vi.mock('../src/api/client.js', () => ({ api: { getSettings: () => Promise.resolve({ settings: {} }), openChat: (body: unknown): unknown => openChat(body) } }));
const { postJob } = await import('../src/store/inlineStart.js');
const { resetComposerSeats, useComposerSeats } = await import('../src/store/composerSeats.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useNewWorkSeatsStore } = await import('../src/store/newWorkSeats.js');
const { setCachedRoster } = await import('../src/store/rosterCache.js');

const seat = (key: string): RosterSeat => ({ key, display_name: key, binary: key, category: 'agentic-coder', acp: { binary: key }, seat_eligible_for_work: true, council_eligible: true, enabled_for_council: true, signed_in: true, auth: 'signed_in', chat_admission: { unscoped: { ok: true }, scoped: { ok: true } } }) as unknown as RosterSeat;
const job = (pickKey: string) => postJob({ card: 'plan-it', option: null, depth: null, words: 'plan it', source: 'pick', chatId: null, projectId: null, repoRef: null, pickKey } as unknown as Parameters<typeof postJob>[0]);
const sent = (n: number): unknown => (openChat.mock.calls[n]?.[0] as { chosen?: unknown } | undefined)?.chosen;

beforeEach(() => {
  localStorage.clear(); resetComposerSeats(); openChat.mockReset(); setCachedRoster([seat('claude'), seat('codex')]);
  useCapabilities.setState({ loaded: true, chatChosenAgents: true });
  useNewWorkSeatsStore.setState({ seats: null, state: 'ok', loaded: true, saving: false, error: null });
  const { toggle } = useComposerSeats.getState(); toggle('codex'); toggle('codex'); // off, and on again: a press
});

it('the job that opens a chat takes the press; the next chat has none', async () => {
  openChat.mockResolvedValue({ chatId: 'c1', seats: [], proposal: { proposal: { pid: 'p' } } });
  await job('one'); await job('two');
  expect([sent(0), sent(1)]).toEqual([['codex'], undefined]);
});

it('a failed open keeps the press for its retry', async () => {
  openChat.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ chatId: 'c1', seats: [], proposal: { proposal: { pid: 'p' } } });
  await expect(job('one')).rejects.toThrow('offline'); await job('one');
  expect([sent(0), sent(1)]).toEqual([['codex'], ['codex']]);
  expect(useComposerSeats.getState().pressed).toEqual([]);
});
