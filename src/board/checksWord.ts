import type { CoreEvent, RunAcceptanceView, SessionView } from '../api/types.js';
import { attemptBefore, gateVerdict } from '../components/gateVerdictModel.js';
import { durableFloorOverrides, sessionQe, type AssuranceReceipt } from './assuranceModel.js';
import { isOver } from './jobState.js';

/**
 * What an acceptance answer that is NOT satisfied means for the Run panel's "Checks and evidence". Crew's gate denies
 * whatever it has no pass for, so "not satisfied" is also the answer of every job no QE run has judged yet. Only a
 * recorded result is "Not passed"; the rest is said on its own evidence, and what nobody knows stays neutral:
 *
 *  - `failed`       a QE verdict that is not a pass, a failed or altered walkthrough, a rule that denied, a step or a
 *                   repository check of the job itself that failed; also an answer without a gate, which says no more;
 *  - `unavailable`  crew could not read the ledger, the verdict or what the job requires, or its answer did not arrive;
 *  - `due`          QE passed this attempt, and the walkthrough the job needs is still to come;
 *  - `walkthrough`  a walkthrough the job needs was never verified, though its step or the job is done;
 *  - `off`/`waived` the job's own QE decision, read as strictly as crew's delivery reads it;
 *  - `earlier`      the recorded pass belongs to an earlier attempt;
 *  - `pending`      no verdict, and the job is still going;
 *  - `none`         no verdict, and the job is over; or the answer is not about this job, or names no place to look.
 */
export type Unsatisfied = 'failed' | 'unavailable' | 'due' | 'walkthrough' | 'off' | 'waived' | 'earlier' | 'pending' | 'none';
export type Unchecked = Exclude<Unsatisfied, 'failed'>;

/** Crew says only in words that it could not read what the job must prove (`failClosed`, qe/acceptance.ts). */
const REQUIREMENT_UNREAD = /\(unknown ⇒ deny\)\s*$/;
/** The ordinary start of a job whose plan is being worked out arrives as the same kind of answer: that is no fault. */
const SCOPING = /\bstill being scoped\b/;
/** The other two ordinary starts, in crew's fixed sentences (`acceptanceRequirementOf`, qe/acceptance.ts). */
const NO_STEPS_YET = "the run's plan has no planned steps yet (unknown ⇒ deny)";
const NOT_ACCEPTED_YET = "the run's plan is not accepted yet, so which of its steps re-verify evidence cannot be read (unknown ⇒ deny)";
/** A walkthrough that is only not there yet, as against one that failed or was altered: the words are all crew sends. */
const MISSING = /\(missing ⇒ deny\)\s*$/;
const FAILED_UNIT: ReadonlySet<string> = new Set(['rejected', 'failed', 'denied']);

/** The parts of the ledger read the panel's type leaves out. */
interface LedgerRead { error?: unknown; verdict?: { verdict?: unknown } | null }

/** What the step itself recorded (its receipt and QE record), beyond the panel's types. */
interface OwnRecord {
  last_attempt?: unknown;
  qe_review?: { outcome?: unknown } | null;
  assurance?: { attempt?: unknown; repoChecksAttempt?: unknown; reviews?: Array<{ ord?: unknown; attempt?: unknown; outcome?: unknown } | null> } | null;
}

/**
 * Did a review of the step itself ask for changes on the attempt its receipt is about? `qe_review` names no attempt and the
 * engine leaves the last one standing when a later attempt runs no reviewer, so it counts only where there was one attempt.
 */
function reviewFailed(ord: number, own: OwnRecord): boolean {
  const receipt = own.assurance;
  const reviews = Array.isArray(receipt?.reviews) ? receipt.reviews : [];
  return reviews.some((r) => r?.outcome === 'changes_requested' && r.ord === ord && typeof r.attempt === 'number' && r.attempt === receipt?.attempt)
    || (own.last_attempt === 0 && own.qe_review?.outcome === 'fail');
}

/**
 * The attempt the step's repository checks belong to, only when its own numbers prove it: as strict as crew
 * (`core/review-answers.ts`). A partial re-run names none, and a newer report can stand beside an older number.
 */
function checksAttempt(own: OwnRecord): number | null {
  const at = own.assurance?.repoChecksAttempt;
  return typeof at === 'number' && at === own.assurance?.attempt && at === own.last_attempt ? at : null;
}

/**
 * Did a check of the job itself fail, with nobody's override on that very attempt, and has no later attempt of the same
 * step made up for it? A refused step counts always. An attempt nobody can prove is not
 * covered by an override: it may be a newer one. The step's report leads over a log that lags behind.
 */
export function stepFailed(view: SessionView, events: readonly CoreEvent[], receipt: AssuranceReceipt | null): boolean {
  const overrides = [...(receipt?.operatorJudges ?? []), ...durableFloorOverrides(view)].flatMap((j) => (j.floorOverride === undefined ? [] : [j.floorOverride]));
  const overridden = (ord: number, attempt: number | null): boolean => attempt !== null && overrides.some((o) => o.ord === ord && o.attempt === attempt);
  return view.units.some((u) => {
    const record = u as unknown as OwnRecord;
    if (FAILED_UNIT.has(u.status) || reviewFailed(u.ord, record)) return true;
    const latest = attemptBefore(events, u.ord);
    const read = gateVerdict(events, u.ord);
    const own = read !== null && read.ord === u.ord ? read : null;
    if (own?.outcome === 'fail' && !overridden(u.ord, own.attempt)
      && !(u.status === 'done' && own.attempt !== null && latest !== null && latest > own.attempt)) return true;
    const madeUp = own?.outcome === 'pass' && own.deterministicPass && own.attempt !== null
      && typeof record.last_attempt === 'number' && own.attempt >= record.last_attempt;
    return u.repo_checks?.passed === false && !madeUp && !overridden(u.ord, checksAttempt(record));
  });
}

/** The decision that lets a job go without a QE verdict: crew's own rule (`qeDecisionBypasses`), anything else is not one. */
function bypass(view: SessionView, events: readonly CoreEvent[] | null): 'off' | 'waived' | null {
  const qe = sessionQe(view, events);
  if (qe === null || qe.reason.trim() === '') return null;
  if (qe.status === 'skipped' && qe.basis === 'operator') return 'off';
  return qe.status === 'waived' && qe.basis === 'diff' ? 'waived' : null;
}

/**
 * Is the plan really still open, by the job itself? Nothing is done yet, and it has no steps or its plan waits for approval:
 * crew sends the "not accepted yet" sentence for an accepted plan it cannot read, too, and that is a fault.
 */
function planOpen(view: SessionView, reason: string): boolean {
  if (isOver(view.session) || view.units.some((u) => u.status === 'done')) return false;
  if (reason === NO_STEPS_YET) return view.units.length === 0;
  const plan = (view.session as { team_plan?: { accepted?: unknown; pending?: unknown } | null }).team_plan;
  return reason === NOT_ACCEPTED_YET && plan?.pending != null && plan.accepted == null;
}

export function unsatisfiedChecks(view: SessionView, read: RunAcceptanceView, events: readonly CoreEvent[] | null, receipt: AssuranceReceipt | null): Unsatisfied {
  const gate = read.gate as RunAcceptanceView['gate'] | undefined;
  if (gate === undefined || gate === null) return 'failed';
  // An answer about another job is no evidence about this one.
  if (read.runId !== view.session.id) return stepFailed(view, events ?? [], receipt) ? 'failed' : 'none';
  if (gate.verdict !== null && gate.verdict !== undefined && gate.verdict !== 'PASS') return 'failed';
  if ((read.summary?.walkthrough?.failed ?? 0) > 0 || read.conformance?.denied === true) return 'failed';
  const unproven = (read.walkthrough?.roots ?? []).filter((r) => !r.satisfied);
  if (unproven.some((r) => !MISSING.test(r.reason))) return 'failed';
  if (stepFailed(view, events ?? [], receipt)) return 'failed';
  const ledger = read.acceptance as LedgerRead | null | undefined;
  const recorded = gate.verdict === 'PASS' ? null : ledger?.verdict?.verdict ?? null;
  // A recorded word the gate did not take over is an earlier attempt's pass, or no word crew knows.
  if (ledger?.error !== undefined || (REQUIREMENT_UNREAD.test(gate.reason ?? '') && !SCOPING.test(gate.reason) && !planOpen(view, gate.reason)) || (recorded !== null && recorded !== 'PASS')) return 'unavailable';
  const over = isOver(view.session);
  if (unproven.some((r) => over || view.units.some((u) => u.status === 'done' && u.id.endsWith(`:${r.stepId}`)))) return 'walkthrough';
  if (gate.verdict === 'PASS' && unproven.length > 0) return 'due';
  const without = bypass(view, events);
  if (without !== null) return without;
  if (recorded === 'PASS') return 'earlier';
  return over || ledger === null || ledger === undefined || gate.verdict === 'PASS' ? 'none' : 'pending';
}

/** The section's one word. */
export function uncheckedWord(kind: Unchecked): string {
  switch (kind) {
    case 'unavailable': return 'Status unavailable';
    case 'due': return 'Walkthrough still to come';
    case 'walkthrough': return 'Walkthrough not verified';
    case 'off': return 'QE acceptance off';
    case 'waived': return 'QE acceptance not needed';
    case 'earlier': return 'Earlier QE result';
    case 'pending': return 'No QE verdict yet';
    case 'none': return 'No QE verdict';
  }
}

/** The same, as the sentence in the open section. `at.nothingYet`: no step has finished; `at.qePassed`: a QE pass is on record. */
export function uncheckedLine(kind: Unchecked, at: { nothingYet: boolean; qePassed: boolean }): string {
  switch (kind) {
    case 'unavailable': return 'The QE result couldn’t be read.';
    case 'due': return 'QE acceptance passed. The walkthrough this job needs is still to come.';
    case 'walkthrough': return `${at.qePassed ? 'QE acceptance passed. ' : ''}The walkthrough this job needs was not verified.`;
    case 'off': return 'QE acceptance is off for this job, so there is no QE verdict.';
    case 'waived': return 'This change didn’t need QE acceptance, so there is no QE verdict.';
    case 'earlier': return 'An earlier QE check recorded PASS. The latest attempt has no verdict.';
    case 'pending': return at.nothingYet ? 'Nothing has been checked yet.' : 'QE acceptance has no verdict for this job yet.';
    case 'none': return 'No QE verdict that counts for this job is recorded.';
  }
}

/** Beside "Not passed" when a check of the job itself failed and crew's answer did not arrive. */
export const FAILED_UNREAD = 'A check of this job did not pass. The QE result couldn’t be read.';
