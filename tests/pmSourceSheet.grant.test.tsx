import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { PmSourceSheet } from '../src/components/sources/PmSourceSheet.js';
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
 * (api/mcp.ts:379, codes from registry.ts:879/:900).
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

let calls: Array<{ path: string; method: string; body: unknown }> = [];
let patchAnswer: (body: { enabled: boolean }) => Promise<unknown>;
beforeEach(() => {
  calls = [];
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  patchAnswer = (body) => Promise.resolve(tool('createJiraIssue', 'write', body.enabled, null));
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
    if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
    if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

const row = (name = 'createJiraIssue'): HTMLElement => screen.getAllByTestId('pm-tool').find((n) => n.getAttribute('data-tool') === name)!;
const state = (name?: string): string | null => within(row(name)).getByTestId('pm-tool-granted').getAttribute('data-granted');
const patches = () => calls.filter((c) => c.method === 'PATCH');
type Sheet = Parameters<typeof PmSourceSheet>[0];
const sheet = (props: Partial<Sheet> & { server: unknown }) => {
  const { server, ...rest } = props;
  return <PmSourceSheet target={{ mode: 'saved', server: server as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} {...rest} />;
};

describe('a saved PM source grants and revokes its writes on its own sheet (studio#1544)', () => {
  it('Grant turns createJiraIssue on against the saved schema, and the page’s list read afterwards keeps it granted', async () => {
    const before = [savedJira(false)];
    const onReread = vi.fn();
    const view = render(sheet({ server: before[0], servers: before as never, onReread }));
    expect(state()).toBe('no');
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: no action can use it.');
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(state()).toBe('yes'));
    expect(patches()).toEqual([{ path: CREATE, method: 'PATCH', body: { enabled: true, expectedSchemaHash: savedHash('createJiraIssue') } }]);
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Granted: the deliver gate may ask you to use it.');
    expect(onReread).toHaveBeenCalled();
    // A list that has not caught up yet (the page's helper switch rewrote it locally) does not undo what crew answered.
    view.rerender(sheet({ server: before[0], servers: [savedJira(false)] as never, onReread }));
    expect(state()).toBe('yes');
    // crew's list read afterwards agrees; then the list alone is shown again (a later revoke elsewhere would show).
    view.rerender(sheet({ server: before[0], servers: [savedJira(true)] as never, onReread }));
    expect(state()).toBe('yes');
    view.rerender(sheet({ server: before[0], servers: [savedJira(false)] as never, onReread }));
    expect(state()).toBe('no');
  });

  it('Revoke turns a granted write off with no schema named (turning a write off needs no review); only that row says Saving…', async () => {
    let release: () => void = () => undefined;
    patchAnswer = (body) => new Promise((r) => { release = () => r(tool('createJiraIssue', 'write', body.enabled, null)); });
    render(sheet({ server: savedJira(true) }));
    fireEvent.click(within(row()).getByTestId('pm-tool-revoke'));
    await waitFor(() => expect(within(row()).getByTestId('pm-tool-revoke')).toHaveTextContent('Saving…'));
    expect(within(row('addCommentToJiraIssue')).getByTestId('pm-tool-revoke')).toHaveTextContent('Revoke');
    expect(within(row('addCommentToJiraIssue')).getByTestId('pm-tool-revoke')).toBeDisabled();
    release();
    await waitFor(() => expect(state()).toBe('no'));
    expect(patches().map((c) => c.body)).toEqual([{ enabled: false }]);
  });

  it('a write that changed on the server since it was saved offers no Grant, and says where to review it; a granted one can still be revoked', () => {
    render(sheet({ server: savedJira(false, { observedSchemaHash: savedHash('createJiraIssue-v2') }) }));
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    expect(within(row()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: it changed on the server since it was saved. Review it on the MCP tools page before granting it.');
    cleanup();
    render(sheet({ server: savedJira(false, { status: 'unregistered' }) }));
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    cleanup();
    render(sheet({ server: savedJira(true, { status: 'gone' }) }));
    expect(within(row()).getByTestId('pm-tool-revoke')).toBeEnabled();
  });

  it("crew's refusals are said in plain words and nothing is shown as changed", async () => {
    const human = 'mcp:jira/createJiraIssue would be an enabled write tool: only a human operator can grant that';
    patchAnswer = () => Promise.reject(new ApiError(403, human, { error: human, code: 'write_grant_human_only' }));
    render(sheet({ server: savedJira(false) }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Only a person signed in to studio can grant createJiraIssue. Nothing changed.'));
    expect(state()).toBe('no');
    cleanup();
    const changed = "mcp:jira/createJiraIssue's saved schema changed since it was shown: read the tool again and review the new schema";
    patchAnswer = () => Promise.reject(new ApiError(409, changed, { error: changed, code: 'schema_changed' }));
    render(sheet({ server: savedJira(false) }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('createJiraIssue changed on the server since this sheet read it. Nothing changed: review it on the MCP tools page, then grant it.'));
    expect(state()).toBe('no');
  });

  it('a lost answer is not shown as a failure or a success: the row is not known until the list is read again', async () => {
    patchAnswer = () => Promise.reject(new ApiError(502, 'bad gateway'));
    const onReread = vi.fn();
    const view = render(sheet({ server: savedJira(false), servers: [savedJira(false)] as never, onReread }));
    fireEvent.click(within(row()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(state()).toBe('unknown'));
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Granting createJiraIssue got no clear answer (HTTP 502)');
    expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('it may or may not have changed: it is read again.');
    expect(within(row()).queryByTestId('pm-tool-grant-saved')).toBeNull();
    expect(onReread).toHaveBeenCalled();
    // The page's next read says what crew has: here, crew did make the change.
    view.rerender(sheet({ server: savedJira(false), servers: [savedJira(true)] as never, onReread }));
    expect(state()).toBe('yes');
  });
});
