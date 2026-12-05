import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { PmSourceSheet } from '../src/components/sources/PmSourceSheet.js';
import { ApiError } from '../src/api/errors.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { pgServer } from './sourcesFixtures.js';

/**
 * studio#1544: a saved Jira source grants or revokes its write tools (createJiraIssue first) on its own sheet, through
 * the tool's switch `PATCH /mcp/tools/:subject {enabled, expectedSchemaHash}`, without being removed and added again.
 * Before this, a saved sheet said "Not granted: save the source again to grant it." and offered only Done, so crew's
 * publish refused with `write_tool_off` (crew api/product-publish.ts) and nothing on the sheet could change it.
 *
 * The saved tools are shaped as crew's `toolView` answers them (crew src/mcp/registry.ts:1683: subject
 * `mcp:<server>/<tool>`, class, enabled, schemaHash, binding `{policy, schemaHash, inForce}` or null on a PM entry).
 */

const tool = (name: string, cls: 'read' | 'write', enabled: boolean, binding: string | null) => ({
  name, subject: `mcp:jira/${name}`, description: null, annotations: null, inputSchema: null, derivedClass: cls, classOverride: null, class: cls,
  enabled, status: 'registered', schemaHash: `sh-${name}`, observedSchemaHash: `sh-${name}`, disclosure: null, readAccepted: false,
  binding: binding === null ? null : { policy: binding, schemaHash: `sh-${name}`, inForce: true },
});
const savedJira = (createOn: boolean) => ({
  ...pgServer({ name: 'jira' }), kind: 'mcp-http', sql: undefined, url: 'https://mcp.atlassian.com/v2/mcp', pm: { system: 'jira' }, authState: 'set',
  tools: [tool('getJiraIssue', 'read', true, 'jira/getJiraIssue@1'), tool('createJiraIssue', 'write', createOn, null)],
  agents: { see: true, query: false, projects: [], everyProject: false },
  trackers: [],
});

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
    if (path === `/mcp/tools/${encodeURIComponent('mcp:jira/createJiraIssue')}` && method === 'PATCH') return patchAnswer(body as { enabled: boolean });
    if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
    if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

const writeRow = (): HTMLElement => screen.getAllByTestId('pm-tool').find((n) => n.getAttribute('data-tool') === 'createJiraIssue')!;
const patches = () => calls.filter((c) => c.method === 'PATCH');

describe('a saved PM source grants and revokes its writes on its own sheet (studio#1544)', () => {
  it('Grant turns createJiraIssue on through the tool switch, against the saved schema, and says it is granted', async () => {
    const onReread = vi.fn();
    render(<PmSourceSheet target={{ mode: 'saved', server: savedJira(false) as never }} existing={['jira']} onReread={onReread} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(within(writeRow()).getByTestId('pm-tool-granted')).toHaveTextContent('Not granted: no action can use it.');
    fireEvent.click(within(writeRow()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(within(writeRow()).getByTestId('pm-tool-granted')).toHaveAttribute('data-granted', 'yes'));
    expect(patches()).toEqual([{ path: `/mcp/tools/${encodeURIComponent('mcp:jira/createJiraIssue')}`, method: 'PATCH', body: { enabled: true, expectedSchemaHash: 'sh-createJiraIssue' } }]);
    expect(within(writeRow()).getByTestId('pm-tool-granted')).toHaveTextContent('Granted: the deliver gate may ask you to use it.');
    expect(within(writeRow()).getByTestId('pm-tool-revoke')).toBeEnabled();
    expect(onReread).toHaveBeenCalled();
  });

  it('Revoke turns a granted write off the same way', async () => {
    render(<PmSourceSheet target={{ mode: 'saved', server: savedJira(true) as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(within(writeRow()).getByTestId('pm-tool-revoke'));
    await waitFor(() => expect(within(writeRow()).getByTestId('pm-tool-granted')).toHaveAttribute('data-granted', 'no'));
    expect(patches().map((c) => c.body)).toEqual([{ enabled: false, expectedSchemaHash: 'sh-createJiraIssue' }]);
  });

  it("crew's refusals are said in plain words and nothing is shown as changed", async () => {
    // crew's refusal body as api/mcp.ts:379 sends a McpRegistryError: `{error, code}` (registry.ts:900 and :879).
    const human = 'mcp:jira/createJiraIssue would be an enabled write tool: only a human operator can grant that';
    patchAnswer = () => Promise.reject(new ApiError(403, human, { error: human, code: 'write_grant_human_only' }));
    render(<PmSourceSheet target={{ mode: 'saved', server: savedJira(false) as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(within(writeRow()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('Only a person signed in to studio can grant createJiraIssue. Nothing changed.'));
    expect(within(writeRow()).getByTestId('pm-tool-granted')).toHaveAttribute('data-granted', 'no');
    cleanup();
    const changed = "mcp:jira/createJiraIssue's saved schema changed since it was shown: read the tool again and review the new schema";
    patchAnswer = () => Promise.reject(new ApiError(409, changed, { error: changed, code: 'schema_changed' }));
    render(<PmSourceSheet target={{ mode: 'saved', server: savedJira(false) as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(within(writeRow()).getByTestId('pm-tool-grant-saved'));
    await waitFor(() => expect(screen.getByTestId('pm-sheet-error')).toHaveTextContent('createJiraIssue changed on the server since this sheet read it. Nothing changed'));
  });
});
