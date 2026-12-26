import { useCallback, useEffect } from 'react';
import { nerveState } from '../board/nerveCenter.js';
import { useConnectionStore } from '../store/connection.js';
import { useSystemStore } from '../store/systemSnapshot.js';

/**
 * Whether crew's list on screen may be incomplete: its newest read (or the health read before it) failed, or it is too
 * old, by the Nerve Center's own rule. The list kept from the last good read stays, said as such, and the read is tried
 * once more at once; the shared poll goes on as before.
 */
export function useSystemTrust(now: number): { unsure: boolean; reading: boolean; retry: () => void } {
  const signals = useSystemStore();
  const ws = useConnectionStore((s) => s.status);
  const read = signals.mode === 'system' ? nerveState(signals, ws, 0, now).read : 'fresh';
  // `checking` is a list handed over before any health answer was stamped: nothing has failed.
  const unsure = read !== 'fresh' && read !== 'checking';
  const retry = useCallback(() => { void useSystemStore.getState().refresh({ force: true }); }, []);
  useEffect(() => { if (unsure) void useSystemStore.getState().refresh(); }, [unsure]);
  return { unsure, reading: signals.reading, retry };
}
