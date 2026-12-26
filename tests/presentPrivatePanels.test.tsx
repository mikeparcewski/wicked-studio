import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '../src/api/editors.js';
import { HostPanel } from '../src/components/editorHost/HostPanel.js';
import { PluginCard } from '../src/components/editorHost/PluginCard.js';
import { FakeSurfaceAdapter } from '../src/editors/adapters/fake.js';
import { RUN_TAB, useHostChrome, useHostPanel, type ArtifactBinding } from '../src/editors/hostApi.js';
import { parseInbound } from '../src/editors/protocol.js';
import { resetArtifactSizes } from '../src/store/artifactSizes.js';
import { resetEditors, useEditors } from '../src/store/editors.js';

/**
 * In Expanded Slides, Notes then Present once hid the plugin's own notes strip but left the host's Notes
 * PANEL readable on the shared screen. Present is the plugin's own state, so the host now hears `ui.present` and does not
 * DISPLAY its panel while it is on; the panel's own state (folded, tab, open sections, its mounted options frame) is
 * never written, so what comes back is exactly what was there. Synthetic deck content only.
 */

const DECL = {
  card: { interactive: true },
  options: { tabs: [{ id: 'notes', label: 'Speaker notes', render: 'plugin' }, { id: 'style', label: 'Style', render: 'plugin' }] },
};
const EDITOR = {
  id: 'present-test', title: 'Deck', version: '0.1.0', sha256: 'a'.repeat(64), protocol: [1, 2],
  kinds: ['deck'], sizes: ['inline', 'pane', 'full'], enabled: true, first_party: true,
} as EditorView;
const BINDING: ArtifactBinding = {
  artifactKey: 'present-test-deck', title: 'A synthetic deck', kind: 'deck', source: 'fake', projectId: '', composerKey: 'present-test',
};
const GRANTS = ['artifact.read', 'artifact.write', 'artifact.theme', 'selection.chip', 'ui.fullscreen'] as const;
const env = (type: string, payload: unknown, id?: string) => ({ p: 'wicked.editor', v: 1, type, payload, ...(id === undefined ? {} : { id }) });
type Message = { type?: string; re?: string; ok?: boolean; payload?: Record<string, unknown> };
const ports: MessagePort[] = [];

function connect(frame: HTMLIFrameElement) {
  let transferred: MessagePort | undefined;
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(((_m: unknown, _origin: unknown, tr?: Transferable[]) => {
    transferred = tr?.[0] as MessagePort | undefined;
  }) as never);
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      data: env('plugin.ready', { editor: EDITOR.id, version: EDITOR.version, protocol: [2], surfaces: DECL }),
      source: frame.contentWindow,
    }));
  });
  expect(transferred).toBeDefined();
  const port = transferred!;
  ports.push(port);
  const seen: Message[] = [];
  port.onmessage = (e) => { seen.push(e.data as Message); };
  let sequence = 0;
  const sync = async (): Promise<void> => {
    const id = `sync-${++sequence}`;
    await act(async () => {
      port.postMessage(env('artifact.read', {}, id));
      await vi.waitFor(() => expect(seen.some((m) => m.re === id)).toBe(true));
    });
  };
  /** What the full-screen plugin sends when Present starts / ends. */
  const present = async (on: boolean): Promise<void> => {
    port.postMessage(env('ui.present', { on }));
    await sync();
  };
  return { port, seen, present };
}

async function openFullDeck(opts: { options: 'open' | 'none' } = { options: 'open' }) {
  const adapter = new FakeSurfaceAdapter(BINDING);
  const card$ = <PluginCard binding={BINDING} editor={EDITOR} adapter={adapter} src="about:blank" grants={GRANTS} />;
  const rig = render(opts.options === 'none' ? card$ : <>{card$}<HostPanel /></>);
  const addPanel = (): void => { rig.rerender(<>{card$}<HostPanel /></>); };
  let frame: HTMLIFrameElement | null = null;
  await waitFor(() => {
    frame = screen.getByTestId('plugin-card-frame').querySelector('iframe');
    expect(frame).not.toBeNull();
  });
  const card = connect(frame!);
  let optionsFrame: HTMLIFrameElement | null = null;
  if (opts.options === 'open') {
    fireEvent.click(screen.getByTestId('plugin-card-options'));
    optionsFrame = screen.getByTestId('host-panel-frame').querySelector('iframe');
    useHostPanel.getState().setTab({ owner: 'plugin', id: 'notes' });
  }
  act(() => { useHostChrome.getState().enterFull(BINDING.artifactKey); });
  return { card, optionsFrame, addPanel };
}

const panel = (): HTMLElement | null => document.getElementById('run-details-panel');
const shown = (): boolean => { const p = panel(); return p !== null && !p.hidden && p.getAttribute('data-testid') === 'host-panel'; };

beforeEach(() => {
  resetEditors();
  useEditors.setState({ state: 'ready', editors: [EDITOR], reason: null });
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

describe('Present does not leave the host panel on the shared screen', () => {
  it('an EXPANDED Notes panel is not displayed while presenting, and is back unchanged on exit', async () => {
    const { card, optionsFrame } = await openFullDeck();
    expect(shown()).toBe(true);
    const before = { ...useHostPanel.getState() };
    expect(before.tab).toEqual({ owner: 'plugin', id: 'notes' });
    await card.present(true);
    expect(shown()).toBe(false);
    expect(panel()).toHaveAttribute('data-presenting', 'true');
    await card.present(false);
    expect(shown()).toBe(true);
    // its state was never written, and the options frame (the notes' own instance) is the same node, not remounted
    const after = useHostPanel.getState();
    expect([after.folded, after.overlay, after.tab, after.group?.key]).toEqual([before.folded, before.overlay, before.tab, before.group?.key]);
    expect(screen.getByTestId('host-panel-frame').querySelector('iframe')).toBe(optionsFrame);
  });

  it('a COLLAPSED panel (its ribbon) stays collapsed: ribbon hidden meanwhile, ribbon back, still folded, on exit', async () => {
    const { card } = await openFullDeck();
    act(() => { useHostPanel.getState().setFolded(true); });
    // collapsed = the tab rail only (its icons still name Notes); the body is hidden
    expect(shown()).toBe(true);
    expect(panel()).toHaveAttribute('data-collapsed', 'true');
    await card.present(true);
    expect(shown()).toBe(false);
    await card.present(false);
    expect(shown()).toBe(true);
    expect(panel()).toHaveAttribute('data-collapsed', 'true');
    expect(useHostPanel.getState().folded).toBe(true);
  });

  it('a panel toggled during the presentation (header button) comes back in the state the person left it', async () => {
    const { card } = await openFullDeck();
    await card.present(true);
    // the full screen's header stays on the host's screen: the person folds the panel meanwhile
    act(() => { useHostPanel.getState().setFolded(true); });
    expect(shown()).toBe(false);
    await card.present(false);
    expect(shown()).toBe(true);
    expect(panel()).toHaveAttribute('data-collapsed', 'true');
    // and unfolding during a second presentation
    await card.present(true);
    act(() => { useHostPanel.getState().setFolded(false); });
    expect(shown()).toBe(false);
    await card.present(false);
    expect(shown()).toBe(true);
    expect(panel()).toHaveAttribute('data-collapsed', 'false');
  });

  it('repeated present/exit cycles end exactly where they began (and a repeated start is harmless)', async () => {
    const { card } = await openFullDeck();
    for (let i = 0; i < 3; i += 1) {
      await card.present(true);
      await card.present(true);
      expect(shown()).toBe(false);
      await card.present(false);
      await card.present(false);
      expect(shown()).toBe(true);
    }
    expect(useHostPanel.getState()).toMatchObject({ folded: false, tab: { owner: 'plugin', id: 'notes' } });
  });

  it('present started with NO panel mounted: nothing breaks, and a panel that appears meanwhile stays out of view until exit', async () => {
    const { card, addPanel } = await openFullDeck({ options: 'none' });
    expect(panel()).toBeNull();
    await card.present(true);
    await card.present(false);
    await card.present(true);
    addPanel();
    expect(shown()).toBe(false);
    await card.present(false);
    expect(shown()).toBe(true);
  });

  it('leaving full screen while presenting (Esc / Back / the plugin gone quiet) never leaves a stale hide behind', async () => {
    const { card } = await openFullDeck();
    await card.present(true);
    expect(shown()).toBe(false);
    act(() => { useHostChrome.getState().exitFull(); });
    await waitFor(() => expect(shown()).toBe(true));
    // a later full screen does not start hidden
    act(() => { useHostChrome.getState().enterFull(BINDING.artifactKey); });
    expect(shown()).toBe(true);
  });

  it('a card that goes away while presenting clears the hide', async () => {
    const { card } = await openFullDeck();
    await card.present(true);
    cleanup();
    render(<HostPanel />);
    expect(document.querySelector('[data-presenting="true"]')).toBeNull();
  });

  it('a request to present outside full screen is not honoured (the panel is the host\'s)', async () => {
    const { card } = await openFullDeck();
    act(() => { useHostChrome.getState().exitFull(); });
    await card.present(true);
    expect(shown()).toBe(true);
  });
});

describe('ui.present on the wire', () => {
  const msg = (payload: unknown, extra: Record<string, unknown> = {}) => ({ p: 'wicked.editor', v: 1, type: 'ui.present', payload, ...extra });
  it('is an id-less event with one boolean; anything else is refused', () => {
    expect(parseInbound(msg({ on: true }), 2)).toMatchObject({ ok: true, msg: { kind: 'event', type: 'ui.present', payload: { on: true } } });
    expect(parseInbound(msg({ on: false }), 1).ok).toBe(true);
    for (const bad of [{}, { on: 'yes' }, { on: 1 }, { on: true, notes: 'x' }, null]) expect(parseInbound(msg(bad), 2).ok).toBe(false);
    expect(parseInbound(msg({ on: true }, { id: 'x' }), 2).ok).toBe(false);
  });
});
