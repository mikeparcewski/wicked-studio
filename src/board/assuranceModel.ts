import { actorWords } from './actorWords.js';
import type { Review } from './reviewResult.js';
import type { LogRead } from '../hooks/useRunEvents.js';
import type { CoreEvent, RuleCouncilRecord, RuleCouncilVote, RulePosition, RuleVerdictOrigin, RuleVerdictStatus, SessionView, WorkUnit } from '../api/types.js';
import { floorOverrideOf, isToolCheckOverride, type FloorOverrideView } from './floorOverride.js';
import { isCommandPath } from './responder.js';
import { cliLabel, standInBase } from './seatNames.js';

/**
 * The assurance receipt (wicked-core#850 / #852, core-ts 0.7.46): what a run REQUIRES, and for each
 * gate and the delivery what RAN, who made and judged the work, what was SKIPPED and why, on which
 * tree and attempt. Pure — the gate row, the deliver card, the delivery panel and the session header
 * all read these, so none of them can disagree.
 *
 * The wire (camelCase, `null` = the engine's `None`):
 *  - `sessionStarted.assurance` / the session's `assurance` = `{mode, required}`;
 *  - `gateEvaluated.assurance` (also persisted on `WorkUnit.assurance`) and
 *    `deliverLiftEvaluated.assurance` = `{mode, required, ran, skipped[{instrument, reason, detail}],
 *    creator, evaluator, judge, tree, attempt}`.
 * Absent on an older engine: every reader then returns `null` and nothing is drawn.
 */

export type AssuranceMode = 'full' | 'reduced' | (string & {});

export interface RunAssurance {
  mode: AssuranceMode;
  /** `distinct_evaluator` | `judge` | `qe_acceptance` (the contract, before any waiver). */
  required: string[];
  /** (QE-IN-APP-WORKFLOWS, core-ts 0.7.48) The run's QE acceptance decision, when the contract
   *  requires `qe_acceptance`; absent on an older engine. */
  qe?: QeDecision;
}

/**
 * A run's QE acceptance decision (`assurance.qe`, every receipt's `qe`, `qeAcceptanceDecided.qe`):
 * `required` (provisional at launch — `basis: 'plan'` — or from the run's diff), `waived` (the
 * diff scored in the lowest band on every dimension) or `skipped` (the operator, with a reason).
 */
export interface QeDecision {
  status: 'required' | 'waived' | 'skipped' | (string & {});
  basis: 'plan' | 'operator' | 'diff' | (string & {});
  score: number | null;
  threshold: number | null;
  reason: string;
  reasons: string[];
}

/** The decision off the wire, null-safe. */
export function qeDecisionOf(raw: unknown): QeDecision | null {
  if (!isRecord(raw) || typeof raw['status'] !== 'string' || raw['status'] === '') return null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    status: raw['status'],
    basis: typeof raw['basis'] === 'string' ? raw['basis'] : '',
    score: num(raw['score']),
    threshold: num(raw['threshold']),
    reason: typeof raw['reason'] === 'string' ? raw['reason'] : '',
    reasons: strings(raw['reasons']),
  };
}

/** crew's reason when Settings turned QE acceptance off (`QE_OFF_REASON`, packages/crew/src/core/qe-acceptance-setting.ts). */
export const QE_OFF_SETTINGS_REASON = "QE acceptance is off on this daemon (Settings: QE acceptance off, qeAcceptance: 'off')";

/**
 * The ONE spelling for a skipped QE acceptance decision: when the engine reason is the daemon's
 * Settings switch ("QE acceptance is off on this daemon …"), say "QE acceptance: off on this
 * computer (Settings)"; when the operator skipped it at launch with a reason, keep
 * "QE acceptance: skipped by operator (<reason>)".
 */
export function qeSkippedText(reason: string): string {
  const why = reason.replace(/^QE acceptance skipped by operator:\s*/, '');
  // The WHOLE reason must be crew's Settings wording: an operator's own skip reason that merely starts the
  // same way is still theirs (codex on #796).
  if (why.trim() === QE_OFF_SETTINGS_REASON) {
    return 'QE acceptance: off on this computer (Settings)';
  }
  return `QE acceptance: skipped by operator (${why})`;
}

/**
 * The ONE spelling of the decision — the plan, the gate and the delivery all show it:
 * "QE acceptance: required" (", provisional" until the run's QE step scores the diff; ", forced by
 * operator" when forced), "QE acceptance: waived (score N)", "QE acceptance: off on this computer
 * (Settings)", "QE acceptance: skipped by operator (<reason>)". `detail` is the engine's full words
 * (the hover).
 */
export function qeWords(qe: QeDecision): { status: string; text: string; detail: string } {
  if (qe.status === 'waived') {
    return { status: 'waived', text: `QE acceptance: waived (score ${qe.score ?? '?'})`, detail: qe.reason };
  }
  if (qe.status === 'skipped') {
    return { status: 'skipped', text: qeSkippedText(qe.reason), detail: qe.reason };
  }
  const how = qe.basis === 'operator'
    ? ', forced by operator'
    : qe.basis === 'plan'
      ? ', provisional'
      : qe.score !== null ? ` (score ${qe.score})` : '';
  return { status: 'required', text: `QE acceptance: required${how}`, detail: qe.reason };
}

/** The run's CURRENT decision: the newest `qeAcceptanceDecided` in the log, else the contract's. */
export function sessionQe(view: SessionView | null | undefined, events: readonly CoreEvent[] | null): QeDecision | null {
  const log = events ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]! as Record<string, unknown>;
    if (e['type'] !== 'qeAcceptanceDecided') continue;
    const q = qeDecisionOf(e['qe']);
    if (q !== null) return q;
  }
  return sessionAssurance(view, events)?.qe ?? null;
}

/** Whether a workflow def requires QE acceptance (`required_instruments` holds `qe_acceptance`). */
export function workflowRequiresQe(def: { required_instruments?: string[] | null } | null | undefined): boolean {
  return (def?.required_instruments ?? []).includes('qe_acceptance');
}

export const QE_SKIP_LABEL = 'Skip QE acceptance';
export const QE_SKIP_DISCLOSURE =
  'This workflow changes the application, so delivery waits for a QE acceptance PASS. Skipping needs '
  + 'a reason, and the run, every gate and the delivery say "QE acceptance: skipped by operator".';
/**
 * QE acceptance as this computer's service is set (`GET /health.capabilities.qeAcceptance`, api-types
 * 0.120.0): `'off'` — every job that would wait for it skips it, labelled; `'required'` — the default;
 * `null` — a service that does not say (read it as required).
 */
export function qeAcceptanceSetting(caps: Record<string, unknown> | null | undefined): 'required' | 'off' | null {
  const v = caps?.['qeAcceptance'];
  return v === 'off' || v === 'required' ? v : null;
}
export const QE_OFF_NOTE =
  `QE acceptance is off on this computer (Settings › General), so this job doesn’t wait for it. `
  + 'The job, its gates and its delivery say it was skipped.';
/** The same note once the operator forces QE acceptance for this one job. */
export const QE_OFF_FORCED_NOTE =
  `QE acceptance is off on this computer (Settings › General), but this job requires it: `
  + 'it waits for a QE acceptance pass before it delivers.';
export const QE_FORCE_LABEL = 'Force QE acceptance';
export const QE_FORCE_DISCLOSURE =
  'Require QE acceptance even if the run\'s change scores low enough to waive it.';

export interface SkippedInstrument {
  instrument: string;
  /** `reduced_assurance` | `no_distinct_seat` | `no_boundary` | `error` | `not_applicable`. */
  reason: string;
  detail: string | null;
}

export interface AssuranceReceipt extends RunAssurance {
  /** `pinned_validator` | `repo_checks` | `judge` | `evaluator_pass` | `distinct_evaluator`. */
  ran: string[];
  skipped: SkippedInstrument[];
  creator: string | null;
  evaluator: string | null;
  judge: string | null;
  tree: string | null;
  attempt: number;
  /** (crew api-types 0.121.0, operator ruling 2026-10-14) The engine's disclosure line for each judge seated as a
   *  FALLBACK for a benched or unavailable preferred judge (`judgeFallbacks[].label`, shown as-is:
   *  `judge: agy (fallback; codex benched: …)`); absent when every judge was the run's own. */
  judgeFallbacks?: string[];
  /** (crew api-types 0.110.0, operator ruling 2026-10-11) Every gate the OPERATOR judged at a gate no judge
   *  could rule on ("judged by operator": who, when, their note); absent when none. A delivery lists the run's. */
  operatorJudges?: OperatorJudgmentView[];
  /** On a DELIVERY receipt whose checks did not all see `tree`: per instrument, every tree it was recorded on (`null` = a
   *  check with no tree on record). Absent when each one saw `tree`: the receipt then reads as one line. */
  checkTrees?: Record<string, Array<string | null>>;
  /** What `tree` is on a delivery receipt with {@link checkTrees}. */
  treeIs?: 'last verified' | 'delivered';
  /** Studio's mark on a DELIVERY receipt (every gate's instruments, unioned): its kind, decided per
   *  gate before the union. Its seat names are the gates' names joined for display only. */
  aggregateKind?: AssuranceKind;
  /** (crew api-types 0.190.0, DES-RULE-CHECK-001) Every steering rule in force and its verdict at this
   *  gate (a delivery: the worst row per rule across the run's gates); absent when no rule check ran. */
  rules?: RuleRow[];
  /** (wicked-core#1930, studio#1437) The roles a stand-in answered at this gate (`roles[]` with `filled: 'stand_in'`):
   *  the engine leaves `evaluator`/`judge` null and skips the instrument with reason `stand_in`, so these say who
   *  checked instead. Absent when none. A delivery lists the run's. */
  standIns?: ReceiptStandIn[];
}

/** One role a stand-in answered: `evaluator` or `judge` (the role's own word), its seat key and the engine's sentence. */
export interface ReceiptStandIn { role: string; seat: string; label: string | null }

function standInsOfRoles(v: unknown): ReceiptStandIn[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r) => {
    if (!isRecord(r) || r['filled'] !== 'stand_in' || r['state'] !== 'answered' || typeof r['role'] !== 'string') return [];
    const si = isRecord(r['standIn']) ? r['standIn'] : null;
    const seat = str(si?.['cli']) ?? str(r['seat']);
    if (seat === null) return [];
    const label = typeof si?.['label'] === 'string' && si['label'].trim() !== '' ? si['label'].trim() : null;
    return [{ role: r['role'], seat, label }];
  });
}

/** Every stand-in role the receipts carry, once each (role and seat), in first-seen order. */
function standInsOf(receipts: readonly AssuranceReceipt[]): ReceiptStandIn[] {
  const out: ReceiptStandIn[] = [];
  for (const r of receipts) for (const s of r.standIns ?? []) if (!out.some((o) => o.role === s.role && o.seat === s.seat)) out.push(s);
  return out;
}

/** One steering rule's verdict (`AssuranceReceipt.rules[]`). */
export interface RuleRow {
  ruleId: string;
  /** `kept` | `broken` | `n_a` | `unchecked` | `skipped` | `waived` (the person's instruction conflicts; to confirm)
   *  | `deferred` (api-types 0.191.0: its subject is the delivery, checked at the deliver step) | `disputed`
   *  (api-types 0.193.0: the rule judge and the reviewer disagreed and no council ruled; it holds, you decide). */
  status: string;
  /** `fact` | `judge` | `machine` | `cache` | `operator` | `council` | `none`. */
  how: string;
  reason: string;
  cite: string | null;
  /** The seat that ruled. On a council row the engine keeps the RULE JUDGE's seat here, never the council's: the
   *  council's seats are its votes'. */
  judge: string | null;
  /** (api-types 0.193.0) Who reached the verdict, through the cache; `null` from an older engine. */
  origin: RuleVerdictOrigin | null;
  /** (api-types 0.193.0) A process rule's party (`reviewer`, `engine`, `person`); `null` on a rule about the work. */
  party: string | null;
  /** (api-types 0.193.0) `false` on a process rule: reported, never a deny or a hold, and out of the gate's counts. */
  blocking: boolean;
  /** (api-types 0.193.0) The reviewer's own reading of the rule, when it wrote one. */
  reviewer: RulePosition | null;
  /** (api-types 0.193.0) The council a dispute on this rule went to: its ruling, or why there is none.
   *  core src/rule_check.rs `RuleCouncil.arbiter` (crew#972 / core#1526) is not yet in the pinned api-types. */
  council: (RuleCouncilRecord & { arbiter?: string }) | null;
  /** (e2e-1105 CJ9, core-ts 0.15.34) `true` on a broken row of a rule the person may waive (severity warn or info): the
   *  gate's skip takes it with a written reason. `false` from an older engine and on every other row (fail-closed). */
  waivable: boolean;
}

const RULE_STATUSES = ['kept', 'broken', 'n_a', 'unchecked', 'skipped', 'waived', 'deferred', 'disputed'] as const;
const RULE_RANK: Record<string, number> = { broken: 5, unchecked: 4, waived: 4, disputed: 4, skipped: 3, kept: 2, n_a: 1, deferred: 0 };
/** The statuses that hold a gate until the person acts (`retry_rules` / `skip_rules`), on a blocking row. */
const OPEN_RULE_STATUSES: readonly string[] = ['unchecked', 'waived', 'disputed'];
const ORIGINS: readonly string[] = ['fact', 'judge', 'machine', 'council', 'operator'];

const ruleStatusOf = (v: unknown): RuleVerdictStatus | null =>
  typeof v === 'string' && (RULE_STATUSES as readonly string[]).includes(v) ? v as RuleVerdictStatus : null;

function positionOf(v: unknown): RulePosition | null {
  if (!isRecord(v) || typeof v['seat'] !== 'string') return null;
  const status = ruleStatusOf(v['status']);
  if (status === null) return null;
  return { by: typeof v['by'] === 'string' ? v['by'] : '', seat: v['seat'], status, cite: typeof v['cite'] === 'string' ? v['cite'] : '' };
}

function councilOf(v: unknown): RuleRow['council'] {
  if (!isRecord(v)) return null;
  const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  const votes: RuleCouncilVote[] = Array.isArray(v['votes'])
    ? v['votes'].flatMap((x) => {
      if (!isRecord(x) || typeof x['seat'] !== 'string' || x['seat'] === '') return [];
      const status = ruleStatusOf(x['status']);
      const whyNot = str(x['whyNot']);
      return [{ seat: x['seat'], counted: x['counted'] === true, ...(status !== null ? { status } : {}), ...(whyNot !== null ? { whyNot } : {}) }];
    })
    : [];
  const ruling = ruleStatusOf(v['ruling']);
  const reason = str(v['reason']);
  const ballotsIn = str(v['ballotsIn']);
  const arbiter = str(v['arbiter']);
  return {
    taskId: typeof v['taskId'] === 'string' ? v['taskId'] : '',
    positions: Array.isArray(v['positions']) ? v['positions'].flatMap((p) => { const x = positionOf(p); return x === null ? [] : [x]; }) : [],
    votes,
    seated: num(v['seated']),
    returned: num(v['returned']),
    agreementPct: num(v['agreementPct']),
    consensus: v['consensus'] === true,
    seed: num(v['seed']),
    eligible: strings(v['eligible']),
    ...(ruling !== null ? { ruling } : {}),
    ...(reason !== null ? { reason } : {}),
    ...(ballotsIn !== null ? { ballotsIn } : {}),
    ...(arbiter !== null ? { arbiter } : {}),
  };
}

function rulesOf(v: unknown): RuleRow[] {
  return Array.isArray(v)
    ? v.flatMap((r) => {
      if (!isRecord(r) || typeof r['ruleId'] !== 'string' || r['ruleId'] === '') return [];
      // A status this studio does not know holds in the engine: read as unchecked (it holds here too).
      const status = ruleStatusOf(r['status']) ?? 'unchecked';
      const origin = typeof r['origin'] === 'string' && ORIGINS.includes(r['origin']) ? r['origin'] as RuleVerdictOrigin : null;
      return [{
        ruleId: r['ruleId'],
        status,
        how: typeof r['how'] === 'string' ? r['how'] : 'none',
        reason: typeof r['reason'] === 'string' ? r['reason'] : '',
        cite: str(r['cite']),
        judge: str(r['judge']),
        origin,
        party: str(r['party']),
        // Only an explicit `false` makes a process row: anything else blocks like any rule (fail-closed).
        blocking: r['blocking'] !== false,
        reviewer: positionOf(r['reviewer']),
        council: councilOf(r['council']),
        waivable: r['waivable'] === true,
      }];
    })
    : [];
}

/** Whether a row holds its gate until the person acts: a blocking `unchecked`, `waived` or `disputed` row. */
export function ruleHolds(r: RuleRow): boolean {
  return r.blocking && OPEN_RULE_STATUSES.includes(r.status);
}

/** (e2e-1105 CJ9) Whether the person may skip a row with a reason: one that holds ({@link ruleHolds}), or a broken
 *  warning the engine marked `waivable` (a broken error or critical rule is reworked). */
export function ruleSkippable(r: RuleRow): boolean {
  return ruleHolds(r) || (r.blocking && r.status === 'broken' && r.waivable);
}

/** A council's ruling on a row, with the engine's tally (`RuleCouncil::tally`: the counted votes for the ruling,
 *  a kept vote counting toward a waiver, then the rest of the counted votes), the seats whose votes counted, and
 *  the seats that sat but did not count; `null` when the row is not a council ruling (no council, no ruling, or a
 *  ruling the row does not carry). */
export function councilRulingOf(r: RuleRow): { ruling: string; tally: string; seats: string[]; uncounted: string[] } | null {
  const c = r.council;
  if (c === null || c.ruling === undefined || r.origin !== 'council' || c.ruling !== r.status) return null;
  const counted = c.votes.filter((v) => v.counted && v.status !== undefined);
  const won = counted.filter((v) => v.status === c.ruling || (c.ruling === 'waived' && v.status === 'kept')).length;
  return {
    ruling: c.ruling,
    tally: `${won}-${counted.length - won}`,
    seats: counted.map((v) => v.seat),
    uncounted: c.votes.filter((v) => !counted.includes(v)).map((v) => v.seat),
  };
}

/** One row per rule across receipts, the worst status winning (deny-dominates), in first-seen order. */
export function worstRules(lists: ReadonlyArray<readonly RuleRow[] | undefined>): RuleRow[] {
  const out: RuleRow[] = [];
  for (const rows of lists) {
    for (const r of rows ?? []) {
      const i = out.findIndex((o) => o.ruleId === r.ruleId);
      if (i < 0) out.push(r);
      else if ((RULE_RANK[r.status] ?? 0) > (RULE_RANK[out[i]!.status] ?? 0)) out[i] = r;
    }
  }
  return out;
}

/**
 * A delivery's rule rows: each gate's CURRENT rows (`gates`, by {@link gateRuleRows}: its newest evaluation, so a
 * skip after a hold, or a kept after a broken, replaces that gate's earlier row), the worst row per rule across
 * distinct gates. The engine's aggregate (`aggregate`: a lift or a recorded delivery) is cut from the gates as they
 * stood then (a retry's lift even carries the deliver unit's PREVIOUS row), so it speaks only for a rule no gate in
 * hand names.
 */
export function currentRules(aggregate: readonly RuleRow[] | undefined, gates: ReadonlyArray<readonly RuleRow[]>): RuleRow[] {
  const fromGates = worstRules(gates);
  const out = (aggregate ?? []).map((l) => fromGates.find((g) => g.ruleId === l.ruleId) ?? l);
  for (const g of fromGates) if (!out.some((o) => o.ruleId === g.ruleId)) out.push(g);
  return out;
}

/** The CURRENT deliver attempt's lift: a re-dispatch of the deliver unit after it voids it (the retry has not
 *  lifted yet). */
function currentLift(log: readonly CoreEvent[]): { ord: unknown; r: AssuranceReceipt } | null {
  let lifted: { ord: unknown; r: AssuranceReceipt } | null = null;
  for (const e of log) {
    if (e.type === 'deliverLiftEvaluated') {
      const r = receiptOf((e as Record<string, unknown>)['assurance']);
      lifted = r === null ? null : { ord: e.ord, r };
    } else if (e.type === 'unitDispatched' && lifted !== null && e.ord === lifted.ord) {
      lifted = null;
    }
  }
  return lifted;
}

/** The run's rule rows as they stand ({@link currentRules}), with or without a delivery receipt to carry them:
 *  the run page says them while the run is still going, or after it stopped short of delivery. */
export function runRuleRows(view: SessionView | null | undefined, events: readonly CoreEvent[] | null, recordedDelivery: DeliveryAssuranceView | null = deliveryAssuranceOf(view)): RuleRow[] {
  const log = events ?? [];
  const lifted = recordedDelivery?.via === 'post_hoc' ? null : currentLift(log);
  const aggregate = lifted !== null ? lifted.r.rules : recordedDelivery?.receipt?.rules;
  return currentRules(aggregate, gateRuleRows(view, log));
}

/**
 * Each gate's current rule rows, by ord: the log's newest evaluation since the unit's newest dispatch, and for a
 * unit the log never mentions (a store filled by live events alone), its persisted receipt.
 */
function gateRuleRows(view: SessionView | null | undefined, log: readonly CoreEvent[]): RuleRow[][] {
  const byOrd = new Map<number, RuleRow[]>();
  const mentioned = new Set<number>();
  for (const e of log) {
    if (typeof e.ord !== 'number') continue;
    if (e.type === 'unitDispatched') { mentioned.add(e.ord); byOrd.delete(e.ord); }
    if (e.type !== 'gateEvaluated') continue;
    mentioned.add(e.ord);
    const rows = receiptOf((e as Record<string, unknown>)['assurance'])?.rules;
    if (rows !== undefined) byOrd.set(e.ord, rows); else byOrd.delete(e.ord);
  }
  for (const u of view?.units ?? []) {
    if (mentioned.has(u.ord)) continue;
    const rows = receiptOf((u as unknown as { assurance?: unknown }).assurance)?.rules;
    if (rows !== undefined) byOrd.set(u.ord, rows);
  }
  return [...byOrd.entries()].sort((x, y) => x[0] - y[0]).map(([, r]) => r);
}

/** The counts and the one line the run page, the gate card and the delivery say:
 *  "N rules checked: K kept, B broken, X not applicable" (+ waived, unchecked, disputed, skipped by the operator,
 *  deferred, settled by council). Only rows that decide the gate are counted; process rules (`blocking: false`,
 *  DES-RULE-CHECK-001 rev 2 B.4) are reported after them, apart: "; 4 process rules reported (do not block): …". */
export function rulesSummary(rows: readonly RuleRow[]): { line: string; broken: number; unchecked: number; skipped: number; waived: number; disputed: number; process: number } {
  const gate = rows.filter((r) => r.blocking);
  const process = rows.filter((r) => !r.blocking);
  const n = (s: string, of: readonly RuleRow[] = gate) => of.filter((r) => r.status === s).length;
  let line = `${gate.length} ${gate.length === 1 ? 'rule' : 'rules'} checked: ${n('kept')} kept, ${n('broken')} broken, ${n('n_a')} not applicable`;
  if (n('waived') > 0) line += `, ${n('waived')} waived by your instruction (to confirm)`;
  if (n('unchecked') > 0) line += `, ${n('unchecked')} unchecked`;
  if (n('disputed') > 0) line += `, ${n('disputed')} disputed (you decide)`;
  if (n('skipped') > 0) line += `, ${n('skipped')} skipped by the operator`;
  if (n('deferred') > 0) line += `, ${n('deferred')} deferred to delivery`;
  // A council's waiver still waits for you (it is counted as waived, to confirm), so it is not "settled".
  const settled = gate.filter((r) => councilRulingOf(r) !== null && !ruleHolds(r)).length;
  if (settled > 0) line += `, ${settled} settled by council`;
  if (process.length > 0) {
    line += `; ${process.length} process ${process.length === 1 ? 'rule' : 'rules'} reported (do not block): ${n('kept', process)} kept, ${n('broken', process)} broken, ${n('n_a', process)} not applicable`;
    const other = process.length - n('kept', process) - n('broken', process) - n('n_a', process);
    if (other > 0) line += `, ${other} not ruled`;
  }
  return { line, broken: n('broken'), unchecked: n('unchecked'), skipped: n('skipped'), waived: n('waived'), disputed: n('disputed'), process: process.length };
}

/** One "judged by operator" record (`AssuranceReceipt.operatorJudges[]`). */
export interface OperatorJudgmentView {
  by: string;
  at: number;
  note: string | null;
  /** (crew api-types 0.135.0) Set when this judgment overrode a failed repo-checks floor; absent otherwise. */
  floorOverride?: FloorOverrideView;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function operatorJudgesOf(v: unknown): OperatorJudgmentView[] {
  return Array.isArray(v)
    ? v.flatMap((j) => {
      if (!isRecord(j) || typeof j['by'] !== 'string' || j['by'] === '') return [];
      const over = floorOverrideOf(j['floorOverride']);
      return [{ by: j['by'], at: typeof j['at'] === 'number' ? j['at'] : 0, note: str(j['note']), ...(over !== null ? { floorOverride: over } : {}) }];
    })
    : [];
}
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

/** The run's contract off any record carrying `{mode, required}`; `null` when it carries none. */
export function runAssuranceOf(raw: unknown): RunAssurance | null {
  if (!isRecord(raw) || typeof raw['mode'] !== 'string' || raw['mode'] === '') return null;
  const qe = qeDecisionOf(raw['qe']);
  return { mode: raw['mode'], required: strings(raw['required']), ...(qe !== null ? { qe } : {}) };
}

/** A receipt off the wire, null-safe; `null` when the value is not one. */
export function receiptOf(raw: unknown): AssuranceReceipt | null {
  const run = runAssuranceOf(raw);
  if (run === null || !isRecord(raw)) return null;
  const skipped: SkippedInstrument[] = Array.isArray(raw['skipped'])
    ? raw['skipped'].flatMap((s) => {
      if (!isRecord(s) || typeof s['instrument'] !== 'string') return [];
      return [{ instrument: s['instrument'], reason: typeof s['reason'] === 'string' ? s['reason'] : '', detail: str(s['detail']) }];
    })
    : [];
  const fallbacks = Array.isArray(raw['judgeFallbacks'])
    ? raw['judgeFallbacks'].flatMap((f) => {
      const label = isRecord(f) ? str(typeof f['label'] === 'string' ? f['label'].trim() : null) : null;
      return label === null ? [] : [label];
    })
    : [];
  const judged = operatorJudgesOf(raw['operatorJudges']);
  const rules = rulesOf(raw['rules']);
  const standIns = standInsOfRoles(raw['roles']);
  return {
    ...run,
    ...(standIns.length > 0 ? { standIns } : {}),
    ...(fallbacks.length > 0 ? { judgeFallbacks: fallbacks } : {}),
    ...(judged.length > 0 ? { operatorJudges: judged } : {}),
    ...(rules.length > 0 ? { rules } : {}),
    ran: strings(raw['ran']),
    skipped,
    creator: str(raw['creator']),
    evaluator: str(raw['evaluator']),
    judge: str(raw['judge']),
    tree: str(raw['tree']),
    attempt: typeof raw['attempt'] === 'number' && Number.isFinite(raw['attempt']) ? raw['attempt'] : 0,
  };
}

/** The run's contract: the session record's own (`session.assurance`), else the launch's
 *  `sessionStarted.assurance`; `null` on an engine before the contract. */
export function sessionAssurance(view: SessionView | null | undefined, events: readonly CoreEvent[] | null): RunAssurance | null {
  const own = runAssuranceOf((view?.session as unknown as { assurance?: unknown } | undefined)?.assurance);
  if (own !== null) return own;
  for (const e of events ?? []) {
    if (e.type !== 'sessionStarted') continue;
    const r = runAssuranceOf((e as Record<string, unknown>)['assurance']);
    if (r !== null) return r;
  }
  return null;
}

export function isReduced(a: RunAssurance | null): boolean {
  return a !== null && a.mode === 'reduced';
}

/**
 * The receipt of the evaluation a gate is about: the newest `gateEvaluated` for `ord` that carries
 * one, else that unit's persisted `WorkUnit.assurance` (a session read before its log is in hand).
 * `null` when neither carries a receipt (an older engine, or a unit that was never evaluated).
 */
/** Whether the newest evaluation of `ord` passed (`combined` and no denial); `null` when the log has none. */
export function gatePassedFor(events: readonly CoreEvent[] | null, ord: number | null | undefined): boolean | null {
  if (typeof ord !== 'number') return null;
  const log = events ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]! as Record<string, unknown>;
    if (e['type'] !== 'gateEvaluated' || e['ord'] !== ord) continue;
    return e['combined'] === true && (e['denial'] === null || e['denial'] === undefined);
  }
  return null;
}

/**
 * studio#770: the seats that took part as this run's reviewers at a step that passed (what they found is the service's to
 * say, `reviewResult.ts`): every `gateEvaluated` that passed with
 * `distinct_evaluator` among the instruments that ran, its evaluator named by `name`. In the order first seen, once each.
 */
export function independentReviewers(events: readonly CoreEvent[] | null | undefined, name: (seat: string) => string = (s) => s): string[] {
  const out: string[] = [];
  for (const e of events ?? []) {
    const r = e as Record<string, unknown>;
    if (r['type'] !== 'gateEvaluated' || r['combined'] !== true || (r['denial'] !== null && r['denial'] !== undefined)) continue;
    const receipt = receiptOf(r['assurance']);
    if (receipt === null || !receipt.ran.includes('distinct_evaluator') || receipt.evaluator === null) continue;
    const n = name(receipt.evaluator);
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

export function gateReceiptFor(events: readonly CoreEvent[] | null, units: readonly WorkUnit[] | undefined, ord: number | null | undefined): AssuranceReceipt | null {
  if (typeof ord !== 'number') return null;
  const log = events ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!;
    // A re-dispatch after the newest evaluation: that receipt is the previous attempt's, not this one's.
    if (e.type === 'unitDispatched' && e.ord === ord) return null;
    if (e.type !== 'gateEvaluated' || e.ord !== ord) continue;
    const r = receiptOf((e as Record<string, unknown>)['assurance']);
    return r === null ? null : withOperatorJudgment(r, (units ?? []).find((u) => u.ord === ord));
  }
  // No log in hand (a session read before its events): the unit record's persisted receipt.
  if (log.length > 0) return null;
  const unit = (units ?? []).find((u) => u.ord === ord);
  return receiptOf((unit as unknown as { assurance?: unknown } | undefined)?.assurance);
}

/**
 * The operator's judgment of a gate is written on the unit's persisted receipt AFTER the gate's evaluation
 * (the operator approved a gate no judge could rule on; no new `gateEvaluated` is emitted), so the log's
 * receipt for that attempt lacks it. Carried over from the unit record when it judged the same attempt.
 * The log's receipt may already carry a judgment of its own (a floor override carried to this unit): the unit
 * record's LATER judgments join it, once each (ui-gaps-2, run ea73afc0: unit 6's carried override hid its
 * judge-unavailable approval, and the deliver gate said "at 2 gates" where the engine's receipt had 3).
 */
function withOperatorJudgment(r: AssuranceReceipt, unit: WorkUnit | undefined): AssuranceReceipt {
  const own = receiptOf((unit as unknown as { assurance?: unknown } | undefined)?.assurance);
  if (own?.operatorJudges === undefined || own.attempt !== r.attempt) return r;
  const merged = [...(r.operatorJudges ?? [])];
  for (const j of own.operatorJudges) if (!merged.some((o) => sameJudgment(o, j))) merged.push(j);
  if (r.operatorJudges !== undefined && merged.length === r.operatorJudges.length) return r;
  return {
    ...r,
    operatorJudges: merged,
    ran: r.ran.includes('operator_judge') ? r.ran : [...r.ran, 'operator_judge'],
    judge: r.judge ?? own.judge,
  };
}

/**
 * The DELIVERY's receipt: the newest `deliverLiftEvaluated.assurance` (the engine's own aggregate,
 * stamped with the tree delivered), else — before the deliver phase has lifted, as at the deliver
 * gate — the same aggregate the engine builds (`deliver_lift.rs` `delivery_receipt`): the run's
 * contract, every instrument any gate ran, every one any gate skipped (first reason per
 * instrument; a not-due judge only when no gate ran or otherwise skipped one). `who` lists the seats the gates name, so the card says who built and who checked.
 */
export function deliveryReceiptOf(
  view: SessionView | null | undefined,
  events: readonly CoreEvent[] | null,
  recordedDelivery: DeliveryAssuranceView | null = deliveryAssuranceOf(view),
): AssuranceReceipt | null {
  const log = events ?? [];
  // The CURRENT deliver attempt's lift: a re-dispatch of the deliver unit after it voids it (the
  // retry has not lifted yet), and the receipt falls back to the gates' aggregate.
  let lifted = currentLift(log);
  const gates = gateReceipts(view, log);
  const who = whoOf(gates);
  // EX-04: a post-hoc hand-over is the delivery that happened — an earlier attempt's engine lift
  // is not its receipt. Its recorded receipt, else the gates' aggregate below.
  if (recordedDelivery?.via === 'post_hoc') lifted = null;
  const recorded = lifted === null ? recordedDelivery?.receipt ?? null : null;
  if (lifted !== null || recorded !== null) {
    const r = lifted !== null ? lifted.r : recorded!;
    const fb = fallbacksOf([r, ...gates]);
    const oj = judgmentsOf([r, ...gates], durableFloorOverrides(view));
    // The lift's receipt is cut BEFORE the deliver step judged the rules deferred to it: each gate's current
    // rows speak for the rules they name (a delivery verdict replaces a deferral, a retry's skip its hold).
    const rules = currentRules(r.rules, gateRuleRows(view, log));
    const si = standInsOf([r, ...gates]);
    return { ...r, ...checksOn(gates.map((g) => ({ ...g, ran: g.ran.filter((i) => !LIFT_CHECKS.has(i)) })), r.tree, 'delivered'), ...(si.length > 0 ? { standIns: si } : {}), ...(fb.length > 0 ? { judgeFallbacks: fb } : {}), ...(oj.length > 0 ? { operatorJudges: oj } : {}), ...(rules.length > 0 ? { rules } : {}), creator: r.creator ?? who.creator, evaluator: r.evaluator ?? who.evaluator, judge: r.judge ?? who.judge, aggregateKind: deliveryKind(r, gates) };
  }
  if (gates.length === 0) return null;
  const run = sessionAssurance(view, log) ?? { mode: gates[0]!.mode, required: gates[0]!.required };
  const out: AssuranceReceipt = { ...run, ran: [], skipped: [], ...who, tree: str((view?.session as unknown as { verified_tree?: unknown } | undefined)?.verified_tree), attempt: 0 };
  // (core#1799, as `delivery_receipt` does) A gate where no judge was due (`not_applicable`: a scripted
  // step, a review that changed no files) speaks for the delivery only when no gate ran a judge and none
  // skipped one for another reason: a judged build beside a scripted test keeps "Independently accepted".
  let judgeNotDue: SkippedInstrument | null = null;
  for (const g of gates) {
    for (const r of g.ran) if (!out.ran.includes(r)) out.ran.push(r);
    for (const s of g.skipped) {
      if (s.instrument === 'judge' && s.reason === 'not_applicable') {
        judgeNotDue ??= s;
        continue;
      }
      const at = out.skipped.findIndex((k) => k.instrument === s.instrument);
      if (at < 0) out.skipped.push(s);
      // (studio#1437) A stand-in that answered is not a missing check: another gate's real skip reason wins over it.
      else if (out.skipped[at]!.reason === 'stand_in' && s.reason !== 'stand_in') out.skipped[at] = s;
    }
  }
  if (judgeNotDue !== null && !out.ran.includes('judge') && !out.skipped.some((k) => k.instrument === 'judge')) out.skipped.push(judgeNotDue);
  const fb = fallbacksOf(gates);
  const oj = judgmentsOf(gates, durableFloorOverrides(view));
  const rules = worstRules(gateRuleRows(view, log));
  const si = standInsOf(gates);
  return { ...out, ...checksOn(gates, out.tree, 'last verified'), ...(si.length > 0 ? { standIns: si } : {}), ...(fb.length > 0 ? { judgeFallbacks: fb } : {}), ...(oj.length > 0 ? { operatorJudges: oj } : {}), ...(rules.length > 0 ? { rules } : {}), aggregateKind: deliveryKind(out, gates) };
}

/** The checks the delivery itself runs again on the tree it pushes: its own receipt speaks for them. */
const LIFT_CHECKS: ReadonlySet<string> = new Set(['repo_checks', 'pinned_validator']);

/**
 * Which tree each check saw, for a line that joins several steps' checks. Empty when every one saw `tree`; else each
 * instrument keeps its own trees, and the joined receipt's tree is named for what it is, never for the checks.
 */
function checksOn(gates: readonly AssuranceReceipt[], tree: string | null, treeIs: 'last verified' | 'delivered'): Pick<AssuranceReceipt, 'checkTrees' | 'treeIs'> {
  const checkTrees: Record<string, Array<string | null>> = {};
  for (const g of gates) for (const i of g.ran) if (!(checkTrees[i] ??= []).includes(g.tree)) checkTrees[i].push(g.tree);
  return Object.values(checkTrees).every((ts) => ts.every((t) => t === tree)) ? {} : { checkTrees, treeIs };
}

/** Every "judged by operator" record the receipts carry, once each (by who and when), in first-seen
 *  order, plus the run's durable floor overrides (`session.assurance.floorOverrides`, wicked-core
 *  RunAssurance): a rework after an override gives that unit a fresh receipt without the judgment,
 *  and the delivery must still disclose it (studio#869 review). */
function judgmentsOf(receipts: readonly AssuranceReceipt[], durable: readonly OperatorJudgmentView[] = []): OperatorJudgmentView[] {
  const out: OperatorJudgmentView[] = [];
  for (const r of receipts) for (const j of r.operatorJudges ?? []) if (!out.some((o) => sameJudgment(o, j))) out.push(j);
  for (const j of durable) if (!out.some((o) => sameJudgment(o, j))) out.push(j);
  return out;
}

/** One judgment seen twice: a floor override is keyed by its floor result id (one operator may override
 *  several floors at the same instant), and is never the same record as a judge-unavailable judgment. */
function sameJudgment(a: OperatorJudgmentView, b: OperatorJudgmentView): boolean {
  if ((a.floorOverride !== undefined) !== (b.floorOverride !== undefined)) return false;
  if (a.floorOverride !== undefined && b.floorOverride !== undefined && (a.floorOverride.resultId !== '' || b.floorOverride.resultId !== '')) {
    return a.floorOverride.resultId === b.floorOverride.resultId;
  }
  return a.by === b.by && a.at === b.at && a.note === b.note;
}

/** The session record's durable floor overrides, null-safe (studio pins api-types older than 0.135.0). */
export function durableFloorOverrides(view: SessionView | null | undefined): OperatorJudgmentView[] {
  const a = (view?.session as unknown as { assurance?: unknown } | undefined)?.assurance;
  return isRecord(a) ? operatorJudgesOf(a['floorOverrides']).filter((j) => j.floorOverride !== undefined) : [];
}

/** Every fallback-judge line the receipts carry, once each, in first-seen order. */
function fallbacksOf(receipts: readonly AssuranceReceipt[]): string[] {
  const out: string[] = [];
  for (const r of receipts) for (const l of r.judgeFallbacks ?? []) if (!out.includes(l)) out.push(l);
  return out;
}

/**
 * A delivery's kind, from each gate's own kind (a joined seat list proves nothing): `independent`
 * only when some gate accepted on another seat and no gate ran on the creator's seat or skipped a
 * seat-bound instrument; `same-seat` when any gate did run on the creator's seat; `partial` when
 * some gate was independent but another skipped its judge or distinct evaluator.
 */
function deliveryKind(r: AssuranceReceipt, gates: readonly AssuranceReceipt[]): AssuranceKind {
  // No gate history in hand (a partial log): the lift's own receipt, read as one decision.
  if (gates.length === 0) {
    const own: AssuranceReceipt = { ...r };
    delete own.aggregateKind;
    return assuranceKind(own);
  }
  const kinds = gates.map(assuranceKind);
  if (kinds.includes('same-seat') || r.skipped.some((s) => s.instrument === 'distinct_evaluator')) return 'same-seat';
  const seatSkip = r.skipped.some((s) => s.instrument === 'judge');
  if (kinds.includes('independent')) return seatSkip ? 'partial' : 'independent';
  return r.ran.length > 0 ? 'floor-only' : 'unchecked';
}

/** Every unit's CURRENT gate receipt, in ord order, by {@link gateReceiptFor}'s rule: the newest
 *  evaluation of the unit's newest attempt (a re-dispatch voids the one before it, and an evaluation
 *  without a receipt carries none); the unit record only when no log is in hand. */
function gateReceipts(view: SessionView | null | undefined, log: readonly CoreEvent[]): AssuranceReceipt[] {
  const byOrd = new Map<number, AssuranceReceipt>();
  if (log.length > 0) {
    for (const e of log) {
      if (typeof e.ord !== 'number') continue;
      if (e.type === 'unitDispatched') byOrd.delete(e.ord);
      if (e.type !== 'gateEvaluated') continue;
      const r = receiptOf((e as Record<string, unknown>)['assurance']);
      const ord = e.ord;
      if (r !== null) byOrd.set(ord, withOperatorJudgment(r, view?.units?.find((u) => u.ord === ord))); else byOrd.delete(ord);
    }
  } else {
    for (const u of view?.units ?? []) {
      const r = receiptOf((u as unknown as { assurance?: unknown }).assurance);
      if (r !== null) byOrd.set(u.ord, r);
    }
  }
  return [...byOrd.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}

/** The seats the gates name, comma-joined in first-seen order; `null` when none names one. */
function whoOf(gates: readonly AssuranceReceipt[]): { creator: string | null; evaluator: string | null; judge: string | null } {
  const join = (pick: (g: AssuranceReceipt) => string | null): string | null => {
    const seen: string[] = [];
    for (const g of gates) {
      const s = pick(g);
      if (s !== null && !seen.includes(s)) seen.push(s);
    }
    return seen.length === 0 ? null : seen.join(', ');
  };
  return { creator: join((g) => g.creator), evaluator: join((g) => g.evaluator), judge: join((g) => g.judge) };
}

/**
 * crew's record of what assured a DELIVERY (`AgentSession.delivery_assurance`, crew ≥ 0.9.0):
 * `verified: false` (EX-04) is a post-hoc / recovery delivery — nothing re-verified the tree it
 * pushed; `treeBefore` / `treeAfter` say whether the lift moved it. `qeAcceptance` is the QE check
 * (EX-03) when the contract requires it. `null` on an older daemon or an undelivered run.
 */
export interface DeliveryAssuranceView {
  verified: boolean;
  via: string;
  receipt: AssuranceReceipt | null;
  treeBefore: string | null;
  treeAfter: string | null;
  qeAcceptance: { status?: string; satisfied: boolean; reason: string; verdictId: string | null; reviewer: string | null } | null;
}

/**
 * `postHoc`: this browser's post-hoc hand-over answer (`DeliverRunResult.assurance`), read when the
 * session record does not carry one yet; `postHocDelivered` says such a hand-over landed here, so
 * even an answer without the field (an older daemon) is labelled unverified — nothing re-verified it.
 */
export function deliveryAssuranceOf(view: SessionView | null | undefined, postHoc?: { raw?: unknown; delivered: boolean }): DeliveryAssuranceView | null {
  const own = parseDeliveryAssurance((view?.session as unknown as { delivery_assurance?: unknown } | undefined)?.delivery_assurance);
  if (own !== null) return own;
  const answered = parseDeliveryAssurance(postHoc?.raw);
  if (answered !== null) return answered;
  return postHoc?.delivered === true
    ? { verified: false, via: 'post_hoc', receipt: null, treeBefore: null, treeAfter: null, qeAcceptance: null }
    : null;
}

function parseDeliveryAssurance(raw: unknown): DeliveryAssuranceView | null {
  if (!isRecord(raw) || typeof raw['verified'] !== 'boolean') return null;
  const qe = raw['qeAcceptance'];
  return {
    verified: raw['verified'],
    via: typeof raw['via'] === 'string' ? raw['via'] : '',
    receipt: receiptOf(raw['receipt']),
    treeBefore: str(raw['treeBefore']),
    treeAfter: str(raw['treeAfter']),
    qeAcceptance: isRecord(qe) && typeof qe['satisfied'] === 'boolean'
      ? { ...(typeof qe['status'] === 'string' ? { status: qe['status'] } : {}), satisfied: qe['satisfied'], reason: typeof qe['reason'] === 'string' ? qe['reason'] : '', verdictId: str(qe['verdictId']), reviewer: str(qe['reviewer']) }
      : null,
  };
}

/** The unverified delivery's line (EX-04): what was not re-verified and whether the tree moved. */
export function unverifiedDeliveryLine(d: DeliveryAssuranceView): string | null {
  if (d.verified) return null;
  const short = (t: string): string => t.slice(0, 7);
  const moved = d.treeBefore !== null && d.treeAfter !== null
    ? (d.treeBefore === d.treeAfter ? ` The tree did not move (${short(d.treeAfter)}).` : ` The tree moved from ${short(d.treeBefore)} to ${short(d.treeAfter)} in the hand-over.`)
    : '';
  return `Unverified delivery: nothing re-verified the tree this hand-over pushed.${moved}`;
}

// ── The words ─────────────────────────────────────────────────────────────────────────────────

const INSTRUMENT_WORD: Record<string, string> = {
  distinct_evaluator: 'distinct evaluator',
  judge: 'judge',
  qe_acceptance: 'QE acceptance',
  pinned_validator: 'pinned validator',
  repo_checks: 'repo checks',
  evaluator_pass: 'evaluator pass',
  operator_judge: 'operator judgment',
};

const REASON_WORD: Record<string, string> = {
  reduced_assurance: 'reduced assurance',
  no_distinct_seat: 'no distinct seat',
  no_boundary: 'no boundary',
  error: 'error',
  not_applicable: 'not applicable',
  // wicked-core#1930: the role was filled by a stand-in, the same helper checking again (studio#1437).
  stand_in: 'a stand-in checked instead',
};

/** An instrument token in words; a newer engine's token passes through with `_` spaced. */
export function instrumentWord(t: string): string {
  return INSTRUMENT_WORD[t] ?? t.replace(/_/g, ' ');
}

export function skipReasonWord(t: string): string {
  return REASON_WORD[t] ?? (t === '' ? 'no reason given' : t.replace(/_/g, ' '));
}

/**
 * How the decision was assured, in one word the row leads with:
 *  - `independent` — the evaluator ran on a seat distinct from the creator's, or a judge answered
 *    on a seat that is not the creator's;
 *  - `partial` — a delivery some of whose gates were independent and some skipped a judge or a
 *    distinct evaluator;
 *  - `same-seat` — the work was evaluated or judged on the seat that built it (a reduced run, or a
 *    roster with one seat);
 *  - `floor-only` — only deterministic floors (pinned validator, repo checks) or the policy pass ran;
 *  - `unchecked` — nothing ran.
 */
export type AssuranceKind = 'independent' | 'partial' | 'same-seat' | 'floor-only' | 'unchecked';

export function assuranceKind(r: AssuranceReceipt): AssuranceKind {
  if (r.aggregateKind !== undefined) return r.aggregateKind;
  const skippedSame = r.skipped.some((s) => s.instrument === 'distinct_evaluator');
  if (r.ran.includes('distinct_evaluator')) return 'independent';
  // A judge accepts independently only on a KNOWN seat that is not the creator's.
  const judged = r.ran.includes('judge');
  if (judged && r.judge !== null && r.creator !== null && r.judge !== r.creator) return 'independent';
  // A stand-in that checked (wicked-core#1930) is the same helper checking again: never "only automatic checks".
  if ((judged && r.judge !== null && r.judge === r.creator) || skippedSame || (r.standIns?.length ?? 0) > 0) return 'same-seat';
  if (r.ran.length > 0) return 'floor-only';
  return 'unchecked';
}

/**
 * (studio#1348, crew#1673 item 2) The word a passed acceptance is summed up with, from what the run's receipt says ran:
 * "Passed" only when a check ran and the judge it required was not skipped. A receipt where nothing ran, or whose judge
 * was skipped (reduced assurance) or could not rule (the operator judged instead), says that, never "Passed".
 * No receipt: passed, as crew's acceptance says. That nothing is on record about what was checked is said only when the
 * whole log was READ and holds none (an older engine); while it loads, or when it could not be read, it says that.
 */
export function passedWord(r: AssuranceReceipt | null, log: LogRead = 'read'): string {
  if (r === null) return `Passed, ${NO_RECEIPT[log]}`;
  // (studio#1437) A judge a stand-in answered is a judge that ran, said as a stand-in's: never "No judge ran".
  const standInJudged = (r.standIns ?? []).some((s) => s.role === 'judge');
  // What ran, not the kind: a skipped distinct evaluator alone reads `same-seat` with nothing run (codex r1 on #1350).
  // An answered stand-in is something that checked.
  if (r.ran.length === 0 && (r.standIns?.length ?? 0) === 0) return 'Nothing verified';
  const judgeSkips = r.skipped.filter((s) => s.instrument === 'judge' && !(s.reason === 'stand_in' && standInJudged));
  if (judgeSkips.some((s) => s.reason === 'reduced_assurance')) return 'Judge skipped (reduced assurance)';
  const operatorJudged = (r.operatorJudges ?? []).some((j) => j.floorOverride === undefined);
  // A delivery's receipt is its gates' union: a judge that ran at one gate and not another is "in part".
  if (judgeSkips.length > 0 || operatorJudged) return r.ran.includes('judge') || standInJudged ? 'Judged in part' : 'No judge ran';
  return standInJudged ? 'Passed, judged by a stand-in' : 'Passed';
}

const NO_RECEIPT: Record<LogRead, string> = {
  read: 'no record of what was checked',
  loading: 'loading what was checked…',
  unreadable: 'what was checked could not be read',
};

/** The lead word when the decision PASSED (an approval, a delivery) … */
const ACCEPTED_LABEL: Record<AssuranceKind, string> = {
  independent: 'Independently accepted',
  partial: 'Accepted, partly independently',
  'same-seat': 'Accepted on the creator\'s own seat',
  'floor-only': 'Floor-only approval',
  unchecked: 'Approved with nothing checked',
};
/** … and when it did not, or the outcome is not known: what checked it, never "accepted". */
const CHECKED_LABEL: Record<AssuranceKind, string> = {
  independent: 'Checked independently',
  partial: 'Checked partly independently',
  'same-seat': 'Checked on the creator\'s own seat',
  'floor-only': 'Floor checks only',
  unchecked: 'Nothing checked this',
};

/** One for both, for a check by a different helper whose REVIEW the service does not confirm (`ReviewResult.independent`): who
 *  took part. Never "accepted": beside a review that does not count, that would read as the review's word. */
const TOOK_PART: Partial<Record<AssuranceKind, string>> = {
  independent: 'A different helper took part in the checks',
  partial: 'A different helper took part in some of the checks',
};
function kindLabel(kind: AssuranceKind, passed: boolean | null, confirmed: boolean): string {
  return (confirmed ? undefined : TOOK_PART[kind]) ?? (passed === true ? ACCEPTED_LABEL : CHECKED_LABEL)[kind];
}

/** How the evaluator stood to the creator: separate seats, the same seat (and why), or no
 *  evaluator on this gate. */
export function separationWords(r: AssuranceReceipt): string | null {
  // (studio#1437) A stand-in checked: the same helper again, never "separate seats".
  if ((r.standIns?.length ?? 0) > 0 && !r.ran.includes('distinct_evaluator')) return 'a stand-in, not a different helper';
  if (r.aggregateKind !== undefined) {
    const k = r.aggregateKind;
    return k === 'independent' ? 'separate seats' : k === 'same-seat' ? (r.mode === 'reduced' ? 'same seat, reduced assurance' : 'same seat') : null;
  }
  if (r.ran.includes('distinct_evaluator')) return 'separate seats';
  const same = r.skipped.find((s) => s.instrument === 'distinct_evaluator');
  if (same !== undefined) return same.reason === 'reduced_assurance' ? 'same seat, reduced assurance' : 'same seat';
  // The operator's own judgment is no seat's: the who line says "judged by operator" instead.
  if ((r.operatorJudges?.length ?? 0) > 0) return null;
  if (r.judge !== null && r.creator !== null) return r.judge === r.creator ? 'judged on the creator\'s seat' : 'judged on a separate seat';
  return null;
}

export interface ReceiptWords {
  kind: AssuranceKind;
  /** Passed: "Independently accepted" / "Floor-only approval" / …; else "Checked independently" / "Floor checks only" / …. */
  label: string;
  reduced: boolean;
  /** "required: distinct evaluator, judge" — or "required: nothing" for an empty contract. */
  required: string;
  /** "ran: repo checks, judge", with each check's own tree where they differ ("judge (tree 1a2b3c4)"); or "ran: nothing". */
  ran: string;
  /** "built by claude · evaluated by codex · judged by pi (separate seats)"; null when no seat is named. */
  who: string | null;
  /** "skipped: judge (no distinct seat)"; null when nothing was skipped. */
  skipped: string | null;
  /** Each skip's engine detail, for the hover. */
  skippedDetail: string[];
  /** "tree 1a2b3c4 · attempt 2"; null when neither is known. */
  where: string | null;
}

/** A receipt's seat list (`"claude, codex"`) without program paths; `null` when no seat is left. */
function seatNames(list: string | null): string | null {
  if (list === null) return null;
  const kept = list.split(', ').filter((x) => x.trim() !== '' && !isCommandPath(x.trim()));
  // A stand-in seat (`claude~1`) is never shown bare: "Claude Code (stand-in)" (studio#1437).
  return kept.length === 0 ? null : kept.map((x) => (standInBase(x.trim()) !== null ? cliLabel(x.trim()) : x)).join(', ');
}

/** `passed`: the decision the receipt is for passed (`true`), did not (`false`), or is unknown (`null`). */
/**
 * (wicked-core#1318) Nothing but the operator's judgment ran on this receipt (a failed tool check counted at triage, a
 * judge-unavailable judgment): no check is claimed. A repository-checks floor override is not this: it stays a floor.
 */
export function operatorOnly(r: AssuranceReceipt): boolean {
  const judges = r.operatorJudges ?? [];
  return r.ran.length > 0 && r.ran.every((i) => i === 'operator_judge') && judges.length > 0
    && judges.every((j) => j.floorOverride === undefined || isToolCheckOverride(j.floorOverride));
}

/** " (tree 1a2b3c4)", " (trees 1a2b3c4, 9f8e7d6)", " (tree not recorded)"; empty when the receipt says it once for all. */
function treesWord(trees: ReadonlyArray<string | null> | undefined): string {
  if (trees === undefined) return '';
  const known = [...new Set(trees.filter((t): t is string => t !== null).map((t) => t.slice(0, 7)))];
  if (known.length === 0) return ' (tree not recorded)';
  return ` (tree${known.length > 1 ? 's' : ''} ${known.join(', ')}${trees.includes(null) ? ', one not recorded' : ''})`;
}

export function receiptWords(r: AssuranceReceipt, passed: boolean | null = null, review: Review = undefined): ReceiptWords {
  const kind = assuranceKind(r);
  const list = (xs: readonly string[]): string => (xs.length === 0 ? 'nothing' : xs.map(instrumentWord).join(', '));
  const seats: string[] = [];
  // A program's path in a seat list (crew's tool step runs a binary) is crew's machinery: never named as a seat.
  const creator = seatNames(r.creator);
  const evaluator = seatNames(r.evaluator);
  if (creator !== null) seats.push(`built by ${creator}`);
  if (evaluator !== null) seats.push(`evaluated by ${evaluator}`);
  // (studio#1437) The roles a stand-in answered, named as stand-ins (the engine leaves evaluator/judge null for them).
  const standInSeats = (role: string): string[] => [...new Set((r.standIns ?? []).filter((s) => s.role === role).map((s) => (standInBase(s.seat) !== null ? cliLabel(s.seat) : `${cliLabel(s.seat)} (stand-in)`)))];
  // Merged per role with the ordinary seats: a delivery can carry a stand-in gate beside an ordinary one.
  const evaluatedIdx = seats.findIndex((x) => x.startsWith('evaluated by '));
  if (standInSeats('evaluator').length > 0) {
    if (evaluatedIdx >= 0) seats[evaluatedIdx] = `${seats[evaluatedIdx]}, ${standInSeats('evaluator').join(', ')}`;
    else seats.push(`evaluated by ${standInSeats('evaluator').join(', ')}`);
  }
  const judgeStandIns = standInSeats('judge');
  // A fallback judge is named by the engine's own line, never as a plain "judged by" (operator ruling 2026-10-14);
  // every other judge keeps its plain words (a delivery can mix the run's own judges and a fallback).
  const fallbacks = r.judgeFallbacks ?? [];
  const fallbackSeats = fallbacks.flatMap((l) => {
    const m = /^judge: (\S+) \(fallback/.exec(l);
    return m !== null ? [m[1]!] : [];
  });
  // The operator's judgment (`judge: "operator:<who>"`) is said as such, never as a seat that judged.
  const ownJudges = (r.judge ?? '').split(', ').filter((j) => j !== '' && !fallbackSeats.includes(j) && !j.startsWith('operator:'));
  const judgeNames = [...ownJudges.map((j) => (standInBase(j) !== null ? cliLabel(j) : j)), ...judgeStandIns.filter((n) => !ownJudges.some((j) => cliLabel(j) === n))];
  if (judgeNames.length > 0) seats.push(`judged by ${judgeNames.join(', ')}`);
  // (api-types 0.135.0) A floor the operator overrode is said as such — the engine's label — never as a judge.
  const overriders = [...new Set((r.operatorJudges ?? []).filter((j) => j.floorOverride !== undefined && !isToolCheckOverride(j.floorOverride)).map((j) => actorWords(j.by)))];
  // wicked-core#1318: a tool check the operator overrode is said in its own label.
  const toolCheckers = [...new Set((r.operatorJudges ?? []).filter((j) => isToolCheckOverride(j.floorOverride)).map((j) => actorWords(j.by)))];
  const operators = [...new Set((r.operatorJudges ?? []).filter((j) => j.floorOverride === undefined).map((j) => actorWords(j.by)))];
  if (overriders.length > 0) seats.push(`floor overridden by operator (${overriders.join(', ')})`);
  if (toolCheckers.length > 0) seats.push(`tool check overridden by operator (${toolCheckers.join(', ')})`);
  if (operators.length > 0) seats.push(`judged by operator (${operators.join(', ')})`);
  const sep = separationWords(r);
  const named = seats.length === 0 ? null : `${seats.join(' · ')}${sep !== null ? ` (${sep})` : ''}`;
  const who = fallbacks.length === 0 ? named : [named, ...fallbacks].filter((x): x is string => x !== null).join(' · ');
  const skipped = r.skipped.length === 0
    ? null
    : `skipped: ${r.skipped.map((s) => `${instrumentWord(s.instrument)} (${skipReasonWord(s.reason)})`).join(', ')}`;
  const where: string[] = [];
  if (r.tree !== null) where.push(`${r.treeIs !== undefined ? `${r.treeIs} ` : ''}tree ${r.tree.slice(0, 7)}`);
  if (r.attempt > 0) where.push(`attempt ${r.attempt}`);
  return {
    kind,
    label: kind === 'floor-only' && operatorOnly(r) ? (passed === true ? 'Accepted on the operator’s judgment' : 'Judged by the operator')
      : kindLabel(kind, passed, review?.independent === true),
    reduced: r.mode === 'reduced',
    required: `required: ${list(r.required)}`,
    ran: `ran: ${r.ran.length === 0 ? 'nothing' : r.ran.map((i) => `${instrumentWord(i)}${treesWord(r.checkTrees?.[i])}`).join(', ')}`,
    who,
    skipped,
    skippedDetail: r.skipped.flatMap((s) => (s.detail === null ? [] : [`${instrumentWord(s.instrument)}: ${s.detail}`])),
    where: where.length === 0 ? null : where.join(' · '),
  };
}

export const REDUCED_ASSURANCE_LABEL = 'Reduced assurance';

// ── The seat gates the contract raises ────────────────────────────────────────────────────────

/** The newest `gateEscalated` frame for `ord`: its class (`condition`), denial layer and summary. */
export function escalationFor(events: readonly CoreEvent[] | null, ord: number | null | undefined): { condition: string; denialSource: string; summary: string } | null {
  if (typeof ord !== 'number') return null;
  const log = events ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]! as Record<string, unknown>;
    if (e['type'] !== 'gateEscalated' || e['ord'] !== ord) continue;
    return {
      condition: typeof e['condition'] === 'string' ? e['condition'] : '',
      denialSource: typeof e['denialSource'] === 'string' ? e['denialSource'] : '',
      summary: typeof e['verdictSummary'] === 'string' ? e['verdictSummary'] : '',
    };
  }
  return null;
}

/**
 * EX-02: a required judge that could not run holds the gate (`judge_unavailable`) — the work was not
 * rejected; the run waits for a judge seat. Read off the escalation's class, else the engine's
 * prompt ("could not be judged — no eligible judge seat remained").
 */
export function waitsForJudge(events: readonly CoreEvent[] | null, ord: number | null | undefined, prompt: string | undefined): boolean {
  // Only THIS attempt's escalation counts: one from before the unit's newest dispatch is an earlier
  // attempt's (a send-back after a judge hold, then a worker failure, opens a gate with no escalation).
  const esc = escalationSinceDispatch(events, ord);
  if (esc !== null) return esc.condition === 'judge_unavailable' || esc.denialSource === 'judge_unavailable';
  return /could not be judged\b.*no eligible judge seat/i.test(prompt ?? '');
}

/** The engine's own denial when no eligible judge seat could run the check (core's judge selection), as it LEADS the
 *  denial: "agent judge could not run — every eligible judge seat failed: <seat> (<why>); …". Anchored at the start, so
 *  a judge's verdict that quotes the words is never read as it. */
const JUDGES_DOWN_SUMMARY = /^\s*agent judge could not run\b.*?\bevery eligible judge seat failed\b/is;

/** The same denial as the engine's gate prompt leads with it: a judge hold ("Unit 3 could not be judged — no eligible
 *  judge seat remained: agent judge could not run — …") or a stand-in hold ("Unit 5: its work is done and waits for its
 *  check. agent judge could not run — …"). */
export const JUDGES_DOWN_PROMPT = /^\s*Unit\s+\d+(?::\s*its work is done and waits for its check\.|\s+could not be judged\b[^:]{0,80}:)\s*agent judge could not run\b.*?\bevery eligible judge seat failed\b/is;

/** The holds the engine opens when its judge could not run (no stand-in consented, or no judge at all). */
const JUDGE_HOLD_SOURCES: ReadonlySet<string> = new Set(['stand_in_needed', 'judge_unavailable']);

/**
 * (crew#1974) Whether THIS attempt's gate is held because every eligible judge seat failed (out of quota, signed out):
 * the newest escalation since the unit's dispatch is a judge hold (`judge_unavailable`, or `stand_in_needed` when no
 * stand-in was consented) whose denial leads with the engine's words; else (a gate read before its events) the prompt
 * leads with them. A judge that ran and rejected the work is another source, whatever its verdict quotes.
 */
export function judgeSeatsFailed(events: readonly CoreEvent[] | null, ord: number | null | undefined, prompt: string | undefined): boolean {
  const esc = escalationSinceDispatch(events, ord);
  if (esc !== null) return JUDGE_HOLD_SOURCES.has(esc.denialSource !== '' ? esc.denialSource : esc.condition) && JUDGES_DOWN_SUMMARY.test(esc.summary);
  return JUDGES_DOWN_PROMPT.test(prompt ?? '');
}

/** (DES-RULE-CHECK-001 S2) The engine's denial source of a gate held on steering rules no judge ruled on. */
export const RULES_UNCHECKED_SOURCE = 'rules_unchecked';

/** (DES-RULE-CHECK-001) The engine's denial source of a broken steering rule (core `rule_check::DENIAL_SOURCE_BROKEN`). */
export const RULE_BROKEN_SOURCE = 'rule_check';
const isRuleLayer = (source: string): boolean => source === RULES_UNCHECKED_SOURCE || source === RULE_BROKEN_SOURCE;

/**
 * Whether a steering-rule layer is in the denial record of the gate at `ord` — where the engine takes `retry_rules` /
 * `skip_rules` (crew refuses them, 409, anywhere else) — and the rows, both from THIS attempt. Since wicked-core-ts
 * 0.15.30 (DES-RULE-CHECK-001 rev 2 A.4) the engine takes them wherever a rule layer (`rules_unchecked`: a held rule;
 * `rule_check`: a broken one) is in the unit's record: the winning denial or a layer BEHIND another one (a disputed
 * rule behind the reviewer's FAIL, at `review_adjudication` too). `held`: a rule layer is there (the re-check is
 * offered; the skip only for {@link ruleHolds} rows). `behind`: the gate's own cause is not a rule hold (another
 * layer, or a broken rule), so the rule actions follow the gate's own.
 *
 * Read off structured wire fields only, never the prompt's prose (an evaluator finding may quote it):
 *  - the winner: the attempt's newest `gateEscalated` (`denialSource`, else `condition`), else its newest
 *    `gateEvaluated.denial.source`;
 *  - the layers behind it: a denied evaluation's rows (a blocking unchecked, waived or disputed row is the engine's
 *    `rules_unchecked` layer, a blocking broken row its `rule_check` layer), or the unit record's `denials_behind`
 *    when the record is this attempt's (a layer the latest fold did not ask again stays there);
 *  - the rows from that `gateEvaluated` when they are this attempt's, else the unit record's of the same attempt.
 * A log that never mentions the unit (empty, or filled by live events alone) leaves all of it to the unit record
 * (`denial`, `denials_behind`, its persisted receipt). Rows of another attempt are never used (never an earlier
 * attempt's ids); a dispatch after the hold voids it.
 */
export function rulesHoldAt(events: readonly CoreEvent[] | null, units: readonly WorkUnit[] | undefined, ord: number | null | undefined): { held: boolean; rows: RuleRow[]; behind: boolean; otherCause?: boolean } {
  if (typeof ord !== 'number') return { held: false, rows: [], behind: false };
  const unit = (units ?? []).find((u) => u.ord === ord) as unknown as { denial?: unknown; denials_behind?: unknown; assurance?: unknown } | undefined;
  const own = receiptOf(unit?.assurance);
  const sourceOf = (d: unknown): string => (isRecord(d) && typeof d['source'] === 'string' ? d['source'] : '');
  const recordLayer = Array.isArray(unit?.denials_behind) && unit.denials_behind.some((d) => isRuleLayer(sourceOf(d)));
  // (e2e-1105 CJ9) A layer that is not a steering rule (a reviewer's FAIL, a failed check) in the record behind.
  const recordOther = Array.isArray(unit?.denials_behind) && unit.denials_behind.some((d) => sourceOf(d) !== '' && !isRuleLayer(sourceOf(d)));
  const rowsLayer = (rows: readonly RuleRow[]): boolean => rows.some((r) => r.blocking && (ruleHolds(r) || r.status === 'broken'));
  const log = events ?? [];
  let winner: string | null = null;
  let escalated = false;
  let evaluated: { rows: RuleRow[] | null; denied: boolean; attempt: number | null } | null = null;
  let attempt: number | null = null;
  let mentioned = false;
  for (let i = log.length - 1; i >= 0 && evaluated === null; i--) {
    const e = log[i]! as Record<string, unknown>;
    if (e['ord'] !== ord) continue;
    if (e['type'] === 'unitDispatched') { mentioned = true; break; }
    // An escalation OLDER than the newest evaluation (a re-check re-evaluates without a dispatch) is an earlier
    // fold's: the newest evaluation's denial decides.
    if (e['type'] === 'gateEscalated' && !escalated && evaluated === null) {
      mentioned = true;
      escalated = true;
      if (typeof e['attempt'] === 'number') attempt = e['attempt'];
      const source = typeof e['denialSource'] === 'string' ? e['denialSource'] : '';
      winner = source !== '' ? source : typeof e['condition'] === 'string' ? e['condition'] : '';
    } else if (e['type'] === 'gateEvaluated' && evaluated === null) {
      mentioned = true;
      const d = e['denial'];
      const r = receiptOf(e['assurance']);
      evaluated = { rows: r?.rules ?? null, denied: isRecord(d), attempt: r !== null ? r.attempt : null };
      if (winner === null) winner = sourceOf(d);
    }
  }
  if (!mentioned) {
    const rows = own?.rules ?? [];
    const holdWins = sourceOf(unit?.denial) === RULES_UNCHECKED_SOURCE;
    const layer = holdWins || isRuleLayer(sourceOf(unit?.denial)) || recordLayer || (isRecord(unit?.denial) && rowsLayer(rows));
    const own0 = sourceOf(unit?.denial);
    return { held: layer, rows, behind: layer && !holdWins, otherCause: layer && ((own0 !== '' && !isRuleLayer(own0)) || recordOther) };
  }
  // The attempt this gate is about: the escalation's, else the evaluation's. An evaluation of another attempt (a log
  // missing the dispatch between) is not this attempt's, and neither is a unit record of another attempt.
  const current = attempt ?? evaluated?.attempt ?? null;
  const evalCurrent = evaluated !== null && (current === null || evaluated.attempt === null || evaluated.attempt === current);
  const ownCurrent = own !== null && (current === null ? evaluated === null : own.attempt === current);
  const rows = evalCurrent && evaluated!.rows !== null && evaluated!.rows.length > 0 ? evaluated!.rows : ownCurrent ? own!.rules ?? [] : [];
  const holdWins = winner === RULES_UNCHECKED_SOURCE;
  const denied = escalated || (evalCurrent && evaluated!.denied);
  const layer = holdWins || isRuleLayer(winner ?? '') || (denied && (rowsLayer(rows) || (ownCurrent && recordLayer)));
  // (e2e-1105 CJ9) Something other than a steering rule stopped the step too: the winner, or (this attempt's record)
  // a layer behind it.
  const otherCause = layer && (((winner ?? '') !== '' && !isRuleLayer(winner!)) || (ownCurrent && recordOther));
  return { held: layer, rows, behind: layer && !holdWins, otherCause };
}

/** {@link escalationFor}, but `null` when the unit was dispatched again after its newest escalation. */
export function escalationSinceDispatch(events: readonly CoreEvent[] | null, ord: number | null | undefined): { condition: string; denialSource: string; summary: string } | null {
  if (typeof ord !== 'number') return null;
  const log = events ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]! as Record<string, unknown>;
    if (e['ord'] !== ord) continue;
    if (e['type'] === 'unitDispatched') return null;
    if (e['type'] !== 'gateEscalated') continue;
    return {
      condition: typeof e['condition'] === 'string' ? e['condition'] : '',
      denialSource: typeof e['denialSource'] === 'string' ? e['denialSource'] : '',
      summary: typeof e['verdictSummary'] === 'string' ? e['verdictSummary'] : '',
    };
  }
  return null;
}

// ── The reduced-assurance opt-in (EX-01) ──────────────────────────────────────────────────────

export const REDUCED_OPT_IN_LABEL = 'Run with reduced assurance';

/** What the opt-in means, said before it is taken. */
export const REDUCED_OPT_IN_DISCLOSURE =
  'With one seat, the seat that builds the work is the only one that can review it. Without this, a '
  + 'review step stops and asks for a second seat. With it, the creator\'s seat reviews its own work, '
  + 'a missing judge does not hold a gate, and the session, every gate and the delivery say "Reduced assurance".';

/**
 * EX-01: the dead-seat gate's CREATOR-SEAT refusal — the run requires a distinct evaluator and no
 * seat other than the one that built the work can review it (distribution's refusal, parked at the
 * dead-seat gate, or the fold's `same_seat_evaluator` denial). A team run refuses this for good
 * ("a team run never grades on its creator seat"), so only the distinct-evaluator wording offers
 * the reduced opt-in; a run already reduced never sees it.
 */
/**
 * (core#1719, studio#1329) The engine's dead end for a distinct-evaluator review: no seat among this run's helpers can
 * review the work independently (an author, a seat calling an author's provider, one that failed or can't take the
 * step: core `pipeline.rs` `no_distinct_reviewer`, said in the denial). `outside` is the helper outside the run the
 * engine named as able to review it, or `null` when it named none. `null` when the engine did not say so (a retry on
 * another helper of the job may still work).
 */
export function noDistinctReviewer(events: readonly CoreEvent[] | null, ord: number | null | undefined, prompt: string | undefined): { outside: string | null } | null {
  // THIS attempt's escalation only (one from before the unit's newest dispatch is an earlier attempt's, review r1): its
  // summary is the engine's whole denial. The gate prompt quotes it cut at 240 characters (core `reason_head`), so it
  // is read only when there is no escalation of this attempt.
  const esc = escalationSinceDispatch(events, ord);
  const said = esc !== null ? esc.summary : prompt ?? '';
  if (!/no distinct reviewer remains among this run's helpers/i.test(said)) return null;
  const named = /`([^`]+)` could review it, but it is not one of this run's helpers/.exec(said)?.[1] ?? null;
  return { outside: named };
}

export function creatorSeatRefusal(events: readonly CoreEvent[] | null, ord: number | null | undefined, prompt: string | undefined): boolean {
  const esc = escalationFor(events, ord);
  const said = `${esc?.summary ?? ''}\n${prompt ?? ''}`;
  // A team run's refusal is not waivable: reduced assurance would not let it grade on its creator seat.
  if (/team run never grades on its creator seat/i.test(said)) return false;
  if (esc !== null && esc.denialSource === 'same_seat_evaluator') return true;
  if (esc !== null && esc.condition !== 'dead_seat') return false;
  return /requires a distinct evaluator/i.test(said);
}
