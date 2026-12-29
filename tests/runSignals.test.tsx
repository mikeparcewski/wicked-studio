import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../src/api/types.js';
import * as client from '../src/api/client.js';
import { campaignOf, PROJECT_RULES_NOT_IN_FORCE, projectNotApplied, runSignalsOf } from '../src/board/runSignals.js';
import { CampaignProjectNote, resetCampaignReads, RunHowItWent } from '../src/components/session/RunHowItWent.js';
import { makeView } from './factories.js';

/** How a job went, as crew sent it; what is missing is named; an older crew changes nothing. */
const FULL = {
  version: 1, ended: true, learningsInBrief: 3, empty: {},
  lines: ['4 of 5 checked steps passed on the first try.', 'Nothing checked 1 step.', 'Took 12 minutes.', 'At least 2,000 tokens read and 100 written. Calls that only judge the work are not included.', 'Agents asked 2 sources 7 times; 6 calls were answered.', '3 approved learnings were in the brief.'],
};
const RUN = 'r-1';
const withSignals = (signals: unknown, over: Record<string, unknown> = {}): SessionView => ({ ...makeView({ id: RUN, status: 'completed', ...over }), signals }) as unknown as SessionView;
const plain = (over: Record<string, unknown> = {}): SessionView => makeView({ id: RUN, status: 'completed', ...over });
const answer = (v: SessionView): ReturnType<typeof vi.spyOn> => vi.spyOn(client.api, 'getRun').mockResolvedValue({ run: v } as never);

beforeEach(() => { resetCampaignReads(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('how this job went', () => {
  it('shows crew’s sentences as sent, under a named heading, from the job’s own read', async () => {
    const read = answer(withSignals(FULL));
    render(<RunHowItWent view={plain()} />);
    expect(await screen.findByRole('region', { name: 'How this job went' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(FULL.lines);
    expect(screen.queryByTestId('run-signals-missing')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('names what is not recorded, never as 0', async () => {
    answer(withSignals({ ...FULL, learningsInBrief: null, lines: ['Took 12 minutes.'], empty: { work: 'not_recorded', tokens: 'not_recorded', sourceReads: 'record_unreadable', learningsInBrief: 'not_recorded' } }));
    render(<RunHowItWent view={plain()} />);
    await screen.findByTestId('run-signals');
    expect(screen.getAllByTestId('run-signals-missing').map((p) => p.textContent)).toEqual([
      'Not recorded: steps, tokens, approved learnings in the brief.', 'Can’t be read now: data sources read.',
    ]);
    expect(screen.getByTestId('run-signals').textContent).not.toMatch(/\b0\b/);
  });

  it('a running job, a log with gaps, a reason of a newer crew', () => {
    const missing = (empty: Record<string, string>): string[] => runSignalsOf({ signals: { lines: [], empty } })!.missing;
    expect(missing({ time: 'still_running' })).toEqual(['Known when the job has ended: time.']);
    expect(missing({ work: 'record_incomplete', firstTry: 'record_incomplete' })).toEqual(['Not known, because part of the job’s record is missing: steps, steps that passed on the first try.']);
    expect(missing({ tokens: 'some_new_reason' })).toEqual(['Not recorded: tokens.']);
  });

  it('a recorded 0 is said as none; Studio adds no number or score of its own', () => {
    expect(runSignalsOf({ signals: { lines: [], empty: {}, learningsInBrief: 0 } })).toEqual({ lines: ['No approved learnings were in the brief.'], missing: [] });
    const all = [...runSignalsOf({ signals: { ...FULL, learningsInBrief: 0, empty: { work: 'not_recorded', time: 'still_running' } } })!.missing].join(' ');
    expect(all).not.toMatch(/\d|score|level|quality|good|bad/i);
  });

  it.each<[string, unknown]>([['no field', undefined], ['null', null], ['no lines', { empty: {} }], ['no reasons', { lines: ['x'] }], ['text', 'x']])('an older crew or a shape it cannot read shows nothing: %s', async (_n, signals) => {
    const read = answer(withSignals(signals));
    const { container } = render(<RunHowItWent view={plain()} />);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(container).toBeEmptyDOMElement();
  });

  it('a failed read claims nothing', async () => {
    const read = vi.spyOn(client.api, 'getRun').mockRejectedValue(new Error('down'));
    const { container } = render(<RunHowItWent view={plain()} />);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(container).toBeEmptyDOMElement();
  });

  it('is read again when the job ends, and another job never shows this one’s facts', async () => {
    const read = answer(withSignals(FULL));
    const { rerender } = render(<RunHowItWent view={plain({ status: 'executing' })} />);
    await screen.findByTestId('run-signals');
    rerender(<RunHowItWent view={plain()} />);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    read.mockReturnValue(new Promise(() => {}) as never);
    rerender(<RunHowItWent view={plain({ id: 'r-2' })} />);
    expect(screen.queryByTestId('run-signals')).toBeNull();
  });
});

describe('the rules of a campaign’s project', () => {
  const launched = (campaignId: string, detail: Record<string, unknown>): unknown => ({ ts: 1, action: 'campaign.launched', actor: { id: 'a' }, detail: { campaignId, projectId: 'p', ...detail } });
  const audit = (...entries: unknown[]): ReturnType<typeof vi.spyOn> => vi.spyOn(client.api, 'getAuditByAction').mockResolvedValue({ entries } as never);

  it('says it on each job of that campaign, from one read', async () => {
    const read = audit(launched('other', { projectApplied: true }), launched('camp', { projectApplied: false }));
    render(<><CampaignProjectNote runId="camp:n1:a0" /><CampaignProjectNote runId="camp:n2:a1" /></>);
    const notes = await screen.findAllByRole('note');
    expect(notes.map((n) => n.textContent)).toEqual([PROJECT_RULES_NOT_IN_FORCE, PROJECT_RULES_NOT_IN_FORCE]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith('campaign.launched', 500);
  });

  it.each<[string, unknown[]]>([
    ['applied', [launched('camp', { projectApplied: true })]], ['an older crew’s record', [launched('camp', {})]],
    ['another campaign', [launched('camp2', { projectApplied: false })]], ['nothing on record', []],
  ])('says nothing: %s', async (_n, entries) => {
    const read = audit(...entries);
    const { container } = render(<CampaignProjectNote runId="camp:n1:a0" />);
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(container).toBeEmptyDOMElement();
  });

  it('a job outside a campaign reads nothing', () => {
    const read = audit();
    render(<CampaignProjectNote runId="3fa26439-295f-573b-a123-b660cab5dfdf" />);
    expect(read).not.toHaveBeenCalled();
    expect([campaignOf('camp:n1:a0'), campaignOf('run:x'), campaignOf('a:b:c'), campaignOf('')]).toEqual(['camp', null, null, null]);
  });

  it('a failed read claims nothing and the next job asks again', async () => {
    const read = vi.spyOn(client.api, 'getAuditByAction').mockRejectedValueOnce(new Error('down')).mockResolvedValue({ entries: [launched('camp', { projectApplied: false })] } as never);
    render(<CampaignProjectNote runId="camp:n1:a0" />);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('note')).toBeNull();
    render(<CampaignProjectNote runId="camp:n2:a0" />);
    expect(await screen.findByRole('note')).toBeInTheDocument();
  });

  it('the newest launch record of a campaign counts', () => {
    expect(projectNotApplied([launched('c', { projectApplied: true }), launched('c', { projectApplied: false })] as never, 'c')).toBe(false);
  });
});
