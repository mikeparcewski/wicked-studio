import { useEffect, useRef, useState } from 'react';
import { MessageCircle, SlidersHorizontal } from 'lucide-react';
import { PanelRail, railBackground, type RailPanel } from '../ui/PanelRail.js';

/**
 * THE APP'S SIDE PANEL (operator 2026-11-04: "chat/properties should be in same panel just tabs in the panel with chat
 * as default. That panel should be collapsable by user"): one panel beside the app with two tabs, Chat (the default
 * when an app opens) and Properties. Selecting a component switches it to Properties (and opens it); Chat keeps its
 * thread and draft while hidden (both stay mounted). The person can collapse it to a thin rail of the two tab icons;
 * the collapsed state is remembered across sessions (as the sidebar's is), expanded by default. While collapsed, a
 * running turn shows a busy dot on the Chat icon and a turn that ended since the chat was last seen an unread dot.
 * On a phone the same panel is a bottom sheet the person can minimise to its tab bar.
 *
 * Keyboard: a real tablist (arrows and Home/End move between tabs, roving tabindex); the collapse control carries
 * `aria-expanded`; switching to Chat leaves the focus in its composer.
 */

export type PanelTab = 'chat' | 'properties';
const COLLAPSED_KEY = 'wicked.apps.panel.collapsed';

export function readCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSED_KEY) === 'true'; } catch { return false; }
}
function writeCollapsed(v: boolean): void {
  try { localStorage.setItem(COLLAPSED_KEY, v ? 'true' : 'false'); } catch { /* not kept */ }
}

const SEEN_KEY = (slug: string): string => `wicked.apps.chat.seen.${slug}`;
/** What the person last saw of the app's chat (the newest ended turn's mark), across sessions. */
export function readSeen(slug: string): string {
  try { return localStorage.getItem(SEEN_KEY(slug)) ?? ''; } catch { return ''; }
}
export function writeSeen(slug: string, mark: string): void {
  try { localStorage.setItem(SEEN_KEY(slug), mark); } catch { /* not kept */ }
}

const TABS: ReadonlyArray<{ id: PanelTab; label: string }> = [{ id: 'chat', label: 'Chat' }, { id: 'properties', label: 'Properties' }];

export function AppSidePanel({ slug, tab, setTab, collapsed, setCollapsed, busy, unread, chat, properties, dock, phone, selectedWhileCollapsed = false }: {
  slug: string;
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  /** A turn is running on the app. */
  busy: boolean;
  /** A turn ended since the chat was last seen. */
  unread: boolean;
  /** The Chat pane, or null where crew runs no app turns: then the panel is Properties alone (no Chat tab). */
  chat: React.ReactNode | null;
  properties: React.ReactNode;
  /** The "Needs you" dock (an action card, a link question): above the tabs. */
  dock: React.ReactNode;
  phone: boolean;
  /** Collapsed while a component is selected: the Properties icon says so (selecting never opens the panel, which
   *  would move the canvas under the pointer). */
  selectedWhileCollapsed?: boolean;
}): React.ReactElement {
  const tabs = chat === null ? TABS.filter(t => t.id !== 'chat') : TABS;
  const selected = chat === null ? 'properties' : tab;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [focusChat, setFocusChat] = useState(false);
  useEffect(() => {
    if (!focusChat || collapsed || selected !== 'chat') return;
    panelRef.current?.querySelector<HTMLTextAreaElement>('[data-testid="app-composer-input"]')?.focus();
    setFocusChat(false);
  }, [focusChat, collapsed, selected]);
  const collapse = (v: boolean): void => { setCollapsed(v); writeCollapsed(v); };
  const dot = (t: PanelTab): React.ReactNode => (t === 'chat' && busy ? <span className="wk-apppanel-dot wk-apppanel-dot--busy" data-testid="app-panel-busy" aria-label="a change is being made" />
    : t === 'chat' && unread ? <span className="wk-apppanel-dot wk-apppanel-dot--unread" data-testid="app-panel-unread" aria-label="new in the chat" />
      : t === 'properties' && selectedWhileCollapsed ? <span className="wk-apppanel-dot wk-apppanel-dot--sel" data-testid="app-panel-selected" aria-label="a component is selected" /> : null);
  const panels: RailPanel[] = tabs.map(({ id, label }) => ({
    key: id, label, icon: id === 'chat' ? MessageCircle : SlidersHorizontal,
    active: selected === id, badge: collapsed || selected !== id ? dot(id) : null,
    id: `app-tab-${slug}-${id}`, controls: `app-tabpanel-${slug}-${id}`,
    testId: collapsed ? `app-panel-rail-${id}` : `app-panel-tab-${id}`,
    select: byKeyboard => {
      setTab(id);
      if (collapsed) collapse(false);
      setFocusChat(!byKeyboard && id === 'chat');
    },
  }));
  // Drafts and turns in progress survive both a switch and a collapse.
  return (
    <aside className={`wk-apppanel wk-apppanel--rail${collapsed ? ' wk-apppanel--collapsed' : ''}${phone ? ' wk-apppanel--sheet' : ''}`}
      data-testid="app-panel" data-collapsed={collapsed} data-tab={selected} aria-label="Chat and properties"
      onClick={event => { if (collapsed && railBackground(event)) collapse(false); }}>
      <PanelRail panels={panels} name="Chat and properties" bodyId={`app-panel-body-${slug}`} sheet={phone} collapsed={collapsed}
        triggerTestId="app-panel-toggle" toggle={() => collapse(!collapsed)} />
      <div className="wk-apppanel-content" hidden={collapsed}>
        {!collapsed && dock}
        <div className="wk-apppanel-body" id={`app-panel-body-${slug}`} ref={panelRef}>
          {chat !== null && <div role="tabpanel" id={`app-tabpanel-${slug}-chat`} aria-labelledby={`app-tab-${slug}-chat`} hidden={selected !== 'chat'} className="wk-apppanel-pane" data-testid="app-panel-chat">{chat}</div>}
          <div role="tabpanel" id={`app-tabpanel-${slug}-properties`} aria-labelledby={`app-tab-${slug}-properties`} hidden={selected !== 'properties'} className="wk-apppanel-pane wk-apppanel-pane--props" data-testid="app-panel-properties">{properties}</div>
        </div>
      </div>
    </aside>
  );
}
