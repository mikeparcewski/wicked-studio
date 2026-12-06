// studio#1552: a PM source sheet's "Plans ready to publish" link (`?publish=<run>&target=<source>\0<repo>`) opens the
// run panel at Changes and delivery, where a finished Compose run's "Publish the plan" block is, on the run's page or on
// the chat's page a run launched from a chat moves to; the block starts on the target the link names and takes the
// keyboard focus. The run views are `SessionView`s (`makeView`, the api-types shape); the publish answer is crew's
// own (tests/fixtures/product-publish*.wire.json, joined as crew joins them: GitHub's targets, then Jira's).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import * as client from '../src/api/client.js';
import { productPublishApi } from '../src/api/productPublish.js';
import { publishAskOf, publishPath } from '../src/board/runPanelModel.js';
import { ProductPublish } from '../src/components/product/ProductPublish.js';
import { SessionPage } from '../src/components/session/SessionView.js';
import { useHostPanel } from '../src/editors/hostApi.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { useSheets } from '../src/store/sheets.js';
import { useRunEventStore } from '../src/store/events.js';
import { makeView } from './factories.js';
import { useRunPanel, resetRunPanel } from '../src/store/runPanel.js';

const ASK = publishPath('r1', 'jira', 'PROJA@c1');
const page = (runs = [makeView({ id: 'r1', status: 'completed' })], runsLoaded = true, sessionId = 'run:r1') =>
  <SessionPage sessionId={sessionId} runs={runs} runsLoaded={runsLoaded} needRows={[]} navigate={() => {}} onAsk={() => {}} />;
const changesOpen = (): string | null | undefined => screen.queryAllByTestId('run-panel-section').find((s) => s.dataset['section'] === 'changes')?.getAttribute('data-open');

beforeEach(() => {
  useSheets.setState({ open: null });
  useHostPanel.setState({ folded: false, overlay: false });
  useRunEventStore.setState({ byRun: { r1: [] } });
  vi.spyOn(client.api, 'getWatch').mockRejectedValue(new Error('404'));
});
afterEach(() => { cleanup(); localStorage.removeItem('studio.runDetailsOpen'); window.history.replaceState(null, '', '/'); useCapabilities.setState({ runChatId: false }); vi.restoreAllMocks(); });

describe('studio#1552: the publish address', () => {
  it('names the run and the target, and reads back', () => {
    expect(ASK).toBe('/s/run%3Ar1?publish=r1&target=jira%00PROJA%40c1');
    expect(publishAskOf(ASK.slice(ASK.indexOf('?')))).toEqual({ runId: 'r1', target: 'jira\u0000PROJA@c1' });
    expect(publishAskOf('?jump=x')).toBeNull();
  });

  it('opens the run panel (remembered closed) at Changes and delivery', () => {
    localStorage.setItem('studio.runDetailsOpen', 'false');
    resetRunPanel();
    window.history.replaceState(null, '', ASK);
    render(page());
    expect(useSheets.getState().open).toBeNull();
    expect(useRunPanel.getState().focus).toMatchObject({ section: 'changes', item: null });
    expect(screen.getByTestId('host-panel')).toBeTruthy();
    expect(changesOpen()).toBe('true');
    // A link opening it is not the person's choice: the remembered close stands.
    expect(localStorage.getItem('studio.runDetailsOpen')).toBe('false');
  });

  it('on a narrow screen it opens the panel as the overlay, and a remount (StrictMode) opens it again', () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
    try {
      resetRunPanel();
      window.history.replaceState(null, '', ASK);
      render(<StrictMode>{page()}</StrictMode>);
      expect(screen.getByTestId('host-panel')).toHaveAttribute('data-narrow', 'true');
      expect(changesOpen()).toBe('true');
    } finally {
      window.matchMedia = real;
    }
  });

  it('a panel the person closed stays closed when the runs are read again', () => {
    resetRunPanel();
    window.history.replaceState(null, '', ASK);
    const view = render(page());
    expect(useRunPanel.getState().focus).not.toBeNull();
    act(() => { useHostPanel.getState().setFolded(true); useRunPanel.setState({ focus: null }); });
    view.rerender(page([makeView({ id: 'r1', status: 'completed' })]));
    view.rerender(page([makeView({ id: 'r1', status: 'completed' }), makeView({ id: 'r2' })]));
    expect(useHostPanel.getState().folded).toBe(true);
    expect(useRunPanel.getState().focus).toBeNull();
  });

  it('waits until the page holds the run: no sheet opens over the page while the run is read', () => {
    resetRunPanel();
    window.history.replaceState(null, '', ASK);
    vi.spyOn(client.api, 'getRun').mockReturnValue(new Promise(() => {}));
    const view = render(page([], false));
    view.rerender(page([], true));
    expect(useSheets.getState().open).toBeNull();
    expect(useRunPanel.getState().focus).toBeNull();
    view.rerender(page([makeView({ id: 'r1', status: 'completed' })], true));
    expect(useRunPanel.getState().focus).toMatchObject({ section: 'changes', item: null });
    expect(useSheets.getState().open).toBeNull();
  });

  it('on the chat’s page (a run launched from a chat), it picks that run among the chat’s jobs', () => {
    useCapabilities.setState({ runChatId: true });
    resetRunPanel();
    window.history.replaceState(null, '', `/s/c1${ASK.slice(ASK.indexOf('?'))}`);
    vi.spyOn(client.api, 'getChat').mockReturnValue(new Promise(() => {}));
    const runs = [makeView({ id: 'r1', status: 'completed', chat_id: 'c1', created_at: 1 }), makeView({ id: 'r2', status: 'executing', chat_id: 'c1', created_at: 2 })];
    render(page(runs, true, 'c1'));
    expect(useRunPanel.getState().picked).toEqual({ sessionId: 'c1', runId: 'r1' });
    expect(useRunPanel.getState().focus).toMatchObject({ section: 'changes', item: null });
  });

  it('without the ask the remembered close stands', () => {
    localStorage.setItem('studio.runDetailsOpen', 'false');
    resetRunPanel();
    window.history.replaceState(null, '', '/s/run%3Ar1');
    render(page());
    expect(useRunPanel.getState().focus).toBeNull();
    expect(useHostPanel.getState().folded).toBe(true);
  });
});

describe('studio#1552: the Publish block a link asked for', () => {
  interface Answer { body: Record<string, unknown> }
  const fx = (f: string): { runId: string; projectId: string; answers: Record<string, Answer> } => JSON.parse(readFileSync(join(__dirname, 'fixtures', f), 'utf8'));
  const JIRA = fx('product-publish-jira.wire.json');
  const GH = fx('product-publish.wire.json');
  /** crew's GET with a GitHub repository and a Jira project linked: GitHub's targets first (crew product-publish.ts:1384). */
  const mixed = (): Record<string, unknown> => {
    const gh = structuredClone(GH.answers['get-before']!.body) as { targets: unknown[] };
    return { ...gh, runId: JIRA.runId, targets: [...gh.targets, ...(structuredClone(JIRA.answers['get-before']!.body)['targets'] as unknown[])] };
  };
  const mount = async (): Promise<void> => { await act(async () => { render(<ProductPublish projectId={JIRA.projectId} runId={JIRA.runId} />); }); };

  it('starts on the target the link names (not the first one crew lists) and takes the keyboard focus', async () => {
    vi.spyOn(productPublishApi, 'read').mockResolvedValue(mixed());
    window.history.replaceState(null, '', publishPath(JIRA.runId, 'jira', 'PROJA@c1'));
    await mount();
    const pick = screen.getByTestId('product-publish-pick') as HTMLSelectElement;
    expect(pick.options[pick.selectedIndex]!.textContent).toBe('PROJA on acme.atlassian.net (jira)');
    expect(document.activeElement).toBe(screen.getByTestId('product-publish'));
  });

  it('a target crew no longer offers falls back to the first; with no ask, the focus stays where it was', async () => {
    vi.spyOn(productPublishApi, 'read').mockResolvedValue(mixed());
    window.history.replaceState(null, '', publishPath(JIRA.runId, 'jira', 'GONE@c1'));
    await mount();
    const pick = screen.getByTestId('product-publish-pick') as HTMLSelectElement;
    expect(pick.options[pick.selectedIndex]!.textContent).toBe('owner/app (gh)');
    cleanup();
    window.history.replaceState(null, '', '/s/run%3Ax');
    await mount();
    expect(document.activeElement).not.toBe(screen.getByTestId('product-publish'));
  });
});
