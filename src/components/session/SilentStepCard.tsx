import { useState } from 'react';
import { api } from '../../api/client.js';
import type { RosterSeat, SessionView, WorkUnit } from '../../api/types.js';
import { gatewayBlockedWords, reconnectWords, silentWords, type SilentStep } from '../../board/silentStep.js';
import { cliFamily, standInBase } from '../../board/seatNames.js';
import { isOfferable, phaseLabel, reassignCandidates, reassignRefusedOf, runBenchesOf } from '../gateVerdictModel.js';
import { stepWord } from '../../board/runConversation.js';

/** The nudge the worker gets: the same words as the needs-you card's (the stall watchdog's hand-off). */
export const SILENT_NUDGE =
  'The operator is checking in: you have been silent for a long time. Continue the task, or say what is blocking you.';

/** Whether a step still to come takes a check-in, as far as the wire says (the engine's `hears_operator_messages`): not a
 *  tool step, a stand-in, a lead's review of a member's step, or a re-run of the checks alone. */
function hearsCheckIn(unit: WorkUnit): boolean {
  const { member_step: member } = unit as WorkUnit & { member_step?: { reviewing?: unknown } | null };
  return unit.tool_cmd == null && standInBase(unit.assigned_cli ?? '') === null
    && member?.reviewing == null && unit.repo_checks?.requested_rerun == null;
}

/**
 * (J4 0.16.6) A running step that has said nothing for 5 min or more: said on the run page in plain words, with the
 * levers an executing run has (queue a check-in, retry the step, move it to another of the job's helpers; Stop is the
 * header's). A slow model turn can be this quiet, so it is not called a failure.
 */
export function SilentStepCard({ view, silent, name, roster = null }: { view: SessionView; silent: SilentStep; name: (cli: string) => string; roster?: readonly RosterSeat[] | null }): React.ReactElement {
  const runId = view.session.id;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  const ord = silent.ord;
  const step = ord === null ? null : stepWord(phaseLabel(runId, view.units, ord));
  const who = silent.cli === null ? null : name(silent.cli);
  const why = reconnectWords(silent) ?? gatewayBlockedWords(silent);
  // wicked-crew#2293: a down gateway holds every helper the same: nudging or moving the step cannot reach a model.
  const held = silent.gatewayBlocked === true;
  const pool = view.session.clis ?? [];
  const unit = view.units.find((candidate) => candidate.ord === ord) as (WorkUnit & { reviewer_seat?: string | null }) | undefined;
  // A named seat can be refused (the work's author on its review, a seat outside the pool); with none named the engine picks.
  const seat = unit?.reviewer_seat ?? (pool.length === 1 ? unit?.assigned_cli : undefined);
  const retryCli = seat != null && pool.includes(seat) && !reassignRefusedOf(view.units, ord).includes(seat) ? seat : undefined;
  // crew#2167: a retry with nobody named may land on the same helper again. These go where the person says: the job's other
  // helpers that can take the step now, on another program, never one the engine refuses. A reviewer the person named stays.
  const now = unit?.assigned_cli ?? silent.cli;
  const others = now == null || unit?.reviewer_seat != null || unit?.tool_cmd != null ? []
    : reassignCandidates(pool, now, roster, reassignRefusedOf(view.units, ord), runBenchesOf(view.session))
      .filter((c) => isOfferable(c) && standInBase(c.cli) === null && cliFamily(c.cli).family !== cliFamily(now).family);
  const plannerCanHear = view.session.power?.on === true && view.session.power.orchestrator.ord === ord;
  const canQueueCheckIn = ord === null || plannerCanHear || view.units.some((unit) => unit.ord > ord && hearsCheckIn(unit));
  const act = async (kind: 'nudge' | 'move', to: string | undefined = retryCli): Promise<void> => {
    setBusy(to !== undefined && to !== retryCli ? to : kind);
    setNote(null);
    try {
      if (kind === 'move') {
        // studio#1121: the silent step this card names; crew refuses (409 gate_changed) if the run moved on.
        const r = await api.reassignRun(runId, to, undefined, ord ?? undefined);
        setNote({ tone: 'ok', text: `${step ?? `Step ${r.ord}`} is running again${r.cli !== undefined ? ` on ${name(r.cli)}` : ''}.` });
      } else {
        await api.injectMessage(runId, SILENT_NUDGE, 'all');
        setNote({ tone: 'ok', text: 'Check-in queued.' });
      }
    } catch (e) {
      setNote({ tone: 'fail', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-testid="silent-step" data-minutes={silent.minutes} aria-label={silentWords(silent)} className="wk-silent">
      <p data-testid="silent-step-headline" className="wk-silent-q">
        {silentWords(silent, { bare: true })}{who !== null ? ` from ${who}` : ''}{step !== null ? ` on ${step}` : ''}{why !== null ? (held ? `: ${why}` : `: ${who ?? 'the helper'} is ${why}`) : ''}
      </p>
      <p data-testid="silent-step-why" className="wk-silent-p">
        {held
          ? `${who ?? 'The helper'} cannot reach its model, so this is not a slow turn. Nerve Center shows the gateway. If it stays down the job fails and says so.`
          : why !== null
          ? `It keeps retrying, so this is not a slow turn.${silent.gatewayDown === true ? ' The model gateway is down: Nerve Center shows it.' : ''} If it stays silent, the job’s watchdog may restart the step on its own, with another helper if it can, or ask you, depending on your settings.`
          : 'A slow turn can be this quiet. If it stays silent, the job’s watchdog may restart the step on its own, with another helper if it can, or ask you, depending on your settings.'}
      </p>
      {!held && <div className="wk-silent-btns">
        {canQueueCheckIn && <button type="button" data-testid="silent-step-nudge" disabled={busy !== null} onClick={() => void act('nudge')} className="wk-btn wk-btn--secondary wk-btn--sm">
          {busy === 'nudge' ? 'Sending…' : 'Send a check-in'}
        </button>}
        <button type="button" data-testid="silent-step-move" disabled={busy !== null} onClick={() => void act('move')} className="wk-btn wk-btn--secondary wk-btn--sm">
          {busy === 'move' ? 'Restarting…' : retryCli !== undefined ? `Restart with ${name(retryCli)}` : 'Retry the step'}
        </button>
        {others.map((c) => <button key={c.cli} type="button" data-testid="silent-step-move-to" data-cli={c.cli} disabled={busy !== null}
          onClick={() => void act('move', c.cli)} className="wk-btn wk-btn--secondary wk-btn--sm">
          {busy === c.cli ? 'Moving…' : `Move it to ${name(c.cli)}`}
        </button>)}
      </div>}
      {note !== null && <p data-testid="silent-step-note" role={note.tone === 'fail' ? 'alert' : 'status'} className="wk-silent-note" data-tone={note.tone}>{note.text}</p>}
    </section>
  );
}
