/** A plan that waits for approval is edited in the chat itself, from the chat's own address, and exactly the edited steps go out. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { useGateActionStore } from '../src/board/gateActions.js';
import { flushDecisionsForTest, resetDecisionsForTest } from '../src/board/undoQueue.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { resetGateActionReadsForTest } from '../src/hooks/useGateActions.js';
import { resetJobLocal } from '../src/hooks/useJobStream.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { useGateStore, type OpenGate } from '../src/store/gates.js';
import { usePlanDrafts } from '../src/store/planDrafts.js';
import { usePlanGateStore } from '../src/store/planGates.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useTeamPlanStore } from '../src/store/teamPlan.js';
import { takeProposal } from './askGateHelpers.js';
import { makeUnit, makeView } from './factories.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew, type ChatCrew } from './fixtures/chatWorkspace.js';
import { jobProposal } from './jobFixtures.js';

const CHAT = 'chat-plan', RUN = 'run-plan';
const original = useCapabilities.getState();
const take = (action: string, intent: string) => ({ action, intent, note: action === 'request_changes' ? 'required' : 'none', needsPlanRev: true });
const ACTIONS = [take('approve', 'approve_plan'), take('edit_plan', 'edit_plan'), take('request_changes', 'send_back')];
const run = (): SessionView => makeView({ id: RUN, status: 'awaiting_human', problem: 'Fix the login', chat_id: CHAT, run_identity: { kind: 'preset', preset: 'bug' } } as never,
  [makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, status: 'pending', stage: 'build', role: 'creator', assigned_cli: 'codex' } as never)]);
const gate = (rev: number, receivedAt: number, actions: unknown[]): OpenGate => ({ runId: RUN, ord: 1, prompt: `Approve plan rev ${rev}.`, lifecycle: 'open', receivedAt,
  gateKind: 'plan_approval', planRev: rev, gateSeq: rev, actions, actionsRead: true } as OpenGate);
const team = (rev: number) => ({ teamed: true, units: [], rows: [
  { event_id: rev * 10, event_type: 'wicked.team.plan.proposed', payload: { kind: 'initial', steps: [{ id: 'build', catalog: 'build' }, { id: 'test', catalog: 'test' }, { id: 'deliver', catalog: 'deliver' }] } },
  { event_id: rev * 10 + 1, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: `g${rev}`, ord: 1, plan_rev: rev, reason: 'manual_mode' } },
] });
let crew: ChatCrew;
let rev: number;

/** `linked`: the job was proposed in this chat. Else the chat only shows it beside the conversation. */
function records(linked: boolean): unknown[] {
  const proposal = jobProposal({ chatId: CHAT, pid: `${CHAT}:t1`, lineage: `${CHAT}:t1` });
  return [{ kind: 'user', turnId: 't1', at: 1000, text: 'Please fix the login', seats: ['codex'] }, ...(linked ? [
    { kind: 'proposal', turnId: 't1', at: 1001, proposal },
    { kind: 'proposal_decided', turnId: 't1', at: 1002, pid: proposal.pid, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } },
  ] : [])];
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  rev = 1;
  resetJobLocal();
  resetGateActionReadsForTest();
  resetDecisionsForTest();
  usePlanDrafts.setState({ gate: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
  useGateActionStore.setState({ byGate: {} });
  useTeamPlanStore.setState({ byRun: {}, refs: {} });
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ loaded: true, ...READY_CHAT_CAPS, runChatId: true });
  crew = stubChatCrew({ answer: (path, init) => {
    if ((init?.method ?? 'GET') !== 'GET') return path.startsWith('/runs/') ? Response.json({ status: 'executing' }) : null;
    if (path === `/runs/${RUN}/team`) return Response.json({ runId: RUN, ...team(rev) });
    if (path === `/runs/${RUN}/events`) return Response.json({ events: [] });
    if (path === '/catalog/phases' || path === '/plan/catalog') return Response.json({ entries: [] });
    return null;
  } });
});
afterEach(() => {
  cleanup();
  resetDecisionsForTest();
  vi.unstubAllGlobals();
  resetChatFlow();
  resetCatalogV2();
  clearCachedRoster();
  useGateStore.setState({ gates: {}, approaching: {} });
  useCapabilities.setState(original, true);
  window.history.replaceState(null, '', '/');
});

async function open(linked: boolean, actions: unknown[] = ACTIONS): Promise<void> {
  crew.records[CHAT] = records(linked);
  useGateStore.setState({ gates: { [RUN]: gate(rev, 7, actions) }, approaching: {} });
  window.history.replaceState(null, '', conversationPath({ conversation: CHAT }));
  render(<ChatWorkspace navigate={vi.fn()} runs={[run()]} runsLoaded runChatId />);
  await screen.findByText('Please fix the login');
}
const decisions = () => crew.writes.filter((w) => w.path.startsWith(`/runs/${RUN}/`)).map((w) => w.body as Record<string, unknown>);
const steps = () => screen.getAllByTestId('plan-step').map((row) => row.dataset['catalog']);
const testFirst = () => fireEvent.click(within(screen.getAllByTestId('plan-step')[1]!).getByRole('button', { name: /up|earlier/i }));

describe('a waiting plan of the chat’s own job', () => {
  it('is edited in the chat, and approval sends exactly the edited steps, once', async () => {
    await open(true);
    fireEvent.click(await screen.findByTestId('job-passage-plan-edit'));
    await screen.findByTestId('plan-order');
    expect(steps()).toEqual(['build', 'test', 'deliver']);
    // One set of answers: the plan's own card, not the version's replies beside it.
    expect(screen.queryAllByTestId('job-passage-reply')).toEqual([]);
    testFirst();
    expect(steps()).toEqual(['test', 'build', 'deliver']);
    expect(decisions()).toEqual([]);
    await act(async () => { takeProposal('session-proposal-go'); });
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]).toMatchObject({ approve: true, planRev: 1 });
    expect((decisions()[0]!['plan'] as { steps: { catalog: string }[] }).steps.map((s) => s.catalog)).toEqual(['test', 'build']);
  });

  it('keeps the edited order on the card after Done editing, and Drop brings the version back', async () => {
    await open(true);
    fireEvent.click(await screen.findByTestId('job-passage-plan-edit'));
    await screen.findByTestId('plan-order');
    testFirst();
    takeProposal('session-proposal-edit');
    await waitFor(() => expect(screen.queryByTestId('plan-order')).toBeNull());
    expect(screen.queryAllByTestId('job-passage-reply')).toEqual([]);
    takeProposal('session-proposal-drop-draft');
    await waitFor(() => expect(screen.getAllByTestId('job-passage-reply').map((b) => b.dataset['reply'])).toEqual(['approve', 'change']));
    expect(decisions()).toEqual([]);
  });

  it('the next change of the plan starts from its own steps, never from the earlier edit', async () => {
    await open(true);
    fireEvent.click(await screen.findByTestId('job-passage-plan-edit'));
    await screen.findByTestId('plan-order');
    testFirst();
    rev = 2;
    act(() => useGateStore.setState({ gates: { [RUN]: gate(2, 9, ACTIONS) } }));
    await waitFor(() => expect(screen.getByTestId('job-passage-plan')).toHaveAccessibleName('Plan version 2'));
    expect(screen.queryByTestId('plan-order')).toBeNull();
    fireEvent.click(screen.getByTestId('job-passage-plan-edit'));
    await screen.findByTestId('plan-order');
    expect(steps()).toEqual(['build', 'test', 'deliver']);
    testFirst();
    await act(async () => { takeProposal('session-proposal-go'); });
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]).toMatchObject({ approve: true, planRev: 2 });
  });

  it('offers no editor where the engine takes no edited plan', async () => {
    await open(true, [ACTIONS[0], ACTIONS[2]]);
    await screen.findByTestId('job-passage-plan');
    expect(screen.queryByTestId('job-passage-plan-edit')).toBeNull();
  });
});

it('a job shown beside the conversation is edited on its decision, with the same steps sent', async () => {
  await open(false);
  fireEvent.click(await screen.findByText('Review plan'));
  await screen.findByTestId('session-proposal-edit');
  takeProposal('session-proposal-edit');
  await screen.findByTestId('plan-order');
  testFirst();
  await act(async () => { takeProposal('session-proposal-go'); });
  await act(async () => { await flushDecisionsForTest(); });
  await waitFor(() => expect(decisions()).toHaveLength(1));
  expect((decisions()[0]!['plan'] as { steps: { catalog: string }[] }).steps.map((s) => s.catalog)).toEqual(['test', 'build']);
});
