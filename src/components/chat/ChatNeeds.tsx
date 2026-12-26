import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { SystemSnapshot } from '../../api/system.js';
import type { SessionView } from '../../api/types.js';
import { BATCH_KEY } from '../../board/batchGates.js';
import { needRunId } from '../../board/deskModel.js';
import { snoozeTargetOf } from '../../board/deskSnooze.js';
import { DESK_VIEW_PATH } from '../../board/navModel.js';
import { needCount, needSection } from '../../board/needsQueue.js';
import type { NeedRow } from '../../board/needsYou.js';
import { ownGateRun } from '../../board/rankedAnswer.js';
import { rankedSections } from '../../board/rankedNeeds.js';
import { keysOfKind, useUndoQueue } from '../../board/undoQueue.js';
import { useArrivalWords, useChatNeeds, type ChatNeeds as Needs } from '../../hooks/useChatNeeds.js';
import { useHydrateVisible } from '../../hooks/useHydrateRuns.js';
import { useNeedsQueue } from '../../hooks/useNeedsQueue.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useRowHeadlines } from '../../hooks/useRowHeadlines.js';
import { batchFailedResult } from '../desk/BatchFailures.js';
import { focusLost, MarkDone, SnoozeAct } from '../desk/DeskInbox.js';
import { RankedCardItem, RankedRowItem, useRankedMoves, useSpendFocus } from '../desk/NeedsRanked.js';
import { InlineUndo } from '../InlineUndo.js';
import { NeedsYouQueue } from '../NeedsYouQueue.js';

/** How many items the chat shows; the Desk has the rest. */
export const CHAT_NEEDS_SHOWN = 5;
/** The complete list: the Desk's inbox page (App renders it at this address). */
export const ALL_NEEDS_PATH = DESK_VIEW_PATH.inbox;
const TITLE = '[data-testid="chat-needs-title"]';
const NO_RUNS: readonly string[] = [];

/**
 * NEEDS YOU, IN THE CHAT: the Desk's waiting items as things to do, with the Desk's own rows and moves.
 *
 * WHERE TO MOUNT IT
 *  - `form="full"`: on the chat's empty start screen, under the greeting and the message box, in the page's flow.
 *  - `form="compact"`: in a running conversation, directly ABOVE the message box, outside the scrolling transcript. Its
 *    line keeps its height whatever the count, and its list opens UPWARD over the transcript, so nothing moves. The
 *    parent must not clip it (`overflow: hidden`).
 *  - In a job's own chat pass that job in `excludeRunIds`: the one decision the conversation shows is left out here. What
 *    else the job needs, and a cause it shares with other jobs, stays.
 *  - One of them at a time, inside App: App owns the run list and publishes the needs this reads (`useNeedsCount`).
 *
 * It decides nothing itself. Which list, its order and its count are the Desk's (`useChatNeeds`); the rows are
 * `NeedsYouQueue` (an unranked crew) or the ranked page's own rows; answers go through `QuestionRow` and
 * `ApprovalGroupActions`, so the opening that was shown, the undo window and a replaced decision are the Desk's too.
 */
export function ChatNeeds({ navigate, form, excludeRunIds = NO_RUNS }: {
  navigate: Navigate;
  form: 'full' | 'compact';
  /** Jobs whose own open decision the conversation already shows: that one item is left out. */
  excludeRunIds?: readonly string[];
}): React.ReactElement | null {
  const needs = useChatNeeds(excludeRunIds);
  const words = useArrivalWords(needs);
  // Where a row WAS (its answer went out, or the closed list held it): shown only when no other block on the page shows
  // that decision. The undo queue picks the one owner, so the Desk, a job's card and this never show it twice.
  const undoKeys = useUndoQueue((st) => [keysOfKind(st, 'gate'), keysOfKind(st, BATCH_KEY)].filter((x) => x !== '').join(' '));
  const keys = undoKeys === '' ? [] : undoKeys.split(' ');
  const undo = keys.length === 0 ? null : (
    <InlineUndo host="chat-needs" fallback keys={keys} className="wk-chat-needs-undo" renderFailed={batchFailedResult(navigate)} />
  );
  if (form === 'compact') return <Compact needs={needs} words={words} undo={undo} navigate={navigate} />;
  if (needs.total === 0 && needs.phase === 'complete' && undo === null) return null;
  return (
    <section data-testid="chat-needs" data-form="full" data-phase={needs.phase} className="wk-chat-needs" aria-label="Needs you">
      {undo}
      {(needs.total > 0 || needs.phase !== 'complete') && <NeedsList needs={needs} navigate={navigate} />}
    </section>
  );
}

/** The number, only once it may be said; "3+" when something could not be read. */
function countOf(needs: Needs): string | null {
  return needs.phase === 'loading' || needs.total === 0 ? null : `${needs.total}${needs.phase === 'partial' ? '+' : ''}`;
}

function Compact({ needs, words, undo, navigate }: { needs: Needs; words: string; undo: React.ReactNode; navigate: Navigate }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const waiting = needs.total > 0 || needs.phase !== 'complete';
  const shown = open && waiting;
  // Everything was answered while it was open: the next item does not open it by itself.
  useEffect(() => { if (!waiting) setOpen(false); }, [waiting]);
  const close = (): void => {
    // Focus inside the list goes back to its button, never to the page body; anywhere else it stays.
    if (panel.current?.contains(document.activeElement) === true) toggle.current?.focus({ preventScroll: true });
    setOpen(false);
  };
  const count = countOf(needs);
  return (
    <div data-testid="chat-needs" data-form="compact" data-phase={needs.phase} className="wk-chat-needs-compact"
      onKeyDown={(e) => { if (shown && e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); close(); } }}>
      <p className="wk-visually-hidden" role="status" aria-live="polite" data-testid="chat-needs-live">{words}</p>
      {(shown || undo !== null) && (
        <div className="wk-chat-needs-over">
          {undo}
          {shown && (
            <div ref={panel} id={panelId} role="region" aria-label="Needs you" className="wk-chat-needs-panel" data-testid="chat-needs-panel">
              <NeedsList needs={needs} navigate={navigate} />
            </div>
          )}
        </div>
      )}
      {waiting && (
        <button ref={toggle} type="button" data-testid="chat-needs-toggle" className="wk-chat-needs-toggle"
          aria-expanded={shown} aria-controls={shown ? panelId : undefined}
          // A press never takes the focus from the message box; the keyboard still reaches it.
          onMouseDown={(e) => e.preventDefault()} onClick={() => (shown ? close() : setOpen(true))}>
          {needs.total === 0 ? (needs.phase === 'loading' ? 'Checking what needs you' : 'Some of what needs you could not be read') : 'Needs you'}
          {count !== null && <span className="wk-chat-needs-count" data-testid="chat-needs-count">{count}</span>}
        </button>
      )}
    </div>
  );
}

function NeedsList({ needs, navigate }: { needs: Needs; navigate: Navigate }): React.ReactElement {
  const { ranked, phase, total } = needs;
  const [retrying, setRetrying] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const retry = (): void => { setRetrying(true); void needs.retry().finally(() => { if (live.current) setRetrying(false); }); };
  const count = countOf(needs);
  return (
    <>
      <h2 className="wk-chat-needs-title" data-testid="chat-needs-title" tabIndex={-1}>
        Needs you{count !== null && <span className="wk-chat-needs-count" data-testid="chat-needs-title-count">{count}</span>}
      </h2>
      {total === 0 && phase === 'loading' && <p className="wk-chat-needs-note" data-testid="chat-needs-checking" aria-busy="true">Checking what needs you…</p>}
      {phase === 'partial' && (
        <p className="wk-chat-needs-note" data-testid="chat-needs-partial">
          Some of what needs you could not be read.{' '}
          <button type="button" className="wk-link" data-testid="chat-needs-retry" disabled={retrying} onClick={retry}>{retrying ? 'Trying again…' : 'Try again'}</button>
        </p>
      )}
      {ranked !== null ? <RankedRows needs={needs} snapshot={ranked} navigate={navigate} /> : <FoldRows needs={needs} navigate={navigate} />}
    </>
  );
}

function Foot({ more, navigate }: { more: number; navigate: Navigate }): React.ReactElement {
  return (
    <p className="wk-chat-needs-foot">
      {more > 0 && <span data-testid="chat-needs-more" data-count={more}>{more} more on the Desk</span>}
      <a href={ALL_NEEDS_PATH} className="wk-link" data-testid="chat-needs-desk" onClick={(e) => { e.preventDefault(); navigate(ALL_NEEDS_PATH); }}>See all on the Desk</a>
    </p>
  );
}

/** A ranked crew: the ranked page's own cards and rows, in its order (several jobs first, then one decision each). */
function RankedRows({ needs, snapshot, navigate }: { needs: Needs; snapshot: SystemSnapshot; navigate: Navigate }): React.ReactElement {
  const { now, runs } = needs;
  const items = useMemo(() => needs.items.slice(0, CHAT_NEEDS_SHOWN), [needs.items]);
  const { several, single } = rankedSections(items);
  const causes = useRowHeadlines(items, runs);
  const moves = useRankedMoves(snapshot, navigate);
  useSpendFocus(snapshot, TITLE);
  const list = useRef<HTMLDivElement>(null);
  useHydrateVisible(list, items.map((a) => ({ key: a.id, runId: ownGateRun(a) })));
  return (
    <div ref={list} className="wk-chat-needs-ranked">
      {several.map((a) => <RankedCardItem key={a.id} item={a} cause={causes.get(a.id) ?? null} moves={moves} now={now} />)}
      {single.length > 0 && (
        <ul className="wk-needs-rows">
          {single.map((a) => (
            <RankedRowItem key={a.id} item={a} cause={causes.get(a.id) ?? null} view={runs.find((v) => v.session.id === a.runId)} snapshot={snapshot} trusted={needs.trusted} moves={moves} navigate={navigate} now={now} />
          ))}
        </ul>
      )}
      <Foot more={needs.total - items.length} navigate={navigate} />
      {moves.modal}
    </div>
  );
}

/** A crew without a ranked list: the Desk's queue rows, answered in place, with the reading pane's Mark done and Snooze. */
function FoldRows({ needs, navigate }: { needs: Needs; navigate: Navigate }): React.ReactElement {
  const { now, rows, canSnooze, crewItems } = needs;
  const runs = useMemo<SessionView[]>(() => [...needs.runs], [needs.runs]);
  const queue = useNeedsQueue(rows, navigate, now, { focusLock: false, limit: CHAT_NEEDS_SHOWN });
  const afterSnooze = useCallback((from: HTMLElement | null): void => {
    window.setTimeout(() => { if (focusLost(from)) document.querySelector<HTMLElement>(TITLE)?.focus({ preventScroll: true }); }, 0);
  }, []);
  const extra = (row: NeedRow): React.ReactNode => {
    if (row.members !== undefined) return null;
    const target = canSnooze ? snoozeTargetOf(row, crewItems) : null;
    const runId = row.kind === 'failed-run' ? needRunId(row) : null;
    if (target === null && runId === null) return null;
    return (
      <span className="wk-chat-needs-extra" data-section={needSection(row)}>
        {runId !== null && <MarkDone key={row.key} runId={runId} />}
        {target !== null && <SnoozeAct key={target.key} target={target} now={now} onSnoozed={afterSnooze} />}
      </span>
    );
  };
  return (
    <>
      {queue.rows.length > 0 && <NeedsYouQueue queue={queue} runs={runs} navigate={navigate} now={now} bare={{ extra }} />}
      <Foot more={Math.max(0, needs.total - needCount(queue.rows))} navigate={navigate} />
    </>
  );
}
