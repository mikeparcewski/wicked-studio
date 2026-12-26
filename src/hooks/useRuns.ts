import { rememberProposalRuns } from '../board/planRevBinding.js';
import { isAskTurnRun } from '../board/askTurn.js';
import { useAskThreadStore } from '../store/askThread.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { apiStatus } from '../api/errors.js';
import type { SessionView } from '../api/types.js';
import { useConnectionStore } from '../store/connection.js';
import { useCapabilities } from '../store/capabilities.js';
import { useGateStore } from '../store/gates.js';
import { answerShapeOf, askerOf, useElicitationStore } from '../store/elicitations.js';
import { GATE_READS_IN_FLIGHT, hydrateGate, inGateSlot, inQuestionSlot, reconcileGateRetries, rememberWorkTitles } from '../board/gateActions.js';
import { eagerRuns, noteRunsKnown, noteRunsRead, registerRunsRefresh, requestedRuns, requestRuns, scopedElicitationRuns } from '../board/hydrationScope.js';

/**
 * Owns the run list + the late-join reconcile (DES-STUDIO-001 §2.1, §3.3). A
 * WS client gets no replay, so on every (re)connect — and on every lifecycle
 * event, via `refresh()` — it re-fetches `GET /runs` (daemon-sorted actionable-
 * first) and self-heals the gate cache: prune to still-`awaiting_human`, then
 * backfill any missing prompt from the daemon cache (`GET /runs/:id/gate`). If a
 * prompt is unavailable (daemon restarted, §3.3 known limit), the retired gate card
 * still works id-only.
 *
 * `refresh()` is debounced at 400 ms so a burst of WS lifecycle events (e.g.
 * sessionStarted → unitPlanned → unitDistributed → unitExecuting) only issues
 * ONE `GET /runs` call instead of one per event. This prevents the libuv thread
 * pool from being saturated by stacked actor-bound requests, which would starve
 * concurrent read-only operations (getCoverageReport, listConformanceRules, etc.).
 */
const TERMINAL = new Set(['completed', 'cancelled', 'failed']);

/**
 * artifact-runs-fix (rig: 404 noise on `GET /runs/:id/elicitation`): a live run whose read answered "none" is not
 * read again until its status changes. A question that opens later arrives live on `/ws`; this read exists for a page
 * that loads after one opened, so every `GET /runs` refresh re-reading every parked run (13 on the rig, each a 404)
 * bought nothing. Keyed run → the status it had when it answered none.
 */
const answeredNone = new Map<string, string>();

export { GATE_READS_IN_FLIGHT, inGateSlot };

/**
 * G19 (`GET /runs` was 92% of a page's bytes, three reads of about 87 MB): the saved-jobs read below is for a page
 * whose live socket does not come. While the socket is still CONNECTING it is given this long to connect, because
 * its connect makes the full read anyway (a socket has no replay, so that read must begin after the connect), and a
 * list read begun at the same time only doubled the transfer. A socket that is DISCONNECTED reads at once as before.
 */
export const SAVED_READ_AFTER_CONNECTING_MS = 4_000;
const SAVED_READ_DELAY_MS = 850;
/** A list read still on its way after this long is taken to be hung: the next refresh gives it up and reads again. */
export const LIST_READ_STALE_MS = 30_000;

/**
 * G19 request volume: a page load reads the gate and the question only of the runs a person can see or needs for
 * correctness (`board/hydrationScope.ts`), never of every parked run in a shared daemon. A run that scrolls into a
 * list, is selected or is opened reads here, on demand. The Needs-you rows and their counts come from the `/runs`
 * list's own status, so an unread run is still listed and counted; only its prompt text waits for its read.
 */
export function hydrateRunsOnDemand(ids: readonly string[]): Promise<void> {
  const views = requestRuns(ids);
  const waiting = views.filter((v) => v.session.status === 'awaiting_human').map((v) => v.session.id);
  return Promise.all([
    hydrateElicitations(views),
    ...waiting.map((id) => inGateSlot(async () => { await hydrateGate(id); })),
  ]).then(() => undefined);
}

/** Test seam. */
export function resetElicitationProbes(): void {
  answeredNone.clear();
}

/** studio#769: read the open question of every live run the store holds none for (CAS-guarded). */
export async function hydrateElicitations(runs: readonly SessionView[], cancelled: (id: string) => boolean = () => false): Promise<void> {
  const store = useElicitationStore.getState;
  // A recorded "none" holds only while the run stays in the status it answered in (review r1: a run that leaves and
  // comes back is read again); a finished run's entry goes.
  for (const v of runs) {
    const was = answeredNone.get(v.session.id);
    if (was !== undefined && (was !== v.session.status || TERMINAL.has(v.session.status))) answeredNone.delete(v.session.id);
  }
  const connection = useConnectionStore.getState();
  const requested = requestedRuns();
  const live = runs
    .filter((v) => !TERMINAL.has(v.session.status) && store().elicitations[v.session.id] === undefined && answeredNone.get(v.session.id) !== v.session.status)
    .map(({ session }) => ({ id: session.id, status: session.status, gen: store().getRunGen(session.id) }))
    .sort((a, b) => Number(requested.has(b.id)) - Number(requested.has(a.id)));

  const probe = async ({ id, status, gen }: (typeof live)[number]): Promise<void> => {
    const stale = (): boolean => {
      const now = useConnectionStore.getState();
      return cancelled(id) || now.epoch !== connection.epoch || now.status !== connection.status
        || store().getRunGen(id) !== gen || store().elicitations[id] !== undefined || answeredNone.get(id) === status;
    };
    // Give a slow daemon one longer attempt. Release the shared slot between
    // attempts and keep the original generation throughout, even while queued.
    for (const deadline of [10_000, 30_000]) {
      let timedOut = false;
      await inQuestionSlot(async () => {
        if (stale()) return;
        const controller = new AbortController();
        const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, deadline);
        let e: Awaited<ReturnType<typeof api.getElicitation>>;
        try {
          e = await api.getElicitation(id, controller.signal);
        } catch {
          return;
        } finally {
          clearTimeout(timeout);
        }
        if (timedOut || stale()) return;
        if (e === null) { answeredNone.set(id, status); return; }
        answeredNone.delete(id);
        store().setFromGetIfUnchanged(id, gen, {
          runId: e.runId, elicitationId: e.elicitationId, message: e.message, options: e.options, receivedAt: e.receivedAt, ...askerOf(e), ...answerShapeOf(e),
        });
      });
      if (!timedOut || stale()) break;
    }
  };

  // Offer only two lookups to the shared slots at a time. A newly opened job
  // can then take the next free slot instead of queuing behind the entire list.
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < live.length) await probe(live[next++]!);
  };
  await Promise.all([worker(), worker()]);
}

export function useRuns(): { runs: SessionView[]; refresh: () => void; loaded: boolean; error: string | null } {
  const status = useConnectionStore((s) => s.status);
  const epoch = useConnectionStore((s) => s.epoch);
  const connected = status === 'connected';
  const capabilitiesReady = useCapabilities((s) => s.loaded);
  const reconcileGates = useGateStore((s) => s.reconcile);
  const reconcileElicitations = useElicitationStore((s) => s.reconcile);
  const [runs, setRuns] = useState<SessionView[]>([]);
  // Slice Z (DES-UX-001 §7.6): whether at least one GET /runs has RESOLVED —
  // lets a route naming an unlisted run distinguish "index still in flight"
  // from "the daemon does not serve this id" (the honest pending copy).
  const [loaded, setLoaded] = useState(false);
  // studio#466: the newest `GET /runs` FAILED — said in the daemon's own words. A failed read is
  // not an empty list: nothing may be derived from the runs it did not bring (above all no "N
  // repos never indexed" with a batch launch). Cleared by the next read that answers.
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(() => {
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      setTick((t) => t + 1);
    }, 400);
  }, []);

  useEffect(() => registerRunsRefresh(refresh), [refresh]);
  useEffect(() => { noteRunsRead(error !== null); return () => noteRunsRead(false); }, [error]);

  // Clear any pending debounce timeout on unmount so setTick is never called
  // on an unmounted component.
  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    };
  }, []);

  // A saved editor can't open without the initial job list. Retry one
  // interrupted GET per mount. Never replay decisions or background refreshes.
  const initialRead = useRef(true);
  const readJobs = useCallback(async (signal: AbortSignal) => {
    const start = useConnectionStore.getState();
    const stale = (): boolean => {
      const now = useConnectionStore.getState();
      return signal.aborted || start.epoch !== now.epoch || start.status !== now.status;
    };
    try {
      const snapshot = await api.listRuns(false, signal);
      if (!stale()) initialRead.current = false;
      return snapshot;
    } catch (error) {
      if (stale() || !initialRead.current) throw error;
      initialRead.current = false;
      const status = apiStatus(error);
      const interrupted = error instanceof TypeError || error instanceof SyntaxError;
      if (!interrupted && status !== 502 && status !== 503 && status !== 504) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 650));
      if (stale()) throw error;
      return api.listRuns(false, signal);
    }
  }, []);

  // A saved transcript can arrive over HTTP without a streaming connection.
  // Give the normal live read first chance, then load the missing job index
  // once. This read never applies a gate, clears a pending decision or
  // advances the live epoch. Reconnect still does the full reconciliation.
  useEffect(() => {
    if (connected || loaded || !capabilitiesReady) return;
    const request = new AbortController();
    const delay = status === 'connecting' ? SAVED_READ_AFTER_CONNECTING_MS : SAVED_READ_DELAY_MS;
    const timer = setTimeout(() => {
      void readJobs(request.signal).then(({ runs: snapshot }) => {
        if (request.signal.aborted || useConnectionStore.getState().status === 'connected') return;
        setRuns(snapshot);
        noteRunsKnown(snapshot); // lookups (Voice, a document) read this list too, not the wire again
        setLoaded(true);
        setError(null);
      }, (reason: unknown) => {
        if (!request.signal.aborted) setError(reason instanceof Error && reason.message ? reason.message : 'Could not read saved jobs.');
      });
    }, delay);
    return () => { request.abort(); clearTimeout(timer); };
  }, [connected, status, loaded, capabilitiesReady, tick, readJobs]);

  // A (re)connect may have missed a question's live frame: every live run is read again (review r1).
  useEffect(() => { if (status === 'connected') resetElicitationProbes(); }, [status, epoch]);

  // G19: a run list read is ~89 MB, so reads are never stacked or restarted: a refresh asked while one is on its way waits
  // for it and then makes ONE read of its own, begun after the request (so it never takes an older snapshot). The old
  // behaviour aborted the read on every lifecycle frame and started another: nine list reads in one 150 s voice visit.
  const inFlight = useRef<{ request: AbortController; at: number } | null>(null);
  const questionRuns = useRef<ReadonlySet<string>>(new Set());
  const again = useRef(false);
  // A refresh can join a read. Keep its cleanup for the entire connection, across ticks.
  const generation = useRef(0);
  useEffect(() => {
    if (status !== 'connected') return;
    const active = generation.current;
    return () => {
      generation.current = active + 1;
      inFlight.current?.request.abort();
      inFlight.current = null;
      again.current = false;
    };
  }, [status, epoch]);

  useEffect(() => {
    if (status !== 'connected') return;
    const owner = generation.current;
    const cur = inFlight.current;
    if (cur !== null) {
      // Wait for a read that is on its way, unless it has hung past the stale age: then it is given up and replaced.
      if (Date.now() - cur.at < LIST_READ_STALE_MS) { again.current = true; return; }
      cur.request.abort();
    }
    again.current = false;
    const queued = debounceRef.current;
    const request = new AbortController();
    inFlight.current = { request, at: Date.now() };
    // The store can advance before React runs the cleanup, even in one turn.
    const stale = (): boolean => {
      const now = useConnectionStore.getState();
      return request.signal.aborted || generation.current !== owner || now.status !== 'connected' || now.epoch !== epoch;
    };
    const finishRead = (): boolean => {
      if (inFlight.current?.request === request) inFlight.current = null;
      if (stale()) { request.abort(); return false; }
      if (again.current) { again.current = false; setTick((t) => t + 1); }
      return true;
    };

    // A live frame or a gate/question read can arrive while this list is in flight.
    // Only the entries already here are eligible for removal by this snapshot.
    const gatesAtStart = useGateStore.getState().gates;
    const questionsAtStart = useElicitationStore.getState().elicitations;
    void (async () => {
      let fetched: SessionView[];
      try {
        ({ runs: fetched } = await readJobs(request.signal));
      } catch (e: unknown) {
        if (!finishRead()) return;
        // Keep the last list; ConnectionStatus reflects a disconnect. The failure itself is kept
        // too, so a surface that has no list yet can say the read failed instead of waiting forever.
        setError(e instanceof Error && e.message !== '' ? e.message : 'the daemon did not answer');
        return;
      }
      if (!finishRead()) return;
      // Only a successful read can cover an earlier refresh. Leave newer events and failed reads alone.
      if (queued !== null && debounceRef.current === queued) {
        clearTimeout(queued);
        debounceRef.current = null;
      }
      setRuns(fetched);
      setLoaded(true);
      setError(null);
      // studio#443: the decision notices name the work, not the run id.
      rememberWorkTitles(fetched);
      // DES-CATALOG-002: which runs were launched from a chat proposal (their plan answers carry planRev on every path).
      rememberProposalRuns(fetched);
      // ASK-S1: ask paths are known before their gates reconcile, so the turn gate stays undrawn here too.
      useAskThreadStore.getState().learnRuns(fetched);
      useGateStore.getState().reclassifyAskGates();

      const awaiting = fetched
        .filter((v) => v.session.status === 'awaiting_human')
        .sort((a, b) => Number(isAskTurnRun(a.session)) - Number(isAskTurnRun(b.session)))
        .map((v) => v.session.id);
      const gates = useGateStore.getState().gates;
      const keep = awaiting.concat(Object.keys(gates).filter((id) => gates[id] !== gatesAtStart[id]));
      reconcileGates(keep);
      // studio#1197: a gate read that is being retried stops when its run no longer waits on a person.
      reconcileGateRetries(keep);
      // A recorded turn gate on a run that no longer waits there is stale (codex r2 #2).
      // (`unit_ix` is a 0-based index into the ord-ordered units — the cursor unit's ORD is what a gate names.)
      useAskThreadStore.getState().reconcileTurnGates(fetched.map((v) => ({
        id: v.session.id, status: v.session.status,
        cursorOrd: [...v.units].sort((a, b) => a.ord - b.ord)[v.session.unit_ix]?.ord ?? null,
      })));
      // Elicitations reconcile against ALL live runs, not just awaiting-human ones: a run can be
      // executing and still hold an open MCP question (DES-002 v0.25 — an absent run must bump so
      // an in-flight GET cannot resurrect a zombie prompt).
      const questions = useElicitationStore.getState().elicitations;
      const changed = Object.keys(questions).filter((id) => questions[id] !== questionsAtStart[id]);
      reconcileElicitations(fetched.map((v) => v.session.id).concat(changed));
      // studio#769: the late-join rehydration the store was built for (its CAS, `setFromGetIfUnchanged`). A
      // page loaded after a worker's question opened, or one that missed the frame while the socket
      // reconnected, reads `GET /runs/:id/elicitation` for every live run it holds no question for. A
      // frame that lands while the read is in flight bumps the generation, so the read cannot resurrect a
      // prompt the operator already answered. A failed read leaves the store as it was (no question is
      // cleared for a broken daemon).
      // G19: only the runs a person can see or needs for correctness (the first few waiting runs, the runs a surface
      // asked for, every run a worker may be asking from, and a gate already held, which a reconnect re-reads).
      noteRunsKnown(fetched);
      const eager = eagerRuns(awaiting);
      questionRuns.current = new Set(fetched.filter((v) => !TERMINAL.has(v.session.status)).map((v) => v.session.id));
      void hydrateElicitations(scopedElicitationRuns(fetched, eager),
        (id) => stale() || !questionRuns.current.has(id));

      // T17/F31: real decisions before parked chat turns, preserving list order within each group; one read at a time
      // across passes (`inGateSlot`, crew#1775: first reads hold one of the browser's connections; a failed read's retries wait in their own slot, studio#1319). The visible run reads its own gate first through `useOwnGateRead`. A
      // refresh that cancels this pass stops its new reads; a read that lands still applies, because `applyGateRead`
      // drops it if the run's gate moved meanwhile. A failed read leaves the id-only gate working and is tried again on
      // the next pass.
      const held = useGateStore.getState().gates;
      const wanted = awaiting.filter((id) => eager.has(id) || requestedRuns().has(id) || held[id] !== undefined);
      await Promise.all(wanted.map((id) => inGateSlot(async () => {
        if (!stale()) await hydrateGate(id);
      })));
    })();
  }, [status, epoch, tick, reconcileGates, reconcileElicitations, readJobs]);

  // ASK-S1: `/health` may answer AFTER the first runs list (codex r4 #1) — when the capability lands,
  // the list already in hand is classified and any gate cached meanwhile is reclassified.
  const askOn = useCapabilities((s) => s.askPath);
  useEffect(() => {
    if (!askOn || !loaded) return;
    useAskThreadStore.getState().learnRuns(runs);
    useGateStore.getState().reclassifyAskGates();
  }, [askOn, loaded, runs]);

  return { runs, refresh, loaded, error };
}
