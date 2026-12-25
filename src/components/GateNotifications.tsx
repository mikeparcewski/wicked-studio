import { useRankedNeeds } from '../hooks/useRankedNeeds.js';
import { useEffect, useReducer } from 'react';
import type { SessionView } from '../api/types.js';
import { sessionProjectId } from '../hooks/ambientProject.js';
import { unreadWaitingIds } from '../board/hydrationScope.js';
import { useGateStore } from '../store/gates.js';
import type { OpenGate } from '../store/gates.js';
import { useMembershipStore } from '../store/membership.js';
import { jobTitle, plainGateQuestion } from '../board/deskWords.js';

/**
 * §7.1 (DES-UX-001, slice AA): how long an announcement dwells before it
 * self-expires. The GATE isn't going anywhere — it stays in the status bar's
 * gate count, the bottom panel, and the bell; the toast is an announcement,
 * not the record (§9 — the toast lifecycle changes, never the gate).
 */
export const TOAST_DWELL_MS = 20_000;

/** At most this many cards paint (UI-CONTRACT §3: one toast plus a "+N" count, UX audit row 60);
 *  the rest compress into one inert overflow line — a stack covers the page it announces. */
export const MAX_TOAST_CARDS = 1;

/**
 * The session-local announcement ledger, module-scoped so a route change
 * (this component unmounts on the board and remounts elsewhere) never
 * resurrects a dismissed or expired announcement. Keyed `runId:receivedAt`,
 * so a NEW arrival for the same run announces afresh. `firstSeen` is when
 * THIS page first painted the toast — deliberately not the wire's
 * `receivedAt`, which for a daemon-cached gate can be minutes old and would
 * expire the announcement before it was ever seen.
 */
const firstSeen = new Map<string, number>();
const dismissed = new Set<string>();

const toastKey = (g: OpenGate): string => `${g.runId}:${g.receivedAt}`;

/** Test hook (unit tests only): drop the module-scoped announcement ledger. */
export function resetToastLedger(): void {
  firstSeen.clear();
  dismissed.clear();
}

interface Props {
  onSelect: (runId: string) => void;
  /** The ambient project shell (`/p/:id/*`), when inside one — B4's context
   *  rule: another project's gate announces in the bottom bar + bell, never
   *  as an overlay card over this project's canvas. */
  projectId?: string | null;
  /** App's one `useRuns()` array — the DTO's own `project_id` claim is the
   *  first word on which project a gate's run belongs to (mirror fallback). */
  runs?: SessionView[];
  /** studio#735: the runs of the session on screen — their own thread asks their gates. */
  hideRuns?: ReadonlySet<string>;
}

const NO_RUNS: ReadonlySet<string> = new Set();

/**
 * F31: the toast's order, independent of which late-join read landed first (they run a few at a time now, in the
 * list's order). Gates read on a page load or a late join (`fromRead`) come first, by their runs' creation time,
 * oldest first (a run not in the list, or with no `created_at`, after them); ties keep the store's order. Gates that
 * arrived live follow in the store's order, so a live arrival queues behind the card on screen. A read or a live
 * frame for a gate already cached keeps its group (`applyGateRead`, `ingest`).
 */
export function leadCardOrder(gates: readonly OpenGate[], runs: readonly SessionView[]): OpenGate[] {
  const created = new Map<string, number>();
  for (const r of runs) if (typeof r.session.created_at === 'number') created.set(r.session.id, r.session.created_at);
  const runAt = (g: OpenGate): number => created.get(g.runId) ?? Number.POSITIVE_INFINITY;
  const read = gates.map((g, i) => ({ g, i })).filter(({ g }) => g.fromRead === true)
    .sort((a, b) => (runAt(a.g) === runAt(b.g) ? a.i - b.i : runAt(a.g) - runAt(b.g))).map(({ g }) => g);
  return [...read, ...gates.filter((g) => g.fromRead !== true)];
}

export function GateNotifications({ onSelect, projectId = null, runs = [], hideRuns = NO_RUNS }: Props): React.ReactElement {
  const gates = useGateStore((s) => s.gates);
  // studio#441: the toast speaks the Desk's words (the plain question, the work's title), in its
  // palette — no run hash, engine ordinal, raw prompt, violet or mono. The Desk is the one shell (S18d).
  const projectIdByRun = useMembershipStore((s) => s.projectIdByRun);
  // Expiry needs a re-render at the moment a dwell elapses; nothing else here
  // is stateful — the gate record itself lives (and stays) in the gate store.
  const [, bump] = useReducer((n: number) => n + 1, 0);

  const all = Object.values(gates);
  // A ranked crew (api-types 0.140.0) says which runs are held: a superseded gate or an answered ask
  // is not announced as "waiting", so the strip never counts more than Needs you does.
  const ranked = useRankedNeeds();
  const held = ranked === null ? null : new Set(ranked.attention.flatMap((a) => a.blockedRunIds ?? []));
  const scoped = all.filter((g) => !hideRuns.has(g.runId) && (held === null || held.has(g.runId)));

  // B4 (§7.1): inside a project shell, keep only THIS project's gates as
  // cards. DTO claim first (CREW-UX-2), membership mirror second; a gate we
  // genuinely cannot place (pre-0.8.0 daemon, no mirror row) still shows —
  // suppression requires KNOWING the gate is foreign, never assuming it.
  const placed = projectId === null
    ? scoped
    : scoped.filter((g) => {
        const run = runs.find((r) => r.session.id === g.runId);
        const claimed = run !== undefined ? sessionProjectId(run.session) : undefined;
        const pid = claimed !== undefined ? claimed : projectIdByRun[g.runId];
        return pid === undefined || pid === projectId;
      });
  // F31: on a page load the lead card is the oldest waiting run, not whichever of the parallel late-join reads landed
  // first; a gate that arrives live still queues behind the card on screen.
  const open = leadCardOrder(placed, runs);

  // First-paint stamping (idempotent — safe under StrictMode double render). A burst of gates is
  // ONE announcement: every member is stamped together, one card paints and the rest are its "+N",
  // so a rig with many waiting gates never cycles toasts for minutes (the Desk holds them all).
  const now = Date.now();
  for (const g of open) {
    const key = toastKey(g);
    if (!firstSeen.has(key)) firstSeen.set(key, now);
  }

  const visible = open.filter((g) => {
    const key = toastKey(g);
    if (dismissed.has(key)) return false;
    return now - (firstSeen.get(key) ?? now) < TOAST_DWELL_MS;
  });

  // Wake exactly when the soonest-expiring visible toast crosses its dwell;
  // prune ledger entries whose gate left the store (answered/terminal runs).
  useEffect(() => {
    const live = new Set(all.map(toastKey));
    for (const key of firstSeen.keys()) if (!live.has(key)) firstSeen.delete(key);
    for (const key of dismissed) if (!live.has(key)) dismissed.delete(key);
    if (visible.length === 0) return;
    const soonest = Math.min(
      ...visible.map((g) => (firstSeen.get(toastKey(g)) ?? now) + TOAST_DWELL_MS),
    );
    const t = setTimeout(bump, Math.max(soonest - Date.now(), 0) + 50);
    return () => clearTimeout(t);
  });

  // G19: gates beyond the first few are read when shown, so the store alone undercounts; the list's waiting runs that
  // this strip would also have announced (same hidden, held and project rules) are added to its "+N".
  const unread = unreadWaitingIds(gates).filter((id) => {
    if (hideRuns.has(id) || (held !== null && !held.has(id))) return false;
    if (projectId === null) return true;
    const run = runs.find((r) => r.session.id === id);
    const claimed = run !== undefined ? sessionProjectId(run.session) : undefined;
    const pid = claimed !== undefined ? claimed : projectIdByRun[id];
    return pid === undefined || pid === projectId;
  }).length;
  const more = visible.length - Math.min(visible.length, MAX_TOAST_CARDS) + unread;

  if (visible.length === 0) return <></>;

  const workOf = (id: string): string | null => {
    const v = runs.find((r) => r.session.id === id);
    const t = v === undefined ? '' : jobTitle(v.session).trim();
    return t === '' ? null : t;
  };

  const cards = visible.slice(0, MAX_TOAST_CARDS);

  return (
    <div
      // studio#722: a strip in the main column's FLOW (App mounts it above the page), never an
      // overlay — it pushes the page down, so it cannot cover a composer, a card's buttons or a thread.
      className="wk-gate-strip"
      data-testid="gate-notification-layer"
      role="region"
      aria-label="Waiting on you"
    >
      {cards.map((gate) => (
        <div
          key={toastKey(gate)}
          data-testid="gate-notification"
          data-run-id={gate.runId}
          data-variant="desk"
          className="wk-desk-toast wk-gate-strip-card"
          style={{ pointerEvents: 'auto' }}
        >
          <button
            type="button"
            data-testid="toast-dismiss"
            aria-label="Dismiss notification"
            title="Dismiss — the question stays on the Desk"
            onClick={() => { dismissed.add(toastKey(gate)); bump(); }}
            className="wk-desk-toast-x"
          >
            ✕
          </button>
          <button
            type="button"
            onClick={() => onSelect(gate.runId)}
            data-testid="gate-toast"
            data-run-id={gate.runId}
            className="wk-desk-toast-body"
          >
            <span className="wk-desk-toast-head">
              <span aria-hidden className="wk-desk-dot wk-desk-dot--waiting" />
              <b data-testid="gate-toast-question">{plainGateQuestion(gate.prompt, gate.gateKind)}</b>
            </span>
            {workOf(gate.runId) !== null && (
              <span data-testid="gate-toast-work" className="wk-desk-toast-work">{workOf(gate.runId)}</span>
            )}
            <span className="wk-desk-toast-open">Open →</span>
          </button>
          {/* UX audit row 60: one card; the rest are a count inside it, never a second stacked box. */}
          {more > 0 && (
            <p
              data-testid="gate-toast-overflow"
              className="wk-toast-line wk-desk-toast-more"
              // Inert by design: the count is a pointer to the Desk, not a control.
              // The strip is global (it shows on any screen for 20 s after a gate arrives), so the count says whose wait it is:
              // these are other runs waiting for the person, not something about the screen underneath (nothing is hidden).
              style={{ pointerEvents: 'none', margin: 0 }}
            >
              {`+${more} more waiting for you on the Desk`}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
