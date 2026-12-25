import { useEffect, useState } from 'react';
import { isRouteUnsupported } from '../api/errors.js';
import { teamPlanApi } from '../api/teamPlan.js';
import { gateInstance } from '../board/gateContract.js';
import { useGateStore } from '../store/gates.js';
import { useConnectionStore } from '../store/connection.js';
import { useTeamPlanStore, type TeamFold } from '../store/teamPlan.js';

/**
 * One team reader for the chain and thread. Keep the recorded rows across
 * reconnects and re-read on a new gate, a moved unit or a manual retry.
 */
export function useTeamFold(runId: string | null, moved = ''): { fold: TeamFold | null; error: string | null; retry: () => void } {
  const fold = useTeamPlanStore((s) => (runId === null ? null : s.byRun[runId] ?? null));
  const connected = useConnectionStore((s) => s.status === 'connected');
  const gate = useGateStore((s) => (runId === null ? undefined : s.gates[runId]));
  const opening = gateInstance(gate);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (runId === null) return;
    useTeamPlanStore.getState().track(runId);
    return () => useTeamPlanStore.getState().untrack(runId);
  }, [runId]);

  useEffect(() => {
    if (runId === null) return;
    // On mount and on each REconnect — never on the drop itself: during an outage the fold stands.
    if (!connected && (useTeamPlanStore.getState().byRun[runId]?.snapshot ?? null) !== null) return;
    let cancelled = false;
    teamPlanApi.team(runId)
      .then((resp) => {
        if (cancelled) return;
        setError(null);
        useTeamPlanStore.getState().hydrate(runId, resp);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(isRouteUnsupported(e) ? null : e instanceof Error ? e.message : String(e));
      });
    return () => { cancelled = true; };
  }, [runId, moved, connected, attempt, opening, gate?.prompt, gate?.gateKind, gate?.lifecycle, gate?.runId]);

  return { fold, error, retry: () => setAttempt((n) => n + 1) };
}
