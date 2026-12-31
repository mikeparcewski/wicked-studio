import { isAskTurnRun } from './askTurn.js';
import { isHeldRun } from './heldRuns.js';
import type { RepoEntry, RepoFinding, SessionView } from '../api/types.js';
import { findingNeedsReonboard, REPO_FINDING_ROOT_UNRESOLVABLE } from '../components/RepoFindings.js';
import { outcomeOf } from './metrics.js';
import { statusCounts, type StatusCounts } from './windowStats.js';
import type { KindsRead } from './repoKnowledge.js';

/**
 * The Repositories section's fold layer (lane B, the 0.4.6 command-surface
 * treatment): pure derivations over what the wires HONESTLY serve —
 *
 *  - `GET /repos` carries the register only: `{id, name, root_path,
 *    default_branch, registered_at, git_url?, code_graph_db?}` — NO
 *    indexed-version or last-indexed field exists on this wire, so a "stale
 *    graph" clock cannot be derived from it and no fold here pretends to;
 *  - `GET /runs` carries every run's `repo_ref` + `workflow_id`, and the
 *    onboarding workflow (`onboarding` — index + annotate) IS the graph
 *    build. So the honest per-repo graph story is the repo's newest
 *    onboarding run: completed = ready, failed = the graph build failed,
 *    non-terminal = building now, none on record = never onboarded (as far
 *    as the run history can say).
 *
 * Windowed counts reuse `statusCounts`/`outcomeOf` — never re-implemented.
 */

/**
 * The runs newest first by `created_at` (stable for runs without one). `GET /runs` is not in start order (on the rig a
 * repository's re-index 2 days ago came after its first index 16 days ago), so "the newest onboard" must sort.
 */
function newestFirst(runs: readonly SessionView[]): SessionView[] {
  const at = (v: SessionView): number => (typeof v.session.created_at === 'number' && Number.isFinite(v.session.created_at) ? v.session.created_at : 0);
  return [...runs].sort((a, b) => at(b) - at(a));
}

/**
 * A run's workflow: the resolved preset or workflow name (`run_identity.name`) when the daemon stamps one (a
 * materialized definition's `workflow_id` is `wf-<id>`), else its `workflow_id`.
 */
export function runWorkflow(v: SessionView): string {
  const id = (v.session as { run_identity?: { kind?: string; name?: string | null } }).run_identity;
  if ((id?.kind === 'preset' || id?.kind === 'workflow') && typeof id.name === 'string' && id.name !== '') return id.name;
  return v.session.workflow_id ?? '';
}

/** The graph-building workflow's id (crew's BUILTIN_WORKFLOWS). */
export const ONBOARDING_WORKFLOW_ID = 'onboarding';

/** The learnings-mining workflow's id (crew's BUILTIN_WORKFLOWS) — what the card's
 *  "Capture learnings" verb launches (`POST /runs {workflow: 'capture-learnings'}`). */
export const CAPTURE_LEARNINGS_WORKFLOW_ID = 'capture-learnings';

/**
 * A repo's graph state, derived from its newest onboarding run:
 *  - `ready`      — newest decisive onboard completed;
 *  - `onboarding` — an onboard run is in flight right now;
 *  - `failed`     — newest decisive onboard failed;
 *  - `never`      — no onboarding run on record (the run history is the only
 *    witness this wire offers, and the label must say so).
 * Cancelled onboards are skipped, not verdicts — an operator withdrew them.
 */
export type OnboardState = 'ready' | 'onboarding' | 'failed' | 'never';

export interface RepoOnboard {
  state: OnboardState;
  /** The run the state derives from (`null` only for `never`). */
  run: SessionView | null;
}

/**
 * A repo's captured-learnings state (studio#294 b), derived from its newest capture-learnings
 * run the same way the graph story is derived from the newest onboard — the repos wire carries
 * no "learnings captured" field, so the run history is the only witness:
 *  - `captured`  — newest decisive capture completed: durable memory holds this repo's learnings;
 *  - `capturing` — a capture run is in flight right now;
 *  - `failed`    — newest decisive capture failed;
 *  - `never`     — no capture run on record (the card prompts the verb).
 * Cancelled captures are skipped, not verdicts — an operator withdrew them.
 */
export type CaptureState = 'captured' | 'capturing' | 'failed' | 'never';

export interface RepoCapture {
  state: CaptureState;
  /** The run the state derives from (`null` only for `never`). */
  run: SessionView | null;
}

/**
 * The engine's own word on whether a LIVE graph exists (acceptance finding F-2R2-003): the
 * run history said "graph ready — onboard completed" while the repo's findings said the
 * checkout's in-tree graph is ignored and NO live graph has been indexed under the state
 * home — two in-tree repos read as ready on the KPI tiles. `RepoEntry.findings[]`
 * (wicked-core#406) is derived by the engine on every read, so it outranks a run verdict:
 *  - `no-live-graph`  — `in_tree_code_graph_ignored` with the re-onboard remedy: the live
 *                       graph was never built; onboarding again builds it;
 *  - `no-graph-root`  — `code_graph_root_unresolvable`: no graph can exist for this daemon.
 * `null` = the findings name no gap (or the daemon predates the field).
 */
export type RepoGraphGapKind = 'no-live-graph' | 'no-graph-root';

export interface RepoGraphGap {
  kind: RepoGraphGapKind;
  finding: RepoFinding;
}

/** The graph gap the engine's findings name for this repo, or `null`. */
export function repoGraphGap(repo: Pick<RepoEntry, 'findings'>): RepoGraphGap | null {
  for (const finding of repo.findings ?? []) {
    if (finding.code === REPO_FINDING_ROOT_UNRESOLVABLE) return { kind: 'no-graph-root', finding };
    if (findingNeedsReonboard(finding)) return { kind: 'no-live-graph', finding };
  }
  return null;
}

/** One repo's fleet-card model — one fold per card, shared by grid and chips. */
export interface RepoFleetModel {
  repo: RepoEntry;
  /** The repo's runs inside the current recency window (unarchived). */
  windowed: SessionView[];
  counts: StatusCounts;
  /** Runs waiting on a human RIGHT NOW — unwindowed (a gate is a gate). */
  waiting: SessionView[];
  activeNow: boolean;
  /** Failed runs in the window, or the graph build itself failed. */
  failing: boolean;
  onboard: RepoOnboard;
  /** The engine's checkout findings say no live graph exists (F-2R2-003) — outranks `onboard`. */
  graphGap: RepoGraphGap | null;
  /** The repo's captured-learnings story off its newest capture-learnings run (studio#294 b);
   *  an ADDED reading — it never feeds `failing`, the ordering or the chips. */
  capture: RepoCapture;
  /** Newest attach clock among the repo's runs; `null` = no clock known. */
  lastAt: number | null;
}

/** A missing summary overturns a completed onboard while preserving other run states. */
export function graphSummaryMissing(m: Pick<RepoFleetModel, 'onboard'>, kinds?: KindsRead): boolean {
  return m.onboard.state === 'ready' && kinds?.state === 'not_indexed';
}

/** The newest onboard completed and neither the findings nor the summary reports a missing graph. */
export function graphReady(m: Pick<RepoFleetModel, 'onboard' | 'graphGap'>, kinds?: KindsRead): boolean {
  return m.onboard.state === 'ready' && m.graphGap === null && !graphSummaryMissing(m, kinds);
}

/**
 * A repo's graph state off the salience-ordered run list (daemon order:
 * actionable first, then newest first — the same positional idiom every
 * window fold rides). First in-flight onboard wins (`onboarding`); otherwise
 * the first terminal, non-cancelled onboard is the verdict.
 */
export function repoOnboard(runs: readonly SessionView[], repoId: string): RepoOnboard {
  let verdict: RepoOnboard | null = null;
  for (const v of newestFirst(runs)) {
    const s = v.session;
    if (s.archived_at != null || s.repo_ref !== repoId || runWorkflow(v) !== ONBOARDING_WORKFLOW_ID) continue;
    const o = outcomeOf(s.status, s);
    if (o === 'run' || o === 'gate') return { state: 'onboarding', run: v };
    if (o === 'cancelled') continue; // withdrawn, not a verdict — look further back
    if (verdict === null) verdict = { state: o === 'done' ? 'ready' : 'failed', run: v };
  }
  return verdict ?? { state: 'never', run: null };
}

/**
 * A repo's captured-learnings state off the salience-ordered run list — the same walk as
 * `repoOnboard` over the capture-learnings workflow: first in-flight capture wins
 * (`capturing`); otherwise the first terminal, non-cancelled capture is the verdict.
 */
export function repoCapture(runs: readonly SessionView[], repoId: string): RepoCapture {
  let verdict: RepoCapture | null = null;
  for (const v of newestFirst(runs)) {
    const s = v.session;
    if (s.archived_at != null || s.repo_ref !== repoId || runWorkflow(v) !== CAPTURE_LEARNINGS_WORKFLOW_ID) continue;
    const o = outcomeOf(s.status, s);
    if (o === 'run' || o === 'gate') return { state: 'capturing', run: v };
    if (o === 'cancelled') continue; // withdrawn, not a verdict — look further back
    if (verdict === null) verdict = { state: o === 'done' ? 'captured' : 'failed', run: v };
  }
  return verdict ?? { state: 'never', run: null };
}

/**
 * Every repo's card model, attention-ordered: needs-you floats FIRST, then
 * failing, then active, then newest activity, then name. `repoRuns` is the
 * unarchived repo-linked run list in daemon order; `windowIds` is the current
 * recency window's membership (the page's `windowBuckets` output).
 */
export function repoFleetModels(
  repos: readonly RepoEntry[],
  repoRuns: readonly SessionView[],
  attachedAt: Record<string, number>,
  windowIds: ReadonlySet<string>,
): RepoFleetModel[] {
  return repos.map((repo) => {
    const mine = repoRuns.filter((v) => v.session.repo_ref === repo.id);
    const windowed = mine.filter((v) => windowIds.has(v.session.id));
    const counts = statusCounts(windowed);
    const onboard = repoOnboard(mine, repo.id);
    const clocks = mine
      .map((v) => attachedAt[v.session.id])
      .filter((t): t is number => typeof t === 'number');
    return {
      repo,
      windowed,
      counts,
      // (crew#1042) A live run a Needs-you row holds (an orphan, a stall) waits on you, and is not "working now".
      waiting: mine.filter((v) => (v.session.status === 'awaiting_human' || isHeldRun(v.session)) && !isAskTurnRun(v.session)), // studio#588
      activeNow: mine.some((v) => outcomeOf(v.session.status) === 'run' && !isHeldRun(v.session)),
      failing: counts.failed > 0 || onboard.state === 'failed',
      onboard,
      graphGap: repoGraphGap(repo),
      capture: repoCapture(mine, repo.id),
      lastAt: clocks.length > 0 ? Math.max(...clocks) : null,
    };
  }).sort((a, b) =>
    (b.waiting.length > 0 ? 1 : 0) - (a.waiting.length > 0 ? 1 : 0)
    || (b.failing ? 1 : 0) - (a.failing ? 1 : 0)
    || (b.activeNow ? 1 : 0) - (a.activeNow ? 1 : 0)
    || (b.lastAt ?? 0) - (a.lastAt ?? 0)
    || a.repo.name.localeCompare(b.repo.name),
  );
}

export type RepoChip = 'all' | 'needs-you' | 'active' | 'failing' | 'ready' | 'never' | 'graph-missing';

export function matchesRepoChip(m: RepoFleetModel, chip: RepoChip, kinds?: KindsRead): boolean {
  if (chip === 'all') return true;
  if (chip === 'needs-you') return m.waiting.length > 0;
  if (chip === 'active') return m.activeNow;
  if (chip === 'failing') return m.failing;
  if (chip === 'ready') return graphReady(m, kinds);
  if (chip === 'graph-missing') return m.graphGap !== null || graphSummaryMissing(m, kinds);
  return m.onboard.state === 'never'; // never onboarded (no run on record)
}
