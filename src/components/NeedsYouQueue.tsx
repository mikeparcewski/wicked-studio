import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, CircleHelp, Eye, Sparkles } from 'lucide-react';
import type { SessionView } from '../api/types.js';
import { calmCopy, type NeedRow } from '../board/needsYou.js';
import { focusLockNote, memberPage, needCount, needSection, SECTIONS, visibleMembers, type NeedSection } from '../board/needsQueue.js';
import { acceptMemoryPreview } from '../board/proposalTriage.js';
import { useNeedsQueue, type NeedsQueue } from '../hooks/useNeedsQueue.js';
import { useHydrateVisibleRows } from '../hooks/useHydrateRuns.js';
import { useFocusLockStore } from '../store/focusLock.js';
import { REVEAL_FRESH_MS, REVEAL_MS, useQueueReveal } from '../store/queueReveal.js';
import type { Navigate } from '../hooks/useRoute.js';
import { TONE_COLOR } from './narrator.js';
import { AgeStamp } from './AgeStamp.js';
import { QuestionRow } from './desk/QuestionRow.js';
import { ApprovalGroupActions } from './desk/ApprovalGroupActions.js';
import { needRunId } from '../board/deskModel.js';
import { deskVerb, plainRunTitle } from '../board/deskWords.js';
import { Switch } from './ui/index.js';
import { FailureWhy } from './desk/FailureWhy.js';
import { InlineUndo } from './InlineUndo.js';
import { batchFailedResult } from './desk/BatchFailures.js';
import { keysOfKind, useUndoQueue } from '../board/undoQueue.js';
import { BATCH_KEY } from '../board/batchGates.js';
import { gateKeyOf } from '../board/gateActions.js';
import { MEMORY_ACCEPT_KEY } from '../hooks/useAcceptMemory.js';

/**
 * THE NEEDS-YOU QUEUE (DES-HOME-COMMAND-CENTER §3) — the home page's spine.
 *
 * Renders the rows {@link needsYouRows} folded — severity-ordered, narrated
 * one-liners, honest ages, and ONE act-in-place verb per row:
 *   gate         → Open gate › (the run's approval dock — `…#gate`)
 *   failed run   → Retry › (Retry-as-prefill: deposits, navigates, POSTS NOTHING)
 *   repo graph   → Re-index › (the same prefill idiom) / Open repo ›
 *   campaign     → Open test › (the engine campaign, rendered in Test vocabulary — #203)
 *   stalled chat → Open chat ›
 *   elicitation  → Answer ›   steer request → Steer ›   stall escalation → Check run ›
 *   proposal     → Review ›  (a proposal GROUP also carries "Accept N memory-only ›" — Wave B, idea 4)
 *
 * Studio wave 2b: the rows, their grouping ("2 approvals", expandable), the ranking,
 * the keyboard cursor and the verbs all come from `useNeedsQueue` — this component only
 * renders them. Keys: focus the queue (Tab or click), then ⌥J/⌥K (or ↓/↑) walk it and Enter acts.
 *
 * THE CONTRADICTION GUARD IS STRUCTURAL: this component receives the fold's
 * rows and branches on `rows.length === 0` — the calm copy derives from the
 * SAME fold that counts failures and gates, so a queue with rows can never
 * render calm (pinned by HomeBoard.queue.test.tsx).
 */

/** "2 decisions", "1 failure", "81 to review" — the summary beside "Needs you". */
const SECTION_WORDS: Record<NeedSection, (n: number) => string> = {
  decision: (n) => (n === 1 ? 'decision' : 'decisions'),
  failure: (n) => (n === 1 ? 'failure' : 'failures'),
  other: () => 'worth a look',
  review: () => 'to review',
};

const CSS = {
  row: {
    display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0,
    padding: '7px 10px',
    borderBottom: '1px solid var(--border-subtle)',
  },
  line: {
    fontSize: 'var(--text-xs)',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0,
  },
  age: {
    fontSize: 'var(--text-2xs)', fontFamily: 'var(--font-sans)', color: 'var(--ink-dim)',
    flexShrink: 0, minWidth: '3.5em', textAlign: 'right', fontVariantNumeric: 'tabular-nums',
  },
} as const satisfies Record<string, React.CSSProperties>;

/** The inbox row's kind, in a word (operator 2026-10-17: "each row reads as an actionable item: what kind"). */
const KIND_WORD: Record<NeedRow['kind'], string> = {
  gate: 'Decision', elicitation: 'Question', 'steer-request': 'Steer request', proposal: 'To review',
  'failed-run': 'Failed', 'orphaned-run': 'Stopped', 'stalled-run': 'Stalled', 'stall-escalated': 'Stalled',
  'stranded-run': 'Ready to deliver', campaign: 'Tests', 'stalled-chat': 'Chat', 'repo-graph': 'Repository',
} as Record<NeedRow['kind'], string>;

/** The inbox row's kind mark: one icon per section, the same four the folders name. */
const SECTION_ICON: Record<NeedSection, React.ReactElement> = {
  decision: <CircleHelp size={15} />,
  failure: <CircleAlert size={15} />,
  review: <Eye size={15} />,
  other: <Sparkles size={15} />,
};

/** Desk v2's inbox look for the queue's rows (the inbox owns sender, unread and the reading pane). */
export interface InboxRowLook {
  sender: (row: NeedRow) => { label: string; color: string | null };
  snippet: (row: NeedRow) => string;
  unread: (row: NeedRow) => boolean;
  selectedKey: string | null;
  onSelect: (row: NeedRow) => void;
  ageWords: (at: number | null) => string;
  /** (studio#1430 F5) A row's own extra move after its moves (the inbox's Snooze, shown where the reading pane is hidden). */
  extra?: (row: NeedRow) => React.ReactNode;
}

export function NeedsYouQueue({ queue, runs, navigate, now, inbox, partial = false, emptyCopy, bare }: {
  /** Only the rows with their moves: the host (the chat's Needs you) has its own heading, its own empty state and the
   *  block that shows a decision whose row has gone. `extra` adds a row's own move (its Snooze). */
  bare?: { extra?: (row: NeedRow) => React.ReactNode };
  /** Some needs sources did not answer: an empty queue is unknown, never the calm all-clear. */
  partial?: boolean;
  /** The queue is one folder of a non-empty inbox: its empty line, never the global all-clear. */
  emptyCopy?: string;
  /** The queue's behaviour (`useNeedsQueue`): rows, groups, cursor, verbs. */
  queue: NeedsQueue;
  /** Desk v2: render each row as an inbox row (sender · age, the question, the job, its moves). */
  inbox?: InboxRowLook;
  /** For the calm line's live working count — `calmCopy` reads `runStats`. */
  runs: SessionView[];
  navigate: Navigate;
  now?: number;
}): React.ReactElement {
  const at = now ?? Date.now();
  const sectionEl = useRef<HTMLElement | null>(null);
  // "See why" on a failed job (DES-frontdoor §4 requirement 3): which rows have their reason open.
  const [whyOpen, setWhyOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggleWhy = (key: string): void => setWhyOpen((cur) => { const next = new Set(cur); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const sectionCounts = SECTIONS.map((x) => ({ ...x, count: needCount(queue.rows.filter((r) => needSection(r) === x.id)) })).filter((x) => x.count > 0);
  const revealed = useRevealed(queue, sectionEl);
  useHydrateVisibleRows(sectionEl, queue.entries);
  const link = (path: string): { href: string; onClick: (e: React.MouseEvent) => void } => ({
    href: path,
    onClick: (e) => { e.preventDefault(); navigate(path); },
  });

  /** The act verb — the hook does it (prefills DEPOSIT and navigate; nothing is posted). */
  const act = (row: NeedRow): React.ReactElement => {
    const a = row.action;
    if (a.kind === 'open') {
      return (
        <a
          href={a.path}
          onClick={(e) => { e.preventDefault(); queue.act(a, row.key); }}
          data-testid="need-act"
          data-act="open"
          className="wk-need-act"
        >
          {deskVerb(a.label)}
        </a>
      );
    }
    return (
      <button type="button" data-testid="need-act" data-act={a.kind} onClick={() => queue.act(a, row.key)} className="wk-need-act">
        {deskVerb(a.label)}
      </button>
    );
  };

  /** A group's batch move (idea 3): its consequence is the row's line; progress replaces the verb. */
  const batchAct = (a: Extract<NeedRow['action'], { kind: 'batch-onboard' }>, consequence: string): React.ReactElement => {
    const b = queue.batch;
    const label = b.phase === 'running'
      ? `Launching ${b.done}/${b.total}…`
      : b.phase === 'done'
        ? `Launched ${b.launched}${b.failures.length > 0 ? ` · ${b.failures.length} refused` : ''}`
        : deskVerb(a.label);
    return (
      <button
        type="button"
        data-testid="need-batch-act"
        data-batch-phase={b.phase}
        disabled={b.phase !== 'idle'}
        title={b.phase === 'done' && b.failures.length > 0
          ? b.failures.map((f) => `${f.id}: ${f.error}`).join('\n')
          : b.phase === 'idle' ? `${consequence} — one run per repo, each builds that repo's code graph` : undefined}
        onClick={() => queue.act(a)}
        className="wk-need-act"
      >
        {label}
      </button>
    );
  };

  /** The proposal group's "Accept N memory-only" (idea 4): opens a preview; while queued it is the Undo. */
  const acceptAct = (a: Extract<NeedRow['action'], { kind: 'accept-memory' }>): React.ReactElement => {
    const s = queue.accept.state;
    // studio 0.16.4: while queued the one Undo is the row's inline block; this button only says it is waiting.
    const label = s.phase === 'queued'
      ? `Accepting ${s.count}…`
      : s.phase === 'sending'
        ? `Accepting ${s.done}/${s.total}…`
        // Plain words for the move (UX gate S1): what it accepts, not the triage class's name.
        : `Accept ${a.ids.length} ${a.ids.length === 1 ? 'memory' : 'memories'}`;
    return (
      <button
        type="button"
        data-testid="need-accept-act"
        data-accept-phase={s.phase}
        disabled={s.phase === 'sending' || s.phase === 'queued'}
        title={s.phase === 'idle' ? 'Preview exactly which memory proposals would be accepted' : undefined}
        onClick={() => queue.act(a)}
        className="wk-need-act"
      >
        {label}
      </button>
    );
  };

  /** The preview under the proposal group: exactly what the accept will send, and what stays. */
  const acceptPreview = (): React.ReactElement | null => {
    const s = queue.accept.state;
    if (s.phase !== 'preview') return null;
    return (
      <div
        data-testid="need-accept-preview"
        data-count={s.items.length}
        style={{ ...CSS.row, flexDirection: 'column', alignItems: 'stretch', gap: '4px', paddingLeft: '27px' }}
      >
        <span style={{ ...CSS.line, whiteSpace: 'normal', color: 'var(--ink-body)' }}>
          {acceptMemoryPreview(s.items.length, s.staying)}
        </span>
        <ul style={{ margin: 0, paddingLeft: '16px', maxHeight: '120px', overflowY: 'auto' }}>
          {s.items.map((i) => (
            <li key={i.id} data-testid="need-accept-item" data-id={i.id} style={{ ...CSS.line, display: 'list-item' }}>
              {i.subject}
            </li>
          ))}
        </ul>
        <span style={{ display: 'flex', gap: '6px' }}>
          <button type="button" data-testid="need-accept-confirm" onClick={queue.accept.confirm} className="wk-need-act">
            {`Accept these ${s.items.length}`}
          </button>
          <button type="button" data-testid="need-accept-cancel" onClick={queue.accept.cancel} className="wk-need-act" style={{ color: 'var(--ink-muted)' }}>
            Cancel
          </button>
        </span>
      </div>
    );
  };

  /** A paged group's pager (a proposal group shows a few members at a time). */
  const pager = (row: NeedRow): React.ReactElement | null => {
    const m = memberPage(row, queue.pages[row.key] ?? 0);
    if (m.pages <= 1) return null;
    const next = Math.min(m.items.length, m.total - m.to);
    return (
      <div data-testid="need-members-pager" data-page={m.page} style={{ ...CSS.row, paddingLeft: '27px' }}>
        <span style={{ ...CSS.age, flex: 1 }}>{`Showing ${m.from}–${m.to} of ${m.total}`}</span>
        {m.page > 0 && (
          <button type="button" data-testid="need-page-prev" onClick={() => queue.setPage(row.key, m.page - 1)} className="wk-need-act">
            Previous
          </button>
        )}
        {m.page < m.pages - 1 && (
          <button type="button" data-testid="need-page-next" onClick={() => queue.setPage(row.key, m.page + 1)} className="wk-need-act">
            {`Next ${next}`}
          </button>
        )}
      </div>
    );
  };

  /** The Desk's row (skin `desk`, S4): a plain card — the subject in words, one line under it
   *  ("project · what · age"), and ONE plain action on the right. Same keys, verbs and testids. */
  /** Desk v2's inbox row: the same keys, testids and moves as the Desk row, laid out as mail. */
  const inboxLine = (row: NeedRow, testId: 'need-row' | 'need-member', look: InboxRowLook): React.ReactElement => {
    const selected = queue.selectedKey === row.key;
    const isGroup = row.members !== undefined;
    const open = isGroup && queue.expanded.has(row.key);
    const from = look.sender(row);
    const unread = look.unread(row);
    const current = look.selectedKey === row.key;
    // The one spark mark (UI-CONTRACT §2): the most urgent row, the list's first.
    const urgent = testId === 'need-row' && queue.rows[0]?.key === row.key;
    const undo = undoOf(row);
    return (
      <div
        key={row.key}
        data-testid={testId}
        data-kind={row.kind}
        data-key={row.key}
        data-undo-host={undo?.host}
        data-count={row.members?.length ?? 1}
        data-queue-item={row.key}
        data-kbd-selected={selected ? 'true' : undefined}
        data-reveal={revealed.has(row.key) ? 'true' : undefined}
        data-unread={unread ? 'true' : undefined}
        data-section={needSection(row)}
        aria-current={current ? 'true' : undefined}
        tabIndex={-1}
        className={`wk-inbox-row${testId === 'need-member' ? ' wk-inbox-row--member' : ''}${revealed.has(row.key) ? ' wk-need-row--reveal' : ''}`}
        onClick={(e) => { if ((e.target as Element).closest('a, button, input, textarea, select, [role="radio"]') === null) look.onSelect(row); }}
      >
        {/* The kind at a glance: a decision, a failure, something to review or another look (one icon
            per section); the dot on it is "unread", like a mail list. */}
        <span aria-hidden className="wk-inbox-mark" data-section={needSection(row)}>{SECTION_ICON[needSection(row)]}</span>
        <span className="wk-inbox-from">
          <span data-testid="need-kind" data-section={needSection(row)} className="wk-inbox-kind-chip">{isGroup ? `${row.members?.length ?? 0} ${KIND_WORD[row.kind] ?? 'items'}` : KIND_WORD[row.kind] ?? 'Needs you'}</span>
          {urgent && <span aria-hidden data-urgent="true" className="wk-desk-dot wk-desk-dot--urgent" title="Most urgent" />}
          {from.color !== null && <i aria-hidden className="wk-chart-swatch wk-chart-swatch--dot" style={{ background: from.color }} />}
          <button type="button" className="wk-inbox-sender" data-testid="desk-inbox-row" data-key={row.key} onClick={() => look.onSelect(row)} aria-label={`Read: ${row.question ?? row.text}`}>{from.label}</button>
          <AgeStamp at={row.at} now={at} testId="need-age" {...(isGroup ? {} : { href: row.subjectPath, onOpen: navigate })} />
        </span>
        {/* A group's line states the consequence before the click (needsYou: batch moves); its subject is the snippet. */}
        <span data-testid="need-line" className="wk-inbox-subject" title={row.question ?? row.text}>{row.question ?? row.text}</span>
        {isGroup
          ? <span className="wk-inbox-snippet">{row.subject}</span>
          : <a {...link(row.subjectPath)} title={row.subjectFull ?? row.subject} className="wk-inbox-snippet wk-desk-need-title">{look.snippet(row)}</a>}
        <span className="wk-inbox-acts">
          {isGroup ? (
            <span className="wk-need-acts">
              <button type="button" data-testid="need-group-toggle" aria-expanded={open} onClick={() => queue.toggle(row.key)} className="wk-need-act wk-need-act--quiet">
                {open ? 'Fold' : 'Show each'}
              </button>
              {row.action.kind === 'batch-onboard' && batchAct(row.action, row.text)}
              {row.action.kind === 'accept-memory' && acceptAct(row.action)}
              {row.action.kind === 'batch-approve' && <ApprovalGroupActions runIds={row.action.runIds} label={row.action.label} navigate={navigate} />}
            </span>
          ) : row.kind === 'gate' && row.action.kind === 'open' ? (
            deskGate(row, row.action)
          ) : row.kind === 'failed-run' && failedView(row) !== null ? (
            <span className="wk-need-acts">
              <button type="button" data-testid="need-why-toggle" aria-expanded={whyOpen.has(row.key)} onClick={() => toggleWhy(row.key)} className="wk-need-act">
                {whyOpen.has(row.key) ? 'Hide why' : 'See why'}
              </button>
              {act(row)}
            </span>
          ) : (
            <span className="wk-need-acts">{act(row)}</span>
          )}
          {look.extra?.(row)}
        </span>
        {rowUndo(undo)}
      </div>
    );
  };

  const deskLine = (row: NeedRow, testId: 'need-row' | 'need-member'): React.ReactElement => {
    const selected = queue.selectedKey === row.key;
    const isGroup = row.members !== undefined;
    const open = isGroup && queue.expanded.has(row.key);
    const waiting = row.tone === 'gate' || row.tone === 'human';
    // The one yellow dot (DESIGN-simple §1a): the most urgent row, the list's first.
    const urgent = testId === 'need-row' && queue.rows[0]?.key === row.key;
    const dot = urgent ? ' wk-desk-dot--urgent' : waiting ? ' wk-desk-dot--waiting' : '';
    const undo = undoOf(row);
    return (
      <div
        key={row.key}
        data-testid={testId}
        data-kind={row.kind}
        data-key={row.key}
        data-undo-host={undo?.host}
        data-count={row.members?.length ?? 1}
        data-queue-item={row.key}
        data-kbd-selected={selected ? 'true' : undefined}
        data-reveal={revealed.has(row.key) ? 'true' : undefined}
        tabIndex={-1}
        className={`wk-desk-need wk-desk-need--wrap${testId === 'need-member' ? ' wk-desk-need--member' : ''}${isGroup && row.action.kind === 'batch-approve' ? ' wk-desk-need--acts-below' : ''}${selected ? ' wk-desk-need--selected' : ''}${revealed.has(row.key) ? ' wk-need-row--reveal' : ''}`}
      >
        <span aria-hidden data-urgent={urgent ? 'true' : undefined} className={`wk-desk-dot${dot}`} style={urgent || waiting ? undefined : { background: TONE_COLOR[row.tone] }} />
        <span className="wk-desk-need-body">
          {isGroup ? (
            <span title={row.subject} className="wk-desk-need-title">{row.subject}</span>
          ) : (
            <a {...link(row.subjectPath)} title={row.subjectFull ?? row.subject} className="wk-desk-need-title">{plainRunTitle(row.subject)}</a>
          )}
          <span className="wk-desk-need-line">
            {/* studio#422: the question in plain words; the engine's prompt is underneath. */}
            <span data-testid="need-line" title={row.question ?? row.text}>{row.question ?? row.text}</span>
            <span aria-hidden> · </span>
            <AgeStamp at={row.at} now={at} testId="need-age" {...(isGroup ? {} : { href: row.subjectPath, onOpen: navigate })} />
          </span>
        </span>
        {/* One slot for the row's moves (phone: its own line under the title, UX gate S1). */}
        {isGroup ? (
          <span className="wk-need-acts">
            {/* Looking first (UX gate S3: HIER): "Show each" leads, the batch answers follow. */}
            <button type="button" data-testid="need-group-toggle" aria-expanded={open} onClick={() => queue.toggle(row.key)} className="wk-need-act wk-need-act--quiet">
              {open ? 'Fold' : 'Show each'}
            </button>
            {row.action.kind === 'batch-onboard' && batchAct(row.action, row.text)}
            {row.action.kind === 'accept-memory' && acceptAct(row.action)}
            {row.action.kind === 'batch-approve' && <ApprovalGroupActions runIds={row.action.runIds} label={row.action.label} navigate={navigate} />}
          </span>
        ) : row.kind === 'gate' && row.action.kind === 'open' ? (
          // S5: a gate is answered in its row (deliver, retry and escalation gates open their card).
          deskGate(row, row.action)
        ) : row.kind === 'failed-run' && failedView(row) !== null ? (
          <span className="wk-need-acts">
            <button type="button" data-testid="need-why-toggle" aria-expanded={whyOpen.has(row.key)} onClick={() => toggleWhy(row.key)} className="wk-need-act">
              {whyOpen.has(row.key) ? 'Hide why' : 'See why'}
            </button>
            {act(row)}
          </span>
        ) : (
          <span className="wk-need-acts">{act(row)}</span>
        )}
        {bare?.extra?.(row)}
        {rowUndo(undo)}
      </div>
    );
  };

  /** The failed run a `failed-run` row names, when the run list holds it. */
  const failedView = (row: NeedRow): SessionView | null => {
    const id = row.key.startsWith('fail:') ? row.key.slice('fail:'.length) : null;
    return id === null ? null : runs.find((v) => v.session.id === id) ?? null;
  };

  const sectionTitle = (id: NeedSection): React.ReactElement => {
    const sec = sectionCounts.find((x) => x.id === id);
    return (
      <p data-testid="need-section" data-section={id} className="wk-need-section">
        {sec?.title}
        {inbox !== undefined && sec !== undefined && <span className="wk-need-section-count"> · {sec.count}</span>}
      </p>
    );
  };

  const deskGate = (row: NeedRow, a: Extract<NeedRow['action'], { kind: 'open' }>): React.ReactElement => {
    const runId = needRunId(row) ?? '';
    const units = runs.find((v) => v.session.id === runId)?.units ?? [];
    return (
      <QuestionRow
        runId={runId}
        units={units}
        openPath={a.path}
        openLabel={deskVerb(a.label)}
        onOpen={(e) => { e.preventDefault(); queue.act(a, row.key); }}
      />
    );
  };

  // Where a row WAS: its gates, a batch, an accept — shown here only when no row or bar for them is on screen.
  const failedBatch = batchFailedResult(navigate);
  const orphanGateKeys = useUndoQueue((st) => [keysOfKind(st, 'gate'), keysOfKind(st, BATCH_KEY), keysOfKind(st, MEMORY_ACCEPT_KEY)].filter((x) => x !== '').join(' '));
  /** studio 0.16.4: the row's inline Undo — a gate row's answer, an approval group's batch, a memory group's accept —
   *  in its own line under the row; null for rows that queue nothing. The row's root carries the same host name. */
  const undoOf = (row: NeedRow): { host: string; keys: string[] } | null => {
    if (row.members !== undefined) {
      // The group's own members (a batch carries them): another approvals group never shows this one's batch.
      if (row.action.kind === 'batch-approve') return { host: 'batch-bar', keys: row.action.runIds.map(gateKeyOf) };
      if (row.action.kind === 'accept-memory') return { host: 'memory-bar', keys: [MEMORY_ACCEPT_KEY] };
      return null;
    }
    const runId = row.kind === 'gate' && row.action.kind === 'open' ? needRunId(row) : null;
    return runId === null || runId === '' ? null : { host: 'desk-row', keys: [gateKeyOf(runId)] };
  };
  const rowUndo = (u: { host: string; keys: string[] } | null): React.ReactElement | null =>
    u === null ? null : <InlineUndo host={u.host} keys={u.keys} className="wk-need-undo" renderFailed={failedBatch} />;

  // The Desk's row is the only row since the classic skins retired (S18d); Desk v2 lays it out as mail.
  const line = (row: NeedRow, testId: 'need-row' | 'need-member'): React.ReactElement => (inbox !== undefined ? inboxLine(row, testId, inbox) : deskLine(row, testId));

  return (
    <section
      ref={(el) => { sectionEl.current = el; queue.rootRef(el); }}
      tabIndex={0}
      aria-label="Needs you — focus, then arrow keys or Alt+J/Alt+K to move and Enter to act"
      data-testid="needs-you-queue"
      data-count={queue.count}
      data-focus-lock={queue.focus.on ? 'on' : 'off'}
      className="wk-desk-needs"
    >
      {/* studio 0.16.4: where a gate's row WAS — its decision's result when the row has gone (answered elsewhere, the
          run moved on), in the list's flow. Shown only when no row or card for that gate is on screen. */}
      {bare === undefined && <InlineUndo host="needs-queue" fallback keys={orphanGateKeys === '' ? [] : orphanGateKeys.split(' ')} className="wk-need-undo wk-need-undo--list" renderFailed={failedBatch} />}
      {bare === undefined && (
        <h2 className={inbox !== undefined ? 'wk-sr-only' : 'wk-desk-section-title'}>
          Needs you
          {sectionCounts.length > 0 && (
            <span data-testid="needs-summary" className="wk-desk-section-aside">
              {' · '}{sectionCounts.map((x) => `${x.count} ${SECTION_WORDS[x.id](x.count)}`).join(' · ')}
            </span>
          )}
        </h2>
      )}
      {/* Just the top one (idea 10): the rest are hidden, never dropped — they come back when the
          held item clears, or at once with "Show all". */}
      {queue.focus.on && (
        <p
          data-testid="need-focus-note"
          data-hidden={queue.focus.hidden}
          style={{ ...CSS.row, margin: 0, borderBottom: 'none', paddingTop: 0, color: 'var(--ink-muted)', fontSize: 'var(--text-xs)' }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>{focusLockNote(queue.focus.hidden)}</span>
          <button
            type="button"
            data-testid="need-focus-show-all"
            onClick={() => useFocusLockStore.getState().setOn(false)}
            className="wk-need-act"
          >
            Show all
          </button>
        </p>
      )}
      {queue.rows.length === 0 && bare !== undefined ? null : queue.rows.length === 0 && inbox !== undefined ? (
        // The inbox's own empty state (operator 2026-10-17): recognizable as the inbox even with nothing in it.
        <div data-testid="home-calm" className="wk-inbox-calm">
          <span aria-hidden className="wk-inbox-calm-icon"><CheckCircle2 size={22} /></span>
          <p className="wk-inbox-calm-title">{emptyCopy !== undefined ? emptyCopy : partial ? 'Nothing to show from what could be read; some sources did not answer.' : 'Nothing needs you right now'}</p>
          {emptyCopy === undefined && !partial && <p className="wk-inbox-calm-line">{calmLine(calmCopy(runs))}</p>}
        </div>
      ) : queue.rows.length === 0 ? (
        // The ONLY calm copy on the page — same fold, one branch (§3).
        <p
          data-testid="home-calm"
          style={{
            margin: 0, padding: '4px 10px 12px',
            fontSize: 'var(--text-sm)', color: 'var(--ink-muted)',
          }}
        >
          {emptyCopy ?? (partial ? 'Nothing to show from what could be read; some sources did not answer.' : calmCopy(runs))}
        </p>
      ) : (
        <div>
          {queue.rows.map((row, i) => (
            <div key={row.key} role="group" data-section={needSection(row)}>
              {bare === undefined && (i === 0 || needSection(queue.rows[i - 1]!) !== needSection(row)) && sectionTitle(needSection(row))}
              {line(row, 'need-row')}
              {whyOpen.has(row.key) && failedView(row) !== null && <FailureWhy view={failedView(row)!} />}
              {row.action.kind === 'accept-memory' && acceptPreview()}
              {row.members !== undefined && queue.expanded.has(row.key) && (
                <div data-testid="need-members" data-group={row.key}>
                  {visibleMembers(row, queue.pages[row.key] ?? 0).map((m) => line(m, 'need-member'))}
                  {pager(row)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Answers a reveal request (the handover's "decisions due" / "broke" chips): opens any folded
 * group holding a requested row, marks the requested rows for a brief highlight, and scrolls the
 * first one into view. Returns the keys highlighted right now.
 */
function useRevealed(queue: NeedsQueue, rootEl: React.RefObject<HTMLElement | null>): ReadonlySet<string> {
  const nonce = useQueueReveal((s) => s.nonce);
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const queueRef = useRef(queue);
  queueRef.current = queue;

  useEffect(() => {
    const { keys, at } = useQueueReveal.getState();
    if (nonce === 0 || keys.length === 0 || Date.now() - at > REVEAL_FRESH_MS) return;
    const want = new Set(keys);
    const q = queueRef.current;
    for (const row of q.rows) {
      if (row.members?.some((m) => want.has(m.key)) === true && !q.expanded.has(row.key)) q.toggle(row.key);
    }
    setRevealed(want);
    const t = setTimeout(() => setRevealed(new Set()), REVEAL_MS);
    return () => clearTimeout(t);
  }, [nonce]);

  // After the rows (and any group just opened) render: bring the first revealed row into view.
  useEffect(() => {
    if (revealed.size === 0) return;
    const root = rootEl.current;
    const first = root?.querySelector<HTMLElement>('[data-reveal="true"]');
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    first?.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [revealed, rootEl]);

  return revealed;
}

/**
 * The queue as a mountable surface: the behaviour hook (`useNeedsQueue` — grouping, cursor,
 * verbs) over the app-level fold's rows (`useNeedsRows`), rendered by {@link NeedsYouQueue}.
 * Home mounts it inline; the shell's right rail mounts it on every route. Exactly one is
 * mounted at a time (Home stands down while the rail holds the queue), so the queue's keys are
 * registered once.
 */
export function NeedsQueueSurface({ rows, runs, navigate, now, inbox }: {
  inbox?: InboxRowLook;
  /** The ranked rows — `useNeedsRows`, the one fold. */
  rows: NeedRow[];
  runs: SessionView[];
  navigate: Navigate;
  now: number;
}): React.ReactElement {
  const queue = useNeedsQueue(rows, navigate, now);
  return <NeedsYouQueue queue={queue} runs={runs} navigate={navigate} now={now} {...(inbox !== undefined ? { inbox } : {})} />;
}

/**
 * Just the top one (Wave C, idea 10) — Home's header toggle for the focus lock. While on, the
 * queue (inline or in the rail) shows only the highest-consequence item and says how many are
 * hidden; the rest come back when that item clears or the toggle goes off. Drawn only when there
 * is something to hide (two or more items), or while the lock is on.
 */
export function FocusLockToggle({ items }: { items: number }): React.ReactElement | null {
  const on = useFocusLockStore((s) => s.on);
  if (!on && items < 2) return null;
  // UX audit row 31: a real switch (role="switch", label beside it), not an empty radio circle.
  return (
    <span className="wk-desk-focus-switch" title="Show only the most urgent item; the rest come back when it clears">
      <Switch data-testid="home-focus-toggle" label="Show only the most urgent need" checked={on} onChange={(v) => useFocusLockStore.getState().setOn(v)} />
    </span>
  );
}

/** The calm sentence's second half for the inbox's empty state: "Nothing needs you — 2 runs working." → "2 runs working." */
function calmLine(copy: string): string {
  const rest = copy.replace(/^Nothing needs you\s*—\s*/u, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
