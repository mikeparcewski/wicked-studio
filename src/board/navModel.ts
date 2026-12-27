import { mcpPath } from '../api/mcp.js';
import { skillsPath } from '../api/skills.js';
import { SOURCES_PATH } from '../api/sources.js';
import { PAGE_NAMES } from './pageNames.js';
import { SETTINGS_SCHEDULES_PATH } from './settingsTabs.js';

/**
 * THE SIDEBAR (operator 2026-12-21). Top to bottom:
 *
 *   New · Search
 *   Insights · Projects · Repositories · Apps      (`SIDEBAR_LINKS`; the last three carry a plus)
 *   Recents                                        (its heading opens the Jobs page)
 *   Learn · Governance · Behaviors · Settings      (the foot; the two groups open a menu, `navGroups`)
 *   Nerve Center
 *
 * Home is the wordmark at the rail's top. Understand is the second page of Insights (`INSIGHT_PAGES`: both pages
 * show the pair), and "Build & settings" (`/build`, the list of these pages) is linked from
 * Settings. A project's page keeps its own tabs (`/projects/:id?tab=`): they scope a view to the project, which the
 * sidebar does not. The old global Desk addresses (`/?tab=…[&at=…]`) only redirect (`legacyDeskTarget`). Pure.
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

export type NavId = 'home' | 'projects' | 'jobs' | 'apps' | 'repos' | 'sources' | 'report' | 'understand' | 'evaluate' | 'steering' | 'memory' | 'agents' | 'learn' | 'mcp' | 'plugins' | 'skills' | 'workflows' | 'settings';

export interface NavItem {
  id: NavId;
  label: string;
  path: string;
  testId: string;
  /** Address prefixes that make this item the current page (besides `path` itself). */
  under: readonly string[];
}

const PROJECTS_ITEM: NavItem = { id: 'projects', label: PAGE_NAMES.projects, path: PROJECTS_PATH, testId: 'nav-projects', under: [PROJECTS_PATH] };
const REPOS_ITEM: NavItem = { id: 'repos', label: PAGE_NAMES.repos, path: DESK_VIEW_PATH.repositories, testId: 'nav-repos', under: ['/repos', '/repo-detail'] };
const APPS_ITEM: NavItem = { id: 'apps', label: PAGE_NAMES.apps, path: '/apps', testId: 'nav-apps', under: ['/apps'] };
/** Insights: the sidebar's link opens the first of its two pages and stays marked on both. */
const REPORT_ITEM: NavItem = { id: 'report', label: PAGE_NAMES.report, path: DESK_VIEW_PATH.report, testId: 'nav-report', under: ['/report', '/understand'] };

/** The sidebar's own links, in order (operator 2026-12-21). */
export const SIDEBAR_LINKS: readonly NavItem[] = [REPORT_ITEM, PROJECTS_ITEM, REPOS_ITEM, APPS_ITEM];

/** The two pages behind Insights, as the pair of links on top of both of them. */
export const INSIGHT_PAGES: readonly { id: 'report' | 'understand'; label: string; path: string; testId: string }[] = [
  { id: 'report', label: PAGE_NAMES.report, path: DESK_VIEW_PATH.report, testId: 'insights-link-report' },
  { id: 'understand', label: PAGE_NAMES.understand, path: DESK_VIEW_PATH.understand, testId: 'nav-understand' },
];

/** The Jobs page: the heading over the recent work opens it. */
export const JOBS_ITEM: NavItem = { id: 'jobs', label: PAGE_NAMES.jobs, path: DESK_VIEW_PATH.runs, testId: 'rail-all-jobs', under: ['/jobs'] };

export type NavGroupId = 'govern' | 'behaviors';

/** Pages behind one button at the rail's foot: the button opens a menu of them. */
export interface NavGroup { id: NavGroupId; label: string; items: readonly NavItem[] }

/**
 * Data sources (DES-APPS-001 §5): in Behaviors only when the connected crew serves them
 * (`HealthCapabilities.apps.uploads`); `/sources` stays reachable by address and from Build & settings either way.
 */
export const SOURCES_ITEM: NavItem = { id: 'sources', label: PAGE_NAMES.sources, path: SOURCES_PATH, testId: 'nav-sources', under: [SOURCES_PATH] };

/** The two groups at the foot, in order: how the work is governed, and what helpers can do. */
export const NAV_GROUPS: readonly NavGroup[] = [
  { id: 'govern', label: 'Governance', items: [
    { id: 'steering', label: PAGE_NAMES.steering, path: DESK_VIEW_PATH.steer, testId: 'nav-steering', under: ['/rules', '/steering'] },
    { id: 'memory', label: PAGE_NAMES.memory, path: DESK_VIEW_PATH.memory, testId: 'nav-memory', under: ['/memory'] },
    { id: 'evaluate', label: PAGE_NAMES.evals, path: DESK_VIEW_PATH.evaluate, testId: 'nav-evaluate', under: ['/testing'] },
    { id: 'agents', label: PAGE_NAMES.agents, path: DESK_VIEW_PATH.agents, testId: 'nav-agents', under: ['/agents'] },
  ] },
  { id: 'behaviors', label: 'Behaviors', items: [
    { id: 'skills', label: PAGE_NAMES.skills, path: skillsPath(), testId: 'nav-skills', under: ['/skills'] },
    SOURCES_ITEM,
    { id: 'mcp', label: PAGE_NAMES.mcp, path: mcpPath(), testId: 'nav-mcp', under: ['/mcp'] },
    { id: 'plugins', label: PAGE_NAMES.plugins, path: '/plugins', testId: 'nav-plugins', under: ['/plugins', '/editors'] },
    { id: 'workflows', label: PAGE_NAMES.workflows, path: '/workflows', testId: 'nav-workflows', under: ['/workflows'] },
  ] },
];

/** What the connected crew serves, as far as the sidebar is concerned. */
export interface NavOptions {
  /** crew serves Apps data sources: the Data sources entry is in Behaviors. */
  sources?: boolean;
}

/** Learn's address (program DES-LEARN §3): Style · Rules · Personality · Brand. */
export const LEARN_PATH = '/learn';

/** Learn's sidebar entry: first at the rail's foot, always (operator 2026-11-04). */
export const LEARN_ITEM: NavItem = { id: 'learn', label: PAGE_NAMES.learn, path: LEARN_PATH, testId: 'nav-learn', under: [LEARN_PATH] };

/** The Desk. `/` is the chat, so the sidebar's Home (the wordmark) and every link to the Desk name it. */
export const WORKSPACE_OVERVIEW = '/?workspace=desk';
/** The Desk with its first-run setup open. */
export const WORKSPACE_SETUP = WORKSPACE_OVERVIEW + '&setup=1';

/** The foot's groups for what the connected crew serves. */
export function navGroups(opts: NavOptions = {}): readonly NavGroup[] {
  if (opts.sources === true) return NAV_GROUPS;
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.id !== 'sources') }));
}

/** The group that holds the page the address is on (one of its items is that page), or null. */
export function groupHolding(groups: readonly NavGroup[], on: NavId | null): NavGroup | null {
  if (on === null) return null;
  return groups.find((g) => g.items.some((i) => i.id === on)) ?? null;
}

/** Build & settings' links, in order. */
export const BUILD_LINKS: readonly { id: string; label: string; path: string; testId: string; hint: string }[] = [
  { id: 'skills', label: PAGE_NAMES.skills, path: skillsPath(), testId: 'build-link-skills', hint: 'What your helpers know how to do, and what they are given when they start' },
  { id: 'mcp', label: PAGE_NAMES.mcp, path: mcpPath(), testId: 'build-link-mcp', hint: 'The tools agents can call, and when they need your approval' },
  { id: 'plugins', label: PAGE_NAMES.plugins, path: '/plugins', testId: 'build-link-plugins', hint: 'Editor plugins, and making one' },
  { id: 'workflows', label: PAGE_NAMES.workflows, path: '/workflows', testId: 'build-link-workflows', hint: 'The steps a job goes through' },
  { id: 'sources', label: PAGE_NAMES.sources, path: SOURCES_PATH, testId: 'build-link-sources', hint: 'The databases, APIs, files and trackers your work reads from, and what agents may see or query' },
  { id: 'schedules', label: PAGE_NAMES.schedules, path: SETTINGS_SCHEDULES_PATH, testId: 'build-link-schedules', hint: 'When Studio reviews recent work and runs evaluations by itself' },
  { id: 'settings', label: PAGE_NAMES.system, path: '/system', testId: 'build-link-settings', hint: 'Helpers, notifications and the theme for this computer' },
];

/** Settings, last at the rail's foot. Its page links Build & settings (`/build`), so that page is under it too. */
export const SETTINGS_ITEM: NavItem = {
  id: 'settings', label: PAGE_NAMES.system, path: '/system', testId: 'rail-workspace-settings', under: ['/system', '/theme', BUILD_PATH],
};

const within = (pathname: string, prefix: string): boolean => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The sidebar item the address is on (one at most), or null (a session, Nerve Center…). `home` is the
 *  wordmark: Home and Needs you in full. A project's own page is under Projects. */
export function navCurrent(pathname: string, opts: NavOptions = {}): NavId | null {
  if (pathname === '/' || within(pathname, '/needs')) return 'home';
  for (const item of [...SIDEBAR_LINKS, JOBS_ITEM, LEARN_ITEM, ...navGroups(opts).flatMap((g) => g.items), SETTINGS_ITEM]) {
    if (item.under.some((p) => within(pathname, p))) return item.id;
  }
  // Without the sidebar entry, /sources is one of Build & settings' pages (BUILD_LINKS), which is under Settings.
  return within(pathname, SOURCES_PATH) ? 'settings' : null;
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
