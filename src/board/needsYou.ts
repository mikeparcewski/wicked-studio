import { isAskTurnRun } from './askTurn.js';
import { intentOf } from './problemIntent.js';
import type { Campaign } from '../api/campaigns.js';
import { memoryPayload, policyPayload, proposalKind, type Proposal } from '../api/proposals.js';
import { memoryPath } from '../api/memory.js';
import { steerProposalsPath } from '../api/steering.js';
import { KNOWLEDGE_VIEW_PATH } from '../api/knowledgeShapes.js';
import type { DecisionView } from '../api/decisions.js';
import { decisionRowText, statementOf } from './decisionLine.js';
import type { RepoEntry, SessionView } from '../api/types.js';
import { deliveryOf } from '../components/delivery.js';
import { narrate, narrateStranded, type NarrationTone } from '../components/narrator.js';
import { jobTitle, jobTitleFull, keptLocally, plainGateQuestion } from './deskWords.js';
import type { RetryPrefill } from '../store/retryPrefill.js';
import { campaignCounts, campaignMemberRunIds } from './campaignStats.js';
import { STALLED_IDLE_SECS, stalledLiveChats, type LiveChatSnapshot } from './chatStats.js';
import { gateOpenPath } from './gateActions.js';
import { ORPHANED_LINE, sessionPath } from './sessionModel.js';
import { gateRowVerb } from '../components/gateMoveModel.js';
import { outcomeOf } from './metrics.js';
import { deskLiveCounts } from './statusWords.js';
import { repoOnboard } from './repoStats.js';
import { onboardEstimate, type OnboardEstimate } from './repairMoves.js';
import { plausibleClock } from './ageHonesty.js';
import { captureClass, decisionIdOf, proposalConsequence, proposalConsequenceLine, type ProposalConsequence } from './proposalTriage.js';

/** S16a-1a: the hash that lands a stranded run's thread on its Deliver door. */
export const DELIVER_HASH = '#deliver';

/**
 * THE needs-you queue fold (DES-HOME-COMMAND-CENTER §3) — the home page's spine.
 * ONE aggregated, deduped list of everything across every section that is waiting
 * on a person, severity-ordered, each row carrying an act-in-place affordance.
 *
 * Pure in every input INCLUDING `now` (the boardAttention discipline), so order,
 * dedupe and the calm state are pinnable in unit tests. THE CONTRADICTION GUARD
 * IS STRUCTURAL: the component renders calm copy iff THIS fold returns zero rows
 * — there is no second derivation that could disagree with the queue.
 *
 * Sources and their honest clocks:
 *  - gates        — every `awaiting_human` run (never windowed: a gate is a person
 *                   blocked); clock = the gate store's receivedAt, else attach.
 *  - failed runs  — `status === 'failed'`, unarchived, inside the newest-N
 *                   positional window (the "last 30" idiom every section KPI band
 *                   rides — the run wire carries no timestamps, so recency is
 *                   positional and the label says so); clock = the durable-log
 *                   tail (`failedAt`), else attach, else unknown.
 *  - stranded runs — completed runs the 0.18.0 wire marks `delivery: 'stranded'`
 *                   (crew#393): reviewable work sitting uncommitted in a live
 *                   worktree. Unwindowed like gates — the wire clears the state
 *                   itself once delivered or reaped; clock = attach, else unknown.
 *  - campaigns    — subtraction-dedupe (§3): a campaign row fires only for the
 *                   waiting/failed members the live run list CANNOT already show
 *                   as rows (server counts cover archived/rolled-off members).
 *  - repo graphs  — newest onboard failed, or no onboard on record: the fleet is
 *                   blind on that repo. A failed onboard RUN is suppressed from
 *                   the failed-run rows in favor of its repo row (the re-index
 *                   act is strictly more useful than a bare retry).
 *  - stalled chats — warm `GET /chats` sessions idle past the shared threshold
 *                   (`stalledLiveChats`, reused verbatim).
 *  - elicitations  — an MCP server inside a live run asked the operator a question
 *                   (`useElicitationStore`); clock = the frame's arrival.
 *  - steer requests — an agent asked for direction (`agentMessage`, the bell's
 *                   unread `steer_requested` rows) on a run that is still live.
 *  - stall escalations — the watchdog's `workerStallEscalated` frame with
 *                   `needsYou: true`: automatic recovery is spent or refused.
 *                   It supersedes the board's own stalled-run row for that run.
 *  - proposals     — pending steering/memory proposals (`GET /proposals`).
 *
 * Ranking is ONE function, {@link compareNeeds} (studio wave 2b, "ranked by
 * consequence"): severity kind › waiting-age band › stakes › exact age › key.
 * Grouping alike simple items into one row lives in `needsQueue.ts`.
 */

export type NeedKind =
  | 'gate' | 'elicitation' | 'orphaned-run' | 'stall-escalated' | 'steer-request' | 'failed-run' | 'stalled-run'
  | 'stranded-run' | 'campaign' | 'repo-graph' | 'proposal' | 'stalled-chat';

/** Alike SIMPLE items the queue folds into one expandable row ("2 approvals"); `reindex` folds
 *  never-indexed repos into one row carrying the batch onboard (studio Wave A, idea 3). */
export type NeedGroupKey = 'approval' | 'proposal' | 'reindex';

/** The act-in-place affordance a row carries — the component wires the verbs. */
export type NeedAction =
  /** `ack`: notification ids the open acknowledges (a steer request is read once opened). */
  | { kind: 'open'; path: string; label: string; ack?: string[] }
  | { kind: 'retry-prefill'; prefill: RetryPrefill; label: string }
  | { kind: 'reindex-prefill'; prefill: RetryPrefill; repoId: string; label: string }
  /** A folded group's batch move: one onboarding run per repo through `POST /repos/:id/onboard`.
   *  The group row's line states the consequence before the click. */
  | { kind: 'batch-onboard'; repoIds: string[]; label: string }
  /** A proposal group's batch move (Wave B, idea 4): accept exactly the memory-only proposals
   *  named here, after a preview and an undo window, through `POST /proposals/:id/approve`. */
  | { kind: 'accept-memory'; ids: string[]; label: string }
  /** A folded approval group's batch move (S18a): seed the batch selection with `runIds` and fan
   *  out one `POST /runs/:id/gate` each, through the shared `runBatchDecision` (the 10 s undo,
   *  per-id failures, retry-one). Reject-all and reject-with-reason are the same group row's own
   *  controls, reading these `runIds` — the group still expands to open each member too. */
  | { kind: 'batch-approve'; runIds: string[]; label: string };

export interface NeedRow {
  /** Dedupe identity — one row per subject, ever. */
  key: string;
  kind: NeedKind;
  /** The consequence class — the ranking's first key (see {@link SEVERITY}). */
  severity: number;
  /** What rides on it, where the wire says: items affected, +1 when the run writes
   *  to a repo. The ranking's tie-break after the waiting-age band. */
  stakes: number;
  /** Set on alike SIMPLE items the queue may fold into one row (`needsQueue.ts`). */
  groupKey?: NeedGroupKey;
  /** A folded group's members, ranked — present only on a group row. */
  members?: NeedRow[];
  /** A never-indexed repo row's repo, and how long an onboard takes here (the batch's consequence). */
  batch?: { repoId: string; estimate: OnboardEstimate };
  /** A proposal row's proposal and what accepting it does (Wave B, idea 4). */
  /** `captured`: a capture filed it, so a batch accept scopes it to its project. */
  proposal?: { id: string; consequence: ProposalConsequence; captured?: boolean };
  /** The row's subject (run title, repo name, campaign, chat id). */
  subject: string;
  /** A run row's whole words, for the hover title when {@link subject} is crew's short title. */
  subjectFull?: string;
  /** The narrated one-liner (narrator vocabulary — gate rows via `narrate()`). */
  text: string;
  /** A gate row's question in plain words (`deskWords.plainGateQuestion`, studio#422): what the
   *  Desk says. `text` keeps the engine's prompt for the layer underneath. */
  question?: string;
  tone: NarrationTone;
  /** The honest clock, or null when no wire carries one ("age unknown"). */
  at: number | null;
  /** Which occurrence of the subject this is, from the daemon's own identity (a run's terminal clock, a proposal's
   *  id, a repo's `registered_at`, a failed onboarding run's id and end): the same live and after a reload. Absent when
   *  the wire names no occurrence; such a row can't be snoozed (crew#1124). A gate has none yet: a run can ask again at
   *  the same `ord`, and neither the live frame nor the gate read carries crew's `interactionId`. A steer ask's id is
   *  minted by this browser and not kept across a reload. */
  instance?: string;
  /** Where the row's body links (the subject's own surface). */
  subjectPath: string;
  action: NeedAction;
}

/** The failed-run recency window — the sections' "last 30" positional idiom. */
export const FAILED_WINDOW = 30;

/** The failed-run row's dedupe key — shared with {@link newestFailedRun} so the
 *  row→run mapping can never drift from the fold's own spelling. */
const FAILED_KEY = (id: string): string => `fail:${id}`;

/**
 * The consequence class of each kind — the ranking's FIRST key. Blocked-on-you
 * (work has stopped until a person acts) › broke › at risk › ambient.
 */
export const SEVERITY: Record<NeedKind, number> = {
  gate: 100,
  // An MCP server mid-run asked a question: the run is blocked on the answer.
  elicitation: 96,
  // The daemon restarted under the step and restored no worker (studio#545): nothing is working on
  // the run at all, and only a Resume moves it — above every recovery the watchdog could still try.
  'orphaned-run': 95,
  // The watchdog spent (or refused) its automatic recoveries: only a human can move it.
  'stall-escalated': 94,
  // The agent asked for direction; it may keep going without it, so below a hard block.
  'steer-request': 92,
  'failed-run': 70,
  // Below a failure (nothing broke) but above the ambient rows: finished,
  // reviewable work sitting invisible in a worktree IS a person's job (crew#393).
  'stranded-run': 65,
  // A live run gone silent past the stall threshold (wave 1 round 2) — the board's
  // `isStalled` verdict; the operator checks on it (open the run, its Term, inject).
  'stalled-run': 62,
  campaign: 60,
  'repo-graph': 50, // 'never' drops to 30 below
  // Governed knowledge waiting on review — nothing is blocked, but nothing lands without you.
  proposal: 40,
  'stalled-chat': 25,
};

/** Waiting-age bands, oldest first: a day, 4 h, 1 h, 15 min. Coarse on purpose, so
 *  stakes can order items that have waited about as long. */
const AGE_BANDS_MS = [24 * 3_600_000, 4 * 3_600_000, 3_600_000, 15 * 60_000] as const;

function ageBand(at: number | null, now: number): number {
  if (at === null) return -1;
  const waited = now - at;
  const i = AGE_BANDS_MS.findIndex((t) => waited >= t);
  return i < 0 ? 0 : AGE_BANDS_MS.length - i;
}

/**
 * THE ranking (studio wave 2b — "one queue ranked by consequence"). One function,
 * total and deterministic:
 *
 *  1. severity — the consequence class of the kind ({@link SEVERITY});
 *  2. waiting age, in coarse bands — the longer something has waited on a person,
 *     the more it costs (no deadline field exists on any wire yet; when one does,
 *     it slots in here). A clockless row sorts after every clocked row of its class;
 *  3. stakes — what rides on it, where the data exists (items affected, repo writes);
 *  4. exact age, oldest first; 5. key.
 */
export function compareNeeds(a: NeedRow, b: NeedRow, now: number): number {
  return (
    b.severity - a.severity
    || Number(a.at === null) - Number(b.at === null)
    || ageBand(b.at, now) - ageBand(a.at, now)
    || b.stakes - a.stakes
    || (a.at ?? 0) - (b.at ?? 0)
    || a.key.localeCompare(b.key)
  );
}

/** Rank rows in place of any other order — the one sort every queue surface uses. */
export function rankNeeds<T extends NeedRow>(rows: T[], now: number): T[] {
  return rows.sort((a, b) => compareNeeds(a, b, now));
}

/** +1 stakes when the run writes to a repo (a repo-scoped run's work lands in code). */
const repoStake = (v: SessionView): number => (v.session.repo_ref != null ? 1 : 0);

/** The slice of the gate store a row needs (full `OpenGate` satisfies it). */
export interface GateLite {
  prompt: string;
  receivedAt: number;
  ord: number;
  /** The gate store's answer shape — `null` = free text (complex); see `isSimpleGate`. */
  choices?: string[] | null;
  /** The live frame's gate kind (`plan_approval`, …) — names the row's verb (`gateRowVerb`). */
  gateKind?: string;
}

/** A gate is SIMPLE iff it offers ≤2 answers and needs no free text — the gate
 *  store's `isSimpleGate` rule, restated over the lite shape (no cached gate = simple). */
function simpleGate(gate: GateLite | undefined): boolean {
  if (gate === undefined) return true;
  if (gate.choices === null) return false;
  return (gate.choices ?? ['approve', 'reject']).length <= 2;
}

/** An open MCP elicitation (the elicitation store's slice). */
export interface ElicitationLite {
  message: string;
  /** ISO arrival stamp (the store's spelling) or epoch ms. */
  receivedAt: string | number;
}

/** An unread steer request (the notification store's `steer_requested` row). */
export interface SteerRequestLite {
  id: string;
  runId: string;
  message: string;
  ts: number;
}

/** The watchdog's `workerStallEscalated` frame, kept while it says a human is needed. */
export interface StallEscalationLite {
  at: number;
  quietForMs: number | null;
  action: string | null;
  outcome: string | null;
  cli: string | null;
  previousCli: string | null;
}

export interface NeedsYouInputs {
  /** ASK-S1 (DES-ASK-TEAM-CHAT-001 §4.8): ask runs whose TURN gate the gate store positively recorded
   *  (`store/askThread.ts` `turnGates`) — the gate ROW is skipped for them (the next message in the
   *  session is the answer); every other row of the run (an elicitation, a steer request) stays. */
  askTurnRuns?: ReadonlySet<string>;
  /** The one salience-ordered run list (daemon order — newest/actionable first). */
  runs: SessionView[];
  gates: Record<string, GateLite>;
  /** Durable-log failure tails (useBoardModel's backfill). */
  failedAt: Record<string, number>;
  /** Membership attach clocks, merged across projects. */
  attachedAt: Record<string, number>;
  /** run id → project id (the membership mirror). S16a-2c: no row address reads it any more (every
   *  run opens its session thread); kept on the input for the callers that still pass it. */
  projectIds: Record<string, string>;
  /** `GET /chats` snapshot; empty when the wire is absent — absence adds no rows. */
  chats: readonly LiveChatSnapshot[];
  repos: readonly RepoEntry[];
  /** `GET /campaigns` snapshot; empty when unsupported. */
  campaigns: readonly Campaign[];
  /** Live runs gone silent past the stall threshold (run id → last evidence) — the
   *  board model's `stalledAt`; absent = no stall evidence held. */
  stalledAt?: Record<string, number>;
  /** studio#545: runs the daemon restart orphaned (run id → the engine's `runOrphaned` report clock) —
   *  `store/watch`'s `orphanedRuns`; absent = no trail evidence held. */
  orphanedAt?: Record<string, number>;
  /** Open MCP elicitations keyed by run id (absent = none held). */
  elicitations?: Record<string, ElicitationLite>;
  /** Unread steer requests (absent = none). */
  steerRequests?: readonly SteerRequestLite[];
  /** Watchdog escalations that need a human, keyed by run id. */
  stallEscalations?: Record<string, StallEscalationLite>;
  /** Pending governed-knowledge proposals (`GET /proposals?state=pending`); empty when unsupported. */
  proposals?: readonly Proposal[];
  /** DC-S6 (B12): the decisions crew's ledger holds, by id (human actors, under `WICKED_DECISIONS=on`).
   *  A policy proposal filed by a decision reads "From your words" only when the ledger's view names
   *  this proposal, and the words shown are the view's derived statement — a proposal payload is
   *  writable by anyone, so nothing in it is ever quoted as the operator's (DC §4.2.4). */
  decisions?: Readonly<Record<string, DecisionView>>;
  /** Runs with a post-hoc delivery tried this session (in flight or failed): never "kept locally". */
  deliveryAttempted?: ReadonlySet<string>;
  /** Runs whose post-hoc delivery LANDED this session: no stranded row, whatever the stale DTO says. */
  deliveredNow?: ReadonlySet<string>;
  now: number;
}

/** The narrator's ctx for frames the queue synthesizes (no unit vocabulary here). */
const QUEUE_CTX = { phaseOf: () => 'this phase', intent: null };

/** Retry-as-prefill payload for a failed run — the standing §4.3 idiom, verbatim. */
export function retryPrefillOf(v: SessionView): RetryPrefill {
  const s = v.session;
  return {
    retryOf: s.id,
    // studio#1148: the intent alone — words typed after the pre-fill must come before crew's blocks.
    problem: intentOf(s.problem),
    clis: s.clis,
    workflowId: s.workflow_id || null,
    repoRef: s.repo_ref,
    entityMode: s.entity_mode,
    humanConfirm: s.human_confirm,
    projectId: typeof s.project_id === 'string' ? s.project_id : null,
  };
}

/** "2h" / "45m" — how long a stalled run has been silent. */
function silentWord(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}m`;
  return min % 60 === 0 ? `${min / 60}h` : `${Math.floor(min / 60)}h ${min % 60}m`;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A run's own surface: its session thread (S16a-2c — never the retired run page or a project's
 *  Build view; the project id no longer shapes the address). */
function runOpenPath(runId: string): string {
  return sessionPath(`run:${runId}`);
}

/** The daemon's own terminal clock (`ended_at`, unix SECONDS) in ms, when the wire carries it. */
export function endedAtMs(v: SessionView): number | null {
  const t = v.session.ended_at;
  return typeof t === 'number' ? t * 1000 : null;
}

/** The engine's terminal clock (`finished_at`, already unix MILLIS), or null. */
/** A run row's occurrence: the daemon's terminal clock (`ended_at`, else the engine's `finished_at`), when it has one. */
function terminalInstance(v: SessionView): { instance?: string } {
  const t = endedAtMs(v) ?? finishedAtMs(v);
  return t !== null ? { instance: `ended:${t}` } : {};
}

export function finishedAtMs(v: SessionView): number | null {
  const t = v.session.finished_at;
  return typeof t === 'number' && t > 0 ? t : null;
}

const TERMINAL_STATUSES: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

/** One-line clip for a queue line. */
const clipLine = (t: string, n = 120): string => {
  const one = t.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

export function needsYouRows(inputs: NeedsYouInputs): NeedRow[] {
  const { runs, gates, failedAt, attachedAt, chats, repos, campaigns, now, deliveryAttempted, deliveredNow } = inputs;
  const stalledAt = inputs.stalledAt ?? {};
  const orphanedAt = inputs.orphanedAt ?? {};
  const escalations = inputs.stallEscalations ?? {};
  const rows: NeedRow[] = [];
  const live = runs.filter((v) => v.session.archived_at == null);
  // A retried failure has its answer (repairMoves.retryableFailed's rule): a failed run that a later
  // run names in `retry_of` no longer needs you — its row would only invite a second relaunch.
  const retried = new Set(
    runs.map((v) => v.session.retry_of).filter((id): id is string => typeof id === 'string' && id !== ''),
  );

  // ── Repo graph rows FIRST: their onboard-run ids suppress failed-run twins ──
  const suppressed = new Set<string>();
  const estimate = onboardEstimate(live);
  for (const repo of repos) {
    const mine = live.filter((v) => v.session.repo_ref === repo.id);
    const onboard = repoOnboard(mine, repo.id);
    if (onboard.state === 'failed' && onboard.run !== null) {
      const runId = onboard.run.session.id;
      const onboardEnd = endedAtMs(onboard.run) ?? finishedAtMs(onboard.run);
      suppressed.add(runId);
      rows.push({
        key: `repo:${repo.id}`,
        kind: 'repo-graph',
        severity: SEVERITY['repo-graph'],
        stakes: 1 + mine.length,
        subject: repo.name,
        text: 'Graph build failed — the fleet is blind on this repo',
        tone: 'fail',
        at: failedAt[runId] ?? attachedAt[runId] ?? null,
        // The failed onboarding run and its end: a later onboarding of the same repo is a new occurrence.
        ...(onboardEnd !== null ? { instance: `run:${runId}@ended:${onboardEnd}` } : {}),
        subjectPath: `/repo-detail/${encodeURIComponent(repo.id)}`,
        action: {
          kind: 'reindex-prefill',
          prefill: { ...retryPrefillOf(onboard.run), repoRef: repo.id },
          repoId: repo.id,
          label: 'Re-index ›',
        },
      });
    } else if (onboard.state === 'never') {
      rows.push({
        key: `repo:${repo.id}`,
        kind: 'repo-graph',
        severity: 30,
        stakes: 1,
        groupKey: 'reindex',
        batch: { repoId: repo.id, estimate },
        subject: repo.name,
        text: 'Not indexed yet — helpers can’t see its structure',
        tone: 'gate',
        // The wire's `registered_at` is epoch SECONDS; every `at` here is ms (D6: "20702d").
        at: typeof repo.registered_at === 'number' ? repo.registered_at * 1000 : null,
        ...(typeof repo.registered_at === 'number' ? { instance: `registered:${repo.registered_at}` } : {}),
        subjectPath: `/repo-detail/${encodeURIComponent(repo.id)}`,
        action: {
          kind: 'open',
          path: `/repo-detail/${encodeURIComponent(repo.id)}`,
          label: 'Index it ›',
        },
      });
    }
  }

  // ── Gate + failed-run rows off the one run list ─────────────────────────────
  const shownRunIds = new Set<string>();
  const windowIds = new Set(live.slice(0, FAILED_WINDOW).map((v) => v.session.id));
  for (const v of live) {
    const s = v.session;
    if (s.status === 'awaiting_human') {
      // studio#588: crew says the run waits at an ask's turn gate — not a gate needing you, even when
      // the gate store holds its terminal gate after a reload (the ask store knows nothing yet).
      if (isAskTurnRun(s)) continue;
      const gate = gates[s.id];
      if (gate === undefined && inputs.askTurnRuns?.has(s.id) === true) continue; // the ask's turn: the composer is the answer
      // The gate's own one-liner IS the narrator's awaitingHuman template —
      // one template layer, zero forks (a synthesized frame of the wire shape).
      const line = narrate(
        { type: 'awaitingHuman', session: s.id, ...(gate !== undefined ? { prompt: gate.prompt } : {}) },
        QUEUE_CTX,
      );
      shownRunIds.add(s.id);
      rows.push({
        key: `gate:${s.id}`,
        kind: 'gate',
        severity: SEVERITY.gate,
        stakes: 1 + repoStake(v),
        // G19: a gate this page has not read is not known to be simple, so it forms no "Approve all" group (a group's
        // controls would read every member). It is its own row, still one count, and joins a group once its gate is read.
        ...(gate !== undefined && simpleGate(gate) ? { groupKey: 'approval' as const } : {}),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: line?.text ?? 'Gate: waiting on you',
        question: plainGateQuestion(gate?.prompt, gate?.gateKind),
        tone: 'gate',
        at: gate?.receivedAt ?? attachedAt[s.id] ?? null,
        subjectPath: sessionPath('run:' + s.id),
        action: {
          kind: 'open',
          path: gateOpenPath('', s.id),
          // The gate card's recommended move, named on the row (brainstorm idea 1): the row still
          // OPENS the gate — the ellipsis says the answer is given there.
          label: gateRowVerb(gate?.prompt, gate?.gateKind) ?? 'Open gate ›',
        },
      });
    } else if (s.status === 'failed' && windowIds.has(s.id) && !suppressed.has(s.id) && !retried.has(s.id)) {
      shownRunIds.add(s.id);
      rows.push({
        key: FAILED_KEY(s.id),
        kind: 'failed-run',
        severity: SEVERITY['failed-run'],
        stakes: 1 + repoStake(v),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: 'Run failed',
        tone: 'fail',
        // The daemon's own terminal clock first (api-types 0.38 `ended_at`), then the engine's
        // terminal clock (`finished_at`, millis — present when the daemon booted after the run
        // ended and so has no `run.ended` entry), then the durable-log tail, then the attach clock.
        at: endedAtMs(v) ?? finishedAtMs(v) ?? failedAt[s.id] ?? attachedAt[s.id] ?? null,
        ...terminalInstance(v),
        subjectPath: runOpenPath(s.id),
        action: { kind: 'retry-prefill', prefill: retryPrefillOf(v), label: 'Retry ›' },
      });
    } else if (s.status === 'executing' && orphanedAt[s.id] !== undefined) {
      // studio#545: the daemon restarted under this step and restored no worker (the engine's
      // `runOrphaned` report, read off the trail by store/watch): nothing is working on it, and only
      // a Resume moves it — said before any stall verdict (a run with no worker is not "wedged").
      shownRunIds.add(s.id);
      rows.push({
        key: `orphaned:${s.id}`,
        kind: 'orphaned-run',
        severity: SEVERITY['orphaned-run'],
        stakes: 1 + repoStake(v),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: ORPHANED_LINE,
        tone: 'gate',
        at: orphanedAt[s.id]!,
        subjectPath: sessionPath('run:' + s.id),
        action: { kind: 'open', path: sessionPath('run:' + s.id), label: 'Resume ›' },
      });
    } else if (escalations[s.id] !== undefined && !TERMINAL_STATUSES.has(s.status)) {
      // The watchdog's escalation supersedes the board's own stall verdict for the
      // run: it carries what was tried, and it says a human is needed.
      const esc = escalations[s.id]!;
      const line = narrate(
        {
          type: 'workerStallEscalated', session: s.id, needsYou: true,
          ...(esc.quietForMs !== null ? { quietForMs: esc.quietForMs } : {}),
          ...(esc.action !== null ? { action: esc.action } : {}),
          ...(esc.outcome !== null ? { outcome: esc.outcome } : {}),
          ...(esc.cli !== null ? { cli: esc.cli } : {}),
          ...(esc.previousCli !== null ? { previousCli: esc.previousCli } : {}),
        },
        QUEUE_CTX,
      );
      shownRunIds.add(s.id);
      rows.push({
        key: `stall-esc:${s.id}`,
        kind: 'stall-escalated',
        severity: SEVERITY['stall-escalated'],
        stakes: 1 + repoStake(v),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: line?.text ?? 'Needs you — the watchdog could not recover this run',
        tone: 'gate',
        at: esc.at,
        subjectPath: runOpenPath(s.id),
        action: { kind: 'open', path: runOpenPath(s.id), label: 'Check run ›' },
      });
    } else if (stalledAt[s.id] !== undefined) {
      shownRunIds.add(s.id);
      const silent = Math.max(0, now - stalledAt[s.id]!);
      rows.push({
        key: `stalled:${s.id}`,
        kind: 'stalled-run',
        severity: SEVERITY['stalled-run'],
        stakes: 1 + repoStake(v),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: `No activity for ${silentWord(silent)} — the run may be wedged`,
        tone: 'gate',
        at: stalledAt[s.id]!,
        subjectPath: runOpenPath(s.id),
        action: { kind: 'open', path: runOpenPath(s.id), label: 'Check run ›' },
      });
    } else if (s.status === 'completed' && deliveryOf(v).state === 'stranded' && !keptLocally(v, deliveryAttempted?.has(s.id) ?? false) && !(deliveredNow?.has(s.id) ?? false)) {
      // A run launched without delivery is finished work kept on this machine, as asked
      // (studio#424): not a need. One whose delivery was asked for and did not land is.
      // Stranded completed runs (crew#393): the daemon's OWN wire verdict — a
      // completed repo-scoped run with no recorded PR whose worktree still
      // exists. Reviewable work nobody lifted is a person's job, so it queues.
      // Deliberately UNWINDOWED, like gates and unlike failures: the state
      // clears itself the moment the run is delivered (or its worktree is
      // reaped, when the wire flips to 'none') — the row lives exactly as long
      // as the work sits there. Text via the narrator's one template source.
      const line = narrateStranded();
      shownRunIds.add(s.id);
      rows.push({
        key: `stranded:${s.id}`,
        kind: 'stranded-run',
        severity: SEVERITY['stranded-run'],
        stakes: 1 + repoStake(v),
        subject: jobTitle(s),
        subjectFull: jobTitleFull(s),
        text: line.text,
        tone: line.tone,
        // S16a-1a (studio#587): the daemon's own terminal clocks first, as the failed row reads them.
        at: endedAtMs(v) ?? finishedAtMs(v) ?? attachedAt[s.id] ?? null,
        ...terminalInstance(v),
        subjectPath: `${sessionPath(`run:${s.id}`)}${DELIVER_HASH}`,
        // Open-in-place, never a POST from the queue (the fold's standing rule): the run's thread
        // carries the stranded card's one-click Deliver; `#deliver` focuses it on arrival.
        action: { kind: 'open', path: `${sessionPath(`run:${s.id}`)}${DELIVER_HASH}`, label: 'Deliver ›' },
      });
    }
  }

  // ── Campaign rows — subtraction-dedupe against the member rows above ───────
  const liveById = new Map(live.map((v) => [v.session.id, v]));
  for (const c of campaigns) {
    // Engine-persisted per-node statuses (campaignStats' fold — the same one the
    // Campaigns landing folds with, so the two surfaces cannot disagree).
    const n = campaignCounts(c);
    const troubled = n.awaitingHuman + n.failed;
    if (troubled === 0) continue;
    // Members the queue ALREADY shows (as gate or failed rows) subtract out.
    let covered = 0;
    for (const id of campaignMemberRunIds(c)) {
      if (!shownRunIds.has(id)) continue;
      const st = liveById.get(id)?.session.status;
      if (st === 'awaiting_human' || st === 'failed') covered += 1;
    }
    const surplus = troubled - covered;
    if (surplus <= 0) continue;
    const bits: string[] = [];
    if (n.awaitingHuman > 0) bits.push(`${n.awaitingHuman} waiting`);
    if (n.failed > 0) bits.push(`${plural(n.failed, 'run')} failed`);
    rows.push({
      key: `campaign:${c.id}`,
      kind: 'campaign',
      severity: SEVERITY.campaign,
      stakes: surplus,
      subject: c.def.name !== '' ? c.def.name : c.id,
      text: `Test gaps — ${bits.join(' · ')} (${surplus} beyond the list below)`,
      tone: n.awaitingHuman > 0 ? 'gate' : 'fail',
      // The engine campaign carries no clocks — age unknown, said honestly.
      at: null,
      subjectPath: `/testing/campaigns/${encodeURIComponent(c.id)}`,
      action: {
        kind: 'open',
        path: `/testing/campaigns/${encodeURIComponent(c.id)}`,
        label: 'Open test ›',
      },
    });
  }

  // ── Stalled live chats — the shared threshold, reused verbatim ──────────────
  for (const chat of stalledLiveChats(chats)) {
    const idle = chat.idleSecs ?? STALLED_IDLE_SECS;
    rows.push({
      key: `chat:${chat.chatId}`,
      kind: 'stalled-chat',
      severity: SEVERITY['stalled-chat'],
      stakes: chat.seats.length,
      subject: `Chat ${chat.chatId.slice(0, 8)}`,
      text: `Idle ${Math.round(idle / 60)}m — ${plural(chat.seats.length, 'warm seat')} waiting on a message`,
      tone: 'gate',
      at: now - idle * 1000,
      // S16a-4e: a chat is its session.
      subjectPath: sessionPath(chat.chatId),
      action: { kind: 'open', path: sessionPath(chat.chatId), label: 'Open chat ›' },
    });
  }

  // ── Elicitations + steer requests — asks raised inside runs that are still live ──
  const liveRuns = new Map(
    live.filter((v) => !TERMINAL_STATUSES.has(v.session.status)).map((v) => [v.session.id, v]),
  );
  for (const [runId, e] of Object.entries(inputs.elicitations ?? {})) {
    const v = liveRuns.get(runId);
    if (v === undefined) continue; // a chat-keyed or finished run's prompt belongs elsewhere
    const at = typeof e.receivedAt === 'number' ? e.receivedAt : Date.parse(e.receivedAt);
    rows.push({
      key: `elicit:${runId}`,
      kind: 'elicitation',
      severity: SEVERITY.elicitation,
      stakes: 1 + repoStake(v),
      subject: jobTitle(v.session),
      subjectFull: jobTitleFull(v.session),
      text: `Question: ${clipLine(e.message)}`,
      tone: 'gate',
      at: Number.isFinite(at) ? at : null,
      // S16a-4g: the question is answered in the run's thread; `#gate` focuses it on arrival.
      subjectPath: `${runOpenPath(runId)}#gate`,
      action: { kind: 'open', path: `${runOpenPath(runId)}#gate`, label: 'Answer ›' },
    });
  }
  // One row per run: the newest unread ask carries the line; opening acks them all.
  const steerByRun = new Map<string, SteerRequestLite[]>();
  for (const r of inputs.steerRequests ?? []) {
    if (!liveRuns.has(r.runId)) continue;
    steerByRun.set(r.runId, [...(steerByRun.get(r.runId) ?? []), r]);
  }
  for (const [runId, asks] of steerByRun) {
    const v = liveRuns.get(runId)!;
    const newest = asks.reduce((a, b) => (b.ts > a.ts ? b : a));
    const oldest = asks.reduce((a, b) => (b.ts < a.ts ? b : a));
    rows.push({
      key: `steer:${runId}`,
      kind: 'steer-request',
      severity: SEVERITY['steer-request'],
      stakes: asks.length + repoStake(v),
      subject: jobTitle(v.session),
      subjectFull: jobTitleFull(v.session),
      text: `Agent asks for direction — ${clipLine(newest.message)}`,
      tone: 'gate',
      at: oldest.ts,
      subjectPath: runOpenPath(runId),
      action: { kind: 'open', path: runOpenPath(runId), label: 'Steer ›', ack: asks.map((a) => a.id) },
    });
  }

  // ── Pending proposals — each its own row, grouped by the queue when alike ────
  for (const p of inputs.proposals ?? []) {
    if (p.state !== 'pending') continue;
    const kind = proposalKind(p);
    const body = kind === 'memory' || kind === 'knowledge' ? memoryPayload(p).content : kind === 'policy' ? policyPayload(p).rule : null;
    // DC-S6 (B12): a decision's review proposal is the SAME object the chat's Remember chip answers —
    // the row says it is the operator's rule, in their words; answering either resolves both. Only
    // when the ledger holds that decision: the payload alone proves nothing (a forged one shows as
    // an ordinary policy proposal).
    const decisionId = decisionIdOf(p);
    const view = kind === 'policy' && captureClass(p) === 'decision' && decisionId !== null ? inputs.decisions?.[decisionId] : undefined;
    const decision = view !== undefined && view.origin.actor.kind === 'human' && view.proposal_id === p.id ? view : null;
    const statement = decision !== null ? statementOf(decision) : null;
    rows.push({
      key: `proposal:${p.id}`,
      kind: 'proposal',
      severity: SEVERITY.proposal,
      stakes: 1,
      groupKey: 'proposal',
      proposal: { id: p.id, consequence: proposalConsequence(p), captured: captureClass(p) !== null },
      subject: statement !== null ? clipLine(statement, 80) : body !== null && body !== '' ? clipLine(body, 80) : p.id,
      // The consequence of accepting comes first (Wave B, idea 4).
      text: decision !== null ? decisionRowText(statement, decision.edits?.steering_type ?? decision.derived.steering_type) : proposalConsequenceLine(p),
      tone: 'gate',
      at: typeof p.created_at === 'number' ? p.created_at * 1000 : null,
      instance: `proposal:${p.id}`,
      // A memory proposal is reviewed on the Memory page, a data shape in Understand's Knowledge view, a rule on Steer's Proposals view.
      subjectPath: reviewPathOf(kind),
      action: { kind: 'open', path: reviewPathOf(kind), label: 'Review ›' },
    });
  }

  return rankNeeds(rows, now);
}

/**
 * The calm line — rendered ONLY when {@link needsYouRows} returned zero rows
 * (the structural guard: same fold, one branch). The count is live.
 */
export function calmCopy(runs: SessionView[]): string {
  // The Running now card's own rule (statusWord), not runStats: runStats counts a chat waiting
  // for its next message, and a paused run, as live, which read "5 runs working" beside
  // "Running now 0 · nothing executing" on the same Desk.
  const { working, chatsOpen } = deskLiveCounts(runs);
  const chats = chatsOpen > 0 ? `${plural(chatsOpen, 'chat')} open` : '';
  if (working > 0) return `Nothing needs you — ${plural(working, 'run')} working${chats === '' ? '' : `, ${chats}`}.`;
  return chats === ''
    ? 'Nothing needs you — nothing running right now.'
    : `Nothing needs you — nothing running right now; ${chats}.`;
}

/** True when the portfolio has never seen work — the fresh-install welcome
 *  (verbs + Ask prominent, no fabricated zeros anywhere). */
export function isFreshInstall(projects: number, runs: SessionView[], repos: readonly RepoEntry[]): boolean {
  return projects === 0 && runs.length === 0 && repos.length === 0;
}

/**
 * The queue's NEWEST failed run — the failed-run row of {@link needsYouRows}
 * with the newest clock (the ranking itself puts the longest-waiting first),
 * mapped back to its SessionView. THE derivation the Ask quick-prompt seeds from (E1: the
 * campaign caught the chip seeding a 17-day-old failure): the home queue's own
 * ordering — durable failure tail, else attach clock — with its window and its
 * repo-onboard suppression included, never a second recency derivation.
 */
export function newestFailedRun(
  rows: readonly NeedRow[],
  runs: readonly SessionView[],
): SessionView | undefined {
  // The ranking puts the LONGEST-waiting failure first; the newest is the max clock
  // (a clockless row only when no failure carries one — absence stays last).
  let row: NeedRow | undefined;
  for (const r of rows) {
    if (r.kind !== 'failed-run') continue;
    if (row === undefined || (r.at !== null && (row.at === null || r.at > row.at))) row = r;
  }
  if (row === undefined) return undefined;
  return runs.find((v) => FAILED_KEY(v.session.id) === row.key);
}

/** The queue's oldest waiting clock — the KPI tile's context line. */
export function oldestNeedAt(rows: readonly NeedRow[], now: number = Date.now()): number | null {
  let oldest: number | null = null;
  for (const r of rows) {
    // A broken clock is not the oldest wait (idea 14): only plausible clocks count.
    const at = plausibleClock(r.at, now);
    if (at !== null && (oldest === null || at < oldest)) oldest = at;
  }
  return oldest;
}

/** Re-exported so the component and tests share the outcome partition. */
export { outcomeOf };

/** Where a pending proposal of this kind is reviewed. */
function reviewPathOf(kind: ReturnType<typeof proposalKind>): string {
  return kind === 'memory' ? memoryPath('proposals') : kind === 'knowledge' ? KNOWLEDGE_VIEW_PATH : steerProposalsPath();
}
