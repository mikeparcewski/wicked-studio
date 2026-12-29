import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { ApiError } from '../src/api/errors.js';
import type { ChatOpenBody, RosterSeat } from '../src/api/types.js';

/** The helpers the person pressed for a chat are sent with its open (`chosen`), so they count for its documents. The
 *  default list and a choice remembered from another day are not, and an older crew never gets the field. */

const openChat = vi.fn();
const sendChatMessage = vi.fn();
const getRoster = vi.fn();
const getChat = vi.fn();
const listRepos = vi.fn();
const listProjects = vi.fn();
const apiFetch = vi.fn();
const getRun = vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.reject(new Error('no run snapshot in this rig')));

vi.mock('../src/api/client.js', () => ({
  api: { getSettings: () => Promise.resolve({ settings: {} }),
    openChat: (...a: unknown[]) => openChat(...a),
    sendChatMessage: (...a: unknown[]) => sendChatMessage(...a),
    getRoster: (...a: unknown[]) => getRoster(...a),
    getChat: (...a: unknown[]) => getChat(...a),
    listRepos: (...a: unknown[]) => listRepos(...a),
    listProjects: (...a: unknown[]) => listProjects(...a),
    getRun: (...a: unknown[]) => getRun(...a),
  },
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));

const { AskDock } = await import('../src/components/AskDock.js');
const { clearCachedRoster, setCachedRoster } = await import('../src/store/rosterCache.js');
const { clearRepoCache } = await import('../src/store/repoCache.js');
const { useProjectsStore } = await import('../src/store/projects.js');
const { useAskThreadStore } = await import('../src/store/askThread.js');
const { useComposerSeats, pressedForChat, pressesUsed } = await import('../src/store/composerSeats.js');
const { useCapabilities } = await import('../src/store/capabilities.js');

const ROSTER = [
  { key: 'claude', enabled_for_council: true, acp: { binary: 'claude-agent-acp' }, chat_admission: { unscoped: { ok: true }, scoped: { ok: true } } },
  { key: 'codex', enabled_for_council: true, acp: { binary: 'codex-acp' }, chat_admission: { unscoped: { ok: true }, scoped: { ok: true } } },
] as unknown as RosterSeat[];

const lastBody = (): ChatOpenBody => openChat.mock.calls.at(-1)![0] as ChatOpenBody;

beforeEach(() => {
  useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false, saving: false, error: null });
  cleanup();
  vi.clearAllMocks();
  sessionStorage.clear();
  clearCachedRoster();
  clearRepoCache();
  useProjectsStore.setState({ projects: [], loading: false, error: null } as never);
  useAskThreadStore.setState({ turns: {}, runByChat: {}, runs: new Set(), retiredByChat: {}, answerOrds: {}, replySeq: {}, paByChat: {} });
  useCapabilities.setState({ loaded: true, runChatId: true, walkthroughRoots: false, askPath: true, chatChosenAgents: true });
  localStorage.clear();
  useComposerSeats.setState({ dropped: [], picked: [], pressed: [] });
  setCachedRoster(ROSTER);
  listRepos.mockResolvedValue({ repos: [] });
  listProjects.mockResolvedValue({ projects: [] });
  apiFetch.mockRejectedValue(new ApiError(404, 'no such route'));
  // ASK-C1: the 201 lists the ELIGIBLE seats as ok:true — none is warmed.
  openChat.mockResolvedValue({ chatId: 'c-1', seats: [{ cliKey: 'claude', ok: true }, { cliKey: 'codex', ok: true }], refused: [], scope: { kind: 'none', repos: [], cwd: '/x', graph: { bound: false, reason: 'r' }, dangling: [] } });
  sendChatMessage.mockResolvedValue({ seats: ['claude'], turnId: 't-1', runId: 'r-ask', stepId: 'answer-1' });
  // The dock's chat block probes the chat once it is open (its seats snapshot).
  getChat.mockResolvedValue({ chatId: 'c-1', seats: ['claude', 'codex'], scope: null, messages: [] });
});

const chosen = (): unknown => (lastBody() as unknown as { chosen?: unknown }).chosen;
const send = async (props: object = {}): Promise<void> => {
  render(<AskDock runs={[]} pathname="/" onClose={() => undefined} sendText="hello" {...props} />);
  await waitFor(() => expect(sendChatMessage).toHaveBeenCalled());
};

describe('the helpers pressed for a chat', () => {
  it('nobody pressed anything: the open names nobody', async () => { await send(); expect(lastBody().clis).toEqual(['claude', 'codex']); expect(lastBody()).not.toHaveProperty('chosen'); });
  it('the helper named for this question is a press', async () => { await send({ sendPrimary: 'codex' }); expect(chosen()).toEqual(['codex']); });
  it('one turned on in the helpers row is a press, once: the next chat starts with none', async () => {
    localStorage.setItem('wicked_composer_dropped_seats', JSON.stringify(['codex'])); useComposerSeats.getState().toggle('codex');
    expect(pressedForChat(['claude', 'codex'], null)).toEqual(['codex']);
    await send(); expect(chosen()).toEqual(['codex']);
    expect(useComposerSeats.getState().pressed).toEqual([]);
  });
  it('a choice remembered from another day is none', async () => {
    localStorage.setItem('wicked_composer_picked_optin_seats', JSON.stringify(['codex'])); localStorage.setItem('wicked_chat_cli', 'codex');
    useComposerSeats.setState({ picked: ['codex'] });
    await send(); expect(lastBody()).not.toHaveProperty('chosen');
  });
  it('an older crew never gets the field', async () => { useCapabilities.setState({ chatChosenAgents: false }); await send({ sendPrimary: 'codex' }); expect(lastBody()).not.toHaveProperty('chosen'); });
  it('turned off again is no press', () => {
    pressesUsed(); const { toggle } = useComposerSeats.getState(); toggle('opencode'); expect(useComposerSeats.getState().pressed).toEqual(['opencode']); toggle('opencode'); expect(useComposerSeats.getState().pressed).toEqual([]);
  });
});
