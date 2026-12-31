import { steeringTypeOf, type SteeringRule } from '../api/steering.js';
import { engineChecksOf } from './engineCheck.js';

/**
 * "Hold work to it" (DES-WALKTHROUGH-PROOF-001 §3 scenes 29-30, §4.12 "held vs advisory"; slice WT-U2):
 * the one explicit switch on a TESTING rule. Pure: the words and the two encodings.
 *
 *  - off (the default): no `effect` — recall-only. The lead helper recalls the rule while composing
 *    the plan; the chain shows why a block is or is not there. The trigger and the obligations stay
 *    on the rule (that is exactly how core's testing starter ships TST-1002), inert without an effect.
 *  - on (an explicit click): `effect: allow_with_conditions` plus non-empty `obligations` from the
 *    closed vocabulary — the engine unions the obligations of every fired held rule and floor fill
 *    inserts them as steps the plan cannot drop (only the operator's own plan override can, with a
 *    reason).
 *
 * The switch is for testing rules only. A rule remembered from the operator's words (DC) is advisory
 * until DES-rule-check and shows no Hold (DC rev 2 N7) — `isHoldable` says no for it.
 */

export const HELD_EFFECT = 'allow_with_conditions' as const;

/** WT §4.12: closed and add-only. An unknown token is refused when the rule is written. */
export const HOLD_VOCAB: ReadonlyArray<{ token: string; label: string }> = [
  { token: 'step:test', label: 'a Test step' },
  { token: 'step:walkthrough', label: 'a walkthrough — planned and reviewed by a different helper' },
  { token: 'step:security_review', label: 'a security review' },
];

const TOKENS = new Set(HOLD_VOCAB.map((v) => v.token));

/** A testing rule that is live and was NOT remembered from the operator's words: a decision rule
 *  never shows Hold, whatever its type (DC rev 2 N7 — Hold waits on its checker). */
export function isHoldable(rule: SteeringRule): boolean {
  return steeringTypeOf(rule) === 'testing' && rule.retired !== true && !(rule.provenance.source_kinds ?? []).includes('decision');
}

export function isHeld(rule: SteeringRule): boolean {
  return rule.effect === HELD_EFFECT && (rule.obligations?.length ?? 0) > 0;
}

/** The obligations the rule carries that the vocabulary knows; `[]` when it carries none. */
export function knownObligations(rule: SteeringRule): string[] {
  return (rule.obligations ?? []).filter((t) => TOKENS.has(t));
}

/** Tokens a hold would write that the engine does not define — refused before anything is sent. */
export function unknownObligations(tokens: readonly string[]): string[] {
  return tokens.filter((t) => !TOKENS.has(t));
}

/** The obligations the rule carries outside the Hold vocabulary (an engine check, anything else). */
function nonStepObligations(rule: SteeringRule): string[] {
  return (rule.obligations ?? []).filter((t) => !TOKENS.has(t));
}

/** A hold keeps all existing non-step obligations. Refuse a blocked hold or invalid step selection. */
export function heldRule(rule: SteeringRule, obligations: readonly string[]): SteeringRule | null {
  if (holdBlocked(rule) !== null) return null;
  const list = [...new Set(obligations)];
  if (list.length === 0 || unknownObligations(list).length > 0) return null;
  return { ...rule, effect: HELD_EFFECT, obligations: [...list, ...nonStepObligations(rule).filter((t) => !list.includes(t))] };
}

/** A new effect needs a nonblank phase or tool (INV-S3). At plan.compose only plan steps are allowed. */
export function holdBlocked(rule: SteeringRule): string | null {
  const scope = rule.applies_to ?? [];
  const guidance = engineChecksOf(rule).includes('check:test-fails-on-base')
    ? ' Keep this review check. To require a Test step, create a separate testing rule for plan.compose and turn on “Hold work to it” there.'
    : '';
  if (!scope.some((entry) => entry.trim() !== '')) {
    return `A hold needs a phase or tool in “Applies to”.${guidance}`;
  }
  const others = nonStepObligations(rule);
  if (others.length === 0 || !scope.includes('plan.compose')) return null;
  return `A hold at plan.compose can require only plan steps. This rule also carries ${others.join(', ')}.${guidance}`;
}

/** The rule as ADVISORY: no effect; the trigger and obligations stay on it, inert. */
export function advisoryRule(rule: SteeringRule): SteeringRule {
  const next: SteeringRule = { ...rule };
  delete next.effect;
  return next;
}

/** What the switch's state means, in words. */
export function holdWords(rule: SteeringRule): string {
  if (isHeld(rule)) {
    // Only plan steps are something work GETS; an engine check or any other token the rule carries is not
    // (it is listed under Obligations). Coord r1 on studio#1310.
    const what = knownObligations(rule).map((t) => HOLD_VOCAB.find((v) => v.token === t)?.label ?? t);
    if (what.length === 0) return 'Held, but it names no plan step, so nothing is inserted.';
    return `Held — when it fires, work gets ${joinWords(what)}; only your own plan can drop that.`;
  }
  return 'Advisory — helpers are told about it while planning; nothing is inserted.';
}

function joinWords(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
