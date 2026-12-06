import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', async (orig) => ({ ...(await orig<typeof import('../src/api/client.js')>()), apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { composedRunsOf, publicationsOf, readyFor } from '../src/api/productPublish.js';
import type { AgentSession } from '../src/api/types.js';
import { PmSourceSheet, toolGroupsOf, toolReviewsOf, writeAskOf } from '../src/components/sources/PmSourceSheet.js';
import { PublishReady } from '../src/components/sources/PublishReady.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useProjectsStore } from '../src/store/projects.js';
import { makeView } from './factories.js';
import { pgServer, savedHash } from './sourcesFixtures.js';

/**
 * studio#1552: after Grant on the Jira sheet, a person could not find where to approve the write. The sheet named a
 * deliver gate that product publish never uses; the ask is the finished Compose job's "Publish the plan" block (Create
 * N issues), which the sheet neither named nor linked. Now the write rows say where each write is asked, a granted
 * publish write lists the jobs whose plan is ready to publish to this source (each linking to that block), and the
 * Helpers box says it covers reading only.
 *
 * REAL SHAPES:
 * - `PUBLISH_GET` is crew 0.26.0's `GET /projects/:id/product/publish/:runId` answer for a finished Compose run, as a
 *   proof daemon answered it on 2026-12-06 before and after its 4 issues were created (crew src/api/product-publish.ts);
 *   only the cloud id, site, hash, titles and ids are replaced. Each target carries its own `publishable`.
 * - The `GET /runs` rows are `SessionView`s (`makeView`, the api-types shape). A Compose run's `problem` is the name
 *   crew's compose launch gives it (crew src/api/product.ts:261), and `project_id` is the membership crew joins on
 *   `GET /runs`.
 * - The saved tools are crew's `toolView` answer, as in pmSourceSheet.grant.test.tsx.
 */

const CLOUD = '00000000-0000-4000-8000-000000000001';
const PUBLISH_GET = (runId: string, published = false) => ({
  runId,
  publishable: { ok: true, items: 4 },
  targets: [{ repo: `KAN@${CLOUD}`, source: 'jira', system: 'jira', label: 'KAN on example.atlassian.net', site: 'example.atlassian.net', publishable: { ok: true, items: 4 } }],
  publications: published
    ? [{
      system: 'jira', site: 'example.atlassian.net', repo: `KAN@${CLOUD}`, source: 'jira', publishHash: 'c'.repeat(64), published: true,
      items: [['e1', 'epic', 4], ['e1.f1', 'feature', 5], ['e2', 'epic', 6], ['e2.f1', 'feature', 7]].map(([key, kind, n]) => ({
        key, kind, title: `Item ${key}`, state: 'created', number: null, url: `https://example.atlassian.net/browse/KAN-${n}`, readBack: 'ok', ref: `KAN-${n}`,
      })),
    }]
    : [],
});
const compose = (id: string, project: string | null, at: number, status: AgentSession['status'] = 'completed') =>
  makeView({ id, status, problem: `Compose the product plan for project ${project ?? 'x'} (2 requirement(s))`, project_id: project, created_at: at });
/** The link a ready target gives: the run's page, the run and the target it starts on. */
const KAN = `KAN@${CLOUD}`;
const linkTo = (run: string, repo = KAN, source = 'jira'): string => `/s/run%3A${run}?publish=${run}&target=${encodeURIComponent(`${source}\u0000${repo}`)}`;

const tool = (name: string, cls: 'read' | 'write', enabled: boolean, binding: string | null, observed = savedHash(name)) => ({
  name, subject: `mcp:jira/${name}`, description: null, annotations: null, inputSchema: null, derivedClass: cls, classOverride: null, class: cls,
  enabled, status: 'registered', schemaHash: savedHash(name), observedSchemaHash: observed, disclosure: null, readAccepted: false,
  binding: binding === null ? null : { policy: binding, schemaHash: savedHash(name), inForce: true },
});
const savedJira = (createOn: boolean, createObserved?: string) => ({
  ...pgServer({ name: 'jira' }), kind: 'mcp-http', sql: undefined, url: 'https://mcp.atlassian.com/v2/mcp', pm: { system: 'jira' }, authState: 'set',
  tools: [tool('getJiraIssue', 'read', true, 'jira/getJiraIssue@1'), tool('addOrEditJiraIssueComment', 'write', true, null), tool('createJiraIssue', 'write', createOn, null, createObserved)],
  agents: { see: true, query: false, projects: [], everyProject: false },
  trackers: [],
});

let runs: unknown;
let publish: (project: string, run: string) => Promise<unknown>;
let calls: Array<{ path: string; method: string }>;
beforeEach(() => {
  calls = [];
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Payments' }, { id: 'p2', name: 'Onboarding' }] as never });
  runs = { runs: [compose('r-old', 'p1', 100), compose('r-new', 'p2', 200), makeView({ id: 'r-bug', status: 'completed', problem: 'Fix the login', project_id: 'p1' })] };
  publish = (_p, run) => Promise.resolve(PUBLISH_GET(run));
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ path, method });
    if (method !== 'GET') return Promise.reject(new Error(`a write: ${method} ${path}`));
    if (path === '/runs') return runs instanceof Error ? Promise.reject(runs) : Promise.resolve(runs);
    const m = /^\/projects\/([^/]+)\/product\/publish\/([^/]+)$/.exec(path);
    if (m !== null) return publish(decodeURIComponent(m[1]!), decodeURIComponent(m[2]!));
    if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
    if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); useProjectsStore.setState({ projects: [] }); });

const sheet = (createOn: boolean, navigate = vi.fn(), createObserved?: string) => {
  render(<PmSourceSheet target={{ mode: 'saved', server: savedJira(createOn, createObserved) as never }} existing={['jira']} onSaved={() => {}} onClose={() => {}} navigate={navigate} />);
  return navigate;
};
const row = (name: string): HTMLElement => screen.getAllByTestId('pm-tool').find((n) => n.getAttribute('data-tool') === name)!;

describe('studio#1552: where a granted write is asked', () => {
  it('a publish write names the job’s Publish block; a comment or a move names the deliver gate', () => {
    expect(writeAskOf('jira', 'createJiraIssue')).toBe('publish');
    expect(writeAskOf('jira', 'addOrEditJiraIssueComment')).toBe('deliver');
    expect(writeAskOf('github', 'issue_write')).toBe('both');
    expect(writeAskOf('github', 'add_issue_comment')).toBe('deliver');
    expect(writeAskOf('ado', 'createJiraIssue')).toBe('deliver');
    const reviews = toolReviewsOf(savedJira(true).tools, true, 'jira')!;
    expect(reviews.find((t) => t.name === 'createJiraIssue')!.note).toContain('“Publish the plan” block (Create N issues)');
    expect(reviews.find((t) => t.name === 'createJiraIssue')!.note).not.toContain('deliver gate');
    expect(reviews.find((t) => t.name === 'addOrEditJiraIssueComment')!.note).toContain('deliver gate');
    expect(toolGroupsOf('jira', reviews).find((g) => g.key === 'writes')!.reason).toContain('“Publish the plan” block');
  });

  it('the granted line on createJiraIssue names the Publish block, not the deliver gate', async () => {
    sheet(true);
    const granted = within(row('createJiraIssue')).getByTestId('pm-tool-granted');
    expect(granted).toHaveTextContent('Granted: a finished plan’s job asks you before it creates issues, in its “Publish the plan” block.');
    expect(granted).not.toHaveTextContent('deliver gate');
    expect(within(row('addOrEditJiraIssueComment')).getByTestId('pm-tool-granted')).toHaveTextContent('Granted: the deliver gate may ask you to use it.');
    await screen.findByTestId('pm-publish-ready-list');
  });

  it('lists each job whose plan is ready to publish to this source, newest first, linking to its Publish block', async () => {
    const navigate = sheet(true);
    const list = await screen.findByTestId('pm-publish-ready-list');
    const jobs = within(list).getAllByTestId('pm-publish-ready-job');
    expect(jobs.map((j) => j.dataset['run'])).toEqual(['r-new', 'r-old']);
    // The project is in the link's own name: two plans for one Jira project read apart.
    const link = within(jobs[0]!).getByRole('link');
    expect(link).toHaveTextContent('Publish 4 issues to KAN on example.atlassian.net from the plan in Onboarding');
    expect(link).toHaveAttribute('href', linkTo('r-new'));
    expect(link.getAttribute('href')).toBe(`/s/run%3Ar-new?publish=r-new&target=jira%00KAN%40${CLOUD}`);
    // A modified click (a new tab) is the browser's.
    fireEvent.click(link, { metaKey: true });
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith(linkTo('r-new'));
    // Reads only: the run list, then one publish read per finished Compose run (not the bug fix).
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(calls.filter((c) => c.path.includes('/product/publish/')).map((c) => c.path).sort()).toEqual(['/projects/p1/product/publish/r-old', '/projects/p2/product/publish/r-new']);
  });

  it('a published plan, a run not finished or one with no project is not listed; none ready says how to get one', async () => {
    runs = { runs: [compose('r-done', 'p1', 300), compose('r-running', 'p1', 400, 'executing'), compose('r-unfiled', null, 500)] };
    publish = (_p, run) => Promise.resolve(PUBLISH_GET(run, true));
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-none')).toHaveTextContent('No job has a plan ready to publish to jira. Compose a plan from a project’s requirements');
    expect(calls.filter((c) => c.path.includes('/product/publish/')).map((c) => c.path)).toEqual(['/projects/p1/product/publish/r-done']);
  });

  it('a job list crew could not answer says so; one unreadable plan is counted, not hidden', async () => {
    runs = new Error('503');
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-failed')).toHaveTextContent('crew’s job list could not be read');
    cleanup();
    runs = { runs: [compose('r-old', 'p1', 100), compose('r-new', 'p2', 200)] };
    publish = (_p, run) => (run === 'r-old' ? Promise.reject(new Error('500')) : Promise.resolve(PUBLISH_GET(run)));
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-unread')).toHaveTextContent('1 finished plan could not be read, so it is not listed.');
    expect(screen.getAllByTestId('pm-publish-ready-job').map((j) => j.dataset['run'])).toEqual(['r-new']);
    cleanup();
    // None read: nothing claims no plan is ready.
    publish = () => Promise.reject(new Error('500'));
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-unread')).toHaveTextContent('2 finished plans could not be read, so they are not listed. A finished plan’s job page has the “Publish the plan” block.');
    expect(screen.queryByTestId('pm-publish-ready-none')).toBeNull();
    cleanup();
    // An answer with no run list is a list that could not be read, not an empty one.
    runs = { sessions: [] };
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-failed')).toBeInTheDocument();
  });

  it('only the 8 newest finished plans are read, and the older ones are said', async () => {
    runs = { runs: Array.from({ length: 10 }, (_, i) => compose(`c${i}`, 'p1', i)) };
    publish = (_p, run) => Promise.resolve(PUBLISH_GET(run, true));
    sheet(true);
    expect(await screen.findByTestId('pm-publish-ready-none')).toHaveTextContent('None of the 8 newest finished plans is ready to publish to jira.');
    expect(screen.getByTestId('pm-publish-ready-older')).toHaveTextContent('Only the 8 newest finished plans were checked: 2 older ones were not.');
    expect(calls.filter((c) => c.path.includes('/product/publish/'))).toHaveLength(8);
  });

  it('every ready target on this source is listed, each link starting on its own target', async () => {
    runs = { runs: [compose('r1', 'p1', 100)] };
    publish = (_p, run) => {
      const a = PUBLISH_GET(run);
      a.targets.push({ ...a.targets[0]!, repo: `OPS@${CLOUD}`, label: 'OPS on example.atlassian.net' });
      return Promise.resolve(a);
    };
    sheet(true);
    const jobs = await screen.findAllByTestId('pm-publish-ready-job');
    expect(jobs.map((j) => j.dataset['repo'])).toEqual([KAN, `OPS@${CLOUD}`]);
    expect(within(jobs[1]!).getByRole('link')).toHaveAttribute('href', linkTo('r1', `OPS@${CLOUD}`));
  });

  it('a sheet closed before crew answers the job list reads no plan', async () => {
    let answer!: (v: unknown) => void;
    runs = undefined;
    apiFetch.mockImplementationOnce((path: string) => { calls.push({ path, method: 'GET' }); return new Promise((res) => { answer = res; }); });
    render(<PublishReady source="jira" />);
    await waitFor(() => expect(calls.some((c) => c.path === '/runs')).toBe(true));
    cleanup();
    answer({ runs: [compose('r1', 'p1', 1)] });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((c) => c.path.includes('/product/publish/'))).toBe(false);
  });

  it('a source whose credential changes is read again', async () => {
    const view = render(<PublishReady source="jira" readKey="missing" />);
    await screen.findByTestId('pm-publish-ready-list');
    view.rerender(<PublishReady source="jira" readKey="set" />);
    await waitFor(() => expect(calls.filter((c) => c.path === '/runs')).toHaveLength(2));
  });

  it('a granted write whose schema changed since lists nothing and reads nothing', () => {
    sheet(true, vi.fn(), 'changed-hash');
    expect(screen.queryByTestId('pm-publish-ready')).toBeNull();
    expect(calls.some((c) => c.path === '/runs')).toBe(false);
  });

  it('nothing is looked up before the publish write is granted', () => {
    sheet(false);
    expect(screen.queryByTestId('pm-publish-ready')).toBeNull();
    expect(calls.some((c) => c.path === '/runs')).toBe(false);
  });

  it('the Helpers box says it covers reading only, and where writes are granted', () => {
    sheet(true);
    expect(screen.getByTestId('pm-agent-controls-head')).toHaveTextContent('Helpers: reading only');
    expect(screen.getByTestId('pm-agent-controls-reads-only')).toHaveTextContent('They grant no write: each write tool’s row says how it is asked for.');
  });
});

describe('studio#1552: crew’s answers, read', () => {
  it('composedRunsOf keeps finished Compose runs with a project, newest first, at most 8', () => {
    const many = Array.from({ length: 10 }, (_, i) => compose(`c${i}`, 'p1', i));
    expect(composedRunsOf({ runs: many })!.runs.map((r) => r.runId)).toEqual(['c9', 'c8', 'c7', 'c6', 'c5', 'c4', 'c3', 'c2']);
    expect(composedRunsOf({ runs: many })!.older).toBe(2);
    expect(composedRunsOf({ runs: [compose('a', null, 1), compose('b', 'p1', 2, 'failed')] })).toEqual({ runs: [], older: 0 });
    expect(composedRunsOf(null)).toBeNull();
    expect(composedRunsOf({ runs: null })).toBeNull();
  });

  it('readyFor takes the target’s own publishable, and skips another source’s target and a published one', () => {
    const a = publicationsOf(PUBLISH_GET('r1'), 'r1')!;
    expect(readyFor(a, 'jira')).toEqual([{ source: 'jira', repo: KAN, items: 4, target: 'KAN on example.atlassian.net' }]);
    expect(readyFor(a, 'other')).toEqual([]);
    expect(readyFor(publicationsOf(PUBLISH_GET('r1', true), 'r1')!, 'jira')).toEqual([]);
    const refused = PUBLISH_GET('r1');
    refused.targets[0]!.publishable = { ok: false, code: 'write_tool_off', error: 'off' } as never;
    expect(readyFor(publicationsOf(refused, 'r1')!, 'jira')).toEqual([]);
    // crew keeps one publication per run and repository, whichever source sent it.
    const other = PUBLISH_GET('r1', true);
    other.publications[0]!.source = 'jira-2';
    expect(readyFor(publicationsOf(other, 'r1')!, 'jira')).toEqual([]);
  });

  it('GitHub’s issue_write is both its publish and its move, and its granted line says both', () => {
    const r = toolReviewsOf([{ ...tool('issue_write', 'write', true, null), subject: 'mcp:github/issue_write' }], true, 'github')!;
    expect(r[0]!.note).toContain('“Publish the plan” block');
    expect(r[0]!.note).toContain('deliver gate');
  });
});
