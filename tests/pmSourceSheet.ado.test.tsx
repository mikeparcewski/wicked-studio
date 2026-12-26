import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { adoOrgOf, adoOrgOfLaunch, PmSourceSheet, pmConfigBody, reachLines, reachOf, toolGroupsOf, toolReviewsOf } from '../src/components/sources/PmSourceSheet.js';
import { SourcesPage } from '../src/components/sources/SourcesPage.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { pgServer } from './sourcesFixtures.js';

/**
 * (wicked-crew#2011 A2, studio half) The Azure DevOps project-management sheet: Microsoft's own MCP server
 * (@azure-devops/mcp 2.11.1), started by crew over stdio for one organization, its PAT kept in the keychain and sent
 * the way the server's `-a pat` mode reads it (`encode: 'basic-user'`, crew A1). Over a mocked crew, as the Jira and
 * GitHub sheets' tests.
 *
 * FIXTURE PROVENANCE: the tool names are the package's own (2.11.1 dist/tools/core.js CORE_TOOLS, work-items.js
 * WORKITEM_TOOLS, search.js SEARCH_TOOLS, the three domains the sheet starts it with); the two bound tools
 * (`wit_work_item`, `search_workitem`) are crew's ado profile's (crew#2063 profiles/ado.ts, `boundToolNames('ado')`).
 * The org is a placeholder, not a real organization.
 */

// A plain fixture word, not a credential shape: no scanner reads it as a secret.
const PAT = 'fixture-ado-pat-not-a-secret';
const ARGS = ['-y', '@azure-devops/mcp@2.11.1', 'example-org', '-a', 'pat', '-d', 'core', 'work-items', 'search'];
const adoTools = [
  { name: 'core_list_project_teams', class: 'read', binding: null },
  { name: 'core_list_projects', class: 'read', binding: null },
  { name: 'core_get_identity_ids', class: 'read', binding: null },
  { name: 'wit_work_item', class: 'read', binding: { policy: 'ado/wit_work_item@1' } },
  { name: 'wit_query', class: 'read', binding: null },
  { name: 'wit_work_item_write', class: 'write', binding: null },
  { name: 'wit_work_item_comment_write', class: 'write', binding: null },
  { name: 'search_code', class: 'read', binding: null },
  { name: 'search_wiki', class: 'read', binding: null },
  { name: 'search_workitem', class: 'read', binding: { policy: 'ado/search_workitem@1' } },
].map((t) => ({ subject: t.name, description: null, annotations: null, inputSchema: null, classOverride: null, schemaHash: 'h', enabledOnSave: true, ...t }));
const adoServer = (over: Record<string, unknown> = {}) => ({
  ...pgServer({ name: 'azure-devops' }), kind: 'mcp-stdio', sql: undefined, address: undefined, url: null, command: 'npx', args: ARGS,
  auth: { ref: 'keychain:wicked-mcp/azure-devops', env: 'PERSONAL_ACCESS_TOKEN', encode: 'basic-user' }, pm: { system: 'ado' }, authState: 'set',
  tools: adoTools.map((t) => ({ ...t, derivedClass: t.class, enabled: t.class === 'read', status: 'registered', observedSchemaHash: 'h', binding: t.binding === null ? null : { ...t.binding, schemaHash: 'h', inForce: true } })),
  agents: { see: true, query: false, projects: ['proj_billing'], everyProject: false },
  trackers: [],
  ...over,
});

let calls: Array<{ path: string; method: string; body: unknown }> = [];
let servers: unknown[] = [];
beforeEach(() => {
  calls = [];
  servers = [];
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path === '/mcp/servers/preview') return Promise.resolve({ previewHash: 'ph-ado', expiresAt: '2026-11-30T20:00:00Z', server: { ...body, url: null }, serverInfo: { name: 'Azure DevOps MCP Server', version: '2.11.1' }, tools: adoTools, diff: null });
    if (path === '/mcp/servers' && method === 'POST') { servers = [adoServer()]; return Promise.resolve(adoServer()); }
    if (path === '/mcp/servers') return Promise.resolve({ servers, discovered: [] });
    if (path === '/mcp/servers/azure-devops/secret' && method === 'PUT') return Promise.resolve({ ref: 'keychain:wicked-mcp/azure-devops', set: true });
    if (path === '/sources/azure-devops/trackers') {
      // crew's ado picker: the tenant is the organization (lower-case), no tenant label (profiles/ado.ts picker lookup).
      return Promise.resolve({ name: 'azure-devops', next: null, trackers: [
        { tenant: 'example-org', tenantLabel: null, key: 'wicked', label: 'wicked', links: [] },
        { tenant: 'example-org', tenantLabel: null, key: 'Other Project', label: 'Other Project', links: [] },
      ] });
    }
    if (path === '/projects?status=active') return Promise.resolve({ projects: [{ id: 'proj_billing', name: 'Billing' }] });
    if (path === '/sources/azure-devops/agent-queries') return Promise.resolve({ name: 'azure-devops', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

const typePat = (value: string): HTMLInputElement => {
  const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
  secret.value = value;
  fireEvent.input(secret);
  return secret;
};

describe('the Azure DevOps sheet', () => {
  it('starts Microsoft’s server for the organization over stdio; the PAT rides the preview once, raw, for crew to encode', async () => {
    const onSaved = vi.fn();
    render(<PmSourceSheet target={{ mode: 'new', system: 'ado' }} existing={[]} onSaved={onSaved} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet')).toHaveAttribute('data-system', 'ado');
    expect(screen.getByTestId('pm-sheet-title')).toHaveTextContent('Add Azure DevOps');
    expect(screen.getByTestId('pm-name')).toHaveValue('azure-devops');
    // The organization, not a server URL: empty until typed.
    expect(screen.getByTestId('pm-url')).toHaveValue('');
    expect(screen.getByTestId('pm-url-label')).toHaveTextContent('Organization');
    expect(screen.getByTestId('pm-token-advice')).toHaveTextContent('Work Items: Read');
    expect(screen.getByTestId('pm-token-advice')).toHaveTextContent('Project and Team: Read');
    expect(screen.getByTestId('pm-test-run')).toBeDisabled();
    expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Organization');
    // The address bar's form is taken too: its organization is what crew starts the server for.
    fireEvent.change(screen.getByTestId('pm-url'), { target: { value: 'https://dev.azure.com/example-org/' } });
    expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Personal access token is needed');
    const secret = typePat(PAT);
    expect(document.body.innerHTML).not.toContain(PAT);
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(secret.value).toBe('');
    const preview = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect(preview.body).toEqual({
      name: 'azure-devops', kind: 'mcp-stdio', command: 'npx', args: ARGS,
      auth: { ref: 'keychain:wicked-mcp/azure-devops', env: 'PERSONAL_ACCESS_TOKEN', encode: 'basic-user' }, pm: { system: 'ado' },
      secret: PAT,
    });
    expect(screen.getByTestId('pm-test-lines')).toHaveTextContent('Connected to Azure DevOps MCP Server 2.11.1: 10 tools');
    expect(screen.getByTestId('pm-test-lines')).toHaveTextContent('Save it, and crew reads which projects this token reaches.');
    // No governed write on Azure DevOps yet: the writes are listed, and none is offered a grant.
    expect(screen.queryAllByTestId('pm-tool-grant')).toHaveLength(0);
    expect(screen.queryAllByTestId('pm-tool-verdict').map((v) => v.textContent)).toEqual(['Reviewed', 'Reviewed']);
    const writes = screen.getAllByTestId('pm-tool-group').find((g) => g.dataset.group === 'writes')!;
    expect(within(writes).getAllByTestId('pm-tool-chip').map((c) => c.dataset.tool)).toEqual(['wit_work_item_write', 'wit_work_item_comment_write']);
    expect(within(writes).getByTestId('pm-tool-group-head')).toHaveTextContent('Writes (2): crew offers no comment or move on Azure DevOps yet');
    fireEvent.click(screen.getByTestId('pm-save'));
    await screen.findByTestId('pm-test-reach-lines');
    expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: 'ph-ado' });
    expect(screen.getByTestId('pm-test-reach-lines')).toHaveTextContent('This token reaches 2 projects in example-org.');
    expect(calls.filter((c) => JSON.stringify(c.body ?? '').includes(PAT))).toHaveLength(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('an organization that is not one blocks Test, and says what it needs', () => {
    render(<PmSourceSheet target={{ mode: 'new', system: 'ado' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    for (const bad of ['example org', '-example', 'https://evil.example/example-org', 'example-org/project', 'a'.repeat(51)]) {
      fireEvent.change(screen.getByTestId('pm-url'), { target: { value: bad } });
      typePat(PAT);
      expect(screen.getByTestId('pm-test-run')).toBeDisabled();
      expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Organization: the name in https://dev.azure.com/<organization>');
    }
    expect(adoOrgOf('example-org')).toBe('example-org');
    expect(adoOrgOf(' https://dev.azure.com/Example-Org ')).toBe('Example-Org');
    expect(adoOrgOf('https://dev.azure.com/example-org/wicked')).toBeNull();
    expect(adoOrgOf('a'.repeat(50))).toBe('a'.repeat(50));
    expect(pmConfigBody('ado', 'boards', 'example-org', false)).toEqual({ name: 'boards', kind: 'mcp-stdio', command: 'npx', args: ARGS, auth: null, pm: { system: 'ado' } });
  });

  it('groups the server’s tools by why: the two bound reads, the writes no card offers yet, code and wiki search, the rest', () => {
    const groups = toolGroupsOf('ado', toolReviewsOf(adoTools, false)!);
    expect(groups.map((g) => [g.key, g.tools.map((t) => t.name)])).toEqual([
      ['agents', ['wit_work_item', 'search_workitem']],
      ['writes', ['wit_work_item_write', 'wit_work_item_comment_write']],
      ['unscoped', ['core_list_project_teams', 'core_list_projects', 'core_get_identity_ids', 'wit_query']],
      ['code', ['search_code', 'search_wiki']],
    ]);
    const reason = (k: string): string => groups.find((g) => g.key === k)!.reason;
    expect(reason('agents')).toBe('Limited to the Azure DevOps projects you link: crew names the organization and project, and drops anything else from an answer.');
    expect(reason('writes')).toBe('crew offers no comment or move on Azure DevOps yet, so neither a helper nor a delivery card uses these.');
    expect(reason('unscoped')).toBe('Can’t be limited to your linked Azure DevOps projects.');
    expect(reason('code')).toBe('Not part of trackers (code and wiki search).');
    // No card can ask for an Azure DevOps write, so the writes are names only: no "Asks you" row to grant.
    expect(groups.find((g) => g.key === 'writes')!.rows).toBe(false);
    expect(toolGroupsOf('jira', toolReviewsOf(adoTools, false)!).find((g) => g.key === 'writes')!.rows).toBe(true);
  });

  it('reach lines name the organization and count its projects', () => {
    const two = [{ tenant: 'example-org', key: 'wicked', label: 'wicked', links: [] }, { tenant: 'example-org', key: 'p2', label: 'p2', links: [] }];
    expect(reachLines('ado', reachOf(two, null))).toEqual(['This token reaches 2 projects in example-org.']);
    expect(reachLines('ado', reachOf(two.slice(0, 1), 'c2'))).toEqual(['This token reaches at least 1 project in example-org.']);
    expect(reachLines('ado', reachOf([], null))).toEqual(['This token reaches no Azure DevOps project.']);
  });

  it('a saved source shows its organization from the start arguments, and Replace token sends the raw PAT only', async () => {
    servers = [adoServer()];
    render(<PmSourceSheet target={{ mode: 'saved', server: adoServer() as never }} existing={['azure-devops']} servers={servers as never} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet')).toHaveAttribute('data-system', 'ado');
    expect(screen.getByTestId('pm-url')).toHaveValue('example-org');
    expect(screen.getByTestId('pm-url')).toBeDisabled();
    expect(screen.getByTestId('pm-test-note')).toHaveTextContent('Test connection reads which projects the saved token reaches.');
    // The saved writes are listed without a grant line: no card can use them on Azure DevOps.
    expect(screen.queryAllByTestId('pm-tool-granted').filter((n) => n.textContent !== '')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Replace token' }));
    typePat(PAT);
    fireEvent.click(screen.getByTestId('pm-rekey-save'));
    await screen.findByTestId('pm-test-reach-lines');
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put).toEqual({ path: '/mcp/servers/azure-devops/secret', method: 'PUT', body: { value: PAT } });
    expect(screen.queryByTestId('pm-email')).toBeNull();
  });

  it('xreview r1 (codex P3): a saved source started by the package’s own bin shows its organization too, as crew reads it', () => {
    expect(adoOrgOfLaunch('/usr/local/bin/mcp-server-azuredevops', ['example-org', '-a', 'pat'])).toBe('example-org');
    expect(adoOrgOfLaunch('mcp-server-azuredevops.cmd', ['example-org'])).toBe('example-org');
    expect(adoOrgOfLaunch('npx', ARGS)).toBe('example-org');
    expect(adoOrgOfLaunch('npx', ['-y', '@azure-devops/mcp', 'other-org'])).toBe('other-org');
    // No package and no bin: no organization, never the first argument that happens to look like one.
    expect(adoOrgOfLaunch('node', ['example-org', 'server.js'])).toBeNull();
    expect(adoOrgOfLaunch('npx', ['-y', '@azure-devops/mcp@2.11.1'])).toBeNull();
    expect(adoOrgOfLaunch('npx', null)).toBeNull();
    render(<PmSourceSheet target={{ mode: 'saved', server: adoServer({ command: '/usr/local/bin/mcp-server-azuredevops', args: ['example-org', '-a', 'pat', '-d', 'core', 'work-items', 'search'] }) as never }} existing={['azure-devops']} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-url')).toHaveValue('example-org');
  });
});

describe('the Data sources page offers Azure DevOps', () => {
  it('the kinds rail and the PM list each open the Azure DevOps sheet; a saved one is listed by its system', async () => {
    servers = [adoServer()];
    render(<SourcesPage navigate={vi.fn()} search="" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Project management' }));
    const row = await screen.findByTestId('pm-source');
    expect(row).toHaveTextContent('Azure DevOps · 0 trackers linked');
    fireEvent.click(screen.getByTestId('pm-add-ado'));
    expect(await screen.findByTestId('pm-sheet')).toHaveAttribute('data-system', 'ado');
    fireEvent.click(screen.getByTestId('pm-sheet-close'));
    await waitFor(() => expect(screen.queryByTestId('pm-sheet')).toBeNull());
    fireEvent.click(screen.getByTestId('sources-add'));
    const kinds = await screen.findByTestId('source-kinds-pm');
    fireEvent.click(within(kinds).getByTestId('source-kind-ado'));
    expect(await screen.findByTestId('pm-sheet')).toHaveAttribute('data-system', 'ado');
    expect(screen.getByTestId('pm-sheet-title')).toHaveTextContent('Add Azure DevOps');
  });
});
