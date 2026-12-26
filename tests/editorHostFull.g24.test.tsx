import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '../src/api/editors.js';

// The ask route is askAbout's own (tests/askAbout*): here only WHEN it is called, and what is on screen by then.
// Recorded SYNCHRONOUSLY at the call, from the DOM: what is on screen when the ask runs.
const asked: { key: string; full: boolean; drawer: boolean }[] = [];
vi.mock('../src/board/askAbout.js', () => ({
  askAbout: vi.fn(async (b: { artifactKey: string }) => {
    asked.push({ key: b.artifactKey, full: document.querySelector('[data-testid="full-shell"]') !== null, drawer: document.querySelector('[data-testid="full-shell-drawer"]') !== null });
  }),
}));

const { HostPanel } = await import('../src/components/editorHost/HostPanel.js');
const { PluginCard } = await import('../src/components/editorHost/PluginCard.js');
const { RunHostProvider } = await import('../src/components/editorHost/RunHostContext.js');
const { InteractiveDocSurfaceAdapter } = await import('../src/editors/adapters/interactiveDoc.js');
const { FakeSurfaceAdapter } = await import('../src/editors/adapters/fake.js');
const { RUN_TAB, useHostChrome, useHostPanel } = await import('../src/editors/hostApi.js');
const { resetArtifactSizes } = await import('../src/store/artifactSizes.js');
const { useAdvisoryNotes, useEditors, useOptionsOverFull } = await import('../src/store/editors.js');
const { ArtifactAddressProvider } = await import('../src/components/session/ArtifactAddress.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { artifactContext, inViewAnywhere, resetInView } = await import('../src/store/artifactInView.js');
import type { ArtifactBinding } from '../src/editors/hostApi.js';

/**
 * plugins-complete G24: full screen keeps the card's verbs. Its header draws the same declared actions (Ask, Export)
 * and Options; Options opens over the full screen and Esc there closes only the options; Ask from full screen opens
 * the run's chat drawer first, or, with no run chat, gives way to the card first. G25: the plugin's own notes show
 * on the card, labelled advisory.
 */

const DECL = {
  card: { interactive: true, actions: [{ id: 'ask', label: 'Ask about this', verb: 'host:ask' }, { id: 'export', label: 'Export', verb: 'host:export' }] },
  options: { tabs: [{ id: 'style', label: 'Style', render: 'plugin' }] },
  full: { modes: ['simple', 'advanced'], default: 'simple' },
};
const EDITOR = {
  id: 'full-test', title: 'Page', version: '0.1.0', sha256: 'b'.repeat(64), protocol: [1, 2],
  kinds: ['page'], sizes: ['inline', 'pane', 'full'], enabled: true, first_party: true,
} as EditorView;
const BINDING: ArtifactBinding = { artifactKey: 'full-test-page', title: 'A page', kind: 'page', source: 'fake', projectId: '', composerKey: 'full-test' };
const GRANTS = ['artifact.read', 'artifact.write', 'checks.contribute', 'artifact.export'] as const;
const env = (type: string, payload: unknown, id?: string) => ({ p: 'wicked.editor', v: 1, type, payload, ...(id === undefined ? {} : { id }) });
const ports: MessagePort[] = [];

/** A fake whose data plane makes web pages and PDFs, like interactive's. */
class ExportingFake extends FakeSurfaceAdapter {
  made: { format: string; version: number }[] = [];
  capabilities() { return [...super.capabilities(), 'export' as const]; }
  exports() { return [{ format: 'html', label: 'Web page' }, { format: 'pdf', label: 'PDF' }]; }
  async exportFile(format: string, version: number) {
    this.made.push({ format, version });
    return { ok: true as const, text: 'The PDF is ready.', href: '/x.pdf', file: 'x.pdf' };
  }
}

async function openCard(withChat: boolean, binding = BINDING, declaration = DECL) {
  const adapter = new ExportingFake(binding);
  const card = <><PluginCard binding={binding} editor={EDITOR} adapter={adapter} src="about:blank" grants={GRANTS} /><HostPanel /></>;
  render(withChat ? <RunHostProvider value={{ renderChat: () => <p>the thread</p> } as never}>{card}</RunHostProvider> : card);
  let frame: HTMLIFrameElement | null = null;
  await waitFor(() => {
    frame = screen.getByTestId('plugin-card-frame').querySelector('iframe');
    expect(frame).not.toBeNull();
  });
  let transferred: MessagePort | undefined;
  vi.spyOn(frame!.contentWindow!, 'postMessage').mockImplementation(((_m: unknown, _o: unknown, tr?: Transferable[]) => { transferred = tr?.[0] as MessagePort | undefined; }) as never);
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: env('plugin.ready', { editor: EDITOR.id, version: EDITOR.version, protocol: [2], surfaces: declaration }), source: frame!.contentWindow }));
  });
  ports.push(transferred!);
  await waitFor(() => expect(screen.getByTestId('plugin-card-full')).toBeTruthy());
  return { port: transferred!, adapter };
}

beforeEach(() => {
  asked.length = 0;
  useEditors.setState({ state: 'ready', editors: [EDITOR], reason: null });
  useAdvisoryNotes.setState({ byGroup: {} });
  useOptionsOverFull.setState({ group: null });
  useHostPanel.setState({ group: null, tab: RUN_TAB, folded: false, overlay: false });
  useHostChrome.setState({ full: null, navCollapsed: false, chatOpen: false, navBefore: false });
  resetArtifactSizes();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  for (const port of ports.splice(0)) port.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('T24: a deck uses its head HTML title in the card, full screen, and accessible name', async () => {
  const binding: ArtifactBinding = { ...BINDING, title: 'presentation 32b47400', kind: 'deck', source: 'interactive-doc', projectId: 'p1', docId: 'deck1' };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/versions')
    ? new Response(JSON.stringify({ head: 2, versions: [{ version: 2, parent: 1, created_at: '', feedback_file: null }] }), { status: 200 })
    : new Response('<html><head><title>Meet tiny-math</title></head><body><h1>A slide</h1></body></html>', { status: 200 })));
  const adapter = new InteractiveDocSurfaceAdapter(binding);
  render(<PluginCard binding={binding} editor={EDITOR} adapter={adapter} src="about:blank" grants={GRANTS} />);
  await act(async () => { await adapter.read(); });
  await waitFor(() => expect(screen.getByTestId('plugin-card').querySelector('.wk-pcard-title')?.textContent).toBe('Meet tiny-math'));
  expect(screen.getByTestId('plugin-card').getAttribute('aria-label')).toBe('Page: Meet tiny-math');
  act(() => useHostChrome.getState().enterFull(binding.artifactKey));
  expect(screen.getByTestId('full-shell').textContent).toContain('Meet tiny-math');
  expect(screen.getByTestId('full-shell').textContent).not.toContain('presentation 32b47400');
  // Reading an older version must not rename the current document.
  vi.mocked(fetch).mockResolvedValueOnce(new Response('<html><head><title>Earlier title</title></head></html>'));
  await act(async () => { await adapter.read(1); });
  expect(screen.getByTestId('full-shell').textContent).toContain('Meet tiny-math');
});

describe('G24: full screen keeps the card’s actions', () => {
  it('the full-screen header draws Ask, Export and Options', async () => {
    await openCard(false);
    expect(screen.queryByTestId('full-shell-actions')).toBeNull();
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    const head = screen.getByTestId('full-shell-actions');
    expect([...head.querySelectorAll('[data-testid="plugin-card-action"]')].map((b) => b.getAttribute('data-verb'))).toEqual(['host:ask', 'host:export']);
    expect(head.querySelector('[data-testid="plugin-card-options"]')).not.toBeNull();
  });

  it('Options opens over the full screen with the keyboard in it; Esc closes only the options and gives the focus back', async () => {
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    const options = screen.getByTestId('full-shell-actions').querySelector<HTMLButtonElement>('[data-testid="plugin-card-options"]')!;
    expect(options).toHaveAttribute('aria-pressed', 'true');
    options.focus();
    fireEvent.click(options);
    expect(screen.getByTestId('plugin-card')).toHaveAttribute('data-rail-collapsed', 'true');
    expect(options).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(options);
    expect(screen.getByTestId('plugin-card')).not.toHaveAttribute('data-rail-collapsed');
    const panel = screen.getByTestId('host-panel');
    expect(panel.dataset['overFull']).toBe('true');
    expect(panel.className).toContain('wk-hpanel--overfull');
    // The keyboard moved into the options: the next Esc is theirs.
    expect(document.activeElement).toBe(screen.getByTestId('host-panel-close'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(useHostPanel.getState().group).toBeNull();
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('full-shell-actions').querySelector('[data-testid="plugin-card-options"]')));
  });

  it('Esc pressed while the full screen’s own Options button still holds the focus closes the options, not the full screen', async () => {
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    const options = screen.getByTestId('full-shell-actions').querySelector<HTMLButtonElement>('[data-testid="plugin-card-options"]')!;
    fireEvent.click(options);
    options.focus();
    fireEvent.keyDown(options, { key: 'Escape' });
    expect(useHostPanel.getState().group).toBeNull();
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
    // With no options open, the next Esc leaves the full screen.
    fireEvent.keyDown(options, { key: 'Escape' });
    expect(useHostChrome.getState().full).toBeNull();
  });

  it('options already open beside the card stay beside it when the card goes full screen (the header stays uncovered)', async () => {
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-options'));
    expect(screen.getByTestId('host-panel').dataset['overFull']).toBeUndefined();
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
    expect(screen.getByTestId('host-panel').dataset['overFull']).toBe('true');
    expect(screen.getByTestId('plugin-card')).toHaveAttribute('data-docked', 'true');
    // The first Escape dismisses the shared panel. The second exits the editor.
    fireEvent.keyDown(screen.getByTestId('host-panel-close'), { key: 'Escape' });
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
    expect(screen.getByTestId('plugin-card')).not.toHaveAttribute('data-docked');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useHostChrome.getState().full).toBeNull();
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    expect(screen.getByTestId('host-panel').dataset['overFull']).toBe('true');
  });

  it('below 1200 px the options over the full screen show at once (never the ribbon), with the keyboard in them', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    fireEvent.click(screen.getByTestId('full-shell-actions').querySelector('[data-testid="plugin-card-options"]')!);
    const panel = screen.getByTestId('host-panel');
    expect(panel.hidden).toBe(false);
    expect(panel.dataset['overFull']).toBe('true');
    expect(document.activeElement).toBe(screen.getByTestId('host-panel-close'));
    expect(screen.getByTestId('host-panel-fold')).toBeVisible();
  });

  it('Esc from the editor’s own frame in full screen closes the options over it first', async () => {
    const { port } = await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    fireEvent.click(screen.getByTestId('full-shell-actions').querySelector('[data-testid="plugin-card-options"]')!);
    const frame = screen.getByTestId('plugin-card-frame').querySelector('iframe')!;
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { userActivation: { isActive: true, hasBeenActive: true } }));
    frame.focus();
    expect(document.activeElement).toBe(frame);
    act(() => { port.postMessage(env('ui.key', { key: 'Escape' })); });
    await waitFor(() => expect(useHostPanel.getState().group).toBeNull());
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
  });

  it('× on the options over the full screen gives the focus back to its Options', async () => {
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    fireEvent.click(screen.getByTestId('full-shell-actions').querySelector('[data-testid="plugin-card-options"]')!);
    fireEvent.click(screen.getByTestId('host-panel-close'));
    expect(useHostChrome.getState().full).toBe(BINDING.artifactKey);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('full-shell-actions').querySelector('[data-testid="plugin-card-options"]')));
  });

  it('Ask in full screen with the run’s chat opens the drawer first, and stays full screen', async () => {
    await openCard(true);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    fireEvent.click(screen.getByTestId('full-shell-actions').querySelector('[data-verb="host:ask"]')!);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toEqual({ key: BINDING.artifactKey, full: true, drawer: true });
    expect(screen.getByTestId('full-shell-drawer').textContent).toContain('the thread');
  });

  it('Ask in full screen with no run chat leaves full screen first, so the chat it opens is on screen', async () => {
    await openCard(false);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    fireEvent.click(screen.getByTestId('full-shell-actions').querySelector('[data-verb="host:ask"]')!);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toEqual({ key: BINDING.artifactKey, full: false, drawer: false });
  });
});

describe('G25: the plugin’s own notes on the card', () => {
  it('checks.contribute shows the notes, labelled advisory', async () => {
    const { port } = await openCard(false);
    act(() => { port.postMessage(env('checks.contribute', { checks: [{ id: 'n1', text: 'The word "free" appears 3 times' }] })); });
    await waitFor(() => expect(screen.getByTestId('plugin-card-advisory')).toBeTruthy());
    expect(screen.getByTestId('plugin-card-advisory').textContent).toContain('advisory, not a review');
    expect(screen.getAllByTestId('plugin-card-advisory-note').map((n) => n.textContent)).toEqual(['The word "free" appears 3 times']);
  });
});

describe('G25: a plugin’s export ask is a host offer on the card', () => {
  it('export.request shows the offer; only the press makes the file, of the head', async () => {
    const { port, adapter } = await openCard(false);
    act(() => { port.postMessage(env('export.request', { format: 'pdf' }, 'x1')); });
    await waitFor(() => expect(screen.getByTestId('plugin-card-export-offer').textContent).toContain('asks to export this as PDF'));
    expect(adapter.made).toEqual([]);
    fireEvent.click(screen.getByTestId('plugin-card-export-offer-accept'));
    await waitFor(() => expect(adapter.made).toEqual([{ format: 'pdf', version: adapter.artifact().head }]));
    expect(screen.queryByTestId('plugin-card-export-offer')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('artifact-export-download')).toBeTruthy());
  });

  it('a later ask cannot swap the offer the operator is answering', async () => {
    const { port, adapter } = await openCard(false);
    act(() => { port.postMessage(env('export.request', { format: 'pdf' }, 'y1')); });
    await waitFor(() => expect(screen.getByTestId('plugin-card-export-offer')).toBeTruthy());
    const replies: { re?: string; ok?: boolean }[] = [];
    port.onmessage = (m) => { replies.push(m.data as { re?: string; ok?: boolean }); };
    act(() => { port.postMessage(env('export.request', { format: 'html' }, 'y2')); });
    // The host has handled the competing ask (it answered it) before the offer is looked at.
    await waitFor(() => expect(replies.find((r) => r.re === 'y2')).toMatchObject({ ok: true }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId('plugin-card-export-offer').textContent).toContain('as PDF');
    fireEvent.click(screen.getByTestId('plugin-card-export-offer-accept'));
    await waitFor(() => expect(adapter.made.map((m) => m.format)).toEqual(['pdf']));
  });
});

it.each([1, 99])('checks a session link to version %i against this document before showing it', async (version) => {
  const interactive = await import('../src/api/interactive.js');
  const versions = vi.spyOn(interactive, 'getVersions').mockResolvedValue({
    head: 1, versions: [{ version: 1, parent: null, feedback_file: null, html_file: 'v1.html', created_at: '2026-10-08T09:00:00Z' }],
  });
  const binding: ArtifactBinding = { ...BINDING, source: 'interactive-doc', projectId: 'notes', docId: 'doc' };
  render(
    <ArtifactAddressProvider sessionId="s1" routeKey={binding.artifactKey} routeSize="full" routeVersion={version} navigate={vi.fn()}>
      <PluginCard binding={binding} editor={EDITOR} adapter={new ExportingFake(binding)} src="about:blank" grants={GRANTS} />
    </ArtifactAddressProvider>
  );
  await screen.findByTestId('full-shell');
  expect(versions).toHaveBeenCalledWith('notes', 'doc');
  if (version === 1) {
    expect(await screen.findByTestId('artifact-version-frame')).toHaveAttribute('data-version', '1');
  } else {
    await screen.findByText('Version 99 is unavailable for this file.');
    expect(screen.queryByTestId('artifact-version-frame')).toBeNull();
    fireEvent.click(screen.getByTestId('artifact-lens-back'));
    await waitFor(() => expect(screen.queryByTestId('full-shell')).toBeNull());
  }
});

describe('G24: Export waits while the full screen shows an older version', () => {
  it('an Export menu open when the version lens comes up closes, and Export is disabled under the lens', async () => {
    const adapter = new ExportingFake(BINDING);
    const tree = (v: number | null) => (
      <ArtifactAddressProvider sessionId="s1" routeKey={v === null ? null : BINDING.artifactKey} routeSize="full" routeVersion={v} navigate={vi.fn()}>
        <PluginCard binding={BINDING} editor={EDITOR} adapter={adapter} src="about:blank" grants={GRANTS} />
      </ArtifactAddressProvider>
    );
    const view = render(tree(null));
    let frame: HTMLIFrameElement | null = null;
    await waitFor(() => { frame = screen.getByTestId('plugin-card-frame').querySelector('iframe'); expect(frame).not.toBeNull(); });
    let transferred: MessagePort | undefined;
    vi.spyOn(frame!.contentWindow!, 'postMessage').mockImplementation(((_m: unknown, _o: unknown, tr?: Transferable[]) => { transferred = tr?.[0] as MessagePort | undefined; }) as never);
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: env('plugin.ready', { editor: EDITOR.id, version: EDITOR.version, protocol: [2], surfaces: DECL }), source: frame!.contentWindow })); });
    ports.push(transferred!);
    await waitFor(() => expect(screen.getByTestId('plugin-card-full')).toBeTruthy());
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    const exportBtn = (): HTMLButtonElement => screen.getByTestId('full-shell-actions').querySelector<HTMLButtonElement>('[data-verb="host:export"]')!;
    await waitFor(() => expect(exportBtn().disabled).toBe(false));
    fireEvent.click(exportBtn());
    expect(screen.getAllByTestId('artifact-export-format').length).toBeGreaterThan(0);
    view.rerender(tree(1));
    await waitFor(() => expect(screen.queryAllByTestId('artifact-export-format')).toHaveLength(0));
    expect(exportBtn().disabled).toBe(true);
    expect(adapter.made).toEqual([]);
  });
});

it.each(['demo', 'interactive-doc'] as const)('full-screen chat explains video editing only for source %s', async (source) => {
  await openCard(true, { ...BINDING, source });
  fireEvent.click(screen.getByTestId('plugin-card-full'));
  act(() => useHostChrome.getState().setChatOpen(true));
  // A run's recording (no document yet) changes only through its gate verbs (studio#1140).
  const words = "This chat can't change the video. Once the run is done, Edit the cut makes a copy you can change by hand; at the review gate, Record it again records a new take.";
  if (source === 'demo') expect(screen.getByText(words)).toBeTruthy();
  else expect(screen.queryByText(words)).toBeNull();
});

describe('studio#1140: an edited cut is in view for the chat beside it only where crew reads a cut as one it cannot change', () => {
  afterEach(() => { useCapabilities.setState({ chatCutInView: false }); resetInView(); });
  const CUT: ArtifactBinding = { ...BINDING, artifactKey: 'demo-cut-1', title: 'Sign-in demo', kind: 'demo-video', source: 'demo', projectId: 'p1', docId: 'demo-8e0ffbece431' };

  it('crew says cutInView: the cut in full screen is what the floating chat is about, and the drawer line stays', async () => {
    useCapabilities.setState({ chatCutInView: true });
    await openCard(true, CUT);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    act(() => useHostChrome.getState().setChatOpen(true));
    expect(inViewAnywhere()?.ref).toBe('p1/demo-8e0ffbece431');
    // The send names the version the cut shows (the fake's head), never a version it has not read.
    await expect(artifactContext('p1/demo-8e0ffbece431', [], null, 50)).resolves.toEqual({ ref: 'p1/demo-8e0ffbece431', version: 1 });
    // The drawer names the cut's real hand edits: caption WORDS have none yet, and Record it again is not offered on a cut.
    expect(screen.getByTestId('host-video-chat-note').textContent).toBe("This chat can't change the video. Change it here by hand in Options: Chapters (rename, move, trim), Captions and Theme. Caption words can't be edited yet; for new words, make a new demo video.");
  });

  it('an older crew (no cutInView) is never sent the cut: it would read it as a page a refine may change', async () => {
    useCapabilities.setState({ chatCutInView: false });
    await openCard(true, CUT);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    act(() => useHostChrome.getState().setChatOpen(true));
    expect(inViewAnywhere()).toBeNull();
    expect(screen.getByTestId('host-video-chat-note')).toBeTruthy();
  });

  it('a run recording that was never cut (no document) is not in view', async () => {
    useCapabilities.setState({ chatCutInView: true });
    const recording: ArtifactBinding = { artifactKey: CUT.artifactKey, title: CUT.title, kind: CUT.kind, source: 'demo', projectId: 'p1', composerKey: CUT.composerKey };
    await openCard(true, recording);
    fireEvent.click(screen.getByTestId('plugin-card-full'));
    expect(inViewAnywhere()).toBeNull();
  });
});

it('an action writes a version then reports status beside Undo', async () => {
  const declaration = { ...DECL, card: { interactive: true, actions: [{ id: 'change', label: 'Change', verb: 'plugin' }] } };
  const { port, adapter } = await openCard(false, BINDING, declaration);
  let actionId: string | undefined;
  port.onmessage = (event) => {
    const m = event.data as { type?: string; id?: string; re?: string };
    if (m.re === 'write') port.postMessage({ p: 'wicked.editor', v: 1, re: actionId, ok: true, payload: { handled: true, status: 'Title updated' } });
    if (m.type === 'host.action') {
      actionId = m.id;
      port.postMessage(env('version.write', { base: 1, ops: [{ op: 'text', anchor: 'hero-title', value: 'New title', before: 'Book a study room in under a minute' }], summary: 'Changed the title' }, 'write'));
    }
  };
  fireEvent.click(screen.getByTestId('plugin-card-action'));
  await waitFor(() => expect(screen.getByTestId('page-line').textContent).toContain('Title updated'));
  expect(adapter.artifact().head).toBe(2);
  expect(screen.getByTestId('page-undo')).toBeTruthy();
});
