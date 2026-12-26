import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { executingOrd } from '../api/run-state.js';
import type { CoreEvent, SessionView } from '../api/types.js';
import { useRunEventStore } from '../store/events.js';
import { NarratorFeed, phaseName } from './NarratorFeed.js';
import { NowBar } from './NowBar.js';
import { LiveActivity } from './session/LiveActivity.js';
import { deriveArtifacts, lastNarration, type NarratorContext } from './narrator.js';

// ── The inline run block — the shipped narrator modules over one launched run ────────────────

const EMPTY_EVENTS: CoreEvent[] = [];

/** Lifecycle frames that move authoritative snapshot detail → re-fetch (useRunModel's rule). */
const LIFECYCLE: ReadonlySet<string> = new Set([
  'sessionStarted', 'unitPlanned', 'unitDistributed', 'unitExecuting', 'gateDecided',
  'unitDone', 'unitDenied', 'awaitingHuman', 'resumed', 'runCancelled', 'sessionFailed',
  'sessionCompleted',
]);

export function RuleRunActivity({ runId }: { runId: string }): React.ReactElement {
  const events = useRunEventStore((s) => s.byRun[runId]) ?? EMPTY_EVENTS;
  const lifecycleTick = useRunEventStore((s) => {
    const evs = s.byRun[runId];
    if (evs === undefined) return 0;
    let n = 0;
    for (const e of evs) if (LIFECYCLE.has(e.type)) n += 1;
    return n;
  });
  const [view, setView] = useState<SessionView | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .getRun(runId)
      .then(({ run }) => {
        if (!cancelled) setView(run);
      })
      .catch(() => {
        /* snapshot unavailable (daemon restart, test fixture) — the honest launched line stays */
      });
    return () => {
      cancelled = true;
    };
  }, [runId, lifecycleTick]);

  const session = view?.session;
  const units = useMemo(() => view?.units ?? [], [view]);
  const ordered = useMemo(() => [...units].sort((a, b) => a.ord - b.ord), [units]);
  const executingUnitOrd = useMemo(
    () => (session === undefined ? null : executingOrd(session, units)),
    [session, units],
  );
  const byOrd = useMemo(() => new Map(ordered.map((u) => [u.ord, u])), [ordered]);
  const phaseOf = useCallback(
    (ord: number | null | undefined): string => {
      if (typeof ord !== 'number') return 'this phase';
      const unit = byOrd.get(ord);
      return unit === undefined ? `unit ${ord}` : phaseName(runId, unit);
    },
    [byOrd, runId],
  );
  const ctx: NarratorContext = useMemo(
    () => ({ phaseOf, intent: session?.problem ?? null }),
    [phaseOf, session?.problem],
  );
  const lastLine = useMemo(() => lastNarration(events, ctx), [events, ctx]);
  const artifacts = useMemo(() => deriveArtifacts(events, view, ctx), [events, view, ctx]);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const jumpToLatest = useCallback(() => {
    const el = feedScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  return (
    <div
      data-testid="assist-run"
      data-run-id={runId}
      className="flex flex-col overflow-hidden rounded-lg"
      style={{ border: '1px solid var(--surface-raised)', background: 'var(--surface-card)' }}
    >
      {view === null || session === undefined ? (
        <p data-testid="assist-run-waiting" className="px-3 py-2 font-mono text-xs" style={{ color: 'var(--ink-muted)' }}>
          Run <span className="font-semibold">{runId.slice(0, 8)}</span> started. Waiting for progress…
        </p>
      ) : (
        <>
          <NowBar
            status={session.status}
            orderedUnits={ordered}
            executingUnitOrd={executingUnitOrd}
            phaseOf={phaseOf}
            lastLine={lastLine}
            artifacts={artifacts}
            onJumpToLatest={jumpToLatest}
          />
          {/* What its working step is doing now, its meter, and the in-flight check (operator 2026-10-30). */}
          {executingUnitOrd !== null && (
            <div className="wk-assist-live">
              <LiveActivity runId={runId} ord={executingUnitOrd} kind="chat" seat={byOrd.get(executingUnitOrd)?.assigned_cli ?? null} label="this job" />
            </div>
          )}
          {/* The feed scrolls INSIDE this fixed-height block — the dock's thread stays one column. */}
          <div className="flex h-72 flex-col overflow-hidden">
            <NarratorFeed
              view={view}
              orderedUnits={ordered}
              executingUnitOrd={executingUnitOrd}
              phaseOf={phaseOf}
              lens="feed"
              scrollRef={feedScrollRef}
            />
          </div>
        </>
      )}
    </div>
  );
}
