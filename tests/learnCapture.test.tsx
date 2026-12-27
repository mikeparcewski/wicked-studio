import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDaemon, type FakeDaemon } from './learnFakeDaemon.js';

/** What Studio keeps after a job is set in Learn, on the Capture tab; Settings only points there. */

const { LearnHub } = await import('../src/components/learn/LearnHub.js');
const { SettingsPage } = await import('../src/components/SettingsPage.js');

let d: FakeDaemon;
let settings: Record<string, unknown>;
let environment: Record<string, { env: string[]; value: string }>;

beforeEach(() => {
  settings = {};
  environment = {};
  d = fakeDaemon();
  d.on('GET /settings', () => ({ settings, environment }));
  d.on('PUT /settings', (b) => {
    for (const [k, v] of Object.entries(b as object)) { if (v === null) delete settings[k]; else settings[k] = v; }
    return { settings, environment };
  });
  d.on('GET /repos', { repos: [] });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const nav = vi.fn();

describe('Learn → Capture', () => {
  it('shows only the learning settings, and says suggestions wait for the person', async () => {
    render(<LearnHub navigate={nav} search="?tab=capture" />);
    expect(await screen.findByRole('radio', { name: 'Collect and summarize' })).toBeChecked();
    expect(screen.getByRole('switch', { name: /Capture learnings after onboarding a repository/ })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'Capture' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/It arrives as suggestions; you decide what to keep\./)).toBeInTheDocument();
    for (const other of ['adv-isolation', 'adv-council', 'adv-identities', 'adv-learning']) expect(screen.queryByTestId(other)).toBeNull();
    // The repositories are only for the push accounts, which are not here.
    expect(d.calls.some((c) => c.path.startsWith('/repos'))).toBe(false);
  });

  it('a choice is saved, sends nothing else, and is there on return', async () => {
    const view = render(<LearnHub navigate={nav} search="?tab=capture" />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Off' }));
    fireEvent.click(screen.getByTestId('adv-save'));
    await waitFor(() => expect(d.sent('PUT /settings')).toEqual([{ runLearnings: 'off' }]));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    view.unmount();
    render(<LearnHub navigate={nav} search="?tab=capture" />);
    expect(await screen.findByRole('radio', { name: 'Off' })).toBeChecked();
  });

  it('a value the computer sets still wins: shown, not editable', async () => {
    environment = { runLearnings: { env: ['CREW_RUN_LEARNINGS'], value: 'off' } };
    render(<LearnHub navigate={nav} search="?tab=capture" />);
    expect(await screen.findByTestId('adv-runLearnings-pinned')).toHaveTextContent("can't be changed here: off");
    expect(screen.queryByTestId('adv-runLearnings-input')).toBeNull();
  });
});

describe('Settings → Advanced', () => {
  it('points to Capture in Learn and has no second copy of the controls', async () => {
    render(<SettingsPage navigate={nav} search="?tab=advanced" />);
    const card = await screen.findByTestId('adv-learning');
    expect(screen.queryByTestId('adv-runLearnings')).toBeNull();
    expect(screen.queryByTestId('adv-onboardingAutoCapture')).toBeNull();
    const link = within(card).getByRole('link', { name: 'Open Capture in Learn' });
    expect(link).toHaveAttribute('href', '/learn?tab=capture');
    fireEvent.click(link);
    expect(nav).toHaveBeenLastCalledWith('/learn?tab=capture');
  });
});
