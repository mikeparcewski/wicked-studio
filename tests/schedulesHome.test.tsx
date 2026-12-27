import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDaemon, type FakeDaemon } from './learnFakeDaemon.js';
import { SETTINGS_SCHEDULES_PATH, readSettingsTab, settingsPath } from '../src/board/settingsTabs.js';
import { routeTargets } from '../src/palette/routeTargets.js';

/** Schedules have one home, Settings' Schedules tab; every other place links to it. */

const { SettingsPage } = await import('../src/components/SettingsPage.js');
const { BuildPage } = await import('../src/components/BuildPage.js');

const row = (id: string, over: object = {}): Record<string, unknown> => ({
  id, workflow: id, everyHours: 48, enabled: true, projectIds: [], repoRef: null, problem: null,
  nextDueAt: '2026-10-29T05:00:00.000Z', lastRunId: null, lastRunAt: null, lastOutcome: null, lastNote: null, failures: 0,
  createdAt: '2026-10-27T05:00:00.000Z', updatedAt: '2026-10-27T05:00:00.000Z', ...over,
});

let d: FakeDaemon;
beforeEach(() => {
  d = fakeDaemon();
  d.on('GET /settings', { settings: {}, environment: {} });
  d.on('GET /projects', { projects: [] });
  d.on('GET /schedules', { schedules: [row('review-recent-work'), row('run-evals', { enabled: false })] });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the Schedules tab', () => {
  it('has its own address and shows the review and the evaluations schedule with their controls', async () => {
    expect(readSettingsTab('?tab=schedules')).toBe('schedules');
    expect(settingsPath('schedules')).toBe(SETTINGS_SCHEDULES_PATH);
    render(<SettingsPage navigate={vi.fn()} search="?tab=schedules" />);
    expect(screen.getByRole('tab', { name: 'Schedules' })).toHaveAttribute('aria-selected', 'true');
    const rows = await screen.findAllByTestId('schedule-row');
    expect(rows.map((r) => [r.dataset['schedule'], r.dataset['enabled']])).toEqual([['review-recent-work', 'true'], ['run-evals', 'false']]);
    expect(rows[0]).toHaveTextContent('Review recent work');
    expect(rows[1]).toHaveTextContent('Run evaluations');
    for (const r of rows) {
      expect(within(r).getByRole('switch')).toBeInTheDocument();
      expect(within(r).getByTestId('schedule-cadence')).toBeInTheDocument();
      expect(within(r).getByTestId('schedule-run-now')).toBeInTheDocument();
    }
  });

  it('says where followed topics keep their schedule', async () => {
    const navigate = vi.fn();
    render(<SettingsPage navigate={navigate} search="?tab=schedules" />);
    fireEvent.click(screen.getByTestId('schedules-learn-link'));
    expect(navigate).toHaveBeenCalledWith('/learn');
    await screen.findAllByTestId('schedule-row');
  });
});

describe('every other place links to it', () => {
  it('General, with Build & settings still linked beside it', async () => {
    const navigate = vi.fn();
    render(<SettingsPage navigate={navigate} search="" />);
    fireEvent.click(screen.getByTestId('schedules-page-link'));
    expect(navigate).toHaveBeenLastCalledWith('/system?tab=schedules');
    fireEvent.click(screen.getByTestId('build-page-link'));
    expect(navigate).toHaveBeenLastCalledWith('/build');
    await waitFor(() => expect(screen.getByRole('switch', { name: /Show technical details/ })).toBeInTheDocument());
  });

  it('Build & settings links it and holds no second copy', () => {
    const navigate = vi.fn();
    render(<BuildPage navigate={navigate} />);
    expect(screen.queryByTestId('schedules-section')).toBeNull();
    fireEvent.click(screen.getByTestId('build-link-schedules'));
    expect(navigate).toHaveBeenCalledWith('/system?tab=schedules');
    expect(d.calls.some((c) => c.path.startsWith('/schedules'))).toBe(false);
  });

  it('the search palette names it', () => {
    const targets = routeTargets({ runs: [], projects: [], repos: [], chats: [], campaigns: [], runChatId: false } as never);
    expect(targets.find((t) => t.label.startsWith('Schedules — '))?.href).toBe('/system?tab=schedules');
  });
});
