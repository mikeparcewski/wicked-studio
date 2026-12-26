import type { RunLiveness, SystemAttention, SystemCli, SystemRun } from '../api/system.js';
import type { SystemStore } from '../store/systemSnapshot.js';

/**
 * NERVE CENTER'S VERDICT (DES-SYSTEM-VIEW, "The rail entry"): green, yellow or red, and the worst
 * item in words. Pure, so the rule is pinned by tests:
 *
 *  - green ONLY over a successful, fresh read with nothing in attention — a read that failed, has
 *    not answered yet, or is older than {@link STALE_MS} is yellow "can't reach crew", never green;
 *  - red when something blocks work (an attention item at level red), yellow when something needs
 *    a look but work still flows.
 *
 * Against a crew with the snapshot, attention is crew's `attention[]`. Against an older crew it is
 * folded here from what that crew can say: `/health`, the governance block of `/diagnostics`, the
 * socket, and the needs-you count the Desk already shows.
 */

/** An answer older than this is stale: the tile says it can't reach crew, never green. */
export const STALE_MS = 75_000;

export type NerveTone = 'green' | 'yellow' | 'red';

/** Why the tile reads what it reads: `fresh` is the only state that can be green. */
export type NerveRead = 'fresh' | 'checking' | 'failed' | 'stale' | 'slow';

export interface NerveState {
  tone: NerveTone;
  read: NerveRead;
  /** The worst item, in words ("gateway down", "all clear", "can't reach crew"). */
  words: string;
  /** Every item, worst first (the dashboard's Needs attention strip). */
  attention: SystemAttention[];
  /** How many things need a look, from the items the words are made of (the tile's badge). 0: nothing to count, as when only
   *  the live updates are paused or crew gives no answer; the tone and the words say those. */
  count: number;
  /** A quiet note that never changes the tone ("Not set up: OpenCode — optional"), or absent. */
  info?: string | null;
}

export const CANT_REACH = "can't reach crew";
export const ALL_CLEAR = 'all clear';
export const CHECKING = 'checking crew';
/** wicked-crew#1950: crew answers, but a Nerve Center read ran out of studio's time. Yellow, never green. */
export const SLOW = 'crew is slow to answer';

type Signals = Pick<SystemStore, 'mode' | 'health' | 'healthAt' | 'healthError' | 'snapshot' | 'snapshotAt' | 'snapshotError' | 'governance' | 'governanceAt'>
  & Partial<Pick<SystemStore, 'slow'>>;

const item = (id: string, level: SystemAttention['level'], panel: SystemAttention['panel'], text: string, reason: string | null, remedy: string | null, action: SystemAttention['action'] = null): SystemAttention =>
  ({ id, level, panel, text, reason, remedy, action });

/** Red first, then yellow; within a level the order given (crew orders by how much work it blocks). */
export function worstFirst(items: readonly SystemAttention[]): SystemAttention[] {
  return [...items.filter((a) => a.level === 'red'), ...items.filter((a) => a.level !== 'red')];
}

/** The id of studio's own "live updates paused" item: said on the Nerve Center, never counted as a thing that needs you. */
export const SOCKET_ID = 'studio-socket';
/** The id of an older crew's one item for everything that waits on you. */
const WAITING_ID = 'waiting-on-you';

/**
 * The studio-side items no crew can know: the live socket. Said in both modes.
 */
function socketItems(ws: 'connecting' | 'connected' | 'disconnected'): SystemAttention[] {
  return ws === 'disconnected'
    ? [item(SOCKET_ID, 'yellow', 'infra', 'live updates paused', 'Studio lost its live connection to crew, so pages stop updating on their own.', 'It reconnects by itself. Reload the page if it does not.')]
    : [];
}

/** The id crew gives "fewer than two agents signed in, so none can review another's work". */
export const ONE_REVIEWER_ID = 'cli:one-reviewer';

/** The CLI a "signed out while a job needs it" item names (`cli:out:<key>`), or null. */
export function cliInUse(a: SystemAttention): string | null {
  return a.panel === 'clis' && a.id.startsWith('cli:out:') ? a.id.slice('cli:out:'.length) : null;
}

const escapeRe = (w: string): string => w.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');

/** Whether an attention item names a seat in its words ("pi signed out", "(codex benched)"): crew says the
 *  seats a held job's reviewer or failover waits on inside the job's own item. */
function names(a: SystemAttention, c: SystemCli): boolean {
  const said = `${a.text} ${a.reason ?? ''} ${a.remedy ?? ''}`.toLowerCase();
  // A whole word: `pi` is not inside "pipeline", and `pi#2` is its own seat.
  const word = (w: string): boolean => w !== '' && new RegExp(`(^|[^\\w#-])${escapeRe(w.toLowerCase())}($|[^\\w#-])`).test(said);
  return word(c.key) || word(c.name);
}

/** Fewer than two distinct agents signed in (a benched one still is; `claude#2` is claude's): no different
 *  agent can review. Said by crew as `cli:one-reviewer`; read here too, for a crew that sends no such item. */
export function tooFewToReview(clis: readonly SystemCli[], attention: readonly SystemAttention[] = []): boolean {
  if (attention.some((a) => a.id === ONE_REVIEWER_ID)) return true;
  if (clis.length === 0 || clis.some((c) => c.state === 'unknown')) return false;
  return new Set(clis.filter((c) => c.state === 'signed_in' || c.state === 'benched').map((c, i) => (c.key ?? `#${i}`).split('#', 1)[0] || `#${i}`)).size < 2;
}

/** A signed-out seat that work needs: a job's step is on it (`cli:out:<key>`), or a JOB's own item names it
 *  (the reviewer or failover a held job waits on). A system row that merely mentions a CLI (the seat
 *  images' "not needed until signed in: pi") is no need. */
export function seatNeeded(c: SystemCli, attention: readonly SystemAttention[]): boolean {
  return attention.some((a) => cliInUse(a) === c.key || (a.panel === 'runs' && names(a, c)));
}

/**
 * The signed-out CLIs nothing needs (operator 2026-11-05: "people aren't going to have all the cli's"):
 * no job needs them ({@link seatNeeded}). They are OPTIONAL, said quietly, never a reason for yellow.
 * None is optional while too few agents are signed in to review: then any one of them is the fix.
 */
export function notSetUp(clis: readonly SystemCli[], attention: readonly SystemAttention[]): SystemCli[] {
  if (tooFewToReview(clis, attention)) return [];
  return clis.filter((c) => c.state === 'signed_out' && !seatNeeded(c, attention));
}

/** "Not set up" only when crew counted this week and the CLI did nothing; an unread week says "Signed out". */
export const neverWorked = (c: SystemCli): boolean => c.units === 0;

/** "Not set up: OpenCode — optional"; one that worked (or whose week is unread) is "Signed out: Pi — optional"; null with none. */
export function notSetUpWords(clis: readonly SystemCli[], attention: readonly SystemAttention[]): string | null {
  const out = notSetUp(clis, attention);
  if (out.length === 0) return null;
  const never = out.filter(neverWorked).map((c) => c.name);
  const before = out.filter((c) => !neverWorked(c)).map((c) => c.name);
  const parts = [never.length > 0 ? `Not set up: ${never.join(', ')}` : null, before.length > 0 ? `Signed out: ${before.join(', ')}` : null].filter((x): x is string => x !== null);
  return `${parts.join(' · ')} — optional`;
}

/** An older crew's attention, folded from what it can say (the old Health dot's signals, plus the
 *  needs-you count). */
export function fallbackAttention(s: Signals, waitingOnYou: number): SystemAttention[] {
  const out: SystemAttention[] = [];
  const g = s.governance;
  if (g.kind === 'ok' && g.governance.store === null) {
    out.push(item('governance-store', 'red', 'governance', 'no evidence store', 'Crew found no governance store, so check results wait in a holding file and are not recorded.', 'See Governance below, then restart crew once its state home is fixed.'));
  }
  if (g.kind === 'ok') {
    for (const f of g.governance.findings.filter((x) => x.severity === 'error')) {
      out.push(item(`governance-${f.kind}`, 'red', 'governance', 'governance problem', f.message, 'See Governance below.'));
    }
  }
  if (s.health !== null && s.health.status !== undefined && s.health.status !== 'ok') {
    out.push(item('crew-status', 'yellow', 'infra', `crew reports ${s.health.status}`, `Crew answered its health check with "${s.health.status}".`, 'See Infra below.'));
  }
  if (g.kind === 'error') out.push(item('governance-read', 'yellow', 'governance', "governance can't be read", g.message, 'Re-check, or see Governance below.', { kind: 'recheck', target: 'governance' }));
  if (g.kind === 'ok') {
    for (const f of g.governance.findings.filter((x) => x.severity === 'warning')) {
      out.push(item(`governance-${f.kind}`, 'yellow', 'governance', 'governance warning', f.message, 'See Governance below.'));
    }
  }
  if (waitingOnYou > 0) {
    out.push(item(WAITING_ID, 'yellow', 'runs', waitingOnYou === 1 ? '1 thing waits on you' : `${waitingOnYou} things wait on you`, 'Work is held until you answer.', 'Open the Desk and answer it.'));
  }
  return out;
}

/** The verdict. `now` is the caller's clock, so staleness moves while nothing else does. */
export function nerveState(s: Signals, ws: 'connecting' | 'connected' | 'disconnected', waitingOnYou: number, now: number): NerveState {
  const unreachable = (read: NerveRead, why: string): NerveState => {
    const reach = item('crew-unreachable', 'yellow', 'infra', CANT_REACH, why, 'Check that crew is running, then Re-check.', { kind: 'recheck', target: 'crew' });
    return { tone: 'yellow', read, words: CANT_REACH, attention: [reach, ...socketItems(ws)], count: 0 };
  };
  const checking = (): NerveState => ({ tone: 'yellow', read: 'checking', words: CHECKING, attention: [], count: 0 });

  // wicked-crew#1950: the failed read only ran out of studio's time while crew answered other reads: the same failed
  // read (never green, never fresh, nothing served from it), said as slow rather than "can't reach". The age of the
  // last full answer is said once it is past what the Nerve Center trusts.
  const slow = (lastAt: number | null): NerveState => {
    const age = lastAt === null ? null : now - lastAt;
    const old = lastAt === null ? ' It has not given a full answer yet.'
      : age !== null && age > STALE_MS ? ` Its last full answer is ${Math.max(1, Math.round(age / 60_000))} min old.` : '';
    const it = item('crew-slow', 'yellow', 'infra', SLOW, `Crew is answering, but a read got no answer in time (${s.slow ?? ''}). The host may be busy.${old}`, 'Wait a moment, then Re-check.', { kind: 'recheck', target: 'crew' });
    return { tone: 'yellow', read: 'slow', words: SLOW, attention: [it, ...socketItems(ws)], count: 0 };
  };
  if (s.healthError !== null && s.slow != null) return slow(s.mode === 'system' ? s.snapshotAt : s.healthAt);
  if (s.healthError !== null) return unreachable('failed', `Crew's health check failed: ${s.healthError}`);
  if (s.healthAt === null) return checking();
  if (now - s.healthAt > STALE_MS) return unreachable('stale', 'Crew has not answered for a while; the last answer is too old to trust.');

  let attention: SystemAttention[];
  if (s.mode === 'system') {
    if (s.snapshotError !== null && s.slow != null) return slow(s.snapshotAt);
    if (s.snapshotError !== null) return unreachable('failed', `Crew's system snapshot could not be read: ${s.snapshotError}`);
    if (s.snapshotAt === null || s.snapshot === null) return checking();
    if (now - s.snapshotAt > STALE_MS) return unreachable('stale', "Crew's system snapshot is too old to trust.");
    // A ranked crew's list is kept in crew's order; an older snapshot's is worst first.
    const info = notSetUpWords(s.snapshot.clis, s.snapshot.attention);
    if (s.snapshot.ranked === true) return { ...systemVerdict([...s.snapshot.attention, ...socketItems(ws)], s.snapshot.unresolved?.length ?? 0), info };
    return { ...systemVerdict(worstFirst([...s.snapshot.attention, ...socketItems(ws)]), 0), info };
  } else if (s.mode === 'fallback') {
    if (s.governance.kind === 'unread') return checking();
    // The governance answer must be as fresh as the health one (a read that failed keeps no clock).
    if (s.governance.kind !== 'error' && (s.governanceAt === null || now - s.governanceAt > STALE_MS)) {
      return unreachable('stale', "Crew's governance answer is too old to trust.");
    }
    attention = worstFirst([...fallbackAttention(s, waitingOnYou), ...socketItems(ws)]);
  } else {
    return checking();
  }
  const top = attention[0];
  if (top === undefined) return { tone: 'green', read: 'fresh', words: ALL_CLEAR, attention, count: 0 };
  // The needs-you item stands for all the things it names.
  const count = attention.filter((a) => a.id !== SOCKET_ID).reduce((n, a) => n + (a.id === WAITING_ID ? waitingOnYou : 1), 0);
  return { tone: top.level === 'red' ? 'red' : 'yellow', read: 'fresh', words: top.text, attention, count };
}

/** Dollars in words ("$12.40", "$0.42"). */
export function spendWords(usd: number): string {
  return `$${usd >= 100 ? Math.round(usd).toLocaleString() : usd.toFixed(2)}`;
}

/** "16 jobs to tidy up ($4.20 spent)" (no spend said when none is known). ONE phrase for stale work everywhere —
 *  Needs you, the Desk, Nerve Center and the project home (live nit 2026-10-27: "to resolve" vs "to tidy up"). */
export function toResolveWords(n: number, usd: number | null): string {
  return `${n} ${n === 1 ? 'job' : 'jobs'} to tidy up${usd !== null && usd > 0 ? ` (${spendWords(usd)} spent)` : ''}`;
}

/** A system item that stops work (crew's `prevents`; an older snapshot's red), not one that slows it. */
export function preventsWork(a: SystemAttention): boolean {
  return a.panel !== 'runs' && (a.kind === 'prevents' || ((a.kind === null || a.kind === undefined) && a.level === 'red'));
}

/**
 * A system item as the tile says it: a short summary of what kind of thing is wrong ("disk low",
 * "a service is down", "no reviewer free"), never the item's own title (crew's words, which can be a
 * job's title or a probe's output).
 */
export function systemSummary(a: SystemAttention): string {
  const said = `${a.id} ${a.text}`.toLowerCase();
  if (a.panel === 'infra') {
    if (/disk/.test(said)) return 'disk low';
    if (/\bload\b/.test(said)) return 'machine busy';
    if (/socket|live updates/.test(said)) return 'live updates paused';
    return a.level === 'red' || /\bdown\b/.test(said) ? 'a service is down' : 'a service needs a look';
  }
  if (a.panel === 'clis') {
    if (a.id === ONE_REVIEWER_ID) return 'sign in a second helper';
    if (/bench|quota|429|rate.?limit/.test(said)) return 'a helper is resting';
    if (/sign/.test(said)) return 'a helper is signed out';
    return 'a helper needs a look';
  }
  if (a.panel === 'governance') return /judge|reviewer/.test(said) ? 'no reviewer free' : 'governance needs a look';
  return 'something needs a look';
}

/**
 * THE VERDICT against a crew with the snapshot: ONE derivation for the rail tile, the page's pill and
 * its sentence.
 *  - red only when the SYSTEM prevents work (a system item crew marks `prevents`; red on an older snapshot);
 *  - yellow when the system slows work, a job waits on you, or work is left unresolved (never green
 *    over stale jobs, operator rule);
 *  - green only when attention and unresolved are both empty.
 * The words are a summary ("disk low", "2 need you", "3 need a look (disk low, 2 jobs)", "3 to tidy up", "all clear"), never an item's title;
 * studio's paused socket is its own last part, outside the count ("1 needs you · live updates paused", studio#1469).
 */
function systemVerdict(attention: SystemAttention[], unresolved: number): NerveState {
  // studio#1469: studio's paused socket is said as its own part, never in the count crew's items make (the badge's).
  const paused = attention.some((a) => a.id === SOCKET_ID);
  const crew = attention.filter((a) => a.id !== SOCKET_ID);
  const system = crew.filter((a) => a.panel !== 'runs');
  const waiting = crew.length - system.length;
  const stops = system.filter(preventsWork);
  const lead = stops[0] ?? system[0];
  const parts: string[] = [];
  const said = lead === undefined ? null : system.length > 1 ? `${systemSummary(lead)} and ${system.length - 1} more` : systemSummary(lead);
  // studio#1429: with system items and jobs both waiting, the total is the badge's (every item crew sent), then the split.
  if (said !== null && waiting > 0) parts.push(`${crew.length} need a look (${said}, ${waiting} ${waiting === 1 ? 'job' : 'jobs'})`);
  else if (said !== null) parts.push(said);
  else if (waiting > 0) parts.push(`${waiting} ${waiting === 1 ? 'needs' : 'need'} you`);
  // Work left to tidy up is counted only when nothing else is, in the words and in the count.
  const count = crew.length > 0 ? crew.length : unresolved;
  if (parts.length === 0 && count > 0) parts.push(`${count} to tidy up`);
  if (paused) parts.push(systemSummary(attention.find((a) => a.id === SOCKET_ID)!));
  const tone: NerveTone = stops.length > 0 ? 'red' : parts.length > 0 ? 'yellow' : 'green';
  return { tone, read: 'fresh', words: parts.length === 0 ? ALL_CLEAR : parts.join(' · '), attention, count };
}

/** The tile's state word for an accessible name ("Nerve Center: gateway down, work is blocked"). */
export function toneWord(tone: NerveTone): string {
  return tone === 'green' ? 'nothing needs you' : tone === 'yellow' ? 'needs a look' : 'work is blocked';
}

const LIVENESS_ORDER: Record<RunLiveness, number> = { waiting_on_you: 0, held: 1, stalled: 2, quiet: 3, working: 4 };

export const LIVENESS_WORD: Record<RunLiveness, string> = {
  waiting_on_you: 'waiting on you',
  held: 'held',
  stalled: 'stalled',
  quiet: 'quiet',
  working: 'working',
};

/** Unfinished runs, worst first — crew's order (api-types 0.136.0): waiting on you, held, stalled, quiet,
 *  working; oldest evidence first within. */
export function runsWorstFirst(runs: readonly SystemRun[]): SystemRun[] {
  return [...runs].sort((a, b) => (LIVENESS_ORDER[a.liveness] - LIVENESS_ORDER[b.liveness]) || ((a.lastEventAt ?? 0) - (b.lastEventAt ?? 0)));
}

/** A percentage (0..100) in words; `null` stays "—". */
export function percent(v: number | null): string {
  return v === null ? '—' : `${Math.round(v)}%`;
}

/** A duration in words: "42 s", "3.5 min", "1.2 h"; `null` stays "—". */
export function duration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
