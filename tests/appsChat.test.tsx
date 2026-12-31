import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthToken, clearAuthToken } from '../src/api/authToken.js';
import { JOB_VISIBILITY_LINE } from '../src/board/jobVisibility.js';
import type { AppDetail, AppSpec, CoreEvent, SessionView } from '../src/api/types.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useGateStore, type OpenGate } from '../src/store/gates.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { clearCachedRoster } from '../src/store/rosterCache.js';
import { useRoster } from '../src/hooks/useRoster.js';
import { useRunEventStore } from '../src/store/events.js';
import { resetTurnHoldReads } from '../src/editors/apps/turnHold.js';
import { AppHostView } from '../src/components/editorHost/AppHostView.js';
import { rulesHoldHeadline } from '../src/board/gateHeadline.js';
import { plainGateQuestion } from '../src/board/deskWords.js';
import { AppConversation } from '../src/components/apps/AppConversation.js';
import { aboutComponent, appComposerKey } from '../src/components/apps/AppChat.js';
import { AppsPage } from '../src/components/apps/AppsPage.js';
import { busyText, changeLine, createByChat, endedLine, readConversationApps, slugFrom, suggestionsFor, turnsOf, type CheckedAppDraft } from '../src/editors/apps/appTurns.js';
import { TileScheduler, tileEveryMs, tileKpis, type QueryOutcome } from '../src/editors/apps/liveTiles.js';
import { SAMPLE_APPS } from '../src/editors/apps/samples.js';
import { recordingPort, resetSnapshots, snapshotAt, snapshotPort } from '../src/editors/apps/previewSnapshots.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { drainForSend } from '../src/editors/apps/appSession.js';

/**
 * DES-APPS-001 K5 (operator 2026-11-04: "I should be driving the changes mostly via chat"; "dashboard should show real
 * time information"): the app's chat is crew's turn log; a message is one turn with the selected components' ids; the
 * dashboard's cards read their KPI numbers live, only while seen, at most 3 queries at once, and say why when they can't.
 */

afterEach(() => { clearAuthToken(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; localStorage.clear(); useComposerChips.setState({ byComposer: {} }); });

const spec = (): AppSpec => structuredClone(SAMPLE_APPS['escalations']!.spec);
const turn = (over: Record<string, unknown>) => ({
  runId: 'apps-desk-000000000001', at: Date.now() - 60_000, actor: 'local', message: 'add a chart of breaches by priority', about: [], base: 2,
  state: 'landed', endedAt: Date.now() - 30_000, version: 3, change: 'Added 1 chart and 1 query', summary: 'Added chart `by_priority`', builder: 'claude', reviewer: 'codex', code: null, reason: null, ...over,
});
const detail = (over: Record<string, unknown> = {}): AppDetail => ({
  slug: 'desk', name: 'Desk', projectId: 'p', repoId: 'desk', createdAt: 1, head: { version: 3, tree: 't', receipt: 'reviewed' }, turn: null,
  spec: spec(), lock: { schema: 'wicked.apps.lock/v1', sources: {}, queries: {}, actions: {}, uploads: {} } as never, queryText: {},
  versions: [], history: { states: [1, 2, 3], pointer: 2, canUndo: true, canRedo: false }, turns: [turn({})], ...over,
}) as unknown as AppDetail;

function mockFetch(handler: (path: string, init?: RequestInit) => { status?: number; body: unknown } | null): { calls: Array<{ path: string; body: unknown }> } {
  const calls: Array<{ path: string; body: unknown }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://studio.local').pathname.replace(/^\/api\/v1/u, '');
    calls.push({ path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const r = handler(path, init);
    if (r === null) return new Response(JSON.stringify({ error: 'no route' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch);
  return { calls };
}

describe('Chat app conversation', () => {
  let savedCaps: ReturnType<typeof useCapabilities.getState>;
  beforeEach(() => {
    clearCachedRoster();
    savedCaps = useCapabilities.getState();
    useCapabilities.setState({ chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  });
  afterEach(() => {
    useCapabilities.setState(savedCaps);
    clearCachedRoster();
  });

  it('explains sharing only when a teammate can start work on an app', () => {
    mockFetch(() => null);
    setAuthToken('test-team');
    const props = { slug: 'desk', detail: detail(), runs: [], navigate: vi.fn(), onSent: vi.fn(), onUndo: vi.fn() };
    const { rerender } = render(<AppConversation {...props} framed={false} />);
    expect(screen.getByText(JOB_VISIBILITY_LINE)).toBeVisible();
    rerender(<AppConversation {...props} framed />);
    expect(screen.queryByText(JOB_VISIBILITY_LINE)).toBeNull();
  });

  it('uses the shared thread with only recorded contributors and actual job destinations', () => {
    mockFetch(() => null);
    const runs = [{ session: { id: 'john', chat_id: 'source', status: 'completed' }, units: [] },
      { session: { id: 'local', status: 'completed' }, units: [] }] as unknown as SessionView[];
    const { container } = render(<AppConversation slug="desk" detail={detail({ turns: [
      turn({ runId: 'john', actor: 'John' }), turn({ runId: 'unknown', actor: null, builder: null, at: Number.MAX_SAFE_INTEGER }),
      turn({ runId: 'local' }),
    ] })} runs={runs} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(container.querySelectorAll('[data-studio-part="ArtifactConversation"]')).toHaveLength(1);
    expect(container.querySelectorAll('textarea')).toHaveLength(1);
    expect(screen.getAllByTestId('user-bubble').map((n) => n.querySelector('span')?.textContent)).toEqual(['John', 'Contributor', 'You']);
    expect(screen.getAllByTestId('seat-bubble').map((n) => n.getAttribute('data-agent'))).toEqual(['claude', 'claude']);
    const jobs = screen.getAllByTestId('app-chat-job');
    expect(jobs[0]).toHaveAttribute('href', '/?workspace=chat&conversation=source&job=john');
    expect(jobs[1]).toHaveAttribute('href', '/runs/unknown/events');
    expect(jobs[2]?.tagName).toBe('BUTTON');
    expect(container.querySelector('a[href^="/s/"]')).toBeNull();
  });

  it('opens a folded app at the latest turn, follows late layout and preserves a reader across hidden updates', () => {
    mockFetch(() => null);
    const props = { slug: 'desk', runs: [], framed: false, navigate: vi.fn(), onSent: vi.fn(), onUndo: vi.fn() };
    const first = detail();
    const next = detail({ turns: [turn({}), turn({ runId: 'later', state: 'awaiting_acceptance' })] });
    const { rerender } = render(<AppConversation {...props} visible={false} detail={first} />);
    const history = screen.getByTestId('app-chat-thread');
    const input = screen.getByTestId('app-composer-input');
    let resized = (): void => { throw new Error('The exposed history was not observed'); };
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly callback: () => void) {}
      observe(target: Element): void { if (target === history) resized = this.callback; }
      disconnect(): void {}
      unobserve(): void {}
    });
    let top = 0;
    let height = 1828;
    Object.defineProperties(history, {
      clientHeight: { get: () => 191 }, scrollHeight: { get: () => height },
      scrollTop: { get: () => top, set: (value: number) => { top = Math.min(value, height - 191); } },
    });
    rerender(<AppConversation {...props} visible detail={first} />);
    expect(top).toBe(1637);
    fireEvent.scroll(history);
    height += 80;
    resized();
    expect(top).toBe(1717);
    fireEvent.change(input, { target: { value: 'My unfinished request' } });
    history.scrollTop = 140;
    fireEvent.scroll(history);
    rerender(<AppConversation {...props} visible={false} detail={first} />);
    history.scrollTop = 0;
    fireEvent.scroll(history);
    height += 250;
    rerender(<AppConversation {...props} visible={false} detail={next} />);
    expect(top).toBe(0);
    rerender(<AppConversation {...props} visible detail={next} />);
    expect(top).toBe(140);
    expect(screen.getByTestId('app-composer-input')).toBe(input);
    expect(input).toHaveValue('My unfinished request');
    expect(screen.getByText('Draft checked and waiting for your review')).toBeTruthy();
    history.scrollTop = height;
    fireEvent.scroll(history);
    height += 35;
    resized();
    expect(top).toBe(height - 191);
  });

  it('routes a literal slash and @ message only to the app, with the chosen review and source', async () => {
    const { calls } = mockFetch((path) => {
      if (path === '/conversations/harbor-chat/apps') return { body: { apps: [{ app: 'desk' }] } };
      if (path === '/apps/desk/turns') return { status: 202, body: { runId: 'turn-next', turn: {} } };
      return null;
    });
    render(<AppConversation slug="desk" detail={detail()} runs={[]} framed={false} navigate={vi.fn()} onSent={vi.fn()}
      onUndo={vi.fn()} conversation="harbor-chat" />);
    const input = screen.getByTestId('app-composer-input');
    fireEvent.click(screen.getByTestId('app-review-button'));
    fireEvent.click(screen.getByText('Build with one seat and accept the draft myself'));
    const message = '/model @p are literal labels in this app';
    fireEvent.change(input, { target: { value: message } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(screen.queryByTestId('composer-menu-list')).toBeNull();
    expect(calls.filter((item) => item.body !== null)).toEqual([]);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(input).toHaveValue(''));
    expect(calls.filter((item) => item.body !== null)).toEqual([{
      path: '/apps/desk/turns', body: { base: 3, about: [], message, oneSeat: true, conversation: 'harbor-chat' },
    }]);
    expect(calls.some((entry) => entry.path === '/roster')).toBe(false);
  });

  it('keeps the composer mounted and the next draft intact during a required decision and after an edit failure', async () => {
    const { calls } = mockFetch((path) => path === '/apps/desk/turns' ? { status: 202, body: { runId: 'turn-next', turn: {} } } : null);
    const prepareSend = vi.fn().mockRejectedValueOnce(new Error('Save failed')).mockResolvedValue(4);
    const props = { slug: 'desk', runs: [], framed: false, navigate: vi.fn(), onSent: vi.fn(), onUndo: vi.fn(), prepareSend };
    const { rerender } = render(<AppConversation {...props} detail={detail({ turns: [turn({ state: 'awaiting_acceptance', version: null })] })} />);
    const input = screen.getByTestId('app-composer-input');
    fireEvent.change(input, { target: { value: 'Next draft' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('app-composer-send')).toBeDisabled();
    expect(prepareSend).not.toHaveBeenCalled();
    rerender(<AppConversation {...props} detail={detail()} />);
    expect(screen.getByTestId('app-composer-input')).toBe(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('app-chat-note')).toHaveTextContent('Save failed'));
    expect(input).toHaveValue('Next draft');
    expect(screen.getByTestId('app-composer-send')).toBeEnabled();
    fireEvent.click(screen.getByTestId('app-composer-send'));
    await waitFor(() => expect(input).toHaveValue(''));
    expect(calls.filter((c) => c.path.endsWith('/turns'))).toEqual([{
      path: '/apps/desk/turns', body: { base: 4, about: [], message: 'Next draft' },
    }]);
  });

  it('does not silently truncate an oversized message or clear chips from a locked composer', () => {
    const { calls } = mockFetch(() => null);
    const props = { slug: 'desk', runs: [], framed: false, detail: detail(), navigate: vi.fn(), onSent: vi.fn(), onUndo: vi.fn() };
    const { rerender } = render(<AppConversation {...props} />);
    const input = screen.getByTestId('app-composer-input');
    fireEvent.change(input, { target: { value: 'x'.repeat(8001) } });
    expect(screen.getByRole('alert')).toHaveTextContent('8,000 characters');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('x'.repeat(8001));
    fireEvent.change(input, { target: { value: '' } });
    act(() => aboutComponent('desk', 'open_kpi', 'Open'));
    rerender(<AppConversation {...props} framed />);
    expect(input).toHaveAttribute('readonly');
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.getByTestId('app-composer-chip')).toHaveTextContent('Open');
    expect(screen.queryByTestId('app-review-button')).toBeNull();
    expect(calls.filter((item) => item.body !== null)).toEqual([]);
  });

  it('a host-managed reply skips the roster, and switching back to regular chat still fetches it', async () => {
    const { calls } = mockFetch((path) => path === '/roster' ? { body: { roster: [] } } : null);
    const { result, rerender } = renderHook(({ enabled }) => useRoster(enabled), { initialProps: { enabled: false } });
    await act(async () => { await Promise.resolve(); });
    expect(calls).toHaveLength(0);
    expect(result.current).toBeNull();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current).toEqual([]));
    rerender({ enabled: false });
    expect(result.current).toBeNull();
    rerender({ enabled: true });
    expect(result.current).toEqual([]);
    expect(calls.map((item) => item.path)).toEqual(['/roster']);
  });

  it('starts the one-seat build against the conversation and reads its durable App link', async () => {
    const { calls } = mockFetch((path) => {
      if (path === '/apps') return { body: { app: detail({ slug: 'harbor-weekly' }) } };
      if (path === '/apps/harbor-weekly/turns') return { status: 202, body: { runId: 'solo-run' } };
      if (path === '/conversations/harbor-chat/apps') return { body: { conversationId: 'harbor-chat', apps: [{ app: 'harbor-weekly', runs: [{ runId: 'solo-run' }] }] } };
      return null;
    });
    expect(await createByChat('Build a weekly review', 'harbor-project', true, 'harbor-chat')).toMatchObject({ ok: true, slug: 'harbor-weekly', runId: 'solo-run' });
    expect(calls.find((entry) => entry.path.endsWith('/turns'))?.body).toEqual({
      about: [], base: 3, message: 'Build a weekly review', oneSeat: true, conversation: 'harbor-chat',
    });
    expect(await readConversationApps('harbor-chat')).toEqual(['harbor-weekly']);
  });

  it('shows a checked draft before acceptance and asks again when its digest changes', async () => {
    const runId = 'app-turn-check';
    const repeat = turn({ runId, state: 'awaiting_acceptance', version: null, reviewer: null });
    let digest = 'a'.repeat(64);
    const accepted = vi.fn();
    const { calls } = mockFetch((path) => {
      if (path.endsWith('/preview')) return { body: {
        app: 'desk', runId, state: 'awaiting_acceptance', acceptable: true,
        candidate: { digest, spec: spec() }, lands: { receipt: 'accepted', reviewer: null, label: 'Accepted by the person' },
      } };
      if (path.endsWith('/accept')) return { body: { landed: {} } };
      return null;
    });
    function PreviewChat(): React.ReactElement {
      const [draft, showDraft] = useState<CheckedAppDraft | null>(null);
      return <AppConversation slug="desk" detail={detail({ turns: [repeat] })} runs={[]} framed={false} navigate={vi.fn()}
        onSent={accepted} onUndo={vi.fn()} draftPreview={draft} showDraft={showDraft} />;
    }
    render(<PreviewChat />);
    expect(screen.queryByRole('button', { name: 'Accept draft' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview checked draft' }));
    const approve = await screen.findByRole('button', { name: 'Accept draft' });
    digest = 'b'.repeat(64);
    fireEvent.click(approve);
    expect(await screen.findByRole('alert')).toHaveTextContent('The checked draft changed.');
    expect(calls.some((entry) => entry.path.endsWith('/accept'))).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(accepted).toHaveBeenCalledOnce());
    expect(calls.filter((entry) => entry.path.endsWith('/accept'))).toEqual([{
      path: `/apps/desk/turns/${runId}/accept`, body: { expectedDigest: digest },
    }]);
  });

  it('does not invent a job link for a refused launch, but keeps a refused review link', () => {
    const stopped = turn({ runId: 'refusal', state: 'refused', version: null, change: null, summary: null, code: 'launch_refused', reason: 'No workflow.' });
    const checked = turn({ runId: 'reviewed', state: 'refused', version: null, change: null, summary: null, code: 'check_failed', reason: 'Fix the heading.' });
    render(<AppConversation slug="desk" detail={detail({ turns: [stopped, checked] })} runs={[]} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(screen.getByText('Job never started')).toBeTruthy();
    expect(screen.getAllByTestId('app-chat-job').map(link => link.getAttribute('href'))).toEqual(['/runs/reviewed/events']);
  });
});

/** The chat's own thread, and the earlier one that is kept as a component: both hold every case below. */
const CHATS = [['AppConversation', AppConversation]] as const;

describe.each(CHATS)('the app chat (%s): crew\'s turn log, in words', (_name, Chat) => {
  it('reads crew\'s records defensively and says each outcome in crew\'s words', () => {
    const d = detail({ turns: [turn({}), { runId: 1 }, turn({ runId: 'r2', state: 'refused', code: 'check_failed', reason: 'crew\'s check refused the change: pg_sleep is not allowed. Nothing landed.', version: null }), turn({ runId: 'r3', state: 'bogus' })] });
    const t = turnsOf(d);
    expect(t.map((x) => x.runId)).toStrictEqual(['apps-desk-000000000001', 'r2']);
    expect(changeLine(t[0]!)).toBe('v3 · Added 1 chart and 1 query · reviewed by Codex');
    expect(endedLine(t[1]!)).toBe('Nothing landed: crew\'s check refused the change: pg_sleep is not allowed');
    expect(turnsOf(detail({ turns: undefined }))).toStrictEqual([]);
    // An old record in the engine's words reads in crew's own (the stored record is not rewritten).
    const old = turnsOf(detail({ turns: [
      turn({ runId: 'r9', state: 'failed', code: 'step_failed', version: null, reason: 'The build did not pass: executes-code phase reported done but left no change in the worktree (done is re-derived from the diff, never asserted)' }),
      turn({ runId: 'r8', summary: 'Counts: derived 3 / submitted 3 / failed 0. Memories proposed 0: nothing bit.' }),
    ] }));
    expect(old[0]).toMatchObject({ code: 'no_change', reason: 'The builder made no change it could hand on. Nothing landed.' });
    expect(endedLine(old[0]!)).toBe('This turn could not finish, so nothing landed: The builder made no change it could hand on');
    expect(old[1]!.summary).toBeNull();
  });

  it('studio#1295: a refused turn carries the steering rules it broke (crew#1755), read defensively', () => {
    // crew's record as its settlement writes it (crew apps/turns.ts:891-894; crew tests/apps-turns.test.ts:855-868).
    const refused = turn({ runId: 'r5', state: 'refused', version: null, change: null, summary: null, code: 'review_refused', reason: "the evaluator's verdict is FAIL The chart has no text alternative. It breaks steering rule learn-accessible. Nothing landed.", rules: [{ id: 'learn-accessible', reason: 'charts/kpi.json:4 has no alt text' }, { id: 'team:learn-tests', reason: '' }, { id: 7 }, null, { id: 'learn-accessible', reason: 'dup' }] });
    const [t] = turnsOf(detail({ turns: [refused] }));
    expect(t!.rules).toStrictEqual([{ id: 'learn-accessible', reason: 'charts/kpi.json:4 has no alt text' }, { id: 'team:learn-tests', reason: '' }]);
    // xreview r1: an id that cannot be a link (a lone surrogate, valid in JSON) is dropped, the others kept.
    const lone = JSON.parse('{"id":"\\ud800bad","reason":"x"}') as unknown;
    expect(turnsOf(detail({ turns: [turn({ runId: 'r7', state: 'refused', version: null, code: 'review_refused', reason: 'x', rules: [lone, { id: 'learn-accessible', reason: '' }] })] }))[0]!.rules).toStrictEqual([{ id: 'learn-accessible', reason: '' }]);
    // No rules: no field (a plain refusal, an older crew); a landed turn never shows any.
    expect(turnsOf(detail({ turns: [turn({ runId: 'r6', state: 'refused', code: 'check_failed', reason: 'x', version: null })] }))[0]).not.toHaveProperty('rules');
    expect(turnsOf(detail({ turns: [turn({ rules: [{ id: 'x', reason: '' }] })] }))[0]).not.toHaveProperty('rules');
  });

  it('studio#1295: the chat\'s refused turn links each rule to Steering', () => {
    const navigate = vi.fn();
    const refused = turn({ state: 'refused', version: null, change: null, summary: null, code: 'review_refused', reason: 'It breaks steering rules learn-accessible, team:learn-tests. Nothing landed.', rules: [{ id: 'learn-accessible', reason: 'charts/kpi.json:4 has no alt text' }, { id: 'team:learn-tests', reason: '' }] });
    render(<Chat slug="desk" detail={detail({ turns: [refused] })} runs={[]} framed={false} navigate={navigate} onSent={vi.fn()} onUndo={vi.fn()} />);
    const links = screen.getAllByTestId('app-turn-rule-link');
    expect(links.map((a) => a.getAttribute('href'))).toStrictEqual(['/rules/learn-accessible', '/rules/team%3Alearn-tests']);
    expect(screen.getAllByTestId('app-turn-rule').map((li) => li.textContent)).toStrictEqual(['learn-accessible · charts/kpi.json:4 has no alt text', 'team:learn-tests']);
    expect(screen.getByText('The steering rules it broke:')).toBeTruthy();
    // xreview r1: a modified click (Alt included) is the browser's, never the app's navigation.
    for (const mod of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) expect(fireEvent.click(links[0]!, { [mod]: true })).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(links[1]!);
    expect(navigate).toHaveBeenCalledWith('/rules/team%3Alearn-tests');
  });

  it('busy text names the step and its seat; a new app\'s slug comes from the message\'s own words', () => {
    const view = { session: { id: 'r', status: 'executing' }, units: [{ id: 'r:build', ord: 1, status: 'done', assigned_cli: 'claude' }, { id: 'r:check', ord: 2, status: 'done' }, { id: 'r:review', ord: 3, status: 'distributed', assigned_cli: 'codex' }] } as unknown as SessionView;
    expect(busyText(view)).toMatchObject({ line: 'Reviewing it · Codex…', step: 'review', ord: 3 });
    expect(busyText(null).line).toBe('Starting the turn…');
    expect(slugFrom('a dashboard of escalations by region from support-pg')).toBe('escalations-region-support');
    expect(slugFrom('!!!')).toBe('new-app');
    expect(suggestionsFor(spec(), ['support-pg', 'finance']).length).toBeGreaterThan(0);
    expect(suggestionsFor({ ...spec(), pages: [{ id: 'p', title: 'P', components: [] }], queries: [] }, ['support-pg'])[0]).toBe('Show the main numbers from support-pg as KPIs');
  });

  it('a message is ONE turn on the head, about the selected components\' ids; a refused send keeps the words', async () => {
    const { calls } = mockFetch((path) => {
      if (path === '/mcp/servers') return { body: { servers: [{ name: 'support-pg', kind: 'sql' }], discovered: [] } };
      if (path === '/apps/desk/turns') return calls.filter((c) => c.path === '/apps/desk/turns').length === 1 ? { status: 202, body: { runId: 'apps-desk-000000000002', turn: {} } } : { status: 409, body: { code: 'turn_in_flight', error: 'a turn (run x) is changing desk' } };
      return null;
    });
    const onSent = vi.fn();
    render(<Chat slug="desk" detail={detail()} runs={[]} framed={false} navigate={vi.fn()} onSent={onSent} onUndo={vi.fn()} />);
    expect(screen.getByTestId('app-chat-change').textContent).toBe('v3 · Added 1 chart and 1 query · reviewed by Codex');
    act(() => aboutComponent('desk', 'open_kpi', 'KPI “Open” (Overview, v3)'));
    const box = screen.getByTestId('app-composer-input') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'make this a line chart' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(calls.find((c) => c.path === '/apps/desk/turns')!.body).toStrictEqual({ base: 3, message: 'make this a line chart', about: ['open_kpi'] });
    // A message crew took leaves the box (xreview r2: it stayed, to be sent twice).
    await waitFor(() => expect((screen.getByTestId('app-composer-input') as HTMLTextAreaElement).value).toBe(''));
    fireEvent.change(box, { target: { value: 'and another' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('app-chat-note').textContent).toMatch(/already running/));
    expect((screen.getByTestId('app-composer-input') as HTMLTextAreaElement).value).toBe('and another');
    expect(useComposerChips.getState().byComposer[appComposerKey('desk')] ?? []).toStrictEqual([]);
  });

  it('a message crew does not take keeps its words AND its components; a framed studio sends nothing and undoes nothing', async () => {
    const { calls } = mockFetch((path) => (path === '/apps/desk/turns' ? { status: 409, body: { code: 'stale_base', error: 'made on v2' } } : path === '/mcp/servers' ? { body: { servers: [] } } : null));
    const { unmount } = render(<Chat slug="desk" detail={detail()} runs={[]} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    act(() => aboutComponent('desk', 'open_kpi', 'KPI “Open”'));
    const box = screen.getByTestId('app-composer-input') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'make it red' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('app-chat-note').textContent).toMatch(/changed meanwhile/));
    expect((screen.getByTestId('app-composer-input') as HTMLTextAreaElement).value).toBe('make it red');
    expect(screen.getAllByTestId('app-composer-chip').map((c) => c.textContent)).toStrictEqual(['about: KPI “Open”']);
    unmount();
    // Framed: the thread is shown, nothing can be sent or undone, and no question is answered from here.
    const before = calls.length;
    render(<Chat slug="desk" detail={detail()} runs={[]} framed navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(screen.getByTestId('app-composer-readonly').textContent).toMatch(/inside another page/);
    expect((screen.getByTestId('app-composer-send') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByTestId('app-composer-input'), { key: 'Enter' });
    expect(screen.queryByTestId('app-chat-undo')).toBeNull();
    expect(calls.slice(before).filter((c) => c.path.endsWith('/turns'))).toHaveLength(0);
  });

  it('a refusal that lands after the next message was typed keeps the refused one whole, to put back', async () => {
    let release: (() => void) | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/turns')) {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ code: 'turn_in_flight', error: 'busy' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch);
    render(<Chat slug="desk" detail={detail()} runs={[]} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    const box = screen.getByTestId('app-composer-input') as HTMLTextAreaElement;
    const long = `first ${'x'.repeat(300)}`;
    fireEvent.change(box, { target: { value: long } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.change(box, { target: { value: 'second' } });
    act(() => release!());
    await waitFor(() => expect(screen.getByTestId('app-chat-putback')).toBeTruthy());
    expect((screen.getByTestId('app-composer-input') as HTMLTextAreaElement).value).toBe('second');
    expect(screen.getByTestId('app-chat-kept').textContent).toMatch(/^Kept, not sent: “first x/u);
    fireEvent.click(screen.getByTestId('app-chat-putback'));
    expect((screen.getByTestId('app-composer-input') as HTMLTextAreaElement).value).toBe(long);
    // The draft it replaced is kept in its place, to put back in turn.
    expect(screen.getByTestId('app-chat-kept').textContent).toMatch(/second/u);
  });

  it('framed, a running turn shows its steps but no live controls; a turn\'s Undo waits while an edit saves', () => {
    mockFetch(() => null);
    const runs = [{ session: { id: 'apps-desk-000000000009', status: 'executing' }, units: [{ id: 'apps-desk-000000000009:build', ord: 1, status: 'distributed', assigned_cli: 'claude' }] }] as unknown as SessionView[];
    const running = detail({ turn: { runId: 'apps-desk-000000000009', startedAt: 1, base: 3, actor: 'local' }, turns: [turn({ runId: 'apps-desk-000000000009', state: 'running', endedAt: null, version: null })] });
    const { unmount } = render(<Chat slug="desk" detail={running} runs={runs} framed navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(screen.getByTestId('app-chat-busy')).toBeTruthy();
    expect(document.querySelector('[data-testid="live-activity"], [data-testid="inflight-check"]')).toBeNull();
    unmount();
    render(<Chat slug="desk" detail={detail()} runs={[]} framed={false} pending={1} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(screen.queryByTestId('app-chat-undo')).toBeNull();
  });

  it('Send drains every pending edit, those made while one landed included; a failed save or a stream of edits waits', async () => {
    // A session whose first save lands one edit while another arrives (it stays pending), then lands that one too.
    const fake = { pending: 2, head: 3, saves: 0, async flush() { this.saves += 1; this.head += 1; this.pending -= 1; return true; } };
    expect(await drainForSend(fake)).toBe(5);
    expect(fake.saves).toBe(2);
    expect(await drainForSend({ pending: 1, head: 3, flush: async () => false })).toBeNull();
    const busy = { pending: 1, head: 3, flush: async () => true };
    expect(await drainForSend(busy)).toBeNull();
    expect(await drainForSend({ pending: 0, head: 7, flush: async () => true })).toBe(7);
  });

  it('an edit burst the person just made lands before the message, which is sent on the head it made', async () => {
    const { calls } = mockFetch((path) => (path === '/apps/desk/turns' ? { status: 202, body: { runId: 'r', turn: {} } } : path === '/mcp/servers' ? { body: { servers: [] } } : null));
    const prepareSend = vi.fn(async () => 4);
    render(<Chat slug="desk" detail={detail()} runs={[]} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} prepareSend={prepareSend} />);
    const box = screen.getByTestId('app-composer-input') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'go' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(calls.some((c) => c.path === '/apps/desk/turns')).toBe(true));
    expect(prepareSend).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.path === '/apps/desk/turns')!.body).toMatchObject({ base: 4 });
  });

  it('a running turn shows its steps and is read-only for the next message; refused shows the code and the reason', () => {
    mockFetch(() => null);
    const runs = [{ session: { id: 'apps-desk-000000000009', status: 'executing' }, units: [{ id: 'apps-desk-000000000009:build', ord: 1, status: 'distributed', assigned_cli: 'claude' }] }] as unknown as SessionView[];
    const d = detail({ turn: { runId: 'apps-desk-000000000009', startedAt: 1, base: 3, actor: 'local' }, turns: [turn({ runId: 'r0', state: 'refused', code: 'review_refused', reason: 'The reviewer refused the change: reads a column nobody asked for. Nothing landed.', version: null }), turn({ runId: 'apps-desk-000000000009', state: 'running', endedAt: null, version: null })] });
    render(<Chat slug="desk" detail={d} runs={runs} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    expect(screen.getByTestId('app-chat-busy').textContent).toMatch(/Building the change · Claude Code…/);
    expect(screen.getAllByTestId('app-chat-step').map((s) => s.getAttribute('data-state'))).toStrictEqual(['now', 'pending', 'pending']);
    expect(screen.getByTestId('app-chat-code').textContent).toBe('review_refused');
    expect(screen.getByTestId('app-chat-reason').textContent).toBe('Nothing landed: The reviewer refused the change: reads a column nobody asked for');
    expect(screen.queryByTestId('app-chat-undo')).toBeNull();
  });
});

describe.each(CHATS)('the app chat (%s): a review held on steering rules is answered here (F22)', (_name, Chat) => {
  const RUN = 'apps-desk-00000000000a';
  const HOLD = '1 steering rule(s) need you: learn-accessible unchecked (the judge did not answer for it, in its batch or asked alone).';
  const units = [
    { id: `${RUN}:build`, session_id: RUN, ord: 1, status: 'done', assigned_cli: 'claude', role: 'creator' },
    { id: `${RUN}:check`, session_id: RUN, ord: 2, status: 'done', assigned_cli: null },
    { id: `${RUN}:review`, session_id: RUN, ord: 3, status: 'rejected', assigned_cli: 'codex', role: 'evaluator', denial_reason: HOLD, denial: { phase: 'unit-3', source: 'rules_unchecked', reason: HOLD } },
  ];
  const runs = [{ session: { id: RUN, status: 'awaiting_human', unit_ix: 2, clis: ['claude', 'codex', 'pi'] }, units }] as unknown as SessionView[];
  const bareRuns = (denial?: unknown) => [{ ...runs[0]!, units: units.map((u) => (u.ord === 3 ? { ...u, denial } : u)) }] as unknown as SessionView[];
  const gate: OpenGate = { runId: RUN, ord: 3, prompt: `Unit 3's steering rules are UNCHECKED or waived by your instruction — ${HOLD} The work was not rejected.`, gateKind: 'escalation', lifecycle: 'open', receivedAt: 1 };
  const rules = [{ ruleId: 'learn-small-prs', status: 'kept', how: 'judge', reason: 'apps.json', ruleKey: 'k1' }, { ruleId: 'learn-accessible', status: 'unchecked', how: 'none', reason: 'the judge did not answer', ruleKey: 'k2' }];
  const receipt = { mode: 'full', required: ['distinct_evaluator'], ran: ['distinct_evaluator', 'judge', 'rule_check'], skipped: [], creator: 'claude', evaluator: 'codex', judge: 'pi', tree: 't', attempt: 0, rules };
  const seq = (list: Array<Record<string, unknown>>): CoreEvent[] => list.map((e, i) => ({ session: RUN, seq: i + 1, ts: i + 1, ...e })) as unknown as CoreEvent[];
  const holdTrail = seq([
    { type: 'unitDispatched', ord: 3, attempt: 0 },
    { type: 'gateEvaluated', ord: 3, denial: { source: 'rules_unchecked', reason: HOLD, claimId: null, ruleIds: ['learn-accessible'], deniedTool: null, phase: 'unit-3' }, assurance: receipt },
    { type: 'gateEscalated', ord: 3, attempt: 0, condition: 'rules_unchecked', denialSource: 'rules_unchecked', verdictSummary: HOLD },
  ]);
  /** Attempt 0 held on rules, re-checked, then attempt 1 dispatched and found the rule BROKEN. */
  const brokenTrail = seq([...holdTrail.map((e) => e as unknown as Record<string, unknown>), { type: 'gateDecided', ord: 3, allow: true }, { type: 'unitDispatched', ord: 3, attempt: 1 },
    { type: 'gateEvaluated', ord: 3, denial: { source: 'rule_check', reason: 'broken' }, assurance: { ...receipt, attempt: 1, rules: [{ ...rules[1]!, status: 'broken', how: 'judge' }] } },
    { type: 'gateEscalated', ord: 3, attempt: 1, condition: 'rule_broken', denialSource: 'rule_check', verdictSummary: 'broken' }]);
  /** The daemon's recorded trail for the run (what `GET /runs/:id/events` answers). */
  const serve = (trail: CoreEvent[]) => mockFetch((path) => (path === `/runs/${RUN}/events` ? { body: { runId: RUN, total: trail.length, returned: trail.length, events: trail } } : null));
  const running = () => detail({ turn: { runId: RUN, startedAt: 1, base: 3, actor: 'local' }, turns: [turn({ runId: RUN, state: 'running', endedAt: null, version: null })] });
  const show = (r: SessionView[], framed = false) => render(<Chat slug="desk" detail={running()} runs={r} framed={framed} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
  const steps = () => screen.getAllByTestId('app-chat-step').map((s) => s.getAttribute('data-state'));
  afterEach(() => { useGateStore.setState({ gates: {} }); useRunEventStore.setState({ byRun: {} }); resetTurnHoldReads(); });

  it('reads the run\'s trail, then shows the run page\'s gate with Re-check the rules and Skip; the held review reads waiting, not failed', async () => {
    const { calls } = serve(holdTrail);
    useGateStore.setState({ gates: { [RUN]: gate } });
    show(runs);
    expect(steps()).toStrictEqual(['done', 'done', 'now']);
    await waitFor(() => expect(screen.getByTestId('app-chat-gate').textContent).toContain('Re-check the rules'));
    expect(screen.getByTestId('app-chat-gate').textContent).toContain('Skip learn-accessible');
    fireEvent.click(screen.getAllByTestId('session-gate-choice').find((el) => el.dataset.choiceKey === 'skip-rules')!);
    const consequence = screen.getByTestId('session-gate-consequence');
    expect(consequence.querySelector('.wk-rule-id')?.textContent).toBe('learn-accessible');
    expect(consequence.textContent).toBe('If you choose this: Skip learn-accessible. Recorded as skipped by you. Labelled on the run, the gate and the delivery.');
    expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(1);
    // The busy line and the gate's heading say it is a call on a rule, in plain words (not "asks a question", not
    // "The step was escalated").
    expect(screen.getByTestId('app-chat-busy').querySelector('.wk-appchat-busyline')!.textContent).toBe('Waiting on you: a rule needs your call');
    expect(screen.getByTestId('session-gate-question').textContent).toBe('The rule learn-accessible needs your call before this step can go on');
  });

  it('after a reload, behind eight other waiting jobs, the page reads its own decision and shows Re-check (studio#1663)', async () => {
    const before = useConnectionStore.getState();
    useConnectionStore.setState({ status: 'connected' });
    try {
      // The shared read at page load covers eight waiting jobs; this turn's is not among them, so nothing is held for it.
      useGateStore.setState({ gates: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`run-${i}`, { ...gate, runId: `run-${i}` }])) });
      const { calls } = mockFetch((path) => (path === `/runs/${RUN}/events` ? { body: { runId: RUN, total: holdTrail.length, returned: holdTrail.length, events: holdTrail } }
        : path === `/runs/${RUN}/gate` ? { body: { ...gate, receivedAt: new Date(1).toISOString() } } : null));
      show(runs);
      const recheck = await screen.findByRole('radio', { name: /Re-check the rules/ });
      expect(recheck).toBeVisible();
      expect(recheck).toBeEnabled();
      expect(screen.getByTestId('app-chat-gate')).toContainElement(recheck);
      expect(calls.filter((c) => c.path === `/runs/${RUN}/gate`).length).toBeGreaterThan(0);
    } finally { useConnectionStore.setState(before, true); }
  });

  it('a remount reads the trail again: a hold the engine has since judged BROKEN is not answered from the old read (codex r7)', async () => {
    serve(holdTrail);
    useGateStore.setState({ gates: { [RUN]: gate } });
    const first = show(runs);
    await waitFor(() => expect(screen.getByTestId('app-chat-gate')).toBeTruthy());
    first.unmount();
    // Away from the app, a re-check found the rule broken; the gate record (same receivedAt) was kept by the reconcile.
    const { calls } = serve(brokenTrail);
    show(bareRuns({ source: 'rule_check', reason: 'broken' }));
    await waitFor(() => expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(1));
    await waitFor(() => expect(steps()).toStrictEqual(['done', 'done', 'failed']));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
  });

  it('a verified hold wins the busy line over a runs snapshot that has not caught up', () => {
    const lagging = { session: { id: RUN, status: 'executing' }, units: [{ id: `${RUN}:review`, ord: 3, status: 'rejected' }] } as unknown as SessionView;
    expect(busyText(lagging, true).line).toBe('Waiting on you: a rule needs your call');
    expect(busyText({ ...lagging, session: { id: RUN, status: 'awaiting_human' } } as unknown as SessionView, false).line).toBe('Waiting on you: the run asks a question');
  });

  it('the rules-hold headline names the rule, or counts them', () => {
    // A parsed row always carries `blocking` (receiptOf: true unless the engine says false); only blocking rows count.
    const r = (ruleId: string, status: string) => ({ ruleId, status, how: 'none', reason: '', cite: null, blocking: true }) as never;
    expect(rulesHoldHeadline([r('a', 'kept'), r('b', 'unchecked')])).toBe('The rule b needs your call before this step can go on');
    expect(rulesHoldHeadline([r('b', 'unchecked'), r('c', 'waived'), r('d', 'broken')])).toBe('2 steering rules need your call before this step can go on');
    expect(rulesHoldHeadline([])).toBe('A steering rule needs your call before this step can go on');
    // The surfaces that have only the prompt (the toast, the Desk, the dock) say the same, from core's rules-hold prompt.
    const prompt = (n: number, ids: string) => `Unit 3's steering rules are UNCHECKED or waived by your instruction — ${n} steering rule(s) need you: ${ids} (the judge did not answer for it, in its batch or asked alone). The work was not rejected.`;
    expect(plainGateQuestion(prompt(1, 'learn-accessible unchecked'), 'escalation')).toBe('The rule learn-accessible needs your call before this step can go on');
    expect(plainGateQuestion(prompt(2, 'a unchecked, b waived'), 'escalation')).toBe('2 steering rules need your call before this step can go on');
    // Only core's own rules-hold stem, on an escalation (codex r8): a prompt sharing the prefix, or another gate kind, keeps its words.
    expect(plainGateQuestion('Unit 3\u2019s steering rules are already satisfied. Continue with the remaining work?', undefined)).not.toMatch(/needs your call/);
    expect(plainGateQuestion(prompt(1, 'learn-accessible unchecked'), 'team_transport')).not.toMatch(/needs your call/);
    // A BROKEN rule is not a hold: its prompt keeps its own words.
    expect(plainGateQuestion('Unit 3 BROKE steering rule(s): 1 steering rule(s) broken: learn-tests-with-fixes — no test', 'escalation')).not.toMatch(/needs your call/);
  });

  it('the app page\'s "Needs you" strip counts the hold the chat shows (one reading, one trail read)', async () => {
    const app = { ...running(), slug: 'desk' };
    const { calls } = mockFetch((path) => (path === `/runs/${RUN}/events` ? { body: { events: holdTrail } }
      : path === '/apps/desk' ? { body: { app } } : path === '/editors' ? { body: { editors: [] } } : path === '/mcp/servers' ? { body: { servers: [], discovered: [] } } : null));
    useGateStore.setState({ gates: { [RUN]: gate } });
    const caps = { apps: { query: true, actions: true, turns: true, publish: false, uploads: false, sourceCheck: true } } as never;
    render(<AppHostView editor="wicked-apps" version="0.13.0" sha={'a'.repeat(64)} app="desk" sample={null} caps={caps} runs={runs} navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('apps-dock-count').textContent).toBe('1 waiting'), { timeout: 4000 });
    expect(screen.getByTestId('apps-dock-rules-hold').textContent).toBe('A rule needs your call: answer it in the chat.');
    await waitFor(() => expect(screen.getByTestId('app-chat-gate')).toBeTruthy());
    expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(1);
  });

  it('a live buffer that missed the hold (a reconnect) is completed from the trail; a hold the log alone names (no unit denial) reads the same', async () => {
    serve(holdTrail);
    useRunEventStore.setState({ byRun: { [RUN]: [holdTrail[0]!] } });
    useGateStore.setState({ gates: { [RUN]: gate } });
    const { unmount } = show(bareRuns(undefined));
    await waitFor(() => expect(screen.getByTestId('app-chat-gate').textContent).toContain('Skip learn-accessible'));
    expect(steps()).toStrictEqual(['done', 'done', 'now']);
    unmount();
  });

  it('a stale hold on the unit record is voided by the trail: re-dispatched and BROKEN, no answers here and the review reads failed', async () => {
    const { calls } = serve(brokenTrail);
    // The live buffer still holds attempt 0's hold; the polled record still names it too.
    useRunEventStore.setState({ byRun: { [RUN]: holdTrail } });
    useGateStore.setState({ gates: { [RUN]: { ...gate, receivedAt: 2 } } });
    show(runs);
    await waitFor(() => expect(calls.some((c) => c.path === `/runs/${RUN}/events`)).toBe(true));
    await waitFor(() => expect(steps()).toStrictEqual(['done', 'done', 'failed']));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
  });

  // (crew#2277) crew says on the turn what it waits for; the answers are the engine's, read with the gate.
  const waitingTurn = (waiting: unknown) => ({ ...detail({ turn: { runId: RUN, startedAt: 1, base: 3, actor: 'local' }, turns: [{ ...turn({ runId: RUN, state: 'running', endedAt: null, version: null }), waiting } as never] }), slug: 'desk' });
  const REFUSED = { code: 'review_refused', reason: 'The reviewer refused the change: it reads the wrong table. Send it back with a note, have it reviewed again, or stop the job.' };
  const refusedGate = { ...gate, prompt: 'Unit 3 verdict is NOT PASS', actions: [{ action: 'request_changes', intent: 'send_back', note: 'optional' }, { action: 'reject', intent: 'stop', note: 'optional' }] } as unknown as OpenGate;
  const refusedTrail = seq([{ type: 'unitDispatched', ord: 3, attempt: 0 }, { type: 'gateEscalated', ord: 3, attempt: 0, condition: 'verdict_not_pass', denialSource: 'evaluator_verdict', verdictSummary: 'FAIL' }]);

  it('a refused review crew holds open is answered here: what happened, send back and stop; no words of a run that still works (crew#2277)', async () => {
    serve(refusedTrail);
    useGateStore.setState({ gates: { [RUN]: refusedGate } });
    const at = (framed: boolean) => <Chat slug="desk" detail={waitingTurn(REFUSED)} runs={bareRuns({ source: 'evaluator_verdict', reason: 'FAIL' })} framed={framed} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />;
    const { unmount } = render(at(false));
    expect(screen.getByTestId('app-chat-waiting').textContent).toBe(REFUSED.reason);
    expect(screen.getByTestId('app-chat-busy').textContent).toContain('read-only until you answer or stop the job');
    await waitFor(() => expect(screen.getByTestId('app-chat-gate').textContent).toMatch(/Send back[\s\S]*Stop|Stop[\s\S]*Send back/));
    expect(screen.getByTestId('app-chat-gate').textContent).not.toMatch(/Land with carried/);
    unmount();
    // Inside another page nothing is answered, but it still says what the app waits for and links the job.
    render(at(true));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    expect(screen.getByTestId('app-chat-waiting').textContent).toBe(REFUSED.reason);
  });

  it('a question this chat does not draw still says what it waits for and how to go on; a malformed one is ignored', () => {
    serve(refusedTrail);
    const show2 = (waiting: unknown) => render(<Chat slug="desk" detail={waitingTurn(waiting)} runs={bareRuns({ source: 'x', reason: 'x' })} framed={false} navigate={vi.fn()} onSent={vi.fn()} onUndo={vi.fn()} />);
    useGateStore.setState({ gates: { [RUN]: refusedGate } });
    const one = show2({ code: 'question', reason: 'The job asks you a question. Open the job to answer it, or stop it.' });
    expect(screen.getByTestId('app-chat-waiting').textContent).toContain('Open the job to answer it');
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    one.unmount();
    show2({ code: 7 });
    expect(screen.queryByTestId('app-chat-waiting')).toBeNull();
  });

  it('the "Needs you" strip counts it, and points to the chat', async () => {
    mockFetch((path) => (path === `/runs/${RUN}/events` ? { body: { events: refusedTrail } }
      : path === '/apps/desk' ? { body: { app: waitingTurn(REFUSED) } } : path === '/editors' ? { body: { editors: [] } } : path === '/mcp/servers' ? { body: { servers: [], discovered: [] } } : null));
    useGateStore.setState({ gates: { [RUN]: refusedGate } });
    const caps = { apps: { query: true, actions: true, turns: true, publish: false, uploads: false, sourceCheck: true } } as never;
    render(<AppHostView editor="wicked-apps" version="0.13.0" sha={'a'.repeat(64)} app="desk" sample={null} caps={caps} runs={bareRuns({ source: 'evaluator_verdict', reason: 'FAIL' })} navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('apps-dock-count').textContent).toBe('1 waiting'), { timeout: 4000 });
    expect(screen.getByTestId('apps-dock-turn-waiting').textContent).toMatch(/waits for your answer/);
  });

  it('a refusal gate, or one whose kind is unknown (an older late join), is not answered here', async () => {
    const refused = seq([{ type: 'unitDispatched', ord: 3, attempt: 0 }, { type: 'gateEvaluated', ord: 3, denial: { source: 'evaluator_verdict', reason: 'FAIL' } }, { type: 'gateEscalated', ord: 3, attempt: 0, condition: 'verdict_not_pass', denialSource: 'evaluator_verdict', verdictSummary: 'FAIL' }]);
    const { calls } = serve(refused);
    useGateStore.setState({ gates: { [RUN]: gate } });
    const { unmount } = show(bareRuns({ source: 'evaluator_verdict', reason: 'FAIL' }));
    await waitFor(() => expect(calls.some((c) => c.path === `/runs/${RUN}/events`)).toBe(true));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    expect(steps()).toStrictEqual(['done', 'done', 'failed']);
    unmount();
    useRunEventStore.setState({ byRun: {} });
    useGateStore.setState({ gates: { [RUN]: { ...gate, gateKind: undefined, receivedAt: 3 } as unknown as OpenGate } });
    const second = show(bareRuns({ source: 'rule_check', reason: 'broken' }));
    await waitFor(() => expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(2));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    second.unmount();
    // A kind this chat does not know, over a stale buffer that once held (the trail says attempt 1 broke it): no answers
    // here, before or after the read (codex r5).
    calls.length = 0;
    serve(brokenTrail);
    useRunEventStore.setState({ byRun: { [RUN]: holdTrail } });
    useGateStore.setState({ gates: { [RUN]: { ...gate, gateKind: 'future_kind', receivedAt: 4 } } });
    show(bareRuns({ source: 'rule_check', reason: 'broken' }));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    await waitFor(() => expect(steps()).toStrictEqual(['done', 'done', 'failed']));
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
  });

  it('a failed trail read answers nothing yet (See the job still does) and is tried again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let fail = true;
      const { calls } = mockFetch((path) => (path === `/runs/${RUN}/events` ? (fail ? { status: 503, body: { error: 'busy' } } : { body: { events: holdTrail } }) : null));
      useGateStore.setState({ gates: { [RUN]: gate } });
      show(runs);
      await waitFor(() => expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(1));
      expect(screen.queryByTestId('app-chat-gate')).toBeNull();
      expect(screen.getByTestId('app-chat-job')).toBeTruthy();
      fail = false;
      await act(async () => { vi.advanceTimersByTime(5100); });
      await waitFor(() => expect(screen.getByTestId('app-chat-gate').textContent).toContain('Re-check the rules'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('framed, or with no open gate, there is no gate here and nothing is read', async () => {
    const { calls } = serve(holdTrail);
    useGateStore.setState({ gates: { [RUN]: gate } });
    const { unmount } = show(runs, true);
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    unmount();
    useGateStore.setState({ gates: {} });
    show(runs);
    expect(screen.queryByTestId('app-chat-gate')).toBeNull();
    expect(steps()).toStrictEqual(['done', 'done', 'failed']);
    expect(calls.filter((c) => c.path === `/runs/${RUN}/events`)).toHaveLength(0);
  });
});

// ── live numbers ────────────────────────────────────────────────────────────────────────────

describe('the dashboard\'s live numbers', () => {
  const s = spec();

  it('a card reads the first page\'s KPIs (up to 3) every 30 s, or its own faster refresh (never under 10 s)', () => {
    const two: AppSpec = { ...s, pages: [
      { id: 'a', title: 'A', components: [
        { id: 'f', type: 'filter', filter: 'select', box: { x: 0, y: 0, w: 2, h: 1 }, default: 'East' },
        { id: 'k1', type: 'kpi', box: { x: 0, y: 1, w: 3, h: 2 }, data: { query: 'q1', params: { region: 'filter.f' } }, value: 'n' },
        { id: 'k2', type: 'kpi', box: { x: 3, y: 1, w: 3, h: 2 }, data: { query: 'q1' }, value: 'n' },
        { id: 'k3', type: 'kpi', box: { x: 6, y: 1, w: 3, h: 2 }, data: { query: 'q2' }, value: 'm' },
        { id: 'k4', type: 'kpi', box: { x: 9, y: 1, w: 3, h: 2 }, data: { query: 'q3' }, value: 'o' },
      ] as never },
      { id: 'b', title: 'B', components: [{ id: 'k9', type: 'kpi', box: { x: 0, y: 0, w: 3, h: 2 }, data: { query: 'q9' }, value: 'z' }] as never },
    ] };
    // The first page's first three KPIs, with the parameters the app opens with (a filter's default).
    expect(tileKpis(two).map((k) => [k.query, k.params])).toStrictEqual([['q1', { region: 'East' }], ['q1', {}], ['q2', {}]]);
    // As the runtime starts: a date range's last N days (30 unset) through .from/.to, values in their declared types.
    const typed = { ...two, queries: [{ id: 'q1', source: 's', kind: 'sql', params: { type: 'object', properties: { top: { type: 'integer' }, since: { type: 'string' }, until: { type: 'string' } } }, output: [{ name: 'n', type: 'integer' }] }], pages: [{ id: 'a', title: 'A', components: [
      { id: 'lim', type: 'filter', filter: 'select', box: { x: 0, y: 0, w: 2, h: 1 }, default: '10' },
      { id: 'dates', type: 'filter', filter: 'date-range', box: { x: 2, y: 0, w: 2, h: 1 }, default: { lastDays: 7 } },
      { id: 'k', type: 'kpi', box: { x: 0, y: 1, w: 3, h: 2 }, data: { query: 'q1', params: { top: 'filter.lim', since: 'filter.dates.from', until: 'filter.dates.to' } }, value: 'n' },
    ] as never }] } as AppSpec;
    const p = tileKpis(typed)[0]!.params;
    expect(p['top']).toBe(10);
    expect(String(p['until'])).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect((Date.parse(String(p['until'])) - Date.parse(String(p['since']))) / 86_400_000).toBe(7);
    expect(tileEveryMs(s, tileKpis(s))).toBe(30_000);
    const fast = { ...s, queries: s.queries.map((q) => ({ ...q, refresh: { mode: 'every', seconds: 4 } })) } as AppSpec;
    expect(tileEveryMs(fast, tileKpis(fast))).toBe(10_000);
  });

  it('never more than 3 queries at once across every card; nothing while the tab is hidden or a card is off screen', async () => {
    let t = 0;
    let hidden = false;
    const pending: Array<() => void> = [];
    const q = vi.fn(async (): Promise<QueryOutcome> => new Promise((res) => { pending.push(() => res({ ok: true, answer: { columns: [{ name: 'open' }], rows: [[1]] } })); }));
    const sch = new TileScheduler({ query: q, now: () => t, hidden: () => hidden, staggerMs: 0 });
    const handles = Array.from({ length: 6 }, (_, i) => sch.register(`c${i}`, { slug: `a${i}`, version: 1, spec: s }, () => undefined));
    // Off screen: nothing.
    sch.tick();
    expect(q).not.toHaveBeenCalled();
    // Hidden tab: nothing, even when seen.
    hidden = true;
    for (const h of handles) h.seen(true);
    sch.tick();
    expect(q).not.toHaveBeenCalled();
    hidden = false;
    for (let i = 0; i < 6; i += 1) sch.tick();
    await Promise.resolve();
    expect(q.mock.calls.length).toBe(3);
    while (pending.length > 0) { pending.shift()!(); await new Promise((r) => setTimeout(r, 0)); }
    expect(sch.peak).toBeLessThanOrEqual(3);
    expect(q.mock.calls.length).toBeGreaterThan(3);
    // Due again only after its period.
    const before = q.mock.calls.length;
    t = 10_000;
    sch.tick();
    expect(q.mock.calls.length).toBe(before);
  });

  it('the preview reads nothing: it draws the app page\'s last render in this tab, bounded, or no rows at all', async () => {
    resetSnapshots();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const rows = { columns: [{ name: 'open', type: 'integer' }], rows: Array.from({ length: 80 }, (_, i) => [i]), truncated: false, hasMore: false, ms: 1, cachedAt: null, sample: false };
    const inner = { kind: { queries: 'crew', actions: 'crew' }, query: vi.fn(async () => rows), prepare: vi.fn(), run: vi.fn(), viewer: () => ({ email: null, sample: false }) } as never;
    const page = recordingPort('desk', inner);
    await page.query(3, 'open_count', {});
    expect(snapshotAt('desk', 3)).not.toBeNull();
    expect(snapshotAt('desk', 4)).toBeNull();
    const tile = snapshotPort('desk', 3);
    const got = await tile.query(3, 'open_count', {});
    expect('error' in got ? null : got.rows.length).toBe(50);
    expect('error' in got ? null : got.truncated).toBe(true);
    expect(await tile.query(3, 'other', {})).toMatchObject({ error: 'unavailable' });
    expect(await snapshotPort('desk', 4).query(4, 'open_count', {})).toMatchObject({ error: 'unavailable' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a card that is gone sends nothing more and hears nothing back (its queued read is skipped)', async () => {
    const pending: Array<() => void> = [];
    const q = vi.fn(async (): Promise<QueryOutcome> => new Promise((res) => { pending.push(() => res({ ok: true, answer: { columns: [{ name: 'open' }], rows: [[1]] } })); }));
    const sch = new TileScheduler({ query: q, staggerMs: 0, hidden: () => false, maxConcurrent: 1 });
    const heard: string[] = [];
    const a = sch.register('a', { slug: 'a', version: 1, spec: s }, () => heard.push('a'));
    const b = sch.register('b', { slug: 'b', version: 1, spec: s }, () => heard.push('b'));
    a.seen(true);
    b.seen(true);
    sch.tick();
    await Promise.resolve();
    const started = q.mock.calls.length;
    b.dispose();
    a.dispose();
    while (pending.length > 0) { pending.shift()!(); await new Promise((r) => setTimeout(r, 0)); }
    // Nothing queued for a disposed card ran, and no listener heard from a disposed card.
    expect(q.mock.calls.length).toBe(started);
    expect(heard).toStrictEqual([]);
  });

  it('a failed refresh shows no numbers and crew\'s code, never the last number as if live', async () => {
    let fail = false;
    const sch = new TileScheduler({ query: async () => (fail ? { ok: false, code: 'contract_changed' } : { ok: true, answer: { columns: tileKpis(s).map((k) => ({ name: k.column })), rows: [tileKpis(s).map(() => 42)] } }), now: () => (fail ? 60_000 : 0), staggerMs: 0, hidden: () => false });
    const seen: Array<{ code: string | null; ok: boolean[] }> = [];
    const h = sch.register('c', { slug: 'a', version: 1, spec: s }, (st) => seen.push({ code: st.code, ok: st.values.map((v) => v.ok) }));
    h.seen(true);
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]!.code).toBeNull();
    fail = true;
    sch.tick();
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1]).toStrictEqual({ code: 'contract_changed', ok: tileKpis(s).map(() => false) });
  });

  it('on the page: a card on screen shows crew\'s live values and "updated"; one crew refuses shows the code and no number', async () => {
    class SeenIO {
      constructor(private readonly cb: IntersectionObserverCallback) {}
      observe(el: Element): void { this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
      disconnect(): void {}
    }
    vi.stubGlobal('IntersectionObserver', SeenIO);
    const kpis = tileKpis(s);
    const { calls } = mockFetch((path) => {
      if (path === '/health') return { body: { status: 'ok', capabilities: { apps: { query: true, actions: true, turns: true, publish: false, uploads: false, sourceCheck: true } } } };
      if (path === '/apps') return { body: { apps: [{ slug: 'desk', name: 'Desk' }, { slug: 'ops', name: 'Ops' }] } };
      if (path === '/apps/desk' || path === '/apps/ops') return { body: { app: { ...detail(), slug: path.slice(6), name: path.slice(6) } } };
      if (path === '/apps/desk/query') return { body: { columns: kpis.map((k) => ({ name: k.column, type: 'integer' })), rows: [kpis.map(() => 5100)], truncated: false, hasMore: false, ms: 3, cachedAt: null } };
      if (path === '/apps/ops/query') return { status: 409, body: { code: 'not_accepted', error: 'no receipt' } };
      if (path === '/editors') return { body: { editors: [] } };
      if (path === '/projects') return { body: { projects: [{ id: 'p', name: 'Mikes' }] } };
      if (path === '/mcp/servers') return { body: { servers: [], discovered: [] } };
      return null;
    });
    render(<AppsPage navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId('apps-card-kpi-value').length).toBeGreaterThan(0), { timeout: 4000 });
    const desk = screen.getAllByTestId('apps-tile').find((c) => c.getAttribute('data-slug') === 'desk')!;
    const values = [...desk.querySelectorAll('[data-testid="apps-card-kpi-value"]')].map((d) => d.textContent ?? '');
    expect(values).toHaveLength(3);
    expect(values[0]).toMatch(/^5[,.\s ]?100$/u);
    expect(values.every((v) => v !== '—')).toBe(true);
    expect(desk.querySelector('[data-testid="apps-card-updated"]')!.textContent).toMatch(/^updated \d+s ago$/u);
    await waitFor(() => expect(screen.getByTestId('apps-card-code').textContent).toBe('not_accepted'), { timeout: 4000 });
    const ops = screen.getAllByTestId('apps-tile').find((c) => c.getAttribute('data-slug') === 'ops')!;
    expect(ops.querySelectorAll('[data-testid="apps-card-kpi-value"]')).toHaveLength(0);
    // Every read went through crew's query route with the app's version, and the new-app chat is offered.
    expect(calls.filter((c) => c.path.endsWith('/query')).every((c) => (c.body as { version?: unknown }).version === 3)).toBe(true);
    expect(screen.getByTestId('apps-new-chat')).toBeTruthy();
  });
});
