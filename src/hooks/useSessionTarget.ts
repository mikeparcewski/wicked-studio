import type { SessionView } from '../api/types.js';
import { parseSessionId, runChatIdOf } from '../board/sessionModel.js';
import type { Route } from './useRoute.js';

export type SessionTarget = 'checking' | 'redirect' | 'detail';

/** What an address names besides the conversation: a moment, an artifact's version or size, a decision, a publication. */
const EXACT_PARAMS = ['jump', 'jumpRun', 'v', 'size', 'publish', 'target'];
const EXACT_HASHES = ['#gate', '#governance', '#deliver'];

/** Whether the address points at one exact place. Anything else on it (a source, a campaign, an old anchor) does not. */
export function namesExactPlace(search: string, hash: string): boolean {
  const q = new URLSearchParams(search);
  return EXACT_HASHES.includes(hash) || EXACT_PARAMS.some((key) => q.has(key));
}

/** An explicit link to a job opens the owning chat with that job selected.
 * Events, gate anchors, versions and files have their own precise handlers. */
export function jobDestination(
  r: Pick<Route, 'panel' | 'artifactId' | 'artifactKey'> & { search: string; hash?: string },
  runs: readonly SessionView[],
): { conversation: string; job: string } | null {
  if (r.panel !== 'session' || !r.artifactId || r.artifactKey !== null || namesExactPlace(r.search, r.hash ?? '')) return null;
  const id = parseSessionId(r.artifactId);
  if (id.kind !== 'run') return null;
  const view = runs.find((v) => v.session.id === id.runId);
  const conversation = view && runChatIdOf(view);
  return conversation ? { conversation, job: id.runId } : null;
}

/** Links that point to an editor, a particular gate, version or point in
 * history keep their precise target. Only the plain chat address moved. */
export function plainSession(r: Pick<Route, 'panel' | 'artifactId' | 'artifactKey'> & { search: string }, hash: string): string | null {
  if (r.panel !== 'session' || !r.artifactId || r.artifactKey !== null || namesExactPlace(r.search, hash)) return null;
  if (parseSessionId(r.artifactId).kind === 'run') return null;
  return r.artifactId;
}

/** A plain chat address always opens the chat, also when its messages cannot be read: the chat shows its
 * jobs or says plainly what is missing. Until Crew has said what it serves, neither page is mounted. */
export function useSessionTarget(route: Pick<Route, 'panel' | 'artifactId' | 'artifactKey'> & { search: string; hash?: string }, ready: boolean): SessionTarget {
  if (plainSession(route, route.hash ?? '') === null) return 'detail';
  return ready ? 'redirect' : 'checking';
}
