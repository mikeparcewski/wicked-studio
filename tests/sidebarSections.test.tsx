import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionView } from '../src/api/types.js';
import type { NerveState } from '../src/board/nerveCenter.js';

/**
 * THE SIDEBAR'S MENUS AND ICON RAIL (operator 2026-12-21 to 2026-12-23):
 *  1. Governance and Behaviors open a menu beside the sidebar, attached to their row, as the Recents filter does. One
 *     is open at a time; Escape, a click elsewhere and a choice close it. In a phone's drawer it opens in place.
 *  2. The rail folds to its icons, remembered in this browser: the same entries in the same order, the menus beside
 *     it. A click on an empty part unfolds it; an icon opens its page.
 *  3. Nerve Center is one line: its state in its fill, its name and, on hover and focus, its overview; a badge counts
 *     what needs a look.
 */

const RUNS: SessionView[] = Array.from({ length: 3 }, (_, i) => ({
  session: { id: `u${i}`, status: 'completed', title: `Job ${i}`, problem: `Job ${i}`, created_at: 1_789_000_000 - i * 86_400, unit_ix: 0 },
  units: [],
} as unknown as SessionView));

// One stable model (a real board model keeps its arrays while nothing changes), so a re-render alone re-runs no effect.
const MODEL = { items: [], unfiled: RUNS, loading: false, error: null, failedAt: null };
vi.mock('../src/hooks/useBoardModel.js', () => ({ useBoardModel: () => MODEL }));
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
  apiFetch: () => Promise.resolve({}),
}));
let nerve: NerveState = { tone: 'green', read: 'ok', words: 'all clear', attention: [], count: 0 } as unknown as NerveState;
vi.mock('../src/hooks/useNerveState.js', () => ({ useNerveState: () => nerve }));

const { SessionRail, railWidthPx, RAIL_ICONS_PX, SESSION_RAIL_PX } = await import('../src/components/desk/SessionRail.js');
const { SIDEBAR_KEY, parseSidebar, resetSidebar } = await import('../src/store/sidebar.js');
const { RAIL_COLLAPSED_KEY } = await import('../src/hooks/useRailCollapsed.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useLaunchWizard, resetLaunchWizard } = await import('../src/store/launchWizard.js');
const { useChatFlow, resetChatFlow } = await import('../src/store/chatFlow.js');

const caps = useCapabilities.getState();
const stored = (): unknown => JSON.parse(window.localStorage.getItem(SIDEBAR_KEY) ?? 'null');
const save = (v: unknown): void => { window.localStorage.setItem(SIDEBAR_KEY, typeof v === 'string' ? v : JSON.stringify(v)); resetSidebar(); };
const menu = (id: 'govern' | 'behaviors'): HTMLElement => screen.getByTestId(`rail-sec-toggle-${id}`);
const list = (id: string): string[] => [...document.getElementById(`rail-sec-list-${id}`)!.querySelectorAll<HTMLElement>('a')].map((a) => a.dataset.testid!);
const phone = (): void => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })); };

function rail(pathname = '/', navigate = vi.fn()): ReturnType<typeof render> & { navigate: ReturnType<typeof vi.fn> } {
  return { ...render(<SessionRail runs={RUNS} needRows={[]} navigate={navigate} pathname={pathname} />), navigate };
}

beforeEach(() => { window.localStorage.clear(); resetSidebar(); useCapabilities.setState({ loaded: true, dataSources: true }); nerve = { tone: 'green', read: 'ok', words: 'all clear', attention: [], count: 0 } as unknown as NerveState; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useCapabilities.setState(caps, true); resetLaunchWizard(); resetChatFlow(); });

describe('Governance and Behaviors', () => {
  it('each is a real button that names the menu it controls; shut, the menu holds nothing', () => {
    rail('/');
    for (const id of ['govern', 'behaviors'] as const) {
      expect(menu(id).tagName).toBe('BUTTON');
      expect(menu(id)).toHaveAttribute('aria-expanded', 'false');
      const panel = document.getElementById(menu(id).getAttribute('aria-controls')!)!;
      expect(panel).not.toBeVisible();
      expect(panel).toBeEmptyDOMElement();
    }
  });

  it('one is open at a time, and a second press shuts it', () => {
    rail('/');
    fireEvent.click(menu('govern'));
    expect(list('govern')).toEqual(['nav-steering', 'nav-memory', 'nav-evaluate', 'nav-agents']);
    fireEvent.click(menu('behaviors'));
    expect(menu('govern')).toHaveAttribute('aria-expanded', 'false');
    expect(list('behaviors')).toEqual(['nav-skills', 'nav-sources', 'nav-mcp', 'nav-plugins', 'nav-workflows']);
    fireEvent.click(menu('behaviors'));
    expect(menu('behaviors')).toHaveAttribute('aria-expanded', 'false');
  });

  it('works from the keyboard: Enter opens, Tab goes into it, Escape shuts it and returns to the button', async () => {
    const user = userEvent.setup();
    rail('/');
    menu('govern').focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(screen.getByTestId('nav-steering')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(menu('govern')).toHaveAttribute('aria-expanded', 'false');
    expect(menu('govern')).toHaveFocus();
  });

  it('a click elsewhere, leaving it by keyboard, and a choice shut it', async () => {
    const user = userEvent.setup();
    const { navigate } = rail('/');
    fireEvent.click(menu('govern'));
    fireEvent.mouseDown(document.body);
    expect(menu('govern')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu('govern'));
    screen.getByTestId('nav-agents').focus();
    await user.tab(); // Behaviors, still in the foot
    await user.tab();
    await user.tab(); // out of the foot
    expect(menu('govern')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu('govern'));
    fireEvent.click(screen.getByTestId('nav-memory'));
    expect(navigate).toHaveBeenLastCalledWith('/memory');
    expect(menu('govern')).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens beside the sidebar, level with its row, and never past the window’s foot', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [left, top, width, height] = this.classList.contains('wk-rail') ? [0, 0, 236, 800] : this.id === 'rail-sec-govern' ? [10, 500, 216, 34] : this.id === 'rail-sec-behaviors' ? [10, 700, 216, 34] : [0, 0, 0, 0];
      return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    vi.stubGlobal('innerHeight', 800);
    rail('/');
    fireEvent.click(menu('govern'));
    const at = (id: string) => { const s = document.getElementById(`rail-sec-list-${id}`)!.style; return [s.getPropertyValue('--rail-panel-x'), s.getPropertyValue('--rail-panel-y')]; };
    expect(at('govern')).toEqual(['241px', '494px']);
    fireEvent.click(menu('behaviors'));
    expect(at('behaviors')).toEqual(['241px', '590px']);
  });

  it('the plus beside a page starts there, in the project on screen, and shuts the menu', () => {
    useCapabilities.setState({ chatWorkflows: ['workflow-author'] });
    const navigate = vi.fn();
    render(<SessionRail runs={RUNS} needRows={[]} navigate={navigate} pathname="/projects/p-1" ambientProject="p-1" />);
    const add = (id: string): void => { fireEvent.click(menu('behaviors')); fireEvent.click(screen.getByTestId(`rail-add-${id}`)); };
    for (const [id, path] of [['skills', '/skills?new=1'], ['sources', '/sources?new=1'], ['mcp', '/mcp?new=1&project=p-1']] as const) {
      add(id);
      expect(navigate).toHaveBeenLastCalledWith(path);
      expect(menu('behaviors')).toHaveAttribute('aria-expanded', 'false');
    }
    add('plugins');
    expect(useLaunchWizard.getState()).toMatchObject({ open: true, draft: { workflowId: 'editor-plugin', projectId: 'p-1' } });
    add('workflows');
    expect(useChatFlow.getState().fresh[useChatFlow.getState().request!.chatId]).toMatchObject({ projectId: 'p-1' });
    fireEvent.click(menu('behaviors'));
    // MCP and Plugins can start a job: their links keep the project on screen.
    expect(screen.getByTestId('nav-mcp')).toHaveAttribute('href', '/mcp?project=p-1');
    expect(screen.getByTestId('nav-skills')).toHaveAttribute('href', '/skills');
  });

  it('a crew that cannot write a workflow in chat gets no plus beside Workflows', () => {
    useCapabilities.setState({ chatWorkflows: [] });
    rail('/');
    fireEvent.click(menu('behaviors'));
    expect(screen.getByTestId('nav-workflows')).toBeInTheDocument();
    expect(screen.queryByTestId('rail-add-workflows')).toBeNull();
  });
});

describe('the icon rail', () => {
  it('folds from the fold control, is remembered, and the shell lays it out narrower', () => {
    rail('/');
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'full');
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'icons');
    expect(screen.getByTestId('session-rail').style.width).toBe(`${RAIL_ICONS_PX}px`);
    expect(stored()).toEqual({ icons: true });
    expect(railWidthPx(true, false)).toBe(RAIL_ICONS_PX);
    expect(railWidthPx(true, true)).toBe(SESSION_RAIL_PX);
    // Focus stays on the fold control, in its new place.
    expect(screen.getByTestId('rail-fold')).toHaveFocus();
    expect(screen.getByTestId('rail-fold')).toHaveAccessibleName('Expand the sidebar');
  });

  it('shows the same entries in the same order, each an icon with a name and a tooltip', () => {
    save({ icons: true });
    rail('/');
    const marked = [...screen.getByTestId('session-rail').querySelectorAll<HTMLElement>('[data-rail-heading]')];
    expect(marked.map((e) => e.dataset.railHeading)).toEqual(['report', 'projects', 'repos', 'apps', 'recent', 'learn', 'govern', 'behaviors', 'settings', 'watch']);
    for (const el of [screen.getByTestId('desk-rail-chat'), screen.getByTestId('desk-rail-search'), ...marked]) {
      expect(el).toHaveAccessibleName(/\S/u);
      expect(el.querySelector('svg')).not.toBeNull();
      if (el.dataset.railHeading === 'watch') continue; // its overview is its tooltip
      expect(el.title).not.toBe('');
      expect((el.textContent ?? '').trim()).toBe('');
    }
  });

  it('an icon opens its page, and the rail stays folded', () => {
    save({ icons: true });
    const { navigate } = rail('/');
    for (const [tid, path] of [['desk-rail-wordmark', '/?workspace=desk'], ['nav-report', '/report'], ['nav-projects', '/projects'], ['nav-repos', '/repos'], ['nav-apps', '/apps'],
      ['rail-all-jobs', '/jobs'], ['nav-learn', '/learn'], ['rail-workspace-settings', '/system'], ['desk-rail-nerve', '/watch']] as const) {
      fireEvent.click(screen.getByTestId(tid));
      expect(navigate).toHaveBeenLastCalledWith(path);
    }
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'icons');
  });

  it('a menu opens beside it with its pages in words, and a click in it does not unfold the rail', () => {
    save({ icons: true });
    rail('/memory');
    expect(menu('govern')).toHaveAttribute('aria-current', 'true');
    fireEvent.click(menu('govern'));
    expect(screen.getByTestId('nav-memory')).toHaveTextContent(/^Memory$/);
    expect(screen.getByTestId('nav-memory')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(document.getElementById('rail-sec-list-govern')!);
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'icons');
  });

  it('a click on an empty part unfolds it, and so does the expand control', () => {
    save({ icons: true });
    rail('/');
    fireEvent.click(screen.getByTestId('rail-icons'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'full');
    expect(stored()).toEqual({ icons: false });
    fireEvent.click(screen.getByTestId('rail-fold'));
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'full');
    expect(screen.getByTestId('rail-fold')).toHaveFocus();
  });

  it('unfolding a rail that started folded still watches the list for more below (codex r1)', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? 600 : 0; });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? 200 : 0; });
    save({ icons: true });
    rail('/');
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail').querySelector('.wk-rail-groups')).toHaveAttribute('data-more-below', 'true');
  });

  it('a phone keeps its full drawer even when the rail was folded on a desktop, and a menu opens there in place', () => {
    phone();
    const seen = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    save({ icons: true });
    rail('/');
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'full');
    expect(screen.queryByTestId('rail-fold')).toBeNull();
    fireEvent.click(menu('behaviors'));
    expect(menu('behaviors')).toHaveFocus();
    expect(seen).toHaveBeenCalled();
    expect(document.getElementById('rail-sec-list-behaviors')!.style.getPropertyValue('--rail-panel-x')).toBe('');
  });
});

describe('Nerve Center, one line', () => {
  it.each([
    ['green', 'fresh', 'all clear', 'nothing needs you', 0],
    ['yellow', 'fresh', 'disk low', 'needs a look', 1],
    ['red', 'fresh', 'gateway down', 'work is blocked', 3],
    ['yellow', 'failed', "can't reach crew", 'needs a look', 0],
    ['yellow', 'fresh', 'live updates paused', 'needs a look', 0],
  ] as const)('%s (%s): its fill, its name, its overview, and a badge only when there is something to count', (tone, read, words, said, count) => {
    nerve = { tone, read, words, attention: [], count } as unknown as NerveState;
    for (const folded of [false, true]) {
      save({ icons: folded });
      rail('/');
      const tile = screen.getByTestId('desk-rail-nerve');
      expect(tile.classList.contains('wk-nc-tile--icon')).toBe(folded);
      expect(tile).toHaveAttribute('data-tone', tone);
      expect(tile).toHaveAccessibleName(`Nerve Center: ${words} — ${said}`);
      expect(tile.querySelector('.wk-nc-name')?.textContent ?? null).toBe(folded ? null : 'Nerve Center');
      expect(screen.getByTestId('nerve-center-overview')).toContainElement(screen.getByTestId('nerve-center-words'));
      expect(screen.getByTestId('nerve-center-words')).toHaveTextContent(words);
      expect(screen.queryByTestId('nerve-center-badge')?.textContent ?? null).toBe(count > 0 ? String(count) : null);
      // Colour is not the only signal: with nothing to count, the light is a warning sign.
      expect(screen.getByTestId('nerve-center-light').querySelector('.lucide-triangle-alert') !== null).toBe(tone !== 'green' && count === 0);
      cleanup();
    }
  });

  it('counts nothing before crew has answered', () => {
    nerve = { tone: 'yellow', read: 'checking', words: 'checking…', attention: [], count: 0 } as unknown as NerveState;
    rail('/');
    expect(screen.queryByTestId('nerve-center-badge')).toBeNull();
    expect(screen.getByTestId('nerve-center-light').querySelector('.lucide-triangle-alert')).toBeNull();
  });
});

describe('a project folded in Recents (a crew without the chat)', () => {
  const at = (pathname: string) => <SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname={pathname} />;
  const toggle = (): HTMLElement => screen.getByTestId('rail-group-toggle');
  const saved = (): unknown => JSON.parse(window.localStorage.getItem(RAIL_COLLAPSED_KEY)!);
  beforeEach(() => {
    useCapabilities.setState({ chatList: false, chatJobProposals: false, workflowCatalogV2: false });
    window.localStorage.setItem(RAIL_COLLAPSED_KEY, JSON.stringify(['']));
  });

  it('opens for the view when it holds the session on screen; shutting it holds there, unsaved (codex r1)', () => {
    const { rerender } = render(at('/s/run%3Au1'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('rail-session').find((r) => r.getAttribute('href') === '/s/run%3Au1')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(saved()).toEqual(['']);
    // Another session in it opens it again for its view; a page outside Recents leaves the saved fold alone.
    rerender(at('/s/run%3Au2'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    rerender(at('/jobs'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(saved()).toEqual(['']);
  });

  it('coming back to a session starts over: what you shut there opens again for the view (codex r2)', () => {
    const { rerender } = render(at('/s/run%3Au1'));
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    rerender(at('/s/run%3Au2'));
    rerender(at('/s/run%3Au1'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(saved()).toEqual(['']);
  });

  it('shutting a project opened for the view re-measures the fade (codex r2)', () => {
    // The list overflows only while a session row is in it.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('wk-rail-groups') ? (this.querySelector('[data-testid="rail-session"]') ? 600 : 100) : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? 200 : 0; });
    render(at('/s/run%3Au1'));
    const scroller = screen.getByTestId('session-rail').querySelector('.wk-rail-groups')!;
    expect(scroller).toHaveAttribute('data-more-below', 'true');
    fireEvent.click(toggle());
    expect(scroller).toHaveAttribute('data-more-below', 'false');
  });
});

describe('studio.sidebar.v1, read', () => {
  it('keeps the fold, only when it is true, and drops the open headings an earlier sidebar saved', () => {
    expect(parseSidebar('{"open":["govern","insight"],"icons":true}')).toEqual({ icons: true });
    for (const raw of [null, '', 'nope', '[]', '{"icons":"yes"}', '{"open":["work"]}']) expect(parseSidebar(raw)).toEqual({ icons: false });
    save({ open: ['work', 'govern'], icons: true });
    rail('/');
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(stored()).toEqual({ icons: false });
  });

  it('storage that throws falls back, and folding still works for the page', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    resetSidebar();
    rail('/');
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'icons');
  });
});

describe('the list fade keeps one ResizeObserver per list (studio#970)', () => {
  // WebKit reported "ResizeObserver loop completed with undelivered notifications" on the desk app page: the rail
  // made a new observer on every change, and each new one's first observation could land mid-delivery.
  class FakeObserver {
    static made: FakeObserver[] = [];
    readonly observed: Element[] = [];
    disconnects = 0;
    constructor(private readonly cb: ResizeObserverCallback) { FakeObserver.made.push(this); }
    observe(el: Element): void { this.observed.push(el); }
    unobserve(): void {}
    disconnect(): void { this.disconnects += 1; }
    deliver(): void { this.cb([], this as unknown as ResizeObserver); }
  }
  const scroller = (): Element => screen.getByTestId('session-rail').querySelector('.wk-rail-groups')!;
  beforeEach(() => { FakeObserver.made = []; vi.stubGlobal('ResizeObserver', FakeObserver); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is made once and survives a page and a content change, and its delivery still measures', () => {
    let height = 100;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? height : 0; });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? 200 : 0; });
    const { rerender } = rail('/');
    const first = scroller();
    expect(FakeObserver.made).toHaveLength(1);
    expect(FakeObserver.made[0]!.observed).toEqual([first]);
    rerender(<SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname="/agents" />); // the page changes
    rerender(<SessionRail runs={RUNS} needRows={[{ key: 'fail:u0', kind: 'failed-run', severity: 100, stakes: 1, subject: 'x', text: 'Run failed', tone: 'fail', at: 1, subjectPath: '/', action: { kind: 'open', path: '/', label: 'Open' } }] as never} navigate={() => {}} pathname="/agents" />); // a need on a run: the rail's groups change
    expect(scroller()).toBe(first);
    expect(FakeObserver.made).toHaveLength(1);
    expect(FakeObserver.made[0]!.disconnects).toBe(0);
    expect(first).toHaveAttribute('data-more-below', 'false');
    height = 600; // the list grew past its box: the same observer's delivery marks more below
    act(() => { FakeObserver.made[0]!.deliver(); });
    expect(first).toHaveAttribute('data-more-below', 'true');
  });

  it('a content change re-measures without a new observer', () => {
    let height = 600;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? height : 0; });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('wk-rail-groups') ? 200 : 0; });
    const { rerender } = rail('/');
    expect(scroller()).toHaveAttribute('data-more-below', 'true');
    height = 100;
    rerender(<SessionRail runs={RUNS} needRows={[]} navigate={() => {}} pathname="/agents" />);
    expect(scroller()).toHaveAttribute('data-more-below', 'false');
    expect(FakeObserver.made).toHaveLength(1);
  });

  it('folding to icons drops the observer, and unfolding makes exactly one for the new list', () => {
    rail('/');
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'icons');
    expect(FakeObserver.made).toHaveLength(1);
    expect(FakeObserver.made[0]!.disconnects).toBe(1);
    fireEvent.click(screen.getByTestId('rail-fold'));
    expect(screen.getByTestId('session-rail')).toHaveAttribute('data-rail', 'full');
    expect(FakeObserver.made).toHaveLength(2);
    expect(FakeObserver.made[1]!.observed).toEqual([scroller()]);
    expect(FakeObserver.made[1]!.disconnects).toBe(0);
  });

  it('unmounting the rail disconnects its observer', () => {
    const { unmount } = rail('/');
    unmount();
    expect(FakeObserver.made).toHaveLength(1);
    expect(FakeObserver.made[0]!.disconnects).toBe(1);
  });
});
