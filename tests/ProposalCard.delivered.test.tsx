/**
 * studio#575 / #577: the session's proposal card, rendered — the Done receipt links the pull request
 * it opened (or names the pushed branch), and the deliver card's acceptance line says what THIS
 * Deliver rests on when crew's QE gate has no verdict to judge.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import type { CoreEvent, RunAcceptanceSummary, SessionView } from '../src/api/types.js';
import type { ChainModel } from '../src/board/chainModel.js';
import { useGateActionStore } from '../src/board/gateActions.js';
import { DecisionDockFrame, Docked } from '../src/components/session/DecisionDock.js';
import { ProposalCard } from '../src/components/session/ProposalCard.js';
import { useRunEventStore } from '../src/store/events.js';
import { gateFromInfo, useGateStore, type OpenGate } from '../src/store/gates.js';
import { takeRetryPrefill } from '../src/store/retryPrefill.js';
import { LET_THROUGH, dispatches, makeMemberStep, makeUnit, makeView } from './factories.js';

const NOW = 1_700_000_000_000;
const PR = 'https://github.com/example/studio-api/pull/999';
const CHAIN: ChainModel = { source: 'units', steps: [], proposed: false, transportLine: null, done: 0, total: 0, checked: null };

/** A finished run whose deliver unit ran (the card infers the hand-over from it on a fresh load). */
function delivered(id: string, over: Record<string, unknown>): SessionView {
  const v = makeView({ id, status: 'completed' }, [
    makeUnit({ id: `${id}:build`, session_id: id, ord: 1, stage: 'build', role: 'creator', status: 'done', assigned_cli: 'claude' }),
    makeUnit({ id: `${id}:deliver`, session_id: id, ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'done', assigned_cli: 'claude' }),
  ]);
  Object.assign(v.session as object, over);
  return v;
}

beforeEach(() => {
  vi.restoreAllMocks();
  useGateStore.setState({ gates: {} });
  useGateActionStore.setState({ byGate: {} });
  vi.spyOn(client.api, 'getRunEvents').mockResolvedValue({ events: [] });
  vi.spyOn(client.api, 'getRunDiff').mockResolvedValue({ diff: '', truncated: false });
  vi.spyOn(client.api, 'listWorkflows').mockResolvedValue({ workflows: [] });
  vi.spyOn(client.api, 'listRepos').mockResolvedValue({ repos: [] });
});
afterEach(() => cleanup());

describe('studio#575: the Done receipt says where the work went', () => {
  it('a delivered run links its pull request, in a new tab', () => {
    const RUN = 'r-done-pr';
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    render(<ProposalCard view={delivered(RUN, { delivery: 'delivered', deliverUrl: PR })} chain={CHAIN} />);
    expect(screen.getByTestId('session-proposal').dataset['state']).toBe('done');
    expect(screen.queryByTestId('session-proposal-outcome')).toBeNull();
    const a = screen.getByTestId('session-proposal-pr') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe(PR);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noreferrer');
    expect(a.textContent).toBe('Pull request ↗');
    expect(screen.queryByTestId('session-proposal-branch')).toBeNull();
  });
  it('a push-only hand-over names the branch and links nothing', () => {
    const RUN = 'r-done-branch';
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    render(<ProposalCard view={delivered(RUN, { delivery: 'pushed', deliverBranch: 'wicked/r-done-branch', deliverRemote: 'origin' })} chain={CHAIN} />);
    expect(screen.queryByTestId('session-proposal-outcome')).toBeNull();
    expect(screen.getByTestId('session-proposal-branch').textContent).toContain('wicked/r-done-branch');
    expect(screen.queryByTestId('session-proposal-pr')).toBeNull();
  });
  it('"delivered" with no url in hand links nothing — the claim is never dressed up', () => {
    const RUN = 'r-done-nourl';
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    render(<ProposalCard view={delivered(RUN, { delivery: 'delivered' })} chain={CHAIN} />);
    expect(screen.getByTestId('session-proposal-outcome').textContent).toBe('Finished · delivered');
    expect(screen.queryByTestId('session-proposal-pr')).toBeNull();
    expect(screen.queryByTestId('session-proposal-branch')).toBeNull();
  });
});

describe('studio#577: the deliver card’s acceptance line says what this Deliver rests on', () => {
  const RUN = 'r-deliver-ask';
  const gate: OpenGate = { runId: RUN, ord: 2, prompt: 'deliver: push the run branch and open a PR on origin — confirm to deliver, reject to keep it local', lifecycle: 'open', receivedAt: NOW, gateKind: 'deliver' };
  const EVENTS = [
    { type: 'unitDispatched', session: RUN, ord: 1, attempt: 0 },
    { type: 'repoChecksEvaluated', session: RUN, ord: 1, attempt: 0, passed: true, criterion: 'checks pass', skipped: [], checks: [{ name: 'test', exitCode: 0 }] },
    { type: 'gateEvaluated', session: RUN, ord: 1, criterion: null, hasDeterministicFloor: true, deterministicPass: true, agentVerdict: 'PASS', agentReasoning: null, evaluatorPass: true, evaluatorPolicies: [], denialReason: null, denial: null, combined: true, judgeCli: 'pi', judgeDistinct: true },
  ] as unknown as CoreEvent[];
  const view = (): SessionView => makeView({ id: RUN, status: 'awaiting_human' }, [
    makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, stage: 'build', role: 'creator', status: 'done', assigned_cli: 'claude' }),
    makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' }),
  ]);
  it('crew’s "(missing ⇒ deny)" above an enabled Deliver becomes the run’s own evidence, quietly — and Deliver stays enabled', () => {
    useGateStore.setState({ gates: { [RUN]: gate } });
    useRunEventStore.setState({ byRun: { [RUN]: EVENTS } });
    const summary: RunAcceptanceSummary = { required: true, satisfied: false, walkthrough: null, line: 'Not accepted yet: no QE ledger at .wicked-qe — no QE run has recorded a verdict for this repository; this gate reads the QE ledger only (the run\'s own repo-check and evaluator evidence is on GET /runs/:id/evidence) (missing ⇒ deny)' };
    render(<ProposalCard view={view()} chain={CHAIN} acceptance={summary} />);
    const line = screen.getByTestId('session-proposal-acceptance');
    expect(line.dataset['tone']).toBe('quiet');
    expect(line.textContent).toBe('No QE verdict is recorded for this run, and Deliver doesn’t consult the QE gate — this hand-over rests on the run’s own evidence: floor passed · 1 of 1 reviewer gate passed.');
    expect(line.textContent).not.toContain('deny');
    expect((screen.getByTestId('session-proposal-go') as HTMLButtonElement).disabled).toBe(false);
  });
  it('a failed walkthrough keeps crew’s words and the bad tone', () => {
    useGateStore.setState({ gates: { [RUN]: gate } });
    useRunEventStore.setState({ byRun: { [RUN]: EVENTS } });
    const summary: RunAcceptanceSummary = { required: true, satisfied: false, walkthrough: { checked: 0, failed: 1, ownedByYou: 0, steps: 1, sealed: true, tree: 'abc' }, line: 'Not accepted yet: the walkthrough failed in chapter 4.' };
    render(<ProposalCard view={view()} chain={CHAIN} acceptance={summary} />);
    const line = screen.getByTestId('session-proposal-acceptance');
    expect(line.dataset['tone']).toBe('bad');
    expect(line.textContent).toBe('Not accepted yet: the walkthrough failed in chapter 4.');
  });
});


it('#1092: ProposalCard go keeps its own description alongside the disabled reason', () => {
  const id = 'r-refused';
  const gate: OpenGate = { runId: id, ord: 2, prompt: 'Confirm delivery', lifecycle: 'open', receivedAt: NOW, gateKind: 'deliver',
    skipQe: { action: 'skip_qe', reasonRequired: true, actor: 'human_operator', label: 'QE acceptance skipped by operator', qeAcceptance: {} } as never };
  useGateStore.setState({ gates: { [id]: gate } });
  useRunEventStore.setState({ byRun: { [id]: [] } });
  const view = makeView({ id, status: 'awaiting_human' }, [
    makeUnit({ id: `${id}:deliver`, session_id: id, ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' }),
  ]);
  render(<ProposalCard view={view} chain={CHAIN} acceptance={{ required: true, satisfied: false, walkthrough: null, line: 'QE has not passed.' }} />);
  const go = screen.getByTestId('session-proposal-go');
  expect(go).toHaveAttribute('aria-describedby', expect.stringContaining(`${id}-go-why`));
  expect(go).toHaveAccessibleDescription('Refused until QE acceptance passes Delivery is refused until QE acceptance passes.');
});

describe('a finished job held for a review by another agent', () => {
  const RUN = 'r-held-review';
  const wire = { runId: RUN, ord: 2, prompt: 'Approve delivery before unit 2 runs. Pushes branch wicked/x to o/r.', lifecycle: 'open', receivedAt: new Date(NOW).toISOString(), gateKind: 'deliver',
    actions: [{ action: 'request_changes', intent: 'send_back', note: 'required' }, { action: 'reject', intent: 'stop', note: 'optional' }] };
  const view = (): SessionView => makeView({ id: RUN, status: 'awaiting_human', problem: 'Add a lamp page', clis: ['claude'], repo_ref: 'lamp-shop' }, [
    makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, stage: 'build', role: 'creator', status: 'done', assigned_cli: 'claude' }),
    makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' }),
  ]);
  const show = (over: Record<string, unknown>) => {
    useGateStore.setState({ gates: { [RUN]: gateFromInfo({ ...wire, ...over } as never) } });
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    render(<ProposalCard view={view()} chain={CHAIN} />);
  };

  it('says why and what helps, in the open, and opens a new job with this one’s brief', async () => {
    show({ deliveryHeld: 'review_required' });
    expect(screen.getByTestId('session-proposal-text')).toHaveTextContent('This work needs a review by another agent before it can be sent.');
    const why = screen.getByTestId('session-proposal-why');
    expect(why).toHaveTextContent('Nothing was sent, and the work is kept. An agent you add now can’t join this job. Sign in or add another agent, then start the job again with both.');
    expect(why.closest('details')).toBeNull();
    expect(screen.getByTestId('session-proposal')).not.toHaveTextContent(/Ready to hand it over|Pushes your changes/);
    expect(screen.queryByTestId('session-proposal-go')?.textContent ?? '').not.toMatch(/^Deliver/);
    const again = screen.getByTestId('session-proposal-relaunch-review');
    expect(again).toHaveTextContent('Start again with another agent…');
    await userEvent.click(again);
    await userEvent.click(screen.queryByTestId('session-proposal-go') ?? screen.getByTestId('session-proposal-primary'));
    expect(window.location.pathname).toBe('/runs/new');
    expect(takeRetryPrefill()).toMatchObject({ retryOf: RUN, problem: 'Add a lamp page', repoRef: 'lamp-shop' });
  });

  it('claims nothing where crew names no reason', () => {
    for (const over of [{}, { deliveryHeld: 'something_else' }]) {
      show(over);
      expect(screen.getByTestId('session-proposal-text')).toHaveTextContent('Ready to hand it over.');
      expect(screen.queryByTestId('session-proposal-relaunch-review')).toBeNull();
      cleanup();
    }
  });
});

describe('a review that no longer counts for the work as it is now', () => {
  const RUN = 'r-lapsed';
  // The rows and the record as crew serves them (its patch for reviews that no longer count).
  const row = (over: Record<string, unknown>) => ({ level: null, scale: { min: 0, max: 10 }, rating: null, explanation: '', verdict: null, tone: 'neutral', required: null, judge: null, attempt: null, policy: { version: 1 }, ...over });
  const VALID = { fact: 'another_agent', reviewed: true, independent: true, checked: true, level: 7, words: 'Reviewed by another agent (beta): independently accepted' };
  // Really one agent: its own second look counts as a check, not as another agent's.
  const SAME = { fact: 'same_agent', reviewed: true, independent: false, checked: true, level: 2, words: 'Checked and accepted by the same agent (maker)' };
  const JOB = {
    valid: VALID,
    outdated: { fact: 'not_reviewed', reviewed: false, independent: false, checked: false, level: 0, words: 'Not reviewed: the review does not count for the work as it is now' },
    unknown: { fact: 'unknown', reviewed: false, independent: false, checked: null, words: 'Review not known: the present version of the work is not on record' },
    partly: { fact: 'not_reviewed', reviewed: false, independent: false, checked: false, level: 0, words: 'Partly reviewed. At least one step: not reviewed: no review is on record' },
    changes: { fact: 'asked_for_changes', reviewed: false, independent: false, checked: true, words: 'beta asked for changes' },
    alone: SAME,
  };
  const STEP = { valid: VALID, partly: VALID, changes: VALID, alone: SAME,
    outdated: { fact: 'earlier_work', reviewed: false, independent: false, checked: true, words: 'For an earlier version of the work: Reviewed by another agent (beta): independently accepted. It does not count for the work as it is now' },
    unknown: { fact: 'unknown', reviewed: false, independent: false, checked: true, words: 'Reviewed by another agent (beta): independently accepted. Whether that counts for the work as it is now is not known' } };
  const PASS = { role: 'evaluator', ord: 2, attempt: 1, seat: 'beta', outcome: 'pass', method: 'other_agent', accepted: true, subject: 'aa' };
  type Kind = keyof typeof JOB;
  const BACK = { action: 'request_changes', intent: 'send_back', note: 'optional' }, STOP = { action: 'reject', intent: 'stop', note: 'none' }, GO = { action: 'approve', intent: 'deliver', note: 'none' };
  const show = (kind: Kind, over: { gate?: Record<string, unknown>; session?: Record<string, unknown>; reviews?: unknown[]; status?: string; docked?: boolean; member?: { by: keyof typeof LET_THROUGH; starts: readonly number[] }; again?: (ui: React.ReactElement) => void } = {}) => {
    const view = { ...makeView({ id: RUN, status: over.status ?? 'awaiting_human', clis: ['maker', 'beta'], ...over.session } as never, [
      ...(over.member === undefined ? [] : [makeMemberStep(RUN, 0, LET_THROUGH[over.member.by])]),
      makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, stage: 'build', role: 'creator', status: 'done', assigned_cli: 'maker' }),
      { ...makeUnit({ id: `${RUN}:review`, session_id: RUN, ord: 2, stage: 'review', role: 'evaluator', status: 'done', assigned_cli: 'beta' }),
        review: row(STEP[kind]), assurance: { reviews: over.reviews ?? (kind === 'alone' ? [{ ...PASS, method: 'fresh_session', seat: 'maker' }, { ...PASS, role: 'judge', seat: 'agy' }] : [PASS]) } } as never,
      makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 3, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' }),
    ]), review: row(JOB[kind]) } as unknown as SessionView;
    const gate = { runId: RUN, ord: 3, prompt: 'Approve delivery before unit 3 runs. Pushes branch wicked/x to o/r.', lifecycle: 'open', receivedAt: new Date(NOW).toISOString(), gateKind: 'deliver', gateSeq: 4, actions: [GO, BACK, STOP], ...over.gate };
    useGateStore.setState({ gates: over.status === undefined ? { [RUN]: gateFromInfo(gate as never) } : {} });
    useRunEventStore.setState({ byRun: { [RUN]: dispatches(RUN, 0, over.member?.starts ?? []) } });
    const card = <ProposalCard view={view} chain={CHAIN} />;
    if (over.again !== undefined) { over.again(<ProposalCard view={view} chain={CHAIN} />); return undefined; }
    return render(over.docked === true
      ? <DecisionDockFrame items={[{ key: RUN, who: null, since: null, question: 'Approve the hand-over', tone: 'waiting' }]}><Docked dockKey={RUN} open marker={null}>{card}</Docked></DecisionDockFrame>
      : card);
  };
  const recommended = (): string[] => screen.queryAllByTestId('ask-recommended').map((e) => e.closest('button')!.getAttribute('data-ask-option')!);
  const options = (): string[] => [...document.querySelectorAll('[data-ask-option]')].map((e) => e.getAttribute('data-ask-option')!);
  const HELD = { gateKind: 'review_required', deliveryHeld: 'review_required', reviewRequired: true, actions: [BACK, STOP],
    prompt: 'REVIEW_REQUIRED: step 3 needs an independent review by another agent for this version. Choose an eligible reviewer or revise the plan. Your work is saved.' };
  const TODAY = 'Nothing was sent, and the work is kept. An agent you add now can’t join this job. Sign in or add another agent, then start the job again with both.';

  it.each(['outdated', 'unknown'] as const)('no review is required (%s): the unopened question says it, Deliver is not recommended and still works', async (kind) => {
    show(kind);
    // The headline is all a narrow, folded page shows: it is the warning itself.
    const headline = kind === 'outdated' ? 'This work has changed since its review.' : 'It isn’t known if the last review still counts.';
    expect(screen.getByTestId('session-proposal-text').textContent).toBe(headline);
    if (kind === 'unknown') expect(screen.getByTestId('session-proposal')).not.toHaveTextContent(/has changed/);
    const said = screen.getByTestId('session-proposal-review-lapsed');
    expect(said).toHaveTextContent(JOB[kind].words);
    expect(said.closest('details')).toBeNull();
    expect(recommended()).toEqual([]);
    const go = document.querySelector<HTMLElement>('[data-ask-option="go"]')!;
    expect(go).toBeEnabled();
    await userEvent.click(go);
    await userEvent.click(screen.getByTestId('session-proposal-go'));
    expect(screen.getByTestId('session-proposal-confirm-yes')).toBeEnabled();
    expect(screen.getByTestId('session-proposal-text').textContent).toBe(headline);
  });

  it.each((['outdated', 'unknown'] as const).flatMap((kind) => (['the lead', 'a council', 'a person'] as const).map((by) => [kind, by] as const)))('another agent did a step (%s), and %s let it count: the lead\'s check does not silence the warning, a real restart does', (kind, by) => {
    show(kind, { member: { by, starts: [0, 1] } });
    expect(screen.getByTestId('session-proposal-text').textContent).toBe(kind === 'outdated' ? 'This work has changed since its review.' : 'It isn’t known if the last review still counts.');
    expect(screen.getByTestId('session-proposal-review-lapsed')).toHaveTextContent(JOB[kind].words);
    expect(recommended()).toEqual([]);
    cleanup();
    show(kind, { member: { by, starts: [0, 1, 2] } });
    expect(screen.queryByTestId('session-proposal-review-lapsed')).toBeNull();
  });

  it.each(['valid', 'partly', 'changes', 'alone'] as const)('no review is required (%s): exactly as before', (kind) => {
    show(kind);
    expect(screen.getByTestId('session-proposal-text').textContent).toBe('Ready to hand it over.');
    expect(screen.queryByTestId('session-proposal-review-lapsed')).toBeNull();
    expect(recommended()).toEqual(['go']);
  });

  it.each(['outdated', 'unknown'] as const)('a review is required (%s) and Send back is on offer: that is the way, and a new job stays possible', (kind) => {
    show(kind, { gate: HELD });
    expect(screen.getByTestId('session-proposal-text')).toHaveTextContent('This work needs a review by another agent before it can be sent.');
    expect(screen.getByTestId('session-proposal-why')).toHaveTextContent('Nothing was sent. The last review doesn’t count for the work as it is now. Send it back: the work and the review are done again.');
    expect(screen.queryByTestId('session-proposal-review-lapsed')).toBeNull();
    expect(recommended()).toEqual(['send-back']);
    expect(options()).toEqual(['send-back', 'relaunch-review', 'not-now', 'end']);
  });

  const selected = (): string | null => document.querySelector('[data-ask-option][aria-checked="true"]')?.getAttribute('data-ask-option') ?? null;
  it('the review is read after the card was drawn: Deliver is no longer preselected, and a pick the person made stays', async () => {
    const first = show('valid')!;
    expect(selected()).toBe('go');
    show('outdated', { again: first.rerender });
    expect([selected(), recommended()]).toEqual([null, []]);
    expect(screen.getByTestId('session-proposal-go')).toBeDisabled();
    show('valid', { again: first.rerender });
    expect(selected()).toBe('go');
    cleanup();
    const second = show('valid')!;
    await userEvent.click(document.querySelector<HTMLElement>('[data-ask-option="go"]')!);
    show('outdated', { again: second.rerender });
    expect([selected(), recommended()]).toEqual(['go', []]);
  });

  it.each([['outdated', 'session-proposal'], ['valid', 'session-proposal-go']] as const)('keyboard focus stays on the question (%s): after Cancel, and when the job is opened at it', async (kind, where) => {
    show(kind);
    await userEvent.click(document.querySelector<HTMLElement>('[data-ask-option="go"]')!);
    await userEvent.click(screen.getByTestId('session-proposal-go'));
    await userEvent.click(screen.getByTestId('session-proposal-confirm-cancel'));
    expect(screen.getByTestId(where)).toHaveFocus();
    cleanup();
    window.location.hash = '#gate';
    try {
      show(kind);
      expect(screen.getByTestId(where)).toHaveFocus();
    } finally { window.location.hash = ''; }
  });

  it.each(['completed', 'cancelled'] as const)('a job that is over (%s) and drawn anew at #gate takes the focus out of no text', (status) => {
    const box = document.body.appendChild(document.createElement('textarea'));
    box.focus();
    window.location.hash = '#gate';
    try {
      useGateActionStore.setState({ byGate: { [RUN]: { queued: false, busy: false, answered: 'approved', error: null, receipt: { kind: 'deliver', chosenLabel: 'Deliver', sentAt: NOW } } } });
      show('outdated', { status });
      expect(screen.getByTestId('session-proposal')).not.toHaveAttribute('data-state', 'ask');
      expect(box).toHaveFocus();
    } finally { window.location.hash = ''; box.remove(); useGateActionStore.setState({ byGate: {} }); }
  });

  it('an open question where nothing is preselected for another reason leaves the text alone, as before', () => {
    const box = document.body.appendChild(document.createElement('textarea'));
    box.focus();
    window.location.hash = '#gate';
    try {
      show('valid', { gate: { actions: [STOP] } });
      expect(screen.getByTestId('session-proposal')).toHaveAttribute('data-state', 'ask');
      expect(box).toHaveFocus();
    } finally { window.location.hash = ''; box.remove(); }
  });

  it('the same where a review is required: the preselection moves to Send back, never a pick', async () => {
    const first = show('valid', { gate: HELD })!;
    expect(selected()).toBe('relaunch-review');
    show('outdated', { gate: HELD, again: first.rerender });
    expect([selected(), recommended()]).toEqual(['send-back', ['send-back']]);
    expect(screen.queryByTestId('session-proposal-reason-text')).toBeNull();
    cleanup();
    const second = show('valid', { gate: HELD })!;
    await userEvent.click(document.querySelector<HTMLElement>('[data-ask-option="not-now"]')!);
    show('outdated', { gate: HELD, again: second.rerender });
    expect(selected()).toBe('not-now');
  });

  it.each([
    ['outdated', {}, 'This work has changed since its review.'],
    ['unknown', {}, 'It isn’t known if the last review still counts.'],
    ['valid', {}, 'Ready to hand it over.'],
    ['alone', {}, 'Ready to hand it over.'],
    ['outdated', HELD, 'This work needs a review by another agent before it can be sent.'],
  ] as const)('folded on a phone (%s), the one line that shows says it', async (kind, gate, headline) => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      show(kind, { gate, docked: true });
      const dock = await screen.findByTestId('decision-dock');
      expect(dock).toHaveAttribute('data-collapsed', 'true');
      const slot = within(dock).getByTestId('decision-dock-slot');
      await waitFor(() => expect(within(slot).getByTestId('session-proposal-text').textContent).toBe(headline));
      // The question's stand-in words are gone once the card has its headline.
      expect(screen.queryByTestId('decision-dock-peek')).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['Send back is not on offer', 'outdated', { gate: { ...HELD, actions: [STOP] } }],
    ['really only one agent', 'alone', { gate: HELD }],
    ['the reviewer is benched', 'outdated', { gate: HELD, session: { benched_seats: [{ cli: 'beta', reason: 'signed out' }] } }],
    ['the reviewer never accepted', 'outdated', { gate: HELD, reviews: [{ ...PASS, accepted: false }] }],
    ['the review asked for changes', 'changes', { gate: HELD }],
    ['only another step was never reviewed', 'partly', { gate: HELD }],
  ] as const)('a review is required, but %s: exactly as before', (_why, kind, over) => {
    show(kind, over as never);
    expect(screen.getByTestId('session-proposal-why')).toHaveTextContent(TODAY);
    expect(recommended()).toEqual(['relaunch-review']);
  });

  it('a stopped job asks and recommends nothing', () => {
    show('outdated', { status: 'cancelled' });
    expect(screen.queryByTestId('session-proposal-review-lapsed')).toBeNull();
    expect(recommended()).toEqual([]);
  });
});
