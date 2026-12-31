/**
 * studio#1362: the sign-in window shows the helper's sign-in link OUTSIDE its terminal, as a real link with a Copy
 * button. In the terminal, claude's setup-token holds the mouse (mouse reporting on), so a click or drag there may
 * never reach the link; the box above it is a plain page link the person can click, drag, select and copy.
 *
 * Real shape: the screen is a REAL xterm buffer (not opened: parsing needs no layout), fed claude's setup-token screen
 * the way its Ink UI writes it (mouse reporting on, the link wrapped by claude at the width). The link is claude's
 * OAuth authorize address in its public shape (client id, PKCE challenge and state are made-up values).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Terminal as XTerm } from '@xterm/xterm';
import { CELL_CHARS_MAX, findUrls, isWholeSignIn, LINK_ROWS_MAX, linksAt, OVER_CAP, readRow, signInLinks, signInTarget, urlsIn, type TermRow } from '../src/board/terminalLinks.js';
import { linkCopyNote, SignInLink } from '../src/components/agents/containerSignIn.js';

const LINK = 'https://claude.ai/oauth/authorize?code=true&client_id=00000000-0000-4000-8000-000000000000&response_type=code'
  + '&redirect_uri=https%3A%2F%2Fconsole.anthropic.com%2Foauth%2Fcode%2Fcallback&scope=user%3Ainference'
  + '&code_challenge=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE&code_challenge_method=S256&state=ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210';

async function bufferOf(bytes: string, cols = 80, rows = 30): Promise<{ read: (i: number) => TermRow; length: number }> {
  const term = new XTerm({ cols, rows, allowProposedApi: true, scrollback: 2000 });
  await new Promise<void>((r) => term.write(bytes, r));
  const out: TermRow[] = [];
  for (let i = 0; i < term.buffer.active.length; i++) out.push(readRow(term.buffer.active.getLine(i), cols));
  term.dispose();
  return { read: (i) => out[i]!, length: out.length };
}

const inkWrapped = (text: string, width: number): string => {
  const rows: string[] = [];
  for (let i = 0; i < text.length; i += width) rows.push(text.slice(i, i + width));
  return rows.join('\r\n');
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the addresses on a terminal screen (urlsIn)', () => {
  it('claude’s setup-token screen: the one sign-in link, whole, joined across the rows claude wrapped it on', async () => {
    const b = await bufferOf('\x1b[?1000h\x1b[?1006h' + 'Browser didn\'t open? Use the url below to sign in:\r\n\r\n' + inkWrapped(LINK, 80) + '\r\n\r\nPaste code here if prompted > ');
    expect(urlsIn(b.read, b.length, 80)).toEqual([LINK]);
  });

  it('every address, oldest first (the window shows the newest)', async () => {
    const b = await bufferOf('Docs: https://example.com/docs\r\n' + inkWrapped(LINK, 80) + '\r\n');
    expect(urlsIn(b.read, b.length, 80)).toEqual(['https://example.com/docs', LINK]);
  });

  it('a link the read starts inside is read back to its start, whole (never its tail alone)', async () => {
    const b = await bufferOf('Sign in:\r\n' + inkWrapped(LINK, 40) + '\r\nPaste code here > ', 40);
    // The read starts on the link's third row: it reaches back to the link's first row.
    const rowsAfterStart = b.length - 1 - 2;
    expect(urlsIn(b.read, b.length, 40, rowsAfterStart)).toEqual([LINK]);
  });

  it('a run cut beyond reach offers nothing from it, not even another address inside its query', async () => {
    // At 10 columns, a 2,600-character address is 260 rows: more than the read reaches back (LINK_ROWS_MAX).
    const inner = 'https://tail.example/next';
    // (2,496: the inner address's `https` is not cut by a row end, where a row starting `tps://` would read as a new
    // address, findUrls' own rule on main.)
    const long = `https://example.com/a?${'x'.repeat(2_496)}&next=${inner}&end=1`;
    const b = await bufferOf(inkWrapped(long, 10) + '\r\ndone\r\n', 10, 30);
    const reads: number[] = [];
    const read = (i: number): TermRow => { reads.push(i); return b.read(i); };
    const maxRows = 20;
    expect(urlsIn(read, b.length, 10, maxRows)).toEqual([]);
    // Bounded: never reads further back than the window plus LINK_ROWS_MAX (and the one row before it).
    expect(Math.min(...reads)).toBeGreaterThanOrEqual(b.length - maxRows - LINK_ROWS_MAX - 1);
    // Read whole, the one address is found, and the address inside its query is not offered on its own.
    expect(urlsIn(b.read, b.length, 10, b.length)).toEqual([long]);
  });

  it('a cell stacked with combining marks is read only so far (bounded work per row)', () => {
    const marks = '́'.repeat(10_000);
    const line = {
      isWrapped: false,
      getCell: (x: number) => (x >= 3 ? undefined : { getChars: () => (x === 1 ? `a${marks}` : 'b'), getWidth: () => 1 }),
    } as unknown as Parameters<typeof readRow>[0];
    const row = readRow(line, 3);
    // Read as one mark, never as a cut part of the cell.
    expect(row.text).toBe(`b${OVER_CAP}b`);
    expect(row.text.length).toBeLessThan(3 + CELL_CHARS_MAX);
  });

  it('an address through a cell read only so far is not offered (never an address the screen did not show)', async () => {
    const marks = '\u0301'.repeat(CELL_CHARS_MAX + 2);
    // xterm keeps a character and all its combining marks in one cell.
    const b = await bufferOf(`Open https://example.com/cafe${marks}/menu\r\nOr https://example.com/plain\r\n`, 80);
    expect(urlsIn(b.read, b.length, 80)).toEqual(['https://example.com/plain']);
    // Under the cap the address is read whole, marks and all.
    const few = '\u0301'.repeat(2);
    const c = await bufferOf(`Open https://example.com/cafe${few}/menu\r\n`, 80);
    expect(urlsIn(c.read, c.length, 80)).toEqual([`https://example.com/cafe${few}/menu`]);
    // Cut across rows by the program's own wrap: the over-cap cell starts the next row.
    const d = await bufferOf(`https://example.com/abcdefghijklmnopq\r\nx${marks}yz\r\n`, 37);
    expect(urlsIn(d.read, d.length, 37)).toEqual([]);
  });

  it('a first buffer row that continues a row no longer held (scrolled off) is a cut run: nothing inside it is offered', async () => {
    // No scrollback: the address's first rows scroll off the top, and buffer row 0 is a terminal-wrapped continuation.
    const long = `https://example.com/a?q=${'x'.repeat(60)}&next=https://tail.example/next&end=1`;
    const term = new XTerm({ cols: 20, rows: 8, allowProposedApi: true, scrollback: 0 });
    await new Promise<void>((r) => term.write(`${long}\r\nSee https://ok.example/b\r\n`, r));
    const rows: TermRow[] = [];
    for (let i = 0; i < term.buffer.active.length; i++) rows.push(readRow(term.buffer.active.getLine(i), 20));
    term.dispose();
    expect(rows[0]!.wrapped).toBe(true);
    const read = (i: number): TermRow => rows[i]!;
    expect(urlsIn(read, rows.length, 20)).toEqual(['https://ok.example/b']);
    // Hovering any row: the cut run offers nothing, the address after it still opens.
    expect(rows.map((r) => r.text).join('')).toContain('https://tail.example/next');
    const hovered = new Set(rows.flatMap((_, i) => linksAt(read, rows.length, i, 20).map((u) => u.url)));
    expect([...hovered]).toEqual(['https://ok.example/b']);
  });

  it('a long tail of closing brackets is trimmed in one pass', () => {
    const tail = ')'.repeat(50_000);
    const t0 = performance.now();
    const found = findUrls([{ text: `https://example.com/a${tail}`, cols: [], wrapped: false, lastCol: 0 }], 80_000);
    expect(found.map((f) => f.url)).toEqual(['https://example.com/a']);
    expect(performance.now() - t0).toBeLessThan(2_000);
  });
});

// pi 1.11.0's own rows (its `Text` with a `hyperlink`, drawn at 91 columns with invented state and challenge values): one
// blank column either side, so no row reaches the last cell, and every row carries the whole address as its OSC 8 target.
const PI_LINK = 'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EXAMPLE00000000000000000'
  + '&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&scope=openid+profile+email+offline_access'
  + '&code_challenge=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE&code_challenge_method=S256&state=00112233445566778899aabbccddeeff'
  + '&id_token_add_organizations=true&codex_cli_simplified_flow=true&originator=pi';
const PI_ROWS = [
  'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EXAMPLE000000000',
  '00000000&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&scope=openid+profil',
  'e+email+offline_access&code_challenge=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE&code_ch',
  'allenge_method=S256&state=00112233445566778899aabbccddeeff&id_token_add_organizations=tru',
  'e&codex_cli_simplified_flow=true&originator=pi',
];
const osc8 = (url: string, text: string): string => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;
const PI_SCREEN = ` Changelog: ${osc8('https://pi.dev/changelog', 'https://pi.dev/changelog')}\r\n\r\n`
  + PI_ROWS.map((r) => ` ${osc8(PI_LINK, r)}`).join('\r\n') + `\r\n ${osc8(PI_LINK, 'Cmd+click to open')} • ctrl+x to copy\r\n`;

describe('the sign-in link among the addresses of a screen', () => {
  /** A screen as a sign-in terminal reads it: its rows, and the hyperlink targets in the order drawn. */
  const read = async (bytes: string, cols: number): Promise<string[]> => {
    const targets: string[] = [];
    const term = new XTerm({ cols, rows: 30, allowProposedApi: true, scrollback: 2000 });
    term.parser.registerOscHandler(8, (data) => { const t = signInTarget(data); if (t !== null) targets.push(t); return false; });
    await new Promise<void>((r) => term.write(bytes, r));
    const buf = term.buffer.active;
    const links = signInLinks(urlsIn((i) => readRow(buf.getLine(i), cols), buf.length, cols), targets);
    term.dispose();
    return links;
  };
  const NEXT = PI_LINK.replace('state=0011', 'state=ffee');
  const pi = (url: string): string => ` ${osc8(url, url.slice(0, 89))}\r\n ${osc8(url, url.slice(89, 178))}\r\n`;

  it('pi: its hyperlink gives the whole address, byte for byte; its changelog and the cut text are not offered', async () => {
    expect(PI_ROWS.join('')).toBe(PI_LINK);
    const b = await bufferOf(PI_SCREEN, 91);
    expect(urlsIn(b.read, b.length, 91)).toEqual(['https://pi.dev/changelog', PI_ROWS[0]]);
    expect(await read(PI_SCREEN, 91)).toEqual([PI_LINK]);
  });

  it('pi without its hyperlinks: nothing rather than the start of an address', async () => {
    expect(await read(PI_ROWS.map((r) => ` ${r}`).join('\r\n') + '\r\n', 91)).toEqual([]);
  });

  it('a sign-in started again: the newest target of what is on screen, never an address the screen no longer shows', async () => {
    expect(await read(pi(PI_LINK) + pi(NEXT), 91)).toEqual([NEXT, NEXT]);
    expect(await read(`${pi(PI_LINK)}\x1b[2J\x1b[3J\x1b[H Select provider to configure:\r\n`, 91)).toEqual([]);
    expect(await read(`${pi(PI_LINK)}\x1b[2J\x1b[3J\x1b[H Open https://github.com/login/device\r\n`, 91)).toEqual(['https://github.com/login/device']);
  });

  it('claude and codex: read from the text, wrapped by the program or the terminal; a device page without its code', async () => {
    expect(await read('Use the url below to sign in:\r\n\r\n' + inkWrapped(LINK, 80) + '\r\n\r\nPaste code here if prompted > ', 80)).toEqual([LINK]);
    expect(await read(`Open this link:\r\n\r\n${PI_LINK}\r\n\r\nOn a remote machine\r\n`, 80)).toEqual([PI_LINK]);
    expect(await read('https://github.com/login/device\r\nABCD-1234\r\n', 80)).toEqual(['https://github.com/login/device']);
    expect(await read('Go to https://github.com/login/device and enter ABCD-1234\r\n', 80)).toEqual(['https://github.com/login/device']);
  });

  it.each([
    LINK, LINK.replace('https://claude.ai/', 'https://claude.com/cai/'), LINK.replace('https://claude.ai/', 'https://platform.claude.com/'), PI_LINK,
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=x.apps.googleusercontent.com&redirect_uri=http%3A%2F%2Flocalhost%3A1&response_type=code&state=abc',
    'https://github.com/login/device', 'https://auth.openai.com/codex/device',
  ])('a sign-in link: %s', (url) => { expect(isWholeSignIn(url)).toBe(true); });

  it.each([
    'https://pi.dev/changelog', 'https://help.example.com/login?user_code=ABCD-1234', 'https://github.com/login/device/help', 'https://github.com/login/deviceABCD-1234',
    PI_LINK.replace('auth.openai.com', 'auth.openai.com.example.com'), PI_LINK.replace('https://auth.openai.com', 'https://auth.openai.com@example.com'), PI_LINK.replace('https:', 'http:'),
    'http://localhost:1455/auth/callback?code=x&state=y', LINK.slice(0, LINK.indexOf('&state=')), `${LINK.slice(0, LINK.indexOf('&state='))}&state=`,
    `${LINK}%2`, `${LINK}&x=%zz`, 'https://claude.ai/oauth/authorize', 'no address',
  ])('no sign-in link: %s', (url) => { expect(isWholeSignIn(url)).toBe(false); });

  it('a hyperlink’s target is taken as written, or not at all', () => {
    expect(signInTarget(`id=1;${PI_LINK};a`)).toBe(`${PI_LINK};a`);
    for (const data of [';', '', ';https://pi.dev/changelog', ';javascript:alert(1)', `;${PI_LINK}${'x'.repeat(9_000)}`]) expect(signInTarget(data)).toBeNull();
  });
});

describe('the sign-in link box (SignInLink)', () => {
  it('is a real link: it opens in a new tab with no opener, and its text is the whole address', () => {
    render(<SignInLink url={LINK} />);
    const a = screen.getByTestId('agents-login-link-url');
    expect(a.tagName).toBe('A');
    expect(a).toHaveAttribute('href', LINK);
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    expect(a).toHaveTextContent(LINK);
    expect(screen.getByTestId('agents-login-link')).toHaveTextContent('Sign-in link');
    expect(screen.getByTestId('agents-login-link-copy')).toHaveTextContent('Copy link');
  });

  it('Copy link puts the whole address on the clipboard and says so; nothing is copied or opened before the press', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { rerender } = render(<SignInLink url="https://example.com/first" />);
    rerender(<SignInLink url={LINK} />);
    expect(writeText).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
    fireEvent.click(screen.getByTestId('agents-login-link-copy'));
    expect(writeText).toHaveBeenCalledWith(LINK);
    await waitFor(() => expect(screen.getByTestId('agents-login-link-note')).toHaveTextContent('Copied. Paste it into your browser’s address bar.'));
  });

  it('a copy the browser refuses selects the link and says which keys copy it', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    vi.stubGlobal('navigator', { ...navigator, platform: 'MacIntel', clipboard: { writeText } });
    render(<SignInLink url={LINK} />);
    fireEvent.click(screen.getByTestId('agents-login-link-copy'));
    await waitFor(() => expect(screen.getByTestId('agents-login-link-note')).toHaveTextContent('Your browser didn’t allow the copy. The link is selected: press ⌘C to copy it.'));
    expect(window.getSelection()?.toString()).toBe(LINK);
    // The keyboard's copy goes to the link, not to whatever held focus (the terminal).
    expect(document.activeElement).toBe(screen.getByTestId('agents-login-link-url'));
  });

  it('a browser with no clipboard says so too, in this computer’s keys', async () => {
    vi.stubGlobal('navigator', { ...navigator, platform: 'Win32', clipboard: undefined });
    render(<SignInLink url={LINK} />);
    fireEvent.click(screen.getByTestId('agents-login-link-copy'));
    await waitFor(() => expect(screen.getByTestId('agents-login-link-note')).toHaveTextContent('press Ctrl+C to copy it.'));
  });

  it('a newer link starts without the last one’s note', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { rerender } = render(<SignInLink url={LINK} />);
    fireEvent.click(screen.getByTestId('agents-login-link-copy'));
    await screen.findByTestId('agents-login-link-note');
    await act(async () => { rerender(<SignInLink url="https://example.com/device" />); });
    expect(screen.queryByTestId('agents-login-link-note')).toBeNull();
    expect(screen.getByTestId('agents-login-link-url')).toHaveAttribute('href', 'https://example.com/device');
  });

  it('a copy still out when a newer link arrives says nothing and selects nothing (only the newest request answers)', async () => {
    let reject: (e: Error) => void = () => undefined;
    const writeText = vi.fn(() => new Promise<void>((_, r) => { reject = r; }));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { rerender } = render(<SignInLink url={LINK} />);
    fireEvent.click(screen.getByTestId('agents-login-link-copy'));
    await act(async () => { rerender(<SignInLink url="https://example.com/device" />); });
    window.getSelection()?.removeAllRanges();
    await act(async () => { reject(new Error('NotAllowedError')); await Promise.resolve(); });
    expect(screen.queryByTestId('agents-login-link-note')).toBeNull();
    expect(window.getSelection()?.toString()).toBe('');
  });

  it('only a web address is ever a link here', () => {
    const { container } = render(<SignInLink url="javascript:alert(1)" />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('the words, per computer', () => {
    expect(linkCopyNote(true, true)).toBe('Copied. Paste it into your browser’s address bar.');
    expect(linkCopyNote(false, false)).toBe('Your browser didn’t allow the copy. The link is selected: press Ctrl+C to copy it.');
  });
});
