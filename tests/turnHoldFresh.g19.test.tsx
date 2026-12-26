/** The held-turn check classifies a decision from the run's event trail, so its read is never joined to an earlier one. */
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { resetTurnHoldReads, useTurnRulesHold } from '../src/editors/apps/turnHold.js';
import { useGateStore } from '../src/store/gates.js';
import { makeUnit, makeView } from './factories.js';

afterEach(() => { vi.restoreAllMocks(); resetTurnHoldReads(); useGateStore.setState({ gates: {} }); });

describe('turn hold reads its trail fresh', () => {
  it('asks for the events with { fresh: true }', async () => {
    useGateStore.getState().setGate({ runId: 'th1', ord: 1, prompt: 'Rules hold', lifecycle: 'open', receivedAt: 3 });
    const events = vi.spyOn(api, 'getRunEvents').mockResolvedValue({ events: [] });
    const view = makeView({ id: 'th1', status: 'awaiting_human' } as never, [makeUnit({ id: 'th1:1', session_id: 'th1', ord: 1, status: 'distributed' } as never)]);
    renderHook(() => useTurnRulesHold('th1', view, { running: true, framed: false }));
    await waitFor(() => expect(events).toHaveBeenCalledWith('th1', undefined, { fresh: true }));
  });
});
