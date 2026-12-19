// wicked-crew#2293 (J-CONTROL.03 / J-TROUBLE.02, "a stalled run shows stalled"): the model gateway goes away while a
// helper is mid-step. The engine fails the step after 1 to 4 minutes (60 s to 237 s seen live), inside crew's 5/15-min silence clock, so the page said
// "Working" for the whole window while Nerve Center said "Model gateway: down". Crew now reads such a run `stalled` at
// once with `blockedBy: 'gateway'`; the page says "Stalled · model gateway down" in the header, the rows and the card.

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { normalizeSnapshot, type SystemRun } from '../src/api/system.js';
import { crewSilence, silentStep, silentWords, snapshotSilence } from '../src/board/silentStep.js';
import { statusSentence } from '../src/board/proposalCard.js';
import { chainFromUnits } from '../src/board/chainModel.js';
import { SilentStepCard } from '../src/components/session/SilentStepCard.js';
import { makeUnit, makeView } from './factories.js';

const RUN = 'run-gw';
const MIN = 60_000;
const view = () => makeView({ id: RUN, status: 'executing' as never, unit_ix: 1 } as never, [
  makeUnit({ id: `${RUN}:scope`, session_id: RUN, ord: 1, stage: 'recon', status: 'done', assigned_cli: 'claude' }),
  makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 2, stage: 'build', status: 'distributed', assigned_cli: 'claude' }),
]);
// The row as crew's `runLiveness` writes it for a seat step held by a down gateway (tests/system-route.test.ts there).
const held = (over: Partial<SystemRun> = {}): SystemRun => ({
  runId: RUN, title: 'Fix issue 3', liveness: 'stalled', quietForMs: 20_000, phase: 'build', seat: 'claude',
  lastEventAt: null, reason: 'stalled: the model gateway is down, so its helper cannot reach its model (stopped)', gateOrd: null, atGate: false, gatewayBlocked: true, ...over,
});
const SNAP = { snapshotAt: 1_000_000, now: 1_005_000, liveAt: null, createdAt: null, gatewayDown: true };

describe('crew\'s /system row, read by this app (wicked-crew#2293)', () => {
  it('blockedBy: gateway on the wire becomes the run\'s gatewayBlocked; an older crew\'s row has none', () => {
    // The row exactly as crew's runLiveness writes it (tests/system-route.test.ts, "quarantined gateway": run-live).
    const wire = { runId: RUN, title: 'Fix issue 3', status: 'executing', liveness: 'stalled', reason: 'stalled: the model gateway is down, so its helper cannot reach its model (stopped: scaled to no replicas (a quarantine), so seats have no route to their models)', phase: 'build', unitOrd: 2, seat: 'claude', lastEventAt: '2026-12-19T13:40:00.000Z', evidence: 'relay', quietForMs: 20_000, quietAfterMs: 300_000, stallAfterMs: 900_000, createdAt: '2026-12-19T13:00:00.000Z', blockedBy: 'gateway' };
    const snap = (r: unknown) => normalizeSnapshot({ runs: [r], infra: [], attention: [], clis: [], governance: [] }).runs[0]!;
    expect(snap(wire)).toMatchObject({ liveness: 'stalled', gatewayBlocked: true });
    const older: Record<string, unknown> = { ...wire };
    delete older['blockedBy'];
    expect(snap({ ...older, liveness: 'working' })).toMatchObject({ liveness: 'working', gatewayBlocked: false });
  });
});

describe('a step held by a down model gateway reads Stalled at once (wicked-crew#2293)', () => {
  it('crew\'s verdict rides at any silence: 20 s of quiet is already "Stalled · model gateway down"', () => {
    const s = crewSilence(held(), SNAP)!;
    expect(s).toEqual({ minutes: 0, ord: null, cli: null, gatewayDown: true, gatewayBlocked: true });
    expect(silentWords(s)).toBe('Stalled · model gateway down');
    expect(silentWords(s, { bare: true })).toBe('Stalled');
  });

  it('no live frame on this page overrides it: the verdict is about the gateway, not about silence', () => {
    const s = crewSilence(held({ lastEventAt: 1_000_000 - 20_000 }), { ...SNAP, liveAt: 1_004_000 });
    expect(s).toMatchObject({ gatewayBlocked: true });
    // The same live frame still overrides an ordinary quiet verdict, as before.
    expect(crewSilence(held({ gatewayBlocked: false, liveness: 'quiet', quietForMs: 6 * MIN, lastEventAt: 1_000_000 - 6 * MIN }), { ...SNAP, liveAt: 1_004_000 })).toBeNull();
  });

  it('is still a silent step on the run page: the cursor step and helper are named', () => {
    const s = silentStep(view(), [], 1_005_000, { crew: crewSilence(held(), SNAP) })!;
    expect(s).toEqual({ minutes: 0, ord: 2, cli: 'claude', gatewayDown: true, gatewayBlocked: true });
  });

  it('the Home/Everything rows say it too, not only after 5 min', () => {
    expect(snapshotSilence(held())).toEqual({ minutes: 0, ord: null, cli: null, gatewayDown: true, gatewayBlocked: true });
    // An older crew (no blockedBy) with a fresh working row claims nothing.
    expect(snapshotSilence(held({ gatewayBlocked: false, liveness: 'working' }))).toBeNull();
  });

  it('a working or waiting row never reads blocked, whatever the field says', () => {
    expect(crewSilence(held({ liveness: 'working' }), SNAP)).toBeNull();
    expect(snapshotSilence(held({ liveness: 'working' }))).toBeNull();
  });

  it('the card says the cause plainly and offers no lever that cannot reach a model', () => {
    render(<SilentStepCard view={view()} silent={{ minutes: 0, ord: 2, cli: 'claude', gatewayDown: true, gatewayBlocked: true }} name={() => 'Claude'} />);
    expect(screen.getByTestId('silent-step-headline').textContent).toBe('Stalled from Claude on Build: the model gateway is down');
    expect(screen.getByTestId('silent-step-why').textContent).toMatch(/^Claude cannot reach its model, so this is not a slow turn\./);
    expect(screen.queryByTestId('silent-step-nudge')).toBeNull();
    expect(screen.queryByTestId('silent-step-move')).toBeNull();
    expect(screen.getByTestId('silent-step').getAttribute('aria-label')).toBe('Stalled · model gateway down');
  });
});

describe('the Now sentence says the cause, not "no output for 0 min" (wicked-crew#2293)', () => {
  it('statusSentence names the stalled step and the gateway', () => {
    const v = view();
    const chain = chainFromUnits(v);
    expect(statusSentence(v, chain, undefined, undefined, 0, { gatewayBlocked: true })).toMatch(/is stalled: the model gateway is down/);
    expect(statusSentence(v, chain, undefined, undefined, 6, {})).toMatch(/has had no output for 6 min/);
  });
});
