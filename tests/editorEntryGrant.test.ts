// crew#2213: a signed-in (team) page loads an editor's iframe from a one-minute grant URL, never from a URL that
// needs a header the browser cannot send, and never with the bearer in it. Auth off attaches the plain URL at once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAuthToken, setAuthToken } from '../src/api/authToken.js';
import { entryUrlFor } from '../src/editors/entryGrant.js';
import { EditorHost } from '../src/editors/host.js';
import { bundleUrl } from '../src/editors/model.js';

const SHA = 'a'.repeat(64);
const BASE = `${window.location.origin}/api/v1`;
const ENTRY = bundleUrl(BASE, 'wicked-doc', '0.6.0', SHA);
const GRANTED = `/api/v1/editors/wicked-doc/0.6.0/entry?sha=${SHA}&grant=abc.def`;

afterEach(() => { clearAuthToken(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('entryUrlFor', () => {
  it('auth off (no held token): the URL as given, no request made', async () => {
    const f = vi.spyOn(window, 'fetch');
    expect(await entryUrlFor(ENTRY)).toBe(ENTRY);
    expect(f).not.toHaveBeenCalled();
  });

  it('signed in: asks the daemon for a grant for this editor and sha, and returns the grant URL (no bearer in it)', async () => {
    setAuthToken('secret-token-value');
    const f = vi.spyOn(window, 'fetch').mockResolvedValue(reply(200, { url: GRANTED }));
    const url = await entryUrlFor(ENTRY);
    expect(url).toBe(`${window.location.origin}${GRANTED}`);
    expect(url).not.toContain('secret-token-value');
    const [target, init] = f.mock.calls[0]!;
    expect(String(target)).toBe(`${BASE}/editors/wicked-doc/0.6.0/entry-grant`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ sha: SHA });
  });

  it('falls back to the plain URL when the daemon has no grant route, refuses, or fails; never follows a reply that names another place', async () => {
    setAuthToken('t');
    for (const r of [reply(404, { error: 'no' }), reply(401, {}), reply(200, { nope: 1 }), reply(200, { url: 'https://evil.example/api/v1/editors/wicked-doc/0.6.0/entry?grant=x' }), reply(200, { url: '/api/v1/editors/other/0.6.0/entry?grant=x' })]) {
      vi.spyOn(window, 'fetch').mockResolvedValueOnce(r);
      expect(await entryUrlFor(ENTRY)).toBe(ENTRY);
    }
    vi.spyOn(window, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await entryUrlFor(ENTRY)).toBe(ENTRY);
  });

  it('a URL that is not an editor entry (a blob URL) is left alone', async () => {
    setAuthToken('t');
    const f = vi.spyOn(window, 'fetch');
    expect(await entryUrlFor('blob:http://localhost/abc')).toBe('blob:http://localhost/abc');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('EditorHost.mount', () => {
  const host = (container: HTMLElement) => new EditorHost({ container, src: ENTRY, editor: 'wicked-doc', version: '0.6.0', name: 'Doc', title: 'Doc', size: 'inline', surface: 'card', grants: [], theme: {}, prefs: { reducedMotion: false, techDetails: false, locale: 'en' }, firstParty: true, adapter: {} as never, ui: { log: () => undefined, torn: () => undefined } as never } as never);

  it('auth off: the frame is attached at once with the plain entry URL', () => {
    const c = document.createElement('div'); document.body.appendChild(c);
    const h = host(c); h.mount();
    expect(c.querySelector('iframe')?.getAttribute('src')).toBe(ENTRY);
    h.teardown('done');
  });

  it('signed in: the frame loads the grant URL; a torn-down host never attaches a late frame', async () => {
    setAuthToken('t');
    vi.spyOn(window, 'fetch').mockResolvedValue(reply(200, { url: GRANTED }));
    const c = document.createElement('div'); document.body.appendChild(c);
    const h = host(c); h.mount();
    await vi.waitFor(() => expect(c.querySelector('iframe')?.getAttribute('src')).toBe(`${window.location.origin}${GRANTED}`));
    h.teardown('done');
    const c2 = document.createElement('div'); document.body.appendChild(c2);
    const h2 = host(c2); h2.mount(); h2.teardown('closed early');
    await new Promise((r) => setTimeout(r, 20));
    expect(c2.querySelector('iframe')).toBeNull();
  });
});
