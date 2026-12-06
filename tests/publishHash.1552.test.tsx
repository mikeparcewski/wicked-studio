// studio#1552: a run's address with #publish (the PM source sheet's "Plans ready to publish" link) opens the run panel
// at Changes and delivery, where a finished Compose run's "Publish the plan" block is, as #governance opens Governance.
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import * as client from '../src/api/client.js';
import { SessionPage } from '../src/components/session/SessionView.js';
import { useSheets } from '../src/store/sheets.js';
import { useRunEventStore } from '../src/store/events.js';
import { makeView } from './factories.js';
import { useRunPanel, resetRunPanel } from '../src/store/runPanel.js';

beforeEach(() => {
  useSheets.setState({ open: null });
  useRunEventStore.setState({ byRun: { r1: [] } });
  vi.spyOn(client.api, 'getWatch').mockRejectedValue(new Error('404'));
});
afterEach(() => { cleanup(); localStorage.removeItem('studio.runDetailsOpen'); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); });

describe('studio#1552: #publish on a run session', () => {
  it('opens the run panel (remembered closed) at Changes and delivery', () => {
    localStorage.setItem('studio.runDetailsOpen', 'false');
    resetRunPanel();
    window.history.replaceState(null, '', '/s/run%3Ar1#publish');
    render(<SessionPage sessionId="run:r1" runs={[makeView({ id: 'r1', status: 'completed' })]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    expect(useSheets.getState().open).toBeNull();
    expect(useRunPanel.getState().focus).toMatchObject({ section: 'changes', item: null });
    expect(screen.getByTestId('host-panel')).toBeTruthy();
    const changes = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'changes')!;
    expect(changes).toHaveAttribute('data-open', 'true');
    // A link opening it is not the person's choice: the remembered close stands.
    expect(localStorage.getItem('studio.runDetailsOpen')).toBe('false');
  });

  it('on a narrow screen it opens the panel as the overlay, and a remount (StrictMode) opens it again', () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
    try {
      resetRunPanel();
      window.history.replaceState(null, '', '/s/run%3Ar1#publish');
      render(<StrictMode><SessionPage sessionId="run:r1" runs={[makeView({ id: 'r1', status: 'completed' })]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} /></StrictMode>);
      expect(screen.getByTestId('host-panel')).toHaveAttribute('data-narrow', 'true');
      const changes = screen.getAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'changes')!;
      expect(changes).toHaveAttribute('data-open', 'true');
    } finally {
      window.matchMedia = real;
    }
  });

  it('without the hash the remembered close stands', () => {
    localStorage.setItem('studio.runDetailsOpen', 'false');
    resetRunPanel();
    window.history.replaceState(null, '', '/s/run%3Ar1');
    render(<SessionPage sessionId="run:r1" runs={[makeView({ id: 'r1', status: 'completed' })]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    expect(useRunPanel.getState().focus).toBeNull();
  });
});
