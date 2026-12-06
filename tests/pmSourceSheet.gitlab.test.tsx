import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { gitlabHostOf, gitlabLaunchOf, PmSourceSheet, pmConfigBody, reachLines, reachOf, savedWords } from '../src/components/sources/PmSourceSheet.js';
import { ApiError } from '../src/api/errors.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { pgServer } from './sourcesFixtures.js';

/**
 * (operator order 2026-12-05, studio half of crew's GitLab-through-glab tracker) The GitLab project-management sheet
 * connects through glab's sign-in on the computer crew runs on: a host field, no token field, and the one sign-in
 * command. crew answers the reserved stdio command `wicked-crew-gitlab --hostname <host>` itself (crew
 * knowledge/trackers/gitlab-glab.ts `gitlabGlabHost`), so the saved entry carries no secret.
 *
 * FIXTURE PROVENANCE: the tool names and classes are crew's in-process server's (gitlab-glab.ts GITLAB_GLAB_TOOLS);
 * the bound ones are crew's gitlab profile at version 2 (`gitlab/get_work_item@2`, `gitlab/list_work_items@2`).
 */

const glTools = [
  { name: 'get_work_item', class: 'read', binding: { policy: 'gitlab/get_work_item@2' } },
  { name: 'list_work_items', class: 'read', binding: { policy: 'gitlab/list_work_items@2' } },
  { name: 'list_projects', class: 'read', binding: null },
  { name: 'get_project', class: 'read', binding: null },
  { name: 'get_user', class: 'read', binding: null },
  { name: 'save_note', class: 'write', binding: null },
  { name: 'save_work_item', class: 'write', binding: null },
].map((t) => ({ subject: t.name, description: null, annotations: null, inputSchema: null, classOverride: null, schemaHash: 'h', enabledOnSave: true, ...t }));

let calls: Array<{ path: string; method: string; body: unknown }> = [];
beforeEach(() => {
  calls = [];
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path === '/mcp/servers/preview') return Promise.resolve({ previewHash: 'ph-gl', expiresAt: '2026-12-05T20:00:00Z', server: { ...body, url: null }, serverInfo: { name: 'wicked-crew-gitlab', version: '1' }, tools: glTools, diff: null });
    if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
    if (path === '/mcp/servers' && method === 'POST') return Promise.resolve({ ...pgServer({ name: 'gitlab' }), kind: 'mcp-stdio', sql: undefined, url: null, command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.example.com'], auth: null, pm: { system: 'gitlab' }, authState: 'none', tools: [], agents: { see: true, query: false, projects: [], everyProject: false }, trackers: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

describe('the GitLab sheet connects through glab’s sign-in, no token', () => {
  it('asks for a host, shows the browser sign-in command, and previews the reserved command with no secret', async () => {
    render(<PmSourceSheet target={{ mode: 'new', system: 'gitlab' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet')).toHaveAttribute('data-system', 'gitlab');
    expect(screen.getByTestId('pm-url-label')).toHaveTextContent('GitLab host');
    expect(screen.getByTestId('pm-url')).toHaveValue('gitlab.com');
    expect(screen.queryByTestId('pm-secret')).toBeNull();
    expect(screen.queryByTestId('pm-token-advice')).toBeNull();
    expect(screen.getByTestId('pm-gitlab-signin')).toHaveTextContent('glab auth login --hostname gitlab.com --web --setup-git-credential-helper');
    fireEvent.change(screen.getByTestId('pm-url'), { target: { value: 'https://GitLab.Example.com/' } });
    expect(screen.getByTestId('pm-gitlab-signin')).toHaveTextContent('glab auth login --hostname gitlab.example.com --web');
    expect(screen.getByTestId('pm-test-run')).toBeEnabled();
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(screen.getByTestId('pm-test-lines')).toHaveTextContent('Save it, and crew reads which projects glab’s sign-in reaches.');
    expect(calls.find((c) => c.path === '/mcp/servers/preview')!.body).toEqual({
      name: 'gitlab', kind: 'mcp-stdio', command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.example.com'], auth: null, pm: { system: 'gitlab' },
    });
    expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Saving keeps no token: crew uses glab’s sign-in.');
    // xreview: Save registers exactly what the test saw, by its hash: nothing else, no secret.
    fireEvent.click(screen.getByTestId('pm-save'));
    await vi.waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers' && c.method === 'POST')).toBe(true));
    const saved = calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body as Record<string, unknown>;
    expect(saved['previewHash']).toBe('ph-gl');
    expect(Object.keys(saved).filter((k) => k !== 'previewHash' && k !== 'enabledWrites')).toEqual([]);
  });

  it('xreview: a saved GitLab source’s failed test speaks of glab’s sign-in, never a token; a host past 253 characters is not one', () => {
    expect(savedWords(null, 'glab')).toBe('The source is saved. This test failed: crew reads GitLab through glab’s sign-in, so check that glab is signed in where crew runs; nothing else changed.');
    expect(gitlabHostOf(`${'a'.repeat(60)}.`.repeat(4) + 'com')).toBe(`${'a'.repeat(60)}.`.repeat(4) + 'com');
    expect(gitlabHostOf(`${'a'.repeat(60)}.`.repeat(5) + 'com')).toBeNull();
    expect(gitlabLaunchOf('wicked-crew-gitlab', ['--hostname', `${'a'.repeat(60)}.`.repeat(5) + 'com'])).toBeNull();
  });

  it('a host that is not one blocks Test; a saved source reads its host from the start arguments', () => {
    render(<PmSourceSheet target={{ mode: 'new', system: 'gitlab' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    for (const bad of ['gitlab', 'http://gitlab.com', 'gitlab.com/group', 'git lab.com', '']) {
      fireEvent.change(screen.getByTestId('pm-url'), { target: { value: bad } });
      expect(screen.getByTestId('pm-test-run')).toBeDisabled();
      expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('GitLab host: gitlab.com, or your GitLab’s host name');
    }
    expect(gitlabHostOf(' https://gitlab.com/ ')).toBe('gitlab.com');
    expect(gitlabLaunchOf('wicked-crew-gitlab', ['--hostname', 'gitlab.com'])).toEqual({ host: 'gitlab.com', tokenPrefix: null });
    expect(gitlabLaunchOf('wicked-crew-gitlab', ['--hostname', 'gitlab.com', '--x'])).toBeNull();
    expect(gitlabLaunchOf('glab', ['--hostname', 'gitlab.com'])).toBeNull();
    expect(pmConfigBody('gitlab', 'gl', 'gitlab.com', false)).toEqual({ name: 'gl', kind: 'mcp-stdio', command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.com'], auth: null, pm: { system: 'gitlab' } });
    cleanup();
    const saved = { ...pgServer({ name: 'gitlab' }), kind: 'mcp-stdio', sql: undefined, url: null, command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.com'], auth: null, pm: { system: 'gitlab' }, authState: 'none', tools: [], agents: { see: true, query: false, projects: [], everyProject: false }, trackers: [] };
    render(<PmSourceSheet target={{ mode: 'saved', server: saved as never }} existing={['gitlab']} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet')).toHaveAttribute('data-system', 'gitlab');
    expect(screen.getByTestId('pm-url')).toHaveValue('gitlab.com');
    expect(screen.getByTestId('pm-test-note')).toHaveTextContent('Test connection reads which projects glab’s sign-in reaches.');
  });

  it('xreview r2: a saved GitLab source whose Test fails says to check glab’s sign-in, on the sheet itself', async () => {
    const saved = { ...pgServer({ name: 'gitlab' }), kind: 'mcp-stdio', sql: undefined, url: null, command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.com'], auth: null, pm: { system: 'gitlab' }, authState: 'none', tools: [], agents: { see: true, query: false, projects: [], everyProject: false }, trackers: [] };
    const said = 'gitlab (list_projects) answered an error (HTTP 401): 401 Unauthorized';
    apiFetch.mockImplementation((path: string) => {
      if (path === '/sources/gitlab/trackers') return Promise.reject(new ApiError(503, said, { error: said, code: 'source_unavailable', cause: 'vendor_error' }));
      if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
      if (path === '/sources/gitlab/agent-queries') return Promise.resolve({ name: 'gitlab', known: true, queries: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<PmSourceSheet target={{ mode: 'saved', server: saved as never }} existing={['gitlab']} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('pm-test-reach'));
    expect(await screen.findByTestId('pm-test-saved')).toHaveTextContent('crew reads GitLab through glab’s sign-in, so check that glab is signed in where crew runs');
  });

  it('crew#2083: an optional token prefix for a self-managed GitLab goes into the start arguments; gitlab.com needs nothing', async () => {
    render(<PmSourceSheet target={{ mode: 'new', system: 'gitlab' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-gitlab-prefix')).toHaveValue('');
    expect(screen.getByTestId('pm-gitlab-prefix')).toHaveAttribute('placeholder', 'glpat-');
    expect(screen.getByTestId('pm-gitlab-prefix-note')).toHaveTextContent('gitlab.com needs nothing here.');
    fireEvent.change(screen.getByTestId('pm-url'), { target: { value: 'gitlab.example.com' } });
    for (const bad of ['a', '-acme', '_acme', '.acme', 'ac me', 'x'.repeat(21), 'ac/me']) {
      fireEvent.change(screen.getByTestId('pm-gitlab-prefix'), { target: { value: bad } });
      expect(screen.getByTestId('pm-test-run'), bad).toBeDisabled();
      expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Token prefix: 2 to 20 of a-z A-Z 0-9 _ . -, starting with a letter or digit');
    }
    fireEvent.change(screen.getByTestId('pm-gitlab-prefix'), { target: { value: ' acme- ' } });
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(calls.find((c) => c.path === '/mcp/servers/preview')!.body).toEqual({
      name: 'gitlab', kind: 'mcp-stdio', command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.example.com', '--token-prefix', 'acme-'], auth: null, pm: { system: 'gitlab' },
    });
    // xreview P3: a prefix changed after Test drops the held answer, so Save cannot keep the one tested with another prefix
    // (crew saves the tested config by its preview hash).
    fireEvent.change(screen.getByTestId('pm-gitlab-prefix'), { target: { value: 'corp-' } });
    expect(screen.queryByTestId('pm-test-lines')).toBeNull();
    expect(pmConfigBody('gitlab', 'gl', 'gitlab.com', false, null, false, '')).toEqual(pmConfigBody('gitlab', 'gl', 'gitlab.com', false));
    expect(gitlabLaunchOf('wicked-crew-gitlab', ['--hostname', 'gitlab.example.com', '--token-prefix', 'acme-'])).toEqual({ host: 'gitlab.example.com', tokenPrefix: 'acme-' });
    expect(gitlabLaunchOf('wicked-crew-gitlab', ['--hostname', 'gitlab.example.com', '--token-prefix', '-x'])).toBeNull();
    cleanup();
    // A saved source shows its prefix, as crew stores the start arguments; like the host, it is not edited in place.
    const saved = { ...pgServer({ name: 'gitlab' }), kind: 'mcp-stdio', sql: undefined, url: null, command: 'wicked-crew-gitlab', args: ['--hostname', 'gitlab.example.com', '--token-prefix', 'acme-'], auth: null, pm: { system: 'gitlab' }, authState: 'none', tools: [], agents: { see: true, query: false, projects: [], everyProject: false }, trackers: [] };
    render(<PmSourceSheet target={{ mode: 'saved', server: saved as never }} existing={['gitlab']} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-url')).toHaveValue('gitlab.example.com');
    expect(screen.getByTestId('pm-gitlab-prefix')).toHaveValue('acme-');
    expect(screen.getByTestId('pm-gitlab-prefix')).toBeDisabled();
  });

  it('reach lines say what glab’s sign-in reaches', () => {
    const two = [{ tenant: 'gitlab.com', key: 'acme/a', label: 'acme/a', links: [] }, { tenant: 'gitlab.com', key: 'acme/b', label: 'acme/b', links: [] }];
    expect(reachLines('gitlab', reachOf(two, null))).toEqual(['glab’s sign-in reaches 2 projects on gitlab.com.']);
    expect(reachLines('gitlab', reachOf([], null))).toEqual(['glab’s sign-in reaches no GitLab project.']);
  });
});
