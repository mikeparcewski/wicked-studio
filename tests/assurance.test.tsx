/**
 * core#850 (studio half): the assurance receipt on the gate row, the deliver card and the delivery
 * panel; the reduced-assurance label on the session, the gate and the delivery; and the skipped
 * required judge's "waiting for a judge seat" with its sign-in move.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import type { CoreEvent, WorkUnit } from '../src/api/types.js';
import { useGateActionStore } from '../src/board/gateActions.js';
import {
  assuranceKind, deliveryReceiptOf, gateReceiptFor, qeSkippedText, receiptOf, receiptWords, sessionAssurance, waitsForJudge,
  type AssuranceReceipt,
} from '../src/board/assuranceModel.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { GateRow } from '../src/components/session/GateRow.js';
import { AssuranceReceipt as ReceiptView, RunAssuranceLabel } from '../src/components/session/AssuranceReceipt.js';
import { RunBlock } from '../src/components/session/SessionView.js';
import { useRunEventStore } from '../src/store/events.js';
import { useGateStore, type OpenGate } from '../src/store/gates.js';
import { usePlanCatalog } from '../src/store/planCatalog.js';
import { makeUnit, makeView } from './factories.js';

/** The service's result for another agent's accepting review (`WorkUnit.review`), as Studio reads it. */
const CONFIRMED = { reviewed: true, independent: true, checked: true, level: 7, line: 'SERVICE LINE', rating: null, explanation: '', tone: 'good', required: null, judge: null, verdict: null, attempt: null, version: 1 };

const RUN = 'r-850';
const NOW = 1_700_000_000_000;

/** The engine's receipt (camelCase; `null` = None), as `gateEvaluated.assurance` carries it. */
function wire(over: Partial<AssuranceReceipt> = {}): Record<string, unknown> {
  return {
    mode: 'full', required: ['distinct_evaluator', 'judge'], ran: [], skipped: [],
    creator: null, evaluator: null, judge: null, tree: null, attempt: 0, ...over,
  };
}

const UNITS: WorkUnit[] = [
  makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, role: 'creator', status: 'done', stage: 'build', assigned_cli: 'claude' }),
  makeUnit({ id: `${RUN}:review`, session_id: RUN, ord: 2, role: 'evaluator', status: 'pending', stage: 'review', assigned_cli: 'codex' }),
];

describe('the receipt model', () => {
  it('reads the wire null-safely and refuses a non-receipt', () => {
    expect(receiptOf(undefined)).toBeNull();
    expect(receiptOf({ ran: ['judge'] })).toBeNull();
    const r = receiptOf({ ...wire({ ran: ['repo_checks'] }), skipped: [{ instrument: 'judge', reason: 'no_distinct_seat', detail: null }, { bad: 1 }] })!;
    expect(r.ran).toEqual(['repo_checks']);
    expect(r.skipped).toEqual([{ instrument: 'judge', reason: 'no_distinct_seat', detail: null }]);
  });

  it('e2e-1105: a program path in the seat lists is never named ("built by /opt/…/node, claude")', () => {
    const r = receiptOf(wire({ ran: ['repo_checks', 'judge', 'distinct_evaluator'], creator: '/opt/homebrew/Cellar/node/26.11.1/bin/node, claude', evaluator: 'codex', judge: 'pi' }))!;
    const who = receiptWords(r, true).who!;
    expect(who).toContain('built by claude ·');
    expect(who).not.toContain('/opt/');
    expect(receiptWords(receiptOf(wire({ ran: ['repo_checks'], creator: '/usr/bin/node', evaluator: null, judge: null }))!).who).toBeNull();
  });

  it('independent, same-seat, floor-only and unchecked read differently', () => {
    const indep = receiptOf(wire({ ran: ['repo_checks', 'judge', 'distinct_evaluator'], creator: 'claude', evaluator: 'codex', judge: 'pi' }))!;
    expect(assuranceKind(indep)).toBe('independent');
    const w = receiptWords(indep, true, CONFIRMED);
    expect(w.label).toBe('Independently accepted');
    // A decision that did not pass is never "accepted": the words say what checked it.
    expect(receiptWords(indep, false, CONFIRMED).label).toBe('Checked independently');
    expect(receiptWords(indep, null, CONFIRMED).label).toBe('Checked independently');
    // The service does not confirm the review: who took part, never an independent acceptance.
    expect(receiptWords(indep, true).label).toBe('A different helper took part in the checks');
    expect(receiptWords(indep, true, { ...CONFIRMED, independent: false }).label).toBe('A different helper took part in the checks');
    expect(receiptWords(indep).label).toBe('A different helper took part in the checks');
    expect(w.who).toBe('built by claude · evaluated by codex · judged by pi (separate seats)');
    expect(w.ran).toBe('ran: repo checks, judge, distinct evaluator');
    expect(w.required).toBe('required: distinct evaluator, judge');

    const floor = receiptOf(wire({ ran: ['repo_checks', 'pinned_validator'], creator: 'claude', skipped: [{ instrument: 'judge', reason: 'no_distinct_seat', detail: 'no eligible judge seat distinct from creator `claude`' }] }))!;
    expect(assuranceKind(floor)).toBe('floor-only');
    expect(receiptWords(floor, true).label).toBe('Floor-only approval');
    expect(receiptWords(floor, false).label).toBe('Floor checks only');
    expect(receiptWords(floor).skipped).toBe('skipped: judge (no distinct seat)');
    expect(receiptWords(floor).skippedDetail).toEqual(['judge: no eligible judge seat distinct from creator `claude`']);

    const same = receiptOf(wire({ mode: 'reduced', ran: ['repo_checks'], creator: 'claude', evaluator: 'claude', skipped: [{ instrument: 'distinct_evaluator', reason: 'reduced_assurance', detail: 'evaluated on a seat that built the work, `claude`' }] }))!;
    expect(assuranceKind(same)).toBe('same-seat');
    expect(receiptWords(same).reduced).toBe(true);
    expect(receiptWords(same).who).toBe('built by claude · evaluated by claude (same seat, reduced assurance)');

    // A judge that answered on the creator's own seat is not independent acceptance.
    expect(assuranceKind(receiptOf(wire({ ran: ['judge'], creator: 'claude', judge: 'claude' }))!)).toBe('same-seat');
    expect(assuranceKind(receiptOf(wire())!)).toBe('unchecked');
    expect(receiptWords(receiptOf(wire())!).ran).toBe('ran: nothing');
  });

  it('tree and attempt; an unknown token passes through spaced', () => {
    const r = receiptOf(wire({ ran: ['new_thing'], tree: '1a2b3c4d5e6f', attempt: 2 }))!;
    expect(receiptWords(r).where).toBe('tree 1a2b3c4 · attempt 2');
    expect(receiptWords(r).ran).toBe('ran: new thing');
  });

  it('the gate receipt is the newest gateEvaluated for the ord, else the unit record', () => {
    const events = [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks'] }) },
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['judge'], judge: 'codex' }) },
    ] as unknown as CoreEvent[];
    expect(gateReceiptFor(events, UNITS, 1)!.ran).toEqual(['judge']);
    const units = [{ ...UNITS[0]!, assurance: wire({ ran: ['pinned_validator'] }) }] as unknown as WorkUnit[];
    expect(gateReceiptFor([], units, 1)!.ran).toEqual(['pinned_validator']);
    expect(gateReceiptFor(events, UNITS, null)).toBeNull();
  });

  it('the delivery receipt: the lift\'s own, else the gates\' aggregate with the contract', () => {
    const view = makeView({ id: RUN, status: 'awaiting_human', assurance: { mode: 'reduced', required: ['distinct_evaluator', 'judge'] } } as never, UNITS);
    const gates = [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ mode: 'reduced', ran: ['repo_checks'], creator: 'claude', skipped: [{ instrument: 'judge', reason: 'reduced_assurance', detail: null }] }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ mode: 'reduced', ran: ['evaluator_pass'], creator: 'claude', evaluator: 'claude', skipped: [{ instrument: 'judge', reason: 'error', detail: 'x' }] }) },
    ] as unknown as CoreEvent[];
    const agg = deliveryReceiptOf(view, gates)!;
    expect(agg.mode).toBe('reduced');
    expect(agg.ran).toEqual(['repo_checks', 'evaluator_pass']);
    expect(agg.skipped).toEqual([{ instrument: 'judge', reason: 'reduced_assurance', detail: null }]);
    expect(agg.creator).toBe('claude');
    const lifted = deliveryReceiptOf(view, [...gates, { type: 'deliverLiftEvaluated', ord: 3, assurance: wire({ mode: 'reduced', ran: ['repo_checks'], tree: 'abcdef0123', attempt: 1 }) }] as unknown as CoreEvent[])!;
    expect(lifted.tree).toBe('abcdef0123');
    expect(lifted.creator).toBe('claude');
    expect(deliveryReceiptOf(makeView({ id: RUN } as never, UNITS), [])).toBeNull();
  });

  it('a floor override survives a later rework: the session\'s durable floorOverrides join the delivery receipt (studio#869 review)', () => {
    const over = { by: 'an-operator (user)', at: 5, note: 'load flakes in untouched files',
      floorOverride: { layer: 'repo_checks', resultId: `${RUN}:unit-1:attempt-3:repo_checks`, label: 'floor overridden by operator' } };
    const view = makeView({ id: RUN, status: 'awaiting_human', assurance: { mode: 'full', required: ['judge'], floorOverrides: [over] } } as never, UNITS);
    // the reworked unit's fresh gate receipt carries no judgment
    const gates = [{ type: 'gateEvaluated', ord: 1, assurance: wire({ mode: 'full', ran: ['repo_checks', 'judge'], judge: 'codex' }) }] as unknown as CoreEvent[];
    const agg = deliveryReceiptOf(view, gates)!;
    expect(agg.operatorJudges?.map((j) => [j.by, j.note, j.floorOverride?.resultId])).toEqual([['an-operator (user)', 'load flakes in untouched files', `${RUN}:unit-1:attempt-3:repo_checks`]]);
    const lifted = deliveryReceiptOf(view, [...gates, { type: 'deliverLiftEvaluated', ord: 2, assurance: wire({ mode: 'full', ran: ['repo_checks'], tree: 'abc', attempt: 1 }) }] as unknown as CoreEvent[])!;
    expect(lifted.operatorJudges?.length).toBe(1);
  });

  it('two floor overrides by one operator at the same instant are two records; a floor override is never a judge-unavailable one (studio#869 review r3)', () => {
    const fo = (unit: number) => ({ by: 'op', at: 7, note: `unit ${unit} flakes`,
      floorOverride: { layer: 'repo_checks', resultId: `${RUN}:unit-${unit}:attempt-1:repo_checks`, label: 'floor overridden by operator' } });
    const view = makeView({ id: RUN, status: 'awaiting_human', assurance: { mode: 'full', required: ['judge'], floorOverrides: [fo(1), fo(2)] } } as never, UNITS);
    const judgeUnavailable = { by: 'op', at: 7, note: 'judged it myself' };
    const gates = [{ type: 'gateEvaluated', ord: 1, assurance: wire({ mode: 'full', ran: ['repo_checks'], operatorJudges: [judgeUnavailable] }) }] as unknown as CoreEvent[];
    const agg = deliveryReceiptOf(view, gates)!;
    expect(agg.operatorJudges?.map((j) => j.note)).toEqual(['judged it myself', 'unit 1 flakes', 'unit 2 flakes']);
  });

  it('a unit whose logged receipt carries a floor override still counts its later judge-unavailable judgment (ui-gaps-2, run ea73afc0: "at 2 gates" when it was 3)', () => {
    const units = [1, 2, 3].map((ord) => makeUnit({ id: `${RUN}:u${ord}`, session_id: RUN, ord, role: 'creator', status: 'done', stage: 'build', assigned_cli: 'claude' }));
    const ju = (ord: number) => ({ by: 'local (human)', at: 100 + ord, note: null });
    const carried = { by: 'local (human)', at: 50, note: 'flaky in untouched files',
      floorOverride: { layer: 'repo_checks', resultId: `${RUN}:unit-1:attempt-1:repo_checks`, label: 'override carried from Build (unit 1), same tree', ord: 1, attempt: 1, carriedFrom: `${RUN}:unit-1:attempt-1:repo_checks`, carriedFromOrd: 1 } };
    // Unit 3's record: the carried override (also on its logged receipt) AND the operator's later judgment of its gate.
    (units[2] as unknown as { assurance: unknown }).assurance = wire({ ran: ['repo_checks', 'operator_judge'], attempt: 0, operatorJudges: [carried, ju(3)] });
    const view = makeView({ id: RUN, status: 'awaiting_human', assurance: { mode: 'full', required: ['judge'] } } as never, units);
    const log = [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks', 'operator_judge'], operatorJudges: [ju(1)] }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['repo_checks', 'operator_judge'], operatorJudges: [ju(2)] }) },
      { type: 'gateEvaluated', ord: 3, assurance: wire({ ran: ['repo_checks'], attempt: 0, operatorJudges: [carried] }) },
    ] as unknown as CoreEvent[];
    expect(gateReceiptFor(log, units, 3)!.operatorJudges?.map((j) => j.at)).toEqual([50, 103]);
    const agg = deliveryReceiptOf(view, log)!;
    expect(agg.operatorJudges?.filter((j) => j.floorOverride === undefined)).toHaveLength(3);
    expect(agg.operatorJudges?.filter((j) => j.floorOverride !== undefined)).toHaveLength(1);
    render(<ReceiptView receipt={agg} />);
    expect(screen.getByTestId('assurance-operator-judged-line').textContent).toMatch(/^At 3 gates the judge could not rule/u);
    // A later attempt's record is not this receipt's: nothing joins.
    (units[2] as unknown as { assurance: unknown }).assurance = wire({ attempt: 1, operatorJudges: [ju(3)] });
    expect(gateReceiptFor(log, units, 3)!.operatorJudges?.map((j) => j.at)).toEqual([50]);
  });

  it('codex r1: a delivery is independent only when each gate was (the names are display only)', () => {
    const view = makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS);
    // One gate judged on its creator's own seat, another floor-only: joined names must not read as separate seats.
    const mixed = [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ mode: 'reduced', ran: ['judge'], creator: 'claude', judge: 'claude' }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ mode: 'reduced', ran: ['repo_checks'], creator: 'codex' }) },
    ] as unknown as CoreEvent[];
    const r = deliveryReceiptOf(view, mixed)!;
    expect(assuranceKind(r)).toBe('same-seat');
    expect(receiptWords(r, true).who).toBe('built by claude, codex · judged by claude (same seat, reduced assurance)');
    // One independent gate, another that skipped its judge: partly independent.
    const part = deliveryReceiptOf(view, [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['judge'], creator: 'claude', judge: 'codex' }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [{ instrument: 'judge', reason: 'error', detail: null }] }) },
    ] as unknown as CoreEvent[])!;
    expect(receiptWords(part, true, CONFIRMED).label).toBe('Accepted, partly independently');
    // A judge with no known seat never establishes independence.
    expect(assuranceKind(receiptOf(wire({ ran: ['judge'], creator: null, judge: null }))!)).toBe('floor-only');
  });

  it('core#1799: a gate where no judge was due does not make a judged run partly independent before the lift', () => {
    const view = makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS);
    const notDue = { instrument: 'judge', reason: 'not_applicable', detail: 'a scripted step: no seat\'s work for a judge to review' };
    // The build judged on a distinct seat, then a scripted test step: the engine's delivery_receipt keeps its label.
    const judged = deliveryReceiptOf(view, [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks', 'judge'], creator: 'claude', judge: 'codex' }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [notDue] }) },
    ] as unknown as CoreEvent[])!;
    expect(judged.skipped).toEqual([]);
    expect(assuranceKind(judged)).toBe('independent');
    expect(receiptWords(judged, true, CONFIRMED).label).toBe('Independently accepted');
    // No gate ran a judge: the not-due skip speaks for the delivery.
    const none = deliveryReceiptOf(view, [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks', 'distinct_evaluator'], creator: 'claude', evaluator: 'codex', skipped: [notDue] }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [notDue] }) },
    ] as unknown as CoreEvent[])!;
    expect(none.skipped).toEqual([notDue]);
    expect(assuranceKind(none)).toBe('partial');
    // A not-due gate never displaces another gate's real judge skip, even when it comes first.
    const err = { instrument: 'judge', reason: 'error', detail: null };
    const mixed = deliveryReceiptOf(view, [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [notDue] }) },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['judge'], creator: 'claude', judge: 'codex' }) },
      { type: 'gateEvaluated', ord: 3, assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [err] }) },
    ] as unknown as CoreEvent[])!;
    expect(mixed.skipped).toEqual([err]);
    expect(assuranceKind(mixed)).toBe('partial');
  });

  it('codex r1: a re-dispatch voids the previous attempt\'s receipt (gate and lift)', () => {
    const view = makeView({ id: RUN, status: 'awaiting_human', verified_tree: 'cafe00' } as never, UNITS);
    const log = [
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['repo_checks'], creator: 'claude' }) },
      { type: 'deliverLiftEvaluated', ord: 3, assurance: wire({ ran: ['repo_checks'], tree: 'aaaa1111', attempt: 0 }) },
      { type: 'unitDispatched', ord: 3, attempt: 1 },
    ] as unknown as CoreEvent[];
    expect(deliveryReceiptOf(view, log)!.tree).toBe('cafe00');
    expect(gateReceiptFor([...log, { type: 'unitDispatched', ord: 1, attempt: 1 }] as unknown as CoreEvent[], UNITS, 1)).toBeNull();
  });

  it('codex r2: the delivery aggregate uses each unit\'s current attempt; a lift alone keeps its own evidence', () => {
    const view = makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS);
    const log = [
      { type: 'unitDispatched', ord: 1, attempt: 0 },
      { type: 'gateEvaluated', ord: 1, assurance: wire({ ran: ['judge'], creator: 'claude', judge: 'codex' }) },
      { type: 'unitDispatched', ord: 1, attempt: 1 },
      { type: 'gateEvaluated', ord: 2, assurance: wire({ ran: ['repo_checks'], creator: 'claude' }) },
    ] as unknown as CoreEvent[];
    const r = deliveryReceiptOf(view, log)!;
    expect(r.ran).toEqual(['repo_checks']);
    expect(assuranceKind(r)).toBe('floor-only');
    const lift = deliveryReceiptOf(view, [{ type: 'deliverLiftEvaluated', ord: 3, assurance: wire({ ran: ['distinct_evaluator', 'repo_checks'] }) }] as unknown as CoreEvent[])!;
    expect(assuranceKind(lift)).toBe('independent');
  });

  it('operator ruling 2026-10-14: a fallback judge is named by the engine line, on the gate and the delivery', () => {
    const label = "judge: agy (fallback; codex benched: codex cannot work in this run's worktree on this host)";
    const fb = [{ seat: 'agy', preferred: ['codex'], reason: 'codex benched: …', label }];
    const gate = receiptOf({ ...wire({ ran: ['distinct_evaluator', 'judge'], creator: 'claude', evaluator: 'pi', judge: 'agy' }), judgeFallbacks: fb })!;
    expect(gate.judgeFallbacks).toEqual([label]);
    expect(receiptWords(gate, true).who).toBe(`built by claude · evaluated by pi (separate seats) · ${label}`);
    // The run's own judge: no fallback field, the plain words.
    const own = receiptOf(wire({ ran: ['judge'], creator: 'claude', judge: 'pi' }))!;
    expect(own.judgeFallbacks).toBeUndefined();
    expect(receiptWords(own).who).toBe('built by claude · judged by pi (judged on a separate seat)');
    // A malformed entry is dropped, never shown.
    expect(receiptOf({ ...wire(), judgeFallbacks: [{ label: ' ' }, null, 'x'] })!.judgeFallbacks).toBeUndefined();
    // The delivery aggregate lists every gate's line once.
    const view = makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS);
    const gates = [
      { type: 'gateEvaluated', ord: 1, assurance: { ...wire({ ran: ['judge'], creator: 'claude', judge: 'agy' }), judgeFallbacks: fb } },
      { type: 'gateEvaluated', ord: 2, assurance: { ...wire({ ran: ['distinct_evaluator', 'judge'], creator: 'claude', evaluator: 'pi', judge: 'agy' }), judgeFallbacks: fb } },
    ] as unknown as CoreEvent[];
    const agg = deliveryReceiptOf(view, gates)!;
    expect(agg.judgeFallbacks).toEqual([label]);
    expect(receiptWords(agg, true).who).toContain(label);
  });

  it('the session contract: the record, else sessionStarted', () => {
    expect(sessionAssurance(makeView({ id: RUN } as never, UNITS), [{ type: 'sessionStarted', assurance: { mode: 'reduced', required: [] } } as unknown as CoreEvent])!.mode).toBe('reduced');
    expect(sessionAssurance(makeView({ id: RUN } as never, UNITS), [])).toBeNull();
  });

  it('a held judge: the escalation class, else the engine prompt', () => {
    expect(waitsForJudge([{ type: 'gateEscalated', ord: 2, condition: 'judge_unavailable', denialSource: 'judge_unavailable', verdictSummary: '' } as unknown as CoreEvent], 2, '')).toBe(true);
    expect(waitsForJudge([{ type: 'gateEscalated', ord: 2, condition: 'verdict_not_pass', denialSource: 'agent_validator', verdictSummary: '' } as unknown as CoreEvent], 2, '')).toBe(false);
    expect(waitsForJudge([], 2, 'Unit 2 could not be judged — no eligible judge seat remained: codex signed out.')).toBe(true);
  });
});

describe('the receipt renders', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useGateStore.setState({ gates: {} });
    useGateActionStore.setState({ byGate: {} });
    vi.spyOn(client.api, 'getRunDiff').mockResolvedValue({ diff: '' } as never);
  });
  afterEach(() => cleanup());

  it('on a gate row: the evaluation the gate is about, compact', () => {
    useRunEventStore.setState({ byRun: { [RUN]: [
      { type: 'unitDispatched', ord: 1, attempt: 1 },
      { type: 'gateEvaluated', session: RUN, ord: 1, combined: true, denial: null, hasDeterministicFloor: true, deterministicPass: true, agentVerdict: 'PASS', judgeCli: 'codex', judgeDistinct: true, evaluatorPolicies: [], assurance: wire({ ran: ['repo_checks', 'judge'], creator: 'claude', judge: 'codex', tree: 'feedfacecafe', attempt: 1 }) },
    ] as unknown as CoreEvent[] } });
    const g: OpenGate = { runId: RUN, ord: 2, prompt: 'Approve unit 2 before it runs: review', lifecycle: 'open', receivedAt: NOW, gateKind: 'def' };
    const said = { ...CONFIRMED, words: CONFIRMED.line, attempt: 1 };
    render(<GateRow view={makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS.map((u) => ({ ...u, review: u.ord === 1 ? said : null })) as never)} gate={g} />);
    const box = screen.getByTestId('session-gate-assurance');
    expect(box.getAttribute('data-kind')).toBe('independent');
    expect(box.querySelector('[data-review="reviewed"]')!.textContent).toBe('SERVICE LINE');
    expect(screen.getByTestId('assurance-kind').textContent).toBe('Independently accepted');
    // The receipt's technical lines sit in the row's ONE Technical details, not a second disclosure of the receipt's.
    expect(screen.getByTestId('session-gate-assurance-tech').textContent).toContain('required: distinct evaluator, judge · ran: repo checks, judge');
    expect(box.querySelector('details')).toBeNull();
    expect(screen.getAllByText('Technical details')).toHaveLength(1);
    expect(screen.getByTestId('assurance-who').textContent).toBe('built by claude · judged by codex (judged on a separate seat)');
    expect(screen.getByTestId('assurance-where').textContent).toBe('tree feedfac · attempt 1');
    expect(screen.queryByTestId('assurance-reduced')).toBeNull();
  });

  it('codex r1: a refused hand-over row never shows the previous unit\'s acceptance', () => {
    const units: WorkUnit[] = [
      makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, role: 'creator', status: 'done', stage: 'build', assigned_cli: 'claude' }),
      makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 2, description: 'deliver', stage: 'build', phase_ref: 'deliver', status: 'rejected' }),
    ];
    useRunEventStore.setState({ byRun: { [RUN]: [
      { type: 'gateEvaluated', session: RUN, ord: 1, combined: true, denial: null, hasDeterministicFloor: true, deterministicPass: true, agentVerdict: 'PASS', judgeCli: 'codex', judgeDistinct: true, evaluatorPolicies: [], assurance: wire({ ran: ['judge'], creator: 'claude', judge: 'codex' }) },
    ] as unknown as CoreEvent[] } });
    const g: OpenGate = { runId: RUN, ord: 2, prompt: 'The deliver phase refused: deliver: identity mismatch — nothing was pushed. Approve to re-run the deliver phase now (the engine re-lifts and re-verifies first; no second deliver gate), reject to cancel the run and keep the worktree.', lifecycle: 'open', receivedAt: NOW, gateKind: 'escalation' };
    render(<GateRow view={makeView({ id: RUN, status: 'awaiting_human' } as never, units)} gate={g} />);
    expect(screen.getAllByTestId('session-gate-choice').map((b) => b.textContent)).toEqual(['Deliver again', 'Stop']);
    expect(screen.queryByTestId('session-gate-assurance')).toBeNull();
  });

  it('a reduced run says so on the gate even with no receipt, and on the session', () => {
    useRunEventStore.setState({ byRun: { [RUN]: [{ type: 'sessionStarted', session: RUN, assurance: { mode: 'reduced', required: ['distinct_evaluator', 'judge'] } }] as unknown as CoreEvent[] } });
    const view = makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS);
    const g: OpenGate = { runId: RUN, ord: 1, prompt: 'Approve unit 1 before it runs: build', lifecycle: 'open', receivedAt: NOW, gateKind: 'def' };
    render(<><RunAssuranceLabel view={view} /><GateRow view={view} gate={g} /></>);
    expect(screen.getByTestId('session-run-reduced').textContent).toBe('Reduced assurance');
    expect(screen.getByTestId('session-gate-reduced').textContent).toBe('Reduced assurance');
  });

  it('a floor-only approval reads differently, with the reduced label', () => {
    render(<ReceiptView passed receipt={receiptOf(wire({ mode: 'reduced', ran: ['repo_checks'], skipped: [{ instrument: 'judge', reason: 'reduced_assurance', detail: null }] }))!} />);
    expect(screen.getByTestId('assurance-receipt').getAttribute('data-kind')).toBe('floor-only');
    expect(screen.getByTestId('assurance-kind').textContent).toBe('Floor-only approval');
    expect(screen.getByTestId('assurance-reduced')).toBeTruthy();
    expect(screen.getByTestId('assurance-skipped').textContent).toBe('skipped: judge (reduced assurance)');
  });

  it('a held judge: "waiting for a judge seat" and the sign-in move', () => {
    useRunEventStore.setState({ byRun: { [RUN]: [
      { type: 'unitDispatched', ord: 2, attempt: 1 },
      { type: 'gateEvaluated', session: RUN, ord: 2, combined: false, denial: { source: 'judge_unavailable', reason: 'no eligible judge seat', claimId: null, ruleIds: [], deniedTool: null, phase: null }, denialReason: 'no eligible judge seat', hasDeterministicFloor: true, deterministicPass: true, agentVerdict: null, judgeCli: null, judgeDistinct: null, evaluatorPolicies: [], assurance: wire({ ran: ['repo_checks'], creator: 'claude', skipped: [{ instrument: 'judge', reason: 'no_distinct_seat', detail: 'no eligible judge seat' }] }) },
      { type: 'gateEscalated', session: RUN, ord: 2, condition: 'judge_unavailable', denialSource: 'judge_unavailable', verdictSummary: 'no eligible judge seat' },
    ] as unknown as CoreEvent[] } });
    const g: OpenGate = { runId: RUN, ord: 2, prompt: 'Unit 2 could not be judged — no eligible judge seat remained: no eligible judge seat. The work was not rejected. Sign a judge seat in (or reassign), then approve to re-run the phase, or reject to cancel the run', lifecycle: 'open', receivedAt: NOW, gateKind: 'escalation' };
    const navigate = vi.fn();
    render(<GateRow view={makeView({ id: RUN, status: 'awaiting_human' } as never, UNITS)} gate={g} navigate={navigate} />);
    expect(screen.getByTestId('session-gate-judge-wait').textContent).toMatch(/^Waiting for an independent check\./);
    fireEvent.click(screen.getByTestId('session-gate-judge-signin'));
    expect(navigate).toHaveBeenCalledWith('/agents');
    expect(screen.getByTestId('assurance-kind').textContent).toBe('Floor checks only');
  });

  it('studio#788: the run assurance label sits on its own line under the status sentence (outside .wk-session-run-head), and the status sentence is complete', () => {
    const offReason = "QE acceptance skipped by operator: QE acceptance is off on this daemon (Settings: QE acceptance off, qeAcceptance: 'off')";
    expect(qeSkippedText(offReason)).toBe('QE acceptance: off on this computer (Settings)');
    expect(qeSkippedText('QE acceptance skipped by operator: docs-only hotfix')).toBe('QE acceptance: skipped by operator (docs-only hotfix)');
    // An operator's own reason that merely starts like the Settings wording stays theirs (codex on #796).
    expect(qeSkippedText('QE acceptance skipped by operator: QE acceptance is off on this daemon only for this hotfix')).toBe('QE acceptance: skipped by operator (QE acceptance is off on this daemon only for this hotfix)');
    usePlanCatalog.setState({ catalog: 'ready', entries: [] });
    vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] });
    vi.spyOn(client.api, 'getWatch').mockResolvedValue({ coverage: [] } as never);
    vi.spyOn(client.api, 'getRoster').mockResolvedValue({ roster: [] } as never);
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    const qeOff = { status: 'skipped', basis: 'operator', score: null, threshold: 20, ord: null, tree: null, reason: offReason, reasons: [] };
    const view = makeView(
      { id: RUN, problem: 'Fix the signup crash', status: 'completed', delivery: 'stranded', assurance: { mode: 'full', required: ['qe_acceptance'], qe: qeOff } } as never,
      UNITS,
    );
    // DES-CHAT-NATIVE-RUN: the run has no card head any more — its record (status sentence, then the labels on their
    // own line under it) is the run's Details fold; the label is still never inside a heading line.
    for (const sessionId of [`run:${RUN}`, 'chat-1']) {
      render(<RunBlock view={view} badge={0} sessionId={sessionId} {...(sessionId.startsWith('run:') ? { solo: 'Fix the signup crash' } : {})} />);
      const runCard = screen.getByTestId('session-run');
      expect(runCard.querySelector('.wk-session-run-head')).toBeNull();
      const details = screen.getByTestId('chat-run-details');
      const statusP = screen.getByTestId('session-status-sentence');
      const labels = runCard.querySelector('.wk-session-run-labels')!;
      const qeLabel = screen.getByTestId('session-run-qe');
      expect(details.contains(statusP) && details.contains(labels)).toBe(true);
      expect(labels.contains(qeLabel)).toBe(true);
      expect(statusP.contains(qeLabel)).toBe(false);
      expect(statusP.nextElementSibling).toBe(labels);
      expect(qeLabel.textContent).toBe('QE acceptance: off on this computer (Settings)');
      expect(qeLabel.getAttribute('title')).toBe(offReason);
      expect(statusP.textContent).toBe('Finished · kept on this machine, not pushed');
      cleanup();
    }
  });
});
