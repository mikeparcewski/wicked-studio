import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { PmSourceSheet } from '../src/components/sources/PmSourceSheet.js';
import { agentSwitchWrites } from '../src/api/sourceAgents.js';
import { SourcesPage } from '../src/components/sources/SourcesPage.js';
import { ApiError } from '../src/api/errors.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { pgServer, savedHash } from './sourcesFixtures.js';

/**
 * studio#1544: a saved Jira source grants or revokes its write tools (createJiraIssue first) on its own sheet, through
 * the tool's switch `PATCH /mcp/tools/:subject`, without being removed and added again. Before this, a saved sheet said
 * "Not granted: save the source again to grant it." and offered only Done, so crew's publish refused with
 * `write_tool_off` (crew api/product-publish.ts) and nothing on the sheet could change it.
 *
 * REAL SHAPES: the saved tools are crew's `toolView` answer (crew src/mcp/registry.ts:1683: subject
 * `mcp:<server>/<tool>`, class, enabled, status, saved and observed schema hashes, binding or null on a PM entry); a
 * schema hash is 64 lowercase hex characters, as crew's PATCH body schema requires (api/mcp.ts:303
 * `PatchMcpToolSchema`), and the mock refuses any other as crew does (400); a refusal body is `{error, code}`
 * (api/mcp.ts:379, codes from registry.ts:879/:900). The page cases run through the real Data sources page: the
 * mock keeps crew's registry (what PATCH changed is what the next `GET /mcp/servers` lists).
 */

const HEX = /^[0-9a-f]{64}$/;
const tool = (name: string, cls: 'read' | 'write', enabled: boolean, binding: string | null, over: Record<string, unknown> = {}) => ({
  name, subject: `mcp:jira/${name}`, description: null, annotations: null, inputSchema: null, derivedClass: cls, classOverride: null, class: cls,
  enabled, status: 'registered', schemaHash: savedHash(name), observedSchemaHash: savedHash(name), disclosure: null, readAccepted: false,
  binding: binding === null ? null : { policy: binding, schemaHash: savedHash(name), inForce: true },
  ...over,
});
const savedJira = (createOn: boolean, over: Record<string, unknown> = {}) => ({
  ...pgServer({ name: 'jira' }), kind: 'mcp-http', sql: undefined, url: 'https://mcp.atlassian.com/v2/mcp', pm: { system: 'jira' }, authState: 'set',
  tools: [tool('getJiraIssue', 'read', true, 'jira/getJiraIssue@1'), tool('addCommentToJiraIssue', 'write', true, null), tool('createJiraIssue', 'write', createOn, null, over)],
  agents: { see: true, query: false, projects: [], everyProject: false },
  trackers: [],
});
const CREATE = `/mcp/tools/${encodeURIComponent('mcp:jira/createJiraIssue')}`;

/** crew's registry: whether createJiraIssue is on. */
let crewOn = false;
let calls: Array<{ path: string; method: string; body: unknown }> = [];
let patchAnswer: (body: { enabled: boolean }) => Promise<unknown>;
/** Held list reads (`GET /mcp/servers`), answered by the test; `null`: answered at once. */
let heldLists: Array<(fail?: boolean) => void> | null = null;
beforeEach(() => {
  calls = [];
  crewOn = false;
  heldLists = null;
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  patchAnswer = (body) => { crewOn = body.enabled; return Promise.resolve(tool('createJiraIssue', 'write', body.enabled, null)); };
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path.startsWith('/mcp/tools/') && method === 'PATCH') {
      const b = body as { enabled: boolean; expectedSchemaHash?: unknown };
      if (b.expectedSchemaHash !== undefined && (typeof b.expectedSchemaHash !== 'string' || !HEX.test(b.expectedSchemaHash))) {
        return Promise.reject(new ApiError(400, 'a schema hash is 64 lowercase hex characters', { error: 'a schema hash is 64 lowercase hex characters', code: 'bad_request' }));
      }
      return patchAnswer(b);
    }
    if (path === '/mcp/servers' && method === 'GET') {
      // The list as crew has it when the read reaches crew: a held read reads it when the test answers it.
      const read = () => ({ servers: [savedJira(crewOn)], discovered: [] });
      if (heldLists === null) return Promise.resolve(read());
      return new Promise((res, rej) => heldLists!.push((fail) => (fail === true ? rej(new ApiError(503, 'unavailable')) : res(read()))));
    }
    if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
    // studio#1552: a granted createJiraIssue looks for jobs whose plan is ready to publish (none here).
    if (path === '/runs' && method === 'GET') return Promise.resolve({ runs: [] });
    if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

const row = (name = 'createJiraIssue'): HTMLElement => screen.getAllByTestId('pm-tool').find((n) => n.getAttribute('data-tool') === name)!;
const state = (name?: string): string | null => within(row(name)).getByTestId('pm-tool-granted').getAttribute('data-granted');
const patches = () => calls.filter((c) => c.method === 'PATCH');
const sheet = (server: unknown, over: Record<string, unknown> = {}) =>
  <PmSourceSheet target={{ mode: 'saved', server: server as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} {...over} />;
const page = async (): Promise<void> => {
  render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
  await screen.findByTestId('pm-sheet');
};
const answerLists = async (fail = false): Promise<void> => {
  const held = heldLists!.splice(0);
  await act(async () => { for (const r of held) r(fail); });
};

describe('a saved PM source grants and revokes its writes on its own sheet (studio#1544)', () => {
  it('Grant on the Data sources page turns createJiraIssue on against the saved schema; crew’s list read afterwards is what shows', async () => {
    await page();
    expect(state()).toBe('no');
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: no action can use it.');
    expect(within(row()).getByTestId('pm-tool-grant-saved')).toHaveAccessibleName('Grant createJiraIssue');
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(state()).toBe('yes'));
    expect(patches()).toEqual([{ path: CREATE, method: 'PATCH', body: { enabled: true, expectedSchemaHash: savedHash('createJiraIssue') } }]);
    // studio#1552: createJiraIssue is publish's write: it is asked in a finished plan's job, not at a deliver gate.
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Granted: a finished plan’s job asks you before it creates issues, in its “Publish the plan” block.');
    expect(within(row()).getByTestId('pm-tool-revoke')).toHaveAccessibleName('Revoke createJiraIssue');
    // The page read crew's list again after the answer (and that read is what the sheet shows).
    expect(calls.filter((c) => c.path === '/mcp/servers').length).toBeGreaterThanOrEqual(2);
  });

  it('the list read after the answer is what shows, whatever it says: here another tab revoked it first', async () => {
    await page();
    heldLists = [];
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    // crew's answer shows at once; the page's read after it is held.
    await waitFor(() => expect(state()).toBe('yes'));
    expect(heldLists.length).toBe(1);
    // Another tab revokes it before that read reaches crew: the read says so, and the sheet shows crew's state.
    crewOn = false;
    await answerLists();
    expect(state()).toBe('no');
  });

  it('Revoke names no schema (turning a write off needs no review); only that row says Saving…', async () => {
    crewOn = true;
    let release: () => void = () => undefined;
    patchAnswer = (body) => new Promise((r) => { release = () => { crewOn = body.enabled; r(tool('createJiraIssue', 'write', body.enabled, null)); }; });
    await page();
    fireEvent.click(within(row()).getByTestId('pm-tool-revoke'));
    await waitFor(() => expect(within(row()).getByTestId('pm-tool-revoke')).toHaveTextContent('Saving…'));
    expect(within(row('addCommentToJiraIssue')).getByTestId('pm-tool-revoke')).toHaveTextContent('Revoke');
    expect(within(row('addCommentToJiraIssue')).getByTestId('pm-tool-revoke')).toBeDisabled();
    await act(async () => { release(); });
    await waitFor(() => expect(state()).toBe('no'));
    expect(patches().map((c) => c.body)).toEqual([{ enabled: false }]);
  });

  it('a lost answer is not known until a list read started after it; a read that fails leaves it not known', async () => {
    await page();
    patchAnswer = () => { crewOn = true; return Promise.reject(new ApiError(502, 'bad gateway')); };
    heldLists = [];
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(state()).toBe('unknown'));
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Granting createJiraIssue got no clear answer (HTTP 502), so it may or may not have changed: it is read again.');
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    // The read after it fails: still not known.
    await answerLists(true);
    expect(state()).toBe('unknown');
    // The next read lands: crew did make the change.
    heldLists = null;
    patchAnswer = (body) => Promise.resolve(tool('addCommentToJiraIssue', 'write', body.enabled, null));
    fireEvent.click(within(row('addCommentToJiraIssue')).getByTestId('pm-tool-revoke'));
    await waitFor(() => expect(state()).toBe('yes'));
  });

  it('a list read that lands while the Grant is pending never clears its lost answer (R-B on fb97b37)', async () => {
    await page();
    let lose: () => void = () => undefined;
    patchAnswer = () => new Promise((_, rej) => { lose = () => { crewOn = true; rej(new ApiError(502, 'bad gateway')); }; });
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(patches().length).toBe(1));
    // While the Grant is pending, another write (a Helpers switch) makes the page read crew's list: it lands, unchanged.
    const before = calls.filter((c) => c.path === '/mcp/servers').length;
    await act(async () => { agentSwitchWrites.settled('jira'); });
    await waitFor(() => expect(calls.filter((c) => c.path === '/mcp/servers').length).toBe(before + 1));
    expect(state()).toBe('no');
    // crew applies the Grant but its answer is lost; the read started after that fails.
    heldLists = [];
    await act(async () => { lose(); });
    await waitFor(() => expect(state()).toBe('unknown'));
    await answerLists(true);
    expect(state()).toBe('unknown');
    // Only a read started after the loss shows crew's state again: granted.
    heldLists = null;
    await act(async () => { agentSwitchWrites.settled('jira'); });
    await waitFor(() => expect(state()).toBe('yes'));
  });

  it('a lost Revoke, a network failure and an unreadable answer are not known either; a 4xx refusal changed nothing', async () => {
    patchAnswer = () => Promise.reject(new TypeError('Failed to fetch'));
    render(sheet(savedJira(true), { listReads: 3 }));
    fireEvent.click(within(row()).getByTestId('pm-tool-revoke'));
    await waitFor(() => expect(state()).toBe('unknown'));
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Revoking createJiraIssue got no clear answer (Failed to fetch)');
    cleanup();
    patchAnswer = () => Promise.resolve({ ok: true });
    render(sheet(savedJira(false), { listReads: 3 }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(state()).toBe('unknown'));
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('crew answered Grant for createJiraIssue in a form this studio can’t read');
    cleanup();
    patchAnswer = () => Promise.reject(new ApiError(404, 'no tool mcp:jira/createJiraIssue', { error: 'no tool mcp:jira/createJiraIssue', code: 'unknown_tool' }));
    render(sheet(savedJira(false), { listReads: 3 }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Granting createJiraIssue was refused'));
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Nothing changed.');
    expect(state()).toBe('no');
  });

  it("crew's refusals are said in plain words, nothing is shown as changed, and crew is read again", async () => {
    const human = 'mcp:jira/createJiraIssue would be an enabled write tool: only a human operator can grant that';
    patchAnswer = () => Promise.reject(new ApiError(403, human, { error: human, code: 'write_grant_human_only' }));
    render(sheet(savedJira(false)));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Only a person signed in to studio can grant createJiraIssue. Nothing changed.'));
    expect(state()).toBe('no');
    cleanup();
    const changed = "mcp:jira/createJiraIssue's saved schema changed since it was shown: read the tool again and review the new schema";
    patchAnswer = () => Promise.reject(new ApiError(409, changed, { error: changed, code: 'schema_changed' }));
    const onReread = vi.fn();
    render(sheet(savedJira(false), { onReread }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('createJiraIssue changed on the server since this sheet read it. Nothing changed: review it on the MCP tools page, then grant it.'));
    expect(state()).toBe('no');
    expect(onReread).toHaveBeenCalled();
  });

  it('a write crew no longer has as saved offers no Grant and says why; a granted one says no action can use it, and can be revoked', () => {
    render(sheet(savedJira(false, { observedSchemaHash: savedHash('createJiraIssue-v2') })));
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: it changed on the server since it was saved. Review it on the MCP tools page before granting it.');
    cleanup();
    render(sheet(savedJira(false, { status: 'unregistered' })));
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: the server no longer offers it as it was saved.');
    cleanup();
    render(sheet(savedJira(true, { status: 'gone', schemaHash: null, observedSchemaHash: null })));
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Granted, but no action can use it: the server no longer offers it as it was saved. Revoke it, or review it on the MCP tools page.');
    expect(within(row()).getByTestId('pm-tool-revoke')).toBeEnabled();
  });
});
