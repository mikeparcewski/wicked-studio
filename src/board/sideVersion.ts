/**
 * A SIDE VERSION: a job's result that met a newer version. The document service saves it in the same version list and
 * records on it `beside: N`, the version that was current then and stayed current. Its number is higher than the current
 * one's, so nothing here or elsewhere takes the highest number for the current version: that is the manifest's `head`.
 * A person makes it current with the existing "Make this the working version" (a fork whose parent it is).
 */
export interface SideEntry { version: number; parent?: number | null; kind?: string; run_id?: string | null; beside?: number }

/** The version this one was saved beside, as recorded; `null` for every ordinary version (one a person undid included). */
export const besideOf = (v: SideEntry): number | null => (typeof v.beside === 'number' && Number.isSafeInteger(v.beside) && v.beside >= 0 ? v.beside : null);

/** The newest side version nobody has made current yet, or `null`. */
export function openSideVersion<T extends SideEntry>(list: readonly T[], head: number | null): T | null {
  const used = new Set(list.filter((v) => v.kind === 'fork').map((v) => v.parent));
  return list.reduce<T | null>((best, v) => (besideOf(v) !== null && v.version !== head && !used.has(v.version) && (best === null || v.version > best.version) ? v : best), null);
}

/** "your version 4" only where it is recorded that no job made it. */
const named = (list: readonly SideEntry[], n: number): string => (list.find((v) => v.version === n)?.run_id === null ? `your version ${n}` : `version ${n}`);

/** What the document and the chat say about it, before anyone presses anything. */
export function sideVersionWords(v: SideEntry, list: readonly SideEntry[]): string {
  const beside = besideOf(v);
  if (beside === null) return '';
  const mine = named(list, beside).startsWith('your');
  const lacks = v.parent == null || v.parent === beside ? ''
    : v.kind === 'structural' ? ` It is version ${v.parent} with the edit, without ${mine ? 'your changes' : 'the changes'} in version ${beside}.`
      : ` It was made from version ${v.parent}, without ${mine ? 'your changes' : 'the changes'} in version ${beside}.`;
  return `Saved as version ${v.version}, beside ${named(list, beside)}.${lacks} Open Versions to look at it or make it the working version.`;
}
