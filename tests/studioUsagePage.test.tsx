/** Studio usage: off until a person turns it on, off at once, and never a word a person typed. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import inventory from '../testid-inventory.json';
import { UsageLink, USAGE_PATH } from '../src/components/report/UsageLink.js';
import { UsagePage } from '../src/components/report/UsagePage.js';
import { DESK_TABS } from '../src/components/desk/DeskV2.js';
import { parseRoute } from '../src/hooks/useRoute.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { makeUsageCatalog, views } from '../src/usage/catalog.js';
import { flushUsage, PREFERENCE, setAllowed, setUsagePerson, usageCollector } from '../src/usage/collector.js';
import type { StudioUsageBatch } from '../src/usage/types.js';
import { describeVisit, usageCatalog, useStudioUsage, useUsageAccess, type HomeView } from '../src/usage/useStudioUsage.js';

type Who = { actor: { id: string; kind: string; trust: string }; authMode: string };
const LOCAL: Who = { actor: { id: 'local', kind: 'human', trust: 'admin' }, authMode: 'off' };
const person = (id: string, trust = 'operator', kind = 'human'): Who => ({ actor: { id, kind, trust }, authMode: 'required' });
const SECRETS = ['typed words', 'Private project', 'private-repo', 'Sam Person'];

let who: Who | null;
let calls: { method: string; path: string; body: string; signal: AbortSignal | null | undefined }[];
let answer: number;
let observers: { cb: IntersectionObserverCallback; seen: Set<Element> }[];
const posts = (): typeof calls => calls.filter((c) => c.method === 'POST');
const events = (): StudioUsageBatch['events'] => posts().flatMap((c) => (JSON.parse(c.body) as StudioUsageBatch).events);
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Every watched element comes on screen. */
function showAll(): void {
  for (const o of observers) {
    o.cb([...o.seen].map((target) => ({ target, isIntersecting: true, intersectionRect: { width: 10, height: 10 } } as unknown as IntersectionObserverEntry)), {} as IntersectionObserver);
  }
}

// The list is a chunk of its own: loaded once here, so no test waits for it.
beforeAll(async () => { await usageCatalog(); });
beforeEach(() => {
  who = LOCAL; calls = []; answer = 200; observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    private readonly me: (typeof observers)[number];
    constructor(cb: IntersectionObserverCallback) { this.me = { cb, seen: new Set() }; observers.push(this.me); }
    observe(e: Element): void { this.me.seen.add(e); }
    unobserve(e: Element): void { this.me.seen.delete(e); }
    disconnect(): void { this.me.seen.clear(); }
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://studio.local').pathname.replace('/api/v1', '');
    calls.push({ method: init?.method ?? 'GET', path, body: String(init?.body ?? ''), signal: init?.signal });
    if (path === '/whoami') return who === null ? json(500, { error: 'x' }) : json(200, who);
    if (path === '/insights/usage' && init?.method === 'POST') return json(answer, {});
    if (path === '/insights/usage') return json(200, { today: '2026-12-22', retentionDays: 30, dropped: 0, traffic: 'browser', rows: [
      { date: '2026-12-22', kind: 'shown', view: 'conversation', component: 'HelperPicker', count: 4 },
      { date: '2026-12-22', kind: 'used', view: 'conversation', component: 'HelperPicker', count: 1 },
      { date: '2026-12-22', kind: 'shown', view: 'conversation', component: 'SidebarHelpers', count: 2 },
    ] });
    return json(404, { error: 'x' });
  }));
  useCapabilities.setState({ loaded: true, studioUsage: true });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  setAllowed(false);
  localStorage.removeItem(PREFERENCE);
  setUsagePerson(null);
  useUsageAccess.setState({ state: 'unknown', accounts: false });
  useCapabilities.setState({ loaded: false, studioUsage: false });
  vi.unstubAllGlobals();
});

const at = (path: string): Parameters<typeof useStudioUsage>[0] => {
  const u = new URL(path, 'http://studio.local');
  return { ...parseRoute(u.pathname), pathname: u.pathname, search: u.search };
};
function App({ path = '/jobs', home = 'chat' as HomeView }): React.ReactElement {
  useStudioUsage(at(path), home, 'detail');
  return <>
    <a data-testid="nav-agents" href="#x">Sam Person</a>
    <div data-testid="private-repo" aria-label="Private project">
      <textarea data-testid="session-composer-send" aria-label="Message" />
    </div>
  </>;
}
const settle = async (): Promise<void> => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 15)); await flushUsage(); }); };

describe('while counting is off', () => {
  it('asks nothing, watches nothing, records nothing and sends nothing', async () => {
    const view = render(<App />);
    fireEvent.click(screen.getByTestId('nav-agents'));
    fireEvent.input(screen.getByLabelText('Message'), { target: { value: 'typed words' } });
    view.rerender(<App path="/projects" />);
    await settle();
    expect(observers).toHaveLength(0);
    expect(calls).toEqual([]);
  });
  it('drops what was waiting, breaks off what is on its way and stays silent after it is turned off', async () => {
    setAllowed(true);
    const never = vi.fn((_: string, init: RequestInit) => new Promise<Response>((_ok, no) => { init.signal?.addEventListener('abort', () => no(new Error('stopped'))); }));
    vi.stubGlobal('fetch', never);
    const c = usageCollector(makeUsageCatalog(inventory));
    try {
      c.enter({ view: 'jobs' });
      const flying = flushUsage();
      expect(never).toHaveBeenCalledTimes(1);
      c.enter({ view: 'projects' }); // waiting
      setAllowed(false);
      await flying;
      expect(never.mock.calls[0]![1].signal?.aborted).toBe(true);
      // Even on again at once, nothing from before comes back.
      setAllowed(true);
      await flushUsage();
      expect(never).toHaveBeenCalledTimes(1);
    } finally { c.dispose(); }
  });
  it('stops although the browser cannot save the choice', async () => {
    setAllowed(true);
    render(<App />);
    await settle();
    const before = posts().length;
    expect(before).toBeGreaterThan(0);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    act(() => { expect(setAllowed(false)).toBe(false); });
    showAll();
    fireEvent.click(screen.getByTestId('nav-agents'));
    await settle();
    expect(posts()).toHaveLength(before);
  });
});

describe('while counting is on', () => {
  it('sends only Studio’s own names, never typed text or a name from the page', async () => {
    setAllowed(true);
    render(<App path="/projects/private-repo?tab=runs&q=typed%20words" />);
    await settle();
    showAll();
    fireEvent.click(screen.getByTestId('nav-agents'));
    fireEvent.input(screen.getByLabelText('Message'), { target: { value: 'typed words' } });
    await settle();
    expect(events()).toEqual(expect.arrayContaining([
      { kind: 'view', view: 'project.runs', entry: 'direct' },
      { kind: 'shown', view: 'project.runs', component: 'SidebarHelpers' },
      { kind: 'used', view: 'project.runs', component: 'SidebarHelpers' },
      { kind: 'used', view: 'project.runs', component: 'SendMessage' },
    ]));
    const c = await usageCatalog();
    for (const e of events()) {
      expect(c.views).toContain(e.view);
      if ('component' in e) expect(c.components).toContain(e.component);
    }
    for (const secret of SECRETS) expect(JSON.stringify(posts())).not.toContain(secret);
  });
  it.each([['a read-only account', person('sam', 'observer')], ['a program', person('bot', 'admin', 'agent')], ['an unread answer', null]])(
    'counts nothing for %s, whatever this browser has saved', async (_name, me) => {
      who = me;
      for (const saved of ['on', 'on:sam', 'on:bot']) {
        localStorage.setItem(PREFERENCE, saved);
        useUsageAccess.setState({ state: 'unknown' });
        const view = render(<App />);
        await settle();
        fireEvent.click(screen.getByTestId('nav-agents'));
        await settle();
        view.unmount();
      }
      expect(posts()).toEqual([]);
    });
  it('is one person’s choice: the next person to sign in here is not counted', async () => {
    who = person('alex');
    localStorage.setItem(PREFERENCE, 'on:sam');
    const other = render(<App />);
    await settle();
    expect(posts()).toEqual([]);
    other.unmount();
    who = person('sam');
    useUsageAccess.setState({ state: 'unknown' });
    render(<App />);
    await settle();
    expect(posts().length).toBeGreaterThan(0);
    expect(JSON.stringify(posts())).not.toContain('sam');
  });
  it('stops when crew refuses', async () => {
    setAllowed(true);
    answer = 403;
    render(<App />);
    await settle();
    expect(posts()).toHaveLength(1);
    fireEvent.click(screen.getByTestId('nav-agents'));
    await settle();
    expect(posts()).toHaveLength(1);
    expect(useUsageAccess.getState().state).toBe('no');
  });
});

describe('the page', () => {
  it('starts off, says what is kept and where, and the switch turns counting on and off', async () => {
    render(<UsagePage navigate={vi.fn()} />);
    const sw = await screen.findByRole('switch', { name: 'Count what I use in this browser' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('usage-state')).toHaveTextContent('Counting is off. Nothing from this browser is recorded or sent.');
    const kept = screen.getByTestId('usage-kept');
    expect(kept).toHaveTextContent(/names of Studio’s own pages and components/u);
    expect(kept).toHaveTextContent(/What you type or read, and the names of projects, repositories, files or people/u);
    expect(kept).toHaveTextContent(/on the computer that runs this crew, for 30 days\. Studio sends them nowhere else/u);
    expect(kept).not.toHaveTextContent('Who can see it');
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem(PREFERENCE)).toBe('on');
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem(PREFERENCE)).toBe('off');
    expect(posts()).toEqual([]);
  });
  it('shows which components were shown and which were used', async () => {
    render(<UsagePage navigate={vi.fn()} />);
    const row = (await screen.findByRole('rowheader', { name: 'Helper Picker' })).closest('tr')!;
    expect([...row.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['4', '1', '25%', 'Conversation 4']);
    fireEvent.click(screen.getByRole('radio', { name: 'Shown only' }));
    expect(screen.getByRole('rowheader', { name: 'Sidebar Helpers' })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: 'Helper Picker' })).toBeNull();
  });
  it('gives a read-only account no switch and no totals', async () => {
    who = person('sam', 'observer');
    render(<UsagePage navigate={vi.fn()} />);
    expect(await screen.findByTestId('usage-refused')).toHaveTextContent(/Only people who can make changes on this crew/u);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(['/whoami']);
  });
  it('says who can see the totals when accounts are on, and keeps the choice with the person', async () => {
    who = person('sam');
    render(<UsagePage navigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('switch'));
    expect(screen.getByTestId('usage-kept')).toHaveTextContent('Who can see it');
    expect(localStorage.getItem(PREFERENCE)).toBe('on:sam');
  });
  it('offers nothing on a crew that does not count, and tries again after a failed check', async () => {
    who = null;
    const view = render(<UsagePage navigate={vi.fn()} />);
    const again = await screen.findByRole('button', { name: 'Try again' });
    who = LOCAL;
    fireEvent.click(again);
    await waitFor(() => expect(screen.getByRole('switch')).toBeInTheDocument());
    act(() => useCapabilities.setState({ studioUsage: false }));
    expect(screen.getByTestId('usage-unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    view.unmount();
    render(<UsageLink navigate={vi.fn()} />);
    expect(screen.queryByTestId('report-usage-link')).toBeNull();
  });
  it('is one link away from Insights', () => {
    const navigate = vi.fn();
    render(<UsageLink navigate={navigate} />);
    fireEvent.click(screen.getByRole('link', { name: 'Studio usage →' }));
    expect(navigate).toHaveBeenCalledWith(USAGE_PATH);
  });
});

describe('the name of the page on screen', () => {
  const view = (path: string, home: HomeView = 'chat', session: Parameters<typeof describeVisit>[2] = 'detail'): ReturnType<typeof describeVisit> => describeVisit(at(path), home, session);
  it.each([
    ['/', 'desk', 'workspace'], ['/', 'chat', 'new-chat'], ['/?workspace=chat&conversation=private-repo', 'chat', 'conversation'],
    ['/report', 'chat', 'insights'], ['/report?tab=usage', 'chat', 'usage'], ['/agents', 'chat', 'helpers'],
    ['/projects/private-repo', 'chat', 'project.overview'], ['/projects/private-repo?tab=nonsense', 'chat', 'project.overview'],
    ['/learn', 'chat', 'learn.style'], ['/learn?tab=capture', 'chat', 'learn.capture'], ['/system?tab=schedules', 'chat', 'settings.schedules'],
    ['/s/run%3Aprivate-repo', 'chat', 'run-detail'], ['/s/private-repo#gate', 'chat', 'conversation-detail'],
    ['/system', 'chat', 'settings.general'], ['/system?tab=local', 'chat', 'settings.local'],
    ['/understand', 'chat', 'understand'], ['/build', 'chat', 'build'], ['/private-repo', 'chat', 'not-found'],
  ] as const)('%s (%s) is %s', (path, home, name) => {
    expect(view(path, home)).toEqual({ view: name });
    expect(views).toContain(name);
  });
  it('counts an address that only leads elsewhere as an old link, and an unsettled page not at all', () => {
    for (const p of ['/?tab=jobs', '/chat/private-repo', '/theme', '/health', '/campaigns']) expect(view(p)).toMatchObject({ redirect: true });
    expect(view('/', 'waiting')).toBeNull();
    expect(view('/s/x', 'chat', 'checking')).toBeNull();
    expect(view('/s/x', 'chat', 'redirect')).toEqual({ view: 'session', redirect: true });
  });
  it('knows every tab of a project', () => {
    for (const t of DESK_TABS) expect(views).toContain(`project.${t.id}`);
  });
});
