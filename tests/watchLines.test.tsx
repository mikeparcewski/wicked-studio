import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { api } from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import { WatchRunLines } from '../src/components/WatchLines.js';
import type { WatchFeedResponse } from '../src/api/watch-wire.js';
import { coverageStage, useRunCoverage } from '../src/hooks/useRunCoverage.js';
import { useConnectionStore } from '../src/store/connection.js';
import { makeView } from './factories.js';

/** TR-W8: the run page's coverage line says what was not checked, and never reads a failed read as "all checked". */
beforeEach(() => { vi.spyOn(api, 'getRunEvents').mockResolvedValue({ events: [] }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); useConnectionStore.setState({ epoch: 0, status: 'connecting' }); });

describe('WatchRunLines', () => {
  it('names what was not checked', async () => {
    vi.spyOn(api, 'getWatch').mockResolvedValue({ findings: [], coverage: [{ entry_id: 'scope-drift', state: 'not_checked', reason: 'no declared scope' }] });
    render(<WatchRunLines runId="r1" jumped={false} isTerminal={false} endedMs={null} />);
    await waitFor(() => expect(screen.getByTestId('watch-coverage').textContent).toBe('So far, Watch has evaluated 0 of 1 check.'));
    expect(screen.getByTestId('watch-coverage-reasons').textContent).toContain('scope drift (no declared scope)');
  });

  it('a daemon without the registry shows nothing; any other failure is said (Copilot)', async () => {
    vi.spyOn(api, 'getWatch').mockRejectedValue(new ApiError(404, 'Not Found'));
    const { unmount } = render(<WatchRunLines runId="r1" jumped={false} isTerminal={false} endedMs={null} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('watch-coverage')).toBeNull();
    unmount();
    vi.spyOn(api, 'getWatch').mockRejectedValue(new ApiError(500, 'watch fold unavailable'));
    render(<WatchRunLines runId="r2" jumped={false} isTerminal={false} endedMs={null} />);
    await waitFor(() => expect(screen.getByTestId('watch-coverage').textContent).toContain('Couldn’t read what was checked on this run.'));
  });

  it('B3: terminal run with explicit no-evidence summary — one line and a closed disclosure', async () => {
    vi.spyOn(api, 'getWatch').mockResolvedValue({ findings: [], coverage_summary: { state: 'no_evidence', reason: 'no events' },
      coverage: [{ entry_id: 'scope-drift', state: 'not_checked', reason: 'no declared scope' }] });
    render(<WatchRunLines runId="r3" jumped={false} isTerminal={true} endedMs={Date.now() - 120_000} />);
    await waitFor(() => expect(screen.getByTestId('watch-coverage').textContent).toMatch(/^Nothing was checked on this run/));
    const why = screen.getByTestId('watch-coverage-reasons');
    expect(why.tagName).toBe('DETAILS');
    expect(why).not.toHaveAttribute('open');
    expect(why.textContent).toContain('scope drift (no declared scope)');
  });

  it('B4: empty coverage alone cannot confirm zero events', async () => {
    vi.spyOn(api, 'getWatch').mockResolvedValue({ findings: [], coverage: [] });
    render(<WatchRunLines runId="r4" jumped={false} isTerminal={true} endedMs={Date.now() - 120_000} />);
    await waitFor(() => expect(screen.getByTestId('watch-coverage').textContent).toBe('No Watch coverage was reported for this run.'));
    expect(screen.queryByTestId('watch-coverage-reasons')).toBeNull();
  });
});

describe('the record and the Checks panel share the current stage', () => {
  const base = Array.from({ length: 8 }, (_, n) => ({ entry_id: `check-${n}`, state: 'checked' as const }));
  const discovery = ['what-catches', 'added-by-hand'];
  const live = { findings: [], coverage: [
    ...base, ...discovery.map((entry_id) => ({ entry_id, state: 'not_checked' as const, reason: 'the run has not ended yet' })),
    { entry_id: 'deliver-audit', state: 'not_checked' as const, reason: 'nothing was delivered on this run yet' },
  ] };
  const finished = { findings: [], coverage: [
    ...base, ...discovery.map((entry_id) => ({ entry_id, state: 'checked' as const })),
    { entry_id: 'deliver-audit', state: 'not_checked' as const, reason: 'nothing to check: no delivery on this run', not_applicable: true as const },
  ] };
  const finalLine = 'Watch evaluated 10 checks. The delivery audit didn’t apply because nothing was delivered.';
  function Pair({ done, attempt = 0 }: { done: boolean; attempt?: number }) {
    const view = makeView({ id: 'same-job', status: done ? 'completed' : 'executing', attempt });
    const summary = useRunCoverage(view);
    return <><WatchRunLines runId={view.session.id} jumped={false} isTerminal={done} endedMs={null} stage={coverageStage(view)} />
      <output data-testid="panel">{summary?.line}</output></>;
  }

  it('replaces a visible 8/11 snapshot at completion and shares one read per stage', async () => {
    const get = vi.spyOn(api, 'getWatch').mockResolvedValueOnce(live).mockResolvedValueOnce(finished);
    const ui = render(<Pair done={false} />);
    await screen.findByText('So far, Watch has evaluated 8 of 11 checks.');
    ui.rerender(<Pair done />);
    expect(screen.queryByText(/8 of 11/)).toBeNull();
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2));
    expect(screen.getByTestId('watch-coverage-reasons')).toHaveTextContent('Coverage details');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('drops an old response arriving after completion, then drops a stale same-run attempt', async () => {
    let finish!: (feed: WatchFeedResponse) => void;
    const pending = new Promise<WatchFeedResponse>((resolve) => { finish = resolve; });
    const get = vi.spyOn(api, 'getWatch').mockReturnValueOnce(pending).mockResolvedValueOnce(finished)
      .mockReturnValueOnce(pending).mockResolvedValueOnce(finished);
    const ui = render(<Pair done={false} />);
    ui.rerender(<Pair done />);
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2));
    ui.rerender(<Pair done attempt={1} />);
    expect(screen.queryByText(finalLine)).toBeNull();
    ui.rerender(<Pair done attempt={2} />);
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2));
    await act(async () => { finish(live); });
    expect(screen.getAllByText(finalLine)).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('rereads after reconnect, distinguishing lost history and failed fetches', async () => {
    const lost = { entry_id: 'ungated', state: 'not_checked' as const, reason: 'Missing history', history_unavailable: true as const };
    const get = vi.spyOn(api, 'getWatch').mockResolvedValueOnce(finished)
      .mockResolvedValueOnce({ findings: [], coverage: [lost] }).mockRejectedValueOnce(new ApiError(500, 'unavailable'));
    const reconnect = () => act(() => {
      useConnectionStore.getState().setStatus('disconnected');
      useConnectionStore.getState().setStatus('connected');
    });
    render(<Pair done />);
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2));
    reconnect();
    expect(screen.queryByText(finalLine)).toBeNull();
    await waitFor(() => expect(screen.getAllByText(/Watch coverage for this run is unavailable/)).toHaveLength(2));
    expect(screen.getByTestId('watch-coverage-reasons')).toHaveTextContent('ungated (Missing history)');
    reconnect();
    await waitFor(() => expect(screen.getAllByText(/Couldn’t read what was checked/)).toHaveLength(2));
    expect(screen.queryByText(/Nothing was checked|passed|failed|didn’t run/i)).toBeNull();
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('reads a reopened job afresh without accepting a late answer from the previous visit', async () => {
    let finish!: (feed: WatchFeedResponse) => void;
    const pending = new Promise<WatchFeedResponse>((resolve) => { finish = resolve; });
    const get = vi.spyOn(api, 'getWatch').mockReturnValueOnce(pending).mockResolvedValueOnce(finished);
    render(<Pair done />).unmount();
    render(<Pair done />);
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2));
    await act(async () => { finish({ findings: [], coverage: [] }); });
    expect(screen.getAllByText(finalLine)).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('rechecks one early terminal read without presenting provisional counts as final', async () => {
    const get = vi.spyOn(api, 'getWatch').mockResolvedValueOnce(live).mockResolvedValueOnce(finished);
    render(<Pair done />);
    await waitFor(() => expect(screen.getAllByText(/Final Watch coverage is unavailable/)).toHaveLength(2));
    expect(screen.queryByText(/8 of 11/)).toBeNull();
    await waitFor(() => expect(screen.getAllByText(finalLine)).toHaveLength(2), { timeout: 2000 });
    expect(get).toHaveBeenCalledTimes(2);
  });
});

it('slice C: watch reasons abbreviate long IDs and home paths', async () => {
  const id = 'a'.repeat(40);
  vi.spyOn(api, 'getWatch').mockResolvedValue({ findings: [], coverage: [{ entry_id: 'scope-drift', state: 'not_checked', reason: `Read failed in ${['', 'home', 'alice', 'repo'].join('/')} for ${id}` }] });
  render(<WatchRunLines runId="r1" jumped={false} isTerminal={false} endedMs={null} />);
  const reasons = await screen.findByTestId('watch-coverage-reasons');
  expect(reasons).toHaveTextContent('~/repo');
  expect(reasons).toHaveTextContent(id.slice(0, 8) + '…');
  expect(reasons).not.toHaveTextContent(id);
});
