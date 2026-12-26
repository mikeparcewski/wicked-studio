import { useCallback, useEffect, useState } from 'react';
import { isSteeringSection, isSteeringType, type SteeringSection } from '../api/steering.js';
import { isTestingSubPage } from '../api/testing.js';
import { announceHistoryChange, announceNavigateAway, inAppEntryState, isInAppEntry, replacedEntryState } from './useHistoryState.js';

// `everything` is "See everything" (`/everything`, DES-STUDIO-REBUILD-001 §5.4, slices S15c/S17a): five
// tabs — Sessions, Everything made, Helpers, Handed over, Projects — selected by `?tab=`; the Sessions tab keeps
// `?filter=` and takes `?project=` for one project's sessions. X1 (operator ruling 2026-10-09: "we
// should just remove these"): the addresses that once MOVED onto it or onto a session — `/chats`, `/work`, `/execute`, `/vibe`, `/demo`, `/make`, the bare `/runs`, `/runs/:id[/timeline]`,
// every `/p/:id/…` project-shell address and `/chat/…` — no longer redirect: each is a dead address
// ({@link RETIRED_ADDRESSES}) and parses to `not-found`. `/projects` came back as a page of its own
// (operator 2026-10-27: Projects is WORK's first sidebar item): the projects list.
// `steering` is the Steer surface (`/steering/{policies,proposals}`, hosted on the Desk's Steer tab):
// the rules helpers are held to — Policies (the seven-type rule corpus; the seven types are a
// `?type=` FILTER on one list) and Proposals (policy proposals waiting on review). The panels it
// absorbed (`wiki`, the old `policies` settings panel, the standalone `proposals` review queue) and
// its own retired sections (`/steering/dashboard`, `/steering/memories`) parse to `steering` with no
// section; `legacySteeringTarget` (useLegacyRedirect.ts) says where each lands.
// `memory` is the Memory page (`/memory[?view=proposals]`, hosted on the Desk's Memory tab): what
// helpers remember, and the memory proposals waiting on review (operator 2026-10-17: "memories and
// steering are separate").
// `testing` is the Testing surface (`/testing/:page` — campaigns/evals; campaigns is
// the landing, and the retired `/testing/harness` redirects onto it);
// the flat campaign panels it absorbed (`campaigns`, `campaign-detail`) are gone
// from this union — their old paths parse to `testing` and `useTestingRedirect`
// rewrites the address onto `/testing/campaigns[...]`.
// The orphaned `coverage` and `domain` settings panels retired in the same wave:
// their paths parse to `system` and `useRetiredSettingsRedirect` rewrites the
// address onto `/system`.
// `jobs`, `report` and `understand` (the ui-v2 nav regroup, 2026-10-26) are the Desk's old Runs, Report and
// Understand tabs as pages of their own (`/jobs`, `/report[?focus=]`, `/understand`); `build` is Build &
// settings (`/build`), the list of Skills, MCP, Plugins, Workflows and Settings. Flat: deeper spellings
// are dead addresses. The old `/?tab=…` Desk addresses redirect onto them (`legacyDeskTarget`).
// `not-found` is the honest dead-address state (usability review #4): an address
// that matches NO page renders a not-found view that PRESERVES the typed URL and
// offers the way out — it never silently normalizes onto a nearby default. Only
// the steering, settings and testing normalizers (wiki/policies/proposals, the retired steering
// sections, coverage/domain, the flat campaigns) still redirect.
// `skills` is the Skills file manager (`/skills`, the skills keystone) — the catalog of the
// daemon's effective plugin root. A flat panel with no sub-routes: the one skill a deep link
// opens rides `?skill=<name>` in `search` (read via `readSkillDeepLink`), never a path segment.
// `watch` is the Watchtower (`/watch`, DES-STUDIO-REBUILD-001 §5.4, slice S14): TR's feed. Flat.
// `mcp` is the MCP tools page (`/mcp`, DES-MCP-TOOLS-001 §7): the registered servers, their tools and
// the policy matrix. Flat like `skills`: one server row a deep link opens rides `?server=<name>`.
// `run-events` / `run-files` (studio wave 1, "raw in one step"): a run's raw event JSON and its
// worktree files/diff as REAL routes — `/runs/:id/events`, `/runs/:id/files` — so the palette
// verb that opens them is one history entry and browser Back returns to where you were. The run
// id rides in `artifactId` (NOT `runId`: no run-selected machinery, no legacy shell redirect).
export type Panel = 'home' | 'needs' | 'projects' | 'jobs' | 'report' | 'understand' | 'build' | 'runs' | 'run-events' | 'run-files' | 'workflows' | 'skills' | 'mcp' | 'steering' | 'memory' | 'testing' | 'repos' | 'system' | 'theme' | 'repo-detail' | 'project-detail' | 'session' | 'editors' | 'watch' | 'rules' | 'everything' | 'product' | 'project-requirements' | 'plugins' | 'agents' | 'learn' | 'insights' | 'health' | 'sources' | 'apps' | 'not-found';

/** Every panel, exhaustively (the compile-time check below fails when the union grows without it). */
export const ALL_PANELS = ['home', 'needs', 'projects', 'jobs', 'report', 'understand', 'build', 'runs', 'run-events', 'run-files', 'workflows', 'skills', 'mcp', 'steering', 'memory', 'testing', 'repos', 'system', 'theme', 'repo-detail', 'project-detail', 'session', 'editors', 'watch', 'rules', 'everything', 'product', 'project-requirements', 'plugins', 'agents', 'learn', 'insights', 'health', 'sources', 'apps', 'not-found'] as const satisfies readonly Panel[];
type MissingPanel = Exclude<Panel, (typeof ALL_PANELS)[number]>;
export const PANELS_EXHAUSTIVE: MissingPanel extends never ? true : MissingPanel = true;

const PANELS: Panel[] = ['runs', 'workflows', 'skills', 'mcp', 'plugins', 'agents', 'repos', 'system', 'theme', 'repo-detail', 'watch', 'learn', 'insights', 'health', 'sources'];
/** studio#157's Product view retired (operator 2026-10-12): `/product[?project=<id>]` only redirects —
 *  to that project's dashboard (its Requirements section), or to the projects list. */
export function productRedirectPath(search: string): string {
  const projectId = new URLSearchParams(search).get('project');
  return projectId !== null && projectId !== '' && projectId !== 'default'
    ? `${projectDetailPath(projectId)}#requirements`
    : '/everything?tab=projects';
}

/** The Agents page (DES-seats-page) and the address that opens one agent's modal on it. */
export const AGENTS_PATH = '/agents';
export function agentFixPath(key: string): string {
  return `${AGENTS_PATH}?fix=${encodeURIComponent(key)}`;
}

/** A project's requirements list (`/projects/:id/requirements`), the dashboard section's "See all". */
export function projectRequirementsPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/requirements`;
}

/**
 * X1: the RETIRED addresses — the S15c / S16a moves, removed by operator ruling (2026-10-09). Each
 * parses to `not-found`; `tests/notFoundRoute.test.tsx` pins the parse and `tests/linksResolve.test.ts`
 * fails when a link studio builds lands on any of them (or on any other dead address). One example
 * per shape (`:id` segments are filled with a sample id).
 */
export const RETIRED_ADDRESSES: readonly string[] = [
  '/chats', '/work', '/execute', '/vibe', '/demo', '/make', '/runs',
  '/runs/:id', '/runs/:id/timeline',
  '/p/:id', '/p/:id/chronicle',
  '/p/:id/build', '/p/:id/build/new', '/p/:id/build/:id',
  '/p/:id/document', '/p/:id/document/:id', '/p/:id/video', '/p/:id/video/:id',
  '/p/:id/chat', '/p/:id/chat/:id', '/p/:id/campaigns',
  '/chat/new', '/chat/:id',
];

export interface Route {
  panel: Panel;
  /** True when panel === 'runs' and the launch form is open. */
  showLaunch: boolean;
  /** Non-null only when panel === 'repo-detail'. */
  repoId: string | null;
  /** True when panel === 'repos' and the register form should auto-open. */
  showRegisterRepo: boolean;
  /** True when the launch form is in chat mode (vs. work mode). */
  chatMode: boolean;
  /** Non-null only on `/projects/:id` (the project management page). */
  projectId: string | null;
  /** The addressed thing: a session id (`/s/:id`), a run (`/runs/:id/events|files`), an editor. */
  artifactId: string | null;
  /** Non-null only on `/testing/campaigns/:id` (DES-CAMPAIGN-001 §3.5 / TH-14) — the campaign
   *  label. The legacy flat `/campaigns/:id` parses to the same route while `useTestingRedirect`
   *  rewrites the address. */
  campaignId: string | null;
  /** The steering sub-section on `/steering/{policies,proposals}`. `null` while panel === 'steering'
   *  means an address that names no current sub-section (bare `/steering`, a legacy `/steering/:type`,
   *  the retired `/steering/dashboard` and `/steering/memories`, `/wiki`, `/policies`, `/proposals`)
   *  — `legacySteeringTarget` says where each lands. The Policies type filter is NOT a route field:
   *  it rides `?type=` in `search`, read via `readSteeringTypeFilter`. */
  steeringSection: SteeringSection | null;
  /** The testing sub-page on `/testing/:page` (`campaigns` | `evals`). `null` while
   *  panel === 'testing' means an address that names no page (bare `/testing`, the retired
   *  `/testing/harness`) — `useTestingRedirect` replaces those with the Campaigns landing. */
  testingPage: string | null;
  /** Non-null only on `/rules/:ruleId` (DES-STUDIO-REBUILD-001 §5.4, slice S12): the rule the Rules
   *  page opens. Bare `/rules` parses with `panel: 'rules'` and `ruleId: null`. */
  ruleId: string | null;
  /** S16a-4a: on `/s/:sessionId/a/:artifactKey` — the grown artifact's key (the morph store's own,
   *  decoded); its size rides `?size=` (read with `board/artifactAddress.ts`). Null everywhere else. */
  artifactKey: string | null;
}

/** Route options a caller can override; everything else takes its inert default. */
const INERT: Route = {
  panel: 'runs',
  showLaunch: false,
  repoId: null,
  showRegisterRepo: false,
  chatMode: false,
  projectId: null,
  artifactId: null,
  campaignId: null,
  steeringSection: null,
  testingPage: null,
  ruleId: null,
  artifactKey: null,
};

function route(over: Partial<Route>): Route {
  return { ...INERT, ...over };
}

function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

/** Where `/projects/:id` lands — the project management page (Edit + Archive/Restore). */
export function projectDetailPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/** A project's Settings tab (its name, description, archive and restore): `deskTabPath('settings', …)`'s address. */
export function projectSettingsPath(projectId: string): string {
  return `${projectDetailPath(projectId)}?tab=settings`;
}

/** A run's raw event JSON (`GET /runs/:id/events`) as a route — see `run-events`. */
export function runEventsPath(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}/events`;
}

/** A run's worktree files / whole-run diff as a route — see `run-files`. */
export function runFilesPath(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}/files`;
}

/**
 * Leave a routed view the way the operator arrived: browser Back when the current entry
 * was pushed by studio itself (so Back lands in studio), else `fallback` — a deep link
 * opened as the tab's first entry must never Back out of the app (wave 1 round 2).
 */
export function leaveRoute(navigate: Navigate, fallback = '/'): void {
  if (isInAppEntry()) window.history.back();
  else navigate(fallback);
}

function parse(pathname: string): Route {
  // A caller may hand a full address (`/everything?tab=made`, a palette row's href): the query is
  // not the route's business — `search` is read separately — so it is dropped before the split.
  const segs = pathname.split('?')[0]!.split('/');
  const [, first = '', second = '', third = '', fourth = ''] = segs;
  /** Nothing but empty segments from index `from` on — the whole address is the shape, not a prefix of it. */
  const restEmpty = (from: number): boolean => segs.slice(from).every((x) => x === '');
  // `/` is the Desk (DES-MERGE-001 §1.5, slice 5).
  if (first === '') {
    return route({ panel: 'home' });
  }
  // `/steering/{policies,proposals}` — the Steer surface's sub-sections. Bare `/steering`, a LEGACY
  // `/steering/:type` (a valid steering type — the seven pages collapsed into a `?type=` filter on
  // Policies) and the retired `/steering/dashboard` and `/steering/memories` parse with
  // `steeringSection: null`: they only redirect (`legacySteeringTarget`). An address that names none
  // of these (a typo'd `/steering/foo`) is a dead address — not-found, never a silent swap
  // (usability review #4).
  if (first === 'steering') {
    if (!second) return route({ panel: 'steering', steeringSection: null });
    if (isSteeringSection(second)) return route({ panel: 'steering', steeringSection: second });
    return isSteeringType(second) || second === 'dashboard' || second === 'memories'
      ? route({ panel: 'steering', steeringSection: null })
      : route({ panel: 'not-found' });
  }
  // `/memory` — the Memory page (its view rides `?view=`); deeper spellings are dead addresses.
  if (first === 'memory') return restEmpty(2) ? route({ panel: 'memory' }) : route({ panel: 'not-found' });
  // `/rules` and `/rules/:ruleId` — the Rules page (DES-STUDIO-REBUILD-001 §5.4, slice S12): the
  // address the old RuleManager held is a REAL route again, for every skin — DC's rule components
  // on one page frame; the steering grid stays reachable from it as "All rules".
  if (first === 'rules') {
    // `/rules/:ruleId/anything` names no page — not-found, never a silent swap onto the rule.
    if (third) return route({ panel: 'not-found' });
    return route({ panel: 'rules', ruleId: second ? safeDecode(second) : null });
  }
  // The RETIRED governance addresses: `/wiki` (the old Architecture Wiki page), `/policies` (the
  // old policies settings panel — merged into steering rules) and `/proposals` (the standalone
  // review queue) parse to `steering` with no section and only redirect (`legacySteeringTarget`):
  // `/proposals?type=memory` → Memory's proposals, any other `/proposals` → Steer's proposals.
  if (first === 'wiki' || first === 'policies' || first === 'proposals') {
    return route({ panel: 'steering', steeringSection: null });
  }
  // The RETIRED `coverage`/`domain` settings panels (orphaned, context-free) fold into the
  // System settings page — parsed here so it renders instantly, redirected (replace) by
  // `useRetiredSettingsRedirect` so bookmarks land on `/system`.
  if (first === 'coverage' || first === 'domain') {
    return route({ panel: 'system' });
  }
  // The RETIRED "General settings" overview (`/settings`, and any `/settings/...` under it; rail
  // restructure 2026-10-13): its links moved to the rail's Workspace group and the Configuration page
  // it listed is now "General" — parsed onto General so it renders instantly, redirected (replace) by
  // `useRetiredSettingsRedirect` so bookmarks land on `/system`.
  if (first === 'settings') {
    return route({ panel: 'system' });
  }
  // `/testing/:page` — the Testing surface: one page component, parameterized by sub-page
  // (campaigns / evals), with `/testing/campaigns/:id` addressing one campaign's
  // scoreboard (DES-CAMPAIGN-001 §3.5 / TH-14, MOVED here from the flat `/campaigns/:id`).
  // A bare `/testing` — and the RETIRED `/testing/harness` (its creation verbs folded into
  // the Campaigns landing's header) — parse with `testingPage: null`; `useTestingRedirect`
  // replaces both with the Campaigns landing's real URL (a move, not a typo).
  if (first === 'testing') {
    if (second === 'campaigns' && third) {
      return route({ panel: 'testing', testingPage: 'campaigns', campaignId: safeDecode(third) });
    }
    // A typo'd sub-page (`/testing/harnes`) is a dead address: not-found, never a silent swap.
    if (!second || second === 'harness') return route({ panel: 'testing', testingPage: null });
    return isTestingSubPage(second)
      ? route({ panel: 'testing', testingPage: second })
      : route({ panel: 'not-found' });
  }
  // The RETIRED flat campaign addresses: `/campaigns` and `/campaigns/:id` fold into the
  // Testing surface — parsed here so the pages render instantly, redirected (replace) by
  // `useTestingRedirect` so bookmarks land on the surface's real URL.
  if (first === 'campaigns') {
    return route({
      panel: 'testing',
      testingPage: 'campaigns',
      campaignId: second ? safeDecode(second) : null,
    });
  }
  // "See everything" (S15c). Deeper spellings are dead addresses.
  if (first === 'everything') return restEmpty(2) ? route({ panel: 'everything' }) : route({ panel: 'not-found' });
  // `/s/:sessionId` (DES-STUDIO-REBUILD-001 §5.4, slice S6a): a session — a chat and the runs
  // launched from it, or one run (`run:<id>`). A real route under every skin (a route is not a skin
  // concern). The id rides in `artifactId`, never `runId`: no run-selected machinery fires here.
  // S16a-4a: `/s/:id/a/:artifactKey` is the session with that artifact grown (its size in `?size=`);
  // any other deeper address is a dead one.
  // EP-P1: the editor plugin host's dev route and its conformance host page (no nav entry: no user
  // surface until EP-P2 places the first plugin).
  // `/mcp/inspect` — the MCP inspector (DES-MCP-INSPECTOR-001 §5): an `mcp-server` editor plugin in the
  // host's chrome. Under the MCP page (its rail item stays current); `?server=` preselects a server.
  if (first === 'mcp' && second === 'inspect' && !third) {
    return route({ panel: 'mcp', artifactId: 'inspect' });
  }
  // `/apps` — the apps dashboard; `/apps/<slug>` one app (DES-APPS-001; `?mode=edit` opens it in Edit).
  if (first === 'apps') {
    if (!second) return restEmpty(2) ? route({ panel: 'apps' }) : route({ panel: 'not-found' });
    return third ? route({ panel: 'not-found' }) : route({ panel: 'apps', artifactId: safeDecode(second) });
  }
  if (first === 'editors' && (second === 'dev' || second === 'conformance') && !third) {
    return route({ panel: 'editors', artifactId: second });
  }
  if (first === 's' && second) {
    if (third === 'a' && fourth !== '' && restEmpty(5)) {
      return route({ panel: 'session', artifactId: safeDecode(second), artifactKey: safeDecode(fourth) });
    }
    return third ? route({ panel: 'not-found' }) : route({ panel: 'session', artifactId: safeDecode(second) });
  }
  if (first === 'repo-detail' && second) {
    return route({ panel: 'repo-detail', repoId: safeDecode(second) });
  }
  if (first === 'repo-detail') {
    return route({ panel: 'repos' });
  }
  if (first === 'repos' && second === 'new') {
    return route({ panel: 'repos', showRegisterRepo: true });
  }
  if (first === 'product') {
    return second === '' && restEmpty(2) ? route({ panel: 'product' }) : route({ panel: 'not-found' });
  }
  if (first === 'projects' && !second) return route({ panel: 'projects' });
  if (first === 'projects' && second && third === 'requirements' && restEmpty(4)) {
    return route({ panel: 'project-requirements', projectId: safeDecode(second) });
  }
  if (first === 'projects' && second) {
    return route({ panel: 'project-detail', projectId: safeDecode(second) });
  }
  if (first === 'needs' || first === 'jobs' || first === 'report' || first === 'understand' || first === 'build') {
    return restEmpty(2) ? route({ panel: first }) : route({ panel: 'not-found' });
  }
  if ((PANELS as string[]).includes(first) && first !== 'runs') {
    return route({ panel: first as Panel });
  }
  // `/runs/new` (the launch form) and a run's raw `/runs/:id/events|files`. Everything else under
  // `/runs` — the bare listing, `/runs/:id`, `/runs/:id/timeline` — is retired (X1): not-found.
  if (first === 'runs') {
    if (second === 'new') return route({ panel: 'runs', showLaunch: true });
    if (second && third === 'events') return route({ panel: 'run-events', artifactId: safeDecode(second) });
    if (second && third === 'files') return route({ panel: 'run-files', artifactId: safeDecode(second) });
    return route({ panel: 'not-found' });
  }
  return route({ panel: 'not-found' });
}

/** `replace` swaps the current history entry — used by redirects so Back never re-enters them. */
export type Navigate = (path: string, opts?: { replace?: boolean; state?: Record<string, unknown> }) => void;

/** The pure address → route parse (tests and the palette's route coverage read it). */
export function parseRoute(pathname: string): Route {
  return parse(pathname);
}

export function useRoute(): Route & {
  navigate: Navigate;
  panelPath: (p: Panel) => string;
  /** The current URL search string, e.g. `"?v=2"`. Slice 9 uses `?v=N` to
   *  address document versions; both pathname AND search update on navigate so
   *  components reading either field re-render on every navigation. */
  search: string;
  /** The current pathname — the rail's route→heading map (DES-FEEDBACK-003
   *  §3.2) reads it to derive which primary path owns the route. */
  pathname: string;
  /** The current fragment (`#gate`, `#governance`): a link with one keeps its exact target. */
  hash: string;
} {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [search, setSearch] = useState(() => window.location.search);
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const handler = (): void => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
      setHash(window.location.hash);
    };
    window.addEventListener('popstate', handler);
    window.addEventListener('hashchange', handler);
    return () => {
      window.removeEventListener('popstate', handler);
      window.removeEventListener('hashchange', handler);
    };
  }, []);

  const navigate = useCallback<Navigate>((path, opts) => {
    if (opts?.replace) history.replaceState({ ...opts.state, ...replacedEntryState() }, '', path);
    else {
      // The LEAVING entry snapshots its view state first (useHistoryState), so Back restores it.
      announceNavigateAway();
      history.pushState({ ...opts?.state, ...inAppEntryState() }, '', path);
    }
    // Parse pathname-only for the panel/mode router (a hash like `#gate` must
    // not ride into the artifact id), but also capture the search string so
    // components keyed on ?v=N re-render on version selection (slice 9).
    const url = new URL(path, window.location.origin);
    setPathname(url.pathname);
    setSearch(url.search);
    setHash(url.hash);
    announceHistoryChange();
  }, []);

  const panelPath = useCallback((p: Panel) => (p === 'home' ? '/' : `/${p}`), []);

  return { ...parse(pathname), navigate, panelPath, search, pathname, hash };
}
