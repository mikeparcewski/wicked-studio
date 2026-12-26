import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import type { Project, SessionView } from '../../api/types.js';
import { needsByRun, needTextByRun, railGroups } from '../../board/deskModel.js';
import { everythingPath, type EverythingQuery } from '../../board/everythingModel.js';
import { filterProjectRows, projectRows, type ProjectRow } from '../../board/projectsModel.js';
import type { NeedRow } from '../../board/needsYou.js';
import { useBoardModel } from '../../hooks/useBoardModel.js';
import { sharedKinds } from '../../api/shared-wire.js';
import { useSharedRefresh } from '../../hooks/useSharedRefresh.js';
import { projectDetailPath, type Navigate } from '../../hooks/useRoute.js';
import { useCapabilities } from '../../store/capabilities.js';
import { useDeliveredNow } from '../../store/postHocDeliver.js';
import { useProjectsStore } from '../../store/projects.js';
import { useNeedsSources } from '../../store/needsSources.js';
import { NewProjectModal } from '../NewProjectModal.js';
import { deskReadState } from '../../board/deskModel.js';
import { absTime, relTime } from '../../board/relTime.js';
import { readErrorKind } from '../../api/errors.js';
import { EmptyState, Skeleton, StatLine, StateBanner } from '../ui/index.js';

/** The counts line's words, in the one status vocabulary (board/statusWords.ts; studio#687 rows 35, 36). */
const COUNT_WORDS = [
  { state: 'waiting', label: 'waiting on you' },
  { state: 'working', label: 'working' },
  { state: 'blocked', label: 'failed' },
  { state: 'quiet', label: 'stopped or cancelled' },
  { state: 'done', label: 'finished' },
] as const;

export function useProjectRows(runs: SessionView[], needRows: NeedRow[]): { rows: ProjectRow[]; unfiled: number; unfiledRunIds: string[]; stale: ReadonlySet<string> } {
  const projects = useProjectsStore((s) => s.projects);
  const { items, unfiled, stale } = useBoardModel(runs);
  const runChatId = useCapabilities((s) => s.runChatId);
  const deliveredNow = useDeliveredNow();
  const groups = useMemo(() => railGroups(items, unfiled, needsByRun(needRows), Infinity, needTextByRun(needRows), runChatId, deliveredNow), [items, unfiled, needRows, runChatId, deliveredNow]);
  const loose = groups.find((g) => g.projectId === null);
  const unfiledRunIds = useMemo(() => (loose?.sessions ?? []).flatMap((s) => s.runIds), [loose]);
  return { rows: projectRows(projects.filter((p) => p.status === 'active'), items, groups, runs), unfiled: loose?.sessions.length ?? 0, unfiledRunIds, stale };
}

export type ProjectPatch = { name?: string; description?: string } | { status: 'active' | 'archived' };

/** Each project's last write, so the next one waits for it (codex review): crew answers them in order, and a slower
 *  answer can never land after a newer one, even when the form that sent it was closed and opened again meanwhile. */
const lastWrite = new Map<string, Promise<unknown>>();

/** Rename or archive a project through crew (`PATCH /projects/:id`), keeping the projects store in step.
 *  `apply` answers whether it saved; a failure's raw words are `error` (shown behind technical details). */
export function useProjectSave(projectId: string, onStatusChanged?: (project: Project) => void): { apply: (body: ProjectPatch) => Promise<boolean>; error: string | null; busy: boolean } {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = async (body: ProjectPatch): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    const before = lastWrite.get(projectId) ?? Promise.resolve();
    const write = before.catch(() => undefined).then(() => api.updateProject(projectId, body));
    lastWrite.set(projectId, write);
    try {
      const { project } = await write;
      const store = useProjectsStore.getState();
      if (project.status === 'active' && !store.projects.some((p) => p.id === project.id)) store.addProject(project);
      else store.updateProject(project);
      onStatusChanged?.(project);
      return true;
    } catch (e) {
      // The sentence is plain; the raw error lives behind technical details (UI-CONTRACT §4.7).
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      if (lastWrite.get(projectId) === write) lastWrite.delete(projectId);
      setBusy(false);
    }
  };
  return { apply, error, busy };
}

export function ProjectEntry({ row, navigate, countsKnown = true }: {
  row: ProjectRow;
  navigate: Navigate;
  /** False while the runs read has not answered (or failed): the counts are hidden, never "0" (studio#684 row 11). */
  countsKnown?: boolean;
}): React.ReactElement {
  // Operator 2026-11-09: a row opens the project's homepage; its name, description, Archive and Restore
  // live in the project's Settings tab, and only there.
  const archived = row.project.status === 'archived';
  const path = projectDetailPath(row.project.id);
  return <section data-testid="projects-row" data-project-id={row.project.id} className="wk-desk-card wk-everything-group">
    <h2 className="wk-project-title">{row.project.name}{archived && <>{' '}<span className="wk-tag" data-testid="projects-row-archived">Archived</span></>}</h2>
    {row.project.description ? <p className="wk-everything-note wk-project-desc" title={row.project.description}>{row.project.description}</p> : null}
    {row.repos.length > 0 && <p className="wk-everything-note">Repositories: {row.repos.join(', ')}</p>}
    {/* studio#687 row 35: one line of the non-zero states (no "working: 0" dump), hidden until the runs read answered. */}
    {countsKnown && <StatLine data-testid="project-counts" items={COUNT_WORDS.map((c) => ({ label: c.label, value: row.counts[c.state] }))} />}
    {countsKnown && row.latestMs > 0 && (
      <p className="wk-everything-note">Last activity <time dateTime={new Date(row.latestMs).toISOString()} title={absTime(row.latestMs)}>{relTime(row.latestMs)}</time></p>
    )}
    <div className="wk-project-actions">
      <a href={path} data-testid="projects-row-open" className="wk-btn wk-btn--sm wk-btn--secondary" onClick={(e) => { e.preventDefault(); navigate(path); }}>Open</a>
    </div>
  </section>;
}

/** The Archived lens's own read: the archived projects and the repositories each one holds. 'ok' (and so
 *  "Nothing is archived") is said only after the read answered, never while it is pending or failed. */
export function useArchivedProjects(archivedLens: boolean): { archived: Project[]; archivedRead: 'pending' | 'ok' | 'failed'; archivedRepos: Record<string, string[]> } {
  const [archived, setArchived] = useState<Project[]>([]);
  // The Archived lens's own read: 'empty' is said only after it answered (never while pending or failed).
  const [archivedRead, setArchivedRead] = useState<'pending' | 'ok' | 'failed'>('pending');
  const [archivedRepos, setArchivedRepos] = useState<Record<string, string[]>>({});
  const [rev, setRev] = useState(0);
  useSharedRefresh(sharedKinds('project', 'member'), () => setRev((n) => n + 1), { enabled: archivedLens });
  const answered = useRef(false);
  useEffect(() => {
    if (!archivedLens) { answered.current = false; return; }
    let live = true;
    // Read again after a teammate's change: the rows stay until the new ones land, and when the read fails.
    if (!answered.current) setArchivedRead('pending');
    void api.listProjects('archived').then(async ({ projects }) => {
      const found = projects.filter((p) => p.status === 'archived');
      if (live) { answered.current = true; setArchived(found); setArchivedRead('ok'); }
      const pairs = await Promise.all(found.map(async (project) => {
        const members = await api.listProjectMembers(project.id).then((r) => r.members).catch(() => []);
        const repos = useNeedsSources.getState().repos;
        return [project.id, members.filter((m) => m.member_kind === 'crew.repo').map((m) => repos?.find((r) => r.id === m.member_ref)?.name ?? m.member_ref)] as const;
      }));
      if (live) setArchivedRepos(Object.fromEntries(pairs));
    }).catch(() => { if (live && !answered.current) setArchivedRead('failed'); });
    return () => { live = false; };
  }, [archivedLens, rev]);
  return { archived, archivedRead, archivedRepos };
}

export function ProjectsTab({ q, runs, runsLoaded = true, runsError = null, onRetryRuns, needRows, navigate, lensPath }: {
  q: EverythingQuery; runs: SessionView[]; runsLoaded?: boolean; runsError?: string | null; onRetryRuns?: (() => void) | undefined; needRows: NeedRow[]; navigate: Navigate;
  /** Where the Active / Archived lens goes (the Projects page keeps its own address); default: the tab's. */
  lensPath?: (filter: 'all' | 'archived') => string;
}): React.ReactElement {
  const read = deskReadState(runsLoaded, runsError);
  const countsKnown = read === 'known' || read === 'stale';
  const { rows, unfiled, stale } = useProjectRows(runs, needRows);
  const archivedLens = q.filter === 'archived';
  const { archived, archivedRead, archivedRepos } = useArchivedProjects(archivedLens);
  const [name, setName] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const shown = archivedLens ? projectRows(archived, [], [], []).map((row) => ({ ...row, repos: archivedRepos[row.project.id] ?? [] })) : rows;
  const lens = (filter: 'all' | 'archived') => navigate(lensPath !== undefined ? lensPath(filter) : everythingPath({ tab: 'projects', filter }), { replace: true });
  const listed = filterProjectRows(shown, name);
  return <div data-testid="projects-tab" className="wk-projects-tab">
    {read === 'failed' && <StateBanner data-testid="projects-failed" kind={readErrorKind(runsError)} what="your work" error={runsError} {...(onRetryRuns !== undefined ? { onRetry: onRetryRuns } : {})} />}
    {!archivedLens && stale.size > 0 && <p role="status" data-testid="projects-members-stale" data-count={stale.size} className="wk-everything-note">Couldn’t update what {stale.size === 1 ? 'one project holds' : `${stale.size} projects hold`}. This shows what was last read.</p>}
    {/* studio#687 row 37: the filters sit left, in one row with the button; no control floats mid-row. */}
    <div className="wk-everything-bar wk-projects-bar">
      <button type="button" className="wk-btn wk-btn--sm wk-btn--primary" data-testid="projects-new" onClick={() => setNewOpen(true)}>New project</button>
      {/* studio#613: the Active / Archived lens is the See everything tabs' chip group, not two bare buttons. */}
      <div role="group" aria-label="Projects" data-testid="projects-filter" className="wk-everything-chips">
        <button type="button" className="wk-chip" aria-pressed={!archivedLens} onClick={() => lens('all')}>Active</button>
        <button type="button" className="wk-chip" aria-pressed={archivedLens} onClick={() => lens('archived')}>Archived</button>
      </div>
      <input type="search" className="wk-field wk-projects-find" aria-label="Find project" placeholder="Find a project" value={name} onChange={(e) => setName(e.target.value)} />
    </div>
    {/* The unfiled sessions are a card like the projects beside them, said only once the runs read answered. */}
    {!archivedLens && countsKnown && unfiled > 0 && (
      <section data-testid="projects-unfiled" className="wk-desk-card wk-everything-group">
        <h2 className="wk-project-title">Not in a project</h2>
        <StatLine items={[{ label: unfiled === 1 ? 'session' : 'sessions', value: unfiled }]} />
        <div className="wk-project-actions">
          {/* Its dashboard is a project's dashboard (operator 2026-10-16), like every card beside it. */}
          <a href={projectDetailPath('default')} className="wk-btn wk-btn--sm wk-btn--secondary" data-testid="projects-unfiled-open" onClick={(e) => { e.preventDefault(); navigate(projectDetailPath('default')); }}>Open</a>
          <a href={everythingPath({ tab: 'sessions' })} className="wk-btn wk-btn--sm wk-btn--quiet" data-testid="projects-unfiled-sessions" onClick={(e) => { e.preventDefault(); navigate(everythingPath({ tab: 'sessions' })); }}>See them in Sessions</a>
        </div>
      </section>
    )}
    {listed.map((row) => <ProjectEntry key={row.project.id} row={row} countsKnown={countsKnown} navigate={navigate} />)}
    {archivedLens && archivedRead === 'pending' && <Skeleton data-testid="projects-checking" rows={2} variant="card" />}
    {archivedLens && archivedRead === 'failed' && <StateBanner data-testid="projects-archived-failed" kind="error" what="the archived projects" />}
    {listed.length === 0 && (!archivedLens || archivedRead === 'ok') && (
      <EmptyState data-testid="projects-empty"
        title={name.trim() !== '' ? 'No project matches that name.' : archivedLens ? 'Nothing is archived.' : 'No projects yet.'}
        {...(name.trim() === '' && !archivedLens ? { body: 'A project groups the sessions and repositories that belong together.' } : {})} />
    )}
    {newOpen && <NewProjectModal deskMode navigate={navigate} onClose={() => setNewOpen(false)} />}
  </div>;
}
