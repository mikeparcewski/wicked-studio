import { useState } from 'react';
import { api } from '../../api/client.js';

/** Why a job was not put away or brought back, in Studio's own words. The service's text is not repeated. */
function archiveRefusal(e: unknown, archived: boolean): string {
  const what = archived ? 'archive this job' : 'bring this job back';
  return typeof e === 'object' && e !== null && (e as { status?: unknown }).status === 403
    ? `You are not allowed to ${what}. It needs an account with operator rights.`
    // The write may have landed: a dropped answer or a server error does not tell.
    : `Studio couldn’t confirm the change. Refresh the list, and try again if you still want to ${what}.`;
}

/** Archive or unarchive one job: `write` does it and then calls `done`; `refused` says at its row why it did not work. */
export function useArchiveWrite(id: string, archived: boolean, done: () => void): { write: () => void; refused: React.ReactNode } {
  const [error, setError] = useState<string | null>(null);
  const write = (): void => {
    setError(null);
    api.archiveRun(id, archived).then(done, (e: unknown) => setError(archiveRefusal(e, archived)));
  };
  return { write, refused: error === null ? null : <p role="alert" data-testid="everything-archive-error" className="wk-field-note wk-everything-refused">{error}</p> };
}

/** The Archived lists' Unarchive, with its refusal beside it. */
export function UnarchiveButton({ id, done }: { id: string; done: () => void }): React.ReactElement {
  const { write, refused } = useArchiveWrite(id, false, done);
  return (
    <>
      {refused}
      <button type="button" data-testid="everything-unarchive" data-run-id={id} onClick={write} className="wk-btn wk-btn--secondary wk-btn--sm">Unarchive</button>
    </>
  );
}
