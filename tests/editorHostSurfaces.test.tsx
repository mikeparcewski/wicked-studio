import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoCutSurfaceAdapter, RecordingSurfaceAdapter } from '../src/editors/adapters/recording.js';
import { demoCut4 } from '../src/editors/fixtures/demoCut4.js';
import { parseSurfaces } from '../src/editors/surfaces.js';
import videoSurfaces from '../src/plugins/wicked-video/surfaces.json';
import { FakeSurfaceAdapter } from '../src/editors/adapters/fake.js';
import {
  CHAT_TAB, RUN_TAB, firstTabOf, panelLayout, groupKey, joinGroup, relay, replayGroupSelection, sameTab, useHostChrome, useHostPanel, type OptionsGroup,
} from '../src/editors/hostApi.js';
import type { Surfaces } from '../src/editors/surfaces.js';
import { setOptionsOverFull } from '../src/store/editors.js';
import { FullShell } from '../src/components/editorHost/FullShell.js';
import { ControlsTab, HostPanel, swatchHex } from '../src/components/editorHost/HostPanel.js';
// The host's own Versions and Checks tabs register on import (as PluginCard imports them in the app).
import '../src/components/editorHost/hostTabs.js';
import '../src/editors/adapters/review.js';

/** H2 — the host surfaces' own behaviour (HOST-API rev 2): the stores, the relay, the controls tab, the panel and the
 *  full-screen shell. The plugin side is the conformance journey's. */

const SURF: Surfaces = {
  card: { interactive: true, aspect: '16:9', actions: [] },
  options: { tabs: [
    { id: 'parts', label: 'Parts', render: 'plugin' },
    { id: 'look', label: 'Look', render: 'controls', controls: [{ id: 'caps', label: 'Captions', type: 'toggle' }] },
  ] },
  full: { modes: ['simple', 'advanced'], default: 'simple' },
};

function group(surfaces: Surfaces, protocol = 1): OptionsGroup {
  const adapter = new FakeSurfaceAdapter({ kind: 'page', title: 'T' });
  return {
    key: groupKey('acme-v2', 'k1'), binding: { artifactKey: 'k1', title: 'T', kind: 'page', source: 'fake', projectId: '', composerKey: 'c' },
    editor: { id: 'acme-v2', title: 'Sample', version: '0.1.0', sha256: 'a'.repeat(64), protocol: [1, 2], kinds: ['page'], sizes: ['inline'], first_party: false } as never,
    surfaces, protocol, src: 'about:blank', grants: [], adapter,
  };
}

function wide(narrow: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: narrow && q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
}

beforeEach(() => {
  useHostPanel.setState({ group: null, tab: RUN_TAB, folded: false });
  useHostChrome.setState({ navCollapsed: false, full: null, chatOpen: false, navBefore: false });
});
afterEach(() => { cleanup(); setOptionsOverFull(null); vi.unstubAllGlobals(); });

describe('host chrome: full screen collapses the nav and restores what it was', () => {
  it('collapses on enter and restores an open nav on exit', () => {
    useHostChrome.getState().enterFull('a');
    expect(useHostChrome.getState()).toMatchObject({ full: 'a', navCollapsed: true });
    useHostChrome.getState().exitFull();
    expect(useHostChrome.getState()).toMatchObject({ full: null, navCollapsed: false });
  });
  it('a nav that was already collapsed stays collapsed, also after switching artifacts', () => {
    useHostChrome.setState({ navCollapsed: true });
    useHostChrome.getState().enterFull('a');
    useHostChrome.getState().enterFull('b');
    useHostChrome.getState().exitFull();
    expect(useHostChrome.getState().navCollapsed).toBe(true);
  });
});

describe('host panel store: tabs by owner', () => {
  it('Options focuses the first plugin tab', () => {
    useHostPanel.getState().openGroup(group(SURF));
    expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'parts' });
  });
  it('with no plugin tab, Options focuses the first host tab, not Run (codex api-r1 P2)', () => {
    const g = group({ ...SURF, options: null });
    // The fake adapter earns no host tab: Run is the honest fallback.
    expect(firstTabOf(g)).toEqual(RUN_TAB);
    const caps = vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'checks']);
    expect(firstTabOf(g)).toEqual({ owner: 'host', id: 'checks' });
    caps.mockRestore();
  });
  it('a plugin tab named "run" is not the Run tab (codex api-r1 P1)', () => {
    expect(sameTab({ owner: 'plugin', id: 'run' }, RUN_TAB)).toBe(false);
    expect(sameTab({ owner: 'host', id: 'checks' }, { owner: 'host', id: 'checks' })).toBe(true);
  });
  it('closing the group goes back to Run', () => {
    useHostPanel.getState().openGroup(group(SURF));
    useHostPanel.getState().closeGroup();
    expect(useHostPanel.getState()).toMatchObject({ group: null, tab: RUN_TAB });
  });
});

describe('the group relay', () => {
  it('replays the latest selection once connected, inside its group only', () => {
    const card = vi.fn(); const options = vi.fn(); const other = vi.fn();
    let connected = false;
    const offCard = joinGroup('late', 'card', card);
    relay('late', 'card', { type: 'selection', anchors: [{ kind: 'element', id: 'section-0' }] });
    const offOptions = joinGroup('late', 'options', options, () => connected);
    const offOther = joinGroup('other', 'options', other);
    const latest = { type: 'selection' as const, anchors: [{ kind: 'element' as const, id: 'section-2' }] };
    relay('late', 'card', latest);
    expect(options).not.toHaveBeenCalled();
    connected = true;
    replayGroupSelection('late', 'options');
    replayGroupSelection('late', 'options');
    expect(options).toHaveBeenCalledExactlyOnceWith(latest);
    expect(other).not.toHaveBeenCalled();
    offOther(); offOptions(); offCard();
  });

  it('does not replay a cleared selection or retain it after the last instance leaves', () => {
    const offCard = joinGroup('cleared', 'card', vi.fn());
    relay('cleared', 'card', { type: 'selection', anchors: [{ kind: 'element', id: 'section-2' }] });
    relay('cleared', 'card', { type: 'selection', anchors: [] });
    const options = vi.fn();
    const offOptions = joinGroup('cleared', 'options', options);
    expect(options).not.toHaveBeenCalled();
    relay('cleared', 'card', { type: 'selection', anchors: [{ kind: 'element', id: 'section-1' }] });
    offOptions(); offCard();
    const next = vi.fn();
    const offNext = joinGroup('cleared', 'card', next);
    expect(next).not.toHaveBeenCalled();
    offNext();
  });

  it('reaches the other instances of the same group only', () => {
    const a = vi.fn(); const b = vi.fn(); const other = vi.fn();
    const off = [joinGroup('g1', 'card', a), joinGroup('g1', 'options', b), joinGroup('g2', 'card', other)];
    relay('g1', 'card', { type: 'selection', anchors: [{ kind: 'element', id: 'x' }] });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledWith({ type: 'selection', anchors: [{ kind: 'element', id: 'x' }] });
    expect(other).not.toHaveBeenCalled();
    for (const f of off) f();
    relay('g1', 'card', { type: 'changed', head: 2, kind: 'fork' });
    expect(b).toHaveBeenCalledTimes(1);
  });
});

describe('ControlsTab', () => {
  it('wires backend availability through the panel that opens a video', async () => {
    wide(false);
    const parsed = parseSurfaces(videoSurfaces);
    if (!parsed.ok) throw new Error('Bad video declaration');
    const g = group(parsed.value, 2);
    const binding = { ...g.binding, source: 'demo' as const, kind: 'demo-video', docId: 'film' };
    const adapter = new DemoCutSurfaceAdapter(binding);
    render(<HostPanel runTab={<p>run</p>} ribbon={<span>ribbon</span>} />);
    act(() => { useHostPanel.getState().openGroup({ ...g, binding, adapter }, { owner: 'plugin', id: 'theme' }); });
    const skin = screen.getByLabelText('Video skin');
    expect(skin.textContent).toContain('Corporate Light');
    expect(skin.textContent).not.toContain('Wicked Labs');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...demoCut4, supportedPalettes: ['wicked-labs'] })));
    await act(async () => { await adapter.read(); });
    expect(screen.getByLabelText('Video skin').textContent).toContain('Wicked Labs');
  });
  it('offers the real video palette only while the current renderer advertises it', async () => {
    const parsed = parseSurfaces(videoSurfaces);
    if (!parsed.ok) throw new Error('Bad video declaration');
    const theme = parsed.value.options!.tabs.find((t) => t.id === 'theme')!;
    const binding = { ...group(SURF).binding, source: 'demo' as const, kind: 'demo-video', docId: 'film' };
    const adapter = new DemoCutSurfaceAdapter(binding);
    const wire = vi.fn().mockResolvedValueOnce(Response.json(demoCut4))
      .mockResolvedValueOnce(Response.json({ ...demoCut4, supportedPalettes: ['skin', 'custom', 'wicked-labs'] }))
      .mockResolvedValueOnce(Response.json(demoCut4));
    vi.stubGlobal('fetch', wire);
    const change = vi.fn().mockResolvedValue(true);
    const controls = { tab: theme, confirmed: { palette: 'studio' }, change };
    const { rerender } = render(<ControlsTab {...controls} adapter={adapter} />);
    const labs = () => screen.queryByRole('option', { name: 'Wicked Labs' });
    expect(labs()).toBeNull();
    await act(async () => { await adapter.read(); });
    expect(labs()).toBeNull();
    expect(screen.getByRole('option', { name: 'Corporate Light' })).toBeTruthy();
    await act(async () => { await adapter.refresh(); });
    expect(labs()).toBeTruthy();
    await act(async () => { fireEvent.change(screen.getByLabelText('Video skin'), { target: { value: 'wicked-labs' } }); });
    expect(change).toHaveBeenCalledWith('palette', 'wicked-labs');
    await act(async () => { await adapter.refresh(); });
    expect(labs()).toBeNull();
    rerender(<ControlsTab {...controls} confirmed={{ palette: 'wicked-labs' }} adapter={new RecordingSurfaceAdapter(binding, 'demo')} />);
    expect(labs()).toBeNull();
    expect(screen.getByRole('option', { name: 'Current choice unavailable' })).toBeTruthy();
  });
  const tab = SURF.options!.tabs[1]!;
  it('shows pending, then the confirmed value', async () => {
    let done: (v: boolean) => void = () => undefined;
    const change = vi.fn(() => new Promise<boolean>((r) => { done = r; }));
    const { rerender } = render(<ControlsTab tab={tab} confirmed={{ caps: false }} change={change} />);
    fireEvent.click(screen.getByLabelText('Captions'));
    expect(screen.getByTestId('host-control').dataset['state']).toBe('pending');
    expect(change).toHaveBeenCalledWith('caps', true);
    await act(async () => { done(true); });
    rerender(<ControlsTab tab={tab} confirmed={{ caps: true }} change={change} />);
    expect(screen.getByTestId('host-control').dataset['state']).toBe('confirmed');
    expect((screen.getByLabelText('Captions') as HTMLInputElement).checked).toBe(true);
  });
  it('reverts to the confirmed value when the plugin refuses', async () => {
    const change = vi.fn(async () => false);
    render(<ControlsTab tab={tab} confirmed={{ caps: false }} change={change} />);
    await act(async () => { fireEvent.click(screen.getByLabelText('Captions')); });
    expect(screen.getByTestId('host-control').dataset['state']).toBe('reverted');
    expect((screen.getByLabelText('Captions') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('Not changed')).toBeTruthy();
  });
});

describe('HostPanel', () => {
  it('wide: Run and the plugin tabs, then × removes the group', () => {
    wide(false);
    render(<HostPanel runTab={<p>run body</p>} ribbon={<span>ribbon</span>} />);
    // The run's details alone are no choice of tabs: no strip until a plugin's options join them.
    expect(screen.queryAllByTestId('host-panel-tab')).toHaveLength(0);
    act(() => { useHostPanel.getState().openGroup(group(SURF)); });
    const tabs = screen.getAllByTestId('host-panel-tab');
    expect(tabs.map((t) => `${t.dataset['group']}:${t.dataset['tab']}`)).toEqual(['run:run', 'plugin:parts', 'plugin:look']);
    // A v1 group mounts no options frame: its plugin tab says it opens full screen.
    expect(screen.getByTestId('host-panel-v1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('host-panel-close'));
    expect(screen.queryAllByTestId('host-panel-tab')).toHaveLength(0);
    expect(screen.getByText('run body')).toBeTruthy();
  });
  it('a protocol-1 pane-only plugin (no full screen) gets its pane as the Options frame, not a dead end (codex fu r4)', () => {
    wide(false);
    render(<HostPanel runTab={<p>run body</p>} ribbon={<span>ribbon</span>} />);
    const paneOnly: Surfaces = { card: { interactive: false, aspect: '16:9', actions: [] }, options: { tabs: [{ id: 'editor', label: 'Editor', render: 'plugin' }] }, full: null };
    act(() => { useHostPanel.getState().openGroup(group(paneOnly)); });
    expect(screen.queryByTestId('host-panel-v1')).toBeNull();
    const frame = screen.getByTestId('host-panel-frame');
    expect(frame.hidden).toBe(false);
    // Run shown: the same frame stays mounted, hidden (codex fu r5 P2).
    act(() => { useHostPanel.getState().setTab(RUN_TAB); });
    expect(screen.getByTestId('host-panel-frame')).toBe(frame);
    expect(frame.hidden).toBe(true);
  });
  it('below 1200 px it is the ribbon, which opens the panel', () => {
    wide(true);
    render(<HostPanel runTab={<p>run body</p>} ribbon={<span>ribbon line</span>} />);
    expect(screen.queryByTestId('host-panel')).toBeNull();
    fireEvent.click(screen.getByTestId('host-panel-ribbon'));
    expect(screen.getByTestId('host-panel').dataset['narrow']).toBe('true');
  });
});

describe('the shared editor rail', () => {
  it('puts Chat first, gives two direct panels distinct icons and exposes each name on focus', () => {
    wide(false);
    const g = group(SURF);
    vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'versions', 'checks']);
    render(<HostPanel editorChat={<p>Editor chat</p>} runTab={<p>About this conversation</p>} tabLabel="Intelligence" />);
    act(() => { useHostPanel.getState().openGroup(g, CHAT_TAB); });
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(['Chat', 'Intelligence', 'Parts', 'Look', 'Properties']);
    expect(new Set(tabs.map(t => t.querySelector('svg')?.outerHTML)).size).toBe(5);
    expect(screen.getByText('Editor chat')).toBeVisible();
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowDown' });
    expect(screen.getByText('About this conversation')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Intelligence' })).toBeVisible();
    expect(tabs[1]).toHaveFocus();
    expect(document.querySelector('.wk-panel-rail-tip')).toHaveTextContent('Intelligence');
    fireEvent.keyDown(tabs[1]!, { key: 'End' });
    expect(screen.getByRole('button', { name: 'Versions' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    fireEvent.keyDown(tabs[4]!, { key: 'ArrowDown' });
    expect(tabs[0]).toHaveFocus();
    expect(screen.getByText('Editor chat')).toBeVisible();
  });
  it('keeps five plugin panels keyboard accessible in Customize with independent Properties state', () => {
    wide(false);
    const names = ['Outline', 'Milestones', 'Owners', 'Costs', 'Sources'];
    const g = group({ ...SURF, options: { tabs: names.map((label, i) => ({ id: 'custom-' + i, label, render: 'plugin' })) } }, 2);
    vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'versions', 'checks']);
    render(<HostPanel editorChat={<p>Editor chat</p>} runTab={<p>About this conversation</p>} tabLabel="Intelligence" />);
    act(() => { useHostPanel.getState().openGroup(g, CHAT_TAB); });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Chat', 'Intelligence', 'Customize', 'Properties']);
    const customize = screen.getByRole('tab', { name: 'Customize' });
    fireEvent.click(customize);
    const frame = screen.getByTestId('host-panel-frame').querySelector('iframe')!;
    const windowBefore = frame.contentWindow;
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(names);
    for (const [i, name] of names.entries()) {
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
      const active = screen.getByRole('button', { name });
      expect(active).toHaveFocus();
      expect(active).toHaveAttribute('aria-expanded', 'true');
      expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'custom-' + i });
      expect(customize).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('region', { name })).toContainElement(frame);
      expect(frame.contentWindow).toBe(windowBefore);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    fireEvent.click(screen.getByRole('button', { name: 'Versions' }));
    fireEvent.click(customize);
    expect(screen.getByRole('button', { name: 'Sources' })).toHaveAttribute('aria-expanded', 'false');
    expect(frame).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getByRole('button', { name: 'Versions' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps a plugin’s declared ids and labels, and gives one look tab a panel of its own', () => {
    const tabs = ['chapters', 'sheets', 'captions'].map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1), render: 'plugin' }));
    const parsed = parseSurfaces({ card: { interactive: true }, options: { tabs: [...tabs, { id: 'theme', label: 'Theme', render: 'plugin' }] } });
    if (!parsed.ok) throw new Error(parsed.reason);
    const layout = panelLayout(group(parsed.value, 2));
    expect(layout.customize.map(t => t.id)).toEqual(['chapters', 'sheets', 'captions']);
    expect(layout.direct.map(t => [t.id, t.label])).toEqual([['theme', 'Style']]);
    expect(parsed.value.options!.tabs[3]!.label).toBe('Theme');
    const both = group({ ...SURF, options: { tabs: [...parsed.value.options!.tabs, { id: 'style', label: 'Colors', render: 'plugin' }] } }, 2);
    expect(panelLayout(both).direct.map(t => t.id)).toEqual(['style']);
    expect(panelLayout(both).customize.map(t => t.id)).toEqual(['chapters', 'sheets', 'captions', 'theme']);
  });
  it('routes the actual Video declaration through one live port while Captions and Style retain their own drafts', async () => {
    wide(false);
    const parsed = parseSurfaces(videoSurfaces);
    if (!parsed.ok) throw new Error(parsed.reason);
    const g = group(parsed.value, 2);
    g.editor = { ...g.editor, id: 'wicked-video', title: 'Video', first_party: true };
    const original = JSON.stringify(g.surfaces);
    render(<HostPanel editorChat={<p>Video chat</p>} runTab={<p>Job details</p>} tabLabel="Intelligence" />);
    act(() => { useHostPanel.getState().openGroup(g, CHAT_TAB); });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Chat', 'Intelligence', 'Customize', 'Style']);
    const frame = screen.getByTestId('host-panel-frame').querySelector('iframe')!;
    const source = frame.contentWindow!;
    const protocol = { p: 'wicked.editor', v: 1 };
    let port!: MessagePort;
    const ready = vi.spyOn(source, 'postMessage').mockImplementation(((_m: unknown, _o: unknown, tr?: Transferable[]) => {
      port = tr![0] as MessagePort;
    }) as never);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        source, data: { ...protocol, type: 'plugin.ready', payload: {
          editor: g.editor.id, version: g.editor.version, protocol: [2], surfaces: videoSurfaces,
        } },
      }));
    });
    const messages: { type: string; id?: string; payload: Record<string, unknown> }[] = [];
    port.onmessage = event => messages.push(event.data);
    try {
      const customize = screen.getByRole('tab', { name: 'Customize' });
      fireEvent.click(customize);
      expect(screen.getByRole('heading', { name: 'Customize' })).toBeVisible();
      expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Chapters', 'Review', 'Captions']);
      const section = (label: string) => screen.getByRole('button', { name: label });
      const last = (type: string) => messages.filter(m => m.type === type).at(-1);
      for (const [label, id] of [['Chapters', 'chapters'], ['Review', 'sheets']] as const) {
        fireEvent.click(section(label));
        expect(section(label)).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('region', { name: label })).toContainElement(frame);
        expect(frame.contentWindow).toBe(source);
        await vi.waitFor(() => expect(last('host.tab')?.payload).toEqual({ tab: id }));
      }
      fireEvent.click(section('Captions'));
      expect(frame).not.toBeVisible();
      const captions = screen.getByRole('checkbox', { name: 'Captions' });
      fireEvent.click(captions);
      await vi.waitFor(() => expect(last('options.changed')?.payload).toEqual({ tab: 'captions', id: 'on', value: true }));
      const pending = last('options.changed')!;
      fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
      expect(screen.getByText('Video chat')).toBeVisible();
      expect(screen.queryByRole('heading', { name: 'Chat' })).toBeNull();
      expect(captions).not.toBeVisible();
      expect(frame.contentWindow).toBe(source);
      fireEvent.click(screen.getByRole('tab', { name: 'Style' }));
      expect(screen.getByTestId('host-panel')).toHaveAttribute('data-current', 'plugin');
      expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'theme' });
      expect(screen.getByRole('heading', { name: 'Style' })).toBeVisible();
      const title = screen.getByRole('textbox', { name: 'Title' });
      expect(title).toBeVisible();
      fireEvent.change(title, { target: { value: 'Weekly total' } });
      fireEvent.keyDown(title, { key: 'Enter' });
      await vi.waitFor(() => expect(last('options.changed')?.payload).toEqual({ tab: 'theme', id: 'titletext', value: 'Weekly total' }));
      const titlePending = last('options.changed')!;
      fireEvent.click(customize);
      expect(section('Captions')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('checkbox', { name: 'Captions' })).toBe(captions);
      expect(captions).toBeChecked();
      expect(captions.closest('[data-state]')).toHaveAttribute('data-state', 'pending');
      await act(async () => {
        port.postMessage({ ...protocol, re: pending.id, ok: true, payload: { applied: true, rev: 1, values: { on: true } } });
        await new Promise(resolve => setTimeout(resolve, 10));
      });
      await vi.waitFor(() => expect(captions.closest('[data-state]')).toHaveAttribute('data-state', 'confirmed'));
      fireEvent.click(screen.getByRole('tab', { name: 'Style' }));
      expect(screen.getByRole('textbox', { name: 'Title' })).toBe(title);
      expect(title).toHaveValue('Weekly total');
      expect(title.closest('[data-state]')).toHaveAttribute('data-state', 'pending');
      await act(async () => {
        port.postMessage({ ...protocol, re: titlePending.id, ok: true, payload: { applied: true, rev: 1, values: { titletext: 'Weekly total' } } });
        await new Promise(resolve => setTimeout(resolve, 10));
      });
      await vi.waitFor(() => expect(title.closest('[data-state]')).toHaveAttribute('data-state', 'confirmed'));
      fireEvent.click(customize);
      fireEvent.click(section('Chapters'));
      await vi.waitFor(() => expect(last('host.tab')?.payload).toEqual({ tab: 'chapters' }));
      expect(screen.getByTestId('host-panel-frame').querySelector('iframe')).toBe(frame);
      expect(frame.contentWindow).toBe(source);
      expect(ready).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(g.surfaces)).toBe(original);
    } finally { port.close(); }
  });

  it.each([true, false])('keeps an expanded editor usable while folded, compact = %s', compact => {
    wide(compact);
    const g = group({ ...SURF, full: null, options: { tabs: [{ id: 'notes', label: 'Notes', render: 'plugin' }] } });
    render(<HostPanel editorChat={<p>Editor chat</p>} runTab={<p>Conversation facts</p>} tabLabel="Intelligence" />);
    act(() => {
      useHostChrome.getState().enterFull(g.binding.artifactKey);
      useHostPanel.getState().openGroup(g, CHAT_TAB);
      setOptionsOverFull(g.key);
    });
    const panel = screen.getByTestId('host-panel');
    const tabs = screen.getByRole('tablist');
    expect(tabs).toHaveAttribute('aria-orientation', compact ? 'horizontal' : 'vertical');
    const fold = screen.getByTestId('host-panel-fold');
    const frame = screen.getByTestId('host-panel-frame');
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(fold);
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveAttribute('data-collapsed', 'true');
    expect(screen.getByText('Editor chat')).not.toBeVisible();
    expect(screen.getByRole('tab', { name: 'Chat' })).toBeVisible();
    expect(screen.queryByTestId('host-panel-ribbon')).toBeNull();
    fireEvent.click(tabs);
    expect(screen.getByText('Editor chat')).toBeVisible();
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(fold);
    const toggled = vi.fn();
    const stop = useHostPanel.subscribe((next, prev) => { if (next.folded !== prev.folded) toggled(next.folded); });
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'Notes' }).querySelector('svg')!);
      expect(toggled.mock.calls).toEqual([[false]]);
      expect(screen.getByTestId('host-panel-frame')).toBe(frame);
      expect(frame).toBeVisible();
      fireEvent.click(fold);
      fireEvent.click(panel);
      expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'notes' });
      expect(frame).toBeVisible();
      fireEvent.click(fold);
      fireEvent.keyDown(fold, { key: 'Escape' });
      expect(useHostPanel.getState().group).toBeNull();
      expect(useHostChrome.getState().full).toBe(g.binding.artifactKey);
    } finally { stop(); }
  });
  it('keeps a plugin-supplied Chat label separate from the host conversation', () => {
    wide(false);
    const g = group({ ...SURF, options: { tabs: [{ id: 'chat', label: 'Chat', render: 'plugin' }] } });
    render(<HostPanel editorChat={<p>Scoped chat</p>} />);
    act(() => { useHostPanel.getState().openGroup(g, CHAT_TAB); });
    fireEvent.click(screen.getByRole('tab', { name: 'Chat · Sample' }));
    expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'chat' });
    expect(screen.queryByText('Scoped chat')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    expect(screen.getByText('Scoped chat')).toBeVisible();
  });
});

describe('FullShell', () => {
  it('keeps the frame in the same node open and closed (the iframe never re-parents)', () => {
    const onExit = vi.fn();
    const { rerender } = render(<FullShell open={false} tag="Sample" title="T" onExit={onExit}><div data-testid="frame" /></FullShell>);
    const node = screen.getByTestId('frame');
    rerender(<FullShell open tag="Sample" title="T" onExit={onExit} modes={['simple', 'advanced']} mode="simple" chat={<p>chat</p>}><div data-testid="frame" /></FullShell>);
    expect(screen.getByTestId('frame')).toBe(node);
    rerender(<FullShell open={false} tag="Sample" title="T" onExit={onExit}><div data-testid="frame" /></FullShell>);
    expect(screen.getByTestId('frame')).toBe(node);
  });
  it('Simple/Advanced only when declared; Chat only with a drawer; Esc exits', () => {
    const onExit = vi.fn(); const onMode = vi.fn();
    const { rerender } = render(<FullShell open tag="Sample" title="T" onExit={onExit}><div /></FullShell>);
    expect(screen.queryAllByTestId('full-shell-mode')).toHaveLength(0);
    expect(screen.queryByTestId('full-shell-chat')).toBeNull();
    rerender(<FullShell open tag="Sample" title="T" onExit={onExit} modes={['simple', 'advanced']} mode="simple" onMode={onMode} chat={<p>the thread</p>}><div /></FullShell>);
    fireEvent.click(screen.getAllByTestId('full-shell-mode')[1]!);
    expect(onMode).toHaveBeenCalledWith('advanced');
    expect(screen.queryByTestId('full-shell-drawer')).toBeNull();
    fireEvent.click(screen.getByTestId('full-shell-chat'));
    expect(screen.getByTestId('full-shell-drawer').textContent).toContain('the thread');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onExit).toHaveBeenCalled();
  });
});

describe('composer bridge (ev2-ports follow-ups)', () => {
  it('elements and chapters both become about: chips in the host words', async () => {
    const { chipsToComposer } = await import('../src/components/editorHost/composerBridge.js');
    const { useComposerChips } = await import('../src/store/composerChips.js');
    chipsToComposer({ artifactKey: 'k', title: 'T', kind: 'demo-video', source: 'fake', projectId: 'p', docId: 'd', composerKey: 'ck' }, [
      { anchor: { kind: 'element', id: 'hero' }, label: 'the hero heading' },
      { anchor: { kind: 'chapter', id: 'c2' }, label: 'Enter the bill' },
    ]);
    const chips = JSON.stringify(useComposerChips.getState());
    expect(chips).toContain('el:d/hero');
    expect(chips).toContain('ch:d/c2');
    expect(chips).toContain('Enter the bill');
  });
  it('without a plugin group the panel is headed Details, with no one-tab strip (one name for one panel)', () => {
    wide(false);
    render(<HostPanel runTab={<p>run body</p>} ribbon={<span>r</span>} />);
    expect(screen.getByTestId('host-panel-heading')).toHaveTextContent('Details');
    expect(screen.queryAllByTestId('host-panel-tab')).toHaveLength(0);
    act(() => { useHostPanel.getState().openGroup(group(SURF)); });
    expect(screen.getAllByTestId('host-panel-tab')[0]).toHaveTextContent('Details');
  });
});

describe('a colour control shows the colour it holds', () => {
  it('converts #rgb and rgb() (the studio skin resolved to plain colours), never black for a real colour', () => {
    expect(swatchHex('#1A2B3C')).toBe('#1a2b3c');
    expect(swatchHex('#abc')).toBe('#aabbcc');
    expect(swatchHex('rgb(17, 24, 39)')).toBe('#111827');
    expect(swatchHex('rgba(255,255,255,0.5)')).toBe('#ffffff');
    expect(swatchHex('rgb(17 24 39 / 50%)')).toBe('#111827');
    expect(swatchHex('rgb(100%, 0%, 0%)')).toBe('#ff0000');
    expect(swatchHex('rgb(17.5, 24, 39)')).toBe('#121827');
    expect(swatchHex('rgb(.5, 24, 39)')).toBe('#011827');
    expect(swatchHex('rgb(50%, 50%, 50%)')).toBe('#808080');
    expect(swatchHex('rgb(300, -1, 39)')).toBe('#000000'); // a minus sign is not a colour
    expect(swatchHex('var(--x)')).toBe('#000000');
    expect(swatchHex(undefined)).toBe('#000000');
  });
});

describe('compact options navigation', () => {
  it('opens Notes first for the original Slides bundle and preserves custom and third-party tabs', () => {
    wide(false);
    const g = group({ ...SURF, options: { tabs: [
      { id: 'style', label: 'Style', render: 'plugin' },
      { id: 'notes', label: 'Speaker notes', render: 'plugin' },
    ] } }, 2);
    g.editor = { ...g.editor, id: 'wicked-deck' };
    expect(firstTabOf(g)).toEqual({ owner: 'plugin', id: 'style' });
    g.editor = { ...g.editor, first_party: true };
    const original = JSON.stringify(g.surfaces);
    expect(firstTabOf(g)).toEqual({ owner: 'plugin', id: 'notes' });
    render(<HostPanel runTab={<p>Conversation information</p>} tabLabel="Intelligence" detailsLabel="Chat intelligence" />);
    act(() => { useHostPanel.getState().openGroup(g); });
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Intelligence', 'Notes', 'Style']);
    expect(screen.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Notes' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Style' }));
    expect(screen.queryByRole('heading', { name: 'Style' })).toBeNull();
    expect(JSON.stringify(g.surfaces)).toBe(original);
    const custom = group({ ...SURF, options: { tabs: [
      { id: 'style', label: 'Theme', render: 'plugin' },
      { id: 'notes', label: 'Speaker notes', render: 'plugin' },
    ] } }, 2);
    expect(firstTabOf({ ...custom, editor: g.editor })).toEqual({ owner: 'plugin', id: 'style' });
  });

  it('opens Properties with disclosure buttons and remembers the last section for this artifact', () => {
    wide(false);
    const g = group(SURF);
    vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'versions', 'checks']);
    render(<HostPanel runTab={<p>Conversation information</p>} detailsLabel="Chat intelligence" tabLabel="Intelligence" />);
    act(() => { useHostPanel.getState().openGroup(g); });
    const names = () => screen.getAllByRole('tab').map(t => t.textContent);
    expect(names()).toEqual(['Intelligence', 'Parts', 'Look', 'Properties']);
    const parts = screen.getByRole('tab', { name: 'Parts' });
    fireEvent.keyDown(parts, { key: 'End' });
    const properties = screen.getByRole('tab', { name: 'Properties' });
    expect(properties).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Properties' })).toBeVisible();
    expect(properties).toHaveAttribute('aria-selected', 'true');
    expect(names()).toEqual(['Intelligence', 'Parts', 'Look', 'Properties']);
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getAllByRole('tab').filter(t => t.tabIndex === 0)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Review' })).toBeNull();
    const versions = screen.getByRole('button', { name: 'Versions' });
    const checks = screen.getByRole('button', { name: 'Checks' });
    expect(versions).toHaveAttribute('aria-expanded', 'false');
    expect(checks).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
    fireEvent.keyDown(versions, { key: 'ArrowDown' });
    expect(checks).toHaveFocus();
    expect(checks).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(checks);
    expect(useHostPanel.getState().tab).toEqual({ owner: 'host', id: 'checks' });
    expect(checks).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('host-panel-hosttab')).toHaveAttribute('data-tab', 'checks');
    expect(document.getElementById(checks.getAttribute('aria-controls')!)).toBeVisible();
    expect(document.getElementById(versions.getAttribute('aria-controls')!)).not.toBeVisible();
    fireEvent.click(parts);
    expect(screen.queryByRole('button', { name: 'Checks' })).toBeNull();
    fireEvent.click(properties);
    const again = screen.getByRole('button', { name: 'Checks' });
    expect(again).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('host-panel')).toHaveAccessibleName('Chat intelligence');
    fireEvent.click(again);
    expect(again).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
    fireEvent.click(parts);
    fireEvent.click(properties);
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'false');
    act(() => { useHostPanel.getState().setTab({ owner: 'host', id: 'checks' }); });
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Versions' }));
    expect(screen.getByRole('button', { name: 'Versions' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('host-panel-hosttab')).toHaveAttribute('data-tab', 'versions');
    fireEvent.keyDown(properties, { key: 'Home' });
    expect(useHostPanel.getState().tab.owner).toBe('run');
    expect(screen.getByText('Conversation information')).toBeVisible();
  });
  it('opens an explicit host target, keeps the frame alive and forgets section state for another artifact', () => {
    wide(true);
    const paneOnly: Surfaces = { ...SURF, full: null, options: { tabs: [{ id: 'properties', label: 'Inspect', render: 'plugin' }] } };
    const one = group(paneOnly);
    const two = { ...group(paneOnly), key: groupKey('acme-v2', 'k2') };
    vi.spyOn(one.adapter, 'capabilities').mockReturnValue(['read', 'versions', 'checks']);
    vi.spyOn(two.adapter, 'capabilities').mockReturnValue(['read', 'versions', 'checks']);
    render(<HostPanel />);
    act(() => { useHostPanel.getState().openGroup(one, { owner: 'host', id: 'checks' }); });
    const frame = screen.getByTestId('host-panel-frame');
    expect(frame.hidden).toBe(true);
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Inspect' }));
    expect(screen.getByTestId('host-panel-frame')).toBe(frame);
    expect(frame.hidden).toBe(false);
    expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'properties' });
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'true');
    act(() => { useHostPanel.getState().openGroup(two); });
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
  });
  it('shows the available host sections directly when no other tab exists', () => {
    wide(false);
    const g = group({ ...SURF, options: null });
    vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'checks', 'versions']);
    render(<HostPanel />);
    act(() => { useHostPanel.getState().openGroup(g, { owner: 'host', id: 'checks' }); });
    expect(screen.queryByRole('tablist')).toBeNull();
    const checks = screen.getByRole('button', { name: 'Checks' });
    const versions = screen.getByRole('button', { name: 'Versions' });
    expect(checks).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(checks, { key: 'Home' });
    expect(versions).toHaveFocus();
    fireEvent.keyDown(versions, { key: 'ArrowUp' });
    expect(checks).toHaveFocus();
    fireEvent.keyDown(checks, { key: 'ArrowDown' });
    expect(versions).toHaveFocus();
    fireEvent.keyDown(versions, { key: 'End' });
    expect(checks).toHaveFocus();
    expect(checks).toHaveAttribute('aria-expanded', 'true');
  });
  it('shows all three earned controls and stops rendering a section when the capability is withdrawn', () => {
    wide(false);
    const g = group(SURF);
    const caps = vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'review', 'versions', 'checks']);
    const view = render(<HostPanel />);
    act(() => { useHostPanel.getState().openGroup(g); });
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Review', 'Versions', 'Checks']);
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Checks' }));
    expect(screen.getByTestId('host-panel-hosttab')).toHaveAttribute('data-tab', 'checks');
    caps.mockReturnValue(['read', 'review', 'versions']);
    view.rerender(<HostPanel />);
    expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'parts' });
    fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['Review', 'Versions']);
    expect(screen.queryByTestId('host-panel-hosttab')).toBeNull();
  });
  it('keeps an isolated capability direct and separates plugin and host IDs', () => {
    wide(false);
    const g = group({ ...SURF, options: { tabs: [{ id: 'checks', label: 'Inspect', render: 'plugin' }] } });
    vi.spyOn(g.adapter, 'capabilities').mockReturnValue(['read', 'checks']);
    render(<HostPanel />);
    act(() => { useHostPanel.getState().openGroup(g); });
    expect(screen.queryByRole('tab', { name: 'Properties' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    expect(useHostPanel.getState().tab).toEqual({ owner: 'host', id: 'checks' });
    fireEvent.click(screen.getByRole('tab', { name: 'Inspect' }));
    expect(useHostPanel.getState().tab).toEqual({ owner: 'plugin', id: 'checks' });
  });
});
