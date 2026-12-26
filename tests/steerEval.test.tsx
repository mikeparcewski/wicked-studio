import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../src/api/errors.js';
import type { SteeringRule } from '../src/api/steering.js';
import type { EvalResult } from '../src/api/testing.js';
import { coverageByType, draftRequest, evalCaveats, gapsByType, historyStores, ruleEvalStatus, storeMatch } from '../src/board/evalModel.js';
import { effectCounts } from '../src/board/calmSteer.js';
import { steerTotals } from '../src/board/steerModel.js';
import { EvaluateSurface } from '../src/components/steer/EvaluateSurface.js';
import { ruleFacets, SteerSurface } from '../src/components/steer/SteerSurface.js';
import { groupEvalRuns } from '../src/components/EvalHistory.js';
import { useEvalReportStore } from '../src/store/evalReport.js';
import { useSteerDraft } from '../src/store/steerDraft.js';
import { importRuleFile } from '../src/board/steerImport.js';

/** The calm page keeps every way to add or manage behind the header's ⋯ menu (Add a rule first): open it, then pick the move. */
async function more(user: ReturnType<typeof userEvent.setup>, testId: string): Promise<void> {
  await user.click(await screen.findByTestId('steer-more-button'));
  await user.click(await screen.findByTestId(testId));
}

/**
 * DES-steer-eval §3.2–3.3: the Evaluate numbers carry their context, and Draft rules hands the gaps
 * to Steer's assistant without sending anything. The fixtures are the SHAPE of the live :7701 data
 * this lane read (lanes/studio-steer-eval/raw): every "caught" a good sample left alone, rules in
 * force that mostly carry no effect, and a persisted run judged against a temp rule store.
 */

const listConformanceRules = vi.fn();
const upsertConformanceRule = vi.fn();
const retireConformanceRule = vi.fn();
const apiFetch = vi.fn();

vi.mock('../src/api/client.js', () => ({
  api: {
    listConformanceRules: (...a: unknown[]) => listConformanceRules(...a),
    retireConformanceRule: (...a: unknown[]) => retireConformanceRule(...a),
    upsertConformanceRule: (...a: unknown[]) => upsertConformanceRule(...a),
    listClaims: () => Promise.reject(new Error('not in this fixture')),
  },
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));

const DAEMON = '/srv/crew/.wicked-crew/core.db';
const TEMP = '/var/folders/x/T/testing-real-ABC/core.db';

function res(id: string, kind: 'good' | 'bad', type: string, verdict: EvalResult['verdict'], fired: string[] = [], nearest?: { rule_id: string; similarity: number }[]): EvalResult {
  return {
    sample: { id, description: `behaviour ${id}`, kind, steering_type: type },
    expected: kind === 'bad' ? 'deny' : 'allow',
    fired,
    verdict,
    ...(nearest !== undefined ? { nearest_rules: nearest } : {}),
  } as EvalResult;
}

/** Live shape: two good samples left alone ("caught"), three bad ones uncovered. */
const RESULTS: EvalResult[] = [
  res('g1', 'good', 'security', 'caught'),
  res('g2', 'good', 'development', 'caught'),
  res('b1', 'bad', 'security', 'gap', [], [{ rule_id: 'SEC-1', similarity: 0.7 }]),
  res('b2', 'bad', 'security', 'gap'),
  res('b3', 'bad', 'development', 'gap'),
];
const SUMMARY = { total: 5, caught: 2, gaps: 3, false_positives: 0 };

function rule(id: string, effect?: SteeringRule['effect']): SteeringRule {
  return { id, rule_type: 'policy', statement: `rule ${id}`, severity: 'warn', confidence: 0.8, targets: {}, provenance: { source: 'ui', source_kinds: ['doc'] }, steering_type: 'security', ...(effect !== undefined ? { effect } : {}) } as SteeringRule;
}
/** 10 rules in force: one allows, one adds conditions, none blocks, eight guidance. */
const RULES = [rule('A-1', 'allow'), rule('A-2', 'allow_with_conditions'), ...Array.from({ length: 8 }, (_, i) => rule(`G-${i}`))];

function summaryRow(id: string, at: number, store: string): Record<string, unknown> {
  return { id, created_at: at, actor: 'local', corpus: null, type_filter: null, rule_store: store, summary: SUMMARY, per_type: {}, degraded: 'facet-only' };
}

function wire(opts: { top?: string; daemon?: string | null } = {}): void {
  const top = opts.top ?? TEMP;
  apiFetch.mockImplementation((path: unknown) => {
    const p = String(path);
    if (p === '/testing/evals') return Promise.resolve({ runs: [summaryRow('r3', 300, top), summaryRow('r2', 200, TEMP), summaryRow('r1', 100, DAEMON)] });
    if (p === '/testing/evals/r3') return Promise.resolve({ ...summaryRow('r3', 300, top), results: RESULTS });
    if (p === '/diagnostics') {
      return opts.daemon === null ? Promise.reject(new ApiError(404, 'Not Found'))
        : Promise.resolve({ stores: [{ name: 'core.db', path: opts.daemon ?? DAEMON, bytes: 1 }, { name: 'core.db.bus', path: `${DAEMON}.bus`, bytes: 1 }] });
    }
    return Promise.reject(new ApiError(404, 'Not Found'));
  });
}

beforeEach(() => {
  apiFetch.mockReset();
  listConformanceRules.mockReset();
  listConformanceRules.mockResolvedValue({ rules: RULES });
  useEvalReportStore.setState({ latest: null });
  useSteerDraft.setState({ seed: null });
});
afterEach(() => cleanup());

describe('the folds', () => {
  it('storeMatch: the daemon’s own store, another store, or unknown when either side is missing', () => {
    expect(storeMatch(DAEMON, DAEMON)).toBe('daemon');
    expect(storeMatch(TEMP, DAEMON)).toBe('other');
    expect(storeMatch(null, DAEMON)).toBe('unknown');
    expect(storeMatch(TEMP, null)).toBe('unknown');
    expect(storeMatch('', DAEMON)).toBe('unknown');
    expect(historyStores([{ rule_store: TEMP }, { rule_store: DAEMON }, { rule_store: TEMP }, {}], DAEMON)).toEqual({ daemon: 1, other: 2, unknown: 1 });
  });

  it('steerTotals counts what carries an effect and what blocks', () => {
    expect(steerTotals([...RULES, rule('D-1', 'deny'), { ...rule('R-1', 'deny'), retired: true }])).toEqual({ live: 11, retired: 1, gating: 3, blocks: 1, guidance: 8 });
  });

  it('effectCounts names every kind of rule once, in the Steering page’s words, and adds up to the active rules', () => {
    const many = (n: number, effect?: SteeringRule['effect']) => Array.from({ length: n }, (_, i) => rule(`${effect ?? 'g'}-${i}`, effect));
    const eleven = [...many(5, 'deny'), ...many(2, 'allow_with_conditions'), ...many(4)];
    expect(effectCounts([...eleven, { ...rule('R-1', 'deny'), retired: true }])).toBe('5 block · 2 add conditions · 4 guidance only');
    expect(effectCounts([...many(1, 'deny'), ...many(1, 'warn'), ...many(1, 'allow_with_conditions'), ...many(1, 'allow')])).toBe('1 blocks · 1 warns · 1 adds conditions · 1 allows');
    expect(effectCounts([...many(2, 'warn'), ...many(3, 'allow')])).toBe('2 warn · 3 allow');
    const sum = effectCounts(eleven).match(/\d+/gu)!.reduce((n, d) => n + Number(d), 0);
    expect(sum).toBe(steerTotals(eleven).live);
  });

  it('evalCaveats says the live findings in plain words, in reading order', () => {
    const c = evalCaveats({ summary: SUMMARY, results: RESULTS, totals: steerTotals(RULES), store: 'other', history: { daemon: 1, other: 2, unknown: 0 } });
    expect(c.map((x) => x.key)).toEqual(['no-bad-blocked', 'few-effects', 'other-store', 'history-stores']);
    expect(c[0]?.text).toBe('All 2 “caught” are good behaviours left alone. None of the 3 bad behaviours was blocked.');
    expect(c[1]?.text).toContain('Only 2 of 10 rules in force carry an effect, and none of them blocks');
    expect(c[2]?.text).toContain('judged against a different rule store, not this daemon’s');
    expect(c[3]?.text).toBe('2 of 3 saved runs were judged against another rule store; 1 against this daemon’s.');
  });

  it('evalCaveats stays quiet where the numbers need no caveat', () => {
    const blocked = [res('b1', 'bad', 'security', 'caught', ['D-1'])];
    expect(evalCaveats({ summary: { total: 1, caught: 1 }, results: blocked, totals: { live: 1, gating: 1, blocks: 1 }, store: 'daemon', history: { daemon: 1, other: 0, unknown: 0 } })).toEqual([]);
    // A mix: blocked bad samples AND good ones left alone — says the split.
    const mixed = [...blocked, res('g1', 'good', 'security', 'caught')];
    expect(evalCaveats({ summary: { total: 2, caught: 2 }, results: mixed, totals: null, store: 'unknown', history: null })[0]?.text)
      .toBe('1 of 1 bad behaviours were blocked; the other 1 “caught” are good behaviours left alone.');
  });

  it('coverage, gaps, the draft request and each rule’s eval status come off the engine’s rows', () => {
    expect(coverageByType(RESULTS)).toEqual([
      { type: 'security', total: 3, caught: 1, blocked: 0, passed: 1, bad: 2, gaps: 2, falsePositives: 0 },
      { type: 'development', total: 2, caught: 1, blocked: 0, passed: 1, bad: 1, gaps: 1, falsePositives: 0 },
    ]);
    const groups = gapsByType(RESULTS);
    expect(groups.map((g) => [g.type, g.gaps.length])).toEqual([['security', 2], ['development', 1]]);
    expect(draftRequest('security', groups[0]!.gaps)).toBe('Draft Security rules that would block these behaviours (each is a gap in the last eval):\n- behaviour b1\n- behaviour b2');
    expect([...ruleEvalStatus(RESULTS)]).toEqual([['SEC-1', 'near-gap']]);
  });
});

describe('the Evaluate surface on the live shape', () => {
  it('one row per steering type in plain words; the detail leads with bad-blocked; every caveat sits beside the numbers', async () => {
    const user = userEvent.setup();
    wire();
    render(<EvaluateSurface navigate={vi.fn()} />);
    const rows = await screen.findAllByTestId('evaluate-type-row');
    // Both types have gaps (amber); the canonical order breaks the tie.
    expect(rows.map((r) => [r.getAttribute('data-steering-type'), r.getAttribute('data-tone')])).toEqual([['development', 'warn'], ['security', 'warn']]);
    expect(rows[1]).toHaveTextContent('Security rules');
    expect(rows[1]).toHaveTextContent('Blocked 0 of 2 bad behaviours · 2 gaps: not covered by any rule');
    // No ids on the face: the row names the type and the numbers, never the run or a sample id.
    expect(rows[1]).not.toHaveTextContent('r3');
    const card0 = screen.getByTestId('evaluate-measures');
    await user.click(screen.getByTestId('evaluate-all-behaviours'));
    const caught = await screen.findByTestId('evaluate-stat-caught');
    expect(caught).toHaveTextContent('0 of 3');
    expect(caught).toHaveTextContent('bad behaviours blocked · 2 good left alone');
    await user.click(screen.getByTestId('evaluate-back'));
    expect(card0).not.toBeInTheDocument();
    const card = await screen.findByTestId('evaluate-measures');
    await waitFor(() => expect(card.getAttribute('data-store')).toBe('other'));
    const keys = within(card).getAllByTestId('evaluate-caveat').map((li) => li.getAttribute('data-caveat'));
    expect(keys).toEqual(['no-bad-blocked', 'few-effects', 'other-store', 'history-stores']);
    // Nothing on this surface wrote anything.
    expect(apiFetch.mock.calls.every(([, init]) => (init as { method?: string } | undefined)?.method === undefined)).toBe(true);
  });

  it('the summary is first on the page: bad blocked, good allowed, rules with an effect, and the way to the results', async () => {
    const user = userEvent.setup();
    wire();
    render(<EvaluateSurface navigate={vi.fn()} />);
    const overview = await screen.findByTestId('evaluate-overview');
    expect(within(overview).getByRole('heading', { name: '3 gaps to review' })).toBeInTheDocument();
    expect(within(overview).getByRole('meter', { name: 'Bad behaviours blocked' })).toHaveAttribute('aria-valuenow', '0');
    expect(within(overview).getAllByTestId('evaluate-rate').map((r) => r.textContent)).toEqual(['Bad behaviours blocked0 of 3', 'Good behaviours allowed2 of 2']);
    expect(overview).toHaveTextContent('5 samples · All steering types · Built-in behaviours');
    await waitFor(() => expect(screen.getByTestId('evaluate-overview-rules')).toHaveTextContent('2 of 10 have an effect'));
    expect(screen.getByTestId('evaluate-overview-rules')).toHaveTextContent('1 adds conditions · 1 allows · 8 guidance only');
    expect(overview.compareDocumentPosition(screen.getByTestId('evaluate-recommended')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.getByTestId('evaluate-results-fold')).not.toHaveAttribute('open');
    await user.click(screen.getByTestId('evaluate-overview-results'));
    expect(screen.getByTestId('evaluate-results-fold')).toHaveAttribute('open');
  });

  it('the summary claims no rate where there is none: no run, no samples of a kind, rules or results that could not be read', async () => {
    wire();
    const wired = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: unknown) => (path === '/testing/evals/r3'
      ? Promise.resolve({ ...summaryRow('r3', 300, DAEMON), results: [res('g1', 'good', 'security', 'caught')] }) : wired(path)));
    listConformanceRules.mockRejectedValue(new Error('down'));
    render(<EvaluateSurface navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId('evaluate-rate')[0]).toHaveTextContent('Bad behaviours blockedNo samples'));
    expect(screen.queryByRole('meter', { name: 'Bad behaviours blocked' })).toBeNull();
    await waitFor(() => expect(screen.getByTestId('evaluate-overview-rules')).toHaveTextContent('Current rules couldn’t be read.'));
    cleanup();

    apiFetch.mockImplementation((path: unknown) => (path === '/testing/evals' ? Promise.resolve({ runs: [] }) : Promise.reject(new ApiError(404, 'Not Found'))));
    render(<EvaluateSurface navigate={vi.fn()} />);
    expect(await screen.findByTestId('evaluate-overview')).toHaveTextContent('No samples to assess');
    expect(screen.queryByTestId('evaluate-rate')).toBeNull();
    cleanup();

    apiFetch.mockRejectedValue(new ApiError(500, 'store busy'));
    render(<EvaluateSurface navigate={vi.fn()} />);
    await screen.findByTestId('evaluate-read-error');
    expect(screen.queryByTestId('evaluate-overview')).toBeNull();
  });

  it('a run against the daemon’s own store carries no store caveat', async () => {
    wire({ top: DAEMON });
    render(<EvaluateSurface navigate={vi.fn()} />);
    const card = await screen.findByTestId('evaluate-measures');
    await waitFor(() => expect(card.getAttribute('data-store')).toBe('daemon'));
    expect(within(card).queryByText(/different rule store/)).toBeNull();
  });

  it('a daemon without diagnostics: no guess about stores either way', async () => {
    wire({ daemon: null });
    render(<EvaluateSurface navigate={vi.fn()} />);
    const card = await screen.findByTestId('evaluate-measures');
    await waitFor(() => expect(within(card).getAllByTestId('evaluate-caveat').length).toBe(2));
    expect(card.getAttribute('data-store')).toBe('unknown');
  });
});

describe('Draft rules: Evaluate → Steer’s assistant, typed in, never sent', () => {
  it('seeds the request for the gap’s type and Steer opens the assistant with it in the composer', async () => {
    const user = userEvent.setup();
    wire();
    const navigate = vi.fn();
    render(<EvaluateSurface navigate={navigate} />);
    // A type's row opens its detail; its gaps carry Draft rules.
    await user.click((await screen.findAllByTestId('evaluate-type-row')).find((r) => r.getAttribute('data-steering-type') === 'security')!);
    expect(screen.getByTestId('evaluate-detail')).toHaveAttribute('data-steering-type', 'security');
    const drafts = await screen.findAllByTestId('evaluate-draft');
    expect(drafts).toHaveLength(1);
    await user.click(drafts[0]!);
    expect(navigate).toHaveBeenCalledWith('/steering/policies?type=security');
    expect(useSteerDraft.getState().seed?.text).toBe(draftRequest('security', gapsByType(RESULTS)[0]!.gaps));
    cleanup();

    render(<SteerSurface pathname="/steering/policies" search="?type=security" runs={[]} navigate={vi.fn()} />);
    const dock = await screen.findByTestId('steer-dock');
    const input = within(dock).getByTestId('assist-input');
    expect((input as HTMLTextAreaElement).value).toContain('- behaviour b1\n- behaviour b2');
    // Taken once: a remount does not reopen it, and nothing was POSTed (the operator sends).
    expect(useSteerDraft.getState().seed).toBeNull();
    expect(apiFetch.mock.calls.some(([, init]) => (init as { method?: string } | undefined)?.method === 'POST')).toBe(false);
  });
});

describe('codex r1 fixes', () => {
  it('#1 Add a rule waits for the rules: a failed read cannot suggest an id that overwrites one', async () => {
    listConformanceRules.mockReset();
    listConformanceRules.mockRejectedValue(new Error('transient'));
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findByTestId('rules-error');
    // Add a rule is the ⋯ menu's first item: disabled (with its reason) until the rules have loaded.
    await userEvent.setup().click(screen.getByTestId('steer-more-button'));
    const add = screen.getByTestId('steer-add-rule');
    expect(screen.getAllByRole('menuitem')[0]).toBe(add);
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveTextContent('Once the rules have loaded');
    await userEvent.setup().click(add);
    expect(screen.queryByTestId('steering-form-id')).toBeNull();
  });

  it('#2 a run from another rule store puts no eval badge on this daemon’s rules; the daemon’s own run does', async () => {
    listConformanceRules.mockResolvedValue({ rules: [rule('SEC-1')] });
    wire({ top: TEMP });
    const { unmount } = render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    const row = await screen.findByTestId('rules-row');
    await screen.findByText(/another rule store/);
    expect(row).not.toHaveTextContent('nearest rule to a gap');
    unmount();
    wire({ top: DAEMON });
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('rules-row')).toHaveTextContent('nearest rule to a gap'));
  });

  it('#3 the history says which run tested another store, and splits its caught', async () => {
    const user = userEvent.setup();
    wire();
    render(<EvaluateSurface navigate={vi.fn()} />);
    const tags = await screen.findAllByTestId('eval-history-other-store');
    expect(tags.length).toBeGreaterThan(0);
    const row = screen.getAllByTestId('eval-history-row').find((r) => r.getAttribute('data-run-id') === 'r3')!;
    await user.click(within(row).getAllByRole('button')[0]!);
    expect(await within(row).findByTestId('eval-history-detail-other-store')).toBeInTheDocument();
    expect(within(row).getByTestId('eval-history-detail-summary')).toHaveTextContent('0 of 3 bad blocked · 2 good left alone');
  });

  it('#4 no eval, no claim; a corpus with no bad behaviours never says "every bad behaviour was blocked"', async () => {
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/testing/evals' ? Promise.resolve({ runs: [] }) : Promise.reject(new ApiError(404, 'Not Found'))));
    const { unmount } = render(<EvaluateSurface navigate={vi.fn()} />);
    expect(await screen.findByTestId('evaluate-results-empty')).toHaveTextContent('No evaluation yet');
    expect(screen.queryByTestId('evaluate-type-row')).toBeNull();
    expect(screen.getByTestId('evaluate-last-run')).toHaveTextContent('Never run');
    unmount();
    const goodOnly = [res('g1', 'good', 'security', 'caught')];
    apiFetch.mockImplementation((path: unknown) => {
      const p = String(path);
      if (p === '/testing/evals') return Promise.resolve({ runs: [summaryRow('g', 1, DAEMON)] });
      if (p === '/testing/evals/g') return Promise.resolve({ ...summaryRow('g', 1, DAEMON), summary: { total: 1, caught: 1, gaps: 0, false_positives: 0 }, results: goodOnly });
      return Promise.reject(new ApiError(404, 'Not Found'));
    });
    render(<EvaluateSurface navigate={vi.fn()} />);
    const row = await screen.findByTestId('evaluate-type-row');
    expect(row).toHaveTextContent('No bad behaviours in this set, so nothing could be blocked');
    expect(row).not.toHaveTextContent('Blocked all');
    expect(row.getAttribute('data-tone')).toBe('quiet');
    await userEvent.setup().click(row);
    expect(await screen.findByTestId('evaluate-gaps-none')).toHaveTextContent('this set has no bad behaviours, so nothing could be blocked');
  });

  it('#5 closing the assistant keeps its draft; reopening shows it again', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await more(user, 'steer-chat');
    const input = await screen.findByTestId('assist-input');
    expect(input).toHaveFocus();
    await user.type(input, 'keep this draft');
    await user.click(screen.getByTestId('assist-dock-toggle'));
    expect(screen.getByTestId('steer-dock')).not.toBeVisible();
    // Focus goes back to the menu button that opened it (the menu item is gone once picked).
    expect(screen.getByTestId('steer-more-button')).toHaveFocus();
    await more(user, 'steer-chat');
    expect(screen.getByTestId('steer-dock')).toBeVisible();
    expect(screen.getByTestId('assist-input')).toHaveValue('keep this draft');
  });

  it('#6 a warn effect carries an effect but does not block', () => {
    expect(steerTotals([rule('W-1', 'warn'), rule('G-1')])).toEqual({ live: 2, retired: 0, gating: 1, blocks: 0, guidance: 1 });
  });


});

describe('codex r1 #9 / r2 #4, #6 / r3 #1: a run made here, ordered without clocks', () => {
  it('shows until a history read STARTED after it answers; a failed refresh keeps it and says so', async () => {
    const user = userEvent.setup();
    let historyUp = true;
    apiFetch.mockImplementation((path: unknown, init?: { method?: string }) => {
      const p = String(path);
      if (p === '/testing/evals/run' && init?.method === 'POST') return Promise.resolve({ results: RESULTS, summary: SUMMARY, degraded: null });
      if (p === '/testing/evals') return historyUp ? Promise.resolve({ runs: [summaryRow('r3', 300, DAEMON)] }) : Promise.reject(new ApiError(503, 'down'));
      if (p === '/testing/evals/r3') return Promise.resolve({ ...summaryRow('r3', 300, DAEMON), results: RESULTS });
      if (p === '/diagnostics') return Promise.resolve({ stores: [{ name: 'core.db', path: DAEMON, bytes: 1 }] });
      return Promise.reject(new ApiError(404, 'Not Found'));
    });
    render(<EvaluateSurface navigate={vi.fn()} />);
    await user.click(await screen.findByTestId('evaluate-all-behaviours'));
    await waitFor(() => expect(screen.getByTestId('testing-evals-provenance')).toHaveTextContent('built-in sample set'));
    await user.click(screen.getByTestId('evaluate-back'));
    historyUp = false;
    await user.click(screen.getByTestId('evaluate-options-toggle'));
    await user.selectOptions(screen.getByTestId('testing-evals-type'), 'security');
    await user.type(screen.getByTestId('testing-evals-corpus'), 'evals:mine');
    await user.click(screen.getByTestId('testing-evals-run'));
    // The refresh after the run failed: the run made here is the answer, and the failure is said.
    expect(await screen.findByTestId('evaluate-refresh-failed')).toBeInTheDocument();
    // It was limited to one type, and the report does not carry which: the summary never claims all of them.
    expect(screen.getByTestId('evaluate-overview')).toHaveTextContent('5 samples · evals:mine');
    expect(screen.getByTestId('evaluate-overview')).not.toHaveTextContent('All steering types');
    await user.click(screen.getByTestId('evaluate-all-behaviours'));
    await waitFor(() => expect(screen.getByTestId('testing-evals-provenance')).toHaveTextContent('Corpus: evals:mine'));
    expect(useEvalReportStore.getState().latest).not.toBeNull();
  });

  it('a deposit older than a read that answered is retired for good, whatever the clocks say', async () => {
    useEvalReportStore.setState({ latest: { report: { results: RESULTS, summary: SUMMARY, degraded: null }, corpus: 'mine', at: Date.now() + 3_600_000, seq: 0 } });
    wire();
    render(<EvaluateSurface navigate={vi.fn()} />);
    await userEvent.setup().click(await screen.findByTestId('evaluate-all-behaviours'));
    await waitFor(() => expect(screen.getByTestId('testing-evals-provenance')).toHaveTextContent('Corpus: built-in sample set'));
    await waitFor(() => expect(useEvalReportStore.getState().latest).toBeNull());
  });
});

describe('codex r2 fixes', () => {
  it('#1 a failed refresh keeps the rules (and the create form’s collision list) and says so', async () => {
    listConformanceRules.mockReset();
    listConformanceRules.mockResolvedValueOnce({ rules: [rule('PAT-100')] }).mockRejectedValue(new Error('transient'));
    wire();
    const user = userEvent.setup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findByTestId('rules-row');
    await more(user, 'steer-refresh');
    expect(await screen.findByTestId('steer-refresh-failed')).toBeInTheDocument();
    expect(screen.getAllByTestId('rules-row')).toHaveLength(1);
    // The create form still knows PAT-100 is taken.
    await more(user, 'steer-add-rule');
    const id = await screen.findByTestId('steering-form-id');
    await user.clear(id);
    await user.type(id, 'PAT-100');
    expect(screen.getByTestId('steering-form-save')).toBeDisabled();
  });

  it('#2 a late create save closes only its own opening', async () => {
    let resolveSave: (v: unknown) => void = () => {};
    upsertConformanceRule.mockImplementation(() => new Promise((r) => { resolveSave = r; }));
    wire();
    const user = userEvent.setup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    await more(user, 'steer-add-rule');
    await user.type(await screen.findByTestId('steering-form-statement'), 'First rule statement');
    await user.click(screen.getByTestId('steering-form-save'));
    await user.click(screen.getByTestId('steering-form-cancel'));
    await more(user, 'steer-add-rule');
    await user.type(await screen.findByTestId('steering-form-statement'), 'Second draft');
    resolveSave({ rule: rule('PAT-001') });
    await waitFor(() => expect(listConformanceRules.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByTestId('steering-form-statement')).toHaveValue('Second draft');
  });

  it('#3 a kept assistant authors for the page’s current type', async () => {
    const user = userEvent.setup();
    wire();
    const { rerender } = render(<SteerSurface pathname="/steering/policies" search="?type=architecture" runs={[]} navigate={vi.fn()} />);
    await more(user, 'steer-chat');
    expect(screen.getByTestId('steer-dock')).toHaveTextContent('Steering · Architecture');
    await user.click(screen.getByTestId('assist-dock-toggle'));
    rerender(<SteerSurface pathname="/steering/policies" search="?type=security" runs={[]} navigate={vi.fn()} />);
    await more(user, 'steer-chat');
    expect(screen.getByTestId('steer-dock')).toHaveTextContent('Steering · Security');
  });



  it('#7 runs from different rule stores never fold into one history group', () => {
    const a = summaryRow('a', 2, DAEMON) as never;
    const b = summaryRow('b', 1, TEMP) as never;
    expect(groupEvalRuns([a, b])).toHaveLength(2);
  });

  it('#8 Import is a modal: focus moves in, and back to the menu that opened it on close', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    await more(user, 'steer-import');
    expect(screen.getByTestId('steer-import-type')).toHaveFocus();
    expect(document.querySelector('.wk-se-scroll')?.hasAttribute('inert')).toBe(true);
    await user.click(screen.getByTestId('steer-import-cancel'));
    expect(screen.getByTestId('steer-more-button')).toHaveFocus();
    expect(document.querySelector('.wk-se-scroll')?.hasAttribute('inert')).toBe(false);
  });

  it('#9 MCP is a choice in the type picker; the picker holds one choice', async () => {
    wire();
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<SteerSurface pathname="/steering/policies" search="?mcp=1" runs={[]} navigate={navigate} />);
    // No rule here governs MCP calls: the list is empty because of the filter, and says so.
    expect(await screen.findByTestId('steer-rules-empty')).toHaveTextContent('No MCP policies yet.');
    const pick = screen.getByTestId('steer-type-pick') as HTMLSelectElement;
    expect(pick.value).toBe('mcp');
    // Picking a type sets that type alone, as the other choices do.
    await user.selectOptions(pick, 'security');
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies?type=security');
    await user.selectOptions(pick, 'all');
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies');
  });

  it('#5 the tag filter (targets, applies_to) is back', async () => {
    const user = userEvent.setup();
    listConformanceRules.mockResolvedValue({ rules: [{ ...rule('A-1'), applies_to: ['build'] }, rule('B-1')] });
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    expect(ruleFacets({ ...rule('A-1'), applies_to: ['build'], targets: { project: 'payments' } } as SteeringRule)).toContain('project=payments');
    // The tag filter sits with the quiet search: open it first.
    await user.click(screen.getByTestId('steer-search-open'));
    await user.type(screen.getByTestId('steer-facet-input'), 'applies_to=build');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getAllByTestId('rules-row').map((r) => r.getAttribute('data-rule-id'))).toEqual(['A-1']));
  });
});

describe('MCP in the type picker (operator 2026-11-12)', () => {
  const mcpRule = (id: string): SteeringRule => ({ ...rule(id), applies_to: ['mcp:jira/create_issue'] });

  it('lists MCP after the seven types, counts the rules that govern MCP calls, and opens them', async () => {
    listConformanceRules.mockResolvedValue({ rules: [...RULES, mcpRule('MCP-POL-100'), { ...rule('OPS-1'), steering_type: 'operations', applies_to: ['mcp'] } as SteeringRule] });
    wire();
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<SteerSurface pathname="/steering/policies" search="" runs={[]} navigate={navigate} />);
    await screen.findAllByTestId('rules-row');
    const pick = screen.getByTestId('steer-type-pick') as HTMLSelectElement;
    const options = [...pick.querySelectorAll('option')];
    expect(options.map((o) => o.value)).toEqual(['all', 'architecture', 'development', 'security', 'testing', 'operations', 'compliance', 'design-ux', 'mcp']);
    expect(pick.querySelector('option[value="mcp"]')).toHaveTextContent('MCP (2)');
    await user.selectOptions(pick, 'mcp');
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies?mcp=1');
  });

  it('the picker follows the address it navigated to', async () => {
    listConformanceRules.mockResolvedValue({ rules: [...RULES, mcpRule('MCP-POL-100')] });
    wire();
    const user = userEvent.setup();
    const navigate = vi.fn();
    const { rerender } = render(<SteerSurface pathname="/steering/policies" search="?mcp=1" runs={[]} navigate={navigate} />);
    await screen.findAllByTestId('rules-row');
    const pick = (): HTMLSelectElement => screen.getByTestId('steer-type-pick') as HTMLSelectElement;
    expect(pick().value).toBe('mcp');
    await user.selectOptions(pick(), 'security');
    rerender(<SteerSurface pathname="/steering/policies" search={new URL(String(navigate.mock.calls.at(-1)?.[0]), 'http://x').search} runs={[]} navigate={navigate} />);
    await waitFor(() => expect(screen.getAllByTestId('rules-row')).toHaveLength(RULES.length + 1));
    expect(pick().value).toBe('security');
    expect(screen.queryByTestId('steer-mcp-note')).toBeNull();
  });

  it('on the MCP choice the list is the MCP rules of every type, and Add a rule opens an MCP policy', async () => {
    listConformanceRules.mockResolvedValue({ rules: [...RULES, mcpRule('MCP-POL-100'), { ...rule('OPS-1'), steering_type: 'operations', applies_to: ['mcp'] } as SteeringRule] });
    wire();
    const user = userEvent.setup();
    render(<SteerSurface pathname="/steering/policies" search="?mcp=1" runs={[]} navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId('rules-row').map((r) => r.getAttribute('data-rule-id')).sort()).toEqual(['MCP-POL-100', 'OPS-1']));
    await more(user, 'steer-add-rule');
    expect((await screen.findByTestId('steering-form-id') as HTMLInputElement).value).toBe('MCP-POL-101');
  });

  it('a type with MCP (the table can make that address) is its own entry; picking the type alone is a change', async () => {
    wire();
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<SteerSurface pathname="/steering/policies" search="?type=security&mcp=1" runs={[]} navigate={navigate} />);
    await screen.findByTestId('steer-rules-empty');
    const pick = screen.getByTestId('steer-type-pick') as HTMLSelectElement;
    expect(pick.value).toBe('type+mcp');
    expect(pick.selectedOptions[0]).toHaveTextContent('Security · MCP (0)');
    expect(screen.getByTestId('steer-mcp-note')).toBeInTheDocument();
    expect(screen.getByTestId('steer-rules-empty')).toHaveTextContent('No rule matches these filters.');
    await user.selectOptions(pick, 'security');
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies?type=security');
  });
});

describe('codex r3 fixes', () => {
  it('#3 a failed rules read claims no counts', async () => {
    listConformanceRules.mockReset();
    listConformanceRules.mockRejectedValue(new Error('503'));
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findByTestId('rules-error');
    const sentence = screen.getByTestId('steer-sentence');
    expect(sentence).toHaveTextContent('Couldn’t read your rules just now.');
    expect(sentence.textContent).not.toMatch(/\d/);
    // The type picker counts nothing over a failed read.
    expect([...screen.getByTestId('steer-type-pick').querySelectorAll('option')].every((o) => !/\d/.test(o.textContent ?? ''))).toBe(true);
  });

  it('#4 the Table layout keeps the same type, MCP and unused filters (studio#689 ruling b)', async () => {
    wire();
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<SteerSurface pathname="/steering/policies" search="?type=security&mcp=1&usage=unused" runs={[]} navigate={navigate} />);
    await user.click(await screen.findByTestId('steer-layout-table'));
    const q = new URL(String(navigate.mock.calls.at(-1)?.[0]), 'http://x').searchParams;
    expect([q.get('type'), q.get('mcp'), q.get('usage'), q.get('view')]).toEqual(['security', '1', 'unused', 'table']);
  });
});

describe('codex r4 fixes', () => {
  it('#1 a nearest rule from another store is named, not linked into this daemon’s rules', async () => {
    const user = userEvent.setup();
    wire({ top: TEMP });
    const { unmount } = render(<EvaluateSurface navigate={vi.fn()} />);
    await screen.findByTestId('evaluate-measures');
    await waitFor(() => expect(screen.getByTestId('evaluate-measures').getAttribute('data-store')).toBe('other'));
    await user.click(screen.getByTestId('evaluate-all-behaviours'));
    await user.click(screen.getAllByTestId('testing-evals-gap-toggle')[0]!);
    expect(screen.getByTestId('testing-evals-nearest-foreign')).toHaveTextContent('SEC-1');
    expect(screen.queryByTestId('testing-evals-nearest-link')).toBeNull();
    unmount();
    wire({ top: DAEMON });
    render(<EvaluateSurface navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('evaluate-measures').getAttribute('data-store')).toBe('daemon'));
    await user.click(screen.getByTestId('evaluate-all-behaviours'));
    await user.click(screen.getAllByTestId('testing-evals-gap-toggle')[0]!);
    expect(screen.getByTestId('testing-evals-nearest-link')).toHaveAttribute('data-rule-id', 'SEC-1');
  });

  it('#2 a late retirement closes only its own dialog', async () => {
    let finish: (v: unknown) => void = () => {};
    retireConformanceRule.mockImplementation(() => new Promise((r) => { finish = r; }));
    listConformanceRules.mockResolvedValue({ rules: [rule('A-1'), rule('B-1')] });
    wire();
    const user = userEvent.setup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    const rows = await screen.findAllByTestId('rules-row');
    // Retire sits behind each row's ⋯.
    const retireOf = async (id: string): Promise<void> => {
      const row = rows.find((r) => r.getAttribute('data-rule-id') === id)!;
      await user.click(within(row).getByTestId('steer-row-more-button'));
      await user.click(within(row).getByTestId('steer-retire'));
    };
    await retireOf('A-1');
    const dialog = (): HTMLElement => screen.getByRole('dialog', { name: /Retire/ });
    const fields = (): HTMLElement[] => within(dialog()).getAllByRole('textbox');
    await user.type(fields()[0]!, 'A-1');
    await user.type(fields()[1]!, 'reason A');
    await user.click(within(dialog()).getByRole('button', { name: /Retire rule/ }));
    await user.click(within(dialog()).getByRole('button', { name: /Cancel/ }));
    await retireOf('B-1');
    await user.type(fields()[1]!, 'reason B draft');
    finish({ ok: true });
    await waitFor(() => expect(screen.getByTestId('steering-saved-note')).toHaveTextContent('Retired A-1'));
    expect(fields()[1]).toHaveValue('reason B draft');
  });
});

describe('studio#934 (J7): the import dialog states the format crew takes, and shows crew’s reason', () => {
  const J7_REFUSAL = 'not a frontmattered rule doc — the content must open with a `---` frontmatter fence';

  it('the dialog no longer describes a format crew refuses; it shows a copyable starting doc', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    await more(user, 'steer-import');
    const dialog = screen.getByTestId('steer-import-dialog');
    expect(dialog).not.toHaveTextContent('one rule per item under');
    await user.click(within(dialog).getByText('The format'));
    const example = screen.getByTestId('steer-import-example').textContent ?? '';
    // The shape core's MarkdownAdapter reads: a frontmatter fence first, `id` + `title`, then
    // `## Rules` items as `- \`ID\` (severity): statement`.
    expect(example.startsWith('---\nid: ')).toBe(true);
    expect(example).toMatch(/\ntitle: .+\n/);
    expect(example).toMatch(/\n---\n[\s\S]*\n## Rules\n\n- `[A-Z][A-Z0-9]*-[A-Z0-9-]+` \((info|warn|error|critical)\): \S/);
    expect(within(dialog).getByRole('button', { name: 'copy the example rule doc' })).toBeInTheDocument();
  });

  it('a doc in the old described shape is refused with crew’s reason on screen, not “Studio’s service refused it”', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    apiFetch.mockImplementation((path: unknown) => String(path) === '/governance/steering/import'
      ? Promise.resolve({ results: [{ index: 0, name: 'tiny-math-jsdoc.md', status: 'rejected', error: J7_REFUSAL }], imported: 0, rejected: 1 })
      : Promise.reject(new ApiError(404, 'Not Found')));
    await more(user, 'steer-import');
    const input = screen.getByTestId('steer-import-file').querySelector('input[type=file]') as HTMLInputElement;
    await user.upload(input, new File(['# tiny-math conventions\n\n## Rules\n\n- Every exported function has a JSDoc block.\n'], 'tiny-math-jsdoc.md', { type: 'text/markdown' }));
    await user.selectOptions(screen.getByTestId('steer-import-type'), 'development');
    await user.click(screen.getByTestId('steer-import-go'));
    const notes = await screen.findByTestId('steer-import-notes');
    expect(notes).toHaveTextContent('tiny-math-jsdoc.md: 0 of 1 entry imported.');
    expect(notes).toHaveTextContent(`tiny-math-jsdoc.md skipped: it doesn’t start with the frontmatter block the format needs (see “The format” above). Studio’s service said: ${J7_REFUSAL}.`);
    expect(notes).not.toHaveTextContent('Studio’s service refused it');
  });

  it('studio#1570: with no type filter the person picks the type, and the result names it', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    apiFetch.mockImplementation((path: unknown) => String(path) === '/governance/steering/import'
      ? Promise.resolve({ results: [{ status: 'imported', ids: ['DEV-X-1'] }] })
      : Promise.reject(new ApiError(404, 'Not Found')));
    await more(user, 'steer-import');
    const input = screen.getByTestId('steer-import-file').querySelector('input[type=file]') as HTMLInputElement;
    await user.upload(input, new File(['---\nid: x\ntitle: X\n---\n'], 'dev.md', { type: 'text/markdown' }));
    expect(screen.getByTestId('steer-import-type')).toHaveValue('');
    expect(screen.getByTestId('steer-import-go')).toBeDisabled();
    await user.selectOptions(screen.getByTestId('steer-import-type'), 'development');
    await user.click(screen.getByTestId('steer-import-go'));
    expect(await screen.findByTestId('steer-import-notes')).toHaveTextContent('Filed under Development, except a rule whose file sets its own steering_type.');
    const sent = apiFetch.mock.calls.find(([p]) => p === '/governance/steering/import')![1] as { body: string };
    expect(JSON.parse(sent.body)).toMatchObject({ type: 'development' });
  });

  it('studio#1570: a page showing one type starts the picker on it', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/steering/policies" search="?type=security" runs={[]} navigate={vi.fn()} />);
    await screen.findByTestId('steer-more-button');
    await more(user, 'steer-import');
    expect(screen.getByTestId('steer-import-type')).toHaveValue('security');
  });

  it('any other refusal is shown as crew said it', async () => {
    apiFetch.mockResolvedValue({ results: [{ index: 0, name: 'a.md', status: 'rejected', error: 'frontmatter is missing required `title` (never fabricated)' }] });
    const notes = await importRuleFile({ name: 'a.md', content: '---\nid: a\n---\n' }, 'development');
    expect(notes[1]?.text).toBe('a.md skipped. Studio’s service said: frontmatter is missing required `title` (never fabricated).');
  });
});

describe('agy r1 fixes', () => {
  it('valid JSON that is not a list says so, and sends nothing', async () => {
    wire();
    expect(await importRuleFile({ name: 'one.json', content: '{"id":"R-1"}' }, 'security')).toEqual([{ tone: 'fail', text: 'one.json is not a list of rules.' }]);
    expect(await importRuleFile({ name: 'null.json', content: 'null' }, 'security')).toEqual([{ tone: 'fail', text: 'null.json is not a list of rules.' }]);
    expect((await importRuleFile({ name: 'bad.json', content: '{' }, 'security'))[0]?.text).toContain('is not valid JSON');
    expect(apiFetch.mock.calls.some(([, init]) => (init as { method?: string } | undefined)?.method === 'POST')).toBe(false);
  });

  it('a refused doctrine doc is named as the doc, not "Rule 1"', async () => {
    apiFetch.mockResolvedValue({ results: [{ status: 'rejected', name: 'soc2.md', error: 'duplicate' }] });
    const notes = await importRuleFile({ name: 'soc2.md', content: '## Rules\n- x' }, 'security');
    expect(notes[1]?.text).toBe('soc2.md skipped: a rule with that id already exists. Studio’s service said: duplicate.');
  });

  it('turning one filter off keeps the others, and an empty filtered list says it is the filter', async () => {
    wire();
    render(<SteerSurface pathname="/steering/policies" search="?type=security&mcp=1&usage=unused" runs={[]} navigate={vi.fn()} />);
    const q = (el: HTMLElement): URLSearchParams => new URL(el.getAttribute('href')!, 'http://x').searchParams;
    const usageClear = await screen.findByTestId('steering-usage-filter-clear');
    expect([q(usageClear).get('type'), q(usageClear).get('mcp'), q(usageClear).get('usage')]).toEqual(['security', '1', null]);
    const mcpClear = screen.getByTestId('steer-mcp-clear');
    expect([q(mcpClear).get('type'), q(mcpClear).get('mcp'), q(mcpClear).get('usage')]).toEqual(['security', null, 'unused']);
    // No rule here governs MCP calls, so the list is empty because of the filter, not the store.
    expect(await screen.findByTestId('steer-rules-empty')).toHaveTextContent('No rule matches these filters.');
  });

  it('a finished import can not be sent twice', async () => {
    const user = userEvent.setup();
    wire();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    apiFetch.mockImplementation((path: unknown) => String(path) === '/governance/steering/import'
      ? Promise.resolve({ results: [{ status: 'imported', ids: ['N-1'] }] })
      : Promise.reject(new ApiError(404, 'Not Found')));
    await more(user, 'steer-import');
    const input = screen.getByTestId('steer-import-file').querySelector('input[type=file]') as HTMLInputElement;
    await user.upload(input, new File(['[{"id":"N-1","statement":"s"}]'], 'batch.json', { type: 'application/json' }));
    await user.selectOptions(screen.getByTestId('steer-import-type'), 'development');
    await user.click(screen.getByTestId('steer-import-go'));
    await screen.findByTestId('steer-import-notes');
    expect(screen.getByTestId('steer-import-go')).toBeDisabled();
    expect(apiFetch.mock.calls.filter(([p]) => p === '/governance/steering/import')).toHaveLength(1);
  });

  it('a failed eval read never says "no eval yet" or "never run"', async () => {
    apiFetch.mockImplementation(() => Promise.reject(new Error('socket hang up')));
    render(<EvaluateSurface navigate={vi.fn()} />);
    await screen.findByTestId('evaluate-read-error');
    expect(screen.getByTestId('evaluate-last-run')).toHaveTextContent('Couldn’t read the last run');
    expect(screen.getByTestId('evaluate-results-empty')).toHaveTextContent('Couldn’t read the last evaluation');
    expect(screen.getByTestId('evaluate-surface')).not.toHaveTextContent('No evaluation yet');
    cleanup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('steer-stat-eval')).toHaveTextContent('Couldn’t read the last eval'));
    expect(screen.getByTestId('steer-stat-eval')).not.toHaveTextContent('None yet');
  });
});

describe('Steer header and pills (operator 2026-11-01)', () => {
  it('has no Add a rule button in the head: Add a rule is the ⋯ menu\'s first item and opens the form', async () => {
    wire();
    const user = userEvent.setup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    expect(screen.queryByRole('button', { name: 'Add a rule' })).toBeNull();
    await user.click(screen.getByTestId('steer-more-button'));
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveTextContent('Add a rule…');
    expect(items[0]).toHaveAttribute('data-testid', 'steer-add-rule');
    await user.click(items[0]!);
    expect(await screen.findByTestId('steering-form-id')).toBeInTheDocument();
  });

  it('Not accepted lists the rejected RULE proposals the store kept (never memory ones), read only', async () => {
    const rejected = { id: 'rp1', kind_type: 'policy:security', payload: { rule: 'never push to main', severity: 'error' }, facets: {}, provenance: { run_agent: 'claude' }, state: 'rejected', created_at: 1_700_000_000 };
    const memory = { ...rejected, id: 'rm1', kind_type: 'memory', payload: { content: 'a memory' } };
    const pending = { ...rejected, id: 'pp1', state: 'pending' };
    wire();
    const base = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: unknown, init?: unknown) => {
      const p = String(path);
      if (p === '/proposals') return Promise.resolve({ proposals: [rejected, memory, pending] });
      if (p === '/proposals?state=pending') return Promise.resolve({ proposals: [pending] });
      return base(path, init);
    });
    const user = userEvent.setup();
    render(<SteerSurface pathname="/rules" search="" runs={[]} navigate={vi.fn()} />);
    await screen.findAllByTestId('rules-row');
    const pills = screen.getByTestId('steer-view');
    await waitFor(() => expect(within(pills).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Active', 'Proposed (1)', 'Not accepted']));
    await user.click(screen.getByTestId('steer-view-not-accepted'));
    const rows = await screen.findAllByTestId('not-accepted-row');
    expect(rows.map((r) => r.getAttribute('data-proposal-id'))).toEqual(['rp1']);
    expect(within(rows[0]!).getByTestId('not-accepted-text')).toHaveTextContent('never push to main');
    expect(within(rows[0]!).getByTestId('not-accepted-line')).toHaveTextContent('Security rule, error · proposed by claude');
    expect(screen.queryByTestId('steer-search-open')).toBeNull();
    expect(screen.queryByTestId('steer-show-all')).toBeNull();
  });

  it('Not accepted round-trips through the address; the MCP filter note stays with the rules it filters', async () => {
    wire();
    const navigate = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<SteerSurface pathname="/steering/policies" search="?mcp=1" runs={[]} navigate={navigate} />);
    await screen.findByTestId('steer-mcp-note');
    await user.click(screen.getByTestId('steer-view-not-accepted'));
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies?mcp=1&view=not-accepted');
    rerender(<SteerSurface pathname="/steering/policies" search="?mcp=1&view=not-accepted" runs={[]} navigate={navigate} />);
    expect(screen.getByTestId('steer-view-not-accepted')).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('steer-mcp-note')).toBeNull();
    // Back (the address loses the view): the rules in force again.
    rerender(<SteerSurface pathname="/steering/policies" search="?mcp=1" runs={[]} navigate={navigate} />);
    expect(screen.getByTestId('steer-view-live')).toHaveAttribute('aria-checked', 'true');
    // Choosing Active from Not accepted takes the view back out of the address.
    rerender(<SteerSurface pathname="/steering/policies" search="?mcp=1&view=not-accepted" runs={[]} navigate={navigate} />);
    await user.click(screen.getByTestId('steer-view-live'));
    expect(navigate).toHaveBeenLastCalledWith('/steering/policies?mcp=1');
    cleanup();
    // A direct visit (or a reload) opens on Not accepted.
    render(<SteerSurface pathname="/rules" search="?view=not-accepted" runs={[]} navigate={vi.fn()} />);
    expect(screen.getByTestId('steer-view-not-accepted')).toHaveAttribute('aria-checked', 'true');
  });

  it('every pill has an address: from /steering/proposals, Not accepted then Active lands on the rules (review r2)', async () => {
    wire();
    const user = userEvent.setup();
    // A host that follows navigate, as the router does.
    let at = '/steering/proposals';
    const draw = (): React.ReactElement => {
      const [path, qs = ''] = at.split('?');
      return <SteerSurface pathname={path!} search={qs === '' ? '' : `?${qs}`} runs={[]} navigate={go} />;
    };
    const go = vi.fn((to: string) => { at = to; view.rerender(draw()); });
    const view = render(draw());
    const checked = (): string | null => within(screen.getByTestId('steer-view')).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'true')?.textContent ?? null;
    expect(checked()).toMatch(/^Proposed/);
    await user.click(screen.getByTestId('steer-view-not-accepted'));
    expect(at).toBe('/steering/policies?view=not-accepted');
    expect(checked()).toBe('Not accepted');
    await user.click(screen.getByTestId('steer-view-live'));
    expect(at).toBe('/steering/policies');
    expect(checked()).toBe('Active');
    await user.click(screen.getByTestId('steer-view-proposals'));
    expect(at).toBe('/steering/proposals');
    expect(checked()).toMatch(/^Proposed/);
    // Back from Proposed (the address the router restores) is Active again.
    at = '/rules'; view.rerender(draw());
    expect(checked()).toBe('Active');
  });

  it('the page\'s filters ride every pill: Security → Proposed keeps Add a rule on Security, and Active comes back filtered (review r4)', async () => {
    wire();
    const user = userEvent.setup();
    let at = '/steering/policies?type=security';
    const draw = (): React.ReactElement => {
      const [path, qs = ''] = at.split('?');
      return <SteerSurface pathname={path!} search={qs === '' ? '' : `?${qs}`} runs={[]} navigate={go} />;
    };
    const go = vi.fn((to: string) => { at = to; view.rerender(draw()); });
    const view = render(draw());
    await screen.findAllByTestId('rules-row');
    await user.click(screen.getByTestId('steer-view-proposals'));
    expect(at).toBe('/steering/proposals?type=security');
    await more(user, 'steer-add-rule');
    expect(await screen.findByTestId('steering-rule-form')).toHaveTextContent(/Security/);
    await user.click(screen.getByTestId('steering-form-cancel'));
    await user.click(screen.getByTestId('steer-view-live'));
    expect(at).toBe('/steering/policies?type=security');
    expect(screen.getByTestId('steer-view-live')).toHaveAttribute('aria-checked', 'true');
  });

  it('a kept search shown again never takes focus from the pills (review r3)', async () => {
    wire();
    const user = userEvent.setup();
    let at = '/rules';
    const draw = (): React.ReactElement => {
      const [path, qs = ''] = at.split('?');
      return <SteerSurface pathname={path!} search={qs === '' ? '' : `?${qs}`} runs={[]} navigate={go} />;
    };
    const go = vi.fn((to: string) => { at = to; view.rerender(draw()); });
    const view = render(draw());
    await screen.findAllByTestId('rules-row');
    await user.click(screen.getByTestId('steer-search-open'));
    await user.type(screen.getByTestId('steer-search'), 'auth');
    screen.getByTestId('steer-view-live').focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByTestId('steer-view-not-accepted')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('steer-view-live')).toHaveFocus();
    expect(screen.getByTestId('steer-search')).toHaveValue('auth');
  });
});
