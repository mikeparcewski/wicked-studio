import { gateInstance } from './gateContract.js';
import { executingOrd } from '../api/run-state.js';
import { retryLine, type StepRetry } from './stepRetry.js';
import type { CoreEvent, SessionView, WorkUnit } from '../api/types.js';
import { deliverUnit, deliveryOf, hasDeliveredRef, isPrUrl, prNumberOf, resolveDelivery } from '../components/delivery.js';
import { deliverRefusalOf, deliverTargetOf, isDeliverGate } from '../components/gateMoveModel.js';
import type { OpenGate } from '../store/gates.js';
import { askTurnSystemStatus, notAnsweredSentence } from './systemStatus.js';
import type { GateActionState } from './gateActions.js';
import { gatePlanLabels, stepAtOrd, type ChainModel } from './chainModel.js';
import { isAskTurnRun } from './askTurn.js';
import { isHeldRun } from './heldRuns.js';
import { deliveryTargetIssue, plainDeliverSentence, repoNameOf } from './deskWords.js';
import type { AskProposal } from './askThread.js';
import { isOver } from './jobState.js';
import { unsavedWord } from './unsavedRun.js';

/**
 * THE PROPOSAL CARD (DES-STUDIO-REBUILD-001 §3 scenes 07/08/24/42, slice S6b). Pure.
 *
 * A session proposes in one sentence and asks once: the plan ("Here's the plan: Research → Build →
 * Test → Review. Go?") and the hand-over ("Ready to deliver"). The card then becomes its own
 * progress, then its receipt — one card, never a second one for the same run.
 *
 *  - Which gates it asks: a plan approval and a deliver gate. Every other gate is answered in its
 *    Desk row (S5) or on its card; the card says nothing for them.
 *  - Go goes through `commitGateDecision` (the one decision path: 10 s undo, one decision per gate,
 *    a double click dropped). Deliver asks the one "Are you sure?" first (DESIGN-interaction §1),
 *    with what it sends off the machine in one plain sentence (`plainDeliverSentence` over the
 *    deliver unit's own target card, `deliverTargetOf`; the card itself only under technical details).
 *  - A refused answer (the daemon's 4xx) is said with its reason and the buttons stay.
 *  - "Not now" sends nothing: the proposal is kept in the thread, with "Bring it back".
 */

export type ProposalKind = 'plan' | 'deliver';
export type ProposalState = 'ask' | 'confirm' | 'run' | 'done' | 'cancelled' | 'fail' | 'no';

/** A plan gate's reject arm, as its card says it. */
export const PLAN_STOP = 'Don’t start';

/** A step's label in words: never the engine's instruction segment (` ||| …`, `INSTRUCTION_SEP`). */
export function stepWords(label: string): string {
  const cut = label.indexOf(' ||| ');
  return (cut === -1 ? label : label.slice(0, cut)).trim();
}

export interface ProposalCardModel {
  kind: ProposalKind;
  state: ProposalState;
  /** The proposal in one sentence (ask / confirm / no). */
  text: string;
  /** What answering does, under the sentence. */
  why: string | null;
  /** The primary button. */
  act: string;
  /** Crew explicitly reports a missing or unusable destination on this delivery. */
  deliveryTargetBlocked?: boolean;
  /** The "Are you sure?" (deliver only). */
  confirm: { q: string; w: string; a: string } | null;
  /** run: the label ("Going", "Handing over") and the live status sentence. */
  runLabel: string | null;
  live: string | null;
  /** done: the one outcome line. */
  out: string | null;
  /** done: where the work went (studio#575) — the pull request when one is in hand (the same `href`
   *  the Handed-over row links), else the branch a push-only hand-over landed on; null when neither. */
  handed: { href: string | null; branch: string | null } | null;
  /** fail: why, in the daemon's words. */
  reason: string | null;
  /** fail with an open gate keeps its buttons (Try again / Not now). */
  canRetry: boolean;
  /** ASK-S2: the third answer (End) — only on the ask's Continue in Build card. */
  end?: string;
}

/** A gate that reports a failure (an escalation, a refused or conflicted delivery): never a
 *  proposal — its card carries the failure, the evidence and the retry (Copilot). */
const FAILURE_PROMPT = /LIFT-CONFLICT|BASE MOVED|failed and triage escalated|verdict is NOT PASS|deliver: .*refused/i;

/** The proposal a gate makes, or null (every other gate is the session thread's GateRow). A plan
 *  approval is classified first; an escalation is never a hand-over. def / run_level / unit_review
 *  gates belong to GateRow (Approve / Approve and steer / Send back / Stop). */
export function proposalKindOf(runId: string, gate: OpenGate | undefined, units: readonly WorkUnit[]): ProposalKind | null {
  if (gate === undefined) return null;
  if (gate.gateKind === 'plan_approval' || /^\s*Approve plan rev \d+/i.test(gate.prompt)) return 'plan';
  // studio#814: the engine's retry gate after a refused hand-over sits on the deliver unit too; an
  // older crew's late join carries no kind, so its own head says it is no fresh offer.
  if (gate.gateKind === 'escalation' || FAILURE_PROMPT.test(gate.prompt) || deliverRefusalOf(gate.prompt) !== null) return null;
  if (gate.gateKind === 'deliver' || isDeliverGate(runId, units, gate.ord)) return 'deliver';
  return null;
}

export { gateInstance };

/** A plan's steps in words, in the chain's own labels (studio#442: one name per step, from one
 *  source). WHICH steps: the plan gate's own plan when its prompt lists one — what Go approves,
 *  floor additions included (studio#470: the PA's proposal on the bus predates the floor fill) —
 *  else a proposal newer than the accepted plan (`chain.pending`), else the PROPOSED team chain
 *  (never the units, never an older accepted revision). Each id is named as the chain names it,
 *  the gate's trailing sentences dropped (Copilot). */
export function planSteps(chain: ChainModel, prompt: string | undefined): string[] {
  const fromGate = gatePlanLabels(prompt, chain.source === 'team' ? chain.steps : []);
  if (fromGate !== null) return fromGate.labels;
  if (chain.source === 'team' && chain.pending !== undefined && chain.pending.length > 0) return chain.pending.map((s) => s.label);
  if (chain.source === 'team' && chain.proposed && chain.steps.length > 0) return chain.steps.map((s) => s.label);
  return [];
}

/** studio#470: the steps the floor added to the plan, said under the proposal ("+3 required by the
 *  floor: Test plan, Architecture, Security check"), or null when it added none. */
export function floorLine(prompt: string | undefined, chain?: ChainModel): string | null {
  // The same known steps `planSteps` labels with, so the line names them as the sentence does.
  const floor = gatePlanLabels(prompt, chain !== undefined && chain.source === 'team' ? chain.steps : [])?.floor ?? [];
  return floor.length === 0 ? null : `${floor.length} required by the floor: ${floor.join(', ')}.`;
}

/** "Here's the plan: Research → Build → Test (3 steps)." */
export function planSentence(steps: readonly string[]): string {
  if (steps.length === 0) return 'Here’s the plan.';
  return `Here’s the plan: ${steps.join(' → ')} (${steps.length} step${steps.length === 1 ? '' : 's'}).`;
}

/** The run's ONE status sentence: what is happening now, in words, with the step count. While an
 *  answer is queued (the 10 s undo window) or being sent, it says so — never that work started. */
export function statusSentence(view: SessionView, chain: ChainModel, gate: OpenGate | undefined, action?: GateActionState, silentMinutes: number | null = null, options: { count?: boolean; retry?: StepRetry | null; gatewayBlocked?: boolean } = {}): string {
  const s = view.session.status;
  const count = options.count !== false && chain.total > 0 && !chain.proposed ? ` · ${chain.done} of ${chain.total} done` : '';
  if (action !== undefined && (s === 'awaiting_human' || gate !== undefined)) {
    if (action.queued) return `Sending your answer in a moment — you can undo it on the decision card${count}`;
    if (action.busy) return `Sending your answer${count}`;
    if (action.answered === 'approved') return `Answered — starting${count}`;
  }
  // An answered ask parked at its turn waits on no one (e2e-1105): the panel says what the header says, whether or not
  // its turn gate is still cached here (a late join learns the ask history after the gate).
  // crew recorded that the turn's latest answer failed: said as crew's status, never "Answered".
  const unanswered = askTurnSystemStatus(view.session);
  if (unanswered !== null) return notAnsweredSentence(unanswered);
  if (s === 'awaiting_human' && isAskTurnRun(view.session)) return `Answered${count}`;
  if (s === 'awaiting_human' || gate !== undefined) {
    const kind = proposalKindOf(view.session.id, gate, view.units);
    // Run clarity: a plain wait names the step it waits at ("Waiting on you at Test"), when known.
    const at = kind === 'plan' || kind === 'deliver' || gate === undefined ? undefined : stepAtOrd(chain, view.units, gate.ord);
    const what = kind === 'plan' ? 'Waiting on your go for the plan'
      : kind === 'deliver' ? 'Ready to deliver — waiting on you'
        : `Waiting on you${at !== undefined ? ` at ${stepWords(at.label)}` : ''}`;
    return `${what}${count}`;
  }
  if (s === 'completed') return `${outcomeLine(view)}${count}`;
  if (s === 'failed') {
    // UI-CONTRACT §5: a failed run reads "Failed", the word the page header says (statusWords).
    const at = chain.steps.find((x) => x.state === 'failed');
    if (at !== undefined) return `Failed at ${stepWords(at.label)}${count}`;
    return `${chain.total > 0 && chain.done === 0 ? 'Failed before any step finished' : 'Failed'}${count}`;
  }
  if (s === 'cancelled') return `Cancelled${count}`;
  // Power mode: paused at a checkpoint ("this grew") — waiting on you, though no engine gate is open.
  const pause = (view.session as unknown as { power?: { pause?: { checkpoint?: unknown } | null } | null }).power?.pause;
  if (pause !== null && pause !== undefined && typeof pause === 'object') {
    return `Paused${typeof pause.checkpoint === 'number' ? ` at checkpoint ${pause.checkpoint}` : ''} — waiting on you${count}`;
  }
  // (crew#1042) A live run a Needs-you row holds (an orphan, a stall, an open question) is not being worked on:
  // it waits on you, and the Needs-you row says why.
  if (isHeldRun(view.session)) return `Waiting on you — see Needs you${count}`;
  const running = chain.steps.find((x) => x.state === 'running');
  // studio#1489: a step that failed and is being tried again says so (closed words, `stepRetry.ts`), with its silence.
  if (s === 'executing' && options.retry != null) {
    // The step tried again, by its own ord (`stepAtOrd`), else the running one.
    const tried = stepAtOrd(chain, view.units, options.retry.ord) ?? running;
    return `${retryLine(options.retry, tried !== undefined ? stepWords(tried.label) : null, silentMinutes)}${count}`;
  }
  // (J4 0.16.6) A step silent past crew's quiet mark is not "running" in words: it says how long it has said nothing.
  // wicked-crew#2293: crew holds the step on a down model gateway: say that, not a silence of 0 min.
  if (silentMinutes !== null && options.gatewayBlocked === true) return `${running !== undefined ? stepWords(running.label) : 'The step'} is stalled: the model gateway is down${count}`;
  if (silentMinutes !== null) return `${running !== undefined ? stepWords(running.label) : 'The step'} has had no output for ${silentMinutes} min${count}`;
  return `${running !== undefined ? `${stepWords(running.label)} is running` : 'Being worked on'}${count}`;
}

/** The report the person can read is the fidelity check's output. The earlier
 * synthesis packet can contain claims the reviewer removed. */
export function reportCheckOf(view: SessionView): WorkUnit | null {
  const { session, units } = view;
  if (session.workflow_id !== 'sourced-report' || session.status !== 'completed') return null;
  return units.find((unit) =>
    unit.id === `${session.id}:check` && unit.status === 'done' &&
    'rubric' in unit && unit.rubric === 'fidelity-to-source'
  ) ?? null;
}

/** A finished run's one outcome line, from the daemon's delivery verdict — never more than it says. */
export function outcomeLine(view: SessionView, readUrl: string | null = null): string {
  // crew recorded that the result did not land (a draft the document check refused): the chat card's word, never
  // "Finished" alone (`unsavedRun.ts`). statusSentence and the run tab's delivery line both read this.
  const unsaved = unsavedWord(view.session);
  if (unsaved !== null) return unsaved;
  const d = deliveryOf(view);
  switch (d.state) {
    // J4: "delivered" only over a recorded pull request or pushed branch, never a finished unit alone.
    case 'delivered': return hasDeliveredRef(view, readUrl) ? 'Finished · delivered' : 'Finished · no pull request or pushed branch is recorded';
    case 'pushed': return 'Finished · branch pushed';
    case 'stranded':
      return deliverUnit(view) === null
        ? 'Finished · kept on this machine, not pushed'
        : 'Finished, but the work hasn’t been pushed anywhere yet';
    case 'nothing-to-deliver': return 'Finished · nothing to deliver';
    case 'failed': return 'Finished, but delivery failed';
    default: return 'Finished';
  }
}

/**
 * The "Changes and delivery" section's one-word summary (J4, rig run f3d30829: it said "Delivered"
 * over a stranded run whose body said nothing was pushed). "Delivered" only over a recorded ref;
 * every other outcome says what happened. `null` = the run has no delivery to speak of yet.
 * `readUrl`: the PR url the deliver step's own output names (store/delivery.ts), before crew records it (studio#1454).
 */
export function deliverySummary(view: SessionView, readUrl: string | null = null): string | null {
  const d = deliveryOf(view);
  const url = d.url ?? (d.state === 'delivered' && readUrl !== null && isPrUrl(readUrl) ? readUrl : null);
  const pr = url === null ? null : prNumberOf(url);
  if (pr !== null) return `Pull request #${pr}`;
  if (d.state === 'none' || d.state === 'in-flight') return null;
  if (view.session.status !== 'completed') return 'Not delivered';
  switch (d.state) {
    case 'delivered': return hasDeliveredRef(view) ? 'Delivered' : 'No pushed ref recorded';
    case 'pushed': return 'Branch pushed';
    case 'stranded': return 'Not pushed yet';
    case 'nothing-to-deliver': return 'Nothing to deliver';
    case 'failed': return 'Delivery failed';
  }
}

export interface ProposalInput {
  view: SessionView;
  gate: OpenGate | undefined;
  chain: ChainModel;
  action: GateActionState;
  /** The gate instance (`gateInstance`) the operator pressed "Not now" on, or Deliver and is being asked. */
  ui: { dismissed: string | null; confirming: string | null };
  /** The registry name of the run's repo, when the host knows it (names whose origin). */
  repoName?: string | null;
  /** The proposal this card last asked (the host remembers it): after its gate is pruned, an
   *  accepted hand-over still reads as one (codex). */
  lastKind?: ProposalKind | null;
  /** ASK-S2 (DES-ASK-TEAM-CHAT-001 §4.7): the PA's pending proposal to build on an ask path — the
   *  plan gate is "Continue in Build?", with the band and the blast radius, and three answers. */
  ask?: AskProposal | null;
  /** studio#606 (1): why the LAST approved hand-over failed (`deliverFailureOf`), when this deliver
   *  gate re-opened after one — the card then says so instead of reading as a fresh offer. */
  deliverFailure?: string | null;
}

/**
 * studio#606 (1): the failure of the deliver unit's last APPROVED attempt — the newest `stepFailed`
 * (its `detail`) for `ord` after the newest approving `gateDecided` for it. `null` on a first offer
 * (nothing approved yet) and when the approved attempt did not fail. A failure with no detail still
 * counts, in plain words.
 */
export function deliverFailureOf(events: readonly CoreEvent[], ord: number | undefined): string | null {
  if (ord === undefined) return null;
  let approvedAt = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]! as CoreEvent & { allow?: unknown };
    if (e.type === 'gateDecided' && e.ord === ord && e.allow === true) { approvedAt = i; break; }
  }
  if (approvedAt < 0) return null;
  for (let i = events.length - 1; i > approvedAt; i--) {
    const e = events[i]! as CoreEvent & { detail?: unknown };
    if (e.type === 'stepFailed' && e.ord === ord) {
      return typeof e.detail === 'string' && e.detail.trim() !== '' ? e.detail.trim() : 'the deliver step failed';
    }
  }
  return null;
}

/** The guided choice keeps the accepted revision, which can already contain work. */
export function askNotNowNotice(ask: Pick<AskProposal, 'acceptedSteps'>): { preview: string; sent: string } {
  const count = ask.acceptedSteps.length;
  const work = count === 0
    ? 'No steps will run from this proposal.'
    : count === 1
      ? 'The previously approved step can still run.'
      : `The ${count} previously approved steps can still run.`;
  return {
    preview: `Skip this proposal and keep chatting. ${work}`,
    sent: `Not now — the conversation goes on. ${work} The proposal stays here.`,
  };
}

/** The ask's plan card words: the steps (floor additions marked), then the band and blast radius. */
export function askProposalWords(ask: AskProposal, pa: string | null): { text: string; why: string } {
  const steps = ask.steps.map((s) => `${s.label[0]!.toUpperCase()}${s.label.slice(1)}${s.floor ? ' (required)' : ''}`).join(' → ');
  // The touch set is declared PATHS (a directory counts as one), never a file count the card did not take.
  const files = ask.touch.length === 0 ? null : `touches ${ask.touch.length} declared path${ask.touch.length === 1 ? '' : 's'}`;
  const deps = ask.dependents === null ? null : `${ask.dependents} dependent${ask.dependents === 1 ? '' : 's'}`;
  // §8 F10: a proposal that declared no scope says so whatever band the engine gave it (X1 fail-closed).
  const band = ask.band === null ? null : `band ${ask.band.replace('-', '–')}`;
  const noScope = ask.touch.length === 0 ? 'high risk — the helper declared no scope' : null;
  const radius = [band, noScope, files, deps].filter((x): x is string => x !== null).join(' · ');
  const who = ask.by ?? pa ?? 'the helper';
  // Who does the building: the PA's seat when every build step is the PA's (the default owner); a
  // step the plan gives the team runs on a member seat — the card never claims a seat the plan did
  // not name (codex on ASK-S2 r5).
  const builds = ask.steps.filter((s) => s.label === 'build');
  const teamOwned = builds.some((s) => s.owner === 'team');
  const seat = teamOwned ? 'Continue starts the work — a helper takes the team\u2019s build step' : `Continue starts the work on ${who}'s seat`;
  return {
    text: `Continue in Build? ${who} proposes: ${steps}.`,
    why: `${radius !== '' ? `${radius} · ` : ''}${seat}; review runs on a different helper, and the reviewer carries over. Not now keeps the conversation going; End closes it.`,
  };
}

/** What the deliver approve sends off the machine, in one plain sentence (studio#444): the target
 *  from the deliver unit's own card, never the card's words, path or run branch. */
export function deliverLine(view: SessionView, gate: OpenGate | undefined, repoName: string | null = null): string {
  // No card (a def authored without one): the push, with the pull request as the condition it is.
  return plainDeliverSentence(deliverTargetOf(view.units, gate?.ord), repoName ?? repoNameOf(view));
}

/** The engine's own card (with its path and run branch), for the technical handle under the
 *  hand-over: shown only with "Show technical details" on. */
export function deliverCardOf(view: SessionView, gate: OpenGate | undefined): string | null {
  return deliverTargetOf(view.units, gate?.ord);
}

/** A late join's memory of a hand-over: the run's deliver unit is under way or done. */
function deliverEvidence(view: SessionView): ProposalKind | null {
  const du = deliverUnit(view);
  if (du === null) return null;
  return du.status === 'done' || executingOrd(view.session, view.units) === du.ord ? 'deliver' : null;
}

function base(kind: ProposalKind): ProposalCardModel {
  return {
    kind, state: 'ask', text: '', why: null, act: kind === 'deliver' ? 'Deliver' : 'Approve plan', confirm: null,
    runLabel: null, live: null, out: null, reason: null, canRetry: false, handed: null,
  };
}

/** studio#575: what the finished run handed over, through the one derivation every PR claim uses
 *  (`resolveDelivery`): the PR's `href` when the wire has one, else the pushed branch, else null. */
export function handedOf(view: SessionView): { href: string | null; branch: string | null } | null {
  const d = resolveDelivery(deliveryOf(view));
  const href = d.href;
  const branch = href === null ? (d.pushed?.branch ?? null) : null;
  return href === null && branch === null ? null : { href, branch };
}

/** The card for one run, or null when the run has nothing to propose and never had. */
export function proposalCard(input: ProposalInput): ProposalCardModel | null {
  const { view, gate, chain, action, ui } = input;
  const status = view.session.status;
  const kind = proposalKindOf(view.session.id, gate, view.units);
  const instance = gateInstance(gate);

  // ASK-S2 (§4.7): the ask's proposal card reads its OUTCOME off the proposal's own rows once the plan
  // gate is answered — Not now keeps the proposal here with "Bring it back"; End is the end; Continue
  // is progress until the engine accepts the rev (the card then yields to the run's block).
  if (input.ask && !input.ask.gateOpen && input.ask.decision !== null) {
    const card = base('plan');
    const words = askProposalWords(input.ask, null);
    card.text = words.text; card.why = words.why; card.act = 'Continue in Build'; card.end = 'End';
    if (input.ask.decision === 'human_amended') return { ...card, state: 'no', text: askNotNowNotice(input.ask).sent };
    if (input.ask.decision === 'reject') return { ...card, state: 'cancelled', out: 'Ended — the conversation is over.' };
    return { ...card, state: 'run', runLabel: 'Going', live: 'Starting the work' };
  }
  // The answer was sent and the local gate pruned (`sendGateDecision` clears it at once), but the
  // engine's `gate.decided` row has not landed yet: the card says what was answered from the host's
  // own state — never "Starting the work" for a Not now — until the rows take over.
  if (input.ask && gate === undefined && input.ask.gateOpen && (ui.dismissed !== null || action.answered !== null || action.busy || action.queued || action.error !== null)) {
    const card = base('plan');
    const words = askProposalWords(input.ask, null);
    card.text = words.text; card.why = words.why; card.act = 'Continue in Build'; card.end = 'End';
    if (ui.dismissed !== null) return { ...card, state: 'no', text: askNotNowNotice(input.ask).sent };
    if (action.answered === 'rejected') return { ...card, state: 'cancelled', out: 'Ended — the conversation is over.' };
    // The answer was refused and the gate it was made on is gone (409 gate_changed, then no cached
    // gate): the refusal is said, with the three choices kept (r2 #9).
    if (action.error !== null && !action.busy && !action.queued && action.answered === null) {
      return { ...card, state: 'fail', reason: `${action.error} The question is being read again; the answers come back with it.`, canRetry: false };
    }
    return { ...card, state: 'run', runLabel: 'Going', live: action.queued ? 'Sending in a moment' : 'Starting the work' };
  }

  if (kind !== null && gate !== undefined) {
    const card = base(kind);
    const ask = kind === 'plan' ? input.ask ?? null : null;
    if (ask !== null) {
      const words = askProposalWords(ask, null);
      card.text = words.text;
      card.why = words.why;
      card.act = 'Continue in Build';
      card.end = 'End';
      // Not now was SENT (the accepted rev re-approved): the card is the proposal kept, not progress.
      if (ui.dismissed === instance) return { ...card, state: 'no', text: askNotNowNotice(ask).sent };
    } else {
      const failed = kind === 'deliver' ? input.deliverFailure ?? null : null;
      if (kind === 'deliver' && deliveryTargetIssue(deliverCardOf(view, gate)) !== null) {
        card.deliveryTargetBlocked = true;
      }
      card.text = kind === 'plan' ? planSentence(planSteps(chain, gate.prompt))
        : failed !== null ? 'The last hand-over didn’t work.'
        : card.deliveryTargetBlocked ? 'Check the delivery destination.' : 'Ready to hand it over.';
      card.why = kind === 'plan'
        ? ['Nothing is built until you approve it.', floorLine(gate.prompt, chain)].filter((x) => x !== null).join(' ')
        : failed !== null ? `It failed: ${failed} Deliver again re-runs the checks on the same tree and tries once more; Stop cancels the run.` : deliverLine(view, gate, input.repoName ?? null);
      // studio#606 (1): the deliver gate's own reject arm ("reject to cancel the run") is on the card.
      if (kind === 'deliver') { card.end = 'Stop the run'; if (failed !== null) card.act = 'Deliver again'; }
    }
    if (action.queued || action.busy || action.answered !== null) {
      return {
        ...card, state: 'run', runLabel: kind === 'deliver' ? 'Handing over' : 'Going',
        live: action.queued ? 'Sending in a moment' : 'Sending your answer',
      };
    }
    if (kind === 'deliver' && ui.confirming === instance) {
      return {
        ...card, state: 'confirm',
        confirm: { q: card.deliveryTargetBlocked ? 'Have you fixed the delivery destination?' : 'This leaves studio.', w: card.why ?? '', a: 'Yes, deliver' },
      };
    }
    // studio#606 (2): Not now is a local "later" — nothing was sent, so the gate is still open.
    if (ui.dismissed === instance) return { ...card, state: 'no', text: 'Not now — nothing was sent; the question stays open and the run waits for you.' };
    // A refused answer on the ask's card keeps its THREE explicit choices — Try again would re-send an
    // approve for a Not now or an End (codex on ASK-S2 #3).
    if (action.error !== null) return { ...card, state: 'fail', reason: action.error, canRetry: true, ...(ask !== null ? {} : { act: 'Try again' }) };
    return card;
  }

  // No proposal open. A proposal this card asked (remembered by the host), a hand-over the run's own
  // units show under way or done, or a team run whose plan was accepted: the card is its progress,
  // then its receipt. A run that never proposed (free text, a registered def) has no card.
  // While a gate this card does not ask is open (an escalation, a retry), nothing is inferred from the
  // units: a rejected deliver unit under an open escalation is a stopped hand-over, not one under way.
  const inferred = gate === undefined && status !== 'awaiting_human' ? deliverEvidence(view) : null;
  const remembered = input.lastKind ?? inferred ?? null;
  if (remembered === null && (chain.source !== 'team' || chain.proposed || chain.total === 0)) return null;
  const card = base(remembered ?? 'plan');
  if (!isOver(status)) {
    // Answered here, and the daemon has not moved the run yet: say it is starting — only until then.
    const starting = action.answered === 'approved' && status === 'awaiting_human';
    const live = starting ? (card.kind === 'deliver' ? 'Pushing the work' : 'Starting the work') : statusSentence(view, chain, gate);
    return { ...card, state: 'run', runLabel: card.kind === 'deliver' ? 'Handing over' : 'Going', live };
  }
  if (status === 'completed') return { ...card, state: 'done', out: outcomeLine(view), handed: handedOf(view) };
  // Cancelled is its own outcome, never a failure (board/metrics.ts).
  if (status === 'cancelled') return { ...card, state: 'cancelled', out: statusSentence(view, chain, gate) };
  return { ...card, state: 'fail', reason: statusSentence(view, chain, gate), canRetry: false };
}

/** S16a-1a (studio#583 / #587): which card a FINISHED run opened fresh shows — no gate open, no
 *  receipt in this browser — read off the daemon's delivery verdict alone. `handed` = the receipt
 *  (delivered: the pull request; pushed: the branch); `stranded` = the "Deliver — open a PR" door;
 *  null = the status sentence's outcome line only (nothing to deliver, failed, none). */
export type FinishedDeliveryArm = 'handed' | 'stranded' | null;

export function finishedDeliveryArm(view: SessionView, gate: OpenGate | undefined): FinishedDeliveryArm {
  if (gate !== undefined || view.session.status !== 'completed') return null;
  const s = deliveryOf(view).state;
  if (s === 'delivered' || s === 'pushed') return 'handed';
  if (s === 'stranded') return 'stranded';
  return null;
}

/** The post-hoc deliver's state as the stranded card reads it (`store/postHocDeliver.ts`). */
export type StrandedPress =
  | { phase: 'delivering' }
  | { phase: 'delivered'; prUrl: string }
  | { phase: 'error'; error: string; qe?: true; detail?: string }
  | undefined;

export interface StrandedCardModel {
  state: 'ask' | 'delivering' | 'delivered' | 'error';
  /** The outcome sentence (`outcomeLine`'s stranded words; "Finished · delivered" once it lands). */
  out: string;
  /** The primary button's words. */
  act: string;
  /** delivered: the pull request the POST answered. */
  prUrl: string | null;
  /** error: studio's headline, then the daemon's words verbatim. */
  error: { headline: string; detail: string; qe?: true } | null;
}

/** The stranded card (S16a-1a): pure over the run and the post-hoc deliver's answer. */
export function strandedCard(view: SessionView, press: StrandedPress): StrandedCardModel {
  const base: StrandedCardModel = { state: 'ask', out: outcomeLine(view), act: 'Deliver — open a PR', prUrl: null, error: null };
  if (press === undefined) return base;
  if (press.phase === 'delivering') return { ...base, state: 'delivering', act: 'Delivering…' };
  if (press.phase === 'delivered') return { ...base, state: 'delivered', out: 'Finished · delivered', prUrl: press.prUrl };
  if (press.qe === true) return { ...base, state: 'error', error: { headline: 'Delivery failed — the run is still stranded.', detail: press.detail ?? press.error, qe: true } };
  return { ...base, state: 'error', error: { headline: 'Delivery failed — the run is still stranded.', detail: press.error } };
}

/** Checks the review deferred to the opened pull request, as the deliver prompt records them. */
export function afterDeliveryChecks(prompt: string): string[] {
  const at = prompt.indexOf('before you merge:');
  if (at < 0) return [];
  return [...prompt.slice(at + 'before you merge:'.length).matchAll(/ITEM\s+\d+\s*:\s*DEFERRED\s*[—–-]?\s*(.+?)\s*\(review unit \d+\)/g)].map((m) => m[1]!.trim());
}
