import { mcpPath } from '../api/mcp.js';
import { skillsPath } from '../api/skills.js';
import { SOURCES_PATH } from '../api/sources.js';
import { PAGE_NAMES } from './pageNames.js';

/**
 * THE SIDEBAR (ui-v2 nav regroup, operator 2026-10-26; mockup `desk-home-redesign`): the Desk's page
 * tabs (Work · Runs · Repositories · Report · More ▾) became three groups of pages in the rail, each
 * page at an address of its own:
 *
 *   WORK     Projects · Jobs · Repositories (· Data sources when crew serves them)
 *   INSIGHT  Report · Understand · Evaluate
 *   GOVERN   Steering · Memory · Agents
 *
 * Home is the wordmark at the rail's top (operator 2026-10-27: "remove Home from WORK, the wordmark
 * goes Home"); Projects is WORK's first item and its primary one (`primary`, a calm marker).
 * At the rail's foot, above the Nerve Center tile: Learn, then ONE "Build & settings" entry (a page
 * listing Skills, MCP, Plugins, Workflows and Settings, the rail's old Workspace links). Learn sits there
 * always (operator 2026-11-04: "move learn above build & settings permanently (the home screen does the
 * first time stuff well)"). Each heading folds, and the rail folds to its headings' icons (studio-sidebar-1104,
 * `SIDEBAR_SECTIONS`, `RAIL_HEADINGS`). A project's page keeps its own tabs (`/projects/:id?tab=`): they
 * scope a view to the project, which the sidebar does not. The old global Desk addresses
 * (`/?tab=…[&at=…]`) only redirect (`legacyDeskTarget`). Pure.
 */
/** A Desk view: the global ones are pages (`DESK_VIEW_PATH`), a project's are its tabs. */
export type DeskView = 'work' | 'inbox' | 'runs' | 'repositories' | 'report' | 'understand' | 'steer' | 'memory' | 'agents' | 'evaluate';
/** The views whose page another component owns (App renders it; the Desk only hosts it on a project). */
export type HostedView = 'repositories' | 'steer' | 'memory' | 'agents' | 'evaluate';
export const HOSTED_VIEWS: readonly HostedView[] = ['repositories', 'steer', 'memory', 'agents', 'evaluate'];
export function isHostedView(v: DeskView): v is HostedView { return (HOSTED_VIEWS as readonly string[]).includes(v); }

/** Each global view's own address (a hosted page's home; its sub-pages are its own addresses). */
export const DESK_VIEW_PATH: Record<DeskView, string> = {
  work: '/', inbox: '/needs', runs: '/jobs', repositories: '/repos', report: '/report', understand: '/understand',
  steer: '/rules', memory: '/memory', agents: '/agents', evaluate: '/testing/evals',
};

/** The page that lists Skills, MCP, Plugins, Workflows and Settings. */
export const BUILD_PATH = '/build';

/** The projects page (for now the projects list; a designed Projects home follows its mockup). */
export const PROJECTS_PATH = '/projects';

export type NavId = 'home' | 'projects' | 'jobs' | 'apps' | 'repos' | 'sources' | 'report' | 'understand' | 'evaluate' | 'steering' | 'memory' | 'agents' | 'build' | 'learn';

export interface NavItem {
  id: NavId;
  label: string;
  path: string;
  testId: string;
  /** Address prefixes that make this item the current page (besides `path` itself). */
  under: readonly string[];
  /** The group's primary entry (Projects): drawn a little stronger, never louder than the current page. */
  primary?: true;
}

export type NavGroupId = 'work' | 'insight' | 'govern';

/**
 * A group of pages under a heading that folds. `home` is the page the heading's own link opens (its icon, in
 * the full sidebar and in the icon rail): one of its items, its primary or first one (Work: Projects, Insight:
 * Report, Govern: Steering). Home itself stays the wordmark's alone (operator 2026-10-27).
 */
export interface NavGroup { id: NavGroupId; label: string; home: NavId; items: readonly NavItem[] }

export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'work', label: 'Work', home: 'projects', items: [
    { id: 'projects', label: PAGE_NAMES.projects, path: PROJECTS_PATH, testId: 'nav-projects', under: [PROJECTS_PATH], primary: true },
    { id: 'jobs', label: PAGE_NAMES.jobs, path: DESK_VIEW_PATH.runs, testId: 'nav-jobs', under: ['/jobs'] },
    { id: 'apps', label: PAGE_NAMES.apps, path: '/apps', testId: 'nav-apps', under: ['/apps'] },
    { id: 'repos', label: PAGE_NAMES.repos, path: DESK_VIEW_PATH.repositories, testId: 'nav-repos', under: ['/repos', '/repo-detail'] },
  ] },
  { id: 'insight', label: 'Insight', home: 'report', items: [
    { id: 'report', label: PAGE_NAMES.report, path: DESK_VIEW_PATH.report, testId: 'nav-report', under: ['/report'] },
    { id: 'understand', label: PAGE_NAMES.understand, path: DESK_VIEW_PATH.understand, testId: 'nav-understand', under: ['/understand'] },
    { id: 'evaluate', label: PAGE_NAMES.evals, path: DESK_VIEW_PATH.evaluate, testId: 'nav-evaluate', under: ['/testing'] },
  ] },
  { id: 'govern', label: 'Govern', home: 'steering', items: [
    { id: 'steering', label: PAGE_NAMES.steering, path: DESK_VIEW_PATH.steer, testId: 'nav-steering', under: ['/rules', '/steering'] },
    { id: 'memory', label: PAGE_NAMES.memory, path: DESK_VIEW_PATH.memory, testId: 'nav-memory', under: ['/memory'] },
    { id: 'agents', label: PAGE_NAMES.agents, path: DESK_VIEW_PATH.agents, testId: 'nav-agents', under: ['/agents'] },
  ] },
];

/**
 * Data sources (DES-APPS-001 §5; operator 2026-11-03: "should go in sidebar"): last in Work, after Repositories — the
 * code and the data the work reads from (agreed Work order: Projects, Jobs, Apps, Repositories, Data sources). Placed by `navGroups` only when the connected crew serves data sources
 * (`HealthCapabilities.apps.uploads`); `/sources` stays reachable by address and from Build & settings either way.
 */
export const SOURCES_ITEM: NavItem = { id: 'sources', label: PAGE_NAMES.sources, path: SOURCES_PATH, testId: 'nav-sources', under: [SOURCES_PATH] };

/** What the connected crew serves, as far as the sidebar is concerned. */
export interface NavOptions {
  /** crew serves Apps data sources: the Data sources entry is in Work. */
  sources?: boolean;
}

/** Learn's address (program DES-LEARN §3): Style · Rules · Personality · Brand. */
export const LEARN_PATH = '/learn';

/** Learn's sidebar entry: at the rail's foot, above Build & settings, always (operator 2026-11-04). */
export const LEARN_ITEM: NavItem = { id: 'learn', label: PAGE_NAMES.learn, path: LEARN_PATH, testId: 'nav-learn', under: [LEARN_PATH] };

/** The Desk. `/` is the chat, so the sidebar's Home (the wordmark) and every link to the Desk name it. */
export const WORKSPACE_OVERVIEW = '/?workspace=desk';
/** The Desk with its first-run setup open. */
export const WORKSPACE_SETUP = WORKSPACE_OVERVIEW + '&setup=1';

/** The sidebar's groups for what the connected crew serves. */
export function navGroups(opts: NavOptions = {}): readonly NavGroup[] {
  return NAV_GROUPS.map((g) => {
    let items = g.items;
    // Last in Work (the agreed order: Projects, Jobs, Apps, Repositories, Data sources).
    if (g.id === 'work' && opts.sources === true) items = [...items, SOURCES_ITEM];
    return items === g.items ? g : { ...g, items };
  });
}

/** A heading that folds: the page groups, then Recent (the sessions, under them). */
export type SidebarSectionId = NavGroupId | 'recent';

/** Every heading that folds, in the rail's order: the ids `studio.sidebar.v1` may name. */
export const SIDEBAR_SECTIONS: readonly SidebarSectionId[] = [...NAV_GROUPS.map((g) => g.id), 'recent'];

/** What is open when nothing is saved, nothing saved can be read, or nothing was open (operator 2026-11-04:
 *  "If there was nothing or no 'cookie', work would be expanded by default"). */
export const DEFAULT_OPEN_SECTIONS: readonly SidebarSectionId[] = ['work'];

/** The group whose heading holds the page the address is on (one of its items is that page), or null. */
export function groupHolding(groups: readonly NavGroup[], on: NavId | null): NavGroup | null {
  if (on === null) return null;
  return groups.find((g) => g.items.some((i) => i.id === on)) ?? null;
}

/** A heading's home page (every group's home is one of its items: tests/sidebarSections.test.tsx pins it). */
export function groupHome(g: NavGroup): NavItem {
  return g.items.find((i) => i.id === g.home) ?? g.items[0]!;
}

/** Build & settings' links, in order: the rail's old Workspace group. */
export const BUILD_LINKS: readonly { id: string; label: string; path: string; testId: string; hint: string }[] = [
  { id: 'skills', label: PAGE_NAMES.skills, path: skillsPath(), testId: 'build-link-skills', hint: 'What your helpers know how to do, and what they are given when they start' },
  { id: 'mcp', label: PAGE_NAMES.mcp, path: mcpPath(), testId: 'build-link-mcp', hint: 'The tools agents can call, and when they need your approval' },
  { id: 'plugins', label: PAGE_NAMES.plugins, path: '/plugins', testId: 'build-link-plugins', hint: 'Editor plugins, and making one' },
  { id: 'workflows', label: PAGE_NAMES.workflows, path: '/workflows', testId: 'build-link-workflows', hint: 'The steps a job goes through' },
  { id: 'sources', label: PAGE_NAMES.sources, path: SOURCES_PATH, testId: 'build-link-sources', hint: 'The databases, APIs, files and trackers your work reads from, and what agents may see or query' },
  { id: 'settings', label: PAGE_NAMES.system, path: '/system', testId: 'build-link-settings', hint: 'Helpers, notifications and the theme for this computer' },
];

export const BUILD_ITEM: NavItem = {
  id: 'build', label: PAGE_NAMES.build, path: BUILD_PATH, testId: 'desk-rail-build',
  under: [BUILD_PATH, ...BUILD_LINKS.map((l) => l.path), '/theme', '/editors'],
};

const within = (pathname: string, prefix: string): boolean => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The sidebar item the address is on (one at most), or null (a session, Nerve Center…). `home` is the
 *  wordmark: Home and Needs you in full. A project's own page is under Projects. */
export function navCurrent(pathname: string, opts: NavOptions = {}): NavId | null {
  if (pathname === '/' || within(pathname, '/needs')) return 'home';
  // Without the sidebar entry, /sources is a Build & settings page (BUILD_LINKS), so that one is current.
  for (const item of [...NAV_GROUPS.flatMap((g) => g.items), ...(opts.sources === true ? [SOURCES_ITEM] : []), LEARN_ITEM, BUILD_ITEM]) {
    if (item.under.some((p) => within(pathname, p))) return item.id;
  }
  return null;
}

/** An `at` an old Desk address carried, if it is a path on this site (never another origin). */
function localPath(at: string | null): string | null {
  if (at === null || !at.startsWith('/') || at.startsWith('//') || at.startsWith('/\\')) return null;
  return at;
}

const VIEWS = Object.keys(DESK_VIEW_PATH) as DeskView[];

/**
 * Where an old global Desk address lands, or null when the address names no tab (it is Home). A hosted
 * view lands on the page its `at` named (else that page's home); Jobs, Report and Understand keep the
 * rest of the query (`/?tab=report&focus=spend` → `/report?focus=spend`); an unknown tab is Home.
 * With `chatHome` the chat is at `/`, so an old link to the Desk itself opens WORKSPACE_OVERVIEW.
 */
export function legacyDeskTarget(search: string, chatHome = false): string | null {
  const q = new URLSearchParams(search);
  const tab = q.get('tab');
  // Resume belongs to the workspace wizard even when chat owns the home page.
  // Explicit conversation and draft links keep their identity.
  if (q.get('setup') === '1' && !q.has('conversation') && !q.has('draft') &&
      (tab === 'work' || (tab === null && q.get('workspace') !== 'desk'))) return WORKSPACE_SETUP;
  if (tab === null) return null;
  if (chatHome) {
    if (tab === 'projects') return PROJECTS_PATH;
    if (tab === 'work') return WORKSPACE_OVERVIEW;
    if (tab === 'needs') return DESK_VIEW_PATH.inbox;
    if (tab === 'jobs') return DESK_VIEW_PATH.runs;
  }
  const view = VIEWS.find((v) => v === tab);
  if (view === undefined) return '/';
  if (isHostedView(view)) return localPath(q.get('at')) ?? DESK_VIEW_PATH[view];
  q.delete('tab');
  q.delete('at');
  const rest = q.toString();
  return `${DESK_VIEW_PATH[view]}${rest === '' ? '' : `?${rest}`}`;
}
