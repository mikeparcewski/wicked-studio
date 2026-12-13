import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { GraphKind, RepoEntry, SessionView } from '../src/api/types.js';
import { makeView } from './factories.js';

/**
 * studio#1569: a repo added without a git remote on a team daemon says what to do, in words, and not the indexer's raw usage text.
 * The finding is the engine's own (wicked-core code_graph.rs `TeamGraphGap`, code `team_graph_no_remote`).
 */

const NO_REMOTE = { code: 'team_graph_no_remote', message: 'this daemon keeps repo code graphs on its team store, one per remote, and this repo was registered without its remote, so it has no code graph: register it again from a checkout whose origin is an https:// or ssh:// remote', path: null };
const REPO: RepoEntry = { id: 'billing', name: 'billing', root_path: '/tmp/billing', default_branch: 'main', registered_at: 1_700_000_000, findings: [NO_REMOTE] } as RepoEntry;

const listRepos = vi.fn(() => Promise.resolve({ repos: [REPO] }));
const listRuns = vi.fn((): Promise<{ runs: SessionView[] }> => Promise.resolve({ runs: [] }));
const getRepoGraph = vi.fn(() => Promise.resolve({ graph: null }));
let kindsAnswer: GraphKind[] = [];
const getGraphKindsForRepo = vi.fn(() => Promise.resolve({ kinds: kindsAnswer }));

vi.mock('../src/api/client.js', () => ({
  api: {
    listRepos: () => listRepos(),
    listRuns: () => listRuns(),
    getRepoGraph: () => getRepoGraph(),
    getRepoGitHistory: () => Promise.resolve({ commits: [] }),
    getRepoContributors: () => Promise.resolve({ contributors: [] }),
    getGraphKindsForRepo: () => getGraphKindsForRepo(),
    listRequirements: () => Promise.reject(new Error('no requirements in this suite')),
    listProjects: () => Promise.resolve({ projects: [] }),
    listApps: () => Promise.resolve({ apps: [] }),
  },
  apiFetch: () => Promise.reject(new Error('not in this suite')),
}));

const { RepoDetailPage } = await import('../src/components/RepoDetailPage.js');
const { resetRepoLinks } = await import('../src/store/repoLinks.js');
const { resetRepoKnowledge } = await import('../src/store/repoKnowledge.js');

function ui(repoId: string, liveRuns: readonly SessionView[], search?: string): React.ReactElement {
  return <RepoDetailPage repoId={repoId} {...(search !== undefined ? { search } : {})} onSelectRun={() => {}} navigate={() => {}} onOpenGraph={() => {}} liveRuns={liveRuns} />;
}

beforeEach(() => {
  resetRepoLinks();
  resetRepoKnowledge();
  kindsAnswer = [];
  listRepos.mockReset();
  listRepos.mockResolvedValue({ repos: [REPO] });
  listRuns.mockReset();
  listRuns.mockResolvedValue({ runs: [] });
  getRepoGraph.mockReset();
  getRepoGraph.mockResolvedValue({ graph: null });
  getGraphKindsForRepo.mockClear();
});
afterEach(cleanup);


// Rule proposal:01a07c56-f241: the shared helper shows ApiError.message (translateWireError's output), never raw wire.

describe('a repo with no remote on a team daemon (studio#1569)', () => {
  it('says what is missing and what to do, and shows no indexer usage dump', async () => {
    const failed = makeView({ id: 'o-1', repo_ref: 'billing', workflow_id: 'onboarding', status: 'failed', problem: 'Onboard billing', created_at: 100 });
    (failed.units as unknown as Array<Record<string, unknown>> | undefined)?.push({ id: 'u1', denial_reason: 'Worker FAILED on unit 1: Error: usage: wicked-estate index [<path>] [--db V] [--repo V]' });
    listRuns.mockResolvedValue({ runs: [failed] });
    render(ui('billing', [failed]));
    const why = await screen.findByTestId('repo-not-mapped-why');
    expect(why).toHaveTextContent(/needs this repository's remote/i);
    expect(why).toHaveTextContent(/remove it here, then add it again/i);
    expect(document.body.textContent).not.toMatch(/usage: wicked-estate/);
  });
});
