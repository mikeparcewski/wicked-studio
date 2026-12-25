/** Known historical spellings. These are inbound bookmarks only. Keep
 * them out of route builders so a new link can never depend on a redirect. */
export const RETIRED_ADDRESSES = [
  '/chats', '/work', '/execute', '/vibe', '/demo', '/make', '/runs',
  '/runs/:id', '/runs/:id/timeline',
  '/p/:id', '/p/:id/chronicle',
  '/p/:id/build', '/p/:id/build/new', '/p/:id/build/:id',
  '/p/:id/document', '/p/:id/document/:id', '/p/:id/video', '/p/:id/video/:id',
  '/p/:id/chat', '/p/:id/chat/:id', '/p/:id/campaigns',
  '/chat/new', '/chat/:id',
] as const;

type Shape = (typeof RETIRED_ADDRESSES)[number];
export interface FormerPath { shape: Shape; ids: readonly string[] }
const patterns = RETIRED_ADDRESSES.map(shape => ({
  shape, pattern: new RegExp('^' + shape.replaceAll(':id', '([^/]+)') + '/?$'),
}));

export function formerPath(pathname: string): FormerPath | null {
  if (pathname === '/runs/new' || pathname === '/runs/new/') return null;
  for (const { shape, pattern } of patterns) {
    const match = pattern.exec(pathname);
    if (!match) continue;
    try {
      const ids = match.slice(1).map(segment => decodeURIComponent(segment));
      if (ids.some(id => !id.trim() || id === '.' || id === '..' || /[\\/\p{C}]/u.test(id))) return null;
      return { shape, ids };
    } catch { return null; }
  }
  return null;
}

/** Only a fixed shape, never an id, query or full path, can enter usage. */
export function formerView(shape: Shape): string {
  return 'old' + shape.replaceAll('/:id', '-item').replaceAll('/', '-');
}
