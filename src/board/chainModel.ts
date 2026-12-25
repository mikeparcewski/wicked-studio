import { executingOrd } from '../api/run-state.js';
import type { SessionView } from '../api/types.js';
import type { TeamRow } from '../api/teamPlan.js';
import type { TeamFold } from '../store/teamPlan.js';

/**
 * THE CHAIN (DES-STUDIO-REBUILD-001 §5.2, slice S6a): a run's plan as one line of steps, each a
 * block (research, plan, build, …) with a state. Pure: the session renders what this returns.
 *
 *  - A team run's chain is the team-plan fold (`store/teamPlan.ts`): the latest accepted plan's
 *    steps (or, before any is accepted, the proposed plan, marked so), grown by later revisions,
 *    with each step's state from `step.claimed` / `step.completed` / `step.reviewed` in event order.
 *  - A run that is not a team run (`teamed: false`: free text, a registered def) renders from its
 *    units, as the run page's timeline does.
 *  - A team run with no team transport says so, with the engine's reason (§8.12), never silently.
 *  - "checked" is never derived here. It needs the acceptance read's per-step `check_state` (WT);
 *    until a step carries one, the most a step can be is "done".
 */

export type Block =
  | 'research' | 'brainstorm' | 'plan' | 'build' | 'write' | 'test' | 'review' | 'walkthrough'
  | 'deliver' | 'yours' | 'tool';

export type ChainStepState = 'todo' | 'running' | 'done' | 'checked' | 'failed' | 'replaced' | 'struck';

export interface ChainStep {
  id: string;
  catalog: string;
  block: Block;
  label: string;
  state: ChainStepState;
  addedBy: 'pa' | 'floor' | 'human' | 'policy';
  reason?: string;
  late?: boolean;
  /** Only from `/acceptance` (WT). Absent ⇒ the step is never "checked". */
  checkState?: string;
}

export interface ChainModel {
  source: 'team' | 'units';
  steps: ChainStep[];
  /** No plan accepted yet: these are the proposed steps. */
  proposed: boolean;
  /** "Team transport unavailable: <reason>" for a team run with no transport; else null. */
  transportLine: string | null;
  done: number;
  total: number;
  /** `null` until a step carries `check_state` (never, before WT). */
  checked: number | null;
  /** A team run's plan proposal NEWER than its accepted plan (the plan gate's question), labelled
   *  in the same words as the chain, so the proposal card and the line agree (studio#442). */
  pending?: ChainStep[];
}

// ── The block table (catalog ids at wicked-core src/catalog.rs) ────────────────────────────

const BLOCKS: Record<string, Block> = {
  understand: 'research',
  test_plan: 'plan', design: 'plan', architecture: 'plan',
  build: 'build',
  produce: 'write',
  test: 'test', domain_coverage: 'test',
  review: 'review', critique: 'review', security_review: 'review',
  walkthrough_review: 'walkthrough',
  deliver: 'deliver',
};

/** A catalog id → its block. `run` owned by the operator is "yours"; anything unknown is a tool step. */
export function blockOf(catalog: string, ownedBy?: string | null): Block {
  if (catalog === 'run') return ownedBy === 'operator' ? 'yours' : 'tool';
  return BLOCKS[catalog] ?? 'tool';
}

const BLOCK_LABEL: Record<Exclude<Block, 'tool'>, string> = {
  research: 'Research', brainstorm: 'Brainstorm', plan: 'Plan', build: 'Build', write: 'Write',
  test: 'Test', review: 'Review', walkthrough: 'Walkthrough', deliver: 'Deliver', yours: 'Yours',
};

function humanize(id: string): string {
  const s = id.replace(/[-_]+/g, ' ').trim();
  return s === '' ? 'Step' : s[0]!.toUpperCase() + s.slice(1);
}

/**
 * A step's ONE word (studio#442): the chain, the status sentence and the proposal card all read
 * it, so the same step is never "Pa scope" in one place and "Research" in another. Keyed by the
 * step id (the engine's phase id: a team plan step's `id`, a unit's `<phase> — …` head). An id not
 * listed falls back to its block's word; a tool step to the catalog's label, else its id in words.
 */
export const STEP_WORD: Readonly<Record<string, string>> = {
  'pa-scope': 'Scope', scope: 'Scope', clarify: 'Clarify',
  design: 'Plan', plan: 'Plan', architecture: 'Plan', 'test-plan': 'Test plan', test_plan: 'Test plan',
  // (J4 0.16.6) core's bug-fix phases by their own names: reproduce read "Plan" and triage "Research" (their catalog blocks).
  triage: 'Triage', reproduce: 'Reproduce',
  build: 'Build', implement: 'Build', fix: 'Fix', produce: 'Write',
  'adversarial-review': 'Challenge', critique: 'Review', review: 'Review', 'code-review': 'Review',
  'security-review': 'Security check', security_review: 'Security check',
  test: 'Test', verify: 'Check', domain_coverage: 'Coverage',
  walkthrough: 'Walkthrough', walkthrough_review: 'Walkthrough',
  deliver: 'Deliver', understand: 'Research', research: 'Research', recon: 'Research',
};

/** A step's label: its id's word, else its block's word; a tool step is labelled from the catalog,
 *  else by its own id. */
function labelOf(block: Block, id: string, catalog: string, catalogLabels: Record<string, string>): string {
  const word = STEP_WORD[id.toLowerCase()];
  if (word !== undefined) return word;
  if (block !== 'tool') return BLOCK_LABEL[block];
  return catalogLabels[catalog] ?? humanize(id || catalog);
}

/** A step id (a plan gate prompt's arrow list) named as the chain names it: its id's word, else
 *  its catalog block's word, else the id in words. */
export function stepLabelOf(id: string, catalogLabels: Record<string, string> = {}): string {
  return labelOf(blockOf(id), id, id, catalogLabels);
}

/** A plan step named from the engine's `{id, catalog}` pair by the chain's own rule — the id's word,
 *  else the CATALOG's block word, else the id in words — for a caller that holds plan steps rather
 *  than chain steps (studio#574: the plan editor's rows). The same step then reads the same in the
 *  proposal sentence, the chain line and the editor list. */
export function planStepLabel(id: string | null, catalog: string | null, catalogLabels: Record<string, string> = {}): string {
  const cat = catalog ?? id ?? '';
  return labelOf(blockOf(cat), id ?? cat, cat, catalogLabels);
}

/** Two steps of one run never share a label (studio#442: "Research, Research", "Review, Review").
 *  A repeated label falls back to each step's own id in words; if that still repeats, it is
 *  numbered in plan order ("Review 2"). Mutates and returns `steps`. */
export function distinctLabels<T extends { id: string; label: string }>(steps: T[]): T[] {
  const count = (xs: readonly T[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x.label, (m.get(x.label) ?? 0) + 1);
    return m;
  };
  const first = count(steps);
  for (const s of steps) if ((first.get(s.label) ?? 0) > 1) s.label = humanize(s.id);
  const second = count(steps);
  const seen = new Map<string, number>();
  for (const s of steps) {
    if ((second.get(s.label) ?? 0) <= 1) continue;
    const n = (seen.get(s.label) ?? 0) + 1;
    seen.set(s.label, n);
    if (n > 1) s.label = `${s.label} ${n}`;
  }
  return steps;
}

// ── From the team fold ─────────────────────────────────────────────────────────────────────

interface PlanStepWire {
  catalog?: unknown;
  id?: unknown;
  owner?: unknown;
  owned_by?: unknown;
  added_by?: unknown;
  floor_reason?: unknown;
  late?: unknown;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

function stepsOf(payload: Record<string, unknown>, key: 'steps' | 'added'): PlanStepWire[] {
  const v = payload[key];
  return Array.isArray(v) ? (v.filter((x) => typeof x === 'object' && x !== null) as PlanStepWire[]) : [];
}

export interface ChainOptions {
  /** The run was launched from the operator's own plan (`run_identity.kind === 'user_plan'`). */
  userPlan?: boolean;
  /** `GET /catalog` labels for ids the block table does not know. */
  catalogLabels?: Record<string, string>;
}

function toStep(w: PlanStepWire, opts: ChainOptions, late: boolean, revisedBy: string | null): ChainStep | null {
  const catalog = str(w.catalog);
  if (catalog === null) return null;
  const id = str(w.id) ?? catalog;
  const block = blockOf(catalog, str(w.owned_by) ?? str(w.owner));
  const floor = w.added_by === 'floor';
  const addedBy: ChainStep['addedBy'] = floor ? 'floor'
    : revisedBy !== null ? 'pa'
      : opts.userPlan === true ? 'human' : 'pa';
  const step: ChainStep = {
    id, catalog, block, label: labelOf(block, id, catalog, opts.catalogLabels ?? {}), state: 'todo', addedBy,
  };
  const reason = str(w.floor_reason);
  if (reason !== null) step.reason = reason;
  if (late || w.late === true) step.late = true;
  return step;
}

function counts(steps: readonly ChainStep[]): { done: number; total: number; checked: number | null } {
  const live = steps.filter((s) => s.state !== 'struck' && s.state !== 'replaced');
  const withCheck = live.filter((s) => s.checkState !== undefined);
  return {
    done: live.filter((s) => s.state === 'done' || s.state === 'checked').length,
    total: live.length,
    checked: withCheck.length === 0 ? null : live.filter((s) => s.state === 'checked').length,
  };
}

export function transportLineOf(transport: string | null, reason: string | null): string | null {
  if (transport !== 'none' && transport !== 'unavailable') return null;
  const why = reason ?? (transport === 'unavailable' ? 'this daemon has no team bus' : 'no reason given');
  return `Team transport unavailable: ${why}`;
}

export function chainFromTeam(fold: TeamFold, opts: ChainOptions = {}): ChainModel {
  const rows = fold.rows;
  let accepted: TeamRow | null = null;
  let proposed: TeamRow | null = null;
  for (const r of rows) {
    if (r.event_type === 'wicked.team.plan.accepted') {
      const rev = Number(r.payload.plan_rev ?? 0);
      if (accepted === null || rev >= Number(accepted.payload.plan_rev ?? 0)) accepted = r;
    } else if (r.event_type === 'wicked.team.plan.proposed') {
      proposed = r;
    }
  }
  const base = accepted ?? proposed;
  // A proposal that came after the accepted plan (manual mode's rev 2 at its plan gate).
  const newer = accepted !== null && proposed !== null && proposed.event_id > accepted.event_id ? proposed : null;
  const steps: ChainStep[] = [];
  const byId = new Map<string, ChainStep>();
  const add = (s: ChainStep | null): void => {
    if (s === null || byId.has(s.id)) return;
    byId.set(s.id, s);
    steps.push(s);
  };

  // Which step ids a revision added (so the accepted plan that carries them marks them late/PA).
  const revisedIds = new Map<string, string>();
  for (const r of rows) {
    if (r.event_type !== 'wicked.team.plan.revised') continue;
    const why = str(r.payload.reason) ?? 'pa_added';
    for (const w of stepsOf(r.payload, 'added')) {
      const id = str(w.id) ?? str(w.catalog);
      if (id !== null && !revisedIds.has(id)) revisedIds.set(id, why);
    }
  }

  if (base !== null) {
    for (const w of stepsOf(base.payload, 'steps')) {
      const id = str(w.id) ?? str(w.catalog) ?? '';
      const why = revisedIds.get(id) ?? null;
      add(toStep(w, opts, why !== null, why));
    }
  }
  // A revision newer than the accepted plan: its steps are on the way in.
  const acceptedRev = accepted === null ? -1 : Number(accepted.payload.plan_rev ?? 0);
  for (const r of rows) {
    if (r.event_type !== 'wicked.team.plan.revised' || Number(r.payload.plan_rev ?? 0) <= acceptedRev) continue;
    for (const w of stepsOf(r.payload, 'added')) add(toStep(w, opts, true, str(r.payload.reason) ?? 'pa_added'));
  }

  // Step states, in event order.
  for (const r of rows) {
    const id = str(r.payload.step_id);
    const s = id === null ? undefined : byId.get(id);
    if (s === undefined) continue;
    switch (r.event_type) {
      case 'wicked.team.step.claimed':
        if (s.state === 'todo' || s.state === 'failed') s.state = 'running';
        break;
      case 'wicked.team.step.completed':
        s.state = r.payload.status === 'ok' ? 'done' : 'failed';
        break;
      case 'wicked.team.step.reviewed':
        if (r.payload.verdict === 'rejected') s.state = 'running';
        break;
      default:
        break;
    }
  }

  const pending = newer === null ? null
    : distinctLabels(stepsOf(newer.payload, 'steps').map((w) => toStep(w, opts, false, null)).filter((x): x is ChainStep => x !== null));
  // The line shows what the plan gate asks about: the proposal's steps the accepted plan does not
  // have yet follow it, not started — so the line and the proposal card list the same steps.
  for (const p of pending ?? []) add({ ...p });
  distinctLabels(steps);
  if (pending !== null) for (const p of pending) p.label = byId.get(p.id)?.label ?? p.label;
  const snap = fold.snapshot;
  return {
    source: 'team',
    steps,
    ...(pending !== null && pending.length > 0 ? { pending } : {}),
    proposed: accepted === null && proposed !== null,
    transportLine: snap === null ? null : transportLineOf(snap.transport, snap.reason),
    ...counts(steps),
  };
}

// ── From the units (a run that is not a team run) ──────────────────────────────────────────

const STAGE_CATALOG: Record<string, string> = { recon: 'understand', build: 'build', review: 'review', test: 'test' };

/** A unit's phase id: the head of its description (`<phase> — <problem> ||| …`, crew's unit
 *  naming), else a plain `phase_ref`. Never the description itself (studio#440): that is the
 *  engine's instruction, with the problem, phase prompts and local paths in it. */
export function unitPhaseId(u: { description?: string | null; phase_ref?: string | null }): string | null {
  const head = /^([A-Za-z0-9_-]+) — /.exec(u.description ?? '')?.[1];
  if (head !== undefined) return head;
  const ref = u.phase_ref ?? null;
  return ref !== null && /^[A-Za-z0-9_-]+$/.test(ref) ? ref : null;
}

/** A step's plain name off its unit: the chain's word for its phase, else the stage ("Build", "Test plan"). */
export function unitStepName(u: SessionView['units'][number]): string {
  const phase = unitPhaseId(u);
  return (phase !== null ? STEP_WORD[phase.toLowerCase()] : undefined) ?? (phase ?? u.stage).replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function chainFromUnits(view: SessionView, opts: ChainOptions = {}): ChainModel {
  // `distributed` means routed, not running: every unit is routed before any runs. The one unit
  // working is the one under the cursor while the run executes (api/run-state.ts).
  const running = executingOrd(view.session, view.units);
  const sorted = [...view.units].sort((a, b) => a.ord - b.ord);
  const phases = sorted.map((u) => unitPhaseId(u));
  const steps: ChainStep[] = sorted.map((u, i) => {
    const phase = phases[i] ?? null;
    const ref = u.phase_ref ?? null;
    // The block: the phase id when it is a catalog id, else a catalog `phase_ref`, else the stage.
    const catalog = phase !== null && BLOCKS[phase] !== undefined ? phase
      : ref !== null && BLOCKS[ref] !== undefined ? ref
        : STAGE_CATALOG[u.stage] ?? 'run';
    const block = blockOf(catalog);
    const state: ChainStepState = u.status === 'done' ? 'done'
      : u.status === 'rejected' ? 'failed'
        : u.ord === running ? 'running' : 'todo';
    return {
      id: `u${u.ord}`, catalog, block,
      label: labelOf(block, phase ?? catalog, catalog, opts.catalogLabels ?? {}),
      state, addedBy: 'pa' as const,
    };
  });
  // Told apart by phase id (the step's own name), never by the `u<ord>` key.
  const named = distinctLabels(steps.map((s, i) => ({ id: phases[i] ?? s.catalog, label: s.label })));
  steps.forEach((s, i) => { s.label = named[i]!.label; });
  return { source: 'units', steps, proposed: false, transportLine: null, ...counts(steps) };
}

/** The step a live run is on: the running one, else (waiting, or between steps) the first step not yet finished: a
 *  step waiting on you at its gate is not "done", and the next one is not "now". The session's "Step x of y" and the
 *  Desk's and a project's In progress rows read this one rule (studio#1440). Pure. */
export function stepNow(chain: ChainModel): ChainStep | undefined {
  return chain.steps.find((step) => step.state === 'running')
    ?? chain.steps.find((step) => !['done', 'checked', 'replaced', 'struck'].includes(step.state));
}

/**
 * Where a live run is, from its units alone (the Desk's and a project's In progress rows, studio#1440): the step
 * {@link stepNow} names on the chain its session draws. A plain run's chain is one step per unit
 * ({@link chainFromUnits}); a team run's (`team_run` units) is its plan, one step per phase, which may hold several
 * units, so its units are grouped by phase id in plan order. `unit`: the one the step is on (the cursor's, else its
 * first unfinished). Pure.
 */
export function runStepPosition(view: Pick<SessionView, 'session' | 'units'>): { at: number; total: number; unit: SessionView['units'][number] | undefined } {
  const sorted = [...(view.units ?? [])].sort((a, b) => a.ord - b.ord);
  const cursor = executingOrd(view.session, sorted);
  const team = sorted.some((u) => (u as { team_run?: boolean }).team_run === true);
  const groups: Array<SessionView['units'][number][]> = [];
  const byKey = new Map<string, SessionView['units'][number][]>();
  for (const [i, u] of sorted.entries()) {
    // A plain run: one step per unit, whatever its ord says (chainFromUnits keeps every unit).
    const key = team ? (unitPhaseId(u) ?? `#${i}`) : `#${i}`;
    const g = byKey.get(key);
    if (g !== undefined) { g.push(u); continue; }
    const fresh = [u];
    byKey.set(key, fresh);
    groups.push(fresh);
  }
  const finished = (g: SessionView['units'][number][]): boolean => g.every((u) => u.status === 'done');
  const now = groups.findIndex((g) => g.some((u) => u.ord === cursor));
  const i = now >= 0 ? now : groups.findIndex((g) => !finished(g));
  if (i < 0) return { at: groups.length, total: groups.length, unit: undefined };
  const g = groups[i]!;
  return { at: i + 1, total: groups.length, unit: g.find((u) => u.ord === cursor) ?? g.find((u) => u.status !== 'done') };
}

/** Run clarity: the chain step a unit ran as — on a units chain the step is `u<ord>`; on a team chain
 *  it is the step whose id is the unit's phase id (a team step may itself be NAMED `u2`, so the `u<ord>`
 *  key is never read there — codex). `undefined` when the chain has no step for that unit. Pure. */
export function stepAtOrd(c: ChainModel, units: readonly SessionView['units'][number][], ord: number): ChainStep | undefined {
  if (c.source === 'units') return c.steps.find((s) => s.id === `u${ord}`);
  const u = units.find((x) => x.ord === ord);
  const phase = u === undefined ? null : unitPhaseId(u);
  return phase === null ? undefined : c.steps.find((s) => s.id === phase);
}

/** The unit the run is on — under the cursor while it executes or waits at that unit's gate — when that
 *  unit has not finished; `null` otherwise. The thread's "Working on …" line reads the same cursor
 *  (`executingOrd`), so the chain and the thread name the same step. */
export function cursorUnit(view: Pick<SessionView, 'session' | 'units'>): SessionView['units'][number] | null {
  const status = view.session.status;
  if (status !== 'executing' && status !== 'awaiting_human') return null;
  const ordered = [...view.units].sort((a, b) => a.ord - b.ord);
  const u = ordered[view.session.unit_ix];
  return u === undefined || u.status === 'done' ? null : u;
}

/** studio#445: a team step whose unit the run reports `done` is done, whether or not a
 *  `step.completed` row reached the bus (the deliver Tool unit emits none). Matched by phase id.
 *  And the other way (rig 0.15.8): the bus says a step completed as soon as its worker finishes, but the
 *  engine then runs the step's checks — the unit is still under the cursor, not done. That step is the
 *  one in hand, never "done" with the next step "now" (the thread said "Working on Verify" meanwhile). */
function withUnitStates(c: ChainModel, view: Pick<SessionView, 'session' | 'units'>): ChainModel {
  if (c.proposed) return c;
  const done = new Set<string>();
  for (const u of view.units) {
    const phase = unitPhaseId(u);
    if (u.status === 'done' && phase !== null) done.add(phase);
  }
  const cursor = cursorUnit(view);
  const inHand = cursor === null ? null : unitPhaseId(cursor);
  if (done.size === 0 && inHand === null) return c;
  let changed = false;
  const executing = view.session.status === 'executing';
  const steps = c.steps.map((s) => {
    // The step in hand is never done (another unit of the same phase finishing does not make it so), and
    // while the run executes it is the one running even when the bus has not said "claimed" (a Tool unit
    // such as deliver never does). At a gate the unit may not have started: a todo step stays todo there.
    if (s.id === inHand) {
      if (s.state === 'done' || s.state === 'checked' || (executing && s.state === 'todo')) { changed = true; return { ...s, state: 'running' as const }; }
      return s;
    }
    if ((s.state === 'todo' || s.state === 'running') && done.has(s.id)) { changed = true; return { ...s, state: 'done' as const }; }
    return s;
  });
  return changed ? { ...c, steps, ...counts(steps) } : c;
}

/** The run's chain: the team fold when the route says it is a team run, else its units. */
export function chainOf(view: SessionView, fold: TeamFold | null, opts: ChainOptions = {}): ChainModel {
  if (fold !== null && fold.snapshot !== null && fold.snapshot.teamed) {
    const c = chainFromTeam(fold, opts);
    // A team run whose plan has not reached the bus yet still shows its units, never an empty line.
    return c.steps.length === 0 && c.transportLine === null && view.units.length > 0 ? chainFromUnits(view, opts) : withUnitStates(c, view);
  }
  if (fold !== null && fold.snapshot === null && fold.rows.length > 0) return withUnitStates(chainFromTeam(fold, opts), view);
  return chainFromUnits(view, opts);
}

/**
 * A plan gate's own plan (studio#470), parsed from core's `gate_prompt`
 * (`Approve plan rev N before unit K runs (…): a → b (floor) → c. Floor added: b`): the step ids the
 * run will run, in order, and which the floor added. The PA's proposal on the team bus predates the
 * floor fill, so this — what Go approves — is the source of WHICH steps; the chain's words name them.
 * `null` when the prompt carries no step list.
 */
export function gatePlanOf(prompt: string | undefined): { ids: string[]; floor: string[] } | null {
  // Earlier prompts list the same ordered steps without the parenthesized mode.
  const list = /\):\s*(.+)$/s.exec(prompt ?? '')?.[1]
    ?? /^\s*Approve plan rev \d+ before unit \d+ runs:\s*(.+→.+)$/is.exec(prompt ?? '')?.[1];
  if (list === undefined) return null;
  const raw = list.split('→').map((x) => x.trim()).filter((x) => x !== '');
  if (raw.length === 0) return null;
  // The last step carries the prompt's trailing sentences (". Floor added: …", ". Floor override: …").
  raw[raw.length - 1] = raw[raw.length - 1]!.split(/[.;]\s/)[0]!.replace(/[.;]$/, '').trim();
  const ids: string[] = [];
  const floor: string[] = [];
  for (const r of raw) {
    const m = /^(.*?)\s*\(floor\)$/.exec(r);
    const id = (m === null ? r : m[1]!).trim();
    if (id === '') continue;
    ids.push(id);
    if (m !== null) floor.push(id);
  }
  return ids.length === 0 ? null : { ids, floor };
}

/** The steps of a gate's plan, labelled by the chain's own rule (its id's word, distinct), keeping
 *  what the chain already knows about a step (its state, its origin). */
function gatePlanSteps(plan: { ids: string[]; floor: string[] }, known: readonly ChainStep[], opts: ChainOptions): ChainStep[] {
  const byId = new Map(known.map((s) => [s.id, s]));
  const steps = plan.ids.map((id): ChainStep => {
    const had = byId.get(id);
    const floor = plan.floor.includes(id);
    if (had !== undefined) return { ...had, ...(floor ? { addedBy: 'floor' as const } : {}) };
    const block = blockOf(id);
    return { id, catalog: id, block, label: '', state: 'todo', addedBy: floor ? 'floor' : opts.userPlan === true ? 'human' : 'pa' };
  });
  for (const s of steps) s.label = labelOf(s.block, s.id, s.catalog, opts.catalogLabels ?? {});
  return distinctLabels(steps);
}

/**
 * A proposed team chain shown as the plan gate asks it (studio#470): while no plan is accepted,
 * the line lists the gate's steps — floor additions included, marked as the floor's — so the
 * proposal, the line and "N of M" agree before Go and after it. An accepted plan is the run's own
 * and is returned as it is.
 */
export function withGatePlan(c: ChainModel, prompt: string | undefined, opts: ChainOptions = {}): ChainModel {
  const pendingOpen = c.pending !== undefined && c.pending.length > 0;
  if (c.source !== 'team' || !(c.proposed || pendingOpen)) return c;
  const plan = gatePlanOf(prompt);
  if (plan === null) return c;
  const planned = gatePlanSteps(plan, c.steps, opts);
  if (c.proposed) return { ...c, steps: planned, ...counts(planned) };
  // A newer plan over an accepted one (manual mode's rev 2 at its gate, codex on #486). Only when the
  // prompt carries every step of the bus's pending plan — an older prompt never overrides a newer
  // proposal. The accepted line is not reordered: the gate's added steps (the floor's) are put in
  // after the step they follow, and `pending` is the gate's plan with each step's real state.
  const pendingIds = (c.pending ?? []).map((p) => p.id);
  const pendingSet = new Set(pendingIds);
  const inPrompt = plan.ids.filter((id) => pendingSet.has(id));
  // Every pending step, in the same order (codex r3: same ids in an older order is a stale prompt).
  if (inPrompt.length !== pendingIds.length || inPrompt.some((id, i) => id !== pendingIds[i])) return c;
  const steps = c.steps.map((s) => (plan.floor.includes(s.id) ? { ...s, addedBy: 'floor' as const } : s));
  plan.ids.forEach((id, i) => {
    if (steps.some((s) => s.id === id)) return;
    const prev = plan.ids.slice(0, i).reverse().find((p) => steps.some((s) => s.id === p));
    const at = prev === undefined ? 0 : steps.findIndex((s) => s.id === prev) + 1;
    steps.splice(at, 0, planned[i]!);
  });
  // rig 0.15.8: every step of the gate's plan goes by the gate plan's word, so the line, the proposal card and
  // the plan editor name it alike ("Reproduce", never "Plan" in the line beside "Reproduce" on the card).
  const word = new Map(planned.map((p) => [p.id, p.label] as const));
  const named = steps.map((s) => (word.has(s.id) && word.get(s.id) !== s.label ? { ...s, label: word.get(s.id)! } : s));
  return { ...c, steps: named, pending: planned, ...counts(named) };
}

/** A gate plan's step labels, in the chain's words (the proposal card's list). */
export function gatePlanLabels(prompt: string | undefined, known: readonly ChainStep[] = []): { labels: string[]; floor: string[] } | null {
  const plan = gatePlanOf(prompt);
  if (plan === null) return null;
  const steps = gatePlanSteps(plan, known, {});
  return { labels: steps.map((s) => s.label), floor: steps.filter((s) => plan.floor.includes(s.id)).map((s) => s.label) };
}

/** "2 of 5 done" — and "· 1 checked" only once a step carries `check_state`; "· nothing checked" when nothingChecked. */
export function chainSentence(c: ChainModel, nothingChecked = false): string {
  if (c.total === 0) return c.transportLine ?? 'No steps yet';
  const base = c.proposed ? `${c.total} steps proposed` : `${c.done} of ${c.total} done`;
  if (c.checked !== null) return `${base} · ${c.checked} checked`;
  if (nothingChecked) return `${base} · nothing checked`;
  return base;
}
