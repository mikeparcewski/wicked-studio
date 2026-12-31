import { create } from 'zustand';

/** "Open Versions" pressed for one version of a document (in its card or in a chat): the document's card opens its version
 *  list, and the list moves to that entry. One ask at a time, taken by one card; `n` tells a repeated press apart. */
export interface VersionAsk { doc: string; version: number; n: number }
export const docOf = (projectId: string, docId: string): string => `${projectId}/${docId}`;
export const useVersionAsk = create<{ ask: VersionAsk | null; at: number; taken: number }>(() => ({ ask: null, at: 0, taken: 0 }));
export const askVersion = (doc: string, version: number): void => useVersionAsk.setState((s) => ({ ask: { doc, version, n: (s.ask?.n ?? 0) + 1 }, at: Date.now() }));
/** How long an ask waits for its card to be ready (a resting card starts its editor first). */
const WAIT_MS = 15_000;
/** Whether this ask is still to be answered; the first card that takes it is the only one. */
export function takeAsk(n: number): boolean {
  const s = useVersionAsk.getState();
  if (s.ask?.n !== n || s.taken >= n || Date.now() - s.at > WAIT_MS) return false;
  useVersionAsk.setState({ taken: n });
  return true;
}
