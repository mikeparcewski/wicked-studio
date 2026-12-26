import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent, Project } from '../src/api/types.js';
import { makeView } from './factories.js';
import { makeCampaign } from './campaignFactories.js';
import { AppsPage } from '../src/components/apps/AppsPage.js';
import { CampaignsPage } from '../src/components/CampaignsPage.js';
import { KnowledgeView } from '../src/components/desk/KnowledgeView.js';
import { ProjectSettings } from '../src/components/desk/ProjectSettings.js';
import { EverythingPage } from '../src/components/everything/EverythingPage.js';
import { SchedulesSection } from '../src/components/insights/SchedulesSection.js';
import { MemoryPage } from '../src/components/memory/MemoryPage.js';
import { SteerSurface } from '../src/components/steer/SteerSurface.js';
import { publishCoreEvent } from '../src/hooks/eventTap.js';
import { MEMBER_READS } from '../src/hooks/useBoardModel.js';
import { useSharedStores } from '../src/hooks/useSharedStores.js';
import { useCampaignsStore } from '../src/store/campaigns.js';
import { useConnectionStore } from '../src/store/connection.js';
import { resetDecisionsStoreForTest, useDecisionsStore } from '../src/store/decisions.js';
import { askDocs, useDocsCache } from '../src/store/docsCache.js';
import { useNeedsSources } from '../src/store/needsSources.js';
import { useProjectsStore } from '../src/store/projects.js';

/** One small proof per kind of shared list: a teammate's change is announced, the list is read once, and the row is there. */

type Reply = unknown | (() => unknown);
let wire: Record<string, Reply>;
let calls: string[];
let going: number;
let most: number;
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const reads = (path: string | RegExp): number => calls.filter((c) => (typeof path === 'string' ? c === path : path.test(c))).length;

const frame = (f: Record<string, unknown>): void => act(() => { publishCoreEvent(f as unknown as CoreEvent); });
const shared = (kind: string, over: Record<string, unknown> = {}): void => frame({ type: 'sharedChanged', kind, ...over });
const settle = (ms = 600): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const reconnect = (): void => act(() => { useConnectionStore.getState().setStatus('disconnected'); useConnectionStore.getState().setStatus('connected'); });
function Shell({ children }: { children: React.ReactNode }): React.ReactElement { useSharedStores(); return <>{children}</>; }
const show = async (page: React.ReactElement): Promise<ReturnType<typeof render>> => { const r = render(<Shell>{page}</Shell>); await settle(); return r; };

const memory = (id: string): unknown => ({ id, memory_id: id, scope: '', content: `memory ${id}`, tier: 'semantic', facets: {}, created_at: 1 });
const proposal = (id: string, kind = 'memory'): unknown => ({ id, kind_type: kind, state: 'pending', payload: kind === 'memory' ? { content: `words of ${id}`, tier: 'semantic' } : { rule: `rule of ${id}`, severity: 'warn' }, facets: {}, provenance: {}, created_at: 1 });
const rule = (id: string): unknown => ({ id, rule_type: 'pattern', statement: `rule ${id}`, severity: 'error', confidence: 1, targets: {}, provenance: { source: 'ui', source_kinds: ['doc'] }, steering_type: 'architecture' });
const project = (id: string, over: Partial<Project> = {}): Project => ({ id, name: `Project ${id}`, status: 'active', description: '', scope: `project:${id}`, created_at: 1, updated_at: 1, ...over }) as Project;
const member = (id: string, kind: string, ref: string): unknown => ({ id: `${id}:${ref}`, project_id: id, member_kind: kind, member_ref: ref, meta: null, attached_at: 1, attached_by: 'api' });

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  going = 0;
  most = 0;
  wire = { '/proposals?state=pending': { proposals: [] }, '/projects': { projects: [] }, '/repos': { repos: [] }, '/campaigns': { campaigns: [], groups: [] }, '/decisions': { decisions: [], mode: 'on' } };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    calls.push(path);
    const key = path in wire ? path : path.split('?')[0]!;
    const members = /^\/projects\/[^/]+\/members$/.test(path);
    if (members) { going += 1; most = Math.max(most, going); await new Promise((r) => setTimeout(r, 5)); going -= 1; }
    const reply = key in wire ? wire[key] : undefined;
    const body = typeof reply === 'function' ? (reply as () => unknown)() : reply;
    return body === undefined ? json({ error: 'not served' }, 404) : body instanceof Response ? body : json(body);
  }));
  useConnectionStore.setState({ status: 'connected', epoch: 0 });
  useProjectsStore.setState({ projects: [], loading: false, error: null });
  useCampaignsStore.setState({ support: 'unknown', campaigns: [], groups: [], testSets: null, malformedTestSets: 0, live: {} });
  useDocsCache.setState({ byProject: {}, unavailable: {}, census: 'opened', index: 'present', fanoutDone: false, fanoutProgress: null });
  resetDecisionsStoreForTest();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('a teammate\'s change appears on the open page after one read', () => {
  it('memory', async () => {
    wire['/memory'] = { memories: [memory('a')] };
    await show(<MemoryPage search="" navigate={() => {}} />);
    expect(screen.getAllByTestId('memory-row')).toHaveLength(1);
    const before = reads(/^\/memory(\?|$)/);
    wire['/memory'] = { memories: [memory('a'), memory('b')] };
    shared('memory');
    shared('memory');
    await settle();
    expect(screen.getAllByTestId('memory-content').map((e) => e.textContent).sort()).toEqual(['memory a', 'memory b']);
    expect(reads(/^\/memory(\?|$)/) - before).toBe(1);
  });

  it('rules', async () => {
    wire['/governance/rules'] = { rules: [rule('PAT-1')] };
    await show(<SteerSurface search="" pathname="/rules" navigate={() => {}} runs={[]} />);
    const listed = (): number => within(screen.getByTestId('steer-rule-list')).getAllByText(/^rule PAT-/).length;
    expect(listed()).toBe(1);
    const before = reads(/^\/governance\/rules/);
    wire['/governance/rules'] = { rules: [rule('PAT-1'), rule('PAT-2')] };
    shared('rule', { id: 'PAT-2' });
    await settle();
    expect(listed()).toBe(2);
    expect(reads(/^\/governance\/rules/) - before).toBe(1);
  });

  it('apps', async () => {
    const app = (slug: string): unknown => ({ slug, name: `App ${slug}`, projectId: 'p1', createdAt: 1, head: { version: 1, receipt: null, at: 1 }, archived: null });
    wire['/health'] = { status: 'ok', capabilities: { apps: { store: true } } };
    wire['/apps'] = { apps: [app('sales')] };
    await show(<AppsPage navigate={() => {}} />);
    const cards = (): string => screen.getByTestId('apps-grid').textContent ?? '';
    expect(cards()).toContain('App sales');
    const before = reads(/^\/apps(\?|$)/);
    wire['/apps'] = { apps: [app('sales'), app('stock')] };
    shared('app', { id: 'stock' });
    await settle();
    expect(cards()).toContain('App stock');
    expect(reads(/^\/apps(\?|$)/) - before).toBe(1);
  });

  it('projects', async () => {
    wire['/projects'] = { projects: [project('a')] };
    wire['/projects/a/members'] = { projectId: 'a', members: [] };
    wire['/projects/b/members'] = { projectId: 'b', members: [] };
    await show(<EverythingPage runs={[]} runsLoaded needRows={[]} search="?tab=projects" navigate={() => {}} />);
    expect(screen.getAllByTestId('projects-row')).toHaveLength(1);
    const before = reads('/projects');
    const membersOfA = reads('/projects/a/members');
    wire['/projects'] = { projects: [project('a'), project('b')] };
    shared('project', { id: 'b', project_id: 'b' });
    await settle(1_000);
    expect(screen.getAllByTestId('projects-row')).toHaveLength(2);
    // The app's store and the board share one read, and only the new project's members are asked for.
    expect(reads('/projects') - before).toBe(1);
    expect(reads('/projects/a/members')).toBe(membersOfA);
  });

  it('knowledge', async () => {
    const map = (names: string[]): unknown => ({ nodes: names.map((n) => ({ key: `source:${n}`, kind: 'source', label: n })), edges: [], sources: names.map((n) => ({ id: n, name: n, described: true, inKnowledge: true, tables: 0 })), shapes: 0, skipped: 0, truncated: false, notes: [] });
    wire['/knowledge/map'] = map(['orders']);
    await show(<KnowledgeView />);
    const before = reads('/knowledge/map');
    expect(screen.getByTestId('knowledge-map').textContent).toContain('orders');
    wire['/knowledge/map'] = map(['orders', 'refunds']);
    shared('knowledge');
    await settle();
    expect(screen.getByTestId('knowledge-map').textContent).toContain('refunds');
    expect(reads('/knowledge/map') - before).toBe(1);
  });

  it('campaigns', async () => {
    const campaign = (id: string): unknown => makeCampaign(id, [{ status: 'running' as never, runId: `run-${id}` }]);
    // The page lists campaigns with a recent job; the jobs are the app's live list.
    const jobs = ['c1', 'c2'].map((id) => makeView({ id: `run-${id}`, status: 'executing', problem: id }));
    wire['/campaigns'] = { campaigns: [campaign('c1')], groups: [] };
    await useCampaignsStore.getState().refresh();
    await show(<CampaignsPage runs={jobs} navigate={() => {}} />);
    expect(screen.getAllByTestId('campaign-card')).toHaveLength(1);
    const before = reads('/campaigns');
    wire['/campaigns'] = { campaigns: [campaign('c1'), campaign('c2')], groups: [] };
    frame({ type: 'campaignLaunched', campaign: 'c2' });
    await settle();
    expect(screen.getAllByTestId('campaign-card')).toHaveLength(2);
    expect(reads('/campaigns') - before).toBe(1);
  });
});

it('a page read on its way still lands when the notice\'s own read fails', async () => {
  let first: () => void = () => undefined;
  const slow = new Promise<unknown>((r) => { first = () => r({ memories: [memory('a')] }); });
  let n = 0;
  wire['/memory'] = () => json({ error: 'down' }, 500);
  const usual = fetch as unknown as ReturnType<typeof vi.fn>;
  const plain = usual.getMockImplementation() as (u: unknown) => Promise<Response>;
  usual.mockImplementation(async (u: unknown) => (/\/memory(\?|$)/.test(String(u)) && (n += 1) === 1 ? json(await slow) : plain(u)));
  await show(<MemoryPage search="" navigate={() => {}} />);
  shared('memory');
  await settle();
  first();
  await settle();
  expect(screen.getAllByTestId('memory-row')).toHaveLength(1);
});

describe('a crew that sends no shared notices', () => {
  it('memory, rules, apps, projects and campaigns catch up when the connection comes back', async () => {
    const app = (slug: string): unknown => ({ slug, name: `App ${slug}`, projectId: 'p1', createdAt: 1, head: { version: 1, receipt: null, at: 1 }, archived: null });
    wire['/health'] = { status: 'ok', capabilities: { apps: { store: true } } };
    const given = (more: boolean): void => {
      wire['/memory'] = { memories: [memory('a'), ...(more ? [memory('b')] : [])] };
      wire['/governance/rules'] = { rules: [rule('PAT-1'), ...(more ? [rule('PAT-2')] : [])] };
      wire['/apps'] = { apps: [app('sales'), ...(more ? [app('stock')] : [])] };
      wire['/projects'] = { projects: [project('a'), ...(more ? [project('b')] : [])] };
      wire['/campaigns'] = { campaigns: [makeCampaign('c1', []), ...(more ? [makeCampaign('c2', [])] : [])], groups: [] };
    };
    wire['/projects/a/members'] = { projectId: 'a', members: [] };
    wire['/projects/b/members'] = { projectId: 'b', members: [] };
    given(false);
    await show(<>
      <MemoryPage search="" navigate={() => {}} />
      <SteerSurface search="" pathname="/rules" navigate={() => {}} runs={[]} />
      <AppsPage navigate={() => {}} />
      <EverythingPage runs={[]} runsLoaded needRows={[]} search="?tab=projects" navigate={() => {}} />
    </>);
    const seen = (): number[] => [
      screen.getAllByTestId('memory-row').length, within(screen.getByTestId('steer-rule-list')).getAllByText(/^rule PAT-/).length,
      (screen.getByTestId('apps-grid').textContent!.match(/App (sales|stock)/g) ?? []).filter((v, i, a) => a.indexOf(v) === i).length,
      screen.getAllByTestId('projects-row').length,
    ];
    expect(seen()).toEqual([1, 1, 1, 1]);
    given(true);
    reconnect();
    await settle(2_000);
    expect(seen()).toEqual([2, 2, 2, 2]);
    expect(useCampaignsStore.getState().campaigns).toHaveLength(2);
  });
});

describe('proposals: one answer for the count and the cards', () => {
  const proposed = (): string => screen.getByTestId('memory-view-proposals').textContent ?? '';
  const open = (): Promise<ReturnType<typeof render>> => { wire['/memory'] = { memories: [] }; return show(<MemoryPage search="?view=proposals" navigate={() => {}} />); };

  it('a new and a decided proposal move both together, after one read', async () => {
    wire['/proposals?state=pending'] = { proposals: [proposal('p1')] };
    await open();
    expect([proposed(), screen.getAllByTestId('proposal-card').length]).toEqual(['Proposed (1)', 1]);
    const before = reads('/proposals?state=pending');
    wire['/proposals?state=pending'] = { proposals: [proposal('p1'), proposal('p2')] };
    shared('proposal');
    await settle();
    expect([proposed(), screen.getAllByTestId('proposal-card').length]).toEqual(['Proposed (2)', 2]);
    expect(reads('/proposals?state=pending') - before).toBe(1);
    wire['/proposals?state=pending'] = { proposals: [] };
    frame({ type: 'decisionChanged', id: 'd', state: 'dismissed', project_id: null });
    await settle();
    expect([proposed(), screen.queryAllByTestId('proposal-card').length]).toEqual(['Proposed (0)', 0]);
  });

  it('an older answer that lands last changes neither', async () => {
    let old: () => void = () => undefined;
    const slow = new Promise<{ proposals: unknown[] }>((r) => { old = () => r({ proposals: [proposal('p1')] }); });
    wire['/proposals?state=pending'] = () => slow;
    const usual = fetch as unknown as ReturnType<typeof vi.fn>;
    usual.mockImplementationOnce(async () => json(await slow));
    const first = useNeedsSources.getState().readProposals({ fresh: true });
    wire['/proposals?state=pending'] = { proposals: [] };
    await useNeedsSources.getState().readProposals({ fresh: true });
    old();
    expect(await first).toEqual([]);
    expect(useNeedsSources.getState().proposals).toEqual([]);
  });

  it('words typed into a card survive someone else deciding it, and say what happened', async () => {
    wire['/proposals?state=pending'] = { proposals: [proposal('p1'), proposal('p2')] };
    await open();
    const card = screen.getAllByTestId('proposal-card').find((c) => c.dataset['proposalId'] === 'p1')!;
    fireEvent.click(within(card).getByTestId('proposal-edit'));
    const words = screen.getByTestId('proposal-edit-text');
    act(() => words.focus());
    fireEvent.change(words, { target: { value: 'my better words' } });
    wire['/proposals?state=pending'] = { proposals: [proposal('p2')] };
    shared('proposal');
    await settle();
    // Typing: nothing moves yet, and approving a proposal that is gone sends nothing.
    expect(screen.getAllByTestId('proposal-card')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('proposal-approve-edited'));
    await settle();
    expect(calls.filter((c) => c.includes('/approve'))).toEqual([]);
    const kept = screen.getByTestId('proposal-draft-kept');
    expect(kept.textContent).toContain('Someone else already decided this proposal');
    expect((within(kept).getByLabelText('Your words') as HTMLTextAreaElement).value).toBe('my better words');
    expect(screen.getAllByTestId('proposal-card')).toHaveLength(1);
    fireEvent.click(within(kept).getByTestId('proposal-draft-dismiss'));
    expect(screen.queryByTestId('proposal-draft-kept')).toBeNull();
  });
});

describe('the board after a lost connection', () => {
  const N = 11;
  const ids = Array.from({ length: N }, (_, i) => `p${i}`);
  const setup = async (): Promise<void> => {
    wire['/projects'] = { projects: ids.map((id) => project(id)) };
    wire['/repos'] = { repos: [{ id: 'r1', name: 'shop' }] };
    for (const id of ids) wire[`/projects/${id}/members`] = { projectId: id, members: [member(id, 'crew.repo', 'r1')] };
    await useDecisionsStore.getState().load();
    await show(<EverythingPage runs={[]} runsLoaded needRows={[]} search="?tab=projects" navigate={() => {}} />);
    await settle(1_000);
  };

  it('each list is asked for once, and members a few at a time', async () => {
    await setup();
    calls = [];
    most = 0;
    reconnect();
    await settle(3_000);
    expect({
      projects: reads('/projects'), repos: reads('/repos'), proposals: reads('/proposals?state=pending'), campaigns: reads('/campaigns'), decisions: reads(/^\/decisions/), members: reads(/\/members$/),
    }).toEqual({ projects: 1, repos: 1, proposals: 1, campaigns: 1, decisions: 1, members: N });
    expect(MEMBER_READS).toBe(4);
    expect(most).toBeLessThanOrEqual(MEMBER_READS);
  });

  it('a failed members read keeps the last ones, says so, and only that project is asked again; an empty answer clears them', async () => {
    await setup();
    const repos = (): string => screen.getAllByTestId('projects-row')[0]!.textContent ?? '';
    const row = (id: string): string => screen.getAllByTestId('projects-row').find((r) => r.textContent!.includes(`Project ${id}`) && !r.textContent!.includes(`Project ${id}0`))!.textContent!;
    expect(repos()).toContain('shop');
    let down = true;
    wire['/projects/p3/members'] = () => (down ? json({ error: 'down' }, 500) : { projectId: 'p3', members: [] });
    shared('member', { project_id: 'p3', member: { kind: 'crew.repo', ref: 'r1' } });
    await settle(1_000);
    expect(row('p3')).toContain('shop');
    expect(screen.getByTestId('projects-members-stale')).toBeTruthy();
    calls = [];
    down = false;
    await settle(6_000);
    expect(calls.filter((c) => c.endsWith('/members'))).toEqual(['/projects/p3/members']);
    expect(row('p3')).not.toContain('shop');
    expect(screen.queryByTestId('projects-members-stale')).toBeNull();
  });
});

describe('a project\'s name, typed while a teammate saved it', () => {
  it('both are said, and an untouched field is never sent back', async () => {
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return json({ project: project('a') }); }));
    const { rerender } = render(<ProjectSettings project={project('a', { name: 'Old', description: 'old words' })} navigate={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByTestId('project-settings-name'), { target: { value: 'Mine' } });
    rerender(<ProjectSettings project={project('a', { name: 'Theirs', description: 'their words' })} navigate={() => {}} onSaved={() => {}} />);
    expect(screen.getByTestId('project-settings-changed').textContent).toContain('“Theirs”');
    expect((screen.getByTestId('project-settings-name') as HTMLInputElement).value).toBe('Mine');
    expect((screen.getByTestId('project-settings-description') as HTMLTextAreaElement).value).toBe('their words');
    fireEvent.click(screen.getByTestId('project-settings-save'));
    await settle();
    expect(sent).toEqual([{ name: 'Mine' }]);
  });
});

describe('a slow first answer never replaces a newer one', () => {
  /** The first request to `path` answers `old`, when let go; every later one answers what `wire` holds then. */
  const slowFirst = (path: string, old: unknown): (() => void) => {
    let go: () => void = () => undefined;
    const gate = new Promise<void>((r) => { go = r; });
    let n = 0;
    const usual = fetch as unknown as ReturnType<typeof vi.fn>;
    const plain = usual.getMockImplementation() as (u: unknown) => Promise<Response>;
    usual.mockImplementation(async (u: unknown) => {
      if (String(u).endsWith(path) && (n += 1) === 1) { await gate; return old instanceof Response ? old : json(old); }
      return plain(u);
    });
    return go;
  };
  const board = (): React.ReactElement => <EverythingPage runs={[]} runsLoaded needRows={[]} search="?tab=projects" navigate={() => {}} />;
  const names = (): string[] => screen.getAllByTestId('projects-row').map((r) => r.querySelector('h2')?.textContent ?? '').sort();

  it.each([['the old list', { projects: [project('a')] }], ['a failure', json({ error: 'down' }, 500)]])('projects: %s', async (_what, old) => {
    for (const id of ['a', 'b']) wire[`/projects/${id}/members`] = { projectId: id, members: [] };
    wire['/projects'] = { projects: [project('a'), project('b')] };
    const go = slowFirst('/projects', old);
    await show(board());
    shared('project', { id: 'b', project_id: 'b' });
    await settle(1_000);
    expect(names()).toEqual(['Project a', 'Project b']);
    go();
    await settle(1_000);
    expect(names()).toEqual(['Project a', 'Project b']);
    expect(useProjectsStore.getState().projects.map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('members: a repository filed while the first read was out stays', async () => {
    wire['/projects'] = { projects: [project('a')] };
    wire['/repos'] = { repos: [{ id: 'r1', name: 'shop' }] };
    wire['/projects/a/members'] = { projectId: 'a', members: [member('a', 'crew.repo', 'r1')] };
    const go = slowFirst('/projects/a/members', { projectId: 'a', members: [] });
    await show(board());
    shared('member', { project_id: 'a', member: { kind: 'crew.repo', ref: 'r1' } });
    await settle(1_000);
    expect(screen.getByTestId('projects-row').textContent).toContain('shop');
    go();
    await settle(1_000);
    expect(screen.getByTestId('projects-row').textContent).toContain('shop');
  });

  it('documents: a project\'s own slow list replaces neither a newer index nor a deletion', async () => {
    const doc = (name: string, head: number): Record<string, unknown> => ({ projectId: 'a', name, kind: 'doc', head, versions: head, updatedAt: null });
    wire['/interactive/docs'] = { docs: [doc('plan', 2), doc('gone', 1)], unreachable: [] };
    const asked = askDocs();
    const apply = await useDocsCache.getState().refreshIndex();
    if (apply !== false) apply();
    useDocsCache.getState().deposit('a', [{ name: 'plan', kind: 'doc', head: 1, versions: 1, updated_at: null }] as never, asked);
    const heads = (): Record<string, unknown> => Object.fromEntries((useDocsCache.getState().byProject['a'] ?? []).map((d) => [d.name, d.head]));
    expect(heads()).toEqual({ plan: 2, gone: 1 });
    const before = askDocs();
    useDocsCache.getState().remove('a', 'gone');
    useDocsCache.getState().deposit('a', [{ name: 'plan', kind: 'doc', head: 3, versions: 3, updated_at: null }, { name: 'gone', kind: 'doc', head: 1, versions: 1, updated_at: null }] as never, before);
    expect(heads()).toEqual({ plan: 3 });
  });

  const schedule = (id: string): unknown => ({ id, workflow: 'run-evals', everyHours: 48, enabled: true, projectIds: [], nextDueAt: '2026-12-26T00:00:00.000Z', lastOutcome: null, lastNote: null });
  it('schedules: the old list, and an error that is over leaves the page', async () => {
    wire['/schedules'] = { schedules: [schedule('a'), schedule('b')] };
    const go = slowFirst('/schedules', { schedules: [schedule('a')] });
    const page = await show(<SchedulesSection navigate={() => {}} />);
    shared('schedule', { id: 'b' });
    await settle();
    go();
    await settle();
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(2);
    page.unmount();
    const good = wire['/schedules'];
    wire['/schedules'] = () => json({ error: 'down' }, 500);
    await show(<SchedulesSection navigate={() => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('could not be read');
    wire['/schedules'] = good;
    reconnect();
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByTestId('schedule-row')).toHaveLength(2);
  });

  it('apps: a list that could not be read is read when the connection comes back', async () => {
    wire['/health'] = { status: 'ok', capabilities: { apps: { store: true } } };
    wire['/apps'] = () => json({ error: 'down' }, 500);
    await show(<AppsPage navigate={() => {}} />);
    expect(screen.getByTestId('apps-error')).toBeTruthy();
    wire['/apps'] = { apps: [{ slug: 'sales', name: 'App sales', projectId: 'p1', createdAt: 1, head: { version: 1, receipt: null, at: 1 }, archived: null }] };
    reconnect();
    await settle(1_000);
    expect(screen.queryByTestId('apps-error')).toBeNull();
    expect(screen.getByTestId('apps-grid').textContent).toContain('App sales');
  });
});
