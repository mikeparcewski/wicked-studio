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
 *  - Read, then shown: `refresh` returns the function that puts its answer on screen. While the pointer is over the
 *    list, or the keyboard focus or a field being typed in is inside it, the answer waits (however late it arrives) and
 *    `waiting` says so (`WaitingUpdate` draws the button). It shows when they leave, or on `show`.
 *  - Nothing is lost quietly: a read that fails (a rejection, or `false`) keeps the rows and offers the same button to
 *    read again; an answer that lands during the page's own write is dropped and read again after it (`blocked`).
 */
export const REFRESH_AFTER_MS = 400;
/** A store with no list to draw a button on tries a failed read again by itself, these many times and no more. */
const RETRY_AFTER_MS = [5_000, 15_000, 45_000] as const;

/** What a refresh answers: how to show what it read, or `false` when it could not be read. */
type Answer = void | false | (() => void);

export interface SharedRefresh {
  /** Put on the list's container: what the pointer and the focus are checked against. */
  ref: (el: HTMLElement | null) => void;
  /** A newer answer is waiting for the pointer or the focus to leave the list, or a read failed. */
  waiting: boolean;
  /** Show it now (or read again). */
  show: () => void;
  /** The page is reading the WHOLE list itself, starting now: everything heard so far is in that read, and a read
   *  already on its way is older. Never call it for a write that updates one row: use `reread`. */
  covered: () => void;
  /** The page changed one record: read the whole list again, whatever is on its way is older. Shown at once. */
  reread: () => void;
  /** Whether a change was heard that is not on screen yet. */
  pending: () => boolean;
}

const TYPED = 'textarea, select, iframe, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"])';

function heldByFocus(list: HTMLElement): boolean {
  const at = document.activeElement;
  if (at === null || at === list || !list.contains(at)) return false;
  if (at.matches(TYPED)) return true;
  // A control reached by keyboard: its row must not move from under it. (A mouse click leaves focus behind; the pointer answers for that.)
  try { return at.matches(':focus-visible'); } catch { return false; }
}

export function useSharedRefresh(
  wants: (event: CoreEvent) => boolean,
  refresh: () => Answer | Promise<Answer>,
  { enabled = true, afterMs = REFRESH_AFTER_MS, reconnect = true, blocked = false, retry = false }: {
    enabled?: boolean; afterMs?: number; reconnect?: boolean;
    /** The page's own write is under way: no answer from before it ends is shown. */
    blocked?: boolean;
    /** Try a failed read again (for a store, which has no button). */
    retry?: boolean;
  } = {},
): SharedRefresh {
  const [waiting, setWaiting] = useState(false);
  const now = useRef({ wants, refresh, enabled, afterMs, reconnect, blocked, retry });
  now.current = { wants, refresh, enabled, afterMs, reconnect, blocked, retry };

  const machine = useMemo(() => {
    let live = false;
    let dirty = false;
    let running = false;
    let failed = false;
    let forced = false;
    let tries = 0;
    /** Bumped when the page reads or writes itself: an answer begun before that is not shown. */
    let turn = 0;
    let result: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let list: HTMLElement | null = null;
    let over = false;
    let said = false;
    const say = (): void => { const v = result !== null || failed; if (said !== v) { said = v; if (live) setWaiting(v); } };
    const inUse = (): boolean => list !== null && (over || heldByFocus(list));
    const stopTimer = (): void => { if (timer !== null) { clearTimeout(timer); timer = null; } };
    const settle = (mine: number, answer: Answer): void => {
      running = false;
      if (!live) return;
      if (mine === turn) {
        if (now.current.blocked) dirty = true;
        else if (answer === false) {
          failed = true;
          const wait = now.current.retry ? RETRY_AFTER_MS[tries] : undefined;
          if (wait !== undefined) { tries += 1; dirty = true; stopTimer(); timer = setTimeout(() => { timer = null; read(); }, wait); }
        } else {
          tries = 0;
          failed = false;
          if (typeof answer !== 'function') result = null;
          else if (inUse() && !forced) result = answer;
          else { result = null; answer(); }
          forced = false;
        }
      }
      say();
      arm();
    };
    const read = (): void => {
      if (!live || !dirty || running || !now.current.enabled || now.current.blocked) return;
      stopTimer();
      dirty = false;
      running = true;
      const mine = turn;
      void Promise.resolve().then(() => now.current.refresh()).then((a) => settle(mine, a), () => settle(mine, false));
    };
    const arm = (): void => {
      if (!live || !dirty || running || timer !== null || !now.current.enabled || now.current.blocked) return;
      timer = setTimeout(() => { timer = null; read(); }, now.current.afterMs);
    };
    const put = (): void => { const r = result; result = null; say(); r?.(); };
    /** The pointer or the focus left: what was waiting may be shown. */
    const release = (): void => { setTimeout(() => { if (live && result !== null && !inUse() && !now.current.blocked) put(); }, 0); };
    const enter = (e: Event): void => { if ((e as PointerEvent).pointerType !== 'touch') over = true; };
    const leave = (): void => { over = false; release(); };
    /** Forget what was read before this moment. */
    const restart = (): void => { turn += 1; result = null; failed = false; stopTimer(); say(); };
    return {
      note: () => { dirty = true; if (failed) { failed = false; tries = 0; stopTimer(); say(); } arm(); },
      show: () => { if (result !== null) put(); else { failed = false; dirty = true; forced = true; say(); read(); } },
      covered: () => { restart(); dirty = false; },
      reread: () => { restart(); dirty = true; forced = true; arm(); },
      pending: () => dirty || running || result !== null || failed,
      /** `enabled` or `blocked` changed: what was held may be out of date, so it is read again rather than shown. */
      changed: () => {
        if ((!now.current.enabled || now.current.blocked) && result !== null) { result = null; dirty = true; say(); }
        if (!now.current.enabled) stopTimer();
        arm();
      },
      start: () => { live = true; arm(); },
      stop: () => { live = false; stopTimer(); },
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
  useEffect(() => { machine.changed(); }, [enabled, blocked, machine]);

  const ref = useCallback((el: HTMLElement | null) => machine.attach(el), [machine]);
  return { ref, waiting, show: machine.show, covered: machine.covered, reread: machine.reread, pending: machine.pending };
}
