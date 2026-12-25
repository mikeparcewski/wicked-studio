// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error jsdom ships no types here (the vitest jsdom environment is built on it)
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildEditors } from '../scripts/build-editors.mjs';
import { hasPresentSignal } from '../scripts/check-deck-present-signal.mjs';

/**
 * W17 V3: the host hides its private panels only when the plugin SAYS it is presenting, so the BUILT wicked-deck bundle
 * (the file a package ships, not the source) must carry `ui.present`: on entering Present and on every way out. A
 * bundle without it hides nothing (an eligibility failure, not a runtime one). The bundle is built here from the
 * source in this tree, into a temp dir, then run in a page (jsdom) with the real handshake.
 */
const out = mkdtempSync(join(process.cwd(), 'tests', '.wicked-deck-present-'));
let html = '';
beforeAll(async () => {
  const written = await buildEditors(out, { version: '9.9.9' });
  html = readFileSync(join(written.find((w) => w.id === 'wicked-deck')!.dir, 'index.html'), 'utf8');
}, 180_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

const SLIDE = (id: string, n: string) => `<section data-slide-id="${id}" data-notes="${n}"><h1>Synthetic ${id}</h1></section>`;
const DECK = `<!doctype html><html><body>${SLIDE('a', 'private note A')}${SLIDE('b', 'private note B')}</body></html>`;

describe('the built wicked-deck bundle', () => {
  it('passes the eligibility guard; a bundle without the signal fails it', () => {
    expect(hasPresentSignal(html)).toBe(true);
    expect(hasPresentSignal(html.replace(/ui\.present/g, 'ui.pres3nt'))).toBe(false);
    expect(hasPresentSignal('<html>a v0.24.3-style bundle with ui.fullscreen and ui.status only</html>')).toBe(false);
  });

  it('checks its files when it is run from a folder with # in its name', () => {
    const dir = join(out, 'a#b');
    mkdirSync(dir);
    const script = join(dir, 'check.mjs');
    copyFileSync(join(process.cwd(), 'scripts', 'check-deck-present-signal.mjs'), script);
    const page = join(dir, 'index.html');
    writeFileSync(page, '<p>no signal</p>');
    expect(spawnSync(process.execPath, [script]).status).toBe(2);
    expect(spawnSync(process.execPath, [script, page]).status).toBe(1);
  });

  it('emits ui.present {on:true} on Present and {on:false} on Esc, on a host shrink, and again next cycle', async () => {
    const dom = new JSDOM(html, {
      runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
      // the page needs the platform's text codecs (a browser has them; a bare jsdom window does not)
      beforeParse(win: Record<string, unknown>) { win['TextEncoder'] = TextEncoder; win['TextDecoder'] = TextDecoder; },
    });
    const w = dom.window as unknown as Window & typeof globalThis;
    const ch = new MessageChannel();
    const seen: { type?: string; id?: string; payload?: Record<string, unknown> }[] = [];
    ch.port1.onmessage = (m: MessageEvent) => {
      const d = m.data as { type?: string; id?: string };
      seen.push(d);
      if (d.type === 'artifact.read') ch.port1.postMessage({ p: 'wicked.editor', v: 1, re: d.id, ok: true, payload: { version: 1, content: { type: 'html', html: DECK } } });
      else if (d.type === 'ui.fullscreen') ch.port1.postMessage({ p: 'wicked.editor', v: 1, re: d.id, ok: true, payload: { entered: true } });
    };
    const signals = (): unknown[] => seen.filter((m) => m.type === 'ui.present').map((m) => m.payload);
    const until = async (f: () => boolean): Promise<void> => { for (let i = 0; i < 200 && !f(); i += 1) await new Promise((r) => setTimeout(r, 25)); expect(f()).toBe(true); };
    const q = <T extends Element>(s: string): T => w.document.querySelector<T>(s)!;
    const hello = (size: string): void => {
      w.dispatchEvent(Object.assign(new w.Event('message'), {
        data: { p: 'wicked.editor', v: 1, type: 'host.hello', payload: { grants: ['artifact.read', 'artifact.write', 'selection.chip', 'ui.fullscreen'], size, theme: {} } },
        ports: [ch.port2],
      }));
    };
    hello('full');
    await until(() => w.document.querySelectorAll('[data-testid="deck-thumb"]').length === 2);
    expect(signals()).toEqual([]);
    q<HTMLButtonElement>('[data-testid="deck-present"]').click();
    await until(() => signals().length === 1);
    expect(signals()).toEqual([{ on: true }]);
    q<HTMLElement>('[data-testid="deck-editor"]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => signals().length === 2);
    expect(signals()).toEqual([{ on: true }, { on: false }]);
    // the host shrinking the editor while presenting (a card leaving full screen) is an exit too
    q<HTMLButtonElement>('[data-testid="deck-present"]').click();
    await until(() => signals().length === 3);
    ch.port1.postMessage({ p: 'wicked.editor', v: 1, type: 'host.size', payload: { size: 'pane' } });
    await until(() => signals().length === 4);
    expect(signals()).toEqual([{ on: true }, { on: false }, { on: true }, { on: false }]);
    ch.port1.close();
    w.close();
  }, 60_000);
});
