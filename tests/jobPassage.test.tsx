import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DES-CATALOG-002 rev 7 §2.8 (E1a): wicked's passage in the session thread, under `capabilities.chatJobProposals`.
 *  - It draws crew's records only (no optimistic text): a swap shows "…" and holds Start until crew's new version.
 *  - `revising` holds Start; a press whose target changed between down and up sends nothing; a reply that kept focus
 *    through a version change ignores Enter.
 *  - A held plan's Approve names its version and carries `ord` + `planRev`; it waits in the undo window as studio's
 *    receipt, and Undo sends nothing. Change binds the composer and sends the plan back with `planRev`.
 *  - An older daemon (no capability) draws no passage: today's flow.
 */

vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));

const { api } = await import('../src/api/client.js');
const { resetRunAcceptanceForTest } = await import('../src/store/runAcceptance.js');
const { SessionPage } = await import('../src/components/session/SessionView.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useAskThreadStore } = await import('../src/store/askThread.js');
const { useTeamPlanStore } = await import('../src/store/teamPlan.js');
const { useGateStore } = await import('../src/store/gates.js');
const { useGateReadStore, useGateActionStore } = await import('../src/board/gateActions.js');
const { usePlanGateStore } = await import('../src/store/planGates.js');
const { useSheets } = await import('../src/store/sheets.js');
const { useJobBinding } = await import('../src/store/jobBinding.js');
const { JobPassage, useHandOff } = await import('../src/components/session/JobPassage.js');
const { useElicitationStore } = await import('../src/store/elicitations.js');
const { useSessionDrafts } = await import('../src/store/sessionDrafts.js');
const { resetGateActionReadsForTest } = await import('../src/hooks/useGateActions.js');
const { resetJobLocal, useJobLocal } = await import('../src/hooks/useJobStream.js');
const { flushDecisionsForTest, resetDecisionsForTest, setUndoWindowForTest } = await import('../src/board/undoQueue.js');
const { makeUnit, makeView } = await import('./factories.js');
const { setCachedRoster } = await import('../src/store/rosterCache.js');
const { jobProposal } = await import('./jobFixtures.js');
const { JOB_VISIBILITY_LINE } = await import('../src/board/jobVisibility.js');
const { setAuthToken, clearAuthToken } = await import('../src/api/authToken.js');
afterEach(() => { clearAuthToken(); });
const { foldJobLineages } = await import('../src/board/jobStream.js');

const CHAT = 'chat-j';
const T0 = 1_700_000_000_000;
let messages: unknown[] = [];
let team: unknown = { teamed: false, rows: [], units: [] };
const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
let reviseAnswer: () => Response = () => ok({ view: {} }, 201);
let reads = 0;

function ok(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
const v2 = () => jobProposal({
  pid: `${CHAT}:t2`, turnId: 't2', revises: `${CHAT}:t1`, answers: 't2',
  sentence: { ...jobProposal().sentence!, tokens: jobProposal().sentence!.tokens.map((t) => (t.id === 'option' ? { ...t, label: 'a move' } : t)) },
});
const USER = { at: T0, turnId: 't1', kind: 'user', seats: ['claude'], text: 'get reporting off .NET Framework' };
const SEAT = { at: T0 + 1, turnId: 't1', kind: 'seat', cliKey: 'claude', ok: true, text: 'That is a framework change.' };
const P1 = { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal: jobProposal() };

beforeEach(() => {
  posts.length = 0;
  reads = 0;
  messages = [USER, SEAT, P1];
  team = { teamed: false, rows: [], units: [] };
  reviseAnswer = () => ok({ view: {} }, 201);
  resetJobLocal();
  resetGateActionReadsForTest();
  resetRunAcceptanceForTest();
  resetDecisionsForTest();
  useJobBinding.setState({ binding: null });
  useHandOff.setState({ intent: null });
  useElicitationStore.setState({ elicitations: {}, generations: {} });
  useSessionDrafts.setState({ drafts: {}, scroll: {} });
  useCapabilities.setState({ loaded: true, gateActions: false, runChatId: true, askPath: false, chatProposals: true, chatList: true, chatJobProposals: true, reshapeRun: true, chatHelperGates: false });
  useAskThreadStore.setState({ turns: {}, runByChat: {}, runs: new Set(), creatorAccepted: {}, chatClosed: {}, turnGates: {}, replySeq: {}, paByChat: {}, retiredByChat: {}, answerOrds: {} });
  useTeamPlanStore.setState({ byRun: {}, refs: {} });
  useGateStore.setState({ gates: {}, approaching: {} });
  useGateReadStore.setState({ failed: {} });
  usePlanGateStore.setState({ byRun: {}, readFor: {} });
  useSheets.setState({ open: null, pointed: null, stopping: {} });
  setCachedRoster([{ key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true } as never, { key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true } as never]);
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') {
      posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (path === `/chats/${CHAT}/proposals`) return Promise.resolve(reviseAnswer());
      return Promise.resolve(ok({ view: {} }));
    }
    if (path.startsWith('/chats/') && !path.includes('/considered')) {
      reads += 1;
      return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
    }
    if (path.endsWith('/team')) return Promise.resolve(ok(team));
    if (path.endsWith('/events')) return Promise.resolve(ok({ events: [] }));
    return Promise.resolve(new Response('{}', { status: 404 }));
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetDecisionsForTest(); resetRunAcceptanceForTest(); });

const page = (runs: ReturnType<typeof makeView>[] = []) => render(<SessionPage sessionId={CHAT} runs={runs} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
const reply = (id: string): HTMLButtonElement => screen.getAllByTestId('job-passage-reply').find((b) => b.dataset['reply'] === id) as HTMLButtonElement;
/** Crew's frame arrived: the transcript gains records and the page re-reads it. */
async function frame(...more: unknown[]): Promise<void> {
  messages = [...messages, ...more];
  const before = reads;
  act(() => { useAskThreadStore.setState((s) => ({ replySeq: { ...s.replySeq, [CHAT]: (s.replySeq[CHAT] ?? 0) + 1 } })); });
  await waitFor(() => expect(reads).toBeGreaterThan(before));
}

describe('wicked’s passage (proposal half)', () => {
  it('starts with the explicit signed-in gate reviewers chosen on the card', async () => {
    useCapabilities.setState({ chatHelperGates: true });
    messages = [USER, SEAT, { ...P1, proposal: jobProposal({ helperGateChoice: true }) }];
    setCachedRoster([
      { key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true, auth: 'signed_in' },
      { key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true, auth: 'signed_in' },
      { key: 'claude#studio_0123456789abcdef0123456789abcdef', display_name: 'Claude reviewer', binary: 'claude', enabled_for_council: true, auth: 'signed_in', seat_defaults: { name: 'Claude reviewer', provider: { kind: 'cli', key: 'claude' }, model: null, effort: 'high' } },
      { key: 'claude#studio_fedcba9876543210fedcba9876543210', display_name: 'Claude fast', binary: 'claude', enabled_for_council: true, auth: 'signed_in', seat_defaults: { name: 'Claude fast', provider: { kind: 'cli', key: 'claude' }, model: null, effort: 'low' } },
      { key: 'pi', display_name: 'Pi', binary: 'pi', enabled_for_council: true, auth: 'signed_in' },
      { key: 'agy', display_name: 'Antigravity', binary: 'agy', enabled_for_council: true, auth: 'signed_out' },
    ]);
    page();
    const group = await screen.findByRole('radiogroup', { name: 'Gate mode' });
    expect(within(group).getByRole('radio', { name: 'Workflow gates' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(group).getByRole('radio', { name: 'Helpers as gates' }));
    expect(reply('start').disabled).toBe(true);
    const choices = within(screen.getByRole('group', { name: 'Reviewers' }));
    expect(choices.queryByRole('checkbox', { name: 'Codex' })).toBeNull();
    expect(choices.queryByRole('checkbox', { name: 'Antigravity' })).toBeNull();
    // The helper a named profile runs on is offered beside it, under its own name (it used to be hidden here).
    const base = choices.getByRole<HTMLInputElement>('checkbox', { name: 'Claude Code' });
    expect(base.disabled).toBe(false);
    const claude = choices.getByRole<HTMLInputElement>('checkbox', { name: 'Claude reviewer' });
    const alternate = choices.getByRole<HTMLInputElement>('checkbox', { name: 'Claude fast' });
    expect(alternate.disabled).toBe(false);
    fireEvent.click(claude);
    // Two helpers of one tool cannot both review: the others wait, with the reason below.
    expect(alternate.disabled).toBe(true);
    expect(base.disabled).toBe(true);
    expect(choices.getByText('Choose one reviewer per CLI.')).toBeVisible();
    fireEvent.click(claude);
    expect(alternate.disabled).toBe(false);
    fireEvent.click(base);
    expect(claude.disabled).toBe(true);
    fireEvent.click(base);
    fireEvent.click(claude);
    fireEvent.click(choices.getByRole('checkbox', { name: 'Pi' }));
    fireEvent.click(reply('start'));
    await waitFor(() => expect(posts).toContainEqual({
      path: `/chats/${CHAT}/proposals/${encodeURIComponent(`${CHAT}:t1`)}`,
      body: { decision: 'go', helperGateSeats: ['claude#studio_0123456789abcdef0123456789abcdef', 'pi'] },
    }));
  });

  it('draws crew’s sentence under wicked’s mark, as a region, with Start naming the version; no proposal card', async () => {
    page();
    const passage = await screen.findByTestId('job-passage');
    expect(passage.getAttribute('role')).toBe('region');
    expect(passage.getAttribute('aria-label')).toMatch(/^wicked, what Start runs: Migrate · Upgrade, version 1/);
    expect(within(passage).getByTestId('job-passage-margin').textContent).toBe('wicked what Start runs v1');
    expect(within(passage).getByTestId('job-passage-sentence').textContent).toBe('I’ll port reporting-api as an in-place upgrade, with Codex and Claude, checked by QE acceptance and a parity check. Start?');
    expect(reply('start').textContent).toBe('Start v1 →');
    expect(within(passage).getByTestId('job-passage-sketch').textContent).toContain('Deliver (asks you)');
    expect(screen.queryByTestId('artifact-proposal')).toBeNull();
  });

  describe('a helper the start left off the job', () => {
    const WHY = 'Codex sits this one out: Codex for docs runs the same tool.';
    const NAMED = 'codex#studio_0123456789abcdef0123456789abcdef';
    const pid = `${CHAT}:t1`;
    /** Crew's own records: what Start took, then what it launched. The accepted plan can carry the sentence already. */
    const started = (run: string, over: { notes?: string[]; leftOut?: unknown; pid?: string; at?: number } = {}) => {
      const p = jobProposal({ pid: over.pid ?? pid, lineage: over.pid ?? pid });
      const at = over.at ?? T0 + 3;
      return [
        { at, turnId: 't1', kind: 'proposal_accepting', pid: p.pid, actor: 'local', edits: null, identity: { runId: run },
          resolution: { ...p, seats: { lead: 'claude', keys: ['claude', NAMED], label: 'Claude and Codex for docs' }, sentence: { ...p.sentence!, notes: over.notes ?? [] } } },
        { at: at + 1, turnId: 't1', kind: 'proposal_decided', pid: p.pid, actor: 'local', decision: 'go',
          result: { runId: run, artifactRef: null, adopted: false, stub: false, ...(over.leftOut === undefined ? {} : { leftOut: over.leftOut }) } },
      ];
    };
    const notes = () => screen.queryAllByTestId('job-passage-note').map((n) => n.textContent);
    const said = () => notes().filter((n) => n?.includes(WHY)).length;

    it.each([['the start says it', []], ['the accepted plan says it too', [WHY]]])('is said once, and again after a reload, when %s', async (_name, already) => {
      messages = [USER, SEAT, P1, ...started('run-1', { notes: already, leftOut: [{ seat: 'codex', why: WHY }] })];
      const view = page();
      await waitFor(() => expect(said()).toBe(1));
      view.unmount();
      page();
      await waitFor(() => expect(said()).toBe(1));
    });

    it('is said on that job only, and nothing is said when Crew left nobody out', async () => {
      const other = `${CHAT}:t9`;
      messages = [USER, SEAT, P1, ...started('run-1', { leftOut: [{ seat: 'codex', why: WHY }] }),
        { at: T0 + 20, turnId: 't9', kind: 'proposal', proposal: jobProposal({ pid: other, turnId: 't9', lineage: other }) }, ...started('run-9', { pid: other, at: T0 + 21 })];
      page();
      await waitFor(() => expect(screen.getAllByTestId('job-passage')).toHaveLength(2));
      const [first, second] = screen.getAllByTestId('job-passage');
      expect(first).toHaveTextContent(WHY);
      expect(second).not.toHaveTextContent(WHY);
      expect(said()).toBe(1);
      expect(within(second!).queryAllByTestId('job-passage-note')).toEqual([]);
    });
  });

  it('keeps the local passage free of team sharing controls', async () => {
    page();
    const passage = await screen.findByTestId('job-passage');
    expect(within(passage).queryByTestId('job-passage-visibility')).toBeNull();
  });

  it('explains what a shared job includes without accepting it', async () => {
    setAuthToken('test-team');
    page();
    const notice = await screen.findByTestId('job-passage-visibility');
    expect(notice).not.toHaveAttribute('open');
    fireEvent.click(within(notice).getByText(JOB_VISIBILITY_LINE));
    expect(notice).toHaveAttribute('open');
    expect(notice).toHaveTextContent('People with job access can read your request and results.');
    expect(notice).toHaveTextContent('linked issue text, the rules brief, learnings');
    expect(posts).toHaveLength(0);
  });

  it('an older daemon draws no passage', async () => {
    useCapabilities.setState({ chatJobProposals: false });
    page();
    await screen.findByText('That is a framework change.');
    expect(screen.queryByTestId('job-passage')).toBeNull();
  });

  it('Start posts Go for the proposal it was pressed on', async () => {
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('start'));
    await waitFor(() => expect(posts.length).toBeGreaterThan(0));
    expect(JSON.stringify(posts)).toBe(JSON.stringify([{ path: `/chats/${CHAT}/proposals/${CHAT}%3At1`, body: { decision: 'go' } }]));
  });

  it('revising holds Start: nothing is sent, and it says why', async () => {
    messages = [USER, SEAT, P1, { at: T0 + 3, turnId: 't2', kind: 'proposal_revising', pid: `${CHAT}:t1` }];
    page();
    await screen.findByTestId('job-passage');
    expect(reply('start').disabled).toBe(true);
    expect(reply('start').textContent).toBe('Updating…');
    expect(screen.getByTestId('job-passage-held').textContent).toBe('waiting for your change to settle');
    fireEvent.click(reply('start'));
    expect(posts).toEqual([]);
  });

  it('a swap is never optimistic: the token shows "…" and Start holds until crew’s version arrives', async () => {
    page();
    await screen.findByTestId('job-passage');
    const tok = screen.getAllByTestId('job-passage-token').find((t) => t.dataset['token'] === 'option')!;
    expect(tok.getAttribute('aria-haspopup')).toBe('listbox');
    fireEvent.click(tok);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts[0]).toMatchObject({ path: `/chats/${CHAT}/proposals`, body: { revises: `${CHAT}:t1`, edits: { option: 'move' }, source: 'swap' } }));
    expect(document.querySelector('[data-token="option"]')!.textContent).toBe('…');
    expect(screen.getByTestId('job-passage-sentence').textContent).not.toContain('a move');
    expect(reply('start').disabled).toBe(true);
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(screen.getByTestId('job-passage-sentence').textContent).toContain('as a move'));
    expect(reply('start').disabled).toBe(false);
    expect(reply('start').textContent).toBe('Start v2 →');
  });

  it('a refused swap restores the unchanged proposal and says crew’s words', async () => {
    reviseAnswer = () => ok({ error: 'That parent was replaced', code: 'proposal_stale' }, 409);
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(screen.getAllByTestId('job-passage-token').find((t) => t.dataset['token'] === 'option')!);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await screen.findByTestId('job-passage-error');
    expect(reply('start').disabled).toBe(false);
    expect(document.querySelector('[data-token="option"]')!.textContent).toBe('an in-place upgrade');
  });

  it('a press whose target changes between pointer-down and pointer-up sends nothing', async () => {
    page();
    await screen.findByTestId('job-passage');
    fireEvent.pointerDown(reply('start'));
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(reply('start').textContent).toBe('Start v2 →'));
    fireEvent.click(reply('start'));
    expect(posts).toEqual([]);
    expect(screen.getByTestId('job-passage-press-note').textContent).toBe('The job changed while you pressed. Nothing was sent.');
  });

  it('a reply that kept focus through a version change ignores Enter until a fresh focus', async () => {
    page();
    await screen.findByTestId('job-passage');
    fireEvent.focus(reply('start'));
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(reply('start').textContent).toBe('Start v2 →'));
    fireEvent.keyDown(reply('start'), { key: 'Enter' });
    fireEvent.click(reply('start'));
    expect(posts).toEqual([]);
    expect(screen.getByTestId('job-passage-press-note').textContent).toMatch(/changed to v2\. Read it, then press again\. Nothing was sent\./);
    fireEvent.blur(reply('start'));
    fireEvent.focus(reply('start'));
    fireEvent.keyDown(reply('start'), { key: 'Enter' });
    fireEvent.click(reply('start'));
    await waitFor(() => expect(posts).toEqual([{ path: `/chats/${CHAT}/proposals/${CHAT}%3At2`, body: { decision: 'go' } }]));
  });

  it('marks the person’s message that changed the job, from crew’s record', async () => {
    messages = [USER, SEAT, P1, { at: T0 + 3, turnId: 't2', kind: 'user', text: 'make it a move' }, { at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() }];
    page();
    expect((await screen.findByTestId('job-change-mark')).textContent).toBe('↳ Changed the job to v2: a move');
  });
});

describe('wicked’s passage (the held plan)', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = () => makeView({ id: RUN, status: 'awaiting_human', unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'pending', phase_ref: 'build' }),
  ]);
  const planTeam = (rev: number) => ({
    teamed: true, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }, { id: 'review', catalog: 'review' }] } },
      { event_id: 2 + rev, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: `g${rev}`, ord: 1, plan_rev: rev } },
    ], units: [], planRev: rev,
  });
  beforeEach(() => {
    messages = [USER, SEAT, P1, decided];
    team = planTeam(2);
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
    // The real undo window: the receipt is studio's own until the answer is sent.
    setUndoWindowForTest(10_000);
  });
  afterEach(() => { setUndoWindowForTest(0); });

  it('draws the plan held now inside the passage (no run block, no dock), with Approve plan v2 bound to ord and planRev', async () => {
    page([run()]);
    await waitFor(() => expect(reply('approve').disabled).toBe(false));
    expect(screen.getByTestId('job-passage-version').textContent).toBe('plan v2');
    expect(reply('approve').textContent).toBe('Approve plan v2');
    expect(screen.queryByTestId('session-run')).toBeNull();
    fireEvent.click(reply('approve'));
    // Studio's receipt while it waits in the undo window: never a tick, nothing sent.
    expect((await screen.findByTestId('inline-undo-headline')).textContent).toMatch(/^Approving .* in \d+ s$/);
    expect(posts).toEqual([]);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: true, planRev: 2, ord: 1 } }]);
  });

  it('waits for the open gate before showing the plan, including checks added for risk at the same revision', async () => {
    const ids = ['pa-scope', 'research', 'plan', 'transform', 'parity', 'cutover', 'cleanup', 'final-parity'];
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: ids.map((id) => ({ id, catalog: id })) } },
      { event_id: 2, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2, diff: { added: ['test_plan', 'review'] } } },
    ] };
    useGateStore.setState({ gates: {} });
    const [lineage] = foldJobLineages([P1, decided]);
    render(<JobPassage inline chatId={CHAT} lineage={lineage!} runs={[run()]} sessionId={CHAT} say={() => {}} onChanged={() => {}} />);
    await waitFor(() => expect(usePlanGateStore.getState().byRun[RUN]?.planSteps).toHaveLength(8));
    expect(screen.queryByTestId('job-passage-plan-head')).toBeNull();
    expect(screen.queryByTestId('job-passage-plan')).toBeNull();
    expect(screen.getByText('Loading the full plan…')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Approve plan/ })).toBeNull();
    expect(posts).toEqual([]);

    const prompt = 'Approve plan rev 2 before unit 1 runs (manual mode): pa-scope → research → test_plan (floor) → plan → transform → parity → cutover → cleanup → review (floor) → final-parity. Floor added: test_plan, review.';
    act(() => useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt, lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval', planRev: 2 } } }));
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    expect(screen.queryByText('Loading the full plan…')).toBeNull();
    expect(screen.getByTestId('job-passage-plan-head')).toHaveTextContent('version 2, 10 steps');
    const rows = screen.getAllByTestId('job-passage-plan-step');
    expect(rows).toHaveLength(10);
    expect(rows[2]).toHaveTextContent('Test plan added for this risk');
    expect(rows[8]).toHaveTextContent('Review added for this risk');
    expect(posts).toEqual([]);
    fireEvent.click(reply('approve'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: true, planRev: 2, ord: 1 } }]);
  });

  it('shows the added review when Refactor already uses the name review for a critique', async () => {
    const steps = [
      { id: 'pa-scope', catalog: 'understand' }, { id: 'survey', catalog: 'understand' },
      { id: 'refactor', catalog: 'build' }, { id: 'parity', catalog: 'test' }, { id: 'review', catalog: 'critique', instructions: 'Judge behavioral parity.' },
    ];
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps } },
      { event_id: 2, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 2, plan_rev: 2, diff: { added: ['test_plan', 'design', 'architecture', 'review', 'security_review'] } } },
    ] };
    const prompt = 'Approve plan rev 2 before unit 2 runs (manual mode; band 70-100, high risk; manual mode): pa-scope → survey → test_plan (floor) → design (floor) → architecture (floor) → refactor → review-floor (floor) → parity → review → security_review (floor). Floor added: test_plan, design, architecture, review, security_review. Approve, approve with an edited plan, or reject.';
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 2, prompt, lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval', planRev: 2, gateSeq: 1 } } });
    const [lineage] = foldJobLineages([P1, decided]);
    render(<JobPassage inline chatId={CHAT} lineage={lineage!} runs={[run()]} sessionId={CHAT} say={() => {}} onChanged={() => {}} />);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    const rows = screen.getAllByTestId('job-passage-plan-step');
    expect(screen.getByTestId('job-passage-plan-head')).toHaveTextContent('version 2, 10 steps');
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Scope', 'Research', 'Test plan', 'Design', 'Architecture', 'Build', 'Review', 'Test', 'Critique', 'Security check',
    ]);
    expect(rows.flatMap((row, i) => row.textContent?.includes('added for this risk') ? [i + 1] : [])).toEqual([3, 4, 5, 7, 10]);
    expect(rows[6]).not.toHaveTextContent('Judge behavioral parity.');
    expect(rows[8]).toHaveTextContent('Judge behavioral parity.');
    const held = usePlanGateStore.getState().byRun[RUN]!;
    expect(held.planSteps.map((r) => r.id)).toEqual([
      'pa-scope', 'survey', 'test_plan', 'design', 'architecture', 'refactor', 'review-floor', 'parity', 'review', 'security_review',
    ]);
    const { gateRows } = await import('../src/board/planOrder.js');
    const { gateDraftPlan } = await import('../src/board/planDraft.js');
    const editor = gateRows(held, null);
    expect(editor.map((r) => r.label)).toEqual(rows.map((r) => r.querySelector('b')?.textContent));
    expect(editor.flatMap((r, i) => r.fixed === 'floor' ? [i + 1] : [])).toEqual([3, 4, 5, 7, 10]);
    const draft = gateDraftPlan({ seed: held.editSeed, added: [], order: null });
    expect(draft.steps.map((s) => s.catalog)).toEqual([
      'understand', 'test_plan', 'design', 'architecture', 'build', 'review', 'test', 'critique', 'security_review',
    ]);
    fireEvent.click(reply('change'));
    expect(reply('change')).toHaveTextContent('answering');
    expect(screen.getAllByTestId('job-passage-plan-step')).toHaveLength(10);
    act(() => useJobBinding.getState().clear());
    expect(reply('change')).not.toHaveTextContent('answering');
    expect(posts).toEqual([]);
    fireEvent.click(reply('approve'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: true, planRev: 2, ord: 2, gateSeq: 1 } }]);
  });

  it.each([
    'Approve plan rev 2 before unit 1 runs (manual mode): build → mystery (floor) → review.',
    'Approve plan rev 2 before unit 1 runs (manual mode): build → review → review.',
    'Approve plan rev 2 before unit 1 runs (manual mode): build.',
    'Approve plan rev 3 before unit 1 runs (manual mode): build → review.',
    'Approve plan rev 2 before unit 2 runs (manual mode): build → review.',
  ])('holds approval for a conflicting gate: %s', async (prompt) => {
    const gate = useGateStore.getState().gates[RUN]!;
    useGateStore.setState({ gates: { [RUN]: { ...gate, prompt, planRev: 2 } } });
    page([run()]);
    await screen.findByTestId('job-passage-plan-retry');
    expect(screen.getByTestId('job-passage-plan-unread')).toHaveTextContent('nothing can be approved yet');
    expect(screen.queryByText(/reading the plan/i)).toBeNull();
    expect(screen.queryByTestId('job-passage-plan')).toBeNull();
    expect(reply('approve')).toBeDisabled();
    fireEvent.click(reply('approve'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
  });

  it.each(['removed a check', 'changed catalogs and pool'])('reopens the original plan after an edit %s', async (edit) => {
    const steps = [{ id: 'build', catalog: 'build', pool: 2, instructions: 'Build the original.' }, { id: 'review', catalog: 'review' }];
    const declined = [{ id: 'build', catalog: 'build', pool: 7, instructions: 'Build the declined edit.' }];
    const row = (event_id: number, type: string, payload: Record<string, unknown>) => ({ event_id, event_type: 'wicked.team.' + type, payload });
    const opening = { kind: 'plan_approval', ord: 1, plan_rev: 2 };
    team = { teamed: true, runId: RUN, planRev: 2, units: [], rows: [
      row(1, 'plan.proposed', { proposal_id: 'p1', steps }),
      row(2, 'path.scored', { score_source: 'intent:p1', score: 20, reasons: ['original'] }),
      row(3, 'gate.opened', { ...opening, gate_id: 'first' }),
      row(4, 'gate.decided', { kind: opening.kind, gate_id: 'first', decision: 'human_amended' }),
      row(5, 'plan.proposed', { proposal_id: 'p2', kind: 'edit', steps: edit === 'removed a check'
        ? declined : [...declined, { id: 'review', catalog: 'understand' }] }),
      row(6, 'path.scored', { score_source: 'intent:p2', score: 90, reasons: ['declined'] }),
      row(7, 'plan.refused', { proposal_id: 'p2', reason: 'must keep checks' }),
      row(8, 'gate.opened', { ...opening, gate_id: 'reopened' }),
    ] };
    const prompt = 'Approve plan rev 2 before unit 1 runs (manual mode): build → review. The previous edit was refused: must keep checks. Approve, approve with an edited plan, or reject.';
    const gate = useGateStore.getState().gates[RUN]!;
    useGateStore.setState({ gates: { [RUN]: { ...gate, prompt, gateSeq: 3, planRev: 2 } } });
    page([run()]);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    expect(usePlanGateStore.getState().byRun[RUN]).toMatchObject({
      gateId: 'reopened', editSeed: ['build', 'review'], editPools: [2, null], score: 20, reasons: ['original'],
    });
    const shown = screen.getAllByTestId('job-passage-plan-step');
    expect(shown).toHaveLength(2);
    expect(shown[0]).toHaveTextContent('Build the original.');
    expect(shown[0]).not.toHaveTextContent('declined');
    expect(posts).toEqual([]);
  });

  it.each([
    { gateKind: 'deliver', prompt: 'Approve delivery?' },
    { gateKind: 'consent', prompt: 'Install this tool?' },
    { lifecycle: 'closed' },
    { runId: 'different-run' },
    { planRev: 3 },
  ])('retires a cached plan immediately on a conflicting same-ordinal gate %o', async (change) => {
    const gate = useGateStore.getState().gates[RUN]!;
    page([run()]);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    act(() => useGateStore.setState({ gates: { [RUN]: { ...gate, ...change } } }));
    expect(screen.queryByRole('button', { name: 'Approve plan v2' })).toBeNull();
    await waitFor(() => expect(usePlanGateStore.getState().byRun[RUN]).toBeNull());
    expect(screen.queryByRole('button', { name: 'Approve plan v2' })).toBeNull();
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
  });

  it.each([
    { gateKind: 'deliver', prompt: 'Approve delivery?', gateSeq: 6, receivedAt: 12 },
    { gateSeq: 6 },
    { prompt: 'Approve plan rev 2 before unit 1 runs (manual mode): build → test.' },
    { planRev: 3 },
    { lifecycle: 'closed' },
  ])('sends nothing when the gate changes between rendering Approve and handling the click %o', async (change) => {
    const gate = { ...useGateStore.getState().gates[RUN]!, planRev: 2, gateSeq: 5 };
    useGateStore.setState({ gates: { [RUN]: gate } });
    page([run()]);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    const button = reply('approve');
    act(() => {
      useGateStore.setState({ gates: { [RUN]: { ...gate, ...change } } });
      fireEvent.click(button);
    });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
  });

  it('holds the existing decision while a changed prompt at the same opening is being reconciled', async () => {
    const gate = { ...useGateStore.getState().gates[RUN]!, planRev: 2, gateSeq: 5 };
    useGateStore.setState({ gates: { [RUN]: gate } });
    page([run()]);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    const prompt = 'Approve plan rev 2 before unit 1 runs (manual mode): build → test.';
    act(() => useGateStore.setState({ gates: { [RUN]: { ...gate, prompt } } }));
    expect(screen.queryByRole('button', { name: 'Approve plan v2' })).toBeNull();
    await waitFor(() => expect(usePlanGateStore.getState().byRun[RUN]).toBeNull());
    expect(posts).toEqual([]);
  });

  it('never submits a bound Change against a reopened version with the same ordinal', async () => {
    const gate = { ...useGateStore.getState().gates[RUN]!, planRev: 2, gateSeq: 5 };
    useGateStore.setState({ gates: { [RUN]: gate } });
    page([run()]);
    await waitFor(() => expect(reply('change')).toBeEnabled());
    fireEvent.click(reply('change'));
    const binding = useJobBinding.getState().binding!;
    act(() => useGateStore.setState({ gates: { [RUN]: { ...gate, gateSeq: 6 } } }));
    await waitFor(() => expect(reply('change')).toBeEnabled());
    act(() => { expect(binding.send('Keep both checks.')).toBe(false); });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
  });

  it('holds a team record from a different run even if the plan version and ordinal agree', async () => {
    team = { ...planTeam(2), runId: 'another-run' };
    page([run()]);
    await screen.findByTestId('job-passage-plan-retry');
    expect(reply('approve')).toBeDisabled();
    expect(posts).toEqual([]);
  });

  it('still recognizes the matching team plan if a legacy gate omits the kind', async () => {
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7 } } });
    page([run()]);
    await waitFor(() => expect(reply('approve')).toBeEnabled());
    expect(reply('approve')).toHaveTextContent('Approve plan v2');
    expect(posts).toEqual([]);
  });

  it('shows why Crew refused a plan edit and keeps the held plan available', async () => {
    const refusal = 'Couldn’t update the plan: the revised plan drops or weakens one of its checks';
    const gate = useGateStore.getState().gates[RUN]!;
    useGateStore.setState({ gates: {
      [RUN]: { ...gate, planRev: 2, prompt: `Approve plan rev 2 before unit 1 runs. The previous edit was refused: ${refusal}. Approve, approve with an edited plan, or reject.` },
    } });

    page([run()]);

    expect((await screen.findByTestId('job-passage-plan-refusal')).textContent).toBe(refusal);
    expect(reply('approve').textContent).toBe('Approve plan v2');
    expect(posts).toEqual([]);
  });

  it('floor-added design and architecture use distinct chain labels in rows and the version change', async () => {
    const ids = ['scope', 'triage', 'reproduce', 'design', 'architecture', 'fix', 'review', 'security_review', 'verify', 'deliver'];
    const floors = ['design', 'architecture', 'security_review'];
    const steps = ids.map((id) => ({ id, catalog: id, ...(floors.includes(id) ? { added_by: 'floor' } : {}) }));
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: steps.filter((s) => !floors.includes(s.id)) } },
      { event_id: 2, event_type: 'wicked.team.plan.proposed', payload: { steps } },
      { event_id: 3, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } },
    ] };
    page([run()]);
    await waitFor(() => expect(screen.getAllByTestId('job-passage-plan-step')).toHaveLength(ids.length));
    const rows = screen.getAllByTestId('job-passage-plan-step');
    const labels = rows.map((r) => r.querySelector('b')!.textContent);
    expect(labels).toEqual(['Scope', 'Triage', 'Reproduce', 'Design', 'Architecture', 'Fix', 'Review', 'Security check', 'Check', 'Deliver']);
    expect(new Set(labels).size).toBe(labels.length);
    for (const index of [3, 4, 7]) expect(rows[index]).toHaveTextContent('added for this risk');
    expect(screen.getByTestId('job-passage-plan-changed').textContent).toBe('Plan v2: added Design, Architecture, Security check.');
  });

  it('wicked-core#1259: each plan step says the controls the plan set on it, from the plan.proposed step', async () => {
    // The steps as the engine's plan events carry them (wicked-core `src/plan_gate.rs` wire_step, its test
    // plan_events_carry_each_steps_controls): each control omitted when unset.
    const steps = [
      { catalog: 'build', id: 'build', pool: 1, executes_code: true, required_deliverables: ['docs/api.md'] },
      { catalog: 'understand', id: 'answer', answer_only: true, writes_nothing: true, validator_pin: 'evidence-floor' },
      { catalog: 'review', id: 'review' },
    ];
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps } },
      { event_id: 3, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } },
    ] };
    page([run()]);
    await waitFor(() => expect(screen.getAllByTestId('job-passage-plan-step')).toHaveLength(3));
    const controls = screen.getAllByTestId('job-passage-plan-step').map((r) => [r.querySelector('b')!.textContent, r.querySelector('[data-testid="job-passage-plan-controls"]')?.textContent ?? null]);
    expect(controls).toEqual([
      ['Build', ' · code work: code checks apply · must produce docs/api.md · one helper'],
      [expect.any(String), " · no file changes in the run's tree · answer only: checked only that it replies · pinned check: evidence-floor"],
      ['Review', null],
    ]);
  });

  it('Undo in the receipt sends nothing and reopens the plan', async () => {
    page([run()]);
    await waitFor(() => expect(reply('approve').disabled).toBe(false));
    fireEvent.click(reply('approve'));
    fireEvent.click(await screen.findByTestId('inline-undo-button'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
    expect(screen.queryByTestId('inline-undo')).toBeNull();
    expect(reply('approve').disabled).toBe(false);
  });

  it('Change binds the composer; Send sends the plan back with the person’s words and planRev', async () => {
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    expect(screen.getByTestId('job-binding-label').textContent).toBe('Answering: what should change in plan v2');
    expect(reply('change').textContent).toBe('Change · answering');
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: false, action: 'request_changes', amend: 'add a rollback step', planRev: 2, ord: 1 } }]);
  });
});

describe('review round 1 folds (the passage)', () => {
  it('a same-pid re-resolution disarms a Start that kept focus', async () => {
    page();
    await screen.findByTestId('job-passage');
    fireEvent.focus(reply('start'));
    const re = jobProposal({ blocked: null, suggestions: [] });
    await frame({ at: T0 + 3, turnId: 't1', kind: 'proposal', proposal: re });
    await waitFor(() => expect(screen.queryAllByTestId('job-passage-reply').some((b) => b.dataset['reply'] === 'suggestion:0')).toBe(false));
    fireEvent.keyDown(reply('start'), { key: 'Enter' });
    fireEvent.click(reply('start'));
    expect(posts).toEqual([]);
  });

  it('a swap picked on a listbox opened on v1 sends nothing once v2 landed, and focus stays on the token', async () => {
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="repo"]')!);
    expect(screen.getByTestId('job-passage-swap')).toBeTruthy();
    // crew's v2 lands while the listbox is open: it closes (its choices were v1's)
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(screen.queryByTestId('job-passage-swap')).toBeNull());
    expect(posts).toEqual([]);
    // a fresh open on v2 picks for v2
    const tok = document.querySelector<HTMLElement>('[data-token="repo"]')!;
    fireEvent.click(tok);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts[0]?.body).toMatchObject({ revises: `${CHAT}:t2`, source: 'swap' }));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-token')).toBe('repo'));
  });

  it('a late refusal of an earlier swap never releases a newer swap’s hold', async () => {
    let n = 0;
    const answers: Array<(r: Response) => void> = [];
    reviseAnswer = () => { n += 1; return ok({}, 201); };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return new Promise<Response>((res) => answers.push(res)); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) { reads += 1; return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages })); }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="option"]')!);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts).toHaveLength(1));
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(reply('start').disabled).toBe(false));
    fireEvent.click(document.querySelector('[data-token="option"]')!);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(reply('start').disabled).toBe(true);
    // the FIRST request's refusal arrives late
    await act(async () => { answers[0]!(ok({ error: 'stale', code: 'proposal_stale' }, 409)); await Promise.resolve(); });
    await screen.findByTestId('job-passage-error');
    expect(reply('start').disabled).toBe(true);
    expect(n).toBe(0);
  });

  it('a v1 (non-v2) document proposal still draws its card beside the capability', async () => {
    messages = [USER, SEAT, { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal: { ...jobProposal(), kind: 'create', sentence: undefined, lineage: undefined, revises: undefined } }];
    page();
    await screen.findByText('That is a framework change.');
    expect(screen.queryByTestId('job-passage')).toBeNull();
  });
});

describe('review round 1 folds (the run half)', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = (status = 'awaiting_human') => makeView({ id: RUN, status: status as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'pending', phase_ref: 'build' }),
  ]);
  const planTeam = (rev: number) => ({
    teamed: true, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
      { event_id: 2 + rev, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: `g${rev}`, ord: 1, plan_rev: rev } },
    ], units: [], planRev: rev,
  });
  beforeEach(() => {
    messages = [USER, SEAT, P1, decided];
    team = planTeam(2);
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
    setUndoWindowForTest(10_000);
  });
  afterEach(() => { setUndoWindowForTest(0); });

  it('a reject-only plan draws Don’t start and queues its versioned refusal', async () => {
    useGateStore.setState((s) => ({ gates: { ...s.gates, [RUN]: { ...s.gates[RUN]!, actions: [{ action: 'reject', intent: 'cancel', note: 'none' }] } } }));
    page([run()]);
    const stop = await screen.findByRole('button', { name: 'Don’t start' });
    await waitFor(() => expect((stop as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getAllByTestId('job-passage-reply').map((b) => b.dataset['reply'])).toEqual(['reject']);
    fireEvent.click(stop);
    await screen.findByTestId('inline-undo-button');
    expect(posts).toEqual([]);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: false, ord: 1, planRev: 2 } }]);
  });

  it('studio#1177: an optional Change binds a composer that sends empty words', async () => {
    useGateStore.setState((s) => ({ gates: { ...s.gates, [RUN]: { ...s.gates[RUN]!, actions: [{ action: 'request_changes', intent: 'send_back', note: 'optional' }] } } }));
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    expect(screen.getByTestId('job-binding-label')).toHaveTextContent('Answering: what should change in plan v2 (words optional)');
    expect(screen.getByTestId('session-composer-send')).toBeEnabled();
    fireEvent.click(screen.getByTestId('session-composer-send'));
    await screen.findByTestId('inline-undo-button');
    expect(screen.getByTestId('inline-undo-headline')).not.toHaveTextContent('with your words');
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: false, action: 'request_changes', ord: 1, planRev: 2 } }]);
  });

  it('studio#1177: no-list Change still refuses empty words', async () => {
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    fireEvent.keyDown(screen.getByTestId('session-composer-input'), { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
    expect(screen.getByTestId('job-binding-label')).not.toHaveTextContent('(words optional)');
  });

  it('a listed request_changes sends the composer words with ord and the shown planRev', async () => {
    useGateStore.setState((s) => ({ gates: { ...s.gates, [RUN]: { ...s.gates[RUN]!, actions: [{ action: 'request_changes', intent: 'send_back', note: 'required' }] } } }));
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    expect(screen.getAllByTestId('job-passage-reply').map((b) => b.dataset['reply'])).toEqual(['change']);
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByTestId('inline-undo-button');
    expect(posts).toEqual([]);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: { approve: false, action: 'request_changes', amend: 'add a rollback step', ord: 1, planRev: 2 } }]);
  });

  it('reads a live plan gate’s answer list through the shared gate reader', async () => {
    useCapabilities.setState({ gateActions: true });
    const readGate = vi.spyOn(api, 'getGate').mockResolvedValue({
      runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: new Date(7).toISOString(), gateKind: 'plan_approval',
      actions: [{ action: 'reject', intent: 'cancel', note: 'none' }],
    } as never);
    page([run()]);
    await screen.findByRole('button', { name: 'Don’t start' });
    expect(readGate).toHaveBeenCalledWith(RUN, expect.any(AbortSignal));
    expect(screen.getAllByTestId('job-passage-reply').map((b) => b.dataset['reply'])).toEqual(['reject']);
  });

  it('an empty plan list draws no answers', async () => {
    useGateStore.setState((s) => ({ gates: { ...s.gates, [RUN]: { ...s.gates[RUN]!, actions: [] } } }));
    page([run()]);
    await screen.findByTestId('job-passage-plan');
    expect(screen.queryAllByTestId('job-passage-reply')).toEqual([]);
  });

  it.each(['none', 'optional', 'required'] as const)('a listed named answer with note %s uses the shared versioned submit path', async (note) => {
    useGateStore.setState((s) => ({ gates: { ...s.gates, [RUN]: { ...s.gates[RUN]!, actions: [{ action: 'retry_rules', intent: 'retry_rules', note }] } } }));
    page([run()]);
    await waitFor(() => expect(reply('act:retry_rules').disabled).toBe(false));
    expect(reply('act:retry_rules').textContent).toBe('Re-check the rules');
    fireEvent.click(reply('act:retry_rules'));
    if (note !== 'none') {
      expect(screen.getByTestId('job-binding-label').textContent).toBe(`Answering: Re-check the rules for plan v2${note === 'optional' ? ' (words optional)' : ''}`);
      const box = screen.getByTestId('session-composer-input');
      fireEvent.change(box, { target: { value: '  check the updated rule  ' } });
      fireEvent.keyDown(box, { key: 'Enter' });
    }
    await screen.findByTestId('inline-undo-button');
    expect(posts).toEqual([]);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([{ path: `/runs/${RUN}/gate`, body: {
      approve: true, action: 'retry_rules', ...(note !== 'none' ? { amend: 'check the updated rule' } : {}), ord: 1, planRev: 2,
    } }]);
  });

  it('Undo of a send-back hands the words back to the box, bound again to the same plan version', async () => {
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(await screen.findByTestId('inline-undo-button'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts).toEqual([]);
    await waitFor(() => expect((screen.getByTestId('session-composer-input') as HTMLTextAreaElement).value).toBe('add a rollback step'));
    expect(screen.getByTestId('job-binding-label').textContent).toBe('Answering: what should change in plan v2');
  });

  it('a bound Change whose answer can’t be taken now keeps the words and sends nothing', async () => {
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    fireEvent.click(reply('approve'));
    await screen.findByTestId('inline-undo');
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByTestId('job-binding-moved')).toBeTruthy();
    await waitFor(() => expect((screen.getByTestId('session-composer-input') as HTMLTextAreaElement).value).toBe('add a rollback step'));
  });

  it('a run question is answered in the passage, never a marker for a dock it isn’t in', async () => {
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: {}, approaching: {} });
    page([run('executing')]);
    act(() => { useElicitationStore.getState().setElicitation({ runId: RUN, elicitationId: 'e1', message: 'Which region?', options: ['eu', 'us'], receivedAt: new Date().toISOString() }); });
    const q = await screen.findByTestId('job-passage-run-question');
    expect(within(q).queryByTestId('decision-marker')).toBeNull();
    expect(q.textContent).toContain('Which region?');
  });
});

describe('review round 2 folds', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const units = (st1: 'pending' | 'rejected' = 'pending') => [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: st1, phase_ref: 'build' }),
    makeUnit({ id: `${RUN}:u2`, session_id: RUN, ord: 2, status: 'pending', phase_ref: 'deliver' }),
  ];
  const run = (status = 'awaiting_human', st1: 'pending' | 'rejected' = 'pending') => makeView({ id: RUN, status: status as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, units(st1));
  const planTeam = (rev: number) => ({
    teamed: true, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
      { event_id: 2 + rev, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: `g${rev}`, ord: 1, plan_rev: rev } },
    ], units: [], planRev: rev,
  });
  const planGate = () => useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
  beforeEach(() => { messages = [USER, SEAT, P1, decided]; team = planTeam(2); setUndoWindowForTest(10_000); });
  afterEach(() => { setUndoWindowForTest(0); });

  it('the bound answer is the typed words alone, never the about chips’ context', async () => {
    planGate();
    const { addAboutChip } = await import('../src/store/composerChips.js');
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    act(() => addAboutChip(CHAT, { kind: 'about', key: 'q:x', label: '“parity”' }));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts[0]?.body['amend']).toBe('add a rollback step');
  });

  it('a queued Stop is said as a Stop, never an Approve', async () => {
    planGate();
    const { stopRun } = await import('../src/store/sheets.js');
    page([run()]);
    await waitFor(() => expect(reply('approve').disabled).toBe(false));
    act(() => { stopRun([RUN], 'the job'); });
    expect((await screen.findByTestId('inline-undo-headline')).textContent).toMatch(/^Stopping the job in \d+ s$/);
    expect(reply('approve').disabled).toBe(true);
  });

  it('Undo never overwrites a newer draft or binds over it', async () => {
    planGate();
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByTestId('inline-undo-button');
    act(() => { useSessionDrafts.getState().setDraft(CHAT, 'a newer thought'); });
    fireEvent.click(screen.getByTestId('inline-undo-button'));
    await act(async () => { await flushDecisionsForTest(); });
    expect(useSessionDrafts.getState().drafts[CHAT]).toBe('a newer thought');
    expect(screen.queryByTestId('job-binding-label')).toBeNull();
  });

  it('a gate whose kind is unknown and whose plan read failed stays held, with Retry (never a planRev-less GateRow)', async () => {
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve?', lifecycle: 'open', receivedAt: 7 } }, approaching: {} });
    team = 500;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: {} }); return Promise.resolve(ok({})); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(new Response('{"error":"down"}', { status: 500 }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page([run()]);
    await waitFor(() => expect(screen.getByTestId('job-passage').dataset['phase']).toBe('planHeld'));
    expect(screen.queryByRole('button', { name: 'Approve plan' })).toBeNull();
    expect(screen.queryByTestId('job-passage-gate')).toBeNull();
    expect((await screen.findByTestId('job-passage-plan-unread')).textContent).toMatch(/decision couldn’t be read/);
  });

  it('studio#1197: the plan is known from the team record but the gate read has not landed: Approve is held and the card says so, with Retry', async () => {
    useGateStore.setState({ gates: {}, approaching: {} });
    useGateReadStore.setState({ failed: { [RUN]: 1 } });
    page([run()]);
    await waitFor(() => expect(screen.getByTestId('job-passage').dataset['phase']).toBe('planHeld'));
    expect(reply('approve').disabled).toBe(true);
    expect((await screen.findByTestId('job-passage-plan-unread')).textContent).toMatch(/gate hasn’t loaded yet/);
    // Retry reads the gate again, and the card draws once it lands.
    const gateRead = vi.spyOn(api, 'getGate').mockResolvedValue({ runId: RUN, ord: 1, lifecycle: 'open', receivedAt: new Date(7).toISOString(), gateKind: 'plan_approval', prompt: 'Approve the plan' } as never);
    fireEvent.click(screen.getByTestId('job-passage-plan-retry'));
    await waitFor(() => expect(gateRead).toHaveBeenCalled());
    await waitFor(() => expect(useGateStore.getState().gates[RUN]).toBeDefined());
    await waitFor(() => expect(screen.queryByTestId('job-passage-plan-unread')).toBeNull());
  });

  it('a send-back, then a revised plan whose gate read failed, keeps its Retry and is not stuck "being sent"', async () => {
    useGateStore.setState({ gates: {}, approaching: {} });
    useGateReadStore.setState({ failed: { [RUN]: 1 } });
    const row = (event_id: number, type: string, payload: Record<string, unknown>) => ({ event_id, event_type: 'wicked.team.' + type, payload });
    team = { teamed: true, runId: RUN, planRev: 3, units: [], rows: [
      row(1, 'gate.opened', { kind: 'plan_approval', ord: 1, plan_rev: 2, gate_id: 'g2' }),
      row(2, 'gate.decided', { kind: 'plan_approval', gate_id: 'g2', decision: 'human_amended' }),
      row(3, 'gate.opened', { kind: 'plan_approval', ord: 1, plan_rev: 3, gate_id: 'g3' }),
    ] };
    // What the send-back of plan v2 left behind: answered 'rejected', for revision 2, with no new gate instance to clear it.
    useGateActionStore.setState({ byGate: { [RUN]: { queued: false, busy: false, answered: 'rejected', answeredPlanRev: 2, error: null, receipt: null } } });
    page([run()]);
    await waitFor(() => expect(screen.getByTestId('job-passage').dataset['phase']).toBe('planHeld'));
    expect(await screen.findByTestId('job-passage-plan-retry')).toBeTruthy();
    await waitFor(() => expect(useGateActionStore.getState().byGate[RUN]).toBeUndefined());
    expect(screen.queryAllByTestId('job-passage-held').map((e) => e.textContent ?? '').join(' ')).not.toMatch(/being sent/u);
  });

  it('an answer for the CURRENT plan revision still holds the replies and hides the alert', async () => {
    useGateStore.setState({ gates: {}, approaching: {} });
    useGateReadStore.setState({ failed: { [RUN]: 1 } });
    useGateActionStore.setState({ byGate: { [RUN]: { queued: false, busy: false, answered: 'approved', answeredPlanRev: 2, error: null, receipt: null } } });
    page([run()]);
    await waitFor(() => expect(screen.getByTestId('job-passage').dataset['phase']).toBe('planHeld'));
    expect(screen.queryByTestId('job-passage-plan-retry')).toBeNull();
    expect(useGateActionStore.getState().byGate[RUN]?.answered).toBe('approved');
  });

  it('a gate on a step whose last attempt was refused still unfolds under its step', async () => {
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'The build was refused. Retry?', lifecycle: 'open', receivedAt: 7, gateKind: 'escalation' } }, approaching: {} });
    page([run('awaiting_human', 'rejected')]);
    expect((await screen.findByTestId('job-passage-gate')).dataset['kind']).toBe('gate');
  });

  it('reads a non-plan gate without a list only once through its gate row', async () => {
    useCapabilities.setState({ gateActions: true });
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'The build was refused. Retry?', lifecycle: 'open', receivedAt: 7, gateKind: 'escalation' } }, approaching: {} });
    const readGate = vi.spyOn(api, 'getGate').mockResolvedValue({
      runId: RUN, ord: 1, prompt: 'The build was refused. Retry?', lifecycle: 'open', receivedAt: new Date(7).toISOString(), gateKind: 'escalation',
      actions: [{ action: 'approve', intent: 'approve', note: 'none' }],
    } as never);
    page([run('awaiting_human', 'rejected')]);
    await screen.findByTestId('job-passage-gate');
    await act(async () => { await Promise.resolve(); });
    expect(readGate).toHaveBeenCalledTimes(1);
  });

  for (const walkthrough of [false, true]) {
    it(`a non-deliver passage gate makes no acceptance requests (walkthrough ${walkthrough ? 'present' : 'removed by override'})`, async () => {
      const steps = [{ id: 'build', catalog: 'build' }, ...(walkthrough ? [{ id: 'walkthrough', catalog: 'walkthrough_review' }] : []), { id: 'deliver', catalog: 'deliver' }];
      team = { teamed: true, rows: [
        { event_id: 8, event_type: 'wicked.team.plan.accepted', payload: { plan_rev: 2, steps } },
        { event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } },
      ], units: [] };
      useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Review the build?', lifecycle: 'open', receivedAt: 7, gateKind: 'escalation' } }, approaching: {} });
      const acceptance = vi.spyOn(api, 'getRunAcceptance').mockResolvedValue({ runId: RUN, summary: null } as never);
      const view = run();
      if (!walkthrough) Object.assign(view.session, { team_plan: { accepted: { floor_override: { remove: ['walkthrough_plan', 'walkthrough_review'] } } } });
      // Render the passage alone: SessionPage has other legitimate acceptance consumers.
      const lineage = foldJobLineages(messages)[0]!;
      render(<JobPassage chatId={CHAT} lineage={lineage} runs={[view]} sessionId={CHAT} say={() => {}} onChanged={() => {}} />);
      expect((await screen.findByTestId('job-passage-gate')).dataset['kind']).toBe('gate');
      await waitFor(() => expect(useTeamPlanStore.getState().byRun[RUN]?.rows).toHaveLength(2));
      // Flush effects after the accepted plan (including its walkthrough) reached PassageGate.
      await act(async () => { await Promise.resolve(); });
      expect(acceptance).not.toHaveBeenCalled();
    });
  }

  it('a hand-over gate is the hand-over card in place', async () => {
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 2, prompt: 'Deliver?', lifecycle: 'open', receivedAt: 7, gateKind: 'deliver' } }, approaching: {} });
    page([run('awaiting_human')]);
    expect((await screen.findByTestId('job-passage-gate')).dataset['kind']).toBe('deliver');
  });

  it('an isolated deliver passage wires refused acceptance to the card without a skipQe offer', async () => {
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 2, prompt: 'Deliver?', lifecycle: 'open', receivedAt: 7, gateKind: 'deliver' } }, approaching: {} });
    const line = 'Not accepted yet: FAIL — repository checks failed.';
    const acceptance = vi.spyOn(api, 'getRunAcceptance').mockResolvedValue({
      runId: RUN, summary: { required: true, satisfied: false, walkthrough: null, line },
    } as never);
    const gateRead = vi.spyOn(api, 'getGate').mockResolvedValue({
      runId: RUN, ord: 2, prompt: 'Deliver?', lifecycle: 'open', receivedAt: '', gateKind: 'deliver',
    } as never);
    const view = run();
    expect(view.units[2]).toMatchObject({ id: `${RUN}:u2`, stage: 'build', phase_ref: 'deliver' });
    Object.assign(view.session, { assurance: { mode: 'full', required: ['qe_acceptance'], qe: { status: 'required', basis: 'diff', score: 100, threshold: 20, reason: 'required', reasons: [], ord: 1, tree: 'abc' } } });
    // No SessionPage or RunTabDetails: only the passage can read and forward acceptance.
    const lineage = foldJobLineages(messages)[0]!;
    render(<JobPassage chatId={CHAT} lineage={lineage} runs={[view]} sessionId={CHAT} say={() => {}} onChanged={() => {}} />);
    const passage = await screen.findByTestId('job-passage-gate');
    expect(passage.dataset['kind']).toBe('deliver');
    await waitFor(() => expect(acceptance).toHaveBeenCalledWith(RUN));
    expect(await within(passage).findByText(line)).toBeTruthy();
    const deliver = passage.querySelector<HTMLElement>('[data-option="go"]')!;
    expect(deliver.getAttribute('aria-disabled')).toBe('true');
    expect(within(deliver).queryByTestId('ask-recommended')).toBeNull();
    expect(within(passage).queryByTestId('session-proposal-skip-qe')).toBeNull();
    expect(useGateStore.getState().gates[RUN]?.skipQe).toBeUndefined();
    expect(gateRead).toHaveBeenCalledWith(RUN);
  });

  it('a numbered deliver unit reads acceptance and does not recommend a refused delivery', async () => {
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 2, prompt: 'Deliver?', lifecycle: 'open', receivedAt: 7, gateKind: 'deliver' } }, approaching: {} });
    const acceptance = vi.spyOn(api, 'getRunAcceptance').mockResolvedValue({
      runId: RUN, summary: { required: true, satisfied: false, walkthrough: null, line: 'Not accepted yet: FAIL — repository checks failed.' },
    } as never);
    const gateRead = vi.spyOn(api, 'getGate').mockResolvedValue({
      runId: RUN, ord: 2, prompt: 'Deliver?', lifecycle: 'open', receivedAt: '', gateKind: 'deliver',
      skipQe: { action: 'skip_qe', reasonRequired: true, actor: 'human_operator', label: 'QE acceptance skipped by operator', qeAcceptance: {} },
    } as never);
    const view = run();
    expect(view.units[2]).toMatchObject({ id: `${RUN}:u2`, stage: 'build', phase_ref: 'deliver' });
    Object.assign(view.session, { assurance: { mode: 'full', required: ['qe_acceptance'], qe: { status: 'required', basis: 'diff', score: 100, threshold: 20, reason: 'required', reasons: [], ord: 1, tree: 'abc' } } });
    page([view]);
    const passage = await screen.findByTestId('job-passage-gate');
    expect(passage.dataset['kind']).toBe('deliver');
    await waitFor(() => expect(acceptance).toHaveBeenCalledWith(RUN));
    expect((await within(passage).findByTestId('session-proposal-skip-qe')).textContent).toContain('Skip QE with a reason…');
    const deliver = passage.querySelector<HTMLElement>('[data-option="go"]')!;
    expect(within(deliver).queryByTestId('ask-recommended')).toBeNull();
    expect(deliver.getAttribute('aria-disabled')).toBe('true');
    expect(acceptance).toHaveBeenCalledWith(RUN);
    expect(gateRead).toHaveBeenCalledWith(RUN);
  });

  it('Something else… leaves focus in the bound composer', async () => {
    messages = [USER, SEAT, P1];
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="repo"]')!);
    fireEvent.click(screen.getByTestId('job-passage-swap-else'));
    await waitFor(() => expect(screen.getByTestId('job-binding-label').textContent).toContain('something else'));
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(screen.getByTestId('session-composer-input'));
  });

  it('a listbox crew’s next version closes gives focus back to its token', async () => {
    messages = [USER, SEAT, P1];
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="repo"]')!);
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('option'));
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(document.activeElement?.getAttribute('data-token')).toBe('repo'));
  });

  it('who plans is the lead Go accepted, not a version Go did not take', async () => {
    team = { teamed: true, rows: [], units: [] };
    const accepted = jobProposal({ seats: { lead: 'claude', keys: ['claude'], label: 'Claude' } });
    messages = [USER, SEAT, P1, { at: T0 + 4, turnId: 't1', kind: 'proposal_accepting', pid: `${CHAT}:t1`, actor: 'me', edits: null, resolution: accepted, identity: { runId: RUN, artifactRef: null } }, decided];
    page([run('executing')]);
    expect((await screen.findByTestId('job-passage-planning')).textContent).toMatch(/^Claude Code is planning/);
  });

  it('a power run (its record says power on) is never "planning": no plan promised, while the team read is pending', async () => {
    team = { teamed: true, rows: [], units: [] };
    messages = [USER, SEAT, P1, decided];
    const r = run('executing');
    (r.session as unknown as Record<string, unknown>)['power'] = { on: true, available: true, history: [], refusedReason: null, rigor: null, plan: null };
    page([r]);
    const passage = await screen.findByTestId('job-passage');
    await waitFor(() => expect(passage.getAttribute('data-phase')).toBe('running'));
    expect(screen.queryByTestId('job-passage-planning')).toBeNull();
    expect(passage.textContent).not.toContain('show you the plan');
  });

  it('an older lost revision never offers a retry over a newer one’s hold', async () => {
    messages = [USER, SEAT, P1];
    const answers: Array<{ res: (r: Response) => void; rej: (e: unknown) => void }> = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return new Promise<Response>((res, rej) => answers.push({ res, rej })); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) { reads += 1; return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages })); }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="option"]')!);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts).toHaveLength(1));
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(reply('start').disabled).toBe(false));
    fireEvent.click(document.querySelector('[data-token="option"]')!);
    fireEvent.click(screen.getAllByTestId('job-passage-swap-option')[0]!);
    await waitFor(() => expect(posts).toHaveLength(2));
    await act(async () => { answers[0]!.rej(new TypeError('Failed to fetch')); await Promise.resolve(); });
    expect(screen.queryByTestId('job-passage-lost')).toBeNull();
    expect(reply('start').disabled).toBe(true);
  });
  it('a reshape in flight holds every other answer to the same plan', async () => {
    planGate();
    const offer = { id: 'o-r', kind: 'reshape', runId: RUN, pid: `${CHAT}:t1`, ord: 1, planRev: 2, text: 'That’s a different job: start it again as a move?',
      reshape: { card: 'migrate', option: 'move', depth: null, label: 'a move', command: null, lost: [], lostSeats: [], needs: [] },
      choices: [{ label: 'Start again', action: 'reshape' }, { label: 'Keep this plan', action: 'dismiss' }] };
    messages = [USER, SEAT, P1, { at: T0 + 4, turnId: 't1', kind: 'plan_offer', offer }, decided];
    let release: (r: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return new Promise<Response>((res) => { release = res; }); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page([run()]);
    await waitFor(() => expect(reply('approve').disabled).toBe(false));
    const again = (await screen.findAllByTestId('job-passage-offer-choice')).find((b) => b.dataset['action'] === 'reshape')!;
    fireEvent.click(again);
    await waitFor(() => expect(posts[0]).toMatchObject({ path: `/runs/${RUN}/reshape`, body: { card: 'migrate', option: 'move', ord: 1, planRev: 2 } }));
    await waitFor(() => expect(reply('approve').disabled).toBe(true));
    expect((screen.getAllByTestId('job-passage-offer-choice').find((b) => b.dataset['action'] === 'reshape') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { release(ok({ view: {} })); await Promise.resolve(); });
  });

  it('a send-back is retired once a newer plan revision is on record (the job never reads re-planning again)', async () => {
    planGate();
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    act(() => { useJobLocal.getState().setSentBack(RUN, 2); });
    act(() => { useTeamPlanStore.getState().hydrate(RUN, { ...(planTeam(3) as Record<string, unknown>), runId: RUN } as never); });
    await waitFor(() => expect(useJobLocal.getState().sentBack[RUN] ?? null).toBeNull());
  });
  it('a press in the passage binds the composer ahead of a docked decision’s note reply', async () => {
    useGateStore.setState({ gates: {
      [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' },
      [CHAT]: { runId: CHAT, ord: 0, prompt: 'Should the chat keep going?', lifecycle: 'open', receivedAt: 8 },
    }, approaching: {} });
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    expect(screen.getByTestId('job-binding-label').textContent).toBe('Answering: what should change in plan v2');
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts.map((x) => x.path)).toEqual([`/runs/${RUN}/gate`]);
  });
});

describe('review round 3 folds (the passage)', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = (status = 'awaiting_human') => makeView({ id: RUN, status: status as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'pending', phase_ref: 'build' }),
  ]);
  it('Retry after a failed plan read reloads the plan, and Approve opens once it is read', async () => {
    messages = [USER, SEAT, P1, decided];
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
    let fail = true;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: {} }); return Promise.resolve(ok({})); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(fail ? new Response('{"error":"down"}', { status: 500 }) : ok({ teamed: true, units: [], planRev: 2, rows: [
        { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
        { event_id: 4, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } }] }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page([run()]);
    const retry = await screen.findByTestId('job-passage-plan-retry');
    expect(reply('approve').disabled).toBe(true);
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(reply('approve').disabled).toBe(false));
    expect(reply('approve').textContent).toBe('Approve plan v2');
  });

  it('a run the daemon restart orphaned offers its Resume in the passage', async () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    const { useRunEventStore } = await import('../src/store/events.js');
    act(() => { useRunEventStore.setState((s) => ({ byRun: { ...s.byRun, [RUN]: [{ type: 'runOrphaned', session: RUN, ord: 1, ts: T0 } as never] } })); });
    page([run('executing')]);
    expect(await screen.findByTestId('session-orphaned-resume')).toBeTruthy();
  });

  it('a known run the index lacks, whose read failed, says so with Retry (never "starting" forever)', async () => {
    messages = [USER, SEAT, P1, decided];
    page([]);
    expect(await screen.findByTestId('job-passage-run-unread')).toBeTruthy();
  });
});

describe('review round 4 folds', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = (status = 'awaiting_human') => makeView({ id: RUN, status: status as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'pending', phase_ref: 'build' }),
  ]);
  const planTeam = { teamed: true, units: [], planRev: 2, rows: [
    { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
    { event_id: 4, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } }] };
  beforeEach(() => {
    messages = [USER, SEAT, P1, decided];
    team = planTeam;
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
  });

  it('a workflow chip in the box never turns a bound answer into a new run', async () => {
    const { useComposerChips } = await import('../src/store/composerChips.js');
    act(() => { useComposerChips.setState({ byComposer: { [CHAT]: [{ kind: 'workflow', key: 'w:bug', label: 'Fix a bug', workflowId: 'bug' }] } }); });
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts.map((x) => x.path)).toEqual([`/runs/${RUN}/gate`]);
  });

  it('a send-back the daemon refuses hands the words back to the box', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return Promise.resolve(new Response('{"error":"the plan moved","code":"gate_changed"}', { status: 409 })); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'add a rollback step' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(screen.getByTestId('session-continue-kept').textContent).toBe('Not sent: “add a rollback step”'));
    expect(screen.getByTestId('job-passage-error')).toBeTruthy();
  });

  it('a run linked only by from_proposal still gets its Resume in the passage', async () => {
    messages = [USER, SEAT, P1];
    team = { teamed: true, rows: [{ event_id: 9, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g2', decision: 'human_approved' } }], units: [] };
    useGateStore.setState({ gates: {}, approaching: {} });
    const { useRunEventStore } = await import('../src/store/events.js');
    act(() => { useRunEventStore.setState((s) => ({ byRun: { ...s.byRun, [RUN]: [{ type: 'runOrphaned', session: RUN, ord: 1, ts: T0 } as never] } })); });
    page([run('executing')]);
    expect(await screen.findByTestId('session-orphaned-resume')).toBeTruthy();
    expect(screen.queryAllByTestId('job-passage-reply').some((b) => b.dataset['reply'] === 'start')).toBe(false);
  });

  it('a listbox the person already left does not pull focus back when crew’s next version closes it', async () => {
    messages = [USER, SEAT, P1];
    team = { teamed: false, rows: [], units: [] };
    useGateStore.setState({ gates: {}, approaching: {} });
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(document.querySelector('[data-token="repo"]')!);
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('option'));
    const opt = document.activeElement as HTMLElement;
    fireEvent.blur(opt, { relatedTarget: null });
    (opt as HTMLElement).blur();
    await frame({ at: T0 + 4, turnId: 't2', kind: 'proposal', proposal: v2() });
    await waitFor(() => expect(screen.queryByTestId('job-passage-swap')).toBeNull());
    expect(document.activeElement?.getAttribute('data-token')).not.toBe('repo');
  });
});

describe('review round 5 folds', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = () => makeView({ id: RUN, status: 'awaiting_human' as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
    makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'pending', phase_ref: 'build' }),
  ]);
  const held = () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build' }] } },
      { event_id: 4, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } }] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
  };

  it('a bound box takes `/` as the answer’s words: no command menu dispatches, Send answers the plan', async () => {
    held();
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: '/test' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts.map((x) => [x.path, x.body['amend']])).toEqual([[`/runs/${RUN}/gate`, '/test']]);
  });

  it('a workflow waiting in the box never disables the bound Send button', async () => {
    held();
    const { useComposerChips } = await import('../src/store/composerChips.js');
    act(() => { useComposerChips.setState({ byComposer: { [CHAT]: [{ kind: 'workflow', key: 'w:bug', label: 'Fix a bug', workflowId: 'bug' }] } }); });
    page([run()]);
    await waitFor(() => expect(reply('change').disabled).toBe(false));
    fireEvent.click(reply('change'));
    fireEvent.change(screen.getByTestId('session-composer-input'), { target: { value: 'add a rollback step' } });
    const send = screen.getByTestId('session-composer-send') as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    expect(send.getAttribute('aria-label')).toBe('Send');
    fireEvent.click(send);
    await act(async () => { await flushDecisionsForTest(); });
    expect(posts.map((x) => x.path)).toEqual([`/runs/${RUN}/gate`]);
  });

  it('a typed answer to wicked’s question that crew refuses comes back to the box', async () => {
    const q = { kind: 'lost_check', text: 'Skip QE acceptance?', choices: [{ label: 'Skip it, with a reason…', edit: { skipQe: { reason: '' }, confirmLoss: true } }, { label: 'Keep QE', edit: { restoreQe: true } }],
      lost: ['qe-acceptance'], input: { kind: 'text', label: 'Why skip QE acceptance', edit: 'skipQe.reason' } };
    messages = [USER, SEAT, { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal: jobProposal({ question: q as never }) }];
    reviseAnswer = () => ok({ error: 'That parent was replaced', code: 'proposal_stale' }, 409);
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('choice:0'));
    expect(screen.getByTestId('job-binding-label').textContent).toBe('Answering: Why skip QE acceptance');
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: 'a prototype nobody uses' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(posts[0]?.body).toMatchObject({ edits: { skipQe: { reason: 'a prototype nobody uses' }, confirmLoss: true }, source: 'question' }));
    await screen.findByTestId('job-passage-error');
    await waitFor(() => expect(screen.getByTestId('session-continue-kept').textContent).toBe('Not sent: “a prototype nobody uses”'));
  });
});

describe('choice-less text questions (studio#1134)', () => {
  const asking = (id = 'url', label = 'The running app') => jobProposal({
    question: { kind: 'missing', text: `${label}?`, choices: [], input: { kind: 'text', label, edit: `inputs.${id}` } },
  });
  const show = (proposal = asking()): void => {
    messages = [USER, SEAT, { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal }];
    page();
  };

  it.each([
    ['url', 'The running app', 'http://127.0.0.1:4319/'],
    ['audience', 'Who it is for', 'People trying the app'],
    ['show', 'What to show', 'Create a project'],
  ])('answers %s through the passage revision API only on Answer', async (id, label, value) => {
    show(asking(id, label));
    const field = await screen.findByTestId('job-passage-question-input');
    expect(screen.getByLabelText(label)).toBe(field);
    const answer = screen.getByTestId('job-passage-question-answer') as HTMLButtonElement;
    expect(answer.textContent).toBe('Answer');
    fireEvent.change(field, { target: { value: `  ${value}  ` } });
    expect(answer.disabled).toBe(false);
    expect(posts).toEqual([]);
    fireEvent.click(answer);
    await waitFor(() => expect(posts).toEqual([{
      path: `/chats/${CHAT}/proposals`,
      body: { revises: `${CHAT}:t1`, edits: { inputs: { [id!]: { kind: 'text', value } } }, source: 'question', requestId: expect.any(String) },
    }]));
    expect(answer.disabled).toBe(true);
    fireEvent.click(answer);
    expect(posts).toHaveLength(1);
  });

  it('keeps Answer disabled for empty or whitespace-only words and posts nothing', async () => {
    show();
    const field = await screen.findByTestId('job-passage-question-input');
    const answer = screen.getByTestId('job-passage-question-answer') as HTMLButtonElement;
    expect(answer.disabled).toBe(true);
    fireEvent.click(answer);
    fireEvent.change(field, { target: { value: '   ' } });
    expect(answer.disabled).toBe(true);
    fireEvent.submit(field.closest('form')!);
    expect(posts).toEqual([]);
  });

  it('review r2: words typed against one version are not sent for a newer one without a second press', async () => {
    show();
    const field = await screen.findByTestId('job-passage-question-input');
    fireEvent.change(field, { target: { value: 'http://127.0.0.1:4319/' } });
    // A newer version of the job arrives with the same question (crew re-resolved it) while the words sit in the field.
    const newer = jobProposal({ pid: `${CHAT}:t2`, turnId: 't2', revises: `${CHAT}:t1`, what: { ...asking().what, label: 'Changed job' },
      question: asking().question! });
    await frame({ at: T0 + 3, turnId: 't2', kind: 'proposal', proposal: newer });
    await waitFor(() => expect(screen.getByTestId('job-passage-question-input')).toBeTruthy());
    expect((screen.getByTestId('job-passage-question-input') as HTMLInputElement).value).toBe('http://127.0.0.1:4319/');
    fireEvent.click(screen.getByTestId('job-passage-question-answer'));
    expect(await screen.findByTestId('job-passage-question-changed')).toBeTruthy();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByTestId('job-passage-question-answer'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ body: { revises: `${CHAT}:t2`, edits: { inputs: { url: { kind: 'text', value: 'http://127.0.0.1:4319/' } } } } });
  });

  it('submits the field with Enter', async () => {
    const user = userEvent.setup();
    show();
    const field = await screen.findByTestId('job-passage-question-input');
    await user.type(field, 'http://127.0.0.1:4319/{Enter}');
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ path: `/chats/${CHAT}/proposals`, body: { edits: { inputs: { url: { kind: 'text', value: 'http://127.0.0.1:4319/' } } }, source: 'question' } });
  });

  it('keeps F39 project choices without a text field', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue({ projects: [{ id: 'p1', name: 'Demo project' }] } as never);
    vi.spyOn(api, 'listProjectMembers').mockResolvedValue({ members: [] });
    show(jobProposal({
      needs: [{ id: 'project', label: 'Project', kind: 'project', required: true, status: 'missing' }],
      question: { kind: 'missing', text: 'Project?', choices: [] },
    }));
    expect((await screen.findByTestId('job-passage-project')).textContent).toBe('Demo project');
    expect(screen.queryByTestId('job-passage-question-input')).toBeNull();
    expect(screen.queryByTestId('job-passage-question-answer')).toBeNull();
    expect(posts).toEqual([]);
  });

  it('keeps choices when a text question has choices', async () => {
    const proposal = asking();
    show(jobProposal({ question: { ...proposal.question!, choices: [{ label: 'Use another app…', edit: { inputs: { url: { kind: 'text', value: '' } } } }] } }));
    await screen.findByTestId('job-passage-question');
    expect(reply('choice:0').textContent).toBe('Use another app…');
    expect(screen.queryByTestId('job-passage-question-input')).toBeNull();
    expect(screen.queryByTestId('job-passage-question-answer')).toBeNull();
  });

  it('never offers the form for skipQe.reason without a choice', async () => {
    show(jobProposal({ question: { kind: 'lost_check', text: 'Skip QE?', choices: [], input: { kind: 'text', label: 'Why skip QE', edit: 'skipQe.reason' } } }));
    await screen.findByTestId('job-passage-question');
    expect(screen.queryByTestId('job-passage-question-input')).toBeNull();
    expect(screen.queryByTestId('job-passage-question-answer')).toBeNull();
    expect(posts).toEqual([]);
  });
});

describe('review round 6 fold', () => {
  const q = { kind: 'lost_check', text: 'Skip QE acceptance?', choices: [{ label: 'Skip it, with a reason…', edit: { skipQe: { reason: '' }, confirmLoss: true } }, { label: 'Keep QE', edit: { restoreQe: true } }],
    lost: ['qe-acceptance'], input: { kind: 'text', label: 'Why skip QE acceptance', edit: 'skipQe.reason' } };
  const deferred = (): { answers: Array<{ res: (r: Response) => void; rej: (e: unknown) => void }> } => {
    const answers: Array<{ res: (r: Response) => void; rej: (e: unknown) => void }> = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return new Promise<Response>((res, rej) => answers.push({ res, rej })); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    return { answers };
  };
  const answerTyped = async (words: string): Promise<void> => {
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('choice:0'));
    const box = screen.getByTestId('session-composer-input');
    fireEvent.change(box, { target: { value: words } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(posts.length).toBeGreaterThan(0));
  };
  beforeEach(() => { messages = [USER, SEAT, { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal: jobProposal({ question: q as never }) }]; });

  it('a refusal that lands while the box holds a newer draft keeps the words in the passage', async () => {
    const { answers } = deferred();
    page();
    await answerTyped('a prototype nobody uses');
    act(() => { useSessionDrafts.getState().setDraft(CHAT, 'something newer'); });
    await act(async () => { answers[0]!.res(ok({ error: 'replaced', code: 'proposal_stale' }, 409)); await Promise.resolve(); });
    expect((await screen.findByTestId('job-passage-unsent')).textContent).toContain('a prototype nobody uses');
    expect(useSessionDrafts.getState().drafts[CHAT]).toBe('something newer');
  });

  it('a lost answer retried and then refused still gives the words back', async () => {
    const { answers } = deferred();
    page();
    await answerTyped('a prototype nobody uses');
    await act(async () => { answers[0]!.rej(new TypeError('Failed to fetch')); await Promise.resolve(); });
    fireEvent.click(await screen.findByTestId('job-passage-retry'));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]!.body['requestId']).toBe(posts[0]!.body['requestId']);
    await act(async () => { answers[1]!.res(ok({ error: 'replaced', code: 'proposal_stale' }, 409)); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByTestId('session-continue-kept').textContent).toBe('Not sent: “a prototype nobody uses”'));
  });
});

describe('follow-up (the passage)', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const run = (status: string, units: ReturnType<typeof makeUnit>[]) => makeView({ id: RUN, status: status as never, unit_ix: 0, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, units);
  const u = (ord: number, status: 'pending' | 'distributed' | 'done' | 'rejected', phase: string) => makeUnit({ id: `${RUN}:u${ord}`, session_id: RUN, ord, status, phase_ref: phase });
  beforeEach(() => { messages = [USER, SEAT, P1, decided]; });

  it('a plan sent back in another tab reads as re-planning, not running', async () => {
    team = { teamed: true, units: [], rows: [
      { event_id: 2, emitted_at: T0 + 10, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g1', ord: 1, plan_rev: 1 } },
      { event_id: 3, emitted_at: T0 + 20, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g1', decision: 'human_amended' } }] };
    page([run('executing', [u(0, 'distributed', 'pa-scope'), u(1, 'pending', 'build')])]);
    await waitFor(() => expect(screen.getByTestId('job-passage').dataset['phase']).toBe('replanning'));
    expect(screen.queryByTestId('job-passage-fold')).toBeNull();
  });

  it('the held plan outlines each step’s detail, who it asks, and what this version added', async () => {
    team = { teamed: true, units: [], planRev: 2, rows: [
      { event_id: 1, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build', instructions: 'Port reporting-api to .NET 8' }] } },
      { event_id: 2, event_type: 'wicked.team.plan.proposed', payload: { steps: [{ id: 'build', catalog: 'build', instructions: 'Port reporting-api to .NET 8' }, { id: 'review', catalog: 'review', gate: { human_confirm: { unconditional: true } } }] } },
      { event_id: 4, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g2', ord: 1, plan_rev: 2 } }] };
    useGateStore.setState({ gates: { [RUN]: { runId: RUN, ord: 1, prompt: 'Approve the plan', lifecycle: 'open', receivedAt: 7, gateKind: 'plan_approval' } }, approaching: {} });
    page([run('awaiting_human', [u(0, 'done', 'pa-scope'), u(1, 'pending', 'build')])]);
    await waitFor(() => expect(screen.getAllByTestId('job-passage-plan-step')).toHaveLength(2));
    const [first, second] = screen.getAllByTestId('job-passage-plan-step');
    expect(first!.textContent).toContain('Port reporting-api to .NET 8');
    expect(second!.textContent).toContain('asks you');
    expect(second!.dataset['added']).toBe('true');
    expect(screen.getByTestId('job-passage-plan-changed').textContent).toMatch(/^Plan v2: added /);
  });

  it('ticks sit in the thread from their records', async () => {
    team = { teamed: true, units: [], rows: [
      { event_id: 2, emitted_at: T0 + 10, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g1', ord: 1, plan_rev: 1 } },
      { event_id: 3, emitted_at: T0 + 20, event_type: 'wicked.team.gate.decided', payload: { kind: 'plan_approval', gate_id: 'g1', decision: 'human_approved' } }] };
    page([run('executing', [u(0, 'done', 'pa-scope'), u(1, 'distributed', 'build')])]);
    await waitFor(() => expect(screen.getAllByTestId('job-tick').map((t) => t.textContent?.split(' · ')[0])).toEqual(['You started the job', 'Codex’s plan, v1, is ready', 'You approved plan v1']));
  });

  it('a failed job offers Fix it as a bug and Try again, each a person-made proposal in this chat', async () => {
    team = { teamed: true, units: [], rows: [] };
    page([run('failed', [u(0, 'done', 'pa-scope'), u(1, 'rejected', 'build')])]);
    fireEvent.click(await screen.findByTestId('job-passage-fix-bug'));
    await waitFor(() => expect(posts[0]).toMatchObject({ path: `/chats/${CHAT}/proposals`, body: { card: 'bug', option: null, source: 'pick' } }));
    expect(String(posts[0]!.body['words'])).toMatch(/^Get reporting off \.NET Framework failed: /);
    fireEvent.click(screen.getByTestId('job-passage-try-again'));
    await waitFor(() => expect(posts[1]).toMatchObject({ path: `/chats/${CHAT}/proposals`, body: { card: 'migrate', option: 'upgrade', source: 'pick' } }));
  });

  it('a stopped job offers Try again only', async () => {
    team = { teamed: true, units: [], rows: [] };
    page([run('cancelled', [u(0, 'done', 'pa-scope'), u(1, 'pending', 'build')])]);
    expect(await screen.findByTestId('job-passage-try-again')).toBeTruthy();
    expect(screen.queryByTestId('job-passage-fix-bug')).toBeNull();
  });
});

describe('follow-up: ticks read as the job’s history', () => {
  it('the passage sits after its ticks', async () => {
    const RUN = 'run-1';
    messages = [USER, SEAT, P1, { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } }];
    team = { teamed: true, units: [], rows: [{ event_id: 2, emitted_at: T0 + 10, event_type: 'wicked.team.gate.opened', payload: { kind: 'plan_approval', gate_id: 'g1', ord: 1, plan_rev: 1 } }] };
    page([makeView({ id: RUN, status: 'executing' as never, unit_ix: 0, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'distributed' })])]);
    await waitFor(() => expect(screen.getAllByTestId('job-tick')).toHaveLength(2));
    const passage = screen.getByTestId('job-passage');
    for (const t of screen.getAllByTestId('job-tick')) expect(t.compareDocumentPosition(passage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('follow-up review folds (the passage)', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const failedRun = () => makeView({ id: RUN, status: 'failed' as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }), makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'rejected', phase_ref: 'build' })]);

  it('a job with no repository is not handed to Bug', async () => {
    messages = [USER, SEAT, { at: T0 + 2, turnId: 't1', kind: 'proposal', proposal: jobProposal({ repos: [], repoRefs: [] }) }, decided];
    team = { teamed: true, units: [], rows: [] };
    page([failedRun()]);
    expect(await screen.findByTestId('job-passage-try-again')).toBeTruthy();
    expect(screen.queryByTestId('job-passage-fix-bug')).toBeNull();
  });

  it.each([
    { next: { lead: 'codex', keys: ['claude', 'codex', 'copilot'], label: 'Three' }, edits: { removeSeats: ['copilot'] } },
    { next: { lead: 'claude', keys: ['claude'], label: 'Claude' }, edits: { lead: 'codex', addSeats: ['codex'] } },
  ])('F4: Try again restores the failed job helper choice ($next.label)', async ({ next, edits }) => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    reviseAnswer = () => ok({ view: { proposal: jobProposal({ pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1`, seats: next }), state: 'open' } }, 201);
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId('job-passage-try-again'));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toEqual({ path: `/chats/${CHAT}/proposals`, body: {
      revises: `${CHAT}:retry1`, edits, source: 'question', requestId: `again:${RUN}:${CHAT}:retry1:seats`,
    } });
  });

  it.each(['again', 'bug'] as const)('F4: %s sends no seat revision when none is needed', async (what) => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    // Reordered keys still describe the same set; Bug keeps crew's new choice.
    const seats = what === 'again' ? { lead: 'codex', keys: ['claude', 'codex'], label: 'Both' }
      : { lead: 'claude', keys: ['claude', 'codex', 'copilot'], label: 'Three' };
    reviseAnswer = () => ok({ view: { proposal: jobProposal({ pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1`, seats }), state: 'open' } }, 201);
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId(what === 'again' ? 'job-passage-try-again' : 'job-passage-fix-bug'));
    await waitFor(() => expect(useHandOff.getState().intent?.lineage).toBe(`${CHAT}:retry1`));
    expect(posts).toHaveLength(1);
  });

  it('F4: a failed helper revision is said under the passage', async () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    reviseAnswer = () => posts.length === 1
      ? ok({ view: { proposal: jobProposal({ pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1`, seats: { lead: 'codex', keys: ['claude', 'codex', 'copilot'], label: 'Three' } }), state: 'open' } }, 201)
      : ok({ error: 'seat edit refused' }, 400);
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId('job-passage-try-again'));
    expect(await screen.findByText('Your helper choice was not kept (seat edit refused): change it in the job.')).toBeInTheDocument();
    expect(posts).toHaveLength(2);
  });

  it('the job the person asked for takes the focus and is announced when it arrives', async () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    reviseAnswer = () => ok({ view: { proposal: { pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1` }, state: 'open' } }, 201);
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId('job-passage-try-again'));
    await waitFor(() => expect(posts).toHaveLength(1));
    const next = jobProposal({ pid: `${CHAT}:retry1`, turnId: 't9', lineage: `${CHAT}:retry1`, revises: null });
    await frame({ at: T0 + 50, turnId: 't9', kind: 'proposal', proposal: next });
    await waitFor(() => expect(screen.getAllByTestId('job-passage')).toHaveLength(2));
    const fresh = screen.getAllByTestId('job-passage').find((p) => p.dataset['lineage'] === `${CHAT}:retry1`)!;
    await waitFor(() => expect(fresh.contains(document.activeElement)).toBe(true));
    expect(within(fresh).getByTestId('job-passage-live').textContent).toMatch(/^wicked proposes the next job/);
  });
});


describe('follow-up round 2 folds: the hand-off is bound to the job crew made', () => {
  const RUN = 'run-1';
  const decided = { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } };
  const failedRun = () => makeView({ id: RUN, status: 'failed' as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
    makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }), makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'rejected', phase_ref: 'build' })]);
  const other = jobProposal({ pid: `${CHAT}:other`, turnId: 't8', lineage: `${CHAT}:other`, revises: null });
  const mine = jobProposal({ pid: `${CHAT}:retry1`, turnId: 't9', lineage: `${CHAT}:retry1`, revises: null });

  it('an unrelated passage arriving first never takes the focus or the announcement', async () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    reviseAnswer = () => ok({ view: { proposal: { pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1` }, state: 'open' } }, 201);
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId('job-passage-try-again'));
    await waitFor(() => expect(posts).toHaveLength(1));
    await frame({ at: T0 + 50, turnId: 't8', kind: 'proposal', proposal: other });
    const wrong = await waitFor(() => screen.getAllByTestId('job-passage').find((p) => p.dataset['lineage'] === `${CHAT}:other`)!);
    expect(wrong.contains(document.activeElement)).toBe(false);
    expect(within(wrong).getByTestId('job-passage-live').textContent).toBe('');
  });

  it('the job’s record landing before crew’s answer still gets the focus when the answer arrives', async () => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    let answer: (r: Response) => void = () => undefined;
    reviseAnswer = () => { throw new Error('unused'); };
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return new Promise<Response>((res) => { answer = res; }); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) { reads += 1; return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages })); }
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page([failedRun()]);
    fireEvent.click(await screen.findByTestId('job-passage-try-again'));
    await waitFor(() => expect(posts).toHaveLength(1));
    await frame({ at: T0 + 50, turnId: 't9', kind: 'proposal', proposal: mine });
    const fresh = await waitFor(() => screen.getAllByTestId('job-passage').find((p) => p.dataset['lineage'] === `${CHAT}:retry1`)!);
    expect(fresh.contains(document.activeElement)).toBe(false);
    await act(async () => { answer(ok({ view: { proposal: { pid: `${CHAT}:retry1`, lineage: `${CHAT}:retry1` }, state: 'open' } }, 201)); await Promise.resolve(); });
    await waitFor(() => expect(fresh.contains(document.activeElement)).toBe(true));
  });

  it.each(['job-passage-try-again', 'job-passage-fix-bug'])('studio#1577: %s says a new job is being prepared until crew answers, then says crew’s refusal', async (button) => {
    messages = [USER, SEAT, P1, decided];
    team = { teamed: true, units: [], rows: [] };
    const preparing = 'Preparing a new job… It appears in this chat, and runs only when you press Start.';
    page([failedRun()]);
    const press = await screen.findByTestId(button);
    expect(screen.queryByText(preparing)).toBeNull();
    let answer: (r: Response) => void = () => undefined;
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (init?.method === 'POST' ? new Promise<Response>((res) => { answer = res; }) : before(url, init))));
    fireEvent.click(press);
    expect(await screen.findByText(preparing)).toHaveAttribute('role', 'status');
    await act(async () => { answer(ok({ error: 'this chat has ended', code: 'chat_gone' }, 409)); await Promise.resolve(); });
    expect((await screen.findByTestId('job-passage-error')).textContent).toMatch(/chat has ended/i);
    await waitFor(() => expect(screen.queryByText(preparing)).toBeNull());
  });
});

describe('round 3 (coordinator): one step, one name', () => {
  it('the failure sentence names the stopped step as the progress line does, whatever the unit id', async () => {
    const RUN = 'run-1';
    messages = [USER, SEAT, P1, { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'go', result: { runId: RUN, artifactRef: null, adopted: false, stub: false } }];
    team = { teamed: true, units: [], rows: [] };
    // Unit ids carry no phase key (`<run>:u<n>`) and the stopped unit's stage is `recon`: the progress line reads its
    // phase (`test` → "Test"), and so must the failure sentence (never "the research step").
    page([makeView({ id: RUN, status: 'failed' as never, unit_ix: 1, chat_id: CHAT, from_proposal: `${CHAT}:t1`, created_at: (T0 + 5) / 1000 } as never, [
      makeUnit({ id: `${RUN}:u0`, session_id: RUN, ord: 0, status: 'done', phase_ref: 'pa-scope' }),
      makeUnit({ id: `${RUN}:u1`, session_id: RUN, ord: 1, status: 'rejected', phase_ref: 'test', stage: 'recon' }),
    ])]);
    const failed = await screen.findByTestId('job-passage-failed');
    expect(screen.getByTestId('job-passage-fold').textContent).toContain('last: Test');
    expect(failed.textContent).toContain('A check stopped the test step.');
    expect(failed.textContent).not.toContain('research');
  });
});

describe('Power mode for new jobs on (operator ruling 2026-11-06)', () => {
  /** A daemon with power mode, the setting as given (it may change between reads), and the decision POSTs recorded. */
  function powerDaemon(o: { chatJobPower?: () => boolean; settings?: () => boolean | 'fail'; health?: () => Promise<Response> } = {}) {
    let settingsReads = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Promise.resolve(ok({ view: {} }));
      }
      if (path === '/settings') {
        settingsReads += 1;
        const on = (o.settings ?? (() => true))();
        return Promise.resolve(on === 'fail' ? new Response('{}', { status: 500 }) : ok({ settings: { powerModeDefault: on } }));
      }
      if (path === '/health') return o.health?.() ?? Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: (o.chatJobPower ?? (() => true))() } }));
      if (path.startsWith('/chats/') && !path.includes('/considered')) {
        reads += 1;
        return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      }
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      if (path.endsWith('/events')) return Promise.resolve(ok({ events: [] }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    return { reads: () => settingsReads };
  }
  const decisions = () => posts.filter((p) => p.path === `/chats/${CHAT}/proposals/${encodeURIComponent(`${CHAT}:t1`)}`);
  let resetPower: () => void = () => undefined;
  beforeEach(async () => {
    const m = await import('../src/store/reviewPlan.js');
    resetPower = m.resetPowerDefault;
    resetPower();
    m.useReviewPlan.getState().set(false);
    useCapabilities.setState({ powerMode: true, chatJobPower: true });
  });
  afterEach(() => {
    useCapabilities.setState({ powerMode: false, chatJobPower: false });
    resetPower();
    try { window.localStorage.removeItem('studio.chatReviewPlan'); } catch { /* none */ }
  });

  it('Review plan off: Start sends a power run, checked against fresh reads', async () => {
    const d = powerDaemon();
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    expect(screen.getByTestId('job-passage-review-plan').textContent).toContain('Power run: no plan review.');
    expect(screen.getByRole('switch', { name: /Review plan/ }).getAttribute('aria-checked')).toBe('false');
    const before = d.reads();
    fireEvent.click(reply('start'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go', power: true });
    expect(d.reads()).toBeGreaterThan(before);
  });

  it('Review plan on: Start sends power false (it stops at its plan)', async () => {
    powerDaemon();
    page();
    fireEvent.click(await screen.findByTestId('job-passage-review-plan-toggle'));
    await waitFor(() => expect(screen.getByTestId('job-passage-review-plan').textContent).toContain('You’ll review the plan first.'));
    expect(screen.getByRole('switch', { name: /Review plan/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(reply('start'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go', power: false });
  });

  it('the setting turned off since it was drawn: nothing is sent, and it says why', async () => {
    let on = true;
    powerDaemon({ settings: () => on });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    on = false;
    fireEvent.click(reply('start'));
    expect(await screen.findByText(/power runs are off for this job now/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
  });

  it('Power mode for new jobs off: no toggle and today’s body', async () => {
    powerDaemon({ settings: () => false });
    page();
    await screen.findByTestId('job-passage');
    await waitFor(() => expect(reply('start').disabled).toBe(false));
    expect(screen.queryByTestId('job-passage-review-plan')).toBeNull();
    fireEvent.click(reply('start'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go' });
  });

  it('an older daemon (no chatJobPower): no toggle, the plan-review note, and today’s body', async () => {
    useCapabilities.setState({ chatJobPower: false });
    powerDaemon({ chatJobPower: () => false });
    page();
    expect((await screen.findByTestId('job-passage-review-plan-note')).textContent).toMatch(/^You’ll review the plan first/);
    expect(screen.queryByTestId('job-passage-review-plan-toggle')).toBeNull();
    fireEvent.click(reply('start'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go' });
  });

  it('a job crew says can’t choose (no powerChoice): the note, and no power sent', async () => {
    const cannot: Record<string, unknown> = { ...jobProposal() };
    delete cannot['powerChoice'];
    messages = [USER, SEAT, { ...P1, proposal: cannot }];
    powerDaemon();
    page();
    expect((await screen.findByTestId('job-passage-review-plan-note')).textContent).toContain('this job can’t run as a power run');
    fireEvent.click(reply('start'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go' });
  });

  it('the job changed while its Start was being checked: nothing is sent', async () => {
    let release: () => void = () => undefined;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>((r) => { release = () => r(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } })); }) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    held = true;
    fireEvent.click(reply('start'));
    // Crew re-resolved the same proposal meanwhile (its content changed under the same pid).
    await frame({ ...P1, at: T0 + 5, proposal: jobProposal({ what: { entry: 'migrate', title: 'Get reporting off .NET Framework', label: 'Migrate · Move', outcome: null } }) });
    await act(async () => { release(); });
    expect(await screen.findByText(/this job changed while it was being checked/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
  });

  it('a re-resolution onto another repository (same name, same sentence) while the Start was checked: nothing is sent', async () => {
    let release: () => void = () => undefined;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>((r) => { release = () => r(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } })); }) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    held = true;
    fireEvent.click(reply('start'));
    await frame({ ...P1, at: T0 + 5, proposal: jobProposal({ repoRefs: ['reporting-fork'] }) });
    await act(async () => { release(); });
    expect(await screen.findByText(/this job changed while it was being checked/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
  });

  it('two presses while the checks run send one Start', async () => {
    let release: () => void = () => undefined;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>((r) => { release = () => r(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } })); }) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    held = true;
    fireEvent.click(reply('start'));
    fireEvent.click(reply('start'));
    await act(async () => { release(); });
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go', power: true });
  });

  it('a change in flight when the checks answer holds Start: nothing is sent', async () => {
    let release: () => void = () => undefined;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>((r) => { release = () => r(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } })); }) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    held = true;
    fireEvent.click(reply('start'));
    await frame({ at: T0 + 5, turnId: 't9', kind: 'user', seats: ['claude'], text: 'make it a move' }, { at: T0 + 6, turnId: 't9', kind: 'proposal_revising', pid: `${CHAT}:t1` });
    await act(async () => { release(); });
    expect(await screen.findByText(/still being applied/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
  });

  it('the setting not yet read when Start is pressed, and on: nothing is sent; the choice appears', async () => {
    let pressed = false;
    const d = powerDaemon({ settings: () => (pressed ? true : 'fail') });
    page();
    await screen.findByTestId('job-passage');
    await waitFor(() => expect(d.reads()).toBeGreaterThan(0));
    expect(screen.queryByTestId('job-passage-review-plan-toggle')).toBeNull();
    pressed = true;
    fireEvent.click(reply('start'));
    expect(await screen.findByText(/Power mode for new jobs is on now/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
    expect(await screen.findByTestId('job-passage-review-plan-toggle')).toBeTruthy();
  });

  it('crew stopped taking the choice since it was drawn: nothing is sent, and the toggle goes', async () => {
    let field = true;
    powerDaemon({ chatJobPower: () => field });
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    field = false;
    fireEvent.click(reply('start'));
    expect(await screen.findByText(/power runs are off for this job now/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
    await waitFor(() => expect(screen.queryByTestId('job-passage-review-plan-toggle')).toBeNull());
  });

  it('a setting read that never answers releases Start and sends nothing', async () => {
    const { START_LIMITS } = await import('../src/store/reviewPlan.js');
    const was = START_LIMITS.checkWaitMs;
    START_LIMITS.checkWaitMs = 50;
    let pressed = false;
    const d = powerDaemon();
    const base = (globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (pressed && new URL(url, 'http://x').pathname.endsWith('/settings') ? new Promise<Response>(() => undefined) : base(url, init))));
    try {
      page();
      await screen.findByTestId('job-passage-review-plan-toggle');
      expect(d.reads()).toBeGreaterThan(0);
      pressed = true;
      fireEvent.click(reply('start'));
      expect(await screen.findByText(/no answer from the daemon/)).toBeTruthy();
      await waitFor(() => expect(reply('start').disabled).toBe(false));
      expect(decisions()).toHaveLength(0);
    } finally {
      START_LIMITS.checkWaitMs = was;
    }
  });

  it('Review plan flipped while the Start was being checked: nothing is sent', async () => {
    let release: () => void = () => undefined;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>((r) => { release = () => r(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } })); }) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    page();
    const toggle = await screen.findByTestId('job-passage-review-plan-toggle');
    held = true;
    fireEvent.click(reply('start'));
    fireEvent.click(toggle);
    await act(async () => { release(); });
    expect(await screen.findByText(/Review plan changed while the job was being checked/)).toBeTruthy();
    expect(decisions()).toHaveLength(0);
  });

  it('Not now carries no power, and reads nothing', async () => {
    const d = powerDaemon();
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    const before = d.reads();
    fireEvent.click(reply('not_now'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'not_now' });
    expect(d.reads()).toBe(before);
  });

  it('checks that never answer release Start and send nothing', async () => {
    const { START_LIMITS } = await import('../src/store/reviewPlan.js');
    const was = START_LIMITS.checkWaitMs;
    START_LIMITS.checkWaitMs = 50;
    let held = false;
    powerDaemon({ health: () => (held ? new Promise<Response>(() => undefined) : Promise.resolve(ok({ status: 'ok', capabilities: { powerMode: true, chatJobPower: true } }))) });
    try {
      page();
      await screen.findByTestId('job-passage-review-plan-toggle');
      held = true;
      fireEvent.click(reply('start'));
      expect(await screen.findByText(/no answer from the daemon/)).toBeTruthy();
      await waitFor(() => expect(reply('start').disabled).toBe(false));
      expect(decisions()).toHaveLength(0);
    } finally {
      START_LIMITS.checkWaitMs = was;
    }
  });

  it('an interrupted Start’s Go again carries the choice too', async () => {
    setAuthToken('test-team');
    messages = [USER, SEAT, P1, { at: T0 + 3, turnId: 't1', kind: 'proposal_accepting', pid: `${CHAT}:t1`, actor: 'me', edits: null, resolution: jobProposal(), identity: { runId: 'run-x', artifactRef: null } }];
    powerDaemon();
    page();
    await screen.findByTestId('job-passage-review-plan-toggle');
    expect(screen.getByTestId('job-passage-visibility')).toHaveTextContent(JOB_VISIBILITY_LINE);
    fireEvent.click(reply('go_again'));
    await waitFor(() => expect(decisions()).toHaveLength(1));
    expect(decisions()[0]!.body).toEqual({ decision: 'go', power: true });
  });
});

describe('F43: a refusal of Go again is said in crew’s words, never as "Interrupted · Go again"', () => {
  const ACCEPTING = { at: T0 + 3, turnId: 't1', kind: 'proposal_accepting', pid: `${CHAT}:t1`, actor: 'me', edits: null, resolution: jobProposal(), identity: { runId: 'run-x', artifactRef: null } };
  const refuseGo = (): void => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        const body = JSON.parse(String(init.body)) as { decision?: string };
        if (body.decision === 'not_now') {
          messages = [...messages, { at: T0 + 9, turnId: 't1', kind: 'proposal_decided', pid: `${CHAT}:t1`, decision: 'not_now', result: null }];
          return Promise.resolve(ok({ view: { proposal: jobProposal(), state: 'decided', decision: 'not_now' } }));
        }
        return Promise.resolve(ok({ code: 'helper_unavailable', error: "opencode can't work now; change who works on it" }, 409));
      }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      if (path.endsWith('/events')) return Promise.resolve(ok({ events: [] }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
  };

  it('helper_unavailable replaces the Interrupted line with crew’s sentence, and Not now is offered', async () => {
    setCachedRoster([{ key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true } as never, { key: 'opencode', display_name: 'OpenCode', binary: 'opencode', enabled_for_council: true } as never]);
    messages = [USER, SEAT, P1, ACCEPTING];
    refuseGo();
    page();
    await screen.findByText(/Interrupted before it was recorded as started/);
    fireEvent.click(reply('go_again'));
    const refused = await screen.findByTestId('job-passage-refused');
    // crew's sentence, the helper by its display name, and no "change who works on it" an interrupted job can't do.
    expect(refused.textContent).toContain('Not started: OpenCode can’t work now.');
    expect(refused.textContent).not.toContain('change who works on it');
    expect(refused.textContent).toContain('Not now ends it');
    expect(refused).toHaveAttribute('data-code', 'helper_unavailable');
    expect(screen.queryByText(/Interrupted before it was recorded as started/)).toBeNull();
    expect(screen.getByTestId('job-passage').textContent).not.toContain('Go again resumes the same job');
    // Said once: not again under the passage.
    expect(screen.getAllByText(/can’t work now|can't work now/)).toHaveLength(1);
    // The way out crew takes for an interrupted job.
    fireEvent.click(reply('not_now'));
    await waitFor(() => expect(posts.filter((p) => p.body['decision'] === 'not_now')).toHaveLength(1));
    expect(posts.at(-1)!.path).toBe(`/chats/${CHAT}/proposals/${encodeURIComponent(`${CHAT}:t1`)}`);
    // Crew takes it: the job reads not started, and the refusal goes with the interrupted state.
    await screen.findByTestId('job-passage-not-started');
    expect(screen.queryByTestId('job-passage-refused')).toBeNull();
  });

  it('a gateway failure on Go again (5xx) never claims "Not started": the Interrupted line stays, crew\'s words under it', async () => {
    messages = [USER, SEAT, P1, ACCEPTING];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') { posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> }); return Promise.resolve(ok({ error: 'upstream timed out' }, 504)); }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      if (path.endsWith('/events')) return Promise.resolve(ok({ events: [] }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page();
    await screen.findByText(/Interrupted before it was recorded as started/);
    fireEvent.click(reply('go_again'));
    await screen.findByTestId('job-passage-error');
    expect(screen.queryByTestId('job-passage-refused')).toBeNull();
    expect(screen.getByText(/Interrupted before it was recorded as started/)).toBeTruthy();
  });
});

describe('F43: helperRefusalWords', () => {
  it('names the helpers by display name; another sentence is crew\'s, whole', async () => {
    const { helperRefusalWords } = await import('../src/components/session/JobPassage.js');
    const names: Record<string, string> = { opencode: 'OpenCode', pi: 'Pi CLI', copilot: 'GitHub Copilot CLI' };
    const nameOf = (k: string): string => names[k] ?? k;
    expect(helperRefusalWords("opencode can't work now; change who works on it", nameOf)).toBe('OpenCode can’t work now.');
    expect(helperRefusalWords("opencode and pi can't work now; change who works on it", nameOf)).toBe('OpenCode and Pi CLI can’t work now.');
    expect(helperRefusalWords('something else happened', nameOf)).toBe('something else happened.');
  });
});

// studio#1239 (crew#1679, crew#1453): a chat job's Start passes a launch's typed refusal through — e.g. 409
// `no_independent_reviewer`, every helper wrote the change — with `excluded`, `retryWith: { reducedAssurance: true }` and
// the reopened `view` (crew `api/chat-proposals.ts` LaunchRefusal pass-through; the refusal body is crew
// `api/routes.ts`' review-change check). The card offers Start with reduced assurance, which sends Go with the opt-in.
describe('studio#1239: a Start refused for want of an independent reviewer offers reduced assurance', () => {
  const REFUSAL = {
    code: 'no_independent_reviewer',
    error: 'Every available seat (claude) wrote part of this change, so none can review it independently. Sign in another seat, or start it again in reduced assurance (the authors review their own change, labelled on the run and every gate).',
    excluded: ['claude'],
    retryWith: { reducedAssurance: true },
  };
  const answerGo = (refuse: (body: Record<string, unknown>) => boolean): void => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push({ path, body });
        if (refuse(body)) return Promise.resolve(ok({ ...REFUSAL, view: { proposal: jobProposal(), state: 'open' } }, 409));
        return Promise.resolve(ok({ view: {} }));
      }
      if (path.startsWith('/chats/') && !path.includes('/considered')) { reads += 1; return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages })); }
      if (path.endsWith('/team')) return Promise.resolve(ok(team));
      if (path.endsWith('/events')) return Promise.resolve(ok({ events: [] }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
  };
  const goPath = `/chats/${CHAT}/proposals/${CHAT}%3At1`;

  it('says crew’s refusal and offers Start with reduced assurance, which sends Go with reducedAssurance: true', async () => {
    answerGo((b) => b['reducedAssurance'] !== true);
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('start'));
    expect((await screen.findByTestId('job-passage-error')).textContent).toContain('none can review it independently');
    const offer = await screen.findByTestId('job-passage-reduced');
    expect(offer.textContent).toMatch(/review it themselves, labelled “Reduced assurance”/);
    fireEvent.click(within(offer).getByRole('button', { name: 'Start with reduced assurance' }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.map((p) => [p.path, p.body])).toEqual([
      [goPath, { decision: 'go' }],
      [goPath, { decision: 'go', reducedAssurance: true }],
    ]);
    await waitFor(() => expect(screen.queryByTestId('job-passage-reduced')).toBeNull());
  });

  it('a same-pid re-resolution after the refusal offers no reduced-assurance Start for the changed job', async () => {
    answerGo((b) => b['reducedAssurance'] !== true);
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('start'));
    await screen.findByTestId('job-passage-reduced');
    // crew re-resolves the proposal under the same pid (its suggestions changed): the refusal spoke for the old one.
    await frame({ at: T0 + 3, turnId: 't1', kind: 'proposal', proposal: jobProposal({ suggestions: [] }) });
    await waitFor(() => expect(screen.queryByTestId('job-passage-reduced')).toBeNull());
    expect(posts.filter((p) => p.body['reducedAssurance'] === true)).toEqual([]);
  });

  it('a refusal that names no reduced-assurance way on offers none', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Promise.resolve(ok({ code: 'power_unavailable', error: 'this daemon cannot run it as a power run', view: { proposal: jobProposal(), state: 'open' } }, 409));
      }
      if (path.startsWith('/chats/') && !path.includes('/considered')) return Promise.resolve(ok({ chatId: CHAT, seats: ['claude'], scope: { kind: 'none' }, messages }));
      return Promise.resolve(new Response('{}', { status: 404 }));
    }));
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('start'));
    await screen.findByTestId('job-passage-error');
    expect(screen.queryByTestId('job-passage-reduced')).toBeNull();
  });
});

describe('studio#1474: a Start crew refused after its accepting record', () => {
  it('offers Start again under crew’s words, never "Starting the job…" on a run that never launched', async () => {
    const RUN = '419fbf5e-0000-4000-8000-000000000001';
    const words = 'its steps run as host tools, with no agent session to lead; press Start with Review plan on';
    // crew's records for a launch refusal (wicked-crew packages/crew/src/api/chat-proposals.ts: the accepting write,
    // then `reopenLaunch`, which writes the proposal again under its pid) and its 409 (`acceptingAt`, `view`).
    const accepting = { at: T0 + 3, turnId: 't1', kind: 'proposal_accepting', pid: `${CHAT}:t1`, actor: 'operator', edits: null, resolution: jobProposal(), identity: { runId: RUN, artifactRef: null } };
    const reopen = { at: T0 + 4, turnId: 't1', kind: 'proposal', proposal: jobProposal() };
    const base = (globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST' && path === `/chats/${CHAT}/proposals/${CHAT}%3At1`) {
        posts.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        messages = [...messages, accepting, reopen];
        return Promise.resolve(ok({ code: 'power_unavailable', error: words, acceptingAt: T0 + 3, view: { proposal: jobProposal(), state: 'open' } }, 409));
      }
      if (path === `/runs/${RUN}`) return Promise.resolve(new Response('{}', { status: 404 }));
      return base(url, init);
    }));
    page();
    await screen.findByTestId('job-passage');
    fireEvent.click(reply('start'));
    expect((await screen.findByTestId('job-passage-error')).textContent).toContain('press Start with Review plan on');
    await waitFor(() => expect(reply('start').disabled).toBe(false));
    expect(reply('start').textContent).toBe('Start v1 →');
    expect(screen.queryByTestId('job-passage-run-unread')).toBeNull();
    expect(screen.queryByText('Starting the job…')).toBeNull();
    expect(posts.filter((p) => p.path === `/chats/${CHAT}/proposals/${CHAT}%3At1`)).toHaveLength(1);
  });
});

it('keeps a second plan reviewable without a dead Start while the first job is active', async () => {
  const original = jobProposal();
  delete original.powerChoice;
  const [lineage] = foldJobLineages([{ ...P1, proposal: { ...original, kind: 'job', launch: 'run' } }]);
  const inspect = vi.fn();
  const say = vi.fn();
  const job = (busy: boolean) => <JobPassage inline chatId={CHAT} lineage={lineage!} runs={[]} sessionId={CHAT}
    pendingJob={busy ? { reason: 'The previous job needs a decision.', inspect } : undefined}
    say={say} onChanged={() => {}} />;
  const ui = render(job(true));
  await screen.findByTestId('job-passage-replies');
  expect(reply('start')).toBeDisabled();
  expect(screen.getByText(/previous job needs a decision/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'View current job' }));
  expect(inspect).toHaveBeenCalledOnce();
  expect(say).not.toHaveBeenCalled();
  ui.rerender(job(false));
  expect(reply('start')).toBeEnabled();
  expect(screen.queryByText(/previous job needs a decision/)).toBeNull();
  expect(inspect).toHaveBeenCalledOnce();
});

it('loads a recorded document job without claiming to create it again or hiding a failed read', async () => {
  const proposal = { ...jobProposal(), kind: 'create', launch: 'document' };
  const [lineage] = foldJobLineages([{ ...P1, proposal }, {
    at: T0 + 3, turnId: 't1', kind: 'proposal_decided', pid: proposal.pid, decision: 'go',
    result: { runId: 'saved', artifactRef: 'work/notes', stub: false, adopted: false },
  }]);
  const say = vi.fn();
  render(<JobPassage inline chatId={CHAT} lineage={lineage!} runs={[]} sessionId={CHAT} say={say} onChanged={() => {}} />);
  expect(screen.getByTestId('job-passage-starting')).toHaveTextContent('Loading document status…');
  expect(screen.queryByText('Creating your draft…')).toBeNull();
  expect(await screen.findByTestId('job-passage-run-unread')).toBeVisible();
  expect(screen.queryByTestId('job-passage-starting')).toBeNull();
  expect(say).not.toHaveBeenCalled();
  expect(posts).toHaveLength(0);
});

it('distinguishes preparing a plan from drafting a document in Chat, without starting either on mount', async () => {
  for (const [changes, label] of [
    [{ kind: 'job', launch: 'run' }, 'Review plan'],
    [{ kind: 'create', launch: 'document' }, 'Create draft'],
    [{ kind: 'job', launch: 'run', powerChoice: true }, 'Start v1'],
    [{ kind: 'job', launch: 'compose' }, 'Start v1'],
  ] as const) {
    const original = jobProposal();
    delete original.powerChoice;
    const [lineage] = foldJobLineages([{ ...P1, proposal: { ...original, ...changes } }]);
    const say = vi.fn();
    const mounted = render(<JobPassage inline chatId={CHAT} lineage={lineage!} runs={[]} sessionId={CHAT} say={say} onChanged={() => {}} />);
    await screen.findByTestId('job-passage-replies');
    expect(reply('start')).toHaveTextContent(label);
    expect(say).not.toHaveBeenCalled();
    expect(screen.queryByTestId('job-passage-plan')).toBeNull();
    mounted.unmount();
  }
});

it('shows one catalog notice on an updated inline plan and waits for a new decision', async () => {
  const original = jobProposal();
  delete original.powerChoice;
  const next = {
    ...original, pid: CHAT + ':t1:v2', revises: original.pid,
    sentence: { ...original.sentence!, notes: ['The catalog changed since this was proposed: check it again before starting.'] },
  };
  const post = vi.fn();
  const base = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url.endsWith('/proposals/' + CHAT + '%3At1')) {
      post();
      return Promise.resolve(ok({
        code: 'catalog_changed', error: 'the catalog changed since this was proposed; check the job again and press Start',
        view: { proposal: next, state: 'open' },
      }, 409));
    }
    return base(url, init);
  }));
  const onChanged = vi.fn();
  const setup = (updated: boolean) => {
    const [lineage] = foldJobLineages([{ ...P1, proposal: original }, ...(updated ? [{ ...P1, at: T0 + 4, proposal: next }] : [])]);
    return <JobPassage inline chatId={CHAT} lineage={lineage!} runs={[]} sessionId={CHAT} say={vi.fn()} onChanged={onChanged} />;
  };
  const mounted = render(setup(false));
  await screen.findByTestId('job-passage-replies');
  fireEvent.click(reply('start'));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(screen.getByTestId('job-passage-error')).toHaveTextContent('Reload this conversation');
  mounted.rerender(setup(true));
  await waitFor(() => expect(reply('start')).toHaveTextContent('Review plan (proposal v2)'));
  expect(screen.queryByTestId('job-passage-error')).toBeNull();
  expect(screen.getAllByText(/workflow catalog changed/)).toHaveLength(1);
  expect(post).toHaveBeenCalledTimes(1);
});

it('lets the person inspect an unapplied revision, never silently truncate it and confirm the exact edit', async () => {
  const original = jobProposal();
  const proposal = { ...original, sentence: { ...original.sentence!, notes: ["Not changed: “change this” isn't in what you said"] } };
  const [lineage] = foldJobLineages([{ ...P1, proposal }]);
  const change = vi.spyOn(api, 'reviseChatProposal').mockImplementation(() => new Promise(() => {}));
  const say = vi.fn();
  render(<JobPassage inline chatId={CHAT} revisionText={'x'.repeat(201)} lineage={lineage!} runs={[]} sessionId={CHAT} say={say} onChanged={() => {}} />);
  const edit = await screen.findByRole('textbox', { name: 'Wording to include in the brief' });
  const apply = screen.getByRole('button', { name: 'Apply my wording' });
  expect(edit).toHaveValue('x'.repeat(201));
  expect(apply).toBeDisabled();
  expect(reply('start')).toBeDisabled();
  fireEvent.change(edit, { target: { value: 'Close with “Share one new word.”' } });
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(apply);
  expect(change).toHaveBeenCalledWith(CHAT, expect.objectContaining({
    revises: original.pid, edits: { detail: { add: ['Close with “Share one new word.”'] } }, source: 'question',
  }));
  expect(say).not.toHaveBeenCalled();
  change.mockRestore();
});

describe('Chat recording plan at a live demo gate', () => {
  const id = 'demo-job';
  const gate = { runId: id, ord: 4, lifecycle: 'open', gateSeq: 1, gateKind: 'def', prompt: 'Approve the plan', receivedAt: 7, actions: [
    { action: 'approve', intent: 'continue', note: 'optional' as const },
    { action: 'amend_intent', intent: 'amend_intent', note: 'required' as const },
    { action: 'request_changes', intent: 'send_back', note: 'optional' as const },
    { action: 'reject', intent: 'stop', note: 'none' as const },
  ] };
  const response = {
    runId: id, stage: 'plan_gate', seats: { recorder: null, reviewer: null }, video: null, markers: [], chapters: [], sheets: [],
    script: 'Use the week view.', recording: { readOnly: true }, review: { findings: [], verdict: null, rejected: false },
    storyline: { skin: 'wicked-labs', segments: [{ key: 'week', title: 'Week to Handoff', steps: [
      { point: { target: { text: 'Handoff' } } }, { click: { target: { text: 'Handoff' } } },
    ] }, { key: 'return', title: 'Return to Week', steps: [{ click: { target: { text: 'Week' } } }] }] },
  };
  const choice = (key: string): HTMLElement => screen.getAllByTestId('session-gate-choice').find((el) => el.dataset['choiceKey'] === key)!;
  const onlyRecovery = (): void => {
    expect(choice('approve')).toBeDisabled();
    expect(choice('steer')).toBeDisabled();
    expect(choice('stop')).toBeEnabled();
    expect(choice('send-back')).toBeEnabled();
    expect(screen.getByTestId('session-gate-confirm')).toBeDisabled();
  };
  async function show(preset: string, demo: () => Response | Promise<Response>, inline = true, saving = true) {
    const { RunHostProvider } = await import('../src/components/editorHost/RunHostContext.js');
    const view = makeView({ id, workflow_id: preset, status: 'awaiting_human', unit_ix: 3 },
      ['pa-scope', 'probe', 'plan', 'critique', 'record'].map((name, i) =>
        makeUnit({ id: id + ':' + name, session_id: id, ord: i + 1, status: i < 3 ? 'done' : 'distributed' })));
    Object.assign(view.session, { chat_id: CHAT, from_proposal: CHAT + ':t1', created_at: (T0 + 5) / 1000, team_plan: { preset } });
    messages = [USER, P1, { at: T0 + 5, turnId: 't1', kind: 'proposal_decided', pid: CHAT + ':t1', decision: 'go', result: { runId: id, artifactRef: null, adopted: false, stub: false } }];
    team = { teamed: true, rows: [{ event_id: 1, event_type: 'wicked.team.plan.accepted', payload: { plan_rev: 1, steps: [{ id: 'plan' }, { id: 'critique' }, { id: 'record' }] } }], units: [] };
    const original = globalThis.fetch;
    const writes: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/runs/' + id + '/gate' && !init?.method) return ok(gate);
      if (path === '/runs/' + id + '/demo') return demo();
      if (init?.method === 'PUT') { writes.push(path); return saving ? ok({ bytes: 8 }) : ok({ error: 'Save refused' }, 409); }
      return original(url, init);
    }));
    useGateStore.setState({ gates: { [id]: gate }, approaching: {} });
    const lineage = foldJobLineages(messages)[0]!;
    render(<RunHostProvider value={{ runId: id, chatPanel: inline }}>
      <JobPassage inline={inline} chatId={CHAT} lineage={lineage} runs={[view]} sessionId={CHAT} say={() => {}} onChanged={() => {}} />
    </RunHostProvider>);
    const row = await screen.findByTestId('job-passage-gate');
    await within(row).findByTestId('session-gate-confirm');
    return { row, writes };
  }
  it.each(['demo-human-review', 'demo'])('shows one %s storyboard before the decision and keeps its presenter edit separate', async (preset) => {
    const { row, writes } = await show(preset, () => ok(response));
    const plan = await within(row).findByTestId('demo-storyline');
    const confirm = screen.getByTestId('session-gate-confirm');
    expect(plan.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(plan.textContent).toContain('Wicked Labs');
    expect(plan).toHaveAttribute('open');
    expect(within(plan).getByText('Week to Handoff')).toBeVisible();
    expect(within(plan).getByText('Return to Week')).toBeVisible();
    expect(within(row).getByRole('textbox', { name: 'Presenter notes' })).toHaveValue(response.script);
    expect(within(row).getByRole('textbox', { name: 'Presenter notes' })).toHaveAttribute('readonly');
    expect(confirm).toBeDisabled();
    expect(choice('approve')).toBeEnabled();
    expect(choice('approve')).toHaveAttribute('aria-checked', 'false');
    expect(plan.textContent).toMatch(/Point at.*Handoff.*Click.*Handoff/);
    expect(screen.queryByTestId('plugin-card')).toBeNull();
    expect(screen.queryByTestId('artifact')).toBeNull();
    fireEvent.click(within(row).getByTestId('demo-script-edit'));
    const script = screen.getByTestId('demo-script');
    expect(script).toHaveValue(response.script);
    fireEvent.change(script, { target: { value: 'New line' } });
    onlyRecovery();
    expect(writes).toEqual([]);
    fireEvent.click(screen.getByTestId('demo-script-save'));
    await waitFor(() => expect(writes).toEqual(['/runs/demo-job/demo/script']));
    expect(posts).toEqual([]);
    expect(useGateStore.getState().gates[id]).toEqual(gate);
    expect(screen.getAllByTestId('session-gate-confirm')).toHaveLength(1);
  });
  it.each([null, ''])('retains the recording plan without presenter notes (%j)', async (script) => {
    const { row } = await show('demo', () => ok({ ...response, script }));
    await within(row).findByTestId('demo-storyline');
    expect(within(row).queryByRole('textbox', { name: 'Presenter notes' })).toBeNull();
    expect(row).toHaveTextContent('No presenter notes');
    expect(choice('approve')).toBeEnabled();
    expect(posts).toEqual([]);
  });
  it('rejects a different run and retries the plan read only', async () => {
    let valid = false;
    const { row, writes } = await show('demo', () => ok(valid ? response : { ...response, runId: 'unrelated' }));
    const retry = await within(row).findByRole('button', { name: 'Retry recording plan' });
    expect(screen.queryByTestId('demo-storyline')).toBeNull();
    expect(screen.queryByTestId('demo-script-edit')).toBeNull();
    onlyRecovery();
    valid = true;
    fireEvent.click(retry);
    await within(row).findByTestId('demo-storyline');
    expect(writes).toEqual([]);
    expect(posts).toEqual([]);
  });
  it('explains a failed plan read and recovers without answering the gate', async () => {
    let failed = true;
    const { row, writes } = await show('demo', () => failed ? ok({ error: 'Missing' }, 503) : ok(response));
    const retry = await within(row).findByRole('button', { name: 'Retry recording plan' });
    expect(row).toHaveTextContent('Couldn’t read the recording plan');
    onlyRecovery();
    expect(screen.queryByTestId('plugin-card')).toBeNull();
    expect(screen.queryByTestId('artifact')).toBeNull();
    failed = false;
    fireEvent.click(retry);
    await within(row).findByTestId('demo-storyline');
    expect(posts).toEqual([]);
    expect(writes).toEqual([]);
  });
  it('keeps a playable take available and drops the plan editor after recording', async () => {
    const { row } = await show('demo', () => ok({ ...response, stage: 'review_gate', video: { path: 'demo-video/demo.mp4', bytes: 20 } }));
    await waitFor(() => expect(screen.getByTestId('run-artifacts')).not.toBeEmptyDOMElement());
    expect(within(row).queryByTestId('demo-storyline')).toBeNull();
    expect(screen.queryByTestId('demo-script-edit')).toBeNull();
    expect(posts).toEqual([]);
  });
  it('withdraws the plan when the gate identity no longer matches the job', async () => {
    const { writes } = await show('demo', () => ok(response));
    await screen.findByTestId('demo-storyline');
    act(() => useGateStore.setState({ gates: { [id]: { ...gate, runId: 'different-job' } } }));
    expect(screen.queryByTestId('demo-storyline')).toBeNull();
    expect(screen.queryByTestId('demo-script-edit')).toBeNull();
    expect(writes).toEqual([]);
    expect(posts).toEqual([]);
  });
  it('checks that the one confirmation still answers the exact reviewed gate', async () => {
    const { row } = await show('demo-human-review', () => ok(response));
    const plan = await within(row).findByTestId('demo-storyline');
    expect(plan).toHaveAttribute('open');
    expect(screen.getByTestId('session-gate-confirm')).toBeDisabled();
    fireEvent.click(choice('approve'));
    const confirm = within(row).getByTestId('session-gate-confirm');
    expect(posts).toEqual([]);
    fireEvent.click(confirm);
    await act(async () => { await flushDecisionsForTest(); });
    await waitFor(() => expect(posts).toEqual([{ path: '/runs/demo-job/gate', body: { approve: true, ord: 4, gateSeq: 1 } }]));
  });
  it('discards an unsaved presenter edit when the gate changes', async () => {
    const { writes } = await show('demo', () => ok(response));
    fireEvent.click(await screen.findByTestId('demo-script-edit'));
    fireEvent.change(screen.getByTestId('demo-script'), { target: { value: 'Old text' } });
    act(() => useGateStore.setState({ gates: { [id]: { ...gate, gateSeq: 2 } } }));
    expect(screen.queryByTestId('demo-script')).toBeNull();
    fireEvent.click(await screen.findByTestId('demo-script-edit'));
    expect(screen.getByTestId('demo-script')).toHaveValue(response.script);
    expect(writes).toEqual([]);
    expect(posts).toEqual([]);
  });
  it('does not add an editor to a non-demo decision or an independent run host', async () => {
    let first = await show('docs', () => ok(response));
    expect(within(first.row).queryByTestId('demo-storyline')).toBeNull();
    expect(choice('approve')).toBeEnabled();
    expect(screen.getByTestId('session-gate-confirm')).toBeEnabled();
    cleanup();
    first = await show('demo', () => ok(response), false);
    expect(within(first.row).queryByTestId('demo-storyline')).toBeNull();
    expect(choice('approve')).toBeEnabled();
    expect(posts).toEqual([]);
  });
  it.each([null, { segments: [] }, { segments: [{ key: 'first', steps: [] }] }])('keeps the presenter visible without granting consent to an empty plan (%j)', async (storyline) => {
    const { row } = await show('demo', () => ok({ ...response, storyline }));
    expect(await within(row).findByRole('alert')).toHaveTextContent('No recording steps');
    expect(within(row).queryByRole('button', { name: 'Retry recording plan' })).toBeNull();
    expect(within(row).getByRole('textbox', { name: 'Presenter notes' })).toHaveValue(response.script);
    onlyRecovery();
    fireEvent.click(choice('approve'));
    fireEvent.click(screen.getByTestId('session-gate-confirm'));
    expect(posts).toEqual([]);
  });
  it('keeps approval unavailable while loading, then requires a deliberate choice', async () => {
    let finish!: (response: Response) => void;
    const answer = new Promise<Response>((resolve) => { finish = resolve; });
    const { row } = await show('demo', () => answer.then((reply) => reply.clone()));
    expect(row).toHaveTextContent('Reading the recording plan');
    onlyRecovery();
    finish(ok(response));
    await within(row).findByTestId('demo-storyline');
    expect(choice('approve')).toBeEnabled();
    expect(screen.getByTestId('session-gate-confirm')).toBeDisabled();
    expect(posts).toEqual([]);
  });
  it('keeps a long multi-line script as text and recovers a failed edit before a decision', async () => {
    const notes = 'First line\n\n' + '<b>Only notes</b>'.repeat(300);
    const { row } = await show('demo', () => ok({ ...response, script: notes }), true, false);
    const preview = await within(row).findByRole('textbox', { name: 'Presenter notes' });
    expect(preview).toHaveValue(notes);
    expect(preview).toBeVisible();
    fireEvent.click(choice('approve'));
    expect(screen.getByTestId('session-gate-confirm')).toBeEnabled();
    fireEvent.click(screen.getByTestId('demo-script-edit'));
    const script = screen.getByTestId('demo-script');
    fireEvent.change(script, { target: { value: 'Do not lose these notes' } });
    onlyRecovery();
    fireEvent.click(screen.getByTestId('demo-script-save'));
    await within(row).findByTestId('demo-script-note');
    expect(script).toHaveValue('Do not lose these notes');
    onlyRecovery();
    fireEvent.click(within(row).getByRole('button', { name: 'Discard edits' }));
    expect(within(row).getByRole('textbox', { name: 'Presenter notes' })).toHaveValue(notes);
    expect(choice('approve')).toBeEnabled();
    expect(posts).toEqual([]);
  });
  it('never transfers the old review to a new gate while the read is pending', async () => {
    let next = false;
    const { row } = await show('demo', () => next ? new Promise<Response>(() => {}) : ok(response));
    await within(row).findByTestId('demo-storyline');
    fireEvent.click(choice('approve'));
    next = true;
    act(() => useGateStore.setState({ gates: { [id]: { ...gate, gateSeq: 2 } } }));
    expect(within(row).queryByTestId('demo-storyline')).toBeNull();
    expect(within(row).queryByRole('textbox', { name: 'Presenter notes' })).toBeNull();
    await within(row).findByTestId('session-gate-confirm');
    onlyRecovery();
    expect(posts).toEqual([]);
  });
  it('keeps consent locked until saved presenter edits read back from this run', async () => {
    let saved = false;
    const { row, writes } = await show('demo', () => ok({ ...response, script: saved ? 'Revised notes' : response.script }));
    fireEvent.click(await screen.findByTestId('demo-script-edit'));
    const box = screen.getByTestId('demo-script');
    fireEvent.change(box, { target: { value: 'Revised notes' } });
    fireEvent.click(screen.getByTestId('demo-script-save'));
    const check = await within(row).findByRole('button', { name: 'Check saved notes' });
    expect(writes).toEqual(['/runs/demo-job/demo/script']);
    expect(box).toHaveValue('Revised notes');
    onlyRecovery();
    saved = true;
    fireEvent.click(check);
    await waitFor(() => expect(choice('approve')).toBeEnabled());
    fireEvent.click(screen.getByTestId('demo-script-edit'));
    expect(within(row).getByRole('textbox', { name: 'Presenter notes' })).toHaveValue('Revised notes');
    expect(posts).toEqual([]);
  });
  it('does not accept new edits while an approval waits for Undo', async () => {
    setUndoWindowForTest(10_000);
    try {
      const { row, writes } = await show('demo', () => ok(response));
      await within(row).findByTestId('demo-storyline');
      fireEvent.click(choice('approve'));
      fireEvent.click(within(row).getByTestId('session-gate-confirm'));
      const undo = await screen.findByTestId('inline-undo-button');
      expect(screen.getByTestId('demo-script-edit')).toBeDisabled();
      fireEvent.click(undo);
      await act(async () => { await flushDecisionsForTest(); });
      expect(screen.getByTestId('demo-script-edit')).toBeEnabled();
      expect(writes).toEqual([]);
      expect(posts).toEqual([]);
    } finally { setUndoWindowForTest(0); }
  });
});
