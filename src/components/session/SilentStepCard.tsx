import { useState } from 'react';
import { api } from '../../api/client.js';
import type { SessionView, WorkUnit } from '../../api/types.js';
import { gatewayBlockedWords, reconnectWords, silentWords, type SilentStep } from '../../board/silentStep.js';
import { phaseLabel } from '../gateVerdictModel.js';
import { stepWord } from '../../board/runConversation.js';

/** The nudge the worker gets: the same words as the needs-you card's (the stall watchdog's hand-off). */
export const SILENT_NUDGE =
  'The operator is checking in: you have been silent for a long time. Continue the task, or say what is blocking you.';

/**
 * (J4 0.16.6) A running step that has said nothing for 5 min or more: said on the run page in plain words, with the
 * levers an executing run has (queue a check-in, retry the step; Stop is the
 * header's). A slow model turn can be this quiet, so it is not called a failure.
 */
export function SilentStepCard({ view, silent, name }: { view: SessionView; silent: SilentStep; name: (cli: string) => string }): React.ReactElement {
  const runId = view.session.id;
  const [busy, setBusy] = useState<null | 'nudge' | 'move'>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  const ord = silent.ord;
  const step = ord === null ? null : stepWord(phaseLabel(runId, view.units, ord));
  const who = silent.cli === null ? null : name(silent.cli);
  const why = reconnectWords(silent) ?? gatewayBlockedWords(silent);
  // wicked-crew#2293: a down gateway holds every helper the same: nudging or moving the step cannot reach a model.
  const held = silent.gatewayBlocked === true;
  const pool = view.session.clis ?? [];
  const unit = view.units.find((candidate) => candidate.ord === ord) as (WorkUnit & { reviewer_seat?: string | null }) | undefined;
  const chosenReviewer = unit?.reviewer_seat;
  const retryCli = chosenReviewer ?? (pool.length === 1 ? pool[0] : undefined);
  const plannerCanHear = view.session.power?.on === true && view.session.power.orchestrator.ord === ord;
  const canQueueCheckIn = ord === null || plannerCanHear || view.units.some((unit) => unit.ord > ord && unit.tool_cmd == null);
  const act = async (kind: 'nudge' | 'move'): Promise<void> => {
    setBusy(kind);
    setNote(null);
    try {
      if (kind === 'move') {
        // studio#1121: the silent step this card names; crew refuses (409 gate_changed) if the run moved on.
        const r = await api.reassignRun(runId, retryCli, undefined, ord ?? undefined);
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
          ? `It keeps retrying, so this is not a slow turn.${silent.gatewayDown === true ? ' The model gateway is down: Nerve Center shows it.' : ''}`
          : 'A slow turn can be this quiet.'}
      </p>
      {!held && <div className="wk-silent-btns">
        {canQueueCheckIn && <button type="button" data-testid="silent-step-nudge" disabled={busy !== null} onClick={() => void act('nudge')} className="wk-btn wk-btn--secondary wk-btn--sm">
          {busy === 'nudge' ? 'Sending…' : 'Send a check-in'}
        </button>}
        <button type="button" data-testid="silent-step-move" disabled={busy !== null} onClick={() => void act('move')} className="wk-btn wk-btn--secondary wk-btn--sm">
          {busy === 'move' ? 'Restarting…' : retryCli !== undefined ? `Restart with ${name(retryCli)}` : 'Retry the step'}
        </button>
      </div>}
      {note !== null && <p data-testid="silent-step-note" role={note.tone === 'fail' ? 'alert' : 'status'} className="wk-silent-note" data-tone={note.tone}>{note.text}</p>}
    </section>
  );
}
