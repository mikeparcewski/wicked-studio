import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ApiError } from '../src/api/errors.js';
import { McpToolsPage, savedServerBody, secretAction } from '../src/components/McpToolsPage.js';
import { preview, server } from './mcpFixtures.js';
import { unconfirmedBody } from './sourcesFixtures.js';
import type { McpAuthConfig, McpServer } from '../src/api/mcp-wire.js';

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
/** What `GET /mcp/servers` answers now; a test changes it to play another operator's save. */
let answer: McpServer[] = [];
/** When set, the next `GET /mcp/servers` waits until the test releases it. */
let holdNextRead: { release: () => void } | null = null;
/** When set, the next save (`POST /mcp/servers`) waits until the test releases it. */
let holdNextSave: { release: () => void } | null = null;
/** What the save answers when set; a test can make it refuse. */
let saveAnswer: (() => Promise<unknown>) | null = null;
/** What the preview answers; a test can make it refuse. */
let previewAnswer: () => Promise<unknown> = () => Promise.resolve(null);
function wire(servers: McpServer[]): void {
  answer = servers;
  holdNextRead = null;
  holdNextSave = null;
  saveAnswer = null;
  previewAnswer = () => Promise.resolve(null);
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ path, method, body });
    if (path === '/mcp/servers' && method === 'GET') {
      const now = { servers: answer, discovered: [] };
      if (holdNextRead !== null) {
        const gate = holdNextRead;
        holdNextRead = null;
        return new Promise((resolve) => { gate.release = () => resolve(now); });
      }
      return Promise.resolve(now);
    }
    if (path === '/mcp/policies/preview' || path === '/mcp/approvals' || path.startsWith('/mcp/usage')) return Promise.reject(new Error('not here'));
    if (path === '/mcp/servers/preview') {
      return previewAnswer().then((r) => r ?? { ...preview((body as { name: string }).name), diff: { added: [], changed: [], removed: [] } });
    }
    if (path === '/mcp/servers' && method === 'POST') {
      if (saveAnswer !== null) return saveAnswer();
      const done = answer[0];
      if (holdNextSave !== null) {
        const gate = holdNextSave;
        holdNextSave = null;
        return new Promise((resolve) => { gate.release = () => resolve(done); });
      }
      return Promise.resolve(done);
    }
    return Promise.reject(new Error(`unexpected ${method} ${path}`));
  });
}
const navigate = vi.fn();
const posted = (): boolean => calls.some((c) => c.path === '/mcp/servers' && c.method === 'POST');
const reads = (): number => calls.filter((c) => c.path === '/mcp/servers' && c.method === 'GET').length;
/** The secret is nowhere in the page's markup: no attribute, no text. */
const leaked = (): boolean => document.body.innerHTML.includes(NEW_VALUE);
/** The note as the person sees it: the banner's sentence, never what sits folded under Technical details. */
function shownNote(): string {
  const note = screen.getByTestId('mcp-note');
  return Array.from(note.querySelectorAll('p')).filter((p) => p.closest('details') === null).map((p) => p.textContent ?? '').join(' ');
}

async function openFrom(name: string, item: string): Promise<HTMLElement> {
  const row = (await screen.findAllByTestId('mcp-server-row')).find((r) => r.dataset['server'] === name)!;
  fireEvent.click(within(row).getByRole('button', { name: `More actions for ${name}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
  return screen.findByTestId('mcp-add-panel');
}
/** Type the value and preview (choosing the menu item was the consent); answers the Save button. */
async function previewed(panel: HTMLElement): Promise<HTMLElement> {
  fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
  fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
  return within(panel).findByTestId('mcp-add-save');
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
    // Typed, and still on the page: the value is in no attribute (the field is uncontrolled).
    expect(value.getAttribute('value')).toBeNull();
    expect(leaked()).toBe(false);
    // Choosing Replace secret… was the consent: the consent sentence is shown word for word, and no switch is asked.
    expect(within(panel).getByTestId('mcp-add-replace-secret').textContent).toBe(
      'jira is already registered. Saving writes this secret over the one jira uses now — its next call, and any run in flight, uses the new value. The old value cannot be recovered. Previewing only probes with it; nothing is written until you save.');
    expect(within(panel).queryByTestId('mcp-add-replace-secret-ok')).toBeNull();
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    const save = await within(panel).findByTestId('mcp-add-save');
    const asked = calls.filter((c) => c.path === '/mcp/servers/preview');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.body).toEqual({ ...savedServerBody(s, s.auth!), secret: NEW_VALUE });
    // Previewed, form still open: nothing written, nothing in the markup.
    expect(calls.some((c) => c.method !== 'GET' && c.path !== '/mcp/servers/preview' && !c.path.startsWith('/mcp/policies'))).toBe(false);
    expect(screen.getByTestId('mcp-add-panel')).toBe(panel);
    expect(leaked()).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(posted()).toBe(true));
    expect(calls.find((c) => c.path === '/mcp/servers' && c.method === 'POST')!.body).toEqual({ previewHash: expect.any(String) });
  });

  it('Add a secret… on a server with none asks for the value and where it goes, into its own keychain entry', async () => {
    const s = httpServer({ auth: null, authState: 'none' });
    wire([s]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Add a secret…');
    expect(within(panel).queryByTestId('mcp-add-target')).toBeNull();
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-into'), { target: { value: 'Authorization' } });
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-prefix'), { target: { value: 'Bearer' } });
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
    // There is no saved value to replace, but the live server changes: the consent says so.
    expect(within(panel).getByTestId('mcp-add-replace-secret').textContent).toMatch(/jira has no saved secret/);
    expect(within(panel).queryByTestId('mcp-add-replace-secret-ok')).toBeNull();
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    await within(panel).findByTestId('mcp-add-save');
    const asked = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect(asked.body).toEqual({ ...savedServerBody(s, { ref: 'keychain:wicked-mcp/jira', header: 'Authorization', prefix: 'Bearer ' }), secret: NEW_VALUE });
  });

  it('a server changed since the form opened is not saved with its old fields: Save re-reads it and the form opens fresh', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const save = await previewed(await openFrom('jira', 'Replace secret…'));
    // Meanwhile someone saved jira again at another URL.
    answer = [httpServer({ url: 'https://mcp2.example.com/mcp' })];
    const before = reads();
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByTestId('mcp-note').textContent).toMatch(/jira changed since this form opened, so nothing was saved/));
    // Said on the banner itself, not folded away under Technical details.
    expect(shownNote()).toMatch(/jira changed since this form opened, so nothing was saved/);
    expect(screen.queryByTestId('state-banner-detail')).toBeNull();
    expect(reads()).toBeGreaterThan(before);
    expect(posted()).toBe(false);
    // The form is the server as saved now: no preview, no value, and the next preview asks with the new URL.
    const fresh = screen.getByTestId('mcp-add-panel');
    expect(within(fresh).queryByTestId('mcp-add-save')).toBeNull();
    expect((within(fresh).getByTestId('mcp-add-auth-value') as HTMLInputElement).value).toBe('');
    await previewed(fresh);
    const last = calls.filter((c) => c.path === '/mcp/servers/preview').at(-1)!;
    expect((last.body as { url: string }).url).toBe('https://mcp2.example.com/mcp');
  });

  it('Add a secret… is refused when another save gave the server a secret meanwhile (its auth is part of what is checked)', async () => {
    wire([httpServer({ auth: null, authState: 'none' })]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Add a secret…');
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-into'), { target: { value: 'Authorization' } });
    const save = await previewed(panel);
    answer = [httpServer({ auth: { ref: 'env:JIRA_TOKEN', header: 'Authorization' } })];
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByTestId('mcp-add-panel')).toBeNull());
    expect(posted()).toBe(false);
    expect(screen.getByTestId('mcp-note').textContent).toMatch(/jira changed/);
  });

  it('a removal and a new registration under the same name is another server: refused', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const save = await previewed(await openFrom('jira', 'Replace secret…'));
    answer = [httpServer({ id: 'id-jira-again' })];
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByTestId('mcp-note').textContent).toMatch(/jira changed since this form opened/));
    expect(posted()).toBe(false);
  });

  it('an edit, or Cancel, while Save re-reads the server stops that save', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    let panel = await openFrom('jira', 'Replace secret…');
    let save = await previewed(panel);
    const gate = { release: () => undefined as void };
    holdNextRead = gate;
    fireEvent.click(save);
    await waitFor(() => expect(holdNextRead).toBeNull());
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: 'fixture-corrected-value-not-a-secret' } });
    gate.release();
    await waitFor(() => expect((within(panel).getByTestId('mcp-add-preview') as HTMLButtonElement).textContent).toBe('Preview'));
    expect(posted()).toBe(false);

    // Cancel instead of an edit.
    save = await previewed(panel);
    const gate2 = { release: () => undefined as void };
    holdNextRead = gate2;
    fireEvent.click(save);
    await waitFor(() => expect(holdNextRead).toBeNull());
    fireEvent.click(within(panel).getByTestId('mcp-add-cancel'));
    gate2.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(posted()).toBe(false);
    panel = screen.queryByTestId('mcp-add-panel') as HTMLElement;
    expect(panel).toBeNull();
  });

  it('a save that lands after its form moved on leaves the newer form alone, and says what it wrote', async () => {
    wire([httpServer(), stdioServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const save = await previewed(await openFrom('jira', 'Replace secret…'));
    const gate = { release: () => undefined as void };
    holdNextSave = gate;
    fireEvent.click(save);
    await waitFor(() => expect(posted()).toBe(true));
    // jira's save is in flight; the person cancels and starts on notes.
    fireEvent.click(screen.getByTestId('mcp-add-cancel'));
    const notes = await openFrom('notes', 'Replace secret…');
    expect(notes.textContent).toMatch(/Replace the secret for notes/);
    const typed = within(notes).getByTestId('mcp-add-auth-value') as HTMLInputElement;
    fireEvent.change(typed, { target: { value: 'fixture-notes-value-not-a-secret' } });
    gate.release();
    await waitFor(() => expect(shownNote()).toMatch(/Replaced the secret for jira/));
    // The notes form is still the one on the page, with what was typed in it.
    expect(screen.getByTestId('mcp-add-panel')).toBe(notes);
    expect(typed.value).toBe('fixture-notes-value-not-a-secret');
  });

  it('an edit while the save is in flight keeps the form open and usable once the save lands', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    const save = await previewed(panel);
    const gate = { release: () => undefined as void };
    holdNextSave = gate;
    fireEvent.click(save);
    await waitFor(() => expect(posted()).toBe(true));
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: 'fixture-corrected-value-not-a-secret' } });
    gate.release();
    await waitFor(() => expect(shownNote()).toMatch(/Replaced the secret for jira/));
    expect(screen.getByTestId('mcp-add-panel')).toBe(panel);
    expect((within(panel).getByTestId('mcp-add-auth-value') as HTMLInputElement).value).toBe('fixture-corrected-value-not-a-secret');
    // Not stuck busy: the new value can be previewed again.
    expect((within(panel).getByTestId('mcp-add-preview') as HTMLButtonElement).disabled).toBe(false);
  });

  it('an Add a secret… save that lands after an edit, or after the form was opened again, says what it wrote', async () => {
    for (const how of ['edit', 'reopen'] as const) {
      cleanup(); calls = [];
      wire([httpServer({ auth: null, authState: 'none' })]);
      render(<McpToolsPage navigate={navigate} search="" />);
      let panel = await openFrom('jira', 'Add a secret…');
      fireEvent.change(within(panel).getByTestId('mcp-add-auth-into'), { target: { value: 'Authorization' } });
      const save = await previewed(panel);
      const gate = { release: () => undefined as void };
      holdNextSave = gate;
      fireEvent.click(save);
      await waitFor(() => expect(posted()).toBe(true));
      if (how === 'edit') {
        fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: 'fixture-corrected-value-not-a-secret' } });
      } else {
        fireEvent.click(within(panel).getByTestId('mcp-add-cancel'));
        panel = await openFrom('jira', 'Add a secret…');
      }
      // The save lands: jira has its secret now.
      answer = [httpServer()];
      gate.release();
      await waitFor(() => expect(screen.queryByTestId('mcp-add-panel')).toBeNull());
      await waitFor(() => expect(reads()).toBeGreaterThan(1));
      // The re-read has answered (the row now offers Replace) before the note is read.
      const row = (await screen.findAllByTestId('mcp-server-row')).find((r) => r.dataset['server'] === 'jira')!;
      await waitFor(() => expect(within(row).getByTestId('mcp-server-auth').textContent).toMatch(/set/));
      const shown = shownNote();
      expect(shown).toMatch(/^Added a secret to jira\. The form you were in closed without using what it held/);
      expect(shown).not.toMatch(/Nothing was saved/);
    }
  });

  it('a saved user:token encoding (crew#2011) is kept as saved: sent back, shown, and not offered for change', async () => {
    // `encode` rides the wire (crew configView spreads the stored auth) ahead of api-types naming it (wicked-crew#2025).
    const s = stdioServer({ auth: { ref: 'keychain:wicked-mcp/notes', env: 'PERSONAL_ACCESS_TOKEN', encode: 'basic-user' } as McpAuthConfig });
    wire([s]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('notes', 'Replace secret…');
    expect(within(panel).getByTestId('mcp-rotate-into').textContent).toBe('Sent in env var PERSONAL_ACCESS_TOKEN as base64(crew:<the secret>)');
    expect(within(panel).queryByTestId('mcp-add-auth-basic')).toBeNull();
    await previewed(panel);
    const asked = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect((asked.body as { auth: unknown }).auth).toEqual({ ref: 'keychain:wicked-mcp/notes', env: 'PERSONAL_ACCESS_TOKEN', encode: 'basic-user' });
  });

  it('a re-read while an Add a secret… save is in flight never closes the form; the save’s answer decides', async () => {
    wire([httpServer({ auth: null, authState: 'none' })]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Add a secret…');
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-into'), { target: { value: 'Authorization' } });
    const save = await previewed(panel);
    const gate = { release: () => undefined as void };
    holdNextSave = gate;
    fireEvent.click(save);
    await waitFor(() => expect(posted()).toBe(true));
    // The save has committed, its answer is slow, and the person clicks Refresh: the registry shows jira with a secret.
    answer = [httpServer()];
    const before = reads();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    const row = (await screen.findAllByTestId('mcp-server-row')).find((r) => r.dataset['server'] === 'jira')!;
    await waitFor(() => expect(within(row).getByTestId('mcp-server-auth').textContent).toMatch(/set/));
    expect(screen.getByTestId('mcp-add-panel')).toBe(panel);
    expect(screen.queryByTestId('mcp-note')).toBeNull();
    gate.release();
    await waitFor(() => expect(shownNote()).toBe('Added a secret to jira.'));
    expect(screen.queryByTestId('mcp-add-panel')).toBeNull();
  });

  it('a save with no answer says the outcome is unknown, closes the form and re-reads the registry', async () => {
    wire([httpServer()]);
    saveAnswer = () => Promise.reject(new TypeError('Failed to fetch'));
    render(<McpToolsPage navigate={navigate} search="" />);
    fireEvent.click(await previewed(await openFrom('jira', 'Replace secret…')));
    await waitFor(() => expect(shownNote()).toMatch(/^The save of jira's secret got no answer, so the outcome is unknown\./));
    expect(screen.queryByTestId('mcp-add-panel')).toBeNull();
    // The page load, Save's own re-read, and then the re-read that shows what the registry holds now.
    await waitFor(() => expect(reads()).toBe(3));
    expect(shownNote()).not.toMatch(/nothing was saved/i);
    // A gateway timeout is no answer either.
    cleanup(); calls = [];
    wire([httpServer()]);
    saveAnswer = () => Promise.reject(new ApiError(504, 'Gateway Timeout'));
    render(<McpToolsPage navigate={navigate} search="" />);
    fireEvent.click(await previewed(await openFrom('jira', 'Replace secret…')));
    await waitFor(() => expect(shownNote()).toMatch(/the outcome is unknown/));
  });

  it('crew refusing the save because the server changed (409 server_changed, crew#2047) reads as the stale refusal', async () => {
    wire([httpServer()]);
    const refusal = { error: 'jira was saved again since this preview: preview it again, then save', code: 'server_changed' };
    saveAnswer = () => Promise.reject(new ApiError(409, refusal.error, refusal));
    render(<McpToolsPage navigate={navigate} search="" />);
    fireEvent.click(await previewed(await openFrom('jira', 'Replace secret…')));
    await waitFor(() => expect(shownNote()).toMatch(/jira changed since this form opened, so nothing was saved/));
    const panel = screen.getByTestId('mcp-add-panel');
    expect(within(panel).queryByTestId('mcp-add-save')).toBeNull();
    expect(within(panel).queryByTestId('mcp-add-error')).toBeNull();
  });

  it('the preview names each tool a re-save changes, adds or drops, with no access policies to show', async () => {
    wire([httpServer()]);
    previewAnswer = () => Promise.resolve({
      ...preview('jira'), policies: null,
      diff: { added: ['link_issues'], changed: ['create_issue'], removed: ['old_search'], unchanged: ['search_issues'] },
    });
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    await previewed(panel);
    const lines = within(panel).getAllByTestId('mcp-add-diff-line');
    expect(lines.map((l) => [l.dataset['kind'], l.textContent])).toEqual([
      ['changed', 'Changed, so its saved access choice starts over: create_issue'],
      ['added', 'New: link_issues'],
      ['removed', 'No longer offered: old_search'],
    ]);
  });

  it('a rotate previews and saves with no switch: the menu item was the consent', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    const save = await previewed(panel);
    expect(within(panel).queryByTestId('mcp-add-replace-secret-ok')).toBeNull();
    expect((save as HTMLButtonElement).disabled).toBe(false);
    // The consent sentence sits above Save.
    const consent = within(panel).getByTestId('mcp-add-replace-secret');
    expect(consent.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(save);
    await waitFor(() => expect(posted()).toBe(true));
  });

  it('Add existing over a saved name still asks for the switch, and withdrawing it drops the preview', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    fireEvent.click(await screen.findByTestId('mcp-add-open'));
    const panel = screen.getByTestId('mcp-add-panel');
    fireEvent.change(within(panel).getByTestId('mcp-add-name'), { target: { value: 'jira' } });
    fireEvent.change(within(panel).getByTestId('mcp-add-target'), { target: { value: 'npx jira-mcp' } });
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
    const preview = within(panel).getByTestId('mcp-add-preview') as HTMLButtonElement;
    expect(preview.disabled).toBe(true);
    fireEvent.click(within(panel).getByRole('switch', { name: 'Replace the saved secret' }));
    expect(preview.disabled).toBe(false);
    fireEvent.click(preview);
    await within(panel).findByTestId('mcp-add-save');
    fireEvent.click(within(panel).getByRole('switch', { name: 'Replace the saved secret' }));
    expect(within(panel).queryByTestId('mcp-add-save')).toBeNull();
    expect(posted()).toBe(false);
  });

  it('a server that stops offering what was opened (its secret is now an env: reference) closes the form', async () => {
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    await openFrom('jira', 'Replace secret…');
    answer = [httpServer({ auth: { ref: 'env:JIRA_TOKEN', header: 'Authorization' } })];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByTestId('mcp-add-panel')).toBeNull());
    // It knows only that jira changed: it claims nothing about a save.
    expect(shownNote()).toBe('jira changed, so its secret form closed.');
    expect(screen.queryByTestId('state-banner-detail')).toBeNull();
    // …and a removed one too, which gives Add existing back.
    cleanup(); calls = [];
    wire([httpServer()]);
    render(<McpToolsPage navigate={navigate} search="" />);
    await openFrom('jira', 'Replace secret…');
    expect(screen.queryByTestId('mcp-add-open')).toBeNull();
    answer = [];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByTestId('mcp-add-panel')).toBeNull());
    expect(screen.getByTestId('mcp-add-open')).toBeTruthy();
  });

  it('a rotate never confirms an address: crew’s refusal is shown, and the saved ranges are sent as saved', async () => {
    wire([httpServer()]);
    const refusal = unconfirmedBody([{ address: '10.40.2.17', class: 'private' }]);
    previewAnswer = () => Promise.reject(new ApiError(409, refusal.error, refusal));
    render(<McpToolsPage navigate={navigate} search="" />);
    const panel = await openFrom('jira', 'Replace secret…');
    fireEvent.change(within(panel).getByTestId('mcp-add-auth-value'), { target: { value: NEW_VALUE } });
    fireEvent.click(within(panel).getByTestId('mcp-add-preview'));
    await within(panel).findByTestId('mcp-add-error');
    expect(within(panel).queryByTestId('mcp-add-address-tick')).toBeNull();
    const asked = calls.find((c) => c.path === '/mcp/servers/preview')!;
    expect((asked.body as { address: unknown }).address).toEqual({ allow: ['10.0.0.0/24'] });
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
