import { useSyncExternalStore } from 'react';
import type { SessionView } from '../api/types.js';
import { knownRunList, runsReadFailed, watchKnownRuns } from '../board/hydrationScope.js';

/** The page's one run list (`useRuns`, owned by App), for a surface that is not handed it. Reads nothing. */
export function useKnownRuns(): readonly SessionView[] {
  return useSyncExternalStore(watchKnownRuns, knownRunList);
}

/** Whether the newest read of that list failed. */
export function useRunsReadFailed(): boolean {
  return useSyncExternalStore(watchKnownRuns, runsReadFailed);
}
