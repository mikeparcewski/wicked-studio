import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  approveProposal,
  isProposalsUnsupported,
  landingFailure,
  memoryPayload,
  policyPayload,
  proposalKind,
  rejectProposal,
  type Proposal,
} from '../api/proposals.js';
import { useProjectsStore } from '../store/projects.js';
import { memoryReach, ProposalsList } from './ProposalsList.js';
import { useNeedsSources } from '../store/needsSources.js';
import { readErrorKind } from '../api/errors.js';
import { shortContent } from './ProposalChips.js';
import { sharedKinds } from '../api/shared-wire.js';
import { useSharedRefresh } from '../hooks/useSharedRefresh.js';
import { EmptyState, StateBanner, WaitingUpdate } from './ui/index.js';

export function ProposalsSection({ kind, heading, onDecision, onSettled, editable = false, revision = 0, runId = null, onShowAll, onShown }: {
  /** Which proposals this section reviews: Steer reviews policies, Memory reviews memories, Understand's Knowledge view data shapes. */
  kind: 'memory' | 'policy' | 'knowledge';
  /** The section title, e.g. "Rule proposals" / "Memory proposals". */
  heading: string;
  /** Memory proposals only: each card can be edited before it is approved (crew's approve-with-edit). */
  editable?: boolean;
  /** Bumped by the host when it filed a proposal itself: the list reads the queue again. */
  revision?: number;
  /** Fired after a successful approve/reject — lets a host (the dashboard) refresh its own
   *  headline count, which this self-contained section otherwise cannot know changed. */
  onDecision?: (() => void) | undefined;
  /** Fired when any approve/reject settles, failed ones too: a failed accept-with-edit still leaves a rejected
   *  copy behind (crew withdraws it), so a host showing rejected proposals reads them again. */
  onSettled?: (() => void) | undefined;
  /** Only the proposals one run filed (its learnings: `provenance.run_id`), from the run's end card. */
  runId?: string | null;
  /** How many of its kind the section shows (null while it has no answer), so a host's count is the cards' own. */
  onShown?: ((count: number | null) => void) | undefined;
  /** Leave the one-run filter. */
  onShowAll?: (() => void) | undefined;
}): React.ReactElement {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  /** Ids whose approve/reject is in flight — their buttons disable until it resolves. */
  const [decidingIds, setDecidingIds] = useState<ReadonlySet<string>>(new Set<string>());
  /** The post-decision note (approved / rejected / a failed decision), in-band. */
  const [note, setNote] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<{ kind: 'offline' | 'error'; message: string; id: string; verb: 'approve' | 'reject'; content?: string; reach?: 'operator' } | null>(null);
  /** (studio#1337) Policy approvals whose landing crew did not confirm, with crew's reason. Such a card stays and says
   *  why; it offers Reject, approving it for every project (what crew names) and a retry at its own reach. */
  const [notLanded, setNotLanded] = useState<ReadonlyMap<string, string>>(new Map<string, string>());
  const [errorKind, setErrorKind] = useState<'offline' | 'error'>('error');

  /** The page's own read (the first one, Refresh, or after a decision here): it says when it is loading and when it fails. */
  const generation = useRef(0);
  const loadProposals = useCallback(async (fresh = true): Promise<void> => {
    const mine = ++generation.current;
    setLoading(true);
    setError(null);
    setUnsupported(false);
    try {
      const ps = await useNeedsSources.getState().readProposals({ fresh });
      if (mine === generation.current) setProposals(ps);
    } catch (e) {
      if (mine !== generation.current) return;
      setProposals([]);
      setErrorKind(readErrorKind(e));
      if (isProposalsUnsupported(e)) setUnsupported(true);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === generation.current) setLoading(false);
    }
  }, []);
  // Decided, filed or withdrawn elsewhere: the cards stay until the new list can be shown, and when the read fails.
  const update = useSharedRefresh((e) => sharedKinds('proposal')(e) || e.type === 'decisionChanged', async () => {
    // Its turn is taken when the answer is here: the page's own read on its way still counts when this one fails.
    const at = generation.current;
    const ps = await useNeedsSources.getState().readProposals();
    if (at !== generation.current) return undefined;
    const mine = ++generation.current;
    return () => { if (mine === generation.current) { setProposals(ps); setError(null); setUnsupported(false); setLoading(false); } };
  });

  // Words typed into a card outlive it: when someone else decides the proposal, its card goes and the words stay.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setDraft = useCallback((id: string, words: string | null): void => {
    setDrafts((cur) => { const next = { ...cur }; if (words === null) delete next[id]; else next[id] = words; return next; });
  }, []);
  /** Whose card was here when its words were typed: what it proposed, to tell a changed draft from an untouched one. */
  const typedOver = useRef<Record<string, string>>({});
  for (const p of proposals) if (drafts[p.id] !== undefined) typedOver.current[p.id] = memoryPayload(p).content ?? '';
  const orphans = Object.entries(drafts).filter(([id, words]) => !loading && error === null && !decidingIds.has(id) && !proposals.some((p) => p.id === id)
    && words.trim() !== '' && words.trim() !== (typedOver.current[id] ?? '').trim());

  useEffect(() => {
    void loadProposals(revision > 0);
  }, [loadProposals, revision]);

  const visible = useMemo(
    () => proposals.filter((p) => proposalKind(p) === kind && (runId === null || p.provenance['run_id'] === runId)),
    [proposals, kind, runId],
  );

  const count = loading || error !== null || unsupported ? null : proposals.filter((p) => proposalKind(p) === kind).length;
  useEffect(() => { onShown?.(count); return () => onShown?.(null); }, [count, onShown]);

  const decide = useCallback((id: string, verb: 'approve' | 'reject', content?: string, reach?: 'operator'): void => {
    setNote(null);
    setDecisionError(null);
    // The newest list says somebody already decided it (it is waiting to be shown): nothing is sent.
    const newest = useNeedsSources.getState().proposals;
    if (update.waiting && newest !== null && !newest.some((p) => p.id === id)) {
      setNote('Someone else already decided this proposal, so nothing was sent.');
      update.show();
      return;
    }
    const proposal = proposals.find((p) => p.id === id);
    const title = content !== undefined ? shortContent(content) : proposal === undefined ? 'Proposal' : shortContent(memoryPayload(proposal).content ?? policyPayload(proposal).rule ?? 'Proposal');
    setDecidingIds((cur) => new Set(cur).add(id));
    // An approve with an edit: crew files the edited copy, approves it and rejects the original. A policy approved for
    // every project sends crew's `reach: "operator"` (the way forward a failed project landing names).
    const call = verb === 'reject' ? rejectProposal(id)
      : content !== undefined ? approveProposal(id, { content })
        : reach !== undefined ? approveProposal(id, { reach }) : approveProposal(id);
    void call
      .then((out) => {
        // studio#1337: crew answered 200 but did not confirm the rule landed. Never "Approved": the card says why and
        // offers the ways forward; the queue is read again for crew's state. This section's own kind decides (a retry
        // can be made after the list was cleared), never a row that may be gone.
        const failed = verb === 'approve' && kind === 'policy' ? landingFailure(out) : null;
        setNotLanded((cur) => {
          if (failed === null && !cur.has(id)) return cur;
          const next = new Map(cur);
          if (failed === null) next.delete(id);
          else next.set(id, failed);
          return next;
        });
        if (failed !== null) {
          setNote(`Not approved, its rule did not land as asked: ${title}`);
          void loadProposals();
          return;
        }
        // The row leaves the queue optimistically; a background reload reconciles with the
        // server's state (another reviewer may have decided others in the meantime).
        setProposals((cur) => cur.filter((p) => p.id !== id));
        setDraft(id, null);
        // An approve-with-edit approves an edited COPY and then rejects the original; when that reject
        // failed, the original is still pending and must not be approved too (api-types ProposalEdit).
        const originalPending = (out as { edited?: { originalPending?: boolean } } | undefined)?.edited?.originalPending === true;
        const scope = verb === 'approve' && kind === 'memory' && proposal
          ? ' · ' + memoryReach(proposal, useProjectsStore.getState().projects) : '';
        setNote(originalPending
          ? `Saved your edit: ${title}${scope}. The original proposal is still pending; reject it so its words are not approved too.`
          : `${verb === 'approve' ? (content !== undefined ? 'Approved with your edit' : 'Approved') : 'Rejected'}: ${title}${scope}`);
        onDecision?.();
        update.covered();
        void loadProposals();
      })
      .catch((e: unknown) => {
        setDecisionError({ kind: readErrorKind(e), message: e instanceof Error ? e.message : String(e), id, verb, ...(content !== undefined ? { content } : {}), ...(reach !== undefined ? { reach } : {}) });
      })
      .finally(() => {
        onSettled?.();
        setDecidingIds((cur) => {
          const next = new Set(cur);
          next.delete(id);
          return next;
        });
      });
  }, [kind, loadProposals, onDecision, onSettled, proposals, update, setDraft]);

  const onApprove = useCallback((id: string, content?: string) => decide(id, 'approve', content), [decide]);
  const onApproveEverywhere = useCallback((id: string) => decide(id, 'approve', undefined, 'operator'), [decide]);
  const onReject = useCallback((id: string) => decide(id, 'reject'), [decide]);

  return (
    <section data-testid="proposals-section" data-kind={kind} className="wk-gk-stack">
      <div className="wk-gk-row">
        <h2 className="wk-section-title">
          {heading}
          {!unsupported && !loading && error === null && <span className="wk-gk-count"> ({visible.length})</span>}
        </h2>
        <button type="button" data-testid="proposals-section-refresh" onClick={() => void loadProposals()} className="wk-btn wk-btn--quiet wk-btn--sm">Refresh</button>
      </div>
      {runId !== null && (
        <p data-testid="proposals-section-run-filter" className="wk-gk-muted">
          What one run learned.{' '}
          {onShowAll !== undefined && <button type="button" data-testid="proposals-section-show-all" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={onShowAll}>Show every proposal</button>}
        </p>
      )}
      {note !== null && <p data-testid="proposals-section-note" role="status" className="wk-gk-note">{note}</p>}
      {decisionError !== null && (
        <div data-testid="proposals-section-note">
          <p className="wk-gk-muted">Could not {decisionError.verb} this proposal.</p>
          <StateBanner kind={decisionError.kind} what="the decision result" error={decisionError.message} onRetry={() => decide(decisionError.id, decisionError.verb, decisionError.content, decisionError.reach)} />
        </div>
      )}
      {unsupported ? (
        <EmptyState data-testid="proposals-section-unsupported" title="Studio's service does not support proposal review yet." />
      ) : (
        <div ref={update.ref}><WaitingUpdate update={update} />
        {orphans.map(([id, words]) => (
          <div key={id} role="status" data-testid="proposal-draft-kept" data-proposal-id={id} className="wk-gk-note">
            <p>Someone else already decided this proposal. Your words were not saved; they are kept here to copy.</p>
            <textarea readOnly aria-label="Your words" className="wk-field" rows={3} value={words} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" data-testid="proposal-draft-dismiss" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setDraft(id, null)}>Dismiss</button>
          </div>
        ))}
        <ProposalsList drafts={drafts} onDraft={setDraft} editable={editable} proposals={visible} loading={loading} error={error} errorKind={errorKind} decidingIds={decidingIds} notLanded={notLanded} onApprove={onApprove} onApproveEverywhere={onApproveEverywhere} onReject={onReject} onRetry={() => void loadProposals()} /></div>
      )}
    </section>
  );
}
