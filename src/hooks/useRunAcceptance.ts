import { useEffect } from 'react';
import type { RunAcceptanceView, SessionView } from '../api/types.js';
import type { ChainModel } from '../board/chainModel.js';
import { overrideRemovedWalkthrough } from '../board/checkState.js';
import { proposalKindOf } from '../board/proposalCard.js';
import type { OpenGate } from '../store/gates.js';
import { useRunAcceptanceStore } from '../store/runAcceptance.js';

/**
 * The acceptance read a session's run block needs (WT-U2): `GET /runs/:id/acceptance`, read when
 * a run has a walkthrough, reaches hand-over, or the operator opens Checks and evidence.
 * Crew computes the per-step check state at each read. The open checks panel also refreshes
 * during execution because an isolated QE verdict can settle before the workflow moves.
 * A failed read does not supply a verdict.
 */
/** `finished`: the chat-native run page (DES-CHAT-NATIVE-RUN) reads it for a finished run too — its final message
 *  says what checked the work in crew's own words. */
export function useRunAcceptance(view: SessionView, chain: ChainModel, gate: OpenGate | undefined, finished = false, checksShown = false): RunAcceptanceView | null {
  const id = view.session.id;
  const walkthrough = chain.steps.some((s) => s.catalog === 'walkthrough_review' && s.state !== 'struck' && s.state !== 'replaced');
  const deliver = proposalKindOf(id, gate, view.units) === 'deliver';
  // The pair removed by the accepted plan's override (WT §4.9): crew's read is the only place
  // "end-to-end testing is yours" comes from, so it is asked for although no step names a walkthrough.
  const wants = checksShown || walkthrough || deliver || overrideRemovedWalkthrough(view.session) || (finished && view.session.status === 'completed');
  const refreshChecks = checksShown && view.session.status === 'executing';
  const moved = `${view.session.status}:${view.session.unit_ix}:${gate?.ord ?? ''}:${gate?.receivedAt ?? ''}`;
  useEffect(() => {
    if (wants) void useRunAcceptanceStore.getState().read(id);
  }, [id, wants, moved]);
  useEffect(() => {
    if (!refreshChecks) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void useRunAcceptanceStore.getState().read(id);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [id, refreshChecks]);
  return useRunAcceptanceStore((s) => s.byRun[id] ?? null);
}
