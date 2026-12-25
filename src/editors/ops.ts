import type { ChapterOp, DemoCut, DemoTake } from './demoCutModel.js';
import { deckOf, topSlideElements } from '../board/deck.js';
import { CHAPTER_OPS, DECK_OPS, LIMITS, type DeckOpType, type Op } from './protocol.js';

/**
 * Edits, as the host checks them before anything crosses the wire (DES-EDITOR-PLUGINS-001 §5.6,
 * EP-P1). Ops are TEXT and COLOURS, never markup: the engine applies `content-edit` as HTML and
 * `style-edit` verbatim, so the host is the one gate.
 *
 *  - `text.value` is sent as the operator typed it: the engine lands a content-edit as TEXT
 *    (interactive #250 — `<b>x</b>` is those characters, never markup), so escaping here would show
 *    the escapes on the page (EP-P2 found the double escape against the fixture that mirrors it).
 *  - `style` takes only `background` / `color`, each matching the colour grammar.
 *  - every anchor must be in the HOST's inventory of the current version (parsed with `DOMParser`,
 *    which runs no scripts) — never the plugin's own bridge.
 *  - `structural-change` is not an op; anything needing judgement goes through the composer.
 */

const NUM = String.raw`\s*-?(?:\d+(?:\.\d+)?|\.\d+)%?\s*`;
const COLOUR = new RegExp(
  '^(?:'
  + '#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})'
  + `|rgba?\\((?:${NUM},){2}${NUM}(?:,${NUM})?\\)`
  + `|hsla?\\(\\s*-?\\d+(?:\\.\\d+)?(?:deg)?\\s*,${NUM},${NUM}(?:,${NUM})?\\)`
  + '|var\\(--wi-[a-z0-9-]{1,40}\\)'
  // EP-P3 "Default": back to the document's own stylesheet (an inline `revert-layer`).
  + '|revert-layer'
  + ')$',
  'i',
);

/** A colour the host lets through: hex, numeric rgb/hsl, `revert-layer` ("Default"), or a learned-theme
 *  token `var(--wi-*)` the document defines. Anything else (`url(`, `;`, `}`, `expression`, a second declaration) is refused. */
export function isColour(value: string, themeTokens: ReadonlySet<string> = new Set()): boolean {
  if (!COLOUR.test(value)) return false;
  const tok = /^var\((--wi-[a-z0-9-]+)\)$/i.exec(value);
  return tok === null || themeTokens.has(tok[1]!.toLowerCase());
}

export interface Inventory {
  chapters?: ReadonlyMap<string, { title: string; take: string; takes: readonly DemoTake[] }>;
  /** Every `data-wid` in the version, with its slide/section ancestry. */
  wids: ReadonlyMap<string, { slide: string | null; section: string | null; text: string; deckN?: number }>;
  /** A deck's slides by `data-slide-id` (P-D1): their place, their own anchor and their title. */
  slides: ReadonlyMap<string, { n: number; wid: string | null; title: string; needsNoteSections?: true }>;
}

/** An anchor id the wire selector `[data-wid="…"]` names exactly: the engine's ids are of this shape. */
const SAFE_WID = /^[A-Za-z0-9_.:-]{1,100}$/;
/** A slide id as the engine mints and accepts them (interactive `core/deck.js` SAFE_ID). */
const SAFE_SLIDE = /^[A-Za-z0-9_-]{1,64}$/;

/** The host's own anchor inventory, from the version HTML it already holds. `DOMParser` runs no script.
 *  An id the selector could not name exactly, or one two elements share, is left out: an op on it
 *  could change the wrong element, or several (codex). */
/** Elements whose text is a part of its own: in a label their words are kept apart (EP-P3 — a picked
 *  section's chip read "How it worksFree rooms…" from the raw `textContent`). Inline parts stay joined. */
const BLOCK_PARTS = 'address,article,aside,blockquote,br,dd,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,td,th,tr,ul';

export function inventoryOf(html: string): Inventory {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Labels only: the parsed copy is the host's own, and no `before` is ever read from it.
  for (const el of Array.from(doc.querySelectorAll(BLOCK_PARTS))) el.append(doc.createTextNode(' '));
  const wids = new Map<string, { slide: string | null; section: string | null; text: string; deckN?: number }>();
  // P-D1: the top-level slide each anchor sits in, by its PLACE in the deck (never an anchor's index).
  const tops = topSlideElements(doc);
  const placeOf = (el: Element): number | undefined => {
    const i = tops.findIndex((t) => t === el || t.contains(el));
    return i < 0 ? undefined : i + 1;
  };
  const seen = new Map<string, number>();
  for (const el of Array.from(doc.querySelectorAll('[data-wid]'))) {
    const id = el.getAttribute('data-wid') ?? '';
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  for (const el of Array.from(doc.querySelectorAll('[data-wid]'))) {
    const id = el.getAttribute('data-wid');
    if (id === null || !SAFE_WID.test(id) || (seen.get(id) ?? 0) > 1 || wids.has(id)) continue;
    const slide = el.parentElement?.closest('[data-wid^="slide-"]')?.getAttribute('data-wid') ?? null;
    const section = el.parentElement?.closest('section[data-wid], [data-wid^="section-"]')?.getAttribute('data-wid') ?? null;
    const deckN = placeOf(el);
    wids.set(id, { slide, section, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), ...(deckN === undefined ? {} : { deckN }) });
  }
  // A deck's slides, the engine's own (P-D1): only ids the wire can name exactly, each once.
  const slides = new Map<string, { n: number; wid: string | null; title: string; needsNoteSections?: true }>();
  const ids = deckOf(html).filter((d) => d.id !== null && SAFE_SLIDE.test(d.id));
  for (const d of ids) {
    if (ids.filter((x) => x.id === d.id).length > 1) continue;
    slides.set(d.id!, { n: d.n, wid: d.wid, title: d.title, ...(d.needsNoteSections ? { needsNoteSections: true as const } : {}) });
  }
  return { wids, slides };
}

/** The theme tokens a document defines (`--wi-*` custom properties in its own styles). */
export function themeTokensOf(html: string): Set<string> {
  return new Set(Array.from(html.matchAll(/(--wi-[a-z0-9-]{1,40})\s*:/gi), (m) => m[1]!.toLowerCase()));
}

/** One wire item on interactive's deterministic feedback vocabulary (`feedbackBatch.ts`). `selector`
 *  is the element's `data-wid` itself — what the engine resolves (`regenerate.js`) and what studio's
 *  own batches send (`toWireItem`), never a CSS selector. */
export type WireItem =
  | { selector: string; type: 'content-edit'; value: string; before: string }
  | { selector: string; type: 'style-edit'; style: { background?: string; color?: string } }
  | { selector: string; type: 'remove' }
  // A deck op (P-D1) is posted to the deck route on its own (`POST /d/:doc/api/deck {expect_head, op}`),
  // never in a feedback batch; `selector` is the slide's id, for the host's own words about it.
  | { selector: string; type: 'chapter'; op: ChapterOp }
  | { selector: string; type: 'deck'; op: { type: DeckOpType; slide: string; after?: string | null; text?: string; allSections?: true } };

export type OpsCheck = { ok: true; items: WireItem[] } | { ok: false; code: 'bad_request' | 'too_large'; message: string };

// Only inventory ids reach here, and those match SAFE_WID: the id is the wire's selector.
const selectorOf = (wid: string): string => wid;

/** Validate a plugin's ops against the host's inventory and map them to wire items, or refuse all. */
export function checkOps(ops: unknown[], inv: Inventory, themeTokens: ReadonlySet<string> = new Set()): OpsCheck {
  if (ops.length === 0) return { ok: false, code: 'bad_request', message: 'no ops' };
  if (ops.length > LIMITS.writeOps) return { ok: false, code: 'too_large', message: `more than ${LIMITS.writeOps} ops` };
  let bytes = 0;
  try { bytes = new TextEncoder().encode(JSON.stringify(ops)).length; } catch { return { ok: false, code: 'bad_request', message: 'ops are not data' }; }
  if (bytes > LIMITS.writeBytes) return { ok: false, code: 'too_large', message: 'ops are too large' };
  // A chapter edit always lands alone as a new cut.
  const chapterOps = ops.filter(o => typeof o === 'object' && o !== null && (CHAPTER_OPS as readonly unknown[]).includes((o as { op?: unknown }).op));
  if (chapterOps.length > 0) {
    if (ops.length !== 1) return { ok: false, code: 'bad_request', message: 'a chapter op is a write of its own' };
    return checkChapterOp(chapterOps[0] as Record<string, unknown>, inv);
  }
  // A deck op is its own write (the engine lands one version per deck op): never mixed, never two.
  const deckOps = ops.filter((o) => typeof o === 'object' && o !== null && DECK_OPS.includes((o as { op?: unknown }).op as DeckOpType));
  if (deckOps.length > 0) {
    if (ops.length !== 1) return { ok: false, code: 'bad_request', message: 'a slide op is a write of its own' };
    return checkDeckOp(deckOps[0] as Record<string, unknown>, inv);
  }
  const items: WireItem[] = [];
  for (const raw of ops) {
    if (typeof raw !== 'object' || raw === null) return { ok: false, code: 'bad_request', message: 'an op is not an object' };
    const o = raw as Record<string, unknown>;
    const anchor = o['anchor'];
    if (typeof anchor !== 'string' || !inv.wids.has(anchor)) return { ok: false, code: 'bad_request', message: 'an op names an anchor not in this version' };
    const before = o['before'];
    if (before !== undefined && (typeof before !== 'string' || before.length > LIMITS.beforeChars)) {
      return { ok: false, code: 'bad_request', message: 'before is not text, or too long' };
    }
    switch (o['op']) {
      case 'text': {
        if (typeof o['value'] !== 'string' || typeof before !== 'string') return { ok: false, code: 'bad_request', message: 'a text op needs value and before' };
        items.push({ selector: selectorOf(anchor), type: 'content-edit', value: o['value'], before });
        break;
      }
      case 'style': {
        const st = o['style'];
        if (typeof st !== 'object' || st === null) return { ok: false, code: 'bad_request', message: 'a style op needs style' };
        const keys = Object.keys(st);
        if (keys.length === 0 || keys.some((k) => k !== 'background' && k !== 'color')) {
          return { ok: false, code: 'bad_request', message: 'style takes only background and color' };
        }
        const style: { background?: string; color?: string } = {};
        for (const k of keys as ('background' | 'color')[]) {
          const v = (st as Record<string, unknown>)[k];
          if (typeof v !== 'string' || !isColour(v.trim(), themeTokens)) return { ok: false, code: 'bad_request', message: `${k} is not a colour` };
          style[k] = v.trim();
        }
        items.push({ selector: selectorOf(anchor), type: 'style-edit', style });
        break;
      }
      case 'remove':
        items.push({ selector: selectorOf(anchor), type: 'remove' });
        break;
      default:
        return { ok: false, code: 'bad_request', message: `unknown op ${String(o['op'])}` };
    }
  }
  return { ok: true, items };
}

/** One deck op, checked against the host's own slide inventory of the current version. */
function checkDeckOp(o: Record<string, unknown>, inv: Inventory): OpsCheck {
  const type = o['op'] as DeckOpType;
  const slide = o['slide'];
  if (typeof slide !== 'string' || !inv.slides.has(slide)) return { ok: false, code: 'bad_request', message: 'a slide op names a slide not in this version' };
  const after = o['after'];
  const needsAfter = type === 'slide-insert' || type === 'slide-move';
  if (needsAfter && !(after === null || (typeof after === 'string' && inv.slides.has(after)))) {
    return { ok: false, code: 'bad_request', message: 'after names a slide not in this version (null = first)' };
  }
  if (type === 'notes-set' && (typeof o['text'] !== 'string' || (o['text'] as string).length > LIMITS.notesChars)) {
    return { ok: false, code: 'bad_request', message: 'notes are text, at most 20000 characters' };
  }
  const allSections = type === 'notes-set' && inv.slides.get(slide)?.needsNoteSections === true;
  if (allSections && o['allSections'] !== true) return { ok: false, code: 'bad_request', message: 'Open all speaker notes in the latest slide editor before saving.' };
  const op = {
    type, slide,
    ...(allSections ? { allSections: true as const } : {}),
    ...(needsAfter ? { after: after as string | null } : {}),
    ...(type === 'notes-set' ? { text: o['text'] as string } : {}),
  };
  return { ok: true, items: [{ selector: slide, type: 'deck', op }] };
}

export type { Op };

/** The cut read by the host is the authority for chapter ids and take durations. */
export function chapterInventoryOf(cut: Pick<DemoCut, 'chapters' | 'takes'>): Inventory {
  const chapters = new Map<string, { title: string; take: string; takes: readonly DemoTake[] }>();
  for (const c of cut.chapters) {
    if (!/^[a-z0-9-]{1,64}$/.test(c.id) || cut.chapters.filter(x => x.id === c.id).length !== 1) continue;
    chapters.set(c.id, { title: c.title, take: c.take, takes: cut.takes[c.id] ?? [] });
  }
  return { wids: new Map(), slides: new Map(), chapters };
}
function checkChapterOp(o: Record<string, unknown>, inv: Inventory): OpsCheck {
  const fail = (message: string): OpsCheck => ({ ok: false, code: 'bad_request', message });
  const id = o['chapter'];
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id) || !inv.chapters?.has(id)) return fail('chapter not in this cut');
  const chapter = inv.chapters.get(id)!;
  let op: ChapterOp;
  switch (o['op']) {
    case 'chapter-move': {
      const after = o['after'];
      if (!(after === null || (typeof after === 'string' && /^[a-z0-9-]{1,64}$/.test(after) && inv.chapters.has(after) && after !== id))) return fail('after must be another chapter, or null');
      op = { op: 'chapter-move', chapter: id, after }; break;
    }
    case 'chapter-rename': {
      const title = o['title'];
      if (typeof title !== 'string' || title.trim().length === 0 || title.length > 80 || /[\r\n]/.test(title)) return fail('title is one line, 1–80 characters');
      op = { op: 'chapter-rename', chapter: id, title }; break;
    }
    case 'chapter-trim': {
      const a = o['inSec'], b = o['outSec'];
      const duration = chapter.takes.find(t => t.file === chapter.take)?.durationSec;
      if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b) || duration === undefined || !Number.isFinite(duration) || a < 0 || b - a < 0.5 || b > duration) return fail('trim must keep at least 0.5 seconds within the take');
      op = { op: 'chapter-trim', chapter: id, inSec: a, outSec: b }; break;
    }
    case 'chapter-take': {
      const take = o['take'];
      if (typeof take !== 'string' || !/^_take-[a-z0-9-]+-\d+\.webm$/.test(take) || !chapter.takes.some(t => t.file === take)) return fail('take not in this chapter');
      op = { op: 'chapter-take', chapter: id, take }; break;
    }
    default: return fail('unknown chapter op');
  }
  return { ok: true, items: [{ type: 'chapter', selector: id, op }] };
}
