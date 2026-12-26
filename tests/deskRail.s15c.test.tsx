import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

/**
 * THE SIDEBAR, TOP TO BOTTOM (operator 2026-12-21): the wordmark (the link Home) · New · Search · Insights ·
 * Projects + · Repositories + · Apps + · Recents (its heading opens the Jobs page) · Learn · Governance · Behaviors ·
 * Settings · the Nerve Center tile. How the two menus open and the icon rail are sidebarSections.test.tsx's.
 */

vi.mock('../src/hooks/useBoardModel.js', () => ({
  useBoardModel: () => ({ items: [], unfiled: [], loading: false, error: null, failedAt: null }),
}));
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
  apiFetch: () => Promise.resolve({}),
}));

const { SessionRail } = await import('../src/components/desk/SessionRail.js');
const { INSIGHT_PAGES, JOBS_ITEM, LEARN_ITEM, NAV_GROUPS, SETTINGS_ITEM, SIDEBAR_LINKS } = await import('../src/board/navModel.js');
const { useCapabilities } = await import('../src/store/capabilities.js');

const caps = useCapabilities.getState();
beforeEach(() => { window.localStorage.clear(); useCapabilities.setState({ loaded: true, dataSources: true }); });
afterEach(() => { cleanup(); useCapabilities.setState(caps, true); });

const rail = (pathname = '/') => render(<SessionRail runs={[]} needRows={[]} navigate={() => {}} pathname={pathname} />);
const nav = () => screen.getByTestId('session-rail');

describe('the sidebar, top to bottom', () => {
  it('holds the entries in the operator’s order, by his names', () => {
    rail();
    const ids = ['desk-rail-wordmark', 'desk-rail-chat', 'desk-rail-search', 'nav-report', 'nav-projects', 'desk-rail-new-project', 'nav-repos', 'rail-add-repos',
      'nav-apps', 'rail-add-apps', 'rail-all-jobs', 'nav-learn', 'rail-sec-toggle-govern', 'rail-sec-toggle-behaviors', 'rail-workspace-settings', 'desk-rail-nerve'];
    const order = [...nav().querySelectorAll<HTMLElement>('[data-testid]')].map((e) => e.dataset.testid!).filter((id) => ids.includes(id));
    expect(order).toEqual(ids);
    const words = ['desk-rail-chat', 'desk-rail-search', 'nav-report', 'nav-projects', 'nav-repos', 'nav-apps', 'rail-all-jobs', 'nav-learn', 'rail-sec-toggle-govern', 'rail-sec-toggle-behaviors', 'rail-workspace-settings'];
    expect(words.map((id) => screen.getByTestId(id).textContent)).toEqual(['New', 'Search', 'Insights', 'Projects', 'Repositories', 'Apps', 'Recents', 'Learn', 'Governance', 'Behaviors', 'Settings']);
    expect(NAV_GROUPS.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Governance', ['Steering', 'Memory', 'Evaluate', 'Helpers']], ['Behaviors', ['Skills', 'Data sources', 'MCP', 'Plugins', 'Workflows']],
    ]);
    expect(nav().lastElementChild).toContainElement(screen.getByTestId('desk-rail-nerve'));
  });

  it('has one way to start: no New job beside New, and Recents carries no plus', () => {
    rail();
    expect(screen.queryByRole('button', { name: /New job/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'Start or find work' }).querySelectorAll('button')).toHaveLength(2);
    expect(screen.getByTestId('rail-recent').querySelector('[data-testid^="rail-add"], [data-testid="rail-group-new"]')).toBeNull();
  });

  it('the wordmark is the link Home', () => {
    rail();
    const home = screen.getByTestId('desk-rail-wordmark');
    expect(home).toHaveAttribute('href', '/?workspace=desk');
    expect(home).toHaveAccessibleName('Home');
    expect(home).toContainElement(screen.getByTestId('desk-rail-brand'));
  });

  it('every entry links to its page', () => {
    rail();
    for (const i of [...SIDEBAR_LINKS, JOBS_ITEM, LEARN_ITEM, SETTINGS_ITEM]) expect(screen.getByTestId(i.testId)).toHaveAttribute('href', i.path);
    for (const g of NAV_GROUPS) {
      fireEvent.click(screen.getByTestId(`rail-sec-toggle-${g.id}`));
      for (const i of g.items) expect(screen.getByTestId(i.testId)).toHaveAttribute('href', i.path);
    }
    expect(JOBS_ITEM.path).toBe('/jobs');
    expect(SETTINGS_ITEM.path).toBe('/system');
  });

  it('the entries carry the skin contract’s nav-dest marks', () => {
    rail();
    expect([...nav().querySelectorAll('[data-nav-dest]')].map((e) => e.getAttribute('data-nav-dest'))).toEqual(
      ['page:home', 'page:report', 'page:projects', 'page:repos', 'page:apps', 'page:jobs', 'page:learn', 'page:settings', 'watch']);
  });

  it.each([
    ['/', 'desk-rail-wordmark'], ['/needs', 'desk-rail-wordmark'], ['/projects', 'nav-projects'], ['/projects/p1', 'nav-projects'], ['/jobs', 'rail-all-jobs'],
    ['/apps', 'nav-apps'], ['/apps/escalations', 'nav-apps'], ['/repos', 'nav-repos'], ['/repo-detail/r1', 'nav-repos'], ['/report', 'nav-report'], ['/understand', 'nav-report'],
    ['/learn', 'nav-learn'], ['/system', 'rail-workspace-settings'], ['/theme', 'rail-workspace-settings'], ['/build', 'rail-workspace-settings'],
  ])('on %s the current page is %s, and only it', (path, id) => {
    rail(path);
    expect([...nav().querySelectorAll<HTMLElement>('[aria-current]')].map((e) => [e.dataset.testid, e.getAttribute('aria-current')])).toEqual([[id, 'page']]);
  });

  it.each([
    ['/rules/R1', 'govern', 'nav-steering'], ['/steering/proposals', 'govern', 'nav-steering'], ['/memory', 'govern', 'nav-memory'], ['/testing/evals', 'govern', 'nav-evaluate'], ['/agents', 'govern', 'nav-agents'],
    ['/skills', 'behaviors', 'nav-skills'], ['/sources', 'behaviors', 'nav-sources'], ['/mcp/inspect', 'behaviors', 'nav-mcp'], ['/plugins', 'behaviors', 'nav-plugins'], ['/workflows', 'behaviors', 'nav-workflows'],
  ])('on %s its group (%s) is marked, and with the menu open the page %s too', (path, group, id) => {
    rail(path);
    const marks = () => [...nav().querySelectorAll<HTMLElement>('[aria-current]')].map((e) => [e.dataset.testid, e.getAttribute('aria-current')]);
    expect(marks()).toEqual([[`rail-sec-toggle-${group}`, 'true']]);
    fireEvent.click(screen.getByTestId(`rail-sec-toggle-${group}`));
    expect(marks()).toEqual([[`rail-sec-toggle-${group}`, 'true'], [id, 'page']]);
  });

  it('a page that is not in the sidebar marks none (a session; Nerve Center marks its own tile)', () => {
    rail('/s/c1');
    expect(nav().querySelectorAll('.wk-rail-nav-item[aria-current]')).toHaveLength(0);
  });

  it('nothing that redirects is linked: not the retired Testing landing, the /settings overview or an old Desk tab address', () => {
    const hrefs = [...SIDEBAR_LINKS, JOBS_ITEM, LEARN_ITEM, SETTINGS_ITEM, ...INSIGHT_PAGES, ...NAV_GROUPS.flatMap((g) => g.items)].map((d) => d.path);
    for (const old of ['/chats', '/work', '/execute', '/vibe', '/demo', '/testing/campaigns', '/product', '/settings']) expect(hrefs).not.toContain(old);
    expect(hrefs.some((h) => h.includes('?tab='))).toBe(false);
  });
});
