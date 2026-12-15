/**
 * crew#2216: on an auth-required (team) daemon a browser navigation or media request carries no `Authorization` header,
 * so a plain `<a href download>`, `<img src>` or `<video src>` that points at a daemon route is a 401 (the download is
 * cancelled, the picture is broken). The page holds the person's bearer in memory only, so these helpers fetch the file
 * with it (the wrapped `fetch` adds it) and hand the browser a `blob:` URL instead. The bearer goes into no URL.
 *
 * Auth off (the page holds no bearer): every helper here does nothing. The plain URL is used as given, no extra request
 * is made, and the browser behaves as it always did.
 */
import { useEffect, useState } from 'react';
import type React from 'react';
import { hasAuthToken } from './authToken.js';

/** Fetch `url` with the page's bearer and return a `blob:` URL for it. Throws when the daemon refuses. */
export async function fetchBlobUrl(url: string): Promise<{ url: string; type: string }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the file could not be read (${res.status})`);
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), type: blob.type };
}

/** How long a blob URL for a saved or opened file lives. Revoking at once can cancel the very download it started. */
export const BLOB_LIFETIME_MS = 60_000;

function viaAnchor(blobUrl: string, attrs: { download?: string; newTab?: boolean }): void {
  const a = document.createElement('a');
  a.href = blobUrl;
  if (attrs.download !== undefined) a.download = attrs.download;
  if (attrs.newTab === true) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), BLOB_LIFETIME_MS);
}

/** Save `url` as `name` through an authenticated fetch. */
export async function downloadAuthed(url: string, name: string): Promise<void> {
  const { url: blobUrl } = await fetchBlobUrl(url);
  viaAnchor(blobUrl, { download: name });
}

/**
 * Show `url` in a new tab through an authenticated fetch, from a `noopener` link. Only for files the daemon serves as
 * non-active types (`/demo/file` and `/walkthrough/file` serve mp4, png, jpg, gif, md, json: never HTML or SVG), so a
 * blob opened here runs no script of ours.
 */
export async function openAuthed(url: string): Promise<void> {
  const { url: blobUrl } = await fetchBlobUrl(url);
  viaAnchor(blobUrl, { newTab: true });
}

/** Say, once and visibly, that a file did not arrive (a failed fetch used to show nothing). */
export function notifyFileFailed(name: string, err: unknown): void {
  const el = document.createElement('div');
  el.setAttribute('role', 'alert');
  el.setAttribute('data-testid', 'authed-file-failed');
  el.className = 'wk-toast';
  el.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483000;padding:8px 12px;border-radius:6px;background:var(--surface-raised);color:var(--ink-high);border:1px solid var(--accent);font-size:13px';
  el.textContent = `${name} could not be downloaded${err instanceof Error && err.message !== '' ? ` (${err.message})` : ''}.`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 8_000);
}

/** The `onClick` for an `<a href={url} download>`: with a held bearer the click saves through an authenticated fetch;
 *  without one the browser follows the link as before. */
export function authedDownloadClick(url: string, name: string): (e: React.MouseEvent) => void {
  return (e) => {
    if (!hasAuthToken()) return;
    e.preventDefault();
    void downloadAuthed(url, name).catch((err: unknown) => notifyFileFailed(name, err));
  };
}

/** The `onClick` for an `<a href={url} target="_blank">`: same shape, opening a tab. */
export function authedOpenClick(url: string, name: string): (e: React.MouseEvent) => void {
  return (e) => {
    if (!hasAuthToken()) return;
    e.preventDefault();
    void openAuthed(url).catch((err: unknown) => notifyFileFailed(name, err));
  };
}

/**
 * The `src` for an `<img>`, `<video>` or poster that points at a daemon route. Without a held bearer it is `url` itself,
 * at once, with no request here. With one it is a `blob:` URL of the file once fetched (`undefined` until then, or when
 * the daemon refuses), revoked when the URL (or `rev`, a revision of the file at the same URL) changes or the element goes.
 */
export function useAuthedUrl(url: string | null | undefined, rev: string | number = ''): string | undefined {
  const signedIn = hasAuthToken();
  const key = `${url ?? ''}\0${rev}`;
  const [made, setMade] = useState<{ key: string; blob: string } | null>(null);
  useEffect(() => {
    if (!signedIn || url === null || url === undefined) return undefined;
    let live = true;
    let blob: string | null = null;
    void fetchBlobUrl(url).then((r) => {
      if (!live) { URL.revokeObjectURL(r.url); return; }
      blob = r.url;
      setMade({ key, blob: r.url });
    }).catch(() => undefined);
    return () => {
      live = false;
      if (blob !== null) {
        const dead = blob;
        URL.revokeObjectURL(dead);
        setMade((m) => (m !== null && m.blob === dead ? null : m)); // a revoked blob is never offered again
      }
    };
  }, [signedIn, url, key]);
  if (!signedIn) return url ?? undefined;
  return made !== null && made.key === key ? made.blob : undefined;
}
