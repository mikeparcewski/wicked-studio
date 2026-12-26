import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { SessionView } from '../src/api/types.js';

/**
 * The calm rail (studio-rail-clean): one-line titles with the full words in the hover title, a fold
 * per group that this viewer's browser remembers (and that survives storage failing), the folded
 * group's needs-you count. On a crew that cannot serve the chat the groups sit under RECENTS, at most five sessions
 * between them, then how many more are on the Jobs page; on one that can, Recents is the workspace's own activity.
 */

const RUNS: SessionView[] = Array.from({ length: 8 }, (_, i) => ({
  session: { id: `u${i}`, status: i === 0 ? 'failed' : 'completed', title: i < 2 ? 'Twin job' : `Job ${i}`, problem: `Job ${i} and all the long words after it`, created_at: 1_789_000_000 - i * 86_400, unit_ix: 0 },
  units: [],
} as unknown as SessionView));

vi.mock('../src/hooks/useBoardModel.js', () => ({
  useBoardModel: () => ({ items: [], unfiled: RUNS, loading: false, error: null, failedAt: null }),
}));
// The badge's settle timing is useSettledNeeds' own suite; here it has settled on the rows given.
let settledPhase: 'complete' | 'partial' = 'complete';
vi.mock('../src/hooks/useNeedsRows.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/hooks/useNeedsRows.js')>()),
  useSettledNeeds: (rows: readonly unknown[]) => ({ phase: settledPhase, count: rows.length, missing: [] }),
}));
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
  apiFetch: () => Promise.resolve({}),
}));

const { SessionRail } = await import('../src/components/desk/SessionRail.js');
const { RAIL_COLLAPSED_KEY, readRailCollapsed } = await import('../src/hooks/useRailCollapsed.js');

const NEED = [{ key: 'fail:u0', kind: 'failed-run', severity: 100, stakes: 1, subject: 'x', text: 'Run failed', tone: 'fail', at: 1, subjectPath: '/', action: { kind: 'open', path: '/', label: 'Open' } }];

function rail(): ReturnType<typeof render> {
  return render(<SessionRail runs={RUNS} needRows={NEED as never} navigate={() => {}} pathname="/" />);
}
const group = (): HTMLElement => screen.getByTestId('rail-group');
const { useSearchModal } = await import('../src/store/searchModal.js');
const { freshChat, resetChatFlow, takePendingSend, useChatFlow } = await import('../src/store/chatFlow.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useProjectsStore } = await import('../src/store/projects.js');

beforeEach(() => { window.localStorage.clear(); settledPhase = 'complete'; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); resetChatFlow(); });

describe('rows', () => {
  it('show the short title on one line, the full words in the hover title, and a tag on twins', () => {
    rail();
    const rows = within(group()).getAllByTestId('rail-session');
    const first = rows.find((r) => r.dataset.runId === 'u0')!;
    expect(first.querySelector('.wk-rail-session-title')).toHaveTextContent(/^Twin job$/);
    expect(first.getAttribute('title')).toContain('Job 0 and all the long words after it');
    expect(first.getAttribute('aria-label')).toMatch(/Failed · .*1 thing needs you/);
    expect(first.dataset.status).toBe('Failed');
    expect(within(first).getByTestId('rail-session-dot').dataset.tone).toBe('fail');
    const tags = rows.filter((r) => r.querySelector('.wk-rail-session-title')!.textContent === 'Twin job')
      .map((r) => within(r).getByTestId('rail-session-tag').textContent);
    expect(new Set(tags).size).toBe(2);
    expect(rows.filter((r) => r.querySelector('[data-testid="rail-session-tag"]') === null)).toHaveLength(rows.length - 2);
  });
});

describe('Recents: at most five, then how many more', () => {
  it('shows five of the eight, the one that needs you among them, then how many more are on the Jobs page', () => {
    rail();
    const rows = within(group()).getAllByTestId('rail-session');
    expect(rows).toHaveLength(5);
    expect(rows.some((r) => r.dataset.runId === 'u0')).toBe(true);
    const more = screen.getByTestId('rail-recent-hidden');
    expect(more).toHaveAttribute('href', '/jobs');
    expect(more).toHaveTextContent(/^3 more in Jobs$/);
    expect(screen.queryByTestId('rail-group-more')).toBeNull();
  });

  it('its heading opens the Jobs page, below the links; without the chat there is no filter', () => {
    const navigate = vi.fn();
    render(<SessionRail runs={RUNS} needRows={[]} navigate={navigate} pathname="/" />);
    const jobs = within(screen.getByTestId('rail-recent')).getByRole('link', { name: 'Recents' });
    expect(jobs).toHaveAttribute('href', '/jobs');
    expect(screen.getByTestId('rail-nav').compareDocumentPosition(jobs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(jobs);
    expect(navigate).toHaveBeenLastCalledWith('/jobs');
    expect(screen.queryByTestId('rail-recent-filter')).toBeNull();
  });
});

describe('Recents on a crew that serves the chat', () => {
  const caps = useCapabilities.getState();
  beforeEach(() => { useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true }); });
  afterEach(() => { cleanup(); useCapabilities.setState(caps, true); });

  it('shows the past week, then combines keyword, state and time, apart from Search', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_789_000_300_000);
    rail();
    expect(screen.getAllByTestId('rail-session')).toHaveLength(7);
    expect(within(screen.getByTestId('rail-recent')).getByRole('status')).toHaveTextContent('Last 7 days');
    fireEvent.click(screen.getByRole('button', { name: 'Filter recents' }));
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '30 days' }));
    expect(screen.getAllByTestId('rail-session')).toHaveLength(8);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by keyword' }), { target: { value: 'tWiN' } });
    expect(screen.getAllByTestId('rail-session')).toHaveLength(2);
    fireEvent.click(screen.getByRole('radio', { name: 'Active' }));
    expect(screen.queryAllByTestId('rail-session')).toHaveLength(0);
    fireEvent.click(screen.getByRole('radio', { name: 'Finished' }));
    expect(screen.getAllByTestId('rail-session')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(screen.getAllByTestId('rail-session')).toHaveLength(7);
  });

  it('the filter and a menu are never open together', () => {
    rail();
    const filter = screen.getByTestId('rail-recent-filter');
    fireEvent.click(filter);
    expect(screen.getByRole('searchbox', { name: 'Filter by keyword' })).toHaveFocus();
    fireEvent.click(screen.getByTestId('rail-sec-toggle-govern'));
    expect(filter).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('rail-sec-toggle-govern')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('folding a group', () => {
  it('hides its rows, keeps its needs-you count on the header, and is remembered for this viewer', () => {
    const { unmount } = rail();
    const toggle = screen.getByTestId('rail-group-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', expect.stringMatching(/^rail-group-list-/));
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(group()).queryAllByTestId('rail-session')).toHaveLength(0);
    expect(within(toggle).getByTestId('rail-group-needs')).toHaveTextContent('1');
    expect(within(toggle).getByTestId('rail-group-needs')).toHaveAttribute('aria-label', '1 thing needs you');
    expect(JSON.parse(window.localStorage.getItem(RAIL_COLLAPSED_KEY)!)).toEqual(['']);
    unmount();
    rail();
    expect(screen.getByTestId('rail-group-toggle')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByTestId('rail-group-toggle'));
    expect(within(group()).getAllByTestId('rail-session')).toHaveLength(5);
    expect(JSON.parse(window.localStorage.getItem(RAIL_COLLAPSED_KEY)!)).toEqual([]);
  });

  it('storage that throws or holds junk means nothing folded, and folding still works for the page', () => {
    window.localStorage.setItem(RAIL_COLLAPSED_KEY, '{not json');
    expect(readRailCollapsed().size).toBe(0);
    window.localStorage.setItem(RAIL_COLLAPSED_KEY, JSON.stringify(['a', 3, null]));
    expect([...readRailCollapsed()]).toEqual(['a']);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    rail();
    const toggle = screen.getByTestId('rail-group-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    act(() => { fireEvent.click(toggle); });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('the top of the rail (operator IA 2026-10-13)', () => {
  it('the wordmark is the one link to the Desk, named "Home"; the needs-you badge rides it as its description (operator 2026-10-27)', () => {
    rail();
    const home = screen.getByTestId('desk-rail-wordmark');
    expect(home.tagName).toBe('A');
    expect(home).toHaveAttribute('href', '/?workspace=desk');
    expect(home).toHaveAttribute('aria-current', 'page');
    expect(home).toHaveAccessibleName('Home');
    expect(home).toHaveAccessibleDescription('1 thing needs a look');
    expect(within(home).getByTestId('desk-rail-badge')).toHaveTextContent('1');
    expect(within(within(home).getByTestId('desk-rail-brand')).getByRole('img', { name: 'Wicked Studio' })).toBeInTheDocument();
    expect(screen.getByTestId('session-rail').querySelectorAll('a[href="/?workspace=desk"]')).toHaveLength(1);
    expect(screen.queryByTestId('desk-rail-home')).toBeNull();
  });

  it('a partial count waits for all inputs', () => {
    settledPhase = 'partial';
    render(<SessionRail runs={RUNS} needRows={[...NEED, { ...NEED[0]!, key: 'fail:u1' }] as never} navigate={() => {}} pathname="/" />);
    expect(screen.queryByTestId('desk-rail-badge')).toBeNull();
    expect(screen.getByTestId('desk-rail-wordmark')).not.toHaveAttribute('aria-describedby');
  });

  it('with nothing waiting the wordmark is just "Home" and carries no badge', () => {
    render(<SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname="/" />);
    expect(screen.getByTestId('desk-rail-wordmark')).toHaveAccessibleName('Home');
    expect(screen.getByTestId('desk-rail-wordmark')).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByTestId('desk-rail-badge')).toBeNull();
  });

  it('pressing the wordmark goes Home', () => {
    const navigate = vi.fn();
    render(<SessionRail runs={RUNS} needRows={[]} navigate={navigate} pathname="/jobs" />);
    const home = screen.getByTestId('desk-rail-wordmark');
    expect(home).not.toHaveAttribute('aria-current');
    fireEvent.click(home);
    expect(navigate).toHaveBeenCalledWith('/?workspace=desk');
  });

  it('New and Search sit under the wordmark, in words; the plus beside Projects opens New project outside the rail', () => {
    rail();
    const row = screen.getByTestId('desk-rail-actions');
    expect(row.previousElementSibling).toContainElement(screen.getByTestId('desk-rail-wordmark'));
    expect(within(row).getAllByRole('button').map((b) => [b.dataset.testid, b.textContent])).toEqual([['desk-rail-chat', 'New'], ['desk-rail-search', 'Search']]);
    expect(screen.getByTestId('desk-rail-search')).toHaveAccessibleName('Search');
    expect(screen.getByTestId('desk-rail-search').title).toMatch(/K\)$/);
    expect(screen.getByTestId('desk-rail-search')).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    expect(screen.getByTestId('desk-rail-chat')).toHaveAccessibleName('New chat');
    const btn = screen.getByTestId('desk-rail-new-project');
    expect(btn).toHaveAccessibleName('New project');
    fireEvent.click(btn);
    const modal = screen.getByTestId('new-project-modal');
    expect(screen.getByTestId('session-rail').contains(modal)).toBe(false);
    fireEvent.click(screen.getByTestId('new-project-close'));
    expect(screen.queryByTestId('new-project-modal')).toBeNull();
  });
});

describe('New and Search work from any page, in the project on screen', () => {
  it('Search opens the one search modal; New starts in the project on screen and says so', () => {
    useProjectsStore.setState({ projects: [{ id: 'p-up', name: 'upload-endpoint', description: null, status: 'active', scope: 'project:p-up', created_at: 1, updated_at: 1 }] });
    render(<SessionRail runs={RUNS} needRows={NEED as never} navigate={() => {}} pathname="/projects/p-up" ambientProject="p-up" />);
    const before = useSearchModal.getState().request?.nonce ?? 0;
    fireEvent.click(screen.getByTestId('desk-rail-search'));
    expect(useSearchModal.getState().request).toEqual({ nonce: before + 1, seed: '' });
    expect(screen.getByTestId('desk-rail-chat')).toHaveAccessibleName('New chat in upload-endpoint');
    fireEvent.click(screen.getByTestId('desk-rail-chat'));
    expect(freshChat(useChatFlow.getState().request!.chatId)).toEqual({ projectId: 'p-up' });
  });

  it('New chat always starts an unsent chat of its own: there is no hidden chat window to bring back', () => {
    render(<SessionRail runs={RUNS} needRows={NEED as never} navigate={() => {}} pathname="/" />);
    expect(screen.getByTestId('desk-rail-chat')).toHaveAccessibleName('New chat');
    fireEvent.click(screen.getByTestId('desk-rail-chat'));
    const first = useChatFlow.getState().request!.chatId;
    fireEvent.click(screen.getByTestId('desk-rail-chat'));
    expect(useChatFlow.getState().request!.chatId).not.toBe(first);
    expect(freshChat(first)).toEqual({ projectId: null });
    expect(takePendingSend(first)).toBe(false);
  });

  it('marks the conversation on screen in Recent, and Home only on the Desk', () => {
    const before = RUNS[0]!.session;
    RUNS[0]!.session = { ...before, chat_id: 'c-here' } as never;
    useCapabilities.setState({ runChatId: true });
    const view = render(<SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname="/" search="?workspace=chat&conversation=c-here" />);
    expect(screen.getByTestId('desk-rail-wordmark')).not.toHaveAttribute('aria-current');
    expect(view.container.querySelector('a[href*="conversation=c-here"]')).toHaveAttribute('aria-current', 'page');
    view.rerender(<SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname="/" search="?workspace=desk" />);
    expect(screen.getByTestId('desk-rail-wordmark')).toHaveAttribute('aria-current', 'page');
    RUNS[0]!.session = before;
    useCapabilities.setState({ runChatId: false });
  });

  it('the Unfiled bucket is not a project to start in', () => {
    render(<SessionRail runs={RUNS} needRows={NEED as never} navigate={() => {}} pathname="/projects/default" ambientProject="default" />);
    expect(screen.getByTestId('desk-rail-chat')).toHaveAccessibleName('New chat');
    fireEvent.click(screen.getByTestId('desk-rail-chat'));
    expect(freshChat(useChatFlow.getState().request!.chatId)).toEqual({ projectId: null });
  });
});

it('slice C: header badge shares Nerve Center wording and withholds partial counts', () => {
  const p = { runs: RUNS, needRows: [...NEED, { ...NEED[0]!, key: 'fail:u1' }] as never, navigate: () => {}, pathname: '/' };
  settledPhase = 'partial';
  const view = render(<SessionRail {...p} />);
  expect(screen.queryByTestId('desk-rail-badge')).toBeNull();
  settledPhase = 'complete';
  view.rerender(<SessionRail {...p} />);
  expect(screen.getByTestId('desk-rail-wordmark')).toHaveAccessibleDescription('2 things need a look');
  expect(screen.getByTestId('desk-rail-badge')).toHaveTextContent('2');
});

describe('the shortcuts beside a page', () => {
  it('Add a repository and Create an app keep the project on screen', () => {
    const navigate = vi.fn();
    render(<SessionRail runs={[]} needRows={[]} navigate={navigate} pathname="/projects/p-up" ambientProject="p-up" />);
    fireEvent.click(screen.getByTestId('rail-add-repos'));
    expect(navigate).toHaveBeenLastCalledWith('/repos/new?project=p-up');
    fireEvent.click(screen.getByRole('button', { name: 'Create an app' }));
    expect(navigate).toHaveBeenLastCalledWith('/apps?new=1&project=p-up');
  });
});
