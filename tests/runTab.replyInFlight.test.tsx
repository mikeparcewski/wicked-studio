import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskThreadStore, type AskTurn } from '../src/store/askThread.js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SessionView } from '../src/api/types.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { RunTab } from '../src/components/session/RunTab.js';
import { useGateStore } from '../src/store/gates.js';
import { usePlanCatalog } from '../src/store/planCatalog.js';
import { useTeamPlanStore } from '../src/store/teamPlan.js';
import { useRunEventStore } from '../src/store/events.js';
import { useRunAcceptanceStore } from '../src/store/runAcceptance.js';
import { setCachedRoster } from '../src/store/rosterCache.js';
import * as sheets from '../src/store/sheets.js';
import { makeUnit, makeView } from './factories.js';
import { resetRunPanel } from '../src/store/runPanel.js';
import { RUN_PANEL_KEY } from '../src/board/runPanelModel.js';

/** Open one of the panel's folding sections (only Now and the state's own section start open). */
function openSection(id: string): void {
  const toggle = screen.getAllByTestId('run-panel-toggle').find((t) => t.dataset['section'] === id)!;
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}

vi.mock('../src/api/client.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/api/client.js')>();
  return {
    ...original,
    api: { ...original.api, getRunEvents: vi.fn().mockResolvedValue({ events: [] }) },
  };
});

beforeEach(() => {
  localStorage.removeItem(RUN_PANEL_KEY);
  resetRunPanel();
  sheets.useSheets.setState({ open: null, pointed: null, stopping: {} });
  useGateStore.setState({ gates: {}, approaching: {} });
  useTeamPlanStore.setState({ byRun: {}, refs: {} });
  usePlanCatalog.setState({ catalog: 'ready', entries: [] });
  useRunEventStore.setState({ byRun: {} });
  useRunAcceptanceStore.setState({ byRun: {} });
  setCachedRoster([{ key: 'claude', display_name: 'Claude Code (judge)', binary: 'claude', enabled_for_council: true }]);
  vi.spyOn(teamPlanApi, 'team').mockResolvedValue({ teamed: false, rows: [], units: [] });
  // Catch accidental transport calls; all intentional reads use the mocks above or cached stores.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected transport read')));
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function tab(runs: SessionView[]): Promise<void> {
  await act(async () => { render(<RunTab runs={runs} sessionId="chat-1" title="Fix the widget" />); });
}

describe('RunTab: a parked chat turn whose next reply is being written', () => {
  const parked = (): SessionView => makeView({ id: 'ask-1', status: 'awaiting_human', ask_path: true, ask_turn: true, chat_id: 'chat-1' } as never,
    [makeUnit({ id: 'ask-1:answer-1', session_id: 'ask-1', ord: 1, status: 'done', role: 'neutral', catalog: 'understand' })]);
  const turns = (list: Partial<AskTurn>[]): void => useAskThreadStore.setState({
    turns: { 'chat-1': list.map((t, i) => ({ turnId: `t${i}`, who: 'claude', text: '', pending: false, ok: true, at: Date.now(), ...t })) },
  });
  afterEach(() => useAskThreadStore.setState({ turns: {} }));

  it('says Answered while the chat is idle, and the reply being written once the person has sent the next message', async () => {
    turns([{ who: 'you', at: Date.now() - 60_000 }, { who: 'claude', at: Date.now() - 50_000 }]);
    await tab([parked()]);
    openSection('now');
    expect(screen.getByTestId('run-tab-status')).toHaveTextContent(/^Answered/);
    cleanup();
    turns([{ who: 'you', at: Date.now() - 1_000 }]);
    await tab([parked()]);
    openSection('now');
    expect(screen.getByTestId('run-tab-status')).toHaveTextContent(/^Writing the next answer/);
    expect(screen.getByTestId('run-tab-status')).not.toHaveTextContent('Answered');
  });
  it('also when the reply is already streaming', async () => {
    turns([{ who: 'claude', pending: true }]);
    await tab([parked()]);
    openSection('now');
    expect(screen.getByTestId('run-tab-status')).toHaveTextContent(/^Writing the next answer/);
  });
  it('never applies to a run that is not a parked ask turn', async () => {
    turns([{ who: 'you', at: Date.now() - 1_000 }]);
    await tab([makeView({ id: 'job-1', status: 'awaiting_human', chat_id: 'chat-1' } as never, [makeUnit({ status: 'pending' })])]);
    expect(screen.queryByText(/Writing the next answer/)).toBeNull();
  });
});
