import { closingAnswer } from './answerContext.js';
import { NO_REVIEW_LEVEL, reviewLine, reviewOf, type Review } from './reviewResult.js';
import type { CoreEvent, SessionView } from '../api/types.js';
import { liveExecutingOrd } from '../api/run-state.js';
import { deliveryOf, hasDeliveredRef, prNumberOf } from '../components/delivery.js';
import type { ChainModel } from './chainModel.js';

/**
 * THE RUN AS A CONVERSATION (DES-CHAT-NATIVE-RUN, operator 2026-10-17: "I never see a clean simple chat
 * display"). Pure: what the thread says for one run, rebuilt from what crew already records — the run's units
 * (each finished step's captured output), its gate events (what was asked, what you answered) and its delivery.
 * The same model serves a live run and an old one opened fresh: nothing here needs the browser to have watched.
 *
 * The thread renders, in order: the plan (who proposed it, its steps), your answers to its gates (your own
 * bubbles), one message per finished step (its output, concise), and — once the run ends — one final message.
 * The run's status, phases, agents, checks and spend are the details panel's, not the thread's.
 */

export interface StepMessage {
  ord: number;
  /** The unit key the output route resolves (`<runId>:<key>` → `<key>`). */
  key: string;
  /** The step's plain name ("Research", "Build", "Review"). */
  label: string;
  /** The seat that did it, when one did. */
  cli: string | null;
  state: 'done' | 'rejected';
  /** Which attempt's words these are: a step that ran again (a resume, a retry) is read again (codex r1 #2). */
  version: string;
  /** The completed synthesis step of a sourced report can carry its Markdown in a packet. */
  sourcedReport?: boolean;
}

export interface DecisionMessage {
  ord: number;
  at: number;
  /** What was done, in words: "Approved the plan", "Approved", "Sent it back", "The job retried automatically". */
  text: string;
  /** Who acted (J4 0.16.6: the thread said "Sent it back" for the engine's own rounds): you answered a question the job
   *  asked, or the job decided on its own. */
  by: 'you' | 'job';
}

/** The step words the thread uses for a unit key or catalog id (one vocabulary with the chain line). */
const STEP_WORDS: Record<string, string> = {
  understand: 'Research', 'pa-scope': 'Plan', recon: 'Research', research: 'Research', build: 'Build', test: 'Test',
  review: 'Review', critique: 'Review', security_review: 'Security check', deliver: 'Deliver', design: 'Design',
  architecture: 'Architecture', test_plan: 'Test plan', produce: 'Write', walkthrough_review: 'Walkthrough',
};

export function stepWord(key: string): string {
  const base = key.replace(/#\d+$/, '');
  if (STEP_WORDS[base] !== undefined) return STEP_WORDS[base]!;
  const s = base.replace(/[-_]+/g, ' ').trim();
  return s === '' ? 'Step' : s[0]!.toUpperCase() + s.slice(1);
}

export function unitKeyOf(runId: string, unit: { id: string; ord: number }): string {
  return unit.id.startsWith(`${runId}:`) ? unit.id.slice(runId.length + 1) : `u${unit.ord}`;
}

/** A unit that plans the run (the PA's scope step): its words are the plan message, not a step message. */
function isPlanningUnit(key: string): boolean {
  return key === 'pa-scope' || key === 'scope';
}

/** The finished steps that speak in the thread, in run order. The deliver step speaks in the final message. */
/**
 * `events`: the run's log — each step's own dispatch attempts (`unitDispatched{ord, attempt}`) version its words, so a
 * step that ran again is read again while the others keep theirs (codex r2 #1: the session's `attempt` is the
 * cursor's, and resets when the cursor moves).
 */
export function stepMessages(view: SessionView, events: readonly CoreEvent[] | null | undefined = null): StepMessage[] {
  const id = view.session.id;
  const active = liveExecutingOrd(view.session, view.units, events ?? []);
  const tries = new Map<number, number>();
  for (const raw of events ?? []) {
    const e = raw as Ev;
    if (e.type !== 'unitDispatched' || typeof e.ord !== 'number') continue;
    const attempt = typeof (e as { attempt?: unknown }).attempt === 'number' ? (e as { attempt: number }).attempt : 0;
    tries.set(e.ord, Math.max(tries.get(e.ord) ?? 0, attempt + 1));
  }
  return [...view.units]
    .filter((u) => u.status === 'done' || (u.status === 'rejected' && u.ord !== active))
    .sort((a, b) => a.ord - b.ord)
    .map((u) => ({ u, key: unitKeyOf(id, u) }))
    .filter(({ u, key }) => {
      if (!isPlanningUnit(key)) return key.replace(/#\d+$/, '') !== 'deliver';
      // A privacy, compliance or security review calls the actual analysis
      // "scope". A plan's preparatory scope, and pa-scope, stay in the plan.
      return key === 'scope' && u.catalog === 'understand' && isAnswerRun(view) &&
        !view.units.some(other => other.catalog === 'understand' && other.ord > u.ord);
    })
    .map(({ u, key }) => ({
      ord: u.ord, key, label: /^u\d+$/.test(key) ? stepWord(String(u.stage)) : stepWord(key),
      cli: typeof u.assigned_cli === 'string' && u.assigned_cli !== '' ? u.assigned_cli : null,
      state: u.status === 'rejected' ? 'rejected' : 'done',
      version: `${String(u.status)}:${tries.get(u.ord) ?? 0}`,
    }));
}

/** All steps in this run are read-only answers or a check of those answers. */
export function isAnswerRun(view: SessionView): boolean {
  return view.units.some((unit) => unit.catalog === 'understand') && view.units.every((unit) =>
    unit.executes_code !== true && unit.tool_cmd == null && (
      (unit.catalog === 'understand' && unit.role === 'neutral') ||
      (unit.catalog === 'critique' && unit.role === 'evaluator')
    ));
}

/**
 * Some jobs have no file to open: the last read-only response is the work.
 * Keep its actual reviewer(s) beside it. A live job, failed check, or a
 * different kind of deliverable stays with the existing passage and gates.
 */
export function completedAnswerSteps(view: SessionView): Array<StepMessage & { review: boolean }> {
  if (view.session.status !== 'completed' || !isAnswerRun(view)) return [];
  const units = [...view.units].sort((a, b) => a.ord - b.ord);
  if (units[0]?.catalog !== 'understand' || units.some((unit) =>
    unit.status !== 'done' || !unit.id.startsWith(view.session.id + ':') || !unit.assigned_cli)) return [];
  const answer = units.map((unit) => unit.catalog).lastIndexOf('understand');
  if (answer < 0) return [];
  // Match the recorded answer and each following review by their real IDs.
  // Step messages omit preparation, so their index need not be the unit index.
  const result = units.slice(answer);
  const steps = stepMessages(view).slice(-result.length);
  if (steps.length !== result.length || steps.some((step, i) =>
    step.ord !== result[i]!.ord || view.session.id + ':' + step.key !== result[i]!.id)) return [];
  const finish = [(view.session as { attempt?: number }).attempt, view.session.finished_at].join(':');
  return steps.map((step, i) => ({
    ...step, version: step.version + ':' + finish, review: i > 0,
    ...(i === 0 && view.session.workflow_id === 'sourced-report' && step.key === 'synthesize'
      ? { sourcedReport: true } : {}),
  }));
}


/** Only expose a preliminary result when the final review of a read-only
 * answer has been rejected and a real decision is waiting. Never treat
 * provisional steps as completed answers or as reusable input. */
export function heldAnswerSteps(view: SessionView): Array<StepMessage & { review: boolean }> {
  if (view.session.status !== 'awaiting_human' || !isAnswerRun(view)) return [];
  const units = [...view.units].sort((a, b) => a.ord - b.ord);
  const reviewer = units.at(-1);
  if (units[0]?.catalog !== 'understand' || reviewer?.catalog !== 'critique' || reviewer.status !== 'rejected') return [];
  if (units.some(unit => !unit.id.startsWith(view.session.id + ':') || !unit.assigned_cli ||
    (unit !== reviewer && unit.status !== 'done'))) return [];
  const tail = units.slice(units.map(unit => unit.catalog).lastIndexOf('understand'));
  const steps = stepMessages(view).slice(-tail.length);
  if (steps.length !== tail.length || steps.some((step, i) =>
    step.ord !== tail[i]!.ord || view.session.id + ':' + step.key !== tail[i]!.id)) return [];
  return steps.map((step, i) => ({
    ...step, version: step.version + ':held:' + ((view.session as { attempt?: number }).attempt ?? 0), review: i > 0,
  }));
}

/** Where an answer stands. `recorded` / `older` / `unreviewed`: the service's own review line says it (`unreviewed`: a review
 *  step ran and no finished review accepted the answer; `older`: the same, but the record names a different helper whose check
 *  was approved, so the answer is still offered for the next job, as before). The others are Studio's: what it can still not say, and why. */
export type ClaimState = 'recorded' | 'older' | 'unreviewed' | 'limited' | 'held' | 'checking';
export interface AnswerCheck {
  held: boolean;
  review?: StepMessage;
  /** An older record's own fact: a different helper answered as evaluator on this attempt. Never a result. */
  independent: boolean;
  /** Who reviewed the answer, as the service says it (`reviewResult.ts`). */
  result: Review;
  authorAttempt?: number;
  reviewAttempt?: number;
}

/** Bind a review to this answer, its actual evaluator and its recorded attempt.
 * A checklist total or a completed workflow alone never warrants a check mark. */
export function answerCheck(view: SessionView, steps: readonly (StepMessage & { review: boolean })[]): AnswerCheck {
  const last = steps.at(-1);
  const review = last?.review ? last : undefined;
  const reviewer = review ? view.units.find(u => u.ord === review.ord && u.id === view.session.id + ':' + review.key) : undefined;
  const author = steps.find(step => !step.review);
  const authorAttempt = author ? view.units.find(u => u.ord === author.ord &&
    u.id === view.session.id + ':' + author.key)?.assurance?.attempt : undefined;
  const receipt = reviewer?.assurance;
  const independent = !!(view.session.status === 'completed' && reviewer?.catalog === 'critique' &&
    reviewer.status === 'done' && reviewer.phase_status === 'approved' && receipt?.independence === 'independent' &&
    receipt.ran?.includes('distinct_evaluator') && receipt.roles?.some(role =>
      role.role === 'evaluator' && role.filled === 'real' && role.state === 'answered' &&
      role.ord === reviewer.ord && role.seat === reviewer.assigned_cli && role.standIn == null && role.attempt === receipt.attempt));
  return { held: view.session.status === 'awaiting_human', independent, result: reviewOf(view), ...(review ? { review } : {}),
    ...(authorAttempt !== undefined ? { authorAttempt } : {}),
    ...(receipt ? { reviewAttempt: receipt.attempt } : {}) };
}

const confidenceLabel = { limited: 'Limited evidence', held: 'Review unresolved', checking: 'Checking the record…' } as const;
/** The answer's one line: Studio's own while it can say no more, else the service's review line. */
export function answerWords(state: ClaimState, result: Review, hasReview = true): string {
  if (state === 'limited' || state === 'held' || state === 'checking') return confidenceLabel[state];
  return `${hasReview ? '' : 'Single answer · '}${reviewLine(result) ?? NO_REVIEW_LEVEL}`;
}

export function missingEvidence(text: string): boolean {
  return /\b(?:unverified|unconfirmed|not (?:yet )?(?:verified|confirmed|visible|provided|known|available)|(?:cannot|can['’]t|could not|couldn['’]t|unable to) (?:see|locate|find|confirm|verify|determine|access|calculate|give (?:a |the )?final)|(?:missing|no) (?:opening|starting) (?:balance|stock|count)|(?:opening|starting) (?:balance|stock|count) (?:is )?missing)\b/iu.test(text);
}

export function claimState(
  check: AnswerCheck, reading: boolean, answer: string,
  captured?: { answer: number | undefined; review: number | undefined },
): ClaimState {
  if (check.held || check.review?.state === 'rejected') return 'held';
  // A passing process review cannot replace missing source data.
  if (missingEvidence(answer)) return 'limited';
  if (!check.review) return 'recorded';
  if (reading) return 'checking';
  // A retried unit can still serve bytes from an earlier attempt.
  if (captured?.answer === undefined || captured.review === undefined ||
    captured.answer !== check.authorAttempt || captured.review !== check.reviewAttempt) return 'limited';
  if (check.result?.reviewed === true) return 'recorded';
  // The older fields speak only where the service has no newer word: it sends none at all (an older service), or it says that
  // a check is on record without a result. "Not known", "does not count" and a "no" are its word.
  const older = check.result === undefined || (check.result?.checked === true && check.result.verdict === null);
  return check.independent && older ? 'older' : 'unreviewed';
}

export function confidenceNotes(state: ClaimState, check: AnswerCheck): string {
  const hasReview = check.review !== undefined;
  const said = check.result?.explanation ?? '';
  switch (state) {
    case 'recorded': case 'older': case 'unreviewed': return !hasReview
      ? `One helper produced this answer. ${said !== '' ? said : 'No separate review of it is recorded.'}`
      : [said, check.independent ? 'The job records a separate evaluator for this answer.' : '',
        state !== 'unreviewed' ? 'Open the review for its scope and any caveats.' : 'Check the source and reviewer’s notes before using this result.'].filter((x) => x !== '').join(' ');
    case 'held': return 'The reviewer did not accept this answer. The job is waiting for a decision. Check the disputed point before relying on the result.';
    case 'limited': return hasReview
      ? 'The answer has a qualification or the review record is incomplete. Check the source and reviewer’s notes before using this result.'
      : 'The reply identifies a gap in its evidence. No separate review is recorded.';
    case 'checking': return 'Reading the saved review for this answer.';
  }
}

/** The plan's steps, in plain words: the chain's (a team run's proposal or its accepted plan), else the units'. */
export function planSteps(view: SessionView, chain: ChainModel): string[] {
  const steps = chain.pending !== undefined && chain.pending.length > 0 ? chain.pending : chain.steps;
  const live = steps.filter((s) => s.state !== 'struck' && s.state !== 'replaced').map((s) => s.label);
  if (live.length > 0) return live;
  const id = view.session.id;
  return [...view.units].sort((a, b) => a.ord - b.ord).map((u) => unitKeyOf(id, u)).filter((k) => !isPlanningUnit(k)).map(stepWord);
}

type Ev = CoreEvent & { ord?: unknown; allow?: unknown; prompt?: unknown; gateKind?: unknown; ts?: unknown };

/**
 * The run's gate decisions, from its event log, labelled by who made them. A `gateDecided` answers YOU only when it
 * answers a question the job asked (`awaitingHuman` for that step, still open). The engine decides every other gate
 * itself: a pass says nothing here (the step's own message does), and a denial the job retries on its own — the
 * automatic floor round, a no-change answer — is "The job retried automatically", never your "Sent it back". A denial
 * that stops to ask you is the question itself (the dock), not a message.
 */
export function decisionMessages(events: readonly CoreEvent[] | null | undefined): DecisionMessage[] {
  if (events === null || events === undefined) return [];
  const asked = new Map<number, { plan: boolean }>();
  const out: DecisionMessage[] = [];
  const list = events as readonly (Ev & { scope?: unknown })[];
  const answered = (ord: number, at: number, allow: boolean): void => {
    const q = asked.get(ord);
    if (q === undefined) return;
    asked.delete(ord);
    out.push({ ord, at, by: 'you', text: allow ? (q.plan ? 'Approved the plan' : 'Approved') : (q.plan ? 'Turned the plan down' : 'Sent it back') });
  };
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    const ord = typeof e.ord === 'number' ? e.ord : null;
    if (ord === null) continue;
    const at = typeof e.ts === 'number' ? e.ts : 0;
    if (e.type === 'awaitingHuman') {
      const prompt = typeof e.prompt === 'string' ? e.prompt : '';
      asked.set(ord, { plan: e.gateKind === 'plan_approval' || /^\s*approve plan\b/i.test(prompt) });
    } else if (e.type === 'gateDecided') {
      if (asked.has(ord)) { answered(ord, at, e.allow === true); continue; }
      if (e.allow === true) continue;
      // What the job did next with this step: retried it on its own, or stopped to ask.
      for (let j = i + 1; j < list.length; j++) {
        const n = list[j]!;
        if (n.ord !== ord) continue;
        if (n.type === 'awaitingHuman' || n.type === 'gateEscalated' || n.type === 'gateDecided') break;
        if (n.type === 'unitReworkAmended' || n.type === 'resumed' || n.type === 'unitDispatched') {
          out.push({ ord, at, text: 'The job retried automatically', by: 'job' });
          break;
        }
      }
    } else if (e.type === 'resumed' && asked.has(ord)) {
      // Your answer resumes the run: an approve's `gateDecided` follows at once; a plan approval has none (the next
      // `gateDecided` for that step is the engine judging the step's own work).
      const next = list.slice(i + 1).find((n) => n.ord === ord);
      if (next?.type === 'gateDecided' && next.ts === e.ts) continue;
      answered(ord, at, true);
    } else if (e.type === 'unitReworkAmended' && e.scope === 'request_changes') {
      // A send-back or a rewind from a later question ("Run QE again" at the hand-over) re-arms an earlier step.
      const open = [...asked.keys()].filter((q) => q >= ord).sort((x, y) => y - x)[0];
      if (open !== undefined) { asked.delete(open); out.push({ ord, at, text: 'Sent it back', by: 'you' }); }
    } else if (e.type === 'unitDispatched') {
      // A question closed by something other than an answer (a reassign) is not open any more.
      asked.delete(ord);
    }
  }
  return out;
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

/** A filesystem path outside the repository (home, temp, absolute): never on a message's face. */
const FS_PATH = /(?:`)?(?:~|\/(?:Users|home|private|tmp|var|Volumes|opt))\/[^\s`'")\],;:!?]*[^\s`'")\],;:!?.](?:`)?/g;

export interface EvaluatorFace {
  /** The first failing item's one plain sentence, with no filesystem path. */
  sentence: string | null;
  /** "QE: 2 of 2 items pass", "Review: 1 of 2 items pass", "QE passed". */
  verdictLine: string | null;
  tone: 'pass' | 'fail' | null;
}

/**
 * An evaluator's (review, security, QE) report as a bubble's face (operator 2026-10-29: "a wall of engine text"): its
 * first failing item and one verdict line from its own `ITEM n: PASS` lines and `VERDICT:`. The rest stays behind
 * "Show all" / "What it did". It is the report's own text, shown as such: what the review DECIDED is the service's to say
 * (`reviewResult.ts`). Null when the report has neither a verdict nor items (it is read as any step's words).
 */
export function evaluatorFace(raw: string, label: string): EvaluatorFace | null {
  const text = raw.replace(ANSI, '').replace(/\r\n?/g, '\n');
  const items = [...text.matchAll(/^\s*ITEM\s+\d+\s*:\s*(PASS|FAIL|NOT PASS)\b/gim)].map((m) => m[1]!.toUpperCase() === 'PASS');
  const verdicts = [...text.matchAll(/^\s*VERDICT:\s*(PASS|FAIL|NOT PASS)\s*$/gim)];
  const verdict = verdicts.length > 0 ? verdicts[verdicts.length - 1]![1]!.toUpperCase() === 'PASS' : null;
  if (items.length === 0 && verdict === null) return null;
  const passed = items.filter(Boolean).length;
  const ok = verdict ?? (items.length > 0 && passed === items.length);
  const first = ok ? null : /^\s*ITEM\s+\d+\s*:\s*(?:FAIL|NOT PASS)\b[^\S\n]*[—–.-]?[^\S\n]*(.*)$/im.exec(text)?.[1] ?? null;
  let sentence: string | null = null;
  if (first !== null) {
    const flat = first.replace(FS_PATH, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
    const end = /^(.+?[.!?])(\s|$)/.exec(flat);
    sentence = (end !== null ? end[1]! : flat).trim() || null;
  }
  const counted = `${passed} of ${items.length} ${items.length === 1 ? 'item' : 'items'}`;
  // The verdict leads: a FAIL with every item passing is still said as not passing.
  const verdictLine = items.length === 0 ? `${label} ${ok ? 'passed' : 'did not pass'}`
    : ok ? `${label}: ${counted} ${items.length === 1 ? 'passes' : 'pass'}`
      : `${label} did not pass (${counted} passed)`;
  return { sentence, verdictLine, tone: ok ? 'pass' : 'fail' };
}
/** Process issues can accompany a passing item review. Attribute them to
 *  the reviewer, never promote them to engine decisions. Ignore examples. */
export function reportedRuleIssues(raw: string): string[] {
  const notes = new Map<string, string>();
  let fence = '';
  for (const line of raw.replace(ANSI, '').split(/\r?\n/u)) {
    const delimiter = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1]!;
      else if (delimiter[1]!.startsWith(fence) && !delimiter[2]!.trim()) fence = '';
    }
    if (fence) continue;
    const issue = /^RULE ([A-Za-z0-9_.-]{1,80}): BROKEN\b\s*(?:[-—–]\s*)?(.*)$/u.exec(line);
    if (!issue) continue;
    const detail = issue[2]!.trim();
    const sentence = /^(.+?[.!?])(?:\s|$)/u.exec(detail)?.[1] ?? detail;
    const note = detail.length <= 200 ? detail : sentence;
    notes.set(issue[1]!, note.length > 200 ? note.slice(0, 197) + '…' : note);
  }
  return [...notes].map(([id, detail]) => detail ? id + ' · ' + detail : id);
}

/** A short reviewer conclusion above a clearly labeled evidence section
 *  belongs next to the count. Leave other formats to the full report. */
export function reviewConclusion(raw: string): string | null {
  const text = raw.replace(ANSI, '').replace(/\r\n?/g, '\n').trim();
  const boundary = /\n\n#{1,4} (?:Review(?: evidence)?|1[.)] What (?:I|you) did)[ \t]*\n/i.exec(text);
  if (!boundary || boundary.index > 420) return null;
  const lead = text.slice(0, boundary.index).trim().replace(/^#{1,4} [^\n]*review\n\n/i, '');
  if (!lead || lead.split('\n').length > 4 || /^\s*(?:#|~~~|\x60\x60\x60|[|>]|[-*] |(?:\*\*)?(?:role|verdict|item \d+):|RULE )/im.test(lead)) return null;
  return lead;
}

/** A step output's own verdict header ("VERDICT: PASS") — quoted by the message as the report's own words; it decides nothing. */
const VERDICT = /^\s*VERDICT:\s*(PASS|FAIL|NOT PASS)\s*$/im;

export interface ConciseOutput {
  /** The markdown the message shows. */
  text: string;
  /** More was captured than the message shows: "Show all" opens the rest. */
  more: boolean;
  /** A review step's verdict, when its output led with one. */
  verdict: 'pass' | 'fail' | null;
}

/** At most this many lines (or characters) of a step's output are the message; the rest opens on demand. */
export const CONCISE_LINES = 14;
export const CONCISE_CHARS = 1200;

/**
 * The synthesis step can put its human-readable report inside the saved
 * source packet. Read just that field. Ambiguous, stopped or incomplete
 * packets stay as the seat wrote them. The original always stays in the sheet.
 */
export function sourcedReportText(raw: string): string | null {
  if (raw.length > 2_000_000) return null;
  let fence = '';
  let start = -1;
  let result: string | null = null;
  let checkedLens: string | null = null;
  for (const match of raw.matchAll(/^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)/gm)) {
    const marker = match[1]!;
    const info = match[2]!.trim();
    if (!fence) {
      fence = marker;
      start = info.toLowerCase() === 'json' && !match[0].startsWith(' ') ? match.index + match[0].length : -1;
    } else if (marker.startsWith(fence) && !info) {
      fence = '';
      if (start < 0) continue;
      if (result !== null) return null;
      try {
        const packet: unknown = JSON.parse(raw.slice(start, match.index));
        if (!packet || typeof packet !== 'object') return null;
        const p = packet as Record<string, unknown>;
        // Some seats include the successful packet validation receipt first.
        // Never skip a failed validation, an unchecked claim or a second report.
        if (checkedLens === null && p.ok === true && typeof p.lens === 'string' && !('report' in p) &&
            p.stopped === null && Array.isArray(p.unchecked) && !p.unchecked.length &&
            Array.isArray(p.findings) && !p.findings.length && p.counts && typeof p.counts === 'object') {
          checkedLens = p.lens;
          continue;
        }
        if (checkedLens !== null && checkedLens !== p.lens) return null;
        if (p.schema !== 1 || typeof p.lens !== 'string' || typeof p.question !== 'string'
          || !Array.isArray(p.claims) || !Array.isArray(p.sources) || p.stopped !== null
          || typeof p.report !== 'string' || !p.report.trim()) return null;
        result = p.report.trim();
      } catch { return null; }
    }
  }
  return fence ? null : result;
}

/** Keep actual findings ahead of the worker's required process sections.
 * Only recognize this layout in a neutral report with a known preamble. */
function reportResult(text: string): string | null {
  if (!/^(?:(?:Role: neutral|Neutral role\.)[^\n]*\n)?(?:# [^\n]+\n\n)?(?:\*\*Role:\*\* neutral\b[^\n]*\n+|(?=## (?:1[.)] )?What (?:I|you) did\n))/i.test(text)) return null;
  const headings = [...text.matchAll(/^## (?:\d+[.)] )?([^\n]+)$/gm)];
  const resultAt = headings.findIndex(m => /^(?:Findings(?: by control)?|Calculation|Answer|Result|Recommendation|Conclusion)$/i.test(m[1]!));
  // A calculation may lead with its input table. Move its exact closing
  // sentence to the front only when the complete verification follows it.
  // Keep the author's qualifications in place, including any disputed input.
  if (resultAt === 1 && /^Figures from the brief$/i.test(headings[0]![1]!) &&
      /^Calculation$/i.test(headings[1]![1]!) && /^Verification\b/i.test(headings[2]?.[1] ?? '') &&
      !/^ {0,3}(?:\x60{3,}|~{3,})/m.test(text)) {
    const section = text.slice(headings[1]!.index, headings[2]!.index).trim();
    const sentence = /\n\n(\*\*(?:Answer:\s*)?\d[^\n*]{1,160}\.\*\*)$/i.exec(section);
    if (sentence && !/\n\n\*\*\d[^\n*]*\.\*\*\n/i.test(section)) {
      const tail = text.slice(headings[2]!.index).trim();
      if (tail.split('\n').some(line => line.trim() && !line.startsWith('#'))) return sentence[1]! + '\n\n' + tail;
    }
  }
  if (resultAt <= 0) return null;
  const process = headings.slice(0, resultAt).map(m => m[1]!.trim());
  if (!process.some(h => /^Commands run$/i.test(h)) ||
      !process.every(h => /^(?:What (?:I|you) did|Commands run|Counts)$/i.test(h))) return null;
  const start = headings[resultAt]!.index;
  const end = headings[resultAt + 1]?.index ?? text.length;
  if (/^ {0,3}(?:\x60{3,}|~{3,})/m.test(text.slice(0, end))) return null;
  const section = text.slice(start, end).trim();
  if (!section.includes('\n')) return null;
  // A long derivation can put even a one-line answer below the fold.
  // Only lift a final, standalone answer. Keep the author's caveats with it.
  const answer = /\n\n(\*\*Answer:(?:\*\* [^\n]+| [^\n]+\*\*))$/i.exec(section);
  if (answer) {
    const rest = text.slice(end).trim();
    const caveats = /^## (?:\d+[.)] )?Not done[^\n]*\n/i.test(rest)
      ? rest.split('\n').filter(line => /^[-*] (?:I |We )?(?:assum\w*|open|missing|uncertain|unknown|unresolved)\b/i.test(line)) : [];
    return [answer[1]!, caveats.join('\n')].filter(Boolean).join('\n\n');
  }
  return text.slice(start);
}

/**
 * Lead with the deliverable for a read-only chat answer. Only collapse a
 * recognizable worker report. The full, unmodified text stays a click away.
 */
export function conciseAnswer(raw: string): ConciseOutput {
  const text = raw.replace(ANSI, '').replace(/\r\n?/g, '\n').trim();
  // Some helpers put a standalone, labelled final value after the work
  // log. Keep its original qualifications and the cross-check in view.
  const closing = closingAnswer(text);
  if (closing && closing.leading && (closing.leading.length > 480 || closing.leading.split('\n').length > CONCISE_LINES)) {
    const notes = closing.leading.split(/\n{2,}/u).filter(block =>
      /^(?:\*{2}|#{1,3} )?(?:check|verification|assumptions?|caveats?|limits?|limitations?|open questions?|warnings?|risks?|uncertainties)\b/im.test(block) ||
      missingEvidence(block));
    const focus = ['**' + closing.heading + '**', closing.quote, ...notes].join('\n\n');
    return { ...conciseOutput(focus), more: true };
  }
  const result = reportResult(text);
  if (result) return { ...conciseOutput(result), more: true };
  // Some seats emit a progress line immediately before their signed report.
  const role = /^(?:Role: neutral\b[^\n]*\n)?\*\*Role:\*\* neutral\b[^\n]*\n\n(?=##? )/i.exec(text);
  if (!role) return conciseOutput(raw);
  const report = text.slice(role[0].length);
  const boundary = /\n## (?:Commands run|Output contract)\s*\n/i.exec(report);
  if (!boundary || /^\s*(?:```|~~~)/m.test(report.slice(0, boundary.index))) return conciseOutput(raw);
  const main = report.slice(0, boundary.index).trim();
  return main ? { ...conciseOutput(main), more: true } : conciseOutput(raw);
}

/**
 * A step's captured output as a chat message: ANSI and a leading verdict header out, then the first
 * {@link CONCISE_LINES} lines (cut at a paragraph boundary, never inside a code fence, never right after a
 * heading whose body was cut).
 */
export function conciseOutput(raw: string): ConciseOutput {
  let text = raw.replace(ANSI, '').replace(/\r\n?/g, '\n').trim();
  let verdict: ConciseOutput['verdict'] = null;
  const m = VERDICT.exec(text);
  if (m !== null && text.slice(0, m.index).trim() === '') {
    verdict = m[1]!.toUpperCase() === 'PASS' ? 'pass' : 'fail';
    text = text.slice(m.index + m[0].length).trim();
  }
  const lines = text.split('\n');
  if (lines.length <= CONCISE_LINES && text.length <= CONCISE_CHARS) return { text, more: false, verdict };
  // Walk to the limit; the cut is the last paragraph break outside a code fence before it (a fence open at
  // the limit is cut before it starts), else the limit itself.
  let chars = 0;
  let fenceAt: number | null = null;
  let lastBreak = 0;
  let limit = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^ {0,3}(```|~~~)/.test(line)) fenceAt = fenceAt === null ? i : null;
    else if (fenceAt === null && line.trim() === '') lastBreak = i;
    chars += line.length + 1;
    if (i + 1 >= CONCISE_LINES || chars >= CONCISE_CHARS) { limit = i + 1; break; }
  }
  const end = fenceAt !== null ? fenceAt : lastBreak > 0 ? lastBreak : limit;
  // A heading is never the last thing shown: the cut lands on the blank line between a heading and
  // its body (the governed-worker report's `## Commands run` + table, run b445c17e), which showed
  // the heading over nothing — every step read "Commands run" with no commands under it.
  const kept = withoutTrailingHeadings(lines, end > 0 ? end : limit);
  const shown = lines.slice(0, kept > 0 ? kept : limit).join('\n').trim();
  return { text: shown, more: true, verdict };
}

/** A line that only names the section after it: an ATX heading (`## Commands run`) or a bold-only
 *  label (`**Commands run:**`). */
const SECTION_HEADING = /^ {0,3}(?:#{1,6}(?:\s|$)|(?:\*\*|__)[^*_]+(?:\*\*|__):?\s*$)/;

// Include the first useful paragraph even when the answer begins with a
// section title. Leave complete later sections behind the disclosure.
export function replyPreview(text: string): string {
  const blocks = text.trim().split(/\n\s*\n/u);
  let preview = '';
  let hasBody = false;
  for (const block of blocks) {
    const joined = preview ? preview + '\n\n' + block : block;
    if (hasBody && joined.length > 420) break;
    preview = joined;
    const lines = preview.split('\n');
    hasBody = withoutTrailingHeadings(lines, lines.length) > 0;
    if (preview.length >= 320 || lines.length >= 7) break;
  }
  const lines = preview.split('\n');
  const end = withoutTrailingHeadings(lines, lines.length);
  if (end > 0) preview = lines.slice(0, end).join('\n');
  if (preview.length <= 480) return preview;
  const limited = preview.slice(0, 480);
  return (limited.replace(/\s+\S*$/u, '').trimEnd() || limited) + '…';
}

/** The cut `end` moved back past trailing blank lines and section headings, so a heading whose body
 *  was cut off is dropped with it. `0` when nothing but headings precedes the cut. */
function withoutTrailingHeadings(lines: readonly string[], end: number): number {
  let e = end;
  while (e > 0 && (lines[e - 1]!.trim() === '' || SECTION_HEADING.test(lines[e - 1]!))) e -= 1;
  return e;
}

export interface FinalWords {
  /** The lead word: Done / Stopped. */
  lead: string;
  /** The sentences after it, plain words (operator 2026-10-17: "Done. Tests pass (38), and codex reviewed and
   *  approved it. Pull request #12 is open." — never crew's internal phrases). */
  line: string;
  /** The pull request, when the delivery opened one. */
  pr: { url: string; number: string | null } | null;
  /** The branch the work went to, when it was pushed without a PR. */
  branch: string | null;
}

/** What checked the work, as the final message says it. */
export interface FinalChecks {
  /** crew's acceptance verdict: passed, did not pass, or none read. */
  passed: boolean | null;
  /** The test count crew's own acceptance words name ("38 tests"), when they name one. */
  tests: number | null;
  /** Nothing at all checked the finished run (the coverage read, studio#770). */
  nothing: boolean;
  /** The other agents whose finished review accepted the job, as the service confirms it, in run order. */
  reviewers: readonly string[];
  /** The other seats whose review step finished: who took part, not what they found. */
  tookPart?: readonly string[];
  /** Who reviewed the job, as the service says it (`reviewResult.ts`); absent: an older service, and nothing is said. */
  review?: Review;
  /** rig 0.15.8: the operator overrode a failed floor on the way here — the sentence that says so
   *  (`overriddenLine`), said instead of "The checks passed"; absent/null when nothing was overridden. */
  overridden?: string | null;
  /** J4: what assured the tree that was DELIVERED — `false` for a hand-over nothing re-verified (crew's
   *  `delivery_assurance.verified: false`, the post-hoc lift); absent/null when no record says so. */
  deliveryVerified?: boolean | null;
}

/** The test count in crew's acceptance words ("the repo's checks passed (38 tests)"), or null. */
export function testCountOf(...texts: ReadonlyArray<string | null | undefined>): number | null {
  for (const t of texts) {
    const m = typeof t === 'string' ? /\b(\d+)\s+tests?\b/i.exec(t) : null;
    if (m !== null) return Number(m[1]);
  }
  return null;
}

/**
 * The seats whose review step finished, once each: `approved` where the service confirms another agent's accepting review of
 * the step AND of the job (never what a report says of itself, codex r1 #3), `tookPart` for every other one.
 */
export function finishedReviewers(view: SessionView, isReview: (u: SessionView['units'][number]) => boolean,
  reviewAt: (ord: number) => Review, job: Review): { approved: string[]; tookPart: string[] } {
  const approved: string[] = [];
  const tookPart: string[] = [];
  for (const u of [...view.units].sort((a, b) => a.ord - b.ord)) {
    if (u.status !== 'done' || !isReview(u) || typeof u.assigned_cli !== 'string' || u.assigned_cli === '') continue;
    const into = job?.independent === true && reviewAt(u.ord)?.independent === true ? approved : tookPart;
    if (!into.includes(u.assigned_cli)) into.push(u.assigned_cli);
  }
  return { approved, tookPart: tookPart.filter((c) => !approved.includes(c)) };
}

function andList(items: readonly string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`;
}

/** The final message's words for a finished, stopped or cancelled run. */
export function finalWords(view: SessionView, steps: { done: number; total: number }, checks: FinalChecks): FinalWords {
  const s = view.session.status;
  const d = deliveryOf(view);
  const pr = d.url !== null ? { url: d.url, number: ((n) => (n === null ? null : String(n)))(prNumberOf(d.url)) } : null;
  const branch = d.pushed?.branch ?? null;
  const sentences: string[] = [];
  if (s !== 'completed' && steps.total > 0) sentences.push(`It stopped after ${steps.done} of ${steps.total} steps.`);
  // An override replaces only "passed": checks that did not pass are still said (pr-xreview on studio#899).
  const overridden = checks.overridden ?? null;
  if (overridden !== null) sentences.push(overridden);
  // J4 (rig run f3d30829): "The checks passed" is said of the tree that SHIPPED. A run with a deliver step
  // says it only when that tree was delivered (a recorded PR or pushed branch) by the engine's checked
  // hand-over; a hand-over nothing re-verified says so instead, and work that was not pushed claims nothing.
  const deliverStep = d.state !== 'none';
  const shipped = s === 'completed' && (pr !== null || d.state === 'pushed' || (d.state === 'delivered' && hasDeliveredRef(view)));
  const unverified = shipped && checks.deliveryVerified === false;
  const passedHere = !deliverStep || (shipped && !unverified);
  const tested = checks.passed === true ? (overridden !== null || !passedHere ? null : checks.tests !== null ? `Tests pass (${checks.tests})` : 'The checks passed')
    : checks.passed === false ? 'The checks did not pass' : null;
  if (unverified) sentences.push('Nothing re-checked the tree that was delivered.');
  const reviewed = checks.reviewers.length > 0 ? andList(checks.reviewers) : null;
  if (tested !== null && reviewed !== null) sentences.push(`${tested}, and ${reviewed} reviewed and approved it.`);
  else if (tested !== null) sentences.push(`${tested}.`);
  else if (reviewed !== null) sentences.push(`Reviewed and approved by ${reviewed}.`);
  else if (checks.nothing && (checks.review == null || checks.review.checked === false) && !checks.tookPart?.length) sentences.push('Nothing checked this work.');
  // Who only took part is said as that; the level and its words are the service's.
  if (checks.tookPart !== undefined && checks.tookPart.length > 0) sentences.push(`${andList(checks.tookPart)} finished a review step.`);
  if (checks.review != null && (s === 'completed' || checks.review.reviewed)) sentences.push(`${checks.review.line}.`);
  // A delivery that needed your approval of a failed floor leads with where it went, then what you approved.
  const leadPr = s === 'completed' && pr !== null && overridden !== null && d.state !== 'stranded' && d.state !== 'failed';
  if (s === 'completed') {
    if (pr !== null && !leadPr) sentences.push(pr.number !== null ? `Pull request #${pr.number} is open.` : 'A pull request is open.');
    else if (d.state === 'pushed') sentences.push(branch !== null ? `The work is on branch ${branch}.` : 'The branch was pushed.');
    else if (d.state === 'stranded') sentences.push('The work hasn’t been pushed anywhere yet: “Deliver — open a PR” on its delivery card pushes it.');
    else if (d.state === 'nothing-to-deliver') sentences.push('There was nothing to deliver.');
    else if (d.state === 'failed') sentences.push('The delivery didn’t go through.');
    else if (d.state === 'delivered' && !shipped) sentences.push('No pull request or pushed branch is recorded.');
  }
  // A finished run whose hand-over did not land is not "Done" (J4): it says so first.
  const lead = s !== 'completed' ? 'Stopped' : d.state === 'stranded' || d.state === 'failed' ? 'Not delivered'
    : leadPr ? (pr!.number !== null ? `Delivered as pull request #${pr!.number}` : 'Delivered as a pull request') : 'Done';
  return { lead, line: sentences.join(' '), pr, branch };
}
