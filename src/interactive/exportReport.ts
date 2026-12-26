/**
 * The bridge's additive export report (wicked-interactive #219; acceptance finding F-4R2-016).
 *
 * `POST /d/:doc/api/export` and the `wicked.interactive.export.generated` echo gained four
 * optional fields describing what was actually printed: `layout` (`document` | `deck`),
 * `layout_source` (why — the author's `@page`, a recorded style, declared slides…),
 * `page_size` (measured from the produced PDF, e.g. `A4 portrait`, `16:9 (960 × 540 pt)`) and
 * `pages`. Read DEFENSIVELY off an untyped bag — every field optional, wrong types ignored — so
 * an older bridge that sends none of them changes nothing on screen.
 */

export interface ExportReport {
  layout: string | null;
  layoutSource: string | null;
  pageSize: string | null;
  pages: number | null;
}

function str(bag: Record<string, unknown>, key: string): string | null {
  const v = bag[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** The report the bag carries, or `null` when it carries none of the four fields. */
export function exportReportOf(bag: unknown): ExportReport | null {
  if (typeof bag !== 'object' || bag === null) return null;
  const b = bag as Record<string, unknown>;
  const pagesRaw = b['pages'];
  const pages = typeof pagesRaw === 'number' && Number.isInteger(pagesRaw) && pagesRaw >= 0 ? pagesRaw : null;
  const report: ExportReport = {
    layout: str(b, 'layout'),
    layoutSource: str(b, 'layout_source'),
    pageSize: str(b, 'page_size'),
    pages,
  };
  return report.layout === null && report.layoutSource === null && report.pageSize === null && report.pages === null
    ? null
    : report;
}

/**
 * The short customer phrase — "2 pages · A4 portrait", "deck · 3 pages · 16:9 (960 × 540 pt)".
 * A `document` layout is the default reading and goes unsaid; `deck` is worth a word because
 * it is the surprise the #219 fix exists for. `null` when there is nothing to say.
 */
export function describeExportReport(report: ExportReport | null): string | null {
  if (report === null) return null;
  const parts: string[] = [];
  if (report.layout !== null && report.layout !== 'document') parts.push(report.layout);
  if (report.pages !== null) parts.push(`${report.pages} page${report.pages === 1 ? '' : 's'}`);
  if (report.pageSize !== null) parts.push(report.pageSize);
  return parts.length === 0 ? null : parts.join(' · ');
}

/** The hover text: the phrase plus WHY the layout was chosen, when the bridge said. */
export function exportReportTitle(report: ExportReport | null): string | null {
  const phrase = describeExportReport(report);
  if (phrase === null) return null;
  return report?.layoutSource !== null && report?.layoutSource !== undefined
    ? `${phrase} — layout from ${report.layoutSource}`
    : phrase;
}

/** `text` with its middle left out when it is longer than `max`: the start and the ending stay. */
const middleOut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 13)}…${text.slice(-12)}`);

/**
 * A blocked item's name as it may be shown: a web address as its host and file name, anything else (embedded data, a
 * mail address, a relative path) as its kind. An address can carry a password, a signed query or a token in a folder
 * name, so none of those is ever part of the name.
 */
function blockedName(ref: string, kind: unknown): string {
  const word = typeof kind === 'string' && /^[a-z][a-z -]{0,23}$/i.test(kind) ? kind : 'item';
  let url: URL;
  try { url = new URL(ref.startsWith('//') ? `https:${ref}` : ref); } catch { return word; }
  if (!/^(https?|wss?):$/.test(url.protocol) || url.host === '') return word;
  const host = url.host.length > 48 ? `…${url.host.slice(-47)}` : url.host;
  const folders = url.pathname.split('/').slice(1);
  // Parameters after ";" and an encoded "?" or "#" are no part of the file's name either.
  const file = middleOut((folders.pop() ?? '').split(/;|%3b|%3f|%23/i)[0]!, 48);
  return `${host}${folders.length > 0 ? '/…' : ''}${file === '' ? '' : `/${file}`}`;
}

/** What a PDF was made without: `count` items, and in `refs` their names as they may be shown ({@link blockedName}; a
 *  name several items share is listed once with their number). The export's event brings the count alone. */
export interface ExportGap { count: number; refs: string[] }

/** How many items the page asked for while printing the service records at most. */
export const GAP_RECORD_LIMIT = 200;

/**
 * The remote content a PDF export left out, or `null` when none is recorded. The answer lists each reference in
 * `dependencies.remote`, those left out with `blocked: true`; the `export.generated` event carries only their number,
 * `remote_blocked`. An older bridge sends neither.
 */
export function exportGapOf(bag: unknown): ExportGap | null {
  if (typeof bag !== 'object' || bag === null) return null;
  const { dependencies, remote_blocked: n } = bag as { dependencies?: { remote?: unknown } | null; remote_blocked?: unknown };
  const remote = dependencies?.remote;
  const items = new Map<string, string>();
  for (const r of (Array.isArray(remote) ? remote : []) as unknown[]) {
    const { ref, kind, blocked } = (r ?? {}) as { ref?: unknown; kind?: unknown; blocked?: unknown };
    if (blocked === true && typeof ref === 'string' && ref !== '' && !items.has(ref)) items.set(ref, blockedName(ref, kind));
  }
  if (items.size > 0) {
    const shared = new Map<string, number>();
    for (const name of items.values()) shared.set(name, (shared.get(name) ?? 0) + 1);
    return { count: items.size, refs: [...shared].map(([name, n]) => (n === 1 ? name : `${name} (${n})`)) };
  }
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? { count: n, refs: [] } : null;
}

/** The thread line for a finished export: the file, what was printed when the bridge said, then what is missing
 *  ("PDF export ready — brochure_v3.pdf · 2 pages · A4 portrait"). The number is what the service recorded, which may
 *  not be everything. */
export function exportReadyText(format: string, file: string, report: ExportReport | null, gap: ExportGap | null = null): string {
  const phrase = describeExportReport(report);
  return `${format.toUpperCase()} export ready${gap === null ? '' : ', with content missing'} — ${file}${phrase === null ? '' : ` · ${phrase}`}`
    + (gap === null ? '' : ` · ${gap.count} remote item${gap.count === 1 ? '' : 's'} recorded as left out`);
}
