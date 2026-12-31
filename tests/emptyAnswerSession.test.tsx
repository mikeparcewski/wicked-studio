import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The reopened job page: its thread is read back from crew's transcript. The recorded reply failed with
 * crew's system status (the empty reply): the thread shows crew's status line, never a helper reply, and never
 * "Answered"; a real answer on the same page still reads as one.
 */

vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));

const { SessionPage } = await import('../src/components/session/SessionView.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useAskThreadStore } = await import('../src/store/askThread.js');
const { useTeamPlanStore } = await import('../src/store/teamPlan.js');
const { useGateStore } = await import('../src/store/gates.js');
const { useSheets } = await import('../src/store/sheets.js');
const { makeUnit, makeView } = await import('./factories.js');
const { setCachedRoster } = await import('../src/store/rosterCache.js');

const REASON = 'The reply had no visible text. Send your message again to retry.';
const STATUS = { code: 'empty_reply', reason: REASON };
const T0 = 1_700_000_000_000;
const RUN = 'empty-run';
const CHAT = 'empty-chat';
let messages: unknown[] = [];

function run(withStatus: boolean) {
  return makeView({
    id: RUN, status: 'awaiting_human', problem: 'Name the organization, room and one-run timing', unit_ix: 1, chat_id: CHAT, created_at: T0 / 1000,
    ask_path: true, ask_turn: true, ...(withStatus ? { ask_turn_system_status: STATUS } : {}),
  } as never, [makeUnit({ id: `${RUN}:answer-1`, session_id: RUN, ord: 1, status: 'done', assigned_cli: 'pi', description: 'answer-1' })]);
}

function ok(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
}

beforeEach(() => {
  useCapabilities.setState({ loaded: true, runChatId: true, walkthroughRoots: false, askPath: true });
  useAskThreadStore.setState({ turns: {}, runByChat: {}, runs: new Set(), creatorAccepted: {}, chatClosed: {}, turnGates: {}, replySeq: {}, paByChat: {}, retiredByChat: {}, answerOrds: {} });
  useTeamPlanStore.setState({ byRun: {}, refs: {} });
  useGateStore.setState({ gates: {}, approaching: {} });
  useSheets.setState({ open: null, pointed: null, stopping: {} });
  setCachedRoster([{ key: 'pi', display_name: 'Pi CLI', binary: 'pi', enabled_for_council: true } as never]);
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (path.includes('/considered')) return Promise.resolve(new Response('{}', { status: 404 }));
    if (path.startsWith('/chats/')) return ok({ chatId: CHAT, seats: ['pi'], scope: null, status: 'open', messages });
    if (path.endsWith('/team')) return ok({ runId: RUN, teamed: false, transport: 'bus', reason: null, planRev: 1, ended: false, units: [], rows: [] });
    if (path.endsWith('/events')) return ok({ events: [] });
    if (path === '/catalog') return ok({ entries: [] });
    return ok({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the reopened job page', () => {
  it('reads the failed answer as crew\'s status line, not a helper reply', async () => {
    messages = [
      { at: T0 + 1, turnId: 't1', kind: 'user', text: 'Name the organization, room and one-run timing.', seats: ['pi'] },
      { at: T0 + 2, turnId: 't1', kind: 'seat', cliKey: 'pi', text: '', ok: false, usage: null, system_status: STATUS },
    ];
    render(<SessionPage sessionId={CHAT} runs={[run(true)]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    await waitFor(() => expect(document.querySelector('[data-testid="session-turn"] [data-studio-part="SystemStatus"]')).not.toBeNull());
    const line = document.querySelector('[data-testid="session-turn"] [data-studio-part="SystemStatus"]')!;
    expect(line.getAttribute('role')).toBe('status');
    expect(line.textContent).toContain(REASON);
    expect(line.textContent).toMatch(/did not answer/);
    const helper = [...document.querySelectorAll('[data-testid="session-turn"][data-who="helper"]')];
    expect(helper).toHaveLength(1);
    expect(helper[0]!.textContent).not.toMatch(/Answered/);
  });

  it('a real answer still shows as the helper\'s reply, with no status line', async () => {
    messages = [
      { at: T0 + 1, turnId: 't1', kind: 'user', text: 'Name the room.', seats: ['pi'] },
      { at: T0 + 2, turnId: 't1', kind: 'seat', cliKey: 'pi', text: 'The room is Maple Room.', ok: true, usage: null },
    ];
    render(<SessionPage sessionId={CHAT} runs={[run(false)]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    await screen.findByText(/The room is Maple Room\./);
    expect(document.querySelector('[data-studio-part="SystemStatus"]')).toBeNull();
  });
});

it('keeps a live failed reply as a system status while the transcript still ends with the question', async () => {
  messages = [{ at: T0 + 1, turnId: 't1', kind: 'user', text: 'Name the room.', seats: ['pi'] }];
  useAskThreadStore.getState().ingest({
    type: 'chatReply', chat: CHAT, cliKey: 'pi', turn_id: 't1', run_id: RUN, ord: 1,
    text: '', ok: false, system_status: STATUS,
  } as never);
  render(<SessionPage sessionId={CHAT} runs={[run(true)]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
  await waitFor(() => expect(document.querySelector('[data-testid="session-turn"][data-who="you"]')).toHaveTextContent('Name the room.'));
  await waitFor(() => {
    const rows = document.querySelectorAll('[data-testid="session-turn"] [data-studio-part="SystemStatus"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(REASON);
  });
});
