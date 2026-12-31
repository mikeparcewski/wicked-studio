// S16a-2c: a run's session address with #governance (the MCP usage page's link) opens that run's
// Governance on arrival — in the run page's one panel (src/board/runPanelModel.ts), no sheet over it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  // The open Governance item loads the run's acceptance (and, without it, the claims): answer both
  // here, and each test waits for that load, so nothing settles after jsdom's teardown.
  vi.spyOn(client.api, 'getRunAcceptance').mockRejectedValue(new Error('404'));
  vi.spyOn(client.api, 'listClaims').mockResolvedValue({ claims: [] } as never);
});
afterEach(() => { cleanup(); localStorage.removeItem('studio.runDetailsOpen'); window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); });

describe('S16a-2c — #governance on a run session', () => {
  it('opens the run panel on its Governance (Checks and evidence), even on the app’s first page', async () => {
    localStorage.setItem('studio.runDetailsOpen', 'false');
    resetRunPanel();
    window.history.replaceState(null, '', '/s/run%3Ar1#governance');
    render(<SessionPage sessionId="run:r1" runs={[makeView({ id: 'r1', status: 'completed' })]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    expect(useSheets.getState().open).toBeNull();
    expect(useRunPanel.getState().focus).toMatchObject({ section: 'checks', item: 'governance' });
    // The panel this browser remembered closed opens for the link.
    expect(screen.getByTestId('host-panel')).toBeTruthy();
    expect(screen.queryByTestId('run-details-handle')).toBeNull();
    // A link opening it is not the operator's choice: the remembered close stands.
    expect(localStorage.getItem('studio.runDetailsOpen')).toBe('false');
    const item = screen.getAllByTestId('run-panel-item').find((i) => i.dataset['item'] === 'governance')!;
    expect(item).toHaveAttribute('data-open', 'true');
    // GovernanceAudit's load settles inside the test (it used to land after teardown).
    await waitFor(() => expect(client.api.listClaims).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Loading governance claims…')).toBeNull());
  });

  it.each(['#governance', '#gate'])('keeps the run selected when a link to %s becomes a chat address', async hash => {
    const { useCapabilities } = await import('../src/store/capabilities.js');
    useCapabilities.setState({ loaded: true, runChatId: true } as never);
    window.history.replaceState(null, '', '/s/run%3Ar1' + hash);
    const navigate = vi.fn();
    const run = makeView({ id: 'r1', status: 'completed', chat_id: 'thread' });
    render(<SessionPage sessionId="run:r1" runs={[run]} runsLoaded needRows={[]} navigate={navigate} onAsk={() => {}} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/s/thread?jumpRun=r1' + hash, { replace: true }));
  });

  it.each([
    ['?jumpRun=r1', 'r1'], ['?jumpRun=r2', 'r2'], ['?jumpRun=unrelated', null],
  ])('reopening a copied governance link %s stays in the requested conversation', async (query, selected) => {
    const { useCapabilities } = await import('../src/store/capabilities.js');
    useCapabilities.setState({ loaded: true, runChatId: true } as never);
    vi.spyOn(client.api, 'getChat').mockResolvedValue({ chatId: 'thread', seats: [], scope: null, messages: [] } as never);
    resetRunPanel();
    window.history.replaceState(null, '', '/s/thread' + query + '#governance');
    const runs = ['r1', 'r2', 'unrelated'].map(id => makeView({
      id, status: 'completed', chat_id: id === 'unrelated' ? 'another' : 'thread',
    }));
    render(<SessionPage sessionId="thread" runs={runs} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    if (selected === null) {
      expect(useRunPanel.getState().picked).toBeNull();
      expect(useSheets.getState().open).toBeNull();
      expect(useRunPanel.getState().focus).toBeNull();
    } else {
      await waitFor(() => expect(useRunPanel.getState().picked).toEqual({ sessionId: 'thread', runId: selected }));
      expect(useRunPanel.getState().focus).toMatchObject({ section: 'checks', item: 'governance' });
      await waitFor(() => expect(screen.queryByText('Loading governance claims…')).toBeNull());
    }
  });

  it('without the hash the sheet stays closed', () => {
    window.history.replaceState(null, '', '/s/run%3Ar1');
    render(<SessionPage sessionId="run:r1" runs={[makeView({ id: 'r1', status: 'completed' })]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    expect(useSheets.getState().open).toBeNull();
  });
});

describe('S16a-2d — a run address not in the index yet says so honestly', () => {
  beforeEach(async () => {
    window.history.replaceState(null, '', '/s/run%3Ar-new');
    const { useCapabilities } = await import('../src/store/capabilities.js');
    useCapabilities.setState({ loaded: true } as never);
  });

  it('a just-launched run says it shows up shortly (no run id), never "Nothing in this session"', async () => {
    let reject!: (error: Error) => void;
    const detail = new Promise<never>((_, fail) => { reject = fail; });
    const read = vi.spyOn(client.api, 'getRun').mockReturnValue(detail);
    render(<SessionPage sessionId="run:r-new" runs={[]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    expect(read).toHaveBeenCalledWith('r-new');
    // The pending line is also visible before the read settles. Check it after a real API 404.
    await act(async () => { reject(new client.ApiError(404, 'Not Found')); });
    expect(screen.queryByTestId('session-run-detail-error')).toBeNull();
    const line = await screen.findByTestId('session-run-pending');
    expect(line).toHaveTextContent('A run that just started shows up here in a few seconds.');
    expect(line).not.toHaveTextContent('r-new');
    expect(screen.queryByText(/Nothing in this session/)).toBeNull();
  });

  it('a failed read offers Retry and a 404 on retry restores the pending line', async () => {
    const read = vi.spyOn(client.api, 'getRun')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new client.ApiError(404, 'Not Found'));
    render(<SessionPage sessionId="run:r-new" runs={[]} runsLoaded needRows={[]} navigate={() => {}} onAsk={() => {}} />);
    const retry = await screen.findByTestId('session-run-detail-error-retry');
    expect(screen.getByTestId('session-run-pending')).toHaveTextContent('This run couldn’t be opened.');
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId('session-run-detail-error')).toBeNull());
    expect(read.mock.calls).toEqual([['r-new'], ['r-new']]);
    expect(screen.getByTestId('session-run-pending')).toHaveTextContent('A run that just started shows up here in a few seconds.');
  });
});
