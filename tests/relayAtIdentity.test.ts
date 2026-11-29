// wicked-studio#1522 review (R-B on #1523): crew's relay stamp is not part of an emission's identity.
//
// The live `/ws` copy of an emission and the recorded copy (`GET /runs/:id/events`) are matched by content, setting
// aside the fields only one copy carries. The recorded copy adds the event log's `ts`/`seq`. Since wicked-crew#2031 the
// live copy adds `relayAt` (packages/crew/src/api/server.ts:2300-2301 sends `{ ...frame, relayAt }`), and the durable
// copy never has it. Counted as content, it made every live frame unmatchable. A page that heard `resumed` live, missed
// the completion while disconnected, then reloaded the trail held `[…, resumed, sessionCompleted, resumed]` and read
// the finished run as executing. The plan-gate reader and the plugin feed match the same way.
//
// The recorded frames below are crew's own trail (the fixtures); each live copy is that frame as crew relays it.
import { beforeEach, describe, expect, it } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';
import { useRunEventStore } from '../src/store/events.js';
import { pastPlanOnLog } from '../src/board/jobStream.js';
import { RunEventFeed, type EventsBatch } from '../src/editors/runEvents.js';
import crewFix from './fixtures/runEvents-crew-fix.json';
import certLog from './fixtures/j6-t17-past-plan-1485.json';

type Row = Record<string, unknown>;
const TRAIL = crewFix as unknown as Row[];
const CERT = certLog as unknown as { runId: string; events: Row[] };

/** The live copy crew relays: the emission without the log's `ts`/`seq`, plus crew's relay time. */
const relayed = (recorded: Row, relayAt: number): CoreEvent => {
  const rest: Row = { ...recorded };
  delete rest['ts'];
  delete rest['seq'];
  return { ...rest, relayAt } as unknown as CoreEvent;
};

describe('relayAt is not part of an emission (the live and recorded copies still match)', () => {
  beforeEach(() => useRunEventStore.setState({ byRun: {} }));

  it('reload after a missed completion: the live resumed and its recorded copy merge to one, and the trail ends completed', () => {
    const run = String(TRAIL[0]!['session']);
    const done = TRAIL.findIndex((e) => e['type'] === 'sessionCompleted');
    const lastResumed = TRAIL.slice(0, done).map((e) => e['type']).lastIndexOf('resumed');
    expect(lastResumed).toBeGreaterThan(-1);
    // The page heard the last `resumed` live, then the socket dropped through the completion.
    useRunEventStore.getState().ingest(relayed(TRAIL[lastResumed]!, 1_793_000_000_000));
    useRunEventStore.getState().hydrate(run, TRAIL as unknown as CoreEvent[]);
    const log = useRunEventStore.getState().byRun[run] ?? [];
    expect(log.filter((e) => e.type === 'resumed')).toHaveLength(TRAIL.filter((e) => e['type'] === 'resumed').length);
    expect(log[log.length - 1]!.type).toBe('sessionCompleted');
  });

  it('a lagging live copy of the plan gate, stamped by crew, is not a newer gate', () => {
    const gate = CERT.events.find((e) => e['type'] === 'awaitingHuman' && e['gateKind'] === 'plan_approval')!;
    expect(pastPlanOnLog(CERT.events)).toBe(true);
    expect(pastPlanOnLog([...CERT.events, relayed(gate, 1_793_000_000_000) as unknown as Row])).toBe(true);
  });

  it('the plugin feed: a recorded frame that raced the replay is not delivered again when its live copy arrives', async () => {
    const recent = TRAIL.filter((e) => e['type'] === 'unitExecuting').slice(-1).map((e): Row => ({ ...e, ts: 10_000 }));
    const run = String(recent[0]!['session']);
    const batches: EventsBatch[] = [];
    let push: (e: CoreEvent) => void = () => undefined;
    const feed = new RunEventFeed({
      runId: run,
      granted: ['wicked.run.unit.started'],
      history: () => Promise.resolve(recent as unknown as CoreEvent[]),
      live: (on) => { push = on; return () => { push = () => undefined; }; },
      deliver: (b) => batches.push(b),
      now: () => 10_500,
    });
    feed.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(batches.filter((b) => b.replay).flatMap((b) => b.rows)).toHaveLength(1);
    push(relayed(recent[0]!, 10_400));
    expect(batches.filter((b) => !b.replay)).toHaveLength(0);
    feed.stop();
  });
});
