import { useEffect, type RefObject } from 'react';
import { needRunId } from '../board/deskModel.js';
import type { NeedRow } from '../board/needsYou.js';
import { useConnectionStore } from '../store/connection.js';
import { hydrateRunsOnDemand } from './useRuns.js';

/** A surface that shows or acts on these runs asks for their gate and question (once connected; no read offline). */
export function useHydrateRuns(ids: readonly string[]): void {
  const connected = useConnectionStore((s) => s.status === 'connected');
  const key = ids.join('\n');
  useEffect(() => {
    if (connected && ids.length > 0) void hydrateRunsOnDemand(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the ids' identity
  }, [connected, key]);
}

/** The queue's rendered rows (`queue.entries`) ask for their runs as they scroll into view (every rendered row at
 *  once where the browser has no IntersectionObserver). Rows the queue pages or folds away are not rendered. */
export function useHydrateVisibleRows(root: RefObject<HTMLElement | null>, entries: ReadonlyArray<{ row: NeedRow }>): void {
  useHydrateVisible(root, entries.map(({ row }) => ({ key: row.key, runId: needRunId(row) })));
}

/** The same for any list whose rows carry `data-queue-item` (the ranked Needs you list). */
export function useHydrateVisible(root: RefObject<HTMLElement | null>, items: ReadonlyArray<{ key: string; runId: string | null }>): void {
  const connected = useConnectionStore((s) => s.status === 'connected');
  const sig = items.map((r) => r.key).join('\n');
  useEffect(() => {
    const el = root.current;
    if (!connected || el === null) return undefined;
    const byKey = new Map(items.map((r) => [r.key, r.runId]));
    const idOf = (n: Element): string | null => byKey.get(n.getAttribute('data-queue-item') ?? '') ?? null;
    const nodes = [...el.querySelectorAll('[data-queue-item]')];
    const ask = (found: Array<string | null>): void => {
      const ids = found.filter((id): id is string => id !== null);
      if (ids.length > 0) void hydrateRunsOnDemand(ids);
    };
    if (typeof IntersectionObserver !== 'function') { ask(nodes.map(idOf)); return undefined; }
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      const shown = entries.filter((e) => e.isIntersecting && !seen.has(e.target));
      for (const e of shown) { seen.add(e.target); io.unobserve(e.target); }
      ask(shown.map((e) => idOf(e.target)));
    });
    for (const n of nodes) io.observe(n);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` is the rows' identity
  }, [connected, sig, root]);
}
