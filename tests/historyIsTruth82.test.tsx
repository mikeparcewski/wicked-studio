/** Only what is on record is said in the past tense. Per place: a recorded result reads as it did, a missing one is said to be missing. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoffStep, PowerState } from 'wicked-crew-api-types';
import { deliveryFreezeApi } from '../src/api/deliveryFreeze.js';
import type { DomainModel } from '../src/api/domainModel-wire.js';
import * as rigor from '../src/api/rigorPreview.js';
import type { CoreEvent, SessionView, WorkUnit } from '../src/api/types.js';
import { deliveryReceiptOf, receiptWords } from '../src/board/assuranceModel.js';
import { plainGateQuestion } from '../src/board/deskWords.js';
import { activityRows } from '../src/board/liveActivity.js';
import { rollingSummary } from '../src/board/liveTurn.js';
import { powerTimeline } from '../src/board/powerMode.js';
import { RigorRunPanel } from '../src/components/chat/RigorRunPanel.js';
import { DeliveryFreezeSwitch } from '../src/components/DeliveryFreezeSwitch.js';
import { DomainModelView } from '../src/components/DomainModelView.js';
import { PowerThread } from '../src/components/session/PowerMode.js';
import { builtByWords, turnsOf } from '../src/editors/apps/appTurns.js';
import { useDeliveryFreezeStore } from '../src/store/deliveryFreeze.js';
import { makeUnit, makeView } from './factories.js';

const BUILT = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'domain-v3', 'model-built.crew.json'), 'utf8')) as DomainModel;
const R = 'r-82';
const T = (s: number): number => 1_800_000_000_000 + s * 1000;
const ev = (x: Array<Record<string, unknown>>): CoreEvent[] => x as unknown as CoreEvent[];
beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('checks joined for a delivery: each keeps the tree it saw', () => {
  const gate = (ord: number, ran: string[], tree: string | null): Record<string, unknown> => ({ type: 'gateEvaluated', ord, assurance: { mode: 'full', required: ['judge'], ran, skipped: [], creator: 'claude', evaluator: null, judge: ran.includes('judge') ? 'codex' : null, tree, attempt: 0 } });
  const view = (tree: string | null) => makeView({ id: R, status: 'awaiting_human', ...(tree !== null ? { verified_tree: tree } : {}) } as never, [1, 2, 3].map((ord) => makeUnit({ id: `${R}:u${ord}`, session_id: R, ord, status: 'done' } as never)));
  const words = (tree: string | null, log: Array<Record<string, unknown>>) => { const w = receiptWords(deliveryReceiptOf(view(tree), ev(log))!); return [w.ran, w.where]; };
  it('all on one tree: one line, as before', () => {
    expect(words('aaaaaaa1', [gate(1, ['repo_checks'], 'aaaaaaa1'), gate(2, ['judge'], 'aaaaaaa1')])).toEqual(['ran: repo checks, judge', 'tree aaaaaaa']);
  });
  it('the judge saw an older tree: never the last one for all', () => {
    expect(words('bbbbbbb2', [gate(1, ['judge'], 'aaaaaaa1'), gate(2, ['repo_checks'], 'bbbbbbb2')])).toEqual(['ran: judge (tree aaaaaaa), repo checks (tree bbbbbbb)', 'last verified tree bbbbbbb']);
    expect(words('bbbbbbb2', [gate(1, ['judge'], 'aaaaaaa1'), gate(2, ['judge'], 'bbbbbbb2')])[0]).toBe('ran: judge (trees aaaaaaa, bbbbbbb)');
  });
  it('a check with no tree on record says so, and the last verified tree stays', () => {
    expect(words('bbbbbbb2', [gate(1, ['repo_checks'], null)])).toEqual(['ran: repo checks (tree not recorded)', 'last verified tree bbbbbbb']);
    expect(words('bbbbbbb2', [gate(1, ['judge'], null), gate(2, ['judge'], 'bbbbbbb2')])[0]).toBe('ran: judge (tree bbbbbbb, one not recorded)');
    expect(words(null, [gate(1, ['repo_checks'], null)])).toEqual(['ran: repo checks', null]);
  });
  it("the engine's delivery receipt: its own checks speak for the delivered tree, a judge for the one it saw", () => {
    const lift = { type: 'deliverLiftEvaluated', ord: 3, assurance: { mode: 'full', required: [], ran: ['repo_checks', 'judge'], skipped: [], creator: 'claude', evaluator: null, judge: 'codex', tree: 'ccccccc3', attempt: 0 } };
    expect(words('bbbbbbb2', [gate(1, ['repo_checks', 'judge'], 'aaaaaaa1'), lift])).toEqual(['ran: repo checks, judge (tree aaaaaaa)', 'delivered tree ccccccc']);
    expect(words('ccccccc3', [gate(1, ['repo_checks', 'judge'], 'ccccccc3'), lift])).toEqual(['ran: repo checks, judge', 'tree ccccccc']);
  });
});

describe('hand-off rows', () => {
  const st = (step: HandoffStep['step'], status: HandoffStep['status'], ord: number | null): HandoffStep => ({ step, status, ord, round: 1, seat: step === 'review' ? 'codex' : null, at: T(1), summary: null } as HandoffStep);
  const review = (reviewed: boolean, line: string) => ({ fact: 'x', reviewed, independent: reviewed, level: null, line, words: line, explanation: '', tone: 'neutral', required: null, judge: null, verdict: null, attempt: 0, policy: { version: 1 } });
  const rows = (steps: HandoffStep[], unit: Record<string, unknown>): string[] => {
    const power = { on: true, available: true, refusedReason: null, rigor: 'high', plan: null, history: [], toggles: [], orchestrator: { cli: 'claude', ord: 2, turns: 1, inTurn: false, sessionRestarts: 0 }, checkpoints: 0, handoff: { round: 1, maxRounds: 3, steps }, pause: null, outcome: null } as unknown as PowerState;
    const view = makeView({ id: R, status: 'completed', power } as never, [makeUnit({ id: `${R}:review`, session_id: R, ord: 3, status: 'done', assigned_cli: 'codex', ...unit } as never) as WorkUnit]) as SessionView;
    render(<PowerThread view={view} power={power} part="handoff" items={powerTimeline([], power)} />);
    return within(screen.getByTestId('power-handoff')).getAllByTestId('power-handoff-row').map((r) => r.textContent ?? '');
  };
  it('recorded: passed, approved, and a review crew serves as accepted', () => {
    const [checks, rev] = rows([st('checks', 'passed', null), st('review', 'passed', 3)], {});
    expect(checks).toContain('✓ Passed'); expect(rev).toContain('✓ Approved');
    cleanup();
    expect(rows([st('review', 'running', 3)], { review: review(true, 'Reviewed by another agent (Codex)') })[0]).toContain('✓ Approved');
  });
  it('the last record is missing: finished, never approved or passed', () => {
    const all = rows([st('checks', 'running', null), st('review', 'running', 3)], {});
    for (const r of all) { expect(r).toContain('Finished, result not recorded'); expect(r).not.toMatch(/Approved|Passed/); }
  });
  it("finished although the reviewer asked for changes: crew's own sentence, not an approval and not a gap", () => {
    const [r] = rows([st('review', 'running', 3)], { review: review(false, 'Codex asked for changes') });
    expect(r).toContain('Codex asked for changes'); expect(r).not.toMatch(/Approved|not recorded/);
  });
});

describe('test runs', () => {
  const run = (id: string, s: number, ok: boolean | null): Record<string, unknown> => ({ type: 'toolActivity', session: R, ord: 2, attempt: 0, id, state: 'finished', tool: 'Bash', target: 'npm test', ok, ts: T(s) });
  const log = (...r: Array<Record<string, unknown>>) => ev([{ type: 'unitDispatched', session: R, ord: 2, attempt: 0, ts: T(0) }, ...r]);
  it('one row: passed, failed, or only that they ran', () => {
    expect([true, false, null].map((ok) => activityRows(log(run('a', 1, ok)), 2)[0]!.text)).toEqual(['Tests passed · `npm test`', 'Tests failed · `npm test`', 'Ran the tests · `npm test` · result not recorded']);
  });
  it('the summary of a turn', () => {
    const say = (...oks: Array<boolean | null>) => rollingSummary(log(...oks.map((ok, i) => run(`t${i}`, 30 + i, ok))), 2, T(50));
    expect([say(true), say(false), say(null)]).toEqual(['Ran the tests: passed', 'Ran the tests: failed', 'Ran the tests: result not recorded']);
    expect([say(true, true), say(true, false), say(null, null), say(true, null), say(false, null)]).toEqual(['Ran the tests 2 times: all passed', 'Ran the tests 2 times: 1 failed', 'Ran the tests 2 times: results not recorded', 'Ran the tests 2 times: 1 passed, 1 without a recorded result', 'Ran the tests 2 times: 1 failed, 1 without a recorded result']);
  });
  it('a power run\'s activity: counts, or none', () => {
    const row = (counts: object) => { const acts = powerTimeline(ev([{ type: 'powerActivity', session: R, ord: 2, kind: 'test', command: 'npm test', at: T(1), ts: T(1), seq: 1, ...counts }]), null).find((i) => i.kind === 'acts') as { rows: Array<{ lead: string; tail: string | null; tone: string }> }; return [acts.rows[0]!.lead, acts.rows[0]!.tail, acts.rows[0]!.tone]; };
    expect(row({ passed: 14, failed: 0 })).toEqual(['Tests passed', '14 passed', 'pass']);
    expect(row({ failed: 2 })).toEqual(['Tests failed', '2 failed', 'fail']);
    expect(row({})).toEqual(['Ran the tests', 'result not recorded', 'plain']);
  });
});

it('run evidence: a kind of evidence is named; a bare mark never counts as an independent review', async () => {
  vi.spyOn(rigor, 'readRigor').mockResolvedValue({ profiles: ['auto'], seats: { ready: ['claude'] } } as never);
  vi.spyOn(rigor, 'readRigorEvidence').mockResolvedValue({ requested: { profile: 'auto' }, actual: { units: [
    { role: 'reviewer', seat: 'codex', evidence: 'E3', counted_as_independent: true }, { role: 'reviewer', seat: 'pi', kind: 'review', counted_as_independent: true } ] } } as never);
  render(<RigorRunPanel runId="r" running={false} />);
  const details = (await screen.findByText('Rigor and run evidence')).parentElement as HTMLDetailsElement;
  details.open = true; fireEvent(details, new Event('toggle'));
  const list = within(await screen.findByLabelText('Recorded results')).getAllByRole('listitem').map((x) => x.textContent);
  expect(list).toEqual(['reviewer · codex · Independent review', 'reviewer · pi · review · Marked as independent, no evidence recorded']);
});

it('a domain statement: who checked it, only where the model says', () => {
  const words = async (checkedBy: 'codex' | 'you' | null) => {
    const model = { ...BUILT, statements: BUILT.statements.map((s) => (s.status === 'Checked' ? { ...s, checkedBy } : s)) } as DomainModel;
    render(<DomainModelView repoId="payroll" model={model} tab="rules" onRuled={async () => null} />);
    await userEvent.click(screen.getAllByTestId('domain-sentence')[0]!);
    const text = screen.getByTestId('domain-sentence-statements').textContent ?? ''; cleanup(); return text;
  };
  return Promise.resolve().then(async () => {
    expect(await words('codex')).toContain('Checked by a second helper');
    expect(await words('you')).toContain('Checked by you');
    const none = await words(null); expect(none).toContain('Checked. By whom is not recorded'); expect(none).not.toContain('second helper');
  });
});

it('an app change: every recorded builder; an older record holds only the last one and says so', () => {
  const turn = (o: object) => turnsOf({ turns: [{ runId: 'a', message: 'm', state: 'landed', at: 1, builder: 'codex', ...o }] } as never)[0]!;
  expect(builtByWords(turn({ builders: ['codex'] }))).toBe('Built by Codex');
  expect(builtByWords(turn({ builders: ['claude', 'codex', 'claude'] }))).toBe('Built by Claude Code and Codex');
  expect(builtByWords(turn({}))).toBe('Last built by Codex');
  expect(builtByWords(turn({ builder: null }))).toBeNull();
});

it("a job held for a review: which review is the engine's own word; nobody is named as the one who requires it", () => {
  const ask = (need: string) => plainGateQuestion(`REVIEW_REQUIRED: step 4 needs ${need} for this version. Choose an eligible reviewer or revise the plan. Your work is saved.`, 'review_required');
  expect(ask('an independent review by another agent')).toBe('This job needs a review by another agent before it can go on. Decide what happens next.');
  expect(ask('a verified different model')).toContain('needs a review with a different model');
  expect(ask('a fresh review session')).toContain('needs a review in a fresh session');
  expect(plainGateQuestion(undefined, 'review_required')).toBe('This job needs a review before it can go on. Decide what happens next.');
});

describe('freeze deliveries', () => {
  it('frozen with nobody on record: the reason is shown and the switch still turns it off', async () => {
    const why = 'Crew could not read its record of the freeze, so deliveries stay frozen until you turn this off.';
    act(() => useDeliveryFreezeStore.setState({ status: 'ready', state: { frozen: true, since: null, by: null, reason: why }, busy: false, error: null } as never));
    const put = vi.spyOn(deliveryFreezeApi, 'put').mockResolvedValue({ frozen: false, since: null, by: null, reason: null });
    render(<DeliveryFreezeSwitch />);
    expect(screen.getByTestId('delivery-freeze-banner').textContent).toBe(`❄ Deliveries frozen · ${why}`);
    await userEvent.click(screen.getByTestId('delivery-freeze-open'));
    await userEvent.click(screen.getByTestId('delivery-freeze-confirm-btn'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ frozen: false }));
  });
});
