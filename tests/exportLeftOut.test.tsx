/**
 * A PDF made without the document's remote content (wicked-interactive: a PDF export contacts no host unless asked).
 * The answer names what was left out (`dependencies.remote[]` with `blocked: true`); the event carries only a count
 * (`remote_blocked`). Studio says what is missing and offers the export again with remote content, for the same
 * project, document and version. An older interactive sends neither and reads as before.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '../src/api/editors.js';
import { PluginCard } from '../src/components/editorHost/PluginCard.js';
import { InteractiveDocSurfaceAdapter } from '../src/editors/adapters/interactiveDoc.js';
import type { ArtifactBinding } from '../src/editors/hostApi.js';
import { exportGapOf } from '../src/interactive/exportReport.js';
import { threadKey, useDocThreadStore } from '../src/store/docThread.js';
import { useEditors } from '../src/store/editors.js';

const REMOTE = [
  { ref: 'https://cdn.example.com/logo.png', kind: 'image', remedy: 'embed it', blocked: true },
  { ref: 'https://cdn.example.com/logo.png', kind: 'image', remedy: 'embed it', blocked: true },
  { ref: 'https://fonts.example.com/a.woff2', kind: 'runtime', remedy: 'embed it', blocked: true },
  { ref: 'https://loaded.example.com/ok.png', kind: 'image', remedy: 'embed it' },
];
const FILE = { format: 'pdf', path: '/x/deck_v3.pdf', file: 'deck_v3.pdf', download: '/d/deck/api/export/file/deck_v3.pdf', layout: 'document', page_size: 'A4 portrait', pages: 2 };
const LEFT = { ...FILE, dependencies: { self_contained: false, embedded: [], remote: REMOTE, unresolved: [] } };

describe('exportGapOf', () => {
  it('names each item once from the answer, and counts from the event', () => {
    expect(exportGapOf(LEFT)).toEqual({ count: 2, refs: ['cdn.example.com/logo.png', 'fonts.example.com/a.woff2'] });
    expect(exportGapOf({ remote_blocked: 3 })).toEqual({ count: 3, refs: [] });
  });
  it('an older interactive, an HTML export and wrong types say nothing is missing', () => {
    for (const bag of [FILE, null, { remote_blocked: 0 }, { remote_blocked: '3' }, { remote_blocked: -1 }, { dependencies: null }, { dependencies: { remote: 'x' } },
      { dependencies: { remote: [null, { ref: 'https://a.example.com', kind: 'image' }, { blocked: true }] } }]) expect(exportGapOf(bag)).toBeNull();
  });
});

const blocked = (ref: string, kind = 'image'): Record<string, unknown> => ({ ref, kind, blocked: true });
const names = (...remote: Record<string, unknown>[]): string[] => exportGapOf({ dependencies: { remote } })!.refs;
/** Each secret part of an address a document may carry; none may reach the screen. */
const SECRET = blocked('https://s3cret-user:s3cret-pass@files.example.com:8443/s3cret-folder/chart.png?X-Signature=s3cret-query#s3cret-fragment');

describe('the name shown for a blocked item', () => {
  it.each([
    ['user name, password, folders, query and fragment', SECRET, 'files.example.com:8443/…/chart.png'],
    ['no scheme', blocked('//u:s3cret@cdn.example.com/a.css?k=s3cret', 'style'), 'cdn.example.com/a.css'],
    ['no file', blocked('https://u:s3cret@api.example.com/?key=s3cret', 'runtime'), 'api.example.com'],
    ['a socket', blocked('wss://live.example.com/feed?token=s3cret', 'runtime'), 'live.example.com/feed'],
    ['path parameters', blocked('https://a.example.com/x.png;session=s3cret'), 'a.example.com/x.png'],
    ['an encoded query', blocked('https://a.example.com/x.png%3Ftoken=s3cret%23s3cret'), 'a.example.com/x.png'],
    ['embedded data', blocked('data:image/png;base64,s3cret'), 'image'],
    ['a script', blocked('javascript:s3cret()', 'link'), 'link'],
    ['a mail address', blocked('mailto:s3cret@example.com', 'link'), 'link'],
    ['a relative path', blocked('s3cret/x.png'), 'image'],
    ['a broken address', blocked('https://u:s3cret@'), 'image'],
    ['a kind that is not a word', blocked('data:s3cret', '<b>s3cret</b>'), 'item'],
    ['no kind', { ref: 'data:s3cret', blocked: true }, 'item'],
  ])('%s', (_name, item, want) => {
    expect(names(item)).toEqual([want]);
    expect(names(item).join()).not.toContain('s3cret');
  });

  it('shortens a long file name and a long host, keeping the ending and the site', () => {
    const [file, host] = names(blocked(`https://cdn.example.com/${'a'.repeat(300)}.png`), blocked(`https://${Array(5).fill('b'.repeat(40)).join('.')}.example.com/x.png`));
    expect(file).toMatch(/^cdn\.example\.com\/a+…a+\.png$/);
    expect(file!.length).toBeLessThan(80);
    expect(host).toMatch(/^…b.*\.example\.com\/x\.png$/);
    expect(host!.length).toBeLessThan(80);
  });

  it('items that read the same are one line with their number, and still counted', () => {
    expect(exportGapOf({ dependencies: { remote: [blocked('https://a.example.com/x.png?v=1'), blocked('https://a.example.com/x.png?v=2'), blocked('data:1')] } }))
      .toEqual({ count: 3, refs: ['a.example.com/x.png (2)', 'image'] });
  });
});

const PROJECT = 'p1';
const DOC = 'deck';
const KEY = threadKey(PROJECT, DOC);
const BINDING: ArtifactBinding = { artifactKey: `r1:${PROJECT}/${DOC}`, title: 'Deck', kind: 'document', source: 'interactive-doc', projectId: PROJECT, docId: DOC, composerKey: 'c' };
const EDITOR = { id: 'left-out', title: 'Document', version: '0.1.0', sha256: 'b'.repeat(64), protocol: [1, 2], kinds: ['document'], sizes: ['inline'], enabled: true, first_party: true } as EditorView;

let head = 3;
let answer: (body: Record<string, unknown>) => unknown = () => FILE;
let sent: { url: string; body: Record<string, unknown> }[] = [];
const versions = (): unknown => ({ head, versions: [{ version: head, parent: null, feedback_file: null, html_file: `v${head}.html`, created_at: '2026-12-01T00:00:00Z' }] });
const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  head = 3; sent = []; answer = () => FILE;
  window.sessionStorage.clear();
  useDocThreadStore.setState({ messages: {}, genState: {}, pending: {}, hydrated: {}, landed: {} });
  useEditors.setState({ state: 'ready', editors: [EDITOR], reason: null });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method === 'POST' && url.endsWith('/api/export')) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      sent.push({ url, body });
      return json(answer(body));
    }
    if (url.endsWith('/api/export')) return json({ exports: [] });
    if (url.includes('/versions')) return json(versions());
    return new Response('<html><head><title>Deck</title></head><body></body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the adapter', () => {
  it('says the PDF misses content, what, and never sends allow_remote unless asked', async () => {
    answer = (b) => (b['allow_remote'] === true ? FILE : LEFT);
    const a = new InteractiveDocSurfaceAdapter(BINDING);
    const out = await a.exportFile('pdf', 3);
    expect(sent[0]!.body).toEqual({ version: 3, format: 'pdf' });
    expect(out).toMatchObject({ ok: true, text: 'PDF export ready, with content missing — deck_v3.pdf · 2 pages · A4 portrait · 2 remote items recorded as left out', missing: { count: 2 } });
    const again = await a.exportFile('pdf', 3, { allowRemote: true });
    expect(sent[1]!.body).toEqual({ version: 3, format: 'pdf', allow_remote: true });
    expect(again).toEqual({ ok: true, text: 'PDF export ready — deck_v3.pdf · 2 pages · A4 portrait', href: expect.any(String), file: 'deck_v3.pdf' });
  });

  it('an older interactive: the same request and the same answer as before', async () => {
    expect(await new InteractiveDocSurfaceAdapter(BINDING).exportFile('pdf', 3))
      .toEqual({ ok: true, text: 'PDF export ready — deck_v3.pdf · 2 pages · A4 portrait', href: expect.any(String), file: 'deck_v3.pdf' });
    expect(sent[0]!.body).toEqual({ version: 3, format: 'pdf' });
  });
});

describe('the thread', () => {
  const event = (extra: Record<string, unknown>): void => {
    act(() => useDocThreadStore.getState().ingest({ type: 'interactiveEvent', event: { event_type: 'wicked.interactive.export.generated', payload: { document_id: DOC, project_id: PROJECT, ...FILE, ...extra } } } as never));
  };
  const lines = (): string[] => (useDocThreadStore.getState().messages[KEY] ?? []).map((m) => ('text' in m ? m.text : ''));
  it('an export made elsewhere says how many items are missing from the event’s count alone', () => {
    event({ remote_blocked: 1 });
    expect(lines()).toEqual(['PDF export ready, with content missing — deck_v3.pdf · 2 pages · A4 portrait · 1 remote item recorded as left out']);
  });
  it.each([[{}], [{ remote_blocked: 0 }]])('nothing left out reads as before', (extra) => {
    event(extra);
    expect(lines()).toEqual(['PDF export ready — deck_v3.pdf · 2 pages · A4 portrait']);
  });
});

describe('the card', () => {
  const open = async (): Promise<void> => {
    const adapter = new InteractiveDocSurfaceAdapter(BINDING);
    render(<PluginCard binding={BINDING} editor={EDITOR} adapter={adapter} src="about:blank" grants={['artifact.read', 'artifact.export']} />);
    await act(async () => { await adapter.refresh(); });
    const frame = screen.getByTestId('plugin-card-frame').querySelector('iframe')!;
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((() => undefined) as never);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: { p: 'wicked.editor', v: 1, type: 'plugin.ready', payload: { editor: EDITOR.id, version: EDITOR.version, protocol: [2], surfaces: { card: { interactive: true, actions: [{ id: 'export', label: 'Export', verb: 'host:export' }] } } } } }));
    });
    fireEvent.click(await screen.findByTestId('plugin-card-action'));
    fireEvent.click(screen.getAllByTestId('artifact-export-format').find((b) => b.textContent?.includes('PDF'))!);
  };

  it('names what is missing and exports the same version again with remote content, even after a newer version landed', async () => {
    answer = (b) => (b['allow_remote'] === true ? FILE : LEFT);
    await open();
    const gap = await screen.findByTestId('artifact-export-missing');
    expect(screen.getAllByTestId('artifact-export-missing-ref').map((x) => x.textContent)).toEqual(['cdn.example.com/logo.png', 'fonts.example.com/a.woff2']);
    expect(gap).toHaveTextContent('Do that only for a document you trust');
    expect(`${gap.textContent}${screen.getByTestId('page-line').textContent}`).not.toMatch(/complete/i);
    head = 4;
    fireEvent.click(screen.getByRole('button', { name: 'Export again with remote content' }));
    await waitFor(() => expect(screen.queryByTestId('artifact-export-missing')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('page-line')).toHaveTextContent('PDF export ready — deck_v3.pdf'));
    expect(sent.map((s) => s.body)).toEqual([{ version: 3, format: 'pdf' }, { version: 3, format: 'pdf', allow_remote: true }]);
    expect(new Set(sent.map((s) => s.url)).size).toBe(1);
    expect(sent[0]!.url).toContain(`/projects/${PROJECT}/interactive/d/${DOC}/`);
  });

  it('no secret part of an address is anywhere in the page', async () => {
    answer = () => ({ ...FILE, dependencies: { remote: [SECRET, blocked('data:image/png;base64,s3cret')] } });
    await open();
    expect(await screen.findByTestId('artifact-export-missing')).toHaveTextContent('files.example.com:8443/…/chart.png');
    expect(document.documentElement.outerHTML).not.toContain('s3cret');
    expect(JSON.stringify([useDocThreadStore.getState().messages, { ...window.sessionStorage }])).not.toContain('s3cret');
  });

  it('still missing after remote content was allowed: it says so and does not offer the same thing again', async () => {
    answer = () => LEFT;
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Export again with remote content' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    await screen.findByTestId('artifact-export-missing');
    expect(screen.queryByRole('button', { name: 'Export again with remote content' })).toBeNull();
  });

  it('at the list’s limit it says there may be more', async () => {
    answer = () => ({ ...FILE, dependencies: { remote: Array.from({ length: 200 }, (_, i) => ({ ref: `https://a.example.com/${i}`, kind: 'runtime', blocked: true })) } });
    await open();
    expect(await screen.findByTestId('artifact-export-missing')).toHaveTextContent('There may be more: the record stops at 200 items the page asked for while printing.');
  });

  it('an older interactive shows the line and the download only', async () => {
    await open();
    await screen.findByTestId('artifact-export-download');
    expect(screen.queryByTestId('artifact-export-missing')).toBeNull();
  });
});
