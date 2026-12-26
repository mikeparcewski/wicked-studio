import type { SharedRefresh } from '../../hooks/useSharedRefresh.js';

/** A teammate's change that is waiting for the pointer or the typing to leave the list (`useSharedRefresh`): one button
 *  that shows it now. It takes no room, so the rows under it do not move. */
export function WaitingUpdate({ update }: { update: Pick<SharedRefresh, 'waiting' | 'show'> }): React.ReactElement {
  return (
    <div className="wk-waiting-update" role="status">
      {update.waiting && <button type="button" data-testid="shared-update-show" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={update.show}>Show new changes</button>}
    </div>
  );
}
