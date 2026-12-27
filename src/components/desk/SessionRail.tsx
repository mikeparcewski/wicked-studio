import { attentionCountWords } from '../../board/needsQueue.js';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Blocks, BookOpen, Brain, ChartColumn, ChevronDown, ChevronRight, ChevronUp, Database, Folder, GitBranch, GraduationCap,
  History, LayoutGrid, ListChecks, PanelLeftClose, PanelLeftOpen, Plus, Puzzle, Route, ScrollText, Search, Settings,
  ShieldCheck, SlidersHorizontal, SquarePen, Users, Waypoints, type LucideIcon,
} from 'lucide-react';
import { useDeliveredNow } from '../../store/postHocDeliver.js';
import type { ChatHistoryEntry } from '../../api/chatHistory-wire.js';
import { api } from '../../api/client.js';
import type { SessionView } from '../../api/types.js';
import {
  needsByRun, needTextByRun, needsYouWords, railGroups, railRecent, railRowWords, RECENT_DEFAULTS, recentSince, shortAge,
  workspaceRecents, type RecentFilter, type RecentItem,
} from '../../board/deskModel.js';
import { conversationPath } from '../../board/sessionModel.js';
import { AUTHOR_COMMAND, AUTHOR_ID, conversationTopic } from '../../board/workflowDraft.js';
import { useDismissable } from '../../hooks/useDismissable.js';
import { Segmented } from '../ui/Segmented.js';
import {
  groupHolding, JOBS_ITEM, LEARN_ITEM, navCurrent, navGroups, type NavGroupId, type NavItem, SETTINGS_ITEM, SIDEBAR_LINKS, WORKSPACE_OVERVIEW,
} from '../../board/navModel.js';
import { useRailCollapsed } from '../../hooks/useRailCollapsed.js';
import { usePhone } from '../../hooks/usePhone.js';
import { useSidebar } from '../../store/sidebar.js';
import { useNeedsClock, useSettledNeeds } from '../../hooks/useNeedsRows.js';
import type { NeedRow } from '../../board/needsYou.js';
import { MoveToProject, MoveProjectStatus, useMovableBoardModel } from './MoveToProject.js';
import { chatWorkspaceReady, useCapabilities } from '../../store/capabilities.js';
import { projectDetailPath, type Navigate } from '../../hooks/useRoute.js';
import { withProject } from '../../hooks/ambientProject.js';
import { startCreateEditorPlugin } from '../editors/EditorPluginsSettings.js';
import { openLaunchWizard } from '../../store/launchWizard.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { NerveCenterTile } from './NerveCenterTile.js';
import { NewProjectModal } from '../NewProjectModal.js';
import { seedNewChat } from '../../board/chatMoves.js';
import { openSearch } from '../../store/searchModal.js';
import { pageComposerKey } from '../../store/composerSeed.js';
import { useProjectsStore } from '../../store/projects.js';
import { ShorelineMark } from '../ui/BrandMarks.js';
import { SiteBrand, SiteLogo, useSiteBrand } from '../ui/SiteBrand.js';

/** The modifier the shortcuts are said with (⌘ on a Mac, Ctrl elsewhere). */
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/u.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';

const PAGE_SIZE = 20;

// Read saved activity once per window, independently of the job list. Do not drop the
// last successful read on refresh or refetch while the user is typing a filter.
function useRecentHistory(enabled: boolean, days: RecentFilter['days'], now: number, currentChat: string | null): {
  chats: ChatHistoryEntry[]; failed: boolean;
} {
  const [chats, setChats] = useState<ChatHistoryEntry[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    async function read(): Promise<void> {
      const entries: ChatHistoryEntry[] = [];
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const page = await api.listChatHistory({ limit: 100, cursor });
        if (!live) return;
        const batch = page.items ?? [];
        entries.push(...batch);
        cursor = page.nextCursor ?? null;
        const oldest = batch.at(-1);
        if (cursor === null || !oldest || Date.parse(oldest.updatedAt) < recentSince(days, now)) break;
        if (cursors.has(cursor)) throw new Error('Repeated history page');
        cursors.add(cursor);
      } while (live);
      setChats(entries);
      setFailed(false);
    }
    void read().catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [enabled, days, now, currentChat]);
  return { chats, failed };
}

/** New job where you are: the launch wizard, in the project on screen (never the Unfiled bucket),
 *  launching from the page's composer when it has one. The Jobs page's New job. */
export function startNewJob(ambientProject: string | null): void {
  openLaunchWizard({ projectId: ambientProject !== null && ambientProject !== 'default' ? ambientProject : null, composerKey: pageComposerKey() ?? 'desk' });
}

/** Width of the desk shell's session rail (px) — fixed, so nothing moves when a pane opens. */
export const SESSION_RAIL_PX = 236;

/** Width of the rail folded to its headings' icons (px). */
export const RAIL_ICONS_PX = 56;

/** The rail's width as the shell lays it out: folded to icons on a desktop, else full (a phone's drawer is full). */
export function railWidthPx(icons: boolean, phone: boolean): number {
  return icons && !phone ? RAIL_ICONS_PX : SESSION_RAIL_PX;
}

// Insights and Projects stay with New and Search while the rest scrolls with the recent work.
const pinned = (item: NavItem): boolean => item.id === 'report' || item.id === 'projects';
const PINNED_LINKS = SIDEBAR_LINKS.filter(pinned);
const SCROLL_LINKS = SIDEBAR_LINKS.filter((item) => !pinned(item));

const GROUP_ICON: Record<NavGroupId, LucideIcon> = { govern: ShieldCheck, behaviors: Waypoints };
const ITEM_ICON: Partial<Record<NavItem['id'], LucideIcon>> = {
  report: ChartColumn, projects: Folder, repos: GitBranch, apps: LayoutGrid, learn: GraduationCap, settings: Settings,
  steering: ScrollText, memory: Brain, evaluate: ListChecks, agents: Users,
  skills: BookOpen, sources: Database, mcp: Blocks, plugins: Puzzle, workflows: Route,
};
/** The pages that can start a job, or lead to one that can: their links keep the project on screen. */
const KEEPS_PROJECT: ReadonlySet<string> = new Set(['mcp', 'plugins', 'workflows']);
/** The chat's message box: where New in the phone drawer sends focus. */
const CHAT_BOX = '.wk-chatws [data-testid="session-composer-input"]';

/**
 * THE SIDEBAR (operator 2026-12-21; board/navModel.ts holds its pages) — 236 px, on every route. Top to bottom:
 *
 *  - The wordmark (logo + site name) is the link Home (the Desk, `WORKSPACE_OVERVIEW`). `/` itself is the chat. It
 *    carries the needs-you badge (the fold's `needCount`, the Desk sentence's number — one source), said as its
 *    description ("22 need you"), and is current on Home and on Needs you in full.
 *  - New (an unsent conversation in the chat, in the project on screen, and its name says so) and Search (the ONE
 *    search modal, ⌘K). A job starts in the chat, on the Jobs page or from Search.
 *  - The links: Insights, Projects, Repositories, Apps. The last three carry a plus (new project, add a repository,
 *    create an app). The page you are on is `aria-current="page"`.
 *  - RECENTS: its heading opens the Jobs page. Under it is the workspace's own activity: saved conversations (with or
 *    without a job) and jobs, newest first, from the last seven days, with a filter for keyword, state and time (it opens
 *    beside the sidebar too). On a
 *    crew that cannot serve the chat it is the sessions grouped by project instead (`railRecent`: every one that needs
 *    you, then live work, then the newest). A group header folds its group (remembered per viewer,
 *    `useRailCollapsed`); a folded project opens for the view when it holds the session on screen. Each row has ONE
 *    status dot (its word in the hover title and accessible label) and the count of needs-you items that name it.
 *  - The foot: Learn, Governance and Behaviors (each opens a menu of its pages beside the sidebar, attached to its row; one at a time, closed by
 *    Escape, a click elsewhere or a choice; the button stays marked while one of its pages is on screen), Settings, then
 *    LAST the Nerve Center tile (`NerveCenterTile`).
 *  - THE ICON RAIL: the fold control beside the wordmark folds the rail to 56 px, remembered in this browser. The same
 *    entries in the same order, each an icon with a tooltip and a name; a click on an
 *    empty part unfolds it. A phone keeps the drawer, always full, where the menus open in place.
 *
 * Render only: the recent work is `workspaceRecents` / `railGroups` (board/deskModel.ts) over the board model and the fold.
 */
export function SessionRail({ runs, needRows, navigate, pathname, search = '', runsKnown = true, runsFailed = false, ambientProject = null }: {
  runs: SessionView[];
  needRows: NeedRow[];
  navigate: Navigate;
  pathname: string;
  /** The address's query: which conversation is open, and whether `/` shows the Desk. */
  search?: string;
  /** Whether the first runs read answered, and whether the newest one failed (studio#723, #684):
   *  the badge is the Desk's settled count — nothing while it moves, the last count while a read fails. */
  runsKnown?: boolean;
  runsFailed?: boolean;
  /** The project on screen (its page, or a page carrying `?project=`): New starts there. */
  ambientProject?: string | null;
}): React.ReactElement {
  const { items, unfiled } = useMovableBoardModel(runs);
  const settled = useSettledNeeds(needRows, runsKnown, runsFailed);
  const count = settled.phase === 'complete' ? settled.count ?? 0 : 0;
  const badgeText = String(count);
  // The wordmark’s description uses Nerve Center’s count words.
  const needWords = attentionCountWords(count);
  const needsId = useId();
  const runChatId = useCapabilities((s) => s.runChatId);
  const deliveredNow = useDeliveredNow();
  // The tags' and hover titles' clock: the queue's shared minute tick, so ages move while nothing else does.
  const now = useNeedsClock();
  const allGroups = useMemo(
    () => railGroups(items, unfiled, needsByRun(needRows), Infinity, needTextByRun(needRows), runChatId, deliveredNow, now),
    [items, unfiled, needRows, runChatId, deliveredNow, now],
  );
  // `/` is the chat unless the address asks for the Desk (or the connected crew cannot serve the chat).
  const chatReady = useCapabilities(chatWorkspaceReady);
  const query = new URLSearchParams(search);
  const currentChat = pathname === '/' ? query.get('conversation') : null;
  // The rail folded to icons (this viewer's, store/sidebar.ts; never on a phone).
  const phone = usePhone();
  const icons = useSidebar((st) => st.icons) && !phone;
  const recent = useMemo(() => railRecent(chatReady ? [] : allGroups), [allGroups, chatReady]);
  const groups = recent.groups;
  const [filters, setFilters] = useState<RecentFilter>(RECENT_DEFAULTS);
  // One surface at a time: a menu at the foot, or the filter over the recent work.
  const [popup, setPopup] = useState<NavGroupId | 'filters' | null>(null);
  const filterOpen = popup === 'filters';
  const dismiss = useCallback(() => setPopup(null), []);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const recentBox = useRef<HTMLElement>(null);
  const keyword = useRef<HTMLInputElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  // On touch screens the keyboard would cover the state and date buttons.
  useEffect(() => { if (filterOpen && !phone) keyword.current?.focus(); }, [filterOpen, phone]);
  useDismissable(filterOpen, dismiss, recentBox, filterButton);
  const history = useRecentHistory(chatReady && !icons, filters.days, now, currentChat);
  const activity = useMemo(() => (chatReady ? workspaceRecents(allGroups, history.chats, filters, now) : []),
    [allGroups, history.chats, filters, now, chatReady]);
  const filtered = filters.state !== 'all' || filters.days !== RECENT_DEFAULTS.days || filters.keyword.trim() !== '';
  const filter = (values: Partial<RecentFilter>): void => {
    setFilters((previous) => ({ ...previous, ...values }));
    setLimit(PAGE_SIZE);
  };
  const { collapsed, toggle } = useRailCollapsed();
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  // The project New starts in: the one on screen, never the Unfiled bucket.
  const projects = useProjectsStore((s) => s.projects);
  const inProject = ambientProject !== null && ambientProject !== 'default'
    ? { id: ambientProject, name: projects.find((p) => p.id === ambientProject)?.name ?? 'this project' }
    : null;
  const chatName = inProject !== null ? `New chat in ${inProject.name}` : 'New chat';
  const inChat = pathname === '/' && query.get('workspace') !== 'desk' && !query.has('tab')
    && (chatReady || query.get('workspace') === 'chat' || currentChat !== null || query.has('draft'));
  // Every conversation shares one pathname: the open one is part of where the viewer is.
  const place = currentChat === null ? pathname : `${pathname}?conversation=${currentChat}`;
  // A project folded in Recents opens for the view when it holds the session on screen; shutting it there holds until
  // the address changes, coming back included.
  const [shutHere, setShutHere] = useState<{ path: string; ids: ReadonlySet<string> }>({ path: '', ids: new Set() });
  useEffect(() => { setShutHere((prev) => (prev.path === place || prev.ids.size === 0 ? prev : { path: '', ids: new Set() })); }, [place]);
  // A list that runs past the rail's fold fades out at its foot instead of slicing a row in half;
  // the fade lifts once the list is scrolled to its end.
  // One ResizeObserver and one scroll listener per list element, made when it attaches and dropped when it
  // detaches (the icon rail has no list, so unfolding attaches a new one). Re-creating the observer on every
  // change gave it a fresh first observation each time, and one made while the browser was delivering
  // observations was held to the next frame: WebKit reports that as "ResizeObserver loop completed with
  // undelivered notifications" (studio#970).
  const [moreBelow, setMoreBelow] = useState(false);
  const measureGroups = useRef<(() => void) | null>(null);
  const dropGroups = useRef<(() => void) | null>(null);
  const groupsEl = useRef<HTMLDivElement | null>(null);
  const groupsRef = useCallback((el: HTMLDivElement | null): void => {
    dropGroups.current?.();
    dropGroups.current = null;
    measureGroups.current = null;
    if (el === null) return;
    const check = (): void => {
      el.toggleAttribute('data-scrolled', el.scrollTop > 2);
      setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
    };
    el.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    ro?.observe(el);
    measureGroups.current = check;
    groupsEl.current = el;
    dropGroups.current = () => { el.removeEventListener('scroll', check); ro?.disconnect(); groupsEl.current = null; };
  }, []);
  // first-run P1: on a short window the page you are on could sit below the fold, under the footer. Each new page scrolls the list just enough to show its entry (never on a re-render).
  useEffect(() => {
    const here = groupsEl.current?.querySelector<HTMLElement>('[aria-current="page"]');
    here?.scrollIntoView?.({ block: 'nearest' });
  }, [place]);
  // What the list holds changed (its rows, the filter, the page): its height may have moved while its
  // box did not, so measure again, with the same observer.
  useEffect(() => { measureGroups.current?.(); }, [groups, activity, limit, filterOpen, collapsed, icons, shutHere, place]);
  const menuBox = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  useDismissable(popup !== null && !filterOpen, dismiss, menuBox, menuButton);
  useEffect(dismiss, [dismiss, pathname, search, icons, phone]);
  // Where the open surface lies: in place in a phone's drawer, else fixed beside the sidebar, attached to its row.
  useLayoutEffect(() => {
    const anchor = filterOpen ? filterButton.current : menuButton.current;
    const panel = surface.current;
    const rail = anchor?.closest('.wk-rail');
    if (!anchor || !panel || !rail || !popup) return;
    if (phone) {
      // WebKit leaves a tapped button unfocused. Keep Escape attached to this disclosure without the phone keyboard,
      // and bring the whole list of choices into the drawer's visible area.
      anchor.focus({ preventScroll: true });
      panel.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    const scroller = anchor.closest('.wk-rail-groups') ?? rail;
    const place = (): void => {
      const bounds = scroller.getBoundingClientRect();
      const button = anchor.getBoundingClientRect();
      if (bounds.height && (button.bottom <= bounds.top || button.top >= bounds.bottom)) {
        dismiss();
        return;
      }
      // Its first row lines up with the button while there is room, and it never leaves the window.
      const top = Math.min(button.top - 6, window.innerHeight - panel.offsetHeight - 10);
      panel.style.setProperty('--rail-panel-y', `${Math.round(Math.max(10, top))}px`);
      panel.style.setProperty('--rail-panel-x', `${Math.round(rail.getBoundingClientRect().right + 5)}px`);
    };
    place();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(panel);
    ro?.observe(rail);
    ro?.observe(scroller);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [popup, filterOpen, phone, icons, dismiss]);
  const go = (path: string) => (e: React.MouseEvent): void => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    dismiss();
    navigate(path);
  };
  // DES-APPS-001: Data sources is in Behaviors only when the connected crew serves them (an older crew: Build & settings).
  const dataSources = useCapabilities((s) => s.dataSources);
  const capsLoaded = useCapabilities((s) => s.loaded);
  useEffect(() => { if (!capsLoaded) void useCapabilities.getState().load(); }, [capsLoaded]);
  const on = inChat ? null : navCurrent(pathname, { sources: dataSources });
  // Folded to icons the label is the link's name and tooltip; in a menu beside the icon rail the words are drawn.
  const navLink = (item: NavItem, compact = icons): React.ReactElement => {
    const Icon = ITEM_ICON[item.id] ?? LayoutGrid;
    const path = KEEPS_PROJECT.has(item.id) ? withProject(item.path, ambientProject) : item.path;
    return (
      <a key={item.id} href={path} onClick={go(path)} data-testid={item.testId} data-nav-dest={`page:${item.id}`}
        aria-current={on === item.id ? 'page' : undefined}
        {...(compact ? { 'aria-label': item.label, title: item.label, 'data-rail-heading': item.id } : {})}
        className="wk-rail-link wk-rail-nav-item wk-rail-nav-item--icon">
        <Icon size={compact ? 18 : 15} aria-hidden className="wk-rail-nav-icon" />
        {!compact && <span className="wk-rail-nav-label">{item.label}</span>}
      </a>
    );
  };
  const groupsNav = navGroups({ sources: dataSources });
  const holding = groupHolding(groupsNav, on)?.id ?? null;
  // A session's page is a row of Recents, under its project's fold there, which opens for the view.
  const rowIsHere = (x: { id: string; path: string }): boolean => x.id === currentChat || (x.path.startsWith('/s/') && x.path.split(/[?#]/u)[0] === pathname);
  const rowHere = (rows: readonly { id: string; path: string }[]): boolean => rows.some(rowIsHere);
  const shut = (id: string): boolean => shutHere.path === place && shutHere.ids.has(id);
  const keepShut = (id: string): void => setShutHere((prev) => ({ path: place, ids: new Set([...(prev.path === place ? prev.ids : []), id]) }));
  // Folding and unfolding the rail swaps its layout, so focus goes to the same control in the new one.
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfter.current;
    focusAfter.current = null;
    if (id !== null) document.getElementById(id)?.focus();
  }, [icons]);
  const setRailIcons = (next: boolean): void => {
    focusAfter.current = 'rail-fold';
    useSidebar.getState().setIcons(next);
  };
  // studio#512 (S18b): Theme › Logo takes the mark's place — the classic chrome's §3.1 slot, 32 px, contain-fit. The
  // wordmark's choice is SiteBrand's (shared with the phone top bar); in the icon rail the mark (or logo) alone.
  const { logoUrl } = useSiteBrand();
  const needsWordsEl = count > 0 ? <span id={needsId} className="wk-visually-hidden">{needWords}</span> : null;
  const homeBadge = count > 0
    ? <span aria-hidden data-testid="desk-rail-badge" data-phase={settled.phase} className="wk-rail-badge wk-rail-badge--home">{badgeText}</span>
    : null;
  // data-drawer-closes: on a phone the drawer gets out of the way and the named box takes focus (studio#974). The New
  // project modal is portalled so the drawer, which closes when a modal opens over it, never clips it.
  const actions = (
    <>
      <div className="wk-rail-actions wk-rail-starts" role="group" aria-label="Start or find work" data-testid="desk-rail-actions">
        <button type="button" data-testid="desk-rail-chat" data-drawer-closes={CHAT_BOX} className="wk-rail-action" aria-label={chatName} title={chatName}
          onClick={() => seedNewChat(inProject?.id ?? null)}>
          <SquarePen size={17} aria-hidden />{!icons && <span>New</span>}
        </button>
        <button type="button" data-testid="desk-rail-search" data-drawer-closes='[data-testid="palette-input"]' className="wk-rail-action"
          aria-label="Search" title={`Search (${MOD}K)`} aria-keyshortcuts="Meta+K Control+K" onClick={() => openSearch()}>
          <Search size={17} aria-hidden />{!icons && <span>Search</span>}
        </button>
      </div>
      {newProjectOpen && createPortal(<NewProjectModal deskMode navigate={navigate} onClose={() => setNewProjectOpen(false)} />, document.body)}
    </>
  );
  const recentRow = (item: RecentItem): React.ReactElement => {
    const session = item.session;
    const topic = conversationTopic(item.title);
    // A job of its own, and a decision that waits, keep their exact address.
    const href = session && (item.id.startsWith('run:') || session.path.includes('#'))
      ? session.path : conversationPath({ conversation: item.id, project: item.projectId });
    const status = session?.status ?? { word: item.active ? 'Open' : 'Finished', tone: item.active ? 'quiet' : 'ok' };
    const when = item.at === null ? null : shortAge(item.at, now);
    const words = session ? railRowWords({ ...session, title: topic, fullTitle: item.title !== session.title ? topic : conversationTopic(session.fullTitle ?? item.title), at: item.at }, now)
      : { title: [topic, status.word, when].filter(Boolean).join(' · '), label: topic + ', ' + status.word };
    const project = item.projectName ? ' · ' + item.projectName : '';
    return (
      <div key={item.id} className="wk-rail-session-row" data-move-row={item.id}>
        <a href={href} onClick={go(href)} data-testid="rail-session" data-session-id={item.id}
          data-run-id={session?.runId} data-run-ids={session?.runIds.join(' ')} data-state={session?.state}
          data-status={status.word} data-badge={session?.badge ?? 0} title={words.title + project} aria-label={words.label + project}
          aria-current={item.id === currentChat || (href.startsWith('/s/') && href.split(/[?#]/u)[0] === pathname) ? 'page' : undefined} className="wk-rail-session">
          <span aria-hidden data-testid="rail-session-dot" data-tone={status.tone} className={`wk-desk-dot wk-rail-dot wk-rail-dot--${status.tone}`} />
          <span className="wk-rail-session-title">{topic}</span>
          {session && session.badge > 0 ? <span aria-hidden className="wk-rail-badge wk-rail-badge--row">{session.badge}</span>
            : when && <span aria-hidden className="wk-rail-session-tag">{when}</span>}
        </a>
        {session && <MoveToProject session={session} projectId={item.projectId} runs={runs} />}
      </div>
    );
  };
  // The plus beside a page: what a person most often adds there. A choice in a menu closes it.
  const scope = inProject === null ? '' : `project=${encodeURIComponent(inProject.id)}`;
  const canAuthor = useCapabilities((s) => s.chatWorkflows.includes(AUTHOR_ID));
  const create: Partial<Record<NavItem['id'], { label: string; testId: string; open: () => void }>> = {
    projects: { label: 'New project', testId: 'desk-rail-new-project', open: () => setNewProjectOpen(true) },
    repos: { label: 'Add a repository', testId: 'rail-add-repos', open: () => navigate(`/repos/new${scope && `?${scope}`}`) },
    apps: { label: 'Create an app', testId: 'rail-add-apps', open: () => navigate(`/apps?new=1${scope && `&${scope}`}`) },
    skills: { label: 'Add a skill', testId: 'rail-add-skills', open: () => navigate('/skills?new=1') },
    sources: { label: 'Add a data source', testId: 'rail-add-sources', open: () => navigate('/sources?new=1') },
    mcp: { label: 'Add an MCP server', testId: 'rail-add-mcp', open: () => navigate(`/mcp?new=1${scope && `&${scope}`}`) },
    plugins: { label: 'Create a plugin', testId: 'rail-add-plugins', open: () => startCreateEditorPlugin(inProject?.id ?? null) },
    ...(canAuthor ? { workflows: { label: 'Create a workflow in chat', testId: 'rail-add-workflows', open: () => seedNewChat(inProject?.id ?? null, `${AUTHOR_COMMAND} `) } } : {}),
  };
  const pageRow = (item: NavItem): React.ReactElement => {
    const add = create[item.id];
    if (add === undefined) return navLink(item, false);
    return (
      <div key={item.id} className="wk-rail-page">
        {navLink(item, false)}
        <button type="button" data-testid={add.testId} className="wk-rail-icon-btn wk-rail-create" title={add.label} aria-label={add.label}
          onClick={() => { dismiss(); add.open(); }}><Plus size={16} aria-hidden /></button>
      </div>
    );
  };

  const foot = (
    <div className="wk-rail-foot" ref={menuBox}
      onBlur={(e) => { if (popup && !filterOpen && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) dismiss(); }}>
      {navLink(LEARN_ITEM)}
      {groupsNav.map((g) => {
        const shown = popup === g.id;
        const Icon = GROUP_ICON[g.id];
        const Direction = phone ? (shown ? ChevronUp : ChevronDown) : ChevronRight;
        const listId = `rail-sec-list-${g.id}`;
        return (
          <div key={g.id} data-testid={`rail-nav-${g.id}`} data-here={holding === g.id ? 'true' : undefined} data-open={shown ? 'true' : 'false'} className="wk-rail-disclosure">
            <button type="button" id={`rail-sec-${g.id}`} data-testid={`rail-sec-toggle-${g.id}`} ref={shown ? menuButton : undefined}
              aria-current={holding === g.id ? 'true' : undefined} aria-expanded={shown} aria-controls={listId}
              {...(icons ? { 'aria-label': g.label, title: g.label, 'data-rail-heading': g.id } : {})}
              className="wk-rail-link wk-rail-nav-item wk-rail-nav-item--icon wk-rail-foot-toggle" onClick={() => setPopup(shown ? null : g.id)}>
              <Icon size={icons ? 18 : 15} aria-hidden className="wk-rail-nav-icon" />
              {!icons && <><span className="wk-rail-nav-label">{g.label}</span><Direction size={14} aria-hidden className="wk-rail-direction" /></>}
            </button>
            <div id={listId} role="group" aria-labelledby={`rail-sec-${g.id}`} hidden={!shown} ref={shown ? surface : undefined} className="wk-rail-popover">
              {shown && g.items.map(pageRow)}
            </div>
          </div>
        );
      })}
      {navLink(SETTINGS_ITEM)}
    </div>
  );

  if (icons) {
    return (
      <nav data-testid="session-rail" data-rail="icons" aria-label="Studio" className="wk-rail wk-rail--icons" style={{ width: RAIL_ICONS_PX }}
        onClick={(e) => {
          // An empty part of the rail unfolds it (operator 2026-12-23); the named control for that is the one under the brand.
          if (e.target instanceof Element && e.target.closest('a, button, .wk-rail-popover') === null) setRailIcons(false);
        }}>
        <div className="wk-rail-top">
          <a href={WORKSPACE_OVERVIEW} onClick={go(WORKSPACE_OVERVIEW)} data-testid="desk-rail-wordmark" data-nav-dest="page:home" aria-label={PAGE_NAMES.home}
            aria-describedby={count > 0 ? needsId : undefined} aria-current={on === 'home' ? 'page' : undefined}
            title={count > 0 ? `${PAGE_NAMES.home} · ${needWords}` : PAGE_NAMES.home} className="wk-rail-brand-btn">
            {logoUrl !== null ? <SiteLogo url={logoUrl} size={32} testId="desk-rail-logo" /> : <ShorelineMark size={22} testId="desk-rail-mark" />}
            {homeBadge}
          </a>
          <button type="button" id="rail-fold" data-testid="rail-fold" className="wk-rail-icon-btn wk-rail-fold" aria-label="Expand the sidebar" title="Expand the sidebar"
            onClick={() => setRailIcons(false)}>
            <PanelLeftOpen size={17} aria-hidden />
          </button>
          {needsWordsEl}
        </div>
        {actions}
        <div className="wk-rail-links wk-rail-pinned">{PINNED_LINKS.map((item) => navLink(item))}</div>
        <div className="wk-rail-icons" data-testid="rail-icons">
          {SCROLL_LINKS.map((item) => navLink(item))}
          <a href={JOBS_ITEM.path} onClick={go(JOBS_ITEM.path)} data-testid={JOBS_ITEM.testId} data-nav-dest="page:jobs" data-rail-heading="recent"
            aria-label="Recents: all jobs" title="Recents · All jobs" aria-current={on === 'jobs' ? 'page' : undefined} className="wk-rail-link wk-rail-nav-item wk-rail-nav-item--icon">
            <History size={18} aria-hidden className="wk-rail-nav-icon" />
          </a>
        </div>
        {foot}
        <div className="wk-nc-dock" data-testid="rail-nerve-dock">
          <NerveCenterTile navigate={navigate} pathname={pathname} waitingOnYou={count} needs={settled.phase} compact />
        </div>
      </nav>
    );
  }

  return (
    <nav data-testid="session-rail" data-rail="full" aria-label="Studio" className="wk-rail" style={{ width: SESSION_RAIL_PX }}>
      <div className="wk-rail-top">
        {/* The wordmark: logo and name, the link Home, with the needs-you badge. studio#512: Theme › Site
            name and Theme › Logo are shown here. */}
        <a href={WORKSPACE_OVERVIEW} onClick={go(WORKSPACE_OVERVIEW)} data-testid="desk-rail-wordmark" data-nav-dest="page:home" aria-label={PAGE_NAMES.home}
          aria-describedby={count > 0 ? needsId : undefined} aria-current={on === 'home' ? 'page' : undefined}
          title={count > 0 ? `${PAGE_NAMES.home} · ${needWords}` : PAGE_NAMES.home} className="wk-rail-home wk-rail-wordmark">
          <span data-testid="desk-rail-brand" className="wk-rail-brand">
            <SiteBrand logoSize={32} nameClass="wk-rail-brand-name" ids={{
              logo: /* testid */ 'desk-rail-logo', mark: /* testid */ 'desk-rail-mark', lettering: /* testid */ 'desk-rail-lettering',
              lockup: /* testid */ 'desk-rail-lockup',
            }} />
          </span>
          {homeBadge}
          {needsWordsEl}
        </a>
        {/* Fold the rail to its headings' icons (a desktop's; the phone drawer is always full). */}
        {!phone && (
          <button type="button" id="rail-fold" data-testid="rail-fold" className="wk-rail-icon-btn wk-rail-fold" aria-label="Collapse the sidebar" title="Collapse the sidebar"
            onClick={() => setRailIcons(true)}>
            <PanelLeftClose size={16} aria-hidden />
          </button>
        )}
      </div>
      {actions}
      <div className="wk-rail-links wk-rail-pinned">{PINNED_LINKS.map(pageRow)}</div>

      <div ref={groupsRef} className="wk-rail-groups" data-more-below={moreBelow ? 'true' : 'false'}>
        <MoveProjectStatus />
        <div className="wk-rail-links" data-testid="rail-nav">{SCROLL_LINKS.map(pageRow)}</div>

        {/* RECENTS: the heading opens the Jobs page; the filter sits at its end. */}
        <section ref={recentBox} aria-labelledby="rail-recent-label" data-testid="rail-recent" data-filter-open={filterOpen} className="wk-rail-recent"
          onBlur={(e) => { if (filterOpen && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) dismiss(); }}>
          <div className="wk-rail-sec-row">
            <a id="rail-recent-label" href={JOBS_ITEM.path} onClick={go(JOBS_ITEM.path)} data-testid={JOBS_ITEM.testId} data-nav-dest="page:jobs"
              title="Recents · All jobs" aria-current={on === 'jobs' ? 'page' : undefined} className="wk-rail-link wk-rail-jobs">Recents</a>
            {chatReady && (
              <button type="button" data-testid="rail-recent-filter" className="wk-rail-icon-btn" ref={filterButton}
                aria-expanded={filterOpen} aria-controls="rail-recent-options" aria-label="Filter recents"
                title={filtered ? 'Edit active filters' : 'Filter recents'} data-filtered={filtered}
                onClick={() => setPopup(filterOpen ? null : 'filters')}>
                <SlidersHorizontal size={15} aria-hidden />
              </button>
            )}
          </div>
          <div id="rail-recent-list">
          {chatReady && (
            <>
              <div hidden={!filterOpen} id="rail-recent-options" className="wk-rail-filters" role="group" aria-label="Recent filters"
                ref={filterOpen ? surface : undefined}>
                <div className="wk-rail-filter-head">
                  <span>Filter recents</span>
                  {filtered && <button type="button" className="wk-link" onClick={() => { filter(RECENT_DEFAULTS); (phone ? filterButton : keyword).current?.focus(); }}>Reset filters</button>}
                </div>
                <input type="search" ref={keyword} className="wk-field wk-input" data-testid="rail-recent-keyword" aria-label="Filter by keyword"
                  placeholder="Keyword or project" value={filters.keyword} onChange={(e) => filter({ keyword: e.target.value })} />
                <span className="wk-rail-filter-label">Status</span>
                <Segmented label="Status" value={filters.state} options={[
                  { label: 'All', value: 'all' }, { label: 'Active', value: 'active' }, { label: 'Finished', value: 'finished' },
                ]} onChange={(state) => filter({ state })} />
                <span className="wk-rail-filter-label">Last activity</span>
                <Segmented label="Last activity" value={filters.days} options={[
                  { label: '24h', value: '1' }, { label: '7 days', value: '7' },
                  { label: '30 days', value: '30' }, { label: 'All', value: 'all' },
                ]} onChange={(days) => filter({ days })} />
              </div>
              <div className="wk-rail-results">
                <span role="status">{filterOpen || filtered ? `${activity.length} ${activity.length === 1 ? 'result' : 'results'}` : 'Last 7 days'}</span>
                {filtered && !filterOpen && <button type="button" className="wk-link" onClick={() => filter(RECENT_DEFAULTS)}>Reset filters</button>}
              </div>
              {history.failed && <p className="wk-field-note">Some chat history is unavailable.</p>}
              {activity.slice(0, limit).map(recentRow)}
              {activity.length > limit && <button type="button" className="wk-rail-showmore" data-testid="rail-recent-more"
                onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show {Math.min(activity.length - limit, PAGE_SIZE)} more</button>}
              {runsKnown && !runsFailed && activity.length === 0 && <p className="wk-field-note wk-rail-no-results">
                {filtered ? 'No matches.' : 'No recent activity.'}
              </p>}
            </>
          )}
          {!chatReady && (
          <>
            {groups.map((g, gi) => {
              const key = g.projectId ?? '';
              // A project fold holding the session on screen opens for this view.
              const foldId = `group:${key}`;
              const groupPeek = collapsed.has(key) && rowHere(g.sessions) && !shut(foldId);
              const folded = collapsed.has(key) && !groupPeek;
              const listId = `rail-group-list-${gi}`;
              const needs = g.sessions.reduce((n, s) => n + s.badge, 0);
              const rows = g.sessions;
              return (
              <div key={g.projectId ?? 'unfiled'} data-testid="rail-group" data-project-id={g.projectId ?? ''} data-folded={folded ? 'true' : 'false'}>
                <div className="wk-rail-group-row">
                  <button
                    type="button"
                    data-testid="rail-group-toggle"
                    className="wk-rail-group wk-rail-group-toggle"
                    aria-expanded={!folded}
                    aria-controls={folded ? undefined : listId}
                    title={g.name}
                    onClick={() => { if (!folded && rowHere(g.sessions)) keepShut(foldId); if (!groupPeek) toggle(key); }}
                  >
                    <ChevronRight size={12} aria-hidden className="wk-rail-fold-chevron" />
                    <span className="wk-rail-group-name">{g.name}</span>
                    {folded && needs > 0 && (
                      <span data-testid="rail-group-needs" className="wk-rail-badge wk-rail-badge--row" title={needsYouWords(needs)} aria-label={needsYouWords(needs)}>{needs}</span>
                    )}
                  </button>
                  {g.projectId !== null && g.projectId !== '' && (
                    <span className="wk-rail-group-icons">
                      <button
                        type="button"
                        data-testid="rail-group-new"
                        aria-label={`New work in ${g.name}`}
                        title={`New work in ${g.name}`}
                        className="wk-rail-icon-btn"
                        onClick={() => openLaunchWizard({ projectId: g.projectId, composerKey: 'desk' })}
                      >
                        <Plus size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        data-testid="rail-group-view"
                        aria-label={`Open ${g.name}`}
                        title={`Open ${g.name}`}
                        className="wk-rail-icon-btn"
                        onClick={() => { navigate(projectDetailPath(g.projectId!)); }}
                      >
                        <LayoutGrid size={14} aria-hidden />
                      </button>
                    </span>
                  )}
                  {g.projectId === null && (
                    <span className="wk-rail-group-icons">
                      <button
                        type="button"
                        data-testid="rail-group-view-unfiled"
                        aria-label="Open work not in a project"
                        title="Open work not in a project"
                        className="wk-rail-icon-btn"
                        onClick={() => { navigate(projectDetailPath('default')); }}
                      >
                        <LayoutGrid size={14} aria-hidden />
                      </button>
                    </span>
                  )}
                </div>
                {!folded && (
                  <div id={listId} className="wk-rail-group-list">
                    {rows.map((s) => {
                      const words = railRowWords(s, now);
                      return (
                      <div key={s.id} className="wk-rail-session-row" data-move-row={s.id}>
                        <a
                          href={s.path}
                          onClick={go(s.path)}
                          data-testid="rail-session"
                          data-session-id={s.id}
                          data-run-id={s.runId}
                          data-run-ids={s.runIds.join(' ')}
                          data-state={s.state}
                          data-status={s.status.word}
                          data-badge={s.badge}
                          title={words.title}
                          aria-label={words.label}
                          aria-current={s.id === currentChat || pathname === s.path ? 'page' : undefined}
                          className="wk-rail-session"
                        >
                          <span aria-hidden data-testid="rail-session-dot" data-tone={s.status.tone} className={`wk-desk-dot wk-rail-dot wk-rail-dot--${s.status.tone}`} />
                          <span className="wk-rail-session-title">{s.title}</span>
                          {s.tag !== null && <span data-testid="rail-session-tag" className="wk-rail-session-tag">· {s.tag}</span>}
                          {s.badge > 0 && <span aria-hidden className="wk-rail-badge wk-rail-badge--row">{s.badge}</span>}
                        </a>
                        <MoveToProject session={s} projectId={g.projectId} runs={runs} />
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })}
            {recent.hidden > 0 && (
              <a href={JOBS_ITEM.path} onClick={go(JOBS_ITEM.path)} data-testid="rail-recent-hidden" className="wk-rail-showmore wk-rail-alljobs">{recent.hidden} more in Jobs</a>
            )}
          </>
          )}
          </div>
        </section>
      </div>

      {foot}
      {/* DES-SYSTEM-VIEW: Nerve Center, pinned last — the one way to the system dashboard. Its own dock
          so it stays on screen at the bottom of the phone drawer, which scrolls as one. */}
      <div className="wk-nc-dock" data-testid="rail-nerve-dock">
        <NerveCenterTile navigate={navigate} pathname={pathname} waitingOnYou={count} needs={settled.phase} />
      </div>
    </nav>
  );
}
