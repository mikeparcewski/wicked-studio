import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageAskButton, pageTextLines, usePageChatHostPage } from '../chat/PageChat.js';
import { usePageChat, usePageChatOpen } from '../../store/pageChat.js';
import { ChevronDown } from 'lucide-react';
import { api } from '../../api/client.js';
import { RULES_PATH, rulePath } from '../../api/decisions.js';
import { readErrorKind } from '../../api/errors.js';
import { isMcpRule, MCP_POLICY_TEMPLATE, nextMcpPolicyId } from '../../api/mcp.js';
import { isProposalsUnsupported, proposalKind } from '../../api/proposals.js';
import {
  authorSteeringRules,
  DEFAULT_STEERING_TYPE,
  isSteeringUnsupported,
  nextRuleId,
  policiesPath,
  readMcpFilter,
  readSteeringTypeFilter,
  STEERING_RULE_TEMPLATE,
  STEERING_TYPES,
  STEERING_TYPE_LABELS,
  STEERING_UNSUPPORTED_COPY,
  steeringTypeOf,
  steerProposalsPath,
  type SteeringRule,
  type SteeringType,
} from '../../api/steering.js';
import { testingPath } from '../../api/testing.js';
import { getWikiMeta, getWikiScoreboard, isWikiUnsupported, SEED_COMMAND, SEED_RUNBOOK_PATH, SEED_RUNBOOK_URL, type WikiMeta } from '../../api/wiki.js';
import type { SessionView } from '../../api/types.js';
import { RULE_EVAL_WORDS, ruleEvalStatus, storeMatch, type RuleEvalStatus } from '../../board/evalModel.js';
import { relTime } from '../../board/relTime.js';
import { fromYourWords, groupOf, rulesSentence } from '../../board/rulesPage.js';
import { ruleSentence } from '../../board/ruleOrigin.js';
import { importExampleDoc, importRuleFile } from '../../board/steerImport.js';
import { CopyButton } from '../CopyButton.js';
import { effectWord, firesWord, ruleFires, ruleReach, ruleTitle, ruleTypeWord, steerSentence } from '../../board/calmSteer.js';
import { governedRuns, ruleUsage, usageWindows, USAGE_WINDOW_DAYS } from '../../board/steeringUsage.js';
import { useGovernanceClaims } from '../../hooks/useGovernanceClaims.js';
import { useDaemonRuleStore } from '../../hooks/useDaemonRuleStore.js';
import { useLatestEval } from '../../hooks/useLatestEval.js';
import { sharedKinds } from '../../api/shared-wire.js';
import { useSharedRefresh } from '../../hooks/useSharedRefresh.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { usePhone } from '../../hooks/usePhone.js';
import { useNeedsSources } from '../../store/needsSources.js';
import { useProjectsStore } from '../../store/projects.js';
import { useSteerDraft } from '../../store/steerDraft.js';
import { AssistDock, type AssistNote, type AssistVerbs } from '../AssistDock.js';
import { useModalEscape } from '../Modal.js';
import { NotAcceptedList } from '../NotAcceptedList.js';
import { ProposalsSection } from '../ProposalsSection.js';
import { SteeringStoreHealth, type ScoreboardState } from '../SteeringHealth.js';
import { SteeringRetireModal } from '../SteeringRetireModal.js';
import { SteeringRuleDrawer } from '../SteeringRuleDrawer.js';
import { SteeringRuleFormModal } from '../SteeringRuleForm.js';
import { RuleConflict, ruleConflictOf, type RuleConflictView } from './RuleConflict.js';
import { SteeringGrid, type GridDraft } from '../SteeringGrid.js';
import { planCommit } from '../../board/steeringCommit.js';
import { readFileText } from '../fileText.js';
import { FilePick, StateBanner, TechDetails, WaitingUpdate } from '../ui/index.js';
import type { MenuItem } from '../ui/OverflowMenu.js';
import { CalmButton, CalmEmpty, CalmHead, CalmLoading, CalmMenu, CalmNote, CalmRow, CalmRows, CalmSearch, CalmSection, CalmSeg } from '../calm/Calm.js';
import { FacetAutocomplete } from '../FacetAutocomplete.js';
import { useDialogFocus } from './useDialogFocus.js';

/**
 * A Policies address that keeps the list's filters (type, MCP, never used) together, so turning
 * one off never drops the others (agy r1; codex r3 #4 for the table link).
 */
function steerHref(type: SteeringType | null, mcp: boolean, unused: boolean, table = false): string {
  const u = new URL(policiesPath(type, mcp), 'http://studio.local');
  if (unused) u.searchParams.set('usage', 'unused');
  if (table) u.searchParams.set('view', 'table');
  return `${u.pathname}${u.search}`;
}

/**
 * THE STEER SURFACE (DES-steer-eval §2; operator-approved concept `concepts/tabs.html#steer`).
 * Desk v2's Steer tab hosts it; the standalone steering addresses render it too. One page:
 *
 *  - four tiles: rules in force, rule proposals to review, caught in the last eval, and the three
 *    ways to add (a rule, an import, the assistant);
 *  - the seven steering types as cards with a severity bar (All types first) — the type filter;
 *  - the rule list: In force / Proposals (policy proposals only — memory is the Memory tab's) /
 *    Retired, a search, each rule as its sentence with its
 *    id, type, eval status and Retire. A rule opens in the existing drawer (origin, history, hold,
 *    edit, retire).
 *  - the Table layout (`?view=table`, the List | Table toggle; studio#689 ruling b): the same rules,
 *    filters and heading as a spreadsheet (SteeringGrid) for inline edits. It is a layout of this page,
 *    never a second rules page.
 *
 * Every write goes through crew's API exactly as before (upsert, import, author, retire, proposal
 * approve/reject) — this surface adds no new write and no new wire.
 */

const SEVERITIES = ['critical', 'error', 'warn', 'info'] as const;
type Severity = (typeof SEVERITIES)[number];
const PAGE = 20;

type ListView = 'live' | 'proposals' | 'not-accepted' | 'retired';
const NOT_ACCEPTED = 'not-accepted';
const TABLE = 'table';

type RulesRead = { kind: 'loading' } | { kind: 'ok'; rules: SteeringRule[] } | { kind: 'failed'; error: unknown };

/** The list's order: your words first, then the most serious, then the newest, then by id. */
export function bySeverity(rules: readonly SteeringRule[]): SteeringRule[] {
  const at = (r: SteeringRule): number => { const v = (r as { created_at?: unknown }).created_at; return typeof v === 'number' ? v : 0; };
  return [...rules].sort((a, b) =>
    Number(fromYourWords(b)) - Number(fromYourWords(a))
    || SEVERITIES.indexOf(sevOf(a)) - SEVERITIES.indexOf(sevOf(b))
    || at(b) - at(a)
    || a.id.localeCompare(b.id));
}

/** (studio#1344) The Table layout's row order while it stays open: the rows it already shows keep their places (an edit
 *  that changes a rule's severity never moves its row), a row that left the list drops out, and a new one joins at the
 *  end in the list's own order. */
export function keepOrder(shown: readonly string[], listed: readonly string[]): string[] {
  const now = new Set(listed);
  const kept = shown.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...listed.filter((id) => !had.has(id))];
}

/** A rule's tags for the tag filter — its type, severity, every string target and applies_to value
 *  (the retired governance dashboard's vocabulary, kept: codex r2 #5). */
export function ruleFacets(rule: SteeringRule): string[] {
  const out = [`type=${steeringTypeOf(rule)}`, `severity=${rule.severity}`];
  for (const [key, value] of Object.entries(rule.targets ?? {})) if (typeof value === 'string' && value !== '') out.push(`${key}=${value}`);
  for (const value of rule.applies_to ?? []) if (value !== '') out.push(`applies_to=${value}`);
  return out;
}

function sevOf(r: SteeringRule): Severity {
  return (SEVERITIES as readonly string[]).includes(r.severity) ? (r.severity as Severity) : 'info';
}

export function SteerSurface({ pathname, search, navigate: navigateRaw, runs = [], address, title }: {
  /** Where a steering address lives in the host (the Desk: `/?tab=steer&at=<address>`). Every move
   *  inside the surface goes there directly, so the host never redirects and the surface never remounts. */
  address?: (steeringPath: string) => string;
  /** The page title (Steering, unless a host names it otherwise). */
  title?: string;
  /** The address this surface renders for — `/rules[/:id]` or `/steering/...`. */
  pathname: string;
  search: string;
  navigate: Navigate;
  runs?: SessionView[];
}): React.ReactElement {
  const phone = usePhone();
  const type = readSteeringTypeFilter(search);
  const query = new URLSearchParams(search);
  const routedRule = pathname.startsWith(`${RULES_PATH}/`) ? decodeURIComponent(pathname.slice(RULES_PATH.length + 1)) : query.get('rule');
  const usageAsked = query.get('usage') === 'unused';
  const mcpOnly = readMcpFilter(search);
  /** In-surface moves: steering addresses go through the host's `address`; anything else (a run, a chat)
   *  is a plain navigation. */
  const at = (path: string): string => (address !== undefined && (path.startsWith(RULES_PATH) || path.startsWith('/steering')) ? address(path) : path);
  const navigate: Navigate = (path, opts) => { if (opts === undefined) navigateRaw(at(path)); else navigateRaw(at(path), opts); };
  const go = (path: string) => (e: React.MouseEvent): void => { e.preventDefault(); navigate(path); };

  // ── Reads ────────────────────────────────────────────────────────────────────────────────────
  const [read, setRead] = useState<RulesRead>({ kind: 'loading' });
  const seq = useRef(0);
  /** A refresh that fails after a good read keeps the rules it had (and says so): the list, and the
   *  id inventory an open create form checks collisions against, never drop to empty (codex r2 #1). */
  const [refreshFailed, setRefreshFailed] = useState<unknown>(null);
  /** (studio#1344) Bumped with the rules of a read the person asked for, in the same render: the Table layout sorts again. */
  const [sortTick, setSortTick] = useState(0);
  /** `resort`: a read the person asked for (Refresh, a proposal decision), so the Table layout sorts its answer again;
   *  a save's own reload keeps the rows where they are. */
  /** The newest rules crew answered, on screen or still waiting for the pointer: what an edit is checked against. */
  const newest = useRef<SteeringRule[]>([]);
  const load = useCallback(async (resort = false): Promise<SteeringRule[] | null> => {
    const mine = ++seq.current;
    try {
      const { rules } = await api.listConformanceRules();
      if (mine === seq.current) { newest.current = rules as SteeringRule[]; setRead({ kind: 'ok', rules: rules as SteeringRule[] }); setRefreshFailed(null); if (resort) setSortTick((t) => t + 1); }
      return rules as SteeringRule[];
    } catch (e) {
      if (mine === seq.current) {
        setRead((cur) => (cur.kind === 'ok' ? cur : { kind: 'failed', error: e }));
        setRefreshFailed(e);
      }
      return null;
    }
  }, []);
  const [scoreboard, setScoreboard] = useState<ScoreboardState>({ kind: 'loading' });
  const [meta, setMeta] = useState<WikiMeta | null>(null);
  useEffect(() => {
    void load();
    void getWikiScoreboard()
      .then(({ scoreboard: sb }) => setScoreboard({ kind: 'loaded', scoreboard: sb }))
      .catch((e: unknown) => setScoreboard(isWikiUnsupported(e) ? { kind: 'unsupported' } : { kind: 'failed', message: e instanceof Error ? e.message : String(e) }));
    void getWikiMeta().then(({ meta: m }) => setMeta(m ?? null)).catch(() => setMeta(null));
  }, [load]);
  const claims = useGovernanceClaims();
  const latest = useLatestEval();
  const daemonStore = useDaemonRuleStore();
  // Steer reviews the POLICY proposals (memory's are the Memory page's): the count and the cards share one answer.
  const pendingList = useNeedsSources((s) => s.proposals);
  const [pendingUnsupported, setPendingUnsupported] = useState(false);
  /** What the open list of cards shows, when it is open: a card still waiting to be updated is still counted. */
  const [cardsShown, setCardsShown] = useState<number | null>(null);
  const pending: number | null | 'unsupported' = pendingUnsupported ? 'unsupported' : cardsShown !== null ? cardsShown : pendingList === null ? null : pendingList.filter((p) => proposalKind(p) === 'policy').length;
  const [reviewTick, setReviewTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void useNeedsSources.getState().readProposals()
      .then(() => { if (!cancelled) setPendingUnsupported(false); })
      .catch((e: unknown) => { if (!cancelled && isProposalsUnsupported(e)) setPendingUnsupported(true); });
    return () => { cancelled = true; };
  }, [reviewTick]);

  // A rule a teammate added, changed or retired: the list read again, and shown once nobody's pointer or typing is in it.
  const update = useSharedRefresh(sharedKinds('rule'), async () => {
    // Its turn is taken when the answer is here: a page read already on its way still counts when this one fails.
    const at = seq.current;
    let next: SteeringRule[];
    try { next = (await api.listConformanceRules()).rules as SteeringRule[]; } catch (e) {
      if (at === seq.current) setRefreshFailed(e);
      return false;
    }
    if (at !== seq.current) return undefined;
    const mine = ++seq.current;
    newest.current = next;
    return () => { if (mine === seq.current) { setRead({ kind: 'ok', rules: next }); setRefreshFailed(null); } };
  });

  const rules = useMemo(() => (read.kind === 'ok' ? read.rules : []), [read]);
  const projects = useProjectsStore((s) => s.projects);
  const projectName = (id: string | undefined): string | null => (id === undefined ? null : projects.find((p) => p.id === id)?.name ?? null);

  // ── Page state ───────────────────────────────────────────────────────────────────────────────
  // Each pill has an address, so a reload or Back lands on it (review r2): Proposed is `/steering/proposals`
  // (Needs you's Review, ⌘K), Not accepted is `?view=not-accepted`; Active (and Retired, from the ⋯ menu) is
  // the rules address without either.
  const askedProposals = pathname === steerProposalsPath();
  const askedNotAccepted = query.get('view') === NOT_ACCEPTED;
  /** The Table layout (studio#689 ruling b): `?view=table` shows the rule lists (Active, Retired) as the grid. */
  const tableAsked = query.get('view') === TABLE;
  const [view, setView] = useState<ListView>(askedNotAccepted ? 'not-accepted' : askedProposals ? 'proposals' : 'live');
  useEffect(() => {
    if (askedNotAccepted) setView('not-accepted');
    else if (askedProposals) setView('proposals');
    else setView((v) => (v === 'not-accepted' || v === 'proposals' ? 'live' : v));
  }, [askedNotAccepted, askedProposals]);
  const tableLayout = tableAsked && (view === 'live' || view === 'retired');
  const pickView = (v: ListView): void => {
    setView(v);
    // The page's filters (type, MCP, unused) ride every pill's address, so Add a rule keeps the type and
    // Active comes back filtered as it was (review r4); only `view` changes.
    const n = new URLSearchParams(search);
    // The Table layout rides along between Active and Retired; the review pills are lists only.
    if (v === 'not-accepted') n.set('view', NOT_ACCEPTED); else if (!(tableAsked && (v === 'live' || v === 'retired'))) n.delete('view');
    const qs = n.toString();
    // Proposed lives at its own path; leaving it goes to the rules list (the filtered one when a filter rides along).
    const base = v === 'proposals' ? steerProposalsPath() : askedProposals ? (qs === '' ? RULES_PATH : policiesPath()) : pathname;
    const target = `${base}${qs === '' ? '' : `?${qs}`}`;
    if (target !== `${pathname}${search}`) navigate(target);
  };
  const [q, setQ] = useState('');
  const [facet, setFacet] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The open editor and this OPENING's token: a save that completes after Cancel and a reopen (even of
   *  the same rule) belongs to an older opening and closes nothing. */
  const [editing, setEditing] = useState<{ rule: SteeringRule; token: number } | null>(null);
  const opened = useRef(0);
  const edit = (r: SteeringRule): void => setEditing({ rule: r, token: ++opened.current });
  /** The open create form and this OPENING's token, as for editing: a late save closes only its own opening (codex r2 #2). */
  const [creating, setCreating] = useState<{ rule: SteeringRule; type: SteeringType; token: number } | null>(null);
  /** The open retire dialog and this OPENING's token: a late retirement closes only its own opening (codex r4 #2). */
  const [retiring, setRetiring] = useState<{ rule: SteeringRule; token: number } | null>(null);
  const [importing, setImporting] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  /** The assistant: mounted once opened and kept mounted (hidden) when closed, so a draft, its
   *  attachments and an authoring run survive Close (codex r1 #5). Only a new seeded request
   *  (Draft rules) starts a fresh one. */
  const [dock, setDock] = useState<{ text: string; key: number } | null>(null);
  const [dockOpen, setDockOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { setShown(PAGE); }, [type, view, q, usageAsked, mcpOnly, facet]);
  // The address names the open rule (`/rules/:id`, `?rule=`); a click opens it in place.
  // The editor belongs to the address too: Back to the list, or another rule, closes it.
  useEffect(() => { setSelectedId(routedRule); setEditing(null); }, [routedRule]);
  // Evaluate's Draft rules: open the assistant with the request typed in, for the gap's type.
  const seed = useSteerDraft((s) => s.seed);
  useEffect(() => {
    if (seed === null) return;
    const s = useSteerDraft.getState().take();
    // The seed's type is the page's: Draft rules navigates to that type's address.
    if (s !== null) { setDock({ text: s.text, key: s.at }); setDockOpen(true); }
  }, [seed]);

  const pageType: SteeringType = type ?? DEFAULT_STEERING_TYPE;

  // ── Folds ────────────────────────────────────────────────────────────────────────────────────
  const live = rules.filter((r) => r.retired !== true);
  const retiredRules = rules.filter((r) => r.retired === true);
  // A run judged against another rule store says nothing about THESE rules, even when ids match (codex r1 #2).
  const evalStatus = useMemo(() => (latest.kind === 'ok' && storeMatch(latest.eval.ruleStore, daemonStore) !== 'other'
    ? ruleEvalStatus(latest.eval.results) : new Map<string, RuleEvalStatus>()), [latest, daemonStore]);
  // Counts over the rules exist only once the rules were read: a failed read is not an empty store (codex r3 #3).
  const usage = scoreboard.kind === 'loaded' && read.kind === 'ok' ? ruleUsage(rules, scoreboard.scoreboard.evidence.per_rule) : null;
  const windows = claims.kind === 'loaded' ? usageWindows(claims.claims, Date.now()) : null;
  const governed = claims.kind === 'loaded' ? governedRuns(claims.claims, runs) : null;
  const unusedIds = usageAsked && usage !== null ? usage.unusedIds : null;

  const needle = q.trim().toLowerCase();
  const facetPairs = useMemo(() => [...new Set(rules.flatMap(ruleFacets))].sort(), [rules]);
  const listed = bySeverity(view === 'retired' ? retiredRules : live).filter((r) => {
    if (type !== null && steeringTypeOf(r) !== type) return false;
    if (mcpOnly && !isMcpRule(r)) return false;
    if (unusedIds !== null && !unusedIds.includes(r.id)) return false;
    if (needle !== '' && !r.id.toLowerCase().includes(needle) && !r.statement.toLowerCase().includes(needle)) return false;
    if (facet !== null && !ruleFacets(r).includes(facet)) return false;
    return true;
  });

  // (studio#1344) The Table layout re-sorts only on a new read the person asked for (Refresh, a proposal decision), a
  // filter change or a layout switch; an inline edit (its optimistic apply and the save's own reload) keeps every row in place.
  const tableOrder = useRef<{ key: string; ids: string[] } | null>(null);
  const orderKey = JSON.stringify([tableLayout, view, type, mcpOnly, usageAsked, needle, facet, sortTick]);
  const listedIds = listed.map((r) => r.id);
  const tableIds = tableOrder.current !== null && tableOrder.current.key === orderKey ? keepOrder(tableOrder.current.ids, listedIds) : listedIds;
  tableOrder.current = { key: orderKey, ids: tableIds };

  const selected = selectedId === null ? null : rules.find((r) => r.id === selectedId) ?? null;
  /** A rule opens on an address: `/rules/:id` from the overview, `?rule=` on a filtered view. Either way the
   *  query (the layout and the filters) stays, so closing the drawer comes back to the same view (codex r1 #1340). */
  const openPath = (id: string): string => {
    if (pathname === RULES_PATH || pathname.startsWith(`${RULES_PATH}/`)) return `${rulePath(id)}${search}`;
    const n = new URLSearchParams(search); n.set('rule', id);
    return `${pathname}?${n.toString()}`;
  };
  const closeDrawer = (): void => {
    setSelectedId(null);
    if (pathname.startsWith(`${RULES_PATH}/`)) navigate(`${RULES_PATH}${search}`);
    else if (query.get('rule') !== null) { const n = new URLSearchParams(search); n.delete('rule'); const s = n.toString(); navigate(`${pathname}${s === '' ? '' : `?${s}`}`); }
  };

  /** After a save: reload, and say where the SERVER filed the rule (an older engine drops steering_type). */
  const afterSaved = (id: string, intended: SteeringType): void => {
    void load().then((rs) => {
      const saved = (rs ?? []).find((r) => r.id === id);
      const landed = saved === undefined ? null : steeringTypeOf(saved);
      setNote({ tone: 'ok', text: landed !== null && landed !== intended
        ? `Saved ${id} — but this daemon's engine predates steering types, so it was filed under ${STEERING_TYPE_LABELS[landed]}.`
        : `Saved ${id}.` });
    });
  };

  // ── The Table layout's writes (moved from the retired table page, unchanged wires) ────────────────
  /** A grid cell commit: OPTIMISTIC apply, a revert of exactly that row on error, the server's answer reloaded,
   *  planned against the row as it is now (studio#476: never a stale copy sent or reverted to). */
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const setRules = (f: (rs: SteeringRule[]) => SteeringRule[]): void => {
    newest.current = f(newest.current);
    setRead((cur) => (cur.kind === 'ok' ? { kind: 'ok', rules: f(cur.rules) } : cur));
  };
  /** The rule as it is now. Asked of crew when a change was heard that has not been read yet, and always for `fresh`. */
  const ruleNow = async (id: string, fresh = false): Promise<SteeringRule | undefined> => {
    if (fresh || update.pending()) newest.current = (await api.listConformanceRules()).rules as SteeringRule[];
    return newest.current.find((r) => r.id === id);
  };
  /** An edit that met someone else's: both values stay on screen until the person chooses. */
  const [conflict, setConflict] = useState<{ view: RuleConflictView; made: SteeringRule; current: SteeringRule; fields: string[] } | null>(null);
  /** `chosen`: the person saw `prev`'s values beside their own and chose theirs, so crew is asked again first: the choice
   *  counts for those values only, and any other value is a new conflict. */
  const commitRule = (made: SteeringRule, prev: SteeringRule, chosen = false): void => {
    // Left as it was: nothing to save, whatever the row says by now.
    if (planCommit(made, prev, prev).kind === 'nothing') return;
    setNote(null);
    if (!chosen && !update.pending()) { commitOnto(made, prev, newest.current.find((r) => r.id === prev.id)); return; }
    // Nothing is sent without knowing what it would write over; the words stay to be saved again.
    const unsent = (why: string): void => {
      const fields = Object.keys(made).filter((f) => JSON.stringify((made as unknown as Record<string, unknown>)[f]) !== JSON.stringify((prev as unknown as Record<string, unknown>)[f]));
      setConflict({ view: ruleConflictOf(made, prev, prev, fields), made, current: prev, fields });
      setNote({ tone: 'fail', text: `Not saved: ${why}` });
    };
    void ruleNow(prev.id, chosen).then((current) => {
      if (chosen && current === undefined) unsent(`${prev.id} is no longer there.`);
      else commitOnto(made, prev, current);
    }, (e: unknown) => unsent(`${prev.id} may have changed and could not be read again (${e instanceof Error ? e.message : String(e)}).`));
  };
  const commitOnto = (made: SteeringRule, prev: SteeringRule, current: SteeringRule | undefined): void => {
    const plan = planCommit(made, prev, current);
    if (plan.kind === 'nothing') return;
    if (plan.kind === 'stale') {
      setConflict({ view: ruleConflictOf(made, prev, plan.current, plan.fields), made, current: plan.current, fields: plan.fields });
      return;
    }
    setConflict(null);
    const { rule: next, revertTo } = plan;
    // A read already in flight predates this edit: drop its answer, or it would put the old row back under the
    // optimistic one and a next edit would send that stale copy (codex r1 #1340). The save's own reload follows.
    seq.current += 1;
    setRules((cur) => cur.map((r) => (r.id === prev.id ? next : r)));
    void api.upsertConformanceRule(next)
      .then(() => afterSaved(next.id, steeringTypeOf(next)))
      .catch((e: unknown) => {
        // Revert only the row this edit put there: a newer edit or a fresh read since then is the truth now.
        setRules((cur) => cur.map((r) => (r === next ? revertTo : r)));
        setNote({ tone: 'fail', text: `Couldn’t save that change to ${next.id}, so the cell went back to its saved value: ${e instanceof Error ? e.message : String(e)}` });
        // An answer dropped above for this edit is asked for again.
        if (update.pending()) update.reread();
      });
  };
  /** The grid's draft row save — the grid clears the draft when this resolves, and shows a refusal on the row. */
  const createRule = async (rule: SteeringRule, replaces: SteeringRule | null): Promise<void> => {
    // The id is checked against crew's rules now, not the list on screen: two people are offered the same next id, and
    // the write would silently replace the other's rule. Only the rule this person was shown may be updated.
    const current = await ruleNow(rule.id, true);
    if (current !== undefined && (replaces === null || planCommit(current, replaces, replaces).kind !== 'nothing')) {
      throw new Error(replaces === null
        ? `Not saved: ${rule.id} was just used for another rule (“${current.statement}”). Your words are kept; use another id, for example ${nextRuleId(newest.current, rule.rule_type === 'policy' ? 'policy' : 'pattern')}.`
        : `Not saved: someone else changed ${rule.id} (it now says “${current.statement}”). Your words are kept; use another id, or edit that rule.`);
    }
    if (current === undefined && replaces !== null) throw new Error(`Not saved: ${rule.id} is no longer there. Your words are kept.`);
    await api.upsertConformanceRule(rule);
    afterSaved(rule.id, steeringTypeOf(rule));
  };

  // A new rule's id is checked against the rules in force: until they have loaded there is nothing to
  // check against, and a suggested id could overwrite one (codex r1 #1).
  const addMcp = (): void => { if (read.kind === 'ok') setCreating({ type: 'security', token: ++opened.current, rule: { ...MCP_POLICY_TEMPLATE, id: nextMcpPolicyId(rules) } }); };
  /** Bumped by Add a rule in the Table layout: the grid opens its draft row (a new row of the sheet). */
  const [addTick, setAddTick] = useState(0);
  /** The grid's draft row, held here so a List / Table round trip keeps what was typed (codex r1 #1340). */
  const gridDraft = useState<GridDraft | null>(null);
  const addRule = (): void => {
    if (read.kind !== 'ok') return;
    // On the MCP choice a new rule is an MCP policy, as on a type it is a rule of that type.
    if (mcpOnly && type === null) { addMcp(); return; }
    if (tableLayout) { setAddTick((t) => t + 1); return; }
    const t = pageType;
    setCreating({ type: t, token: ++opened.current, rule: { ...STEERING_RULE_TEMPLATE, steering_type: t, id: nextRuleId(rules, 'pattern') } });
  };
  // The assistant authors for the page's type, whichever type it was first opened on (codex r2 #3).
  const openChat = (): void => {
    if (dock === null) setDock({ text: '', key: Date.now() });
    setDockOpen(true);
    // One chat on the right at a time: the assistant (which writes rules) takes the page chat's place.
    usePageChat.getState().setOpen('steering', false);
  };
  const closeChat = (): void => setDockOpen(false);
  // DES-LEARN §6.2: the page's own chat answers questions about the rules on screen; Add with chat stays the
  // steering assistant, which drafts rules. Opening the page chat steps the assistant aside.
  const pageChatOpen = usePageChatOpen('steering');
  useEffect(() => { if (pageChatOpen) setDockOpen(false); }, [pageChatOpen]);
  const scrollText = useCallback(() => pageTextLines(scrollRef.current), []);
  usePageChatHostPage('steering', {
    knows: `Knows this page: ${read.kind === 'ok' ? `${live.length} ${live.length === 1 ? 'rule' : 'rules'} in force` : 'your rules'}${type !== null ? `, showing ${STEERING_TYPE_LABELS[type]}` : ''}, and the last evaluation.`,
    data: scrollText,
    onMove: (m) => {
      if (m === 'steer-assist') { openChat(); return true; }
      return false;
    },
  });
  // A dialog: focus in on open, back to the opener on close; on a phone it covers the page, so the
  // page behind is inert and Tab stays inside (codex r1 #8).
  useDialogFocus(dockOpen, dockRef, { modal: phone, background: scrollRef, prefer: 'textarea', key: dock?.key });

  const dockVerbs: AssistVerbs = useMemo(() => ({
    send: async (text, documents) => {
      try {
        return await authorSteeringRules({ instructions: text, type: pageType, ...(documents.length > 0 ? { documents } : {}) });
      } catch (e) {
        throw isSteeringUnsupported(e) ? new Error(STEERING_UNSUPPORTED_COPY) : e;
      }
    },
    importDirect: async (doc) => {
      const notes = await importRuleFile(doc, pageType);
      void load();
      return notes as AssistNote[];
    },
    onRunResolved: () => { void load(); },
  }), [pageType, load]);

  const unseeded = meta !== null && meta.seeded === false && rules.length === 0 && read.kind === 'ok';

  // ── Pieces (the calm page: title + one sentence + the ⋯ menu; one filter; roomy rows) ──────────
  const lastEval = latest.kind === 'ok' ? latest.eval : null;
  const blocked = lastEval !== null ? lastEval.results.filter((r) => r.verdict === 'caught' && r.sample.kind === 'bad').length : 0;
  // A run judged against another rule store did not test these rules: the line says so (DES-steer-eval §3.2).
  const otherStore = lastEval !== null && storeMatch(lastEval.ruleStore, daemonStore) === 'other';
  // How often each rule fired this week, from the gate-check record (null until it has been read).
  const fires = useMemo(() => (claims.kind === 'loaded' ? ruleFires(claims.claims, Date.now()) : null), [claims]);
  const typeLive = read.kind === 'ok' ? live.filter((r) => type === null || steeringTypeOf(r) === type).length : null;
  const sentence = read.kind === 'failed' ? 'Couldn’t read your rules just now.' : steerSentence({ live: typeLive, type, pending });

  const counts: Record<ListView, number | null> = {
    live: typeLive,
    proposals: typeof pending === 'number' ? pending : null,
    'not-accepted': null,
    retired: retiredRules.filter((r) => type === null || steeringTypeOf(r) === type).length,
  };
  /** Bumped by Refresh, so an open Not accepted list reads the queue again. */
  const [rejectedRev, setRejectedRev] = useState(0);
  const refreshAll = (): void => { void load(true); setReviewTick((t) => t + 1); setRejectedRev((r) => r + 1); latest.reload(); };

  // Operator 2026-11-01: no header button; Add a rule is the ⋯ menu's first item, every other way to add or
  // manage follows it. A new rule's id is checked against the rules in force, so it waits for them to load.
  const moreMoves: MenuItem[] = [
    { id: 'add', label: 'Add a rule…', testId: 'steer-add-rule', onSelect: addRule,
      disabled: read.kind === 'ok' ? null : 'Once the rules have loaded (a new id must not collide with one in force)' },
    { id: 'chat', label: 'Add with chat', testId: 'steer-chat', onSelect: () => openChat() },
    { id: 'import', label: 'Import rules…', testId: 'steer-import', onSelect: () => setImporting(true) },
    { id: 'mcp', label: 'Add an MCP policy', testId: 'steering-add-mcp', onSelect: addMcp, disabled: read.kind === 'ok' ? null : 'Once the rules have loaded' },
    view === 'retired'
      ? { id: 'live', label: 'Show the rules in force', testId: 'steer-view-retired', onSelect: () => pickView('live') }
      : { id: 'retired', label: counts.retired !== null && counts.retired > 0 ? `Show retired rules (${counts.retired})` : 'Show retired rules', testId: 'steer-view-retired', onSelect: () => pickView('retired') },
    { id: 'refresh', label: 'Refresh', testId: 'steer-refresh', onSelect: refreshAll },
  ];
  const action = <CalmMenu menu={moreMoves} menuLabel="More ways to add and manage rules" menuTestId={/* testid */ 'steer-more'} />;

  // The seven steering types are sub-pages of one layout: a quiet picker stands in for the list's label.
  // MCP is the picker's last choice: the rules that govern MCP calls (`?mcp=1`). They are rules of
  // any type that name an `mcp` token, not an eighth type on the wire. The picker holds ONE choice, so
  // picking anything sets exactly that choice. A type and MCP together (the table's chips can make
  // that address) is its own entry, `Security · MCP`, so picking Security from it is a change too.
  const both = mcpOnly && type !== null;
  const pickValue = both ? 'type+mcp' : mcpOnly ? 'mcp' : (type ?? 'all');
  const pickRules = view === 'retired' ? retiredRules : live;
  const typePick = (
    <label className="wk-calm-typepick">
      <span className="sr-only">Steering type</span>
      <select className="wk-calm-pick" data-testid="steer-type-pick" value={pickValue} aria-label="Steering type"
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'type+mcp') return;
          // The layout rides along: picking a type in Table stays in Table (codex r1 #1340).
          navigate(v === 'mcp' ? steerHref(null, true, false, tableAsked) : steerHref(v === 'all' ? null : (v as SteeringType), false, false, tableAsked));
        }}>
        {both && <option value="type+mcp">{`${STEERING_TYPE_LABELS[type]} · MCP${read.kind === 'ok' ? ` (${pickRules.filter((r) => steeringTypeOf(r) === type && isMcpRule(r)).length})` : ''}`}</option>}
        <option value="all">{view === 'retired' ? 'Retired · all types' : 'All rules'}</option>
        {STEERING_TYPES.map((t) => {
          const n = read.kind === 'ok' ? pickRules.filter((r) => steeringTypeOf(r) === t).length : null;
          return <option key={t} value={t}>{`${STEERING_TYPE_LABELS[t]}${n === null ? '' : ` (${n})`}`}</option>;
        })}
        <option value="mcp">{`MCP${read.kind === 'ok' ? ` (${pickRules.filter((r) => isMcpRule(r)).length})` : ''}`}</option>
      </select>
    </label>
  );

  const ruleRow = (r: SteeringRule): React.ReactElement => {
    const st = evalStatus.get(r.id);
    const sentenceLine = ruleSentence(r, projectName(r.targets.project) ?? 'one project');
    const scoped = r.targets.project !== undefined && r.targets.project !== '';
    const title = r.id.startsWith('proposal:') && r.statement.trim() === '' ? 'Proposed rule' : ruleTitle(r.statement);
    const effect = effectWord(r);
    const n = fires?.get(r.id);
    return (
      <CalmRow key={r.id} data-testid="rules-row" data={{ 'rule-id': r.id, group: groupOf(r), retired: r.retired === true, sev: sevOf(r) }}
        tone={r.retired === true ? 'quiet' : 'ok'} title={title} titleAttr={r.statement}
        sub={(
          <span data-testid="rules-row-line" data-sentence={sentenceLine} title={sentenceLine}>
            {ruleTypeWord(r)}
            {' · '}
            {/* studio#836: the reach is on the row, scoped or not. */}
            <span data-testid="rules-row-reach" data-reach={scoped ? 'project' : 'everywhere'}>{ruleReach(r, (id) => projectName(id))}</span>
            {effect !== null && effect !== 'allows' && ` · ${effect}`}
            {fromYourWords(r) && ' · from your words'}
            {st !== undefined && <> · <span className="wk-se-evalst" data-eval={st}>{RULE_EVAL_WORDS[st].toLowerCase()}</span></>}
          </span>
        )}
        meta={r.retired === true ? 'Retired' : fires === null ? null : <span data-testid="rules-row-fires" data-fires={n ?? 0}>{firesWord(n)}</span>}
        href={at(openPath(r.id))} onOpen={() => navigate(openPath(r.id))} openTestId={/* testid */ 'rules-row-open'} openLabel={`${title}: open the rule`}
        menuLabel={`More for ${title}`} menuTestId={/* testid */ 'steer-row-more'}
        menu={[
          { id: 'open', label: 'Open details', onSelect: () => navigate(openPath(r.id)) },
          ...(r.retired !== true ? [{ id: 'retire', label: 'Retire…', danger: true, testId: 'steer-retire', onSelect: () => setRetiring({ rule: r, token: ++opened.current }) }] : []),
        ]} />
    );
  };

  // The rule filters (unused, MCP) narrow the rules in force and the retired ones, not the proposals.
  const listView = view === 'live' || view === 'retired';
  // The List | Table toggle keeps every filter (type, MCP, unused); the address says which layout.
  const pickLayout = (l: 'list' | 'table'): void => {
    const n = new URLSearchParams(search);
    if (l === 'table') n.set('view', TABLE); else n.delete('view');
    n.delete('rule');
    const base = pathname.startsWith(`${RULES_PATH}/`) ? RULES_PATH : pathname;
    const qs = n.toString();
    navigate(`${base}${qs === '' ? '' : `?${qs}`}`);
  };
  const filterNotes = (
    <>
      {usageAsked && listView && (
        <CalmNote data-testid="steering-usage-filter-note">
          {unusedIds !== null ? `Only the ${unusedIds.length} rules no run has cited.` : 'Studio’s service can’t say which rules are unused yet, so all rules are shown.'}{' '}
          <a href={at(steerHref(type, mcpOnly, false, tableAsked))} onClick={go(steerHref(type, mcpOnly, false, tableAsked))} className="wk-link" data-testid="steering-usage-filter-clear">Show all</a>
        </CalmNote>
      )}
      {mcpOnly && listView && (
        <CalmNote data-testid="steer-mcp-note">Only rules that govern MCP calls. <a href={at(steerHref(type, false, usageAsked, tableAsked))} onClick={go(steerHref(type, false, usageAsked, tableAsked))} className="wk-link" data-testid="steer-mcp-clear">Show all</a></CalmNote>
      )}
      {view === 'retired' && (
        <CalmNote data-testid="steer-retired-note">Retired rules: helpers no longer follow them; they stay listed here, never deleted. <button type="button" className="wk-link wk-se-linkbtn" onClick={() => pickView('live')}>Back to the rules in force</button></CalmNote>
      )}
      {refreshFailed !== null && read.kind === 'ok' && (
        <CalmNote tone="fail" data-testid="steer-refresh-failed" role="status">
          Couldn&rsquo;t refresh the rules; showing the last ones read. <button type="button" className="wk-link wk-se-x" onClick={() => { void load(true); }}>Try again</button>
        </CalmNote>
      )}
      {note !== null && (
        <CalmNote tone={note.tone} data-testid="steering-saved-note" role="status">
          {note.text} <button type="button" className="wk-link wk-se-x" onClick={() => setNote(null)} aria-label="Dismiss">Dismiss</button>
        </CalmNote>
      )}
    </>
  );

  const tools = (
    <>
      {listView && (
        <CalmSearch value={q} onChange={setQ} placeholder="Search rules" label="Search rules" testId="steer-search" buttonTestId={/* testid */ 'steer-search-open'}
          startOpen={facet !== null}
          extra={facetPairs.length > 0 ? <FacetAutocomplete testId="steer-facet" options={facetPairs} value={facet} onChange={setFacet} label="Filter rules by tags" placeholder="Filter by tag" /> : undefined} />
      )}
      {listView && (
        <CalmSeg label="Show the rules as" value={tableLayout ? 'table' : 'list'} onChange={pickLayout} data-testid="steer-layout"
          options={[{ value: 'list', label: 'List', testId: 'steer-layout-list' }, { value: 'table', label: 'Table', testId: 'steer-layout-table' }]} />
      )}
      <CalmSeg label="Which rules" value={view} onChange={pickView} data-testid="steer-view"
        options={[
          { value: 'live', label: 'Active', testId: 'steer-view-live' },
          { value: 'proposals', label: typeof pending === 'number' ? `Proposed (${pending})` : 'Proposed', testId: 'steer-view-proposals' },
          { value: 'not-accepted', label: 'Not accepted', testId: 'steer-view-not-accepted' },
        ]} />
    </>
  );

  const unseededEmpty = (
    <CalmEmpty data-testid="steering-unseeded" title="No steering rules yet."
      body={<>
        <p>Rules tell your helpers how this team works. Add one, import a doctrine doc, or describe them in a chat. Or seed from the runbook at{' '}
          <a href={SEED_RUNBOOK_URL} target="_blank" rel="noreferrer" className="wk-link">{SEED_RUNBOOK_PATH}</a>.</p>
        <TechDetails summary="Seed command" text={SEED_COMMAND} />
      </>}
      action={<CalmButton onClick={() => openChat()}>Describe them in a chat</CalmButton>} />
  );

  const list = (
    <CalmSection labelNode={view === 'proposals' ? <h2 className="wk-calm-label">Proposed rules</h2> : view === 'not-accepted' ? <h2 className="wk-calm-label">Not accepted</h2> : typePick} tools={tools} data-testid="steer-rules" ariaLabel="Rules">
      {filterNotes}
      {view === 'proposals' ? (
        <div className="wk-se-proposals wk-calm-proposals" data-testid="governance-review-inbox">
          <ProposalsSection onShown={setCardsShown} kind="policy" heading="Rule proposals" onDecision={() => { setReviewTick((t) => t + 1); void load(true); }} onSettled={() => setRejectedRev((r) => r + 1)} />
        </div>
      ) : view === 'not-accepted' ? (
        <NotAcceptedList kind="policy" revision={rejectedRev} projectName={projectName} />
      ) : read.kind === 'loading' ? (
        <CalmLoading data-testid="rules-loading" rows={5} label="Reading your rules" />
      ) : read.kind === 'failed' ? (
        <StateBanner data-testid="rules-error" kind={readErrorKind(read.error)} what="the rules"
          error={read.error instanceof Error ? read.error.message : String(read.error)} onRetry={() => { setRead({ kind: 'loading' }); void load(); }} />
      ) : tableLayout ? (
        <>
          {unseeded && unseededEmpty}
          {conflict !== null && (
            <RuleConflict conflict={conflict.view} onTheirs={() => setConflict(null)}
              onMine={() => {
                const { made, current, fields } = conflict;
                setConflict(null);
                commitRule({ ...current, ...Object.fromEntries(fields.map((f) => [f, (made as unknown as Record<string, unknown>)[f]])) }, current, true);
              }} />
          )}
          <div ref={update.ref}><WaitingUpdate update={update} />
          <SteeringGrid rules={rules} type={type ?? 'all'} loading={false} error={null} selectedId={selectedId} unseeded={unseeded}
            onSelect={(id) => navigate(openPath(id))} onCommit={commitRule} onCreate={createRule}
            onRetired={(r, reason) => { setNote({ tone: 'ok', text: `Retired ${r.id}. Helpers no longer follow it; it stays listed under Retired. Your reason: “${reason}”` }); void load(); }}
            addRequestTick={addTick} idFilter={tableIds} draftStore={gridDraft} /></div>
        </>
      ) : unseeded ? (
        unseededEmpty
      ) : listed.length === 0 ? (
        <CalmEmpty data-testid="steer-rules-empty"
          title={needle !== '' ? 'No rule matches that search.' : mcpOnly && type === null && facet === null && unusedIds === null && view === 'live' ? 'No MCP policies yet.' : facet !== null || mcpOnly || unusedIds !== null ? 'No rule matches these filters.' : view === 'retired' ? 'Nothing retired.' : type !== null ? `No ${STEERING_TYPE_LABELS[type]} rules yet.` : 'No rules in force.'}
          body={view === 'retired' ? <p>A retired rule stays listed here, never deleted.</p> : needle !== '' || facet !== null ? undefined : <p>Add one with Add a rule in the ⋯ menu, or describe what you want in a chat.</p>}
          action={needle !== '' || facet !== null ? <CalmButton onClick={() => { setQ(''); setFacet(null); }}>Clear the search</CalmButton> : undefined} />
      ) : (
        <div ref={update.ref}><WaitingUpdate update={update} /><CalmRows data-testid="steer-rule-list" label="Rules">{listed.slice(0, shown).map(ruleRow)}</CalmRows></div>
      )}
      {listView && !tableLayout && read.kind === 'ok' && listed.length > shown && (
        <button type="button" className="wk-calm-more" data-testid="steer-show-all" onClick={() => setShown(listed.length)}>Show all {listed.length}</button>
      )}
      {read.kind === 'ok' && routedRule !== null && !rules.some((r) => r.id === routedRule) && (
        <CalmNote data-testid="rules-missing">That rule isn&rsquo;t here; it may have been removed. <TechDetails text={routedRule} summary="Rule id" /></CalmNote>
      )}
    </CalmSection>
  );

  // The numbers a person rarely needs — the store's health, the gate record, the last evaluation — behind one quiet disclosure.
  const health = (
    <details className="wk-calm-disclose" data-testid="steer-health">
      <summary><ChevronDown size={16} aria-hidden className="wk-calm-chev" /> Rule health and the last evaluation</summary>
      <div className="wk-calm-disclose-body">
        {read.kind === 'ok' && <p className="wk-calm-foot" data-testid="rules-sentence" data-count={live.length}>{rulesSentence(rules)}</p>}
        <SteeringStoreHealth state={scoreboard} />
        <dl className="wk-calm-facts">
          <div><dt>Gate checks, {USAGE_WINDOW_DAYS} days</dt><dd data-testid="steer-fact-checks">{windows !== null ? windows.evaluations.current : claims.kind === 'loading' ? '…' : '—'}</dd></div>
          <div><dt>Denied</dt><dd>{windows !== null ? windows.denials.current : '—'}</dd></div>
          <div><dt>Runs checked</dt><dd>{governed !== null && governed.pct !== null ? `${governed.pct}%` : '—'}</dd></div>
          <div><dt>Never used</dt><dd data-testid="steer-fact-unused">
            {usage !== null ? (usage.unusedIds.length > 0
              ? <a href={at(steerHref(type, mcpOnly, true, tableAsked))} onClick={go(steerHref(type, mcpOnly, true, tableAsked))} className="wk-link" data-testid="steer-fact-unused-link">{usage.unusedIds.length}</a>
              : 0) : '—'}
          </dd></div>
          <div><dt>Last evaluation</dt><dd data-testid="steer-stat-eval" title={otherStore ? 'The last eval was judged against a different rule store, not this daemon’s, so it did not test these rules.' : undefined}>
            {lastEval !== null
              ? `${lastEval.summary.caught} of ${lastEval.summary.total} caught · ${blocked} bad blocked · ${lastEval.summary.gaps} gaps · ${otherStore ? 'another rule store' : relTime(lastEval.at)}`
              : latest.kind === 'loading' ? '…' : latest.kind === 'unavailable' ? 'Evaluations aren’t available here' : latest.kind === 'failed' ? 'Couldn’t read the last evaluation' : 'None yet'}
            {' '}<a href={testingPath('evals')} className="wk-link" onClick={(e) => { e.preventDefault(); navigate(testingPath('evals')); }}>Evaluate</a>
          </dd></div>
        </dl>
      </div>
    </details>
  );

  return (
    <div className="wk-se wk-se--calm" data-testid="steer-surface" data-steering-type={type ?? 'all'}>
      <div className="wk-se-scroll wk-calm" ref={scrollRef}>
        <div className={tableLayout ? 'wk-calm-col wk-calm-col--table' : 'wk-calm-col'}>
          <CalmHead title={title ?? 'Steering'} titleAside={<PageAskButton kind="steering" testId="steer-page-ask" />} sentence={sentence} sentenceTestId={/* testid */ 'steer-sentence'} action={action} />
          {list}
          {health}
        </div>
      </div>
      {dock !== null && (
        <div ref={dockRef} className="wk-se-dock" role="dialog" aria-label="Steering assistant" data-testid="steer-dock" hidden={!dockOpen}
          {...(phone ? { 'aria-modal': true } : {})}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeChat(); } }}>
          <AssistDock
            key={dock.key}
            context={{
              surface: 'steering',
              title: 'Assistant',
              contextLabel: `Steering · ${STEERING_TYPE_LABELS[pageType]}`,
              placeholder: `Describe the ${STEERING_TYPE_LABELS[pageType]} rules you want…`,
              hint: `Describe the ${STEERING_TYPE_LABELS[pageType]} rules you want, or drop .md or .json rule files to import them. A helper drafts the rules; nothing is saved until you approve them.`,
            }}
            verbs={dockVerbs}
            importable={(name) => /\.(md|markdown|json)$/i.test(name)}
            open={dockOpen}
            onOpenChange={(o) => { if (o) setDockOpen(true); else closeChat(); }}
            typeTarget="page"
            initialText={dock.text}
            fill
          />
        </div>
      )}

      {importing && (
        <ImportDialog defaultType={type} background={scrollRef} onClose={() => setImporting(false)} onImported={() => { void load(); }} />
      )}
      {selected !== null && (
        <SteeringRuleDrawer
          key={selected.id}
          rule={selected}
          evidence={scoreboard.kind === 'loaded' ? (scoreboard.scoreboard.evidence.per_rule.find((x) => x.rule_id === selected.id) ?? { denial_claims: 0, governs_evidence: 0 }) : null}
          onClose={closeDrawer}
          onEdit={edit}
          onRetired={(r, reason) => { setNote({ tone: 'ok', text: `Retired ${r.id}. Helpers no longer follow it; it stays listed under Retired. Your reason: “${reason}”` }); void load(); }}
          runs={runs}
          navigate={navigate}
          onHeld={() => { void load(); }}
        />
      )}
      {editing !== null && (
        <SteeringRuleFormModal key={editing.token} type={steeringTypeOf(editing.rule)} initial={editing.rule} current={ruleNow} onClose={() => setEditing(null)}
          // A save that completes late closes only the opening that started it.
          onSaved={(id) => { const mine = editing.token; const t = steeringTypeOf(editing.rule); setEditing((cur) => (cur !== null && cur.token === mine ? null : cur)); afterSaved(id, t); }} />
      )}
      {creating !== null && (
        <SteeringRuleFormModal key={creating.token} type={creating.type} initial={creating.rule} create current={ruleNow} existingIds={rules.map((r) => r.id)}
          onClose={() => setCreating(null)}
          onSaved={(id) => { const mine = creating.token; const t = creating.type; setCreating((cur) => (cur !== null && cur.token === mine ? null : cur)); afterSaved(id, t); }} />
      )}
      {retiring !== null && (
        <SteeringRetireModal key={retiring.token} rule={retiring.rule} onClose={() => setRetiring(null)}
          onRetired={(reason) => {
            const { token: mine, rule: { id } } = retiring;
            setRetiring((cur) => (cur !== null && cur.token === mine ? null : cur));
            setNote({ tone: 'ok', text: `Retired ${id}. Helpers no longer follow it; it stays listed under Retired. Your reason: “${reason}”` });
            void load();
          }} />
      )}
    </div>
  );
}

/** Import rule files: a markdown doctrine doc or a JSON batch, filed under one steering type. */
export function ImportDialog({ defaultType, background, onClose, onImported }: {
  /** The type the page shows; `null` when it shows them all, and the person picks one (studio#1570). */
  defaultType: SteeringType | null;
  /** The page behind: inert while the dialog is open (codex r2 #8). */
  background: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onImported: () => void;
}): React.ReactElement {
  useModalEscape(onClose);
  const box = useRef<HTMLDivElement | null>(null);
  useDialogFocus(true, box, { modal: true, background, prefer: 'select' });
  const [t, setT] = useState<SteeringType | null>(defaultType);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<{ tone: string; text: string }[]>([]);
  const [error, setError] = useState<unknown>(null);
  const example = useMemo(() => importExampleDoc(), []);
  const run = async (): Promise<void> => {
    if (file === null || t === null || busy) return;
    setBusy(true); setError(null); setNotes([]);
    try {
      const content = await readFileText(file);
      setNotes(await importRuleFile({ name: file.name, content }, t));
      // The file is spent: Import stays off until another is chosen, so a second press can't
      // send the same batch again (agy r1).
      setFile(null);
      onImported();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wk-se-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="steer-import-title" className="wk-card wk-se-dialog" data-testid="steer-import-dialog">
        <h2 id="steer-import-title" className="wk-se-dialog-title">Import rules</h2>
        <p className="wk-se-dialog-sub">A markdown rule doc in the format below, or a JSON list of rules. Nothing already in force changes unless an id matches.</p>
        <details className="wk-se-format" data-testid="steer-import-format">
          <summary>The format</summary>
          <p>The doc opens with a <code>---</code> block that gives it an <code>id</code> and a <code>title</code>. Under <code>## Rules</code>, each rule is one item: its id in backticks, a severity (info, warn, error or critical), then the rule. “File them under” sets the type.</p>
          <pre data-testid="steer-import-example">{example}</pre>
          <CopyButton command={example} label="copy the example rule doc" />
        </details>
        <label className="wk-se-field">
          <span>File them under</span>
          <select className="wk-field" value={t ?? ''} onChange={(e) => setT(e.target.value as SteeringType)} data-testid="steer-import-type">
            {t === null && <option value="" disabled>Choose a type…</option>}
            {STEERING_TYPES.map((x) => <option key={x} value={x}>{STEERING_TYPE_LABELS[x]}</option>)}
          </select>
        </label>
        <FilePick data-testid="steer-import-file" label="Choose a file…" accept=".md,.markdown,.json,application/json,text/markdown" file={file} onChange={setFile} />
        {notes.length > 0 && (
          <ul className="wk-se-notes" data-testid="steer-import-notes" role="status">
            {notes.map((n, i) => <li key={i} data-tone={n.tone}>{n.text}</li>)}
          </ul>
        )}
        {error !== null && <StateBanner kind={readErrorKind(error)} what="the import" error={error instanceof Error ? error.message : String(error)} onRetry={() => void run()} />}
        <div className="wk-se-dialog-actions">
          <button type="button" className="wk-btn wk-btn--secondary" onClick={onClose} data-testid="steer-import-cancel">{notes.length > 0 ? 'Done' : 'Cancel'}</button>
          <button type="button" className="wk-btn wk-btn--primary" disabled={file === null || t === null || busy} onClick={() => void run()} data-testid="steer-import-go">
            {busy ? 'Importing…' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
