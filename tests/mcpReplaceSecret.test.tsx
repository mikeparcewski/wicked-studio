import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { McpToolsPage, savedServerBody, secretAction } from '../src/components/McpToolsPage.js';
import { preview, server } from './mcpFixtures.js';
import type { McpServer } from '../src/api/mcp-wire.js';

/**
 * wicked-studio#1525: rotate a saved MCP server's secret without re-entering its settings.
 *
 * Each saved row's menu offers "Replace secret…" (or "Add a secret…" when it has none). The form asks for the new value
 * only; every other field comes from the saved server, and it rides the one register path Add existing uses: a preview
 * (`POST /mcp/servers/preview`, the value staged as `secret`) that writes nothing, then a save of that preview by its
 * hash. A re-save by name keeps the server's id and its tools' decisions (crew registry.ts:468, :431-450).
 *
 * The servers below are shaped as crew answers `GET /mcp/servers`: `configView` (crew registry.ts:1475) spreads the
 * stored config, whose `auth` is the preview body's `{ ref, env | header, prefix }` as `toConfig` keeps it
 * (crew api/mcp.ts:493-501), and a dialled kind always carries its `address` (api/mcp.ts:490-492, registry.ts:1482).
 */

// Plain fixture words, not credential shapes: no scanner reads them as secrets.
const NEW_VALUE = 'fixture-rotated-value-not-a-secret';

const httpServer = (over: Partial<McpServer> = {}): McpServer => server({
  name: 'jira', kind: 'mcp-http', command: null, args: [], url: 'https://mcp.example.com/mcp',
  auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ' },
  address: { allow: ['10.0.0.0/24'], plaintext: false }, authState: 'set', ...over,
});
const stdioServer = (over: Partial<McpServer> = {}): McpServer => server({
  name: 'notes', auth: { ref: 'keychain:wicked-mcp/notes', env: 'NOTES_TOKEN' }, env: { NOTES_REGION: 'eu' }, authState: 'set', ...over,
});
const restServer = (over: Partial<McpServer> = {}): McpServer => server({
  name: 'billing', kind: 'rest', command: null, args: [], url: 'https://api.example.com/v1',
  openapiUrl: 'https://api.example.com/openapi.json', operations: ['listInvoices'],
  auth: { ref: 'keychain:wicked-mcp/billing', header: 'X-Api-Key' }, address: { allow: [], plaintext: false }, authState: 'set', ...over,
});

describe('which saved servers offer it', () => {
  it('its own keychain entry: Replace; no secret: Add; a secret held elsewhere or a server it cannot replay: neither', () => {
    expect(secretAction(httpServer())).toBe('replace');
    expect(secretAction(stdioServer())).toBe('replace');
    expect(secretAction(restServer())).toBe('replace');
    expect(secretAction(httpServer({ auth: null, authState: 'none' }))).toBe('add');
    // A renamed server keeps the keychain account it was saved under (crew#1514).
    expect(secretAction({ ...httpServer({ name: 'tickets', auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization' } }), keychainAccount: 'jira' } as McpServer)).toBe('replace');
    expect(secretAction(httpServer({ auth: { ref: 'env:JIRA_TOKEN', header: 'Authorization' } }))).toBeNull();
    expect(secretAction(httpServer({ auth: { ref: 'gh-cli:octo', header: 'Authorization' } }))).toBeNull();
    // A REST server whose OpenAPI document was pasted can't be probed again from what crew answers.
    expect(secretAction(restServer({ openapiUrl: null }))).toBeNull();
    expect(secretAction(server({ name: 'pg', kind: 'sql' as never, command: null, url: null, auth: { ref: 'keychain:wicked-mcp/pg' } }))).toBeNull();
  });
});

describe('the request is the saved server, as crew answered it', () => {
  it('http: url, the confirmed ranges and the auth as saved', () => {
    const s = httpServer();
    expect(savedServerBody(s, s.auth!)).toEqual({
      name: 'jira', kind: 'mcp-http', url: 'https://mcp.example.com/mcp',
      address: { allow: ['10.0.0.0/24'] },
      auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ' },
    });
  });
  it('stdio: command, arguments, the non-secret settings and the env the secret goes into', () => {
    const s = stdioServer();
    expect(savedServerBody(s, s.auth!)).toEqual({
      name: 'notes', kind: 'mcp-stdio', command: 'node', args: ['fixture-server.mjs'], env: { NOTES_REGION: 'eu' },
      auth: { ref: 'keychain:wicked-mcp/notes', env: 'NOTES_TOKEN' },
    });
  });
  it('rest: the OpenAPI URL and the operations picked, so the tools stay the same', () => {
    const s = restServer();
    expect(savedServerBody(s, s.auth!)).toEqual({
      name: 'billing', kind: 'rest', url: 'https://api.example.com/v1', openapiUrl: 'https://api.example.com/openapi.json',
      operations: ['listInvoices'], address: { allow: [] }, auth: { ref: 'keychain:wicked-mcp/billing', header: 'X-Api-Key' },
    });
  });
  it('a plaintext confirmation and a project-management marker ride along', () => {
    const s = httpServer({ address: { allow: ['10.0.0.0/24'], plaintext: true }, pm: { system: 'jira' } });
    expect(savedServerBody(s, s.auth!)).toMatchObject({ address: { allow: ['10.0.0.0/24'], plaintext: true }, pm: { system: 'jira' } });
  });
});

let calls: Array<{ path: string; method: string; body: unknown }> = [];
function wire(servers: McpServer[]): void {
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path === '/mcp/servers' && method === 'GET') return Promise.resolve({ servers, discovered: [] });
    if (path === '/mcp/policies/preview' || path === '/mcp/approvals' || path.startsWith('/mcp/usage')) return Promise.reject(new Error('not here'));
    if (path === '/mcp/servers/preview') return Promise.resolve({ ...preview((body as { name: string }).name), diff: { added: [], changed: [], removed: [] } });
    if (path === '/mcp/servers' && method === 'POST') return Promise.resolve(servers[0]);
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
}
const navigate = vi.fn();

async function openFrom(name: string, item: string): Promise<HTMLElement> {
  const row = (await screen.findAllByTestId('mcp-server-row')).find((r) => r.dataset['server'] === name)!;
  fireEvent.click(within(row).getByRole('button', { name: `More actions for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
  return screen.findByTestId('mcp-add-panel');
}

beforeEach(() => { cleanup(); apiFetch.mockReset(); calls = []; });

describe('Replace secret… on a saved row', () => {
  it('asks for the value only, probes the saved server with it, and saves that preview', async () => {
    const s = httpServer();
    wire([s]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    // One field: the value. Nothing to retype.
    for (const id of ['mcp-add-name', 'mcp-add-kind', 'mcp-add-target', 'mcp-add-auth-ref', 'mcp-add-auth-into', 'mcp-add-auth-prefix']) {
      expect(within(panel).queryByTestId(id)).toBeNull();
    }
    const value = within(panel).getByTestId('mcp-add-auth-value') as HTMLInputElement;
    expect(value.type).toBe('password');
    expect(value.value).toBe('');
    fireEvent.change(value, { target: { value: NEW_VALUE } });
    // The consent line stays, and Preview waits for it.
    expect(within(panel).getByTestId('mcp-add-replace-secret').textContent).toMatch(/next call, and any run in flight, uses the new value/);
    expect((within(panel).getByTestId('mcp-add-preview') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('switch', { name: 'Replace the saved secret' }));
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    const save = await within(panel).findByTestId('mcp-add-save');
    const asked = calls.filter((c) => c.path === '/mcp/servers/preview');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.body).toEqual({ ...savedServerBody(s, s.auth!), secret: NEW_VALUE });
    // Previewing wrote nothing.
    expect(calls.some((c) => c.method !== 'GET' && c.path !== '/mcp/servers/preview' && !c.path.startsWith('/mcp/policies'))).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers' && c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: expect.any(String) });
    // The value is in no attribute of the page.
    expect(document.body.innerHTML.includes(NEW_VALUE)).toBe(false);
  });

  it('Add a secret… on a server with none asks for the value and where it goes, into its own keychain entry', async () => {
    const s = httpServer({ auth: null, authState: 'none' });
    wire([s]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Add a secret…');
    expect(within(panel).queryByTestId('mcp-add-target')).toBeNull();
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-into'), { target: { value: 'Authorization' } });
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-prefix'), { target: { value: 'Bearer' } });
    // There is no saved value to replace, but the live server changes: the consent says so.
    expect(within(panel).getByTestId('mcp-add-replace-secret').textContent).toMatch(/jira has no saved secret/);
    fireEvent.click(within(panel).getByRole('switch', { name: 'Use this secret' }));
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    await within(panel).findByTestId('mcp-add-save');
    const asked = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect(asked.body).toEqual({ ...savedServerBody(s, { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ' }), secret: NEW_VALUE });
  });

  it('a server changed since the form opened is not saved with its old fields: Save re-reads it and asks for a new preview', async () => {
    let answer: McpServer[] = [httpServer()];
    wire([]);
    const base = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      path === '/mcp/servers' && (init?.method ?? 'GET') === 'GET' ? (calls.push({ path, method: 'GET', body: undefined }), Promise.resolve({ servers: answer, discovered: [] })) : base(path, init));
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
    fireEvent.click(within(panel).getByRole('switch', { name: 'Replace the saved secret' }));
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    const save = await within(panel).findByTestId('mcp-add-save');
    // Meanwhile someone saved jira again at another URL.
    answer = [httpServer({ url: 'https://mcp2.example.com/mcp' })];
    const reads = calls.filter((c) => c.path === '/mcp/servers' && c.method === 'GET').length;
    fireEvent.click(save);
    await waitFor(() => expect(calls.filter((c) => c.path === '/mcp/servers' && c.method === 'GET').length).toBeGreaterThan(reads));
    await screen.findByTestId('mcp-add-error');
    expect(screen.getByTestId('mcp-add-error').textContent).toMatch(/jira changed since this form opened/);
    expect(calls.some((c) => c.path === '/mcp/servers' && c.method === 'POST')).toBe(false);
    // The form now speaks for the server as saved now: the old preview is gone, and a new one asks with the new URL.
    await waitFor(() => expect(screen.queryByTestId('mcp-add-save')).toBeNull());
    fireEvent.click(within(screen.getByTestId('mcp-add-panel')).getByTestId('mcp-add-preview'));
    await screen.findByTestId('mcp-add-save');
    const last = calls.filter((c) => c.path === '/mcp/servers/preview').at(-1)!;
    expect((last.body as { url: string }).url).toBe('https://mcp2.example.com/mcp');
  });

  it('a secret crew reads from its own environment is not offered for replacing here', async () => {
    wire([httpServer({ auth: { ref: 'env:JIRA_TOKEN', header: 'Authorization' } })]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const row = await screen.findByTestId('mcp-server-row');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions for jira' }));
    expect(screen.queryByRole('menuitem', { name: 'Replace secret…' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Add a secret…' })).toBeNull();
  });
});
