/** A job's result that met a newer version is saved BESIDE it (`beside` in the version list): a higher number that is not the current version. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '../src/api/editors.js';

vi.mock('../src/api/interactive.js', async (orig) => ({
  ...await orig<typeof import('../src/api/interactive.js')>(), getVersions: vi.fn(), postFork: vi.fn(), listExports: vi.fn(async () => []),
  getDeckReview: vi.fn(), closeDeckProposal: vi.fn(async () => ({})),
}));
const interactive = await import('../src/api/interactive.js');
const { refineOutcome, refineOutcomeLine } = await import('../src/board/artifactProposal.js');
const { checkRows } = await import('../src/board/checksPanel.js');
const { proposalView } = await import('../src/board/deckReview.js');
const { openSideVersion, sideVersionWords } = await import('../src/board/sideVersion.js');
const { HostPanel } = await import('../src/components/editorHost/HostPanel.js');
const { PluginCard } = await import('../src/components/editorHost/PluginCard.js');
const { ArtifactVersions } = await import('../src/components/session/ArtifactVersions.js');
const { DeckReview } = await import('../src/components/session/DeckReview.js');
const { InteractiveDocSurfaceAdapter } = await import('../src/editors/adapters/interactiveDoc.js');
const { RUN_TAB, useHostChrome, useHostPanel } = await import('../src/editors/hostApi.js');
const { resetArtifactSizes } = await import('../src/store/artifactSizes.js');
const { useEditors } = await import('../src/store/editors.js');
const { askVersion, useVersionAsk } = await import('../src/store/versionAsk.js');
import type { ArtifactBinding } from '../src/editors/hostApi.js';
import type { VersionEntry } from '../src/api/interactive.js';

const v = (version: number, parent: number | null, over: Partial<VersionEntry> = {}): VersionEntry => ({ version, parent, feedback_file: null, html_file: `_v${version}.html`, created_at: '2026-12-27T10:00:00Z', kind: 'generated', run_id: 'r-1', ...over });
/** 3 by a job, 4 by hand while the next job ran, 5 that job's result, made from 3. */
const HAND = [v(3, 2), v(4, 3, { kind: 'deterministic', run_id: null })];
const LIST = [...HAND, v(5, 3, { kind: 'structural', run_id: 'r-2', beside: 4 })];
const EDIT = 'Saved as version 5, beside your version 4. It is version 3 with the edit, without your changes in version 4. Open Versions to look at it or make it the working version.';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(`<html><body><h1>page ${String(url).split('/').pop()}</h1></body></html>`, { status: 200 })));
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.mocked(interactive.getVersions).mockReset().mockResolvedValue({ head: 4, versions: LIST });
  vi.mocked(interactive.postFork).mockReset();
  useVersionAsk.setState({ ask: null, at: 0, taken: 0 });
});
const ports: MessagePort[] = [];
afterEach(() => { cleanup(); for (const p of ports.splice(0)) p.close(); vi.unstubAllGlobals(); });

describe('the words', () => {
  it('an edit says before any press what it lacks; a new writing says what it was made from; whose version 4 is only where recorded', () => {
    expect(sideVersionWords(LIST[2]!, LIST)).toBe(EDIT);
    expect(sideVersionWords({ ...LIST[2]!, kind: 'generated' }, LIST)).toContain('It was made from version 3, without your changes in version 4.');
    expect(sideVersionWords(LIST[2]!, [v(3, 2), v(4, 3), LIST[2]!])).toContain('beside version 4. It is version 3 with the edit, without the changes in version 4.');
  });
  it('shown while nobody made it current; an ordinary version, an undone one included, never', () => {
    expect(openSideVersion(LIST, 4)?.version).toBe(5);
    expect(openSideVersion([...LIST, v(6, 4, { kind: 'deterministic', run_id: null })], 6)?.version).toBe(5);
    expect(openSideVersion([...LIST, v(6, 5, { kind: 'fork', run_id: null })], 6)).toBeNull();
    expect(openSideVersion([...HAND, v(5, 4), v(6, 4, { kind: 'fork', run_id: null })], 6)).toBeNull();
  });
});

describe('no place takes the higher number for the current version', () => {
  const adapter = () => new InteractiveDocSurfaceAdapter({ artifactKey: 'k', title: 't', kind: 'page', source: 'interactive-doc', projectId: 'p', docId: 'd', composerKey: 'c' });
  it('the open document stays on version 4: head, pill, and what is read', async () => {
    const a = adapter(); await a.refresh();
    expect([a.artifact().head, a.pills()[0]!.text]).toEqual([4, 'Version 4']);
    expect(await a.read()).toMatchObject({ version: 4, content: { html: expect.stringContaining('page 4') } });
    expect(await a.refresh()).toBeNull();
  });
  it('a review of version 5 is not one of version 4', () => {
    const check = (version: number) => ({ id: `c${version}`, reviewer: 'copy', state: 'pass', sentence: 's', version, by: { seat: 'codex', evaluator: true, excluded_seats: [], author_known: true }, findings: [] }) as never;
    expect(checkRows([check(3), check(4), check(5)], 4).map((r) => r.onVersion)).toEqual(['on version 3', null, 'on version 5']);
  });
  it('the chat never says "v5 made · kept your edits"; a run marked as not landed still tells of the version', () => {
    expect(refineOutcomeLine(refineOutcome({ session: { id: 'r-2' } }, LIST, 2))).toBe(EDIT);
    expect(refineOutcomeLine(refineOutcome({ session: { id: 'r-2', landing_failed: { reason: 'the document moved' } } }, LIST, 2))).toBe(EDIT);
    expect(refineOutcomeLine(refineOutcome({ session: { id: 'r-1' } }, LIST, 2))).toBe('v3 made · kept your 2 edits');
    expect(refineOutcomeLine(refineOutcome({ session: { id: 'r-9', landing_failed: { reason: 'no file' } } }, LIST, 2))).toBe('Not changed: no file');
  });
  it("a deck: the person's own version is never the proposal", () => {
    const p = { base: 3, preset: 'exec' as const, label: null, at: '2026-12-27T09:00:00Z' };
    expect(proposalView(p, 4, null, HAND)).toMatchObject({ state: 'waiting' });
    expect(proposalView(p, 4, null, LIST)).toMatchObject({ state: 'beside', made: { version: 5 } });
    expect(proposalView(p, 4, null, [v(3, 2), v(4, 3)])).toMatchObject({ state: 'ready', proposed: 4 });
    expect(proposalView(p, 4, null, null)).toMatchObject({ state: 'ready', proposed: 4 });
  });
  it('a deck: once made the working version it is the deck, and is recorded as kept, never dropped', async () => {
    const p = { base: 3, preset: 'exec' as const, label: null, at: '2026-12-27T09:00:00Z' };
    const chosen = [...LIST, v(6, 5, { kind: 'fork', run_id: null })];
    expect(proposalView(p, 6, null, chosen)).toMatchObject({ state: 'chosen', as: 6 });
    // Still so after a later edit by hand; undone since, it stands beside again.
    expect(proposalView(p, 7, null, [...chosen, v(7, 6, { kind: 'deterministic', run_id: null })])).toMatchObject({ state: 'chosen', as: 6 });
    expect(proposalView(p, 7, null, [...chosen, v(7, 4, { kind: 'fork', run_id: null })])).toMatchObject({ state: 'beside' });
    vi.mocked(interactive.getVersions).mockResolvedValue({ head: 6, versions: chosen });
    vi.mocked(interactive.getDeckReview).mockResolvedValue({ version: 6, head: 6, audience: null, slides: [], proposal: p } as never);
    vi.mocked(interactive.closeDeckProposal).mockClear();
    render(<DeckReview projectId="p" docId="d" head={6} onForked={vi.fn()} />);
    expect((await screen.findByTestId('deck-proposal-chosen')).textContent).toBe('The rewrite for Executives is the deck now, as version 6.');
    expect(screen.queryByTestId('deck-proposal-drop')).toBeNull();
    expect(screen.queryByTestId('deck-proposal-versions')).toBeNull();
    await userEvent.click(screen.getByTestId('deck-proposal-keep'));
    await waitFor(() => expect(interactive.closeDeckProposal).toHaveBeenCalledWith('p', 'd', { outcome: 'kept', version: 6 }));
    expect(interactive.closeDeckProposal).toHaveBeenCalledTimes(1);
    expect(interactive.postFork).not.toHaveBeenCalled();
  });
  it("closing a deck's rewrite leaves the person's version: nothing is brought back over it", async () => {
    vi.mocked(interactive.getDeckReview).mockResolvedValue({ version: 4, head: 4, audience: null, slides: [], proposal: { base: 3, preset: 'exec', label: null, at: '2026-12-27T09:00:00Z' } } as never);
    render(<DeckReview projectId="p" docId="d" head={4} onForked={vi.fn()} />);
    expect((await screen.findByTestId('deck-proposal-beside')).textContent).toContain('Saved as version 5, beside your version 4.');
    await userEvent.click(screen.getByTestId('deck-proposal-drop'));
    await waitFor(() => expect(screen.getByTestId('deck-review-line').textContent).toBe('Dropped: version 4 stays the deck.'));
    expect(interactive.postFork).not.toHaveBeenCalled();
    expect(interactive.closeDeckProposal).toHaveBeenCalledWith('p', 'd', { outcome: 'dropped' });
  });
});

describe('the version list', () => {
  const show = (over: object = {}) => render(<ArtifactVersions projectId="p" docId="d" head={4} list={[...LIST].reverse()} lens={null} onLook={vi.fn()} onRestored={vi.fn()} {...over} />);
  const row = (n: number) => screen.getAllByTestId('artifact-version-row').find((r) => r.dataset.version === String(n))!;
  it('4 is the working one, 5 stands above it and says beside what; making it current keeps 4 in the list', async () => {
    vi.mocked(interactive.postFork).mockResolvedValue({ version: 6, parent: 5 });
    show();
    expect([row(4).dataset.working, row(5).dataset.working]).toEqual(['true', 'false']);
    expect(row(5).textContent).toContain('saved beside version 4');
    expect(row(4).textContent).not.toContain('beside');
    await userEvent.click(row(5).querySelector('[data-testid="artifact-version-restore"]')!);
    expect(interactive.postFork).toHaveBeenCalledWith('p', 'd', 5, undefined, 4);
    expect((await screen.findByTestId('artifact-version-line')).textContent).toBe('Version 5 is now the working version, as version 6.');
  });
  it('changed again before the press: said with the new number, and the entry stays', async () => {
    vi.mocked(interactive.postFork).mockRejectedValue(new interactive.HeadMovedError(6));
    show();
    await userEvent.click(row(5).querySelector('[data-testid="artifact-version-restore"]')!);
    expect((await screen.findByTestId('artifact-version-line')).textContent).toBe('Not restored — version 6 landed since. Look again.');
    expect(row(5)).toBeTruthy();
  });
  it('asked for one entry, the keyboard is on it', () => {
    show({ asked: { version: 5, n: 1 } });
    expect(document.activeElement).toBe(row(5).querySelector('[data-testid="artifact-version-lens"]'));
  });
});

describe('the document card', () => {
  const EDITOR = { id: 'side-test', title: 'Page', version: '0.1.0', sha256: 'b'.repeat(64), protocol: [1, 2], kinds: ['page'], sizes: ['inline', 'pane', 'full'], enabled: true, first_party: true } as EditorView;
  const DECL = { card: { interactive: true, actions: [{ id: 'ask', label: 'Ask about this', verb: 'host:ask' }] }, options: { tabs: [{ id: 'style', label: 'Style', render: 'plugin' }] }, full: { modes: ['simple', 'advanced'], default: 'simple' } };
  const binding: ArtifactBinding = { artifactKey: 'run-1:p/d', title: 'A page', kind: 'page', source: 'interactive-doc', projectId: 'p', docId: 'd', composerKey: 'c' };
  const open = async () => {
    useEditors.setState({ state: 'ready', editors: [EDITOR], reason: null });
    useHostPanel.setState({ group: null, tab: RUN_TAB, folded: false, overlay: false });
    useHostChrome.setState({ full: null });
    resetArtifactSizes();
    const adapter = new InteractiveDocSurfaceAdapter(binding);
    render(<><PluginCard binding={binding} editor={EDITOR} adapter={adapter} src="about:blank" grants={['artifact.read', 'artifact.write', 'checks.contribute', 'artifact.export']} /><HostPanel /></>);
    let frame: HTMLIFrameElement | null = null;
    await waitFor(() => { frame = screen.getByTestId('plugin-card-frame').querySelector('iframe'); expect(frame).not.toBeNull(); });
    let port: MessagePort | undefined;
    vi.spyOn(frame!.contentWindow!, 'postMessage').mockImplementation(((_m: unknown, _o: unknown, tr?: Transferable[]) => { port = tr?.[0] as MessagePort | undefined; }) as never);
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: { p: 'wicked.editor', v: 1, type: 'plugin.ready', payload: { editor: EDITOR.id, version: EDITOR.version, protocol: [2], surfaces: DECL } }, source: frame!.contentWindow })); });
    ports.push(port!);
    await waitFor(() => expect(screen.getByTestId('plugin-card-full')).toBeTruthy());
    await act(async () => { await adapter.refresh(); });
    return adapter;
  };
  it('says it from the list alone (so after a reload too), and one press opens Versions at that entry', async () => {
    await open();
    expect(screen.getByTestId('side-version').textContent).toBe(`${EDIT} Open Versions`);
    fireEvent.click(screen.getByTestId('side-version-open'));
    await waitFor(() => expect(screen.getByTestId('host-panel-hosttab').dataset.tab).toBe('versions'));
    await waitFor(() => expect((document.activeElement as HTMLElement).closest('[data-version]')?.getAttribute('data-version')).toBe('5'));
  });
  it('a chat asks for the same; an ask for another document does nothing', async () => {
    await open();
    act(() => askVersion('p/other', 5));
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
    act(() => askVersion('p/d', 5));
    await waitFor(() => expect(screen.getByTestId('host-panel-hosttab').dataset.tab).toBe('versions'));
  });
  it('nothing is said where no version stands beside', async () => {
    vi.mocked(interactive.getVersions).mockResolvedValue({ head: 4, versions: HAND });
    await open();
    expect(screen.queryByTestId('side-version')).toBeNull();
  });
});
