import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as rigor from '../src/api/rigorPreview.js';
import { RigorRunPanel } from '../src/components/chat/RigorRunPanel.js';

vi.mock('../src/api/rigorPreview.js', { spy: true });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('does not offer an unavailable app evidence address on a job-launch-only daemon', async () => {
  vi.mocked(rigor.readRigor).mockResolvedValue({ profiles: [], jobProfiles: ['auto', 'high'] });
  render(<RigorRunPanel runId="app:workspace" running={false} />);
  await waitFor(() => expect(rigor.readRigor).toHaveBeenCalledOnce());
  expect(screen.queryByText('Rigor and run evidence')).toBeNull();
  expect(rigor.readRigorEvidence).not.toHaveBeenCalled();
});

it('keeps handoff controls out of a one-seat run and shows the recorded policy stop', async () => {
  vi.mocked(rigor.readRigor).mockResolvedValue({
    profiles: ['auto', 'high'], seats: { ready: ['claude'] }, handoff: { supported: true, modes: ['user'] },
  });
  vi.mocked(rigor.readRigorEvidence).mockResolvedValue({
    requested: { profile: 'high' },
    actual: { units: [{ role: 'reviewer', seat: 'claude', kind: 'self', counted_as_independent: false }] },
    missing: [{ role: 'judge', need: 'independent', unlocks: 'Sign in a different agent to continue.' }],
    publish: { state: 'refused', attempts: [{ outcome: 'refused', stop: { role_label: 'the publish reviewer', needs: 'a signed-in agent who did not build this app' } }] },
  });
  render(<RigorRunPanel runId="one-seat" running={false} />);
  const summary = await screen.findByText('Rigor and run evidence');
  const details = summary.parentElement as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(await screen.findByText('Sign in a different agent to continue.')).toBeInTheDocument();
  expect(screen.getByText('Publish blocked.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Switch at checkpoint' })).toBeNull();
  expect(screen.queryByText(/Counts as independent review/)).toBeNull();
});

it('requests a safe checkpoint and only reports the switch as scheduled if the service does', async () => {
  vi.mocked(rigor.readRigor).mockResolvedValue({
    profiles: ['auto', 'high'], seats: { ready: ['claude', 'codex'] }, handoff: { supported: true, modes: ['user'] },
  });
  vi.mocked(rigor.readRigorEvidence).mockResolvedValue({ requested: { profile: 'auto' } });
  vi.mocked(rigor.requestHandoff).mockResolvedValue({ state: 'scheduled' });
  render(<RigorRunPanel runId="two-seats" running={false} />);
  const summary = await screen.findByText('Rigor and run evidence');
  const details = summary.parentElement as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  fireEvent.change(screen.getByLabelText('Next lead'), { target: { value: 'codex' } });
  fireEvent.click(screen.getByRole('button', { name: 'Switch at checkpoint' }));
  await waitFor(() => expect(rigor.requestHandoff).toHaveBeenCalledWith('two-seats', 'codex', 'next_safe'));
  expect(await screen.findByText('Switch to codex scheduled for the next safe checkpoint.')).toBeInTheDocument();
});
