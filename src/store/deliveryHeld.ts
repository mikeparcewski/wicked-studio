import { ApiError } from '../api/errors.js';

/**
 * Finished work crew did not send, because no other agent reviewed it in exactly this state
 * (`POST /runs/:id/deliver` and `/redeliver`, 409). `approval`: a person may approve what is shown.
 * `review`: another agent's review is required, and no approval replaces it. The facts are crew's own.
 */
export type DeliveryHeld = {
  commit: string; tree: string; destination: string;
  /** How many commits leave, and the files only the earlier ones still hold; null when crew did not say. */
  commits: number | null; onlyInHistory: string[];
} & (
  /** `reviewed`: another agent did review the final state; the question is about the earlier commits. */
  | { kind: 'approval'; approvalId: string; reviewed: boolean }
  | { kind: 'review' }
);

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function historyIn(bound: unknown): { commits: number | null; onlyInHistory: string[] } {
  const b = (typeof bound === 'object' && bound !== null ? bound : {}) as Record<string, unknown>;
  const commits = /^[1-9]\d*$/.test(text(b['commits'])) ? Number(b['commits']) : null;
  try {
    const names: unknown = JSON.parse(text(b['onlyInHistory']) || '[]');
    return { commits, onlyInHistory: Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : [] };
  } catch {
    return { commits, onlyInHistory: [] };
  }
}

export function deliveryHeldOf(err: unknown): DeliveryHeld | null {
  if (!(err instanceof ApiError) || err.status !== 409 || typeof err.body !== 'object' || err.body === null) return null;
  const b = err.body as Record<string, unknown>;
  const state = { commit: text(b['commit']), tree: text(b['tree']), destination: text(b['destination']), ...historyIn(b['bound']) };
  if (state.commit === '' || state.tree === '' || state.destination === '') return null; // never ask about what can't be shown
  if (b['code'] === 'delivery_approval_required' && text(b['approvalId']) !== '') return { ...state, kind: 'approval', approvalId: text(b['approvalId']), reviewed: b['reviewed'] === true };
  return b['code'] === 'review_required' ? { ...state, kind: 'review' } : null;
}
