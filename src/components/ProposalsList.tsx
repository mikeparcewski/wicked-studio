import { useState } from 'react';
import { useProjectsStore } from '../store/projects.js';
import {
  memoryPayload,
  policyPayload,
  policySteeringType,
  proposalKind,
  type Proposal,
} from '../api/proposals.js';
import { readErrorKind } from '../api/errors.js';
import { knowledgeKind, knowledgePayload } from '../api/knowledgeShapes.js';
import { KindChip, severityWord } from './ProposalChips.js';
import { StateBanner, EmptyState, Skeleton, TechDetails } from './ui/index.js';
import { sessionPath } from '../board/sessionModel.js';

/** An operator approval removes both project and repository restrictions. */
export function memoryReach(p: Proposal, projects: readonly { id: string; name: string }[]): string {
  if ((p.payload as { reach?: unknown } | null)?.reach === 'operator') return 'Every project';
  const { project, repo } = p.facets;
  const where = project ? `Project ${projects.find((x) => x.id === project)?.name ?? project}` : '';
  return [where, repo ? `Repository ${repo}` : ''].filter(Boolean).join(' · ') || 'Every project';
}

const cap = (w: string): string => (w === '' ? w : w.charAt(0).toUpperCase() + w.slice(1));

function PayloadText({ proposal }: { proposal: Proposal }): React.ReactElement {
  const kind = proposalKind(proposal);
  if (kind === 'memory') {
    const { content } = memoryPayload(proposal);
    return <p data-testid="proposal-memory-content" className="wk-gk-content">{content ?? 'No content provided.'}</p>;
  }
  if (kind === 'policy') {
    const { rule } = policyPayload(proposal);
    return <p data-testid="proposal-policy-rule" className="wk-gk-content">{rule ?? 'No rule text provided.'}</p>;
  }
  if (kind === 'knowledge') return <KnowledgeText proposal={proposal} />;
  return <p data-testid="proposal-raw-payload" className="wk-gk-content">A proposal Studio can&rsquo;t show in words; its details are below.</p>;
}

/** A data shape (DES-KNOWLEDGE-DATA-001 §10): the relation it is about, its value-free summary, and what it links. */
function KnowledgeText({ proposal }: { proposal: Proposal }): React.ReactElement {
  const k = knowledgePayload(proposal);
  return (
    <div data-testid="proposal-knowledge" className="wk-gk-stack wk-gk-stack--tight">
      {k.relation !== null && (
        <p data-testid="proposal-knowledge-subject" className="wk-gk-strong">
          {k.relation}{k.source !== null && <span className="wk-gk-muted"> · data source {k.source}</span>}
        </p>
      )}
      <p data-testid="proposal-knowledge-content" className="wk-gk-content">{k.content ?? 'No content provided.'}</p>
      {k.links.length > 0 && (
        <ul data-testid="proposal-knowledge-links" className="wk-gk-links" aria-label="What this shape links">
          {k.links.map((l, i) => <li key={`${l.rel}-${i}`} data-rel={l.rel}>{l.text}</li>)}
        </ul>
      )}
    </div>
  );
}

function ProposalCard({ words, onWords, proposal, deciding, onApprove, onApproveEverywhere, onReject, editable, notLanded }: {
  proposal: Proposal;
  deciding: boolean;
  /** `content`: approve a memory proposal with these words instead of its own. */
  onApprove: (id: string, content?: string) => void;
  /** Approve a policy proposal for every project (crew's `reach: "operator"`). */
  onApproveEverywhere: ((id: string) => void) | undefined;
  onReject: (id: string) => void;
  editable: boolean;
  /** (studio#1337) Why crew could not land this policy's rule on its last approve, or null. */
  notLanded: string | null;
  /** The words being typed, when the host keeps them (so they outlive this card). */
  words?: string | undefined;
  onWords?: ((id: string, words: string | null) => void) | undefined;
}): React.ReactElement {
  const kind = proposalKind(proposal);
  const [own, setOwn] = useState<string | null>(null);
  const draft = onWords === undefined ? own : words ?? null;
  const setDraft = (w: string | null): void => { if (onWords === undefined) setOwn(w); else onWords(proposal.id, w); };
  const canEdit = editable && kind === 'memory';
  const original = memoryPayload(proposal).content ?? '';
  const edited = draft !== null && draft.trim() !== '' && draft.trim() !== original.trim();
  const steeringType = kind === 'policy' ? policySteeringType(proposal) : null;
  const severity = policyPayload(proposal).severity;
  const tier = kind === 'memory' ? memoryPayload(proposal).tier : null;
  const recall = useProjectsStore((s) => kind === 'memory' ? memoryReach(proposal, s.projects) : null);
  // A worker's proposal carries the engine-stamped `run_agent` (crew's own learnings say `crew`); older ones `agent`.
  const agent = proposal.provenance['run_agent'] ?? proposal.provenance.agent ?? proposal.provenance.helper;
  // A data shape crew's profiler filed when the person profiled a source: no run and no agent behind it (a worker's
  // proposal carries the engine-stamped `run_agent`, which a payload cannot overwrite, so it is never called crew's).
  const profiled = kind === 'knowledge' && agent === undefined && (proposal.provenance['run_id'] ?? '') === '' && (proposal.payload as { capture?: unknown } | undefined)?.capture === 'profile';
  const proposer = profiled ? 'crew\u2019s profiler, when you profiled the source' : agent === 'crew' ? 'crew (from the run\u2019s record)' : agent;
  const fromRun = proposal.provenance['run_id'];
  // Crew's words when a person let its job go on without the review it needed (a newer crew).
  const released = (proposal.payload as { released?: unknown } | null | undefined)?.released;
  // One disclosure for every internal: the proposal id, provenance and tags (studio#689 row 47).
  const details = [
    `proposal_id: ${proposal.id}`,
    ...Object.entries(proposal.provenance).map(([k, v]) => `${k}: ${String(v)}`),
    ...Object.entries(proposal.facets).map(([k, v]) => `${k}: ${String(v)}`),
    ...(kind === 'other' && proposal.payload !== undefined ? [JSON.stringify(proposal.payload) ?? ''] : []),
  ];
  return (
    <li data-testid="proposal-card" data-proposal-id={proposal.id} data-kind={kind} className="wk-gk-card">
      <div className="wk-gk-row">
        <KindChip proposal={proposal} />
        {steeringType !== null && <span data-testid="proposal-policy-target" className="wk-tag">{cap(steeringType)}</span>}
        {tier != null && <span data-testid="proposal-memory-tier" className="wk-tag">{cap(tier)}</span>}
      </div>
      {draft === null ? <PayloadText proposal={proposal} /> : (
        <label className="wk-se-field">
          <span>The memory, in your words</span>
          <textarea data-testid="proposal-edit-text" className="wk-field" rows={3} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
      )}
      {/* studio#689 row 79: what approving does, said once, in plain words. */}
      {recall !== null && <p className="wk-gk-muted">Can be recalled after approval · <strong>{recall}</strong></p>}
      {kind === 'knowledge' && (
        <p data-testid="proposal-knowledge-effect" className="wk-gk-muted">
          {knowledgeKind(proposal) === 'shape'
            ? 'Approving adds it to the Knowledge map in Understand. Agents recall it only where they may see its source and repositories.'
            : 'Approving adds it to what agents recall about the code. It links nothing, so the Knowledge map does not draw it.'}
        </p>
      )}
      {kind === 'policy' && (
        <p className="wk-gk-muted">
          Approving adds a {steeringType ?? 'steering'} rule
          {severity !== null && <> (<span data-testid="proposal-policy-severity">{severityWord(severity)}</span>)</>}.
        </p>
      )}
      <p data-testid="proposal-provenance" className="wk-gk-muted">
        Proposed by {proposer ?? 'a helper'}
        {fromRun !== undefined && fromRun !== '' && <> · <a data-testid="proposal-source-run" className="wk-link" href={sessionPath(`run:${fromRun}`)}>Open its run</a></>}
      </p>
      {typeof released === 'string' && released !== '' && <p role="note" className="wk-gk-note">{released}</p>}
      <div data-testid="proposal-facets"><TechDetails text={details} /></div>
      {notLanded !== null && (
        <p data-testid="proposal-not-landed" role="alert" className="wk-gk-note">
          Not approved: crew could not land this rule as asked. Why: {notLanded}
        </p>
      )}
      <div className="wk-gk-actions">
        {draft === null ? <>
          <button data-testid="proposal-reject" type="button" disabled={deciding} onClick={() => onReject(proposal.id)} className="wk-btn wk-btn--secondary">Reject</button>
          {canEdit && <button data-testid="proposal-edit" type="button" disabled={deciding} onClick={() => setDraft(original)} className="wk-btn wk-btn--secondary">Edit</button>}
          {/* studio#1337: after a failed landing, Try again keeps the proposal's own reach (a failure may be passing);
              approving it for every project is the separate, explicit choice crew names. */}
          {notLanded !== null && kind === 'policy' && onApproveEverywhere !== undefined && (
            <button data-testid="proposal-approve-everywhere" type="button" disabled={deciding} onClick={() => onApproveEverywhere(proposal.id)} className="wk-btn wk-btn--secondary">Approve for every project</button>
          )}
          <button data-testid="proposal-approve" type="button" disabled={deciding} onClick={() => onApprove(proposal.id)} className="wk-btn wk-btn--primary">{notLanded !== null ? 'Try again' : 'Approve'}</button>
        </> : <>
          <button data-testid="proposal-edit-cancel" type="button" disabled={deciding} onClick={() => setDraft(null)} className="wk-btn wk-btn--secondary">Cancel</button>
          <button data-testid="proposal-approve-edited" type="button" disabled={deciding || !edited}
            title={edited ? undefined : 'Change the words to approve an edit, or Cancel and approve it as filed'}
            onClick={() => onApprove(proposal.id, draft.trim())} className="wk-btn wk-btn--primary">Approve with this edit</button>
        </>}
      </div>
    </li>
  );
}

export function ProposalsList({ proposals, loading, error, decidingIds, onApprove, onApproveEverywhere, onReject, onRetry, errorKind, editable = false, notLanded, drafts, onDraft }: {
  /** Words being typed, by proposal id, when the host keeps them. */
  drafts?: Readonly<Record<string, string>>;
  onDraft?: (id: string, words: string | null) => void;
  proposals: Proposal[];
  loading: boolean;
  error: string | null;
  decidingIds: ReadonlySet<string>;
  onApprove: (id: string, content?: string) => void;
  /** (studio#1337) A policy whose rule did not land: approve it for every project instead. */
  onApproveEverywhere?: (id: string) => void;
  /** (studio#1337) Policy proposals whose last approve did not land their rule, with crew's reason. */
  notLanded?: ReadonlyMap<string, string>;
  editable?: boolean;
  onReject: (id: string) => void;
  onRetry?: () => void;
  errorKind?: 'offline' | 'error';
}): React.ReactElement {
  // Only the first read shows the skeleton: a background re-read keeps the cards (and any draft) mounted.
  if (loading && proposals.length === 0) return <Skeleton data-testid="proposals-loading" variant="card" />;
  if (error !== null) {
    return <StateBanner data-testid="proposals-error" kind={errorKind ?? readErrorKind(error)} what="proposals" error={error} {...(onRetry !== undefined ? { onRetry } : {})} />;
  }
  if (proposals.length === 0) return <EmptyState data-testid="proposals-empty" title="No proposals to review." />;
  return (
    <ul data-testid="proposals-list" className="wk-gk-list">
      {proposals.map((proposal) => (
        <ProposalCard key={proposal.id} words={drafts?.[proposal.id]} onWords={onDraft} editable={editable} proposal={proposal} deciding={decidingIds.has(proposal.id)} onApprove={onApprove} onApproveEverywhere={onApproveEverywhere} onReject={onReject} notLanded={notLanded?.get(proposal.id) ?? null} />
      ))}
    </ul>
  );
}
