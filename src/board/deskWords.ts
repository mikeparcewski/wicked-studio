import type { SessionView } from '../api/types.js';
import { deliverUnit, deliveryOf } from '../components/delivery.js';
import { isFloorNotRun } from '../components/gateVerdictModel.js';
import { humanTitle, onboardTitle } from '../components/runIdentity.js';
import { refusalOffers } from './gateOffers.js';
import { repeatQuestion } from './repeatProgress.js';
import { JUDGES_DOWN_PROMPT } from './assuranceModel.js';
import { cliLabel } from './seatNames.js';

/**
 * THE DESK'S WORDS (DES-STUDIO-REBUILD-001 §3; DESIGN-simple §3), from the live reel take of
 * chapter 01-desk. Pure. The default layer says what is asked in plain words; the engine's own
 * text (rev, unit, band, mode, phase ids) stays underneath — on the gate card, and in the row's
 * technical handle when "Show technical details" is on.
 */

// ── studio#422: a gate's question ───────────────────────────────────────────────────────────

/** A phase id's plain noun ("Approve the review"). An id not listed reads as its words. */
const STEP_NOUN: Readonly<Record<string, string>> = {
  'adversarial-review': 'review', review: 'review', 'code-review': 'review', evaluate: 'review',
  build: 'build', implement: 'build', fix: 'fix',
  design: 'design', 'pa-scope': 'scope', scope: 'scope', clarify: 'questions and answers',
  research: 'research', recon: 'research', plan: 'plan',
  test: 'tests', 'test-plan': 'test plan', test_plan: 'test plan', verify: 'check',
  deliver: 'delivery', demo: 'demo', record: 'recording',
};

/** A step id in plain words ("recon" → "research"); an id not listed reads as its words. */
export function stepNoun(id: string): string {
  return STEP_NOUN[id.toLowerCase()] ?? id.replace(/[_-]+/g, ' ');
}

/** Engine text a default-layer line never carries — the ` ||| PHASE SCOPE:` scaffold included (studio#464). */
const ENGINE_TEXT = /\b(?:unit|rev|band|ord)\s*\d|\b(?:manual|auto) mode\b|→|\bgate_?kind\b|\|\|\|/i;

/** The engine appends its unit prompt's scaffold after ` ||| ` (` ||| PHASE SCOPE: …`): never words. */
export function withoutScaffold(text: string): string {
  const at = text.indexOf('|||');
  return (at === -1 ? text : text.slice(0, at)).trim();
}

/** A finished job that waits at its hand-over for a review it requires. No agent can join a running job, so the way on
 *  is a new job; sending the work back would go to the same agents. */
export const REVIEW_HELD_DELIVERY = 'This work needs a review by another agent before it can be sent.';
export const REVIEW_HELD_DELIVERY_WHY = 'Nothing was sent, and the work is kept. An agent you add now can’t join this job. Sign in or add another agent, then start the job again with both.';

/** The same where another agent of this job already gave a review that no longer counts, and the engine takes a send-back.
 *  Nothing is said about the files: whoever works on them again may change them. */
export const REVIEW_LAPSED_DELIVERY_WHY = 'Nothing was sent. The last review doesn’t count for the work as it is now. Send it back: the work and the review are done again.';

/** The hand-over's headline where that review is not required: on a narrow page the headline is all there is to read. */
export const REVIEW_LAPSED_HEADLINE = 'This work has changed since its review.';
/** …and where nobody can say whether it changed: no claim either way. */
export const REVIEW_UNSURE_HEADLINE = 'It isn’t known if the last review still counts.';

/** Crew's sentence at the hand-over question, sent only where the review on record says so. */
const NO_OTHER_REVIEW = /\n\nNo other agent has accepted this work as it is now\.$/;
/** How crew's question starts when a person may let a job go on without another agent's review (`release_review`). */
export const RULE_TURNED_OFF = /^The rule was turned off\b/;
/** The same at a hand-over, where the question's own words were not read. */
export const RELEASE_AT_DELIVERY = 'You can let this job go on without another agent’s review; the record says so. Nothing is sent by this: you are asked about the sending separately.';

/** how the engine's hold starts when a decision has no pick from the operator on record
 *  (wicked-core `review_gate::pick_hold`). It rides the review hold's gate kind, so it is told apart by its words. */
export const PICK_REQUIRED = /^PICK_REQUIRED:/;
/** The question that hold asks: the missing thing is the operator's own pick, never a review. */
export const PICK_REQUIRED_QUESTION = 'This decision needs your pick. Send the scoring step back so it asks you, or stop the job.';

/** "Approve the plan (7 steps)", "Approve the review", or the author's own words — never the
 *  engine's prompt. `undefined` prompt (a late join before the prompt is read) → the plain wait. */
export function plainGateQuestion(prompt: string | undefined, gateKind: string | undefined): string {
  const p = (prompt ?? '').trim();
  // domain-graph-3: a job that keeps going asks when its budget is spent (its line leads the row's details).
  if (gateKind === 'repeat') return repeatQuestion(prompt);
  // The rule was turned off while the job waited: crew's own sentence says who, when, and what a person may do now.
  if (RULE_TURNED_OFF.test(p)) return p;
  // The job waits for a review it requires, and nobody can approve in its place. Which one: the engine's own sentence
  // (wicked-core `assurance::bom::explanation`). Who requires it (the organization, a project) is not in it.
  // It names no way on: which there are depends on the job (its question lists them), and most places that say this line do not
  // hold the job.
  // the decision is held for the operator's pick, not for a review.
  if (PICK_REQUIRED.test(p)) return PICK_REQUIRED_QUESTION;
  if (gateKind === 'review_required') {
    const need = /independent review by another agent/i.test(p) ? 'a review by another agent'
      : /verified different model/i.test(p) ? 'a review with a different model'
        : /fresh review session/i.test(p) ? 'a review in a fresh session' : 'a review';
    return `This job needs ${need} before it can go on. Decide what happens next.`;
  }
  if (gateKind === 'plan_approval' || /^Approve plan rev \d+/i.test(p)) {
    const list = /\):\s*(.+)$/s.exec(p)?.[1];
    const steps = list === undefined ? 0 : list.split('→').map((s) => s.trim()).filter((s) => s !== '').length;
    return steps > 1 ? `Approve the plan (${steps} steps)` : 'Approve the plan';
  }
  // studio#403: the engine's retry gate after a refused hand-over — the remote's refusal, or the
  // deliver script's own failure; the reason itself leads the row, under this question.
  if (/^The deliver phase refused:/i.test(p)) {
    const headline = /the remote refused the push of /i.test(p) ? 'The remote refused the push' : 'The hand-over failed';
    const ways = refusalOffers({ prompt: p }).some((offer) => offer.action === 'operator_judgment')
      ? 'deliver again, approve as your own judgment, or stop?' : 'deliver again or stop?';
    return `${headline} — ${ways}`;
  }
  // A deliver gate (crew's "Approve delivery before unit N runs. <card>"): the hand-over (studio#441).
  if (gateKind === 'deliver' || /^Approve delivery\b/i.test(p)) return NO_OTHER_REVIEW.test(p) ? 'Approve the hand-over. No other agent has accepted this work as it is now.' : 'Approve the hand-over';
  const phase = /^Approve the output of unit \d+\s*\(\s*([A-Za-z0-9_-]+)/i.exec(p)?.[1];
  if (phase !== undefined) {
    const noun = STEP_NOUN[phase.toLowerCase()];
    return noun !== undefined ? `Approve the ${noun}` : `Approve the ${phase.replace(/[_-]+/g, ' ')} step`;
  }
  // The pre-execution form: "Approve unit 2 before it runs: review" (a phase id), ": <its words>",
  // or crew's "<phase> — <the run's goal> ||| PHASE SCOPE: …" (studio#464): the phase id before the
  // ` — ` names the step (the goal is already the row's title) and the scaffold is never shown.
  const raw = /^Approve unit \d+ before it runs:\s*(.+)$/i.exec(p.split('\n')[0]!.trim())?.[1];
  const before = raw === undefined ? undefined : withoutScaffold(raw);
  if (before !== undefined && before !== '') {
    const head = /^([A-Za-z0-9_-]+)\s+—\s/.exec(before)?.[1] ?? before;
    if (/^[A-Za-z0-9_-]+$/.test(head)) {
      const noun = STEP_NOUN[head.toLowerCase()];
      // studio#606 (6): a gate BEFORE a step runs asks to start it — "Approve the scope" is the
      // question about the step's OUTPUT, and the two gates of one step must not read the same.
      return noun !== undefined ? `Start the ${noun}?` : `Start the ${head.replace(/[_-]+/g, ' ')} step?`;
    }
    if (!ENGINE_TEXT.test(before)) return `Approve the next step: ${before}`;
  }
  // studio#570: the engine's pause prompts (a reviewer's FAIL, a failed floor, a denied tool call,
  // a team dispute, a seat that failed) each read as one line of the Desk's words; the engine's own
  // sentence stays underneath, in the row's Details.
  const paused = pausedStepQuestion(p, gateKind);
  if (paused !== null) return paused;
  const first = withoutScaffold(p.split('\n')[0]!);
  if (first === '' || ENGINE_TEXT.test(first)) return 'Waiting on your answer';
  return first;
}

/**
 * A governance denial as a plain cause, never a question (live nit 2026-10-27: "A Bash call was denied — how should
 * the step go on?" on Home and Needs). The action is the button's ("Approve and re-run this step"); the headline says what
 * happened. Input governance refused one of the step's tool calls; output governance turned the step's work down.
 */
export function governanceDenialHeadline(prompt: string | undefined): string | null {
  if (prompt === undefined) return null;
  if (/^\s*Unit\s+\d+\s+was DENIED by input governance\b/i.test(prompt)) {
    if (!/tool call was refused/i.test(prompt) && /its governance evidence failed/i.test(prompt)) {
      return /left the tree unchanged|changed nothing/i.test(prompt) ? 'The rework changed nothing' : 'The step’s evidence did not hold';
    }
    const tool = /tool call was refused\s*\(\s*`?([A-Za-z0-9_.:-]+)`?\s*\)/i.exec(prompt)?.[1];
    return `A ${tool !== undefined ? `${tool} ` : 'tool '}call was blocked by the job’s rules`;
  }
  if (/^\s*Governance DENIED unit\s+\d+/i.test(prompt)) return 'The job’s rules turned down this step’s work';
  return null;
}

/** (F22) A rules hold's words: the one rule that needs the person's call, else how many (else one, unnamed). Every
 *  surface says the same: the gate row (from the structured rows), the toast, the Desk and the dock (from the prompt). */
export function rulesHoldWords(ids: readonly string[], count: number | null = null): string {
  if (ids.length === 1) return `The rule ${ids[0]!} needs your call before this step can go on`;
  const n = ids.length > 1 ? ids.length : count ?? 1;
  return n > 1 ? `${n} steering rules need your call before this step can go on` : 'A steering rule needs your call before this step can go on';
}

/** The engine's pause prompts in one line each: what happened, and what the row's choices do
 *  (studio#570). `null` for every other prompt — the caller keeps its own fallbacks. */
function pausedStepQuestion(p: string, gateKind: string | undefined): string | null {
  // (F22) A gate held on steering rules no judge ruled on (core's `rules_unchecked` prompt: "Unit N's steering rules
  // are UNCHECKED or waived by your instruction — K steering rule(s) need you: <id> unchecked (…)"). Not a rejection.
  if ((gateKind === undefined || gateKind === 'escalation') && /^\s*Unit\s+\d+['’]s steering rules are UNCHECKED\b/.test(p)) {
    const count = Number(/(\d+) steering rule\(s\) need you/i.exec(p)?.[1] ?? NaN);
    const one = count === 1 ? /need you:\s*([A-Za-z0-9_.:\/-]+)\s+(?:unchecked|waived|disputed)\b/i.exec(p)?.[1] : undefined;
    return rulesHoldWords(one !== undefined ? [one] : [], Number.isFinite(count) ? count : null);
  }
  if (/^\s*Unit\s+\d+\s+verdict is NOT PASS\b/i.test(p)) {
    // The reviewer edited the tree instead of judging it (wicked-core#431 / the read-only guard):
    // the edit was discarded and Approve retries on the restored tree — not a FAIL verdict.
    if (/changed the tree under review/i.test(p)) return 'The reviewer changed the work instead of judging it — retry on the restored tree?';
    // The rework cap (wicked-core#761): the review was already sent back as often as it may be.
    if (/^\s*Unit\s+\d+\s+verdict is NOT PASS again\b/i.test(p)) return 'The review hit its rework cap — land it, one more round, or stop?';
    // studio#601: only the REVIEWER'S OWN verdict reads as "said FAIL". Core leads the prompt with
    // it in parentheses when the evaluator's verdict denied (`denialSource: evaluator_verdict`:
    // "NOT PASS (the evaluator's verdict is FAIL…)", or its missing `VERDICT:` line). The arms
    // list ("…request changes to send the review back…") rides EVERY NOT PASS prompt, whoever
    // denied — an agent judge refusing a passing review, a pinned validator — so it is never read.
    if (/NOT PASS\s*\((?:the evaluator's|no `VERDICT:` line in the evaluator's)|verdict is FAIL|evaluator denied/i.test(p)) {
      return 'The reviewer said FAIL — send it back?';
    }
    return 'The step did not pass review — how should it go on?';
  }
  // wicked-core#1846: the checks never ran because the computer is short of disk space. Nothing failed.
  if (isFloorNotRun(p)) {
    return /disk|GiB free/i.test(p)
      ? 'The checks did not run: this computer is low on disk space. Free some space, then retry?'
      : 'The checks did not run on this computer. Fix what the gate names, then retry?';
  }
  if (/^\s*Unit\s+\d+\s+failed its deterministic floor\b/i.test(p)) return 'A required check failed — how should the step go on?';
  // A governance denial is said as its plain cause on every surface (the dock, the rows, the toast, the desktop
  // notification): input governance refused a tool call; output governance ("Governance DENIED unit N (key): …")
  // judged the WORK, not a tool call.
  const denied = governanceDenialHeadline(p);
  if (denied !== null) return denied;
  if (/^\s*Team dispute on unit\s+\d+/i.test(p) || gateKind === 'team_dispute') return 'The team disagreed — send it back, approve or reject?';
  if (gateKind === 'team_transport') return 'The team lost a seat — approve or reject the work?';
  if (/^\s*Unit\s+\d+\s+failed and triage escalated\b/i.test(p)) return 'The step failed — send it back, reassign or stop?';
  const timedOutSeat = /^Unit \d+ \(([\w.#~-]+)\) ran out of time on attempt \d+:/i.exec(p)?.[1];
  if ((gateKind === 'failure' || gateKind === undefined) && timedOutSeat !== undefined) {
    return `${cliLabel(timedOutSeat)} ran out of time on this step.`;
  }
  if (/^\s*Unit\s+\d+\s+\([^)]*\)\s+refused its environment\b/i.test(p) || /^\s*Unit\s+\d+\s+failed again on attempt\s+\d+/i.test(p)) {
    return 'The step could not start — retry or stop?';
  }
  // studio#835: the dead-seat gate names the helper and why it cannot work ("Copilot is out of quota").
  const dead = /^\s*Unit\s+\d+\s+\(([^)#]+)(?:#[^)]*)?\)\s+failed on a dead seat\b/i.exec(p)?.[1]?.trim();
  if (dead !== undefined && dead !== '') {
    const name = dead.charAt(0).toUpperCase() + dead.slice(1);
    const why = /quota|usage_limit|rate.?limit|429/i.test(p) ? 'is out of quota'
      : /not_logged_in|not logged in|signed out/i.test(p) ? 'is signed out'
        : /not_installed|not installed/i.test(p) ? 'is not installed' : 'cannot work right now';
    return `${name} ${why} — move the step to another helper, or stop?`;
  }
  // crew#1974: no eligible judge seat could run the check (core: "agent judge could not run — every eligible judge seat
  // failed: …"), on a judge hold or a stand-in hold alike. Never "escalated": the step's work was not judged at all.
  if (JUDGES_DOWN_PROMPT.test(p)) return 'The check couldn’t run: no judge could check this step — how should it go on?';
  if (gateKind === 'escalation') return 'The step was escalated — how should it go on?';
  return null;
}

// ── studio#423: a run's title ───────────────────────────────────────────────────────────────

/** A run's title in the default layer. Onboarding runs say which repo ("Set up checkout-demo"):
 *  the title fold cut "Onboard repository: <name>" at its colon, so every one read the same. */
export function plainRunTitle(problem: string): string {
  return onboardTitle(problem) ?? askTitle(problem) ?? humanTitle(problem);
}

/**
 * A run's title on every surface (operator ruling 2026-10-12: crew derives short job titles). crew's
 * `session.title` (api-types 0.113.0, read tolerantly until studio's pinned contract carries it) when
 * the daemon serves one; otherwise the run's own first-clause cut ({@link plainRunTitle}) — never an
 * invented title. The full words stay in `problem`, for the hover title.
 */
export function jobTitle(session: { problem?: string | null; id: string; title?: unknown }): string {
  const t = (session as { title?: unknown }).title;
  if (typeof t === 'string' && t.trim() !== '') return t.trim();
  // A run with no words never shows its id as its title (UI-CONTRACT §1.5): it is an untitled job.
  return (session.problem ?? '').trim() === '' ? 'Untitled job' : plainRunTitle(session.problem!);
}

/** The words a run's hover title shows: the whole problem, uncut, when it says more than the title. */
export function jobTitleFull(session: { problem?: string | null; id: string; title?: unknown }): string {
  const problem = (session.problem ?? '').trim();
  return problem === '' ? jobTitle(session) : fullRunTitle(problem);
}

/** The same title, uncut (for a hover/focus title when the rail or a card clamps it). */
export function fullRunTitle(problem: string): string {
  return onboardTitle(problem) ?? askTitle(problem) ?? humanTitle(problem, 240);
}

// ── studio#540: an ask run's title ──────────────────────────────────────────────────────────

/** Is this run's `problem` crew's chat-scope statement — the run is a chat's ask path? Crew sets an
 *  ask run's `problem` to the statement its seats read (`routes.ts`: `chatScopeStatement(...)`):
 *  the `# Chat scope` heading AND its scratch-root sentence — the heading alone is not it, so an
 *  operator's own question that happens to open with that heading keeps its words (codex r1 #1). */
export function isChatScopeProblem(problem: string): boolean {
  return /^#\s*Chat scope\s*\n\s*This directory is the scratch root of wicked-crew chat\b/i.test(problem.trimStart());
}

/**
 * An ask run's title (studio#540): its `problem` is a seat briefing ("# Chat scope · This directory
 * is the scratch root …"), so the clause cut titled every ask "# Chat scope". The statement never
 * carries the question — that is the chat's first turn, which {@link sessionTitle} takes whenever
 * the transcript is at hand (crew#823 tracks putting the question on the run itself) — so this
 * says what the statement DOES say: what the conversation is about. `null` for any other run.
 */
export function askTitle(problem: string): string | null {
  if (!isChatScopeProblem(problem)) return null;
  const repos = [...problem.matchAll(/^- \*\*([^*\n]+)\*\*/gm)].map((m) => m[1]!.trim()).filter((r) => r !== '');
  if (repos.length > 0) {
    const about = repos.length <= 2 ? repos.join(' and ') : `${repos.slice(0, 2).join(', ')} and ${repos.length - 2} more`;
    return `A conversation about ${about}`;
  }
  if (/^## Scope: system\b/m.test(problem)) return 'A conversation about the wicked platform';
  return 'A conversation';
}

// ── studio#424: finished work kept on this machine ──────────────────────────────────────────

/** A completed run the daemon calls `stranded` that was never asked to deliver (no deliver phase,
 *  and no post-hoc `POST /runs/:id/deliver` tried this session): the work is where the run left it,
 *  as asked. Not a need, and no PR was ever promised. A post-hoc attempt in flight or failed leaves
 *  no deliver unit either, so the caller says whether one was tried (Copilot). */
export function keptLocally(view: SessionView, deliveryAttempted = false): boolean {
  return !deliveryAttempted && view.session.status === 'completed' && deliveryOf(view).state === 'stranded'
    && deliverUnit(view) === null;
}

/** Its line on the Desk and in the rail. */
export const KEPT_LINE = 'Finished · kept on this machine, not pushed';

/** A finished run whose post-hoc delivery landed this session. */
export const DELIVERED_LINE = 'Finished · delivered';

// ── studio#444: what a hand-over sends, in one plain sentence ───────────────────────────────

// Anchor at the engine's own lead so text in a path, project name or Git identity
// cannot turn an ordinary push into a recommendation to defer.
const pushes = (rest: string): RegExp => new RegExp(String.raw`^Pushes (?:branch \S+|the run branch) ` + rest);

export function deliveryTargetIssue(card: string | null | undefined): 'missing' | 'refused' | null {
  const c = (card ?? '').trim();
  if (pushes('to origin — but this repository has no `origin` remote').test(c)) return 'missing';
  if (/^Pushes nothing: /.test(c) || pushes(String.raw`to origin on [\w.-]+(?: \(declared a Git(?:Hub|Lab) host in forgeHosts\))?, but its URL names no `).test(c)) return 'refused';
  return null;
}

/**
 * The deliver gate's target in one plain sentence, built from the parts of the engine's card
 * (crew `newPrTargetSentence` / the revise-PR line). Never the card itself: that carries the
 * origin's absolute local path, the run branch (a run UUID) and engine words ("gh resolves", "IS
 * the delivery"). The card stays underneath, behind "Show technical details". `repo` (the run's
 * `repo_ref`) names whose origin; `null` says "the repository".
 */
export function plainDeliverSentence(card: string | null | undefined, repo: string | null): string {
  const c = (card ?? '').trim();
  const whose = repo !== null && repo !== '' ? `${repo}’s origin` : 'the repository’s origin';
  // studio#1543 (codex r1): every match starts at crew's own lead, so a name or path inside the card (a git author
  // name, an Azure DevOps project name, a local origin path) is never read as the target. A new push is
  // `Pushes branch <ref> ` or `Pushes the run branch `; a revision `Pushes <ref> onto …` (deliver.ts
  // newPrTargetSentence / deliverGateInstructions).
  const revision = (rest: string): RegExp => new RegExp(String.raw`^Pushes (?:\S+|the run branch) onto ` + rest);
  const pr = revision(String.raw`pull request #(\d+) `).exec(c)?.[1];
  if (pr !== undefined) return `Adds your changes to pull request #${pr}.`;
  // studio#1543: crew's GitLab revision card (`onto merge request !N of <project> on <host>`).
  const mr = revision(String.raw`merge request !(\d+) of `).exec(c)?.[1];
  if (mr !== undefined) return `Adds your changes to merge request !${mr}.`;
  const issue = deliveryTargetIssue(c);
  if (issue === 'missing') {
    return `${repo !== null && repo !== '' ? repo : 'This repository'} has no origin to push to, so nothing would be delivered. Add the remote first.`;
  }
  // studio#1543: crew's cards that refuse before anything is staged: an origin naming no project or repository on its
  // forge host, or a host whose forge status the daemon cannot tell. Nothing goes out.
  if (issue === 'refused') {
    return `Nothing would be delivered: the delivery refuses ${whose} as it is set up. Show technical details to see what to fix.`;
  }
  if (pushes(String.raw`to origin \(`).test(c) && /\) — a local path, so no pull request/.test(c)) {
    return `Pushes your changes as a new branch to ${whose} on this machine. There is no pull request: the branch is the delivery.`;
  }
  // crew#1839: an Azure DevOps origin (crew's `org/project/repo on Azure DevOps …` card; its names may hold spaces).
  // studio#1543 (codex r2, R-B): a name with spaces can spell another card's words, so this card is matched by crew's
  // whole fixed sentence (deliver.ts newPrTargetSentence), its target never crosses a sentence end (". ": a git author
  // name sits in a later sentence), and it is read before the GitHub and GitLab cards.
  const adoPart = String.raw`(?:(?!\. )[^/\n])+`;
  const ado = pushes(String.raw`to (${adoPart}\/${adoPart}\/${adoPart}) on Azure DevOps and opens a pull request there through its REST API, with the daemon's Azure DevOps credential; merge stays human\.`).exec(c)?.[1];
  if (ado !== undefined) return `Pushes your changes as a new branch to ${ado} on Azure DevOps and opens a pull request there. Merging stays yours.`;
  // studio#1543 (R-B delta): the GitHub and forge-host cards are matched through crew's whole fixed sentence, which
  // holds a `;` ("; merge stays human"): Microsoft's Azure DevOps naming restrictions bar `;` from project and Git
  // repository names (organization names are letters, digits and hyphens), so an Azure DevOps name can never spell
  // one of these cards.
  const gh = pushes(String.raw`to ([\w.-]+\/[\w.-]+) on GitHub and opens a pull request there; merge stays human\.`).exec(c)?.[1];
  if (gh !== undefined) return `Pushes your changes as a new branch to ${gh} on GitHub and opens a pull request there. Merging stays yours.`;
  // studio#1543: crew's host-named forge cards: a GitLab project (gitlab.com, or a self-managed host declared in
  // forgeHosts) gets a merge request, a declared GitHub host a pull request.
  const forge = pushes(String.raw`to ([\w.-]+(?:\/[\w.-]+)+) on ([\w.-]+)(?: \(declared a Git(?:Hub|Lab) host in forgeHosts\))? and opens a (pull|merge) request there(?: \(or updates the one already open for it\))? with (?:gh|glab)'s sign-in for \2; merge stays human\.`).exec(c);
  if (forge !== null) {
    const [, path, host, kind] = forge;
    return `Pushes your changes as a new branch to ${path} on ${host === 'gitlab.com' ? 'GitLab' : host} and opens a ${kind} request there. Merging stays yours.`;
  }
  const host = pushes(String.raw`to origin \(([^)\s]+)\) and opens a pull request only if`).exec(c)?.[1];
  if (host !== undefined) {
    return `Pushes your changes as a new branch to ${whose} on ${host}. A pull request opens only if that is a GitHub host you’re signed in to; otherwise the branch is the delivery.`;
  }
  if (pushes('to origin and opens a pull request').test(c)) {
    return `Pushes your changes as a new branch to ${whose} and opens a pull request. Merging stays yours.`;
  }
  // studio#1543: no closed list of hosts — crew's set of forges grows (GitLab, declared hosts).
  return `Pushes your changes as a new branch to ${whose}. Whether a pull or merge request opens depends on where that origin is hosted.`;
}

/** A run's repository name as the registry knows it (`repo_ref`), when it is a plain name. */
export function repoNameOf(view: SessionView): string | null {
  const ref = (view.session as { repo_ref?: unknown }).repo_ref;
  return typeof ref === 'string' && /^[\w.-]+$/.test(ref) ? ref : null;
}

/** The Desk's headline when a needs source failed or timed out (UI-CONTRACT §5 `partial`): the
 *  number is a floor, said so — "At least 3 things need you." */
export function atLeastHeadline(count: number): string {
  return count === 1 ? 'At least 1 thing needs you.' : `At least ${count} things need you.`;
}

/** A row verb as the Desk shows it (UI-CONTRACT §5: no trailing "›" on buttons). The models keep
 *  their labels; only the rendered word drops the glyph. */
export function deskVerb(label: string): string {
  return label.replace(/\s*›\s*$/u, '');
}
