import { useSyncExternalStore } from 'react';
import type { SessionView } from '../api/types.js';
import { knownRunList, watchKnownRuns } from '../board/hydrationScope.js';

/** The page's one run list (`useRuns`, owned by App), for a surface that is not handed it. Reads nothing. */
export function useKnownRuns(): readonly SessionView[] {
  return useSyncExternalStore(watchKnownRuns, knownRunList);
}
