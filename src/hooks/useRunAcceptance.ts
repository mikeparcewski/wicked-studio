import { useEffect } from 'react';
import type { CoreEvent, RunAcceptanceView, SessionView } from '../api/types.js';
import type { ChainModel } from '../board/chainModel.js';
import { overrideRemovedWalkthrough } from '../board/checkState.js';
import { proposalKindOf } from '../board/proposalCard.js';
import type { OpenGate } from '../store/gates.js';
import { useRunAcceptanceStore } from '../store/runAcceptance.js';
import { useSharedRefresh } from './useSharedRefresh.js';

/** A step's streamed words: frequent, and they change no check themselves. */
const OUTPUT = 'unitOutputDelta';

/** The run a frame is about: its own `session`, or the run a relayed team row names. */
function runOf(e: CoreEvent): string | null {
  const f = e as unknown as { session?: unknown; event?: { payload?: { run_id?: unknown } | null } | null };
  const id = f.session ?? f.event?.payload?.run_id;
  return typeof id === 'string' ? id : null;
}

/**
 * The acceptance read a session's run block needs (WT-U2): `GET /runs/:id/acceptance`, read when
 * a run has a walkthrough, reaches hand-over, or the operator opens Checks and evidence.
 * Crew computes the per-step check state at each read. While the checks are on screen (`checksShown`)
 * the run's own frames read it again: an isolated QE verdict can settle before the workflow moves.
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
  const moved = `${view.session.status}:${view.session.unit_ix}:${gate?.ord ?? ''}:${gate?.receivedAt ?? ''}`;
  useEffect(() => {
    if (wants) void useRunAcceptanceStore.getState().read(id);
  }, [id, wants, moved]);
  // The checks are on screen: read again when crew says something about this run, and after a reconnect. A verdict can
  // settle while its step is still working, so the step's own output counts too, at most one read every ten seconds.
  const read = (): Promise<void> => useRunAcceptanceStore.getState().read(id);
  useSharedRefresh((e) => runOf(e) === id && e.type !== OUTPUT, read, { enabled: checksShown, afterMs: 2_000 });
  useSharedRefresh((e) => runOf(e) === id && e.type === OUTPUT, read, { enabled: checksShown, afterMs: 10_000, reconnect: false });
  return useRunAcceptanceStore((s) => s.byRun[id] ?? null);
}
