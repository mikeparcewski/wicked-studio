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

/** Save `url` as `name` through an authenticated fetch. */
export async function downloadAuthed(url: string, name: string): Promise<void> {
  const { url: blobUrl } = await fetchBlobUrl(url);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick: revoking synchronously can cancel the download.
  setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
}

/** Show `url` in a new tab through an authenticated fetch (the tab opens at once, so a pop-up blocker allows it). */
export async function openAuthed(url: string, name: string): Promise<void> {
  const tab = window.open('', '_blank');
  try {
    const { url: blobUrl } = await fetchBlobUrl(url);
    if (tab === null) {
      // Pop-ups blocked: keep the file by saving it.
      const a = document.createElement('a');
      a.href = blobUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
      return;
    }
    tab.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/** The `onClick` for an `<a href={url} download>`: with a held bearer the click saves through an authenticated fetch;
 *  without one the browser follows the link as before. */
export function authedDownloadClick(url: string, name: string): (e: React.MouseEvent) => void {
  return (e) => {
    if (!hasAuthToken()) return;
    e.preventDefault();
    void downloadAuthed(url, name).catch(() => undefined);
  };
}

/** The `onClick` for an `<a href={url} target="_blank">`: same shape, opening a tab. */
export function authedOpenClick(url: string, name: string): (e: React.MouseEvent) => void {
  return (e) => {
    if (!hasAuthToken()) return;
    e.preventDefault();
    void openAuthed(url, name).catch(() => undefined);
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
