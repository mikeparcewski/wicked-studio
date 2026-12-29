import type { BaseSkillPosture, BaseSkillRefusedResponse, LaunchBodyWithDeliver, RosterSeat } from '../api/types.js';
import { ApiError } from '../api/errors.js';
import type { AutoDelivery } from '../api/governanceSwitches.js';
import { chatAdmissionOf } from './chatOpen.js';
import { seatLabel } from './seatNames.js';
import { healthText } from './rowHeadline.js';
import { noCarryingSeatReason, seatCanCarry } from '../components/gateVerdictModel.js';
import { DOMAIN_EXTRACTION_ID } from './requirementsState.js';

/**
 * THE LAUNCH RULES (DES-STUDIO-REBUILD-001 §5.5, slice S7), extracted from ChatInput so every
 * composer refuses the same way: the run page's launch form, the Desk's composer and a session's.
 * Pure: no React, no store.
 */

/** What the launch form's Send needs, all of it read by the caller. */
export interface LaunchSubmitInput {
  problem: string;
  selectedClis: ReadonlySet<string>;
  submitting: boolean;
  /** Build-kind work with several repos attached and no target chosen (F-028). */
  targetRequired: boolean;
  roster: readonly RosterSeat[] | null;
  /** studio#429: a launch on a repository with no steps, preset or workflow — the engine runs it as
   *  ONE neutral unit (no PA scope, no evaluator, no deliver). A designed launch (a repo as context,
   *  D2), so it still sends; the form says what it will be. Absent ⇒ false. */
  planMissing?: boolean;
}

/** studio#429: what a repository launch with nothing that plans the work will run as. */
export const PLAN_MISSING_NOTE =
  'This runs as one step on the repository — no PA scope, no review, no delivery. Pick the steps (or a preset) to have it planned and reviewed.';

/**
 * Whether the launch form may send, and the studio#315 reason when the roster SAYS no selected seat
 * can take the work (benched or not council-eligible). A cold roster or an unknown seat is never a
 * refusal.
 */
export function launchSubmit(input: LaunchSubmitInput): { canSubmit: boolean; noSeatReason: string | null; planNote: string | null } {
  const noSeatReason = noCarryingSeatReason(input.selectedClis, input.roster);
  const planNote = input.planMissing === true ? PLAN_MISSING_NOTE : null;
  const canSubmit = input.problem.trim().length > 0 && input.selectedClis.size > 0 && !input.submitting
    && !input.targetRequired && noSeatReason === null;
  return { canSubmit, noSeatReason, planNote };
}

/** B-C6: the ONE plain line shown when no helper can answer — never the per-helper list, never jargon.
 *  Both the chat dock and the composer read these, so the words never drift. */
export const NO_HELPER_SIGNED_IN = 'No helper is signed in yet.';
export const NO_HELPER_AVAILABLE = 'No helper can answer right now.';
export const NO_HELPER_SET_UP = 'No helper is set up on this daemon yet — add one under Settings.';
/** The link that sits beside a no-helper line (to the Agents page). */
export const SIGN_ONE_IN = 'Sign one in';

/** A refusal in plain words: ONE short line, an optional Sign-one-in link, and the per-helper reasons
 *  kept apart for a disclosure — never put in the line itself. */
export interface HelperRefusal {
  line: string;
  /** Show the "Sign one in" link to the Agents page (signing in could fix it). */
  signIn: boolean;
  /** Per-helper reasons, for an optional disclosure only. */
  reasons: string[];
}

/** A narrowly NEGATIVE reading of a daemon's reason text — the positive phrase "signed in" must never
 *  match (crew#533 now ships a reason like "status command says signed in, but its one live request did
 *  not answer"). Used ONLY as a fallback when a seat carries no structured `auth` field. */
function reasonReadsSignedOut(reason: string): boolean {
  return /sign(?:ed)?\s*out|not\s+(?:logged|signed)\s+in|log\s*in|unauthori[sz]ed|\b401\b/i.test(reason);
}

/**
 * Whether a seat reads as signed out (signing in is the fix). The structured fields decide first —
 * `auth === 'signed_out'` (crew#533), or, on a daemon predating `auth`, `signed_in === false`. A seat
 * whose `auth` is 'unknown' (crew reports this with "Docker isn't running" while the container runtime
 * is down) is NOT signed out. The narrowly-negative text fallback runs only when `auth` is absent
 * altogether (an older daemon with no `signed_in` either).
 */
function seatReadsSignedOut(seat: RosterSeat, reason: string): boolean {
  const auth = (seat as Record<string, unknown>)['auth'];
  if (typeof auth === 'string') return auth === 'signed_out';
  if (seat.signed_in === false) return true;
  if (seat.signed_in === true) return false;
  return reasonReadsSignedOut(reason);
}

/**
 * The Desk's and a session's composer (S7): the message opens (or continues) a chat whose seats are
 * the roster's. When the roster SAYS not one seat can carry it — each benched, not council-eligible,
 * or refused by the daemon's own chat admission for this scope — the composer refuses to send and
 * says so in ONE plain line (studio#315, B-C6): the per-helper reasons never go in the line (they ride
 * a disclosure). A cold (unread) roster is never a refusal; an empty one is.
 * `null`: send.
 */
export function composerSendRefusal(roster: readonly RosterSeat[] | null, scoped: boolean): HelperRefusal | null {
  if (roster === null) return null;
  // A roster the daemon ANSWERED with no seats is an answer, not a cold read (codex on S7).
  if (roster.length === 0) return { line: NO_HELPER_SET_UP, signIn: false, reasons: [] };
  const reasons: string[] = [];
  let allSignedOut = true;
  for (const seat of roster) {
    const admission = chatAdmissionOf(seat, scoped);
    if (admission.ok && seatCanCarry(seat)) return null;
    // `noCarryingSeatReason` already leads with the seat key ("codex: benched …"); strip it so the row
    // reads with the seat's ONE name (`seatLabel`) and never doubles it.
    const reason = !admission.ok
      ? admission.reason ?? 'the daemon would not seat it'
      : (noCarryingSeatReason([seat.key], roster) ?? 'unavailable').replace(new RegExp(`^${seat.key}:\\s*`), '');
    // B-P1 (privacy): a per-helper reason may carry a home path (a macOS, Linux or Windows home folder) — sanitize
    // every reason that reaches the disclosure's DOM, closed or not.
    reasons.push(healthText(`${seatLabel(seat)}: ${reason}`));
    if (!seatReadsSignedOut(seat, reason)) allSignedOut = false;
  }
  // Signing in always goes somewhere useful (the Agents page), so the link rides every no-helper line.
  return { line: allSignedOut ? NO_HELPER_SIGNED_IN : NO_HELPER_AVAILABLE, signIn: true, reasons };
}

/** THE WORKFLOW COMMAND (DES-STUDIO-REBUILD-001 §5.5/§5.7, slice S19a): a workflow is named with a
 *  `/workflow-<key>` FIRST token in the composer, and Enter launches it. These are the ONE shared
 *  rules the launch form and the composer read — the no-repo preflight predicate and the
 *  launch-confirm line's lead — so the two surfaces can never disagree on what is ready. */

/** S19a: the composer refuses to launch a workflow with no repository, and says so. */
export const NO_REPO_REASON = 'Pick the repository this works in';

/** §7.8 preflight (EC43): a code-shaped intent with no repo attached cannot produce reviewable
 *  work. The launch form warns and blocks; the composer refuses the chip the same way. */
export function launchNeedsRepo(codeShaped: boolean, noRepoAttached: boolean): boolean {
  return codeShaped && noRepoAttached;
}

/** The launch-confirm line's lead — from the SAME `canSubmit` that disables Send, so the line and
 *  the button can never disagree ("Send enabled but Not ready to send", F-089 / F-E2E-035). */
/**
 * The gate-posture options in plain words (operator 2026-10-10 / UX audit row 3), shared by the
 * composer's launch strip and the /runs/new form so the two read as one product. The control is
 * labelled "Ask me", so each option finishes that sentence.
 */
export function gatePostureWord(mode: 'before' | 'all' | 'none', beforeOrd: number, autoDeliver: AutoDelivery | false = false): string {
  if (mode === 'before') return beforeOrd === 1 ? 'Before the first step' : `Before step ${beforeOrd}`;
  if (mode === 'all') return 'Before every step';
  if (autoDeliver === false) return 'Never: run straight through';
  if (autoDeliver === 'asks_unless_reviewed') return 'Never, except before sending work no other agent has reviewed';
  return autoDeliver === 'switched_off' || autoDeliver === 'never_asks' ? 'Never (it delivers on its own)' : 'Never';
}

/** The status line's gate words, in the same vocabulary as the options ("asks you before the first step"). */
export function gateSentence(mode: 'before' | 'all' | 'none', beforeOrd: number): string {
  return mode === 'none' ? 'never asks' : `asks you ${gatePostureWord(mode, beforeOrd).toLowerCase()}`;
}

export function readyLead(canSubmit: boolean, noSeatReason: string | null): string {
  return canSubmit
    ? 'Ready to send: '
    : noSeatReason !== null
      ? 'Not ready to send (no seat can take it): '
      : 'Not ready to send: ';
}

/** What a `/workflow-<key>` launch still needs before Enter may send. */
export interface WorkflowLaunchState {
  ready: boolean;
  /** Why it cannot send yet (`null` = ready). */
  reason: string | null;
  /** The one thing missing, when it is the repository. */
  missing: 'repo' | null;
}

/** S19a: the composer's own readiness for a named workflow — a repository to work in, and a roster
 *  that can take it. The repo is the composer's to pick (the form's is in its popover). */
export function workflowLaunchState(
  repoRef: string | null,
  roster: readonly RosterSeat[] | null,
): WorkflowLaunchState {
  if (repoRef === null || repoRef.trim() === '') {
    return { ready: false, reason: NO_REPO_REASON, missing: 'repo' };
  }
  if (roster !== null && roster.length === 0) {
    return { ready: false, reason: 'No helper is set up on this daemon yet — add one under Settings.', missing: null };
  }
  return { ready: true, reason: null, missing: null };
}

/**
 * studio#275: the composer's confirm line for the BASE (discipline) skill the next launch carries,
 * read off `GET /health.baseSkill` — `discipline skill: <name> gen N`, or what a missing skill does
 * under the daemon's policy. `null` (setting off, seam disabled) and ABSENT (an older daemon) say
 * nothing: there is no discipline to disclose.
 */
export function describeBaseSkill(posture: BaseSkillPosture | null | undefined): string | null {
  if (posture === null || posture === undefined) return null;
  if (posture.present) return `discipline skill: ${posture.name} gen ${posture.gen ?? '?'}`;
  return posture.policy === 'require'
    ? `discipline skill: ${posture.name} MISSING — runs will be refused at intake`
    : `discipline skill: ${posture.name} MISSING — runs proceed without it`;
}

/** studio#275: the typed `POST /runs` 422 `base_skill_refused` body, or `null` for any other error. */
export function baseSkillRefusalOf(err: unknown): BaseSkillRefusedResponse | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const b = err.body;
  if (typeof b !== 'object' || b === null) return null;
  const r = b as Partial<BaseSkillRefusedResponse>;
  if (r.code !== 'base_skill_refused' || typeof r.error !== 'string') return null;
  return {
    code: 'base_skill_refused',
    error: r.error,
    baseSkill: r.baseSkill ?? null,
    remedy: typeof r.remedy === 'string' ? r.remedy : '',
  };
}

/**
 * studio#404: a client-minted run id for `POST /runs {sessionId}` — the daemon launches under the id
 * the caller names, so the composer knows the run before the 201 lands and can offer it while a slow
 * POST is outstanding. `null` where the browser has no `crypto.randomUUID` (an insecure origin): the
 * launch then waits for the 201 as before.
 */
export function newLaunchId(): string | null {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return typeof c?.randomUUID === 'function' ? c.randomUUID() : null;
}

/** studio#404: how long a launch POST is outstanding before the composer looks for the run itself. */
export const LAUNCH_PROBE_AFTER_SECS = 5;

/**
 * The one `POST /runs` body a named-workflow launch sends (the launch wizard; formerly the composer's
 * inline strip, whose body this reproduces field for field — tests/launchWizard.test.tsx pins it).
 * Pure: every capability and choice is passed in.
 */
export interface WorkflowLaunchChoices {
  workflowId: string;
  intent: string;
  /** The seats this launch uses (already filtered to the helpers shown, minus the dropped). */
  seats: readonly RosterSeat[];
  repoRef: string | null;
  projectId: string | null;
  /** The gate posture's wire token, resolved by the launch preview (undefined = say nothing). */
  humanConfirm: string | undefined;
  /** null = the workflow runs no code, so no delivery key is sent. */
  deliver: 'pr' | 'none' | null;
  /** The "never ask me" posture on a daemon that keeps a deliver gate. */
  autoDeliverGate: boolean;
  reducedAssurance: boolean;
  skipQeReason: string | null;
  chatId: string | null;
  /** The lead agent the operator chose (a key among `seats`, on a daemon that takes it); null = Random. */
  primary?: string | null;
  /** Power mode for this job (DES-POWER-MODE §2), on a daemon that runs it; null/absent = say nothing (the daemon's
   *  Settings default applies, and an older daemon's strict schema never sees the key). */
  power?: boolean | null;
}

/**
 * J6 S1: a domain model run maps what the words say it covers (crew api-types 0.230.0 `domainScope`, required on that
 * workflow). The launch form replaces it with the phrases and the hash of the scope card it showed; every other start (a
 * composer's `/` pick, an inline start, a retry from its words) sends the words alone and the run derives the scope.
 * Leaves any other body, and one that already carries a scope, as it is.
 */
export function withWordsAsDomainScope<B extends { problem?: string | undefined; workflow?: string | undefined }>(body: B): B {
  const b = body as B & { domainScope?: unknown };
  const words = (body.problem ?? '').trim();
  if (body.workflow === DOMAIN_EXTRACTION_ID && b.domainScope === undefined && words !== '') b.domainScope = { intent: words };
  return body;
}

export function workflowLaunchBody(c: WorkflowLaunchChoices): LaunchBodyWithDeliver {
  const body: LaunchBodyWithDeliver = { problem: c.intent.trim(), workflow: c.workflowId };
  withWordsAsDomainScope(body);
  if (c.reducedAssurance) body.reducedAssurance = true;
  if (c.seats.length > 0) body.clisJson = JSON.stringify(c.seats);
  if (c.repoRef !== null) body.repoRef = c.repoRef;
  if (c.projectId !== null) body.projectId = c.projectId;
  if (c.humanConfirm !== undefined) body.humanConfirm = c.humanConfirm;
  if (c.deliver !== null) body.deliver = c.deliver;
  // F-E2E-030: only the explicitly unattended posture sends the opt-out, and only with a delivery.
  if (body.deliver === 'pr' && c.autoDeliverGate) body.deliverGate = 'auto';
  if (c.skipQeReason !== null && c.skipQeReason.trim() !== '') body.skipQeAcceptance = { reason: c.skipQeReason.trim() };
  if (c.chatId !== null) body.chatId = c.chatId;
  if (c.primary != null && c.seats.some((s) => s.key === c.primary)) body.primary = c.primary;
  if (c.power != null) (body as LaunchBodyWithDeliver & { power?: boolean }).power = c.power;
  return body;
}

/**
 * (studio#1239, crew ≥ 0.9.0; `no_independent_judge` from api-types 0.217.0) `POST /runs` → 201 `assuranceNotice`: the
 * run started under full assurance with no seat that can judge another's work, so it will hold at a gate that needs a
 * judge. `retryWith` is the explicit relaunch: merged into the launch body, it starts a new run linked to this one in
 * reduced assurance. Crew never applies it itself.
 */
export interface LaunchAssuranceNotice {
  code: string;
  message: string;
  seats: string[];
  retryWith: { retryOf: string; reducedAssurance: true };
}

/** The launch answer's `assuranceNotice`, when it is whole (its message and its relaunch), else `null`. */
export function assuranceNoticeOf(answer: unknown): LaunchAssuranceNotice | null {
  const n = typeof answer === 'object' && answer !== null ? (answer as { assuranceNotice?: unknown }).assuranceNotice : undefined;
  if (typeof n !== 'object' || n === null) return null;
  const o = n as Record<string, unknown>;
  const retry = o['retryWith'] as Record<string, unknown> | null | undefined;
  if (typeof o['message'] !== 'string' || o['message'].trim() === '' || typeof retry !== 'object' || retry === null
    || typeof retry['retryOf'] !== 'string' || retry['reducedAssurance'] !== true) return null;
  return {
    code: typeof o['code'] === 'string' ? o['code'] : '',
    message: o['message'].trim(),
    seats: Array.isArray(o['seats']) ? o['seats'].filter((x): x is string => typeof x === 'string') : [],
    retryWith: { retryOf: retry['retryOf'], reducedAssurance: true },
  };
}

/** The relaunch an assurance notice offers: the same body, merged with its `retryWith`, in a run of its own: no chat
 *  binding (the first run keeps its chat) and not the first launch's client-minted `sessionId` (the composer's, studio#404),
 *  which crew would refuse as the first run's id. */
export function reducedRelaunchBody(body: LaunchBodyWithDeliver, notice: LaunchAssuranceNotice): LaunchBodyWithDeliver {
  const { chatId: _chat, sessionId: _id, ...rest } = body as LaunchBodyWithDeliver & { chatId?: string; sessionId?: string };
  void _chat;
  void _id;
  return { ...rest, ...notice.retryWith } as LaunchBodyWithDeliver;
}

/**
 * The lead agent a launch sends (DES-TEAMING-002 §8.1): the operator's pick when the daemon takes
 * `primary` and the pick is still one of the launch's seats, else null (Random — the engine picks).
 */
export function launchLead(lead: string | null, seats: readonly RosterSeat[], capable: boolean): string | null {
  if (!capable || lead === null) return null;
  return seats.some((s) => s.key === lead) ? lead : null;
}
