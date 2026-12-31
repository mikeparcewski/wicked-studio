/**
 * DES-CHAT-NATIVE-RUN — the run block as a conversation, rendered (codex r1 on the chat-native PR):
 *  #1 a finished run's final message never waits on a retained answer receipt (a plan approved earlier);
 *  #2 a step that ran again is read again (no cached words from the failed attempt);
 *  #3 the final message claims an approval only when the review's own words say it passed.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import type { WorkUnit } from '../src/api/types.js';
import { IDLE_GATE_ACTION, useGateActionStore } from '../src/board/gateActions.js';
import { RunBlock, StepMessageView, resetStepOutputs } from '../src/components/session/RunConversation.js';
import { resetRunCoverage } from '../src/hooks/useRunCoverage.js';
import { useRunEventStore } from '../src/store/events.js';
import { useGateStore } from '../src/store/gates.js';
import { makeUnit, makeView } from './factories.js';

const RUN = 'r-conv';
const unit = (key: string, ord: number, status: string, cli: string | null, stage = 'build', role = 'neutral'): WorkUnit =>
  makeUnit({ id: `${RUN}:${key}`, session_id: RUN, ord, status, assigned_cli: cli, stage, role, description: key } as never);

let outputs: Record<string, string>;
beforeEach(() => {
  resetStepOutputs();
  resetRunCoverage();
  outputs = {};
  useGateStore.setState({ gates: {}, approaching: {} });
  useGateActionStore.setState({ byGate: {} });
  useRunEventStore.setState({ byRun: { [RUN]: [] } });
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] } as never);
  vi.spyOn(client.api, 'getWatch').mockResolvedValue({ coverage: [] } as never);
  vi.spyOn(client.api, 'getRoster').mockResolvedValue({ roster: [] } as never);
  vi.spyOn(client.api, 'getUnitOutput').mockImplementation((_run: string, key: string) => Promise.resolve({ output: outputs[key] ?? null } as never));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('a job of a campaign whose project was not applied', () => {
  it('says so where the job is read, outside the folded details', async () => {
    const id = 'camp:look:a0';
    vi.spyOn(client.api, 'getAuditByAction').mockResolvedValue({ entries: [{ ts: 1, action: 'campaign.launched', actor: { id: 'a' }, detail: { campaignId: 'camp', projectId: 'p', projectApplied: false } }] } as never);
    render(<RunBlock view={makeView({ id, problem: 'Look', status: 'completed' } as never, [])} badge={0} sessionId={`run:${id}`} />);
    const note = await screen.findByTestId('run-campaign-project-note');
    expect(note).toHaveTextContent('The rules of its project were not in force when this job was planned');
    expect(note.closest('details')).toBeNull();
  });
});

describe('the run as a conversation, rendered', () => {
  it('a finished, stranded run shows its final message and the deliver door although a plan answer is still remembered (#1)', async () => {
    useGateActionStore.setState({ byGate: { [RUN]: { ...IDLE_GATE_ACTION, answered: 'approved', receipt: { kind: 'plan', chosenLabel: 'Approve plan', sentAt: 1 } } } });
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'completed', delivery: 'stranded', workdir: '/w/x' } as never,
      [unit('build', 1, 'done', 'claude'), unit('deliver', 2, 'rejected', null)]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    expect(await screen.findByTestId('chat-final')).toBeTruthy();
    // J4 deliver truth: a stranded run never reads "Done"; it leads "Not delivered" and names the door.
    expect(screen.getByTestId('chat-final-text').textContent).toMatch(/^Not delivered\./);
    expect(screen.getByTestId('chat-final-text').textContent).toContain('Deliver — open a PR');
    expect(screen.getByTestId('session-stranded')).toBeTruthy();
  });

  it('a step that ran again shows the new attempt’s words, not the failed attempt’s (#2)', async () => {
    outputs = { build: 'OLD FAILED OUTPUT' };
    const failed = makeView({ id: RUN, problem: 'Fix it', status: 'failed', attempt: 0 } as never, [unit('build', 1, 'rejected', 'claude')]);
    const { rerender } = render(<RunBlock view={failed} badge={0} sessionId={`run:${RUN}`} />);
    await screen.findByText('OLD FAILED OUTPUT');
    outputs = { build: 'NEW PASSING OUTPUT' };
    const done = makeView({ id: RUN, problem: 'Fix it', status: 'completed', attempt: 1 } as never, [unit('build', 1, 'done', 'claude')]);
    rerender(<RunBlock view={done} badge={0} sessionId={`run:${RUN}`} />);
    await screen.findByText('NEW PASSING OUTPUT');
    expect(screen.queryByText('OLD FAILED OUTPUT')).toBeNull();
  });

  it('a review that finished saying FAIL is not reported as an approval (#3)', async () => {
    outputs = { review: 'VERDICT: FAIL\n\nThe fix misses the refund path.' };
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'completed' } as never,
      [unit('build', 1, 'done', 'claude'), unit('review', 2, 'done', 'codex', 'review', 'evaluator')]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    await screen.findByTestId('chat-step-verdict');
    expect(screen.getByTestId('chat-step-verdict')).toHaveAttribute('data-verdict', 'fail');
    await waitFor(() => expect(screen.getByTestId('chat-final-text').textContent).toMatch(/^Done\./));
    expect(screen.getByTestId('chat-final-text').textContent).not.toMatch(/approved/i);
  });

  it('names a reviewer as approving only when the service confirms it, never because its report says PASS', async () => {
    outputs = { review: 'VERDICT: PASS\n\nLooks right.' };
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'completed' } as never,
      [unit('build', 1, 'done', 'claude'), unit('review', 2, 'done', 'codex', 'review', 'evaluator')]);
    const said = { fact: 'another_agent', decidedIn: null, scale: { min: 0, max: 10 }, reviewed: true, independent: true, checked: true, level: 7, words: 'SERVICE LINE', rating: 'SERVICE RATING', explanation: '', tone: 'good', required: null, judge: null, verdict: { words: 'SERVICE VERDICT' }, attempt: null, policy: { version: 1 } };
    const confirmed = { ...view, review: said, units: view.units.map((u) => ({ ...u, review: u.ord === 2 ? said : null })) } as typeof view;
    const { unmount } = render(<RunBlock view={confirmed} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getByTestId('chat-final-text').textContent).toContain('Reviewed and approved by codex. SERVICE LINE.'));
    expect(screen.getAllByTestId('chat-step')[1]!.textContent).toContain('SERVICE VERDICT. SERVICE LINE');
    unmount();
    // An older service says nothing: the report's own PASS is quoted as its own, and approves nothing.
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getByTestId('chat-final-text').textContent).toContain('codex finished a review step.'));
    expect(screen.getByTestId('chat-final-text').textContent).not.toMatch(/approved|reviewed/i);
    expect(screen.getAllByTestId('chat-step')[1]!.textContent).toContain('Review level not available');
  });

  it('every message says when it was said: a step as the span it ran, the final message when the run ended', async () => {
    outputs = { build: 'Fixed the currency.', review: 'VERDICT: PASS\n\nLooks right.' };
    const t = (h: number, m: number): number => new Date().setHours(h, m, 0, 0);
    useRunEventStore.setState({ byRun: { [RUN]: [
      { type: 'unitDispatched', session: RUN, ord: 1, ts: t(14, 16) },
      { type: 'unitDone', session: RUN, ord: 1, ts: t(14, 21) },
      { type: 'unitDispatched', session: RUN, ord: 2, ts: t(15, 1) },
      { type: 'unitDone', session: RUN, ord: 2, ts: t(15, 4) },
      { type: 'sessionCompleted', session: RUN, ts: t(16, 14) },
    ] as never } });
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'completed' } as never,
      [unit('build', 1, 'done', 'claude'), unit('review', 2, 'done', 'codex', 'review', 'evaluator')]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getAllByTestId('chat-step')).toHaveLength(2));
    const [build, review] = screen.getAllByTestId('chat-step');
    expect(within(build!).getByTestId('turn-who-at')).toHaveTextContent('· 14:16–14:21');
    expect(within(review!).getByTestId('turn-who-at')).toHaveTextContent('· 15:01–15:04');
    expect(within(build!).getByTestId('turn-who').textContent).toMatch(/Build · 14:16–14:21$/);
    expect(within(screen.getByTestId('chat-final')).getByTestId('turn-who-at')).toHaveTextContent('· 16:14');
    expect(within(build!).getByTestId('turn-who-at').getAttribute('dateTime')).toBe(new Date(t(14, 16)).toISOString());
  });

  it('a step whose frames came live is dated when the page received them, even when the thread opens later (xreview #929)', async () => {
    outputs = { build: 'Done building.', test: 'Tests ran.' };
    const t = (h: number, m: number): number => new Date().setHours(h, m, 0, 0);
    const ingest = (frame: Record<string, unknown>, at: number): void => {
      vi.spyOn(Date, 'now').mockReturnValue(at);
      useRunEventStore.getState().ingest({ session: RUN, ...frame } as never);
    };
    useRunEventStore.setState({ byRun: {} });
    ingest({ type: 'unitDispatched', ord: 1 }, t(14, 20));
    ingest({ type: 'unitDone', ord: 1 }, t(14, 25));
    // The conversation opens much later: the times are the arrivals, never the moment it rendered.
    vi.spyOn(Date, 'now').mockReturnValue(t(14, 50));
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'executing' } as never,
      [unit('build', 1, 'done', 'claude'), unit('test', 2, 'done', 'codex', 'test')]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    await waitFor(() => expect(screen.getAllByTestId('chat-step')).toHaveLength(2));
    const [build, test] = screen.getAllByTestId('chat-step');
    expect(within(build!).getByTestId('turn-who-at')).toHaveTextContent('· 14:20–14:25');
    expect(within(test!).queryByTestId('turn-who-at')).toBeNull();
  });

  it('an old finished run with no recorded end shows no time on its final message, never "now" (xreview #929)', async () => {
    useRunEventStore.setState({ byRun: { [RUN]: [] } });
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'completed' } as never, [unit('build', 1, 'done', 'claude')]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    await screen.findByTestId('chat-final');
    expect(within(screen.getByTestId('chat-final')).queryByTestId('turn-who-at')).toBeNull();
  });

  it('a plan whose scope step ran twice live says the second attempt\'s span (xreview #929)', async () => {
    const t = (h: number, m: number): number => new Date().setHours(h, m, 0, 0);
    const ingest = (frame: Record<string, unknown>, at: number): void => {
      vi.spyOn(Date, 'now').mockReturnValue(at);
      useRunEventStore.getState().ingest({ session: RUN, ...frame } as never);
    };
    useRunEventStore.setState({ byRun: {} });
    ingest({ type: 'unitDispatched', ord: 0 }, t(14, 2));
    ingest({ type: 'unitDone', ord: 0 }, t(14, 5));
    ingest({ type: 'unitDispatched', ord: 0 }, t(14, 15));
    ingest({ type: 'unitDone', ord: 0 }, t(14, 20));
    const view = makeView({ id: RUN, problem: 'Fix it', status: 'executing' } as never,
      [unit('pa-scope', 0, 'done', 'claude', 'scope'), unit('build', 1, 'pending', null)]);
    render(<RunBlock view={view} badge={0} sessionId={`run:${RUN}`} />);
    const plan = await screen.findByTestId('chat-plan');
    expect(within(plan).getByTestId('turn-who-at')).toHaveTextContent('· 14:15–14:20');
  });
});

it('opens the full sourced report in the same reply while retaining access to the recorded packet', async () => {
  const report = '## Workshop totals\n\nAvery leads with 8 [C2].\n\n' + 'Checked.\n\n'.repeat(16) + 'Blake has 3.';
  const packet = { schema: 1, question: 'Who leads?', lens: 'research', sources: [], claims: [], stopped: null, report };
  outputs = { synthesize: 'Internal process notes.\n\n```json\n' + JSON.stringify(packet) + '\n```' };
  const open = vi.fn();
  render(<StepMessageView runId={RUN} step={{ ord: 2, key: 'synthesize', label: 'Synthesize', state: 'done',
    cli: 'claude', version: 'v1', sourcedReport: true }} who={{ role: 'seat', cli: 'claude', name: 'Claude Code' }}
    checkWord={null} onOpen={open} at={null} answer />);
  const message = screen.getByTestId('chat-step');
  await screen.findByText('Avery leads with 8 [C2].');
  expect(message).not.toHaveTextContent('Internal process');
  expect(message).not.toHaveTextContent('Blake');
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  expect(message).toHaveTextContent('Blake has 3.');
  expect(message).not.toHaveTextContent('schema');
  fireEvent.click(screen.getByRole('button', { name: 'What it did' }));
  expect(open).toHaveBeenCalledOnce();
});
