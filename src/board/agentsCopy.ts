import { authOf, benchRetry, commandDisplay, otherReady, qeAvailable, rowForKey, workAdmissionOf, type AgentIssue, type AgentRow } from './agentsModel.js';
import { displayText } from './homePath.js';
import { relTime } from './relTime.js';
import { cliLabel } from './seatNames.js';
import { isProfileKey, signInKeyOf } from '../store/composerSeats.js';

/**
 * THE AGENTS MODAL'S WORDS (DES-seats-page §4.1): one entry per issue code, studio-owned. The only
 * interpolations are the allowlist of §4.3 — agent and binary names, version strings, counts and
 * relative times. Error prose goes to `tech` (Technical details); the stopped-runtime status
 * is shown directly after masking paths. Copy
 * buttons copy only `login_invocation`, `logout_invocation`, `<binary> --version` (§4.4), or a setup command
 * crew's service named in its own words ({@link crewCommand}: the cluster setup, a helper's install).
 */

export interface CopyCommand {
  /** What the clipboard gets (crew's line verbatim). */
  line: string;
  /** What the page shows (`$HOME` for the home directory). */
  display: string;
  /** The accessible name's noun ("sign-in", "sign-out", "version check"). */
  label: string;
}

export interface FixStep {
  lead: string;
  text: string;
  commands: CopyCommand[];
  note: string | null;
  /** This step carries the "I've signed in: check again" block. */
  check?: boolean;
  /** This step carries the container Sign in button (the login hooks, crew#1006). */
  signIn?: boolean;
  /** Steps that belong to this choice (rendered a, b under it). */
  sub?: FixStep[];
  /** Show `sub` behind a disclosure with this label (an optional procedure, codex r10 HIER). */
  subLabel?: string;
  /** Internals for this one step, behind its own disclosure (env vars stay out of the default layer). */
  tech?: { summary: string; text: string };
}

export interface IssueCopy {
  title: string;
  what: string;
  why: string;
  fix: FixStep[];
  tech: string | null;
  /** The disclosure's label when it carries a how-to, not diagnostics (default "Technical details"). */
  techSummary?: string;
}

function cmd(line: string | null, label: string): CopyCommand[] {
  return line === null ? [] : [{ line, display: commandDisplay(line), label }];
}

function step(lead: string, text = '', commands: CopyCommand[] = [], note: string | null = null): FixStep {
  return { lead, text, commands, note };
}

function names(rows: readonly AgentRow[]): string {
  const n = rows.map((r) => r.name);
  if (n.length <= 1) return n[0] ?? '';
  return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}

/** "3 jobs" / "1 job". */
function jobs(n: number): string {
  return `${n} ${n === 1 ? 'job' : 'jobs'}`;
}

/**
 * Whether the helper truly can't be used on the floor that runs it.
 *
 * The engine benching it as `not_installed` always counts (the program that runs it was missing). Crew's
 * version reading probes THIS computer (a null source: not on the daemon's PATH), which decides only when
 * this computer's program is the one used: on the host floor, or on the container floor for a helper whose
 * sign-in runs on this computer (`sign_in_on: 'host'`: codex, pi, opencode) and isn't signed in yet. On the
 * container floor a helper runs from its seat image and claude and copilot sign in through a login container,
 * so a missing host program is not "not installed" there. A crew that doesn't say where sign-in runs leaves a
 * container helper signable: a sign-in that needs this computer's program then says so (crew's
 * `cli_not_installed`, C3).
 */
export function helperNotInstalled(row: AgentRow): boolean {
  if (row.seat.recent_bench?.kind === 'not_installed') return true;
  if (!(row.seat.version?.install_source === null && row.seat.version.installed === null)) return false;
  if (row.seat.sign_in !== 'container') return true;
  // A stopped runtime is the first thing to fix on the container floor (its own card says so).
  if (helperRuntimeDown(row) !== null) return false;
  // crew's `auth` wins over the legacy boolean (a rejected credential can read signed_out with signed_in true).
  return row.seat['sign_in_on'] === 'host' && authOf(row.seat) !== 'signed_in';
}

/** crew#1844: crew's words for a state home whose Kubernetes cluster was never set up (crew `NO_CLUSTER_LEAD`). */
const NO_CLUSTER_RE = /^No Kubernetes cluster is set up\b/i;

/** A stopped runtime, or a cluster never set up, prevents the sign-in probe itself, rather than reporting a signed-out
 *  helper. The words are short enough for a list row's status: for no cluster, crew's lead sentence only (its command
 *  and state-home path are read from the raw words by {@link helperRuntimeCommand}, coord r2 on #1387). */
export function helperRuntimeDown(row: AgentRow): string | null {
  const health = row.seat.health;
  const message = health?.status === 'inactive' ? health.message ?? row.seat.council_ineligible_reason : null;
  if (typeof message !== 'string') return null;
  const text = message.trim();
  if (NO_CLUSTER_RE.test(text)) return displayText(/^[^.`\n]*/.exec(text)![0].trim());
  return /^(?:Docker(?: Desktop)?|Rancher(?: Desktop)?|Kubernetes) (?:isn.t|is not) running[.!]?$/i.test(text) ? displayText(message) : null;
}

/** A command shape studio offers with Copy: the engine CLI (by path or name), an `npx` / `npm install -g` install, or the
 *  GitHub and git setup commands; never a placeholder (`<…>`) or a stray shell character. */
const COMMAND_SHAPE = /^(?:(?:[^\s']*|[^\s']*'[^']*)wicked-core'? (?:cluster|seat-image) \S|npx \S|npm (?:install|i) (?:-g|--global) \S|gh auth login\b|git config --global \S)/;
const UNSAFE = /[<>|;&$`\\]/;

/**
 * The one setup command crew's own sentence names, so studio can offer it with Copy: the first backticked span that is a
 * command (crew#1844: the cluster setup, filled in with this computer's engine and state home; an image build), else a
 * helper's `npm install -g …` (core#1845: the package the seats run). Spans that are names, tags, examples or templates
 * with `<placeholders>` are passed over. `null` when the sentence names none. Read it from crew's RAW words: the copied
 * line must be crew's, not the display masking of it.
 */
export function crewCommand(text: string): string | null {
  for (const m of text.matchAll(/`([^`\n]{3,400})`/g)) {
    const span = (m[1] ?? '').trim();
    if (COMMAND_SHAPE.test(span) && !UNSAFE.test(span.replace(/'[^']*'/g, "''"))) return span;
  }
  return /\bnpm (?:install|i) (?:-g|--global) [@a-z0-9_./-]*[a-z0-9]/i.exec(text)?.[0] ?? null;
}

/** The setup command a runtime-down helper's raw roster words name (crew#1844's cluster setup), for Copy. */
export function helperRuntimeCommand(row: AgentRow): string | null {
  const health = row.seat.health;
  const message = health?.status === 'inactive' ? health.message ?? row.seat.council_ineligible_reason : null;
  return typeof message === 'string' && NO_CLUSTER_RE.test(message.trim()) ? crewCommand(message) : null;
}

/** What is stopped (or missing) and how to fix it, from crew's runtime-down words: the k8s runner's seats need
 *  Kubernetes ("Kubernetes isn't running"), or a cluster set up for them first (crew#1844, with crew's command); the
 *  container runtime's need Docker or Rancher. */
export function runtimeStart(message: string): { title: string; what: string; button: string; step: string; noCluster: boolean } {
  if (NO_CLUSTER_RE.test(message.trim())) {
    return {
      title: 'Kubernetes isn’t set up for helpers yet',
      what: 'no Kubernetes cluster is set up for helpers',
      button: 'Set up Kubernetes',
      step: 'With Rancher Desktop running and Kubernetes on, run the setup command once in a terminal (Nerve Center names it),',
      noCluster: true,
    };
  }
  return /kubernetes/i.test(message)
    ? { title: message, what: 'Kubernetes is stopped', button: 'Start Kubernetes', step: 'Start Rancher Desktop with Kubernetes on,', noCluster: false }
    : { title: message, what: 'Docker or Rancher is stopped', button: 'Start Docker or Rancher', step: 'Start Rancher Desktop,', noCluster: false };
}

/** The step for a runtime-down helper: with crew's command, "run this"; without one, where to find it. */
export function runtimeStep(start: ReturnType<typeof runtimeStart>, command: string | null): string {
  return start.noCluster && command !== null ? 'With Rancher Desktop running and Kubernetes on, run this once in a terminal,' : start.step;
}

/**
 * `containerSignIn`: studio signs this agent in with a button (the container hooks, crew#1006), so its
 * sign-in steps say so and never name a terminal command.
 */
export function issueCopy(issue: AgentIssue, row: AgentRow, rows: readonly AgentRow[], now: number, containerSignIn = false): IssueCopy {
  const runtime = helperRuntimeDown(row);
  if (runtime !== null) {
    const start = runtimeStart(runtime);
    const command = helperRuntimeCommand(row);
    return {
      title: start.title,
      what: `Studio can’t check ${row.name} while ${start.what}.`,
      why: 'This helper can’t take work yet.',
      fix: [step(runtimeStep(start, command), 'then check again.', cmd(command, 'cluster setup'))],
      tech: null,
    };
  }
  if (helperNotInstalled(row)) {
    // core#1845: a container helper whose sign-in runs this computer's own program can still press Sign in: crew's
    // refusal then names the install command, which the result line offers with Copy.
    const signable = containerSignIn && row.seat.sign_in === 'container';
    return {
      title: `${row.name} isn’t installed on this computer`,
      what: `Studio can’t start ${row.name} here yet.`,
      why: 'It can’t take work until it is installed.',
      fix: signable
        ? [step(`Install ${row.name} on this computer,`, 'or turn it off in the helpers choice.'),
          { ...step('Then sign in here.', `If ${row.name} is still missing, studio shows the command that installs it, with Copy.`), signIn: true, check: true }]
        : [step(`Install ${row.name} on this computer,`, 'or turn it off in the helpers choice.')],
      tech: null,
    };
  }
  const code = issue.code;
  const name = row.name;
  // The bench facts come from the issue itself (crew's params), so a folded reviewer's issue speaks for its own
  // seat; the row's own bench fills in what the params leave out (and its reason, for Technical details).
  const p = issue.params ?? {};
  // The bench of the seat that sent the issue (codex S4 r5): never another seat's history or retry time.
  const own = issue.bench ?? null;
  const pStr = (k: string): string | null => (typeof p[k] === 'string' ? (p[k] as string) : null);
  const runs = typeof p['runs'] === 'number' ? p['runs'] : (own?.runs ?? 0);
  const lastIso = pStr('last_at') ?? own?.last_at ?? null;
  const liftsIso = pStr('lifts_at') ?? own?.lifts_at ?? null;
  const lastAt = lastIso !== null && Number.isFinite(Date.parse(lastIso)) ? relTime(Date.parse(lastIso), now) : null;
  const retry = liftsIso !== null ? benchRetry({ lifts_at: liftsIso }) : null;
  const bench = own;
  // Crew's window, said as studio's retry; never as the provider's reset (api-types: lifts_at is NOT a reset).
  const retryLine = retry === null ? '' : ` Studio’s service leaves it out of new jobs for now: ${retry}, or sooner if one of its steps or a sign-in check succeeds.`;
  const notReset = retry === null ? '' : ' That time is studio’s own retry, not when your plan resets; your provider’s account page shows that.';
  const probed = typeof row.seat.probed_at === 'string' && Number.isFinite(Date.parse(row.seat.probed_at)) ? relTime(Date.parse(row.seat.probed_at), now) : null;
  const qe = qeAvailable(rows);
  /** "Sign in again": the container Sign in button for a container agent (codex r7), else its own command. */
  const again = (lead: string): FixStep => (containerSignIn ? { ...step(lead.replace(/:$/, ' here.')), signIn: true } : step(lead, '', cmd(row.login, 'sign-in')));
  switch (code) {
    case 'signed_out': {
      const others = otherReady(rows, row.key);
      const tool = isProfileKey(row.key) ? rowForKey(rows, signInKeyOf(row.key))?.name ?? cliLabel(signInKeyOf(row.key)) : null;
      const signIn = tool !== null
        ? { ...step(`Sign in to ${tool}.`, `${name} uses ${tool}’s sign-in, so signing in there covers both.`), signIn: true }
        : containerSignIn
        ? { ...step('Sign in here.', row.seat['sign_in_on'] === 'host' || row.seat.sign_in !== 'container'
          ? `Studio opens ${name}’s own sign-in on this computer; follow its steps there.`
          : `Studio opens ${name}’s sign-in; follow its steps there.`), signIn: true }
        : row.login !== null
        ? step('Sign in from your terminal.', `Run this, then follow ${name}’s own sign-in steps (it may open your browser).`, cmd(row.login, 'sign-in'),
          'Studio never sees your password or token: the sign-in happens between your terminal and the provider.')
        : step('Sign in with its own command.', `Studio’s service sent no sign-in command for ${name}. Sign in the way its maker documents, then check again.`);
      return {
        title: 'Signed out',
        what: `${name} was signed out when studio last checked${probed !== null ? ` (${probed})` : ''}.`,
        why: `Until it is signed in it takes no chats, reviews or jobs.${others.length === 0 ? '' : ` Meanwhile ${names(others)} ${others.length === 1 ? 'is' : 'are'} ready: pick ${others.length === 1 ? 'it' : 'one'} in the new-job form.`}`,
        fix: [{ ...signIn, check: tool === null }],
        tech: row.tech.evidence,
      };
    }
    case 'auth_unknown':
      return {
        title: 'Sign-in couldn’t be read',
        what: `Studio’s service hasn’t got an answer yet about whether ${name} is signed in.`,
        why: 'Until it does, studio can’t say whether jobs and reviews will reach it.',
        fix: [step('Check sign-ins now', 'from the top of the page; the answer usually comes within a minute.'),
          // The container sign-in is a button here too (codex r4): an unknown reading keeps its way out.
          ...(containerSignIn || row.login !== null ? [again('If it stays unknown, sign in again:')] : [])],
        tech: row.tech.evidence,
      };
    case 'qe_blocked':
      return {
        title: 'No helper can run quality checks',
        what: `Quality checks need a helper that can start a fresh reviewer, with no memory of the work it is checking. No helper that is signed in can do that right now; ${name} can, once it is signed in.`,
        why: 'Until then, jobs that need a quality check (features, bug fixes, migrations) stop before delivery and wait for you.',
        fix: [
          step(`Sign ${name} in`, 'above. That fixes both problems.'),
          step('Or skip the check on a job', 'when you start it, with a reason. The job is labelled “quality check skipped”.'),
        ],
        tech: null,
      };
    case 'not_admitted':
      return {
        title: 'Not picked for work right now',
        what: `${name} looks signed in, but studio’s service won’t give it work at the moment.`,
        why: 'Jobs and reviews go to the other helpers until this clears. The reason is in Technical details.',
        fix: [
          step('Check again in a minute.', 'Studio’s service re-checks each helper on its own.'),
          again('If it keeps happening, sign in again:'),
        ],
        tech: row.tech.ineligible,
      };
    case 'codex_worktree':
      return {
        title: 'Skipped on jobs that work in a repository',
        what: `Studio’s service keeps ${name} off jobs that work in one repository. On a computer where its account needs a person to approve each command, every command it tries there comes back “approval request failed”, and a job running on its own has no one to approve.`,
        why: `Builds, fixes and tests in a repository go to the other helpers; ${name} still chats and reviews decisions.`,
        fix: [
          step('Leave it as it is (recommended).', qe === false ? 'Quality checks stay unavailable until a helper that can run them is signed in.' : ''),
          // crew#2013 retired the host opt-out (WICKED_CODEX_WORKTREE_OK): the container floor is the one way back.
          { ...step('Or run helpers in their own containers, where this doesn’t apply.', 'In a container each helper has its own account settings, so no command waits for an approval.'),
            tech: { summary: 'How to run helpers in containers', text: 'Start the service with WICKED_SEAT_FLOOR=container (the default). The engine benches codex only on the host floor, on runs bound to one repository (CODEX_WORKTREE_BENCH).' } },
        ],
        tech: null,
      };
    case 'repo_refused': {
      const wa = workAdmissionOf(row.seat, 'scoped_bound');
      return {
        title: 'Not given jobs in a repository right now',
        what: `Studio’s service won’t give ${name} jobs that work in one repository at the moment.`,
        why: `Builds, fixes and tests in a repository go to the other helpers; ${name} still chats.`,
        fix: [step('Check again in a minute.', 'Studio’s service re-checks each helper on its own; “Check sign-ins now” asks straight away.')],
        tech: wa?.reason_code ?? null,
      };
    }
    case 'no_host_boundary':
      return {
        title: 'Not checked on this computer',
        what: `${name} has no step-by-step check, and its writes are only limited by a sandbox tool around the repository. There is no sandbox tool on this computer, so nothing limits what it writes.`,
        why: 'A job or chat it takes part in can change files outside the work’s repository.',
        fix: [
          step('Pick a helper whose actions are checked', 'for now.'),
          step('Or run studio’s service on a computer with a sandbox tool', '(macOS has one built in; on Linux, install bubblewrap).'),
        ],
        tech: null,
      };
    case 'ungoverned':
      return {
        title: 'Nothing checks its actions',
        what: `${name} has no step-by-step check and no sandbox around its writes on this version, so its actions run unchecked.`,
        why: 'A job on it could change files that studio would normally stop it from touching.',
        fix: [step('Pick a helper whose actions are checked', 'for jobs and chats for now.')],
        tech: row.tech.disclosure,
      };
    case 'fence_scoped': {
      const checked = rows.filter((r) => r.key !== row.key && r.safe.word === 'Every action checked' && r.ready.tone !== 'fail');
      return {
        title: 'Chats without a repository can write anywhere',
        what: `${name} has no step-by-step check, so its writes are only limited when the work is in one repository (a job, or a chat tied to it). In a chat with no repository, nothing limits what it writes.`,
        why: 'Studio also leaves it out of chats that span several repositories, because no single repository limits it there.',
        fix: [
          step('Give it work in one repository.'),
          step('For chats with no repository,', checked.length > 0 ? `pick a helper whose actions are checked: ${names(checked)}.` : 'pick a helper whose actions are checked.'),
        ],
        tech: null,
      };
    }
    case 'version_unproven': {
      const v = row.version.word;
      const proven = /\(approved: (.+)\)/.exec(row.version.sub ?? '')?.[1] ?? null;
      if (v === 'Not found' && row.sign.word === 'Signed out') return {
        title: 'Its version hasn’t been confirmed',
        what: `Studio couldn’t read ${name}’s version. It is signed out and can’t take work right now.`,
        why: 'Studio needs to confirm its version before it can say which safety checks are available.',
        fix: [step(`Check that ${name} is installed,`, 'then sign in and check again.')],
        tech: row.tech.disclosure,
      };
      if (v === 'Not found') {
        const pv = row.seat.version_pin?.pinned ?? null;
        const pb = pv === null ? null : /\d+(?:\.\d+)+/.exec(pv)?.[0] ?? pv;
        return {
          title: 'Safety checks are off: its version couldn’t be read',
          what: `${name} didn’t answer when studio asked for its version, so studio can’t tell whether it is the approved build${pb !== null ? ` (${pb})` : ''}. Its safety checks switch off and its actions run unchecked.`,
          why: 'Nothing checks what it does, so a job on it could change files that studio would normally stop it from touching.',
          fix: [
            step('Don’t pick it for jobs for now.'),
            step('Check that it runs:', 'if this prints a version, use “Check sign-ins now”; studio also re-reads versions every few minutes.', cmd(`${row.binary} --version`, 'version check')),
          ],
          tech: row.tech.disclosure,
        };
      }
      if (row.version.sub === 'its version check didn’t answer') {
        return {
          title: 'Safety checks are off: its version check didn’t answer',
          what: `${name} ${v} is the approved build, but it didn’t answer studio’s last check of its version, so its safety checks switch off and its actions run unchecked.`,
          why: 'Nothing checks what it does until the check answers again, so a job on it could change files that studio would normally stop it from touching.',
          fix: [
            step('Don’t pick it for jobs for now.'),
            step('Check that it runs:', 'if this prints a version, use “Check sign-ins now”; studio also re-reads versions every few minutes.', cmd(`${row.binary} --version`, 'version check')),
          ],
          tech: row.tech.disclosure,
        };
      }
      return {
        title: 'Safety checks are off on this version',
        what: `You have ${name} ${v}.${proven !== null ? ` Studio’s safety checks were proven on ${proven}, so on this version they switch off and its actions run unchecked.` : ' Studio’s safety checks switch off on an unapproved version, so its actions run unchecked.'}`,
        why: 'Nothing checks what it does, so a job on it could change files that studio would normally stop it from touching.',
        fix: [
          step('Don’t pick it for jobs for now.'),
          step('Then turn its checks back on, either way:', `wait for the next studio update (it approves newer versions), or install the approved build${proven !== null ? ` ${proven}` : ''} with the same tool you installed it with and check the version:`, cmd(`${row.binary} --version`, 'version check')),
        ],
        tech: row.tech.disclosure,
      };
    }
    case 'quota':
      return {
        title: 'Out of quota',
        what: `${name} answered “quota exhausted” in ${jobs(runs)}${lastAt !== null ? `, most recently ${lastAt}` : ''}.${retryLine}`,
        why: `Other helpers take its part meanwhile, and reviews have one fewer voice.${notReset}`,
        fix: [
          step('Wait for your plan to reset.', 'Your provider’s account settings show the reset date.'),
          step('Or upgrade the plan', 'with your provider.'),
          step('Or leave it out of new work', 'until then: untick it when you start a job.'),
        ],
        tech: bench?.reason ?? null,
      };
    case 'usage_limit':
      return {
        title: 'Hit its usage limit',
        what: `${name} answered that it reached its usage limit in ${jobs(runs)}${lastAt !== null ? `, most recently ${lastAt}` : ''}.${retryLine}`,
        why: `Other helpers take its part meanwhile.${notReset}`,
        fix: [
          step('Wait for the limit to reset.', 'Your provider’s account settings show when.'),
          step('Or raise the plan’s limit', 'with your provider.'),
        ],
        tech: bench?.reason ?? null,
      };
    case 'benched':
      return {
        title: 'Held back after failed steps',
        what: `${name} failed in ${jobs(runs)}${lastAt !== null ? `, most recently ${lastAt}` : ''}.${retryLine}`,
        why: 'Other helpers take its part meanwhile; nothing is lost.',
        fix: [step('Nothing to do now.', 'If it keeps happening, check sign-ins, or leave it out of new work for a while.')],
        tech: bench?.reason ?? null,
      };
    case 'live_check_failed':
      return {
        title: 'Its sign-in didn’t answer a request',
        // One reading for both floors (crew#1095): on the host, the live request studio's service sends; in a
        // container, the agent's own last step there. Crew's line names which, in Technical details.
        what: `${name} reads as signed in, but the last request studio’s service sent it got no answer${probed !== null ? ` (${probed})` : ''}.`,
        why: 'Its next step may fail and move to another helper.',
        fix: [
          { ...step('Check again now.', 'A request it answers clears this.'), check: true },
          ...(containerSignIn || row.login !== null ? [again('If it keeps failing, sign in again:')] : []),
        ],
        tech: [typeof issue.message === 'string' && issue.message !== '' ? issue.message : null, row.tech.evidence].filter((x): x is string => x !== null).join('\n') || null,
      };
    case 'opt_in':
      return {
        title: 'Opt-in: known to stall',
        what: `${name} sometimes stops answering partway through a step, so new work leaves it out by default.`,
        why: 'Picking it can slow a job down while studio waits and moves its part to another helper.',
        fix: [row.issues.some((i) => i.code === 'version_unproven')
          ? step('Once its checks are back on,', 'pick it per job in the new-job form when you want it.')
          : step('Pick it per job', 'in the new-job form when you want it.')],
        tech: null,
      };
    case 'no_qe':
      return {
        title: 'Can’t run quality checks',
        what: `${name} can’t start a fresh, separate reviewer right now, which quality checks need.`,
        why: `It still builds, fixes and reviews decisions. ${qe === true ? 'Quality checks go to a helper that can run them.' : 'Right now no helper can run them.'}`,
        // The fix agrees with the why (agy #759 r2): with no agent able to run them, there is something to do.
        fix: [qe === true
          ? step('Nothing to do.', 'Studio’s service gives quality checks to a helper that can run them.')
          : step('Sign in a helper that can run them.', 'Until one is signed in, jobs that need a quality check wait for you before delivery.')],
        tech: null,
      };
    case 'unverified':
      return {
        title: 'Sign-in not confirmed',
        what: `${name}’s sign-in hasn’t been confirmed: it has no command that reports it, so studio goes by its saved sign-in. If a request fails because the sign-in has expired, studio marks it signed out.`,
        why: 'A job may start on it and move to another helper.',
        fix: [containerSignIn || row.login !== null ? again('If studio marks it signed out, sign in again:') : step('If studio marks it signed out,', 'sign in again with its own command.')],
        tech: row.tech.evidence,
      };
    case 'fallbacks': {
      const a = row.acp;
      return {
        title: 'Often starts fresh for each step',
        what: `${name}’s live session often fails to start or ends early, so studio starts it fresh for those steps instead.`,
        why: 'Work still happens; each of those steps starts from scratch and is slower.',
        fix: [step('No action required.', `For faster live sessions, reinstall ${name} with the same tool you installed it with.`)],
        tech: a === null ? null : [`${a.fallbacks} fresh starts in ${a.sessions} live sessions`, ...Object.entries(a.kinds).map(([k, v]) => `${k}: ${v}`)].join('\n'),
      };
    }
    case 'unknown':
      // A code this studio has no words for: crew's own line, in Technical details only (§4.3).
      return {
        title: 'Something else studio’s service noticed',
        what: `Studio’s service flagged ${name} for something this version of studio has no words for yet.`,
        why: 'The details below are the service’s own words.',
        fix: [step('Update studio when you can;', 'newer versions explain this.')],
        tech: [issue.wire ?? null, issue.message ?? null].filter((x): x is string => x !== null).join(': ') || null,
      };
  }
}

export const SEVERITY_WORD = { problem: 'Problem', warning: 'Warning', note: 'Note' } as const;
