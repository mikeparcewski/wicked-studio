// crew#2216: on an auth-required (team) daemon a plain <a href download>, <img src>, <video src> or <iframe src> to a daemon
// route carries no Authorization header and 401s (the download is cancelled). With a held bearer the studio fetches the
// file itself and hands the browser a blob (downloads, images, video) or a one-minute grant URL (the document frame). Auth
// off: the plain URL, no extra request, the click is left to the browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clearAuthToken, installAuthFetch, resetAuthForTests, setAuthToken } from '../src/api/authToken.js';
import { authedDownloadClick, authedOpenClick, useAuthedUrl } from '../src/api/authedMedia.js';
import { frameUrlFor, interactiveDocUrl } from '../src/api/interactive.js';
import { AuthedImg } from '../src/components/ui/AuthedImg.js';
import { CodebaseDownload } from '../src/components/session/CodebaseDownload.js';
import { VersionLens } from '../src/components/session/ArtifactVersions.js';
import { makeUnit, makeView } from './factories.js';

const FILE = `${window.location.origin}/api/v1/projects/default/interactive/d/memo/api/export/file/memo_v2.pdf`;
const SECRET = 'secret-token-value';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:http://localhost/made') as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
});
afterEach(() => { cleanup(); clearAuthToken(); resetAuthForTests(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

/** A daemon that wants a bearer: 401 without `Authorization: Bearer <SECRET>`, the file with it. The page's REAL fetch wrapper
 *  sits in front, so a test passes only when the studio really sends the header. */
function daemon(type = 'application/pdf'): { seen: Array<{ url: string; auth: string | null }> } {
  const seen: Array<{ url: string; auth: string | null }> = [];
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seen.push({ url: String(input), auth: h.get('Authorization') });
    return h.get('Authorization') === `Bearer ${SECRET}`
      ? new Response(new Blob(['%PDF-1.7'], { type }), { status: 200 })
      : new Response('no', { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="wicked-crew"' } });
  }) as typeof fetch;
  installAuthFetch(window);
  return { seen };
}

const file = (status = 200, type = 'application/pdf') => new Response(status === 200 ? new Blob(['%PDF-1.7'], { type }) : 'no', { status });
const jsonReply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function Link({ url, name }: { url: string; name: string }): React.ReactElement {
  return <a data-testid="dl" href={url} download={name} onClick={authedDownloadClick(url, name)}>Download</a>;
}

describe('downloads (the export link, the code zip)', () => {
  it('auth off: the click is the browser\'s, no request is made and the href stays', () => {
    const f = vi.spyOn(window, 'fetch');
    render(<Link url={FILE} name="memo_v2.pdf" />);
    const notPrevented = fireEvent.click(screen.getByTestId('dl'));
    expect(notPrevented).toBe(true); // not cancelled
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByTestId('dl').getAttribute('href')).toBe(FILE);
  });

  it('signed in: the click fetches the file with the bearer and saves a blob under its name; the bearer is in no URL', async () => {
    const d = daemon();
    setAuthToken(SECRET);
    const clicked: Array<{ href: string; download: string }> = [];
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { clicked.push({ href: this.href, download: this.download }); };
    try {
      render(<Link url={FILE} name="memo_v2.pdf" />);
      const notPrevented = fireEvent.click(screen.getByTestId('dl'));
      expect(notPrevented).toBe(false); // the browser navigation (which would 401) is cancelled
      await waitFor(() => expect(clicked).toHaveLength(1));
    } finally { HTMLAnchorElement.prototype.click = orig; }
    expect(d.seen).toEqual([{ url: FILE, auth: `Bearer ${SECRET}` }]); // the real wrapper sent the header; the URL has none
    expect(FILE).not.toContain(SECRET);
    expect(clicked[0]).toEqual({ href: 'blob:http://localhost/made', download: 'memo_v2.pdf' });
    // the URL outlives the click: revoking at once can cancel the download this exists to fix
    await new Promise((r) => setTimeout(r, 30));
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('the blob URL is revoked only after a delay (fake timers)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      daemon();
      setAuthToken(SECRET);
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      const { downloadAuthed, BLOB_LIFETIME_MS } = await import('../src/api/authedMedia.js');
      await downloadAuthed(FILE, 'a.pdf');
      await vi.advanceTimersByTimeAsync(BLOB_LIFETIME_MS - 1000);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/made');
    } finally { vi.useRealTimers(); }
  });

  it('signed in and the daemon refuses (401/404): nothing is saved', async () => {
    setAuthToken(SECRET);
    vi.spyOn(window, 'fetch').mockResolvedValue(file(404));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<Link url={FILE} name="x.pdf" />);
    fireEvent.click(screen.getByTestId('dl'));
    await waitFor(() => expect(screen.getByTestId('authed-file-failed').textContent).toContain('x.pdf could not be downloaded'));
    expect(click).not.toHaveBeenCalled();
  });

  it('the run\'s code zip link uses the same path', async () => {
    const view = makeView({ id: 'r-zip', workflow_id: 'feature', status: 'completed', problem: 'x' }, [makeUnit({ id: 'r-zip:deliver', session_id: 'r-zip', ord: 1, status: 'rejected', phase_ref: 'deliver' })]);
    Object.assign(view.session, { codebase_archive: { url: '/api/v1/runs/r-zip/artifacts/codebase.zip', sha256: 'a'.repeat(64), bytes: 10, tree: 'b'.repeat(40), commit: 'c'.repeat(40), created_at: 1, trigger: 'deliver', source: 'worktree' } });
    setAuthToken(SECRET);
    const f = vi.spyOn(window, 'fetch').mockResolvedValue(file(200, 'application/zip'));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<CodebaseDownload view={view} />);
    expect(fireEvent.click(screen.getByTestId('run-codebase-zip-link'))).toBe(false);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(String(f.mock.calls[0]![0])).toBe(`${window.location.origin}/api/v1/runs/r-zip/artifacts/codebase.zip`);
  });

  it('open-in-a-tab: a noopener link to the blob after the authenticated fetch; auth off leaves the click alone', async () => {
    const clicked: Array<{ href: string; target: string; rel: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push({ href: this.href, target: this.target, rel: this.rel }); });
    const open = vi.spyOn(window, 'open');
    const d = daemon('image/png');
    const Open = (): React.ReactElement => <a data-testid="op" href={FILE} target="_blank" onClick={authedOpenClick(FILE, 'sheet.png')}>x</a>;
    render(<Open />);
    expect(fireEvent.click(screen.getByTestId('op'))).toBe(true);
    expect(d.seen).toHaveLength(0);
    setAuthToken(SECRET);
    expect(fireEvent.click(screen.getByTestId('op'))).toBe(false);
    await waitFor(() => expect(clicked).toHaveLength(1));
    const mine = clicked[0]!;
    expect(mine).toEqual({ href: 'blob:http://localhost/made', target: '_blank', rel: 'noopener noreferrer' });
    expect(open).not.toHaveBeenCalled();
    expect(d.seen).toEqual([{ url: FILE, auth: `Bearer ${SECRET}` }]);
  });
});

describe('images and video (useAuthedUrl, AuthedImg)', () => {
  function Probe({ url }: { url: string }): React.ReactElement { const s = useAuthedUrl(url); return <video data-testid="v" src={s} />; }

  it('auth off: the plain URL at once, no request', () => {
    const f = vi.spyOn(window, 'fetch');
    render(<Probe url={FILE} />);
    expect(screen.getByTestId('v').getAttribute('src')).toBe(FILE);
    render(<AuthedImg src={FILE} alt="sheet" data-testid="im" />);
    expect(screen.getByTestId('im').getAttribute('src')).toBe(FILE);
    expect(f).not.toHaveBeenCalled();
  });

  it('signed in: no src until the authenticated fetch lands, then the blob; the blob is revoked when it goes', async () => {
    const d = daemon('video/mp4');
    setAuthToken(SECRET);
    const { unmount } = render(<Probe url={FILE} />);
    expect(screen.getByTestId('v').getAttribute('src')).toBeNull(); // never the plain URL, which would 401
    await waitFor(() => expect(screen.getByTestId('v').getAttribute('src')).toBe('blob:http://localhost/made'));
    expect(d.seen).toEqual([{ url: FILE, auth: `Bearer ${SECRET}` }]);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/made');
  });

  it('signed in and refused: no broken src is attached; the picture is simply absent', async () => {
    daemon();
    setAuthToken('a-wrong-token'); // the daemon refuses it (401)
    render(<AuthedImg src={FILE} alt="sheet" data-testid="im" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('im')).toBeNull();
  });
});

// The reply is the shape crew's own route writes (crew proxy-routes.ts: `{ url: <path>?grant=<exp>.<mac>, expires_in: 60 }`).
const GRANT_URL = '/api/v1/projects/default/interactive/d/memo/doc/2?grant=1800000000000.abcDEF-_123';

describe('a changed file at the same URL, and a URL that comes back', () => {
  function Probe({ url, rev }: { url: string; rev: string }): React.ReactElement { const s = useAuthedUrl(url, rev); return <video data-testid="v" src={s} />; }
  it('a new revision of the same path fetches again and never keeps the old take; a revoked blob is never offered again', async () => {
    daemon('video/mp4');
    setAuthToken(SECRET);
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:http://localhost/take-${++n}`) as typeof URL.createObjectURL;
    const { rerender } = render(<Probe url={FILE} rev="take1" />);
    await waitFor(() => expect(screen.getByTestId('v').getAttribute('src')).toBe('blob:http://localhost/take-1'));
    rerender(<Probe url={FILE} rev="take2" />);
    expect(screen.getByTestId('v').getAttribute('src')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('v').getAttribute('src')).toBe('blob:http://localhost/take-2'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/take-1');
    const other = `${FILE}x`;
    rerender(<Probe url={other} rev="take2" />);
    rerender(<Probe url={FILE} rev="take2" />); // back to the first URL before the other fetch landed
    await waitFor(() => expect(screen.getByTestId('v').getAttribute('src')).toMatch(/take-[34]$/));
    expect(screen.getByTestId('v').getAttribute('src')).not.toBe('blob:http://localhost/take-2'); // the revoked one
  });
});

describe('the document frame (frameUrlFor, VersionLens)', () => {
  const plain = interactiveDocUrl('default', 'memo', 2);

  it('auth off: the plain URL, no request; the lens frame has it at once', () => {
    const f = vi.spyOn(window, 'fetch');
    render(<VersionLens projectId="default" docId="memo" version={2} onBack={() => undefined} />);
    expect(document.querySelector('iframe')!.getAttribute('src')).toBe(plain);
    expect(f).not.toHaveBeenCalled();
  });

  it('signed in: POSTs to the grant route and loads the frame from the grant URL (no bearer in it); no frame before that', async () => {
    setAuthToken(SECRET);
    const f = vi.spyOn(window, 'fetch').mockResolvedValue(jsonReply(200, { url: GRANT_URL, expires_in: 60 }));
    render(<VersionLens projectId="default" docId="memo" version={2} onBack={() => undefined} />);
    expect(document.querySelector('iframe')).toBeNull();
    await waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const src = document.querySelector('iframe')!.getAttribute('src')!;
    expect(src).toBe(`${window.location.origin}${GRANT_URL}`);
    expect(src).not.toContain(SECRET);
    const [target, init] = f.mock.calls[0]!;
    expect(String(target)).toBe(`${window.location.origin}/api/v1/projects/default/interactive-frames/memo/2/grant`);
    expect(init?.method).toBe('POST');
  });

  it('falls back to the plain URL on an older daemon, a refusal or a network error, and never follows a reply that names another place', async () => {
    setAuthToken('t');
    for (const r of [jsonReply(404, {}), jsonReply(401, {}), jsonReply(200, { nope: 1 }), jsonReply(200, { url: 'https://evil.example/api/v1/projects/default/interactive/d/memo/doc/2?grant=x' }), jsonReply(200, { url: '/api/v1/projects/default/interactive/d/memo/doc/3?grant=x' })]) {
      vi.spyOn(window, 'fetch').mockResolvedValueOnce(r);
      expect(await frameUrlFor('default', 'memo', 2)).toBe(plain);
    }
    vi.spyOn(window, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await frameUrlFor('default', 'memo', 2)).toBe(plain);
  });
});
