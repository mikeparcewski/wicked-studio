import type { CoreEvent, RepoCheckRun, RosterSeat, UnitDenial, WorkUnit, WorktreeChangedPath } from '../api/types.js';
import { gateUngated, gateUngatedReason, judgeSkippedOf, judgeVerdictOf, type EscalationAction } from '../api/wave6-wire.js';
import { parseDenial } from './denialCopy.js';
import { targetedOfferIn } from '../board/floorOverride.js';
import { cliLabel, standInBase } from '../board/seatNames.js';

/**
 * gateVerdict — the evaluator's record for the gate the operator is answering, read off the run's
 * event log (wicked-studio#250, F-3R2-006 — the UI half of wicked-core F-036/F-039).
 *
 * The gate card asked "Approve unit 4 before it runs: verify" and, one denial later, "Unit 4
 * verdict is NOT PASS — …" (the pre-0.33.0 retry-or-reject wording) — and nothing
 * else. The verdict the operator was really answering (the `fix` phase PASSED its floor and its
 * judge; the `verify` phase was DENIED because it changed the worktree it was reviewing, here is
 * the path, here is the restore command) sat on the wire the whole time, in `gateEvaluated`,
 * `evaluatorMutatedWorktree` and `repoChecksEvaluated` (wicked-crew-api-types 0.31.0), rendered
 * only as an expandable thread line.
 *
 * This module is the pure half: pick the DECIDING evaluation and attach its evidence. Zero
 * requests — the card is a view over the event log the run page already hydrates
 * (`store/events.ts`), exactly as `VerdictDetail` reads it for a finished run.
 *
 * WHICH evaluation: the LAST `gateEvaluated` in the log whose `ord` does not exceed the gate's.
 * Arrival order is the daemon's order, so at an open gate "last" is the verdict that opened it —
 * for a pre-run gate "before unit #N" that is the phase that just finished (ord < N, the fix
 * gate); for an escalated gate it is unit N's own denial. The `ord` bound is defensive: a frame
 * for a later unit can never be the answer to an earlier gate. `null` when the log holds no
 * evaluation yet (the very first gate) or is not hydrated — the card then renders NO verdict
 * block, never one fabricated from the prompt.
 *
 * WHAT is attached, by ord and log order (the nearest frame BEFORE the chosen evaluation):
 *  - `repoChecksEvaluated` — the F-039 floor: which repository checks ran, each exit code and
 *    duration, what was skipped; the wire fires it once per fold just before `gateEvaluated`.
 *  - `evaluatorMutatedWorktree` — the F-036 record: the paths an `executes_code: false` phase
 *    changed, the seat that ran it, both tree ids.
 *  - `denial` — the structured twin of `denialReason` (which layer denied, the engine's prose);
 *    an older engine that sends only the prose still yields a denial view with `source: null`.
 *
 * Never overclaimed (FINDING-025): an evaluation with no floor, no judge verdict and no evaluator
 * policy is `'ungated'` — a default-allow the card labels as "nothing gated this phase", not a
 * pass.
 *
 * wicked-core#431 (api-types 0.33.0) put three more facts on the same frames, all read here and
 * all `null` when an older daemon does not send them:
 *  - `gateEvaluated.judgeCli` / `judgeDistinct` — WHO rendered `agentVerdict`, and whether that
 *    seat was identity-distinct from the work's author (evaluator ≠ creator is the doctrine;
 *    `false` means the judge fell back to the single default runner and its independence is
 *    prompt-only). Read off the frame, never inferred from `unitDispatched`.
 *  - `evaluatorMutatedWorktree.restored` / `restoreError` — whether the engine already put the
 *    creator's tree back after the mutation, so a human's Approve now means a retry against the
 *    VERIFIED tree, not adoption of the evaluator's edit.
 *  - `worktreeRestored` (a new frame between the mutation record and the verdict) — what was
 *    discarded and where the discarded edit was pinned (`refs/wicked/suggestions/<run>/<ord>/<attempt>`,
 *    `null` when the pin failed), attached as `restore`.
 */

export type GateOutcome = 'pass' | 'fail' | 'ungated';

/** One repository check the engine ran, narrowed off the wire's {@link RepoCheckRun}. */
export interface GateFloorCheck {
  name: string;
  argv: string[];
  source: string;
  exitCode: number | null;
  timedOut: boolean;
  spawnError: string | null;
  durationMs: number;
  /** The last 4 KiB of the check's stdout / stderr as the engine recorded them (`RepoCheckRun`, on the
   *  wire since api-types 0.31.0) — the evidence behind a failed check, verbatim. `null` when the
   *  stream was empty or the frame predates the field, so no surface paints an empty box (F-255-03). */
  stdoutTail: string | null;
  stderrTail: string | null;
  /** wicked-core#469 (api-types 0.38.0 `RepoCheckRun.classification`): how the engine classed a
   *  failure against the base run — `regression` (fails on head, passes on base),
   *  `pre_existing_in_sandbox` (fails on head AND base — not this change; the legacy token
   *  `floor_env_mismatch` means the same), an open string for newer engines; `null` when the frame
   *  predates the field or the check passed. Rendered by `checkOutcome` (D3 in the benchmark review:
   *  a pre-existing failure used to read "failed"). */
  classification: string | null;
  /** Failure ids present on head AND base / on head only (`RepoCheckRun.preExisting` / `.regressions`). */
  preExisting: string[];
  regressions: string[];
  /** The failing tests the engine read off the runner's output (`RepoCheckRun.failureIds`); `[]` when the
   *  runner's format is not one it knows, or the check passed. */
  failureIds?: string[];
  /** studio#930: head tests that passed on retry. */
  flakyIds: string[];
  /** The same check on the run base (`RepoCheckRun.base.run`) failed too: `true`, passed: `false`, `null`
   *  when the base was not run (or could not be). */
  baseFailed?: boolean | null;
  /** The failing tests of the same check on the run base (`RepoCheckRun.base.run.failureIds`), `null` when the base
   *  was not run (or its run names none). With `failureIds` it is the engine's own per-test comparison, structured. */
  baseFailureIds?: string[] | null;
  /** The failing tests of the check's own re-runs (`RepoCheckRun.reruns[].failureIds`): a failure that reproduces
   *  on the retry is the change's (the engine's WICKED-RETRY rule). */
  rerunFailureIds?: string[];
  /** The base run's flaky tests (`base.run.flakyIds`: failed there, then passed on its re-run): they fail on the base
   *  too, under the same conditions. */
  baseFlakyIds?: string[];
  /** The base run passed only on its own re-run (its `WICKED-RETRY the re-run passed` line, or `selfRetry`): its first
   *  pass failed, so a clean base is not shown. */
  baseCleared?: boolean;
}

/** The F-039 floor as `repoChecksEvaluated` reported it. */
export interface GateFloorView {
  passed: boolean;
  criterion: string;
  attempt: number | null;
  checks: GateFloorCheck[];
  skipped: string[];
}

/** The F-036 record as `evaluatorMutatedWorktree` reported it. */
export interface GateMutationView {
  cli: string;
  phase: string;
  beforeTree: string;
  afterTree: string;
  headMoved: boolean;
  changed: WorktreeChangedPath[];
  /** wicked-core#431: whether the engine restored the creator's tree right after the mutation.
   *  `null` when the frame predates the field (an older engine) — the card then keeps the manual
   *  `git read-tree` remedy the denial prose carries and says nothing about a restore. */
  restored: boolean | null;
  /** Why the restore failed or was not attempted, when `restored === false`. */
  restoreError: string | null;
}

/** The `worktreeRestored` record (wicked-core#431, api-types 0.33.0): what the engine put back and
 *  what it threw away. Follows `evaluatorMutatedWorktree` when `restored` is `true`. */
export interface GateRestoreView {
  /** The tree id the worktree was restored to (the creator's baseline). */
  tree: string;
  /** The commit `HEAD` was reset to when the phase had moved it; `null` when it had not. */
  head: string | null;
  /** Exactly what the evaluator's edit was — the same list the mutation event carried as `changed`. */
  discarded: WorktreeChangedPath[];
  /** Where the discarded edit was pinned (`refs/wicked/suggestions/<run>/<ord>/<attempt>`), so
   *  `git show <ref>` reads it back; `null` when the pin failed. */
  suggestionRef: string | null;
}

/** The winning denial: structured when the wire carries `denial`, prose-only from an older engine. */
export interface GateDenialView {
  /** The denying layer (`worktree_guard`, `repo_checks`, …); `null` when only the prose survived. */
  source: string | null;
  /** The engine's prose, verbatim — it carries the remedy (the restore command, the def change). */
  reason: string;
  claimId: string | null;
  ruleIds: string[];
  deniedTool: string | null;
  phase: string | null;
}

export interface GateVerdictView {
  ord: number | null;
  outcome: GateOutcome;
  criterion: string | null;
  hasDeterministicFloor: boolean;
  deterministicPass: boolean;
  /** The judge's verdict — `null` when no judge ran, INCLUDING the engine's `"skipped"` token
   *  (studio#306), which is read into {@link judgeSkipped} instead. */
  agentVerdict: string | null;
  /** studio#306: the engine SAYS it deliberately ran no judge (`agentVerdict: "skipped"`, the only
   *  eligible judge seat was the creator's) — and why. `null` otherwise. */
  judgeSkipped: string | null;
  agentReasoning: string | null;
  evaluatorPass: boolean | null;
  /** studio#601: the evaluator's own `VERDICT:` token (`gateEvaluated.evaluatorVerdict`, api-types
   *  0.38.0) — `"PASS"`, `"FAIL"`, … — `null` when none was parsed or the frame predates the field. */
  evaluatorVerdict?: string | null;
  /** studio#612: the gate's floor note (`gateEvaluated.floorNote`) — a waiver, or core#782's floor
   *  fix disclosure (the verdict was given on the pre-fix tree); `null` when none. */
  floorNote?: string | null;
  evaluatorPolicies: string[];
  denial: GateDenialView | null;
  floor: GateFloorView | null;
  mutation: GateMutationView | null;
  /** The `worktreeRestored` record for this fold, when the engine restored the creator's tree. */
  restore: GateRestoreView | null;
  /** The council seat key the layer-2 judge ran under (`codex`, `pi`, …); `null` when no judge ran,
   *  on the bus-mediated path, and from a daemon that predates api-types 0.33.0. */
  judgeCli: string | null;
  /** Whether that judge seat was identity-distinct from the work's author; `null` when unknown. */
  judgeDistinct: boolean | null;
  /**
   * Whether the frame CARRIED the `judgeCli` key at all (api-types 0.33.0+): `true` with
   * `judgeCli === null` is the engine SAYING no judge ran on this verdict — the single-seat case the
   * card must not dress as evaluator ≠ creator (independent review of #263, F-5). `false` from a
   * pre-0.33 frame, which claims nothing either way.
   */
  judgeReported: boolean;
  /** (wicked-core judge fallback) The engine's disclosure line when `judgeCli` was seated as a FALLBACK for a
   *  benched or unavailable preferred judge (`assurance.judgeFallbacks[0].label`, shown as-is); absent otherwise. */
  judgeFallback?: string | null;
  /** (wicked-core#1930, studio#1437) The engine's sentence when a STAND-IN answered the judge role
   *  (`assurance.roles[]` `{role:'judge', filled:'stand_in'}`): `judgeCli` is then the stand-in's seat (`claude~2`),
   *  not the legacy frame's base seat, and the card says it is a stand-in. Absent otherwise. */
  judgeStandIn?: string | null;
  /**
   * The engine SAYS the unit went ungated (api-types 0.36.0 `gateEvaluated.ungated` — wave 6,
   * F-7R2-005): no eligible judge seat could be convened, so evaluator ≠ creator was not held and
   * the verdict is a disclosed default-allow, never a pass. `false` from a daemon that does not send
   * the field — the card's own "no floor, no judge, no policy" fold then decides `outcome`.
   */
  ungated: boolean;
  /** Why (`ungatedReason`, e.g. "no eligible judge seat"); `null` when the frame carries none. */
  ungatedReason: string | null;
  /**
   * The ATTEMPT this evaluation judged — the `attempt` of the nearest `unitDispatched` for the same
   * ord before it (`gateEvaluated` itself carries none). `null` when no dispatch frame precedes it
   * in the log. An escalation gate is about the LATEST attempt (F-7R2-018): an earlier attempt's
   * verdict is not this gate's.
   */
  attempt: number | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** A recorded stream tail: a non-blank string, else `null` — an empty stream is nothing to show. */
const tail = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function denialOf(ev: CoreEvent): GateDenialView | null {
  const raw = ev.denial;
  if (isRecord(raw) && typeof raw.reason === 'string') {
    // Either casing survives the wire (api-types 0.31.0 spells it camelCase; earlier engines and
    // the unit-record twin spell `claim_id` / `rule_ids` — the same tolerance `denialCopy.ts`
    // already keeps), so a snake_case denial never drops its rule ids from the card.
    const d = raw as Partial<UnitDenial> & Record<string, unknown>;
    return {
      source: str(d.source),
      reason: d.reason as string,
      claimId: str(d.claimId) ?? str(d['claim_id']),
      ruleIds: strings(d.ruleIds ?? d['rule_ids']),
      deniedTool: str(d.deniedTool) ?? str(d['denied_tool']),
      phase: str(d.phase),
    };
  }
  const prose = str(ev.denialReason);
  if (prose === null || prose === '') return null;
  return { source: null, reason: prose, claimId: null, ruleIds: [], deniedTool: null, phase: null };
}

function checkOf(raw: unknown): GateFloorCheck | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null;
  const c = raw as Partial<RepoCheckRun> & Record<string, unknown>;
  return {
    name: c.name as string,
    argv: strings(c.argv),
    source: str(c.source) ?? '',
    exitCode: typeof c.exitCode === 'number' ? c.exitCode : null,
    timedOut: c.timedOut === true,
    spawnError: str(c.spawnError),
    durationMs: typeof c.durationMs === 'number' ? c.durationMs : 0,
    stdoutTail: tail(c.stdoutTail),
    stderrTail: tail(c.stderrTail),
    classification: str(c.classification),
    preExisting: strings(c.preExisting),
    regressions: strings(c.regressions),
    failureIds: strings(c.failureIds),
    flakyIds: strings(c['flakyIds']),
    baseFailed: baseFailedOf(c.base),
    baseFailureIds: baseFailureIdsOf(c.base),
    rerunFailureIds: [
      ...(Array.isArray(c['reruns']) ? (c['reruns'] as unknown[]).flatMap((r) => (isRecord(r) ? strings((r as Record<string, unknown>)['failureIds']) : [])) : []),
      ...(isRecord(c['retry']) ? strings((c['retry'] as Record<string, unknown>)['failureIds']) : []),
    ],
    baseFlakyIds: baseRunOf(c.base) !== null ? strings(baseRunOf(c.base)!['flakyIds']) : [],
    baseCleared: baseClearedOf(c.base),
  };
}

function baseRunOf(base: unknown): Record<string, unknown> | null {
  const run = isRecord(base) ? (base as Record<string, unknown>)['run'] : null;
  return isRecord(run) ? run as Record<string, unknown> : null;
}

/** The base run's own retry cleared its first pass (the engine's WICKED-RETRY marker, or its self-retry flag). */
function baseClearedOf(base: unknown): boolean {
  const r = baseRunOf(base);
  if (r === null) return false;
  return r['selfRetry'] === true || (typeof r['stdoutTail'] === 'string' && /^WICKED-RETRY the re-run passed\b/mu.test(r['stdoutTail']));
}

/** The base run's failing tests (`RepoCheckRun.base.run.failureIds`), or `null` when no base run names any. */
function baseFailureIdsOf(base: unknown): string[] | null {
  const run = isRecord(base) ? (base as Record<string, unknown>)['run'] : null;
  if (!isRecord(run)) return null;
  const ids = strings((run as Record<string, unknown>)['failureIds']);
  return ids.length > 0 ? ids : null;
}

/** Whether the check's run on the base failed (`base.run` — an open object on the pinned api-types). */
function baseFailedOf(base: unknown): boolean | null {
  const run = isRecord(base) ? (base as Record<string, unknown>)['run'] : null;
  if (!isRecord(run)) return null;
  const r = run as Record<string, unknown>;
  if (r['timedOut'] === true || (typeof r['spawnError'] === 'string' && r['spawnError'] !== '')) return true;
  return typeof r['exitCode'] === 'number' ? r['exitCode'] !== 0 : null;
}

/** The F-039 floor off a `repoChecksEvaluated` frame — shared with the deliver re-verify
 *  (`deliverLiftModel.ts`), which is the same frame emitted for the deliver ord. */
export function floorOf(ev: CoreEvent): GateFloorView {
  return {
    passed: ev.passed === true,
    criterion: str(ev.criterion) ?? '',
    attempt: typeof ev.attempt === 'number' ? ev.attempt : null,
    checks: Array.isArray(ev.checks) ? ev.checks.map(checkOf).filter((c): c is GateFloorCheck => c !== null) : [],
    skipped: strings(ev.skipped),
  };
}

/** The floor let the step through with no check to run: nothing was tested, so it is never said as a pass. A floor that
 *  FAILED before any check ran is a real failure and is not this. */
export function noChecksRan(floor: GateFloorView | null): boolean {
  return floor !== null && floor.passed && floor.checks.length === 0;
}

/** Narrow a wire `ChangedPath[]` — anything that is not `{path, status}` strings is dropped. */
function changedPaths(v: unknown): WorktreeChangedPath[] {
  return Array.isArray(v)
    ? v.filter(
        (p): p is WorktreeChangedPath => isRecord(p) && typeof p.path === 'string' && typeof p.status === 'string',
      )
    : [];
}

function mutationOf(ev: CoreEvent): GateMutationView {
  return {
    cli: str(ev.cli) ?? '',
    phase: str(ev.phase) ?? '',
    beforeTree: str(ev.beforeTree) ?? '',
    afterTree: str(ev.afterTree) ?? '',
    headMoved: ev.headMoved === true,
    changed: changedPaths(ev.changed),
    // Absent (an older engine) is `null`, never `false`: `false` is the engine SAYING the restore
    // failed, and the card renders that as a warning it must not fabricate.
    restored: typeof ev.restored === 'boolean' ? ev.restored : null,
    restoreError: str(ev.restoreError),
  };
}

function restoreOf(ev: CoreEvent): GateRestoreView {
  return {
    tree: str(ev.tree) ?? '',
    head: str(ev.head),
    discarded: changedPaths(ev.discarded),
    suggestionRef: str(ev.suggestionRef),
  };
}

/**
 * The nearest frame of `type` for `ord` BEFORE index `before`, or `null` — searching back only as
 * far as the previous `gateEvaluated` for the same ord. Evidence belongs to ONE fold: a retry's
 * evaluation must not inherit the mutation record or the repo checks of the attempt it replaced
 * (the ord-4 `verify` retry in the recording passed on its own floor; attempt 0's changed path is
 * that attempt's story, and the previous verdict is the boundary between them).
 */
function nearestBefore(events: readonly CoreEvent[], before: number, type: string, ord: number | null): CoreEvent | null {
  for (let i = before - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === 'gateEvaluated' && (ord === null || e.ord === ord)) return null;
    if (e.type !== type) continue;
    if (ord !== null && e.ord !== ord) continue;
    return e;
  }
  return null;
}

/**
 * The deciding evaluation for a gate on `gateOrd` (the card's `ord`; omit to take the last
 * evaluation in the log), with its floor and mutation evidence attached. `null` when the log
 * holds no qualifying `gateEvaluated`.
 */
/** The `attempt` of the nearest `unitDispatched` for `ord` BEFORE index `before` (exclusive; the whole
 *  log when `before` is omitted), or `null` when none precedes — which attempt a frame at `before`
 *  belongs to. */
export function attemptBefore(events: readonly CoreEvent[], ord: number, before: number = events.length): number | null {
  for (let i = Math.min(before, events.length) - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === 'unitDispatched' && e.ord === ord && typeof e.attempt === 'number') return e.attempt;
  }
  return null;
}

export function gateVerdict(events: readonly CoreEvent[], gateOrd?: number): GateVerdictView | null {
  let idx = -1;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.type !== 'gateEvaluated') continue;
    // A bounded lookup needs a numeric ordinal to bound: a frame with no `ord` cannot be shown to
    // belong at or below this gate, so it is never the answer to one (Copilot on #252). Unbounded
    // (no `gateOrd`) still takes the last evaluation whatever its shape.
    if (gateOrd !== undefined && (typeof e.ord !== 'number' || e.ord > gateOrd)) continue;
    idx = i;
  }
  if (idx === -1) return null;
  const ev = events[idx]!;
  const ord = typeof ev.ord === 'number' ? ev.ord : null;

  const hasDeterministicFloor = ev.hasDeterministicFloor === true;
  const agentVerdict = judgeVerdictOf(ev as Record<string, unknown>);
  const judgeSkipped = judgeSkippedOf(ev as Record<string, unknown>);
  const evaluatorPolicies = strings(ev.evaluatorPolicies);
  const denial = denialOf(ev);
  const combined = ev.combined === true;
  // Wave 6 (api-types 0.36.0): the engine's own word that no judge could be convened wins over the
  // fold below — a floor may still have run (`hasDeterministicFloor`), but the verdict is UNGATED
  // on the evaluator axis and the card says why. A denial is still a denial.
  const ungated = gateUngated(ev);
  const ungatedReason = gateUngatedReason(ev);

  const outcome: GateOutcome =
    !combined || denial !== null
      ? 'fail'
      : ungated || (!hasDeterministicFloor && agentVerdict === null && evaluatorPolicies.length === 0)
        ? 'ungated'
        : 'pass';

  const floorFrame = nearestBefore(events, idx, 'repoChecksEvaluated', ord);
  const mutationFrame = nearestBefore(events, idx, 'evaluatorMutatedWorktree', ord);
  // The restore record rides the same fold: emitted AFTER the mutation frame and BEFORE the verdict
  // (wicked-core#431), so the same bounded look-back finds it and a retry never inherits it.
  const restoreFrame = nearestBefore(events, idx, 'worktreeRestored', ord);

  return {
    ord,
    outcome,
    criterion: str(ev.criterion),
    hasDeterministicFloor,
    deterministicPass: ev.deterministicPass === true,
    agentVerdict,
    judgeSkipped,
    agentReasoning: str(ev.agentReasoning),
    evaluatorPass: typeof ev.evaluatorPass === 'boolean' ? ev.evaluatorPass : null,
    evaluatorVerdict: str((ev as Record<string, unknown>)['evaluatorVerdict']),
    floorNote: tail((ev as Record<string, unknown>)['floorNote']),
    evaluatorPolicies,
    denial,
    floor: floorFrame === null ? null : floorOf(floorFrame),
    mutation: mutationFrame === null ? null : mutationOf(mutationFrame),
    restore: restoreFrame === null ? null : restoreOf(restoreFrame),
    ...judgeSeatOf(ev as Record<string, unknown>),
    judgeReported: 'judgeCli' in (ev as Record<string, unknown>),
    judgeFallback: fallbackLabelOf((ev as Record<string, unknown>)['assurance']),
    ungated,
    ungatedReason,
    attempt: ord === null ? null : attemptBefore(events, ord, idx),
  };
}

/**
 * The unit an ESCALATION gate is about, read off the engine's own prompt spellings — the
 * triage escalation ("Unit N failed and triage escalated: …") and the verdict escalation
 * ("Unit N verdict is NOT PASS — …"). `null` for a pre-run gate ("Approve unit N before it
 * runs: …") and for any prompt this cannot read — the pre-run rule then stands.
 */
export function escalationUnit(prompt: string | undefined): number | null {
  if (prompt === undefined) return null;
  const m = /^\s*Unit\s+(\d+)\s+(?:failed and triage escalated|verdict is NOT PASS)/i.exec(prompt);
  return m === null ? null : Number(m[1]);
}

/**
 * The verdict block a gate card may show (acceptance finding F-7R2-018): {@link gateVerdict}
 * bounded on the gate's ord, AND — for an escalation gate about unit N — only unit N's OWN
 * evaluation. The phase7-r2 rig's "Unit 3 failed and triage escalated" card rendered unit 2's
 * vacuous pass ("Evaluator verdict — build · UNGATED") under a card about unit 3, because a
 * worker failure leaves no `gateEvaluated` for N and the last-at-or-below lookup fell through
 * to N-1. A pre-run gate ("Approve unit N before it runs") keeps the previous phase's verdict —
 * that IS what the operator is approving (F-3R2-006). No verdict for THAT unit ⇒ no block.
 *
 * Keyed on ord AND attempt: an escalation is about the LATEST attempt of unit N (the last
 * `unitDispatched` for N), so a verdict that judged an EARLIER attempt — attempt 1 denied, attempt 2's
 * worker then failed — is not this gate's either, and is dropped the same way.
 */
export function gateVerdictFor(events: readonly CoreEvent[], gateOrd: number | undefined, prompt: string | undefined): GateVerdictView | null {
  if (typeof gateOrd !== 'number') return null;
  const view = gateVerdict(events, gateOrd);
  if (view === null) return null;
  const unit = escalationUnit(prompt);
  if (unit === null) return view;
  if (view.ord !== unit) return null;
  const latest = attemptBefore(events, unit);
  if (latest !== null && view.attempt !== null && view.attempt !== latest) return null;
  return view;
}

/**
 * Whether this gate is a FAILURE escalation — the unit's worker failed (or triage gave up on it)
 * and the engine escalated to a human (F-7R2-007): the gate whose plain Approve re-dispatches the
 * SAME dead seat. Read off the engine's prompt spelling, or the deciding denial's kind (crew's
 * `worker_failure` layer, the `triage escalation:` / `Worker FAILED` prose `denialCopy` knows).
 */
export function isFailureEscalation(prompt: string | undefined, view: GateVerdictView | null): boolean {
  if (prompt !== undefined && /^\s*Unit\s+\d+\s+failed and triage escalated/i.test(prompt)) return true;
  if (view === null || view.outcome !== 'fail' || view.denial === null) return false;
  if (view.denial.source === 'worker_failure') return true;
  const kind = parseDenial(view.denial.reason, view.denial.source === null ? null : { source: view.denial.source }).kind;
  return kind === 'triage' || kind === 'worker-failed';
}

/**
 * Whether this gate is an ENGINE ESCALATION — any of the daemon 0.7.38 escalation conditions
 * that render the four-verb layout (Retry / Request changes / Reject / Cancel run):
 *  - the triage-escalated spelling ("Unit N failed and triage escalated");
 *  - the "confirm to retry the phase" prompt family (`floor_failed` and `verdict_not_pass`
 *    conditions — floor-check failure and evaluator-verdict failure respectively);
 *  - a denial whose source is `repo_checks` or `evaluator_verdict` (the promptless
 *    daemon-restart fallback for the two non-triage conditions above).
 *
 * Distinct from {@link isFailureEscalation}, which is used only for the seat-reassign lever
 * (F-7R2-007 / F-E2E-014). `isFailureEscalation` must not widen.
 */
export function isEscalationGate(prompt: string | undefined, view: GateVerdictView | null): boolean {
  // Every failure escalation is an escalation (#310 R6): the dead-seat, never-seated and
  // promptless worker-failure gates render the escalation layout too, one layout per escalation.
  if (isFailureEscalation(prompt, view)) return true;
  // floor_failed (repo_checks) and verdict_not_pass (evaluator_verdict) — denial-source is
  // authoritative. The same denial source covers the promptless daemon-restart fallback:
  // `gateEvaluated` is emitted before `awaitingHuman`, so the event log always carries the denial
  // when the gate card renders. We do NOT match on the "confirm to retry the phase" prompt text
  // alone — the legacy worktree-guard prompt (pre-wicked-core#431) uses identical wording.
  if (view?.denial?.source === 'repo_checks') return true;
  // core#469: a floor that did not FINISH is the same escalation, with its own three arms.
  if (view?.denial?.source === 'repo_checks_timeout') return true;
  if (view?.denial?.source === 'evaluator_verdict') return true;
  // #310 R9: a host that does not hydrate the run's events (the steering-author and testing panels)
  // still reads the two escalation prompts no other gate shares. The floor prompt names its floor;
  // the verdict prompt names the request-changes arm, which the legacy worktree-guard prompt
  // ("… confirm to retry the phase, or reject …") never does.
  if (prompt !== undefined) {
    if (/^\s*Unit\s+\d+\s+failed its deterministic floor\b/i.test(prompt)) return true;
    if (/^\s*Unit\s+\d+\s+verdict is NOT PASS\b[^]*\brequest\s+changes\b/i.test(prompt)) return true;
  }
  return false;
}

/** One escalation arm the card may offer, with what it does said first (core#469 / core#467). */
export interface EscalationOffer {
  action: EscalationAction;
  label: string;
  consequence: string;
}

/** The timeout arms the engine's prompt does not offer, each with the engine's reason (shown as the row's why-not). */
export function escalationWhyNot(prompt: string | undefined, denialReason?: string | null): string[] {
  const t = targetedOfferIn(prompt, denialReason);
  return t.state === 'unavailable' ? [t.reason] : [];
}

/**
 * studio#612 (wicked-core#782 / #811): whether "approve with a note" at this gate is a FLOOR FIX —
 * the gate's unit is a read-only phase (worktree-guarded, `executes_code: false`) whose own
 * repo-checks floor denied it. There the engine hands the note to a seat DISTINCT from the phase,
 * which makes the fix in the worktree; then only the floor re-runs (the phase's verdict stands).
 * The engine's prompt names that arm on exactly that gate ("approve with a note to have a seat
 * other than this read-only phase's make that fix …"), which is the authoritative reading; a gate
 * read before its prompt carries the arm still qualifies on the unit's own plan-time flags
 * (`worktree_guarded` + `repo_checks_floor`, when the wire carries them) and a floor denial of
 * THIS unit.
 */
export function isFloorFixGate(
  prompt: string | undefined,
  view: GateVerdictView | null,
  units: readonly WorkUnit[] | undefined,
  gateOrd: number | undefined,
): boolean {
  if (prompt !== undefined && /\bapprove with a note to have a seat other than this read-only phase/i.test(prompt)) return true;
  if (view === null || typeof gateOrd !== 'number' || view.ord !== gateOrd || view.outcome !== 'fail') return false;
  const source = view.denial?.source;
  if (source !== 'repo_checks' && source !== 'repo_checks_timeout') return false;
  const unit = units?.find((u) => u.ord === gateOrd) as (WorkUnit & Record<string, unknown>) | undefined;
  return unit !== undefined && unit['worktree_guarded'] === true && unit['repo_checks_floor'] === true;
}

/**
 * The escalation arms (crew#699, api-types 0.57.0) the engine ACCEPTS at this gate, mirroring its
 * own refusal checks (`floor_rerun_request` / `adoptable_suggestion` in wicked-core `actor.rs`), so
 * the card never offers a button the daemon answers with a 409:
 *  - `extend` / `targeted` / `accept_partial` — the gate's unit was denied because its repo-checks
 *    floor did not FINISH (`denial.source: 'repo_checks_timeout'`); `accept_partial` only when the
 *    floor report names a check to waive (one that did not pass, or one that never ran).
 *  - `accept_suggestion` — an EVALUATOR unit the worktree guard denied, whose edit the engine
 *    restored and pinned (`worktreeRestored.suggestionRef`), with a creator phase to hand it to.
 * Empty on every other gate, and when the log that proves the condition is not hydrated.
 */
export function escalationOffers(
  view: GateVerdictView | null,
  gateOrd: number | undefined,
  units: readonly WorkUnit[] | undefined,
  runId: string,
  prompt?: string,
): EscalationOffer[] {
  if (view === null || typeof gateOrd !== 'number' || view.ord !== gateOrd || view.outcome !== 'fail') return [];
  if (view.denial?.source === 'repo_checks_timeout') {
    const offers: EscalationOffer[] = [
      {
        action: 'extend',
        label: 'Re-run the checks with twice the time',
        consequence: 'Re-runs every check on the tree as it stands, each under twice its time bound. The seat does not run again; the result goes through the ordinary gate.',
      },
    ];
    // The engine's own text is the offer: with no targeted command declared it refuses `targeted` (wicked-core#1392).
    const targeted = targetedOfferIn(prompt, view.denial?.reason).state;
    if (targeted !== 'unavailable') {
      offers.push({
        action: 'targeted',
        label: 'Re-run with the targeted tests',
        // Only an engine that names the declared command (core-ts ≥ 0.15.38) is known to refuse rather than waive.
        consequence: targeted === 'declared'
          ? "Re-runs the checks with the repo's declared targeted test command in place of the full test set. It waives nothing: with no targeted command declared the engine refuses it and the gate stays open. The seat does not run again."
          : "Re-runs the checks with the repo's declared targeted test command in place of the full test set. This engine doesn't say whether one is declared: with none, a current engine refuses it and the gate stays open, but an engine before core-ts 0.15.38 waives the test set instead (named in the floor note). The seat does not run again.",
      });
    }
    const waive = view.floor === null
      ? []
      : [...view.floor.checks.filter((c) => !checkOutcome(c).ok).map((c) => c.name), ...view.floor.skipped];
    if (waive.length > 0) {
      offers.push({
        action: 'accept_partial',
        label: 'Accept what passed — waive the tests',
        consequence: `Waives ${waive.join(', ')} (the checks that did not pass or did not run) and re-runs the ones that passed. Recorded as “tests waived by the operator”, and named in the gate's floor note, so the record shows what was not verified.`,
      });
    }
    return offers;
  }
  if (!isRestoredRetry(view, gateOrd)) return [];
  const ref = view.restore?.suggestionRef ?? null;
  if (ref === null || view.mutation === null || view.mutation.afterTree === '' || units === undefined) return [];
  const unit = units.find((u) => u.ord === gateOrd);
  if (unit === undefined || unit.role !== 'evaluator') return [];
  const creator = units.filter((u) => u.ord < gateOrd && u.role === 'creator').sort((a, b) => b.ord - a.ord)[0];
  if (creator === undefined) return [];
  const paths = (view.restore?.discarded.length ? view.restore.discarded : view.mutation.changed).map((c) => c.path);
  return [{
    action: 'accept_suggestion',
    label: "Adopt the evaluator's edit",
    consequence: `Applies the evaluator's discarded edit (${paths.length > 0 ? paths.join(', ') : 'the pinned tree'}; ${ref}) to the worktree and sends the run back to ${phaseLabel(runId, units, creator.ord)}, which owns and reworks it; that phase's floor judges the result.`,
  }];
}

/**
 * Where the gate came from (studio#232), in the engine's own word (`awaitingHuman.gateKind`,
 * wicked-core#456 F7) — never inferred from the prompt. `null` for a kind this card does not
 * attribute (escalations have their own hint line) and for an engine that names none.
 */
export function gateSourceLine(kind: string | null | undefined): string | null {
  switch (kind) {
    case 'run_level': return "Run-level gate: the launch's human-confirm setting paused the run before this unit.";
    case 'def': return 'Workflow-declared gate: the workflow gates this phase, whatever the run-level human-confirm setting says.';
    case 'deliver': return "Deliver gate: the engine asks before it pushes the run branch.";
    case 'terminal': return 'Final gate: the workflow always gates its last phase.';
    default: return null;
  }
}

/** Whether the gate is a capped review's adjudication (its approve lands the work and advances). */
export function isReviewAdjudication(gate: { gateKind?: string | undefined; prompt: string }): boolean {
  return gate.gateKind === 'review_adjudication'
    || (/^\s*Unit\s+\d+\s+verdict is NOT PASS again\b/i.test(gate.prompt) && /\bApprove = LAND WITH CARRIED ITEMS\b/i.test(gate.prompt));
}
/**
 * studio#1143: whether the person already landed this ord's capped review (a `review_adjudication` frame at the ord
 * answered with an approve, and no newer gate activity at the ord since: a later `gateEvaluated`, `gateEscalated`
 * or non-terminal `awaitingHuman` means the review ran again). The terminal gate that follows is the workflow's
 * final confirm, not an escalation: the review's last FAIL verdict is stale there.
 */
export function landedReviewAt(events: readonly CoreEvent[] | null, ord: number | undefined): boolean {
  if (events === null || typeof ord !== 'number') return false;
  let pending = false;
  let landed = false;
  for (const ev of events) {
    const e = ev as unknown as Record<string, unknown>;
    if (e['ord'] !== ord) continue;
    if (e['type'] === 'awaitingHuman') {
      const adj = isReviewAdjudication({ gateKind: typeof e['gateKind'] === 'string' ? e['gateKind'] : undefined, prompt: typeof e['prompt'] === 'string' ? e['prompt'] : '' });
      pending = adj;
      // Any other gate at the ord than the final confirm is newer activity: the landing no longer stands.
      if (adj || e['gateKind'] !== 'terminal') landed = false;
    } else if (e['type'] === 'gateEvaluated' || e['type'] === 'gateEscalated') {
      // The review ran again after the land: its new verdict is the one that counts.
      landed = false;
      pending = false;
    } else if (e['type'] === 'gateDecided' && pending && e['allow'] === true) {
      landed = true;
      pending = false;
    }
  }
  return landed;
}

/** The terminal gate of a run whose person landed the review at this ord (studio#1143), else false. */
export function isLandedTerminal(gate: { gateKind?: string | null | undefined; ord: number }, events: readonly CoreEvent[] | null): boolean {
  const kind = gate.gateKind ?? (events === null ? undefined : gateFrameFor(events, gate.ord)?.gateKind ?? undefined);
  return kind === 'terminal' && landedReviewAt(events, gate.ord);
}


/** The run's latest `awaitingHuman` for `ord`: the engine's gate kind and the unit it reviews. */
export function gateFrameFor(events: readonly CoreEvent[], ord: number | undefined): { gateKind: string | null; reviewingOrd: number | null } | null {
  if (typeof ord !== 'number') return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i] as unknown as Record<string, unknown>;
    if (e['type'] !== 'awaitingHuman' || e['ord'] !== ord) continue;
    const kind = e['gateKind'];
    const reviewing = e['reviewingOrd'];
    return { gateKind: typeof kind === 'string' && kind !== '' ? kind : null, reviewingOrd: typeof reviewing === 'number' ? reviewing : null };
  }
  return null;
}

/**
 * The finished unit a pre-run gate before `ord` asks the operator to approve (studio#232): the
 * engine's `reviewingOrd` when it names one, else the latest done unit before `ord`. `null` when
 * nothing ran before the gate (the intake gate) or the host holds no units.
 */
export function reviewedUnitFor(units: readonly WorkUnit[] | undefined, ord: number | undefined, reviewingOrd: number | null): WorkUnit | null {
  if (units === undefined || typeof ord !== 'number') return null;
  if (reviewingOrd !== null) return units.find((u) => u.ord === reviewingOrd) ?? null;
  return units.filter((u) => u.ord < ord && u.status === 'done').sort((a, b) => b.ord - a.ord)[0] ?? null;
}

/**
 * The creator phase an approve's steer may target instead of the unit about to run (core#465):
 * the first creator at or after `ord`, when the unit about to run is NOT itself a creator — the
 * engine's `amendScope: "creator"` arm. `null` when the choice would not change anything.
 */
export function steerScopeTarget(units: readonly WorkUnit[] | undefined, ord: number | undefined): WorkUnit | null {
  if (units === undefined || typeof ord !== 'number') return null;
  const cursor = units.find((u) => u.ord === ord);
  if (cursor === undefined || cursor.role === 'creator') return null;
  return units.filter((u) => u.ord >= ord && u.role === 'creator').sort((a, b) => a.ord - b.ord)[0] ?? null;
}

/**
 * studio#627: whether the engine accepts a Send back (`request_changes`) at the gate on `ord`. The
 * engine refuses it, before the gate resolves, unless the unit at its cursor is itself a creator or
 * a creator phase precedes it (wicked-core `actor.rs` "no creator phase precedes unit N — approve
 * (retry) or reject"; `pipeline::most_recent_prior_creator`). The same rule refuses a team
 * dispute's rework. A host that holds no units, or not the gate's unit, cannot tell: the arm stays.
 */
export function sendBackAccepted(units: readonly WorkUnit[] | undefined, ord: number | undefined): boolean {
  if (units === undefined || typeof ord !== 'number') return true;
  const cursor = units.find((u) => u.ord === ord);
  if (cursor === undefined) return true;
  return cursor.role === 'creator' || units.some((u) => u.ord < ord && u.role === 'creator');
}

/**
 * The conversational step a send-back at this gate re-runs (DES-learn-workflow §3.1, engine
 * `conversation_turn`): at a gate between steps (the cursor has not run), the step just before the
 * cursor, when it ran, is not a Tool or a creator, and no creator precedes it (learn's walkthrough). There "send back" is a follow-up question to that
 * step, not a return to a creator. `null` everywhere else.
 */
export function conversationStep(units: readonly WorkUnit[] | undefined, ord: number | undefined): WorkUnit | null {
  if (units === undefined || typeof ord !== 'number') return null;
  const cursor = units.find((u) => u.ord === ord);
  if (cursor === undefined) return null;
  // The gate sits BETWEEN steps: the cursor has not run, so the work under review is the step before it.
  if (cursor.status !== 'pending' && cursor.status !== 'distributed') return null;
  const prior = units.find((u) => u.ord === ord - 1);
  if (prior === undefined || prior.status !== 'done' || (prior.tool_cmd ?? null) !== null || prior.role === 'creator') return null;
  if (units.some((u) => u.ord < prior.ord && u.role === 'creator')) return null;
  return prior;
}

/**
 * Whether this gate's floor never ran its checks because of the machine, not the work (wicked-core#1846): the engine's
 * own words, "Unit N's checks did not run: <cause>" (or "did not finish", when the disk stopped it part way), or an older
 * engine's "Unit N failed its deterministic floor (…):
 * repo checks floor could not run: environment: <cause>". The cause is the floor's (the disk was short of space). Nothing
 * failed, so no seat, send-back or override fixes it: free the space, then retry.
 */
export function isFloorNotRun(prompt: string | undefined): boolean {
  if (prompt === undefined) return false;
  return /^\s*Unit\s+\d+['’]s checks did not (?:run|finish):/i.test(prompt)
    || /^\s*Unit\s+\d+\s+failed its deterministic floor\s*\([^)]*\):\s*repo checks floor could not run:\s*environment:/i.test(prompt);
}

/**
 * Whether this gate's failure is one NO seat can fix (studio#315, F-RC2-003): the unit's LAUNCH was
 * refused before any work ran — the engine's environment-refusal arm (`stepFailed.failureKind:
 * environmentRefused` on the gate's unit, or its prompt "Unit N (cli) refused its environment…"),
 * or a retried attempt that failed again before its work was judged (core#556: fence, snapshot,
 * environment, permission). Another seat meets the same environment: on run `db708484` the
 * reassigned retry refused byte-for-byte identically and the run was lost. Read off the engine's
 * own words and events only — never a guess over the failure text.
 */
export function isLaunchRefusal(prompt: string | undefined, events: readonly CoreEvent[], ord: number | undefined): boolean {
  if (prompt !== undefined) {
    // wicked-core#1846: the floor's checks never ran on this machine (the disk was short of space). Another seat
    // meets the same machine, and nothing about the work failed.
    if (isFloorNotRun(prompt)) return true;
    if (/^\s*Unit\s+\d+\s+\([^)]*\)\s+refused its environment\b/i.test(prompt)) return true;
    if (/^\s*Unit\s+\d+\s+failed again on attempt\s+\d+\s+before its work was judged/i.test(prompt)) return true;
  }
  if (typeof ord !== 'number') return false;
  // The LATEST step failure of the gate's unit decides: an earlier refusal that a later real
  // failure superseded is not this gate's cause.
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = events[i] as unknown as Record<string, unknown>;
    if (e['type'] !== 'stepFailed' || e['ord'] !== ord) continue;
    return e['failureKind'] === 'environmentRefused';
  }
  return false;
}

/**
 * The failed unit's seat, TRI-STATE (#274 — the F-E2E-014 fix collapsed two of these into one):
 *  - a `string` — the unit is known and had that seat;
 *  - `null` — the unit is known and PROVABLY had no seat (a tool-only / seatless unit);
 *  - `undefined` — this host cannot tell: it holds no `units` (the steering-author and testing-launch
 *    panels, the landing inbox before the run is loaded), or the ord is not among the units it holds.
 * Only the `null` reading suppresses the seat remedy; an unknown seat keeps the lever, exactly as
 * every host did before F-E2E-014 (the panel's one-shot `GET /runs/:id` seat-pool read still applies).
 */
export function failedSeatOf(
  units: readonly WorkUnit[] | undefined,
  ord: number | undefined,
): string | null | undefined {
  if (typeof ord !== 'number' || units === undefined) return undefined;
  const unit = units.find((u) => u.ord === ord);
  return unit === undefined ? undefined : (unit.assigned_cli ?? null);
}

/**
 * Whether a failure escalation may offer the seat-based remedy (F-E2E-014, #274). A seatless /
 * tool-only escalation (`failedCli === null` — PROVEN by the unit) never benefits from it —
 * `ReassignControl` must not render for it. An UNKNOWN seat (`undefined`, see {@link failedSeatOf})
 * is not seatless: the lever stays, as it did before the fix.
 */
export function isSeatFailure(escalation: boolean, failedCli: string | null | undefined): boolean {
  return escalation && failedCli !== null;
}

/** One seat the operator may move a failed unit to, with the roster's word on it (F-7R2-007). */
export interface ReassignCandidate {
  cli: string;
  /** The roster's display name, or the seat key when the roster is cold. */
  label: string;
  /** `ready` (signed in, or no sign-in needed; not inactive) · `unknown` (no roster word) ·
   *  `signed-out` (no sign-in observed — may fail or be benched) · `inactive` · `ineligible` (the
   *  daemon SAYS a council would not seat it — api-types 0.35.0 `council_eligible: false`). */
  state: 'ready' | 'unknown' | 'signed-out' | 'inactive' | 'ineligible' | 'refused';
  /** The suffix the picker shows after the name — empty when nothing follows from the roster. */
  note: string;
  /** (PRODUCT-WORKS J4) When a benched seat's bench lifts (ISO-8601): the roster's `recent_bench.lifts_at`
   *  (`benchedUntil`), or this run's own bench `benched_until`. Absent when nothing says it lifts. */
  until?: string;
}

/** (PRODUCT-WORKS J4) One seat this run benched (`AgentSession.benched_seats`, read defensively):
 *  `benched_until` is unix millis (wicked-core#1118), absent for a bench that never lifts by itself. */
export interface RunBench {
  cli: string;
  reason: string;
  benched_until?: number;
  /** (crew#1974) What benched it: `judge` when the seat failed as the run's judge. Absent when the engine did not say. */
  source?: string;
}

/** The run's own benches off its session bag, tolerant of a malformed entry. */
export function runBenchesOf(session: unknown): RunBench[] {
  const v = (session as { benched_seats?: unknown } | null | undefined)?.benched_seats;
  if (!Array.isArray(v)) return [];
  const out: RunBench[] = [];
  for (const b of v) {
    if (b === null || typeof b !== 'object') continue;
    const o = b as Record<string, unknown>;
    if (typeof o['cli'] !== 'string') continue;
    const until = o['benched_until'];
    out.push({
      cli: o['cli'],
      reason: typeof o['reason'] === 'string' ? o['reason'] : '',
      ...(typeof until === 'number' && Number.isFinite(until) ? { benched_until: until } : {}),
      ...(typeof o['source'] === 'string' && o['source'] !== '' ? { source: o['source'] } : {}),
    });
  }
  return out;
}

/** A time of day ("09:19") for a bench's lift, or null when the time does not parse. */
export function liftClock(iso: string): string | null {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
}

/** A bench's cause in plain words: the engine's token (`quota_exhausted`, `not_logged_in`, …) or its sentence. */
export function benchWords(kind: string): string {
  if (/quota|usage_limit|rate.?limit|429/i.test(kind)) return 'out of quota';
  if (/not_logged_in|not logged in|signed.?out|unauthori[sz]ed|401/i.test(kind)) return 'signed out';
  if (/not_installed|not installed/i.test(kind)) return 'not installed';
  return kind.trim() === '' ? 'benched' : `benched: ${kind.trim()}`;
}

/** The roster's ACTIVE bench of the seat (crew#1138: `recent_bench` / flat `benchedUntil` + `benchReason`):
 *  its words and lift time, or null when none is active at `now`. */
function activeRosterBench(seat: RosterSeat, now: number): { words: string; until: string } | null {
  const bag = seat as Record<string, unknown>;
  const rb = bag['recent_bench'];
  const rbo = rb !== null && typeof rb === 'object' ? rb as Record<string, unknown> : null;
  const until = typeof bag['benchedUntil'] === 'string' ? bag['benchedUntil'] as string
    : typeof rbo?.['lifts_at'] === 'string' ? rbo['lifts_at'] as string : null;
  if (until === null) return null;
  const t = Date.parse(until);
  if (!Number.isFinite(t) || t <= now) return null;
  const kind = typeof rbo?.['kind'] === 'string' ? rbo['kind'] as string
    : typeof bag['benchReason'] === 'string' ? bag['benchReason'] as string : '';
  return { words: benchWords(kind), until };
}

const CANDIDATE_RANK: Record<ReassignCandidate['state'], number> = { ready: 0, unknown: 1, 'signed-out': 2, inactive: 3, ineligible: 4, refused: 5 };

/** studio#813: why a seat the engine refuses is not offered, in plain words. */
export const REFUSED_SEAT_NOTE = 'it made the work this step checks, and this run needs a different helper to check it';

/**
 * studio#813: the seats a reassign of the unit at `ord` is REFUSED for — crew's
 * `WorkUnit.reassign_refused` (wicked-crew#1058, api-types 0.124.0): the authors of the work a
 * review checks, on a run that requires a distinct evaluator. Read defensively (the pinned
 * api-types predate the field); an older crew sends none, and every seat is offered as before.
 */
export function reassignRefusedOf(units: readonly WorkUnit[], ord: number | null | undefined): string[] {
  if (typeof ord !== 'number') return [];
  const unit = units.find((u) => u.ord === ord) as (WorkUnit & { reassign_refused?: unknown }) | undefined;
  const refused = unit?.reassign_refused;
  return Array.isArray(refused) ? refused.filter((s): s is string => typeof s === 'string') : [];
}

/**
 * The seat's standing as far as the wire SAYS it (never inferred): today's roster carries
 * `signed_in` (a file/env heuristic) and `health`; crew#533 (api-types 0.35.0) adds `auth`
 * (`signed_in | signed_out | not_required | unknown`), `free_tier`, `council_eligible` and
 * `council_ineligible_reason` — read off the seat bag when present, so a daemon that states what a
 * council would do is believed and one that does not gets the hedged words. The wire pinned by the
 * phase2-r2 rig is the reason for the hedge: opencode read `signed_in:false` and still answered a
 * chat on its provider free tier — "councils bench this seat" is not a fact today's roster carries.
 */
export function seatStanding(seat: RosterSeat | undefined, now: number = Date.now()): { state: ReassignCandidate['state']; note: string; until?: string } {
  if (seat === undefined) return { state: 'unknown', note: '' };
  if (seat.health?.status === 'inactive') {
    return { state: 'inactive', note: `inactive${seat.health.message ? `: ${seat.health.message}` : ''}` };
  }
  // (PRODUCT-WORKS J4) An active engine bench keeps the seat out of work until it lifts: on the rig the
  // dead-seat card offered only quota-benched Copilot, which refused at once. Its words and lift time.
  const bench = activeRosterBench(seat, now);
  if (bench !== null) {
    const at = liftClock(bench.until);
    return { state: 'inactive', note: at !== null ? `${bench.words} — back by ${at}` : bench.words, until: bench.until };
  }
  const bag = seat as Record<string, unknown>;
  // (crew api-types 0.129.0) The daemon's own word on WORK: a seat it would give no work.
  if (bag['work_eligible'] === false) {
    const why = bag['work_ineligible_reason'];
    return { state: 'ineligible', note: typeof why === 'string' && why !== '' ? why : 'this computer would give it no work' };
  }
  const eligible = bag['council_eligible'];
  const auth = bag['auth'];
  const reason = bag['council_ineligible_reason'];
  // studio#856: `council_eligible` is the BALLOT only. A daemon that says `work_eligible: true` seats it for work (a
  // work-only seat); only a daemon before api-types 0.129.0, which sends no `work_eligible`, has council stand for both.
  if (eligible === false && bag['work_eligible'] !== true) {
    return { state: 'ineligible', note: typeof reason === 'string' && reason !== '' ? reason : 'a council would not seat it' };
  }
  if (auth === 'not_required') {
    const tier = bag['free_tier'];
    return { state: 'ready', note: `no sign-in needed${typeof tier === 'string' && tier !== '' ? ` (${tier})` : ''}` };
  }
  if (auth === 'signed_in' || seat.signed_in === true) return { state: 'ready', note: '' };
  if (auth === 'signed_out' || seat.signed_in === false) {
    return { state: 'signed-out', note: eligible === true ? 'no sign-in observed — still council-eligible' : 'no sign-in observed — may fail or be benched' };
  }
  return { state: 'unknown', note: '' };
}

/**
 * A seat's two roles, read apart (studio#856, crew#916, api-types 0.129.0): `council` may cast a council ballot
 * (`council_eligible`), `work` may be seated for work (`work_eligible`). A work-only seat reads council off and work
 * on; a reviewer-only seat the reverse; the daemon benches a seat only when both are off. `reported` is false on a
 * daemon before 0.129.0 (no `work_eligible`): there `council_eligible` stands for both, as it always did.
 * Each `why` is the daemon's own reason when the role is off.
 */
export interface SeatRoles { council: boolean; councilWhy: string | null; work: boolean; workWhy: string | null; reported: boolean }

export function seatRoles(seat: RosterSeat): SeatRoles {
  const bag = seat as Record<string, unknown>;
  const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const council = bag['council_eligible'] !== false;
  const reported = typeof bag['work_eligible'] === 'boolean';
  const work = reported ? bag['work_eligible'] === true : council;
  return {
    council, councilWhy: council ? null : text(bag['council_ineligible_reason']),
    work, workWhy: work ? null : text(reported ? bag['work_ineligible_reason'] : bag['council_ineligible_reason']),
    reported,
  };
}

/**
 * Whether a seat JOINS a job's helpers by default (New job's and the composer's helper rows, PRODUCT-WORKS J4):
 * {@link seatStanding}, except that a reviewer-only seat (`work_eligible: false`, `council_eligible: true`) joins — it
 * votes, and takes no unit (studio#856; the agent judge is a work role). It is still never a lead or a reassign target ({@link seatCanCarry}).
 */
export function seatJoinStanding(seat: RosterSeat | undefined, now: number = Date.now()): ReturnType<typeof seatStanding> {
  const st = seatStanding(seat, now);
  // Only the work refusal is lifted: a signed-out reading still reads signed out (codex r1 on #1302). The daemon's `auth`
  // decides when it says one; the `signed_in` heuristic only when it does not (codex r2, as `seatStanding` reads them).
  if (st.state === 'ineligible' && reviewsOnly(seat) && !seatSignedOut(seat)) {
    return { state: 'ready', note: 'reviews only' };
  }
  return st;
}

/** Whether a seat is signed out, read on its own (a signed-out seat is also not work-eligible, which `seatStanding` says
 *  first): the daemon's `auth` decides when it says one; the `signed_in` heuristic only when it does not. */
export function seatSignedOut(seat: RosterSeat | undefined): boolean {
  const bag = (seat ?? {}) as Record<string, unknown>;
  const auth = bag['auth'];
  return auth === 'signed_out' || (auth !== 'signed_in' && auth !== 'not_required' && bag['signed_in'] === false);
}

/** A reviewer-only seat as the daemon says it (`work_eligible: false`, `council_eligible: true`): it votes, takes no step. */
export function reviewsOnly(seat: RosterSeat | undefined): boolean {
  const bag = (seat ?? {}) as Record<string, unknown>;
  return seat !== undefined && bag['work_eligible'] === false && bag['council_eligible'] === true;
}

/**
 * A work-only seat as the daemon says it (studio#1311): out of the council pool (`enabled_for_council: false`) yet
 * seated for work (`work_eligible: true`). New job and the composer list it OFF by default: crew warns that custom
 * council-off seats became work-eligible on upgrade without anyone choosing it (crew `core/seat-work-default.ts`).
 * An older daemon that reports no `work_eligible` has none.
 */
export function worksOnly(seat: RosterSeat | undefined): boolean {
  const bag = (seat ?? {}) as Record<string, unknown>;
  return seat !== undefined && bag['enabled_for_council'] === false && bag['work_eligible'] === true;
}

/** The words a reviewer-only helper's chip carries in New job and the composer (studio#1311), visible on a phone. */
export const REVIEWS_ONLY_WORDS = 'reviews only';
/** The words a work-only helper's chip carries (studio#1311). Only the council ballot is off: the agent judge and review
 *  steps are work roles, so it may still check work (crew `api/seat-standing.ts` roles; codex r1 on #1349). */
export const WORKS_ONLY_WORDS = 'no council vote';
/** The note beside the work-only helpers New job and the composer list off (studio#1311). */
export const WORKS_ONLY_NOTE = 'takes work, casts no council vote; off unless you turn it on';

/** A job whose helpers all only review has no one to do its steps (codex r1 on #1302): said before it is sent. */
export const NO_WORKER_PICKED = 'Every helper turned on for this job only reviews — turn on one that takes work.';

/** Whether a job's chosen seats are all reviewer-only (none can take a step); `false` for none chosen (its own refusal). */
export function onlyReviewersChosen(seats: readonly (RosterSeat | undefined)[]): boolean {
  return seats.length > 0 && seats.every(reviewsOnly);
}

/**
 * Whether a reassign may OFFER this seat (studio#315): a seat the roster reads as ready (signed in,
 * or no sign-in needed), or cannot vouch for either way, is offered; a seat that is benched
 * (`inactive`), that the daemon says a council would not seat, or that has no sign-in observed is
 * not — run `db708484` took a signed-out seat off this list and lost the run.
 */
export function isOfferable(c: ReassignCandidate): boolean {
  return c.state === 'ready' || c.state === 'unknown';
}

/**
 * Whether the wire says this seat can take work at all (studio#315, the composer and Retry-failed
 * half): `false` only when the roster SAYS so — benched (`health.status: inactive`) or not
 * council-eligible. A signed-out reading stays a warning here: an older daemon's `signed_in` is a
 * file/env heuristic, and a launch still has the seats' fallbacks. An unknown seat is no refusal.
 */
export function seatCanCarry(seat: RosterSeat | undefined): boolean {
  const { state } = seatStanding(seat);
  return state !== 'inactive' && state !== 'ineligible';
}

/**
 * Why none of `keys` can take the work, in the roster's words — or `null` when at least one can,
 * or when the roster cannot tell (cold, or none of the keys on it): the refusal is the wire's,
 * never a guess. "claude: benched — quota · pi: not council-eligible — 401".
 */
export function noCarryingSeatReason(keys: Iterable<string>, roster: readonly RosterSeat[] | null): string | null {
  if (roster === null || roster.length === 0) return null;
  const reasons: string[] = [];
  for (const key of new Set(keys)) {
    const seat = roster.find((s) => s.key === key);
    if (seat === undefined || seatCanCarry(seat)) return null;
    const { state, note } = seatStanding(seat);
    // studio#856: a seat refused WORK says so; the council words are for a daemon's council reading.
    const workRefused = (seat as Record<string, unknown>)['work_eligible'] === false;
    reasons.push(`${key}: ${state === 'inactive' ? `benched — ${note.replace(/^inactive:?\s*/, '') || 'inactive'}` : workRefused ? `not given work — ${note}` : `not council-eligible — ${note}`}`);
  }
  return reasons.length === 0 ? null : reasons.join(' · ');
}

/**
 * The run's OTHER seats, ordered by what the roster says: signed-in seats first, then seats the
 * roster cannot vouch for, then seats with no sign-in observed (hedged — see `seatStanding`), then
 * inactive, then seats the daemon says a council would not seat. The failed seat is excluded:
 * re-dispatching to it is what plain Approve does. The picker offers only {@link isOfferable}
 * ones and names the rest with their reason.
 */
export function reassignCandidates(
  pool: readonly string[],
  failedCli: string | null,
  roster: readonly RosterSeat[] | null,
  /** studio#813: seats the engine refuses for this unit ({@link reassignRefusedOf}) — never offered. */
  refused: readonly string[] = [],
  /** (PRODUCT-WORKS J4) The seats THIS run benched ({@link runBenchesOf}) — never offered while benched. */
  runBenched: readonly RunBench[] = [],
  now: number = Date.now(),
): ReassignCandidate[] {
  const seen = new Set<string>();
  const out: ReassignCandidate[] = [];
  for (const cli of pool) {
    if (cli === failedCli || seen.has(cli)) continue;
    seen.add(cli);
    const seat = roster?.find((s) => s.key === cli);
    const label = standInBase(cli) !== null ? cliLabel(cli) : seat?.display_name ?? cli;
    if (refused.includes(cli)) {
      out.push({ cli, label, state: 'refused', note: REFUSED_SEAT_NOTE });
      continue;
    }
    const standing = seatStanding(seat, now);
    // The run's own bench: one that never lifts by itself, or whose lift time is still ahead. A lift
    // time already past is the engine's re-probe to make (wicked-core#1118), so the roster decides.
    const own = runBenched.find((b) => b.cli === cli && (b.benched_until === undefined || b.benched_until > now));
    if (own !== undefined && standing.state !== 'inactive') {
      const until = own.benched_until !== undefined ? new Date(own.benched_until).toISOString() : undefined;
      const at = until !== undefined ? liftClock(until) : null;
      const words = `${benchWords(own.reason)} in this job`;
      out.push({ cli, label, state: 'inactive', note: at !== null ? `${words} — back by ${at}` : words, ...(until !== undefined ? { until } : {}) });
      continue;
    }
    out.push({ cli, label, state: standing.state, note: standing.note, ...(standing.until !== undefined ? { until: standing.until } : {}) });
  }
  return out.sort((a, b) => CANDIDATE_RANK[a.state] - CANDIDATE_RANK[b.state] || pool.indexOf(a.cli) - pool.indexOf(b.cli));
}

/**
 * Phase name for an ord: the unit-key suffix for workflow units (`run:fix` → `fix`), the stage
 * for free-text ones, `unit N` when the snapshot has no such unit. Shared with `VerdictDetail`.
 */
export function phaseLabel(runId: string, units: readonly WorkUnit[], ord: number | null): string {
  if (ord === null) return 'unknown phase';
  const unit = units.find((u) => u.ord === ord);
  if (unit === undefined) return `unit ${ord}`;
  const key = unit.id.startsWith(`${runId}:`) ? unit.id.slice(runId.length + 1) : `u${unit.ord}`;
  return /^u\d+$/.test(key) ? unit.stage : key;
}

/**
 * A person's name for the layer that denied (wicked-core `UnitDenial.source`). Unknown tokens —
 * a newer engine's — are shown as they arrive rather than guessed at.
 */
export function denialSourceLabel(source: string | null): string {
  switch (source) {
    case 'worktree_guard': return 'worktree guard (evaluator ≠ creator)';
    case 'repo_checks': return 'repository checks';
    case 'pinned_validator': return 'pinned validator';
    case 'agent_validator': return 'agent judge';
    case 'evaluator': return 'evaluator second pass';
    case 'governance': return 'governance gate';
    case 'input_governance': return 'input governance';
    case 'worker_failure': return 'worker failure';
    case 'repo_checks_timeout': return 'repository checks (timed out)';
    case 'dead_seat': return 'seat unusable';
    case 'evaluator_verdict': return 'evaluator verdict line';
    case 'substance': return 'no reviewable substance';
    case 'deliverables': return 'declared deliverables missing';
    case 'elicitation': return 'elicitation ended';
    // core#1850 (core#1674): the step's own seat refused writes inside the project (studio#1384).
    case 'seat_refused': return 'the agent’s own sandbox';
    case null: return 'the gate';
    default: return source;
  }
}

/** How one repository check ended, in a word or two. */
export function checkOutcome(c: GateFloorCheck): { word: string; ok: boolean } {
  if (c.spawnError !== null) return { word: `could not start: ${c.spawnError}`, ok: false };
  if (c.timedOut) return { word: 'timed out', ok: false };
  // wicked-core#469 classification (D3): the engine compared head against base — say which side.
  if (c.classification === 'regression') {
    const n = c.regressions.length;
    return { word: n > 0 ? `regression — ${n} new failure${n === 1 ? '' : 's'}` : 'regression — fails on head, not on base', ok: false };
  }
  if (c.classification === 'pre_existing_in_sandbox' || c.classification === 'floor_env_mismatch') {
    return { word: 'failed on head AND base — pre-existing, not this change', ok: true };
  }
  if (c.exitCode === null) return { word: 'no exit code', ok: false };
  return { word: c.exitCode === 0 ? 'exit 0' : `exit ${c.exitCode}`, ok: c.exitCode === 0 };
}

/**
 * The recorded stream tails of a check that did NOT pass, stderr first — what a collapsed `<details>`
 * per stream renders on the gate card's floor and on the deliver lift (F-255-03). Empty for a passing
 * check (its output is not evidence of anything the card claims) and for a check whose streams the
 * engine recorded as empty.
 */
export function checkTails(c: GateFloorCheck): Array<{ stream: 'stderr' | 'stdout'; text: string }> {
  if (checkOutcome(c).ok) return [];
  const out: Array<{ stream: 'stderr' | 'stdout'; text: string }> = [];
  if (c.stderrTail !== null) out.push({ stream: 'stderr', text: c.stderrTail });
  if (c.stdoutTail !== null) out.push({ stream: 'stdout', text: c.stdoutTail });
  return out;
}

/**
 * Whether Approve on the gate for `gateOrd` means "retry against the restored tree" (wicked-core#431 /
 * F-3R2-010): the deciding evaluation is THIS unit's, it failed, the WORKTREE GUARD is the layer that
 * denied it, and the engine reports the creator's tree restored. That is the engine's own condition
 * for sending the restored-tree prompt (`actor.rs`: `denial.source == "worktree_guard" &&
 * mutation.restored`) — in a dual-deny another layer wins, the engine keeps the legacy prompt and this
 * keeps "Approve" (F-255-05). ONE predicate for every gate card — the retired gate card and the
 * landing inbox's card (F-255-01) — so an open gate never reads "Retry" on one surface and "Approve"
 * on the other. Keyed on the evidence frames, never on the prompt text; a prose-only denial from an
 * older engine (`source: null`) cannot be shown to be the guard's and stays "Approve".
 */
export function isRestoredRetry(view: GateVerdictView | null, gateOrd: number | null | undefined): boolean {
  return (
    view !== null &&
    typeof gateOrd === 'number' &&
    view.ord === gateOrd &&
    view.outcome === 'fail' &&
    view.denial?.source === 'worktree_guard' &&
    view.mutation?.restored === true
  );
}

/**
 * `6893` → `6.9s`, `79191` → `1m 19s`, `420` → `420ms`. Rounds to the UNIT it is about to print
 * BEFORE choosing the format, so a boundary value never shows sixty of a smaller unit: 59,999 ms is
 * `1m` (not `60.0s`), 119,500 ms is `2m` (not `1m 60s`), 999.6 ms is `1.0s` (Copilot on #252).
 */
export function formatDuration(ms: number): string {
  const wholeMs = Math.max(0, Math.round(ms));
  if (wholeMs < 1000) return `${wholeMs}ms`;
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)}s`;
  const totalSecs = Math.round(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

/**
 * Split prose on backticked spans so a quoted command (`git read-tree --reset -u …`) can render
 * as code the operator can copy. Odd indices are the code spans.
 */
export function splitBackticks(text: string): string[] {
  return text.split('`');
}

/** A git object id cut for display: the first `n` hex chars (trees 10, as the card already prints
 *  them; commits 7, git's own default). Anything shorter than `n` is shown whole. */
export function shortId(id: string, n = 10): string {
  return id.length > n ? id.slice(0, n) : id;
}

/**
 * Who rendered the judge verdict. A stand-in that answered the judge role (wicked-core#1930: the receipt's canonical
 * `roles[]`) wins over the legacy `judgeCli`/`judgeDistinct`, which name the base seat and "not distinct" for it
 * (studio#1437: run b0ade71f read "judge: claude", a fallback to the single default runner).
 */
function judgeSeatOf(ev: Record<string, unknown>): { judgeCli: string | null; judgeDistinct: boolean | null; judgeStandIn?: string } {
  const a = ev['assurance'];
  const roles = typeof a === 'object' && a !== null ? (a as { roles?: unknown }).roles : undefined;
  const stood = Array.isArray(roles)
    ? roles.find((r): r is Record<string, unknown> => typeof r === 'object' && r !== null && (r as Record<string, unknown>)['role'] === 'judge' && (r as Record<string, unknown>)['filled'] === 'stand_in' && (r as Record<string, unknown>)['state'] === 'answered')
    : undefined;
  if (stood !== undefined) {
    const si = typeof stood['standIn'] === 'object' && stood['standIn'] !== null ? (stood['standIn'] as Record<string, unknown>) : {};
    const seat = str(si['cli']) ?? str(stood['seat']);
    if (seat !== null) {
      const label = str(si['label']);
      return { judgeCli: seat, judgeDistinct: null, judgeStandIn: label ?? `${cliLabel(seat)} stood in for the judge` };
    }
  }
  return { judgeCli: str(ev['judgeCli']), judgeDistinct: typeof ev['judgeDistinct'] === 'boolean' ? ev['judgeDistinct'] : null };
}

/** The first fallback-judge disclosure a receipt carries (`judgeFallbacks[].label`), or `null`. */
export function fallbackLabelOf(assurance: unknown): string | null {
  if (typeof assurance !== 'object' || assurance === null) return null;
  const list = (assurance as { judgeFallbacks?: unknown }).judgeFallbacks;
  if (!Array.isArray(list)) return null;
  for (const f of list) {
    const label = typeof f === 'object' && f !== null ? (f as { label?: unknown }).label : null;
    if (typeof label === 'string' && label.trim() !== '') return label.trim();
  }
  return null;
}

/**
 * studio#430: which layer denied, when the card's lines would otherwise read as a contradiction — a
 * DENIED head over "judge: pass" and an evaluator-policy layer that passed, because the evaluator
 * UNIT's own `VERDICT:` was not PASS (`denial.source: evaluator_verdict`). `null` when nothing
 * disagrees.
 */
export function layerLine(view: GateVerdictView): string | null {
  if (view.outcome !== 'fail' || view.denial?.source !== 'evaluator_verdict') return null;
  // A judge that did not run passed nothing (codex on #430).
  if (view.judgeSkipped !== null && view.judgeSkipped !== undefined) return null;
  const judge = (view.agentVerdict ?? '').trim().toLowerCase();
  if (judge !== 'pass') return null;
  const who = view.judgeCli !== null ? ` (${standInBase(view.judgeCli) !== null ? cliLabel(view.judgeCli) : view.judgeCli}${view.judgeFallback ? ', fallback' : ''})` : '';
  return `judge${who}: pass · evaluator’s own verdict: FAIL — the evaluator is what denied it`;
}
