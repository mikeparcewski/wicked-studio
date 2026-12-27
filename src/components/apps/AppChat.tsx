import { addAboutChip } from '../../store/composerChips.js';

/** The composer key of an app's chat (its about-chips live under it). */
export function appComposerKey(slug: string): string {
  return `app:${slug}`;
}

/** Put a component on the app's composer as an about-chip (the key carries its id). */
export function aboutComponent(slug: string, id: string, label: string): void {
  addAboutChip(appComposerKey(slug), { kind: 'about', key: `cmp:${id}`, label });
}

/** A message that could not be sent from a new app's first turn waits here for that app's chat (one tab). */
const DRAFT_KEY = (slug: string): string => `wicked.apps.draft.${slug}`;
export function stashDraft(slug: string, text: string): void {
  try { sessionStorage.setItem(DRAFT_KEY(slug), text.slice(0, 8000)); } catch { /* no storage: the note says what was not sent */ }
}
/** Read (never consume: StrictMode runs an initializer twice) the stashed draft; it is dropped once mounted. */
export function peekDraft(slug: string): string {
  try { return sessionStorage.getItem(DRAFT_KEY(slug)) ?? ''; } catch { return ''; }
}
export function dropDraft(slug: string): void {
  try { sessionStorage.removeItem(DRAFT_KEY(slug)); } catch { /* nothing kept */ }
}
