import { beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * W17: Present is the deck plugin's own state, so it must SAY so — `ui.present {on}` — when it begins and when it ends by
 * any path (Esc, the host shrinking it, a repeated start), so the host can keep its private panels (speaker notes) off
 * the shared screen. Synthetic deck only. Same harness as wickedDeckPlugin.test.ts (the plugin is a page script).
 */

const env = (type: string, payload: unknown) => ({ p: 'wicked.editor', v: 1, type, payload });
const SLIDE = (id: string, notes: string) => `<section data-slide-id="${id}" data-notes="${notes}"><h1>Synthetic ${id}</h1></section>`;
const DECK = `<!doctype html><html><body>${SLIDE('a', 'private note A')}${SLIDE('b', 'private note B')}</body></html>`;

const ch = new MessageChannel();
const seen: { type?: string; id?: string; payload?: Record<string, unknown> }[] = [];
ch.port1.onmessage = (m: MessageEvent) => {
  const d = m.data as { type?: string; id?: string; payload?: Record<string, unknown> };
  seen.push(d);
  if (d.type === 'artifact.read') ch.port1.postMessage({ p: 'wicked.editor', v: 1, re: d.id, ok: true, payload: { version: 1, content: { type: 'html', html: DECK } } });
  else if (d.type === 'ui.fullscreen') ch.port1.postMessage({ p: 'wicked.editor', v: 1, re: d.id, ok: true, payload: { entered: true } });
};
const signals = (): unknown[] => seen.filter((m) => m.type === 'ui.present').map((m) => m.payload);
const deck = (): HTMLElement => document.querySelector<HTMLElement>('[data-testid="deck-editor"]')!;
const key = (k: string): void => { deck().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };
const present = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('[data-testid="deck-present"]')!;
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

beforeAll(async () => {
  const ready = new Promise<void>((resolve) => {
    window.addEventListener('message', (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === 'plugin.ready') resolve(); });
  });
  await import('../src/plugins/wicked-deck/plugin.js');
  await ready;
  window.dispatchEvent(Object.assign(new Event('message'), {
    data: env('host.hello', { grants: ['artifact.read', 'artifact.write', 'selection.chip', 'ui.fullscreen'], size: 'full', theme: {} }),
    ports: [ch.port2],
  }));
  await vi.waitFor(() => expect(document.querySelectorAll('[data-testid="deck-thumb"]').length).toBe(2));
}, 15_000);

describe('wicked-deck says when it is presenting', () => {
  it('says nothing until Present, then {on:true} once, before it asks for the host full screen', async () => {
    await settle();
    expect(signals()).toEqual([]);
    present().click();
    await vi.waitFor(() => expect(deck().dataset['present']).toBe('true'));
    await vi.waitFor(() => expect(signals()).toEqual([{ on: true }]));
    expect(seen.findIndex((m) => m.type === 'ui.present')).toBeLessThan(seen.findIndex((m) => m.type === 'ui.fullscreen'));
  });
  it('Esc leaves Present and says {on:false}; the next cycle says it again', async () => {
    key('Escape');
    expect(deck().dataset['present']).toBe('false');
    await vi.waitFor(() => expect(signals()).toEqual([{ on: true }, { on: false }]));
    present().click();
    await vi.waitFor(() => expect(deck().dataset['present']).toBe('true'));
    key('Escape');
    await vi.waitFor(() => expect(signals()).toEqual([{ on: true }, { on: false }, { on: true }, { on: false }]));
  });
  it('the host shrinking the editor while presenting also says {on:false}', async () => {
    present().click();
    await vi.waitFor(() => expect(deck().dataset['present']).toBe('true'));
    ch.port1.postMessage(env('host.size', { size: 'pane' }));
    await vi.waitFor(() => expect(deck().dataset['present']).toBe('false'));
    await vi.waitFor(() => expect(signals()).toHaveLength(6));
    expect(signals().at(-1)).toEqual({ on: false });
  });
});
