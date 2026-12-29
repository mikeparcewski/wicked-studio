import type { DeliveryHeld } from '../store/deliveryHeld.js';
import { TechDetails } from './ui/TechDetails.js';

/** Work that waits before it is sent: what would go where, and why. For an approval, pressing the button approves exactly
 *  the state shown here; crew asks again when anything changed. A required review has no button: a separate review of
 *  finished work can't be counted yet, and a button that leads nowhere would be worse than saying so. */
export function DeliveryHold({ held, onApprove }: { held: DeliveryHeld; onApprove: (approvalId: string) => void }): React.ReactElement {
  return (
    <div data-testid="delivery-hold" data-kind={held.kind} role="status" className="flex flex-col gap-1.5">
      <p>
        {held.kind === 'approval' && held.reviewed
          ? 'Another agent reviewed the final state, but not files that only earlier commits still hold. Nothing has been sent. Do you want to send it with them?'
          : held.kind === 'approval'
          ? 'No other agent has reviewed this work in its final state. Nothing has been sent. Do you want to send it?'
          : 'This work needs a review by another agent in its final state. A separate review of finished work can’t be counted yet. Nothing has been sent, and the work stays saved.'}
      </p>
      <p className="font-mono break-all" data-testid="delivery-hold-what">Commit {held.commit.slice(0, 10)} to {held.destination}</p>
      {held.commits !== null && held.commits > 1 && (
        <p data-testid="delivery-hold-history">{held.commits} commits are sent with everything in them, also what a later one changed or took out again.</p>
      )}
      {held.onlyInHistory.length > 0 && (
        <p role="note" data-testid="delivery-hold-gone" style={{ color: 'var(--status-warn)', overflowWrap: 'anywhere' }}>
          No longer in the final files, but still sent with the earlier commits: {held.onlyInHistory.join(', ')}
        </p>
      )}
      <TechDetails summary="Exactly what would be sent" text={[`Commit ${held.commit}`, `Tree ${held.tree}`, `To ${held.destination}`]} />
      {held.kind === 'approval' && (
        <button
          type="button"
          data-testid="delivery-hold-approve"
          className="rounded-lg px-3 py-1.5 text-xs font-semibold font-mono transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
          style={{ background: 'var(--accent)', color: 'var(--accent-fg)', alignSelf: 'flex-start' }}
          onClick={() => onApprove(held.approvalId)}
        >
          Approve and send
        </button>
      )}
    </div>
  );
}
