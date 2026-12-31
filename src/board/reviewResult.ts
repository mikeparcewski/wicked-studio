import type { CoreEvent, SessionView, WorkUnit } from '../api/types.js';
import { isOver } from './jobState.js';

/**
 * WHO REVIEWED THE WORK, as crew's service sends it (`WorkUnit.review`, `SessionView.review`; api-types 0.249.0). The
 * service decides it from the typed record and words it from its one versioned table. Studio shows it as sent: it holds no
 * level, no threshold, no colour rule and no wording. {@link NO_REVIEW_LEVEL} is for a service from before the field.
 *
 * `null`: nothing to review (crew's own machinery ran it). `undefined`: the service does not say.
 */
export interface ReviewResult {
  /** Whether a finished review accepted the work. */
  reviewed: boolean;
  /** Whether another agent's finished review accepted it. */
  independent: boolean;
  /** Whether any check by an agent is on record, whatever it found (an older record, a judge or a refusal too); null: the
   *  service could not find out, which is never "nothing". */
  checked: boolean | null;
  level: number | null;
  /** What happened, in the service's words. */
  line: string;
  /** The rating, for its own place beside the words; null when there is none. */
  rating: string | null;
  explanation: string;
  /** How to tint it: a class name, nothing Studio reads. */
  tone: string;
  /** The review by another agent the job requires, apart from a judge; null when it requires none. */
  required: { met: boolean; words: string } | null;
  judge: { words: string } | null;
  /** The bare result, where the review came to one: "Review passed". */
  verdict: string | null;
  attempt: number | null;
  /** The version of the table that gave it. */
  version: number | null;
}
export type Review = ReviewResult | null | undefined;

export const NO_REVIEW_LEVEL = 'Review level not available';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const wordsOf = (v: unknown): string | null => (isRecord(v) && typeof v['words'] === 'string' && v['words'] !== '' ? v['words'] : null);

/** The result on a view or a step. A shape Studio cannot read is "does not say", never a review. */
export function reviewOf(holder: unknown): Review {
  if (!isRecord(holder)) return undefined;
  const r = holder['review'];
  if (r === null) return null;
  if (!isRecord(r) || typeof r['words'] !== 'string' || r['words'] === '' || typeof r['reviewed'] !== 'boolean') return undefined;
  const required = wordsOf(r['required']);
  const judge = wordsOf(r['judge']);
  const version = isRecord(r['policy']) ? r['policy']['version'] : null;
  return {
    reviewed: r['reviewed'],
    independent: r['independent'] === true,
    checked: typeof r['checked'] === 'boolean' ? r['checked'] : r['reviewed'] ? true : null,
    level: typeof r['level'] === 'number' ? r['level'] : null,
    line: r['words'],
    rating: typeof r['rating'] === 'string' && r['rating'] !== '' ? r['rating'] : null,
    explanation: typeof r['explanation'] === 'string' ? r['explanation'] : '',
    tone: typeof r['tone'] === 'string' && /^[a-z]+$/.test(r['tone']) ? r['tone'] : 'neutral',
    required: required === null ? null : { met: (r['required'] as Record<string, unknown>)['met'] === true, words: required },
    judge: judge === null ? null : { words: judge },
    verdict: wordsOf(r['verdict']),
    attempt: typeof r['attempt'] === 'number' ? r['attempt'] : null,
    version: typeof version === 'number' ? version : null,
  };
}

/**
 * The attempt on which the lead only checked attempt `about` of another agent's step: the engine starts that check right after
 * the attempt it reads, and the step's review stays on the work. `null` unless the step's own record says that it counts and
 * that nothing on it was started since. `accepted`: the lead's only word on exactly `about` is also its last, an undisputed
 * acceptance; a person or a council can let a step count that the lead refused.
 */
function leadCheck(unit: WorkUnit, about: number, accepted: boolean): number | null {
  const { last_attempt: last, member_step: step } = unit as WorkUnit & { last_attempt?: unknown; member_step?: unknown };
  if (unit.status !== 'done' || last !== about + 1 || !isRecord(step) || step['counted'] !== true || step['replanned'] === true || step['reviewing'] != null) return null;
  if (!accepted) return about + 1;
  const words: unknown[] = Array.isArray(step['reviews']) ? step['reviews'] : [];
  const word = words[words.length - 1];
  if (!isRecord(word) || word['verdict'] !== 'accepted' || word['held'] != null || word['dispute'] != null) return null;
  return word['reviewedAttempt'] === about && words.filter((w) => isRecord(w) && w['reviewedAttempt'] === about).length === 1 ? about + 1 : null;
}

/** Whether the live log shows newer work on `unit` than the attempt `review` is about (the view is read again shortly). The
 *  one start of the lead's check is none; any other is, also where the view is older than the log and still says it counts. */
function overtaken(review: Review, events: readonly CoreEvent[] | null | undefined, unit: WorkUnit, accepted = true): boolean {
  if (review == null || review.attempt === null) return false;
  const about = review.attempt;
  const newer = (events ?? []).flatMap((e) => (e.type === 'unitDispatched' && e.ord === unit.ord && typeof e.attempt === 'number' && e.attempt > about ? [e.attempt] : []));
  return newer.length > 1 || (newer.length === 1 && newer[0] !== leadCheck(unit, about, accepted));
}

/** One step's review; null while a newer attempt is running. */
export function stepReview(units: readonly WorkUnit[] | undefined, events: readonly CoreEvent[] | null | undefined, ord: number | null | undefined): Review {
  const unit = (units ?? []).find((u) => u.ord === ord);
  if (unit === undefined) return null;
  const review = reviewOf(unit);
  return overtaken(review, events, unit) ? null : review;
}

/** The whole job's review; null while any step runs again. */
export function jobReview(view: SessionView, events: readonly CoreEvent[] | null | undefined): Review {
  return view.units.some((u) => overtaken(reviewOf(u), events, u)) ? null : reviewOf(view);
}

/** The review to state openly at an ended job's result; null while it runs, and where another agent accepted the work (the
 *  pages behind the result say that). A job that ended without a result has a line only when something was checked. */
export function endedReview(view: SessionView): Review {
  const review = reviewOf(view);
  if (review === null || review?.independent === true) return null;
  if (view.session.status === 'completed') return review;
  return isOver(view.session.status) && review?.checked === true ? review : null;
}

/** The one line to show; null when there is nothing to say. */
export function reviewLine(review: Review): string | null {
  return review === null ? null : review?.line ?? NO_REVIEW_LEVEL;
}

/** The seats whose separate review of this step the engine accepted, as another agent's: its own record
 *  (`assurance.reviews`), which stays when the work changes afterwards. A judge's entry is no review. */
function passedBy(unit: WorkUnit): string[] {
  const kept: unknown = (unit as { assurance?: { reviews?: unknown } | null }).assurance?.reviews;
  return (Array.isArray(kept) ? kept : []).filter((r): r is { seat: string } => isRecord(r) && r['role'] === 'evaluator' && r['outcome'] === 'pass'
    && r['accepted'] === true && r['method'] === 'other_agent' && typeof r['seat'] === 'string').map((r) => r.seat);
}

/**
 * Another agent's accepted review that no longer counts for the work as it is now, or of which nobody can say whether it does:
 * the pass is on record, and the service calls neither that step nor the job reviewed. `review` is the job's, in the service's
 * words; `by` the seats that gave the passes. `null` = nothing of the kind: it counts, there never was one, only another step
 * was not reviewed, or a review asked for changes.
 */
export function lapsedReview(view: SessionView, events: readonly CoreEvent[] | null | undefined): { review: ReviewResult; by: string[] } | null {
  // A warning, never a mark: it needs no acceptance by the lead, only that no step runs again.
  const review = view.units.some((u) => overtaken(reviewOf(u), events, u, false)) ? null : reviewOf(view);
  if (review == null || review.reviewed || review.checked === true) return null;
  const by = view.units.flatMap((u) => (reviewOf(u)?.reviewed === false ? passedBy(u) : []));
  return by.length > 0 ? { review, by } : null;
}
