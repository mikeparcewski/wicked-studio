// Item 40: an agent that stopped answering is out of the job. The job says so and lets a person use it again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../src/api/client.js';
import { RunQuestions } from '../src/components/session/ThreadQuestions.js';
import { SilentSeatNote } from '../src/components/session/SilentSeatNote.js';
import { makeUnit, makeView } from './factories.js';

const OUT = [{ cli: 'codex', reason: 'silent (no output for 9 min)', source: 'silence' }];
const view = (benched: unknown[] = OUT, status = 'executing') => makeView({ id: 'r1', status, benched_seats: benched } as never, [makeUnit({ id: 'r1:a', session_id: 'r1', ord: 1 })]);
const name = (cli: string): string => ({ codex: 'Codex', pi: 'Pi CLI' })[cli] ?? cli;
const button = () => screen.queryByRole('button', { name: 'Use Codex again' });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('an agent that dropped out of the job', () => {
  it('is named with its time, and one click brings it back', async () => {
    const back = vi.spyOn(api, 'returnSeat').mockResolvedValue({ status: 'ok', cli: 'codex' });
    const { rerender } = render(<SilentSeatNote view={view()} name={name} />);
    expect(screen.getByText('Codex dropped out: no answer for 9 minutes')).toBeTruthy();
    fireEvent.click(button()!);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Codex can take the next steps again.'));
    expect(back).toHaveBeenCalledExactlyOnceWith('r1', 'codex'); expect(button()).toBeNull();
    rerender(<SilentSeatNote view={view([])} name={name} />); // the job was read again: the answer stays, the line goes
    expect(screen.queryByText(/dropped out/)).toBeNull(); expect(screen.getByRole('status').textContent).toContain('next steps again');
  });
  it('offers it again when the same agent drops out a second time', async () => {
    const back = vi.spyOn(api, 'returnSeat').mockResolvedValue({ status: 'ok', cli: 'codex' });
    const { rerender } = render(<SilentSeatNote view={view()} name={name} />);
    for (const times of [1, 2]) {
      fireEvent.click(button()!);
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('next steps again'));
      expect(button()).toBeNull(); expect(back).toHaveBeenCalledTimes(times);
      rerender(<SilentSeatNote view={view([])} name={name} />);
      expect(screen.getByRole('status')).toBeTruthy();
      rerender(<SilentSeatNote view={view()} name={name} />);
      expect(button()).not.toBeNull(); expect(screen.queryByRole('status')).toBeNull();
    }
  });
  it('keeps the button when it failed, or when another hold still stands', async () => {
    const back = vi.spyOn(api, 'returnSeat').mockRejectedValueOnce(new Error('only a person can')).mockResolvedValueOnce({ status: 'ok', cli: 'codex', stillOut: 'signed out' });
    render(<SilentSeatNote view={view()} name={name} />);
    fireEvent.click(button()!); await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('only a person can'));
    fireEvent.click(button()!); await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Codex is still out: signed out.'));
    expect(button()).not.toBeNull(); expect(back).toHaveBeenCalledTimes(2);
  });
  it('is not offered for an agent that is out for its quota or sign-in', () => {
    render(<SilentSeatNote view={view([{ cli: 'codex', reason: 'quota_exhausted', source: 'worker' }])} name={name} />);
    expect(screen.queryByTestId('silent-seats')).toBeNull();
  });
  it('stands in the job itself, running or waiting, and not in a finished one', () => {
    for (const status of ['executing', 'awaiting_human']) { render(<RunQuestions view={view(OUT, status)} />); expect(button()).not.toBeNull(); cleanup(); }
    render(<RunQuestions view={view(OUT, 'completed')} />); expect(button()).toBeNull();
  });
});
