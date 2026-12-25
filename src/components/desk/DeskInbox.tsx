import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlarmClock, Archive, ExternalLink, Inbox, RotateCcw } from 'lucide-react';
import { api } from '../../api/client.js';
import type { SessionView } from '../../api/types.js';
import type { NeedRow } from '../../board/needsYou.js';
import { needCount, needSection, type NeedSection } from '../../board/needsQueue.js';
import { needRunId } from '../../board/deskModel.js';
import { uncheckedNeeds } from '../../board/nerveCenter.js';
import { deskVerb, jobTitle, plainRunTitle } from '../../board/deskWords.js';
import { leadAgentOf, workflowOf } from '../../board/deskInsights.js';
import { relTime } from '../../board/relTime.js';
import { useNeedsQueue } from '../../hooks/useNeedsQueue.js';
import { NeedsYouQueue, type InboxRowLook } from '../NeedsYouQueue.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { GateRow } from '../session/GateRow.js';
import { useGateStore } from '../../store/gates.js';
import { ApprovalGroupActions } from './ApprovalGroupActions.js';
import { FailureWhy } from './FailureWhy.js';
import { agentColor } from '../charts/Chart.js';
import { Skeleton, StateBanner } from '../ui/index.js';
import { handleTabKeyDown } from '../ui/tabKeys.js';
import { InlineUndo } from '../InlineUndo.js';
import { gateKeyOf } from '../../board/gateActions.js';
import { batchFailedResult } from './BatchFailures.js';
import { useDeskSnoozes } from '../../store/deskSnoozes.js';
import { useCrewHolds, useCrewSnoozeItems } from '../../hooks/useCrewHolds.js';
import { snoozeChoices, snoozeEndWords, snoozeTargetOf, splitSnoozed, type SnoozedRow } from '../../board/deskSnooze.js';
import { useSystemStore } from '../../store/systemSnapshot.js';

/**
 * NEEDS YOU, AS AN INBOX (DES-desk-v2 §2.1). The rows are the needs fold (`useNeedsRows` →
 * `useNeedsQueue`), counted by the attention model (`board/attention.ts`): one row per thing that
 * waits on you, like a mail list — the sender (the helper on the step, or the job's workflow),
 * the subject (the decision or the failure, in plain words), a snippet (the job), the age, and
 * bold while unread. Selecting a row opens it in the reading pane, where it is answered in place
 * through the moves studio already has: a gate's answers (`QuestionRow`), a failure's See why +
 * Retry (a prefill, nothing posted) + Mark done (archive, `POST /runs/:id/archive`), a group's
 * batch answers.
 *
 * SNOOZE (crew#1124, DES §6 item 6): a single item can be snoozed for an hour, until tomorrow 9:00 or for three days.
 * It leaves the folders and the count until then, or sooner when it gets worse (`board/deskSnooze.ts`), and waits in
 * a Snoozed folder with its end time and Wake now. With studio's own key it stays in crew's attention read and only
 * this inbox defers it; on a ranked crew a row whose run crew lists a snooze for is snoozed with crew's key, and a run
 * crew holds back is in Snoozed here too (studio#1430, `board/deskSnooze.ts`). A daemon without the snooze route
 * offers none.
 *
 * Unread is this browser's own memory of which rows you opened (`localStorage`), said as such.
 */

type Folder = 'all' | NeedSection | 'snoozed';
const FOLDERS: readonly { id: Folder; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'decision', label: 'Decisions' },
  { id: 'failure', label: 'Failures' },
  { id: 'review', label: 'To review' },
  { id: 'other', label: 'Other' },
];

const SEEN_KEY = 'studio.desk.inboxSeen';

function readSeen(): Set<string> {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []); } catch { return new Set(); }
}

function seenId(row: NeedRow): string { return `${row.key}@${row.at ?? ''}`; }

export function DeskInbox({ rows: allRows, runs, navigate, now, settled, agentName, extra = null, setupCount = 0, missing = [], onRetry, retrying = false, asPage = false }: {
  /** The inbox IS the page (`/needs`): its name is the page's one title (h1), no second header above it. */
  asPage?: boolean;
  /** Studio's own setup items above the list (codex r2: the inbox never reads all-clear beside them). */
  setupCount?: number;
  /** Needs sources that did not answer (a partial read): named, with a retry. */
  missing?: readonly string[];
  onRetry?: () => void;
  retrying?: boolean;
  /** The chores for whoever runs studio, listed above the needs (they need a person too). */
  extra?: React.ReactNode;
  rows: NeedRow[];
  runs: SessionView[];
  navigate: Navigate;
  now: number;
  /** The needs sources have all answered (or 15 s passed): before it, no row list and no count. */
  settled: 'loading' | 'complete' | 'partial';
  agentName: (cli: string) => string;
}): React.ReactElement {
  const [folder, setFolder] = useState<Folder>('all');
  // Snoozed items leave the folders and the count; the snoozes are read when the inbox opens.
  const snoozes = useDeskSnoozes();
  const loadSnoozes = snoozes.load;
  useEffect(() => { void loadSnoozes(); }, [loadSnoozes]);
  // A failed read hides nothing and offers nothing; it is tried again on the inbox's next minute.
  const retrySnoozesAt = snoozes.phase === 'failed' ? now : null;
  useEffect(() => { if (retrySnoozesAt !== null) void loadSnoozes(); }, [retrySnoozesAt, loadSnoozes]);
  // studio#1430: a run a ranked crew holds back for a snooze is snoozed here too, so the inbox counts what /needs counts.
  const crewItems = useCrewSnoozeItems();
  const held = useCrewHolds(now);
  const phone = usePhone();
  const { awake: rows, snoozed } = useMemo(() => splitSnoozed(allRows, snoozes.byKey, now, held), [allRows, snoozes.byKey, now, held]);
  const canSnooze = snoozes.phase === 'ready';
  const tabPrefix = useId();
  const tabId = (f: Folder): string => `${tabPrefix}-tab-${f}`;
  // A snoozed item leaves the list with the control that had focus: focus goes to the All tab, unless it moved on.
  // `from` is that control's box: focus still inside it is focus that leaves with the row, whether or not React has
  // removed the row by the time this runs (studio#1501: the timer can run first).
  const afterSnooze = (from: HTMLElement | null): void => { window.setTimeout(() => { if (focusLost(from)) document.getElementById(tabId('all'))?.focus(); }, 0); };
  const panelId = (f: Folder): string => `${tabPrefix}-panel-${f}`;
  const [selected, setSelected] = useState<string | null>(null);
  const [seen, setSeen] = useState<Set<string>>(readSeen);
  const byFolder = useMemo(() => {
    const m = new Map<Folder, number>();
    m.set('all', needCount(rows));
    for (const f of FOLDERS) if (f.id !== 'all') m.set(f.id, needCount(rows.filter((r) => needSection(r) === f.id)));
    m.set('snoozed', snoozed.length);
    return m;
  }, [rows, snoozed.length]);
  // A folder is the same queue over its section's rows (the queue's own ranking, groups and keys).
  const inFolder = useMemo(() => (folder === 'all' ? rows : folder === 'snoozed' ? [] : rows.filter((r) => needSection(r) === folder)), [rows, folder]);
  const queue = useNeedsQueue(inFolder, navigate, now);
  // An emptied folder of a non-empty inbox says so; the calm all-clear is only for the whole queue.
  const total = byFolder.get('all') ?? 0;
  // studio#1471: nor is it said while crew's last read failed: studio could not check.
  const unchecked = useSystemStore(uncheckedNeeds);
  const folderEmpty = folder !== 'all' && total > 0
    ? `Nothing in ${folderLabel(folder)} now · ${total}${settled === 'partial' ? '+' : ''} still waiting in All.`
    : total === 0 && unchecked !== null ? `${unchecked}.`
    : total === 0 && setupCount > 0 ? 'Nothing else needs you right now' : undefined;
  const flat = useMemo(() => queue.rows.flatMap((r) => [r, ...(r.members ?? [])]), [queue.rows]);
  const current = flat.find((r) => r.key === selected) ?? null;
  const runOf = (row: NeedRow): SessionView | null => { const id = needRunId(row); return id === null ? null : runs.find((v) => v.session.id === id) ?? null; };

  // The reading pane opens on the first row the first time there is one (desktop), like a mail client.
  useEffect(() => { if (current === null && queue.rows[0] !== undefined && window.matchMedia?.('(min-width: 768px)').matches) setSelected(queue.rows[0].key); }, [current, queue.rows]);

  const open = (row: NeedRow): void => {
    setSelected(row.key);
    setSeen((cur) => {
      if (cur.has(seenId(row))) return cur;
      const next = new Set(cur); next.add(seenId(row));
      try { localStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-400))); } catch { /* private mode */ }
      return next;
    });
  };
  const unread = flat.filter((r) => r.members === undefined && !seen.has(seenId(r))).length;
  const look: InboxRowLook = {
    sender: (row) => {
      const v = runOf(row);
      const agent = v === null ? null : leadAgentOf(v);
      return { label: agent !== null ? agentName(agent) : v !== null ? workflowOf(v).label : senderOf(row), color: agent !== null ? agentColor(agent) : null };
    },
    snippet: (row) => snippetOf(row, runOf(row)),
    unread: (row) => !seen.has(seenId(row)),
    selectedKey: current?.key ?? null,
    onSelect: open,
    ageWords: (t) => (t === null ? '' : relTime(t, now)),
    // studio#1430 F5: on a phone the reading pane is hidden, so the row carries its own Snooze (and the pane none).
    extra: (row) => {
      const target = canSnooze && phone ? snoozeTargetOf(row, crewItems) : null;
      return target === null ? null : <span className="wk-inbox-row-snooze" data-testid="desk-inbox-row-snooze"><SnoozeAct key={target.key} target={target} now={now} onSnoozed={afterSnooze} /></span>;
    },
  };

  return (
    <section id="desk-inbox" aria-labelledby="desk-inbox-title" data-testid="desk-inbox" className="wk-card wk-inbox">
      {/* What it is, at a glance (operator 2026-10-17: "it's still not obvious what it is"): the inbox mark, its
          name, the count, and one line saying what lands here. */}
      <header className="wk-inbox-head">
        <span aria-hidden className="wk-inbox-icon"><Inbox size={18} /></span>
        <div className="wk-inbox-heading">
          <div className="wk-inbox-title-row">
            {asPage ? <h1 id="desk-inbox-title" className="wk-desk2-title">Needs you</h1> : <h2 id="desk-inbox-title" className="wk-desk2-title">Needs you</h2>}
            {settled !== 'loading' && <span className="wk-viz-meta wk-inbox-count" data-testid="desk-inbox-count" data-phase={settled} data-count={needCount(rows)}>{byFolder.get('all') === 0 ? (settled === 'partial' || unchecked !== null ? 'not everything could be read' : setupCount > 0 ? `${setupCount} to set up` : 'nothing is waiting for you') : `${byFolder.get('all')}${settled === 'partial' ? '+' : ''} waiting${unread > 0 ? ` · ${unread} unread` : ''}`}{snoozed.length > 0 ? ` · ${snoozed.length} snoozed` : ''}</span>}
          </div>
          <p data-testid="desk-inbox-subtitle" className="wk-inbox-subtitle">Decisions, questions and problems waiting on you</p>
        </div>
        <div role="tablist" aria-label="Show" className="wk-inbox-folders">
          {[...FOLDERS, SNOOZED_FOLDER].filter((f) => f.id === 'all' || (byFolder.get(f.id) ?? 0) > 0 || folder === f.id).map((f) => (
            <button key={f.id} type="button" role="tab" id={tabId(f.id)} aria-controls={panelId(f.id)} tabIndex={folder === f.id ? 0 : -1}
              aria-selected={folder === f.id} data-testid={`desk-inbox-folder-${f.id}`} className="wk-chip wk-inbox-folder"
              onKeyDown={handleTabKeyDown} onClick={() => setFolder(f.id)}>
              {f.label}{settled !== 'loading' && <span className="wk-inbox-folder-n">{byFolder.get(f.id) ?? 0}</span>}
            </button>
          ))}
        </div>
      </header>
      {/* A partial read never reads as all clear: it names what did not answer and offers a retry. */}
      {settled === 'partial' && missing.length > 0 && <StateBanner data-testid="desk-needs-partial" kind="partial" what={missing.join(', ')} {...(onRetry !== undefined ? { onRetry } : {})} retrying={retrying} />}
      {folder === 'snoozed' ? (
        <div role="tabpanel" id={panelId(folder)} aria-labelledby={tabId(folder)} className="wk-inbox-snoozed" data-testid="desk-inbox-snoozed">
          {snoozed.length === 0 ? <p className="wk-viz-state">Nothing is snoozed now.</p> : (
            <ul className="wk-inbox-snoozed-list">
              {snoozed.map((s) => <SnoozedItem key={`${s.row.key}@${s.wakeKey ?? ''}`} item={s} now={now} navigate={navigate} />)}
            </ul>
          )}
        </div>
      ) : settled === 'loading' && allRows.length === 0 && extra === null && unchecked === null ? <div role="tabpanel" id={panelId(folder)} aria-labelledby={tabId(folder)} className="wk-inbox-empty" data-testid="desk-loading" aria-busy="true"><Skeleton rows={4} variant="row" /></div> : (
        <div role="tabpanel" id={panelId(folder)} aria-labelledby={tabId(folder)} className={`wk-inbox-split${queue.rows.length === 0 ? ' wk-inbox-split--calm' : ''}`}>
          <div className="wk-inbox-list" data-testid="desk-inbox-list">
            {extra}
            {/* Not read yet: never a "nothing needs you" verdict, only the placeholder. */}
            {settled === 'loading' && allRows.length === 0 && unchecked === null ? <div data-testid="desk-loading" aria-busy="true"><Skeleton rows={3} variant="row" /></div> : <NeedsYouQueue queue={queue} runs={runs} navigate={navigate} now={now} inbox={look} partial={settled === 'partial'} {...(folderEmpty !== undefined ? { emptyCopy: folderEmpty } : {})} />}
          </div>
          {queue.rows.length > 0 && (
            <div className="wk-inbox-pane" data-testid="desk-inbox-pane" aria-live="polite">
              {current === null ? <p className="wk-viz-state">Pick an item to read it here.</p> : (
                <ReadingPane row={current} view={runOf(current)} queueAct={queue.act} navigate={navigate} now={now} agentName={agentName} canSnooze={canSnooze && !phone} crewItems={crewItems} onSnoozed={afterSnooze} />
              )}
            </div>
          )}
        </div>
      )}
      <footer className="wk-inbox-foot">
        <a href="/watch?filter=decision" onClick={(e) => { e.preventDefault(); navigate('/watch?filter=decision'); }} className="wk-link" data-testid="desk-inbox-all">
          {settled === 'loading' ? 'See all in Nerve Center' : `See all in Nerve Center (${needCount(allRows)})`}
        </a>
      </footer>
    </section>
  );
}

const SNOOZED_FOLDER: { id: Folder; label: string } = { id: 'snoozed', label: 'Snoozed' };
const folderLabel = (f: Folder): string => [...FOLDERS, SNOOZED_FOLDER].find((x) => x.id === f)?.label ?? 'this folder';

/** A snoozed item: what it is, when it comes back, and Wake now. */
/** A phone width (the inbox CSS's own 767 px), where the reading pane is hidden. */
function usePhone(): boolean {
  const q = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(q).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const m = window.matchMedia(q);
    const on = (): void => setPhone(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return phone;
}

/** Re-read /system after a crew-held snooze or wake: crew moved the item, so /needs, the badge and this inbox follow. (A
 *  woken hold is already over here, whatever the re-read does: only a read asked after the Wake holds it, studio#1430.) */
const reread = (): Promise<void> => useSystemStore.getState().refresh({ force: true }).then(() => undefined, () => undefined);


/** Focus that nobody holds (the control that had it left the page), so a settled snooze may place it. */
const focusLost = (box: HTMLElement | null): boolean => {
  const a = document.activeElement;
  return a === null || a === document.body || (box !== null && box.contains(a));
};

function SnoozedItem({ item: { row, until, wakeKey, crew }, now, navigate }: { item: SnoozedRow; now: number; navigate: Navigate }): React.ReactElement {
  const wake = useDeskSnoozes((st) => st.wake);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'failed'; words: string }>({ kind: 'idle' });
  return (
    <li data-testid="desk-inbox-snoozed-item" data-key={row.key} className="wk-inbox-snoozed-item">
      <span className="wk-inbox-snoozed-what">
        <a href={row.subjectPath} onClick={(e) => { e.preventDefault(); navigate(row.subjectPath); }} className="wk-link">{subjectOf(row)}</a>
        <span className="wk-viz-meta"> · {plainRunTitle(row.subject)}</span>
      </span>
      {until !== null && <span className="wk-viz-meta" data-testid="desk-inbox-snoozed-until">Back {snoozeEndWords(until, now)}</span>}
      {wakeKey !== null && (
        <button type="button" data-testid="desk-inbox-wake" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={state.kind === 'sending'}
          onClick={() => { setState({ kind: 'sending' }); void wake(wakeKey).then((why) => { setState(why === null ? { kind: 'idle' } : { kind: 'failed', words: why }); if (why === null && crew) void reread(); }); }}>
          Wake now
        </button>
      )}
      {state.kind === 'failed' && <span role="status" className="wk-viz-meta">{state.words}</span>}
    </li>
  );
}

/** Snooze the item in the reading pane: the ends offered, then what happened. */
/** Snooze in the reading pane (and on a phone's row). Mounted per snooze key, so a new occurrence starts fresh. A run crew
 *  has an item for snoozes with crew's key (studio#1430 F4), so crew holds it back everywhere, then /system is re-read. */
function SnoozeAct({ target, now, onSnoozed }: { target: { key: string; rank: number; crew: boolean }; now: number; onSnoozed: (from: HTMLElement | null) => void }): React.ReactElement {
  const snooze = useDeskSnoozes((st) => st.snooze);
  const [state, setState] = useState<{ kind: 'idle' | 'choose' | 'sending' } | { kind: 'failed'; words: string }>({ kind: 'idle' });
  const box = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const backToOpener = useRef(false);
  // Keyboard: the choices take focus when they open; Cancel or a refusal hands it back to Snooze, unless the person
  // has moved on meanwhile (a refusal can land after they did).
  useEffect(() => {
    if (state.kind === 'choose') firstChoice.current?.focus();
    else if (state.kind === 'failed' || (state.kind === 'idle' && backToOpener.current)) {
      backToOpener.current = false;
      if (focusLost(box.current)) opener.current?.focus();
    }
  }, [state.kind]);
  if (state.kind === 'idle' || state.kind === 'failed') {
    return (
      <span ref={box} className="wk-inbox-snooze">
        <button ref={opener} type="button" data-testid="desk-inbox-snooze" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setState({ kind: 'choose' })}>
          <AlarmClock size={13} aria-hidden />Snooze
        </button>
        {state.kind === 'failed' && <span role="status" className="wk-viz-meta" data-testid="desk-inbox-snooze-failed">{state.words}</span>}
      </span>
    );
  }
  return (
    <span ref={box} className="wk-inbox-snooze" role="group" aria-label="Snooze until">
      {snoozeChoices(now).map((c, i) => (
        <button key={c.id} ref={i === 0 ? firstChoice : undefined} type="button" data-testid={`desk-inbox-snooze-${c.id}`} className="wk-btn wk-btn--secondary wk-btn--sm" disabled={state.kind === 'sending'}
          onClick={() => {
            setState({ kind: 'sending' });
            // Done: the item leaves the list (and this pane with it); were it still shown, the controls settle back.
            void snooze(target.key, c.until, target.rank).then((why) => {
              setState(why === null ? { kind: 'idle' } : { kind: 'failed', words: why });
              if (why !== null) return;
              // Focus first, not after the re-read: a slow /system read must not leave focus nowhere meanwhile.
              onSnoozed(box.current);
              if (target.crew) void reread();
            });
          }}>
          {c.label}
        </button>
      ))}
      <button type="button" data-testid="desk-inbox-snooze-cancel" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={state.kind === 'sending'} onClick={() => { backToOpener.current = true; setState({ kind: 'idle' }); }}>Cancel</button>
    </span>
  );
}

/** The reading pane's kind tag: what this item is, in one word, in its section's tone. */
const KIND_WORD: Record<NeedSection, string> = { decision: 'Decision', failure: 'Failed', review: 'To review', other: 'Worth a look' };

function senderOf(row: NeedRow): string {
  if (row.kind === 'repo-graph') return 'Repositories';
  if (row.kind === 'proposal') return 'Steering';
  if (row.kind === 'campaign') return 'Tests';
  if (row.kind === 'stalled-chat') return 'Chat';
  return 'Studio';
}

function subjectOf(row: NeedRow): string {
  if (row.members !== undefined) return row.subject;
  return row.question ?? row.text;
}

function snippetOf(row: NeedRow, v: SessionView | null): string {
  if (row.members !== undefined) return row.text;
  return v !== null ? jobTitle(v.session) : plainRunTitle(row.subject);
}

function ReadingPane({ row, view, queueAct, navigate, now, agentName, canSnooze, crewItems, onSnoozed }: {
  /** The runs whose gate snoozes with crew's key (`useCrewSnoozeItems`). */
  crewItems: ReadonlyMap<string, { key: string; rank: number }>;
  onSnoozed: (from: HTMLElement | null) => void;
  row: NeedRow;
  view: SessionView | null;
  queueAct: (a: NeedRow['action'], key?: string) => void;
  navigate: Navigate;
  now: number;
  agentName: (cli: string) => string;
  /** The daemon keeps snoozes (crew#1124) and they were read. */
  canSnooze: boolean;
}): React.ReactElement {
  const [archive, setArchive] = useState<'idle' | 'confirm' | 'sending' | 'done' | 'failed'>('idle');
  const gate = useGateStore((st) => (view === null ? undefined : st.gates[view.session.id]));
  // The pane is reused across rows: an archive answers only for the row it was sent for, while mounted.
  const current = useRef(row.key);
  useEffect(() => { current.current = row.key; setArchive('idle'); }, [row.key]);
  useEffect(() => () => { current.current = ''; }, []);
  const a = row.action;
  const agent = view === null ? null : leadAgentOf(view);
  const openPath = a.kind === 'open' ? a.path : row.subjectPath;
  const onOpen = (e: React.MouseEvent): void => { e.preventDefault(); if (a.kind === 'open') queueAct(a, row.key); else navigate(row.subjectPath); };
  const markDone = (): void => {
    if (view === null) return;
    setArchive('sending');
    const sentFor = row.key;
    api.archiveRun(view.session.id, true, 'Marked done from the Desk').then(
      () => { if (current.current === sentFor) setArchive('done'); },
      () => { if (current.current === sentFor) setArchive('failed'); },
    );
  };
  return (
    <article data-testid="desk-inbox-read" data-key={row.key} className="wk-inbox-read">
      {/* What it is scrolls; what you can do about it is pinned under it, always in view. */}
      <div className="wk-inbox-read-scroll">
        <p className="wk-inbox-read-meta">
          <span data-testid="desk-inbox-kind" data-section={needSection(row)} className="wk-inbox-kind">{KIND_WORD[needSection(row)]}</span>
          {agent !== null && <><i aria-hidden className="wk-chart-swatch" style={{ background: agentColor(agent) }} />{agentName(agent)} · </>}
          {view !== null ? workflowOf(view).label : senderOf(row)}
          {row.at !== null && <> · {relTime(row.at, now)}</>}
        </p>
        <h3 className="wk-inbox-read-subject">{subjectOf(row)}</h3>
        <a href={row.subjectPath} onClick={(e) => { e.preventDefault(); navigate(row.subjectPath); }} className="wk-link wk-inbox-read-job" title={row.subjectFull ?? row.subject}>
          {row.members !== undefined ? 'Open the first one' : view !== null ? jobTitle(view.session) : plainRunTitle(row.subject)}
        </a>
        {row.kind === 'failed-run' && view !== null && <FailureWhy view={view} />}
        {row.members !== undefined && (
          <ul className="wk-inbox-members">
            {row.members.map((m) => (
              <li key={m.key}><a href={m.subjectPath} onClick={(e) => { e.preventDefault(); navigate(m.subjectPath); }} className="wk-link">{plainRunTitle(m.subject)}</a><span className="wk-viz-meta"> · {m.question ?? m.text}</span></li>
            ))}
          </ul>
        )}
        {row.kind !== 'gate' && row.kind !== 'failed-run' && row.members === undefined && <p className="wk-inbox-read-body">{row.text}</p>}
      </div>
      <div className="wk-inbox-read-dock" data-testid="desk-inbox-dock">
        {row.kind === 'gate' && view !== null && (
          <>
            {/* The decision's own choices, exactly as the job's thread offers them (GateRow: the same
                model, the same commit paths and undo window) — never a generic Retry. */}
            <div className="wk-inbox-read-gate" data-testid="desk-inbox-gate"><GateRow view={view} gate={gate} navigate={navigate} /></div>
            <div className="wk-inbox-read-acts">
              <a href={openPath} onClick={onOpen} className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="desk-inbox-open"><ExternalLink size={13} aria-hidden />Open job</a>
            </div>
          </>
        )}
        {row.kind === 'failed-run' && view !== null && (
          <div className="wk-inbox-read-acts">
            {a.kind === 'retry-prefill' && <button type="button" data-testid="desk-inbox-retry" className="wk-btn wk-btn--primary wk-btn--sm" onClick={() => queueAct(a, row.key)}><RotateCcw size={13} aria-hidden />{deskVerb(a.label)}</button>}
            <a href={openPath} onClick={onOpen} className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="desk-inbox-open"><ExternalLink size={13} aria-hidden />Open job</a>
            {archive === 'idle' && <button type="button" data-testid="desk-inbox-done" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setArchive('confirm')}><Archive size={13} aria-hidden />Mark done</button>}
            {archive === 'confirm' && (
              <span className="wk-inbox-confirm">
                <span>Archive this job? It leaves Needs you; nothing is deleted.</span>
                <button type="button" data-testid="desk-inbox-done-confirm" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={markDone}>Archive</button>
                <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setArchive('idle')}>Cancel</button>
              </span>
            )}
            {archive === 'sending' && <span className="wk-viz-meta">Archiving…</span>}
            {archive === 'done' && <span className="wk-viz-meta">Archived.</span>}
            {archive === 'failed' && <span className="wk-viz-meta">Couldn’t archive it. Try again from the job.</span>}
          </div>
        )}
        {row.members !== undefined && a.kind === 'batch-approve' && (
          <div data-undo-host="batch-bar" className="wk-inbox-read-batch">
            <div className="wk-inbox-read-acts"><ApprovalGroupActions runIds={a.runIds} label={a.label} /></div>
            {/* studio 0.16.4: the batch's countdown, Undo and result, under its buttons. */}
            <InlineUndo host="batch-bar" keys={a.runIds.map(gateKeyOf)} renderFailed={batchFailedResult(navigate)} />
          </div>
        )}
        {row.kind !== 'gate' && row.kind !== 'failed-run' && row.members === undefined && (
          <div className="wk-inbox-read-acts">
            {a.kind === 'open'
              ? <a href={a.path} onClick={onOpen} className="wk-btn wk-btn--primary wk-btn--sm">{deskVerb(a.label)}</a>
              : <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" onClick={() => queueAct(a, row.key)}>{deskVerb(a.label)}</button>}
          </div>
        )}
        {canSnooze && ((t) => t !== null && <div className="wk-inbox-read-acts" data-testid="desk-inbox-snooze-row"><SnoozeAct key={t.key} target={t} now={now} onSnoozed={onSnoozed} /></div>)(snoozeTargetOf(row, crewItems))}
      </div>
    </article>
  );
}
