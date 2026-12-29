/**
 * Who reviewed the work comes finished from crew's service (`WorkUnit.review`, `SessionView.review`). These words, level,
 * scale and tint are no table crew ever shipped: every page must show them as sent, so a changed table changes no Studio
 * file. An older service sends nothing, and the pages say only that.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import type { CoreEvent, SessionView, WorkUnit } from '../src/api/types.js';
import { earlierInputWords } from '../src/board/answerContext.js';
import { NO_REVIEW_LEVEL, jobReview, lapsedReview, reviewOf, stepReview } from '../src/board/reviewResult.js';
import { GateVerdict } from '../src/components/GateVerdict.js';
import { gateVerdict } from '../src/components/gateVerdictModel.js';
import { RunDelivery } from '../src/components/RunDelivery.js';
import { AssuranceReceipt } from '../src/components/session/AssuranceReceipt.js';
import { RunBlock, resetStepOutputs } from '../src/components/session/RunConversation.js';
import { VerdictDetail } from '../src/components/VerdictDetail.js';
import { receiptOf } from '../src/board/assuranceModel.js';
import { useRunEventStore } from '../src/store/events.js';
import { useGateStore } from '../src/store/gates.js';
import { LET_THROUGH, NO_REVIEW, dispatches, leadWord, makeMemberStep, makeUnit, makeView } from './factories.js';

const RUN = 'r-table';
const wire = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  fact: 'a_fact_from_later', reviewed: true, independent: true, checked: true, level: 41, scale: { min: 0, max: 50 }, words: 'Zweitblick von Kim', rating: 'Stufe 41 von 50',
  explanation: 'So steht es in der Tabelle.', verdict: { words: 'Prüfung bestanden' }, tone: 'violet',
  required: { met: true, words: 'Pflichtprüfung erledigt' }, judge: { words: 'Zusatzrichter: ja' }, attempt: 0, policy: { version: 9 }, ...over,
});
const RECEIPT = { mode: 'full', required: ['distinct_evaluator'], ran: ['repo_checks', 'distinct_evaluator'], skipped: [], creator: 'claude', evaluator: 'codex', judge: null, tree: 'aa', attempt: 0 };
const EVAL = { type: 'gateEvaluated', session: RUN, ord: 2, combined: true, denial: null, hasDeterministicFloor: false, deterministicPass: false, agentVerdict: 'pass', evaluatorPolicies: [], evaluatorPass: null, denialReason: null, assurance: RECEIPT };
const LOG = [{ type: 'unitDispatched', session: RUN, ord: 2, attempt: 0 }, EVAL] as unknown as CoreEvent[];
function job(review: unknown, step: unknown = review): SessionView {
  const units = [
    makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, status: 'done', assigned_cli: 'claude', stage: 'build', role: 'creator' } as never),
    makeUnit({ id: `${RUN}:review`, session_id: RUN, ord: 2, status: 'done', assigned_cli: 'codex', stage: 'review', role: 'evaluator', assurance: RECEIPT } as never),
  ].map((u) => (step === undefined ? u : { ...u, review: u.ord === 2 ? step : null })) as WorkUnit[];
  return { ...makeView({ id: RUN, problem: 'Fix it', status: 'completed', delivery: 'delivered', deliverUrl: 'https://example.invalid/pull/1' } as never, units), ...(review === undefined ? {} : { review }) } as SessionView;
}

beforeEach(() => {
  resetStepOutputs();
  useGateStore.setState({ gates: {}, approaching: {} });
  useRunEventStore.setState({ byRun: { [RUN]: LOG } });
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] } as never);
  vi.spyOn(client.api, 'getWatch').mockResolvedValue({ coverage: [] } as never);
  vi.spyOn(client.api, 'getRoster').mockResolvedValue({ roster: [] } as never);
  vi.spyOn(client.api, 'getUnitOutput').mockResolvedValue({ output: 'VERDICT: PASS\n\nLooks right.' } as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const PAGES: Array<[string, (view: SessionView) => React.ReactElement]> = [
  ['the gate and delivery receipt', (v) => <AssuranceReceipt receipt={receiptOf(RECEIPT)!} review={jobReview(v, LOG)} />],
  ['the delivery card', (v) => <RunDelivery view={v} />],
  ['the finished verdict', (v) => <VerdictDetail runId={RUN} units={v.units} completed />],
  ['the peeked gate', (v) => <GateVerdict view={gateVerdict(LOG, 2)!} phase="review" review={stepReview(v.units, LOG, 2)} />],
];

describe('every page shows the service\'s result as sent', () => {
  it.each(PAGES)('%s', (_name, page) => {
    const { container, unmount } = render(page(job(wire())));
    const text = container.textContent!;
    // The required review and the extra judge are said apart.
    for (const words of ['Zweitblick von Kim', 'Stufe 41 von 50', 'So steht es in der Tabelle.', 'Pflichtprüfung erledigt', 'Zusatzrichter: ja']) expect(text).toContain(words);
    expect(container.querySelector('.wk-review--violet')!.textContent).toBe('Zweitblick von Kim');
    expect(container.querySelector('.wk-review-rating')!.textContent).toBe('Stufe 41 von 50');
    expect(container.querySelector('[data-review-table="9"]')).not.toBeNull();
    unmount();
    const older = render(page(job(undefined)));
    expect(older.container.textContent).toContain(NO_REVIEW_LEVEL);
    expect(older.container.textContent).not.toMatch(/independently accepted|review passed/i);
  });
  it('the conversation: the step, its result and the final message', async () => {
    const { unmount } = render(<RunBlock view={job(wire())} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getByTestId('chat-final-text').textContent).toContain('Zweitblick von Kim.'));
    expect(screen.getAllByTestId('chat-step')[1]!.textContent).toContain('Prüfung bestanden. Zweitblick von Kim');
    // A maker's step without a review of its own says nothing about one, whatever its text starts with.
    expect(screen.getAllByTestId('chat-step')[0]!.querySelector('[data-review]')).toBeNull();
    expect(screen.getAllByTestId('chat-step')[0]!.textContent).not.toMatch(/review passed/i);
    unmount();
    const no = wire({ reviewed: false, independent: false, checked: true, level: null, rating: null, words: 'Kim will Änderungen', verdict: { words: 'Prüfung nicht bestanden' } });
    render(<RunBlock view={job(no)} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getAllByTestId('chat-step')[1]!.textContent).toContain('Prüfung nicht bestanden. Kim will Änderungen'));
    expect(screen.getByTestId('chat-final-text').textContent).not.toMatch(/approved/i);
  });
});

describe('a step another agent did and the lead accepted: the lead\'s check is no new work', () => {
  const TEAM = 'r-team';
  // The job's review as crew sends it for a review by another agent.
  const COUNTS = wire({ fact: 'another_agent', level: 7, scale: { min: 0, max: 10 }, words: 'Reviewed by another agent (Codex): independently accepted', rating: 'Review level: 7 of 10',
    explanation: 'An agent that did not do the work reviewed it and accepted it.', verdict: { words: 'Review passed' }, tone: 'good', required: null, judge: null, attempt: null, policy: { version: 1 } });
  const team = (member: Record<string, unknown> | null = {}, over: Record<string, unknown> = {}): SessionView => ({
    ...makeView({ id: TEAM, problem: 'Fix it', status: 'completed', delivery: 'delivered', deliverUrl: 'https://example.invalid/pull/1' } as never, [
      makeMemberStep(TEAM, 1, member, over),
      { ...makeUnit({ id: `${TEAM}:fix`, session_id: TEAM, ord: 2, status: 'done', assigned_cli: 'claude', stage: 'build', role: 'creator' } as never), last_attempt: 0, review: NO_REVIEW },
      { ...makeUnit({ id: `${TEAM}:review`, session_id: TEAM, ord: 3, status: 'done', assigned_cli: 'codex', stage: 'review', role: 'evaluator' } as never), last_attempt: 0, assurance: RECEIPT, review: { ...COUNTS, attempt: 0 } },
    ] as never),
    review: COUNTS,
  }) as unknown as SessionView;
  const log = (triage: readonly number[], fix: readonly number[] = [0]): CoreEvent[] =>
    [...dispatches(TEAM, 1, triage), ...dispatches(TEAM, 2, fix), ...dispatches(TEAM, 3, [0]), { ...EVAL, session: TEAM, ord: 3, seq: 900 } as unknown as CoreEvent];
  const line = (view: SessionView, events: CoreEvent[]): string | undefined => jobReview(view, events)?.line;

  it('the finished job shows its review and the level', () => {
    useRunEventStore.setState({ byRun: { [TEAM]: log([0, 1]) } });
    const { container } = render(<RunDelivery view={team()} />);
    expect(container.textContent).toContain('Reviewed by another agent (Codex): independently accepted');
    expect(container.textContent).toContain('Review level: 7 of 10');
    expect(container.textContent).not.toContain('took part in');
  });
  it('a real restart of that step, or of any other, still hides the old review', () => {
    expect(line(team(), log([0, 1]))).toBe(COUNTS['words']);
    expect(jobReview(team(), log([0, 1, 2]))).toBeNull();
    expect(jobReview(team(), log([0, 1], [0, 1]))).toBeNull();
    expect(stepReview(team().units, log([0, 1, 2]), 1)).toBeNull();
  });
  it('the step had counted and was sent back: the log knows it, the view is from before and still says it counts', () => {
    const before = team();
    expect((before.units[0] as unknown as { member_step: { counted: boolean } }).member_step.counted).toBe(true);
    expect(line(before, log([0, 1]))).toBe(COUNTS['words']);
    for (const started of [[0, 1, 2], [0, 2], [2], [0, 1, 1]]) expect(jobReview(before, log(started))).toBeNull();
  });
  it('the lead sent it back once and accepted the second result', () => {
    const redone = team({ rejections: 1, reviews: [leadWord(0, { verdict: 'rejected', held: false, to: 'member' }), leadWord(2)] }, { last_attempt: 3, review: { ...wire({ words: 'No review on record', attempt: 2 }) } });
    expect(line(redone, log([0, 1, 2, 3]))).toBe(COUNTS['words']);
    expect(jobReview(redone, log([0, 1, 2, 3, 4]))).toBeNull();
  });
  it('the step itself keeps its own line once it counts, and has none while the lead still reads it', () => {
    expect(stepReview(team().units, log([0, 1]), 1)?.line).toBe('No review on record');
    const reading = team({ counted: undefined, reviewing: 0, reviews: [] }, { status: 'pending' });
    expect(stepReview(reading.units, log([0, 1]), 1)).toBeNull();
    expect(jobReview(reading, log([0, 1]))).toBeNull();
  });
  it.each(['the lead', 'a council', 'a person'] as const)('%s let the step count: the warning about an outdated review stays possible, the review itself only by the lead\'s word', (who) => {
    const PASS = { role: 'evaluator', ord: 3, attempt: 0, seat: 'codex', outcome: 'pass', method: 'other_agent', accepted: true };
    const outdated = (over: Record<string, unknown> = {}, passes: unknown[] = [PASS]): SessionView => {
      const view = team(LET_THROUGH[who]);
      Object.assign(view.units[2]!, { assurance: { ...RECEIPT, reviews: passes }, review: wire({ reviewed: false, independent: false, words: 'For an earlier version of the work' }) });
      return { ...view, review: wire({ reviewed: false, independent: false, checked: false, words: 'Not reviewed', attempt: null, ...over }) } as unknown as SessionView;
    };
    const warned = (view: SessionView, starts: readonly number[] = [0, 1]): string | undefined => lapsedReview(view, log(starts))?.review.line;
    expect(warned(outdated())).toBe('Not reviewed');
    expect(warned(outdated({ checked: null, words: 'Review not known' }))).toBe('Review not known');
    // Never from a restart, a pass that is not on record or does not count, or a result that says something else.
    expect(warned(outdated(), [0, 1, 2])).toBeUndefined();
    for (const passes of [[], [{ ...PASS, accepted: false }], [{ ...PASS, method: 'unverified' }], [{ ...PASS, role: 'judge' }]]) expect(warned(outdated({}, passes))).toBeUndefined();
    expect(warned(outdated({ checked: true, words: 'Codex asked for changes' }))).toBeUndefined();
    // A mark that counts is never shown as a warning, and never without the lead's own acceptance.
    expect(warned(team(LET_THROUGH[who]))).toBeUndefined();
    expect(line(team(LET_THROUGH[who]), log([0, 1]))).toBe(who === 'the lead' ? COUNTS['words'] : undefined);
  });
  it.each<[string, Record<string, unknown> | null, Record<string, unknown>]>([
    ['nothing says that the step counts', { counted: undefined }, {}],
    ['the lead took the step over', { replanned: true }, {}],
    ['the lead still reads it', { reviewing: 0 }, {}],
    ['the lead\'s word is not on record', { reviews: undefined }, {}],
    ['the lead said nothing', { reviews: [] }, {}],
    ['the lead refused it, and somebody else counted it', { reviews: [leadWord(0, { verdict: 'rejected' })] }, {}],
    ['the lead\'s last word is a refusal', { reviews: [leadWord(0), leadWord(0, { verdict: 'rejected' })] }, {}],
    ['the lead accepted another attempt', { reviews: [leadWord(1)] }, {}],
    ['two checks name the same attempt', { reviews: [leadWord(0), leadWord(0)] }, {}],
    ['a word Studio does not know', { reviews: [leadWord(0, { verdict: 'fine' })] }, {}],
    ['the attempt is no number', { reviews: [leadWord(0, { reviewedAttempt: '0' })] }, {}],
    ['"counted" is no yes', { counted: 'yes' }, {}],
    ['the acceptance is disputed', { reviews: [leadWord(0, { held: true })] }, {}],
    ['a council was asked about it', { reviews: [leadWord(0, { dispute: { verdict: 'yes' } })] }, {}],
    ['the step went on after that check', {}, { last_attempt: 2 }],
    ['the step\'s last attempt is not on record', {}, { last_attempt: undefined }],
    ['the step is not done', {}, { status: 'pending' }],
    ['it is no other agent\'s step', null, {}],
  ])('stays silent as before where the record does not prove it: %s', (_why, member, over) => {
    expect(line(team(), log([0, 1]))).toBe(COUNTS['words']);
    expect(jobReview(team(member, over), log([0, 1]))).toBeNull();
  });
});

describe('reading the result', () => {
  it('is about the attempt it names, and silent while a newer one runs', () => {
    const again = [...LOG, { type: 'unitDispatched', session: RUN, ord: 2, attempt: 1 }] as unknown as CoreEvent[];
    expect(stepReview(job(wire()).units, LOG, 2)?.line).toBe('Zweitblick von Kim');
    expect(stepReview(job(wire()).units, again, 2)).toBeNull();
    expect(jobReview(job(wire()), again)).toBeNull();
  });
  it('takes a shape it cannot read as "does not say", never as a review', () => {
    for (const review of [1, 'pass', [], {}, { words: '' , reviewed: true }, { words: 'x' }, { words: 'x', reviewed: 'yes' }]) expect(reviewOf({ review })).toBeUndefined();
    expect(reviewOf({ review: null })).toBeNull();
    expect(reviewOf({ review: wire({ tone: '"><b' }) })?.tone).toBe('neutral');
  });
  it('shows a note saved before the typed record without its old claim', () => {
    expect(earlierInputWords('Earlier input · independent review passed — “45.”')).toBe('Earlier input · saved answer — “45.”');
    expect(earlierInputWords('Earlier input · independently reviewed and accepted by another agent — “45.”')).toContain('independently reviewed');
  });
  it('holds no level rule: no Studio source compares or maps a review level', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    const hits = files(join(__dirname, '../src')).filter((f) => /review\??\.level|Reviewed by another agent|Checked and accepted by the same agent/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
