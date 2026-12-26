import { create } from 'zustand';
import { ApiError, apiWire } from '../api/errors.js';
import { listDocs, listDocsIndex, type DocSummary } from '../api/interactive.js';
import type { InteractiveDocsIndexRow } from '../api/wave6-wire.js';

/**
 * The session doc-list cache (DES-FEEDBACK-003 §4.2.2, slice O; amended for F-A45-008 and the
 * independent review of #263, F-1/F-2).
 *
 * Documents and demos live behind each project's bridge (`GET
 * /projects/:id/interactive/api/docs`). On the daemon that GET resolves a root for the project —
 * MATERIALIZING a partition dir when it has none — and then reuse-or-STARTS a `wicked-interactive`
 * bridge for it (`npx --yes wicked-interactive serve`, a ~60 s cold start). A cross-project census
 * is therefore an N-bridge-spawn fan-out and stays BANNED as a mount cost: NOTHING in this module
 * fans out on its own. Whatever some surface has already loaded this session (the board model's
 * root-guarded reads, project dashboards, Document/Video mode visits) deposits here, and `/vibe`,
 * `/demo` and the Home door read the deposits with zero requests of their own.
 *
 * Two ways the census grows beyond "opened this session", both honest about their cost:
 *  - `loadIndex` — the daemon-wide listing `GET /interactive/docs` (api-types 0.36.0, the wave-6
 *    crew PR): served from the state-home doc LEDGERS, it never resolves a root and never spawns a
 *    bridge — ONE cheap request, presence-checked (a pre-0.36 daemon answers the unknown-route 404
 *    and the census stays "opened projects"). `census` reads `daemon` once it landed.
 *  - `loadAll` — the explicit `[load for all projects]` GESTURE (§4.2.2): one GET per given
 *    project, SEQUENTIAL (one bridge cold-starts at a time, never N in parallel), the project being
 *    asked named in `fanoutProgress`, cancellable between projects (`cancelFanout`). A project whose
 *    bridge cannot answer (503 `bridge_unavailable`, a cold bridge, no interactive root) is recorded
 *    in `unavailable` with the daemon's sentence — NEVER counted as "no documents" (F-2) — and stays
 *    askable.
 */

/** How the corpus was assembled: `opened` = deposits only; `daemon` = the cheap daemon-wide index
 *  landed; `fanout` = the explicit per-project gesture ran (to the end, or until cancelled). */
export type DocsCensus = 'opened' | 'daemon' | 'fanout';

interface DocsCacheStore {
  /** Project id → its last-listed docs. Unlisted project = UNKNOWN, not empty. */
  byProject: Record<string, DocSummary[]>;
  /** Project id → why its docs could not be listed (the daemon's sentence). Excluded from counts. */
  unavailable: Record<string, string>;
  census: DocsCensus;
  /** The daemon-wide index was tried this session: `present` / `absent` (pre-0.36) / `failed`. */
  index: 'untried' | 'present' | 'absent' | 'failed';
  /** The fan-out ran this session (to the end or cancelled) — the button reads "reload". */
  fanoutDone: boolean;
  /** Fan-out progress while running: projects landed / projects to ask, and the one being asked. */
  fanoutProgress: { done: number; total: number; current: string | null } | null;
  /** Deposit an already-fetched doc list (a store write, never a request). `asked`: when it was asked for
   *  ({@link askDocs}), so a slow answer never replaces a newer list or brings back a deleted document. */
  deposit: (projectId: string, docs: DocSummary[], asked?: number) => void;
  /** Drop one doc from a project's deposit after a confirmed delete (studio#119) —
   *  a store write, so every cache reader agrees with the wire without a refetch.
   *  A project with no deposit stays UNKNOWN (no empty list is invented for it). */
  remove: (projectId: string, name: string) => void;
  /** The cheap daemon-wide census (no bridge spawn), once per session; a no-op after it was tried. */
  loadIndex: () => Promise<void>;
  /** The same one read again, after a document changed or the connection came back (never a bridge spawn): how to show the
   *  answer, or `false` when it could not be read (what is held stays, as for a project crew could not read). Only the
   *  newest answer is ever shown, whichever read it came from. */
  refreshIndex: () => Promise<(() => void) | false>;
  /** The explicit fan-out gesture: one GET per given project id, SEQUENTIAL, cancellable. */
  loadAll: (projectIds: string[]) => Promise<void>;
  /** Stop a running fan-out after the project currently being asked answers. */
  cancelFanout: () => void;
}

/** One order over every read of documents (the index and each project's own list) and every delete here. */
let indexTurn = 0;
/** Take a place in that order, before asking. */
export const askDocs = (): number => (indexTurn += 1);
/** The newest index answer shown, and for each project the newest answer its list came from. */
let indexShown = 0;
const listShown = new Map<string, number>();
/** Whether an answer asked for at `asked` is the newest for this project; its place is then taken. */
function newestList(projectId: string, asked: number): boolean {
  if (asked < (listShown.get(projectId) ?? 0)) return false;
  listShown.set(projectId, asked);
  return true;
}
/** Without the documents deleted here after the answer was asked for. */
const kept = (projectId: string, docs: DocSummary[], asked: number): DocSummary[] => docs.filter((d) => (removedAt.get(docKey(projectId, d.name)) ?? 0) < asked);
/** Documents deleted here, by the read turn they were deleted at: an answer asked for before that still lists them. */
const removedAt = new Map<string, number>();
const docKey = (projectId: string, name: string): string => `${projectId}/${name}`;

/** Projects whose held list came from the index: one the index no longer names holds nothing any more. */
const fromIndex = new Set<string>();

function groupIndex(rows: readonly InteractiveDocsIndexRow[]): Record<string, DocSummary[]> {
  const grouped: Record<string, DocSummary[]> = {};
  for (const r of rows) {
    // crew#896: the index carries the style and the grounding record too (the Made chip reads it).
    (grouped[r.project_id] ??= []).push({
      name: r.name, kind: r.kind as DocSummary['kind'], head: r.head, versions: r.versions, updated_at: r.updated_at,
      ...(r.style !== undefined ? { style: r.style } : {}),
      ...(r.artifact_kind !== undefined ? { artifact_kind: r.artifact_kind } : {}),
      ...(r.grounding !== undefined ? { grounding: r.grounding } : {}),
      // studio#765 (codex r1): an index row that named no head keeps saying so (never "no version").
      ...((r as { head_unknown?: boolean }).head_unknown === true ? { head_unknown: true } : {}),
    } as DocSummary);
  }
  return grouped;
}

/** The held lists with one index answer over them: a project it lists nothing for holds nothing, unless crew could not
 *  read it or its list never came from the index (a shared root is listed under its first project only). */
function merged(held: Record<string, DocSummary[]>, read: { rows: readonly InteractiveDocsIndexRow[]; unreachable: readonly string[] }, asked: number): Record<string, DocSummary[]> {
  const grouped = groupIndex(read.rows);
  const byProject = { ...held };
  for (const pid of fromIndex) if (grouped[pid] === undefined && !read.unreachable.includes(pid) && newestList(pid, asked)) byProject[pid] = [];
  for (const [pid, docs] of Object.entries(grouped)) {
    fromIndex.add(pid);
    if (newestList(pid, asked)) byProject[pid] = kept(pid, docs, asked);
  }
  return byProject;
}

/** Cancellation flag for the one running fan-out (module state — one fan-out at a time). */
let cancelRequested = false;

export const useDocsCache = create<DocsCacheStore>((set, get) => ({
  byProject: {},
  unavailable: {},
  census: 'opened',
  index: 'untried',
  fanoutDone: false,
  fanoutProgress: null,

  deposit: (projectId, docs, asked = askDocs()) => {
    if (!newestList(projectId, asked)) return;
    set((s) => {
      const unavailable = { ...s.unavailable };
      delete unavailable[projectId];
      return { byProject: { ...s.byProject, [projectId]: kept(projectId, docs, asked) }, unavailable };
    });
  },

  remove: (projectId, name) => {
    removedAt.set(docKey(projectId, name), askDocs());
    set((s) => {
      const docs = s.byProject[projectId];
      if (docs === undefined) return s;
      return { byProject: { ...s.byProject, [projectId]: docs.filter((d) => d.name !== name) } };
    });
  },

  loadIndex: async () => {
    if (get().index !== 'untried') return;
    set({ index: 'present' }); // optimistic guard: one attempt per session
    const mine = askDocs();
    try {
      const read = await listDocsIndex();
      // A read asked for later already answered: this one is older.
      if (mine < indexShown) return;
      if (read === null) { set({ index: 'absent' }); return; }
      indexShown = mine;
      set({ byProject: merged(get().byProject, read, mine), unavailable: {}, index: 'present', census: 'daemon' });
    } catch {
      if (mine > indexShown) set({ index: 'failed' });
    }
  },

  refreshIndex: async () => {
    const mine = askDocs();
    let read: Awaited<ReturnType<typeof listDocsIndex>>;
    try { read = await listDocsIndex(); } catch { return false; }
    if (read === null) return () => { if (get().census === 'opened' && mine > indexShown) set({ index: 'absent' }); };
    const got = read;
    return () => {
      if (mine < indexShown) return;
      indexShown = mine;
      set({ byProject: merged(get().byProject, got, mine), unavailable: {}, index: 'present', census: 'daemon' });
    };
  },

  loadAll: async (projectIds) => {
    if (get().fanoutProgress !== null) return; // one fan-out at a time
    cancelRequested = false;
    set({ fanoutProgress: { done: 0, total: projectIds.length, current: projectIds[0] ?? null } });
    for (let i = 0; i < projectIds.length; i += 1) {
      const pid = projectIds[i]!;
      if (cancelRequested) break;
      set((s) => ({ fanoutProgress: s.fanoutProgress === null ? null : { ...s.fanoutProgress, current: pid } }));
      const asked = askDocs();
      try {
        const docs = await listDocs(pid);
        get().deposit(pid, docs, asked);
        set((s) => ({ fanoutProgress: s.fanoutProgress === null ? null : { ...s.fanoutProgress, done: s.fanoutProgress.done + 1 } }));
      } catch (e) {
        // F-2: a bridge that cannot answer is UNREACHABLE, not empty — recorded with the daemon's sentence.
        const why = e instanceof ApiError ? (apiWire(e) ?? e.message) : e instanceof Error ? e.message : String(e);
        set((s) => ({
          // A newer answer than this failure says the project can be read.
          unavailable: asked < (listShown.get(pid) ?? 0) ? s.unavailable : { ...s.unavailable, [pid]: why },
          fanoutProgress: s.fanoutProgress === null ? null : { ...s.fanoutProgress, done: s.fanoutProgress.done + 1 },
        }));
      }
    }
    set({ fanoutDone: true, fanoutProgress: null, census: 'fanout' });
  },

  cancelFanout: () => {
    cancelRequested = true;
  },
}));
