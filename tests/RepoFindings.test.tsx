import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { RepoEntry } from '../src/api/types.js';
import { useRoute } from '../src/hooks/useRoute.js';
import {
  REPO_CLEAN, REPO_INTREE_LIVE, REPO_INTREE_NO_LIVE, REPO_PREDATES_FINDINGS, REPO_ROOT_UNRESOLVABLE,
} from './fixtures/wave2.js';
import { makeView } from './factories.js';

/**
 * studio#251 — `RepoEntry.findings[]` (wicked-core#406 via crew#517, api-types 0.32.0)
 * rendered on the repo card (Repositories fleet), the repo detail header and the
 * project page's repo rows. Pinned on the four recorded records: clean (silent),
 * in-tree graph beside a LIVE graph (a warning chip, no action), in-tree graph with
 * NO live graph (the error chip + "Re-run onboarding" wired to the surface's EXISTING
 * onboard trigger), and the unresolvable root (an error chip, no action) — plus a
 * record that predates the field (silent, never a fabricated "no findings").
 */

const REPOS: RepoEntry[] = [REPO_CLEAN, REPO_PREDATES_FINDINGS, REPO_INTREE_LIVE, REPO_INTREE_NO_LIVE, REPO_ROOT_UNRESOLVABLE];

const listRepos = vi.fn(() => Promise.resolve({ repos: REPOS }));
const listRuns = vi.fn(() => Promise.resolve({ runs: [makeView({ id: 'r-1', repo_ref: 'billing', workflow_id: 'onboarding', status: 'completed' })] }));
const rerunOnboarding = vi.fn<(repoId: string) => Promise<{ runId: string }>>(() => Promise.resolve({ runId: 'run-reonboard' }));
const registerRepo = vi.fn<(name: string, rootPath: string) => Promise<{ repo: RepoEntry; onboardRunId: string | null; onboardError?: string }>>();
const cloneAndRegisterRepo = vi.fn<(name: string, gitUrl: string, checkoutPath?: string) => Promise<{ repo: RepoEntry; onboardRunId: string | null; onboardError?: string }>>();
const attachProjectMember = vi.fn<(projectId: string, body: unknown) => Promise<unknown>>(() => Promise.resolve({
  member: {
    id: 'm-new',
    project_id: 'proj-1',
    member_kind: 'crew.repo',
    member_ref: 'billing',
    attached_by: 'studio',
    attached_at: 1,
  },
}));
const getRepoGraph = vi.fn(() => Promise.resolve({ graph: null }));
const getRepoGitHistory = vi.fn(() => Promise.resolve({ commits: [] }));
const getRepoContributors = vi.fn(() => Promise.resolve({ contributors: [] }));

const registrationDiagnostics = vi.fn<() => Promise<unknown>>();
vi.mock('../src/api/diagnostics.js', async (load) => ({
  ...await load<typeof import('../src/api/diagnostics.js')>(),
  getDiagnostics: () => registrationDiagnostics(),
}));

vi.mock('../src/api/client.js', () => ({
  api: {
    listRepos: () => listRepos(),
    listRuns: () => listRuns(),
    rerunOnboarding: (id: string) => rerunOnboarding(id),
    registerRepo: (name: string, rootPath: string) => registerRepo(name, rootPath),
    cloneAndRegisterRepo: (name: string, gitUrl: string, checkoutPath?: string) => cloneAndRegisterRepo(name, gitUrl, checkoutPath),
    getRepoGraph: () => getRepoGraph(),
    getRepoGitHistory: () => getRepoGitHistory(),
    getRepoContributors: () => getRepoContributors(),
    listProjects: () => Promise.resolve({ projects: [] }),
    attachProjectMember: (projectId: string, body: unknown) => attachProjectMember(projectId, body),
    detachProjectMember: () => Promise.reject(new Error('not in this suite')),
  },
}));

const { RepoFindings, findingNeedsReonboard, findingSeverity, findingLabel } = await import('../src/components/RepoFindings.js');
const { RepositoriesPanel } = await import('../src/components/RepositoriesPanel.js');
const { RepoDetailPage } = await import('../src/components/RepoDetailPage.js');
const { ProjectRepositories } = await import('../src/components/ProjectRepositories.js');
const { clearRepoCache, fetchReposCached } = await import('../src/store/repoCache.js');

beforeEach(() => {
  registrationDiagnostics.mockReset().mockRejectedValue(new Error('diagnostics unavailable'));
  listRepos.mockClear();
  rerunOnboarding.mockClear();
  registerRepo.mockReset();
  cloneAndRegisterRepo.mockReset();
  attachProjectMember.mockClear();
  window.history.replaceState(null, '', '/');
  clearRepoCache();
});
afterEach(() => cleanup());

describe('the finding rule (module functions)', () => {
  it('classifies the three recorded codes: live in-tree = warning, no-live in-tree = error + re-onboard, unresolvable = error', () => {
    const live = REPO_INTREE_LIVE.findings![0]!;
    const noLive = REPO_INTREE_NO_LIVE.findings![0]!;
    const root = REPO_ROOT_UNRESOLVABLE.findings![0]!;
    expect(findingNeedsReonboard(live)).toBe(false);
    expect(findingNeedsReonboard(noLive)).toBe(true);
    expect(findingNeedsReonboard(root)).toBe(false);
    expect(findingSeverity(live)).toBe('warning');
    expect(findingSeverity(noLive)).toBe('error');
    expect(findingSeverity(root)).toBe('error');
    expect(findingLabel(live)).toBe('An old code map saved inside this checkout is ignored; the current one is used.');
    expect(findingLabel(noLive)).toBe('This repository has no code map yet. Re-run onboarding to build it.');
    expect(findingLabel(root)).toBe('Studio’s service has nowhere to keep code maps, so this repository can’t be mapped.');
    // Forward-additive: an unknown code renders as a warning under its own name.
    const unknown = { code: 'some_new_code', message: 'x', path: null };
    expect(findingSeverity(unknown)).toBe('warning');
    expect(findingLabel(unknown)).toBe('Some new code.');
  });

  it('CONTRACT: the re-onboard rule keys on the sentence wicked-core pins in its own tests', () => {
    // The wire has no machine-readable sub-state (both forms share `code: in_tree_code_graph_ignored`),
    // so this UI keys on the remedy words core's `repo.rs` emits in `code_graph_db_and_findings` and
    // pins in `the_record_publishes_the_root_path_and_reports_an_in_tree_graph` (asserts the no-live
    // form `contains("re-run onboarding")` and NOT `"the live graph is"`) and
    // `registration_ignores_an_in_tree_graph_and_reports_it`. If core rewords the remedy, this test
    // fails here first — the row would otherwise silently downgrade from error + button to a warning.
    const noLive = (repoId: string, db: string): string =>
      `/w2/repos/${repoId}/.codegraph exists in the checkout — a code graph an older wicked-core indexed IN the ` +
      'working tree. It is ignored (no graph has been indexed under the state home yet — re-run onboarding ' +
      `(POST /repos/${repoId}/onboard) to build ${db}; never inside the repository). Delete \`.codegraph/\` from ` +
      'the checkout — and `git rm --cached` it if the repository tracks it — to clear this finding (core#406).';
    const live = (repoId: string, db: string): string =>
      `/w2/repos/${repoId}/.codegraph exists in the checkout — a code graph an older wicked-core indexed IN the ` +
      `working tree. It is ignored (the live graph is ${db}; never inside the repository). Delete \`.codegraph/\` ` +
      'from the checkout — and `git rm --cached` it if the repository tracks it — to clear this finding (core#406).';
    const unresolvedRoot =
      'no live graph path resolves yet — see the `code_graph_root_unresolvable` finding; once one does it will be under the daemon state home';
    const code = 'in_tree_code_graph_ignored';
    expect(findingNeedsReonboard({ code, message: noLive('acme', '/w2/state/repo-graphs/acme-1/estate.db'), path: '/w2/repos/acme/.codegraph' })).toBe(true);
    expect(findingNeedsReonboard({ code, message: live('acme', '/w2/state/repo-graphs/acme-1/estate.db'), path: '/w2/repos/acme/.codegraph' })).toBe(false);
    // The third `live` sentence (no root resolves) names the OTHER finding, not the re-run remedy.
    expect(findingNeedsReonboard({ code, message: `x exists in the checkout … It is ignored (${unresolvedRoot}; never inside the repository).`, path: null })).toBe(false);
    // The rule is scoped to the in-tree code: the remedy words on any other code never grow a button.
    expect(findingNeedsReonboard({ code: 'code_graph_root_unresolvable', message: 're-run onboarding', path: null })).toBe(false);
  });

  it('renders NOTHING for an absent or empty findings array', () => {
    const { container } = render(
      <>
        <RepoFindings findings={undefined} />
        <RepoFindings findings={[]} />
      </>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('the host\'s shared lock (`disabled`) disables the action WITHOUT claiming this repo is starting', () => {
    render(<RepoFindings findings={REPO_INTREE_NO_LIVE.findings} onRerunOnboarding={() => undefined} disabled />);
    const button = screen.getByTestId('repo-findings-reonboard');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Re-run onboarding');
  });

  it('states the remedy without a button when the host has no onboarding trigger', () => {
    render(<RepoFindings findings={REPO_INTREE_NO_LIVE.findings} />);
    const row = screen.getByTestId('repo-findings-row');
    expect(row).toHaveAttribute('data-reonboard', 'true');
    expect(row.textContent).toContain('Re-run onboarding to build it');
    expect(screen.queryByTestId('repo-findings-reonboard')).toBeNull();
  });
});

describe('the Repositories list (RepositoriesPanel)', () => {
  it('says findings on the repository’s page, not under its row: the row reads the gap in words', async () => {
    render(<RepositoriesPanel navigate={() => undefined} />);
    await screen.findByTestId('repos-list');
    const cards = screen.getAllByTestId('repo-card');
    const card = (id: string): HTMLElement => cards.find((c) => c.getAttribute('data-repo-id') === id)!;
    for (const id of ['billing', 'legacy', 'studio-api', 'wicked-studio', 'orphan']) {
      expect(within(card(id)).queryByTestId('repo-card-findings')).toBeNull();
    }
    expect(within(card('wicked-studio')).getByTestId('repo-row-line')).toHaveTextContent('No code map');
    expect(within(card('orphan')).getByTestId('repo-row-line')).toHaveTextContent('No place to keep a code map');
  });

  it('on the repository’s page, a tidy-up finding is a warning with no action; the no-live-graph one offers Re-run onboarding', async () => {
    render(<RepoDetailPage repoId="studio-api" onSelectRun={() => undefined} navigate={() => undefined} onOpenGraph={() => undefined} />);
    const live = within(await screen.findByTestId('repo-alerts')).getByTestId('repo-findings-row');
    expect(live).toHaveAttribute('data-code', 'in_tree_code_graph_ignored');
    expect(live).toHaveAttribute('data-severity', 'warning');
    expect(within(live).queryByTestId('repo-findings-reonboard')).toBeNull();
    cleanup();
    render(<RepoDetailPage repoId="orphan" onSelectRun={() => undefined} navigate={() => undefined} onOpenGraph={() => undefined} search="?tab=jobs" />);
    const root = within(await screen.findByTestId('repo-alerts')).getByTestId('repo-findings-row');
    expect(root).toHaveAttribute('data-code', 'code_graph_root_unresolvable');
    expect(root).toHaveAttribute('data-severity', 'error');
    expect(within(root).queryByTestId('repo-findings-reonboard')).toBeNull();
  });
});


describe('the repo detail header (RepoDetailPage)', () => {
  it('renders the finding under the root path and wires Re-run onboarding to the page trigger', async () => {
    const onSelectRun = vi.fn();
    render(<RepoDetailPage repoId="wicked-studio" onSelectRun={onSelectRun} navigate={() => undefined} onOpenGraph={() => undefined} />);
    const block = await screen.findByTestId('repo-findings');
    expect(block).toHaveAttribute('data-count', '1');
    const row = within(block).getByTestId('repo-findings-row');
    expect(row).toHaveAttribute('data-reonboard', 'true');
    // The default layer is plain words; the API path is only inside Technical details (UX-003, audit row 43).
    expect(row.querySelector('.wk-pg-repo-finding-text')!.textContent).toBe('This repository has no code map yet. Re-run onboarding to build it.');
    expect(row.querySelector('.wk-pg-repo-finding-text')!.textContent).not.toMatch(/POST \/|core#|\.codegraph/);
    expect(within(block).getByTestId('repo-findings-detail').textContent).toContain('re-run onboarding (POST /repos/wicked-studio/onboard)');
    fireEvent.click(within(block).getByTestId('repo-findings-reonboard'));
    await waitFor(() => expect(rerunOnboarding).toHaveBeenCalledWith('wicked-studio'));
    await waitFor(() => expect(onSelectRun).toHaveBeenCalledWith('run-reonboard'));
  });

  it('a clean record shows no findings block — and no empty spacer under the root path', async () => {
    const { container } = render(<RepoDetailPage repoId="billing" onSelectRun={() => undefined} navigate={() => undefined} onOpenGraph={() => undefined} />);
    await screen.findByRole('heading', { name: 'billing' });
    expect(screen.queryByTestId('repo-findings')).toBeNull();
    expect(container.querySelector('.mt-2:empty')).toBeNull();
  });
});

describe('the project page repo rows (ProjectRepositories)', () => {
  const MEMBERS = [
    { id: 'm-1', project_id: 'p-1', member_kind: 'crew.repo', member_ref: 'wicked-studio', attached_by: 'studio', attached_at: 1_757_500_000_000 },
    { id: 'm-2', project_id: 'p-1', member_kind: 'crew.repo', member_ref: 'billing', attached_by: 'studio', attached_at: 1_757_500_000_000 },
  ] as never[];

  it('renders findings once the registry cache is warm, states the started run inline, and stays silent for a clean member', async () => {
    await fetchReposCached(); // the palette / picker gesture warmed the ONE session cache
    render(<ProjectRepositories projectId="p-1" members={MEMBERS} onMembersChange={() => undefined} />);
    const rows = screen.getAllByTestId('project-repo-row');
    expect(rows).toHaveLength(2);
    const blocks = screen.getAllByTestId('project-repo-findings');
    expect(blocks, 'billing is clean — only wicked-studio carries a block').toHaveLength(1);
    // The clean member gets no padded wrapper either — silent means silent.
    const billingRow = rows.find((r) => r.getAttribute('data-repo') === 'billing')!;
    expect(billingRow.parentElement!.children).toHaveLength(1);
    fireEvent.click(within(blocks[0]!).getByTestId('project-repo-findings-reonboard'));
    await waitFor(() => expect(rerunOnboarding).toHaveBeenCalledWith('wicked-studio'));
    const note = await screen.findByTestId('project-repo-reonboard-note');
    expect(note).toHaveAttribute('data-failed', 'false');
    expect(note.textContent).toContain('onboarding run run-reonboard started');
  });

  it('the re-run holds the section\'s ONE mutation lock: Detach is disabled while it is in flight and released after', async () => {
    let release: (v: { runId: string }) => void = () => undefined;
    rerunOnboarding.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    await fetchReposCached();
    render(<ProjectRepositories projectId="p-1" members={MEMBERS} onMembersChange={() => undefined} />);
    fireEvent.click(screen.getByTestId('project-repo-findings-reonboard'));
    await waitFor(() => expect(screen.getByTestId('project-repo-findings-reonboard')).toBeDisabled());
    for (const b of screen.getAllByTestId('project-repo-detach')) expect(b).toBeDisabled();
    release({ runId: 'run-late' });
    await screen.findByTestId('project-repo-reonboard-note');
    expect(screen.getByTestId('project-repo-findings-reonboard')).not.toBeDisabled();
    for (const b of screen.getAllByTestId('project-repo-detach')) expect(b).not.toBeDisabled();
  });

  it('a refused re-run is stated as a failure, not swallowed', async () => {
    rerunOnboarding.mockRejectedValueOnce(new Error('the daemon refused this — repo is already onboarding'));
    await fetchReposCached();
    render(<ProjectRepositories projectId="p-1" members={MEMBERS} onMembersChange={() => undefined} />);
    fireEvent.click(screen.getByTestId('project-repo-findings-reonboard'));
    const note = await screen.findByTestId('project-repo-reonboard-note');
    expect(note).toHaveAttribute('data-failed', 'true');
    expect(note.textContent).toContain('re-run refused: the daemon refused this — repo is already onboarding');
  });
});

describe('first-run C2 (review): the banner says crew\'s first line, never a home path', () => {
  it('a non-estate failure shows its first line plainly; the whole text (masked) stays under Technical details', async () => {
    const win = 'C:' + '\\\\' + ['Users', 'alice', 'repo'].join('\\\\');
    const reason = `the daemon refused this (500) — spawn wicked-core ENOENT {"path":"${win}"}\nstack line 2`;
    window.history.replaceState({ onboardError: reason }, '', '/repo-detail/billing');
    render(<RepoDetailPage repoId="billing" onSelectRun={vi.fn()} navigate={() => undefined} onOpenGraph={() => undefined} search="?tab=settings" />);
    const notice = await screen.findByTestId('repo-onboard-error');
    const lead = notice.querySelector('.wk-state-banner-text')!;
    expect(lead.textContent).toBe('Registered. Onboarding couldn’t start: spawn wicked-core ENOENT {"path":"~\\repo"}');
    expect(lead.textContent).not.toContain('stack line 2');
    expect(notice.textContent).not.toMatch(/Users[\\/]+alice/);
    expect(notice.textContent).toContain('Technical details');
  });
});

describe('registering a repo whose onboarding cannot start (wicked-crew#1019)', () => {
  const ONBOARD_REASON =
    "workflow 'onboarding' cannot start — unresolved tool dependencies: phase 'index' requires tool 'wicked-estate' (not found on PATH /Users/alice/.local/bin)";

  it.each(['local', 'remote'])('%s: a 201 with onboardError still attaches the project member and navigates with the reason', async (source) => {
    const route = renderHook(() => useRoute());
    const navigate = vi.fn(route.result.current.navigate);
    const register = source === 'remote' ? cloneAndRegisterRepo : registerRepo;
    register.mockResolvedValueOnce({
      repo: REPO_CLEAN,
      onboardRunId: null,
      onboardError: ONBOARD_REASON,
    });

    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={navigate} ambientProject="proj-1" autoShowRegister />);
    await screen.findByTestId('repos-empty');

    if (source === 'remote') {
      fireEvent.click(screen.getByRole('radio', { name: 'From a URL' }));
      fireEvent.change(screen.getByTestId('repo-git-url'), { target: { value: 'https://example.com/billing.git' } });
    } else {
      fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '/w2/repos/billing' } });
    }
    fireEvent.click(screen.getByTestId('repo-register-submit'));

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    if (source === 'remote') {
      expect(cloneAndRegisterRepo).toHaveBeenCalledWith('billing', 'https://example.com/billing.git', undefined);
    } else {
      expect(registerRepo).toHaveBeenCalledWith('billing', '/w2/repos/billing');
    }
    await waitFor(() =>
      expect(attachProjectMember).toHaveBeenCalledWith('proj-1', {
        kind: 'crew.repo',
        ref: 'billing',
        attachedBy: 'studio',
      }),
    );
    // Registered from a project: its page carries the project (a launch there files under it).
    expect(navigate).toHaveBeenCalledWith('/repo-detail/billing?project=proj-1', {
      state: { onboardError: ONBOARD_REASON },
    });
    expect(screen.queryByTestId('repo-register-error')).toBeNull();
    expect(screen.queryByTestId('repo-register')).toBeNull();
    expect(window.location.pathname).toBe('/repo-detail/billing');
    expect(screen.queryByTestId('repos-empty')).toBeNull();
    expect(route.result.current).toMatchObject({ panel: 'repo-detail', repoId: 'billing' });
    expect(window.history.state).toMatchObject({ onboardError: ONBOARD_REASON });
  });

  it('the detail page shows the reason and Re-run onboarding starts a run', async () => {
    const onSelectRun = vi.fn();
    window.history.replaceState({ onboardError: ONBOARD_REASON }, '', '/repo-detail/billing');

    render(<RepoDetailPage repoId="billing" onSelectRun={onSelectRun} navigate={() => undefined} onOpenGraph={() => undefined} search="?tab=settings" />);
    const notice = await screen.findByTestId('repo-onboard-error');
    expect(notice.textContent).toContain('Registered. Onboarding couldn’t start:');
    expect(notice.textContent).toContain("unresolved tool dependencies: phase 'index' requires tool 'wicked-estate'");
    // Home paths inside the error text are abbreviated in the default layer.
    expect(notice.textContent).toContain('~/.local/bin');
    expect(notice.textContent).not.toContain('/Users/alice');

    const rerunBtn = screen.getByTestId('repo-run-onboarding');
    expect(rerunBtn).toHaveTextContent('Re-run onboarding');
    fireEvent.click(rerunBtn);
    await waitFor(() => expect(rerunOnboarding).toHaveBeenCalledWith('billing'));
    await waitFor(() => expect(onSelectRun).toHaveBeenCalledWith('run-reonboard'));
    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
    expect(window.history.state).not.toHaveProperty('onboardError');
  });

  it('dismissing the notice keeps it dismissed after remount and preserves other view state', async () => {
    window.history.replaceState({ onboardError: ONBOARD_REASON, 'wk.inApp': true }, '', '/repo-detail/billing');
    const props = { repoId: 'billing', onSelectRun: vi.fn(), navigate: vi.fn(), onOpenGraph: vi.fn() };
    const page = render(<RepoDetailPage {...props} search="?tab=settings" />);
    const notice = await screen.findByTestId('repo-onboard-error');

    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }));

    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
    expect(window.history.state).toEqual({ 'wk.inApp': true });
    expect(rerunOnboarding).not.toHaveBeenCalled();
    page.unmount();
    render(<RepoDetailPage {...props} search="?tab=settings" />);
    await screen.findByRole('heading', { name: 'billing' });
    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
  });

  it('shows a rejected re-run as a re-run failure, with the reason', async () => {
    rerunOnboarding.mockRejectedValueOnce(new Error('the required indexing tool is unavailable'));
    const onSelectRun = vi.fn();
    render(<RepoDetailPage repoId="billing" onSelectRun={onSelectRun} navigate={vi.fn()} onOpenGraph={vi.fn()} search="?tab=settings" />);
    fireEvent.click(await screen.findByTestId('repo-run-onboarding'));

    expect(await screen.findByTestId('repo-onboard-error')).toHaveTextContent(
      'Couldn’t start onboarding: the required indexing tool is unavailable',
    );
    expect(onSelectRun).not.toHaveBeenCalled();
    expect(screen.getByTestId('repo-run-onboarding')).toBeEnabled();
  });

  it.each(['rejects', 'resolves'])('ignores repo-a’s re-run when it %s after switching to repo-b', async (outcome) => {
    const repos = ['repo-a', 'repo-b'].map((id) => ({ ...REPO_CLEAN, id, name: id }));
    listRepos.mockResolvedValueOnce({ repos }).mockResolvedValueOnce({ repos });
    let settleA!: () => void;
    let settleB!: () => void;
    rerunOnboarding.mockReturnValueOnce(new Promise((resolve, reject) => {
      settleA = () => outcome === 'rejects' ? reject(new Error('repo-a failed')) : resolve({ runId: 'run-a' });
    }));
    rerunOnboarding.mockReturnValueOnce(new Promise((resolve) => {
      settleB = () => resolve({ runId: 'run-b' });
    }));
    const props = { onSelectRun: vi.fn(), navigate: vi.fn(), onOpenGraph: vi.fn() };
    const page = render(<RepoDetailPage {...props} repoId="repo-a" search="?tab=settings" />);
    fireEvent.click(await screen.findByTestId('repo-run-onboarding'));
    expect(rerunOnboarding).toHaveBeenCalledWith('repo-a');

    page.rerender(<RepoDetailPage {...props} repoId="repo-b" search="?tab=settings" />);
    await screen.findByRole('heading', { name: 'repo-b' });
    expect(screen.getByTestId('repo-run-onboarding')).toBeEnabled();
    fireEvent.click(screen.getByTestId('repo-run-onboarding'));
    expect(rerunOnboarding).toHaveBeenCalledWith('repo-b');

    await act(async () => { settleA(); });

    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
    expect(props.onSelectRun).not.toHaveBeenCalled();
    expect(screen.getByTestId('repo-run-onboarding')).toBeDisabled();
    await act(async () => { settleB(); });
    expect(props.onSelectRun).toHaveBeenCalledExactlyOnceWith('run-b');
    expect(screen.getByTestId('repo-run-onboarding')).toBeEnabled();
  });

  it('reads the current entry on same-repo navigation and Back/Forward', async () => {
    window.history.replaceState({ onboardError: ONBOARD_REASON }, '', '/repo-detail/billing');
    const route = renderHook(() => useRoute());
    render(<RepoDetailPage repoId="billing" onSelectRun={vi.fn()} navigate={route.result.current.navigate} onOpenGraph={vi.fn()} search="?tab=settings" />);
    expect(await screen.findByTestId('repo-onboard-error')).toHaveTextContent('unresolved tool dependencies');

    act(() => route.result.current.navigate('/repo-detail/billing', { state: { onboardError: 'Another registration failed' } }));
    expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('Another registration failed');
    act(() => route.result.current.navigate('/repo-detail/billing'));
    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();

    act(() => window.history.back());
    await waitFor(() => expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('Another registration failed'));
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('unresolved tool dependencies'));
    act(() => window.history.forward());
    await waitFor(() => expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('Another registration failed'));
    act(() => window.history.forward());
    await waitFor(() => expect(screen.queryByTestId('repo-onboard-error')).toBeNull());
  });

  it('keeps a re-run failure separate from a registration notice restored by Back', async () => {
    window.history.replaceState({ onboardError: ONBOARD_REASON }, '', '/repo-detail/billing');
    const route = renderHook(() => useRoute());
    act(() => route.result.current.navigate('/repo-detail/billing', { state: { onboardError: 'New registration failed' } }));
    rerunOnboarding.mockRejectedValueOnce(new Error('re-run refused'));
    render(<RepoDetailPage repoId="billing" onSelectRun={vi.fn()} navigate={route.result.current.navigate} onOpenGraph={vi.fn()} search="?tab=settings" />);
    fireEvent.click(await screen.findByTestId('repo-run-onboarding'));
    expect(await screen.findByTestId('repo-onboard-error')).toHaveTextContent('Couldn’t start onboarding: re-run refused');
    expect(window.history.state).not.toHaveProperty('onboardError');

    act(() => window.history.back());
    await waitFor(() => expect(window.history.state).toHaveProperty('onboardError', ONBOARD_REASON));
    expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('Couldn’t start onboarding: re-run refused');
    fireEvent.click(within(screen.getByTestId('repo-onboard-error')).getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByTestId('repo-onboard-error')).toHaveTextContent('Registered. Onboarding couldn’t start:');
    expect(window.history.state).toHaveProperty('onboardError', ONBOARD_REASON);
    fireEvent.click(within(screen.getByTestId('repo-onboard-error')).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
    expect(window.history.state).not.toHaveProperty('onboardError');
  });

  it('the normal 201 path is unchanged', async () => {
    const navigate = vi.fn();
    registerRepo.mockResolvedValueOnce({
      repo: REPO_CLEAN,
      onboardRunId: 'run-onboard-ok',
    });

    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={navigate} ambientProject="proj-1" autoShowRegister />);
    await screen.findByTestId('repos-empty');

    fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '/w2/repos/billing' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));

    await waitFor(() =>
      expect(attachProjectMember).toHaveBeenCalledWith('proj-1', {
        kind: 'crew.repo',
        ref: 'billing',
        attachedBy: 'studio',
      }),
    );
    expect(navigate).toHaveBeenCalledWith('/repo-detail/billing?project=proj-1');
    expect(navigate).toHaveBeenCalledTimes(1);

    cleanup();
    render(<RepoDetailPage repoId="billing" onSelectRun={() => undefined} navigate={() => undefined} onOpenGraph={() => undefined} />);
    await screen.findByRole('heading', { name: 'billing' });
    expect(screen.queryByTestId('repo-onboard-error')).toBeNull();
  });
});

describe('first-run-2 C1: a missing folder shows crew’s own sentence', () => {
  it('crew’s plain 400 reason is the line; nothing generic, no duplicate under Technical details', async () => {
    const { ApiError } = await import('../src/api/errors.js');
    registerRepo.mockRejectedValueOnce(new ApiError(400, 'There is no folder at ~/code/nope. Check the path and try again.', {
      code: 'repo_path_missing', error: 'There is no folder at ~/code/nope. Check the path and try again.',
    }));
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '~/code/nope' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    expect(banner.textContent).toContain('There is no folder at ~/code/nope. Check the path and try again.');
    expect(banner.textContent).not.toMatch(/Couldn’t load|the daemon refused this|Technical details/);
  });


  it.each([
    { source: 'local', inCatalog: true, hint: 'Open Skills to see its state' },
    { source: 'remote', inCatalog: false, hint: 'Open Skills to see its state' },
  ] as const)('keeps the $source entry and links to Skills for a blocked first launch', async ({ source, inCatalog, hint }) => {
    const { ApiError } = await import('../src/api/errors.js');
    const wire = 'private diagnostics, no direct commands in the headline';
    const register = source === 'local' ? registerRepo : cloneAndRegisterRepo;
    register.mockRejectedValueOnce(new ApiError(422, wire, {
      code: 'base_skill_refused', error: wire, baseSkill: { inCatalog }, remedy: 'disable protection',
    }));
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    if (source === 'remote') fireEvent.click(screen.getByRole('radio', { name: 'From a URL' }));
    const field = screen.getByTestId(source === 'local' ? 'repo-path' : 'repo-git-url') as HTMLInputElement;
    const value = source === 'local' ? '~/code/sample' : 'https://example.org/sample.git';
    fireEvent.change(field, { target: { value } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    expect(banner.textContent).toContain('a skill that every job needs isn’t ready');
    expect(banner.textContent).toContain(hint);
    // Studio's sentence is a general one here, so Crew's answer is offered, closed; nothing of it is in what is read first.
    const details = banner.querySelector('details')!;
    expect(details.open).toBe(false);
    const visible = banner.cloneNode(true) as HTMLElement;
    visible.querySelector('details')!.remove();
    expect(visible.textContent).not.toMatch(/private diagnostics|disable protection|Couldn’t load|missing uv|Publish/);
    const link = screen.getByRole('link', { name: /Open Skills in a new tab/ });
    expect(link.getAttribute('href')).toBe('/skills');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(field.value).toBe(value);
    expect(register).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('repo-register-submit').hasAttribute('disabled')).toBe(false);
  });

  it.each([
    { reason: 'Install uv on this machine', hint: 'Crew reported uv was missing' },
    { reason: 'uv sync failed', hint: 'The Crew log has the uv error' },
  ])('reports the confirmed setup failure at registration ($reason)', async ({ reason, hint }) => {
    const { ApiError } = await import('../src/api/errors.js');
    const wire = 'required skill unavailable';
    registerRepo.mockRejectedValueOnce(new ApiError(422, wire, { code: 'base_skill_refused', error: wire }));
    registrationDiagnostics.mockResolvedValueOnce({ skills: {
      state: 'blocked', findings: [{ kind: 'skills.blocked', severity: 'error', message: reason + ' /private/never-display' }],
    } });
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    expect(registrationDiagnostics).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '~/code/sample' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    await waitFor(() => expect(banner.textContent).toContain(hint));
    expect(banner.textContent).not.toContain('/private/');
    expect(registerRepo).toHaveBeenCalledTimes(1);
    expect(registrationDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('keeps a different 422 under Technical details and does not suggest publishing skills', async () => {
    const { ApiError } = await import('../src/api/errors.js');
    const wire = 'something else';
    registerRepo.mockRejectedValueOnce(new ApiError(422, wire, { code: 'other', error: wire }));
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '~/code/sample' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    expect(banner.textContent).toContain('Technical details');
    expect(screen.queryByRole('link', { name: /Open Skills in a new tab/ })).toBeNull();
  });

  it('a refused private clone (repo_clone_denied) shows crew’s sentence as the headline', async () => {
    const { ApiError } = await import('../src/api/errors.js');
    const said = 'The clone of https://example.com/private.git was refused. To add a private repository, use On this computer.';
    const err = new ApiError(400, said, { code: 'repo_clone_denied', error: said });
    cloneAndRegisterRepo.mockRejectedValueOnce(err);
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    fireEvent.click(screen.getByRole('radio', { name: 'From a URL' }));
    fireEvent.change(screen.getByTestId('repo-git-url'), { target: { value: 'https://example.com/private.git' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    expect(err.status).toBe(400);
    expect(banner.querySelector('.wk-state-banner-text')!.textContent).toBe(err.wire);
    expect(banner.textContent).not.toMatch(/Couldn’t load/);
  });

  it('a refusal crew did not name keeps the plain line with its raw text under Technical details', async () => {
    const { ApiError } = await import('../src/api/errors.js');
    registerRepo.mockRejectedValueOnce(new ApiError(400, 'engine said something odd', { error: 'engine said something odd' }));
    listRepos.mockResolvedValueOnce({ repos: [] });
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repos-empty');
    fireEvent.change(screen.getByTestId('repo-path'), { target: { value: '~/code/odd' } });
    fireEvent.click(screen.getByTestId('repo-register-submit'));
    const banner = await screen.findByTestId('repo-register-error');
    expect(banner.querySelector('.wk-state-banner-text')!.textContent).toMatch(/^Crew reported a problem while adding this repository\. Studio doesn’t recognise the reason/);
    expect(banner.textContent).toContain('Technical details');
  });
});
