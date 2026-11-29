// wicked-studio#1522 (DES-2007b half 2): the live override judges on the server's clock only.
//
// Crew's `/system` says a run is quiet or stalled; a live frame crew relayed AFTER its evidence overrides that, so the
// page reads Working before the next poll. That comparison used two browser arrival times: when the frame reached this
// page and when `/system` did (minus its `quietForMs`). A last real delta that reached the page a second late (a busy
// socket) beat crew's evidence for the whole silence, and the run read Working forever (the review probe on studio#1520).
//
// Crew now stamps every live frame with its relay time, `relayAt`, the same instant its stall watchdog records, so
// `/system`'s `lastEventAt` is exactly the `relayAt` of the frame that was the evidence (wicked-crew#2031:
// packages/crew/src/api/server.ts:2300-2301 writes `{ ...frame, relayAt }` and :2378 hands the watchdog the same value).
// The frames below are that shape. `/system`'s row is the writer's shape (runLiveness), normalized as the client does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { CoreEvent } from '../src/api/types.js';
import { normalizeSnapshot, type SystemRun } from '../src/api/system.js';
import { useRuntimeStore } from '../src/store/runtime.js';
import { useRunEventStore } from '../src/store/events.js';
import { useSystemStore, resetSystemStore } from '../src/store/systemSnapshot.js';
import { useRowSilence } from '../src/hooks/useCrewSilence.js';
import { makeUnit, makeView } from './factories.js';

const T0 = 1_793_000_000_000;
const MIN = 60_000;

const view = () => makeView({ id: 'r1', status: 'executing' as never, unit_ix: 1 } as never, [
  makeUnit({ id: 'r1:fix', session_id: 'r1', ord: 1, stage: 'build', status: 'distributed', assigned_cli: 'codex' }),
]);

/** Crew's `/system` run row: stalled since its last evidence, `checkedAt` on the server's clock. */
const crewRun = (lastEventAt: number, checkedAt: number): SystemRun =>
  normalizeSnapshot({ runs: [{
    runId: 'r1', title: 'Fix the invoice total', status: 'executing', liveness: checkedAt - lastEventAt >= 15 * MIN ? 'stalled' : 'quiet',
    reason: 'quiet', phase: 'fix', unitOrd: 1, seat: 'codex', lastEventAt: new Date(lastEventAt).toISOString(), evidence: 'relay',
    quietForMs: checkedAt - lastEventAt, quietAfterMs: 5 * MIN, stallAfterMs: 15 * MIN, createdAt: new Date(T0 - 10 * MIN).toISOString(),
  }] }).runs[0]!;
/** The `/system` answer reaching this page at `arrivedAt` (the browser's clock). */
const crewSays = (run: SystemRun, arrivedAt: number): void => {
  useSystemStore.setState({ mode: 'system', snapshot: { ...normalizeSnapshot({}), runs: [run] }, snapshotAt: arrivedAt });
};
/** A live frame as crew relays it: `relayAt` is crew's clock; the page receives it at whatever browser time is set. */
const delta = (text: string, relayAt?: number): CoreEvent =>
  ({ type: 'unitOutputDelta', session: 'r1', ord: 1, attempt: 0, text, ...(relayAt !== undefined ? { relayAt } : {}) }) as unknown as CoreEvent;
const toolDone = (relayAt: number): CoreEvent =>
  ({ type: 'toolActivity', session: 'r1', ord: 1, attempt: 0, cli: 'codex', id: 'call-1', state: 'finished', kind: 'run', tool: 'Bash', target: 'npm test', ok: true, relayAt }) as unknown as CoreEvent;

const words = (now: number): string | null => {
  const silentOf = renderHook(() => useRowSilence(now)).result.current;
  return silentOf(view());
};

afterEach(() => {
  vi.useRealTimers();
  useRuntimeStore.getState().clear('r1');
  useRunEventStore.setState({ byRun: {} });
  resetSystemStore();
});

describe('the live override compares server times only (wicked-studio#1522)', () => {
  it('the review probe: the last real delta reaches the page 1 s late and /system within 20 ms; the run still reads silent', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Crew relayed the seat's last real output at T0 and counted it: its evidence is T0.
    vi.setSystemTime(T0 + 1_000); // a busy socket: the page receives it a second later
    useRuntimeStore.getState().ingest(delta('the last real line', T0));
    // Six minutes on, crew answers quiet; the answer takes 20 ms to arrive.
    const checkedAt = T0 + 6 * MIN;
    crewSays(crewRun(T0, checkedAt), checkedAt + 20);
    const now = checkedAt + 30_000;
    vi.setSystemTime(now);
    expect(words(now)).toBe('No output for 6 min');
    // Ten minutes later still: the late arrival never turns the silence into Working.
    const later = T0 + 16 * MIN;
    crewSays(crewRun(T0, later), later + 20);
    vi.setSystemTime(later + 1_000);
    expect(words(later + 1_000)).toBe('No output for 16 min');
  });

  it('the same through the log: a late-arriving activity frame crew already counted does not override it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0 + 1_500);
    useRuntimeStore.getState().ingest(toolDone(T0));
    const checkedAt = T0 + 6 * MIN;
    crewSays(crewRun(T0, checkedAt), checkedAt + 20);
    vi.setSystemTime(checkedAt + 30_000);
    expect(words(checkedAt + 30_000)).toBe('No output for 6 min');
  });

  it('output crew relayed after its evidence reads Working at once, before the next poll', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const checkedAt = T0 + 6 * MIN;
    crewSays(crewRun(T0, checkedAt), checkedAt + 20);
    vi.setSystemTime(checkedAt + 10_000);
    useRuntimeStore.getState().ingest(delta('back at it', checkedAt + 9_000));
    expect(words(checkedAt + 10_000)).toBeNull();
  });

  it('a reconnect line crew relayed after its evidence is not output: still silent', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const checkedAt = T0 + 6 * MIN;
    crewSays(crewRun(T0, checkedAt), checkedAt + 20);
    vi.setSystemTime(checkedAt + 10_000);
    useRuntimeStore.getState().ingest(delta('Reconnecting... waiting for network (Connection failed: ', checkedAt + 9_000));
    expect(words(checkedAt + 10_000)).toBe('No output for 6 min');
  });

  it('a live frame with no relay time (an older crew) never overrides crew’s word', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const checkedAt = T0 + 6 * MIN;
    crewSays(crewRun(T0, checkedAt), checkedAt + 20);
    vi.setSystemTime(checkedAt + 10_000);
    useRuntimeStore.getState().ingest(delta('output with no stamp'));
    expect(words(checkedAt + 10_000)).toBe('No output for 6 min');
  });
});
