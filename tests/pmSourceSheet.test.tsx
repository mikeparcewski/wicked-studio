import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { codeWords, jiraBasic, PmSourceSheet, reachFailureOf, reachLines, reachOf, safeAuthorizeUrl, savedWords, signInWords, toolGroupsOf, toolReview, toolReviewsOf } from '../src/components/sources/PmSourceSheet.js';
import type { McpSignInStarted, McpSignInState, McpSignOutResponse } from '../src/api/mcp-wire.js';
import { ApiError } from '../src/api/errors.js';
import { SourcesPage } from '../src/components/sources/SourcesPage.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { pgServer } from './sourcesFixtures.js';

/**
 * DES-PM-001 PM-1, studio: the hand-built Jira and GitHub Issues source sheets (COORD DEFAULT until the generated A2UI
 * surface) over a mocked crew (`POST /mcp/servers/preview` with `pm`, `POST /mcp/servers`, `GET /sources/:name/trackers`):
 * the token is typed once, sent only with the preview and kept in no DOM attribute; the restricted-token advice; Test,
 * then each tool's review; Save; Test connection's reach; the Agents switches. NC1: on a crew without tracker links the
 * Data sources page offers no PM kind and no PM list.
 */

// A plain fixture word, not a credential shape: no scanner reads it as a secret.
const TOKEN = 'fixture-token-not-a-secret';
const jiraTools = [
  { name: 'searchJiraIssuesUsingJql', class: 'read', binding: { policy: 'jira/searchJiraIssuesUsingJql@1' } },
  { name: 'getJiraIssue', class: 'read', binding: { policy: 'jira/getJiraIssue@1' } },
  { name: 'getVisibleJiraProjects', class: 'read', binding: null },
  { name: 'addCommentToJiraIssue', class: 'write', binding: null },
].map((t) => ({ subject: t.name, description: null, annotations: null, inputSchema: null, classOverride: null, schemaHash: 'h', enabledOnSave: true, ...t }));
const jiraServer = (over: Record<string, unknown> = {}) => ({
  ...pgServer({ name: 'jira' }), kind: 'mcp-http', sql: undefined, url: 'https://mcp.atlassian.com/v2/mcp', pm: { system: 'jira' }, authState: 'set',
  tools: jiraTools.map((t) => ({ ...t, derivedClass: t.class, enabled: true, status: 'registered', observedSchemaHash: 'h', binding: t.binding === null ? null : { ...t.binding, schemaHash: 'h', inForce: true } })),
  agents: { see: true, query: false, projects: ['proj_billing'], everyProject: false },
  trackers: [],
  ...over,
});

let calls: Array<{ path: string; method: string; body: unknown }> = [];
let servers: unknown[] = [];
let cliAnswer: unknown;
beforeEach(() => {
  calls = [];
  servers = [];
  cliAnswer = undefined;
  useCapabilities.setState({ loaded: true, dataSources: true, trackerLinks: true });
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path === '/mcp/servers/preview') return Promise.resolve({ previewHash: 'ph-1', expiresAt: '2026-11-04T20:00:00Z', server: { ...body, command: null, args: [] }, serverInfo: { name: 'atlassian-mcp', version: '2.0' }, tools: jiraTools, diff: null });
    if (path === '/mcp/servers' && method === 'POST') { servers = [jiraServer()]; return Promise.resolve(jiraServer()); }
    if (path === '/mcp/servers') return Promise.resolve({ servers, discovered: [], ...(cliAnswer !== undefined ? { ghCli: cliAnswer } : {}) });
    if (path === '/sources/jira/trackers') {
      return Promise.resolve({ name: 'jira', next: 'c2', trackers: [
        { tenant: 'cloud-1', tenantLabel: 'acme.atlassian.net', key: 'BILL', label: 'Billing', links: [] },
        { tenant: 'cloud-1', tenantLabel: 'acme.atlassian.net', key: 'PAY', label: 'Payments', links: [] },
        { tenant: 'cloud-2', tenantLabel: 'acme-labs.atlassian.net', key: 'LAB', label: 'Labs', links: [] },
      ] });
    }
    if (path === '/projects?status=active') return Promise.resolve({ projects: [{ id: 'proj_billing', name: 'Billing' }] });
    if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
});
afterEach(() => { cleanup(); useCapabilities.setState({ trackerLinks: false }); });

describe('the Jira sheet (mockup screen 1a)', () => {
  it('the token is sent once, with the preview only, as Atlassian’s Basic credential; it is never in the DOM', async () => {
    const onSaved = vi.fn();
    render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={onSaved} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet-title')).toHaveTextContent('Add Jira');
    expect(screen.getByTestId('pm-url')).toHaveValue('https://mcp.atlassian.com/v2/mcp');
    // (wicked-crew DES-MCP-OAUTH) A sign-in is the default; the token is behind "Use an API token instead".
    expect(screen.getByTestId('pm-auth-signin')).toBeChecked();
    expect(screen.queryByTestId('pm-email')).toBeNull();
    fireEvent.click(screen.getByTestId('pm-auth-token'));
    expect(screen.getByTestId('pm-token-advice')).toHaveTextContent('Jira API tokens can’t be limited to projects. crew limits every call to the Jira projects you link');
    expect(screen.getByTestId('pm-test-run')).toBeDisabled();
    fireEvent.change(screen.getByTestId('pm-email'), { target: { value: 'crew-bot@acme.example' } });
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = TOKEN;
    fireEvent.input(secret);
    expect(document.body.innerHTML).not.toContain(TOKEN);
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    // Sent once: the field let go of it, and a second test needs it typed again.
    expect(secret.value).toBe('');
    expect(screen.getByTestId('pm-test-run')).toBeDisabled();
    expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Saving keeps the token in your keychain.');
    expect(document.body.innerHTML).not.toContain(jiraBasic('crew-bot@acme.example', TOKEN));
    const preview = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect(preview.body).toEqual({
      name: 'jira', kind: 'mcp-http', url: 'https://mcp.atlassian.com/v2/mcp',
      auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Basic ' }, pm: { system: 'jira' },
      secret: jiraBasic('crew-bot@acme.example', TOKEN),
    });
    expect(atob(jiraBasic('crew-bot@acme.example', TOKEN))).toBe(`crew-bot@acme.example:${TOKEN}`);
    // Each tool, reviewed and grouped with its reason: bound reads, a write that asks, an unbindable read by name only.
    expect(screen.getAllByTestId('pm-tool').map((t) => [t.dataset.tool, t.dataset.verdict])).toEqual([
      ['searchJiraIssuesUsingJql', 'reviewed'], ['getJiraIssue', 'reviewed'], ['addCommentToJiraIssue', 'asks'],
    ]);
    expect(screen.getAllByTestId('pm-tool-verdict').map((v) => v.textContent)).toEqual(['Reviewed', 'Reviewed', 'Asks you']);
    expect(screen.getAllByTestId('pm-tool-group').map((g) => g.dataset.group)).toEqual(['agents', 'writes', 'unscoped']);
    expect(screen.getAllByTestId('pm-tool-chip').map((t) => [t.dataset.tool, t.dataset.verdict])).toEqual([['getVisibleJiraProjects', 'not_for_agents']]);
    expect(screen.getAllByTestId('pm-tool-group-head')[2]).toHaveTextContent('Not for helpers (1): Can’t be limited to your linked Jira projects.');
    // The write tool is granted only by its tick (crew's G1 `enabledWrites`): the person ticks the comment tool.
    const grants = screen.getAllByTestId('pm-tool-grant');
    expect(grants).toHaveLength(1);
    fireEvent.click(within(grants[0]!).getByRole('checkbox'));
    // Save registers exactly the preview, lets go of the token, then reads what the token reaches (no issue read).
    fireEvent.click(screen.getByTestId('pm-save'));
    await screen.findByTestId('pm-test-reach-lines');
    expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: 'ph-1', enabledWrites: ['addCommentToJiraIssue'] });
    expect(calls.filter((c) => JSON.stringify(c.body ?? '').includes(jiraBasic('crew-bot@acme.example', TOKEN)))).toHaveLength(1);
    expect(screen.getByTestId('pm-test-reach-lines')).toHaveTextContent('This token reaches at least 2 sites: acme.atlassian.net, acme-labs.atlassian.net. Each tracker you link names its site.');
    expect(screen.getByTestId('pm-test-reach-lines')).toHaveTextContent('At least 2 projects visible on acme.atlassian.net, 1 on acme-labs.atlassian.net.');
    expect(onSaved).toHaveBeenCalledTimes(1);
    // The saved source's Agents switches, in PM words.
    const box = await screen.findByTestId('pm-agent-controls');
    expect(within(box).getByText('Helpers can see its structure')).toBeInTheDocument();
    expect(within(box).getByText('Helpers can read issues')).toBeInTheDocument();
  });

  describe('Sign in with Atlassian (wicked-crew DES-MCP-OAUTH)', () => {
    const AUTHORIZE = 'https://auth.atlassian.com/authorize?client_id=c1&state=s1';
    let states: McpSignInState['status'][];
    let win: { opener: unknown; location: { href: string }; close: ReturnType<typeof vi.fn> } | null;
    /** What crew answers the start with; `null` holds the answer until `release` is called. */
    let started: McpSignInStarted | Error | null;
    let release: (() => void) | null;
    /** Polls that fail (a lost answer) before crew answers one. */
    let pollFails: number;
    /** crew's list read fails (the page keeps its last record). */
    let listFails: boolean;
    let previewFails: boolean;
    let revoked: boolean;
    /** Holds `POST /mcp/servers/jira/oauth` until it is called. */
    let againGate: Promise<void> | null;
    /** A poll answer crew gives in place of the next state (a malformed one, or a refusal). */
    let pollAnswer: unknown;
    /** What `DELETE /mcp/servers/jira/oauth` answers: a body, or an Error it fails with. */
    let signOutAnswer: unknown;
    beforeEach(() => {
      states = ['pending', 'signed-in'];
      win = { opener: {}, location: { href: '' }, close: vi.fn() };
      started = { id: 'si-1', authorizeUrl: AUTHORIZE, host: 'mcp.atlassian.com' };
      release = null;
      pollFails = 0;
      listFails = false;
      previewFails = false;
      revoked = true;
      againGate = null;
      pollAnswer = undefined;
      signOutAnswer = undefined;
      vi.spyOn(window, 'open').mockImplementation(() => win as unknown as Window);
      const base = apiFetch.getMockImplementation()!;
      apiFetch.mockImplementation((path: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (path === '/mcp/oauth/signins' && method === 'POST') {
          calls.push({ path, method, body: JSON.parse(String(init?.body)) });
          if (started === null) return new Promise((res) => { release = () => res({ id: 'si-1', authorizeUrl: AUTHORIZE, host: 'mcp.atlassian.com' } satisfies McpSignInStarted); });
          return started instanceof Error ? Promise.reject(started) : Promise.resolve(started);
        }
        if (path === '/mcp/oauth/signins/si-1') {
          calls.push({ path, method, body: undefined });
          if (pollFails > 0) { pollFails -= 1; return Promise.reject(new TypeError('Failed to fetch')); }
          if (pollAnswer !== undefined) return pollAnswer instanceof Error ? Promise.reject(pollAnswer) : Promise.resolve(pollAnswer);
          const status = states.length > 1 ? states.shift()! : states[0]!;
          return Promise.resolve({ status, host: 'mcp.atlassian.com', ...(status === 'failed' ? { words: 'auth.atlassian.com did not sign you in: access_denied: The user declined' } : {}) } satisfies McpSignInState);
        }
        if (path === '/mcp/servers/jira/oauth' && method === 'POST') {
          calls.push({ path, method, body: JSON.parse(String(init?.body)) });
          // crew keeps the new sign-in as it answers: its list says so from then on.
          return (againGate ?? Promise.resolve()).then(() => { servers = servers.map((x) => ({ ...(x as object), authState: 'set' })); return { signedIn: true }; });
        }
        if (path === '/mcp/servers' && method === 'GET' && listFails) return Promise.reject(new TypeError('Failed to fetch'));
        if (path === '/mcp/servers/preview' && previewFails) return Promise.reject(new ApiError(502, 'x', { error: 'Atlassian’s server did not answer', code: 'upstream_unreachable' }));
        if (path === '/mcp/servers' && method === 'POST') {
          const signedIn = jiraServer({ auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ', oauth: true } });
          calls.push({ path, method, body: JSON.parse(String(init?.body)) });
          servers = [signedIn];
          return Promise.resolve(signedIn);
        }
        if (path === '/mcp/servers/jira/oauth' && method === 'DELETE') {
          calls.push({ path, method, body: undefined });
          if (signOutAnswer instanceof Error) return Promise.reject(signOutAnswer);
          return Promise.resolve(signOutAnswer !== undefined ? signOutAnswer : ({ signedOut: true, revoked } satisfies McpSignOutResponse));
        }
        return base(path, init);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it('opens Atlassian’s page in a window it cuts off from studio, waits, then tests with the sign-in: no token anywhere', async () => {
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      expect(screen.getByTestId('pm-token-advice')).toHaveTextContent('The sign-in acts as you');
      expect(screen.getByTestId('pm-test-run')).toBeDisabled();
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(win!.location.href).toBe(AUTHORIZE));
      expect(win!.opener).toBeNull();
      expect(calls.find((c) => c.path === '/mcp/oauth/signins')!.body).toEqual({ name: 'jira', url: 'https://mcp.atlassian.com/v2/mcp', pm: { system: 'jira' } });
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('Finish signing in on Atlassian’s page');
      await screen.findByTestId('pm-test-lines', {}, { timeout: 6000 });
      const preview = calls.find((c) => c.path === '/mcp/servers/preview')!;
      expect(preview.body).toEqual({
        name: 'jira', kind: 'mcp-http', url: 'https://mcp.atlassian.com/v2/mcp',
        auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ', oauth: true }, pm: { system: 'jira' },
        signin: 'si-1',
      });
      expect(screen.getByTestId('pm-signin-ok')).toHaveTextContent('Signed in');
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('The test used this sign-in: Save keeps it.');
      expect(screen.getByTestId('pm-sheet-foot')).toHaveTextContent('Saving keeps the sign-in in your keychain.');
      expect(screen.getByTestId('pm-test-lines')).toHaveTextContent('crew reads which sites this sign-in reaches');
      fireEvent.click(screen.getByTestId('pm-save'));
      await screen.findByTestId('pm-test-reach-lines');
      expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: 'ph-1' });
      // What the saved sign-in reaches is said of the sign-in, not of a token.
      expect(screen.getByTestId('pm-test-reach-lines')).toHaveTextContent('This sign-in reaches at least 2 sites: acme.atlassian.net, acme-labs.atlassian.net.');
      // Saved: the sign-in is the source's now, so the line no longer asks for a Save.
      expect(screen.getByTestId('pm-signin-note')).not.toHaveTextContent('Save keeps it');
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('The new sign-in replaces the one crew keeps.');
    }, 10_000);

    it('a held window leaves a link to the page; Atlassian’s refusal is said in its words', async () => {
      win = null;
      states = ['pending', 'failed'];
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      const link = await screen.findByTestId('pm-signin-link');
      expect(link).toHaveAttribute('href', AUTHORIZE);
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await waitFor(() => expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('access_denied: The user declined'), { timeout: 6000 });
      expect(screen.getByTestId('pm-signin-run')).toHaveTextContent('Sign in again');
      expect(calls.find((c) => c.path === '/mcp/servers/preview')).toBeUndefined();
    }, 10_000);

    it('a saved signed-in source offers Sign in again and Sign out, never a token field', async () => {
      const server = jiraServer({ auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ', oauth: true } });
      render(<PmSourceSheet target={{ mode: 'saved', server: server as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
      expect(screen.getByTestId('pm-auth-saved')).toHaveTextContent('Signed in with Atlassian.');
      expect(screen.queryByTestId('pm-secret')).toBeNull();
      expect(screen.getByTestId('pm-signin-run')).toHaveTextContent('Sign in again');
      fireEvent.click(screen.getByTestId('pm-signout'));
      await waitFor(() => expect(screen.getByTestId('pm-rekey-status')).toHaveTextContent('Signed out. Atlassian revoked the sign-in'));
      expect(calls.some((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'DELETE')).toBe(true);
      expect(screen.getByTestId('pm-auth-saved')).toHaveTextContent('Not signed in.');
    });

    const signedIn = () => jiraServer({ auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ', oauth: true } });

    it('sign in again on a saved source: crew takes the new sign-in, the page’s record follows, and the line says it is kept', async () => {
      const onRekeyed = vi.fn();
      render(<PmSourceSheet target={{ mode: 'saved', server: signedIn() as never }} existing={['jira']} onRekeyed={onRekeyed} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'pending'));
      // While it waits: no other test runs, the page can be opened again, and the wait can be stopped.
      expect(screen.getByTestId('pm-test-reach')).toBeDisabled();
      expect(screen.getByTestId('pm-signin-link')).toHaveTextContent('Open Atlassian’s sign-in page again');
      expect(screen.getByTestId('pm-signin-stop')).toBeEnabled();
      await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'POST')).toBe(true), { timeout: 6000 });
      expect(calls.find((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'POST')!.body).toEqual({ signin: 'si-1' });
      await waitFor(() => expect(onRekeyed).toHaveBeenCalledWith('jira'));
      expect(await screen.findByTestId('pm-test-reach-lines')).toHaveTextContent('This sign-in reaches');
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('Signed in again. crew keeps the new sign-in in your keychain.');
      expect(screen.getByTestId('pm-signin-note')).not.toHaveTextContent('Save keeps it');
      expect(calls.some((c) => c.path === '/mcp/servers/preview')).toBe(false);
    }, 10_000);

    it('a sheet closed while crew takes the new sign-in still updates the page’s record', async () => {
      let open!: () => void;
      againGate = new Promise((res) => { open = res; });
      const onRekeyed = vi.fn();
      const view = render(<PmSourceSheet target={{ mode: 'saved', server: signedIn() as never }} existing={['jira']} onRekeyed={onRekeyed} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'POST')).toBe(true), { timeout: 6000 });
      view.unmount();
      open();
      await waitFor(() => expect(onRekeyed).toHaveBeenCalledWith('jira'));
    }, 10_000);

    it('signing out updates the page’s record, even when its list read fails', async () => {
      servers = [signedIn()];
      render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
      expect(await screen.findByTestId('pm-auth-saved')).toHaveTextContent('Signed in with Atlassian.');
      listFails = true;
      revoked = false;
      fireEvent.click(screen.getByTestId('pm-signout'));
      await waitFor(() => expect(screen.getByTestId('pm-rekey-status')).toHaveTextContent('Signed out. crew deleted the sign-in from your keychain; Atlassian did not confirm it revoked it.'));
      expect(screen.getByTestId('pm-auth-saved')).toHaveTextContent('Not signed in.');
    });

    it('name and server hold still while a sign-in waits; Stop waiting ends it, runs no test and leaves the page open', async () => {
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      states = ['pending'];
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'pending'));
      expect(screen.getByTestId('pm-name')).toBeDisabled();
      expect(screen.getByTestId('pm-url')).toBeDisabled();
      fireEvent.click(screen.getByTestId('pm-signin-stop'));
      expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'none');
      expect(screen.getByTestId('pm-name')).toBeEnabled();
      expect(screen.getByTestId('pm-signin-run')).toBeEnabled();
      states = ['signed-in'];
      await new Promise((r) => setTimeout(r, 1800));
      expect(calls.some((c) => c.path === '/mcp/servers/preview')).toBe(false);
      expect(win!.close).not.toHaveBeenCalled();
    }, 10_000);

    it('stopped before crew answers the start: the blank window closes', async () => {
      started = null;
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      fireEvent.click(await screen.findByTestId('pm-signin-stop'));
      release!();
      await waitFor(() => expect(win!.close).toHaveBeenCalled());
      expect(win!.location.href).toBe('');
    });

    it('a lost poll answer is asked again; a run of them ends the wait without closing the person’s page', async () => {
      pollFails = 1;
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await screen.findByTestId('pm-test-lines', {}, { timeout: 8000 });
      cleanup();
      pollFails = 3;
      win = { opener: {}, location: { href: '' }, close: vi.fn() };
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'none'), { timeout: 8000 });
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to fetch');
      expect(win.location.href).toBe(AUTHORIZE);
      expect(win.close).not.toHaveBeenCalled();
    }, 20_000);

    it('a test that fails after the sign-in shows no Signed in badge and nothing to save', async () => {
      previewFails = true;
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'used'), { timeout: 6000 });
      expect(screen.queryByTestId('pm-signin-ok')).toBeNull();
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('The test used this sign-in, and there is no result to save. Sign in again to test again.');
      expect(screen.getByTestId('pm-save')).toBeDisabled();
    }, 10_000);

    it('a sign-in page that is not https is neither opened nor linked', async () => {
      started = { id: 'si-1', authorizeUrl: 'javascript:alert(1)', host: 'mcp.atlassian.com' };
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      expect(await screen.findByRole('alert')).toHaveTextContent('not an https address');
      expect(win!.location.href).toBe('');
      expect(win!.close).toHaveBeenCalled();
      expect(screen.queryByTestId('pm-signin-link')).toBeNull();
    });

    it('crew’s refusal of a sign-in by a non-person is said, and the blank window closes', async () => {
      started = new ApiError(403, 'x', { error: 'human only', code: 'oauth_human_only' });
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Only a person signed in to studio can sign in for crew.');
      expect(win!.close).toHaveBeenCalled();
    });

    it('an expired sign-in says so and offers to sign in again', async () => {
      states = ['pending', 'expired'];
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('The sign-in took over 10 minutes. Sign in again.'), { timeout: 6000 });
      expect(screen.getByTestId('pm-signin-run')).toHaveTextContent('Sign in again');
    }, 10_000);

    it('a malformed answer from crew is said in the sheet, never thrown into the page', async () => {
      pollAnswer = { status: 'failed', words: { message: 'access_denied' } };
      states = ['pending'];
      const view = render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      // A failed state with words that are not text is read as a failure in studio's own words.
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'failed'), { timeout: 6000 });
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('Atlassian did not sign you in.');
      view.unmount();
      pollAnswer = { status: 'done' };
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('crew answered the sign-in in a form this studio can’t read'), { timeout: 6000 });
      expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'none');
    }, 15_000);

    it('a start answer with no sign-in id opens nothing and polls nothing', async () => {
      started = { authorizeUrl: AUTHORIZE, host: 'mcp.atlassian.com' } as never;
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      expect(await screen.findByRole('alert')).toHaveTextContent('crew answered the sign-in in a form this studio can’t read');
      expect(win!.location.href).toBe('');
      expect(win!.close).toHaveBeenCalled();
      await new Promise((r) => setTimeout(r, 1700));
      expect(calls.some((c) => c.path.startsWith('/mcp/oauth/signins/'))).toBe(false);
    });

    it('crew no longer knowing the sign-in ends the wait at once', async () => {
      pollAnswer = new ApiError(404, 'x', { error: 'unknown sign-in', code: 'oauth_signin_unknown' });
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'none'), { timeout: 6000 });
      expect(calls.filter((c) => c.path === '/mcp/oauth/signins/si-1')).toHaveLength(1);
    }, 10_000);

    it('switching to an API token while a sign-in waits stops the wait', async () => {
      states = ['pending', 'signed-in'];
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'pending'));
      fireEvent.click(screen.getByTestId('pm-auth-token'));
      await new Promise((r) => setTimeout(r, 3300));
      expect(calls.some((c) => c.path === '/mcp/servers/preview')).toBe(false);
      expect(screen.queryByTestId('pm-signin')).toBeNull();
    }, 10_000);

    const listReads = (): number => calls.filter((c) => c.path === '/mcp/servers' && c.method === 'GET').length;

    it('a sign-out whose answer is lost makes the page read crew again; one with no body still says it signed out', async () => {
      servers = [signedIn()];
      const page = render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
      await screen.findByTestId('pm-signout');
      const before = listReads();
      signOutAnswer = new TypeError('Failed to fetch');
      fireEvent.click(screen.getByTestId('pm-signout'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Signing out got no clear answer (Failed to fetch), so the sign-in may or may not be deleted: crew is read again.');
      await waitFor(() => expect(listReads()).toBeGreaterThan(before));
      page.unmount();
      signOutAnswer = null;
      render(<PmSourceSheet target={{ mode: 'saved', server: signedIn() as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signout'));
      await waitFor(() => expect(screen.getByTestId('pm-rekey-status')).toHaveTextContent('Signed out. crew deleted the sign-in from your keychain; Atlassian did not confirm it revoked it.'));
      // Signed out: the line no longer speaks of a sign-in crew keeps.
      expect(screen.getByTestId('pm-signin-note')).toHaveTextContent('crew keeps the new sign-in in your keychain.');
      expect(screen.getByTestId('pm-signin-note')).not.toHaveTextContent('replaces');
    });

    it('a person who leaves Sources while crew takes the new sign-in finds it on the page they come back to', async () => {
      let commit!: () => void;
      againGate = new Promise((res) => { commit = res; });
      servers = [{ ...signedIn(), authState: 'missing' }];
      const first = render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
      fireEvent.click(await screen.findByTestId('pm-signin-run'));
      await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'POST')).toBe(true), { timeout: 6000 });
      first.unmount();
      render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
      expect(await screen.findByTestId('pm-auth-saved')).toHaveTextContent('Not signed in');
      expect(screen.queryByTestId('pm-signout')).toBeNull();
      commit();
      expect(await screen.findByTestId('pm-signout')).toBeEnabled();
      expect(screen.getByTestId('pm-auth-saved')).toHaveTextContent('Signed in with Atlassian.');
    }, 10_000);

    it('a sign-in again whose answer is lost makes the page read crew again, even after the sheet closed', async () => {
      let fail!: (e: Error) => void;
      againGate = new Promise((_res, rej) => { fail = rej; });
      servers = [signedIn()];
      const first = render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
      fireEvent.click(await screen.findByTestId('pm-signin-run'));
      await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers/jira/oauth' && c.method === 'POST')).toBe(true), { timeout: 6000 });
      first.unmount();
      render(<SourcesPage navigate={vi.fn()} search="" />);
      await waitFor(() => expect(listReads()).toBeGreaterThan(0));
      const before = listReads();
      fail(new TypeError('Failed to fetch'));
      await waitFor(() => expect(listReads()).toBeGreaterThan(before));
    }, 10_000);

    it('a test that reaches crew through a sign-in the page says is missing reads crew’s list again', async () => {
      const onReread = vi.fn();
      render(<PmSourceSheet target={{ mode: 'saved', server: { ...signedIn(), authState: 'missing' } as never }} existing={['jira']} onReread={onReread} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-test-reach'));
      await screen.findByTestId('pm-test-reach-lines');
      expect(onReread).toHaveBeenCalled();
    });

    it('a write cannot be granted or revoked while a sign-in waits', async () => {
      render(<PmSourceSheet target={{ mode: 'saved', server: signedIn() as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
      const grants = [...screen.queryAllByTestId('pm-tool-revoke'), ...screen.queryAllByTestId('pm-tool-grant-saved')];
      expect(grants.length).toBeGreaterThan(0);
      states = ['pending'];
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'pending'));
      for (const b of [...screen.queryAllByTestId('pm-tool-revoke'), ...screen.queryAllByTestId('pm-tool-grant-saved')]) expect(b).toBeDisabled();
    });

    it('a saved source’s name and server are crew’s: Sign in again is offered even when they would not pass as new', () => {
      render(<PmSourceSheet target={{ mode: 'saved', server: jiraServer({ url: 'http://127.0.0.1:9/mcp', auth: { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ', oauth: true } }) as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
      expect(screen.getByTestId('pm-signin-run')).toBeEnabled();
      expect(screen.queryByTestId('pm-signin-blocker')).toBeNull();
    });

    it('after a sign-in ended, a name crew can’t take is still said in words', async () => {
      states = ['pending', 'expired'];
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.click(screen.getByTestId('pm-signin-run'));
      await waitFor(() => expect(screen.getByTestId('pm-signin')).toHaveAttribute('data-state', 'expired'), { timeout: 6000 });
      fireEvent.change(screen.getByTestId('pm-name'), { target: { value: 'crew' } });
      expect(screen.getByTestId('pm-signin-blocker')).toHaveTextContent('"crew" is the built-in source');
    }, 10_000);

    it('a name crew can’t take is said in words beside the button, not only in its tooltip', () => {
      render(<PmSourceSheet target={{ mode: 'new', system: 'jira' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
      fireEvent.change(screen.getByTestId('pm-name'), { target: { value: 'crew' } });
      expect(screen.getByTestId('pm-signin-blocker')).toHaveTextContent('"crew" is the built-in source');
      expect(screen.getByTestId('pm-signin-run')).toBeDisabled();
    });
  });

  it('the sign-in words fit the source: a saved one is never told to Save or to use a token', () => {
    expect(signInWords({ id: 's', status: 'used' }, true)).toBe('Signed in again. crew keeps the new sign-in in your keychain.');
    expect(signInWords({ id: 's', status: 'failed' }, true)).toBe('Atlassian did not sign you in. Sign in again.');
    expect(signInWords({ id: 's', status: 'failed', words: '  ' }, false)).toContain('use an API token instead');
    expect(signInWords({ id: 's', status: 'pending', blocked: true }, false)).toContain('The browser held the new window.');
  });

  it('a saved sign-in’s failed reach says to sign in again, never to type a token', () => {
    expect(savedWords({ code: 'source_unavailable', cause: 'vendor_error' }, 'signin')).toBe('The source is saved. This test, which reads what the sign-in reaches, failed: if the sign-in expired or was revoked, sign in again above; nothing else changed.');
    expect(savedWords({ code: 'source_unavailable', cause: 'secret_missing' }, 'signin')).toBe('The source is saved, but crew has no sign-in for it: sign in again above.');
  });

  it('only an https sign-in page, or http on a loopback host, is opened', () => {
    expect(safeAuthorizeUrl('https://auth.atlassian.com/authorize?x=1')).toBe('https://auth.atlassian.com/authorize?x=1');
    expect(safeAuthorizeUrl('http://127.0.0.1:9/authorize')).toBe('http://127.0.0.1:9/authorize');
    expect(safeAuthorizeUrl('http://[::1]:9/a')).toBe('http://[::1]:9/a');
    expect(safeAuthorizeUrl('http://auth.example.com/authorize')).toBeNull();
    expect(safeAuthorizeUrl('javascript:alert(1)')).toBeNull();
    expect(safeAuthorizeUrl('not a url')).toBeNull();
    expect(safeAuthorizeUrl(undefined)).toBeNull();
  });

  it('a saved tool whose binding is no longer in force says to review it again', () => {
    expect(toolReview({ name: 'getJiraIssue', class: 'read', binding: { policy: 'p', schemaHash: 'h', inForce: false } }, true).verdict).toBe('review_again');
    expect(toolReview({ name: 'x', class: 'read', binding: null }).verdict).toBe('not_for_agents');
    // A binding studio can't read whole, or none at all, claims nothing; saved, only one in force is "Reviewed".
    expect(toolReview({ name: 'x', class: 'read' }).verdict).toBe('unknown');
    expect(toolReview({ name: 'x', class: 'read', binding: { policy: 'p' } }, true).verdict).toBe('unknown');
    expect(toolReview({ name: 'x', class: 'read', binding: { policy: 'p', inForce: true } }, true).verdict).toBe('reviewed');
    expect(toolReview({ name: 'x', class: 'read', binding: { policy: 'p' } }).verdict).toBe('reviewed');
    expect(toolReviewsOf([{ name: 'a', class: 'read', binding: null }, null], true)).toBeNull();
    expect(toolReviewsOf(undefined, true)).toBeNull();
    // A saved write says whether it was granted at the save.
    expect(toolReview({ name: 'w', class: 'write', binding: null, enabled: true } as never, true).granted).toBe(true);
    expect(toolReview({ name: 'w', class: 'write', binding: null, enabled: false } as never, true).granted).toBe(false);
    expect(toolReview({ name: 'x', class: 'destructive', binding: { policy: 'p' } }).verdict).toBe('asks');
  });
});

describe('the GitHub Issues sheet (mockup screen 1b)', () => {
  it('recommends a fine-grained token and sends it as a Bearer token', async () => {
    render(<PmSourceSheet target={{ mode: 'new', system: 'github' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-sheet-title')).toHaveTextContent('Add GitHub Issues');
    expect(screen.getByTestId('pm-token-advice')).toHaveTextContent('Use a fine-grained token limited to the repositories you’ll link, with Issues: read');
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = 'fixture-pat-not-a-secret';
    fireEvent.input(secret);
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(calls.find((c) => c.path === '/mcp/servers/preview')!.body).toMatchObject({ kind: 'mcp-http', url: 'https://api.githubcopilot.com/mcp/', auth: { prefix: 'Bearer ' }, pm: { system: 'github' }, secret: 'fixture-pat-not-a-secret' });
    expect(reachLines('github', reachOf([{ tenant: 'github.com', key: 'acme/a', label: 'a', links: [] }, { tenant: 'github.com', key: 'acme/b', label: 'b', links: [] }], null))).toEqual(['This token reaches 2 repositories on github.com.']);
  });
});

describe('the Data sources page', () => {
  it('NC1: a crew without tracker links offers no Jira or GitHub kind and no PM list', async () => {
    useCapabilities.setState({ trackerLinks: false });
    servers = [jiraServer()];
    render(<SourcesPage navigate={vi.fn()} search="" />);
    await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers')).toBe(true));
    fireEvent.click(await screen.findByTestId('sources-add'));
    await screen.findByTestId('source-kinds');
    expect(screen.queryByTestId('source-kinds-pm')).toBeNull();
    expect(screen.queryByTestId('pm-sources')).toBeNull();
  });

  it('with them: the PM sources are listed apart from app data, and Jira opens its own sheet', async () => {
    servers = [jiraServer({ trackers: [{ id: 'tl_1', trackerId: 'trk_1', source: 'jira', sourceId: 's', system: 'jira', tenant: 'cloud-1', key: 'BILL', label: 'Billing', target: { kind: 'project', id: 'proj_billing' }, linkedAt: 'x', linkedBy: 'op', projection: 'current' }] }), pgServer({ name: 'support-pg' })];
    const navigate = vi.fn();
    render(<SourcesPage navigate={navigate} search="" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Project management' }));
    const row = await screen.findByTestId('pm-source');
    expect(row).toHaveTextContent('jira');
    expect(row).toHaveTextContent('Jira · 1 tracker linked · helpers see its structure');
    fireEvent.click(screen.getByTestId('sources-add'));
    fireEvent.click(await screen.findByTestId('source-kind-jira'));
    expect(await screen.findByTestId('pm-sheet')).toHaveAttribute('data-system', 'jira');
    expect(screen.queryByTestId('source-sheet')).toBeNull();
  });

  it('the page hands crew’s ghCli to the GitHub sheet it opens, and an older crew’s silence keeps the token field', async () => {
    cliAnswer = { available: true, accounts: ['octo-a'], active: 'octo-a' };
    render(<SourcesPage navigate={vi.fn()} search="" />);
    await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers')).toBe(true));
    fireEvent.click(await screen.findByTestId('sources-add'));
    fireEvent.click(await screen.findByTestId('source-kind-github'));
    expect(await screen.findByTestId('pm-auth-gh')).toBeChecked();
    expect(screen.getByTestId('pm-gh-account')).toHaveValue('octo-a');
    cleanup();
    cliAnswer = undefined;
    render(<SourcesPage navigate={vi.fn()} search="" />);
    fireEvent.click(await screen.findByTestId('sources-add'));
    fireEvent.click(await screen.findByTestId('source-kind-github'));
    expect(await screen.findByTestId('pm-secret')).toBeInTheDocument();
    expect(screen.queryByTestId('pm-auth-gh')).toBeNull();
  });

  it('a PM marker this studio can’t read is never offered as app data, and is said', async () => {
    servers = [{ ...jiraServer({ name: 'odd-pm' }), pm: { system: 'notion' } }, pgServer({ name: 'support-pg' })];
    render(<SourcesPage navigate={vi.fn()} search="" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Project management' }));
    expect(await screen.findByTestId('pm-source-unreadable')).toHaveTextContent('odd-pm: a project-management tool this studio can’t read.');
    expect(screen.queryByRole('button', { name: /odd-pm/ })).toBeNull();
  });

  it('one sheet at a time: going back from a PM source to a data source closes the PM sheet', async () => {
    servers = [jiraServer(), pgServer({ name: 'support-pg' })];
    const view = render(<SourcesPage navigate={vi.fn()} search="?source=jira" />);
    await screen.findByTestId('pm-sheet');
    view.rerender(<SourcesPage navigate={vi.fn()} search="?source=support-pg" />);
    await screen.findByTestId('source-sheet');
    expect(screen.queryByTestId('pm-sheet')).toBeNull();
  });

  it('a null PM marker, or a PM record without its links list, is never app data nor "0 linked"', async () => {
    servers = [{ ...jiraServer({ name: 'null-pm' }), pm: null }, jiraServer({ name: 'no-links', trackers: undefined }), pgServer({ name: 'support-pg' })];
    render(<SourcesPage navigate={vi.fn()} search="" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Project management' }));
    expect(await screen.findByTestId('pm-source-unreadable')).toHaveTextContent('null-pm');
    expect(screen.getByTestId('pm-source')).toHaveTextContent('no-links');
    expect(screen.getByTestId('pm-source')).toHaveTextContent('its links can’t be read');
    expect(screen.queryByRole('button', { name: /null-pm/ })).toBeNull();
  });

  it('a deep link to a PM record this studio can’t read says so (not "no source named")', async () => {
    servers = [{ ...jiraServer({ name: 'odd-pm' }), pm: { system: 'notion' } }];
    render(<SourcesPage navigate={vi.fn()} search="?source=odd-pm" />);
    await screen.findByTestId('pm-source-unreadable');
    expect(await screen.findByText('odd-pm is a project-management tool this studio can’t read: update studio.')).toBeInTheDocument();
    expect(screen.queryByTestId('pm-sheet')).toBeNull();
  });
});

describe('review r2 folds: crew answers studio can’t read whole', () => {
  it('a partial preview (no tools) is said, never held or saved, and nothing crashes', async () => {
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method ?? 'GET', body: undefined });
      if (path === '/mcp/servers/preview') return Promise.resolve({ previewHash: 'ph-x', serverInfo: null });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<PmSourceSheet target={{ mode: 'new', system: 'github' }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = 'fixture-pat-not-a-secret';
    fireEvent.input(secret);
    fireEvent.click(screen.getByTestId('pm-test-run'));
    expect(await screen.findByTestId('pm-sheet-error')).toHaveTextContent('crew answered the test in a form this studio can’t read');
    expect(screen.getByTestId('pm-save')).toBeDisabled();
    expect(screen.queryByTestId('pm-test-lines')).toBeNull();
  });

  it('a hostile tool name finds no inherited note, and an unknown class claims nothing', () => {
    expect(toolReview({ name: '__proto__', class: 'read', binding: null }).note).toBe('crew can’t limit it to the trackers you link, so no helper gets it.');
    expect(toolReview({ name: 'constructor', class: 'read', binding: { policy: 'p' } }).note).toBe('Bound to the trackers you link: crew names the site and project, and drops anything else from an answer.');
    expect(toolReview({ name: 'x', class: 'admin', binding: { policy: 'p', inForce: true } }, true).verdict).toBe('unknown');
  });
});

describe('the real Atlassian v2 server (pm-real-jira)', () => {
  const V2_TOOLS: Array<[string, string, boolean]> = [
    ['getAccessibleAtlassianResources', 'read', true], ['atlassianUserInfo', 'read', true], ['getConfluenceContent', 'read', false], ['createConfluenceContent', 'write', false],
    ['searchConfluence', 'read', false], ['getJiraIssue', 'read', true], ['listJiraIssueComments', 'read', true], ['searchJiraIssuesUsingJql', 'read', true],
    ['createJiraIssue', 'write', false], ['editJiraIssue', 'write', false], ['transitionJiraIssue', 'write', false], ['addOrEditJiraIssueComment', 'write', false],
    ['getLoomObjectsContent', 'read', false], ['getGraphContext', 'read', false], ['getGraphObject', 'read', false], ['addGraphContext', 'write', false],
    ['getCollaborators', 'read', false], ['getPeopleInfo', 'read', false], ['getWorkActivity', 'read', false], ['getWorkPortfolio', 'read', false],
    ['discover', 'read', false], ['executeRead', 'read', false], ['executeWrite', 'write', false], ['executeDestructive', 'destructive', false], ['search', 'read', false],
  ];
  it('groups its 25 tools by why, each group with one line, instead of one long "Not for agents" list', () => {
    const reviews = toolReviewsOf(V2_TOOLS.map(([name, cls, bound]) => ({ name, class: cls, binding: bound ? { policy: `jira/${name}@1`, inForce: true } : null })), true)!;
    const groups = toolGroupsOf('jira', reviews);
    expect(groups.map((g) => [g.key, g.tools.map((t) => t.name)])).toEqual([
      ['agents', ['getAccessibleAtlassianResources', 'atlassianUserInfo', 'getJiraIssue', 'listJiraIssueComments', 'searchJiraIssuesUsingJql']],
      ['writes', ['createJiraIssue', 'editJiraIssue', 'transitionJiraIssue', 'addOrEditJiraIssueComment']],
      ['unscoped', ['discover', 'executeRead', 'executeWrite', 'executeDestructive', 'search']],
      ['confluence', ['getConfluenceContent', 'createConfluenceContent', 'searchConfluence']],
      ['graph', ['getLoomObjectsContent', 'getGraphContext', 'getGraphObject', 'addGraphContext', 'getCollaborators', 'getPeopleInfo', 'getWorkActivity', 'getWorkPortfolio']],
    ]);
    expect(groups.find((g) => g.key === 'writes')!.reason).toBe('You confirm each one where it is asked: a plan’s issues in its job’s “Publish the plan” block, a comment or a move at the deliver gate. A helper never sends one itself.');
    expect(groups.find((g) => g.key === 'confluence')!.reason).toBe('Not part of trackers (Confluence).');
    expect(groups.find((g) => g.key === 'agents')!.tools.filter((t) => t.kind === 'account').map((t) => t.name)).toEqual(['getAccessibleAtlassianResources', 'atlassianUserInfo']);
  });
  it('a saved source whose test fails shows crew’s own message and code, and says the source is saved', async () => {
    const said = 'jira (getAccessibleAtlassianResources) answered an error (HTTP 403): it says the token needs the scopes read:me, read:account; its other words are not shown';
    apiFetch.mockImplementation((path: string) => {
      if (path === '/sources/jira/trackers') return Promise.reject(new ApiError(503, said, { error: said, code: 'source_unavailable', cause: 'vendor_error' }));
      if (path === '/projects?status=active') return Promise.resolve({ projects: [] });
      if (path === '/sources/jira/agent-queries') return Promise.resolve({ name: 'jira', known: true, queries: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<PmSourceSheet target={{ mode: 'saved', server: jiraServer() as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByTestId('pm-test-reach'));
    const box = await screen.findByTestId('pm-test-reach-error');
    expect(screen.getByTestId('pm-test-fail')).toHaveTextContent('Test failed');
    expect(screen.queryByText('Not connected')).toBeNull();
    expect(within(box).getByTestId('pm-test-saved')).toHaveTextContent('The source is saved. This test, which reads what the token reaches, failed');
    expect(within(box).getByTestId('pm-test-crew-said')).toHaveTextContent(`crew said: “${said}”`);
    expect(within(box).getByTestId('pm-test-crew-code')).toHaveTextContent('source_unavailable: vendor_error');
    expect(box).not.toHaveTextContent('couldn’t be reached just now');
  });
  it('crew’s words are taken only from a refusal body; a code that is not a code word is not shown', () => {
    expect(reachFailureOf(new Error('x'))).toBeNull();
    expect(reachFailureOf(new ApiError(503, 'w', undefined))).toBeNull();
    expect(reachFailureOf(new ApiError(503, 'w', { error: 'said', code: 'Bad Code <b>', cause: 'unknown_shape' }))).toEqual({ said: 'said', code: null, cause: 'unknown_shape' });
    // A cause without a code is still shown; the same word once.
    expect(codeWords({ code: null, cause: 'unknown_shape' })).toBe('unknown_shape');
    expect(codeWords({ code: 'source_unavailable', cause: 'source_unavailable' })).toBe('source_unavailable');
    // A long sentence says it was cut.
    expect(reachFailureOf(new ApiError(503, 'w', { error: 'x'.repeat(1_300) }))!.said).toMatch(/… \(cut at 1200 characters\)$/);
  });
  it('says no more about the saved source than crew’s answer supports', () => {
    expect(savedWords({ code: 'source_not_found', cause: null })).toBe('crew no longer has this source: it was removed since this page was read.');
    expect(savedWords({ code: 'source_unavailable', cause: 'secret_missing' })).toContain('can’t read its token');
    expect(savedWords(null)).not.toContain('token.');
  });
  it('crew’s review state outranks a name: a changed or unreadable review is "Check again", not "not part of trackers"', () => {
    const reviews = toolReviewsOf([
      { name: 'getGraphContext', class: 'read', binding: { policy: 'p', inForce: false } },
      { name: 'getConfluenceContent', class: 'admin', binding: null },
    ], true)!;
    expect(toolGroupsOf('jira', reviews).map((g) => [g.key, g.tools.map((t) => t.name)])).toEqual([['again', ['getGraphContext', 'getConfluenceContent']]]);
  });
  it('a GitHub code write is never offered a grant; a kept grant on a write outside the tracker stays visible', async () => {
    const gh = toolReviewsOf([{ name: 'push_files', class: 'write', binding: null }, { name: 'add_issue_comment', class: 'write', binding: null }], false)!;
    expect(toolGroupsOf('github', gh).map((g) => [g.key, g.tools.map((t) => t.name)])).toEqual([['writes', ['add_issue_comment']], ['code', ['push_files']]]);
    const server = jiraServer({ tools: [
      { name: 'createConfluenceContent', class: 'write', derivedClass: 'write', enabled: true, status: 'registered', schemaHash: 'h', observedSchemaHash: 'h', binding: null, subject: 'c', description: null, annotations: null, inputSchema: null, classOverride: null },
      { name: 'getJiraIssue', class: 'read', derivedClass: 'read', enabled: true, status: 'registered', schemaHash: 'h', observedSchemaHash: 'h', binding: { policy: 'jira/getJiraIssue@1', schemaHash: 'h', inForce: true }, subject: 'g', description: null, annotations: null, inputSchema: null, classOverride: null },
    ] });
    render(<PmSourceSheet target={{ mode: 'saved', server: server as never }} existing={['jira']} onSaved={vi.fn()} onClose={vi.fn()} />);
    const chip = screen.getAllByTestId('pm-tool-chip').find((c) => c.dataset.tool === 'createConfluenceContent')!;
    expect(within(chip).getByTestId('pm-tool-chip-granted')).toHaveTextContent('granted');
    expect(screen.queryAllByTestId('pm-tool-grant')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: /Not part of trackers \(Confluence\)/ })).toBeInTheDocument();
  });
});

describe('the GitHub CLI login option', () => {
  const cliState = (over: Record<string, unknown> = {}) => ({ available: true, accounts: ['octo-a', 'octo-b'], active: 'octo-b', ...over });
  const open = (ghCli?: unknown, onReread = vi.fn()) => render(<PmSourceSheet target={{ mode: 'new', system: 'github' }} existing={[]} ghCli={ghCli as never} onReread={onReread} onSaved={vi.fn()} onClose={vi.fn()} />);
  const previews = () => calls.filter((c) => c.path === '/mcp/servers/preview');

  it('signed in: the option is preselected with the account picker on the active account, and no token field', () => {
    const onReread = vi.fn();
    open(cliState(), onReread);
    expect(screen.getByTestId('pm-auth-gh')).toBeChecked();
    expect(screen.getByTestId('pm-gh-account')).toHaveValue('octo-b');
    expect(within(screen.getByTestId('pm-gh-account')).getAllByRole('option').map((o) => o.textContent)).toEqual(['octo-a', 'octo-b']);
    expect(screen.queryByTestId('pm-secret')).toBeNull();
    expect(screen.getByTestId('pm-test-run')).toBeEnabled();
    // The sheet reads crew again as it opens, so a login done after the page loaded is seen.
    expect(onReread).toHaveBeenCalledTimes(1);
  });

  it('no active account: the first is chosen', () => {
    open(cliState({ active: null }));
    expect(screen.getByTestId('pm-gh-account')).toHaveValue('octo-a');
  });

  it.each([
    ['missing', { available: false, accounts: [], active: null }, 'isn’t installed'],
    ['signedOut', { available: true, accounts: [], active: null }, 'signed out'],
  ])('CLI %s: says so in plain words and offers the token field', (state, ghCli, words) => {
    open(ghCli);
    expect(screen.getByTestId('pm-gh-state')).toHaveAttribute('data-state', state);
    expect(screen.getByTestId('pm-gh-state')).toHaveTextContent(words);
    expect(screen.getByTestId('pm-secret')).toBeInTheDocument();
    expect(screen.queryByTestId('pm-auth-gh')).toBeNull();
  });

  it('an older crew (no ghCli): the token flow as ever', () => {
    open(undefined);
    expect(screen.getByTestId('pm-secret')).toBeInTheDocument();
    expect(screen.queryByTestId('pm-gh-state')).toBeNull();
    expect(screen.queryByTestId('pm-auth-mode')).toBeNull();
  });

  it('Test then Save with the option: the preview names the login with the same header and prefix, and no secret rides anywhere', async () => {
    open(cliState());
    fireEvent.change(screen.getByTestId('pm-gh-account'), { target: { value: 'octo-a' } });
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    const body = previews()[0]!.body as Record<string, unknown>;
    expect(body['auth']).toEqual({ ref: 'gh-cli:octo-a', header: 'Authorization', prefix: 'Bearer ' });
    expect(Object.hasOwn(body, 'secret')).toBe(false);
    fireEvent.click(screen.getByTestId('pm-save'));
    await waitFor(() => expect(calls.some((c) => c.path === '/mcp/servers' && c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: 'ph-1' });
  });

  it('changing the account drops a held preview, and a late older preview does not bring Save back', async () => {
    let release: (v: unknown) => void = () => undefined;
    const base = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/mcp/servers/preview' && previews().length === 0) { calls.push({ path, method: 'POST', body: JSON.parse(init!.body as string) }); return new Promise((r) => { release = r; }); }
      return base(path, init);
    });
    open(cliState());
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await waitFor(() => expect(previews()).toHaveLength(1));
    fireEvent.change(screen.getByTestId('pm-gh-account'), { target: { value: 'octo-a' } });
    release({ previewHash: 'old', tools: jiraTools });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId('pm-save')).toBeDisabled();
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(screen.getByTestId('pm-save')).toBeEnabled();
    expect((previews()[1]!.body as { auth: { ref: string } }).auth.ref).toBe('gh-cli:octo-a');
  });

  it('switching to a typed token requires one; switching back never carries it', async () => {
    open(cliState());
    fireEvent.click(screen.getByTestId('pm-auth-token'));
    expect(screen.getByTestId('pm-test-run')).toBeDisabled();
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = TOKEN;
    fireEvent.input(secret);
    fireEvent.click(screen.getByTestId('pm-auth-gh'));
    expect(screen.queryByTestId('pm-secret')).toBeNull();
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    expect(JSON.stringify(previews()[0]!.body)).not.toContain(TOKEN);
    expect((previews()[0]!.body as { auth: { ref: string } }).auth.ref).toBe('gh-cli:octo-b');
    fireEvent.click(screen.getByTestId('pm-auth-token'));
    expect((screen.getByTestId('pm-secret') as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('pm-test-run')).toBeDisabled();
  });

  it.each([
    ['ready -> signed out', { available: true, accounts: ['octo-a', 'octo-b'], active: 'octo-b' }, { available: true, accounts: [], active: null }],
    ['missing -> ready', { available: false, accounts: [], active: null }, { available: true, accounts: ['octo-a'], active: 'octo-a' }],
  ])('a CLI-state reread (%s) after a token is typed never tests without it', async (_label, before, after) => {
    const { rerender } = open(before);
    if (screen.queryByTestId('pm-auth-token') !== null) fireEvent.click(screen.getByTestId('pm-auth-token'));
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = TOKEN;
    fireEvent.input(secret);
    expect(screen.getByTestId('pm-test-run')).toBeEnabled();
    rerender(<PmSourceSheet target={{ mode: 'new', system: 'github' }} existing={[]} ghCli={after as never} onSaved={vi.fn()} onClose={vi.fn()} />);
    const field = screen.queryByTestId('pm-secret') as HTMLInputElement | null;
    if (field !== null && field.value === '') {
      // The field came back empty: Test waits for the token again.
      expect(screen.getByTestId('pm-test-run')).toBeDisabled();
    } else {
      // Otherwise Test may run, but never with a keychain ref and no secret.
      fireEvent.click(screen.getByTestId('pm-test-run'));
      await screen.findByTestId('pm-test-lines');
      const body = previews()[0]!.body as { auth?: { ref?: string }; secret?: string };
      expect(body.auth?.ref?.startsWith('keychain:') === true && body.secret === undefined).toBe(false);
    }
  });

  it('an account that vanishes from crew’s latest word falls back to the default and drops the held preview', async () => {
    const { rerender } = open(cliState());
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    rerender(<PmSourceSheet target={{ mode: 'new', system: 'github' }} existing={[]} ghCli={cliState({ accounts: ['octo-a'], active: 'octo-a' })} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-gh-account')).toHaveValue('octo-a');
    expect(screen.getByTestId('pm-save')).toBeDisabled();
  });

  it.each([
    [409, 'gh_account_mismatch', 'isn’t the one the GitHub CLI is signed in as'],
    [409, 'gh_not_installed', 'isn’t installed'],
    [409, 'gh_signed_out', 'is signed out'],
    [409, 'gh_token_unavailable', 'couldn’t supply a login'],
    [400, 'gh_cli_not_allowed', 'can’t use the GitHub CLI login'],
  ])('a %i %s refusal at the preview is shown in translateWireError’s words', async (status, code, words) => {
    const base = apiFetch.getMockImplementation()!;
    const wire = `crew says ${code}`;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => (path === '/mcp/servers/preview' ? Promise.reject(new ApiError(status, wire, { error: wire, code })) : base(path, init)));
    const onReread = vi.fn();
    open(cliState(), onReread);
    onReread.mockClear();
    fireEvent.click(screen.getByTestId('pm-test-run'));
    const err = await screen.findByTestId('pm-sheet-error');
    expect(err).toHaveTextContent(words);
    expect(err).toHaveTextContent('Nothing was saved.');
    // The refusals about crew's CLI state send the page to read it again; "not allowed" does not.
    expect(onReread).toHaveBeenCalledTimes(code === 'gh_cli_not_allowed' ? 0 : 1);
  });

  it('a refusal at Save drops the held preview and says so', async () => {
    open(cliState());
    fireEvent.click(screen.getByTestId('pm-test-run'));
    await screen.findByTestId('pm-test-lines');
    const base = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => (path === '/mcp/servers' && init?.method === 'POST'
      ? Promise.reject(new ApiError(409, 'signed out', { error: 'signed out', code: 'gh_signed_out' })) : base(path, init)));
    fireEvent.click(screen.getByTestId('pm-save'));
    expect(await screen.findByTestId('pm-sheet-error')).toHaveTextContent('is signed out');
    expect(screen.getByTestId('pm-save')).toBeDisabled();
  });

  it('the Test caption names the login in CLI mode and the token in token mode', () => {
    open(cliState());
    expect(screen.getByText('Test connects to the server with the GitHub CLI login and lists its tools. It reads no issues.')).toBeInTheDocument();
    expect(screen.queryByText(/with your token/)).toBeNull();
    fireEvent.click(screen.getByTestId('pm-auth-token'));
    const secret = screen.getByTestId('pm-secret') as HTMLInputElement;
    secret.value = TOKEN;
    fireEvent.input(secret);
    expect(screen.getByText('Test connects to the server with your token and lists its tools. It reads no issues.')).toBeInTheDocument();
    expect(screen.queryByText(/GitHub CLI login and lists/)).toBeNull();
  });

  it('a saved CLI-login source offers no Replace token and says the login is read from the CLI', () => {
    const server = jiraServer({ name: 'github', pm: { system: 'github' }, url: 'https://api.githubcopilot.com/mcp/', auth: { ref: 'gh-cli:octo-a', header: 'Authorization', prefix: 'Bearer ' } });
    render(<PmSourceSheet target={{ mode: 'saved', server: server as never }} existing={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId('pm-auth-saved')).toHaveTextContent('octo-a');
    expect(screen.queryByTestId('pm-secret')).toBeNull();
    expect(screen.queryByText('Replace token')).toBeNull();
  });

  it('savedWords names the GitHub CLI, not a token, for such a source', () => {
    expect(savedWords({ code: null, cause: 'secret_missing' }, 'gh')).toContain('GitHub CLI');
  });
});

describe('NEGATIVE CONTROL (studio#1184): the Agents warning and switches come from the same record', () => {
  // As studio#1182 on the data-source sheet: the page's re-read lands its list and clears "may be out of date" in one
  // commit, while the sheet's own record catches up only through effects.
  const sheet = (list: unknown[], unverified: ReadonlySet<string>) => (
    <PmSourceSheet target={{ mode: 'saved', server: jiraServer() as never }} existing={['jira']} servers={list as never}
      agentsUnverified={unverified} onReread={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />
  );

  it('a re-read that no longer lists the source shows no switches, never the sheet\'s old ones as verified', async () => {
    const { rerender } = render(sheet([jiraServer()], new Set(['jira'])));
    await screen.findByTestId('pm-agent-controls-unverified');
    // crew answered without the source (removed or renamed there): the commit before the page closes the sheet.
    rerender(sheet([], new Set()));
    expect(screen.queryByTestId('pm-agent-controls')).toBeNull();
  });

  it('the commit that clears the warning shows crew\'s switches from the re-read', async () => {
    const { rerender } = render(sheet([jiraServer()], new Set(['jira'])));
    await screen.findByTestId('pm-agent-controls-unverified');
    rerender(sheet([jiraServer({ agents: { see: true, query: true, projects: ['proj_billing'], everyProject: false } })], new Set()));
    expect(screen.queryByTestId('pm-agent-controls-unverified')).toBeNull();
    expect(screen.getByTestId('pm-agent-controls').getAttribute('data-verified')).toBe('true');
    expect(screen.getByTestId('pm-agent-controls').getAttribute('data-query')).toBe('on');
  });
});
