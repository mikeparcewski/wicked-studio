import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project, RosterSeat } from '../src/api/types.js';
import rig from './fixtures/workflowCatalogV2-rig.json';
import { BuildPage } from '../src/components/BuildPage.js';
import { CommandPalette } from '../src/components/CommandPalette.js';
import { SessionRail } from '../src/components/desk/SessionRail.js';
import { EditorTestPagePicker, openHref } from '../src/components/editors/EditorPluginsSettings.js';
import { McpInspectPage } from '../src/components/editors/McpInspectPage.js';
import { PluginsPage } from '../src/components/editors/PluginsPage.js';
import { LaunchWizard } from '../src/components/launch/LaunchWizard.js';
import { McpToolsPage } from '../src/components/McpToolsPage.js';
import { withProject } from '../src/hooks/ambientProject.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { resetComposerSeats } from '../src/store/composerSeats.js';
import { useJobAsks } from '../src/store/inlineStart.js';
import { DEMO_VIDEO_ID, openLaunchWizard, resetLaunchWizard, useLaunchWizard } from '../src/store/launchWizard.js';
import { useProjectsStore } from '../src/store/projects.js';
import { clearRepoCache } from '../src/store/repoCache.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { clearCachedWorkflows, setCachedWorkflows } from '../src/store/workflowCache.js';
import { resetWorkflowCatalog } from '../src/store/workflowCatalog.js';

/**
 * studio#1627: a job to make an editor plugin starts in the project in view. Studio's links to Plugins and the MCP
 * inspector carry it as `?project=`, and the create button puts the job in a chat at once (so a reload reads it back).
 */
vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));

const roster = [{ key: 'claude', display_name: 'claude', binary: 'claude', enabled_for_council: true, signed_in: true }] as RosterSeat[];
let posts: Array<{ path: string; body: Record<string, unknown> }>;
let projectsFail: boolean;

beforeEach(() => {
  posts = [];
  projectsFail = false;
  useProjectsStore.setState({ projects: [], loading: false, error: null });
  clearRepoCache();
  clearCachedWorkflows();
  resetWorkflowCatalog();
  resetCatalogV2();
  resetChatFlow();
  resetLaunchWizard();
  resetComposerSeats();
  setCachedRoster(roster);
  useComposerChips.setState({ byComposer: {} });
  useJobAsks.setState({ asks: {} });
  useCapabilities.setState({ loaded: true, chatJobProposals: true, workflowCatalogV2: true, askPath: false, chatProposals: false, runChatId: false });
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
    const answers: Record<string, unknown> = {
      '/editors': { installs: 'conformance_required', editors: [] },
      '/repos': { repos: [{ id: 'repo-1', name: 'svc', root_path: '/srv/svc', default_branch: 'main', registered_at: 0 }] },
      '/projects': { projects: [] },
      '/roster': { roster },
      '/mcp/servers': { servers: [], discovered: [] },
      '/workflows/catalog': rig,
      '/chats': { chatId: 'seeded', seats: [], scope: null, proposal: { state: 'open', proposal: { pid: 'p1', kind: 'job' } } },
    };
    if (path === '/projects' && projectsFail) return Promise.resolve(new Response('{"error":"down"}', { status: 500, headers: { 'content-type': 'application/json' } }));
    const named404 = path.startsWith('/mcp-inspect/');
    return Promise.resolve(new Response(JSON.stringify(named404 ? { code: 'no_session', error: 'no session' } : answers[path] ?? {}), {
      status: named404 ? 404 : 200, headers: { 'content-type': 'application/json' },
    }));
  }));
});
afterEach(() => { cleanup(); clearCachedRoster(); vi.unstubAllGlobals(); });

/** Follows the link: its address and where a click goes agree. */
function follow(testId: string, navigate: ReturnType<typeof vi.fn>): string {
  const link = screen.getByTestId(testId);
  const a = link.closest('a') ?? link.querySelector('a')!;
  fireEvent.click(a);
  expect(navigate).toHaveBeenLastCalledWith(a.getAttribute('href'));
  return a.getAttribute('href')!;
}

describe('the create buttons', () => {
  const pages = [
    ['Plugins', 'editor-plugins-create', (search: string) => <PluginsPage navigate={vi.fn()} search={search} />],
    ['MCP Inspect', 'mcp-inspect-create', (search: string) => <McpInspectPage navigate={vi.fn()} search={search} />],
  ] as const;

  it.each(pages)('%s: the job is in a chat at once, in the project in view', async (_name, button, page) => {
    render(page('?project=p%201'));
    fireEvent.click(await screen.findByTestId(button));
    await waitFor(() => expect(posts.map((p) => p.path)).toEqual(['/chats']));
    expect(posts[0]!.body).toMatchObject({ projectId: 'p 1', seed: { card: '/workflow-editor-plugin', option: 'editor' } });
    // Nothing waits in this tab's memory, where a reload would lose it.
    expect(useComposerChips.getState().byComposer).toEqual({});
    expect(useJobAsks.getState().asks).toEqual({});
  });

  it('an older service opens its form in the project in view', () => {
    useCapabilities.setState({ chatJobProposals: false, workflowCatalogV2: false });
    render(<PluginsPage navigate={vi.fn()} search="?project=p1" />);
    fireEvent.click(screen.getByTestId('editor-plugins-create'));
    expect(useLaunchWizard.getState()).toMatchObject({ open: true, draft: { workflowId: 'editor-plugin', projectId: 'p1' } });
  });
});

describe('the form an older service opens, when the project list does not have the project', () => {
  const next = (): void => { fireEvent.click(screen.getByTestId('launch-wizard-next')); };
  const picker = (): HTMLSelectElement => screen.getByTestId('launch-wizard-project');
  const shown = (el: HTMLSelectElement): string | undefined => el.selectedOptions[0]?.textContent ?? undefined;

  async function toWhere(list: 'failed' | 'stale'): Promise<void> {
    useCapabilities.setState({ chatJobProposals: false, workflowCatalogV2: false });
    setCachedWorkflows([{ id: 'editor-plugin', phases: [{ id: 'build', executes_code: true }] }] as never);
    if (list === 'failed') projectsFail = true;
    else useProjectsStore.setState({ projects: [{ id: 'p2', name: 'Other', status: 'active' } as unknown as Project] });
    render(<><PluginsPage navigate={vi.fn()} search="?project=p1" /><LaunchWizard navigate={vi.fn()} /></>);
    fireEvent.click(screen.getByTestId('editor-plugins-create'));
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'edit tables' } });
    if (list === 'failed') await waitFor(() => expect(useProjectsStore.getState().error).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId('launch-wizard-next')).toBeEnabled());
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
  }
  async function launch(): Promise<Record<string, unknown>> {
    // Another project re-reads its workflows first.
    await waitFor(() => expect(screen.getByTestId('launch-wizard-launch')).toBeEnabled());
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    return posts.find((p) => p.path === '/runs')!.body;
  }

  it.each(['failed', 'stale'] as const)('%s list: the form and its review show the project that is sent', async (list) => {
    await toWhere(list);
    expect(picker().value).toBe('p1');
    expect(shown(picker())).toBe('This project (name unknown)');
    next(); next();
    expect(screen.getByTestId('launch-wizard-review')).toHaveTextContent('svc · in this project (name unknown)');
    expect(await launch()).toMatchObject({ projectId: 'p1' });
  });

  it.each(['failed', 'stale'] as const)('%s list: the person can clear it, and then none is sent', async (list) => {
    await toWhere(list);
    expect(shown(picker())).toBe('This project (name unknown)');
    fireEvent.change(picker(), { target: { value: '' } });
    expect(shown(picker())).toBe('Not in a project');
    next(); next();
    expect(screen.getByTestId('launch-wizard-review')).not.toHaveTextContent('project');
    expect(await launch()).not.toHaveProperty('projectId');
  });

  it('once the list has it, its name is shown', async () => {
    await toWhere('failed');
    act(() => { useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Kestrel', status: 'active' } as unknown as Project] }); });
    expect([...picker().options].map((o) => o.textContent)).toEqual(['Not in a project', 'Kestrel']);
    next(); next();
    expect(screen.getByTestId('launch-wizard-review')).toHaveTextContent('svc · in Kestrel');
  });

  it('a demo video’s form shows "This project", and its review names it too', async () => {
    useCapabilities.setState({ chatJobProposals: false, workflowCatalogV2: false });
    projectsFail = true;
    render(<LaunchWizard navigate={vi.fn()} />);
    act(() => { openLaunchWizard({ workflowId: DEMO_VIDEO_ID, projectId: 'p1' }); });
    expect(shown(await screen.findByTestId<HTMLSelectElement>('launch-wizard-demo-project'))).toBe('This project');
    fireEvent.change(await screen.findByTestId('launch-wizard-demo-url'), { target: { value: 'http://localhost:5173/' } });
    fireEvent.click(screen.getAllByTestId('launch-wizard-demo-audience-pick')[0]!);
    fireEvent.change(screen.getByTestId('launch-wizard-demo-show'), { target: { value: 'the flow' } });
    await waitFor(() => expect(screen.getByTestId('launch-wizard-next')).toBeEnabled());
    next(); next();
    expect(screen.getByTestId('launch-wizard-review')).toHaveTextContent('This project (name unknown)');
  });
});

describe('the links to Plugins and the MCP inspector', () => {
  it.each([['p1', '?project=p1'], [null, '']])('from project %s they carry "%s"', async (project, q) => {
    const navigate = vi.fn();
    render(<SessionRail runs={[]} needRows={[]} navigate={navigate} pathname="/" ambientProject={project} />);
    fireEvent.click(screen.getByTestId('rail-sec-toggle-behaviors'));
    expect(follow('nav-plugins', navigate)).toBe(`/plugins${q}`);
    fireEvent.click(screen.getByTestId('rail-sec-toggle-behaviors'));
    expect(follow('nav-workflows', navigate)).toBe(`/workflows${q}`);
    fireEvent.click(screen.getByTestId('rail-sec-toggle-behaviors'));
    expect(follow('nav-mcp', navigate)).toBe(`/mcp${q}`);
    cleanup();

    render(<BuildPage navigate={navigate} project={project} />);
    expect(follow('build-link-plugins', navigate)).toBe(`/plugins${q}`);
    expect(follow('build-link-workflows', navigate)).toBe(`/workflows${q}`);
    expect(follow('build-link-mcp', navigate)).toBe(`/mcp${q}`);
    expect(follow('build-link-skills', navigate)).toBe('/skills');
    cleanup();

    render(<PluginsPage navigate={navigate} search={q} />);
    expect(follow('editor-plugins-mcp-inspect', navigate)).toBe(`/mcp/inspect${q}`);
    expect(follow('editor-plugins-devhost', navigate)).toBe(`/editors/dev${q}`);
    cleanup();

    render(<EditorTestPagePicker navigate={navigate} project={project} />);
    expect(follow('editor-host-back', navigate)).toBe(`/plugins${q}`);
    cleanup();

    render(<McpToolsPage navigate={navigate} search={q} />);
    expect(follow('mcp-inspector-link', navigate)).toBe(`/mcp/inspect${q}`);
    fireEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(navigate).toHaveBeenLastCalledWith(project === null ? '/mcp?view=usage' : '/mcp?view=usage&project=p1');
    cleanup();

    render(<McpInspectPage navigate={navigate} search={q} />);
    await screen.findByTestId('mcp-inspect-create');
    expect(follow('mcp-inspect-back', navigate)).toBe(`/mcp${q}`);
  });

  it.each([['p1', '?project=p1'], [null, '']])('⌘K from project %s', async (project, q) => {
    render(<CommandPalette open onClose={() => {}} seed="" runs={[]} navigate={vi.fn()} runPath={(id) => `/runs/${id}`} projectId={project} />);
    fireEvent.change(screen.getByTestId('palette-input'), { target: { value: 'go:' } });
    await waitFor(() => {
      const hrefs = screen.getAllByTestId('palette-row').map((r) => r.getAttribute('href'));
      for (const path of ['/build', '/mcp', '/mcp/inspect', '/plugins', '/workflows']) expect(hrefs).toContain(`${path}${q}`);
      expect(hrefs).toContain('/skills');
    });
  });

  it('an inspector plugin’s own Open carries it; Unfiled is no project', () => {
    const e = { id: 'x', version: '1', sha256: 'a', title: 'X', kinds: ['mcp-server'] } as unknown as Parameters<typeof openHref>[0];
    expect(openHref(e, 'p1').href).toBe('/mcp/inspect?project=p1');
    expect(withProject('/mcp/inspect?server=s', 'a b')).toBe('/mcp/inspect?server=s&project=a%20b');
    expect(withProject('/plugins', 'default')).toBe('/plugins');
  });
});
