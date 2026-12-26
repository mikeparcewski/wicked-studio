import { menuOwnsEscape } from '../../hooks/useDismissable.js';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorHost } from '../../editors/host.js';
import {
  PANEL_RIBBON_BELOW_PX, RUN_TAB, CHAT_TAB, useGroupShown, firstTabOf, hostTabsFor, panelLayout, joinGroup, relay, replayGroupSelection, sameTab, tabFootersFor, useHostChrome, useHostPanel,
  type HostPanelProps, type HostTabContext, type OptionsGroup, type PanelTab,
} from '../../editors/hostApi.js';
import {
  Blocks, BookOpen, Brush, Captions, FileText, Files, History, Info, Layers, LayoutGrid, ListChecks,
  ListTree, ListVideo, MessageCircle, NotebookPen, Palette, PanelTop, ShieldCheck, SlidersHorizontal, StickyNote,
  Wrench, X, type LucideIcon,
} from 'lucide-react';
import { PanelRail, railBackground, type RailPanel } from '../ui/PanelRail.js';
import { readThemeTokens } from '../../editors/theme.js';
import { chipsToComposer, forwardedKey, typedToComposer } from './composerBridge.js';
import { isPresenting, setAdvisoryNotes, useOptionsOverFull, usePresenting } from '../../store/editors.js';
import { focusFullOptions } from './FullShell.js';
import type { Control, OptionsTab } from '../../editors/surfaces.js';

/**
 * THE HOST PANEL (run page option B; DES-EDITOR-PLUGIN-CONTRACT-001 §7.2; HOST-API §5): one right panel, 400 css px.
 * Run is the host's base tab. Options adds the plugin's tabs and the controls its adapter earns. Multiple host
 * controls fold inside Properties. One plugin group at a time; × removes it. Below 1200 css px it is a one-line
 * ribbon that opens the panel over the page.
 */

/** Below {@link PANEL_RIBBON_BELOW_PX}: the panel is an overlay (and a page toggle opens that). */
export function useNarrow(): boolean {
  const q = `(max-width: ${PANEL_RIBBON_BELOW_PX - 1}px)`;
  const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const m = matchMedia(q);
    const on = (): void => setNarrow(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, [q]);
  return narrow;
}

function optionLabel(label: string, group: OptionsGroup): string {
  return ['chat', 'intelligence', 'properties', 'customize'].includes(label.toLowerCase())
    ? `${label} · ${group.editor.title}` : label;
}

/** The native Chat, document styling and slide note controls already identify themselves. */
function panelHeading(group: OptionsGroup | null, tab: PanelTab, details: string): string | null {
  if (!group || tab.owner === 'chat') return null;
  if (tab.owner === 'run') return details;
  if (tab.owner === 'host') return hostTabsFor(group.adapter).length > 1 ? 'Properties' : null;
  const { direct, customize } = panelLayout(group);
  if (customize.some(t => t.id === tab.id)) return 'Customize';
  const option = direct.find(t => t.id === tab.id);
  if (!option) return null;
  const { editor } = group;
  if (editor.first_party && option.render === 'plugin' && (
    (option.id === 'style' && ['wicked-deck', 'wicked-page', 'wicked-doc'].includes(editor.id)) ||
    (editor.id === 'wicked-deck' && option.id === 'notes')
  )) return null;
  return optionLabel(option.label, group);
}

export function HostPanel({ runTab, editorChat, ribbon, edgeHandle, onToggle, tabLabel, detailsLabel = 'Details' }: HostPanelProps): React.ReactElement {
  const { group, tab, folded, setTab, closeGroup, setFolded } = useHostPanel();
  // A closed accordion is local to that navigation. A fresh host request can reveal the same
  // section again, even if its id matches the last one the operator closed.
  const [closed, setClosed] = useState<Partial<Record<'host' | 'plugin', PanelTab>>>({});
  const collapse = (target: PanelTab): void => {
    if (target.owner === 'host' || target.owner === 'plugin') setClosed(prev => ({ ...prev, [target.owner]: target }));
  };
  const sectionClosed = (tab.owner === 'host' || tab.owner === 'plugin') && closed[tab.owner] === tab;
  const narrow = useNarrow();
  // The overlay (below 1200 px) is the store's, so a page's own toggle (the session's Details) reads and sets it too.
  const overlay = useHostPanel((s) => s.overlay);
  const setOverlay = useHostPanel((s) => s.setOverlay);
  // A newly opened group shows the panel, also on a narrow screen.
  useEffect(() => { if (group !== null && useHostChrome.getState().full !== group.binding.artifactKey) setOverlay(true); }, [group, setOverlay]);
  // The overlay is this panel's while it is mounted: leaving the page leaves it closed for the next one.
  useEffect(() => () => setOverlay(false), [setOverlay]);
  // A card's Options on an open group reveals the panel again, also as the overlay (codex h2-r12 P3).
  const revealed = useHostPanel((s) => s.revealed);
  useEffect(() => { if (revealed > 0 && useHostChrome.getState().full === null) setOverlay(true); }, [revealed, setOverlay]);

  // Folded or narrow, the panel is the ribbon — but its subtree stays mounted (hidden), so the group's options
  // instance and its confirmed values live as long as the group (codex h2b-r1 P2).
  // plugins-complete G24: a card's Options pressed in its full screen opens over that full screen (the panel beside the
  // page sits under it), at the right edge, at every width — never the ribbon; × or Esc closes it back to the full screen.
  const fullKey = useHostChrome((s) => s.full);
  const overKey = useOptionsOverFull((s) => s.group);
  const overFull = group !== null && fullKey !== null && group.binding.artifactKey === fullKey && overKey === group.key;
  // While this group's artifact is presented in full screen the panel (its Notes, Style, Run, ribbon and handles) is not
  // displayed. Only display is touched: folded, overlay, tab and open sections stay as they were, so the panel comes back
  // exactly as it was left (also if the person folded or unfolded it meanwhile).
  const groupPresenting = usePresenting((s) => group !== null && isPresenting(s, group.key));
  const presenting = group !== null && fullKey !== null && group.binding.artifactKey === fullKey && groupPresenting;
  const hasChat = group !== null && editorChat != null;
  const heading = panelHeading(group, tab, tabLabel ?? detailsLabel);
  const body = useRef<HTMLDivElement | null>(null);
  // A long list scrolled in one panel must leave the next panel's title visible.
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0; }, [group?.key, heading, tab.owner]);
  useEffect(() => {
    if (tab.owner === 'chat' && !hasChat) setTab(runTab !== undefined || group === null ? RUN_TAB : firstTabOf(group));
  }, [hasChat, group, runTab, tab, setTab]);
  const floating = narrow && !overFull;
  const collapsed = floating ? !overlay : folded;
  // A full editor or a wide inline placement retains its icon strip. A narrow, inline
  // panel returns to the existing edge handle so the conversation gets its space back.
  const showHandle = collapsed && (group === null || floating);
  // Opened (or shown again) over the full screen, the keyboard moves into the options, so the next Esc is theirs.
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (overFull && !useHostPanel.getState().folded) closeRef.current?.focus({ preventScroll: true });
  }, [overFull, group?.key, revealed]);
  const close = (): void => {
    closeGroup();
    if (overFull) queueMicrotask(focusFullOptions);
    else if (narrow) setOverlay(false);
  };
  // The edge handle and the panel's close hand the keyboard focus to each other, so it never drops to the page.
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const foldRef = useRef<HTMLButtonElement | null>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (collapsed ? handleRef.current : foldRef.current)?.focus();
  }, [collapsed]);
  const togglePanel = (): void => {
    moveFocus.current = edgeHandle !== undefined && (group === null || floating);
    if (floating) setOverlay(!overlay);
    else {
      setFolded(!folded);
      if (!overFull) onToggle?.(folded);
    }
  };
  return (
    <>
      {showHandle && !presenting && edgeHandle !== undefined && (
        <button ref={handleRef} type="button" data-testid="run-details-handle" aria-label={edgeHandle} title={edgeHandle}
          aria-controls="run-details-panel" aria-expanded={false} data-narrow={narrow ? 'true' : 'false'}
          className={`wk-hpanel-handle${narrow ? ' wk-hpanel-handle--overlay' : ''}`}
          onClick={() => { moveFocus.current = true; if (narrow) setOverlay(true); else { setFolded(false); onToggle?.(true); } }}>
          <span aria-hidden className="wk-hpanel-handle-icon">⟨</span>
          <span aria-hidden className="wk-hpanel-handle-label">{detailsLabel}</span>
        </button>
      )}
      {showHandle && !presenting && edgeHandle === undefined && (
        <button type="button" data-testid="host-panel-ribbon" data-folded={narrow ? 'false' : 'true'}
          className={narrow ? 'wk-hpanel-ribbon' : 'wk-hpanel-ribbon wk-hpanel-ribbon--side'}
          onClick={() => { if (narrow) setOverlay(true); else setFolded(false); }} aria-label="Show the panel">
          {ribbon ?? (group !== null ? `${group.editor.title} options` : 'Options')}
        </button>
      )}
    <aside id="run-details-panel" data-testid={showHandle ? undefined : 'host-panel'} hidden={showHandle || presenting} data-presenting={presenting ? 'true' : undefined}
      data-current={tab.owner} data-narrow={narrow} data-over-full={overFull ? 'true' : undefined} data-collapsed={collapsed}
      aria-label={detailsLabel === 'Details' ? 'Run and options' : detailsLabel}
      className={`wk-hpanel${narrow ? ' wk-hpanel--overlay' : ''}${overFull ? ' wk-hpanel--overfull' : ''}${group ? ' wk-hpanel--rail' : ''}`}
      onClick={event => { if (collapsed && !showHandle && railBackground(event)) togglePanel(); }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || menuOwnsEscape(e.nativeEvent) || e.defaultPrevented) return;
        // Over a full screen, Esc closes these options (not the full screen under them) and gives the focus back to
        // the full screen's Options.
        if (overFull) { e.preventDefault(); close(); return; }
        // Over the page (below 1200 px), Esc closes the run page's panel back to its handle.
        if (narrow && edgeHandle !== undefined) { moveFocus.current = true; setOverlay(false); }
      }}>
      {group === null ? (
        <div className="wk-hpanel-head">
          {runTab !== undefined && <span data-testid="host-panel-heading" className="wk-hpanel-heading">{detailsLabel}</span>}
          <span className="wk-hpanel-gap" />
          <button ref={foldRef} type="button" data-testid="host-panel-fold" aria-label={edgeHandle !== undefined ? 'Close the details' : 'Hide the panel'}
            title={edgeHandle !== undefined ? 'Close the details — the handle at the right edge opens them again' : undefined}
            className="wk-host-btn" onClick={togglePanel}>⟩</button>
        </div>
      ) : (
        <PanelTabs key={group.key} hasChat={hasChat} group={group} tab={tab} setTab={setTab} collapse={collapse}
          detailsLabel={runTab !== undefined ? tabLabel ?? detailsLabel : undefined}
          overFull={overFull} collapsed={collapsed} togglePanel={togglePanel} foldRef={foldRef}
          closeButton={<button ref={closeRef} type="button" data-testid="host-panel-close" className="wk-panel-rail-button"
            aria-label={`Close ${group.editor.title} options`} title="Close editor panel" onClick={close}><X size={17} aria-hidden /></button>} />
      )}
      <div ref={body} id="run-details-content" className="wk-hpanel-body" hidden={collapsed}>
        {heading && <h2 className="wk-panel-current">{heading}</h2>}
        {hasChat && tab.owner === 'chat' && editorChat}
        {runTab !== undefined && <div hidden={tab.owner !== 'run'} data-testid="host-panel-run">{runTab}</div>}
        {group !== null && <GroupBody key={group.key} group={group} tab={tab} closed={sectionClosed} collapse={collapse} withRun={runTab !== undefined} />}
      </div>
    </aside>
    </>
  );
}

// The host supplies icons for known option ids and a distinct fallback for each
// custom panel. No icon URLs or code from a manifest enter host chrome.
const OPTION_ICONS = new Map<string, LucideIcon>([
  ['notes', StickyNote], ['style', Palette], ['theme', Brush], ['chapters', ListVideo],
  ['captions', Captions], ['sheets', Files], ['coverage', ListChecks], ['parts', ListTree],
  ['editor', NotebookPen], ['outline', BookOpen], ['document', FileText],
]);
const CUSTOM_ICONS = [Blocks, Layers, PanelTop, LayoutGrid, Wrench];
const HOST_ICONS = { review: ShieldCheck, checks: ListChecks, versions: History };

function PanelTabs({ group, tab, setTab, collapse, detailsLabel, hasChat, overFull, collapsed, togglePanel, foldRef, closeButton }: {
  hasChat: boolean;
  group: OptionsGroup; tab: PanelTab; setTab: (t: PanelTab) => void;
  collapse: (t: PanelTab) => void; detailsLabel: string | undefined;
  overFull: boolean; collapsed: boolean; togglePanel: () => void;
  foldRef: React.Ref<HTMLButtonElement>; closeButton: React.ReactNode;
}): React.ReactElement {
  const controls = hostTabsFor(group.adapter);
  const { direct, customize } = panelLayout(group);
  const previousOption = useRef<Extract<PanelTab, { owner: 'plugin' }> | null>(null);
  const selectedOption = tab.owner === 'plugin' && customize.some(c => c.id === tab.id);
  useEffect(() => {
    if (tab.owner === 'plugin' && selectedOption) previousOption.current = tab;
  }, [tab, selectedOption]);
  const remembered = useRef<Extract<PanelTab, { owner: 'host' }> | null>(null);
  const allowed = tab.owner === 'host' && controls.some(c => c.id === tab.id);
  useEffect(() => {
    if (tab.owner !== 'host') return;
    if (allowed) remembered.current = tab;
    else setTab(firstTabOf(group));
  }, [tab, allowed, group, setTab]);

  const panels: RailPanel[] = [];
  function add(target: PanelTab, label: string, icon: LucideIcon, section?: 'customize' | 'properties'): void {
    const active = sameTab(target, tab);
    const owner = section ? 'section' : target.owner;
    const id = section ?? ('id' in target ? target.id : target.owner);
    panels.push({
      key: owner + ':' + id, label, icon, active, group: owner, tab: id, testId: 'host-panel-tab',
      select: () => {
        const previous = section === 'customize' ? previousOption.current : remembered.current;
        if (section && !active && target !== previous) collapse(target);
        setTab(target);
        if (collapsed) togglePanel();
      },
    });
  }
  if (hasChat) add(CHAT_TAB, 'Chat', MessageCircle);
  if (detailsLabel !== undefined) add(RUN_TAB, detailsLabel, Info);
  if (customize[0]) {
    const previous = tab.owner === 'plugin' && selectedOption ? tab : previousOption.current;
    const target = previous && customize.some(c => c.id === previous.id)
      ? previous : { owner: 'plugin' as const, id: customize[0].id };
    add(target, 'Customize', Wrench, 'customize');
  }
  for (const [index, option] of direct.entries()) {
    const label = optionLabel(option.label, group);
    add({ owner: 'plugin', id: option.id }, label, OPTION_ICONS.get(option.id) ?? CUSTOM_ICONS[index]!);
  }
  if (controls.length > 1) {
    const previous = tab.owner === 'host' ? tab : remembered.current;
    const target = previous && controls.some(c => c.id === previous.id)
      ? previous : { owner: 'host' as const, id: controls[0]!.id };
    add(target, 'Properties', SlidersHorizontal, 'properties');
  } else if (controls[0]) {
    const control = controls[0];
    add({ owner: 'host', id: control.id }, control.label, HOST_ICONS[control.id]);
  }
  return (
    <PanelRail panels={panels.length > 1 ? panels : []} name="Panel" bodyId="run-details-content"
      sheet={overFull ? 'responsive' : false} collapsed={collapsed} toggle={togglePanel} triggerTestId="host-panel-fold"
      toggleRef={foldRef} end={closeButton} />
  );
}

/**
 * One disclosure list for Customize and Properties. Keep the body in a fixed
 * React slot between two lists of headings. Moving or keying an iframe under a
 * different heading would give the plugin a fresh browsing context.
 */
function PanelSections<T extends { id: string; label: string }>({ owner, controls, open, choose, children }: {
  owner: 'plugin' | 'host'; controls: T[]; open: T | null; choose: (control: T) => void; children: React.ReactNode;
}): React.ReactElement {
  const prefix = useId();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const focusNext = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusNext.current !== null) buttons.current[focusNext.current]?.focus({ preventScroll: true });
    focusNext.current = null;
  }, [open]);
  function move(e: React.KeyboardEvent, i: number): void {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = controls.length;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1
      : e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i + n - 1) % n : null;
    if (next === null) return;
    e.preventDefault();
    buttons.current[next]?.focus();
  }
  const grouped = controls.length > 0;
  const selected = controls.findIndex(c => c.id === open?.id);
  const split = selected < 0 ? controls.length : selected + 1;
  const headings = controls.map((control, i) => {
    const { id, label } = control;
    const region = prefix + '-' + id;
    return (
      <section key={id} className="wk-rp-section" data-open={i === selected}>
        <h3 className="wk-rp-heading">
          <button type="button" className="wk-rp-toggle" id={region + '-heading'} ref={el => { buttons.current[i] = el; }}
            aria-expanded={i === selected} aria-controls={region} data-testid="host-panel-tab" data-group={owner} data-tab={id}
            onClick={e => { if (e.currentTarget === document.activeElement) focusNext.current = i; choose(control); }}
            onKeyDown={e => move(e, i)}>
            <span aria-hidden className="wk-rp-chevron" />{label}
          </button>
        </h3>
        {i !== selected && <div id={region} hidden />}
      </section>
    );
  });
  const region = open ? prefix + '-' + open.id : undefined;
  return (
    <div className={grouped ? 'wk-hpanel-properties' : 'wk-hpanel-flat'}>
      {headings.slice(0, split)}
      <div className={grouped ? 'wk-rp-body wk-hpanel-section-body' : 'wk-hpanel-flat'}
        id={region} role={region ? 'region' : undefined} aria-labelledby={region ? region + '-heading' : undefined}
        hidden={grouped && open === null}>
        {children}
      </div>
      {headings.slice(split)}
    </div>
  );
}

/** A group's one options instance stays mounted across plugin tabs and host sections. */
function GroupBody({ group, tab, closed, collapse, withRun }: {
  group: OptionsGroup; tab: PanelTab; closed: boolean; collapse: (t: PanelTab) => void; withRun: boolean;
}): React.ReactElement {
  const hostRef = useRef<EditorHost | null>(null);
  const [values, setValues] = useState<Record<string, Record<string, unknown>>>({});
  const [torn, setTorn] = useState<string | null>(null);
  const v2 = group.protocol >= 2;
  const originalDemo = group.binding.source === 'demo' && !group.binding.docId &&
    group.editor.first_party && group.editor.id === 'wicked-video';
  const { customize } = panelLayout(group);
  const custom = tab.owner === 'plugin' ? customize.find(t => t.id === tab.id) : undefined;
  const pluginTab = tab.owner === 'plugin' && !(closed && custom)
    ? group.surfaces.options?.tabs.find(t => t.id === tab.id) ?? null : null;
  const controls = tab.owner === 'host' ? hostTabsFor(group.adapter) : [];
  const hostTab = tab.owner === 'host' ? controls.find((h) => h.id === tab.id) ?? null : null;
  // A protocol-1 plugin with no full screen (sizes ['pane']): its pane is the Options tab's frame, the v1 mapping
  // (DES §4: pane -> a single options tab), not a dead end (codex fu r4 P2). Generic: from the declaration only.
  // Decided by the group's surfaces, not the tab shown: the frame stays mounted for the group's life (codex fu r5 P2).
  const v1Pane = !v2 && group.surfaces.full === null && (group.surfaces.options?.tabs.length ?? 0) > 0;
  const showFrame = (v2 && pluginTab?.render === 'plugin') || (v1Pane && pluginTab !== null);
  const firstPluginTab = group.surfaces.options?.tabs.find((t) => t.render === 'plugin')?.id;
  const [, setShownTick] = useState(0);
  // The card's shown version re-renders the host tabs (codex h2b-r3 P2).
  const shown = useGroupShown((st) => st.shown[group.key]);

  return (
    <>
      <PanelSections owner="plugin" controls={custom ? customize : []} open={closed ? null : custom ?? null}
        choose={control => {
          if (!closed && control.id === custom?.id) collapse(tab);
          else useHostPanel.getState().setTab({ owner: 'plugin', id: control.id });
        }}>
        {(v2 || v1Pane) && (
          <OptionsInstance group={group} hostRef={hostRef} visible={showFrame} withRun={withRun} initialTab={pluginTab?.render === 'plugin' ? pluginTab.id : firstPluginTab}
            onValues={(t, v) => setValues((s) => ({ ...s, [t]: v }))} onTorn={setTorn} onShown={() => setShownTick((n) => n + 1)} />
        )}
        {showFrame && pluginTab !== null && <PluginTabSwitch hostRef={hostRef} tab={pluginTab.id} />}
        {torn !== null && showFrame && <p data-testid="host-panel-torn" className="wk-host-note">This part didn’t start · {torn}</p>}
        {v2 && group.surfaces.options?.tabs.filter(t => t.render === 'controls').map(t => (
          <div key={t.id} hidden={pluginTab?.id !== t.id} className="wk-hpanel-control-slot">
            {originalDemo
              ? <p className="wk-host-note">This is the original recording. Once the job finishes, choose Edit the cut to change the title, captions and style.</p>
              : <ControlsTab tab={t} adapter={group.adapter} confirmed={values[t.id] ?? {}}
                change={(id, value) => hostRef.current?.changeOption(t.id, id, value) ?? Promise.resolve(false)} />}
          </div>
        ))}
        {pluginTab !== null && !v2 && !v1Pane && (
          <div data-testid="host-panel-v1" className="wk-hpanel-v1">
            <p>This editor opens full screen.</p>
            {group.surfaces.full !== null && (
              <button type="button" className="wk-host-btn" onClick={() => useHostChrome.getState().enterFull(group.binding.artifactKey)}>⤢ Full screen</button>
            )}
          </div>
        )}
        {pluginTab !== null && tabFootersFor(pluginTab.id, group.adapter).map((f, i) => (
          <div key={i} data-testid="host-panel-tab-footer" data-tab={pluginTab.id}>{f.render(hostCtx(group, hostRef, shown))}</div>
        ))}
      </PanelSections>
      {hostTab !== null && controls.length > 1 && (
        <PanelSections owner="host" controls={controls} open={closed ? null : hostTab}
          choose={control => {
            if (!closed && control.id === hostTab.id) collapse(tab);
            else useHostPanel.getState().setTab({ owner: 'host', id: control.id });
          }}>
          {!closed && <div data-testid="host-panel-hosttab" data-tab={hostTab.id}>{hostTab.render(hostCtx(group, hostRef, shown))}</div>}
        </PanelSections>
      )}
      {hostTab !== null && controls.length === 1 && (
        <div data-testid="host-panel-hosttab" data-tab={hostTab.id}>
          {hostTab.render(hostCtx(group, hostRef, shown))}
        </div>
      )}
    </>
  );
}

function hostCtx(group: OptionsGroup, hostRef: React.MutableRefObject<EditorHost | null>, shownVersion: number | undefined): HostTabContext {
  return {
    binding: group.binding,
    adapter: group.adapter,
    shown: shownVersion ?? group.adapter.artifact().head,
    pointAt: async (wid) => (await hostRef.current?.pointAt(wid)) ?? false,
    changed: (head, kind) => {
      hostRef.current?.artifactChanged(head, kind);
      // A theme the host's own chrome wrote (Match a website) is the card's to Undo (ev2-ports: Undo ownership).
      if (kind === 'theme') relay(group.key, 'options', { type: 'wrote', version: head, base: null, words: 'the theme' });
      else relay(group.key, 'options', { type: 'changed', head, kind });
    },
  };
}

function PluginTabSwitch({ hostRef, tab }: { hostRef: React.MutableRefObject<EditorHost | null>; tab: string }): null {
  useEffect(() => { hostRef.current?.setTab(tab); }, [hostRef, tab]);
  return null;
}

function OptionsInstance({ group, hostRef, visible, withRun, initialTab, onValues, onTorn, onShown }: {
  /** The panel has a Run tab to go back to; without one (the Made list), Esc in the frame closes the group. */
  withRun: boolean;
  group: OptionsGroup;
  hostRef: React.MutableRefObject<EditorHost | null>;
  visible: boolean;
  initialTab: string | undefined;
  onValues: (tab: string, values: Record<string, unknown>) => void;
  onTorn: (reason: string) => void;
  onShown: () => void;
}): React.ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const cb = useRef({ onValues, onTorn, onShown });
  cb.current = { onValues, onTorn, onShown };
  const withRunRef = useRef(withRun);
  withRunRef.current = withRun;
  const tab0 = useMemo(() => initialTab, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (box.current === null) return undefined;
    let closing = false;
    const e = group.editor;
    const bridge = group.adapter.mcpBridge?.();
    const host = new EditorHost({
      container: box.current,
      src: group.src,
      editor: e.id,
      version: e.version,
      name: e.title,
      title: `${e.title} options: ${group.binding.title}`,
      size: 'pane',
      surface: 'options',
      ...(tab0 !== undefined ? { tab: tab0 } : {}),
      grants: group.grants,
      ...(group.regrant === undefined ? {} : { regrant: group.regrant }),
      theme: readThemeTokens(),
      prefs: { reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, techDetails: false, locale: navigator.language },
      firstParty: e.first_party,
      adapter: group.adapter,
      ...(bridge !== undefined ? { mcp: bridge } : {}),
      declared: e.surfaces,
      sizes: e.sizes,
      ui: {
        // The options instance points too: its chips (and the Checks tab's "point at") reach the composer (codex h2b-r1 P2).
        chips: (chips) => chipsToComposer(group.binding, chips),
        draft: () => undefined,
        // The options panel takes keys like the card (ev2-ports codex h4b-r2): the first typed character reaches the
        // composer, Tab leaves the frame, Mod+K and the Alt chords run the host's shortcuts.
        typed: (g) => typedToComposer(group.binding.composerKey, g),
        // Only with the focus in this options frame (codex h2b-r4): a hidden instance cannot switch tabs.
        key: (k) => {
          if (k === 'Escape') {
            if (document.activeElement !== hostRef.current?.frame) return;
            // Over its card's full screen, Esc in the options frame closes them back to the full screen (G24).
            if (useHostChrome.getState().full === group.binding.artifactKey && useOptionsOverFull.getState().group === group.key) { useHostPanel.getState().closeGroup(); queueMicrotask(focusFullOptions); }
            else if (withRunRef.current) useHostPanel.getState().setTab(RUN_TAB);
            else useHostPanel.getState().closeGroup(); // no Run tab here (codex h4-fix r1 P2): Esc closes the options
          }
          else forwardedKey(k, hostRef.current?.frame ?? null);
        },
        // An options instance never changes a host surface (codex h2b-r1/r2 P1): Full screen is the card's host button.
        morph: () => undefined,
        status: (text) => relay(group.key, 'options', { type: 'status', text }),
        notes: () => undefined,
        // The plugin's own notes reach its card, labelled advisory (plugins-complete G25).
        advisory: (notes) => setAdvisoryNotes(group.key, notes),
        thread: () => undefined,
        shown: () => cb.current.onShown(),
        fullscreen: async () => false,
        // The card owns the thread line and Undo, including writes from Options.
        written: (write) => relay(group.key, 'options', { type: 'write', ok: true, write }),
        writeFailed: (message, code) => relay(group.key, 'options', { type: 'write', ok: false, message, code }),
        surfaces: () => replayGroupSelection(group.key, 'options'),
        // Only a tear the frame suffered while open: this instance's own close (and React StrictMode's dev re-mount, which
        // closes it once and makes it again) is not the frame failing to start.
        torn: (r) => { if (!closing) cb.current.onTorn(r); },
        log: () => undefined,
        optionsValues: (t, v) => cb.current.onValues(t, v),
        selected: (anchors) => relay(group.key, 'options', { type: 'selection', anchors }),
      },
    });
    hostRef.current = host;
    host.mount();
    const leave = joinGroup(group.key, 'options', (ev) => {
      if (ev.type === 'selection') host.relaySelection(ev.anchors);
      else if (ev.type === 'changed') host.artifactChanged(ev.head, ev.kind);
      else if (ev.type === 'wrote') host.artifactChanged(ev.version, 'theme');
    }, () => host.connected);
    return () => { closing = true; leave(); host.teardown('The options were closed'); if (hostRef.current === host) hostRef.current = null; };
  }, [group, hostRef, tab0]);
  return <div ref={box} data-testid="host-panel-frame" hidden={!visible} className="wk-hpanel-frame" />;
}

type ControlState = 'confirmed' | 'pending' | 'reverted';

/** A controls tab (§5.3), host-rendered: the plugin's confirmed values, a pending state per control while a change is
 *  in flight, and a revert to the confirmed value when the plugin refuses or does not answer. */
export function ControlsTab({ tab, confirmed, change, adapter }: {
  tab: OptionsTab;
  adapter?: OptionsGroup['adapter'];
  confirmed: Record<string, unknown>;
  change: (id: string, value: unknown) => Promise<boolean>;
}): React.ReactElement {
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [state, setState] = useState<Record<string, ControlState>>({});
  // The same document version can be served by a renderer with different options after a reconnect.
  const [, refresh] = useState(0);
  useEffect(() => {
    if (adapter?.optionAvailable) return adapter.subscribe?.(() => refresh((n) => n + 1));
    return undefined;
  }, [adapter]);
  // Per control, the newest change: an earlier change's answer never clears a newer pending one (codex h2b-r1 P2).
  const gen = useRef<Record<string, number>>({});
  const set = (c: Control, value: unknown): void => {
    const mine = (gen.current[c.id] ?? 0) + 1;
    gen.current[c.id] = mine;
    setDraft((d) => ({ ...d, [c.id]: value }));
    setState((s) => ({ ...s, [c.id]: 'pending' }));
    void change(c.id, value).then((applied) => {
      if (gen.current[c.id] !== mine) return;
      setDraft((d) => { const n = { ...d }; delete n[c.id]; return n; });
      setState((s) => ({ ...s, [c.id]: applied ? 'confirmed' : 'reverted' }));
    });
  };
  return (
    <div data-testid="host-controls" data-tab={tab.id} className="wk-hcontrols">
      {(tab.controls ?? []).map((control) => {
        const c = control.options && adapter?.optionAvailable
          ? { ...control, options: control.options.filter((o) => adapter.optionAvailable?.(tab.id, control.id, o.id) !== false) }
          : control;
        const value = c.id in draft ? draft[c.id] : confirmed[c.id];
        const st = state[c.id] ?? 'confirmed';
        return (
          <div key={c.id} data-testid="host-control" data-control={c.id} data-type={c.type} data-state={st} className="wk-hcontrol">
            <label className="wk-hcontrol-label" htmlFor={`hc-${tab.id}-${c.id}`}>{c.label}</label>
            <ControlInput c={c} id={`hc-${tab.id}-${c.id}`} value={value} onChange={(v) => set(c, v)} />
            {st === 'reverted' && <span className="wk-hcontrol-note">Not changed</span>}
          </div>
        );
      })}
    </div>
  );
}

function ControlInput({ c, id, value, onChange }: { c: Control; id: string; value: unknown; onChange: (v: unknown) => void }): React.ReactElement {
  switch (c.type) {
    case 'toggle':
      return <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
    case 'segmented':
      return (
        <span role="radiogroup" aria-label={c.label} className="wk-seg" id={id}>
          {(c.options ?? []).map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={`wk-seg-btn${value === o.id ? ' wk-seg-btn--on' : ''}`} onClick={() => onChange(o.id)}>{o.label}</button>
          ))}
        </span>
      );
    case 'select': {
      const available = typeof value === 'string' && c.options?.some((o) => o.id === value);
      return (
        <select id={id} value={available ? value : ''} onChange={(e) => onChange(e.target.value)} className="wk-hcontrol-input">
          {!available && <option value="" disabled>{typeof value === 'string' ? 'Current choice unavailable' : 'Choose'}</option>}
          {(c.options ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      );
    }
    case 'color':
      // The native picker needs SOME hex until the plugin's value arrives: a control value, not host styling.
      return <input id={id} type="color" value={swatchHex(value)} onChange={(e) => onChange(e.target.value)} className="wk-hcontrol-color" />;
    case 'text':
      return <TextControl id={id} max={c.maxChars ?? 200} value={typeof value === 'string' ? value : ''} onChange={onChange} />;
    case 'range':
      return (
        <span className="wk-hcontrol-range">
          <input id={id} type="range" min={c.min} max={c.max} step={c.step} value={typeof value === 'number' ? value : c.min} onChange={(e) => onChange(Number(e.target.value))} />
          <output htmlFor={id}>{typeof value === 'number' ? value : ''}</output>
        </span>
      );
  }
}

/** What a colour control shows: the native picker takes `#rrggbb` only, so a plugin's `#rgb` or `rgb()` value (the
 *  studio skin resolved to plain colours) is converted, never shown as black. Anything else shows black. */
// eslint-disable-next-line no-restricted-syntax -- the native picker's empty value, not a style
const PICKER_EMPTY = '#000000';
export function swatchHex(value: unknown): string {
  if (typeof value !== 'string') return PICKER_EMPTY;
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/iu.test(v)) return v.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/iu.exec(v);
  if (short !== null) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  const ch = '(\\d*\\.?\\d+%?)';
  const rgb = new RegExp(`^rgba?\\(\\s*${ch}[\\s,]+${ch}[\\s,]+${ch}(?:\\s*[,/]\\s*[\\d.]+%?)?\\s*\\)$`, 'iu').exec(v);
  if (rgb === null) return PICKER_EMPTY;
  // A channel is 0-255 or a percentage, fractional or not (codex h3-seam r1 P2); clamped and rounded to a byte.
  const byte = (c: string): number => Math.max(0, Math.min(255, Math.round(c.endsWith('%') ? (Number(c.slice(0, -1)) * 255) / 100 : Number(c))));
  return `#${rgb.slice(1, 4).map((c) => byte(c!).toString(16).padStart(2, '0')).join('')}`;
}

/** Text commits on Enter or blur, not per keystroke (one `options.changed` per edit). */
function TextControl({ id, max, value, onChange }: { id: string; max: number; value: string; onChange: (v: unknown) => void }): React.ReactElement {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = (): void => { if (v !== value) onChange(v); };
  return <input id={id} type="text" maxLength={max} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} className="wk-hcontrol-input" />;
}
