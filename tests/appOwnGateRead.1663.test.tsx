/** After a reload only the first eight waiting jobs have their question read (studio#1663). An app's page reads its own. */
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import * as conversation from '../src/components/apps/AppConversation.js';
import * as earlier from '../src/components/apps/AppChat.js';
import { resetTurnHoldReads, useTurnRulesHold } from '../src/editors/apps/turnHold.js';
import { useConnectionStore } from '../src/store/connection.js';
import { useGateStore } from '../src/store/gates.js';
import { makeUnit, makeView } from './factories.js';

const RUN = 'run-ninth';
const view = (status = 'awaiting_human') => makeView({ id: RUN, status, problem: 'Publish the app' } as never,
  [makeUnit({ id: `${RUN}:publish`, session_id: RUN, ord: 1, status: 'distributed' } as never)]);
const connected = useConnectionStore.getState();
let read: ReturnType<typeof vi.fn>;

beforeEach(() => {
  useConnectionStore.setState({ status: 'connected' });
  // Eight other jobs already wait: this one's question is not among those read as the page opened.
  useGateStore.setState({ gates: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`run-${i}`,
    { runId: `run-${i}`, ord: 1, prompt: 'Approve?', lifecycle: 'open' as const, receivedAt: 1 }])) });
  read = vi.spyOn(api, 'getGate').mockResolvedValue({ runId: RUN, ord: 1, prompt: 'Publish this app?', lifecycle: 'open', receivedAt: new Date(5).toISOString(), options: null } as never) as never;
  vi.spyOn(api, 'getRunEvents').mockResolvedValue({ events: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetTurnHoldReads();
  useGateStore.setState({ gates: {} });
  useConnectionStore.setState(connected, true);
});
const mine = () => read.mock.calls.filter(([id]) => id === RUN).length;

describe('an app’s own waiting decision, behind eight other waiting jobs', () => {
  it.each([['the app’s conversation', conversation.AppRunQuestions], ['the earlier app chat', earlier.AppRunQuestions]])('a publish shows its question in %s', async (_name, Questions) => {
    render(<Questions view={view()} navigate={vi.fn()} />);
    expect((await screen.findAllByText(/Publish this app\?/)).length).toBeGreaterThan(0);
    expect(mine()).toBe(1);
  });

  // A change stopped by a rule, with its Re-check button on screen: tests/appsChat.test.tsx, beside the real recorded trail.
  it.each([['framed', true, true], ['not running', false, false]])('reads nothing when the page is %s', async (_name, running, framed) => {
    renderHook(() => useTurnRulesHold(RUN, view(), { running, framed }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(mine()).toBe(0);
  });
});
