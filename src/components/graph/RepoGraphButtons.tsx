import { useState } from 'react';
import { Network, Share2 } from 'lucide-react';
import type { RepoEntry, SessionView } from '../../api/types.js';
import { knowledgeMarks, type KnowMark, type RepoKnowledgeRead } from '../../board/repoKnowledge.js';
import { useDisplayText } from '../../hooks/useHomePath.js';
import { useNeedsClock } from '../../hooks/useNeedsRows.js';
import { knowledgeOf, useRepoKnowledgeFor } from '../../store/repoKnowledge.js';

export type GraphView = 'code' | 'domain';

/** The word that says what a mark's colour says (never the colour alone): its own flag, or "old" for an index older
 *  than a week (amber; Repositories says the age on the row's own line). */
function flagOf(m: KnowMark): string | null {
  if (m.flag !== undefined) return m.flag;
  return m.id === 'code' && m.tone === 'warn' ? 'old' : null;
}

/** One repository's two graphs, each with its state as a dot, its value and its warning in words
 *  (board/repoKnowledge.ts). Understand and the chat both offer the graphs with these. */
export function RepoGraphButtons({ repo, runs, read, now, onOpen }: {
  repo: RepoEntry;
  /** `null`: the job list could not be read (the title says so, never "not on record"). */
  runs: readonly SessionView[] | null;
  read: RepoKnowledgeRead;
  now: number;
  onOpen: (repo: RepoEntry, view: GraphView) => void;
}): React.ReactElement {
  // The marks' sentences can carry the engine's words (a code-graph finding names a path): `~/…` in the default layer.
  const display = useDisplayText();
  const marks = knowledgeMarks(repo, runs, read, now);
  const code = marks.find((m) => m.id === 'code')!;
  const req = marks.find((m) => m.id === 'reqgraph')!;
  const label = (m: KnowMark): string => `${repo.name}: ${display(m.title).replace(/\.$/, '')}. Open it`;
  return (
    <span className="wk-uc-graph-links">
      <button type="button" className="wk-uc-graphbtn" data-testid="understand-graph-open" data-tone={code.tone} title={display(code.title)} aria-label={label(code)} onClick={() => onOpen(repo, 'code')}>
        <span className="wk-know-dot" aria-hidden /><Network size={14} aria-hidden />Code graph
        <span className="wk-uc-graphval" data-testid="understand-graph-value">{code.value}</span>
        {flagOf(code) !== null && <span className="wk-know-flag" data-testid="understand-graph-flag">{flagOf(code)}</span>}
      </button>
      <button type="button" className="wk-uc-graphbtn" data-testid="understand-graph-req" data-tone={req.tone} title={display(req.title)} aria-label={label(req)} onClick={() => onOpen(repo, 'domain')}>
        <span className="wk-know-dot" aria-hidden /><Share2 size={14} aria-hidden />Requirements graph
        <span className="wk-uc-graphval" data-testid="understand-graph-value">{req.value}</span>
        {flagOf(req) !== null && <span className="wk-know-flag" data-testid="understand-graph-flag">{flagOf(req)}</span>}
      </button>
    </span>
  );
}

/** The repositories a chat reads, folded in its details. Their graphs are read only once the person opens the list. */
export function ChatScopeRepos({ scoped, registered, runs, onOpenGraph }: {
  scoped: readonly { id: string; name: string }[];
  registered: readonly RepoEntry[] | null;
  runs: readonly SessionView[] | null;
  /** Absent where the chat offers no graphs (a page's own chat): the names alone. */
  onOpenGraph?: ((repo: RepoEntry, view: GraphView) => void) | undefined;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <details data-testid="chat-scope-repos" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Repositories in scope ({scoped.length})</summary>
      {open && onOpenGraph !== undefined
        ? <ScopeGraphs scoped={scoped} registered={registered ?? []} runs={runs} onOpen={onOpenGraph} />
        : <ul>{scoped.map((r) => <li key={r.id}>{r.name}</li>)}</ul>}
    </details>
  );
}

function ScopeGraphs({ scoped, registered, runs, onOpen }: {
  scoped: readonly { id: string; name: string }[];
  registered: readonly RepoEntry[];
  runs: readonly SessionView[] | null;
  onOpen: (repo: RepoEntry, view: GraphView) => void;
}): React.ReactElement {
  const now = useNeedsClock();
  const entries = scoped.map((r) => ({ ...r, entry: registered.find((x) => x.id === r.id) }));
  const knowledge = useRepoKnowledgeFor(entries.flatMap((r) => (r.entry === undefined ? [] : [r.id])));
  return (
    <ul>
      {entries.map((r) => (
        <li key={r.id} data-testid="chat-scope-repo" data-repo-id={r.id}>
          {r.name}
          {r.entry !== undefined && <RepoGraphButtons repo={r.entry} runs={runs} read={knowledgeOf(knowledge, r.id)} now={now} onOpen={onOpen} />}
        </li>
      ))}
    </ul>
  );
}
