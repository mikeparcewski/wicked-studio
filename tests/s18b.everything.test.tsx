import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getVersions, type DocSummary } from '../src/api/interactive.js';
import type { Project } from '../src/api/types.js';
import type { RailGroup } from '../src/board/deskModel.js';
import { makeView } from './factories.js';

/**
 * S18b — the classic skins' pieces of value, on the Desk's pages:
 *  - port 1c: the Sessions search (`searchGroups`, a pure fold beside `filterGroups`);
 *  - port 1d: the Made tab's fan-out Cancel and its `?project=` scope (`madeRows(..., kind, project)`);
 *  - port 1e: the project Documents root on `/projects/:id` (lifted from the retired dashboard).
 */

vi.mock('../src/api/interactive.js', async (orig) => ({
  ...await orig<typeof import('../src/api/interactive.js')>(), getVersions: vi.fn(),
}));
vi.mock('../src/components/everything/MadeOpen.js', () => ({ MadeOpen: () => <aside aria-label="Editing document" /> }));

const updateProject = vi.fn();
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, {
    get: (_t, k) => (k === 'updateProject' ? updateProject : () => Promise.resolve({})),
  }),
  apiFetch: () => Promise.resolve({}),
  apiBase: () => '/api/v1',
}));
vi.mock('../src/hooks/useBoardModel.js', async (orig) => {
  const real = await orig<typeof import('../src/hooks/useBoardModel.js')>();
  return { ...real, useBoardModel: () => ({ items: [], unfiled: [], loading: false, error: null, failedAt: null }) };
});

const { madeRows, searchGroups } = await import('../src/board/everythingModel.js');
const { EverythingPage } = await import('../src/components/everything/EverythingPage.js');
const { ProjectDocumentsRoot } = await import('../src/components/ProjectDocumentsRoot.js');
const { useDocsCache } = await import('../src/store/docsCache.js');
const { useProjectsStore } = await import('../src/store/projects.js');

function session(id: string, title: string, runIds: string[] = [id]): RailGroup['sessions'][number] {
  return { id: `run:${id}`, runId: runIds[runIds.length - 1]!, runIds, title, state: 'done', badge: 0, line: 'done', path: `/s/run:${id}`, status: { word: 'Finished', tone: 'ok' }, at: null, launchedAt: null, tag: null };
}
const GROUPS: RailGroup[] = [
  { projectId: 'pay', name: 'Payments', sessions: [session('a', 'Fix the double charge'), session('b', 'Add a refund button')], more: [] },
  { projectId: 'docs', name: 'Docs', sessions: [session('c', 'Write the charge guide')], more: [] },
  { projectId: null, name: 'Not in a project', sessions: [session('d', 'Tidy the readme')], more: [] },
];

describe('searchGroups (port 1c)', () => {
  it('a blank query keeps every group', () => {
    expect(searchGroups(GROUPS, '   ').map((g) => g.sessions.length)).toEqual([2, 1, 1]);
  });

  it('matches the title across groups, case-insensitively, and drops emptied groups', () => {
    const out = searchGroups(GROUPS, 'CHARGE');
    expect(out.map((g) => g.projectId)).toEqual(['pay', 'docs']);
    expect(out.flatMap((g) => g.sessions.map((s) => s.title))).toEqual(['Fix the double charge', 'Write the charge guide']);
  });

  it('every word must match; the problem of any run of the session counts', () => {
    expect(searchGroups(GROUPS, 'charge guide').flatMap((g) => g.sessions.map((s) => s.id))).toEqual(['run:c']);
    const problems: Record<string, string> = { d: 'Rewrite the onboarding section of the README' };
    expect(searchGroups(GROUPS, 'onboarding', (r) => problems[r]).flatMap((g) => g.sessions.map((s) => s.id))).toEqual(['run:d']);
    expect(searchGroups(GROUPS, 'onboarding')).toEqual([]);
  });
});

function doc(name: string, updated: string): DocSummary {
  return { name, kind: 'document', style: null, updated_at: updated } as unknown as DocSummary;
}

describe('madeRows with a project (port 1d)', () => {
  const BY = { pay: [doc('pay-spec', '2026-10-01T00:00:00Z')], docs: [doc('guide', '2026-10-02T00:00:00Z')] };
  it('no project lists every project; a project lists only its own', () => {
    expect(madeRows(BY, [], {}).map((r) => r.title)).toEqual(['guide', 'pay-spec']);
    expect(madeRows(BY, [], {}, 'all', 'pay').map((r) => r.title)).toEqual(['pay-spec']);
    expect(madeRows(BY, [], {}, 'videos', 'pay')).toEqual([]);
  });
});

describe('the Sessions search and the Made tab on /everything', () => {
  beforeEach(() => {
    vi.mocked(getVersions).mockReset().mockResolvedValue({ head: 5, versions: [] });
    useDocsCache.setState({ byProject: {}, unavailable: {}, index: 'absent', census: 'opened', fanoutProgress: null, fanoutDone: false });
    useProjectsStore.setState({ projects: [{ id: 'pay', name: 'Payments', status: 'active' } as unknown as Project] });
  });
  afterEach(cleanup);

  const memo = { ...doc('memo', '2026-10-01T00:00:00Z'), head: 5 };
  const run = makeView({ id: 'r-doc', status: 'completed', project_id: 'pay', extra_write_roots: ['/w/interactive-drafts/memo'] });
  const scoped = '/everything?tab=made&project=docs&open=memo&v=2';
  const bound = '/s/run%3Ar-doc/a/r-doc%3Apay%2Fmemo?size=full&v=2';

  it('offers both projects even under a different kind filter and keeps missing versions read-only', async () => {
    useDocsCache.setState({ index: 'present', census: 'daemon', byProject: { pay: [memo], docs: [memo] } });
    const navigate = vi.fn();
    const show = (search: string) => <EverythingPage runs={[run]} runsLoaded needRows={[]} navigate={navigate} search={search} />;
    const { rerender } = render(show('?tab=made&kind=videos&open=memo&v=2'));
    expect(screen.queryAllByTestId('everything-made-row')).toHaveLength(0);
    const choices = screen.getByTestId('made-link-missing');
    expect(choices).toHaveTextContent('version 2');
    const links = Array.from(choices.querySelectorAll('a'));
    expect(links.map((link) => link.getAttribute('href')).sort()).toEqual([scoped, bound].sort());
    expect(links.find((link) => link.getAttribute('href') === bound)).toHaveTextContent('Payments');
    expect(screen.queryByLabelText('Editing document')).toBeNull();
    expect(getVersions).not.toHaveBeenCalled();
    fireEvent.click(links.find((link) => link.getAttribute('href') === scoped)!);
    expect(navigate).toHaveBeenCalledWith(scoped);
    rerender(show(scoped.slice(scoped.indexOf('?'))));
    await screen.findByText('Version 2 is unavailable for this file.');
    expect(getVersions).toHaveBeenCalledWith('docs', 'memo');
    expect(screen.queryByTestId('artifact-version-frame')).toBeNull();
    expect(screen.queryByLabelText('Editing document')).toBeNull();
  });

  it('keeps the requested version on matching rows only', () => {
    const guide = doc('guide', '2026-10-02T00:00:00Z');
    useDocsCache.setState({ index: 'present', census: 'daemon', byProject: { pay: [memo], docs: [memo, guide] } });
    render(<EverythingPage runs={[run]} runsLoaded needRows={[]} navigate={vi.fn()} search="?tab=made&open=memo&v=2" />);
    expect(screen.getAllByTestId('everything-made-row').map((row) => row.getAttribute('href')).sort())
      .toEqual([bound, scoped, '/everything?tab=made&project=docs&open=guide'].sort());
  });

  it('never opens a cached match while the full list is still being read', async () => {
    useDocsCache.setState({ index: 'present', census: 'opened', byProject: { docs: [memo] } });
    const show = (search: string) => <EverythingPage runs={[]} runsLoaded needRows={[]} navigate={vi.fn()} search={search} />;
    const { rerender } = render(show('?tab=made&open=memo'));
    expect(screen.queryByLabelText('Editing document')).toBeNull();
    rerender(show('?tab=made&open=memo&v=2'));
    expect(screen.queryByTestId('made-linked-version')).toBeNull();
    expect(getVersions).not.toHaveBeenCalled();
    act(() => useDocsCache.setState({ census: 'daemon', byProject: { pay: [memo], docs: [memo] } }));
    expect(getVersions).not.toHaveBeenCalled();
    expect(screen.getByTestId('made-link-missing').querySelector('a[href="' + scoped + '"]')).not.toBeNull();
    rerender(show('?tab=made&project=docs&open=memo&v=2'));
    await screen.findByText('Version 2 is unavailable for this file.');
    expect(getVersions).toHaveBeenCalledWith('docs', 'memo');
  });

  it.each(['absent', 'failed'] as const)('opens the only match by itself when there is no full list (index %s); several still ask', (index) => {
    useDocsCache.setState({ index, census: 'opened', byProject: { docs: [memo] } });
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={vi.fn()} search="?tab=made&open=memo" />);
    expect(screen.getByLabelText('Editing document')).toBeTruthy();
    expect(screen.queryByTestId('made-link-missing')).toBeNull();
    act(() => useDocsCache.setState({ byProject: { pay: [memo], docs: [memo] } }));
    expect(screen.queryByLabelText('Editing document')).toBeNull();
    expect(screen.getByTestId('made-link-missing').querySelectorAll('a')).toHaveLength(2);
  });

  it.each([
    ['absent', '?tab=made&project=docs&open=memo'],
    ['failed', '?tab=made&open=memo'],
    ['present', '?tab=made&project=docs&open=memo'],
  ] as const)('a file that is not listed is not called unavailable (index %s, %s)', (index, search) => {
    useDocsCache.setState({ index, census: index === 'present' ? 'daemon' : 'opened', byProject: {} });
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={vi.fn()} search={search} />);
    const note = screen.getByTestId('made-link-missing');
    expect(note).toHaveTextContent('This file isn’t in the list yet.');
    expect(note).not.toHaveTextContent(/available|selected project/u);
  });

  it('a link to the current version opens the working document; an older one is read-only in a frame with a height', async () => {
    vi.mocked(getVersions).mockResolvedValue({ head: 5, versions: [2, 5].map((v) => ({ version: v, parent: null, feedback_file: null, html_file: `v${v}.html`, created_at: '2026-10-01T00:00:00Z' })) });
    useDocsCache.setState({ index: 'present', census: 'daemon', byProject: { docs: [memo] } });
    const show = (v: number) => <EverythingPage runs={[]} runsLoaded needRows={[]} navigate={vi.fn()} search={`?tab=made&project=docs&open=memo&v=${v}`} />;
    const { rerender } = render(show(5));
    expect(await screen.findByLabelText('Editing document')).toBeTruthy();
    expect(screen.queryByTestId('made-linked-version')).toBeNull();
    rerender(show(2));
    const frame = await screen.findByTestId('artifact-version-frame');
    expect(screen.queryByLabelText('Editing document')).toBeNull();
    // jsdom has no layout: the frame's 100% needs this rule's height, else it falls back to 150px.
    expect(frame.matches('.wk-made-open > .wk-artifact-body:not(.wk-version-message)')).toBe(true);
    expect(readFileSync('src/styles/components.css', 'utf8')).toMatch(/^\.wk-made-open > \.wk-artifact-body:not\(\.wk-version-message\) \{ height: 80vh; \}$/mu);
  });

  it('opens the only match automatically once the full list arrives', () => {
    useDocsCache.setState({ index: 'present', census: 'opened', byProject: { docs: [memo] } });
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={vi.fn()} search="?tab=made&open=memo" />);
    expect(screen.queryByLabelText('Editing document')).toBeNull();
    act(() => useDocsCache.setState({ census: 'daemon' }));
    expect(screen.getByLabelText('Editing document')).toBeTruthy();
  });

  it('everything-search is in the Sessions bar', () => {
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={() => {}} search="?tab=sessions" />);
    expect(screen.getByTestId('everything-search')).toBeTruthy();
  });

  it('Cancel sits beside the fan-out progress sentence and calls cancelFanout', () => {
    const cancelFanout = vi.fn();
    useDocsCache.setState({ fanoutProgress: { done: 1, total: 3, current: 'Payments' }, cancelFanout });
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={() => {}} search="?tab=made" />);
    expect(screen.getByTestId('everything-made-census').textContent).toContain('Asking Payments (1 of 3)');
    fireEvent.click(screen.getByTestId('everything-made-cancel'));
    expect(cancelFanout).toHaveBeenCalledTimes(1);
  });

  it('no fan-out running, no Cancel', () => {
    render(<EverythingPage runs={[]} runsLoaded needRows={[]} navigate={() => {}} search="?tab=made" />);
    expect(screen.queryByTestId('everything-made-cancel')).toBeNull();
  });

  it('?project= narrows the Made rows, says so in the scope line, and a kind chip keeps it', () => {
    useDocsCache.setState({ byProject: { pay: [doc('pay-spec', '2026-10-01T00:00:00Z')], docs: [doc('guide', '2026-10-02T00:00:00Z')] } });
    const navigate = vi.fn();
    render(<EverythingPage runs={[makeView({ id: 'x' })]} runsLoaded needRows={[]} navigate={navigate} search="?tab=made&project=pay" />);
    expect(screen.getAllByTestId('everything-made-row').map((r) => r.getAttribute('data-name'))).toEqual(['pay-spec']);
    expect(screen.getByTestId('everything-scope').textContent).toContain('Payments');
    fireEvent.click(screen.getAllByTestId('everything-kind').find((b) => b.getAttribute('data-kind') === 'documents')!);
    expect(navigate).toHaveBeenLastCalledWith('/everything?tab=made&project=pay&kind=documents', { replace: true });
    fireEvent.click(screen.getByTestId('everything-scope-clear'));
    expect(navigate).toHaveBeenLastCalledWith('/everything?tab=made', { replace: true });
  });
});

describe('the project Documents root (port 1e)', () => {
  const P = { id: 'pay', name: 'Payments', status: 'active' } as unknown as Project;
  beforeEach(() => { updateProject.mockReset(); });
  afterEach(cleanup);

  it('is not shown for the default project', () => {
    render(<ProjectDocumentsRoot projectId="default" project={{ ...P, id: 'default' }} />);
    expect(screen.queryByTestId('project-docs-root')).toBeNull();
  });

  it('Set… saves a root; Change… and Clear rewrite it', async () => {
    const onChanged = vi.fn();
    updateProject.mockResolvedValueOnce({ project: { ...P, interactiveRoot: '/docs/pay' } });
    const { rerender } = render(<ProjectDocumentsRoot projectId="pay" project={P} onChanged={onChanged} />);
    expect(screen.getByTestId('project-docs-root')).toHaveAttribute('data-bound', 'false');
    fireEvent.click(screen.getByTestId('project-docs-root-edit'));
    fireEvent.change(screen.getByTestId('project-docs-root-input'), { target: { value: ' /docs/pay ' } });
    await act(async () => { fireEvent.click(screen.getByTestId('project-docs-root-save')); });
    expect(updateProject).toHaveBeenCalledWith('pay', { interactiveRoot: '/docs/pay' });
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ interactiveRoot: '/docs/pay' })));

    const bound = { ...P, interactiveRoot: '/docs/pay' } as unknown as Project;
    rerender(<ProjectDocumentsRoot projectId="pay" project={bound} onChanged={onChanged} />);
    expect(screen.getByTestId('project-docs-root')).toHaveAttribute('data-bound', 'true');
    expect(screen.getByTestId('project-docs-root-value').textContent).toBe('/docs/pay');
    expect(screen.getByTestId('project-docs-root-edit').textContent).toBe('Change…');
    updateProject.mockResolvedValueOnce({ project: { ...P, interactiveRoot: null } });
    await act(async () => { fireEvent.click(screen.getByTestId('project-docs-root-clear')); });
    expect(updateProject).toHaveBeenLastCalledWith('pay', { interactiveRoot: null });
  });

  it('a refused write says why', async () => {
    updateProject.mockRejectedValueOnce(new Error('root must be absolute'));
    render(<ProjectDocumentsRoot projectId="pay" project={P} />);
    fireEvent.click(screen.getByTestId('project-docs-root-edit'));
    fireEvent.change(screen.getByTestId('project-docs-root-input'), { target: { value: 'rel' } });
    await act(async () => { fireEvent.click(screen.getByTestId('project-docs-root-save')); });
    expect(screen.getByTestId('project-docs-root-error')).toHaveTextContent('root must be absolute');
    expect(screen.getByTestId('project-docs-root-error-detail')).toBeInTheDocument();
  });
});
