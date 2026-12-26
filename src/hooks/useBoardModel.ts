import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { listDocs, type DocSummary } from '../api/interactive.js';
import type { Project, RepoEntry, SessionView } from '../api/types.js';
import {
  bandFor,
  compareScored,
  isStalled,
  topSignal,
  type Band,
  type Signal,
} from '../board/boardAttention.js';
import { sessionProjectId } from './ambientProject.js';
import { sharedChangeOf } from '../api/shared-wire.js';
import { useConnectionStore } from '../store/connection.js';
import { askDocs, useDocsCache } from '../store/docsCache.js';
import { inBatches } from '../api/sharedRead.js';
import { askProjects, readProjects, showProjects } from '../store/projects.js';
import { useSharedRefresh } from './useSharedRefresh.js';
import { useActivityClocks } from '../store/activityClocks.js';
import { useFailureClocks } from '../store/failureClocks.js';
import { useGateStore, type OpenGate } from '../store/gates.js';
import { useMembershipStore } from '../store/membership.js';
import { activityEvidence, stalledRuns } from '../board/stalls.js';
import { lastActivityAt, lastLoggedActivity } from '../board/silentStep.js';
import { HOME_FRESH_MS, useNeedsSources } from '../store/needsSources.js';
import { useRuntimeStore } from '../store/runtime.js';

/**
 * The orchestrator board's data model (DES-MERGE-001 §1.4; sort + bands per
 * DES-UXFIX-001 §2.1.3–§2.1.4, slice 1).
 *
 * The REST half: `GET /projects`, `GET /runs` (owned by `useRuns`, passed in),
 * each project's members, and the interactive `listDocs` for projects bound to an
 * interactive root. The LIVE half is not here and must not move here — narration
 * and doc status come from the shared runtime store, which the cards subscribe to
 * directly (§3.5: one socket, one store, no polling).
 *
 * Runs are placed on projects by the DTO's own `project_id` (CREW-UX-2,
 * api-types 0.8.0: the daemon echoes the membership record at DTO assembly —
 * DES-UX-001 §2.3 rule 3, "one truth, one source"). Against a pre-0.8.0 daemon
 * the field is ABSENT and the client-side MEMBERSHIP join (`crew.run` /
 * `crew.chat` refs) stands as the fallback. The members wire is still read
 * either way — it is the only source of the repo binding and the `attached_at`
 * clocks — and is re-read when a run the board cannot place shows up in the
 * run list (slice 6): a run launched by another client must land on its
 * project's card without a reload. A run CARRYING `project_id` never needs
 * that placement re-read: the daemon already answered.
 *
 * Ordering is by DECAYED attention score (`boardAttention.ts`), not by a fixed
 * bucket — the F3 fix: a failure from last week no longer outranks a run that is
 * executing now. `deriveAttention`'s bucket survives as a LABELLING concern (the
 * status dot, `data-attention`); it is no longer the sort key.
 */

/** Attention buckets — §1.4's vocabulary, kept for the card's dot + label (D8). */
export type Attention = 'gate' | 'failing' | 'stalled' | 'running' | 'drafts' | 'quiet';

/** Statuses that mean the run is moving under its own power. */
const ACTIVE: ReadonlySet<string> = new Set(['planning', 'distributing', 'executing']);

/** Membership kinds that make a run/thread a member of a project. */
const RUN_KINDS: ReadonlySet<string> = new Set(['crew.run', 'crew.chat']);

/** How often decayed scores are re-read (D7). Coarse on purpose: slow enough that
 *  the board never reorders under a cursor, fast enough that a demotion point is
 *  honoured without waiting for unrelated data to arrive. */
const TICK_MS = 60_000;

/** At most this many `runEvents` backfills per board load (D3 step 2 / R2). */
const MAX_BACKFILL = 12;

export interface BoardProject {
  project: Project;
  /** Display name of the bound repo (`crew.repo` member), or `null` when unbound. */
  repo: string | null;
  /** How many `crew.repo` members the project holds (lane B: the /projects
   *  card's repo count) — off the SAME members read, zero new requests.
   *  Optional so hand-built fixtures predating it stay valid; absent = 0. */
  repoCount?: number;
  /** Every attached repository's display name. */
  repoNames?: string[];
  runs: SessionView[];
  docs: DocSummary[];
  /**
   * When each member run ENTERED this project (`attached_at` off the members
   * wire, run id → epoch ms) — the one honest per-run clock this surface can
   * reach, since `AgentSession` carries no timestamps. Slice E's charts bucket
   * on it (run outcome windows, the 7-day quiet-row sparklines), exactly as the
   * slice-D project dashboard already does.
   */
  attachedAt: Record<string, number>;
  attention: Attention;
  /** Decayed attention (§2.1.3): the max over the project's signals at the last tick. */
  score: number;
  band: Band;
  /** The signal that set the score — `null` when the project has none at all. */
  signal: Signal | null;
}

/**
 * The nullable per-project setting that maps a project onto a wicked-interactive
 * root (§7.1). It rides `Project`'s forward-additive index signature, so it is read
 * defensively: no root, no `listDocs` call, and a card with no doc tiles.
 */
export function interactiveRootOf(p: Project): string | null {
  const v = p.interactiveRoot ?? p.interactive_root;
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}

/** §1.4's bucket, demoted from sort key to label (D8): what the dot means. */
export function deriveAttention(runs: SessionView[], docs: DocSummary[]): Attention {
  if (runs.some((v) => v.session.status === 'awaiting_human')) return 'gate';
  if (runs.some((v) => v.session.status === 'failed')) return 'failing';
  if (runs.some((v) => ACTIVE.has(v.session.status))) return 'running';
  if (docs.length > 0) return 'drafts';
  return 'quiet';
}

/**
 * The D3 source ladder: each signal is stamped with the most honest clock the
 * client can already reach, degrading source by source down to the project's
 * own `updated_at`. `AgentSession` carries no timestamps, so the ladder is the
 * whole reason the decay arithmetic has something true to decay FROM.
 *
 *   gate    → the gate store's `receivedAt` (server ISO on reconcile, arrival live)
 *   failing → the run's durable-log tail `ts` (backfilled once per run id, capped)
 *   running → the newest structured frame the runtime store has logged for the run,
 *             else the FRESHER of the run's membership `attached_at` and the
 *             project clock (the C6 fix: a fresh page load has no frames yet;
 *             either clock alone can read hours stale while the run executes
 *             NOW — the C6 posture was a 15h-stale project clock, while the
 *             standing W2 corpus has the attach clock as the stale one — so a
 *             frameless live run is ordered by the freshest evidence held, and
 *             the BAND never hangs off this clock at all), or a
 *             relayed interactive `status.posted` (a document being edited NOW
 *             is live work — it is what puts the doc-activity line on an ACTIVE
 *             card now that a quiet card renders no activity at all, slice 2)
 *   drafts  → the newest doc's `updated_at`
 *   any     → `project.updated_at`
 *
 * Note (C6): the running clock no longer decides whether a live project leaves
 * the working band — `bandFor` reads the DTO statuses directly — it only orders
 * and labels. A decayed clock can demote a card WITHIN a band, never to QUIET.
 */
function signalsOf(
  project: Project,
  runs: SessionView[],
  docs: DocSummary[],
  gates: Record<string, OpenGate>,
  logTail: (runId: string) => number | undefined,
  failedAt: Record<string, number>,
  activityAt: number | undefined,
  attachedAt: Record<string, number>,
  evidenceAt: (runId: string) => number | undefined,
  now: number,
): Signal[] {
  const fallback = project.updated_at;
  const signals: Signal[] = [];
  if (activityAt !== undefined) signals.push({ kind: 'running', at: activityAt });
  for (const v of runs) {
    const id = v.session.id;
    const status = v.session.status;
    if (status === 'awaiting_human') {
      signals.push({ kind: 'gate', at: gates[id]?.receivedAt ?? fallback, runId: id });
    } else if (status === 'failed') {
      signals.push({ kind: 'failing', at: failedAt[id] ?? fallback, runId: id });
    } else if (ACTIVE.has(status)) {
      // Wave 1 round 2: a live run silent past the stall threshold is an exception,
      // judged ONLY on activity evidence (a frame or its durable tail) — never on the
      // attach/project clocks, which go stale while a run works (C6).
      const evidence = evidenceAt(id);
      if (isStalled(evidence, now)) signals.push({ kind: 'stalled', at: evidence!, runId: id });
      else signals.push({ kind: 'running', at: logTail(id) ?? Math.max(attachedAt[id] ?? 0, fallback), runId: id });
    }
  }
  if (docs.length > 0) {
    const newest = docs.reduce((acc, d) => {
      const t = d.updated_at === null ? NaN : Date.parse(d.updated_at);
      return Number.isNaN(t) ? acc : Math.max(acc, t);
    }, -Infinity);
    signals.push({ kind: 'drafts', at: Number.isFinite(newest) ? newest : fallback });
  }
  return signals;
}

/** Everything about a project that the run list itself cannot answer. */
interface Bindings {
  runIds: ReadonlySet<string>;
  repo: string | null;
  /** Count of `crew.repo` members — the /projects card's repo count. */
  repoCount: number;
  repoNames: string[];
  docs: DocSummary[];
  /** Run id → `attached_at` (epoch ms) off the same members read. */
  attachedAt: Record<string, number>;
}

const EMPTY: Bindings = { runIds: new Set(), repo: null, repoCount: 0, repoNames: [], docs: [], attachedAt: {} };

/**
 * DTO-truth placement (DES-UX-001 §2.3 rule 3): the run's own `project_id`
 * claim wins wherever the daemon echoes one; the client-side membership join
 * answers only for pre-0.8.0 daemons whose DTOs never carry the field.
 */
function belongsTo(v: SessionView, projectId: string, joined: ReadonlySet<string>): boolean {
  const claimed = sessionProjectId(v.session);
  return claimed !== undefined ? claimed === projectId : joined.has(v.session.id);
}

/**
 * Mirror the run→project join into the shared membership store (DES-FEEDBACK-003
 * §5.4): the runs bottom panel shows each sheet row's project name but may fire
 * zero requests (§5.1), so the board model — the ONE reader of the members wire —
 * publishes the join it already fetched. Same pattern as the `useProjectsStore`
 * mirror above: a store write of already-fetched data, never a new request.
 */
function mirrorMembership(projects: Project[], bindings: Record<string, Bindings>): void {
  const map: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const clocks: Record<string, number> = {};
  for (const p of projects) {
    const b = bindings[p.id];
    if (b === undefined) continue;
    for (const id of b.runIds) { map[id] = p.name; ids[id] = p.id; }
    Object.assign(clocks, b.attachedAt);
  }
  const store = useMembershipStore.getState();
  store.setProjectNames(map);
  // Slice L (DES-FEEDBACK-002 §8.2): the id join rides the same read — the
  // desktop notification's click target resolves from it, zero new requests.
  store.setProjectIds(ids);
  // The attach clocks ride the same mirror (slice O): the Make dashboard's
  // tiles bucket on them with zero requests of their own (§4.2.1).
  store.setAttachedAt(clocks);
}

/** `held`: what is known already. Its documents are kept as they are (a membership change never asks a bridge), and its
 *  members stay when the read fails: a failed read is not an empty project. */
type MembersRead = { bindings: Bindings; /** The members could not be read: these are the last ones known (none, the first time). */ failed: boolean };
async function loadBindings(p: Project, repoNames: Map<string, string>, held?: Bindings): Promise<MembersRead> {
  const [members, docs] = await Promise.all([
    api.listProjectMembers(p.id).then((r) => r.members, (): null => null),
    // No interactive root ⇒ no bridge to ask. A project WITH one whose bridge cannot be
    // started (§7.12) simply shows no tiles rather than failing the whole board.
    // A landed doc list is DEPOSITED into the session cache (slice O §4.2.2):
    // the Make dashboard lists what the session has loaded, never refetching.
    held !== undefined ? Promise.resolve(held.docs) : interactiveRootOf(p)
      ? ((asked) => listDocs(p.id)
          .then((d) => { useDocsCache.getState().deposit(p.id, d, asked); return d; }))(askDocs())
          .catch((): DocSummary[] => [])
      : Promise.resolve([]),
  ]);
  if (members === null) return { bindings: { ...(held ?? EMPTY), docs }, failed: true };
  const repoMembers = members.filter((m) => m.member_kind === 'crew.repo');
  const repoRef = repoMembers[0]?.member_ref ?? null;
  const runMembers = members.filter((m) => RUN_KINDS.has(m.member_kind));
  const attachedAt: Record<string, number> = {};
  for (const m of runMembers) attachedAt[m.member_ref] = m.attached_at;
  return { failed: false, bindings: {
    runIds: new Set(runMembers.map((m) => m.member_ref)),
    repo: repoRef === null ? null : repoNames.get(repoRef) ?? repoRef,
    repoCount: repoMembers.length,
    repoNames: repoMembers.map((m) => repoNames.get(m.member_ref) ?? m.member_ref),
    docs,
    attachedAt,
  } };
}

/** At most this many projects' members are asked for at once. */
export const MEMBER_READS = 4;

/** The members of `projects`, a few at a time, and which of them could not be read. */
async function readBindings(projects: readonly Project[], repoNames: Map<string, string>, held: Readonly<Record<string, Bindings>>): Promise<{ next: Record<string, Bindings>; failed: Set<string> }> {
  const got = await inBatches(projects, MEMBER_READS, async (p) => [p.id, await loadBindings(p, repoNames, held[p.id])] as const);
  return { next: Object.fromEntries(got.map(([id, r]) => [id, r.bindings])), failed: new Set(got.filter(([, r]) => r.failed).map(([id]) => id)) };
}

export interface BoardModel {
  /** Score-ordered board cards. */
  items: BoardProject[];
  /** Runs no non-default project claims — the "Not in a project" shelf (D4). */
  unfiled: SessionView[];
  /**
   * Backfilled durable-log tail per FAILED run id (D3 step 2) — the one honest
   * failure clock. Exposed so the landing's activity river (DES-FEEDBACK-003
   * §7.3) can place its ✗ marks on the clock this hook already fetched.
   */
  failedAt: Record<string, number>;
  /**
   * Live runs gone silent past the stall threshold (run id → the last activity
   * evidence) — wave 1 round 2. The needs-you queue reads it; the band verdict
   * already folds the same evidence (`bandFor`).
   */
  stalledAt: Record<string, number>;
  /**
   * The repo register the board already fetched for its name join (zero new
   * requests) — exposed for the home command center's needs-you fold (graph
   * states) and essence strip (DES-HOME-COMMAND-CENTER §3/§5).
   */
  repos: RepoEntry[];
  loading: boolean;
  error: string | null;
  /** Projects whose members could not be read just now (what is shown of them is the last answer). */
  stale: ReadonlySet<string>;
}

export function useBoardModel(runs: SessionView[]): BoardModel {
  const [projects, setProjects] = useState<Project[]>([]);
  const [repoList, setRepoList] = useState<RepoEntry[]>([]);
  const [bindings, setBindings] = useState<Record<string, Bindings>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The decay clock (D7): scores are recomputed on this coarse tick. */
  const [now, setNow] = useState(() => Date.now());
  /** Backfilled durable-log tail per FAILED run id — the one age the client
   *  cannot otherwise know, and the one F3 is about (D3 step 2). Held in the
   *  app-wide mirror store (the membership idiom): this hook is the only
   *  WRITER; the Ask dock's needs-you fold reads the same clocks (E1). */
  const failedAt = useFailureClocks((s) => s.failedAtByRun);
  const lastEventAt = useActivityClocks((s) => s.lastEventAtByRun);
  const gates = useGateStore((s) => s.gates);
  // Relayed doc statuses (slice 6) — REACTIVE, unlike `logs`: a `status.posted`
  // is rare (one per doc edit, not one per streamed frame) and it must be able
  // to promote its project into NEEDS YOU without waiting for the next tick.
  const docActivity = useRuntimeStore((s) => s.docActivity);
  /** Projects whose members could not be read: the last ones known are shown, and only these are asked for again. */
  const [stale, setStale] = useState<ReadonlySet<string>>(new Set());
  const reposDue = useRef(false);
  const againRef = useRef<() => void>(() => undefined);
  const repoNames = useRef<Map<string, string>>(new Map());
  /** Run ids the board has already tried to place — one re-read per run, ever. */
  const placed = useRef<Set<string>>(new Set());
  /** Run ids whose event tail has been asked for — once per run id, ever (R2). */
  const backfilled = useRef<Set<string>>(new Set());
  /** Active run ids whose durable tail has been asked for — once per run id, ever. */
  const activityBackfilled = useRef<Set<string>>(new Set());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  // Three readers write this board (the first load, a teammate's change, a run it cannot place). They finish in any
  // order, so each takes its place BEFORE it asks, and an answer is shown only over older ones: the project list as a
  // whole, and the members project by project.
  const order = useRef({ turn: 0, projects: 0, members: new Map<string, number>() });
  const latest = useRef<{ projects: Project[]; bindings: Record<string, Bindings>; stale: Set<string> }>({ projects: [], bindings: {}, stale: new Set() });
  const showList = (asked: number, storeAsked: number, active: Project[]): void => {
    if (asked < order.current.projects) return;
    order.current.projects = asked;
    latest.current.projects = active;
    setProjects(active);
    // Mirror into the shared projects store (a store WRITE of already-fetched data, no extra request) so the command
    // palette's corpus (DES-FEEDBACK-002 §1.4 — "already loaded by the board/shell") is true on the board too.
    showProjects(storeAsked, () => active);
    setError(null);
    setLoading(false);
  };
  /** Shows what was read of the members, and answers which projects still need asking. */
  const showMembers = (asked: number, got: { next: Record<string, Bindings>; failed: ReadonlySet<string> }): boolean => {
    const { projects: listed, bindings: have, stale: was } = latest.current;
    const next = { ...have };
    const stillStale = new Set(was);
    for (const [id, read] of Object.entries(got.next)) {
      if (asked < (order.current.members.get(id) ?? 0)) continue;
      // A failed read holds what was known when it began: it says so, and never replaces what is known now.
      if (got.failed.has(id)) { next[id] ??= read; stillStale.add(id); continue; }
      order.current.members.set(id, asked);
      next[id] = read;
      stillStale.delete(id);
    }
    const ids = new Set(listed.map((p) => p.id));
    const shown = Object.fromEntries(Object.entries(next).filter(([id]) => ids.has(id)));
    const stale = new Set([...stillStale].filter((id) => ids.has(id)));
    latest.current = { projects: listed, bindings: shown, stale };
    setBindings(shown);
    setStale(stale);
    mirrorMembership(listed, shown);
    return stale.size === 0;
  };
  const ask = (): number => (order.current.turn += 1);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const asked = ask();
      const storeAsked = askProjects();
      let active: Project[];
      try {
        // The repo register rides the app-level needs source: the shell's board model and
        // Home's share ONE read (it is also the queue's repo-graph input).
        const [{ projects: all }, repos] = await Promise.all([
          readProjects(),
          useNeedsSources.getState().loadRepos(HOME_FRESH_MS).catch((): RepoEntry[] => []),
        ]);
        // The synthesized "Unfiled" bucket is NOT a project and never renders as a
        // card (F5, D4) — the same exclusion `useLegacyRedirect` applies, for the
        // same reason: a hit there means *no project*. Its runs surface through
        // `unfiled` below, as the last, collapsed shelf.
        active = all.filter((p) => p.status === 'active' && p.id !== 'default');
        if (cancelled) return;
        if (asked >= order.current.projects) {
          repoNames.current = new Map(repos.map((r) => [r.id, r.name]));
          setRepoList(repos);
        }
      } catch (e) {
        // A newer read already answered: this failure is old news.
        if (!cancelled && asked >= order.current.projects) {
          setError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        }
        return;
      }
      // Cards render as soon as the projects are known; tiles and chips fill in behind
      // them, so a slow bridge never holds the whole board on a spinner (§3.3).
      showList(asked, storeAsked, active);
      const membersAsked = ask();
      const got = await readBindings(active, repoNames.current, {});
      if (!cancelled && !showMembers(membersAsked, got)) againRef.current();
    })();
    return () => { cancelled = true; };
  }, []);

  // A teammate created, renamed or archived a project, or filed something in one: the project list, and the members of
  // the projects named (all of them only after a reconnect, when the frames were missed).
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const named = useRef<Set<string>>(new Set());
  const readEpoch = useRef(useConnectionStore.getState().epoch);
  const refreshing = useSharedRefresh((e) => {
    const f = sharedChangeOf(e);
    if (f === null || (f.kind !== 'project' && f.kind !== 'member')) return false;
    if (f.project_id !== undefined) named.current.add(f.project_id);
    if (f.member?.kind === 'crew.repo') reposDue.current = true;
    return true;
  }, async () => {
    const { epoch } = useConnectionStore.getState();
    const all = epoch !== readEpoch.current;
    const ids = named.current;
    named.current = new Set();
    const asked = ask();
    const storeAsked = askProjects();
    let read: Project[];
    try { ({ projects: read } = await readProjects()); } catch {
      // What is on screen stays; the projects named are asked for again with the retry or the next change.
      for (const id of ids) named.current.add(id);
      return false;
    }
    if (all || reposDue.current) { reposDue.current = false; await useNeedsSources.getState().refresh('repos'); }
    const repos = useNeedsSources.getState().repos ?? [];
    repoNames.current = new Map(repos.map((r) => [r.id, r.name]));
    const active = read.filter((p) => p.status === 'active' && p.id !== 'default');
    if (!mounted.current) return undefined;
    setRepoList(repos);
    showList(asked, storeAsked, active);
    const have = latest.current.bindings;
    const due = active.filter((p) => all || ids.has(p.id) || have[p.id] === undefined || latest.current.stale.has(p.id));
    const membersAsked = ask();
    const got = await readBindings(due, repoNames.current, have);
    if (!mounted.current) return undefined;
    readEpoch.current = epoch;
    return showMembers(membersAsked, got) ? undefined : false;
  }, { retry: true });
  againRef.current = refreshing.reread;

  // A run the board cannot place yet (launched from a quick action, or by another
  // client) means the membership snapshot is stale — re-read it. Guarded per run id,
  // so the unfiled runs that legitimately belong to no project cost exactly one pass
  // each rather than one per `GET /runs` reconcile. A run whose DTO CARRIES
  // `project_id` (string OR null — CREW-UX-2) is never "unplaced": the daemon
  // already answered, so it costs zero membership fetches (§2.5's request-tap AC).
  useEffect(() => {
    // Nothing is "unplaced" until the first membership read has landed — without this
    // the initial run list would fan out a second, identical read behind the first.
    if (projects.length === 0 || Object.keys(bindings).length === 0) return;
    const known = new Set(Object.values(bindings).flatMap((b) => [...b.runIds]));
    const unplaced = runs.filter((v) =>
      sessionProjectId(v.session) === undefined
      && !known.has(v.session.id) && !placed.current.has(v.session.id));
    if (unplaced.length === 0) return;
    for (const v of unplaced) placed.current.add(v.session.id);
    // Not cancelled by the next change of the board (this run would then never be placed): the order above decides.
    void (async () => {
      const membersAsked = ask();
      const got = await readBindings(projects, repoNames.current, latest.current.bindings);
      if (mounted.current && !showMembers(membersAsked, got)) againRef.current();
    })();
  }, [runs, projects, bindings]);

  // D3 step 2: a FAILED run's age lives only in its durable event log, so it is
  // fetched — after first paint, once per run id ever, capped per board load, and
  // failure-tolerant (a failed fetch is a miss, never an error: the fallback clock
  // stands). Without this, a recently-touched project with a week-old failure
  // would read as fresh (R3).
  useEffect(() => {
    if (loading) return;
    for (const v of runs) {
      if (v.session.status !== 'failed' || backfilled.current.has(v.session.id)) continue;
      // Another instance's backfill already mirrored this clock — no re-fetch.
      if (failedAt[v.session.id] !== undefined) continue;
      if (backfilled.current.size >= MAX_BACKFILL) break;
      const id = v.session.id;
      backfilled.current.add(id);
      void api.getRunEvents(id)
        .then(({ events }) => {
          const ts = events[events.length - 1]?.ts;
          if (typeof ts === 'number') {
            // The mirror write (store, not local state): merge-only, so parallel
            // board-model instances never erase each other's clocks.
            useFailureClocks.getState().merge({ [id]: ts });
          }
        })
        .catch(() => { /* no durable log — the fallback clock stands */ });
    }
  }, [runs, loading, failedAt]);

  // Wave 1 round 2: an ACTIVE run's last durable event is the silence evidence when no
  // frame has streamed this session — same budget and tolerance as the failure tails.
  useEffect(() => {
    if (loading) return;
    for (const v of runs) {
      const id = v.session.id;
      if (!ACTIVE.has(v.session.status) || activityBackfilled.current.has(id)) continue;
      if (lastEventAt[id] !== undefined) continue;
      if (activityBackfilled.current.size >= MAX_BACKFILL) break;
      activityBackfilled.current.add(id);
      // Deferred into the promise so a synchronous throw (a daemon client without the
      // route, a partial test mock) is a miss like any other, never a render error.
      void Promise.resolve()
        .then(() => api.getRunEvents(id))
        .then(({ events }) => {
          // The newest frame that did something: a quiet seat's persisted heartbeats are not activity (studio#1368). A
          // trail of heartbeats only dates the silence from its first frame.
          const ts = lastActivityAt(events) ?? events[0]?.ts;
          if (typeof ts === 'number') useActivityClocks.getState().merge({ [id]: ts });
        })
        .catch(() => { /* no durable log — no evidence, no stall claim */ });
    }
  }, [runs, loading, lastEventAt]);

  /** The freshest activity evidence for a run: a streamed frame or its durable tail. */
  const evidenceAt = useMemo(() => activityEvidence(lastEventAt), [lastEventAt]);

  const items = useMemo(
    () => {
      // Live-frame clocks are read NON-reactively: the tick and every run/binding/
      // gate change already recompute this memo, and subscribing to `logs` would
      // re-render the whole board once per streamed frame.
      const logs = useRuntimeStore.getState().logs;
      // The daemon's own stall talk is not activity (studio#1368).
      const logTail = (id: string): number | undefined => lastLoggedActivity(logs[id]);
      return projects
        .map((project): BoardProject => {
          const b = bindings[project.id] ?? EMPTY;
          const mine = runs.filter((v) => belongsTo(v, project.id, b.runIds));
          const signals = signalsOf(
            project, mine, b.docs, gates, logTail, failedAt,
            docActivity[project.id]?.at, b.attachedAt, evidenceAt, now,
          );
          const { score, signal } = topSignal(signals, now);
          // C6: the band verdict reads the run DTO statuses the board ALREADY
          // holds — a project with any non-terminal run is never QUIET, no
          // matter how stale the clocks are. Decay orders; status bands.
          const hasActiveRun = mine.some((v) => ACTIVE.has(v.session.status));
          return {
            project, repo: b.repo, repoCount: b.repoCount, repoNames: b.repoNames, runs: mine, docs: b.docs, attachedAt: b.attachedAt,
            attention: deriveAttention(mine, b.docs),
            score, band: bandFor(signals, hasActiveRun, now), signal,
          };
        })
        .sort((a, b) =>
          compareScored(
            { score: a.score, at: a.signal?.at ?? a.project.updated_at, name: a.project.name },
            { score: b.score, at: b.signal?.at ?? b.project.updated_at, name: b.project.name },
          ),
        );
    },
    [projects, bindings, runs, gates, docActivity, failedAt, evidenceAt, now],
  );

  const stalledAt = useMemo(() => stalledRuns(runs, evidenceAt, now), [runs, evidenceAt, now]);

  // The unfiled set (F5, re-pointed by DES-UX-001 §2.3 rule 3): a run whose DTO
  // carries `project_id: null` is what the DAEMON considers unfiled — daemon
  // truth needs no hold-back. Only the pre-0.8.0 fallback (field absent, the
  // client-side join) stays held back until the first membership read lands —
  // before that, EVERY such run would look unfiled and the shelf would flash
  // into existence on each load.
  const unfiled = useMemo(() => {
    const joinReady = !loading && !(projects.length > 0 && Object.keys(bindings).length === 0);
    const known = new Set(Object.values(bindings).flatMap((b) => [...b.runIds]));
    return runs.filter((v) => {
      const claimed = sessionProjectId(v.session);
      if (claimed !== undefined) return claimed === null;
      return joinReady && !known.has(v.session.id);
    });
  }, [runs, projects, bindings, loading]);

  return { items, unfiled, failedAt, stalledAt, repos: repoList, loading, error, stale };
}
