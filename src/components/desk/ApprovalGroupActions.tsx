import { useEffect, useRef, useState } from 'react';
import { type OpenGate, useGateStore } from '../../store/gates.js';
import { gateOpenPath, sameGateShown, useGateActionStore } from '../../board/gateActions.js';
import {
  BATCH_NOTE_KEY, groupAnswerable, runBatchDecision, sameGroupShown, useBatchGateStore,
} from '../../board/batchGates.js';
import { decisionPreview, takeRestoredNote } from '../../board/undoQueue.js';
import type { Navigate } from '../../hooks/useRoute.js';

/**
 * THE APPROVALS GROUP ROW'S OWN CONTROLS (DES-STUDIO-REBUILD-001 Amendment 5, slice S18a):
 * the Desk's answer to "2 approvals" — Approve all / Reject all, plus an optional
 * reject-with-a-reason, right on the folded group row (the group still expands to open each
 * member with "Show each").
 *
 * Keep the first opening shown for each member. A replacement goes to its own review even
 * when the same jobs and counts are on screen. Once a decision is gone from the page (answered or
 * withdrawn) it is forgotten, so the job's next question is a new arrival (studio#1662). The shared batch path owns undo and dispatch.
 *
 * The safety asymmetry (the classic bar's, §9.2): Approve all and bare Reject all fire directly;
 * Reject with a reason PAUSES on a one-line input whose text rides every reject as `amend`, and a
 * reason handed back by an Undo re-seeds the input (never lost — `BATCH_NOTE_KEY`).
 */
export function ApprovalGroupActions({ runIds, label, navigate }: {
  runIds: readonly string[];
  label: string;
  navigate: Navigate;
}): React.ReactElement {
  const running = useBatchGateStore((s) => s.running);
  const queued = useBatchGateStore((s) => s.queued);
  const gates = useGateStore((s) => s.gates);
  const [shown, setShown] = useState<Record<string, OpenGate>>({});
  useEffect(() => {
    const arrivals = runIds.filter((id) => gates[id] && !shown[id]);
    const kept = Object.entries(shown).filter(([id]) => gates[id]);
    if (arrivals.length || kept.length < Object.keys(shown).length) setShown(Object.fromEntries([...kept, ...arrivals.map((id) => [id, gates[id]!] as const)]));
  }, [gates, runIds, shown]);
  const eligible: OpenGate[] = [];
  const review: string[] = [];
  const answers = useGateActionStore((s) => s.byGate);
  // A member with an answer of its own on its way is in neither pile: the count on the button is what the batch sends.
  const answered = (id: string): boolean => { const a = answers[id]; return !running && !queued && a !== undefined && (a.queued || a.busy || a.answered !== null); };
  const left = runIds.filter((id) => !answered(id));
  for (const id of left) {
    const gate = gates[id];
    if (groupAnswerable(gate) && gate.runId === id && sameGateShown(shown[id] ?? gate, gate)) eligible.push(gate);
    else review.push(id);
  }
  const [reasonFor, setReasonFor] = useState<readonly OpenGate[] | null>(null);
  const reasonOpen = reasonFor !== null;
  const changed = reasonFor !== null && (reasonFor.length !== eligible.length ||
    reasonFor.some((shown, i) => !sameGateShown(shown, eligible[i])));
  // A reject reason handed back by Undo re-seeds the input (never lost).
  const restored = (): string => takeRestoredNote(BATCH_NOTE_KEY, (group) => sameGroupShown(group, eligible));
  const [note, setNote] = useState(restored);
  // The requests the words were written about: they never carry over to another group.
  const noteFor = useRef<readonly OpenGate[]>(eligible);
  const noteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (reasonOpen) noteRef.current?.focus();
  }, [reasonOpen]);

  const busy = running || queued;
  const approveAll = (): void => { if (!busy) void runBatchDecision({ approve: true }, eligible); };
  const rejectAll = (): void => { if (!busy) void runBatchDecision({ approve: false }, eligible); };
  const submitReason = (): void => {
    if (busy || changed || !reasonFor) return;
    const amend = note.trim();
    setReasonFor(null);
    setNote('');
    void runBatchDecision(amend === '' ? { approve: false } : { approve: false, amend }, reasonFor);
  };
  const first = review[0];
  const reviewLink = first === undefined ? null : (
    <a className="wk-need-act" href={gateOpenPath('', first)} data-testid="need-group-review"
      onClick={(e) => {
        // In-app: a page load would drop an answer still in its undo window (the queue lives in page memory).
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(gateOpenPath('', first));
      }}>
      {review.length > 1 ? 'Review first of ' + review.length : gates[first]?.gateKind === 'plan_approval' ? 'Review plan' : 'Review separately'}
    </a>
  );
  if (eligible.length === 0 && !reasonOpen) return <>{reviewLink}</>;

  return (
    <span className="wk-need-group-acts" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      {reviewLink}
      {reasonOpen ? (
        <>
          {changed && <span role="status">The selection changed. Cancel and review the new requests.</span>}
          <input
            ref={noteRef}
            type="text"
            data-testid="need-group-reject-reason"
            aria-label={review.length ? "Reason for rejecting eligible requests (optional)" : "Reason for rejecting all (optional)"}
            placeholder="reason (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                submitReason();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setReasonFor(null);
                setNote('');
              }
            }}
            style={{
              minWidth: '12em', background: 'var(--surface-card)', border: '1px solid var(--surface-raised)',
              borderRadius: 'var(--radius-md)', outline: 'none', fontSize: 'var(--text-xs)',
              fontFamily: 'var(--font-sans)', color: 'var(--ink-high)', padding: '3px 8px',
            }}
          />
          <button type="button" className="wk-need-act" onClick={() => setReasonFor(null)}>Cancel</button>
          <span aria-hidden style={{ fontSize: 'var(--text-2xs)', color: 'var(--ink-dim)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap' }}>
            {changed ? 'Esc to cancel' : '↵ reject · esc cancel'}
          </span>
        </>
      ) : (
        <>
          <button
            type="button"
            data-testid="need-group-approve-all"
            disabled={busy}
            title={decisionPreview('approve', eligible.length)}
            onClick={approveAll}
            className="wk-need-act"
          >
            {review.length ? 'Approve ' + eligible.length + ' eligible' : left.length === runIds.length ? label : 'Approve all ' + eligible.length}
          </button>
          <button
            type="button"
            data-testid="need-group-reject-all"
            disabled={busy}
            title={decisionPreview('reject', eligible.length)}
            onClick={rejectAll}
            className="wk-need-act"
          >
            {review.length ? 'Reject ' + eligible.length + ' eligible' : 'Reject all ' + eligible.length}
          </button>
          <button
            type="button"
            data-testid="need-group-reject"
            disabled={busy}
            title="Record a reason on each eligible request"
            onClick={() => {
              const back = restored();
              if (back !== '') setNote(back);
              else if (!sameGroupShown(noteFor.current, eligible)) setNote('');
              noteFor.current = eligible;
              setReasonFor(eligible);
            }}
            className="wk-need-act"
          >
            Reject with reason…
          </button>
        </>
      )}
      {/* Per-id honesty (§9.2): which ids failed, why, retry-just-this-one — said ONCE per page, by the inline Undo
          that owns the batch's result (BatchFailures, studio 0.16.4), never by every copy of these buttons. */}
    </span>
  );
}
