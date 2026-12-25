/**
 * The team-plan model (DES-TEAMING-002 T9): pure functions over the plan wire. Components render
 * what these return; the rules live here, table-testable, with no React and no fetch.
 *
 *  - the composed selection → the launch plan (`planFromSelection`);
 *  - the launch preview → what to show (`launchPreviewView`), including the X1 rule that a
 *    `pending_pa_scope` preview has NO final score and its floor is only the baseline's;
 *  - the gate posture → the `humanConfirm` token, shifted past the PA's scope step (`humanConfirmFor`);
 *  - a mid-run edit's answer → what happened (`editOutcome`).
 */

import { gatePlanOf } from './chainModel.js';
import { workflowLabel } from './workflowNames.js';
import type { GateInfo, SessionView } from '../api/types.js';
import type {
  CatalogEntry,
  EditPlanResponse,
  LaunchPlan,
  PlanPreviewResponse,
  RunTeamResponse,
  TeamPlanStep,
  TeamRow,
} from '../api/teamPlan.js';

/** The PA's read-only scope step (wicked-core X1): ord 1 of a scoped launch. */
export const PA_SCOPE_STEP = 'pa-scope';

// ── Composing a plan ────────────────────────────────────────────────────────────────────────

/** One picked phase, in the operator's order. */
export interface PickedPhase {
  catalog: string;
  /** (studio#617, wicked-core#810) The step's worker pool, when one is set: at most the entry's
   *  pool (a step may only lower it; the engine refuses a raise as `pool_raised`). */
  pool?: number;
}

/**
 * The launch plan for a selection. A step's id defaults to its catalog id; a repeated phase
 * gets `<catalog>-2`, `-3`, … so every step id is unique. `touch` is sent only when non-empty:
 * an empty touch set means "the PA scopes it", which is what omitting it says.
 */
export function planFromSelection(picked: readonly PickedPhase[], touch: readonly string[]): LaunchPlan {
  const seen = new Map<string, number>();
  const steps = picked.map((p) => {
    const n = (seen.get(p.catalog) ?? 0) + 1;
    seen.set(p.catalog, n);
    const step: { catalog: string; id?: string; pool?: number } = n === 1 ? { catalog: p.catalog } : { catalog: p.catalog, id: `${p.catalog}-${n}` };
    if (p.pool !== undefined) step.pool = p.pool;
    return step;
  });
  const cleaned = touch.map((t) => t.trim()).filter((t) => t !== '');
  return cleaned.length > 0 ? { steps, touch: [...new Set(cleaned)] } : { steps };
}

/** The touch field's text → paths (one per line, or comma-separated). */
export function parseTouch(text: string): string[] {
  return text.split(/[\n,]/).map((t) => t.trim()).filter((t) => t !== '');
}

/** The catalog entries a person can pick: every entry, in catalog order (the engine owns it). */
export function pickableEntries(entries: readonly CatalogEntry[]): CatalogEntry[] {
  return [...entries];
}

/** Short marks for an entry, from its catalog fields. */
export function entryMarks(e: CatalogEntry): string[] {
  const marks: string[] = [];
  if (e.executor === 'tool') marks.push('tool');
  if (e.role === 'creator') marks.push('changes code');
  if (e.pinned) marks.push(e.evidence_floor ? 'evidence floor' : 'pinned check');
  if (e.verified_evidence === true) marks.push('acceptance evidence');
  return marks;
}

// ── The launch preview ──────────────────────────────────────────────────────────────────────

export interface PreviewStepView {
  id: string;
  catalog: string;
  /** Drawn as "added by floor" — only ever true on a scored (non-pending) preview. */
  byFloor: boolean;
  floorReason: string | null;
  /** (studio#665, wicked-core#854) The step changes no file in the run's tree (`writes_nothing`):
   *  capture-learnings' `capture`, steering-author's `propose`. Drawn as "writes nothing". */
  writesNothing: boolean;
}

/** A plan step's `writes_nothing` fact (wicked-core#854; typed in api-types after crew#928). */
export function writesNothing(s: object): boolean {
  return (s as { writes_nothing?: unknown }).writes_nothing === true;
}

export type LaunchPreviewView =
  | {
      kind: 'pending-scope';
      /** The plan's own steps, after the PA's scope step (no floor markers: the floor is the baseline's). */
      steps: PreviewStepView[];
      pauses: boolean;
      pauseText: string;
    }
  | {
      kind: 'scored';
      score: number;
      band: string;
      highRisk: boolean;
      steps: PreviewStepView[];
      floorAdded: PreviewStepView[];
      pauses: boolean;
      pauseText: string;
    };

/** Why the launch pauses, in words. */
export function pauseReasonText(reason: string | null, band: string | null): string {
  switch (reason) {
    case 'manual_mode':
      return 'you approve the plan first (a human gate is set)';
    case 'high_risk':
      return band !== null ? `high risk (band ${band}): the plan needs your approval` : 'high risk: the plan needs your approval';
    case 'override':
      return 'the floor override needs your approval';
    case null:
      return 'the plan needs your approval';
    default:
      return reason;
  }
}

/**
 * What the preview says. A `pending_pa_scope` preview (X1) is NOT a final answer: its score and
 * band are the baseline's and its floor is only the baseline floor, so the view carries neither a
 * score nor floor markers. Its `pauses` is manual mode's alone — an auto launch may still pause
 * once the PA's scope lands high, and the text says so.
 */
export function launchPreviewView(p: PlanPreviewResponse): LaunchPreviewView {
  if (p.graph === 'pending_pa_scope') {
    const steps = p.steps
      .filter((s) => s.id !== PA_SCOPE_STEP)
      .map((s) => ({ id: s.id, catalog: s.catalog, byFloor: false, floorReason: null, writesNothing: writesNothing(s) }));
    return {
      kind: 'pending-scope',
      steps,
      pauses: p.pauses,
      pauseText: p.pauses
        ? `Pauses before any work: ${pauseReasonText(p.pause_reason, null)}.`
        : 'Does not pause now; it pauses if the PA’s scope lands high risk.',
    };
  }
  const steps = p.steps.map(stepView);
  return {
    kind: 'scored',
    score: p.score,
    band: p.band,
    highRisk: p.high_risk,
    steps,
    floorAdded: steps.filter((s) => s.byFloor),
    pauses: p.pauses,
    pauseText: p.pauses
      ? `Pauses before any work: ${pauseReasonText(p.pause_reason, p.band)}.`
      : 'Runs without pausing for plan approval.',
  };
}

function stepView(s: TeamPlanStep): PreviewStepView {
  const byFloor = s.added_by === 'floor';
  return { id: s.id, catalog: s.catalog, byFloor, floorReason: byFloor ? (s.floor_reason ?? null) : null, writesNothing: writesNothing(s) };
}

/**
 * How many units the launch runs before the composer's own numbering starts: 1 when the PA's
 * scope step leads the plan (X1: it is ord 1), else 0. Read off the preview's steps — the order
 * the run's units will have — never guessed from the plan's shape.
 */
export function scopeOffset(p: PlanPreviewResponse | null | undefined): 0 | 1 {
  return p?.steps[0]?.id === PA_SCOPE_STEP ? 1 : 0;
}

// ── The gate posture ────────────────────────────────────────────────────────────────────────

export type PostureMode = 'ask' | 'balanced' | 'autonomous' | undefined;
export type ConfirmChoice = 'none' | 'all' | 'before';

/**
 * The launch's `humanConfirm` token (absent = no run-level gate). `before:<N>` names a unit ord:
 * the composer's N counts the run's own units, so on a scoped launch (the PA's step is ord 1) it
 * is sent as N + 1. The engine accepts only a number here (`HumanConfirm::parse`), not a step id.
 */
export function humanConfirmFor(
  mode: PostureMode,
  confirm: ConfirmChoice,
  beforeOrd: number,
  offset: 0 | 1,
): string | undefined {
  if (mode === 'ask') return 'all';
  if (mode === 'autonomous') return undefined;
  if (confirm === 'all') return 'all';
  if (confirm === 'before') return `before:${beforeOrd + offset}`;
  return undefined;
}

// ── Mid-run edits ───────────────────────────────────────────────────────────────────────────

export type EditOutcome =
  | { kind: 'applied'; proposalId: string; band: string | null; highRisk: boolean | null; floorAdded: string[] }
  | { kind: 'already-applied'; proposalId: string }
  | { kind: 'answered-gate'; status: string };

/** What a `POST /runs/:id/plan` answer means. `duplicate: true` = this edit was already taken. */
export function editOutcome(r: EditPlanResponse): EditOutcome {
  if ('proposal_id' in r) {
    if (r.duplicate) return { kind: 'already-applied', proposalId: r.proposal_id };
    return {
      kind: 'applied',
      proposalId: r.proposal_id,
      band: r.band,
      highRisk: r.high_risk,
      floorAdded: [...r.floor_added],
    };
  }
  return { kind: 'answered-gate', status: r.status };
}

/** A fresh idempotency key for one edit. */
export function newRequestId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c !== undefined && typeof c.randomUUID === 'function') return c.randomUUID();
  return `edit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Where a run stands for a mid-run plan edit. */
export type PlanEditAvailability =
  | { show: false }
  | { show: true; editable: true }
  | { show: true; editable: false; reason: string };

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

/**
 * Whether the run page offers a mid-run plan edit. Only a planned run (a preset or a user plan,
 * per the daemon's `run_identity`) has a plan to edit, and only while it is live. While the run
 * waits on a human the edit is not offered: at a plan gate the edit would BE the gate's answer,
 * and every gate answer goes through the one gate-decision path (its undo window and `ord`).
 */
export function planEditAvailability(session: { status: string; run_identity?: unknown }): PlanEditAvailability {
  const id = session.run_identity as { kind?: unknown } | undefined;
  const planned = typeof id === 'object' && id !== null && (id.kind === 'preset' || id.kind === 'user_plan');
  if (!planned || TERMINAL.has(session.status)) return { show: false };
  if (session.status === 'awaiting_human') {
    return { show: true, editable: false, reason: 'The run is waiting at a gate: answer the gate first, then add phases.' };
  }
  return { show: true, editable: true };
}

// ── The plan gate (D10 / D11) ───────────────────────────────────────────────────────────────

/** The catalog id of the launch's own deliver step: never authored in a plan edit. */
export const DELIVER_STEP = 'deliver';

/** What the person decides at a `plan_approval` gate, read off `GET /runs/:id/team`. */
export interface PlanGateView {
  gateId: string;
  /** The unit the gate pauses before. */
  ord: number;
  planRev: number;
  band: string;
  highRisk: boolean;
  /** Why the gate opened: `manual_mode`, `high_risk`, `into_high_risk`, `override`. */
  reason: string;
  /** The score behind the band (`path.scored` before the gate); `null` when none was published. */
  score: number | null;
  /** The score's reasons, as the engine wrote them (40-hex commits shortened to 7). */
  reasons: string[];
  /** The phases the floor added to the plan at this rev (`gate.opened.diff.added`). */
  floorAdded: string[];
  /** The held plan's authored phases (catalog ids), for an edit: no `pa-scope`, no deliver step. */
  editSeed: string[];
  /**
   * (studio#617, wicked-core#810) Each {@link editSeed} step's worker pool as the held plan sets it
   * (`plan.proposed.steps[].pool`), aligned with `editSeed`; `null` where the step sets none (it
   * takes its entry's). Optional so a hand-built view reads as "none set".
   */
  editPools?: Array<number | null>;
  /**
   * THE PLAN THIS GATE HOLDS (ship-proof F4): every step of `plan.proposed`, in order — nothing
   * stripped — with the `id` the card shows it under and the `catalog` that says WHAT it is.
   *
   * Distinct from {@link editSeed} on purpose, and the distinction is the defect F4 caught. The
   * edit seed is what the plan EDITOR is filled with, so it strips the two steps an operator cannot
   * author (`pa-scope`, `deliver`) and names them by CATALOG. The gate's consequence line reused it
   * as if it were the plan, and so said "approve runs 6 phases: understand → design → build →
   * review → test → critique" over a plan of `pa-scope → clarify → design → build →
   * adversarial-review → test → review → deliver`: the wrong count, the wrong names, and `deliver`
   * — the only phase with an external side effect — missing from the sentence that gates it.
   *
   * BOTH halves are kept because they answer different questions (codex review of the F4 PR): `id`
   * is what a reader sees on the card, and `catalog` is the identity — whether a step IS the
   * deliver step, and whether a `floorAdded` name (which is a catalog) is already in the plan,
   * cannot be answered from a display name.
   */
  planSteps: PlanGateStep[];
}

/** One step of the plan a gate holds: the name the card shows, and what the step IS. */
export interface PlanGateStep {
  /** The prompt confirms a required addition, even before its detail rows arrive. */
  floor?: true;
  /** A step occupying a required step's natural id is named by its actual role. */
  label?: string;
  /** The step's own id, else its catalog, else `null` — nothing is invented for a nameless step. */
  id: string | null;
  /** The catalog the step instantiates (`deliver`, `understand`, …), or `null`. */
  catalog: string | null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** `str`, but an EMPTY string is an absent value — otherwise `{ id: '', catalog: 'build' }` would
 *  never fall back to its catalog (`?? ` accepts `''`) and the step would end up nameless. */
function nonEmpty(v: unknown): string | null {
  const s = str(v);
  return s === null || s === '' ? null : s;
}

const SHA40 = /\b([0-9a-f]{7})[0-9a-f]{33}\b/g;

function objectField(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/**
 * A restart before the first team event leaves no event history for this plan.
 * Read the engine's pending plan only while its original opening is still held.
 * The committed steps, approval prompt and pending revision have to agree.
 */
export function savedPlanGate(run: SessionView, gate: GateInfo): PlanGateView | null {
  const { session, units } = run;
  const plan = objectField(session.team_plan);
  const pending = objectField(plan?.['pending']);
  const rev = gate.planRev;
  const steps = objectField(pending?.['steps'])?.['steps'];
  const gateId = nonEmpty(pending?.['gate_id']);
  const held = gatePlanOf(gate.prompt);
  if (session.id !== gate.runId || session.status !== 'awaiting_human' || session.unit_ix !== 0 || units[0]?.ord !== gate.ord ||
    objectField(objectField(session)?.['team'])?.['transport'] !== 'none' || gate.lifecycle !== 'open' || gate.gateKind !== 'plan_approval' ||
    !gate.actions?.some(a => a.action === 'approve' && a.intent === 'approve_plan' && a.needsPlanRev === true) ||
    !plan || !pending || !gateId || typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1 ||
    plan['rev'] !== rev || pending['rev'] !== rev || plan['accepted_rev'] !== 0 ||
    !gate.prompt?.startsWith(`Approve plan rev ${rev} before unit ${gate.ord} runs (`) ||
    !held || !Array.isArray(steps) || steps.length === 0 || steps.length !== units.length || held.ids.length !== steps.length ||
    typeof pending['high_risk'] !== 'boolean' || typeof pending['band'] !== 'string' || typeof pending['reason'] !== 'string') return null;
  const floor = pending['floor_added'];
  const reasons = pending['band_why'];
  const isList = (items: unknown): items is string[] => Array.isArray(items) && items.every(v => typeof v === 'string');
  if (!isList(floor) || !isList(reasons) || floor.length !== held.floor.length ||
    floor.some(id => !held.floor.includes(id))) return null;
  const planSteps: PlanGateStep[] = [];
  const editSeed: string[] = [];
  const editPools: Array<number | null> = [];
  for (const [i, unit] of units.entries()) {
    const step = objectField(steps[i]);
    const id = nonEmpty(step?.['id']);
    const catalog = nonEmpty(step?.['catalog']);
    const pool = step?.['pool'];
    if (!id || !catalog || unit.id !== session.id + ':' + id || unit.catalog !== catalog ||
      (unit.status !== 'pending' && unit.status !== 'distributed') || held.ids[i] !== id ||
      (pool != null && (typeof pool !== 'number' || !Number.isInteger(pool) || pool < 1))) return null;
    planSteps.push({ id, catalog });
    if (id !== PA_SCOPE_STEP && catalog !== DELIVER_STEP) {
      editSeed.push(catalog);
      editPools.push(pool ?? null);
    }
  }
  return {
    gateId, ord: gate.ord, planRev: rev, band: pending['band'], highRisk: pending['high_risk'], reason: pending['reason'],
    score: null, reasons: reasons.map(r => r.replace(SHA40, '$1')), floorAdded: floor, editSeed, editPools, planSteps,
  };
}

/**
 * A declined edit is recorded (proposal, optional intent score, refusal) before Core
 * reopens the original plan. The card, editor and step details must use the same
 * history. A diff score or an older untagged score has no proposal id to exclude.
 */
export function planHistoryBefore(rows: readonly TeamRow[], opening: number): { proposals: TeamRow[]; scored: TeamRow | undefined } {
  const before = rows.filter((r) => r.event_id < opening).sort((a, b) => a.event_id - b.event_id);
  const refused = new Set<string>();
  for (const row of before) {
    const id = nonEmpty(row.payload['proposal_id']);
    if (row.event_type === 'wicked.team.plan.refused' && id) refused.add(id);
  }
  const proposals = before.filter((r) => r.event_type === 'wicked.team.plan.proposed'
    && !refused.has(str(r.payload['proposal_id']) ?? ''));
  const scored = before.filter((r) => {
    if (r.event_type !== 'wicked.team.path.scored') return false;
    const source = str(r.payload['score_source']);
    return !source?.startsWith('intent:') || !refused.has(source.slice('intent:'.length));
  }).pop();
  return { proposals, scored };
}

/**
 * The OPEN plan gate of a run: the newest `gate.opened{kind:"plan_approval"}` no `gate.decided`
 * answered. `null` when the run is not waiting on its plan (a unit gate, or nothing open).
 */
export function planGateOf(
  team: RunTeamResponse,
  /** Only the current opening can seed an actionable plan. Text alone is a read-only preview. */
  source?: string | Pick<GateInfo, 'ord' | 'prompt' | 'planRev'>,
): PlanGateView | null {
  const all: TeamRow[] = [...(team.rows ?? []), ...(team.units ?? []).flatMap((u) => u.rows ?? [])]
    .sort((a, b) => a.event_id - b.event_id);
  const decided = new Set(
    all.filter((r) => r.event_type === 'wicked.team.gate.decided').map((r) => str(r.payload['gate_id'])),
  );
  const unresolved = all
    .filter((r) => r.event_type === 'wicked.team.gate.opened' && r.payload['kind'] === 'plan_approval')
    .filter((r) => !decided.has(str(r.payload['gate_id'])));
  const open = unresolved.at(-1);
  if (open === undefined) return null;
  const p = open.payload;
  const { proposals, scored } = planHistoryBefore(all, open.event_id);
  const proposed = proposals[proposals.length - 1];
  const diff = p['diff'] as { added?: unknown } | undefined;
  const reasons = Array.isArray(scored?.payload['reasons'])
    ? (scored.payload['reasons'] as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const proposedSteps = Array.isArray(proposed?.payload['steps'])
    ? (proposed.payload['steps'] as ProposedStep[])
    : [];
  const floorAdded = Array.isArray(diff?.added) ? diff.added.filter((x): x is string => typeof x === 'string') : [];
  // The proposal can predate mandatory checks. Join it to this gate before
  // deriving both the visible rows and the editable seed and pools.
  const gate = typeof source === 'object' ? source : undefined;
  const prompt = typeof source === 'string' ? source : gate?.prompt;
  const plan = gatePlanOf(prompt);
  const base = proposed?.payload['base_rev'];
  const from = objectField(diff)?.['from_rev'];
  const raised = (typeof base === 'number' && typeof from === 'number' && from > base) ||
    all.some(r => r.event_id < open.event_id && (
      (r.event_type === 'wicked.team.plan.accepted' && r.payload['proposal_id'] != null &&
        r.event_id > (proposed?.event_id ?? 0)) ||
      (r.event_type === 'wicked.team.plan.revised' && r.payload['plan_rev'] === p['plan_rev'])));
  const held = raised
    ? raisedPlanSteps(team, all, open, plan, prompt)
    : gateHeldSteps(proposedSteps, floorAdded, plan, prompt, p['plan_rev'], p['ord']);
  if (raised && typeof source !== 'string' && (!held || unresolved.length !== 1 ||
      (gate && gate.planRev !== p['plan_rev']))) return null;
  // A fallback proposal may omit checks. Never arm a draft or decision from it.
  if (gate && (!held?.length || gate.ord !== p['ord'] || !Number.isSafeInteger(p['plan_rev']) ||
      (gate.planRev !== undefined && gate.planRev !== p['plan_rev']))) return null;
  const steps = held ?? proposedSteps;
  const required = new Set(held ? plan?.floor : []);
  const authored = raised && !held ? [] : steps.filter((st) => st.id !== PA_SCOPE_STEP && st.catalog !== DELIVER_STEP && typeof st.catalog === 'string');
  return {
    gateId: str(p['gate_id']) ?? '',
    ord: typeof p['ord'] === 'number' ? p['ord'] : 0,
    planRev: typeof p['plan_rev'] === 'number' ? p['plan_rev'] : 0,
    band: str(p['band']) ?? '',
    highRisk: p['high_risk'] === true,
    reason: str(p['reason']) ?? '',
    score: typeof scored?.payload['score'] === 'number' ? scored.payload['score'] : null,
    reasons: reasons.map((r) => r.replace(SHA40, '$1')),
    floorAdded,
    editSeed: authored.map((st) => st.catalog as string),
    editPools: authored.map((st) => (typeof st.pool === 'number' && Number.isInteger(st.pool) && st.pool >= 1 ? st.pool : null)),
    // Nothing stripped, nothing renamed, NOTHING DROPPED: a step the payload could not name stays
    // in the list as `id: null`, because losing it would make the count disagree with the plan
    // again — which is the whole defect (codex review of the F4 PR, LOW).
    planSteps: steps.map((st) => {
      const catalog = nonEmpty(st.catalog);
      const id = nonEmpty(st.id) ?? catalog;
      return { id, catalog, ...(id && required.has(id) ? { floor: true } : {}),
        ...(id && catalog && id !== catalog && floorAdded.includes(id) ? { label: workflowLabel(catalog) } : {}) };
    }),
  };
}

type ProposedStep = { catalog?: unknown; id?: unknown; pool?: unknown };

type RecordedStep = ProposedStep & { id: string; catalog: string; added_by: 'floor' | 'plan'; instructions?: unknown; late?: boolean };

function recordedSteps(value: unknown): RecordedStep[] | null {
  if (!Array.isArray(value) || new Set(value.map(s => objectField(s)?.['id'])).size !== value.length ||
      value.some(s => !nonEmpty(s?.id) || !nonEmpty(s.catalog) || !['floor', 'plan'].includes(s.added_by) ||
        (s.pool != null && (!Number.isSafeInteger(s.pool) || s.pool < 1)))) return null;
  return value;
}

function matchesStep(s: RecordedStep, other: unknown): boolean {
  const original = objectField(other);
  return s.id === original?.['id'] && s.catalog === original['catalog'] && s.pool === original['pool'] &&
    s.instructions === original['instructions'];
}

/** The held order keeps the completed prefix, even when an added requirement
 * belongs earlier in catalog order. The engine records accepted steps in
 * logical order and lists the additions in the same order. */
function preservesOrder(steps: RecordedStep[], before: RecordedStep[], added: RecordedStep[], ran: number): boolean {
  const ids = new Set(added.map(s => s.id));
  const old = steps.filter(s => !ids.has(s.id));
  const extra = steps.filter(s => ids.has(s.id));
  return old.length === before.length && extra.length === added.length && ran <= old.length &&
    old.every((s, i) => matchesStep(s, before[i]) && s.added_by === before[i]!.added_by) &&
    extra.every((s, i) => matchesStep(s, added[i]) && s.added_by === added[i]!.added_by &&
      steps.indexOf(s) >= ran && (!added[i]!.late || steps[ran + i] === s));
}

function deltaMatches(raw: unknown, additions: RecordedStep[]): boolean {
  const required = additions.filter(s => s.added_by === 'floor');
  return Array.isArray(raw) && required.length === raw.length && required.every((s, i) => raw[i] === s.catalog);
}

function withoutRefusedEdits(
  history: TeamRow[], team: RunTeamResponse, opening: (row: TeamRow, decided: boolean) => boolean,
): TeamRow[] | null {
  // A refused edit leaves the held revision unchanged. Core records this
  // answer first, followed by the edit and its refusal, then opens a new gate.
  // Remove the answered group only when the replacement proves continuity.
  const events: TeamRow[] = [];
  for (const [i, event] of history.entries()) {
    if (event.event_type !== 'wicked.team.plan.refused') {
      events.push(event);
      continue;
    }
    const [old, answer, edit] = events.slice(-3);
    const next = history[i + 1];
    if (old?.event_type !== 'wicked.team.gate.opened' || answer?.event_type !== 'wicked.team.gate.decided' ||
        edit?.event_type !== 'wicked.team.plan.proposed' || next?.event_type !== 'wicked.team.gate.opened' ||
        !opening(old, true)) return null;
    const before = old.payload;
    const after = next.payload;
    const d = answer.payload;
    const proposal = edit.payload;
    const refused = event.payload;
    const id = nonEmpty(proposal['proposal_id']);
    const diff = objectField(before['diff']);
    const fresh = objectField(after['diff']);
    const added = diff?.['added'];
    const kept = fresh?.['added'];
    if (d['by'] !== 'human' || d['decision'] !== 'human_amended' || d['gate_id'] !== before['gate_id'] ||
        d['re'] !== 'gate.opened#' + before['gate_id'] || d['attempt'] !== before['attempt'] ||
        d['ord'] !== before['ord'] || !team.units.some(u => u.ord === d['ord'] && u.rows.includes(answer)) ||
        proposal['kind'] !== 'edit' || proposal['by'] !== 'human' || !Array.isArray(proposal['steps']) ||
        !id || refused['proposal_id'] !== id || refused['by'] !== 'engine' || !nonEmpty(refused['reason']) ||
        history.filter(r => r.payload['proposal_id'] === id).length !== 2 ||
        proposal['base_rev'] !== diff?.['from_rev'] || refused['base_rev'] !== proposal['base_rev'] ||
        !nonEmpty(after['gate_id']) || before['gate_id'] === after['gate_id'] || before['by'] !== 'engine' ||
        ['by', 'ord', 'attempt', 'reviewing_ord', 'plan_rev', 'mode', 'reason', 'band', 'high_risk'].some(k => before[k] !== after[k]) ||
        diff?.['from_rev'] !== fresh?.['from_rev'] || !Array.isArray(added) || !Array.isArray(kept) ||
        added.length !== kept.length || added.some((value, n) => value !== kept[n])) return null;
    events.splice(-3);
  }
  return events;
}

/** Reconcile each accepted revision with its actual proposal and decision.
 * A user edit answers the old opening, then records the amendment and the
 * accepted revision. A PA or member request proposes only the additional steps. */
function raisedPlanSteps(
  team: RunTeamResponse, all: TeamRow[], open: TeamRow,
  plan: ReturnType<typeof gatePlanOf>, prompt: string | undefined,
): ProposedStep[] | null {
  const p = open.payload;
  const ord = p['ord'];
  const rev = p['plan_rev'];
  if (!plan || !team.runId || typeof ord !== 'number' || !Number.isSafeInteger(ord) || ord < 1 ||
      typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 2 || team.planRev !== rev - 1 ||
      !prompt?.startsWith(`Approve plan rev ${rev} before unit ${ord} runs (`) ||
      !prompt.includes(`; band ${p['band']}${p['high_risk'] ? ', high risk' : ''}; `)) return null;

  const history = all.filter(r => r.event_type.startsWith('wicked.team.plan.') ||
    (r.payload['kind'] === 'plan_approval' && r.event_type.startsWith('wicked.team.gate.')));
  if (history.at(-1) !== open || history.some((r, i) => r.payload['run_id'] !== team.runId ||
      !Number.isSafeInteger(r.event_id) || r.event_id <= (history[i - 1]?.event_id ?? 0))) return null;
  const opening = (r: TeamRow, decided: boolean): boolean => {
    const g = r.payload;
    const id = nonEmpty(g['gate_id']);
    const pos = g['ord'];
    return !!id && typeof pos === 'number' && Number.isSafeInteger(pos) && pos >= 1 &&
      (pos === 1 || g['reviewing_ord'] === pos - 1) &&
      team.units.some(u => u.ord === pos && u.rows.includes(r)) &&
      all.filter(e => e.event_type.startsWith('wicked.team.gate.') && e.payload['gate_id'] === id).length === (decided ? 2 : 1);
  };
  if (!opening(open, false)) return null;
  const events = withoutRefusedEdits(history, team, opening);
  if (!events) return null;

  let cursor = 0;
  let previous: TeamRow['payload'] | undefined;
  let running: RecordedStep[] = [];
  let done = 0;
  for (const end of events.filter(r => r.event_type === 'wicked.team.plan.accepted' || r === open)) {
    const span = events.slice(cursor, events.indexOf(end));
    cursor += span.length + 1;
    const a = end.payload;
    // Core can accept the bootstrap scope alone, before the first proposal.
    if (!previous && !span.length && a['plan_rev'] === 1 && a['by'] === 'engine' && a['proposal_id'] === null) {
      const seed = a['steps'];
      if (!Array.isArray(seed) || seed.length !== 1 || seed[0]?.id !== PA_SCOPE_STEP || seed[0]?.catalog !== 'understand') return null;
      previous = a;
      continue;
    }

    const rows = (name: string) => span.filter(e => e.event_type === 'wicked.team.' + name);
    const [prior] = rows('gate.opened');
    const [decision] = rows('gate.decided');
    const [revision] = rows('plan.revised');
    const proposals = rows('plan.proposed');
    const proposal = proposals[0]?.payload;
    const edit = proposals[1];
    const change = revision?.payload;
    const d = decision?.payload;
    const first = prior?.payload;
    const amended = d?.['decision'] === 'human_amended';
    const gate = end === open ? p : first;
    const base = previous?.['plan_rev'] ?? proposal?.['base_rev'];
    const ran = gate ? Number(gate['ord']) - 1 : done;
    const diff = objectField(gate?.['diff']);
    if ((base !== null && (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 1)) ||
        (!previous && Number(base) > 1) || ran < done || !nonEmpty(a['band']) ||
        a['plan_rev'] !== Number(base) + (amended ? 2 : 1) ||
        (proposal && (proposal['base_rev'] !== base || !nonEmpty(proposal['proposal_id']))) ||
        (gate && (diff?.['from_rev'] !== base || gate['plan_rev'] !== Number(base) + 1))) return null;

    if (end !== open && a['by'] === 'human') {
      if (!prior || !first || !decision || !d || !opening(prior, true) ||
          !team.units.some(u => u.ord === d['ord'] && u.rows.includes(decision)) ||
          d['ord'] !== first['ord'] || d['attempt'] !== first['attempt'] || d['by'] !== 'human' || d['gate_id'] !== first['gate_id'] ||
          d['re'] !== 'gate.opened#' + first['gate_id'] || prior.event_id >= decision.event_id ||
          (!amended && (d['decision'] !== 'human_approved' || a['band'] !== first['band'])) ||
          (proposals[0] && proposals[0].event_id >= prior.event_id) ||
          (revision && revision.event_id >= prior.event_id)) return null;
    } else if (prior || decision || (end !== open && (a['by'] !== 'engine' || a['mode'] !== 'auto'))) return null;

    const source = amended ? edit?.payload : proposal;
    if (amended && (!edit || !prior || edit.event_id <= prior.event_id || source?.['by'] !== 'human' ||
        source['kind'] !== 'edit' || source['base_rev'] !== base || !nonEmpty(source['proposal_id']))) return null;
    const floorRaise = change?.['reason'] === 'floor_raised';
    const expectedProposals = (floorRaise ? 0 : 1) + Number(amended);
    if (proposals.length !== expectedProposals || span.length !== proposals.length + (prior ? 2 : 0) + (revision ? 1 : 0) ||
        (end !== open && a['proposal_id'] !== (source?.['proposal_id'] ?? null))) return null;

    if (change) {
      if (!previous || amended || !running.length || change['plan_rev'] !== a['plan_rev'] || change['by'] !== 'engine' ||
          change['from_band'] !== previous['band'] || change['to_band'] !== a['band'] ||
          typeof change['high_risk'] !== 'boolean' || change['high_risk'] !== a['high_risk'] ||
          change['proposal_id'] !== (proposal?.['proposal_id'] ?? null)) return null;
      const additions = recordedSteps(change['added']);
      if (!additions || additions.some(s => typeof s.late !== 'boolean') ||
          (gate && !deltaMatches(diff?.['added'], additions))) return null;
      if (floorRaise) {
        if (additions.some(s => s.added_by !== 'floor')) return null;
      } else {
        const requested = proposal?.['steps'];
        const requestedStep = (s: RecordedStep, other: unknown): boolean => {
          const t = objectField(other);
          return !!t && (t['id'] === '' ? matchesStep(s, { ...t, id: t['catalog'] }) : matchesStep(s, t));
        };
        if (!['pa_added', 'member_request'].includes(str(change['reason']) ?? '') ||
            proposal?.['kind'] !== 'change' || !Array.isArray(requested) || !revision ||
            !proposals[0] || proposals[0].event_id >= revision.event_id ||
            additions.some(s => s.added_by === 'plan' && !requested.some(t => requestedStep(s, t))) ||
            requested.some(t => ![...running, ...additions].some(s => requestedStep(s, t)))) return null;
      }

      if (end === open) {
        const records = [...running, ...additions];
        const cumulative = records.filter(s => s.added_by === 'floor').map(s => s.catalog);
        const delta = additions.filter(s => s.added_by === 'floor').map(s => s.catalog);
        const held = gateHeldSteps(records, cumulative, plan, prompt, rev, ord);
        if (!held || held.length !== records.length || prompt.split('. Floor added: ').length !== (delta.length ? 2 : 1) ||
            (delta.length && !prompt.includes(`. Floor added: ${delta.join(', ')}.`))) return null;
        const ordered = recordedSteps(held);
        if (!ordered || !preservesOrder(ordered, running, additions, ran)) return null;
        const chain = ordered.map(s => s.id + (s.added_by === 'floor' ? ' (floor)' : '')).join(' → ');
        return prompt.includes('): ' + chain + '.') ? ordered : null;
      }
      const logical = recordedSteps(a['steps']);
      if (!logical || ran > running.length) return null;
      const prefix = running.slice(0, ran);
      const priorIds = new Set(prefix.map(s => s.id));
      const ordered = [...prefix.map(s => logical.find(t => t.id === s.id)), ...logical.filter(s => !priorIds.has(s.id))];
      const next = recordedSteps(ordered);
      if (!next || !preservesOrder(next, running, additions, ran)) return null;
      running = next;
    } else {
      const accepted = recordedSteps(a['steps']);
      const proposed = source?.['steps'];
      if (end === open || running.length || !accepted || !accepted.length || ran > accepted.length ||
          !Array.isArray(proposed) || !proposed.length || (gate && !deltaMatches(diff?.['added'], accepted))) return null;
      const original = accepted.filter(s => s.added_by === 'plan');
      if (amended) {
        // An editor can omit the fixed scope/handover and use catalog-only ids.
        const named = original.filter(s => (s.id !== PA_SCOPE_STEP && s.catalog !== DELIVER_STEP) ||
          proposed.some(t => t?.id === s.id));
        if (named.length !== proposed.length || named.some((s, i) => {
          const t = proposed[i];
          return t?.catalog !== s.catalog || (t.id && t.id !== s.id) || (t.pool != null && t.pool !== s.pool);
        })) return null;
      } else if (original.length !== proposed.length || original.some((s, i) => !matchesStep(s, proposed[i]))) return null;
      running = accepted;
    }
    previous = a;
    done = ran;
  }
  return null;
}

/** Join the gate's running order with the authored records. An unresolved
 *  join is useful as a preview only, never as an approval or edit seed. */
function gateHeldSteps(
  proposed: ProposedStep[], floorAdded: readonly string[], plan: ReturnType<typeof gatePlanOf>,
  prompt: string | undefined, rev: unknown, ord: unknown,
): ProposedStep[] | null {
  const header = /^\s*Approve plan rev (\d+)\b(?: before unit (\d+)\b)?/i.exec(prompt ?? '');
  if (header && (Number(header[1]) !== rev || (header[2] && Number(header[2]) !== ord))) return null;
  const byId = new Map<string, ProposedStep>();
  for (const st of proposed) {
    const id = nonEmpty(st.id) ?? nonEmpty(st.catalog);
    if (id === null || byId.has(id) || !nonEmpty(st.catalog)) return null;
    byId.set(id, st);
  }
  // Older gates sometimes name no steps. A missing floor cannot be positioned.
  if (!plan) return floorAdded.length === 0 && !prompt?.includes('→') ? proposed : null;
  const ids = new Set(plan.ids);
  if (!header || ids.size !== plan.ids.length || [...byId.keys()].some((id) => !ids.has(id))) return null;
  const out: ProposedStep[] = [];
  const added = [...floorAdded];
  for (const id of plan.ids) {
    const step = byId.get(id);
    if (!plan.floor.includes(id)) {
      if (!step) return null;
      out.push(step);
      continue;
    }
    // Core reserves <name>-floor or <name>-floor-N when <name> is taken.
    // Require both the explicit marker and a matching catalog in gate.opened.
    const base = id.replace(/-floor(?:-\d+)?$/, '');
    if (base !== id) {
      let expected = base;
      for (let n = 1; expected !== id; n++) {
        if (!ids.has(expected)) return null;
        expected = n === 1 ? `${base}-floor` : `${base}-floor-${n}`;
      }
    }
    const catalog = base === 'parity' ? 'test' : base;
    const index = added.indexOf(catalog);
    if (index < 0 || (step && step.catalog !== catalog)) return null;
    added.splice(index, 1);
    out.push(step ?? { id, catalog });
  }
  return added.length === 0 ? out : null;
}

/** Why the plan gate stopped the run, in words (the gate's `reason`, with its band). */
export function planGateReasonText(v: PlanGateView): string {
  if (v.reason === 'into_high_risk') return `the plan moved into high risk (band ${v.band}): it needs your approval`;
  return pauseReasonText(v.reason === '' ? null : v.reason, v.highRisk ? v.band : null);
}

/** What the floor added and why: a band's floor requires those phases. */
export function floorAddedText(v: PlanGateView): string {
  if (v.floorAdded.length === 0) return 'The floor added nothing to this plan.';
  return `The floor added ${v.floorAdded.join(', ')}: band ${v.band} requires ${v.floorAdded.length === 1 ? 'it' : 'them'}.`;
}

/**
 * A gate prompt with each repeated clause said once: the engine's plan gate prompt reads
 * "(manual mode; band 0-19; manual mode)" — its mode and its reason are both "manual mode".
 */
export function dedupePromptClauses(prompt: string): string {
  return prompt.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
    const seen = new Set<string>();
    const kept = inner.split(';').map((c) => c.trim()).filter((c) => {
      if (c === '' || seen.has(c)) return false;
      seen.add(c);
      return true;
    });
    return `(${kept.join('; ')})`;
  });
}
