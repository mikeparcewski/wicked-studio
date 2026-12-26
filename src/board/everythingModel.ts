import type { DocSummary } from '../api/interactive.js';
import { isDemoRun } from '../api/demo.js';
import type { SessionView } from '../api/types.js';
import { deliveryOf, resolveDelivery } from '../components/delivery.js';
import { humanTitle } from '../components/runIdentity.js';

/** Made / Handed rows clamp their title to two lines, so the clause is cut later than the rail's. */
const ROW_TITLE_MAX = 140;
import type { RailGroup } from './deskModel.js';
import { endedAtMs } from './needsYou.js';
import { versionOf } from './artifactAddress.js';
import { sessionIdOf, type SessionState } from './sessionModel.js';

/**
 * "SEE EVERYTHING" (`/everything`, DES-STUDIO-REBUILD-001 §5.4, slice S15c) — the model. Pure folds
 * over what studio already reads; `components/everything/EverythingPage.tsx` renders them.
 *
 * Four tabs, one page: Sessions (what `/work`, `/chats`, `/execute` and the project
 * chronicle listed, as sessions — a chat and the runs launched from it), Everything made (the
 * documents, pages, decks and videos across every project — what `/vibe` and `/demo` showed),
 * Handed over (the runs whose work left this machine
 * as a pull request or a pushed branch), and Projects (the project register). The old Helpers tab
 * is the Agents page now (`/agents`; `?tab=helpers` redirects there). The tab, the Sessions filter, the project scope and the
 * Made kind all ride the query string, so every view is an address: deep-linkable, Back-correct.
 */

export const EVERYTHING_TABS = ['sessions', 'made', 'handed', 'projects'] as const;
export type EverythingTab = (typeof EVERYTHING_TABS)[number];

export const TAB_LABEL: Readonly<Record<EverythingTab, string>> = {
  sessions: 'Sessions',
  made: 'Made',
  handed: 'Handed over',
  projects: 'Projects',
};

export function isEverythingTab(v: unknown): v is EverythingTab {
  return typeof v === 'string' && (EVERYTHING_TABS as readonly string[]).includes(v);
}

// ── The Sessions filter: the old `/work?filter=` words, kept, plus `waiting` ─────────────────

/** `all` · `active` (working or waiting) · `waiting` (on you) · `completed` · `failed` · `cancelled`.
 *  Labels speak the one status vocabulary (board/statusWords.ts; studio#687 row 36); `cancelled` holds
 *  stopped and cancelled runs alike, so its label names both. */
export const SESSION_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Working' },
  { id: 'waiting', label: 'Waiting on you' },
  { id: 'completed', label: 'Finished' },
  { id: 'failed', label: 'Failed' },
  { id: 'cancelled', label: 'Stopped or cancelled' },
  // The old Work page's "show archived" toggle, as a lens: the archived runs (`GET /runs?archived`),
  // each with Unarchive — read only when picked.
  { id: 'archived', label: 'Archived' },
] as const;
export type SessionFilter = (typeof SESSION_FILTERS)[number]['id'];

export function isSessionFilter(v: unknown): v is SessionFilter {
  return typeof v === 'string' && SESSION_FILTERS.some((f) => f.id === v);
}

// ── The Sessions view: grouped (sessions) or every run (S17b) ─────────────────────────────────

/** `grouped` — one row per session (the default, what §5.3 lists); `runs` — one row per RUN, the
 *  sortable/filterable/paged "Every run" table (`?view=runs`). Carried like a filter: a lens, not a page. */
export const EVERYTHING_VIEWS = ['grouped', 'runs'] as const;
export type EverythingView = (typeof EVERYTHING_VIEWS)[number];

export function isEverythingView(v: unknown): v is EverythingView {
  return typeof v === 'string' && (EVERYTHING_VIEWS as readonly string[]).includes(v);
}

/** Whether a session in `state` shows under `filter` — `active` is live work, waiting on you included. */
export function matchesSessionFilter(state: SessionState, filter: SessionFilter): boolean {
  switch (filter) {
    case 'all': return true;
    case 'active': return state === 'working' || state === 'waiting';
    case 'waiting': return state === 'waiting';
    case 'completed': return state === 'done';
    case 'failed': return state === 'blocked';
    case 'cancelled': return state === 'quiet';
    case 'archived': return false; // archived runs are a separate read, never in the live groups
  }
}

/** The groups the Sessions tab shows: one project's, or every project's; then the state filter. Empty groups go. */
export function filterGroups(groups: readonly RailGroup[], filter: SessionFilter, project: string | null): RailGroup[] {
  return groups
    .filter((g) => project === null || g.projectId === project)
    .map((g) => ({ ...g, sessions: g.sessions.filter((s) => matchesSessionFilter(s.state, filter)) }))
    .filter((g) => g.sessions.length > 0);
}

/**
 * The Sessions search (S18b, the retired Work page's search box): the sessions whose title — or, when
 * the caller passes it, the problem of any of their runs — holds every word of `query`, across every
 * group. Case-insensitive; a blank query returns the groups as they are; empty groups go. The page
 * hands it the project-scoped groups BEFORE the state filter: a non-empty search lifts the filter.
 */
export function searchGroups(
  groups: readonly RailGroup[],
  query: string,
  problemOf: (runId: string) => string | undefined = () => undefined,
): RailGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return groups.map((g) => ({ ...g }));
  const hit = (s: RailGroup['sessions'][number]): boolean => {
    const hay = [s.title, ...s.runIds.map((r) => problemOf(r) ?? '')].join('\n').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  return groups
    .map((g) => ({ ...g, sessions: g.sessions.filter(hit) }))
    .filter((g) => g.sessions.length > 0);
}

// ── Everything made: documents · pages · decks · videos ──────────────────────────────────────

export const MADE_KINDS = [
  { id: 'all', label: 'All' },
  { id: 'documents', label: 'Documents' },
  { id: 'pages', label: 'Pages' },
  { id: 'decks', label: 'Decks' },
  { id: 'videos', label: 'Videos' },
] as const;
export type MadeKind = (typeof MADE_KINDS)[number]['id'];
export type MadeThing = Exclude<MadeKind, 'all'>;

export function isMadeKind(v: unknown): v is MadeKind {
  return typeof v === 'string' && MADE_KINDS.some((k) => k.id === v);
}

export const MADE_WORD: Readonly<Record<MadeThing, string>> = {
  documents: 'document', pages: 'page', decks: 'deck', videos: 'video',
};

/**
 * studio#768: the Made list a new document lands on — the kind its chosen format files it under
 * (Web page → Pages, Slides → Decks, Document / Brochure → Documents). "From the brief" lets the
 * helpers choose, so where it lands is not known yet: All.
 */
export function madeKindForFormat(format: string): MadeKind {
  return format === '' ? 'all' : format === 'web' ? 'pages' : format === 'ppt' ? 'decks' : 'documents';
}

/** studio#768: the format New document starts on from a list — a Pages list makes a web page, a
 *  Decks list slides; anywhere else the brief decides. */
export function formatForMadeKind(kind: MadeKind): '' | 'web' | 'ppt' {
  return kind === 'pages' ? 'web' : kind === 'decks' ? 'ppt' : '';
}

/** What a registry row is: a demo is a video; the recorded style says page (`web`) or deck (`ppt`); else a document. */
export function madeKindOf(doc: Pick<DocSummary, 'kind' | 'style'>): MadeThing {
  if (doc.kind === 'demo') return 'videos';
  if (doc.style === 'web') return 'pages';
  if (doc.style === 'ppt') return 'decks';
  return 'documents';
}

export interface MadeRow {
  key: string;
  kind: MadeThing;
  title: string;
  projectId: string | null;
  /** Unix ms, or null when the wire carries no clock. */
  updatedAt: number | null;
  /** A registry document (opened on its document route). */
  /** `style` is the recorded style (`web` / `doc` / `ppt` / …) — what picks the editor (`editorKindOf`). */
  /** `head` (studio#765): the newest version on the list; 0 = none yet (its draft has not landed). */
  doc?: { name: string; kind: DocSummary['kind']; style?: string; artifact_kind?: string; grounding?: DocSummary['grounding']; head?: number };
  /** A demo run's video (opened on the run). */
  runId?: string;
  /** The demo run's status, for a video row (`completed`, `executing`, …). */
  runStatus?: string;
}

function isoMs(s: string | null): number | null {
  if (s === null) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

function launchedMs(v: SessionView): number {
  const c = (v.session as unknown as { created_at?: unknown }).created_at;
  return typeof c === 'number' && Number.isFinite(c) ? c * 1000 : 0;
}

function projectOf(v: SessionView, projectIdByRun: Readonly<Record<string, string | undefined>>): string | null {
  const p = (v.session as unknown as { project_id?: unknown }).project_id;
  if (typeof p === 'string' && p !== '') return p;
  return projectIdByRun[v.session.id] ?? null;
}

/**
 * Everything made, newest first: every document in the docs cache (what the daemon's index listed,
 * or what the projects opened this session listed) plus every demo run's video. Filtered by `kind`
 * and, when one is named, by `project`.
 */
/** crew's `workingDocName` (`working-doc/service.ts`): the name a run's working document carries. */
export function workingDocNameOf(runId: string): string {
  const slug = runId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');
  return `working-${slug === '' ? 'run' : slug}`;
}

/**
 * A run's WORKING DOCUMENT (crew `working-doc/service.ts` `workingDocName`: `working-<run id>`), the notes a run keeps
 * while it works. It is shown in that run's own thread, never as something made (artifact-runs-fix: the Made list
 * showed twelve `working-<uuid>` rows). Known by a run this list holds, or by the engine's run-id shape (a run not in
 * the list: archived, another page's). The shape includes the short tail crew can leave after the uuid (studio#1055):
 * crew keeps 40 characters of the run id's slug, so at most `-` and three more after the uuid's 36, never two dashes in
 * a row (crew collapses them). No more (codex r1/r2: a person's `working-<uuid>-notes` or `…--a` is never taken for one).
 */
export function isRunWorkingDoc(name: string, runNames: ReadonlySet<string> = new Set()): boolean {
  return runNames.has(name) || /^working-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-(?:[a-z0-9]{1,3}|[a-z0-9]-[a-z0-9]))?$/i.test(name);
}

export function madeRows(
  byProject: Readonly<Record<string, readonly DocSummary[]>>,
  runs: readonly SessionView[],
  projectIdByRun: Readonly<Record<string, string | undefined>>,
  kind: MadeKind = 'all',
  /** One project's rows (`?project=`), else every project's. */
  project: string | null = null,
): MadeRow[] {
  const out: MadeRow[] = [];
  // A run's working doc lives in its own project (review r2: never hide another project's document of that name).
  // The run-id shape is left out in every project (studio#1055): a listed run whose project studio places elsewhere
  // (membership not read yet, or no claim) showed its raw `working-<uuid>` name. A known run's other name (a
  // caller-chosen id) is left out only in that run's project, or in every project while studio does not know the
  // run's project (codex r1). Two caller-chosen run ids can normalise to one name (review r4): every owning project is
  // kept.
  const owners = new Map<string, Set<string>>();
  const ownerUnknown = new Set<string>();
  for (const v of runs) {
    const name = workingDocNameOf(v.session.id);
    const pid = projectOf(v, projectIdByRun);
    if (pid === null) { ownerUnknown.add(name); continue; }
    const set = owners.get(name) ?? new Set<string>();
    set.add(pid);
    owners.set(name, set);
  }
  for (const [pid, docs] of Object.entries(byProject)) {
    for (const d of docs) {
      const known = owners.get(d.name);
      if (isRunWorkingDoc(d.name) || ownerUnknown.has(d.name) || known?.has(pid) === true) continue;
      out.push({ key: `doc:${pid}:${d.name}`, kind: madeKindOf(d), title: d.name, projectId: pid, updatedAt: isoMs(d.updated_at), doc: { name: d.name, kind: d.kind, ...(d.style !== undefined ? { style: d.style } : {}), ...(d.artifact_kind !== undefined ? { artifact_kind: d.artifact_kind } : {}), ...(d.grounding !== undefined ? { grounding: d.grounding } : {}), ...(typeof d.head === 'number' && (d as { head_unknown?: boolean }).head_unknown !== true ? { head: d.head } : {}) } });
    }
  }
  for (const v of runs) {
    if (!isDemoRun(v) || v.session.archived_at != null) continue;
    const ended = endedAtMs(v);
    out.push({
      key: `run:${v.session.id}`,
      kind: 'videos',
      title: humanTitle(v.session.problem || v.session.id, ROW_TITLE_MAX),
      projectId: projectOf(v, projectIdByRun),
      updatedAt: ended ?? (launchedMs(v) || null),
      runId: v.session.id,
      runStatus: v.session.status,
    });
  }
  return out
    .filter((r) => (kind === 'all' || r.kind === kind) && (project === null || r.projectId === project))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.title.localeCompare(b.title));
}

// ── Handed over: the runs whose work left this machine ───────────────────────────────────────

export type HandedClaim = 'pr-open' | 'delivered' | 'pushed';

export interface HandedRow {
  runId: string;
  /** The session it belongs to (`/s/:id`). */
  sessionId: string;
  title: string;
  projectId: string | null;
  /** When it ended, else when it launched (unix ms). */
  when: number;
  claim: HandedClaim;
  /** The pull request, when one is in hand (the one thing that licenses the PR claim). */
  href: string | null;
  /** The branch a push-only delivery landed on, when the wire named it. */
  branch: string | null;
}

/**
 * The delivered runs, newest first. A run counts when the wire says its work was handed over
 * (`delivered`, with or without a PR url in hand, or `pushed` to a branch) — or when this session's
 * post-hoc Deliver just landed it (`deliveredNow`), before the run list catches up. Stranded and
 * failed deliveries are needs-you items, not hand-overs, and are not here.
 */
export function handedRows(
  runs: readonly SessionView[],
  deliveredNow: ReadonlySet<string>,
  runChatId: boolean,
  projectIdByRun: Readonly<Record<string, string | undefined>>,
): HandedRow[] {
  const out: HandedRow[] = [];
  for (const v of runs) {
    if (v.session.archived_at != null) continue;
    const d = resolveDelivery(deliveryOf(v));
    const justNow = deliveredNow.has(v.session.id);
    if (d.claim !== 'pr-open' && d.claim !== 'delivered' && d.claim !== 'pushed' && !justNow) continue;
    const claim: HandedClaim = d.claim === 'pr-open' || d.claim === 'pushed' ? d.claim : 'delivered';
    out.push({
      runId: v.session.id,
      sessionId: sessionIdOf(v, runChatId),
      title: humanTitle(v.session.problem || v.session.id, ROW_TITLE_MAX),
      projectId: projectOf(v, projectIdByRun),
      when: endedAtMs(v) ?? launchedMs(v),
      claim,
      href: d.href,
      branch: d.pushed?.branch ?? null,
    });
  }
  return out.sort((a, b) => b.when - a.when || a.title.localeCompare(b.title));
}

// ── The address ──────────────────────────────────────────────────────────────────────────────

export interface EverythingQuery {
  tab: EverythingTab;
  filter: SessionFilter;
  /** One project's sessions (`?project=`), else every project's. */
  project: string | null;
  kind: MadeKind;
  /** The Sessions view (`?view=`): grouped by session (default) or every run as a table. */
  view: EverythingView;
  /** S16a-4c: on the Made tab, a document no run is bound to, opened at full size (`?open=<doc>`). */
  open?: string | null;
  version?: number | null;
  /** S16a-4d: on the Made tab, the "New document" door open (`?new=document`); other values drop. */
  new?: 'document' | null;
  /** launch-modal: the format New document starts on (`?format=`, only with `new=document`): New job's
   *  catalog card names it exactly (a Document is `doc`, not "from the brief"). */
  format?: DocStyle | null;
}

/** The document formats New document makes (crew DOC_STYLES). */
export type DocStyle = 'web' | 'doc' | 'ppt' | 'brochure';
const DOC_STYLES: readonly string[] = ['web', 'doc', 'ppt', 'brochure'];
export function isDocFormat(v: unknown): v is DocStyle {
  return typeof v === 'string' && DOC_STYLES.includes(v);
}

/** `?tab=` · `?filter=` · `?project=` · `?kind=` off a `location.search`; anything unknown takes the default. */
export function readEverythingQuery(search: string): EverythingQuery {
  const q = new URLSearchParams(search);
  const tab = q.get('tab');
  const filter = q.get('filter');
  const project = q.get('project');
  const kind = q.get('kind');
  const view = q.get('view');
  return {
    tab: isEverythingTab(tab) ? tab : 'sessions',
    filter: isSessionFilter(filter) ? filter : 'all',
    project: project !== null && project !== '' ? project : null,
    kind: isMadeKind(kind) ? kind : 'all',
    view: isEverythingView(view) ? view : 'grouped',
    ...(q.get('open') && q.has('v') ? { version: versionOf(search) } : {}),
    open: q.get('open') !== null && q.get('open') !== '' ? q.get('open') : null,
    new: q.get('new') === 'document' ? 'document' : null,
    format: q.get('new') === 'document' && isDocFormat(q.get('format')) ? q.get('format') as DocStyle : null,
  };
}

/**
 * The one spelling of a "See everything" address. Only what the caller names is written: `/everything`
 * is the Sessions tab; `everythingPath({ tab: 'sessions' })` says so in the address; defaults (`filter: 'all'`, `kind: 'all'`) are never written.
 */
export function everythingPath(q: Partial<EverythingQuery> = {}): string {
  const p = new URLSearchParams();
  if (q.tab !== undefined) p.set('tab', q.tab);
  if (q.filter !== undefined && q.filter !== 'all') p.set('filter', q.filter);
  if (q.project !== undefined && q.project !== null && q.project !== '') p.set('project', q.project);
  if (q.kind !== undefined && q.kind !== 'all') p.set('kind', q.kind);
  if (q.view !== undefined && q.view !== 'grouped') p.set('view', q.view);
  if (q.open) {
    p.set('open', q.open);
    if (q.version && Number.isSafeInteger(q.version) && q.version > 0) p.set('v', String(q.version));
  }
  if (q.new === 'document') p.set('new', 'document');
  if (q.new === 'document' && q.format !== undefined && q.format !== null) p.set('format', q.format);
  const s = p.toString();
  return s === '' ? '/everything' : `/everything?${s}`;
}
