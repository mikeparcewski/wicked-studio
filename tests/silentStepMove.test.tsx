// crew#2167: "another helper" is another one. The card names each of the job's other helpers that can take the silent step.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../src/api/client.js';
import type { RosterSeat } from '../src/api/types.js';
import { SilentStepCard } from '../src/components/session/SilentStepCard.js';
import { makeUnit, makeView } from './factories.js';

const job = (clis: string[], unit: Record<string, unknown> = {}, session: Record<string, unknown> = {}) => makeView({ id: 'r1', clis, status: 'executing', ...session } as never, [
  makeUnit({ id: 'r1:build', session_id: 'r1', ord: 1, stage: 'build', assigned_cli: 'claude', status: 'done' }),
  makeUnit({ id: 'r1:check', session_id: 'r1', ord: 2, stage: 'recon', assigned_cli: 'codex', status: 'distributed', ...unit }),
]);
const seat = (key: string, over: Record<string, unknown> = {}) => ({ key, name: key, display_name: key, signed_in: true, auth: 'signed_in', enabled_for_council: true, work_eligible: true, ...over }) as unknown as RosterSeat;
const draw = (view: ReturnType<typeof job>, roster: RosterSeat[] | null = null) =>
  render(<SilentStepCard view={view} roster={roster} silent={{ minutes: 21, ord: 2, cli: 'codex' }} name={(c) => c.toUpperCase()} />);
const offered = () => screen.queryAllByTestId('silent-step-move-to').map((b) => b.dataset['cli']);

describe('moving a silent step', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('names the other helpers beside Retry; the press goes to exactly that one, for exactly this step', async () => {
    const reassign = vi.spyOn(api, 'reassignRun').mockResolvedValue({ status: 'ok', ord: 2, cli: 'pi' });
    draw(job(['codex', 'claude', 'pi']));
    expect(screen.getByRole('button', { name: 'Retry the step' })).toBeEnabled();
    expect(offered()).toEqual(['claude', 'pi']);
    fireEvent.click(screen.getByRole('button', { name: 'Move it to PI' }));
    await waitFor(() => expect(reassign).toHaveBeenCalledExactlyOnceWith('r1', 'pi', undefined, 2));
    await waitFor(() => expect(screen.getByTestId('silent-step-note').textContent).toBe('Check is running again on PI.'));
  });

  it('never the same program under another name, nor one that is signed out or out of this job', () => {
    draw(job(['codex', 'codex#2', 'claude', 'pi', 'copilot'], {}, { benched_seats: [{ cli: 'copilot', reason: 'usage_limit' }] }),
      [seat('codex'), seat('codex#2'), seat('claude'), seat('pi', { signed_in: false, auth: 'signed_out' }), seat('copilot')]);
    expect(offered()).toEqual(['claude']);
  });

  it('never the author of the work on its review', () => {
    draw(job(['codex', 'claude', 'pi'], { stage: 'review', reassign_refused: ['claude'] }));
    expect(offered()).toEqual(['pi']);
  });

  it('a reviewer the person named stays, and one helper alone has nowhere to move', () => {
    const { unmount } = draw(job(['codex', 'claude', 'pi'], { stage: 'review', reviewer_seat: 'codex' }));
    expect(offered()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Restart with CODEX' })).toBeEnabled();
    unmount();
    draw(job(['codex']));
    expect(offered()).toEqual([]);
  });

  it('a refused move says why and leaves every button', async () => {
    vi.spyOn(api, 'reassignRun').mockRejectedValue(new Error('Run changed: the cursor is at unit 3. Nothing was reassigned.'));
    draw(job(['codex', 'claude']));
    fireEvent.click(screen.getByRole('button', { name: 'Move it to CLAUDE' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was reassigned');
    expect(screen.getByRole('button', { name: 'Move it to CLAUDE' })).toBeEnabled();
  });
});
