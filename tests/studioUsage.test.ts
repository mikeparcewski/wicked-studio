import { describe, expect, it, vi, afterEach } from 'vitest';
import inventory from '../testid-inventory.json';
import { controls, makeUsageCatalog, views } from '../src/usage/catalog.js';
import { PREFERENCE, allowedHere, componentKeys, observeRequest, setAllowed, usageAction, usageCollector, flushUsage } from '../src/usage/collector.js';
import { INSIGHT_PAGES, JOBS_ITEM, LEARN_ITEM, NAV_GROUPS, SETTINGS_ITEM, SIDEBAR_LINKS } from '../src/board/navModel.js';
import { usageRate, usageTotals } from '../src/usage/summary.js';
import type { StudioUsageBatch, StudioUsageResponse } from '../src/usage/types.js';

const catalog = makeUsageCatalog(inventory);
const report: StudioUsageResponse = {
  today: '2026-12-22', traffic: 'automated', retentionDays: 30, dropped: 0,
  rows: [
    { date: '2026-12-22', view: 'conversation', count: 3, kind: 'view', entry: 'recents', previous: 'projects' },
    { date: '2026-12-22', view: 'conversation', count: 2, kind: 'shown', component: 'ModelPicker' },
    { date: '2026-12-22', view: 'conversation', count: 1, kind: 'used', component: 'ModelPicker' },
    { date: '2026-12-22', view: 'conversation', count: 1, kind: 'shown', component: 'ChatAttachment' },
    { date: '2026-12-22', view: 'conversation', count: 2, kind: 'accepted', action: 'message' },
    { date: '2026-12-22', view: 'conversation', count: 1, kind: 'failed', action: 'message' },
    { date: '2026-12-21', view: 'session', count: 3, kind: 'redirect' },
    { date: '2026-12-20', view: 'new-chat', count: 4, kind: 'shown', component: 'ModelPicker' },
    { date: '2026-12-15', view: 'projects', count: 9, kind: 'view', entry: 'direct' },
  ],
};

afterEach(() => {
  localStorage.removeItem(PREFERENCE);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Studio usage catalog', () => {
  it('counts only declared names, excluding ambiguous selectors and all runtime identifier suffixes', () => {
    const el = document.createElement('button');
    for (const id of ['private-repository', 'gate-approve-secret', 'constructor', '__proto__']) {
      el.dataset.testid = id;
      el.dataset.studioPart = 'unlisted-part';
      expect(componentKeys(el, catalog)).toEqual([]);
    }
    for (const [id, name] of Object.entries({
      'chatws-model': 'ModelPicker', 'chatws-context': 'ContextPicker', 'chatws-rigor': 'RigorPicker',
      'chatws-project': 'ProjectPicker', 'chatws-opinion-settings': 'AskForOpinion',
      'nav-projects': 'SidebarProjects', 'nav-report': 'SidebarInsights', 'rail-add-repos': 'NewRepository',
      'rail-sec-toggle-govern': 'GovernanceMenu', 'rail-sec-toggle-behaviors': 'BehaviorsMenu',
    })) {
      el.dataset.testid = id;
      expect(componentKeys(el, catalog)).toContain(name);
      expect(catalog.components).toContain(name);
    }
    expect(new Set(views).size).toBe(views.length);
    for (const key of [...views, ...catalog.components, ...catalog.actions]) expect(key).toMatch(/^[A-Za-z][A-Za-z0-9.-]{0,79}$/u);
    expect(Object.values(controls).join(' ')).not.toMatch(/Seat/u);
    for (const id of inventory.dynamic) expect(Object.hasOwn(catalog.selectors, id.pattern)).toBe(false);
  });
  it('names every link of the sidebar and of Insights, and no control Studio does not have', () => {
    const links = [...SIDEBAR_LINKS, ...NAV_GROUPS.flatMap((g) => g.items), ...INSIGHT_PAGES, JOBS_ITEM, LEARN_ITEM, SETTINGS_ITEM];
    for (const link of links) expect(Object.keys(controls), link.testId).toContain(link.testId);
    for (const g of NAV_GROUPS) expect(Object.keys(controls)).toContain(`rail-sec-toggle-${g.id}`);
    const known = new Set(inventory.static.map((s) => s.testId));
    const patterns = inventory.dynamic.map((d) => new RegExp(`^${d.pattern.split('*').map((x) => x.replace(/[^\w-]/gu, '\\$&')).join('.+')}$`, 'u'));
    for (const id of Object.keys(controls)) expect(known.has(id) || patterns.some((x) => x.test(id)), id).toBe(true);
  });
  it('classifies only named mutations without counting reads, analytics or credentials', () => {
    expect(usageAction('/chats', 'POST')).toBe('start-conversation');
    expect(usageAction('/projects', 'POST')).toBe('create-project');
    expect(usageAction('/repos/PRIVATE/onboard', 'POST')).toBe('index-repository');
    expect(usageAction('/chats/PRIVATE/messages', 'POST')).toBe('message');
    expect(usageAction('/chats/PRIVATE/messages', 'GET')).toBeNull();
    expect(usageAction('/chats/PRIVATE/proposals/SECRET', 'POST')).toBe('decide-proposal');
    expect(usageAction('/runs/PRIVATE/gate', 'POST')).toBe('gate');
    expect(usageAction('/seats/TOKEN/login', 'POST')).toBeNull();
    expect(usageAction('/insights/usage', 'POST')).toBeNull();
    expect(usageAction('/chats/PRIVATE/messages?data=SECRET', 'POST')).toBeNull();
  });
  it.each([null, 'unknown', 'off'])('collects nothing before explicit consent (%s)', async (saved) => {
    if (saved === null) localStorage.removeItem(PREFERENCE);
    else localStorage.setItem(PREFERENCE, saved);
    const post = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', post);
    const c = usageCollector(catalog, true);
    try {
      c.enter({ view: 'new-chat' });
      const previous = observeRequest('/chats/PRIVATE/messages', 'POST');
      const allowed = allowedHere();
      c.confirm();
      await flushUsage();
      expect(post).not.toHaveBeenCalled();
      expect(allowed).toBe(false);
      expect(previous).toBeNull();
      expect(setAllowed(true)).toBe(true);
      c.enter({ view: 'conversation' });
      await flushUsage();
      expect(post).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(post.mock.calls)).toContain('conversation');
      expect(JSON.stringify(post.mock.calls)).not.toContain('new-chat');
    } finally { c.dispose(); }
  });

  it('keeps immediate activity local until the daemon enables usage and drops it when disabled', async () => {
    const post = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', post);
    setAllowed(true);
    const off = usageCollector(catalog, true);
    off.enter({ view: 'new-chat' });
    await flushUsage();
    off.dispose();
    expect(post).not.toHaveBeenCalled();
    const active = usageCollector(catalog, true);
    try {
      active.enter({ view: 'conversation' });
      observeRequest('/chats/PRIVATE/messages', 'POST')?.(true);
      await flushUsage();
      expect(post).not.toHaveBeenCalled();
      active.confirm();
      await flushUsage();
      expect(post).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(post.mock.calls)).not.toMatch(/new-chat|PRIVATE/u);
      expect(JSON.stringify(post.mock.calls)).toContain('accepted');
    } finally {
      active.dispose();
    }
  });

  it('keeps a rejected action attached to its originating view and sends no private route information', async () => {
    setAllowed(true);
    const packets: StudioUsageBatch[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('/api/v1/insights/usage');
      expect(init.mode).toBe('same-origin');
      expect(init.referrerPolicy).toBe('strict-origin');
      packets.push(JSON.parse(String(init.body)) as StudioUsageBatch);
      throw new Error('offline');
    }));
    const c = usageCollector(catalog);
    try {
      c.enter({ view: 'session', redirect: true });
      c.enter({ view: 'conversation' });
      const outcome = observeRequest('/chats/PRIVATE/messages', 'POST');
      c.enter({ view: 'jobs' });
      outcome?.(false);
      await flushUsage();
      expect(packets[0]?.events).toEqual([
        { view: 'session', kind: 'redirect' }, { view: 'conversation', kind: 'view', entry: 'redirect' },
        { view: 'jobs', kind: 'view', previous: 'conversation', entry: 'internal' },
        { view: 'conversation', kind: 'failed', action: 'message' },
      ]);
      expect(JSON.stringify(packets)).not.toMatch(/PRIVATE|token|timestamp|sessionId/iu);
      c.enter({ view: 'usage' });
      setAllowed(false);
      expect(allowedHere()).toBe(false);
      c.enter({ view: 'projects' });
      await flushUsage();
      expect(packets).toHaveLength(1);
    } finally { c.dispose(); }
    expect(observeRequest('/runs', 'POST')).toBeNull();
  });
  it('respects global privacy control and do not track', () => {
    setAllowed(true);
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    expect(allowedHere()).toBe(false);
    vi.stubGlobal('navigator', { doNotTrack: '1' });
    expect(allowedHere()).toBe(false);
  });
  it('separates observed days from the requested window and withholds a rate for unmatched events', () => {
    const sparse: StudioUsageResponse = { ...report, rows: [
      { date: report.today, view: 'conversation', kind: 'used', component: 'ModelPicker', count: 1 },
    ] };
    expect(usageTotals(sparse, catalog, 7, null)).toMatchObject({ observedDays: 1, unmatched: true, used: 1, seen: 0 });
    expect(usageTotals({ ...sparse, rows: [] }, catalog, 30, null)).toMatchObject({ observedDays: 0, unmatched: false });
    expect([usageRate(0, 1), usageRate(1, 2), usageRate(2, 1), usageRate(501, 1), usageRate(501, 500), usageRate(3, 3)])
      .toEqual(['—', '—', '50%', '<1%', '>99%', '100%']);
  });
  it('keeps the selected UTC period inclusive and separates redirects from visits', () => {
    const result = usageTotals(report, catalog, 7, null);
    expect(result).toMatchObject({ visits: 3, seen: 2, used: 1, redirects: 3, attempts: 3, since: '2026-12-16' });
    expect(result.pages[0]).toMatchObject({ key: 'conversation', via: [['recents', 3]], previous: [['projects', 3]] });
    expect(result.components[0]).toMatchObject({ key: 'ModelPicker', n: 6, used: 1 });
    expect(result.outcomes[0]).toMatchObject({ key: 'message', n: 3, ok: 2, failed: 1 });
    expect(usageTotals(report, catalog, 1, null).redirects).toBe(0);
    expect(usageTotals(report, catalog, 30, null).visits).toBe(12);
    const focused = usageTotals(report, catalog, 7, 'conversation');
    expect(focused.components).toHaveLength(2);
    expect(focused.components[0]).toMatchObject({ n: 2, used: 1 });
    expect(focused.components[1]).toMatchObject({ n: 1, used: 0 });
  });
});
