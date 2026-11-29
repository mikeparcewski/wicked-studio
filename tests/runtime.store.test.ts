import { describe, it, expect, beforeEach } from 'vitest';
import { useRuntimeStore, outputKey } from '../src/store/runtime.js';
import type { CoreEvent } from '../src/api/types.js';

const reset = (): void =>
  useRuntimeStore.setState({
    outputs: {}, logs: {}, executorTypes: {}, terminalIds: {}, councilStatus: {},
    deltaSeq: {}, rawPending: {}, docActivity: {}, seq: 0,
  });
const delta = (session: string, ord: number, chunk: string): CoreEvent =>
  ({ type: 'cliOutputDelta', session, ord, chunk } as CoreEvent);

describe('runtime store (§11.4 — live output + per-run event log)', () => {
  beforeEach(reset);

  it('accumulates cliOutputDelta per (run, unit), keyed <run>:u<ord>', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(delta('run-1', 0, 'hello '));
    ingest(delta('run-1', 0, 'world'));
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 0)]).toBe('hello world');
  });

  it('keeps output for different units separate', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(delta('run-1', 0, 'A'));
    ingest(delta('run-1', 1, 'B'));
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 0)]).toBe('A');
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 1)]).toBe('B');
  });

  // The delta-relay spelling of the live-output frame (unitOutputDelta) folds into the SAME
  // per-(run, unit) buffer as cliOutputDelta — one buffer, whichever frame the daemon emits.
  it('accumulates unitOutputDelta into the same buffer as cliOutputDelta', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitOutputDelta', session: 'run-1', ord: 0, text: 'hello ' } as CoreEvent);
    ingest({ type: 'unitOutputDelta', session: 'run-1', ord: 0, text: 'relay' } as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 0)]).toBe('hello relay');
    // Interleaved spellings still append in arrival order.
    ingest(delta('run-1', 0, '!'));
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 0)]).toBe('hello relay!');
  });

  it('does not log unitOutputDelta frames (high-volume, stream-only)', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitOutputDelta', session: 'run-1', ord: 0, text: 'noise' } as CoreEvent);
    expect(useRuntimeStore.getState().logs['run-1']).toBeUndefined();
  });

  it('ignores a unitOutputDelta with no ord or no chunk', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitOutputDelta', session: 'run-1', text: 'x' } as CoreEvent);
    ingest({ type: 'unitOutputDelta', session: 'run-1', ord: 0 } as CoreEvent);
    expect(Object.keys(useRuntimeStore.getState().outputs)).toHaveLength(0);
  });

  it('logs lifecycle frames to the per-run log but NOT output deltas', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitDistributed', session: 'run-1', ord: 0, cli: 'claude' } as CoreEvent);
    ingest(delta('run-1', 0, 'noise'));
    const log = useRuntimeStore.getState().logs['run-1'] ?? [];
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ type: 'unitDistributed', ord: 0 });
    expect(log[0]?.detail).toContain('claude');
  });

  it('ignores heartbeats and run-less frames', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'heartbeat' } as CoreEvent);
    ingest({ type: 'repoRegistered', repoRef: 'r1' } as CoreEvent);
    expect(Object.keys(useRuntimeStore.getState().logs)).toHaveLength(0);
    expect(Object.keys(useRuntimeStore.getState().outputs)).toHaveLength(0);
  });

  it('summarizes stepFailed using the event detail field', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'stepFailed', session: 'run-1', ord: 0, attempt: 2, detail: 'timeout', failureKind: 'timeout' } as CoreEvent);
    const log = useRuntimeStore.getState().logs['run-1'] ?? [];
    expect(log[0]).toMatchObject({ type: 'stepFailed', detail: 'timeout', attempt: 2 });
  });

  it('summarizes crashRecoveryRedrive with attempt number', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'crashRecoveryRedrive', session: 'run-1', ord: 0, attempt: 3 } as CoreEvent);
    const log = useRuntimeStore.getState().logs['run-1'] ?? [];
    expect(log[0]).toMatchObject({ type: 'crashRecoveryRedrive', detail: 'attempt 3', attempt: 3 });
  });

  // hydrateOutputs: the late-join replay for `outputs`. /ws has no replay, so a page opened
  // after a unit started never saw the already-streamed text (the run-thread render gap) —
  // the persisted trail (GET /runs/:id/events) backfills it, per-key guarded against
  // double-counting frames the live socket already appended.
  describe('hydrateOutputs (persisted-trail backfill)', () => {
    const relay = (session: string, ord: number, text: string): CoreEvent =>
      ({ type: 'unitOutputDelta', session, ord, attempt: 0, text } as CoreEvent);

    // The replay reads unitOutputDelta only: core's event log never keeps a cliOutputDelta (src/event_log.rs:244), so
    // one there is not folded (wicked-crew#2057).
    it('folds persisted deltas into the per-(run, unit) buffers, unitOutputDelta only', () => {
      useRuntimeStore.getState().hydrateOutputs('run-1', [
        relay('run-1', 1, 'hello '),
        { type: 'unitDone', session: 'run-1', ord: 1 } as CoreEvent,
        relay('run-1', 2, 'world'),
        delta('run-1', 2, '!'),
      ]);
      expect(useRuntimeStore.getState().outputs[outputKey('run-1', 1)]).toBe('hello ');
      expect(useRuntimeStore.getState().outputs[outputKey('run-1', 2)]).toBe('world');
    });

    it('never touches a buffer a live frame already started (no double-count, live wins)', () => {
      useRuntimeStore.getState().ingest(relay('run-1', 2, 'live text'));
      useRuntimeStore.getState().hydrateOutputs('run-1', [
        relay('run-1', 1, 'replayed u1'),
        relay('run-1', 2, 'replayed u2'), // same delta the socket already delivered
      ]);
      const { outputs } = useRuntimeStore.getState();
      expect(outputs[outputKey('run-1', 2)]).toBe('live text');
      expect(outputs[outputKey('run-1', 1)]).toBe('replayed u1');
    });

    it('ignores other runs\' frames and non-delta frames', () => {
      useRuntimeStore.getState().hydrateOutputs('run-1', [
        relay('run-2', 1, 'someone else'),
        { type: 'unitExecuting', session: 'run-1', ord: 1 } as CoreEvent,
        relay('run-1', 1, 'mine'),
      ]);
      const { outputs } = useRuntimeStore.getState();
      expect(outputs[outputKey('run-1', 1)]).toBe('mine');
      expect(outputs[outputKey('run-2', 1)]).toBeUndefined();
    });

    it('caps a replayed buffer at the same limit as the live path', () => {
      useRuntimeStore.getState().hydrateOutputs('run-1', [
        relay('run-1', 1, 'HEAD-' + 'x'.repeat(250_000) + '-TAIL'),
      ]);
      const buf = useRuntimeStore.getState().outputs[outputKey('run-1', 1)] ?? '';
      expect(buf).toHaveLength(200_000);
      expect(buf.endsWith('-TAIL')).toBe(true);
      expect(buf).not.toContain('HEAD-');
    });
  });

  // The board's headline has to know whether the newest thing it knows about a run is a
  // structured frame or scraped text; deltas are not logged, so the store records their
  // arrival seq (DES-MERGE-001 §3.4(b) rule 1).
  it('records the arrival seq of the newest delta per run', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitExecuting', session: 'run-1', ord: 0 } as CoreEvent);
    ingest(delta('run-1', 0, 'x'));
    ingest({ type: 'unitExecuting', session: 'run-2', ord: 0 } as CoreEvent);
    const { deltaSeq, logs } = useRuntimeStore.getState();
    expect(deltaSeq['run-1']).toBeGreaterThan(logs['run-1']?.[0]?.seq ?? 0);
    expect(deltaSeq['run-2']).toBeUndefined();
    useRuntimeStore.getState().clear('run-1');
    expect(useRuntimeStore.getState().deltaSeq['run-1']).toBeUndefined();
  });

  // Slice 3 relays interactive's bus frames onto the SAME /ws stream inside an
  // `{type:'interactiveEvent', event}` envelope (§5.4). They are project-scoped, so they
  // are folded before the run guard, and read defensively across a seam this repo
  // does not own.
  describe('relayed interactive frames (§5.4)', () => {
    const posted = (payload: Record<string, unknown>): CoreEvent =>
      ({
        type: 'interactiveEvent',
        event: { event_type: 'wicked.interactive.status.posted', payload },
      } as CoreEvent);

    it('folds status.posted into per-project doc activity', () => {
      useRuntimeStore.getState().ingest(posted({
        project_id: 'p-1',
        document_id: 'launch-deck',
        message: 'Rewriting slide 3 — tightening the headline',
      }));
      expect(useRuntimeStore.getState().docActivity['p-1']).toMatchObject({
        docId: 'launch-deck',
        message: 'Rewriting slide 3 — tightening the headline',
      });
      expect(useRuntimeStore.getState().docActivity['p-1']?.at).toBeGreaterThan(0);
    });

    it('accepts the alternate field spellings and a doc-less status', () => {
      useRuntimeStore.getState().ingest({
        type: 'interactiveEvent',
        event: { type: 'wicked.interactive.status.posted', payload: { project: 'p-2', status: 'Learning the theme' } },
      } as CoreEvent);
      expect(useRuntimeStore.getState().docActivity['p-2']).toMatchObject({
        docId: null,
        message: 'Learning the theme',
      });
    });

    it('drops frames with no project, no message, or another event type', () => {
      const ingest = useRuntimeStore.getState().ingest;
      ingest(posted({ document_id: 'd', message: 'no project' }));
      ingest(posted({ project_id: 'p-3', message: '   ' }));
      ingest({ type: 'interactiveEvent', event: { event_type: 'wicked.interactive.doc.created', payload: { project_id: 'p-3' } } } as CoreEvent);
      ingest({ type: 'interactiveEvent' } as CoreEvent);
      ingest({ type: 'interactiveEvent', event: 'not an object' } as CoreEvent);
      expect(Object.keys(useRuntimeStore.getState().docActivity)).toHaveLength(0);
      // …and none of them landed in a run log either (they carry no run).
      expect(Object.keys(useRuntimeStore.getState().logs)).toHaveLength(0);
    });

    it('keeps only the newest status per project', () => {
      const ingest = useRuntimeStore.getState().ingest;
      ingest(posted({ project_id: 'p-4', message: 'first' }));
      ingest(posted({ project_id: 'p-4', message: 'second' }));
      expect(useRuntimeStore.getState().docActivity['p-4']?.message).toBe('second');
    });
  });

  it('clear() drops a run\'s output and log', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(delta('run-1', 0, 'x'));
    ingest({ type: 'unitDone', session: 'run-1', ord: 0 } as CoreEvent);
    useRuntimeStore.getState().clear('run-1');
    expect(useRuntimeStore.getState().outputs[outputKey('run-1', 0)]).toBeUndefined();
    expect(useRuntimeStore.getState().logs['run-1']).toBeUndefined();
  });

  it('records executor_type from unitPlanned events', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitPlanned', session: 'run-1', ord: 0, description: 'task', executor_type: 'agent' } as CoreEvent);
    ingest({ type: 'unitPlanned', session: 'run-1', ord: 1, description: 'cmd', executor_type: 'tool' } as CoreEvent);
    const { executorTypes } = useRuntimeStore.getState();
    expect(executorTypes['run-1:0']).toBe('agent');
    expect(executorTypes['run-1:1']).toBe('tool');
  });

  it('clear() drops executorTypes for the run', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'unitPlanned', session: 'run-1', ord: 0, description: 'task', executor_type: 'agent' } as CoreEvent);
    useRuntimeStore.getState().clear('run-1');
    expect(useRuntimeStore.getState().executorTypes['run-1:0']).toBeUndefined();
  });

  it('records terminalId from workerSessionStarted events keyed <run>:<cliKey>', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'workerSessionStarted', session: 'run-1', cliKey: 'claude', terminalId: 'tid-abc' } as CoreEvent);
    ingest({ type: 'workerSessionStarted', session: 'run-1', cliKey: 'codex', terminalId: 'tid-xyz' } as CoreEvent);
    const { terminalIds } = useRuntimeStore.getState();
    expect(terminalIds['run-1:claude']).toBe('tid-abc');
    expect(terminalIds['run-1:codex']).toBe('tid-xyz');
  });

  it('ignores workerSessionStarted without required fields', () => {
    const ingest = useRuntimeStore.getState().ingest;
    // missing terminalId
    ingest({ type: 'workerSessionStarted', session: 'run-1', cliKey: 'claude' } as CoreEvent);
    // missing cliKey
    ingest({ type: 'workerSessionStarted', session: 'run-1', terminalId: 'tid-abc' } as CoreEvent);
    expect(Object.keys(useRuntimeStore.getState().terminalIds)).toHaveLength(0);
  });

  it('clear() drops terminalIds for the run, preserving other runs', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'workerSessionStarted', session: 'run-1', cliKey: 'claude', terminalId: 'tid-1' } as CoreEvent);
    ingest({ type: 'workerSessionStarted', session: 'run-2', cliKey: 'claude', terminalId: 'tid-2' } as CoreEvent);
    useRuntimeStore.getState().clear('run-1');
    const { terminalIds } = useRuntimeStore.getState();
    expect(terminalIds['run-1:claude']).toBeUndefined();
    expect(terminalIds['run-2:claude']).toBe('tid-2');
  });
  // A seat that is polled and does not vote used to be invisible: the council simply reported a
  // smaller vote count, or degraded with one unusable sentence. These pin the frame that names it.
  const seatFailed = (session: string, ord: number, cli: string, extra: Record<string, unknown> = {}): CoreEvent =>
    ({ type: 'councilSeatFailed', session, ord, round: 1, cli, kind: 'spawn_failed', detail: 'No such file or directory', ...extra } as CoreEvent);

  it('accumulates councilSeatFailed onto the unit council status', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'councilConvened', session: 'run-1', ord: 0, clis: ['claude', 'codex', 'pi'] } as CoreEvent);
    ingest(seatFailed('run-1', 0, 'codex'));
    ingest(seatFailed('run-1', 0, 'pi', { kind: 'non_zero_exit', exitCode: 1, stderr: 'unknown flag --print' }));
    const status = useRuntimeStore.getState().councilStatus['run-1:0'];
    expect(status?.failedSeats).toHaveLength(2);
    expect(status?.failedSeats?.[0]).toMatchObject({ cli: 'codex', kind: 'spawn_failed' });
    // stderr is preferred over detail: it is what the seat itself said.
    expect(status?.failedSeats?.[1]).toMatchObject({ cli: 'pi', kind: 'non_zero_exit', exitCode: 1, why: 'unknown flag --print' });
    // The convened roster is not lost when a seat fails.
    expect(status?.clis).toEqual(['claude', 'codex', 'pi']);
  });

  it('keeps failed seats when the council later votes', () => {
    // The regression that matters: seats fail BEFORE the vote, and councilVoted replaces the
    // status object. Dropping them there would erase the quorum context at exactly the moment
    // the agreement percentage needs qualifying.
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'councilConvened', session: 'run-1', ord: 0, clis: ['claude', 'codex'] } as CoreEvent);
    ingest(seatFailed('run-1', 0, 'codex'));
    ingest({ type: 'councilVoted', session: 'run-1', ord: 0, agreementPct: 100, votes: 1 } as CoreEvent);
    const status = useRuntimeStore.getState().councilStatus['run-1:0'];
    expect(status?.state).toBe('voted');
    expect(status?.agreementPct).toBe(100);
    expect(status?.failedSeats).toHaveLength(1);
    expect(status?.failedSeats?.[0]?.cli).toBe('codex');
  });

  it('records a seat failure that arrives before any convened frame', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(seatFailed('run-1', 2, 'claude'));
    const status = useRuntimeStore.getState().councilStatus['run-1:2'];
    expect(status?.state).toBe('convened');
    expect(status?.failedSeats).toHaveLength(1);
  });

  it('logs councilSeatFailed with the seat, the branch and the reason on one line', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(seatFailed('run-1', 0, 'codex', { kind: 'non_zero_exit', exitCode: 2, stderr: 'boom\nsecond line' }));
    const log = useRuntimeStore.getState().logs['run-1'] ?? [];
    expect(log).toHaveLength(1);
    const detail = log[0]?.detail ?? '';
    expect(detail).toContain('codex');
    expect(detail).toContain('non_zero_exit');
    expect(detail).toContain('exit 2');
    expect(detail).toContain('boom');
    // Multi-line stderr must not break the one-line log.
    expect(detail).not.toContain('second line');
    expect(detail.split('\n')).toHaveLength(1);
  });

  it('strips carriage returns from a Windows seat so the log stays one clean line', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(seatFailed('run-1', 0, 'codex', { kind: 'non_zero_exit', stderr: 'boom\r\nsecond line' }));
    const detail = useRuntimeStore.getState().logs['run-1']?.[0]?.detail ?? '';
    // Splitting on '\n' alone would leave the '\r' behind and render it as a stray glyph.
    expect(detail).not.toContain('\r');
    expect(detail).toContain('boom');
    expect(detail).not.toContain('second line');
    // The reason kept on the frame is normalized too — the tooltip reads it directly.
    const seat = useRuntimeStore.getState().councilStatus['run-1:0']?.failedSeats?.[0];
    expect(seat?.why).toBe('boom\nsecond line');
  });

  it('marks a truncated reason so a cut-off message does not read as a complete one', () => {
    const ingest = useRuntimeStore.getState().ingest;
    ingest(seatFailed('run-1', 0, 'codex', { kind: 'non_zero_exit', stderr: 'x'.repeat(400) }));
    const detail = useRuntimeStore.getState().logs['run-1']?.[0]?.detail ?? '';
    expect(detail).toContain('…');
    expect(detail).toContain('x'.repeat(159));
    expect(detail).not.toContain('x'.repeat(161));
  });
});

// wicked-crew#2057: wicked-core sends each chunk of a seat's output twice, raw as `cliOutputDelta { session, ord, chunk }`
// (core src/event.rs:329, emitted in src/actor.rs Command::CliOutputDelta) and throttled as
// `unitOutputDelta { session, ord, attempt, text }` (src/event.rs:343, the same actor arm), and crew relays both on /ws,
// the copy first, each with its `relayAt` (crew src/api/server.ts onEngineEvent). The pair below is release's /ws tap of
// the t20 J8 run (16:30:11, quoted in wicked-crew#2057), with the relay time crew now adds.
describe('the raw copy of a seat\'s output (wicked-crew#2057)', () => {
  const RUN = 'run-j8';
  const OPENER = 'Reconnecting... waiting for network (Connection failed: ';
  const STEADY = 'error sending request)Reconnecting... waiting for network (Connection failed: ';
  const pair = (text: string, relayAt: number): CoreEvent[] => [
    { type: 'cliOutputDelta', chunk: text, ord: 3, session: RUN, relayAt } as unknown as CoreEvent,
    { type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text, relayAt } as unknown as CoreEvent,
  ];
  beforeEach(() => {
    reset();
    useRuntimeStore.setState({ deltaAt: {}, deltaOrd: {}, reconnectOpen: {}, deltaRelayAt: {} });
  });

  it('the live narration reads each chunk once, from its unitOutputDelta', () => {
    const ingest = useRuntimeStore.getState().ingest;
    for (const e of [...pair('Reading src/math.js. ', 1_000), ...pair('mean([]) divides by zero.', 1_600)]) ingest(e);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('Reading src/math.js. mean([]) divides by zero.');
  });

  // Core's throttle has no timer (core src/output_throttle.rs:90-99): a chunk inside its 500 ms window is held until the
  // next chunk or the fold, so only its raw copy has arrived while the seat pauses.
  it('the last held chunk of a burst shows while the seat pauses, once', () => {
    const ingest = useRuntimeStore.getState().ingest;
    for (const e of pair('Running the tests. ', 1_000)) ingest(e);
    ingest({ type: 'cliOutputDelta', chunk: 'Waiting on npm test (about 2 min).', ord: 3, session: RUN, relayAt: 1_200 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('Running the tests. Waiting on npm test (about 2 min).');
    // The next chunk past the window releases the held one with it: nothing shows twice.
    ingest({ type: 'cliOutputDelta', chunk: ' 12 passed.', ord: 3, session: RUN, relayAt: 121_000 } as unknown as CoreEvent);
    ingest({ type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: 'Waiting on npm test (about 2 min). 12 passed.', relayAt: 121_000 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('Running the tests. Waiting on npm test (about 2 min). 12 passed.');
  });

  // A cancel sends the run's last raw text as cliOutputDelta only and drops the throttle (core src/actor.rs, CancelRun).
  it('a cancelled run shows its final text', () => {
    const ingest = useRuntimeStore.getState().ingest;
    for (const e of pair('Editing src/math.js. ', 1_000)) ingest(e);
    ingest({ type: 'cliOutputDelta', chunk: 'Stopped: the run was cancelled.', ord: 3, session: RUN, relayAt: 1_300 } as unknown as CoreEvent);
    ingest({ type: 'runCancelled', session: RUN, relayAt: 1_400 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('Editing src/math.js. Stopped: the run was cancelled.');
  });

  // A page opened mid-run: the replay (the event log keeps only unitOutputDelta), then the live stream. Its first
  // release carries a chunk held before the page joined (whose raw copy it never saw), then a chunk is held again.
  it('a run that switches from replay to live shows no chunk twice and drops none', () => {
    useRuntimeStore.getState().hydrateOutputs(RUN, [
      { type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: 'A. ', ts: 1_000, seq: 10 } as unknown as CoreEvent,
      { type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: 'B. ', ts: 2_000, seq: 11 } as unknown as CoreEvent,
    ]);
    const ingest = useRuntimeStore.getState().ingest;
    ingest({ type: 'cliOutputDelta', chunk: 'D. ', ord: 3, session: RUN, relayAt: 3_000 } as unknown as CoreEvent);
    ingest({ type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: 'C. D. ', relayAt: 3_000 } as unknown as CoreEvent);
    ingest({ type: 'cliOutputDelta', chunk: 'E.', ord: 3, session: RUN, relayAt: 3_100 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('A. B. C. D. E.');
  });

  it('a copy of a reconnect line moves no clock and keeps the open line', () => {
    const ingest = useRuntimeStore.getState().ingest;
    for (const e of pair('Reading src/math.js.', 1_000)) ingest(e);
    for (const e of [...pair(OPENER, 61_000), ...pair(STEADY, 124_000), ...pair(STEADY, 187_000)]) ingest(e);
    const s = useRuntimeStore.getState();
    expect(s.deltaRelayAt[RUN], 'a copy moved the relay clock').toBe(1_000);
    expect(s.reconnectOpen[RUN]).toBe(OPENER);
  });

  it('a raw copy alone moves no liveness field: clock, step, relay time or open reconnect line', () => {
    useRuntimeStore.setState({ deltaAt: { [RUN]: 5 }, deltaOrd: { [RUN]: 2 }, deltaRelayAt: { [RUN]: 7 }, reconnectOpen: { [RUN]: OPENER } });
    useRuntimeStore.getState().ingest({ type: 'cliOutputDelta', chunk: 'real words', ord: 3, session: RUN, relayAt: 9_000 } as unknown as CoreEvent);
    const s = useRuntimeStore.getState();
    expect([s.deltaAt[RUN], s.deltaOrd[RUN], s.deltaRelayAt[RUN], s.reconnectOpen[RUN]]).toEqual([5, 2, 7, OPENER]);
    expect(s.outputs[outputKey(RUN, 3)]).toBe('real words');
  });

  // Core cuts one flush into 2 KiB pieces (core src/output_throttle.rs `pieces`). A page that joined while a chunk was
  // held sees a big raw chunk, then a release of the held text plus that chunk, in pieces.
  it('a release cut into pieces after the page joined mid-hold shows the held text and the raw chunk once each', () => {
    const ingest = useRuntimeStore.getState().ingest;
    const held = 'h'.repeat(1_000);
    const big = Array.from({ length: 2_500 }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
    ingest({ type: 'cliOutputDelta', chunk: big, ord: 3, session: RUN, relayAt: 2_000 } as unknown as CoreEvent);
    const release = held + big;
    ingest({ type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: release.slice(0, 2_048), relayAt: 2_000 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe(release);
    ingest({ type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text: release.slice(2_048), relayAt: 2_000 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe(release);
  });

  // Core throttles per attempt: a step handed out again starts a new raw stream for the same step.
  it('a step reassigned while its old attempt had a held chunk shows both attempts\' text once', () => {
    const ingest = useRuntimeStore.getState().ingest;
    for (const e of pair('Old seat starts. ', 1_000)) ingest(e);
    ingest({ type: 'cliOutputDelta', chunk: 'old seat held line. ', ord: 3, session: RUN, relayAt: 1_100 } as unknown as CoreEvent);
    ingest({ type: 'unitReassigned', session: RUN, ord: 3, relayAt: 2_000 } as unknown as CoreEvent);
    ingest({ type: 'unitDispatched', session: RUN, ord: 3, attempt: 1, relayAt: 2_000 } as unknown as CoreEvent);
    ingest({ type: 'cliOutputDelta', chunk: 'New seat starts.', ord: 3, session: RUN, relayAt: 3_000 } as unknown as CoreEvent);
    ingest({ type: 'unitOutputDelta', attempt: 1, ord: 3, session: RUN, text: 'New seat starts.', relayAt: 3_000 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe('Old seat starts. old seat held line. New seat starts.');
  });

  // Core bounds one flush: past 16 KiB it keeps the head and tail around a `[… N bytes elided …]` marker, then cuts it
  // into 2 KiB pieces on char boundaries (core src/output_throttle.rs:128 `pieces`, :153 `elide_to`). This is that
  // writer on bytes. One raw chunk past 16 KiB (a seat printing a whole file) is released elided.
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const coreFlush = (text: string): string[] => {
    let b = enc.encode(text);
    if (b.length > 16_384) {
      const keep = (16_384 - 64) / 2;
      b = enc.encode(`${dec.decode(b.subarray(0, keep))}\n[… ${b.length - 2 * keep} bytes elided …]\n${dec.decode(b.subarray(b.length - keep))}`);
    }
    const out: string[] = [];
    while (b.length > 0) {
      let cut = Math.min(2_048, b.length);
      while (cut < b.length && (b[cut]! & 0xc0) === 0x80) cut -= 1;
      out.push(dec.decode(b.subarray(0, cut)));
      b = b.subarray(cut);
    }
    return out;
  };

  it('an elided release of a raw chunk past 16 KiB shows the chunk once, and its raw text does not pile up', () => {
    const ingest = useRuntimeStore.getState().ingest;
    const file = Array.from({ length: 2_000 }, (_, i) => `line-${String(i).padStart(4, '0')}\n`).join('');
    ingest({ type: 'cliOutputDelta', chunk: file, ord: 3, session: RUN, relayAt: 1_000 } as unknown as CoreEvent);
    const pieces = coreFlush(file);
    expect(pieces.join('')).toContain('bytes elided');
    for (const text of pieces) ingest({ type: 'unitOutputDelta', attempt: 0, ord: 3, session: RUN, text, relayAt: 1_000 } as unknown as CoreEvent);
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)], 'the elided release showed again').toBe(file);
    expect(useRuntimeStore.getState().rawPending[outputKey(RUN, 3)] ?? '').toBe('');
    // The seat goes on: each later chunk is released at once.
    let shown = file;
    for (let i = 0; i < 50; i++) {
      const line = `next-${i} ${'x'.repeat(2_000)}\n`;
      shown += line;
      for (const e of pair(line, 2_000 + i * 600)) ingest(e);
    }
    expect(useRuntimeStore.getState().rawPending[outputKey(RUN, 3)] ?? '', 'raw text no release covers piled up').toBe('');
    expect(useRuntimeStore.getState().outputs[outputKey(RUN, 3)]).toBe(shown);
  });
});
