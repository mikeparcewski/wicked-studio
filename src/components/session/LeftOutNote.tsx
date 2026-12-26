import { useLaunchNotices } from '../../store/launchNotices.js';

/** The helpers crew left off this session's job when it started, in crew's own sentences (`POST /runs` → 201 `leftOut`). */
export function LeftOutNote({ sessionId }: { sessionId: string }): React.ReactElement | null {
  const entry = useLaunchNotices((s) => s.leftOut[sessionId]);
  if (entry === undefined) return null;
  return (
    <div className="wk-launch-notice-wrap wk-measure wk-measure--thread">
      <div role="status" data-testid="session-left-out" className="wk-launch-notice">
        <p className="wk-launch-notice-title">{entry.why.length === 1 ? 'The job started without one of your helpers' : 'The job started without some of your helpers'}</p>
        {entry.why.map((w) => <p key={w} className="wk-launch-notice-body">{w}</p>)}
        <div className="wk-launch-notice-acts">
          <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="session-left-out-dismiss" onClick={() => useLaunchNotices.getState().dropLeftOut(entry.runId)}>Close</button>
        </div>
      </div>
    </div>
  );
}
