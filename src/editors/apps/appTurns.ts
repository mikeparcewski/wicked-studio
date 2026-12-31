import { apiFetch } from '../../api/client.js';
import { ApiError, isRouteAbsent } from '../../api/errors.js';
import { readIndependentReviewStop } from '../../api/rigorPreview.js';
import type { AppDetail, AppDetailResponse, AppQueryResponse, AppSpec, AppTurnRecord as WireTurnRecord, SessionView } from '../../api/types.js';
import { seatLabel } from '../../board/seatNames.js';
import { KNOWLEDGE_SOURCE } from './knowledgeSeeds.js';
import type { ReadonlyAppDraft } from './appAdapter.js';

/**
 * THE APP'S CHAT (DES-APPS-001 §6.1, §6.2, §9.2; slice K5): every message to an app is ONE `apps-turn` run on crew
 * (build by a seat → crew's check → review by a distinct seat), and the chat is crew's record of those turns
 * (`AppDetail.turns`, crew api-types 0.185.0): no thread store of studio's own, so a reload and a second tab read the
 * same thread, version, pointer and turn state.
 *
 * Pure apart from the two calls ({@link sendTurn}, {@link createByChat}): the turn records as crew answers them (read
 * defensively: crew's answer is data), the words the chat shows for each (busy text while a run works, the change line
 * when it lands, the reason when it does not), and the suggestions the composer offers.
 */

/**
 * (studio#1295) A steering rule a refused turn broke, as crew records it (crew#1755, `AppTurnRule`: the rule's id as
 * Steering names it, and the judge's cite else its reason, one line, `''` when none was recorded). Newer than the
 * api-types pin, so it is typed here.
 */
export interface AppTurnRule { id: string; reason: string }

/** (crew#2277) What a running turn waits for a person to answer, in crew's words; absent on an older crew and while it works. */
export interface AppTurnWaiting { code: string; reason: string }

/** The questions the chat answers itself (the run's own gate row, with the engine's answers); any other is answered on the job. */
const ANSWERED_IN_CHAT = new Set(['review_refused', 'stand_in_needed']);
export const answeredInChat = (w: AppTurnWaiting | undefined): boolean => w !== undefined && ANSWERED_IN_CHAT.has(w.code);

function waitingOf(v: unknown): AppTurnWaiting | null {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const code = str(o['code'], 64);
  const reason = str(o['reason'], 2000);
  return code !== null && reason !== null && reason !== '' ? { code, reason } : null;
}

/** One turn as crew records it: crew api-types 0.185.0 `AppTurnRecord`, from the package (pin 0.216.0), with crew#1755's
 *  `rules` (absent when no broken rule refused the turn, and on a crew before it). */
export type AppTurnRecord = Omit<WireTurnRecord, 'state'> & {
  /** Every agent that built it, the last one (`builder`) included; absent on older turns. */
  builders?: string[];
  state: WireTurnRecord['state'] | 'awaiting_acceptance';
  rules?: AppTurnRule[];
  waiting?: AppTurnWaiting;
};

/** At most this many rules are shown on a turn (crew names every one in the reason). */
const RULES_MAX = 20;

/** Whether an id can be a Steering link: a lone surrogate (valid JSON, not valid UTF-16) cannot be URI-encoded (xreview r1). */
function linkable(id: string): boolean {
  try { encodeURIComponent(id); return true; } catch { return false; }
}

/** The broken rules on a record, read defensively: a malformed entry is dropped, an id is kept exactly as written. */
function rulesOf(v: unknown): AppTurnRule[] {
  if (!Array.isArray(v)) return [];
  const out: AppTurnRule[] = [];
  for (const r of v) {
    if (typeof r !== 'object' || r === null) continue;
    const id = (r as { id?: unknown }).id;
    if (typeof id !== 'string' || id === '' || id.length > 256 || out.some((x) => x.id === id) || !linkable(id)) continue;
    out.push({ id, reason: str((r as { reason?: unknown }).reason, 300) ?? '' });
    if (out.length === RULES_MAX) break;
  }
  return out;
}

const STATES = new Set(['running', 'awaiting_acceptance', 'landed', 'refused', 'failed', 'cancelled']);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);

/** The words a turn whose build made no change shows (crew's own, as new turns carry them: `no_change`). */
export const NO_CHANGE_WORDS = 'The builder made no change it could hand on. Nothing landed.';

/**
 * Records crew wrote before it had words of its own for them, read in today's words (at render; the stored record
 * is never rewritten): a build the engine failed for leaving no change reads as `no_change`, and a landed turn's
 * lines drop the worker skill's bookkeeping ("Counts: …", "Memories proposed …").
 */
function plainOld(t: AppTurnRecord): AppTurnRecord {
  let r = t;
  if (r.code === 'step_failed' && /left no change in the worktree/u.test(r.reason ?? '')) r = { ...r, code: 'no_change', reason: NO_CHANGE_WORDS };
  if (r.summary !== null) {
    const lines = r.summary.split('\n').filter((l) => !/^(Counts|Memories proposed)\b/iu.test(l.trim()));
    const joined = lines.join('\n').replace(/\s*Counts: .*$/u, '').trim();
    r = { ...r, summary: joined === '' ? null : joined };
  }
  return r;
}

/** crew's turn records, oldest first; a malformed record is dropped, never shown half-read. */
export function turnsOf(detail: AppDetail | null): AppTurnRecord[] {
  const raw = (detail as unknown as { turns?: unknown } | null)?.turns;
  if (!Array.isArray(raw)) return [];
  const out: AppTurnRecord[] = [];
  for (const r of raw.slice(-50)) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    const runId = str(o['runId'], 128);
    const message = str(o['message'], 8000);
    const state = o['state'];
    if (runId === null || message === null || typeof state !== 'string' || !STATES.has(state) || int(o['at']) === null) continue;
    const rules = state === 'refused' || state === 'failed' ? rulesOf(o['rules']) : [];
    const waiting = state === 'running' ? waitingOf(o['waiting']) : null;
    const builders = Array.isArray(o['builders']) ? o['builders'].flatMap((b) => { const k = str(b, 64); return k === null || k.trim() === '' ? [] : [k]; }).slice(0, 20) : [];
    out.push(plainOld({
      ...(waiting !== null ? { waiting } : {}),
      ...(rules.length > 0 ? { rules } : {}),
      ...(builders.length > 0 ? { builders } : {}),
      runId, message, state: state as AppTurnRecord['state'],
      at: int(o['at'])!, actor: str(o['actor'], 128) ?? '', about: Array.isArray(o['about']) ? o['about'].filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
      base: int(o['base']) ?? 0, endedAt: int(o['endedAt']), version: int(o['version']), change: str(o['change'], 300), summary: str(o['summary'], 600),
      builder: str(o['builder'], 64), reviewer: str(o['reviewer'], 64), code: str(o['code'], 64), reason: str(o['reason'], 2000),
    }));
  }
  return out;
}

/** Whether crew's daemon carries turn records at all (an older crew answers no `turns`). */
export function hasTurnLog(detail: AppDetail | null): boolean {
  return Array.isArray((detail as unknown as { turns?: unknown } | null)?.turns);
}

/** What a component id is, in words, from the spec ("chart “Breaches by region”"); `null` when it is gone. */
export function componentWords(spec: AppSpec | null, id: string): string | null {
  for (const p of spec?.pages ?? []) {
    const c = p.components.find((x) => x.id === id);
    if (c !== undefined) {
      const title = (c as { title?: unknown }).title;
      const kind = c.type === 'kpi' ? 'KPI' : c.type;
      return typeof title === 'string' && title !== '' ? `${kind} “${title.slice(0, 60)}”` : `${kind} ${id}`;
    }
  }
  return null;
}

const SEAT_WORDS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', pi: 'Pi', copilot: 'Copilot', agy: 'Antigravity', antigravity: 'Antigravity', opencode: 'OpenCode' };

/** "Built by Claude Code and Codex": every builder crew recorded for the turn. An older turn names only its last one. */
export function builtByWords(t: AppTurnRecord): string | null {
  if (t.builder === null) return null;
  if (t.builders === undefined) return `Last built by ${seatWord(t.builder)}`;
  const names = [...new Set([...t.builders, t.builder].map(seatWord))];
  return `Built by ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}` : names[0]!}`;
}

/** A seat key in words ("codex" → "Codex"). */
export function seatWord(key: string): string {
  return SEAT_WORDS[key] ?? seatLabel({ key });
}

const STEP_WORDS: Record<string, string> = { build: 'Building the change', check: 'Checking it against your data sources', review: 'Reviewing it' };

/** The busy line while a turn's run works: which step, on which seat ("Building the change · Claude Code"). */
/** (F22) The busy line of a turn held on steering rules. */
export const RULES_HOLD_LINE = 'Waiting on you: a rule needs your call';

export function busyText(view: SessionView | null, rulesHeld = false): { line: string; step: string | null; ord: number | null; seat: string | null } {
  if (view === null) return { line: 'Starting the turn…', step: null, ord: null, seat: null };
  // (F22) A verified rules hold (`useTurnRulesHold`) wins over a runs snapshot that has not caught up with it (codex r7).
  if (rulesHeld) {
    const held = [...view.units].sort((a, b) => a.ord - b.ord).find((u) => u.status === 'rejected') ?? null;
    const id0 = view.session.id;
    return { line: RULES_HOLD_LINE, step: held === null ? null : held.id.startsWith(`${id0}:`) ? held.id.slice(id0.length + 1) : held.id, ord: held?.ord ?? null, seat: null };
  }
  const units = [...view.units].sort((a, b) => a.ord - b.ord);
  const id = view.session.id;
  const phase = (u: { id: string }): string => (u.id.startsWith(`${id}:`) ? u.id.slice(id.length + 1) : u.id);
  const live = units.find((u) => u.status === 'distributed') ?? units.find((u) => u.status === 'pending') ?? null;
  // (F22) A review held on steering rules (`useTurnRulesHold`) says so: it is a call on a rule, not a question.
  if (view.session.status === 'awaiting_human') return { line: 'Waiting on you: the run asks a question', step: live === null ? null : phase(live), ord: live?.ord ?? null, seat: null };
  if (live === null) return { line: 'Finishing up…', step: null, ord: null, seat: null };
  const step = phase(live);
  const seat = live.assigned_cli ?? null;
  const words = STEP_WORDS[step] ?? `Working on ${step}`;
  return { line: `${words}${seat !== null && seat !== '' && step !== 'check' ? ` · ${seatWord(seat)}` : ''}…`, step, ord: live.ord, seat };
}

/** The line a landed turn shows: "v4 · Added 1 chart and 1 query · reviewed by Codex". */
export function changeLine(t: AppTurnRecord, accepted = false): string {
  const who = accepted ? ' · accepted by a person' : t.reviewer !== null ? ` · reviewed by ${seatWord(t.reviewer)}` : '';
  return `v${t.version ?? '?'} · ${t.change ?? 'Changed the app'}${who}`;
}

/** What an ended turn that did not land says. */
export function endedLine(t: AppTurnRecord): string {
  if (t.state === 'cancelled') return 'Stopped before it landed. Nothing changed.';
  const why = (t.reason ?? '').trim();
  const lead = t.state === 'refused' ? 'Nothing landed' : 'This turn could not finish, so nothing landed';
  return why === '' ? `${lead}.` : `${lead}: ${why.replace(/^Nothing landed:\s*/u, '').replace(/\.?\s*Nothing landed\.?$/u, '')}`;
}

/**
 * Suggestions for the composer (operator 2026-11-04: "suggestions in the chat"): what this app could ask next, from its
 * own spec and the sources its project's knowledge summary lists. Plain asks a person would type; never a claim about
 * the data, and never a word the builder or a source wrote (a source is named only by its registry name).
 */
export function suggestionsFor(spec: AppSpec | null, sources: readonly string[], knowledge: string | null = null, readable: boolean | null = null): string[] {
  const out: string[] = [];
  const comps = (spec?.pages ?? []).flatMap((p) => p.components);
  const used = new Set((spec?.queries ?? []).map((q) => q.source));
  // (DES-KNOWLEDGE-DATA-001 §9.1) An app that reads none of its project's knowledge yet is offered one knowledge
  // addition (`knowledgeAddition`, from the project's summary), early, so a person learns it can.
  if (knowledge !== null && !used.has(KNOWLEDGE_SOURCE)) out.push(knowledge);
  // A knowledge tile (a `recall` on estate: rules, memories, a source's tables) has no date, region or search
  // parameter, and these follow-ups name no tile they are about ("the first KPI", "every chart"): an app that reads
  // any knowledge is offered none of them, so none can land on a recall tile (ak-fix review: codex r1, r2).
  const dataOnly = !used.has(KNOWLEDGE_SOURCE);
  const kpis = dataOnly ? comps.filter((c) => c.type === 'kpi') : [];
  const charts = dataOnly ? comps.filter((c) => c.type === 'chart') : [];
  const tables = dataOnly ? comps.filter((c) => c.type === 'table') : [];
  // An empty app's data asks need a source an app query can read: none when crew's registry lists none for the
  // project (`readable === false`); unknown (`null`) keeps them.
  if (comps.length === 0 && readable !== false) {
    const s = sources[0];
    out.push(s !== undefined && s !== KNOWLEDGE_SOURCE ? `Show the main numbers from ${s} as KPIs` : 'Show my main numbers as KPIs');
    out.push('Add a table of the latest rows, newest first');
  }
  // A title is the builder's text: a suggestion a person may send never quotes it (fixed words only).
  if (kpis.length > 0) out.push('Show the first KPI by day as a line chart');
  if (charts.length > 0) out.push('Add a filter by region that drives every chart');
  if (tables.length > 0 && !comps.some((c) => c.type === 'filter')) out.push('Add a search box above the table');
  const other = sources.find((s) => !used.has(s) && s !== KNOWLEDGE_SOURCE && s !== 'crew');
  if (other !== undefined && comps.length > 0) out.push(`Add a KPI from ${other} beside these`);
  if ((spec?.pages.length ?? 0) === 1 && comps.length >= 4) out.push('Make it two pages: an overview and a detail page');
  if (dataOnly && charts.length === 0 && comps.length > 0) out.push('Add a bar chart that breaks this down by category');
  return [...new Set(out)].slice(0, 3);
}

export type SendResult = { ok: true; runId: string } | { ok: false; code: string; message: string; signInSeat?: string };

function refusal(e: unknown): Extract<SendResult, { ok: false }> {
  if (e instanceof ApiError) {
    const b = (typeof e.body === 'object' && e.body !== null ? e.body : {}) as { code?: unknown; error?: unknown };
    const stop = readIndependentReviewStop(e.body);
    if (stop !== undefined) {
      return { ok: false, code: 'independent_review_missing', message: stop.reason, ...(stop.seat ? { signInSeat: stop.seat } : {}) };
    }
    return { ok: false, code: typeof b.code === 'string' ? b.code : String(e.status), message: typeof b.error === 'string' && b.error !== '' ? b.error : e.message };
  }
  return { ok: false, code: 'unavailable', message: e instanceof Error ? e.message : String(e) };
}

/** `POST /apps/:app/turns`: one message becomes one turn on `base` (crew refuses a stale base, or a turn in flight). */
export async function sendTurn(slug: string, base: number, message: string, about: readonly string[], oneSeat = false, conversation?: string): Promise<SendResult> {
  try {
    const r = await apiFetch<{ runId: string }>(`/apps/${encodeURIComponent(slug)}/turns`, {
      method: 'POST', body: JSON.stringify({ base, message, about: about.slice(0, 20), ...(oneSeat ? { oneSeat: true } : {}), ...(conversation !== undefined ? { conversation } : {}) }),
    });
    return { ok: true, runId: r.runId };
  } catch (e) {
    return refusal(e);
  }
}

export async function decideAppTurn(slug: string, runId: string, decision: { kind: 'accept'; expectedDigest: string } | { kind: 'discard' }): Promise<SendResult> {
  try {
    await apiFetch(`/apps/${encodeURIComponent(slug)}/turns/${encodeURIComponent(runId)}/${decision.kind}`, {
      method: 'POST', ...(decision.kind === 'accept' ? { body: JSON.stringify({ expectedDigest: decision.expectedDigest }) } : {}),
    });
    return { ok: true, runId };
  } catch (e) {
    return refusal(e);
  }
}

export interface CheckedAppDraft extends ReadonlyAppDraft {
  runId: string;
  acceptable: boolean;
  label: string;
  acceptanceBlock: string | null;
}

export async function readCheckedAppDraft(slug: string, runId: string): Promise<CheckedAppDraft> {
  const base = `/apps/${encodeURIComponent(slug)}/turns/${encodeURIComponent(runId)}/preview`;
  const preview = await apiFetch<{
    runId?: unknown; app?: unknown; state?: unknown; acceptable?: unknown;
    candidate?: { digest?: unknown; spec?: AppSpec; truncated?: unknown }; lands?: { receipt?: unknown; reviewer?: unknown; label?: unknown };
  }>(base);
  const spec = preview.candidate?.spec;
  const digest = preview.candidate?.digest;
  const label = preview.lands?.label;
  if (preview.runId !== runId || preview.app !== slug || preview.state !== 'awaiting_acceptance'
    || typeof preview.acceptable !== 'boolean' || typeof digest !== 'string' || !/^[a-f0-9]{64}$/u.test(digest)
    || preview.lands?.receipt !== 'accepted' || preview.lands.reviewer !== null || typeof label !== 'string'
    || spec?.schema !== 'wicked.apps/v1' || typeof spec.name !== 'string' || !Array.isArray(spec.pages) || !Array.isArray(spec.queries) || !Array.isArray(spec.actions)) {
    throw new Error('Studio could not read the checked App draft.');
  }
  const acceptanceBlock = preview.candidate?.truncated === true ? 'The checked preview is incomplete. This draft cannot be accepted here.'
    : !preview.acceptable ? 'The saved App changed while this draft was open.' : null;
  return {
    runId, digest, acceptable: acceptanceBlock === null, label, spec, acceptanceBlock,
    async query(query, params) {
      try {
        const rows = await apiFetch<AppQueryResponse>(`${base}/query`, { method: 'POST', body: JSON.stringify({ query, params }) });
        return { ...rows, sample: false };
      } catch (error) {
        return { error: 'unavailable', message: refusal(error).message };
      }
    },
  };
}

const FILLER = new Set(['a', 'an', 'the', 'of', 'for', 'from', 'with', 'by', 'and', 'to', 'in', 'on', 'my', 'me', 'our', 'show', 'make', 'build', 'create', 'give', 'i', 'want', 'need', 'please', 'that', 'this', 'app', 'dashboard', 'page', 'view', 'new', 'some', 'all', 'is', 'are', 'it']);

/** A readable slug from the message ("a dashboard of escalations by region from support-pg" → "escalations-region-support"). */
export function slugFrom(message: string): string {
  const words = message.toLowerCase().replace(/[^a-z0-9\s-]/gu, ' ').split(/[\s-]+/u).filter((w) => w !== '' && !FILLER.has(w) && /^[a-z]/u.test(w));
  const picked: string[] = [];
  for (const w of words) {
    if (picked.length >= 3) break;
    picked.push(w.slice(0, 14));
  }
  const s = picked.join('-');
  return s === '' ? 'new-app' : s;
}

/** A first name for the app until its builder names it ("Escalations region support"): crew takes the spec's name when a turn lands. */
export function nameFrom(slug: string): string {
  const t = slug.replace(/-/gu, ' ');
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

/**
 * "Make a new app" by chat: crew adds the app (an empty first version, `you`), then the message is its first turn. A
 * taken slug takes crew's suggestion once.
 */
export async function createByChat(message: string, projectId: string, oneSeat = false, conversation?: string): Promise<{ ok: true; slug: string; runId: string } | { ok: false; code: string; message: string; slug?: string }> {
  let slug = slugFrom(message);
  let created: AppDetail | null = null;
  for (let attempt = 0; attempt < 2 && created === null; attempt += 1) {
    try {
      created = (await apiFetch<AppDetailResponse>('/apps', { method: 'POST', body: JSON.stringify({ slug, name: nameFrom(slug), projectId }) })).app;
    } catch (e) {
      const b = e instanceof ApiError && typeof e.body === 'object' && e.body !== null ? e.body as { code?: unknown; suggestion?: unknown } : {};
      if (attempt === 0 && (b.code === 'slug_taken' || b.code === 'reserved_slug') && typeof b.suggestion === 'string') { slug = b.suggestion; continue; }
      return refusal(e);
    }
  }
  if (created === null) return { ok: false, code: 'slug_taken', message: 'no free address was found for the new app' };
  const sent = await sendTurn(created.slug, created.head.version, message, [], oneSeat, conversation);
  return sent.ok ? { ok: true, slug: created.slug, runId: sent.runId } : { ...sent, slug: created.slug };
}

export async function readConversationApps(conversation: string, signal?: AbortSignal): Promise<string[] | null> {
  try {
    const rows = await apiFetch<{ apps?: Array<{ app?: unknown }> }>(`/conversations/${encodeURIComponent(conversation)}/apps`, signal === undefined ? undefined : { signal });
    if (!Array.isArray(rows.apps)) throw new Error('Studio could not read this conversation’s Apps.');
    return rows.apps.flatMap((row) => typeof row?.app === 'string' ? [row.app] : []);
  } catch (error) {
    if (isRouteAbsent(error)) return null;
    throw error;
  }
}
