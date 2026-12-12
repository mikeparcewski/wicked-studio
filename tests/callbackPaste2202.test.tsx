/**
 * wicked-core#2202 PR2: a HOST sign-in's browser login ends on a localhost page (codex, pi, opencode) that loads only on
 * the daemon's own computer. When studio runs elsewhere, the person pastes that page's address into the sign-in window
 * and crew replays it to the CLI's listener on the daemon host (`POST /seats/:cli/login-callback`).
 *
 * `fetch` is a stub crew answering the real client's request, so the URL, method and body studio sends are under test.
 * The address is the shape codex's redirect_uri gives it; the code and state are made-up values.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CallbackPaste, callbackPasteNote } from '../src/components/agents/containerSignIn.js';
import { ApiError } from '../src/api/errors.js';

const ADDRESS = 'http://localhost:1455/auth/callback?code=ac_SECRETCODE0123456789&scope=openid+profile+email+offline_access&state=st_0123456789abcdef';

let answer: { status: number; body: unknown };
let calls: { method: string; path: string; body: unknown }[];

beforeEach(() => {
  answer = { status: 200, body: { delivered: true, status: 302 } };
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://127.0.0.1:7701');
    calls.push({ method: init?.method ?? 'GET', path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const field = (): HTMLInputElement => screen.getByTestId('agents-login-callback-url') as HTMLInputElement;
const sendButton = (): HTMLButtonElement => screen.getByTestId('agents-login-callback-send') as HTMLButtonElement;

describe('pasting a host sign-in’s browser address back (wicked-core#2202)', () => {
  it('sends the address once to the seat’s login-callback route, clears the field, and says it was sent', async () => {
    render(<CallbackPaste cli="codex" name="Codex" />);
    expect(screen.getByLabelText('Browser page didn’t load? Paste its address here')).toBe(field());
    expect(sendButton().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: `  ${ADDRESS}  ` } });
    expect(sendButton().disabled).toBe(false);
    fireEvent.click(sendButton());
    // The address holds a one-time code: it leaves the field as soon as it is sent.
    expect(field().value).toBe('');
    await waitFor(() => expect(screen.getByTestId('agents-login-callback-note').textContent).toBe('Sent to Codex’s sign-in. Watch its terminal: it finishes there.'));
    expect(calls).toEqual([{ method: 'POST', path: '/api/v1/seats/codex/login-callback', body: { url: ADDRESS } }]);
    expect(screen.getByTestId('agents-login-callback-note').className).not.toContain('fail');
  });

  it('shows crew’s reason when the address is refused, and never puts the address back', async () => {
    answer = { status: 400, body: { error: 'That is not codex\'s sign-in address (it must be on localhost).' } };
    render(<CallbackPaste cli="codex" name="Codex" />);
    fireEvent.change(field(), { target: { value: ADDRESS } });
    fireEvent.submit(field().form!);
    const note = await screen.findByTestId('agents-login-callback-note');
    expect(note.textContent).toContain('That is not codex\'s sign-in address (it must be on localhost).');
    expect(note.className).toContain('wk-agents-link-note--fail');
    expect(field().value).toBe('');
    expect(document.body.textContent).not.toContain('SECRETCODE');
    // Typing a new address clears the old reason.
    fireEvent.change(field(), { target: { value: 'h' } });
    expect(screen.queryByTestId('agents-login-callback-note')).toBeNull();
  });

  it('an earlier send’s answer never annotates an address typed after it (codex r1)', async () => {
    let release!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { release = r; })));
    render(<CallbackPaste cli="codex" name="Codex" />);
    fireEvent.change(field(), { target: { value: 'http://localhost:9/x?y=1' } });
    fireEvent.click(sendButton());
    fireEvent.change(field(), { target: { value: ADDRESS } });
    release(new Response(JSON.stringify({ error: 'That is not codex\'s sign-in address.' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
    await waitFor(() => expect(sendButton().textContent).toBe('Send'));
    expect(screen.queryByTestId('agents-login-callback-note')).toBeNull();
    expect(field().value).toBe(ADDRESS);
  });

  it('an empty paste sends nothing', () => {
    render(<CallbackPaste cli="codex" name="Codex" />);
    fireEvent.change(field(), { target: { value: '   ' } });
    fireEvent.submit(field().form!);
    expect(calls).toEqual([]);
  });

  it('an older crew without the route says to update it, not a bare refusal', () => {
    const old = new ApiError(404, 'Route POST:/api/v1/seats/codex/login-callback not found', { error: 'Route POST:/api/v1/seats/codex/login-callback not found' });
    expect(callbackPasteNote('Codex', old)).toEqual({ ok: false, text: 'This daemon cannot take a pasted address yet. Update wicked-crew, or open studio on the daemon’s own computer.' });
    // crew's own 404 (no host sign-in for that seat) keeps crew's words.
    const own = new ApiError(404, 'no host sign-in for seat: claude');
    expect(callbackPasteNote('Claude Code', own).text).toContain('no host sign-in for seat: claude');
    expect(callbackPasteNote('Codex', new ApiError(409, 'codex\'s sign-in is not open. Start it again, then paste the address.')).text)
      .toContain('Start it again, then paste the address.');
  });
});
