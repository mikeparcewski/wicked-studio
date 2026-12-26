import { useEffect, useRef, useState, type ReactNode } from 'react';
import { decideAppStage, readAppStages, type AppStage, type AppStageDecision } from '../../editors/apps/appStages.js';

export function AppStagedActions({ slug, conversation, revision, renderPreview, onApplied, onPendingCount }: {
  slug: string;
  conversation: string;
  revision: number;
  renderPreview: (preview: NonNullable<AppStage['preview']>, approve: () => void, dismiss: () => void, hold: string | null) => ReactNode;
  onApplied: (action: string) => void;
  onPendingCount?: (count: number) => void;
}): React.ReactElement | null {
  const [list, setList] = useState<AppStage[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [readAgain, setReadAgain] = useState(0);
  const [show, setShow] = useState<{ id: string; preview: NonNullable<AppStage['preview']>; hold: string | null } | null>(null);
  const [pending, setPending] = useState<{ id: string; operation: AppStageDecision } | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const lock = useRef(false);
  const mutation = useRef(0);
  const pendingCount = list.filter((stage) => ['staged', 'applying', 'needs_reconcile'].includes(stage.state)).length;

  useEffect(() => { onPendingCount?.(pendingCount); }, [onPendingCount, pendingCount]);
  useEffect(() => () => { onPendingCount?.(0); }, [onPendingCount]);

  useEffect(() => {
    const request = new AbortController();
    const stamp = mutation.current;
    void readAppStages(slug, conversation, request.signal).then(
      (rows) => {
        if (!request.signal.aborted && stamp === mutation.current) {
          setList(rows);
          setReadError(null);
        }
      },
      (err: unknown) => {
        if (!request.signal.aborted) setReadError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => request.abort();
  }, [slug, conversation, revision, readAgain]);

  const decide = async (row: AppStage, operation: AppStageDecision): Promise<void> => {
    if (lock.current) return;
    lock.current = true;
    mutation.current += 1;
    setPending({ id: row.id, operation });
    setError(null);
    setShow(null);
    try {
      const latest = await decideAppStage(slug, row, operation);
      setList((old) => old.map((s) => s.id === latest.id ? latest : s));
      if (operation === 'preview') {
        if (latest.preview === null) throw new Error('Crew did not return a preview Studio can show.');
        const needsReview = (latest.reviewRequirement ?? row.reviewRequirement) === 'independent' && !latest.review?.independentPass;
        const hold = !needsReview ? null : latest.staleReview ? 'The resolved request changed. Close this preview and ask for another review.'
          : 'A reviewer who did not build this App must pass this action before you can approve.';
        setShow({ id: row.id, preview: latest.preview, hold });
      }
      if (latest.state === 'applied') onApplied(latest.action);
    } catch (err) {
      setError({ id: row.id, message: err instanceof Error ? err.message : String(err) });
    } finally {
      lock.current = false;
      setPending(null);
      setReadAgain((count) => count + 1);
    }
  };

  if (list.length === 0 && readError === null) return null;
  return (
    <section aria-label="Staged actions">
      {readError !== null && (
        <p role="status">{readError} <button type="button" className="wk-btn wk-btn--link" onClick={() => setReadAgain((count) => count + 1)}>Try again</button></p>
      )}
      {list.map((row) => (
        <article key={row.id} aria-label={row.action} className="wk-appchat-reply" data-stage={row.id} data-state={row.state}>
          <strong>{row.action.replaceAll('_', ' ')} · App v{row.version}</strong>
          {row.title !== null && <p>{row.title}</p>}
          {row.state === 'staged' && <p>{row.reviewRequirement === 'independent' && !row.review?.independentPass
            ? 'Staged. Waiting for independent review.' : 'Staged. Waiting for your decision.'}</p>}
          {row.state === 'applied' && <p role="status">Applied{row.resultId === null ? '' : ` · Tracker task ${row.resultId}`}</p>}
          {row.state === 'declined' && <p>Declined</p>}
          {row.state === 'superseded' && <p>The draft changed. Stage the action again from the current version.</p>}
          {row.state === 'applying' && <p role="status">Applying the approved action…</p>}
          {row.state === 'needs_reconcile' && <p role="status">The outcome is unknown. Check the tracker before taking further action.</p>}
          {pending?.id === row.id && pending.operation === 'review'
            ? <p role="status">Waiting for the reviewer…</p>
            : row.staleReview ? <p role="status">The resolved request changed. Ask for another review.</p>
            : row.review !== null && <p>{row.review.independentPass ? 'Independent review passed' : `Review ${row.review.state.replaceAll('_', ' ')}`}{row.review.seat !== null ? ` · ${row.review.seat}` : ''}{row.review.model !== null ? ` · ${row.review.model}` : ''}{row.review.reason !== null ? ` · ${row.review.reason}` : ''}</p>}
          {row.reason !== null && <p>{row.reason}</p>}
          {error?.id === row.id && <p role="alert">{error.message}</p>}
          {show?.id === row.id && row.state === 'staged' && renderPreview(show.preview,
            () => { if (show.hold === null) void decide({ ...row, preview: show.preview }, 'approve'); }, () => setShow(null), show.hold)}
          {row.state === 'staged' && show?.id !== row.id && (
            <div className="wk-apps-card-foot">
              <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" disabled={pending !== null} onClick={() => void decide(row, 'preview')}>Preview action</button>
              <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={pending !== null} onClick={() => void decide(row, 'decline')}>Decline</button>
              {row.reviewRequirement !== 'none' && !row.review?.independentPass && <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={pending !== null} onClick={() => void decide(row, 'review')}>Ask for a review</button>}
            </div>
          )}
          {row.state === 'needs_reconcile' && <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" disabled={pending !== null} onClick={() => void decide(row, 'reconcile')}>Check the tracker</button>}
          {row.state === 'applying' && <button type="button" className="wk-btn wk-btn--link" disabled={pending !== null} onClick={() => setReadAgain((count) => count + 1)}>Check status</button>}
        </article>
      ))}
    </section>
  );
}
