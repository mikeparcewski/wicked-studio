import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * A conversation opens at its newest message and follows it, unless the reader went back to an earlier line: then
 * that line stays. A folded or hidden panel has no scroll range, so the place is taken once it is in view. `mark`
 * changes when the conversation does.
 */
export function useNewestInView(thread: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>, visible: boolean, mark: string): void {
  const readingAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = thread.current;
    if (!visible || !el) return;
    const remember = (): void => {
      if (el.clientHeight === 0) return;
      readingAt.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 2 ? null : el.scrollTop;
    };
    const position = (): void => {
      if (el.clientHeight > 0) el.scrollTop = readingAt.current ?? el.scrollHeight;
    };
    position();
    el.addEventListener('scroll', remember);
    // The composer, a late reply or a change in orientation can
    // change the visible range after the panel opens.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(el);
    if (content.current) observer?.observe(content.current);
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', remember);
    };
  }, [thread, content, visible, mark]);
}
