// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  amendHeldPlan, draftLine, draftTarget, dropToken, gateDraftPlan, menuToken, midRunPlan, slashItems, type DraftRunState,
} from '../src/board/planDraft.js';
import { addChip, backspaceChips, chipText, messageWithAbout, quoteLabel, type AboutChip } from '../src/board/aboutChips.js';
import { composerSendRefusal, launchNeedsRepo, launchSubmit, NO_REPO_REASON, readyLead, workflowLaunchState } from '../src/board/launchModel.js';
import type { RosterSeat } from '../src/api/types.js';

/** S7 (DES-STUDIO-REBUILD-001 §5.7): plan drafts, about-chips and the extracted launch rules — pure. */

const run = (over: Partial<DraftRunState>): DraftRunState => ({
  runId: 'r1', status: 'executing', planned: true, planGate: null, gatePending: false, ...over,
});

describe('where a / command lands', () => {
  it('with a plan gate open it is a gate-amend draft over the held plan', () => {
    expect(draftTarget([run({ status: 'awaiting_human', planGate: { seed: ['understand', 'build'] } })]))
      .toStrictEqual({ kind: 'gate-amend', runId: 'r1', seed: ['understand', 'build'] });
  });
  it('mid-run it is a mid-run edit of the newest live run', () => {
    expect(draftTarget([run({ runId: 'old', status: 'completed' }), run({ runId: 'r2' })])).toStrictEqual({ kind: 'mid-run', runId: 'r2' });
  });
  it('refuses, with the reason, everything else (no run, finished, fixed workflow, another gate, unknown gate)', () => {
    expect(draftTarget([]).kind).toBe('none');
    expect(draftTarget([run({ status: 'completed' })])).toMatchObject({ kind: 'none', reason: expect.stringMatching(/finished/) });
    expect(draftTarget([run({ planned: false })])).toMatchObject({ kind: 'none', reason: expect.stringMatching(/fixed workflow/) });
    expect(draftTarget([run({ status: 'awaiting_human' })])).toMatchObject({ kind: 'none', reason: expect.stringMatching(/answer it first/) });
    expect(draftTarget([run({ status: 'awaiting_human', gatePending: true })]).kind).toBe('none');
  });
});

describe('the / menu', () => {
  it('filters by command or word, and refuses what the engine cannot take before anything is queued', () => {
    const t = draftTarget([run({})]);
    expect(slashItems('te', t, null).map((i) => i.command.cmd)).toStrictEqual(['test']);
    const plan = slashItems('plan', t, null)[0]!;
    expect(plan.refused).toMatch(/only grows/);
    expect(slashItems('deliver', t, null)[0]!.refused).toMatch(/asks you at the end/);
    expect(slashItems('walk', t, ['test', 'review'])[0]!.refused).toBe('This engine has no Walkthrough step.');
    expect(slashItems('test', t, ['test'])[0]!.refused).toBeNull();
    expect(slashItems('test', draftTarget([]), null)[0]!.refused).toMatch(/Nothing has started/);
  });
  it('reads a trailing token at the caret only (a question is never a command)', () => {
    expect(menuToken('/te', 3)).toStrictEqual({ trigger: '/', query: 'te', start: 0 });
    expect(menuToken('ask @Kes', 8)).toStrictEqual({ trigger: '@', query: 'Kes', start: 4 });
    expect(menuToken('should we just plan it?', 23)).toBeNull();
    expect(menuToken('a/b', 3)).toBeNull();
    expect(dropToken('fix it /te', 7, 10)).toBe('fix it');
  });
});

describe('the plans a draft sends', () => {
  it('keeps the held identity and pool when two rows of a catalog change places', () => {
    const view = { planSteps: [
      { id: 'pa-scope', catalog: 'understand' },
      { id: 'left', catalog: 'build' }, { id: 'build', catalog: 'build' },
      { id: 'build-3', catalog: 'review' }, { id: 'deliver', catalog: 'deliver' },
    ], editPools: [2, 3, null] };
    expect(amendHeldPlan({
      seed: ['build', 'build', 'review'], added: ['build'], pools: { 'build#2': 1 },
      order: [
        { catalog: 'build', id: '+build#1', added: true },
        { catalog: 'build', id: 'build#2', added: false },
        { catalog: 'build', id: 'build#1', added: false },
        { catalog: 'review', id: 'review#1', added: false },
      ],
    }, view)?.steps).toStrictEqual([
      { catalog: 'build', id: 'build-4' },
      { catalog: 'build', id: 'build', pool: 1 },
      { catalog: 'build', id: 'left', pool: 2 },
      { catalog: 'review', id: 'build-3' },
    ]);
  });

  it('does not guess at repeated rows when the held identities cannot be matched', () => {
    const draft = { seed: ['understand', 'understand'], added: ['review'], order: null };
    const row = { catalog: 'understand', id: 'answer-1' };
    expect(amendHeldPlan(draft, null)).toBeNull();
    expect(amendHeldPlan(draft, { planSteps: [row] })).toBeNull();
    expect(amendHeldPlan(draft, { planSteps: [row, row] })).toBeNull();
  });

  it('a gate amend sends the held plan plus the added steps; mid-run sends the added step only', () => {
    expect(gateDraftPlan({ seed: ['understand', 'build'], added: ['test'], order: null })).toStrictEqual({ steps: [{ catalog: 'understand' }, { catalog: 'build' }, { catalog: 'test' }] });
    expect(gateDraftPlan({ seed: ['test'], added: ['test'], order: null }).steps[1]).toStrictEqual({ catalog: 'test', id: 'test-2' });
    expect(midRunPlan('test')).toStrictEqual({ steps: [{ catalog: 'test' }] });
    expect(draftLine({ seed: ['build'], added: ['test', 'review'], order: null })).toBe('The steps change: + Test, + Review.');
  });
});

describe('about-chips', () => {
  const pay: AboutChip = { kind: 'about', key: 'q:pay', label: '“the Pay button”' };
  it('a selection becomes a quote; too short is nothing; long is cut', () => {
    expect(quoteLabel('  the   Pay button ')).toBe('“the Pay button”');
    expect(quoteLabel('ab')).toBeNull();
    expect(quoteLabel('x'.repeat(60))!.length).toBe(42);
  });
  it('Backspace in an empty box removes the last chip; with text it edits the text', () => {
    expect(backspaceChips([pay], '')).toStrictEqual([]);
    expect(backspaceChips([pay], 'x')).toBeNull();
    expect(backspaceChips([], '')).toBeNull();
  });
  it('a project replaces a project; a subject is not added twice; chips lead the message', () => {
    const a = addChip(addChip([], { kind: 'project', key: 'p:a', label: 'A', projectId: 'a' }), { kind: 'project', key: 'p:b', label: 'B', projectId: 'b' });
    expect(a.map((c) => c.key)).toStrictEqual(['p:b']);
    expect(addChip([pay], pay)).toHaveLength(1);
    expect(chipText(pay)).toBe('about: “the Pay button”');
    expect(chipText(a[0]!)).toBe('in: B');
    expect(messageWithAbout(' make it bigger ', [pay, ...a])).toBe('About “the Pay button”: make it bigger');
    expect(messageWithAbout('hi', a)).toBe('hi');
  });
  it('S19a: one workflow chip — a second named workflow REPLACES the first, and carries its own words', () => {
    const bug = { kind: 'workflow', key: 'wf:bug', label: '/workflow-bug', workflowId: 'bug' } as const;
    const feature = { kind: 'workflow', key: 'wf:feature', label: '/workflow-feature', workflowId: 'feature' } as const;
    expect(addChip(addChip([], bug), feature).map((c) => c.key)).toStrictEqual(['wf:feature']);
    expect(chipText(bug)).toBe('/workflow-bug');
    expect(addChip([pay, bug], feature)).toHaveLength(2); // the subject stays; only the workflow swaps
  });
});

describe('the launch rules, extracted (launchModel)', () => {
  const benched = { key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true, health: { status: 'inactive', message: 'rate limited' } } as unknown as RosterSeat;
  const good = { key: 'claude', display_name: 'Claude', binary: 'claude', enabled_for_council: true } as unknown as RosterSeat;
  it('studio#315: no seat that can carry the work refuses the send and says why', () => {
    expect(launchSubmit({ problem: 'x', selectedClis: new Set(['codex']), submitting: false, targetRequired: false, roster: [benched] }))
      .toMatchObject({ canSubmit: false, noSeatReason: expect.stringMatching(/codex: benched/) });
    // B-C6b: the line is short and plain; the per-helper reason rides a separate `reasons` list, never the line.
    const r = composerSendRefusal([benched], false);
    expect(r?.line).toBe('No helper can answer right now.');
    expect(r?.signIn).toBe(true);
    expect(r?.reasons[0]).toMatch(/^Codex: benched/);
    expect(r?.line).not.toMatch(/benched/);
    expect(composerSendRefusal(null, false)).toBeNull();
    expect(composerSendRefusal([], false)?.line).toMatch(/No helper is set up/);
  });
  it('DES-CATALOG-002 §8.6: studio no longer reads a workflow off the words (detectWorkflow is deleted)', async () => {
    const mod = await import('../src/board/launchModel.js');
    expect('detectWorkflow' in mod).toBe(false);
  });
  it('S19a: the no-repo preflight and the launch-confirm lead are the SAME rules the composer reads', () => {
    expect(launchNeedsRepo(true, true)).toBe(true);
    expect(launchNeedsRepo(true, false)).toBe(false);
    expect(launchNeedsRepo(false, true)).toBe(false);
    expect(readyLead(true, null)).toBe('Ready to send: ');
    expect(readyLead(false, 'No helper')).toBe('Not ready to send (no seat can take it): ');
    expect(readyLead(false, null)).toBe('Not ready to send: ');
  });
  it('S19a: a named workflow needs a repository, then a roster that can take it', () => {
    expect(workflowLaunchState(null, [good])).toStrictEqual({ ready: false, reason: NO_REPO_REASON, missing: 'repo' });
    expect(workflowLaunchState('', [good])).toStrictEqual({ ready: false, reason: NO_REPO_REASON, missing: 'repo' });
    expect(workflowLaunchState('repo-1', [])).toMatchObject({ ready: false, missing: null });
    expect(workflowLaunchState('repo-1', [good])).toStrictEqual({ ready: true, reason: null, missing: null });
    expect(workflowLaunchState('repo-1', null).ready).toBe(true);
  });
});

/** studio#429: a repo launch with no steps, preset or workflow becomes ONE neutral unit — no PA scope,
 *  no evaluator, no deliver — while the page promised "the PA scores and plans it". It is a designed
 *  launch (a repo as context, D2), so it still sends; the form says what it will be. */
describe('a repo launch with no steps says what it runs as (studio#429)', () => {
  const base = { problem: 'add SSO login', selectedClis: new Set(['claude']), submitting: false, targetRequired: false, roster: null };
  it('with a repository and nothing that plans the work, the note says so and Send stays on', () => {
    const r = launchSubmit({ ...base, planMissing: true });
    expect(r.canSubmit).toBe(true);
    expect(r.planNote).toBe('This runs as one step on the repository — no PA scope, no review, no delivery. Pick the steps (or a preset) to have it planned and reviewed.');
  });
  it('with steps, a preset or a workflow, there is no note', () => {
    expect(launchSubmit({ ...base, planMissing: false })).toStrictEqual({ canSubmit: true, noSeatReason: null, planNote: null });
  });
});
