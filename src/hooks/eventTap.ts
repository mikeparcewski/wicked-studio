import type { CoreEvent } from '../api/types.js';

/**
 * The page's ONE `/ws` subscription (App.tsx `useEventStream`) handed on to code outside React's store fold: a
 * run-thread plugin's feed listens here, so a plugin never opens a socket of its own. Every frame, verbatim.
 */
const listeners = new Set<(e: CoreEvent) => void>();

let heard = 0;
/** How many frames have arrived: a read begun at the same count has heard as much as the one asking. */
export const framesHeard = (): number => heard;

export function publishCoreEvent(e: CoreEvent): void {
  heard += 1;
  for (const l of [...listeners]) {
    try { l(e); } catch { /* one listener's failure never stops the others */ }
  }
}

export function subscribeCoreEvents(on: (e: CoreEvent) => void): () => void {
  listeners.add(on);
  return () => { listeners.delete(on); };
}
