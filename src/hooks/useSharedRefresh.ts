import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CoreEvent } from '../api/types.js';
import { useConnectionStore } from '../store/connection.js';
import { subscribeCoreEvents } from './eventTap.js';

/**
 * One visible list kept up to date with the team, without a reload: read it again when a frame says it changed, and
 * after the live connection comes back (`/ws` replays nothing).
 *
 *  - Coalesced: the first change arms one read {@link REFRESH_AFTER_MS} later; changes in between join it. One read at
 *    a time; a change that lands during a read asks for one more after it. No timer runs while nothing changes.
 *  - It never moves a list under the pointer, and never takes away what someone is typing: while the pointer is over
 *    the list, or a field or an editor inside it has the focus, the read waits, and `waiting` says so
 *    (`WaitingUpdate` draws the button). It runs when the pointer or the focus leaves, or on `show`.
 *  - The caller's `refresh` keeps the rows it has until the new ones land, and keeps them when the read fails.
 */
export const REFRESH_AFTER_MS = 400;

export interface SharedRefresh {
  /** Put on the list's container: what the pointer and the focus are checked against. */
  ref: (el: HTMLElement | null) => void;
  /** A change is waiting for the pointer or the focus to leave the list. */
  waiting: boolean;
  /** Read it now. */
  show: () => void;
  /** The page is reading the list itself (after its own change): everything heard so far is in that read. */
  covered: () => void;
}

const TYPED = 'textarea, select, iframe, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"])';

export function useSharedRefresh(
  wants: (event: CoreEvent) => boolean,
  refresh: () => unknown,
  { enabled = true, afterMs = REFRESH_AFTER_MS, reconnect = true }: { enabled?: boolean; afterMs?: number; reconnect?: boolean } = {},
): SharedRefresh {
  const [waiting, setWaiting] = useState(false);
  const now = useRef({ wants, refresh, enabled, afterMs, reconnect });
  now.current = { wants, refresh, enabled, afterMs, reconnect };

  const machine = useMemo(() => {
    let live = false;
    let dirty = false;
    let running = false;
    let held = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let list: HTMLElement | null = null;
    let over = false;
    const hold = (v: boolean): void => { if (held !== v) { held = v; if (live) setWaiting(v); } };
    const inUse = (): boolean => {
      if (list === null) return false;
      const at = document.activeElement;
      return over || (at !== null && list.contains(at) && at.matches(TYPED));
    };
    const run = (forced: boolean): void => {
      if (!live || !dirty || running || !now.current.enabled) return;
      if (!forced && inUse()) { hold(true); return; }
      hold(false);
      dirty = false;
      running = true;
      void Promise.resolve().then(() => now.current.refresh()).catch(() => undefined).finally(() => { running = false; arm(); });
    };
    const arm = (): void => {
      if (!live || !dirty || running || held || timer !== null || !now.current.enabled) return;
      timer = setTimeout(() => { timer = null; run(false); }, now.current.afterMs);
    };
    const note = (): void => { dirty = true; arm(); };
    /** The pointer or the focus left: what was waiting may land. */
    const release = (): void => { setTimeout(() => { if (held && !inUse()) { hold(false); arm(); } }, 0); };
    const enter = (e: Event): void => { if ((e as PointerEvent).pointerType !== 'touch') over = true; };
    const leave = (): void => { over = false; release(); };
    return {
      note,
      arm,
      show: () => run(true),
      covered: () => {
        dirty = false;
        if (timer !== null) { clearTimeout(timer); timer = null; }
        hold(false);
      },
      start: () => { live = true; },
      stop: () => { live = false; if (timer !== null) { clearTimeout(timer); timer = null; } },
      attach: (el: HTMLElement | null) => {
        if (list === el) return;
        list?.removeEventListener('pointerenter', enter);
        list?.removeEventListener('pointerleave', leave);
        list?.removeEventListener('focusout', release);
        list = el;
        over = false;
        el?.addEventListener('pointerenter', enter);
        el?.addEventListener('pointerleave', leave);
        el?.addEventListener('focusout', release);
        if (el === null) release();
      },
    };
  }, []);

  useEffect(() => {
    machine.start();
    const frames = subscribeCoreEvents((e) => { if (now.current.wants(e)) machine.note(); });
    const connection = useConnectionStore.subscribe((s, before) => { if (s.epoch !== before.epoch && now.current.reconnect) machine.note(); });
    return () => { frames(); connection(); machine.stop(); };
  }, [machine]);
  // A change heard while the list was off screen is read when it is shown again.
  useEffect(() => { if (enabled) machine.arm(); }, [enabled, machine]);

  const ref = useCallback((el: HTMLElement | null) => machine.attach(el), [machine]);
  return { ref, waiting, show: machine.show, covered: machine.covered };
}
