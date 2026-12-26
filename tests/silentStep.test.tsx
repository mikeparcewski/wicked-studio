// (J4 0.16.6) The run page said "Working" through a 25-30 min silent worker turn while Nerve said stalled.
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CoreEvent } from '../src/api/types.js';
import { lastActivityAt, silentStep, silentWords, SILENT_AFTER_MS } from '../src/board/silentStep.js';
import { RunQuestions } from '../src/components/session/ThreadQuestions.js';
import { SilentStepCard } from '../src/components/session/SilentStepCard.js';
import { api } from '../src/api/client.js';
import { makeUnit, makeView } from './factories.js';

const T0 = 1_793_000_000_000;
const MIN = 60_000;
const view = (status = 'executing') => makeView({ id: 'r1', status: status as never, unit_ix: 1 } as never, [
  makeUnit({ id: 'r1:triage', session_id: 'r1', ord: 1, stage: 'recon', status: 'done', assigned_cli: 'claude' }),
  makeUnit({ id: 'r1:reproduce', session_id: 'r1', ord: 2, stage: 'design' as never, status: 'distributed', assigned_cli: 'codex' }),
]);
const ev = (type: string, ts: number): CoreEvent => ({ type, session: 'r1', ord: 2, ts }) as unknown as CoreEvent;

describe('a running step silent past crew\'s quiet mark', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('says "No output for N min" from 5 min on, and the daemon\'s stall frames never reset the clock', () => {
    const events = [ev('unitDispatched', T0), ev('workerStalled', T0 + 15 * MIN)];
    expect(lastActivityAt(events)).toBe(T0);
    expect(silentStep(view(), events, T0 + SILENT_AFTER_MS - 1)).toBeNull();
    const s = silentStep(view(), events, T0 + 21 * MIN)!;
    expect(s).toEqual({ minutes: 21, ord: 2, cli: 'codex' });
    expect(silentWords(s)).toBe('No output for 21 min');
    // A live frame that arrived later is activity; a gate, or a run not executing, is not silence.
    expect(silentStep(view(), events, T0 + 21 * MIN, { liveAt: T0 + 20 * MIN })).toBeNull();
    expect(silentStep(view(), events, T0 + 21 * MIN, { gateOpen: true })).toBeNull();
    expect(silentStep(view('awaiting_human'), events, T0 + 21 * MIN)).toBeNull();
  });

  it('names a live reviewer from a heartbeat without letting it reset the quiet clock', () => {
    const run = view();
    const reviewing = { type: 'toolActivity', session: 'r1', ord: 2, attempt: 0, cli: 'opencode', state: 'working', ts: T0 + 20 * MIN } as unknown as CoreEvent;
    const events = [ev('unitDispatched', T0), reviewing];
    expect(silentStep(run, events, T0 + 21 * MIN)).toEqual({ minutes: 21, ord: 2, cli: 'opencode' });
    const retried = [...events, ev('unitDispatched', T0 + 21 * MIN)];
    expect(silentStep(run, retried, T0 + 32 * MIN)).toEqual({ minutes: 11, ord: 2, cli: 'codex' });
  });

  it('the card names the helper and the step, and offers the executing run\'s levers', async () => {
    const reassign = vi.spyOn(api, 'reassignRun').mockResolvedValue({ status: 'ok', ord: 2, cli: 'pi' });
    const inject = vi.spyOn(api, 'injectMessage').mockResolvedValue({} as never);
    const run = view();
    run.session.clis = ['codex', 'pi'];
    run.units.push(makeUnit({ id: 'r1:build', session_id: 'r1', ord: 3 }));
    render(<SilentStepCard view={run} silent={{ minutes: 21, ord: 2, cli: 'codex' }} name={(c) => (c === 'codex' ? 'Codex' : 'Pi CLI')} />);
    expect(screen.getByTestId('silent-step-headline').textContent).toBe('No output for 21 min from Codex on Reproduce');
    fireEvent.click(screen.getByTestId('silent-step-nudge'));
    await waitFor(() => expect(inject).toHaveBeenCalledWith('r1', expect.stringContaining('silent'), 'all'));
    fireEvent.click(screen.getByTestId('silent-step-move'));
    await waitFor(() => expect(screen.getByTestId('silent-step-note').textContent).toBe('Reproduce is running again on Pi CLI.'));
    // studio#1121: the move names the silent step the card shows.
    expect(reassign).toHaveBeenCalledWith('r1', undefined, undefined, 2);
  });

  it('restarts the sole helper during initial scoping when no later step can receive a check-in', async () => {
    const reassign = vi.spyOn(api, 'reassignRun').mockResolvedValue({ status: 'ok', ord: 1, cli: 'opencode' });
    const run = makeView({ id: 'r1', clis: ['opencode'] }, [
      makeUnit({ id: 'r1:scope', session_id: 'r1', ord: 1, assigned_cli: 'opencode', status: 'distributed' }),
    ]);
    render(<SilentStepCard view={run} silent={{ minutes: 21, ord: 1, cli: 'opencode' }} name={() => 'OpenCode'} />);
    expect(screen.queryByTestId('silent-step-nudge')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restart with OpenCode' }));
    await waitFor(() => expect(reassign).toHaveBeenCalledWith('r1', 'opencode', undefined, 1));
  });

  // A step under review: claude built it, and `review` says what the wire holds on the review that went quiet.
  const reviewing = (review: Record<string, unknown>, clis = ['claude']) => makeView({ id: 'r1', clis }, [
    makeUnit({ id: 'r1:build', session_id: 'r1', ord: 1, assigned_cli: 'claude', status: 'done' }),
    makeUnit({ id: 'r1:review', session_id: 'r1', ord: 2, stage: 'review', status: 'distributed', ...review }),
  ]);

  it.each([
    ['a stand-in\'s review in a one-helper job', reviewing({ assigned_cli: 'claude~1' })],
    ['a review whose sole helper crew says is refused', reviewing({ assigned_cli: 'claude', reassign_refused: ['claude'] })],
    ['a chosen reviewer crew says is refused', reviewing({ assigned_cli: 'codex', reviewer_seat: 'claude', reassign_refused: ['claude'] }, ['claude', 'codex'])],
    ['a chosen reviewer outside the pool', reviewing({ assigned_cli: 'codex', reviewer_seat: 'pi' }, ['claude', 'codex'])],
  ])('names no helper the engine would refuse: %s', async (_what, run) => {
    const reassign = vi.spyOn(api, 'reassignRun').mockResolvedValue({ status: 'ok', ord: 2 });
    render(<SilentStepCard view={run} silent={{ minutes: 21, ord: 2, cli: 'claude' }} name={(c) => c} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry the step' }));
    await waitFor(() => expect(reassign).toHaveBeenCalledWith('r1', undefined, undefined, 2));
  });

  it('restarts a review on its chosen reviewer when the engine takes it', async () => {
    const reassign = vi.spyOn(api, 'reassignRun').mockResolvedValue({ status: 'ok', ord: 2, cli: 'codex' });
    render(<SilentStepCard view={reviewing({ assigned_cli: 'codex', reviewer_seat: 'codex', reassign_refused: ['claude'] }, ['claude', 'codex'])} silent={{ minutes: 21, ord: 2, cli: 'codex' }} name={(c) => c} />);
    fireEvent.click(screen.getByRole('button', { name: 'Restart with codex' }));
    await waitFor(() => expect(reassign).toHaveBeenCalledWith('r1', 'codex', undefined, 2));
  });

  it.each([
    ['a stand-in', { assigned_cli: 'claude~1' }, false],
    ['a lead\'s review of a member\'s step', { assigned_cli: 'claude', member_step: { reviewing: 1 } }, false],
    ['a re-run of the checks alone', { assigned_cli: 'claude', repo_checks: { requested_rerun: { mode: 'extend', output: '' } } }, false],
    ['a tool step', { assigned_cli: null, tool_cmd: ['deliver'] }, false],
    ['a member\'s own step', { assigned_cli: 'claude', member_step: { reviewing: null } }, true],
    ['a step with no helper yet', { assigned_cli: null }, true],
  ])('offers a check-in only when a later step reads it: %s', (_what, later, offered) => {
    const run = view();
    run.units.push(makeUnit({ id: 'r1:last', session_id: 'r1', ord: 3, ...(later as object) }));
    render(<SilentStepCard view={run} silent={{ minutes: 21, ord: 2, cli: 'codex' }} name={(c) => c} />);
    expect(screen.queryByTestId('silent-step-nudge') !== null).toBe(offered);
  });

  it('says what happens if the person does nothing', () => {
    render(<SilentStepCard view={view()} silent={{ minutes: 21, ord: 2, cli: 'codex' }} name={(c) => c} />);
    expect(screen.getByTestId('silent-step-why').textContent).toBe('A slow turn can be this quiet. If it stays silent, the job’s watchdog may restart the step on its own, with another helper if it can, or ask you, depending on your settings.');
  });
});

describe('pr-xreview on #924: a helper streaming output is not silent', () => {
  it('a live output delta (never logged) resets the clock the run page reads', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { useSilentStep } = await import('../src/hooks/useSilentStep.js');
    const { useRuntimeStore } = await import('../src/store/runtime.js');
    const { useRunEventStore } = await import('../src/store/events.js');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(T0 + 6 * MIN);
      const v = view();
      useRunEventStore.setState({ byRun: { r1: [ev('unitDispatched', T0)] } });
      useRuntimeStore.getState().clear('r1');
      expect(renderHook(() => useSilentStep(v)).result.current?.minutes).toBe(6);
      // The helper streams a line now: no structured frame, only the delta.
      useRuntimeStore.getState().ingest({ type: 'unitOutputDelta', session: 'r1', ord: 2, text: 'still working…' } as unknown as CoreEvent);
      expect(useRuntimeStore.getState().deltaAt['r1']).toBe(T0 + 6 * MIN);
      expect(renderHook(() => useSilentStep(v)).result.current).toBeNull();
      // A reload replays the trail: the replayed delta's own time counts too.
      useRuntimeStore.getState().clear('r1');
      useRuntimeStore.getState().hydrateOutputs('r1', [{ type: 'unitOutputDelta', session: 'r1', ord: 2, text: 'x', ts: T0 + 5 * MIN } as unknown as CoreEvent]);
      expect(renderHook(() => useSilentStep(v)).result.current).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// studio#932 / #981: one silence verdict for every surface.
it('snapshot silence uses crew liveness and the five-minute mark', async () => {
  const { snapshotSilence } = await import('../src/board/silentStep.js');
  const { normalizeSnapshot } = await import('../src/api/system.js');
  const run = (liveness: string, quietForMs: number) => normalizeSnapshot({ runs: [{ runId: 'r1', liveness, quietForMs }] }).runs[0];
  expect(snapshotSilence(run('stalled', 19 * MIN))).toEqual({ minutes: 19, ord: null, cli: null });
  expect(snapshotSilence(run('working', 19 * MIN))).toBeNull();
  expect(snapshotSilence(run('quiet', 4 * MIN))).toBeNull();
  expect(snapshotSilence(undefined)).toBeNull();
});

it('an orphaned executing run has no silence clock', () => {
  expect(silentStep(view(), [ev('runOrphaned', T0)], T0 + 10 * MIN)).toBeNull();
});

it('RunQuestions shows no silent-step card on an orphaned run', async () => {
  const { useRunEventStore } = await import('../src/store/events.js');
  useRunEventStore.setState({ byRun: { r1: [ev('runOrphaned', Date.now() - 10 * MIN)] } });
  const r = render(<RunQuestions view={view()} />);
  expect(r.queryByTestId('silent-step')).toBeNull();
  r.unmount();
});
