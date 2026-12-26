import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setAuthToken, clearAuthToken } from '../src/api/authToken.js';
import { JOB_VISIBILITY_LINE } from '../src/board/jobVisibility.js';
import type { RosterSeat } from '../src/api/types.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { closeSheet, useSheets } from '../src/store/sheets.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { useGateStore } from '../src/store/gates.js';
import { flushDecisionsForTest, setUndoWindowForTest } from '../src/board/undoQueue.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';
import { jobProposal } from './jobFixtures.js';
import { makeUnit, makeView } from './factories.js';

vi.mock('../src/components/session/LiveActivity.js', async (original) => ({
  ...await original<typeof import('../src/components/session/LiveActivity.js')>(),
  ChatActivityHistory: ({ runId, ord }: { runId: string; ord: number }) => <span>{runId}/{ord}</span>,
}));

const id = 'returning-chat';
const command = '/communicate meeting Prepare a new agenda from the original decisions.';
const handoff = '/rigor/jobs/' + id + '/handoff';
const propose = '/chats/' + id + '/proposals';
const original = useCapabilities.getState();
const writes: { path: string; body: unknown }[] = [];
const done = { state: 'done', conversationId: id, lead: 'claude', new_chat: null };
let result: unknown;
let records: unknown[];
let offeredActions: unknown[] | undefined;
let reviewText: Promise<string> | undefined;
let preparingGuides: boolean;
let offerModels: boolean;
let messagesReady: Promise<void> | undefined;
let savedState: 'open' | 'closed' | 'unavailable' | 'missing';

beforeEach(() => {
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id);
  result = done;
  offerModels = false;
  offeredActions = undefined;
  reviewText = undefined;
  records = [];
  preparingGuides = false;
  messagesReady = undefined;
  savedState = 'open';
  writes.length = 0;
  const admission = { scoped: { ok: true }, unscoped: { ok: true } };
  const roster = ['codex', 'claude'].map((key) => ({
    key, name: key, signed_in: true, work_eligible: true, enabled_for_council: true, chat_admission: admission,
  }));
  setCachedRoster(roster as unknown as RosterSeat[]);
  useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, window.location.href).pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') {
      writes.push({ path, body: JSON.parse(String(init.body)) as unknown });
      if (path === '/runs/approval/gate') return Response.json({});
      if (path === handoff) return Response.json(result);
      if (path === propose) return Response.json({ view: { state: 'open', proposal: { pid: 'agenda' } } });
    }
    if (path === '/system/cluster/options' && preparingGuides) {
      return Response.json({ access: 'admin', guidance: 'loading', status: null, guides: [] });
    }
    if (path === '/system/cluster/options') return Response.json({
      access: 'admin', guidance: 'available', status: null,
      guides: [{ provider: 'kubernetes', name: 'local', label: 'Local Kubernetes' }, { provider: 'lab', name: 'setup-lab', label: 'Test lab' }],
    });
    if (path === '/rigor') return Response.json({
      profiles: [], handoff: { supported: true, modes: ['next_safe'] }, modelsAtOpen: false,
      ...(offerModels ? { chatModelClis: ['codex'], modelCatalogClis: ['codex'] } : {}),
    });
    if (offerModels && path === '/rigor/models/codex') return Response.json({
      defaultModel: 'first', models: [{ id: 'first', label: 'First' }, { id: 'second', label: 'Second' }],
    });
    if (path === '/workflows/catalog') return Response.json(catalog);
    if (path === '/chats/' + id + '/messages' && messagesReady) await messagesReady;
    if (path === '/chats/' + id + '/messages' && savedState === 'missing') return Response.json({}, { status: 404 });
    if (path === '/chats/' + id + '/messages' && savedState === 'unavailable') return Response.json({ error: 'Failed read' }, { status: 503 });
    if (path === '/chats/' + id + '/messages') return Response.json({
      chat: { id, cli: 'codex', title: 'Lantern', status: savedState }, messages: records, attachments: [],
    });
    if (path === '/chats/' + id + '/followups/review-1') return Response.json({
      runId: 'review-1', count: 1, shown: 1, text: await reviewText,
    });
    if (path === '/chats/' + id) return Response.json({ offeredActions, seats: [], scope: { kind: 'project', projectId: 'p', repos: [] } });
    if (path === '/runs/approval/team') return Response.json({
      teamed: true, planRev: 2, units: [], rows: [
        { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
        { event_id: 2, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } },
      ],
    });
    if (path === '/roster') return Response.json({ roster });
    if (path === '/projects') return Response.json({ projects: [] });
    if (path === '/repos') return Response.json({ repos: [] });
    return Response.json({}, { status: 404 });
  }));
});

afterEach(() => {
  clearAuthToken();
  cleanup();
  closeSheet();
  vi.unstubAllGlobals();
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
  resetCatalogV2();
  clearCachedRoster();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

it.each([false, true])('discloses an app launch in its menu only for teams (authenticated %s)', async (team) => {
  if (team) setAuthToken('test-team');
  useCapabilities.setState({ chatList: true });
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const launch = await screen.findByRole('button', { name: 'Build an App' });
  expect(screen.queryByText(JOB_VISIBILITY_LINE)).toBeNull();
  fireEvent.click(launch);
  const menu = screen.getByRole('menu', { name: 'Build an App' });
  expect(menu).toHaveAccessibleDescription(team ? JOB_VISIBILITY_LINE : '');
  expect(screen.getAllByRole('menuitem')).toHaveLength(2);
  expect(writes).toHaveLength(0);
});

it('returns Escape to the seat picker on browsers where pointer clicks leave the input focused', async () => {
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  const picker = await screen.findByTestId('chat-cli');
  await waitFor(() => expect(picker).toHaveAccessibleName(/codex/i));
  await waitFor(() => expect(picker).toBeEnabled());
  input.focus();
  fireEvent.click(picker);
  expect(screen.getByTestId('chat-cli-menu')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByTestId('chat-cli-menu')).toBeNull();
  expect(picker).toHaveFocus();

  fireEvent.click(picker);
  input.focus();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveFocus();
  expect(writes).toEqual([]);
});

const user = (turnId: string, at: number, text: string, answer?: unknown) =>
  ({ kind: 'user', turnId, at, text, seats: ['codex'], answer });
const seat = (turnId: string, at: number, text: string) =>
  ({ kind: 'seat', turnId, at, cliKey: 'codex', text, ok: true, usage: null });
const answerRun = (runId: string, created: number, problem: string, count = 1, chatId = id) =>
  makeView({ id: runId, created_at: created, problem, ask_path: true, chat_id: chatId, status: 'cancelled' },
    Array.from({ length: count }, (_, index) => makeUnit({ id: runId + ':answer-' + (index + 1),
      session_id: runId, ord: index + 1, status: 'done', assigned_cli: 'codex' })));

it('places the work under the turn that requested it so a later answer can stay visible', async () => {
  const proposal = jobProposal({ chatId: id, turnId: 't1', pid: 'agenda', lineage: 'agenda' });
  records = [user('t1', 1000, 'Prepare a plan'), seat('t1', 1070, 'Here is the plan.'),
    { kind: 'proposal', at: 1080, turnId: 't1', proposal },
    { kind: 'proposal_decided', at: 1100, turnId: 't1', pid: 'agenda', decision: 'not_now', result: null },
    user('t2', 2050, 'What is the original count?'), seat('t2', 2090, 'Forty-five visitors.')];
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  await screen.findByText('Forty-five visitors.');
  const work = document.querySelector('.wk-chatws-review-job')!;
  expect(work).toBeInTheDocument();
  expect(document.getElementById('chat-turn-t1')!.compareDocumentPosition(work) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(work.compareDocumentPosition(document.getElementById('chat-turn-t2')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(writes).toEqual([]);
});

it('keeps the plan and Undo visible in the same conversation while an approval is queued and sent', async ({ onTestFinished }) => {
  const before = useGateStore.getState();
  onTestFinished(() => { useGateStore.setState(before, true); });
  const runId = 'approval';
  const proposal = jobProposal({ chatId: id, pid: 'plan', lineage: 'plan' });
  records = [user('t1', 1000, 'Prepare a plan'), seat('t1', 1070, 'Here is the plan.'),
    { kind: 'proposal', at: 1080, turnId: 't1', proposal },
    { kind: 'proposal_decided', at: 1100, turnId: 't1', pid: 'plan', decision: 'go', result: { runId, artifactRef: null, adopted: false, stub: false } }];
  const run = makeView({ id: runId, status: 'awaiting_human', chat_id: id, unit_ix: 1 }, [
    makeUnit({ id: 'approval:u0', session_id: runId, ord: 0, phase_ref: 'pa-scope', status: 'done' }),
    makeUnit({ id: 'approval:u1', session_id: runId, ord: 1, phase_ref: 'build' }),
  ]);
  const navigate = vi.fn();
  setUndoWindowForTest(null);
  useGateStore.setState({ gates: { [runId]: { runId, prompt: 'Approve the plan', ord: 1, lifecycle: 'open',
    receivedAt: 7, gateKind: 'plan_approval', planRev: 2, gateSeq: 4 } } });
  render(<ChatWorkspace navigate={navigate} runs={[run]} runsLoaded runChatId />);
  const approval = () => screen.getByRole('button', { name: 'Approve plan v2' });
  await waitFor(() => expect(approval()).toBeEnabled(), { timeout: 3500 });
  const composer = screen.getByRole('textbox', { name: 'Conversation message' });
  const job = screen.getByTestId('job-passage').closest('details');
  fireEvent.click(approval());
  expect(await screen.findByTestId('inline-undo-headline')).toBeVisible();
  expect(job).toHaveAttribute('open');
  fireEvent.click(screen.getByTestId('inline-undo-button'));
  expect(writes).toEqual([]);
  expect(approval()).toBeEnabled();
  fireEvent.click(approval());
  expect(screen.getByTestId('inline-undo-button')).toBeVisible();
  await act(async () => { await flushDecisionsForTest(); });
  expect(writes).toEqual([{ path: '/runs/approval/gate', body: { approve: true, planRev: 2, ord: 1, gateSeq: 4 } }]);
  expect(job).toHaveAttribute('open');
  expect(screen.getByRole('textbox', { name: 'Conversation message' })).toBe(composer);
  expect(navigate).not.toHaveBeenCalled();
});

it('opens the selected job in its own chat and leaves a foreign job out of the panel', async () => {
  records = [user('t1', 1110, 'Same question', { runId: 'earlier', stepId: 'answer-1' }), seat('t1', 1160, 'First reply')];
  const runs = [answerRun('earlier', 1, 'Same question'), answerRun('later', 2, 'Follow-up'),
    answerRun('outside', 3, 'Unrelated project', 1, 'another-chat')];
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id + '&job=earlier');
  const view = render(<ChatWorkspace navigate={vi.fn()} runs={runs} runsLoaded runChatId />);
  await screen.findByText('First reply');
  expect(await screen.findByTestId('run-tab')).toHaveAttribute('data-run-id', 'earlier');
  expect(screen.queryByTestId('job-link-missing')).toBeNull();
  view.unmount();

  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id + '&job=outside');
  const navigate = vi.fn();
  render(<ChatWorkspace navigate={navigate} runs={runs} runsLoaded runChatId />);
  expect(await screen.findByTestId('job-link-missing')).toBeVisible();
  expect(screen.getByTestId('run-tab')).not.toHaveAttribute('data-run-id', 'outside');
  fireEvent.click(screen.getByRole('button', { name: 'Return to the conversation' }));
  expect(navigate).toHaveBeenCalledWith('/?workspace=chat&conversation=' + id + '&project=p', { replace: true });
  expect(writes).toEqual([]);
});

it('associates activity with the accepted run and step across a handoff, reload and ordinary continuation', async () => {
  records = [user('t1', 1110, 'Same question', { runId: 'earlier', stepId: 'answer-1' }), seat('t1', 1160, 'First reply'),
    user('t2', 1210, 'Same question', { runId: 'later', stepId: 'answer-1' }), seat('t2', 1250, 'Second reply'),
    user('t3', 1290, 'Check it', { runId: 'later', stepId: 'answer-2' }), seat('t3', 1330, 'Last reply')];
  render(<ChatWorkspace navigate={vi.fn()} runs={[answerRun('later', 1, 'Same question', 2),
    answerRun('earlier', 1, 'Same question')]} runsLoaded runChatId />);
  await screen.findByText('Last reply');
  expect(document.getElementById('chat-turn-t1')).toHaveTextContent('earlier/1');
  expect(document.getElementById('chat-turn-t2')).toHaveTextContent('later/1');
  expect(document.getElementById('chat-turn-t3')).toHaveTextContent('later/2');
});

it('recovers old turns from an unambiguous launch and never borrows activity from another chat or a partial history', async () => {
  records = [user('t1', 1110, 'Same question'), seat('t1', 1170, 'First reply'),
    user('t2', 5021, 'Same question'), seat('t2', 5090, 'Second reply'),
    user('t3', 6012, 'Check it'), seat('t3', 6050, 'Last reply'),
    user('t4', 8010, 'One more', { runId: 'elsewhere', stepId: 'answer-1' })];
  const later = answerRun('later', 5, 'Same question', 2);
  const outside = answerRun('elsewhere', 8, 'One more', 1, 'different-chat');
  const view = render(<ChatWorkspace navigate={vi.fn()} runs={[later, outside]} runsLoaded runChatId />);
  await screen.findByText('Last reply');
  expect(document.getElementById('chat-turn-t1')).not.toHaveTextContent('later/1');
  expect(document.getElementById('chat-turn-t4')).not.toHaveTextContent('elsewhere');
  view.rerender(<ChatWorkspace navigate={vi.fn()} runs={[later, outside, answerRun('earlier', 1, 'Same question')]} runsLoaded runChatId />);
  expect(document.getElementById('chat-turn-t1')).toHaveTextContent('earlier/1');
  expect(document.getElementById('chat-turn-t2')).toHaveTextContent('later/1');
  expect(document.getElementById('chat-turn-t3')).toHaveTextContent('later/2');
  expect(writes).toEqual([]);
});

it('omits ambiguous legacy activity and ignores malformed or foreign references even if step numbers match', async () => {
  records = [user('t1', 1060, 'Retry'), seat('t1', 1130, 'First answer'), user('t2', 1160, 'Retry'),
    seat('t2', 1190, 'Second answer'), user('t3', 2100, 'Continue', { runId: 'current', stepId: 'other' }),
    seat('t3', 2150, 'Updated answer'), user('t4', 3100, 'New question', { runId: 'foreign', stepId: 'answer-1' })];
  render(<ChatWorkspace navigate={vi.fn()} runs={[answerRun('current', 1, 'Retry', 2),
    answerRun('foreign', 3, 'New question', 1, 'another-chat')]} runsLoaded runChatId />);
  await screen.findByText('Updated answer');
  expect(screen.queryByText(/^(current|foreign)\//)).toBeNull();
  expect(writes).toEqual([]);
});

it('browses, dismisses and changes workflows without sending or duplicating the brief', async () => {
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' }) as HTMLTextAreaElement;
  const picker = await screen.findByTestId('composer-workflows');
  const brief = 'Plan a test for a blue umbrella.\n  Keep the second line indented.';
  fireEvent.change(input, { target: { value: brief } });
  fireEvent.click(picker);
  expect((await screen.findAllByTestId('composer-menu-item')).length).toBeGreaterThan(1);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveValue(brief);
  expect(screen.queryByTestId('composer-menu')).toBeNull();
  for (const index of [0, 1]) {
    fireEvent.click(picker);
    const choice = (await screen.findAllByTestId('composer-menu-item'))[index]!;
    const cmd = choice.getAttribute('data-cmd')!;
    fireEvent.click(choice);
    const chip = await screen.findByTestId('composer-chip');
    expect(chip.getAttribute('data-key')?.startsWith(cmd)).toBe(true);
    expect(input).toHaveValue(brief);
    expect(Object.values(useSessionDrafts.getState().drafts)).toContain(chip.getAttribute('data-key') + ' ' + brief);
    expect(screen.queryByTestId('composer-menu')).toBeNull();
  }
  fireEvent.click(screen.getByTestId('composer-chip-remove'));
  expect(screen.queryByTestId('composer-chip')).toBeNull();
  expect(input).toHaveValue(brief);
  fireEvent.change(input, { target: { value: '/' } });
  expect(await screen.findByTestId('composer-menu')).toBeVisible();
  expect(writes).toEqual([]);
});

it.each([true, false])('distinguishes a chat model choice from job role models before submitting a workflow (fresh=%s)', async (fresh) => {
  if (fresh) window.history.replaceState(null, '', '/?workspace=chat');
  offerModels = true;
  useCapabilities.setState({ chatList: true });
  const hint = 'This model answers in chat. Jobs use their assigned seats and review settings.';
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  await waitFor(() => expect(screen.getByTestId('chatws-model-button')).toHaveTextContent('First'));
  const model = screen.getByTestId('chatws-model-button');
  fireEvent.click(model);
  expect(screen.getByTestId('chatws-model-list')).toHaveAccessibleDescription(hint);
  fireEvent.click(screen.getByText('Second'));
  expect(model).toHaveTextContent('Second');
  expect(screen.getByText('Chat model')).toBeInTheDocument();
  expect(screen.queryByText(hint)).toBeNull();
  fireEvent.change(input, { target: { value: command } });
  expect(await screen.findByText(hint)).toBeVisible();
  expect(input).toHaveValue('Prepare a new agenda from the original decisions.');
  expect(writes).toEqual([]);
  fireEvent.click(model);
  fireEvent.click(screen.getByText('Default · First'));
  expect(screen.queryByText(hint)).toBeNull();
  expect(input).toHaveValue('Prepare a new agenda from the original decisions.');
  expect(writes).toEqual([]);
});

async function submit(changeLead = true) {
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  await waitFor(() => expect(screen.getByTestId('chat-cli')).toHaveAttribute('aria-label', expect.stringMatching(/codex/i)));
  if (changeLead) {
    // Changing the helper of a saved chat is offered once Crew has said it can hand the chat over.
    await waitFor(() => expect(screen.getByTestId('chat-cli')).toBeEnabled());
    fireEvent.click(screen.getByTestId('chat-cli'));
    fireEvent.click(screen.getAllByTestId('chat-cli-option').find((button) => button.dataset['key'] === 'claude')!);
  }
  fireEvent.change(input, { target: { value: command } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
  return input;
}

it('hands the same conversation to the selected helper before proposing the workflow', async () => {
  const input = await submit();
  await waitFor(() => expect(writes.map((w) => w.path)).toEqual([handoff, propose]));
  expect(writes[0]?.body).toMatchObject({ to: 'claude', at: 'next_safe' });
  expect(writes[1]?.body).toMatchObject({ card: 'communicate', option: 'meeting-prep', source: 'command' });
  await waitFor(() => expect(input).toHaveValue(''));
});

it('uses the current lead without an extra handoff', async () => {
  await submit(false);
  await waitFor(() => expect(writes.map((w) => w.path)).toEqual([propose]));
});

it.each([
  { state: 'refused', refused: { why: 'Wait for the current answer.' } },
  { state: 'scheduled' },
  { ...done, lead: 'codex' },
  { ...done, new_chat: 'different' },
])('keeps the draft and never proposes in the wrong chat or with the previous lead (%j)', async (response) => {
  result = response;
  const input = await submit();
  await screen.findByText(/Wait for the current answer|Could not switch helpers|different conversation/);
  expect(writes.map((w) => w.path)).toEqual([handoff]);
  expect(input).toHaveValue('Prepare a new agenda from the original decisions.');
  expect(screen.getByTestId('composer-chip')).toHaveAttribute('data-key', '/communicate meeting');
  expect(Object.values(useSessionDrafts.getState().drafts)).toContain(command);
});

it('keeps a workflow selection and the brief separate, also for keyboard dismissal', async () => {
  useCapabilities.setState({ chatWorkflows: ['analyze', 'workflow-author'] });
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  fireEvent.change(input, { target: { value: '/workflow ' } });
  expect(await screen.findByTestId('composer-chip')).toHaveTextContent('Create a workflow');
  expect(input).toHaveValue('');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(writes).toEqual([]);
  fireEvent.keyDown(input, { key: 'Backspace' });
  expect(screen.queryByTestId('composer-chip')).toBeNull();
  fireEvent.change(input, { target: { value: '/workflow ' } });
  const brief = 'Use the notes\n  Keep the count';
  fireEvent.change(input, { target: { value: brief } });
  expect(input).toHaveValue(brief);
  expect(Object.values(useSessionDrafts.getState().drafts)).toContain('/workflow ' + brief);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Create a workflow' }));
  expect(input).toHaveValue(brief);
  expect(writes).toEqual([]);
});

it('keeps the reading position if replacing a reply briefly clamps the old scroll offset', async () => {
  records = [user('t1', 1000, 'How many?'), seat('t1', 1050, 'Eight.\n\n' + 'Evidence.\n\n'.repeat(100))];
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const more = await screen.findByRole('button', { name: 'Show full reply' });
  const thread = screen.getByRole('region', { name: 'Conversation' });
  Object.defineProperties(thread, { clientHeight: { value: 540 }, scrollHeight: { value: 880 } });
  thread.scrollTop = 320;
  more.addEventListener('click', () => { thread.scrollTop = 205; }, { once: true });
  fireEvent.click(more);
  await waitFor(() => expect(thread.scrollTop).toBe(320));
  fireEvent.scroll(thread);
  const latest = screen.getByRole('button', { name: 'Jump to latest' });
  expect(latest).toBeVisible();
  expect(latest.closest('header')).toBeInTheDocument();
  expect(thread).not.toContainElement(latest);
  fireEvent.click(latest);
  expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
});

it('follows a layout change while loading a saved answer, but pauses on a small scroll back', async () => {
  records = [user('t1', 1000, 'How many?'), seat('t1', 1050, 'Eight.\n\n' + 'Evidence.\n\n'.repeat(100))];
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const more = await screen.findByRole('button', { name: 'Show full reply' });
  const thread = screen.getByRole('region', { name: 'Conversation' });
  let height = 590;
  let offset = 176;
  Object.defineProperties(thread, {
    clientHeight: { value: 414 }, scrollHeight: { get: () => height },
    scrollTop: { get: () => offset, set: (x: number) => { offset = Math.min(x, height - 414); } },
  });
  // Opening a disclosure at the bottom keeps following at that position.
  fireEvent.click(more);
  await new Promise(resolve => requestAnimationFrame(resolve));
  height = 1094;
  offset = 133;
  fireEvent.scroll(thread);
  expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  offset = 680;
  fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
  await new Promise(resolve => requestAnimationFrame(resolve));
  offset -= 24;
  fireEvent.scroll(thread);
  expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
});


it('refreshes the picker once the catalog is ready without rewriting the draft', async () => {
  preparingGuides = true;
  useCapabilities.setState({ chatWorkflows: ['infrastructure'] });
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  fireEvent.change(input, { target: { value: '/infra Keep my plan' } });
  expect(await screen.findByText('Reading guides…')).toBeInTheDocument();
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/system/cluster/options'))).toBe(true));
  preparingGuides = false;
  expect(await screen.findByTestId('infra-chat-guide-button', {}, { timeout: 4000 })).toBeInTheDocument();
  expect(input).toHaveValue('Keep my plan');
  expect(writes).toEqual([]);
});

it('switches a published guide inside the current conversation, preserving the question without sending', async () => {
  useCapabilities.setState({ chatWorkflows: ['infrastructure'] });
  const navigate = vi.fn();
  render(<ChatWorkspace navigate={navigate} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  const question = 'Check our lab.\n  Keep approval manual.';
  fireEvent.change(input, { target: { value: '/infra ' + question } });
  expect(await screen.findByTestId('composer-chip')).toHaveTextContent('Set up infrastructure');
  expect(input).toHaveValue(question);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose a setup guide' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Test lab' }));
  expect(input).toHaveValue(question);
  expect(Object.values(useSessionDrafts.getState().drafts)).toContain('/infra @lab ' + question);
  expect(screen.getByTestId('infra-chat-guide-button')).toHaveTextContent('Test lab');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Set up infrastructure' }));
  expect(input).toHaveValue(question);
  expect(writes).toEqual([]);
  expect(navigate).not.toHaveBeenCalled();
});


it('shows the guide used on that message after a reload, independent of the current catalog', async () => {
  const guide = { provider: 'lab', label: 'Published lab', name: 'wicked-garden-lab', generation: 3, sha256: 'a'.repeat(64) };
  records = [user('tt', 1000, '/infra @lab What should we check?', { runId: 'run', stepId: 'answer-1', guide }), seat('tt', 1010, 'Check the queue.'),
    user('next', 1200, 'Continue.'), seat('next', 1220, 'Done.')];
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const stamp = await screen.findByTestId('chat-guide-used');
  expect(stamp).toHaveTextContent('Published lab · Guide 3');
  expect(stamp).toHaveAttribute('title', expect.stringContaining(guide.sha256));
  const bubbles = screen.getAllByTestId('user-bubble');
  expect(bubbles[0]).toHaveTextContent('What should we check?');
  expect(bubbles[0]).not.toHaveTextContent('/infra @lab');
  expect(bubbles[1]).not.toHaveTextContent('Guide 3');
});

it('keeps a draft editable and holds Send until Chat intelligence knows the conversation state', async () => {
  let release!: () => void;
  messagesReady = new Promise<void>(resolve => { release = resolve; });
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  await screen.findByText('Loading conversation…');
  const state = screen.getByText('Conversation', { selector: 'dt' });
  expect(state.nextElementSibling).toHaveTextContent('Loading…');
  fireEvent.change(input, { target: { value: 'Keep this draft' } });
  expect(screen.getByTestId('session-composer-send')).toBeDisabled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input).toHaveValue('Keep this draft');
  expect(writes).toHaveLength(0);
  release();
  await waitFor(() => expect(state.nextElementSibling).toHaveTextContent('Open'));
  expect(input).toHaveValue('Keep this draft');
  expect(screen.getByTestId('session-composer-send')).toBeEnabled();
  expect(writes).toHaveLength(0);
});

it('changes the loading label to Closed when an empty conversation has ended', async () => {
  let release!: () => void;
  messagesReady = new Promise<void>(resolve => { release = resolve; });
  savedState = 'closed';
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const status = await screen.findByText('Conversation', { selector: 'dt' });
  expect(status.nextElementSibling).toHaveTextContent('Loading…');
  release();
  await screen.findByText('This conversation is closed.');
  expect(status.nextElementSibling).toHaveTextContent('Closed');
  expect(screen.queryByTestId('session-composer-send')).toBeNull();
  expect(writes).toHaveLength(0);
});

it('does not call an unreadable conversation open or accept a send into it', async () => {
  savedState = 'unavailable';
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const status = await screen.findByText('Conversation', { selector: 'dt' });
  await waitFor(() => expect(status.nextElementSibling).toHaveTextContent('Unavailable'));
  const input = screen.getByRole('textbox', { name: 'Conversation message' });
  fireEvent.change(input, { target: { value: 'Keep this draft' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.getByTestId('session-composer-send')).toBeDisabled();
  expect(input).toHaveValue('Keep this draft');
  expect(writes).toHaveLength(0);
});

it('opens an authorized step in Chat when an observer cannot read the author’s transcript', async () => {
  savedState = 'missing';
  const navigate = vi.fn();
  const jobs = [answerRun('visible', 1, 'Workshop attendance'), answerRun('elsewhere', 2, 'Other work', 1, 'different')];
  render(<ChatWorkspace navigate={navigate} runs={jobs} runsLoaded runChatId />);
  const output = await screen.findByRole('button', { name: /View step 1 .*codex/i });
  expect(screen.queryByText('Other work')).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Conversation message' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'View job record' })).toBeNull();
  fireEvent.click(output);
  expect(useSheets.getState().open).toEqual({ ref: { kind: 'step', runId: 'visible', ord: 1 }, tab: 'did' });
  expect(navigate).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
});

it('does not substitute another job when an explicit job id is outside the unavailable chat', async () => {
  savedState = 'missing';
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id + '&job=elsewhere');
  const jobs = [answerRun('visible', 1, 'Workshop attendance'), answerRun('elsewhere', 2, 'Other work', 1, 'different')];
  render(<ChatWorkspace navigate={vi.fn()} runs={jobs} runsLoaded runChatId />);
  await screen.findByText('The conversation is no longer available.');
  expect(screen.queryByRole('button', { name: /View step/i })).toBeNull();
  expect(useSheets.getState().open).toBeNull();
  expect(writes).toEqual([]);
});

it('keeps a decision list in view and copies only the reviewed answer to an editable, unsent message', async () => {
  const answer = 'Consider these options.\n\n' + Array.from({ length: 12 }, (_, i) => (i + 1) + '. Stage ' + i).join('\n');
  records = [user('t1', 1000, 'Plan a meetup.'), seat('t1', 1050, answer)];
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const action = await screen.findByRole('button', { name: 'Use reply in my brief' });
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  expect(screen.queryByRole('button', { name: 'Show full reply' })).toBeNull();
  expect(screen.getByText('Stage 11')).toBeVisible();
  fireEvent.change(input, { target: { value: 'Write a guide.' } });
  const count = writes.length;
  fireEvent.click(action);
  expect(input).toHaveValue('Write a guide.\n\nUse these details for my brief.\n' + answer + '\n\n');
  expect(input).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Use reply in my brief' })).toBeNull();
  expect(writes).toHaveLength(count);
});

it('inserts offered review follow-ups into the active draft only on request, preserving both sides of the caret', async () => {
  offeredActions = [{ kind: 'include-followups', runId: 'review-1', label: 'Event', count: 1 }];
  reviewText = Promise.resolve('Review feedback from Event');
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const b = await screen.findByTestId('include-followups');
  const input = await screen.findByRole('textbox', { name: 'Conversation message' }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: 'FirstLast' } });
  input.setSelectionRange(5, 5);
  const before = writes.length;
  fireEvent.click(b);
  await screen.findByTestId('include-followups-done');
  expect(input.value).toBe('First\n\nReview feedback from Event\n\nLast');
  expect(writes).toHaveLength(before);
});

it('will not overwrite edits made while review feedback is loading', async () => {
  offeredActions = [{ kind: 'include-followups', runId: 'review-1', label: 'Event', count: 1 }];
  let finish!: (text: string) => void;
  reviewText = new Promise(resolve => { finish = resolve; });
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const b = await screen.findByTestId('include-followups');
  const input = await screen.findByRole('textbox', { name: 'Conversation message' });
  fireEvent.click(b);
  fireEvent.change(input, { target: { value: 'Keep this' } });
  finish('Older result');
  await screen.findByText('Retry adding review');
  expect(input).toHaveValue('Keep this');
});

it('drops late feedback if its originating chat has been left, retaining both drafts', async () => {
  offeredActions = [{ kind: 'include-followups', runId: 'review-1', label: 'Event', count: 1 }];
  let finish!: (text: string) => void;
  reviewText = new Promise(resolve => { finish = resolve; });
  const mounted = render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  const b = await screen.findByTestId('include-followups');
  fireEvent.change(screen.getByRole('textbox', { name: 'Conversation message' }), { target: { value: 'Event' } });
  fireEvent.click(b);
  expect(b).toBeDisabled();
  mounted.unmount();
  useSessionDrafts.getState().setDraft('chatws:another', 'Other work');
  const before = { ...useSessionDrafts.getState().drafts };
  finish('Earlier review');
  await reviewText;
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(useSessionDrafts.getState().drafts).toEqual(before);
});
