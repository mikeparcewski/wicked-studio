import { useEffect } from 'react';
import type { SessionView } from '../api/types.js';
import { ensureGate, refreshGate } from '../board/gateActions.js';
import { useConnectionStore } from '../store/connection.js';
import { useGateStore } from '../store/gates.js';

/** How long a run must stay shown before its read-origin gate is read again. */
export const FRESH_READ_SETTLE_MS = 250;

/** F31/T20: the visible run reads its own gate without waiting for the runs list's shared slots.
 *  A reconnect retries a read the drop made obsolete; never start one while disconnected.
 *  G19: a gate this page only READ earlier (a list's lazy read, `fromRead`) is read again as the run is shown, so the
 *  choices a person decides on are never an old read; a gate a live frame put here is event-sourced and stays. */
export function useOwnGateRead(runId: string | null, status: SessionView['session']['status'] | undefined): void {
  const connected = useConnectionStore((s) => s.status === 'connected');
  useEffect(() => {
    if (!connected || runId === null || status !== 'awaiting_human') return;
    const held = useGateStore.getState().gates[runId];
    if (held === undefined) { void ensureGate(runId); return; }
    if (held.fromRead !== true) return;
    // Held back a moment so arrowing down a list reads the row the person stops on, not every row passed.
    const timer = setTimeout(() => { void refreshGate(runId); }, FRESH_READ_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [runId, status, connected]);
}
