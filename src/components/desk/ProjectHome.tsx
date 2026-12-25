import { useId, useMemo, useState } from 'react';
import { repoDetailPath } from '../../board/repoTabs.js';
import { registerRepoPath } from '../../hooks/ambientProject.js';
import type { Project, SessionView } from '../../api/types.js';
import type { SystemAttention } from '../../api/system.js';
import { attentionRows } from '../../board/attention.js';
import { needRunId } from '../../board/deskModel.js';
import { repoNameOf } from '../../board/deskWords.js';
import { PROJECTS_PATH } from '../../board/navModel.js';
import type { NeedAction, NeedRow } from '../../board/needsYou.js';
import type { RepoUse } from '../../board/projectModel.js';
import { uncheckedNeeds } from '../../board/nerveCenter.js';
import { homeProgress, projectHomeSentence, weekWords } from '../../board/projectHome.js';
import { projectAttention, projectSnoozed, projectUnresolved } from '../../board/projectsModel.js';
import { needTone } from '../../board/needTone.js';
import { QE_REFUSED_DELIVER } from '../../board/gateHeadline.js';
import { tidyWords } from '../../board/nerveOverview.js';
import { actionPath, rowVerb, waitWords } from '../../board/rankedNeeds.js';
import { rowHeadline, rowLead } from '../../board/rowHeadline.js';
import { useDeliverRefusals, useRowHeadlines } from '../../hooks/useRowHeadlines.js';
import { UnfiledLine } from './UnfiledLine.js';
import { currentSnapshot, useSystemStore } from '../../store/systemSnapshot.js';
import { useRowSilence } from '../../hooks/useCrewSilence.js';
import { relTime } from '../../board/relTime.js';
import { sessionPath } from '../../board/sessionModel.js';
import { projectDetailPath, type Navigate } from '../../hooks/useRoute.js';
import { openLaunchWizard } from '../../store/launchWizard.js';
import { useNotificationStore } from '../../store/notifications.js';
import { setRetryPrefill } from '../../store/retryPrefill.js';
import { CalmHead, CalmLoading, CalmRow, CalmRows, CalmSection } from '../calm/Calm.js';
import { DESK_TABS, deskTabPath } from './DeskV2.js';
import { VoiceMicButton } from '../voice/VoiceMicButton.js';

const NO_ITEMS: readonly SystemAttention[] = [];

/** An archived project's one line where new work would start: it says why there is none, and the way back. */
export function ArchivedLine({ navigate, base }: { navigate: Navigate; base: string }): React.ReactElement {
  const settings = deskTabPath('settings', undefined, base);
  return (
    <p className="wk-calm-foot wk-pj-archived-line" data-testid="project-archived-line">
      This project is archived. Restore it in{' '}
      <a href={settings} onClick={go(navigate, settings)} className="wk-link" data-testid="project-archived-settings">Settings</a>
      {' '}to start work or add repositories.
    </p>
  );
}

/** Needs you and In progress show at most this many rows; Needs you in full and the Jobs view have the rest. */
const ROWS_MAX = 5;

/** Needs you in full (every item, its moves, and the work to tidy up). */
const NEEDS_PATH = '/needs';

/** An older crew's fold: a failure older than this is not a needs-you item (the rule crew applies). */
const STALE_FAILURE_MS = 7 * 86_400_000;

const go = (navigate: Navigate, path: string) => (e: React.MouseEvent): void => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(path);
};

/** A need's own move, as the Desk's inbox makes it: open its page, or hand New job a prefill (nothing posts). */
function act(navigate: Navigate, a: NeedAction): void {
  if (a.kind === 'open') {
    if (a.ack !== undefined) { const { markRead } = useNotificationStore.getState(); for (const id of a.ack) markRead(id); }
    navigate(a.path);
    return;
  }
  if (a.kind === 'retry-prefill' || a.kind === 'reindex-prefill') { setRetryPrefill(a.prefill); navigate('/runs/new'); return; }
  navigate('/needs');
}

/** "Decide", "Retry", "Open": the move's own word, short. A gate is a decision. */
function moveWord(a: NeedAction, kind: NeedRow['kind']): string {
  if (kind === 'gate') return 'Decide';
  if (a.kind === 'retry-prefill') return 'Retry';
  if (a.kind === 'open') return /^approve|^review|^answer|^decide/i.test(a.label) ? 'Decide' : 'Open';
  return 'Open';
}

/**
 * A PROJECT'S HOME (`/projects/:id` with no `?tab=`; the operator-approved mockup `ui-v2-projects`): the
 * calm page. "← Projects", the title and one sentence, an ask box that starts a job in this project
 * (the one New job flow, the words carried in), Needs you, In progress (step x of y), the repositories
 * with "Add a repository", and one line about the week that links to the project's report.
 *
 * The project's views (Work and documents, Jobs, Repositories, Report…, Settings) keep their tabs at
 * `?tab=`; "More info" by the title opens the first of them (operator 2026-11-09: it replaced the ⋯),
 * and the foot names each. The name, description, Archive and Restore are the Settings tab's.
 */
export function ProjectHome({ project, projectId, runs, allRuns, needRows, repos, now, known, loading, navigate, isDefault }: {
  project: Project;
  projectId: string;
  /** This project's runs (its membership plus member runs the list no longer serves). */
  runs: SessionView[];
  /** Every run on the board (work in no project is filed from there). */
  allRuns: SessionView[];
  needRows: NeedRow[];
  repos: readonly RepoUse[];
  now: number;
  /** The runs read answered (and this project's own member reads settled). */
  known: boolean;
  loading: boolean;
  navigate: Navigate;
  isDefault: boolean;
}): React.ReactElement {
  const askId = useId();
  const [ask, setAsk] = useState('');
  const base = projectDetailPath(projectId);
  const ids = useMemo(() => new Set(runs.map((v) => v.session.id)), [runs]);
  // THE NEEDS-YOU RULE, the rail's own source: a ranked crew's `attention[]` items whose run (or a run
  // they hold, `blockedRunIds`) is this project's. Failures older than a week and superseded work are
  // not there: they are crew's `unresolved[]`, folded into one "to tidy up" line with their spend.
  // An older crew: the board's fold, without failures older than a week. Until crew first answers, the
  // section is held (no number from the fold flashing before crew's).
  // After a failed read the retained list is not crew's word now (useRankedNeeds' rule): the fold stands in, so nothing
  // waits unseen.
  const snapshot = useSystemStore(currentSnapshot);
  const unchecked = useSystemStore(uncheckedNeeds);
  const crewPending = useSystemStore((s) => s.mode === 'unknown' && s.healthError === null);
  const items = useMemo(() => projectAttention(snapshot, ids), [snapshot, ids]);
  // Each gate row says what the dock says (its plain cause); the job's title moves to the line.
  const causes = useRowHeadlines(items ?? NO_ITEMS, runs);
  const tidy = useMemo(() => projectUnresolved(snapshot, ids), [snapshot, ids]);
  // studio#1430: what crew's list leaves out for a snooze is said, from that same read, so "Nothing here is waiting"
  // never hides it (not this page's judged holds: they wait on its own gate read, codex r1 on the #1475 port).
  const snoozedHere = useMemo(() => projectSnoozed(snapshot, ids), [snapshot, ids]);
  const tidySpend = tidy.some((u) => u.costUsd !== null) ? tidy.reduce((n, u) => n + (u.costUsd ?? 0), 0) : null;
  const folded = useMemo(() => attentionRows(needRows.filter((r) => {
    const id = needRunId(r);
    return id !== null && ids.has(id) && !(r.kind === 'failed-run' && r.at !== null && now - r.at > STALE_FAILURE_MS);
  })), [needRows, ids, now]);
  // On a crew without the ranked snapshot the rows come from the run index: a hand-over QE refused says so.
  const foldedGateRuns = useMemo(() => (items !== null ? [] : folded.filter((r) => r.kind === 'gate').map(needRunId).filter((id): id is string => id !== null)), [items, folded]);
  const refusedDeliver = useDeliverRefusals(foldedGateRuns, runs);
  const waiting = items !== null ? items.length : folded.length;
  // studio#1368: crew's liveness per run, so a silent job never reads "Working".
  const silentOf = useRowSilence(now);
  // studio#1440: a job a need holds is under Needs you, not In progress; a job a ranked item only slows (`slows`: a
  // helper signed out, its `blockedRunIds`) still works, so it stays listed. The sentence counts the list's own jobs,
  // so it never says "Nothing is running" beside a Working row, nor counts a job the list leaves out.
  const held = useMemo(() => new Set(items !== null
    ? items.filter((a) => a.kind !== 'slows').flatMap((a) => [a.runId, ...(a.blockedRunIds ?? [])]).filter((id): id is string => id != null)
    : folded.map(needRunId).filter((id): id is string => id !== null)), [items, folded]);
  const progress = useMemo(() => homeProgress(runs.filter((v) => !held.has(v.session.id)), ROWS_MAX, silentOf), [runs, held, silentOf]);
  const running = progress.total;
  const shownRepos = repos.filter((u) => u.attached || u.jobs > 0);
  const ready = known && !crewPending;
  const sentence = projectHomeSentence({ known: ready, waiting, running, repos: shownRepos.length, unchecked });
  const view = (row: NeedRow): SessionView | null => { const id = needRunId(row); return id === null ? null : runs.find((v) => v.session.id === id) ?? null; };
  const report = deskTabPath('report', undefined, base);
  const reposTab = deskTabPath('repositories', undefined, base);
  const addRepo = registerRepoPath(projectId);
  const jobs = deskTabPath('runs', undefined, base);
  // "More info": the project page's first tab. Work in no project has no Settings (nothing can edit it).
  const moreInfo = deskTabPath(DESK_TABS[0]!.id, undefined, base);
  const views = isDefault ? DESK_TABS.filter((t) => t.id !== 'settings') : DESK_TABS;
  // An archived project takes no new work (crew refuses a job, a chat or a repository into it): its home offers
  // none, only the way back (coord 2026-11-09: no composer, no add or attach, never disabled ones).
  const archived = !isDefault && project.status === 'archived';

  const start = (e: React.FormEvent): void => {
    e.preventDefault();
    openLaunchWizard({ intent: ask.trim(), projectId: isDefault ? null : projectId, composerKey: 'desk' });
  };

  return (
    <div className="wk-calm wk-pj-home" data-testid="project-home" data-project-id={projectId}>
      <div className="wk-calm-col wk-pj-home-col">
        <div className="wk-pj-home-top">
          <a href={PROJECTS_PATH} onClick={go(navigate, PROJECTS_PATH)} className="wk-link wk-pj-back" data-testid="project-back"><span aria-hidden>←</span> Projects</a>
          <CalmHead title={isDefault ? 'Not in a project' : project.name} titleTestId="project-title" sentenceTestId="project-sentence" sentence={sentence}
            {...(project.status === 'archived' ? { titleAside: <span className="wk-tag wk-pj-archived" data-testid="project-archived">Archived</span> } : {})}
            action={<a href={moreInfo} onClick={go(navigate, moreInfo)} className="wk-link wk-pj-more-info" data-testid="project-more-info">More info</a>} />
          {project.description && !isDefault && <p className="wk-pj-home-desc" data-testid="project-desc" title={project.description}>{project.description}</p>}
        </div>

        {/* Work in no project is not a project: no ask box, one line that offers to file it. */}
        {isDefault
          ? <UnfiledLine runs={allRuns} needRows={needRows} />
          : archived ? <ArchivedLine navigate={navigate} base={base} />
          : <form className="wk-home-ask wk-pj-ask" role="search" aria-label="Start a job in this project" onSubmit={start} data-testid="project-ask">
            <label htmlFor={askId} className="sr-only">What do you want done in this project?</label>
            <input id={askId} value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="What do you want done in this project?"
              autoComplete="off" className="wk-home-ask-input" data-testid="project-ask-input" />
            <VoiceMicButton size="xs" testId="project-ask-voice" />
            <button type="submit" className="wk-calm-btn wk-calm-btn--primary" data-testid="project-ask-start">Start</button>
          </form>}

        {loading || !ready ? <CalmLoading rows={3} data-testid="project-home-loading" label="Reading this project’s jobs" /> : <>
          <CalmSection label="Needs you" data-testid="project-home-needs">
            {waiting === 0
              ? <p className="wk-calm-foot" data-testid="project-needs-calm">{unchecked ?? 'Nothing here is waiting on you'}.</p>
              : items !== null
                ? <CalmRows label="Needs you">
                  {items.slice(0, ROWS_MAX).map((a) => {
                    const runId = a.runId ?? a.blockedRunIds?.[0] ?? null;
                    const v = runId === null ? null : runs.find((x) => x.session.id === runId) ?? null;
                    const path = actionPath(a.action) ?? (runId !== null ? sessionPath(`run:${runId}`) : '/needs');
                    const cause = causes.get(a.id) ?? null;
                    // A hand-over QE refused is not offered as "Deliver": the row says the refusal and its move is Decide.
                    const gateKind = cause !== QE_REFUSED_DELIVER && a.reason !== null && /deliver/i.test(a.reason) ? 'deliver' : null;
                    const sub = [rowLead(a, cause), v !== null ? repoNameOf(v) : null, a.waitedSince != null ? `waiting ${waitWords(a.waitedSince, now)}` : null]
                      .filter((x): x is string => x !== null && x !== '').join(' · ');
                    return (
                      <CalmRow key={a.id} data-testid="project-need" data={{ key: a.id, kind: a.panel }}
                        tone={needTone(a)} title={rowHeadline(a, cause)} sub={sub === '' ? undefined : sub}
                        meta={<>{rowVerb(a, gateKind)} <span aria-hidden>→</span></>} metaTone="accent"
                        href={path} onOpen={() => navigate(path)} openTestId="project-need-open" />
                    );
                  })}
                </CalmRows>
                : <CalmRows label="Needs you">
                  {folded.slice(0, ROWS_MAX).map((row) => {
                    const v = view(row);
                    const path = row.action.kind === 'open' ? row.action.path : row.subjectPath;
                    const sub = [v !== null ? repoNameOf(v) : null, row.at !== null ? relTime(row.at, now) : null].filter((x): x is string => x !== null && x !== '').join(' · ');
                    return (
                      <CalmRow key={row.key} data-testid="project-need" data={{ key: row.key, kind: row.kind }}
                        tone={row.kind === 'failed-run' ? 'fail' : 'warn'} title={v !== null && refusedDeliver.has(v.session.id) ? QE_REFUSED_DELIVER : row.question ?? row.text} sub={sub === '' ? undefined : sub}
                        meta={<>{moveWord(row.action, row.kind)} <span aria-hidden>→</span></>} metaTone="accent"
                        href={path} onOpen={() => act(navigate, row.action)} openTestId="project-need-open" />
                    );
                  })}
                </CalmRows>}
            {waiting > ROWS_MAX && <a href={NEEDS_PATH} onClick={go(navigate, NEEDS_PATH)} className="wk-calm-more" data-testid="project-needs-more">{waiting - ROWS_MAX} more waiting <span aria-hidden>→</span></a>}
            {tidyWords(tidy.length, tidySpend) !== null && (
              <p className="wk-calm-foot wk-pj-tidy" data-testid="project-tidy" data-count={tidy.length}>
                {tidyWords(tidy.length, tidySpend)} · <a href={NEEDS_PATH} onClick={go(navigate, NEEDS_PATH)} className="wk-link" data-testid="project-tidy-open">Tidy up</a>
              </p>
            )}
            {snoozedHere > 0 && (
              <p className="wk-calm-foot" data-testid="project-needs-snoozed" data-count={snoozedHere}>
                {snoozedHere} snoozed, not counted until {snoozedHere === 1 ? 'it comes' : 'they come'} back · <a href={deskTabPath('work', undefined, base)} onClick={go(navigate, deskTabPath('work', undefined, base))} className="wk-link" data-testid="project-needs-snoozed-open">See snoozed</a>
              </p>
            )}
          </CalmSection>

          <CalmSection label="In progress" data-testid="project-home-progress">
            {progress.rows.length === 0
              ? <p className="wk-calm-foot" data-testid="project-progress-quiet">Nothing is running here right now.</p>
              : <CalmRows label="In progress">
                {progress.rows.map((r) => {
                  const path = sessionPath(`run:${r.runId}`);
                  return <CalmRow key={r.runId} data-testid="project-progress-row" data={{ 'run-id': r.runId, silent: String(r.silent !== null) }} tone={r.silent !== null ? 'gate' : 'run'} title={r.title} sub={r.line}
                    meta={r.silent ?? 'Working'} metaTone={r.silent !== null ? 'gate' : 'ok'} href={path} onOpen={() => navigate(path)} />;
                })}
              </CalmRows>}
            {progress.total > progress.rows.length && <a href={jobs} onClick={go(navigate, jobs)} className="wk-calm-more" data-testid="project-progress-more">{progress.total - progress.rows.length} more in progress <span aria-hidden>→</span></a>}
          </CalmSection>
        </>}

        {!isDefault && (
          <CalmSection label="Repositories" data-testid="project-home-repos">
            <div className="wk-pj-chips wk-pj-chips--home">
              {shownRepos.map((u) => u.repo !== null
                ? <a key={u.ref} href={repoDetailPath(u.repo.id, { project: projectId })} onClick={go(navigate, repoDetailPath(u.repo.id, { project: projectId }))} className="wk-pj-chip wk-pj-chip--link" data-testid="project-repo-chip" data-attached={u.attached}>{u.name}</a>
                : <span key={u.ref} className="wk-pj-chip" data-testid="project-repo-chip" data-attached={u.attached}>{u.name}</span>)}
              {/* ux-tonight (operator 2026-11-04: "don't I see a way to onboard a repo anymore"): Add a repository
                  registers a new one in this project (registering onboards it); Attach takes one studio already has.
                  An archived project takes neither (the archived line says how to restore it). */}
              {!archived && <>
                <a href={addRepo} onClick={go(navigate, addRepo)} className="wk-link wk-pj-add" data-testid="project-add-repo">Add a repository</a>
                <a href={reposTab} onClick={go(navigate, reposTab)} className="wk-link wk-pj-add" data-testid="project-attach-repo">Attach one already added</a>
              </>}
              {archived && shownRepos.length === 0 && <span className="wk-calm-foot" data-testid="project-repos-none">No repositories.</span>}
            </div>
          </CalmSection>
        )}

        <div className="wk-pj-home-foot">
          {known && (
            <p className="wk-calm-foot" data-testid="project-week">
              {weekWords(runs, now)} · <a href={report} onClick={go(navigate, report)} className="wk-link" data-testid="project-week-report">Project report</a>
            </p>
          )}
          <nav aria-label="Everything in this project" className="wk-pj-views" data-testid="project-views">
            <span className="wk-pj-views-label">Everything in this project:</span>
            {views.map((t) => {
              const path = deskTabPath(t.id, undefined, base);
              return <a key={t.id} href={path} onClick={go(navigate, path)} className="wk-link" data-testid="project-view" data-tab={t.id}>{t.id === 'work' ? 'Work and documents' : t.label}</a>;
            })}
          </nav>
        </div>
      </div>
    </div>
  );
}
