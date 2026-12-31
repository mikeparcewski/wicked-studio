/**
 * GATES AS A CONTRACT (studio#1170; crew#1512, api-types 0.211.0 `GateInfo.actions`).
 *
 * The engine publishes every answer an open gate takes now (wicked-core `gate_actions`: each candidate answer run
 * through its decision path's own pre-checks), and crew removes what it refuses itself. When a gate read carries that
 * list, a card's answers are EXACTLY the list: one control per listed answer (a reassign: one per listed seat), none
 * other. Nothing here decides membership from the prompt, unit state, a dead seat, a QE outcome or a rule hold — that
 * inference is what kept drifting from the engine (Land hidden at a capped review, "Retry with a note" that landed the
 * step, no Reassign where the engine's own remedy was a distinct seat). Wording comes from the answer's `intent`.
 *
 * Without the list (an older daemon) the cards keep their own resolver (`gateRowModel.ts`), as before.
 */
import type { GateAnswer } from './gateActions.js';
import type { GateRowChoice } from './gateRowModel.js';
import { FLOOR_OVERRIDE_KEY, FLOOR_OVERRIDE_TITLE, TOOL_CHECK_OVERRIDE_KEY, TOOL_CHECK_OVERRIDE_TITLE } from './floorOverride.js';
import { QE_REDO_KEY, QE_REDO_LABEL, QE_REDO_TITLE } from './qeEscalation.js';
import { SKIP_QE_GATE_TITLE, SKIP_QE_KEY, SKIP_QE_LABEL } from './qeSkip.js';
import { OPERATOR_JUDGMENT_LABEL, OPERATOR_JUDGMENT_TITLE, REJUDGE_LABEL } from './rejudge.js';

/** One answer the open gate takes — api-types 0.211.0 `GateAction`; local until studio pins that release. */
export interface GateAction {
  action: string;
  intent: string;
  note: 'none' | 'optional' | 'required';
  noteIntent?: string;
  seats?: string[];
  benchedSeats?: string[];
  rules?: string[];
  needsPlanRev?: true;
  humanOnly?: true;
}

/** Whether the engine refuses, accepts or requires words with an answer. */
export type NotePolicy = GateAction['note'];

/** The engine's note policy decides whether to ask for words and whether they may be empty. */
export function noteAsk(note: NotePolicy): { box: boolean; optional: boolean } {
  return { box: note !== 'none', optional: note === 'optional' };
}

/** The list off a `GET /runs/:id/gate` answer: `undefined` when the daemon sends none (fall back), else the list. */
export function gateActionsOf(info: unknown): GateAction[] | undefined {
  const raw = (info as { actions?: unknown } | null | undefined)?.actions;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((a): a is GateAction => typeof a === 'object' && a !== null
    && typeof (a as GateAction).action === 'string' && typeof (a as GateAction).intent === 'string'
    && ((a as GateAction).note === 'none' || (a as GateAction).note === 'optional' || (a as GateAction).note === 'required'));
}

/** The card and passage send the same listed answer, with words only where the wire takes them. */
export function listedGateAnswer(token: string, words: string | undefined, ord: number): GateAnswer {
  const note = words?.trim() ?? '';
  if (token === 'reject') return { approve: false, ord, ...(note !== '' ? { amend: note } : {}) };
  if (token === 'request_changes') return { approve: false, action: 'request_changes', ...(note !== '' ? { amend: note } : {}), ord } as GateAnswer;
  return { approve: true, action: token, ...(note !== '' ? { amend: note } : {}), ord } as GateAnswer;
}

/** A named helper's review, approved with its findings still open (`namedHelperReview`). */
export const OPEN_FINDINGS_LABEL = 'Approve with open findings';

/** An approve's words by what it does at this gate: [the plain answer, the answer with a note]. */
const APPROVE_WORDS: Readonly<Record<string, readonly [string, string, string]>> = {
  continue: ['Approve', 'Approve and steer', 'Continue the run (a note steers the next step).'],
  retry: ['Retry this step', 'Retry this step with a note', 'Run this step again; the run does not move on. To have the builder change something, Send back.'],
  land_with_carried_items: ['Land with carried items', 'Land with carried items and a note',
    'Accept the work as it stands, with the reviewer\'s open items carried (and your note on the record); the run moves on. For one more review round, Send back.'],
  operator_judgment: ['Approve as your own judgment', OPERATOR_JUDGMENT_LABEL, OPERATOR_JUDGMENT_TITLE],
  deliver: ['Deliver', 'Deliver with a note', 'Hand the work over (push the branch and open the pull request).'],
  complete: ['Approve completion', 'Approve completion with a note', 'Finish the run: the work is accepted.'],
  approve_plan: ['Approve plan', 'Approve plan with a note', 'Run the plan as it stands (a note goes to the first step that builds).'],
  // wicked-core#1512: a team dispute's approve counts the disputed work; a team transport pause's publishes the missing step.
  accept_work: ['Accept the work as it stands', 'Accept with a note', 'The disputed work counts as it stands; the run goes on.'],
  continue_team: ['Continue', 'Continue with a note', 'Publish the team\'s missing step and go on.'],
};
const FLOOR_FIX_WORDS = ['Fix with a note', 'A distinct seat makes the fix your note describes, then only the checks run again.'] as const;

export const RELEASE_REVIEW_LABEL = 'Go on without another agent’s review';
export const RELEASE_REVIEW_TITLE = 'The job goes on. The record says that the review by another agent is missing and that you let it go on. This is no check and sends nothing: a check by the same agent and the sending are asked separately.';

/** Every other answer's words, by its token. */
const NAMED_WORDS: Readonly<Record<string, readonly [string, string]>> = {
  request_changes: ['Send back', 'Return to the builder with your note (the reviewer\'s failing items go with it).'],
  reject: ['Stop', 'Cancel the run; the work stops here.'],
  retry_qe: [QE_REDO_LABEL, QE_REDO_TITLE],
  rejudge: [REJUDGE_LABEL, 'Run the judge again on the same work; the step does not run again.'],
  retry_rules: ['Re-check the rules', 'Run the steering-rule check again on the same work. For a document, its reviewer runs once more (one call); otherwise the step does not run again. A delivery that worked is not repeated.'],
  operator_judgment: [OPERATOR_JUDGMENT_LABEL, FLOOR_OVERRIDE_TITLE],
  skip_qe: [SKIP_QE_LABEL, SKIP_QE_GATE_TITLE],
  extend: ['Re-run the checks with more time', 'Run the checks again on the tree as it stands, each with twice its time.'],
  targeted: ['Re-run with the targeted tests', 'Run the checks again with the repository\'s targeted tests in place of the full set.'],
  accept_partial: ['Accept the checks that finished', 'Waive the checks that did not finish (named on the gate) and go on.'],
  accept_suggestion: ['Take the reviewer\'s edit', 'Apply the reviewer\'s pinned edit and send it to the builder.'],
  amend_intent: ['Change what it must do…', 'Approve, and change the job\'s acceptance list for every later step (your words say what it now is).'],
  edit_plan: ['Change something', 'Edit the plan, then run it.'],
  // Listed only after "Require review by another agent" was turned off, at a job that still waits for that review.
  release_review: [RELEASE_REVIEW_LABEL, RELEASE_REVIEW_TITLE],
};

/**
 * DES-STANDIN-001 §3.10 / §5.2 (studio S0, merges before core C3): a check whose helpers all dropped out mid-run
 * (gate class `stand_in_needed`) lists `use_stand_ins`; its answer carries the consent's scope
 * (`GateAnswer += { action: 'use_stand_ins'; scope: 'job' | 'always' }`). One listed answer draws both scopes (the
 * DES §2.3 card). Local until studio pins the api-types release that has it (K1).
 */
export const USE_STAND_INS = 'use_stand_ins';
export type StandInScope = 'job' | 'always';
const STAND_IN_SCOPE_WORDS: ReadonlyArray<readonly [StandInScope, string, string]> = [
  ['job', 'Use a stand-in for this job',
    'A fresh session of a signed-in helper does only the missing check: it sees the work but none of the builder\'s reasoning and asks for a different model when it can. The job, the gate and the delivery say a stand-in did it. Later checks in this job use stand-ins too if a helper is missing.'],
  ['always', 'Use stand-ins for every job',
    'The same for this check, and later jobs use stand-ins whenever a helper is missing, without asking. You can change this in Settings.'],
];

/** The key a row control is known by in `GateRow` (its note box, focus and receipts key off these). */
const KEYS: Readonly<Record<string, string>> = {
  request_changes: 'send-back', reject: 'stop', retry_qe: QE_REDO_KEY, rejudge: 'rejudge', retry_rules: 'retry-rules',
  skip_rules: 'skip-rules', operator_judgment: FLOOR_OVERRIDE_KEY, skip_qe: SKIP_QE_KEY,
};

/** The wire body an answer sends (crew `GateDecision`): approve / reject / request_changes, else `{approve, action}`. */
function decisionFor(a: GateAction): GateAnswer {
  if (a.action === 'approve') return { approve: true };
  if (a.action === 'reject') return { approve: false };
  if (a.action === 'request_changes') return { approve: false, action: 'request_changes' } as GateAnswer;
  return { approve: true, action: a.action } as unknown as GateAnswer;
}

/** What the list alone does not say about the gate it answers: its kind (`gateKind`, else its frame's). */
export interface GateContext {
  gateKind?: string | null;
  namedHelperReview?: boolean;
}

/** The controls a listed answer draws — one, or for an approve that takes an optional note, two; one per seat for a reassign. */
export function choicesForAction(a: GateAction, seatLabel: (cli: string) => string, ctx: GateContext = {}): GateRowChoice[] {
  // wicked-core#1318: at a triage gate the judgment overrides a failed tool check, never a repo-checks floor.
  if (a.action === 'operator_judgment' && ctx.gateKind === 'triage') {
    return [{ key: TOOL_CHECK_OVERRIDE_KEY, label: OPERATOR_JUDGMENT_LABEL, decision: decisionFor(a), note: a.note, title: TOOL_CHECK_OVERRIDE_TITLE }];
  }
  if (a.action === 'reassign') {
    const benched = new Set(a.benchedSeats ?? []);
    return (a.seats ?? []).map((cli) => ({
      key: `reassign:${cli}`, label: `Reassign to ${seatLabel(cli)}${benched.has(cli) ? ' (benched)' : ''}`, decision: null, reassignCli: cli, note: a.note,
      title: benched.has(cli)
        ? `${seatLabel(cli)} was benched in this job; move this step to it only if it is signed in again. It runs again there.`
        : `Move this step to ${seatLabel(cli)}; it runs again there.`,
    }));
  }
  if (a.action === 'approve') {
    if (a.noteIntent === 'skip_rules') {
      const ids = a.rules ?? [];
      return [{
        key: 'steer', label: `Land, skipping ${ids.length === 1 ? ids[0] : `${ids.length} rules`}`, decision: decisionFor(a), note: 'required',
        landSkipsRules: ids,
        title: `Accept the work as it stands with the reviewer's open items carried; ${ids.join(', ')} are recorded as skipped by you, with your note as the reason. The review does not run again.`,
      }];
    }
    if (ctx.namedHelperReview === true && a.intent === 'land_with_carried_items' && a.noteIntent === undefined) {
      return [{
        key: a.note === 'required' ? 'steer' : 'approve',
        label: OPEN_FINDINGS_LABEL,
        decision: decisionFor(a),
        note: a.note,
        title: 'Continue with the helper’s open findings on the record and your decision attached.',
      }];
    }
    const [plain, noted, title] = APPROVE_WORDS[a.intent] ?? ['Approve', 'Approve with a note', 'Approve the gate.'];
    const out: GateRowChoice[] = [];
    const ask = noteAsk(a.note);
    // A listed retry sends a plain approval. Keep its meaning for the Undo preview and receipt only.
    const retry = a.intent === 'retry' ? { says: 'retry' } : {};
    if (!ask.box || ask.optional) out.push({ key: 'approve', label: plain, decision: decisionFor(a), note: 'none', title, ...retry });
    if (ask.box) {
      const fix = a.noteIntent === 'floor_fix';
      // A note that sends the work back (a team dispute's noted approve) is worded as the send-back it is.
      const back = a.noteIntent === 'send_back';
      out.push({ key: 'steer', label: fix ? FLOOR_FIX_WORDS[0] : back ? 'Send back with a note' : noted, decision: decisionFor(a), note: 'required',
        ...(a.noteIntent === undefined ? retry : {}),
        title: fix ? FLOOR_FIX_WORDS[1] : back ? 'Your note sends the work back to be done again.' : title });
    }
    return out;
  }
  if (a.action === 'skip_rules') {
    const ids = a.rules ?? [];
    return [{
      key: 'skip-rules', label: ids.length === 1 ? `Skip ${ids[0]!}` : `Skip ${ids.length} rules`, decision: decisionFor(a), note: a.note,
      skipRuleIds: ids, title: `Skip ${ids.join(', ')}, each with your reason. Recorded as skipped by you, on the run, the gate and the delivery.`,
    }];
  }
  if (a.action === USE_STAND_INS) {
    return STAND_IN_SCOPE_WORDS.map(([scope, label, title]) => ({
      key: `stand-ins:${scope}`, label, note: a.note, title,
      decision: { approve: true, action: USE_STAND_INS, scope } as unknown as GateAnswer,
    }));
  }
  if (a.action.startsWith('consent:')) {
    const id = a.action.slice('consent:'.length);
    return [{ key: `choice:${a.action}`, label: id, decision: decisionFor(a), note: a.note, title: `Answer with “${id}”.` }];
  }
  if (ctx.namedHelperReview === true && a.action === 'request_changes' && a.intent === 'send_back') {
    return [{
      key: 'send-back', label: 'Keep going', decision: decisionFor(a), note: a.note,
      title: 'Send the helper’s findings back to the builder for another round.',
    }];
  }
  const [label, title] = NAMED_WORDS[a.action] ?? [a.action.replace(/_/g, ' '), `Answer the gate with ${a.action}.`];
  return [{ key: KEYS[a.action] ?? `offer:${a.action}`, label, decision: decisionFor(a), note: a.note, title }];
}

/** The listed answers as row controls: at most three inline before Stop (always the last inline), the rest under ⋯. */
export function contractChoices(actions: readonly GateAction[], seatLabel: (cli: string) => string, ctx: GateContext = {}): { choices: GateRowChoice[]; overflow: GateRowChoice[] } {
  const all = actions.flatMap((a) => choicesForAction(a, seatLabel, ctx));
  const stop = all.filter((c) => c.key === 'stop');
  const rest = all.filter((c) => c.key !== 'stop');
  return { choices: [...rest.slice(0, 3), ...stop], overflow: rest.slice(3) };
}

/** The wire tokens a set of row controls would send — what the contract test compares with the list. */
export function choiceTokens(choices: readonly GateRowChoice[]): string[] {
  return [...new Set(choices.map((c) => (c.reassignCli !== undefined ? 'reassign'
    : c.decision === null ? c.key
      : (c.decision as { action?: string }).action ?? (c.decision.approve ? 'approve' : 'reject'))))];
}

export type GateOpening = { ord?: number | null; receivedAt: number; gateSeq?: number; planRev?: number };
/** Preserve the older key for daemons that do not number each opening. */
export function gateInstance(g: GateOpening | undefined): string | null {
  if (g === undefined) return null;
  return [g.ord ?? '-', g.receivedAt, ...(g.gateSeq === undefined ? [] : [g.gateSeq]),
    ...(g.planRev === undefined ? [] : [`rev${g.planRev}`])].join(':');
}
