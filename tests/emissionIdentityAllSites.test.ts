// wicked-studio#1523 (R-G ruling, option A): one identity for an emission at every place a live copy meets a
// recorded one. The Desk's stream (`src/store/deskStream.ts`) kept its own key, which dropped only `seq`/`ts`, so with
// wicked-crew#2031 a live frame (`{ ...frame, relayAt }`, crew server.ts:2300-2301) never matched its backfilled copy
// and the Desk showed one emission twice.
//
// Recorded frames are crew's trail (the fixtures); each live copy is that frame as crew relays it.
import { beforeEach, describe, expect, it } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';
import { resetDeskStream, useDeskStream } from '../src/store/deskStream.js';
import { useRunEventStore } from '../src/store/events.js';
import { emissionPrint } from '../src/api/emission.js';
import crewFix from './fixtures/runEvents-crew-fix.json';
import retryLog from './fixtures/j6-t17-step-retry-1489.json';

type Row = Record<string, unknown>;
const TRAIL = crewFix as unknown as Row[];
const RETRY = retryLog as unknown as { runId: string; events: Row[] };

/** The live copy crew relays: the emission without what only the trail stamps, plus crew's relay time. */
const relayed = (recorded: Row, relayAt: number): CoreEvent => {
  const rest: Row = { ...recorded };
  for (const k of ['ts', 'seq', 'daemon']) delete rest[k];
  return { ...rest, relayAt } as unknown as CoreEvent;
};
const desk = () => useDeskStream.getState();

describe('the Desk stream: a live frame and its backfilled copy show once', () => {
  beforeEach(() => resetDeskStream());

  it('a frame relayed live (with relayAt), then read in the backfill, is one Desk entry', () => {
    const done = TRAIL.find((e) => e['type'] === 'unitDone')!;
    desk().ingest(relayed(done, 1_793_000_000_000));
    desk().backfill([done as unknown as CoreEvent]);
    expect(desk().items.filter((i) => i.type === 'unitDone')).toHaveLength(1);
  });

  it('control: the same frame with no relay stamp is one Desk entry too', () => {
    const done = TRAIL.find((e) => e['type'] === 'unitDone')!;
    const live: Row = { ...done };
    delete live['ts'];
    delete live['seq'];
    desk().ingest(live as unknown as CoreEvent);
    desk().backfill([done as unknown as CoreEvent]);
    expect(desk().items.filter((i) => i.type === 'unitDone')).toHaveLength(1);
  });

  it('over-merging guard: two genuinely different frames stay two entries', () => {
    const [a, b] = TRAIL.filter((e) => e['type'] === 'unitDone' && e['ord'] !== undefined).filter((e, i, all) => all.findIndex((x) => x['ord'] === e['ord']) === i);
    expect(a!['ord']).not.toBe(b!['ord']);
    desk().ingest(relayed(a!, 1_793_000_000_000));
    desk().backfill([b as unknown as CoreEvent]);
    expect(desk().items.filter((i) => i.type === 'unitDone')).toHaveLength(2);
  });
});

describe('the store merge: a replayed watchdog frame and its live copy fold to one', () => {
  beforeEach(() => useRunEventStore.setState({ byRun: {} }));

  it('crew’s recorded workerStalled (daemon: true, its own ts/seq) and the live frame are one entry', () => {
    const stalled = RETRY.events.find((e) => e['type'] === 'workerStalled' && e['daemon'] === true)!;
    useRunEventStore.getState().ingest(relayed(stalled, 1_793_000_000_000));
    useRunEventStore.getState().hydrate(RETRY.runId, RETRY.events as unknown as CoreEvent[]);
    const log = useRunEventStore.getState().byRun[RETRY.runId] ?? [];
    expect(log.filter((e) => e.type === 'workerStalled')).toHaveLength(RETRY.events.filter((e) => e['type'] === 'workerStalled').length);
  });
});

describe('emissionPrint: content identity, at any depth', () => {
  it('nested key order does not change it; a nested value does', () => {
    const one = { type: 'repoChecksEvaluated', session: 's', checks: { lint: { ok: true, ms: 3 }, test: { ok: false, ms: 9 } } };
    const reordered = { checks: { test: { ms: 9, ok: false }, lint: { ms: 3, ok: true } }, session: 's', type: 'repoChecksEvaluated' };
    const other = { ...one, checks: { ...one.checks, test: { ok: true, ms: 9 } } };
    expect(emissionPrint(reordered)).toBe(emissionPrint(one));
    expect(emissionPrint(other)).not.toBe(emissionPrint(one));
  });
});
