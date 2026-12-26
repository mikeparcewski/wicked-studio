/**
 * The Plugins page's door into the built-in Document editor (operator 2026-10-12, lane
 * editors-document): the documents it opens, each opening the real document (not the sample). Nothing on the page is
 * "coming soon" (operator 2026-11-06): the App runtime's card opens the Apps page, and an editor you installed can be
 * removed (crew's human-only `DELETE /editors/:id`), never a built-in one.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginsPage } from '../src/components/editors/PluginsPage.js';
import { documentsFor, openDocumentHref, OPEN_DOCUMENT_ROWS } from '../src/components/editors/OpenDocumentList.js';
import { madeRows, readEverythingQuery } from '../src/board/everythingModel.js';
import { useDocsCache } from '../src/store/docsCache.js';

/** A plugin's card on the Plugins page, once the list is read. */
async function tileOf(id: string): Promise<HTMLElement> {
  return waitFor(() => {
    const t = screen.getAllByTestId('plugin-tile').find((x) => x.dataset['plugin'] === id);
    if (t === undefined) throw new Error(`no card for ${id}`);
    return t;
  });
}

const SHA = 'a'.repeat(64);
const BUILT_IN = {
  id: 'wicked-page', title: 'Document', version: '1.0.0', protocol: [1], kinds: ['page'], sizes: ['inline', 'pane', 'full'],
  permissions: [{ id: 'artifact.read', why: 'r' }], sha256: SHA, bytes: 10,
  first_party: true, enabled: true, source: 'studio-bundle', entry_url: '/api/v1/editors/wicked-page/1.0.0/entry',
};
const INSTALLED = { ...BUILT_IN, id: 'acme-terms', title: 'Terms checker', first_party: false, source: 'pack', kinds: ['page', 'document'] };
const iso = (daysAgo: number): string => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const INDEX = {
  docs: [
    { project_id: 'notes', name: 'launch-page', kind: 'doc', style: 'web', head: 2, versions: 2, updated_at: iso(1) },
    { project_id: 'notes', name: 'loose-notes', kind: 'doc', head: 1, versions: 1, updated_at: iso(2) },
    { project_id: 'notes', name: 'q4-brief', kind: 'doc', style: 'doc', head: 1, versions: 1, updated_at: iso(0) },
    { project_id: 'deck-co', name: 'board-deck', kind: 'doc', style: 'ppt', head: 1, versions: 1, updated_at: iso(0) },
    { project_id: 'notes', name: 'old-demo', kind: 'demo', head: 1, versions: 1, updated_at: iso(0) },
  ],
  unreachable: [],
};

const json = (body: unknown, status = 200): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

function stub(index: () => Promise<Response>, editors: unknown[] = [BUILT_IN, INSTALLED], onDelete?: (u: string) => Promise<Response>): ReturnType<typeof vi.fn> {
  const f = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    if (init?.method === 'DELETE') return onDelete !== undefined ? onDelete(u) : json({ removed: true, id: u.slice(u.lastIndexOf('/') + 1) });
    if (u.includes('/interactive/docs')) return index();
    if (u.includes('/editors')) return json({ editors, installs: 'conformance_required' });
    return json({});
  });
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => {
  useDocsCache.setState({ byProject: {}, unavailable: {}, census: 'opened', index: 'untried', fanoutDone: false, fanoutProgress: null });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('documentsFor / openDocumentHref', () => {
  it('an editor of pages opens the page-style and unstyled documents, never a written doc, a deck or a demo', () => {
    const strip = (pid: string) => INDEX.docs.filter((d) => d.project_id === pid).map((d) => { const r: Record<string, unknown> = { ...d }; delete r['project_id']; return r; });
    const byProject = { notes: strip('notes'), 'deck-co': strip('deck-co') } as unknown as Parameters<typeof madeRows>[0];
    const rows = madeRows(byProject, [], {}, 'all');
    expect(documentsFor(rows, ['page']).map((r) => r.doc?.name)).toEqual(['launch-page', 'loose-notes']);
    expect(documentsFor(rows, ['document', 'deck']).map((r) => r.doc?.name).sort()).toEqual(['board-deck', 'q4-brief']);
    // The row keeps the recorded style: it is what picks the editor when the document opens.
    expect(rows.find((r) => r.doc?.name === 'launch-page')?.doc?.style).toBe('web');
    expect(rows.find((r) => r.doc?.name === 'loose-notes')?.doc).not.toHaveProperty('style');
  });

  it('routes a saved document to its recorded custom editor instead of its export-style editor', async () => {
    const custom = { project_id: 'notes', name: 'checklist', kind: 'doc', style: 'doc', artifact_kind: 'workshop-checklist', head: 1, versions: 1 };
    stub(() => json({ docs: [custom], unreachable: [] }));
    await useDocsCache.getState().loadIndex();
    const rows = madeRows(useDocsCache.getState().byProject, [], {}, 'all');
    expect(documentsFor(rows, ['workshop-checklist']).map((r) => r.doc?.name)).toEqual(['checklist']);
    expect(documentsFor(rows, ['document'])).toEqual([]);
    // No installed editor claims the kind: its style's editor opens it, so that editor lists it.
    expect(documentsFor(rows, ['document'], () => false).map((r) => r.doc?.name)).toEqual(['checklist']);
  });

  it('a document opens full size on its project’s Made list, whatever its kind lens', () => {
    const href = openDocumentHref({ projectId: 'notes', doc: { name: 'launch-page' } });
    const q = readEverythingQuery(href.split('?')[1] ?? '');
    expect(href.startsWith('/everything?')).toBe(true);
    expect(q).toMatchObject({ tab: 'made', kind: 'all', project: 'notes', open: 'launch-page' });
  });
});

describe('the Plugins page: the built-in Document editor opens real documents', () => {
  it('lists the documents it opens, newest first; a click opens that document, not the sample page', async () => {
    const f = stub(() => json(INDEX));
    const navigate = vi.fn();
    render(<PluginsPage navigate={navigate} />);
    // A card opens its details: the documents it opens are there (program DES-LEARN §2).
    fireEvent.click(await tileOf('wicked-page'));
    await waitFor(() => expect(screen.getAllByTestId('plugin-document')).toHaveLength(2));
    expect(within(screen.getByTestId('plugin-details')).getByTestId('plugin-details-title').textContent).toBe('Document');
    const builtIn = screen.getAllByTestId('editor-plugin-row').find((r) => r.dataset.editor === 'wicked-page')!;
    const docs = within(builtIn).getAllByTestId('plugin-document');
    expect(docs.map((d) => d.dataset.doc)).toEqual(['launch-page', 'loose-notes']);
    fireEvent.click(docs[0]!);
    expect(navigate).toHaveBeenLastCalledWith(openDocumentHref({ projectId: 'notes', doc: { name: 'launch-page' } }));
    expect(String(navigate.mock.calls.at(-1)?.[0])).not.toContain('/editors/dev');
    // Honest about what it does not open yet.
    expect(within(builtIn).getByTestId('editor-plugin-elsewhere').textContent).toBe('Written documents open in studio’s own editor for now; decks open in Slides.');
    // The sample page is still there, as the quieter way in.
    expect(within(builtIn).getByTestId('editor-plugin-open').className).toContain('wk-btn--quiet');
    // An installed editor keeps only its test-page link: no document door is offered for it.
    fireEvent.click((await tileOf('acme-terms')));
    const installed = screen.getAllByTestId('editor-plugin-row').find((r) => r.dataset.editor === 'acme-terms')!;
    expect(within(installed).queryByTestId('plugin-documents')).toBeNull();
    // Reads only.
    expect(f.mock.calls.every(([, init]) => (init as RequestInit | undefined)?.method === undefined || (init as RequestInit).method === 'GET')).toBe(true);
  });

  it('more than fit: the newest few and "See all" on the Made list', async () => {
    const many = Array.from({ length: OPEN_DOCUMENT_ROWS + 2 }, (_, i) => ({ project_id: 'notes', name: `page-${i}`, kind: 'doc', style: 'web', head: 1, versions: 1, updated_at: iso(i) }));
    stub(() => json({ docs: many, unreachable: [] }));
    const navigate = vi.fn();
    render(<PluginsPage navigate={navigate} />);
    fireEvent.click(await tileOf('wicked-page'));
    await waitFor(() => expect(screen.getAllByTestId('plugin-document')).toHaveLength(OPEN_DOCUMENT_ROWS));
    const all = screen.getByTestId('plugin-documents-all');
    expect(all.textContent).toBe(`See all ${OPEN_DOCUMENT_ROWS + 2} in Everything made`);
    fireEvent.click(all);
    expect(navigate).toHaveBeenLastCalledWith('/everything?tab=made');
  });

  it('no documents: says so and offers New document; a service with no index points to Everything made', async () => {
    stub(() => json({ docs: [], unreachable: [] }));
    const navigate = vi.fn();
    render(<PluginsPage navigate={navigate} />);
    fireEvent.click(await tileOf('wicked-page'));
    await waitFor(() => expect(screen.getByTestId('plugin-documents-empty')).toBeTruthy());
    expect(screen.getByTestId('plugin-documents-empty').textContent).toContain('No documents for it yet.');
    fireEvent.click(screen.getByTestId('plugin-documents-new'));
    // studio#768: the page editor's New document lands on Pages (where a web page is filed).
    expect(navigate).toHaveBeenLastCalledWith('/everything?tab=made&kind=pages&new=document');
    cleanup();
    useDocsCache.setState({ byProject: {}, census: 'opened', index: 'untried' });
    stub(() => json({ message: 'Route GET:/api/v1/interactive/docs not found', error: 'Not Found', statusCode: 404 }, 404));
    render(<PluginsPage navigate={navigate} />);
    fireEvent.click(await tileOf('wicked-page'));
    await waitFor(() => expect(screen.getByTestId('plugin-documents-empty').textContent).toContain('doesn’t list every document'));
    fireEvent.click(screen.getByTestId('plugin-documents-all'));
    expect(navigate).toHaveBeenLastCalledWith('/everything?tab=made');
  });
});

const APPS = { ...BUILT_IN, id: 'wicked-apps', title: 'App', kinds: ['app'], entry_url: '/api/v1/editors/wicked-apps/1.0.0/entry' };

describe('the Plugins page: nothing is coming soon', () => {
  it('lists no "coming soon" card, and the App card opens the Apps page', async () => {
    stub(() => json(INDEX), [BUILT_IN, APPS, INSTALLED]);
    const navigate = vi.fn();
    render(<PluginsPage navigate={navigate} />);
    fireEvent.click(await tileOf('wicked-apps'));
    expect(screen.queryByTestId('plugin-coming-soon')).toBeNull();
    expect(screen.getByTestId('plugins-page').textContent).not.toMatch(/coming soon/i);
    const open = screen.getByTestId('plugin-open-apps');
    expect(open.getAttribute('href')).toBe('/apps');
    fireEvent.click(open);
    expect(navigate).toHaveBeenLastCalledWith('/apps');
    // The App runtime is built in: it can be switched off, never removed.
    expect(screen.queryByTestId('plugin-details-remove')).toBeNull();
  });
});

describe('the Plugins page: Remove an editor you installed', () => {
  it('asks, then removes it through crew and takes its card away', async () => {
    const f = stub(() => json(INDEX));
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    expect(screen.getByTestId('plugin-remove-confirm-line').textContent).toContain('Remove Terms checker?');
    // Nothing is removed until the second press.
    expect(f.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    await waitFor(() => expect(screen.queryByTestId('plugin-details')).toBeNull());
    const del = f.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE');
    expect(String(del?.[0])).toMatch(/\/editors\/acme-terms$/);
    expect(screen.getAllByTestId('plugin-tile').map((t) => t.dataset['plugin'])).not.toContain('acme-terms');
  });

  it('Keep it cancels, and a built-in editor offers no Remove', async () => {
    const f = stub(() => json(INDEX));
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-cancel'));
    expect(screen.getByTestId('plugin-remove')).toBeTruthy();
    fireEvent.click(await tileOf('wicked-page'));
    expect(screen.queryByTestId('plugin-details-remove')).toBeNull();
    expect(f.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toBe(false);
  });

  it("a refusal keeps the card and says crew's reason", async () => {
    stub(() => json(INDEX), [BUILT_IN, INSTALLED], () => json({ error: "acme-terms was not removed: its grant could not be withdrawn; try again" }, 503));
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    const err = await screen.findByTestId('plugin-remove-error');
    expect(err.textContent).toContain('its grant could not be withdrawn');
    expect(screen.getAllByTestId('plugin-tile').map((t) => t.dataset['plugin'])).toContain('acme-terms');
    // The keyboard is back on the press, and the press can be repeated: a second DELETE that succeeds removes it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('plugin-remove-confirm')));
    expect(screen.getByTestId('plugin-remove-confirm')).not.toBeDisabled();
  });

  it('a second press after a refusal sends a second DELETE, which removes it', async () => {
    let calls = 0;
    const f = stub(() => json(INDEX), [BUILT_IN, INSTALLED], () => (++calls === 1 ? json({ error: 'try again' }, 503) : json({ removed: true, id: 'acme-terms' })));
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    await screen.findByTestId('plugin-remove-error');
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    await waitFor(() => expect(screen.queryByTestId('plugin-details')).toBeNull());
    expect(f.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toHaveLength(2);
    expect(screen.getAllByTestId('plugin-tile').map((t) => t.dataset['plugin'])).not.toContain('acme-terms');
  });

  it("Keep it puts the keyboard back on Remove", async () => {
    stub(() => json(INDEX));
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('plugin-remove-confirm')));
    fireEvent.click(screen.getByTestId('plugin-remove-cancel'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('plugin-remove')));
  });

  it('removing the last editor under You installed puts the keyboard on the filter', async () => {
    stub(() => json(INDEX));
    render(<PluginsPage navigate={vi.fn()} />);
    await tileOf('acme-terms');
    fireEvent.click(screen.getByTestId('plugins-filter').querySelector<HTMLElement>('[data-filter="mine"]')!);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    await screen.findByTestId('editor-plugins-empty');
    await waitFor(() => expect(document.activeElement?.getAttribute('data-filter')).toBe('mine'));
  });
});

describe('the Plugins page: a removal belongs to the editor it was pressed on', () => {
  const OTHER = { ...INSTALLED, id: 'acme-notes', title: 'Notes checker' };
  function deferredDelete(): { stubDelete: () => Promise<Response>; settle: (r: Promise<Response>) => void } {
    let settle: (r: Promise<Response>) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => { settle = (r) => { void r.then(resolve); }; });
    return { stubDelete: () => pending, settle: (r) => settle(r) };
  }

  it("a refusal that lands while another card is open is not shown on it, and arms nothing there", async () => {
    const d = deferredDelete();
    const f = stub(() => json(INDEX), [BUILT_IN, INSTALLED, OTHER], d.stubDelete);
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    fireEvent.click(await tileOf('acme-notes'));
    d.settle(json({ error: 'grant could not be withdrawn' }, 503));
    await waitFor(() => expect(f.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId('plugin-details').dataset['plugin']).toBe('acme-notes');
    expect(screen.queryByTestId('plugin-remove-error')).toBeNull();
    expect(screen.queryByTestId('plugin-remove-confirm')).toBeNull();
    expect(screen.getByTestId('plugin-remove')).toBeTruthy();
  });

  it('a success that lands while another card is open keeps that card open, and still removes the first', async () => {
    const d = deferredDelete();
    stub(() => json(INDEX), [BUILT_IN, INSTALLED, OTHER], d.stubDelete);
    render(<PluginsPage navigate={vi.fn()} />);
    fireEvent.click(await tileOf('acme-terms'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    fireEvent.click(screen.getByTestId('plugin-remove-confirm'));
    fireEvent.click(await tileOf('acme-notes'));
    fireEvent.click(screen.getByTestId('plugin-remove'));
    d.settle(json({ removed: true, id: 'acme-terms' }));
    await waitFor(() => expect(screen.getAllByTestId('plugin-tile').map((t) => t.dataset['plugin'])).not.toContain('acme-terms'));
    expect(screen.getByTestId('plugin-details').dataset['plugin']).toBe('acme-notes');
    // Its own question is still asked: nothing from the other removal reset it.
    expect(screen.getByTestId('plugin-remove-confirm').textContent).toBe('Remove Notes checker');
  });
});
