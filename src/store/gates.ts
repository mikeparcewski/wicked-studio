import { gateActionsOf, type GateAction } from '../board/gateContract.js';
import { create } from 'zustand';
import type { CoreEvent, GateInfo, SkipQeOffer } from '../api/types.js';
import { isAwaitingPinned } from './awaitingPins.js';
import { isAskTurnGate } from '../board/askThread.js';
import { useAskThreadStore } from './askThread.js';
import { useCapabilities } from './capabilities.js';
import { useConnectionStore } from './connection.js';

/**
 * A browser-side open-gate record, keyed by run id. Mirrors the daemon's
 * self-healing gate cache (DES-STUDIO-001 §3.3): the prompt lives only on the
 * transient `awaitingHuman` event, so we event-source it here and reconcile
 * against the run list (a paused run has exactly one open gate, before
 * `unit_ix`). Bound by run id — never a list index (§11.2).
 */
export interface OpenGate {
  runId: string;
  ord: number;
  prompt: string;
  /** From the daemon cache on late join; live events default to `open`. */
  lifecycle: string;
  receivedAt: number;
  /**
   * The answers the gate's payload ENUMERATES, when it names any.
   *
   * `undefined` = the payload names none, i.e. the plain workflow gate, whose
   * answers are the two the daemon's `POST /runs/:id/gate` always accepts;
   * `null` = the payload demands free text (the `options: string[] | null`
   * vocabulary `ElicitationInfo` already uses on this wire).
   */
  choices?: string[] | null;
  /** The engine's gate kind off the live `awaitingHuman` frame (`plan_approval`, …), or off
   *  `GET /runs/:id/gate` on a late join (crew ≥ the 0.124.0 wire, wicked-crew#1058 / studio#814);
   *  absent on an older crew's late join. */
  gateKind?: string;
  /**
   * C3 (DES-STUDIO-REBUILD-001 §5.3): the index of the answer the producer that wrote the options
   * recommends. Absent ⇒ nothing is preselected. Read when the wire carries it; a recommendation
   * only ever PRESELECTS (S5): Enter still waits for the operator to move.
   */
  recommended?: number;
  /** (api-types 0.146.0) A deliver gate whose delivery QE acceptance refuses: crew's in-place QE skip, read off
   *  `GET /runs/:id/gate`. A live `awaitingHuman` frame never carries it; absent once QE passes. */
  skipQe?: SkipQeOffer;
  /** A hand-over the engine takes no approval for, and why (crew's `deliveryHeld`, off the gate read): another agent's
   *  review is required and this work has none. Absent when crew names no reason. */
  deliveryHeld?: 'review_required';
  /** (studio#1170, api-types 0.211.0) EVERY answer the gate takes now, off `GET /runs/:id/gate`; absent on a live frame
   *  (never carried) and from a daemon that sends none. */
  actions?: GateAction[];
  /** (api-types 0.211.0) A plan gate's held revision, served beside `actions`: what a plan answer's `planRev` names. */
  planRev?: number;
  /** (studio#1170) Set on a gate built from a `GET /runs/:id/gate` read: its `actions` (or their absence: a daemon
   *  without the list) is that read's. A live frame's gate never has it, so its list is read once. */
  actionsRead?: true;
  /** F31: set when the gate came from a `GET /runs/:id/gate` read (a page load, a late join), not a live frame. The
   *  toast strip orders read gates by their runs' age and queues live ones after them in arrival order. */
  fromRead?: true;
  /** (studio#1493, core#1808, api-types 0.231.0 `GateInfo.gateSeq` / `awaitingHuman.gateSeq`) WHICH opening of the gate
   *  this is: a gate that closed and opened again at the same ord is another opening. An answer made on a gate this
   *  store holds sends that opening, and crew refuses it (409 `gate_changed`) once the opening has closed. Absent from a
   *  daemon that names none (an older crew, a row from before the field: 0). */
  gateSeq?: number;
  /** (studio#1430) When this page saw this gate occurrence, on this browser's clock: a live frame, or a read that crew's
   *  own time does not prove is the occurrence read before. A crew hold on the run is trusted only from a /system read
   *  asked after it. */
  seenAt?: number;
}

/** (studio#1493) `gateSeq` off a frame or a gate read: a positive integer, else absent (a row from before the field
 *  carries 0, an older crew none). */
export function gateSeqOf(bag: Record<string, unknown>): { gateSeq?: number } {
  const n = bag['gateSeq'];
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? { gateSeq: n } : {};
}


/** `recommended` off a gate payload: a non-negative integer, else absent. */
export function recommendedOf(bag: Record<string, unknown>): number | undefined {
  const r = bag['recommended'];
  return typeof r === 'number' && Number.isInteger(r) && r >= 0 ? r : undefined;
}

/**
 * The answer shape a gate payload names, read defensively off an untyped bag.
 *
 * Crew's gate payload is prompt-only today, so this reads `undefined` for every
 * gate the daemon currently sends — deliberately. The prompt TEXT is never
 * parsed: a heuristic over prose would sooner or later call a real workflow gate
 * complex because its explanation happened to list three things, and §7.11's
 * escape hatch is an additive payload field, not a better regex.
 */
export function choicesOf(bag: Record<string, unknown>): string[] | null | undefined {
  for (const key of ['choices', 'options']) {
    const value = bag[key];
    if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
    if (value === null) return null;
  }
  return bag.freeText === true ? null : undefined;
}

/** The engine's gate kind off an `awaitingHuman` frame or a `GET /runs/:id/gate` answer, when it
 *  names one. */
function gateKindOf(event: CoreEvent | GateInfo): { gateKind?: string } {
  const kind = (event as unknown as Record<string, unknown>)['gateKind'];
  return typeof kind === 'string' && kind !== '' ? { gateKind: kind } : {};
}

/**
 * The open gate a `GET /runs/:id/gate` answer describes — the ONE reading of that answer (the runs
 * poller's late join and `refreshGate` both use it). studio#814: the gate kind rides along when the
 * daemon serves it, so a reloaded refused hand-over (an `escalation` on the deliver unit) is never
 * read as a fresh deliver gate.
 */
export function gateFromInfo(g: GateInfo): OpenGate {
  // The daemon-cached gate carries whatever the payload named; `GateInfo` is a closed interface,
  // so the additive answer shape (§7.11) is read off the bag.
  const bag = g as unknown as Record<string, unknown>;
  const choices = choicesOf(bag);
  const recommended = recommendedOf(bag);
  const actions = gateActionsOf(bag);
  return {
    runId: g.runId,
    ord: g.ord,
    prompt: g.prompt,
    lifecycle: g.lifecycle,
    receivedAt: Date.parse(g.receivedAt) || Date.now(),
    ...(choices !== undefined ? { choices } : {}),
    ...(recommended !== undefined ? { recommended } : {}),
    ...(g.skipQe !== undefined && g.skipQe !== null ? { skipQe: g.skipQe } : {}),
    ...(bag['deliveryHeld'] === 'review_required' ? { deliveryHeld: 'review_required' as const } : {}),
    ...(actions !== undefined ? { actions } : {}),
    ...(typeof bag['planRev'] === 'number' ? { planRev: bag['planRev'] as number } : {}),
    actionsRead: true,
    ...gateKindOf(g),
    ...gateSeqOf(bag),
  };
}

/**
 * §7.11's simple-vs-complex heuristic — client-side, testable, spelled once: a
 * gate is SIMPLE iff its payload offers ≤2 choices and requires no free text.
 * Everything else is complex and belongs in the thread, where the full gate card
 * (steer text, coverage stats, the why-this-fired footnote) already lives.
 *
 * No cached gate (`undefined`, the daemon-restarted case of §3.3) is simple: the
 * prompt is what was lost, not the two answers the endpoint still accepts.
 */
function recommendedField(bag: Record<string, unknown>): { recommended?: number } {
  const r = recommendedOf(bag);
  return r === undefined ? {} : { recommended: r };
}

export function isSimpleGate(gate: OpenGate | undefined): boolean {
  if (gate === undefined) return true;
  if (gate.choices === null) return false;
  return (gate.choices ?? ['approve', 'reject']).length <= 2;
}

/**
 * A gate the daemon has ESCALATED but not yet posted (DES-UX-002 §1.3, slice
 * BA): `gateEscalated` fires before the operator is pinged, so this record IS
 * the "gate approaching" signal — the card's preview chip and the feed's amber
 * line render from it. Event-sourced only (session-scoped: a reload before the
 * gate posts simply loses the preview — the gate itself is never at risk).
 */
export interface ApproachingGate {
  runId: string;
  ord: number;
  /** The gate's criterion — the wire spells the field `condition`. */
  condition: string;
  receivedAt: number;
}

/** Frames on which an approaching-gate preview retires: the gate posted
 *  (`awaitingHuman`), resolved without a human (`gateDecided`), or the run
 *  moved past it. */
const APPROACH_CLEARS: ReadonlySet<string> = new Set([
  'awaitingHuman', 'gateDecided', 'resumed', 'sessionCompleted', 'runCancelled', 'sessionFailed',
]);

interface GateStore {
  /** Open gates keyed by run id. */
  gates: Record<string, OpenGate>;
  /** Escalated-but-not-yet-posted gates keyed by run id (§1.3's preview). */
  approaching: Record<string, ApproachingGate>;
  /** Upsert a gate (from a live event or a `GET /runs/:id/gate` reconcile). */
  setGate: (gate: OpenGate) => void;
  /** Drop a run's gate (it was answered here, or crew has none open). */
  clearGate: (runId: string) => void;
  /**
   * F31: apply one `GET /runs/:id/gate` read (`gate`, or `null` for crew's 404) begun with `beginGateRead`. Applied
   * only if nothing wrote the run's gate since the read began and no read begun later has applied. Returns whether
   * it applied.
   */
  applyGateRead: (ticket: GateReadTicket, gate: OpenGate | null) => boolean;
  /** Fold one CoreEvent into the cache (awaitingHuman opens; terminal/resumed prune). */
  ingest: (event: CoreEvent) => void;
  /** Self-healing prune: keep only gates whose run is still awaiting a human. */
  reconcile: (awaitingRunIds: string[]) => void;
  /** The ask-path knowledge grew (the runs list classified a run, a reply named its ord): a gate cached
   *  before that, which is now known to be an ask's turn gate, is recorded and no longer drawn (codex r3 #2). */
  reclassifyAskGates: () => void;
}

/**
 * F31: per run, the gate's generation: bumped by every WRITE to the run's gate that is not itself a read (a live frame
 * that opens one or moves the run past it, `gateDecided`, an answer sent here, a prune by the runs list, the ask-path
 * reclassification) and by every change of the socket's status (`invalidateGateReads`). A `GET /runs/:id/gate` read carries the generation it began under (`beginGateRead`) and applies
 * only if it is unchanged, so a read that overlapped any of those never brings back a gate that is gone. Reads do not
 * bump it: among reads, the one begun last wins (`readSeq` / `appliedSeq`), whatever order they land in.
 */
const generations: Record<string, number> = {};
const readSeq: Record<string, number> = {};
const appliedSeq: Record<string, number> = {};
const recheck = new Set<string>();
const noGateAt: Record<string, number> = {};
/** studio#1023: crew's own receivedAt of the run's last applied gate read (a kept instance shows the earlier time). */
const crewAt: Record<string, number> = {};
/** Crew's own arrival time (its clock) of the run's gate, as its last applied read said; undefined before one. Only
 *  meaningful beside a gate that came from a read (`actionsRead`): a live frame carries no time of crew's. */
export const crewArrivalOf = (runId: string): number | undefined => crewAt[runId];
export const hasNoGate = (runId: string): boolean => noGateAt[runId] === gateGen(runId);
export const needsRecheck = (runId: string): boolean => recheck.has(runId);
export function doneRecheck(runId: string): void { recheck.delete(runId); }
let clock = 0;
function bump(runId: string): void {
  generations[runId] = ++clock;
}
/** Test seam for per-run bookkeeping pruning. */
export function gateBookkeepingSizeForTest(): { generations: number; readSeq: number; appliedSeq: number } {
  return { generations: Object.keys(generations).length, readSeq: Object.keys(readSeq).length, appliedSeq: Object.keys(appliedSeq).length };
}
/** The run's gate generation now. */
export function gateGen(runId: string): number {
  return generations[runId] ?? 0;
}
/** One gate read: the run, the generation it began under, and its place among the run's reads. */
export interface GateReadTicket {
  runId: string;
  gen: number;
  seq: number;
}
/** Raised on every change of the connection: a shared read is joined only within one (studio#1664). */
export let connectionGen = 0;
/** The socket connected or dropped: frames may be missed, so every read begun before it is obsolete (never applied,
 *  never joined). Run on every connection status change, synchronously (below), so it precedes any read a re-render
 *  starts for the new status. */
export function invalidateGateReads(): void {
  connectionGen += 1;
  for (const id of Object.keys(readSeq)) bump(id);
}
/** Begin a gate read: take its ticket before the request goes out. */
export function beginGateRead(runId: string): GateReadTicket {
  if (generations[runId] === undefined) bump(runId);
  const seq = (readSeq[runId] ?? 0) + 1;
  readSeq[runId] = seq;
  return { runId, gen: gateGen(runId), seq };
}
/** Frames that change a run's gate: one opens, one is decided, or the run moved past it. Each bumps the run's
 *  generation, cached gate or not. */
const GATE_WRITES: ReadonlySet<string> = new Set(['awaitingHuman', 'gateDecided', 'resumed', 'sessionCompleted', 'runCancelled', 'sessionFailed']);

export const useGateStore = create<GateStore>((set) => {
  // A gate reconciled on a late join (`GET /runs/:id/gate`, no kind) is classified by the engine's
  // own words, so the turn gate stays undrawn there too (codex on ASK-S1 #3).
  const put = (gate: OpenGate): void => {
    if (useCapabilities.getState().askPath && isAskTurnGate(useAskThreadStore.getState(), gate.runId, gate.gateKind, gate.prompt, gate.ord)) {
      useAskThreadStore.getState().recordTurnGate(gate.runId, gate.ord);
      set((s) => { if (!(gate.runId in s.gates)) return s; const next = { ...s.gates }; delete next[gate.runId]; return { gates: next }; });
      return;
    }
    // A real gate on the run supersedes any recorded turn gate (codex r2 #2).
    useAskThreadStore.getState().clearTurnGate(gate.runId);
    set((s) => ({ gates: { ...s.gates, [gate.runId]: gate } }));
  };
  return {
  gates: {},
  approaching: {},

  setGate: (gate) => {
    bump(gate.runId);
    // studio#1430: a gate set here carries no sighting (`seenAt`), so no crew hold can hide it until a read or frame stamps one.
    const unseen = { ...gate };
    delete unseen.seenAt;
    put(unseen);
  },

  clearGate: (runId) => {
    bump(runId);
    set((s) => {
      if (!(runId in s.gates)) return s;
      const next = { ...s.gates };
      delete next[runId];
      return { gates: next };
    });
  },

  applyGateRead: (ticket, gate) => {
    const { runId } = ticket;
    if (gateGen(runId) !== ticket.gen || ticket.seq < (appliedSeq[runId] ?? 0)) return false;
    appliedSeq[runId] = ticket.seq;
    if (gate !== null) {
      // A read keeps the toast group of a gate already cached for the run (a refresh never promotes a live gate, and a
      // read gate stays read); a gate the store did not hold yet is marked as read.
      const prev = useGateStore.getState().gates[runId];
      // studio#1023: a live frame stamps receivedAt with this browser's clock, a read with crew's, so the two never
      // compare: a read of the gate a live frame put here (same ord, prompt and kind) keeps its instance. Between reads
      // crew's own times compare (`crewAt`), so a same-ord gate asked again still reads as a new one.
      // studio#1493: a read naming another opening than the one held is another gate, whatever its words.
      const sameShape = prev !== undefined && prev.ord === gate.ord && prev.prompt === gate.prompt && prev.gateKind === gate.gateKind
        && (prev.gateSeq === undefined || gate.gateSeq === undefined || prev.gateSeq === gate.gateSeq);
      const same = sameShape && (prev.actionsRead !== true || crewAt[runId] === gate.receivedAt);
      // studio#1430: when this page saw the occurrence stays put only where crew's own time proves it is the one read
      // before; the first read after a live frame (a frame may have been missed) counts as a new sighting.
      const seen = sameShape && prev.seenAt !== undefined && crewAt[runId] === gate.receivedAt ? prev.seenAt : Date.now();
      crewAt[runId] = gate.receivedAt;
      const next = { ...(same ? { ...gate, receivedAt: prev.receivedAt } : gate), seenAt: seen };
      put(prev === undefined || prev.fromRead === true ? { ...next, fromRead: true } : next);
      return true;
    }
    noGateAt[runId] = gateGen(runId);
    set((s) => {
      if (!(runId in s.gates)) return s;
      const next = { ...s.gates };
      delete next[runId];
      return { gates: next };
    });
    return true;
  },

  ingest: (event) => {
    const session = typeof event.session === 'string' ? event.session : undefined;
    if (session === undefined) return;
    if (GATE_WRITES.has(event.type)) bump(session);
    set((s) => {
      // The approaching preview folds FIRST (slice BA): it opens on
      // `gateEscalated` and retires on any frame that supersedes it —
      // `awaitingHuman` below both retires the preview AND opens the gate,
      // which is exactly the §1.3 approaching → awaiting posture switch.
      let approaching = s.approaching;
      if (
        event.type === 'gateEscalated' &&
        typeof event.ord === 'number' &&
        typeof event.condition === 'string'
      ) {
        approaching = {
          ...approaching,
          [session]: { runId: session, ord: event.ord, condition: event.condition, receivedAt: Date.now() },
        };
      } else if (APPROACH_CLEARS.has(event.type) && session in approaching) {
        approaching = { ...approaching };
        delete approaching[session];
      }
      switch (event.type) {
        case 'awaitingHuman': {
          // DES-ASK-TEAM-CHAT-001 §4.8: an ask path's TURN gate (the engine's def / terminal
          // HumanConfirm on an answer step, while the plan has no creator step) is answered by the
          // next message, never drawn as a gate — recorded, so the Desk and the thread act on a
          // positive fact. A hand-over, an escalation, a plan approval, and every gate after a
          // creator step is accepted, are drawn (codex on ASK-S1 #1, #2).
          if (useCapabilities.getState().askPath && isAskTurnGate(useAskThreadStore.getState(), session, gateKindOf(event).gateKind, typeof event.prompt === 'string' ? event.prompt : undefined, typeof event.ord === 'number' ? event.ord : undefined)) {
            if (typeof event.ord === 'number') useAskThreadStore.getState().recordTurnGate(session, event.ord);
            if (!(session in s.gates)) return approaching === s.approaching ? s : { approaching };
            const next = { ...s.gates }; delete next[session];
            return { approaching, gates: next };
          }
          // A real gate on the run supersedes any recorded turn gate (codex r2 #2).
          useAskThreadStore.getState().clearTurnGate(session);
          if (typeof event.ord === 'number' && typeof event.prompt === 'string') {
            const choices = choicesOf(event as unknown as Record<string, unknown>);
            return {
              approaching,
              gates: {
                ...s.gates,
                [session]: {
                  runId: session,
                  ord: event.ord,
                  prompt: event.prompt,
                  lifecycle: 'open',
                  receivedAt: Date.now(),
                  seenAt: Date.now(),
                  // Omitted rather than set to `undefined`: `exactOptionalPropertyTypes`.
                  ...(choices !== undefined ? { choices } : {}),
                  ...gateKindOf(event),
                  ...gateSeqOf(event as unknown as Record<string, unknown>),
                  ...recommendedField(event as unknown as Record<string, unknown>),
                  // F31: the same gate (same ord) a read put here keeps its toast place.
                  ...(s.gates[session]?.fromRead === true && s.gates[session]?.ord === event.ord ? { fromRead: true as const } : {}),
                },
              },
            };
          }
          return approaching === s.approaching ? s : { approaching };
        }
        case 'resumed':
        case 'sessionCompleted':
        case 'runCancelled':
        case 'sessionFailed': {
          if (!(session in s.gates)) return approaching === s.approaching ? s : { approaching };
          const next = { ...s.gates };
          delete next[session];
          return { approaching, gates: next };
        }
        default:
          return approaching === s.approaching ? s : { approaching };
      }
    });
  },

  reclassifyAskGates: () => {
    if (!useCapabilities.getState().askPath) return;
    const know = useAskThreadStore.getState();
    const turn = Object.values(useGateStore.getState().gates).filter((g) => isAskTurnGate(know, g.runId, g.gateKind, g.prompt, g.ord));
    if (turn.length === 0) return;
    for (const g of turn) { know.recordTurnGate(g.runId, g.ord); bump(g.runId); }
    set((s) => { const next = { ...s.gates }; for (const g of turn) delete next[g.runId]; return { gates: next }; });
  },

  reconcile: (awaitingRunIds) => {
    const keep = new Set(awaitingRunIds);
    // F31: a run read but not cached (a read still on its way) is pruned too: its read must not land after this.
    for (const id of new Set([...Object.keys(generations), ...Object.keys(readSeq)])) {
      if (keep.has(id) || isAwaitingPinned(id)) continue;
      delete generations[id];
      delete readSeq[id];
      delete appliedSeq[id];
      delete noGateAt[id];
      delete crewAt[id];
      recheck.delete(id);
    }
    set((s) => {
      const next: Record<string, OpenGate> = {};
      let changed = false;
      for (const [id, gate] of Object.entries(s.gates)) {
        // Pinned ids live OUTSIDE the run universe this prune reconciles
        // against (§11.5 — a chat-keyed gate is never in GET /runs); only a
        // real resolution (ingest/clearGate) may retire them.
        if (keep.has(id) || isAwaitingPinned(id)) next[id] = gate;
        else changed = true;
      }
      return changed ? { gates: next } : s;
    });
  },
  };
});

/** (studio#1493) The opening of the run's open gate in this store, when it is the gate at `ord` (any ord when none is
 *  named): what an answer made on it names. */
export function openingOf(runId: string, ord?: number): number | undefined {
  const gate = useGateStore.getState().gates[runId];
  return gate === undefined || (ord !== undefined && gate.ord !== ord) ? undefined : gate.gateSeq;
}

// F31: a drop or a reconnect makes every gate read begun before it obsolete.
useConnectionStore.subscribe((now, before) => {
  if (now.status !== before.status) {
    invalidateGateReads();
    if (now.status === 'connected') for (const id of Object.keys(useGateStore.getState().gates)) recheck.add(id);
  }
});
