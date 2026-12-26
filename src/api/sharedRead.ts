import { framesHeard } from '../hooks/eventTap.js';
import { useConnectionStore } from '../store/connection.js';

const SAME_MOMENT_MS = 250;
const all = new Set<() => void>();

/**
 * One request for several readers that ask at the same moment for the same reason (a frame, a reconnect). A read is
 * shared only while nothing new was heard since it began, so nobody is handed an answer older than the change that made
 * them ask. A good answer serves the readers of the same moment for {@link SAME_MOMENT_MS} more (each waits out its own
 * short delay). `fresh`: the caller just wrote something, so only a read that begins now will do.
 */
export function sharedRead<T>(read: () => Promise<T>): ((opts?: { fresh?: boolean }) => Promise<T>) & { /** The page changed what is read: the next reader asks again. */ forget: () => void } {
  let current: { heard: string; answer: Promise<T>; doneAt: number | null } | null = null;
  const forget = (): void => { current = null; };
  all.add(forget);
  return Object.assign(({ fresh = false }: { fresh?: boolean } = {}) => {
    const heard = `${framesHeard()}:${useConnectionStore.getState().epoch}`;
    if (!fresh && current !== null && current.heard === heard && (current.doneAt === null || Date.now() - current.doneAt < SAME_MOMENT_MS)) return current.answer;
    const mine: { heard: string; answer: Promise<T>; doneAt: number | null } = { heard, answer: read(), doneAt: null };
    current = mine;
    mine.answer.then(() => { mine.doneAt = Date.now(); }, () => { if (current === mine) current = null; });
    return mine.answer;
  }, { forget });
}

/** Tests: no answer is kept from one test to the next. */
export function forgetSharedReads(): void {
  for (const f of all) f();
}

/** `fn` over `items`, at most `limit` at a time, answers in order. */
export async function inBatches<A, B>(items: readonly A[], limit: number, fn: (item: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array<B>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) { const i = next; next += 1; out[i] = await fn(items[i]!); }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
