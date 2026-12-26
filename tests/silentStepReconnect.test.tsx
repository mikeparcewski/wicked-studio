// wicked-crew#2007, the studio half: a seat's reconnect line is not output (J8 clause 2).
//
// Release's J8 run 88b9df77 lost its model gateway mid-turn and codex printed "Reconnecting... waiting for network
// (Connection failed: error sending request)" about once a minute, cut across `unitOutputDelta` frames. Crew now keeps
// those frames off its clock and says `reconnecting: true` on `/system`; this page counted them as output, so its own
// clock, and a live delta newer than crew's evidence, kept the run reading "Working". The frames are the recorded ones
// (fixture `_source`), the same file crew's tests read.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CoreEvent } from '../src/api/types.js';
import type { SystemRun } from '../src/api/system.js';
import { readReconnectNoise } from '../src/board/heartbeatFrame.js';
import { crewSilence, lastActivityAt, silentStep, silentWords, snapshotSilence } from '../src/board/silentStep.js';
import { SilentStepCard } from '../src/components/session/SilentStepCard.js';
import { outputKey, useRuntimeStore } from '../src/store/runtime.js';
import { makeUnit, makeView } from './factories.js';

interface Delta { attempt: number; ord: number; seq: number; session: string; text: string; ts: number; type: 'unitOutputDelta' }
const FX = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'reconnect-frames-2026-11-28.json'), 'utf8'),
) as Record<'codexJ8' | 'codexChat' | 'claude' | 'opencode' | 'pi', Delta[]>;
const bySeq = (list: Delta[], seq: number): Delta => {
  const d = list.find((f) => f.seq === seq);
  if (d === undefined) throw new Error(`fixture has no seq ${seq}`);
  return d;
};
const J8 = FX.codexJ8;
const RUN = J8[0]!.session;
const LINE = 'Reconnecting... waiting for network (Connection failed: error sending request)';
const NOISE_SEQS = [4977, 4981, 4986, 4992, 4997, 5002, 5007, 5012];
const MIN = 60_000;
const asEvent = (d: Delta, over: Partial<Delta> = {}): CoreEvent => ({ ...d, ...over }) as unknown as CoreEvent;
/** The quiet seat's 15 s heartbeat between output frames. */
const beat = (ts: number): CoreEvent => ({ type: 'toolActivity', session: RUN, ord: 2, kind: 'working', state: 'working', tool: 'codex', ts }) as unknown as CoreEvent;

/** The J8 log: unit 2 dispatched, its last real output, then the reconnect frames with the heartbeats between. */
function j8Log(): { events: CoreEvent[]; realAt: number } {
  const first = bySeq(J8, 4977);
  const realAt = first.ts - 60_000;
  const events: CoreEvent[] = [
    { type: 'unitDispatched', session: RUN, ord: 2, ts: realAt - 15_000 } as unknown as CoreEvent,
    asEvent(bySeq(J8, 4938), { ord: 2, ts: realAt }),
  ];
  for (const s of NOISE_SEQS) {
    const d = bySeq(J8, s);
    events.push(beat(d.ts - 15_000), asEvent(d));
  }
  return { events, realAt };
}

const view = () => makeView({ id: RUN, status: 'executing' as never, unit_ix: 1 } as never, [
  makeUnit({ id: `${RUN}:scope`, session_id: RUN, ord: 1, stage: 'recon', status: 'done', assigned_cli: 'claude' }),
  makeUnit({ id: `${RUN}:triage`, session_id: RUN, ord: 2, stage: 'recon', status: 'distributed', assigned_cli: 'codex' }),
]);

const crewRun = (over: Partial<SystemRun> = {}): SystemRun => ({
  runId: RUN, title: 'mean([]) throws', liveness: 'quiet', quietForMs: 6 * MIN, phase: 'triage', seat: 'codex',
  lastEventAt: null, reason: null, gateOrd: null, atGate: false, reconnecting: true, ...over,
});

describe('the reconnect classifier, mirrored from crew (wicked-crew#2007)', () => {
  it('reads the recorded frames as crew does: the cut line is noise, real and mixed frames are output', () => {
    let open: string | undefined;
    for (const s of NOISE_SEQS) {
      const r = readReconnectNoise(bySeq(J8, s).text, open);
      expect(r).not.toBeNull();
      open = r?.open;
    }
    expect(readReconnectNoise(bySeq(J8, 4981).text, 'Reconnecting... waiting for network (Connection failed: ')?.line).toBe(LINE);
    expect(readReconnectNoise(bySeq(FX.codexChat, 11402).text, open)).toEqual({ open: 'Reconnecting... ', line: LINE });
    expect(readReconnectNoise(bySeq(FX.codexChat, 11403).text, 'Reconnecting... ')).toBeNull();
    expect(readReconnectNoise(bySeq(J8, 5026).text, open)).toBeNull();
    for (const d of [...FX.claude, ...FX.opencode, ...FX.pi, bySeq(J8, 5028)]) expect(readReconnectNoise(d.text, undefined)).toBeNull();
    expect(readReconnectNoise('done)', undefined)).toBeNull();
  });
});

describe('the run page keeps reconnect lines off its clocks (wicked-crew#2007)', () => {
  beforeEach(() => useRuntimeStore.getState().clear(RUN));
  afterEach(() => vi.useRealTimers());

  it('the event log: the last activity is the last real frame, so the step reads silent', () => {
    const { events, realAt } = j8Log();
    expect(lastActivityAt(events)).toBe(realAt);
    const last = bySeq(J8, 5012).ts;
    expect(silentStep(view(), events, last + 30_000)).toEqual({ minutes: Math.floor((last + 30_000 - realAt) / MIN), ord: 2, cli: 'codex' });
    // The first real frame after the outage is activity again.
    expect(lastActivityAt([...events, asEvent(bySeq(J8, 5028))])).toBe(bySeq(J8, 5028).ts);
  });

  it('the live stream: a reconnect delta shows but moves no clock, so it cannot override crew’s quiet verdict', () => {
    vi.useFakeTimers();
    const { events, realAt } = j8Log();
    vi.setSystemTime(realAt);
    // Each live frame carries crew's relay time (wicked-studio#1522, wicked-crew#2031); here the recorded capture time.
    const relayed = (e: CoreEvent): CoreEvent => ({ ...e, relayAt: (e as unknown as { ts: number }).ts }) as unknown as CoreEvent;
    useRuntimeStore.getState().ingest(relayed(events[1]!));
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(realAt);
    for (const s of NOISE_SEQS) {
      const d = bySeq(J8, s);
      vi.setSystemTime(d.ts);
      useRuntimeStore.getState().ingest(relayed(asEvent(d)));
    }
    const st = useRuntimeStore.getState();
    expect(st.deltaAt[RUN]).toBe(realAt);
    expect(st.outputs[outputKey(RUN, 2)]).toContain(LINE); // still shown
    // Crew read the run quiet 6 min after its last real frame; no live delta since is newer than that on crew's clock.
    expect(st.deltaRelayAt[RUN]).toBe(realAt);
    const snapshotAt = realAt + 6 * MIN;
    const verdict = crewSilence(crewRun({ lastEventAt: realAt }), { snapshotAt, now: snapshotAt + 30_000, liveAt: st.deltaRelayAt[RUN] ?? null, createdAt: null, gatewayDown: true });
    expect(verdict).toEqual({ minutes: 6, ord: null, cli: null, reconnecting: true, gatewayDown: true });
    // The real frame after the outage moves the clock again.
    vi.setSystemTime(bySeq(J8, 5028).ts);
    useRuntimeStore.getState().ingest(asEvent(bySeq(J8, 5028)));
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(bySeq(J8, 5028).ts);
  });

  it('the replayed trail: hydrating the recorded frames stamps the last real frame, not the last reconnect line', () => {
    const { events, realAt } = j8Log();
    useRuntimeStore.getState().hydrateOutputs(RUN, events);
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(realAt);
  });

  it('a reassignment ends the open reconnect text, as in crew: the next seat’s reconnect lines move no clock', () => {
    vi.useFakeTimers();
    const opener = bySeq(J8, 4977);
    const reassigned = { type: 'unitReassigned', session: RUN, ord: 2, ts: opener.ts + 30_000 } as unknown as CoreEvent;
    const next = NOISE_SEQS.map((s, i) => asEvent(bySeq(J8, s), { ts: opener.ts + (i + 1) * MIN }));
    const { events, realAt } = j8Log();
    const st = useRuntimeStore.getState();
    vi.setSystemTime(realAt);
    st.ingest(events[1]!);
    for (const e of [asEvent(opener), reassigned, ...next]) {
      vi.setSystemTime((e as unknown as { ts: number }).ts);
      useRuntimeStore.getState().ingest(e);
    }
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(realAt);
    // The same log, read whole: the last activity is the reassignment, never a later reconnect line.
    expect(lastActivityAt([events[0]!, events[1]!, asEvent(opener), reassigned, ...next])).toBe(opener.ts + 30_000);
  });

  it('a hydrate that ends mid-line hands its open text to the live stream that follows it', () => {
    vi.useFakeTimers();
    const { events, realAt } = j8Log();
    // The chat run's recorded frames: 11402 ends cut inside the opener ("Reconnecting... "), and 11403 goes on with the
    // rest of it. Without the trail's open text, 11403's start ("waiting for network (Connection failed: …)") cannot be
    // resynchronised (its "(" is not a line's tail), so it would read as output. 11403 is cut before its real output.
    const chat = (s: number, over: Partial<Delta> = {}) => asEvent(bySeq(FX.codexChat, s), { session: RUN, ord: 2, ...over });
    useRuntimeStore.getState().hydrateOutputs(RUN, [events[0]!, events[1]!, chat(11388), chat(11392), chat(11402)]);
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(realAt);
    const t11403 = bySeq(FX.codexChat, 11403).text;
    const live = chat(11403, { text: t11403.slice(0, t11403.indexOf(')') + 1) });
    vi.setSystemTime(bySeq(FX.codexChat, 11403).ts);
    useRuntimeStore.getState().ingest(live);
    expect(useRuntimeStore.getState().deltaAt[RUN]).toBe(realAt);
  });
});

describe('the silent line says why (wicked-crew#2007)', () => {
  it('names the reconnect and a down gateway; without crew’s word it reads as before', () => {
    const s = silentStep(view(), [], Date.now(), { crew: { minutes: 6, ord: null, cli: null, reconnecting: true, gatewayDown: true } })!;
    expect(s).toEqual({ minutes: 6, ord: 2, cli: 'codex', reconnecting: true, gatewayDown: true });
    expect(silentWords(s)).toBe('No output for 6 min · reconnecting');
    expect(silentWords(s, { bare: true })).toBe('No output for 6 min');
    expect(silentWords({ minutes: 6, ord: 2, cli: 'codex' })).toBe('No output for 6 min');
    expect(snapshotSilence(crewRun({ quietForMs: 7 * MIN }))).toEqual({ minutes: 7, ord: null, cli: null, reconnecting: true });
    expect(snapshotSilence(crewRun({ quietForMs: 7 * MIN, reconnecting: false }))).toEqual({ minutes: 7, ord: null, cli: null });
    // Crew's word only rides a silence: a working run is not called reconnecting.
    expect(crewSilence(crewRun({ liveness: 'working' }), { snapshotAt: 0, now: 1, liveAt: null, createdAt: null, gatewayDown: true })).toBeNull();
  });

  it('the card names the helper, the step and the cause, and does not call it a slow turn', () => {
    render(<SilentStepCard view={view()} silent={{ minutes: 6, ord: 2, cli: 'codex', reconnecting: true, gatewayDown: true }} name={() => 'Codex'} />);
    expect(screen.getByTestId('silent-step-headline').textContent).toBe('No output for 6 min from Codex on Triage: Codex is reconnecting to its model');
    expect(screen.getByTestId('silent-step-why').textContent).toBe('It keeps retrying, so this is not a slow turn. The model gateway is down: Nerve Center shows it. If it stays silent, the job’s watchdog may restart the step on its own, with another helper if it can, or ask you, depending on your settings.');
  });
});
