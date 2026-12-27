import { controls, parts, type UsageCatalog } from './catalog.js';
import type { StudioUsageEvent, StudioUsageBatch } from './types.js';

export const PREFERENCE = 'wicked.studio.usage';
export const CHANGED = 'studio-usage-change';
const ENDPOINT = '/api/v1/insights/usage';
const DIALOG = '[data-testid="palette-row"],[data-testid="search-tabs"],[data-testid="palette-input"]';
const SELECTOR = '[data-testid],[data-studio-part]';
const CONTROL = 'a[href],button,summary,input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[contenteditable=true]';
type Entry = Extract<StudioUsageEvent, { kind: 'view' }>['entry'];
export type Visit = { view: string; redirect?: boolean };

export function privacySignal(): boolean {
  return navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}
// With accounts on, the choice belongs to the person who made it: the next person to sign in here starts with it off.
let person: string | null = null;
export function setUsagePerson(id: string | null): void {
  person = id;
  window.dispatchEvent(new Event(CHANGED));
}
const choice = (): string => person === null ? 'on' : 'on:' + person;
// Turned off here, although the browser could not save that.
let held = false;
/** Somebody turned counting on in this browser. Who, and whether they may, is still to be read. */
export function turnedOnHere(): boolean {
  try { return !held && !privacySignal() && (localStorage.getItem(PREFERENCE) ?? '').startsWith('on'); }
  catch { return false; }
}
export function allowedHere(): boolean {
  try { return !held && !privacySignal() && localStorage.getItem(PREFERENCE) === choice(); }
  catch { return false; }
}
export function setAllowed(enabled: boolean): boolean {
  let saved = true;
  try { localStorage.setItem(PREFERENCE, enabled ? choice() : 'off'); }
  catch { saved = false; }
  // Off always takes effect. On needs a saved choice.
  held = !enabled && !saved;
  window.dispatchEvent(new Event(CHANGED));
  return saved;
}

/** Only the browser performing the test marks it automated. No attempt to identify a person. */
export function trafficGroup(): StudioUsageBatch['traffic'] {
  return navigator.webdriver ? 'automated' : 'browser';
}

export function usageAction(path: string, method?: string): string | null {
  if (method !== 'POST') return null;
  if (path === '/chats') return 'start-conversation';
  if (path === '/projects') return 'create-project';
  if (/^\/repos\/[^/]+\/onboard$/u.test(path)) return 'index-repository';
  if (path === '/runs') return 'start-job';
  if (path === '/repos') return 'add-repository';
  if (/^\/runs\/[^/]+\/gate$/u.test(path)) return 'gate';
  if (/^\/runs\/[^/]+\/resume$/u.test(path)) return 'resume';
  if (/^\/chats\/[^/]+\/proposals\/[^/]+$/u.test(path)) return 'decide-proposal';
  if (/^\/chats\/[^/]+\/proposals$/u.test(path)) return 'propose-job';
  if (/^\/chats\/[^/]+\/messages$/u.test(path)) return 'message';
  if (/^\/chats\/[^/]+\/seats$/u.test(path)) return 'change-helper';
  if (/^\/chats\/[^/]+\/attachments$/u.test(path)) return 'attach';
  return null;
}

let current: { view: string; send: (e: StudioUsageEvent) => void } | null = null;
export function observeRequest(path: string, method?: string): ((ok: boolean) => void) | null {
  const owner = current;
  if (!owner) return null;
  const action = usageAction(path, method);
  if (!action) return null;
  return (ok) => owner.send({ kind: ok ? 'accepted' : 'failed', action, view: owner.view });
}

export function componentKeys(node: Element, catalog: UsageCatalog): string[] {
  const part = node.getAttribute('data-studio-part');
  const id = node.getAttribute('data-testid') ?? '';
  const result: string[] = [];
  if (part && parts.includes(part)) result.push(part);
  if (Object.hasOwn(catalog.selectors, id)) result.push(catalog.selectors[id]!);
  if (Object.hasOwn(controls, id)) result.push(controls[id]!);
  return result;
}

/** One exposure and at most one use of a component per visit, regardless of list length.
 * An actual activation implies exposure, even for keyboard users and short-lived menus. */
export function observeComponents(root: HTMLElement, catalog: UsageCatalog, signal: (key: string, used: boolean) => void): () => void {
  const visible = new Set<string>();
  const activated = new Set<string>();
  const count = (node: Element, used: boolean): void => {
    for (const key of componentKeys(node, catalog)) {
      if (!visible.has(key)) { visible.add(key); signal(key, false); }
      if (used && !activated.has(key)) { activated.add(key); signal(key, true); }
    }
  };
  const io = new IntersectionObserver((entries) => {
    if (document.hidden) return;
    for (const item of entries) {
      if (!item.isIntersecting || item.intersectionRect.width <= 0 || item.intersectionRect.height <= 0) continue;
      const el = item.target;
      if (!el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible' || style.opacity === '0') continue;
      count(el, false);
      io.unobserve(el);
    }
  });
  const register = (el: Element): void => {
    if (!document.hidden && componentKeys(el, catalog).some(k => !visible.has(k))) io.observe(el);
  };
  const scan = (el: Element, add: boolean): void => {
    const visit = add ? register : (e: Element): void => io.unobserve(e);
    if (el.matches(SELECTOR)) visit(el);
    el.querySelectorAll(SELECTOR).forEach(visit);
  };
  const mo = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes' && change.target instanceof Element) register(change.target);
      for (const n of change.removedNodes) if (n instanceof Element) scan(n, false);
      for (const n of change.addedNodes) if (n instanceof Element) scan(n, true);
    }
  });
  const refresh = (): void => {
    io.disconnect();
    if (!document.hidden) scan(root, true);
  };
  const use = (event: Event): void => {
    if (document.hidden || !(event.target instanceof Element)) return;
    const target = event.target.closest(CONTROL);
    if (!target || target.closest('[inert],[disabled],[aria-disabled="true"]')) return;
    // A focus click in an empty input isn't use. Count the first change.
    if (event.type === 'click' && target.matches('input:not([type=button]):not([type=submit]),textarea,select,[contenteditable=true]')) return;
    for (let el = target.closest(SELECTOR); el; el = el.parentElement?.closest(SELECTOR) ?? null) count(el, true);
  };
  refresh();
  mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid', 'data-studio-part'] });
  document.addEventListener('visibilitychange', refresh);
  for (const event of ['click', 'change', 'input', 'submit']) root.addEventListener(event, use, true);
  return () => {
    io.disconnect();
    mo.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    for (const event of ['click', 'change', 'input', 'submit']) root.removeEventListener(event, use, true);
  };
}

const flights = new Set<Promise<void>>();
let drain = (): void => {};
export async function flushUsage(): Promise<void> {
  drain();
  await Promise.allSettled([...flights]);
}

// Same-origin only. Firefox and WebKit lose Origin on a no-referrer POST.
// strict-origin preserves the daemon's guard without exposing the page path,
// query or fragment. No persisted queue or browser identifier.
export function usageCollector(catalog: UsageCatalog, waitForSupport = false, refused?: () => void) {
  let sending = new AbortController();
  let confirmed = !waitForSupport;
  const queue: StudioUsageEvent[] = [];
  let stopped = false;
  let timer: number | undefined;
  let previous: string | undefined;
  let source: Entry = 'direct';
  let selectedAt = 0;
  let stop: (() => void) | undefined;
  const flush = (): void => {
    window.clearTimeout(timer);
    timer = undefined;
    if (!confirmed) return;
    if (!allowedHere()) queue.length = 0;
    while (queue.length) {
      const data: StudioUsageBatch = { traffic: trafficGroup(), events: queue.splice(0, 96) };
      const flight = fetch(ENDPOINT, { method: 'POST', body: JSON.stringify(data), mode: 'same-origin',
        referrerPolicy: 'strict-origin', keepalive: true, signal: sending.signal, headers: { 'Content-Type': 'application/json' } })
        .then((res) => { if (res.status === 401 || res.status === 403) { halt(); refused?.(); } }, () => {}).finally(() => { flights.delete(flight); });
      flights.add(flight);
    }
  };
  drain = flush;
  // Turned off, or refused by crew: forget what waits, break off what is on its way and stop watching the page.
  const halt = (): void => {
    window.clearTimeout(timer);
    timer = undefined;
    queue.length = 0;
    sending.abort();
    sending = new AbortController();
    stop?.();
    stop = undefined;
    current = null;
  };
  const changed = (): void => { if (!allowedHere()) halt(); };
  const send = (e: StudioUsageEvent): void => {
    if (stopped || !allowedHere()) return;
    // While health is pending keep a bounded, in-memory set of product
    // events. No request may leave this browser until support is confirmed.
    if (!confirmed && queue.length >= 384) return;
    queue.push(e);
    if (!confirmed) return;
    if (queue.length >= 96) flush();
    else timer ??= window.setTimeout(flush, 620);
  };
  const select = (event: Event): void => {
    if (!(event.target instanceof Element)) return;
    const el = event.target;
    source = el.closest('[data-testid="rail-session"],[data-testid="rail-recent"]') ? 'recents'
      : el.closest('[data-testid="session-rail"],[data-testid="rail-nav"]') ? 'sidebar'
        : el.closest(DIALOG) ? 'search' : 'internal';
    selectedAt = Date.now();
  };
  const back = (): void => { source = 'history'; selectedAt = Date.now(); };
  const hide = (): void => { if (document.hidden) flush(); };
  window.addEventListener('popstate', back, true);
  window.addEventListener('click', select, true);
  window.addEventListener('pagehide', flush);
  window.addEventListener(CHANGED, changed);
  window.addEventListener('storage', changed);
  document.addEventListener('visibilitychange', hide);
  return {
    confirm() {
      if (stopped || confirmed) return;
      confirmed = true;
      if (queue.length) timer = window.setTimeout(flush, 620);
    },
    enter({ view, redirect }: Visit) {
      stop?.();
      current = null;
      if (!allowedHere() || !catalog.views.includes(view)) return;
      if (redirect) {
        send({ kind: 'redirect', view });
        source = 'redirect';
        selectedAt = Date.now();
        return;
      }
      const entry = previous === undefined && source !== 'redirect' ? 'direct' : Date.now() - selectedAt > 1800 ? 'internal' : source;
      send({ kind: 'view', view, entry, ...(previous ? { previous } : {}) });
      previous = view;
      source = 'internal';
      current = { view, send };
      if (typeof IntersectionObserver === 'function') {
        stop = observeComponents(document.body, catalog, (component, used) =>
          send({ kind: used ? 'used' : 'shown', view, component }));
      }
    },
    dispose() {
      stop?.();
      stopped = true;
      if (!confirmed) queue.length = 0;
      current = null;
      drain = () => {};
      window.removeEventListener('popstate', back, true);
      window.removeEventListener('click', select, true);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener(CHANGED, changed);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', hide);
      flush();
    },
  };
}
