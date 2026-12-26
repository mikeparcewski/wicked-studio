import type { CoreEvent } from './types.js';

/**
 * The `/ws` notice that one shared record was added, changed or removed (crew's `SharedChangedFrame`; hand-mirrored
 * until the pinned api-types carries it). It names the kind and the record, never its content: studio reads the list
 * again, and crew's own access rules decide what comes back. A crew that sends none leaves each list as it was read.
 */
export type SharedKind = 'run' | 'project' | 'member' | 'schedule' | 'learn_schedule' | 'rule' | 'app' | 'proposal' | 'memory' | 'knowledge';

export interface SharedChangedFrame {
  type: 'sharedChanged';
  kind: SharedKind;
  id?: string;
  session?: string;
  member?: { kind: string; ref: string };
  project_id?: string;
}

/** The notice a frame carries, or null when it is another frame. */
export function sharedChangeOf(event: CoreEvent): SharedChangedFrame | null {
  const f = event as unknown as Partial<SharedChangedFrame>;
  return f.type === 'sharedChanged' && typeof f.kind === 'string' ? (f as SharedChangedFrame) : null;
}

/** Does this frame say a shared record of one of `kinds` changed? */
export const sharedKinds = (...kinds: readonly SharedKind[]) => (event: CoreEvent): boolean => {
  const f = sharedChangeOf(event);
  return f !== null && kinds.includes(f.kind);
};

/** The document events that change the list of documents: one was made, got a version, or was deleted. */
const DOCUMENT_CHANGES: ReadonlySet<string> = new Set([
  'wicked.interactive.doc.created',
  'wicked.interactive.version.created',
  'wicked.interactive.doc.retired',
]);

export function changesDocuments(event: CoreEvent): boolean {
  const f = event as unknown as { type: string; event?: { event_type?: unknown } | null };
  return f.type === 'interactiveEvent' && typeof f.event?.event_type === 'string' && DOCUMENT_CHANGES.has(f.event.event_type);
}

/** A decision was recorded or its state changed, or a gate was answered (a crew that announces only later changes). */
export const changesDecisions = (event: CoreEvent): boolean => event.type === 'decisionChanged' || event.type === 'gateDecided';
