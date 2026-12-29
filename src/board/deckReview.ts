import { isOver } from './jobState.js';
import { besideOf, type SideEntry } from './sideVersion.js';
import type { DeckProposal, DeckReview, SlideReview } from '../api/interactive.js';
import { adaptInstruction, audienceLabel, type AudiencePreset, type DeckSlide, type Length } from './deck.js';

/**
 * The deck's review as the host draws it (DES-PRESENTATION-EDITOR-001 P-D1; decisions D3, D4, D5, D8).
 * Pure. Approvals are review records only, never delivery gates (D4); one carries forward to a newer
 * version only while the slide's content hash is unchanged (D5) — the engine says so per slide
 * (`current`), and this only puts it in words.
 */

export type BadgeState = 'approved' | 'stale' | 'changes' | 'none';

export interface ReviewRow {
  slide: DeckSlide;
  state: BadgeState;
  /** The badge's words: "Approved", "Approved on version 4 — changed since", "Changes asked: …". */
  words: string;
  /** The version the decision was given on, when there is one. */
  on: number | null;
  note: string | null;
}

function badgeOf(r: SlideReview | undefined): Omit<ReviewRow, 'slide'> {
  const d = r?.decision ?? null;
  if (d === null) return { state: 'none', words: 'Not reviewed', on: null, note: null };
  if (!d.current) {
    const was = d.decision === 'approved' ? 'Approved' : 'Changes asked';
    return { state: 'stale', words: `${was} on version ${d.version} — changed since`, on: d.version, note: d.note };
  }
  if (d.decision === 'approved') return { state: 'approved', words: `Approved on version ${d.version}`, on: d.version, note: d.note };
  return { state: 'changes', words: d.note === null ? 'Changes asked' : `Changes asked: ${d.note}`, on: d.version, note: d.note };
}

/** Each slide of the version shown, with its review. Slides are matched by `data-slide-id`. */
export function reviewRows(slides: readonly DeckSlide[], review: DeckReview | null): ReviewRow[] {
  const by = new Map((review?.slides ?? []).filter((s) => s.slide_id !== null).map((s) => [s.slide_id!, s]));
  return slides.map((slide) => ({ slide, ...badgeOf(slide.id === null ? undefined : by.get(slide.id)) }));
}

/** One line: "2 of 4 approved · 1 changed since · 1 asks for changes". */
export function reviewSummary(rows: readonly ReviewRow[]): string {
  const n = (s: BadgeState): number => rows.filter((r) => r.state === s).length;
  const parts = [`${n('approved')} of ${rows.length} approved`];
  if (n('stale') > 0) parts.push(`${n('stale')} changed since review`);
  if (n('changes') > 0) parts.push(`${n('changes')} ask${n('changes') === 1 ? 's' : ''} for changes`);
  return parts.join(' · ');
}

/** Where an audience proposal stands for the version on screen: still being written, ready to compare, or
 *  stopped — its run ended without landing a version (studio#771). */
export type ProposalView =
  | { state: 'none' }
  | { state: 'waiting'; base: number; audience: string }
  | { state: 'stopped'; base: number; audience: string; how: 'cancelled' | 'failed' | 'ended' }
  | { state: 'ready'; base: number; proposed: number; audience: string }
  /** The rewrite met a newer version and stands beside it: that version stays the deck. */
  | { state: 'beside'; base: number; made: SideEntry; audience: string }
  /** It stood beside, and was made the deck since, as version `as` (by whom is not on record): only recording it as kept is left. */
  | { state: 'chosen'; base: number; as: number; audience: string };

/** The fields of a run the proposal's run is found by (a `GET /runs` session). */
export interface ProposalRunLike { id: string; workflow_id?: string | null; status: string; project_id?: string | null; created_at?: number; ended_at?: number; problem?: string }

/** Where a run's start is known: it is launched AFTER the proposal opens (DeckReview opens it, then posts the batch), on the
 *  same daemon's clock: one second covers `created_at`'s whole-second rounding. */
const RUN_SLACK_S = 1;

/** The document and the RESERVED number of an edit run, as crew writes them first in its problem (`editProblem`). */
const EDIT_MARK = /document "([^"]+)" \(editing version (\d+)\)/;
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * studio#771: the run a proposal waits for. Nothing stored names it, so it is bound by what crew writes into the run:
 *  - its document, and that what it was asked is this proposal's rewrite (the audience's own words): any other edit of the
 *    deck is another job;
 *  - the number the document service RESERVED for the batch. That is no version of the deck and never the base: it lies
 *    above every version there was, so above the base. A dropped proposal leaves a newer version behind, and the next
 *    proposal adapts that one: an earlier proposal's number is then below this base;
 *  - only "Try again" adapts the same base twice, and only after the earlier run ended: a run that had ended when this
 *    proposal opened, or that ended at a time nobody recorded, is not this one's.
 * Crew records no start for an edit run today (`created_at` is absent); where one comes, a run from before does not count.
 * Of what is left the newest number; `null` when none is listed (the proposal keeps waiting).
 */
export function proposalRun(runs: readonly ProposalRunLike[], p: DeckProposal | null, projectId: string, docId: string): ProposalRunLike | null {
  if (p === null) return null;
  const at = Date.parse(p.at) / 1000;
  if (!Number.isFinite(at)) return null;
  const asked = flat(adaptInstruction({ preset: p.preset, label: p.label }, 'keep').split(' Keep what the slide is for')[0]!);
  let found: { run: ProposalRunLike; number: number } | null = null;
  for (const run of runs) {
    if (run.workflow_id !== 'interactive-edit' || (run.project_id ?? 'default') !== projectId || typeof run.problem !== 'string') continue;
    const mark = EDIT_MARK.exec(run.problem);
    const number = Number(mark?.[2]);
    if (mark === null || mark[1] !== docId || !(number > p.base) || !flat(run.problem).includes(`: ${asked} Keep what the slide is for`)) continue;
    if (typeof run.created_at === 'number' && run.created_at < at - RUN_SLACK_S) continue;
    if (typeof run.ended_at === 'number' ? run.ended_at < at : isOver(run.status)) continue;
    if (found === null || number > found.number) found = { run, number };
  }
  return found?.run ?? null;
}
/** How long a finished rewrite may take to become a version before it is called stopped. */
const SAVING_S = 20;

/** Whether everything from the base to the head was made by hand: then the head is the person's own change, not the proposal. */
function onlyByHand(list: readonly SideEntry[], base: number, head: number): boolean {
  let v = list.find((x) => x.version === head);
  for (let steps = 0; v !== undefined && v.version > base && steps <= list.length; steps += 1) {
    if (v.run_id !== null) return false;
    if (v.parent === base) return true;
    v = list.find((x) => x.version === v!.parent);
  }
  return false;
}

/** The version a person made of side version `side` (a fork of it), where the head is that version or was made from it;
 *  `null` when nobody did, or when it was undone since: then it stands beside again. */
function madeCurrent(list: readonly SideEntry[], side: number, head: number): number | null {
  let v = list.find((x) => x.version === head);
  for (let steps = 0; v !== undefined && steps <= list.length; steps += 1) {
    if (v.kind === 'fork' && v.parent === side) return v.version;
    v = list.find((x) => x.version === v!.parent);
  }
  return null;
}

/** `list`: the deck's versions, when read. Without it the head is taken for the proposal, as before. */
export function proposalView(p: DeckProposal | null, head: number, run: ProposalRunLike | null = null, list: ReadonlyArray<SideEntry & { created_at?: string }> | null = null, now: number = Date.now()): ProposalView {
  if (p === null) return { state: 'none' };
  const audience = audienceLabel({ preset: p.preset, label: p.label });
  const at = Date.parse(p.at);
  const side = (list ?? []).filter((v) => besideOf(v) !== null && v.parent === p.base && (run === null ? !(Date.parse(v.created_at ?? '') < at) : v.run_id === run.id)).at(-1);
  if (side !== undefined) {
    const as = madeCurrent(list ?? [], side.version, head);
    return as !== null ? { state: 'chosen', base: p.base, as, audience } : { state: 'beside', base: p.base, made: side, audience };
  }
  if (head > p.base && !(list !== null && onlyByHand(list, p.base, head))) return { state: 'ready', base: p.base, proposed: head, audience };
  // The run behind it ended and no version landed: nothing will — say so, never "a helper is working".
  // A run that has just finished is still being saved: only when no version came of it for a while did it end without one.
  const saving = run?.status === 'completed' && typeof run.ended_at === 'number' && now / 1000 - run.ended_at < SAVING_S;
  if (run !== null && isOver(run.status) && !saving) {
    return { state: 'stopped', base: p.base, audience, how: run.status === 'completed' ? 'ended' : run.status as 'cancelled' | 'failed' };
  }
  return { state: 'waiting', base: p.base, audience };
}

/** One structural item of an audience change: the slide, by its own anchor, and what to do with it. */
export interface AdaptItem { selector: string; type: 'structural-change'; instruction: string }

/**
 * The items an audience change sends (D3): one rewrite per slide, by the slide's own anchor. With
 * `keepApproved`, a slide whose approval still holds (`approved`, current) is left as it is.
 */
export function adaptItems(
  rows: readonly ReviewRow[],
  audience: { preset: AudiencePreset; label?: string | null },
  length: Length,
  keepApproved: boolean,
): AdaptItem[] {
  const instruction = adaptInstruction(audience, length);
  return rows
    .filter((r) => r.slide.wid !== null && !(keepApproved && r.state === 'approved'))
    .map((r) => ({ selector: r.slide.wid!, type: 'structural-change', instruction }));
}
