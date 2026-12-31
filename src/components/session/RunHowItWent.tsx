import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import type { SessionView } from '../../api/types.js';
import { campaignOf, PROJECT_RULES_NOT_IN_FORCE, projectNotApplied, runSignalsOf } from '../../board/runSignals.js';

/**
 * How a job went, in crew's own sentences (`board/runSignals.ts`), with what is not on record named. Crew counts them on
 * the job's own read only (it goes through the job's log), so this reads that once where the details are open, and again
 * when the job's state changes. Nothing on a crew without the field, or when the read fails.
 */
export function RunHowItWent({ view }: { view: SessionView }): React.ReactElement | null {
  const id = view.session.id;
  const status = view.session.status;
  const [read, setRead] = useState<SessionView | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.getRun(id)).then((r) => { if (live) setRead(r.run); }, () => { /* nothing is claimed */ });
    return () => { live = false; };
  }, [id, status]);
  // The answer for the job shown before never stands under this one.
  const signals = runSignalsOf(read?.session?.id === id ? read : view);
  if (signals === null) return null;
  return (
    <section data-testid="run-signals" aria-labelledby={`run-signals-${id}`}>
      <h4 id={`run-signals-${id}`} className="wk-run-tab-heading">How this job went</h4>
      {signals.lines.length > 0 && (
        <ul data-testid="run-signals-lines" className="wk-run-tab-list">
          {signals.lines.map((l) => <li key={l} className="wk-run-tab-line">{l}</li>)}
        </ul>
      )}
      {signals.missing.map((m) => <p key={m} data-testid="run-signals-missing" className="wk-run-tab-line wk-run-tab-muted">{m}</p>)}
    </section>
  );
}

/** One audit read per campaign: every job of it asks the same thing. A failed read is asked again by the next job. */
const reads = new Map<string, Promise<boolean>>();
/** TESTS ONLY. */
export const resetCampaignReads = (): void => reads.clear();
function notApplied(campaign: string): Promise<boolean> {
  let read = reads.get(campaign);
  if (read === undefined) {
    read = Promise.resolve().then(() => api.getAuditByAction('campaign.launched', 500)).then(({ entries }) => projectNotApplied(entries, campaign));
    reads.set(campaign, read);
    read.catch(() => reads.delete(campaign));
  }
  return read;
}

/**
 * A campaign's job whose project was not applied (an older engine): its page says so, outside the fold, where the job is
 * read. Crew writes it to the campaign's launch record. Nothing for any other job, and nothing when it is not on record.
 */
export function CampaignProjectNote({ runId }: { runId: string }): React.ReactElement | null {
  const campaign = campaignOf(runId);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (campaign === null) return;
    let live = true;
    notApplied(campaign).then((no) => { if (live && no) setShown(campaign); }, () => { /* nothing is claimed */ });
    return () => { live = false; };
  }, [campaign]);
  if (campaign === null || shown !== campaign) return null;
  return <p data-testid="run-campaign-project-note" role="note" className="wk-session-base-note">{PROJECT_RULES_NOT_IN_FORCE}</p>;
}
