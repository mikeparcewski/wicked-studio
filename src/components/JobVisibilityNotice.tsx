import { hasAuthToken } from '../api/authToken.js';
import { JOB_VISIBILITY_LINE } from '../board/jobVisibility.js';

/** AuthBoundary mounts a fresh workspace on sign-in. Local starts have no other readers. */
export function JobVisibilityNotice(props: { 'data-testid'?: string }): React.ReactElement | null {
  if (!hasAuthToken()) return null;
  return (
    <details {...props} className="wk-field-note">
      <summary style={{ cursor: 'pointer', color: 'var(--ink-body)' }}>{JOB_VISIBILITY_LINE}</summary>
      <p>They can also read context included in this job, such as linked issue text, the rules brief, learnings,
        earlier answers you select, and document names and notes.</p>
    </details>
  );
}
