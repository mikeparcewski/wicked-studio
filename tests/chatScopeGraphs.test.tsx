/** Where the chat offers a repository's graphs, it says what Understand says: state, value and the age warning. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoEntry, SessionView } from '../src/api/types.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { ChatScopeRepos } from '../src/components/graph/RepoGraphButtons.js';
import { conversationPath } from '../src/board/sessionModel.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { clearRepoCache } from '../src/store/repoCache.js';
import { resetRepoKnowledge } from '../src/store/repoKnowledge.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { makeView } from './factories.js';
import { CHAT_ROSTER, READY_CHAT_CAPS, stubChatCrew } from './fixtures/chatWorkspace.js';

vi.mock('../src/components/RepoGraphModal.js', () => ({
  RepoGraphModal: ({ repo, initialView }: { repo: RepoEntry; initialView: string }) => <div data-testid="graph-stub">{repo.id} {initialView}</div>,
}));

const DAY = 86_400;
const secs = Math.floor(Date.now() / 1000);
const REPOS = ['alpha', 'beta'].map((name) => ({ id: name, name, root_path: '/code/' + name, default_branch: 'main', registered_at: 1 })) as RepoEntry[];
const indexed = (repo: string, daysAgo: number): SessionView => makeView({ id: 'onb-' + repo, repo_ref: repo, workflow_id: 'onboarding', status: 'completed', created_at: secs - daysAgo * DAY });
const RUNS = [indexed('alpha', 30), indexed('beta', 1)];
const original = useCapabilities.getState();
/** Every graph or requirements read, in order. */
let reads: string[];
let broken: string | null;

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  reads = []; broken = null;
  resetRepoKnowledge(); clearRepoCache();
  setCachedRoster(CHAT_ROSTER);
  useCapabilities.setState({ ...original, ...READY_CHAT_CAPS, loaded: true });
  stubChatCrew({ repos: REPOS, answer: (path, _init, url) => {
    if (path === '/governance/graph') {
      const repo = url.searchParams.get('repo');
      reads.push('graph:' + repo);
      return repo === broken ? Response.json({ error: 'down' }, { status: 500 })
        : Response.json({ kinds: [{ kind: 'File', count: 200 }, { kind: 'Function', count: 1800 }, { kind: 'domain', count: 3 }] });
    }
    const reqs = /^\/repos\/([^/]+)\/requirements$/.exec(path);
    if (reqs !== null) {
      reads.push('reqs:' + reqs[1]);
      return Response.json({ total: 0, corpus: 0, offset: 0, limit: 1, items: [], source: 'store', graphBuild: { generation: 2, coverage: null, behind: reqs[1] === 'alpha' } });
    }
    if (path === '/chats/c1') return Response.json({ chatId: 'c1', seats: ['codex'], scope: { kind: 'repos', repos: [{ id: 'alpha', name: 'alpha' }], graph: { bound: true, reason: 'indexed' }, dangling: [] } });
    return null;
  } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useCapabilities.setState(original, true); clearCachedRoster(); clearRepoCache(); resetRepoKnowledge(); });

async function unfold(): Promise<void> {
  const list = await screen.findByTestId('chat-scope-repos') as HTMLDetailsElement;
  await act(async () => { list.open = true; fireEvent(list, new Event('toggle')); });
}
const row = (id: string) => screen.getAllByTestId('chat-scope-repo').find((r) => r.dataset['repoId'] === id)!;

describe('the graphs offered in the chat', () => {
  it('reads nothing until the list is opened, then says state, value and warning in words', async () => {
    render(<ChatScopeRepos scoped={REPOS} registered={REPOS} runs={RUNS} onOpenGraph={vi.fn()} />);
    expect(screen.getByText('Repositories in scope (2)')).toBeInTheDocument();
    expect(reads).toEqual([]);
    await unfold();
    await waitFor(() => expect(within(row('alpha')).getByTestId('understand-graph-open')).toHaveTextContent('2k symbols'));
    const code = within(row('alpha')).getByTestId('understand-graph-open');
    expect(code).toHaveAttribute('data-tone', 'warn');
    expect(within(code).getByTestId('understand-graph-flag')).toHaveTextContent('old');
    expect(code).toHaveAccessibleName(expect.stringMatching(/^alpha: Code graph: 2,003 nodes in 200 files, indexed .+ ago\. Open it$/));
    const req = within(row('alpha')).getByTestId('understand-graph-req');
    expect(req).toHaveTextContent('build 2 · 3 domains');
    expect(within(req).getByTestId('understand-graph-flag')).toHaveTextContent('behind');
    // A fresh index and a graph that is up to date carry no warning.
    expect(within(row('beta')).getByTestId('understand-graph-open')).toHaveAttribute('data-tone', 'ok');
    expect(within(row('beta')).queryByTestId('understand-graph-flag')).toBeNull();
  });

  it('a graph that could not be read is unknown, never "not built", and still opens', async () => {
    broken = 'alpha';
    const open = vi.fn();
    render(<ChatScopeRepos scoped={REPOS} registered={REPOS} runs={RUNS} onOpenGraph={open} />);
    await unfold();
    const code = within(row('alpha')).getByTestId('understand-graph-open');
    await waitFor(() => expect(code).toHaveTextContent('unknown'));
    expect(code).toHaveAttribute('data-tone', 'unknown');
    fireEvent.click(code);
    expect(open).toHaveBeenCalledWith(REPOS[0], 'code');
  });

  it('a repository no longer registered keeps its name and offers no graph; a page’s own chat offers none', async () => {
    const view = render(<ChatScopeRepos scoped={[{ id: 'gone', name: 'gone' }]} registered={REPOS} runs={RUNS} onOpenGraph={vi.fn()} />);
    await unfold();
    expect(row('gone')).toHaveTextContent(/^gone$/);
    view.unmount();
    render(<ChatScopeRepos scoped={REPOS} registered={REPOS} runs={RUNS} />);
    await unfold();
    expect(screen.queryByTestId('understand-graph-open')).toBeNull();
    expect(screen.getByText('alpha')).toBeInTheDocument();
    expect(reads).toEqual([]);
  });

  it('in the chat’s details, each graph opens on its own view', async () => {
    window.history.replaceState(null, '', conversationPath({ conversation: 'c1' }));
    render(<ChatWorkspace navigate={vi.fn()} runs={RUNS} runsLoaded runChatId renderComparison={() => null} />);
    await unfold();
    await waitFor(() => expect(within(row('alpha')).getByTestId('understand-graph-open')).toHaveTextContent('2k symbolsold'));
    fireEvent.click(within(row('alpha')).getByTestId('understand-graph-req'));
    expect(screen.getByTestId('graph-stub')).toHaveTextContent('alpha domain');
  });
});
