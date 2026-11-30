import { planRefusalWords } from '../api/planRefusal.js';
import { create } from 'zustand';
import { isFiller } from './narration.js';
import type { CoreEvent } from '../api/types.js';
import { isHeartbeatFrame, readReconnectNoise, reconnectTrail } from '../board/heartbeatFrame.js';

/** Cap per (run, unit) output buffer so a chatty CLI can't grow memory unbounded. */
const OUTPUT_CAP = 200_000;
/** Cap the per-run event log (ring-buffer semantics: keep the most recent). */
const LOG_CAP = 500;

/** One entry in a run's ordered, filtered event log (DES-STUDIO-001 §11.4). */
export interface LoggedEvent {
  /** Client-side monotonic arrival index — stable ordering key for rendering. */
  seq: number;
  type: string;
  ord?: number;
  /** Attempt number — preserved from any event that carries an `attempt` field. */
  attempt?: number;
  /**
   * `cliUsage` only: the dollar cost the frame reported (DES-FEEDBACK-001 §2.1).
   * Preserved here because this log is the ONE client store that stamps an
   * arrival clock (`ts`) on live frames — `useRunEventStore` keeps the full
   * frame but live `/ws` frames carry no `ts`, so a burn-over-time fold needs
   * the (ts, cost) pair from HERE. Only ever a number: a `costUsd: null`
   * ("cost unknown") frame is not preserved, so no consumer can turn an
   * unknown cost into $0.00.
   */
  costUsd?: number;
  ts: number;
  /** wicked-studio#1522: the daemon's relay time for this frame (crew's `relayAt`, the clock `/system`'s `lastEventAt`
   *  is on); absent from an older crew. `ts` above is this page's arrival time. */
  relayAt?: number;
  /** A short human summary of the frame (cli won, description, prompt, message...). */
  detail: string;
}

/** The key for a unit's live output buffer: `<run>:u<ord>` (matches the transcript id). */
export function outputKey(session: string, ord: number): string {
  return `${session}:u${ord}`;
}

/** Longest reason kept on a single log line before it is elided. */
const REASON_CAP = 160;

/**
 * The first line of a captured reason, CRLF-normalized and capped for a one-line log entry.
 *
 * Both halves matter: a seat that failed on Windows writes CRLF, and a bare `split('\n')` would
 * leave the `\r` behind; and a capture that is cut off must say so, or a truncated message reads
 * as a complete one.
 */
function firstLineOf(text: string): string {
  const line = text.replace(/\r/g, '').split('\n')[0] ?? '';
  return line.length > REASON_CAP ? `${line.slice(0, REASON_CAP - 1)}…` : line;
}

/** A compact one-line summary of a frame for the event log. */
function summarize(event: CoreEvent): string {
  switch (event.type) {
    case 'sessionStarted':
      return typeof event.problem === 'string' ? event.problem : 'run started';
    case 'unitPlanned':
      return typeof event.description === 'string' ? event.description : 'unit planned';
    case 'unitDistributed':
      return typeof event.cli === 'string' ? `assigned -> ${event.cli}` : 'distributed';
    case 'councilConvened':
      return Array.isArray(event.clis) ? `council convened — polling ${event.clis.length} CLIs` : 'council convened';
    case 'councilDeliberated':
      return typeof event.agreementPct === 'number'
        ? `ballot ${String(event.round ?? '?')} at ${event.agreementPct}% — below ${String(event.neededPct ?? '?')}%, runoff round starting`
        : 'council deliberating';
    case 'councilVoted':
      return typeof event.agreementPct === 'number'
        ? `council voted — ${event.agreementPct}% agreement (${String(event.votes ?? '?')} votes)`
        : 'council voted';
    case 'councilSeatFailed': {
      const exit = typeof event.exitCode === 'number' ? ` (exit ${event.exitCode})` : '';
      const why = (typeof event.stderr === 'string' && event.stderr.trim()) || (typeof event.detail === 'string' && event.detail.trim()) || '';
      // The stderr is what this event exists to carry — but the log is one line, so trim it to
      // the first line and cap it. The full capture stays on the frame. A Windows seat writes
      // CRLF, so strip the carriage returns first or the "first line" keeps a trailing \r that
      // renders as a stray glyph.
      return `seat ${String(event.cli ?? '?')} did not vote — ${String(event.kind ?? 'unreported')}${exit}${
        firstLineOf(why) ? `: ${firstLineOf(why)}` : ''
      }`;
    }
    case 'unitExecuting':
      return 'executing';
    case 'gateDecided':
      return event.allow === true ? 'gate: allow' : 'gate: deny';
    case 'unitDone':
      return 'unit done';
    case 'unitDenied':
      return 'unit denied';
    case 'awaitingHuman':
      return typeof event.prompt === 'string' ? `awaiting human: ${event.prompt}` : 'awaiting human';
    case 'resumed':
      return 'resumed';
    case 'runCancelled':
      return 'run cancelled';
    case 'sessionFailed':
      return 'run failed';
    case 'sessionCompleted':
      return 'run completed';
    case 'stepFailed':
      return typeof event.detail === 'string' ? event.detail : 'step failed';
    case 'crashRecoveryRedrive':
      return typeof event.attempt === 'number' ? `attempt ${event.attempt}` : 'crash recovery';
    case 'workerStalled':
      return `no output for ${String(event.stalledSecs ?? '?')}s — may be waiting at an interactive prompt (open Term or inject)`;
    case 'failureTriaged':
      return `triage: ${String(event.decision ?? '?')}${typeof event.analysis === 'string' && event.analysis ? ' — ' + event.analysis.slice(0, 120) : ''}`;
    case 'workerMessageQueued':
    case 'workerMessageInjected':
      return typeof event.message === 'string'
        ? `${String(event.target ?? 'all')}: "${event.message.length > 80 ? event.message.slice(0, 80) + '…' : event.message}"`
        : event.type;
    case 'cliUsage':
      return typeof event.costUsd === 'number' ? `usage $${event.costUsd.toFixed(2)}` : 'usage reported (no cost)';
    case 'error': {
      if (typeof event.message !== 'string') return 'error';
      // studio#665: a run a plan refusal failed mid-run names its cause (and the rule) in words.
      const refusal = planRefusalWords(event.message);
      return refusal !== null ? `error: the run stopped because ${refusal} — ${event.message}` : `error: ${event.message}`;
    }
    default:
      return event.type;
  }
}

/** wicked-studio#1522: a live frame's relay time, stamped by the daemon (wicked-crew#2031) on the same clock as
 *  `/system`'s `lastEventAt`. Read through a narrow type: the published wire contract this build pins may predate it. */
export function relayAtOf(event: unknown): number | undefined {
  const at = (event as { relayAt?: unknown } | null)?.relayAt;
  return typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : undefined;
}

/** The `relayAt` field of a log entry, when the frame has one. */
const relayField = (event: CoreEvent): { relayAt?: number } => {
  const relayAt = relayAtOf(event);
  return relayAt === undefined ? {} : { relayAt };
};

/**
 * wicked-crew#2057: core sends each chunk of a seat's output twice and crew relays both, the raw copy first:
 * `cliOutputDelta` (`chunk`, as it comes in) and `unitOutputDelta` (`text`, after core's per-unit throttle, which holds
 * a chunk until the next one past its 500 ms window, or the fold; the durable log keeps only this one). One rule per
 * concern:
 *  - LIVENESS (`deltaAt`, `deltaOrd`, `deltaRelayAt`, the reconnect reading) reads only `unitOutputDelta`
 *    ({@link deltaTextOf});
 *  - DISPLAY (`outputs`) shows the raw text at once: a raw chunk is shown on arrival and held in `rawPending` until a
 *    `unitOutputDelta` releases it ({@link releaseText}). A release of raw text already shown adds nothing; a release
 *    of text this page never saw raw (a step with no raw copy, or text held before the page joined) shows.
 */
function deltaTextOf(event: CoreEvent): string | null {
  return event.type === 'unitOutputDelta' && typeof event.text === 'string' ? event.text : null;
}

/** The raw copy's text (`cliOutputDelta.chunk`), or null. */
function rawTextOf(event: CoreEvent): string | null {
  return event.type === 'cliOutputDelta' && typeof event.chunk === 'string' ? event.chunk : null;
}

const capOutput = (text: string): string => (text.length > OUTPUT_CAP ? text.slice(text.length - OUTPUT_CAP) : text);

/** A `unitOutputDelta` releases `text` into a buffer that shows `shown`, of which `pending` (its tail) is raw text no
 *  release has covered yet, or `undefined` for a step whose raw copy this page has not seen (the release then shows):
 *  the new buffer and pending text. A core flush releases all the text it holds, in 2 KiB pieces (core
 *  src/output_throttle.rs:128 `pieces`). So a release the pending text starts with is consumed. A release that ends
 *  with a start of the pending text carries text held before this page joined: it shows that text and keeps the rest
 *  of the raw chunk for the next piece. Any other release is a flush that does not spell the raw text it covers (core
 *  elides one flush past 16 KiB, :153 `elide_to`): that raw text already shows, so the release adds nothing and
 *  nothing stays pending, and the rest of that flush, sent before any newer raw chunk, adds nothing either. */
function releaseText(shown: string, pending: string | undefined, text: string): { shown: string; pending: string | undefined } {
  if (pending === undefined) return { shown: capOutput(shown + text), pending };
  if (pending.startsWith(text)) return { shown, pending: pending.slice(text.length) };
  let k = Math.min(pending.length, text.length);
  while (k > 0 && !text.endsWith(pending.slice(0, k))) k -= 1;
  if (k === 0) return { shown, pending: '' };
  const base = shown.slice(0, Math.max(0, shown.length - pending.length));
  return { shown: capOutput(base + text + pending.slice(k)), pending: pending.slice(k) };
}

/** One structured assumption parsed from a unit's output (assumptionRecorded). */
export interface RecordedAssumption {
  ord: number;
  kind: string;
  library: string;
  transform: string;
  /** false = needs-research placeholder — badge for human review. */
  known: boolean;
  detail: string;
}

/** Live council deliberation state for one unit (councilConvened / councilDeliberated / councilVoted). */
export interface CouncilStatus {
  state: 'convened' | 'deliberating' | 'voted';
  /** Roster keys polled (set on convened). */
  clis?: string[];
  /** Latest agreement percent (deliberating and voted). */
  agreementPct?: number;
  /** Vote count returned (deliberating and voted). */
  votes?: number;
  /** Deliberating only: the completed ballot number. */
  round?: number;
  /** Deliberating only: the approval bar the council must reach, as a percent. */
  neededPct?: number;
  /**
   * Seats that were polled and did not vote, accumulated across the unit's ballots.
   *
   * Carried on the status — not only in the log — because it is the number that qualifies
   * the vote: "100% agreement" over one surviving seat of three is not the same governance
   * as 100% over three, and without this the two render identically.
   */
  failedSeats?: FailedSeat[];
}

/** One seat that was convened and did not vote (councilSeatFailed). */
export interface FailedSeat {
  /** Roster key of the seat. */
  cli: string;
  /** The named dispatch branch — `spawn_failed`, `non_zero_exit`, `timed_out`, … */
  kind: string;
  /** Exit code when the seat ran far enough to have one. */
  exitCode?: number;
  /** The seat's own stderr / OS error text, whichever was populated. */
  why: string;
}

/**
 * One interactive doc-status line, keyed by the project that owns the document
 * (DES-MERGE-001 §1.4 live activity, §5.4 one stream).
 *
 * The board renders this as a single informative line on the owning project's
 * card, and dates that document's tile from `at` — a `status.posted` IS the
 * document changing, which is the only "updated at" signal the board gets
 * between `listDocs` calls.
 */
export interface DocActivity {
  /** The doc the status is about, when the frame named one (`document_id`). */
  docId: string | null;
  /** The agent's own words — informative, never filler (§3.3). */
  message: string;
  /** Arrival time (epoch millis). */
  at: number;
}

/** The one relayed interactive event the board reads (§3.4(b) rule 1). */
const STATUS_POSTED = 'wicked.interactive.status.posted';

/** First non-empty string among the candidate keys of an untyped bag. */
function pick(bag: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = bag[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return null;
}

/**
 * A `wicked.interactive.status.posted` frame reduced to the line the board shows,
 * or `null` for every other frame.
 *
 * Crew relays interactive's bus frames onto `/ws` inside slice 3's envelope,
 * `{type:'interactiveEvent', event}` — a foreign vocabulary crossing a seam this
 * repo does not own, so the payload is read DEFENSIVELY (both spellings of each
 * field, no throw on a shape that does not match). A frame that names no project
 * or carries no message is dropped rather than rendered as an empty status.
 */
export function docActivityOf(frame: CoreEvent): { projectId: string; activity: DocActivity } | null {
  if (frame.type !== 'interactiveEvent' || typeof frame.event !== 'object' || frame.event === null) {
    return null;
  }
  const event = frame.event as Record<string, unknown>;
  if (pick(event, 'event_type', 'type') !== STATUS_POSTED) return null;
  const payload =
    typeof event.payload === 'object' && event.payload !== null
      ? (event.payload as Record<string, unknown>)
      : {};
  const projectId = pick(payload, 'project_id', 'project') ?? pick(event, 'project_id', 'project');
  const message = pick(payload, 'message', 'status', 'text');
  // §3.2/§3.3 are rules about SCREENS, not about one component: what is dropped from the
  // transcript — flavour text, and a subject-less `Working…` — must not survive as the
  // card's headline either, where rule 3 already has a truthful subject to fall back on.
  if (projectId === null || message === null || isFiller(message)) return null;
  return {
    projectId,
    activity: {
      docId: pick(payload, 'document_id', 'doc_id', 'document'),
      message,
      at: Date.now(),
    },
  };
}

interface RuntimeStore {
  /** Accumulated live CLI output, keyed `<run>:u<ord>` (§11.4). */
  outputs: Record<string, string>;
  /**
   * Arrival `seq` of the newest output delta per run.
   *
   * Deltas stream into `outputs` and are deliberately NOT logged, so nothing else
   * orders scraped text against the structured frames in `logs`. The board's
   * headline needs exactly that comparison — §3.4(b) rule 1 lets a phase
   * transition win over the delta buffer only when it is the newer of the two.
   */
  deltaSeq: Record<string, number>;
  /** wicked-crew#2057: per `<run>:u<ord>`, the raw text (`cliOutputDelta`) shown at the end of `outputs` that no
   *  `unitOutputDelta` has released yet (core's throttle holds it until the next chunk or the fold). */
  rawPending: Record<string, string>;
  /**
   * (J4 0.16.6) When the newest output delta of a run arrived (unix ms): a live frame's arrival time, or a replayed
   * delta's `ts`. Deltas are not logged, so this is the silence detector's clock for a helper that streams output
   * without any structured frame (`useSilentStep`).
   */
  deltaAt: Record<string, number>;
  /** studio#1507: the step (`ord`) the newest live output delta of a run came from. Deltas are not logged, so this is the
   *  one place a page that saw only a step's output knows which step is working (`scriptedStep.ts`). */
  deltaOrd: Record<string, number>;
  /** wicked-crew#2007: the unclosed reconnect text a run's newest live delta ended with (the next delta continues it). A
   *  delta that is only reconnect lines still shows, but moves no clock (`deltaAt`, `deltaOrd`). */
  reconnectOpen: Record<string, string>;
  /** wicked-studio#1522: the daemon's relay time (`relayAt`) of a run's newest live delta that is output (no reconnect
   *  line). The server-clock twin of `deltaAt`, for comparing with crew's evidence; unset from an older crew. */
  deltaRelayAt: Record<string, number>;
  /** Newest relayed interactive doc status per project id (§5.4). */
  docActivity: Record<string, DocActivity>;
  /** Live council deliberation per unit, keyed `<session>:<ord>`. */
  councilStatus: Record<string, CouncilStatus>;
  /** Structured assumptions per run (assumptionRecorded events, arrival order). */
  assumptions: Record<string, RecordedAssumption[]>;
  /** Per-run event log (excludes raw output deltas — those stream to `outputs`). */
  logs: Record<string, LoggedEvent[]>;
  /** Executor type per unit, keyed `<session>:<ord>` — populated from unitPlanned events. */
  executorTypes: Record<string, 'agent' | 'tool'>;
  /**
   * PTY terminal id per active worker, keyed `<session>:<cliKey>` — populated from
   * workerSessionStarted events. Used to open an observer terminal on agent click.
   */
  terminalIds: Record<string, string>;
  /** Monotonic arrival counter across all frames. */
  seq: number;
  /** Fold one CoreEvent: append output deltas, log every other run-scoped frame. */
  ingest: (event: CoreEvent) => void;
  /**
   * Seed a run's live-output buffers from the durably-persisted event trail
   * (`GET /runs/:id/events`). `/ws` has no late-join replay, and `outputs` was fed
   * ONLY by live frames — so a page opened (or reloaded) after a unit started
   * showed a bare "Working…" for a unit whose streamed text already existed, until
   * the next live delta happened to arrive. Same backfill idea as the run-event
   * store's `hydrate` (FINDING-013), with the guard moved per-key: a buffer that a
   * live `/ws` frame has already started is never touched, so replayed deltas are
   * never double-appended to live ones.
   */
  hydrateOutputs: (session: string, events: CoreEvent[]) => void;
  /** Drop a run's accumulated output + log. */
  clear: (session: string) => void;
}

export const useRuntimeStore = create<RuntimeStore>((set) => ({
  outputs: {},
  deltaSeq: {},
  rawPending: {},
  deltaAt: {},
  deltaOrd: {},
  reconnectOpen: {},
  deltaRelayAt: {},
  docActivity: {},
  councilStatus: {},
  assumptions: {},
  logs: {},
  executorTypes: {},
  terminalIds: {},
  seq: 0,

  ingest: (event) => {
    // Relayed interactive frames are PROJECT-scoped, not run-scoped, so they are
    // folded before the run guard below drops everything without a `session`.
    const doc = docActivityOf(event);
    if (doc !== null) {
      set((s) => ({ seq: s.seq + 1, docActivity: { ...s.docActivity, [doc.projectId]: doc.activity } }));
      return;
    }

    const session = typeof event.session === 'string' ? event.session : undefined;
    // Frames with no run scope (heartbeat, repoRegistered, terminal*) aren't run-owned.
    if (session === undefined) return;

    // wicked-crew#2057: the raw copy of a seat's output shows at once; it moves no clock, leaves the reconnect reading
    // alone and is not logged (its `unitOutputDelta` is what liveness reads).
    if (event.type === 'cliOutputDelta') {
      const raw = rawTextOf(event);
      if (raw === null || raw === '' || typeof event.ord !== 'number') return;
      const key = outputKey(session, event.ord);
      set((s) => ({
        seq: s.seq + 1,
        outputs: { ...s.outputs, [key]: capOutput((s.outputs[key] ?? '') + raw) },
        rawPending: { ...s.rawPending, [key]: capOutput((s.rawPending[key] ?? '') + raw) },
        // The board's headline orders shown text against structured frames (`deltaSeq` above).
        deltaSeq: { ...s.deltaSeq, [session]: s.seq + 1 },
      }));
      return;
    }

    // wicked-crew#2007: as in crew's watchdog, a frame that is neither a heartbeat nor an output delta (a dispatch, a
    // reassignment) ends the run's open reconnect text, so the next seat's first reconnect line still reads as one.
    if ((deltaTextOf(event) === null || typeof event.ord !== 'number') && !isHeartbeatFrame(event)) {
      set((s) => {
        if (s.reconnectOpen[session] === undefined) return s;
        const reconnectOpen = { ...s.reconnectOpen };
        delete reconnectOpen[session];
        return { reconnectOpen };
      });
    }
    // wicked-crew#2057: core throttles per attempt. A step handed out again leaves the raw text its old attempt showed
    // as shown, so the new attempt's releases are matched against its own raw copy only.
    if ((event.type === 'unitDispatched' || event.type === 'unitReassigned') && typeof event.ord === 'number') {
      const key = outputKey(session, event.ord);
      set((s) => {
        if (s.rawPending[key] === undefined) return s;
        const rawPending = { ...s.rawPending };
        delete rawPending[key];
        return { rawPending };
      });
    }

    set((s) => {
      const seq = s.seq + 1;

      // Live output delta -> append to the (run, unit) buffer (§11.4). ChatPanel's
      // live narration and the older LiveOutput consumers read the same buffer.
      const deltaText = deltaTextOf(event);
      if (deltaText !== null && typeof event.ord === 'number') {
        const key = outputKey(session, event.ord);
        const released = releaseText(s.outputs[key] ?? '', s.rawPending[key], deltaText);
        // wicked-crew#2007: a seat's reconnect line shows, but is not output: no clock moves on it.
        const noise = event.type === 'unitOutputDelta' ? readReconnectNoise(deltaText, s.reconnectOpen[session]) : null;
        const reconnectOpen = { ...s.reconnectOpen };
        if (noise?.open !== undefined) reconnectOpen[session] = noise.open;
        else delete reconnectOpen[session];
        // wicked-studio#1522: the server's time for this output, to weigh against crew's evidence on one clock.
        const relayAt = noise === null ? relayAtOf(event) : undefined;
        return {
          seq,
          outputs: { ...s.outputs, [key]: released.shown },
          ...(released.pending !== undefined ? { rawPending: { ...s.rawPending, [key]: released.pending } } : {}),
          deltaSeq: { ...s.deltaSeq, [session]: seq },
          reconnectOpen,
          ...(noise !== null ? {} : { deltaAt: { ...s.deltaAt, [session]: Date.now() }, deltaOrd: { ...s.deltaOrd, [session]: event.ord } }),
          ...(relayAt !== undefined ? { deltaRelayAt: { ...s.deltaRelayAt, [session]: relayAt } } : {}),
        };
      }

      // Heartbeats (the engine's, and a quiet seat's 15 s `toolActivity` `working` frame) would flood the log and carry no
      // run detail. Every stall clock reads this log's newest `ts`, so a frame here would reset it (studio#1368): the
      // live activity row reads the working frame off the run's event store instead.
      if (isHeartbeatFrame(event)) return { seq };

      // assumptionRecorded → per-run assumptions list (+ the normal log entry below
      // is skipped: the panel is the surface, a log line would just duplicate it).
      if (
        event.type === 'assumptionRecorded' &&
        typeof event.ord === 'number' &&
        typeof event.library === 'string' &&
        typeof event.transform === 'string'
      ) {
        const entry: RecordedAssumption = {
          ord: event.ord,
          kind: typeof event.kind === 'string' ? event.kind : 'external-transform',
          library: event.library,
          transform: event.transform,
          known: event.known === true,
          detail: typeof event.detail === 'string' ? event.detail : '',
        };
        const prev = s.assumptions[session] ?? [];
        return { seq, assumptions: { ...s.assumptions, [session]: [...prev, entry] } };
      }

      // A seat that was polled and did not vote. Accumulated onto the unit's council status
      // rather than replacing it: failures arrive between convened and voted, and the count of
      // seats that dropped out is what makes the final agreement percentage readable.
      if (event.type === 'councilSeatFailed' && typeof event.ord === 'number') {
        const cKey = `${session}:${event.ord}`;
        const prev = s.councilStatus[cKey];
        const seat: FailedSeat = {
          cli: typeof event.cli === 'string' ? event.cli : '?',
          kind: typeof event.kind === 'string' ? event.kind : 'unreported',
          ...(typeof event.exitCode === 'number' ? { exitCode: event.exitCode } : {}),
          // CRLF-normalized at the boundary: a Windows seat's stderr would otherwise carry \r
          // into every consumer, including the hover tooltip where it renders as a stray glyph.
          why: (
            (typeof event.stderr === 'string' && event.stderr.trim()) ||
            (typeof event.detail === 'string' && event.detail.trim()) ||
            ''
          ).replace(/\r\n?/g, '\n'),
        };
        const entry: LoggedEvent = { seq, type: event.type, ts: Date.now(), ...relayField(event), detail: summarize(event) };
        entry.ord = event.ord;
        const prevLog = s.logs[session] ?? [];
        const nextLog = [...prevLog, entry];
        if (nextLog.length > LOG_CAP) nextLog.splice(0, nextLog.length - LOG_CAP);
        return {
          seq,
          councilStatus: {
            ...s.councilStatus,
            [cKey]: {
              // A seat can fail before any convened frame is folded; default to 'convened'
              // rather than dropping the failure on the floor.
              ...(prev ?? { state: 'convened' as const }),
              failedSeats: [...(prev?.failedSeats ?? []), seat],
            },
          },
          logs: { ...s.logs, [session]: nextLog },
        };
      }

      // Council deliberation lifecycle → live per-unit status (also logged below via fall-through
      // is NOT used here: log the entry inline so the status map and log stay one atomic update).
      if (
        (event.type === 'councilConvened' ||
          event.type === 'councilDeliberated' ||
          event.type === 'councilVoted') &&
        typeof event.ord === 'number'
      ) {
        const cKey = `${session}:${event.ord}`;
        const status: CouncilStatus =
          event.type === 'councilConvened'
            ? { state: 'convened', ...(Array.isArray(event.clis) ? { clis: event.clis as string[] } : {}) }
            : event.type === 'councilDeliberated'
              ? {
                  state: 'deliberating',
                  ...(typeof event.round === 'number' ? { round: event.round } : {}),
                  ...(typeof event.agreementPct === 'number' ? { agreementPct: event.agreementPct } : {}),
                  ...(typeof event.neededPct === 'number' ? { neededPct: event.neededPct } : {}),
                  ...(typeof event.votes === 'number' ? { votes: event.votes } : {}),
                }
              : {
                  state: 'voted',
                  ...(typeof event.agreementPct === 'number' ? { agreementPct: event.agreementPct } : {}),
                  ...(typeof event.votes === 'number' ? { votes: event.votes } : {}),
                };
        // Each lifecycle frame replaces the status, but the failed seats accumulated so far
        // must survive it. Seats fail BEFORE the vote, so dropping them here would erase them
        // at exactly the moment the agreement percentage needs qualifying.
        const carried = s.councilStatus[cKey]?.failedSeats;
        if (carried !== undefined && carried.length > 0) status.failedSeats = carried;
        const entry: LoggedEvent = { seq, type: event.type, ts: Date.now(), ...relayField(event), detail: summarize(event) };
        entry.ord = event.ord;
        if (typeof event.attempt === 'number') entry.attempt = event.attempt;
        const prevLog = s.logs[session] ?? [];
        const nextLog = [...prevLog, entry];
        if (nextLog.length > LOG_CAP) nextLog.splice(0, nextLog.length - LOG_CAP);
        return {
          seq,
          councilStatus: { ...s.councilStatus, [cKey]: status },
          logs: { ...s.logs, [session]: nextLog },
        };
      }

      // unitPlanned: record executor type for council deliberation UI.
      // The wire field is camelCase `executorType` (event_to_json); accept the legacy
      // snake_case spelling too so older daemons keep working.
      const executorType = (event.executorType ?? event.executor_type) as string | undefined;
      if (
        event.type === 'unitPlanned' &&
        typeof event.ord === 'number' &&
        (executorType === 'agent' || executorType === 'tool')
      ) {
        const typeKey = `${session}:${event.ord}`;
        return {
          seq,
          executorTypes: { ...s.executorTypes, [typeKey]: executorType },
          ...((): Pick<RuntimeStore, 'logs'> => {
            const entry: LoggedEvent = { seq, type: event.type, ts: Date.now(), ...relayField(event), detail: summarize(event) };
            entry.ord = event.ord as number;
            const prevLog = s.logs[session] ?? [];
            const nextLog = [...prevLog, entry];
            if (nextLog.length > LOG_CAP) nextLog.splice(0, nextLog.length - LOG_CAP);
            return { logs: { ...s.logs, [session]: nextLog } };
          })(),
        };
      }

      // workerSessionStarted: record the terminalId for that CLI so the UI can attach a viewer.
      if (
        event.type === 'workerSessionStarted' &&
        typeof event.terminalId === 'string' &&
        typeof event.cliKey === 'string'
      ) {
        const tKey = `${session}:${event.cliKey as string}`;
        return {
          seq,
          terminalIds: { ...s.terminalIds, [tKey]: event.terminalId as string },
        };
      }

      // Every other run-scoped frame -> the per-run event log.
      const entry: LoggedEvent = { seq, type: event.type, ts: Date.now(), ...relayField(event), detail: summarize(event) };
      if (typeof event.ord === 'number') entry.ord = event.ord;
      if (typeof event.attempt === 'number') entry.attempt = event.attempt;
      if (event.type === 'cliUsage' && typeof event.costUsd === 'number') entry.costUsd = event.costUsd;
      const prevLog = s.logs[session] ?? [];
      const nextLog = [...prevLog, entry];
      if (nextLog.length > LOG_CAP) nextLog.splice(0, nextLog.length - LOG_CAP);
      return { seq, logs: { ...s.logs, [session]: nextLog } };
    });
  },

  hydrateOutputs: (session, events) =>
    set((s) => {
      // Fold the trail's deltas per key first, then merge — one state write, and the
      // per-key liveness check stays atomic with it (a live frame that lands between
      // the fetch and this set() wins wholesale; skipping the key loses the older
      // replayed text but can never double-count, mirroring FINDING-013's guard).
      const folded: Record<string, string> = {};
      let newest = s.deltaAt[session] ?? 0;
      let newestOrd: number | undefined;
      // wicked-crew#2007: a replayed reconnect line is not output either.
      const trail = reconnectTrail(events.filter((e) => e.session === session));
      const noise = trail.noise;
      // The trail's open reconnect text carries to the live stream that follows it, unless that stream already has
      // output for the run (its own open text is newer then).
      const tailOpen = trail.open.get(session);
      const reconnectOpen = s.deltaSeq[session] !== undefined || tailOpen === undefined ? {} : { reconnectOpen: { ...s.reconnectOpen, [session]: tailOpen } };
      for (const event of events) {
        if (event.session !== session) continue;
        const deltaText = deltaTextOf(event);
        if (deltaText === null || typeof event.ord !== 'number') continue;
        if (typeof event.ts === 'number' && event.ts > newest && !noise.has(event)) { newest = event.ts; newestOrd = event.ord; }
        const key = outputKey(session, event.ord);
        // A buffer a live release already started is never touched; one that shows only raw text no release has
        // covered yet (wicked-crew#2057) takes the replay before that text.
        if ((s.outputs[key] ?? '').length > (s.rawPending[key] ?? '').length) continue;
        let combined = (folded[key] ?? '') + deltaText;
        if (combined.length > OUTPUT_CAP) combined = combined.slice(combined.length - OUTPUT_CAP);
        folded[key] = combined;
      }
      const deltaAt = newest > (s.deltaAt[session] ?? 0) && newestOrd !== undefined
        ? { deltaAt: { ...s.deltaAt, [session]: newest }, deltaOrd: { ...s.deltaOrd, [session]: newestOrd } } : {};
      if (Object.keys(folded).length === 0) {
        return Object.keys(deltaAt).length === 0 && Object.keys(reconnectOpen).length === 0 ? s : { ...deltaAt, ...reconnectOpen };
      }
      // Existing (live) buffers win over the replayed fold; raw text no release has covered yet follows it.
      const outputs = { ...folded, ...s.outputs };
      for (const [key, text] of Object.entries(folded)) {
        const pending = s.rawPending[key] ?? '';
        if ((s.outputs[key] ?? '').length <= pending.length) outputs[key] = capOutput(text + pending);
      }
      return { outputs, ...deltaAt, ...reconnectOpen };
    }),

  clear: (session) =>
    set((s) => {
      const outputs = { ...s.outputs };
      for (const key of Object.keys(outputs)) {
        if (key.startsWith(`${session}:u`)) delete outputs[key];
      }
      const councilStatus = { ...s.councilStatus };
      for (const key of Object.keys(councilStatus)) {
        if (key.startsWith(`${session}:`)) delete councilStatus[key];
      }
      const assumptions = { ...s.assumptions };
      delete assumptions[session];
      const executorTypes = { ...s.executorTypes };
      for (const key of Object.keys(executorTypes)) {
        if (key.startsWith(`${session}:`)) delete executorTypes[key];
      }
      const terminalIds = { ...s.terminalIds };
      for (const key of Object.keys(terminalIds)) {
        if (key.startsWith(`${session}:`)) delete terminalIds[key];
      }
      const logs = { ...s.logs };
      delete logs[session];
      const deltaSeq = { ...s.deltaSeq };
      delete deltaSeq[session];
      const rawPending = { ...s.rawPending };
      for (const key of Object.keys(rawPending)) {
        if (key.startsWith(`${session}:u`)) delete rawPending[key];
      }
      const deltaAt = { ...s.deltaAt };
      delete deltaAt[session];
      const deltaOrd = { ...s.deltaOrd };
      delete deltaOrd[session];
      const reconnectOpen = { ...s.reconnectOpen };
      delete reconnectOpen[session];
      const deltaRelayAt = { ...s.deltaRelayAt };
      delete deltaRelayAt[session];
      return { outputs, deltaSeq, rawPending, deltaAt, deltaOrd, reconnectOpen, deltaRelayAt, councilStatus, assumptions, executorTypes, terminalIds, logs };
    }),
}));
