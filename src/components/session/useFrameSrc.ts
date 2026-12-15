import { useEffect, useState } from 'react';
import { frameUrlFor, interactiveDocUrl } from '../../api/interactive.js';
import { hasAuthToken } from '../../api/authToken.js';

/**
 * crew#2216: the `src` for a document version's iframe. Auth off: the plain URL, at once, no request. Signed in: `null`
 * until crew has handed back a one-minute grant URL for exactly that version (`frameUrlFor`), so the frame is not
 * attached until it can load.
 */
export function useFrameSrc(projectId: string, docId: string, version: number | null): string | null {
  const signedIn = hasAuthToken();
  const [made, setMade] = useState<{ key: string; url: string } | null>(null);
  const key = `${projectId}\0${docId}\0${version}`;
  useEffect(() => {
    if (!signedIn || version === null) return undefined;
    let live = true;
    void frameUrlFor(projectId, docId, version).then((url) => { if (live) setMade({ key, url }); });
    return () => { live = false; };
  }, [signedIn, projectId, docId, version, key]);
  if (version === null) return null;
  if (!signedIn) return interactiveDocUrl(projectId, docId, version);
  return made !== null && made.key === key ? made.url : null;
}
