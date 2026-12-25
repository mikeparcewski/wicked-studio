import { useEffect, useMemo, useState } from 'react';
import { plainGateQuestion } from '../../board/deskWords.js';
import { cliLabel, seatKeyName, seatLabel, standInBase } from '../../board/seatNames.js';
import { api, downloadRunEvidence } from '../../api/client.js';
import { ApiError } from '../../api/errors.js';
import { executingOrd as rawExecutingOrd } from '../../api/run-state.js';
import { isHeldRun } from '../../board/heldRuns.js';
import type { ChatPathView, CoreEvent, RosterSeat, SessionView } from '../../api/types.js';
import { everythingPath } from '../../board/everythingModel.js';
import { narratorCtxOf } from '../../board/homeActivity.js';
import { observedSpend } from '../../board/metrics.js';
import { narrate, TONE_GLYPH, type NarrationLine } from '../narrator.js';
import { useRuntimeStore } from '../../store/runtime.js';
import { AgeStamp } from '../AgeStamp.js';
import { getDiagnostics, type Diagnostics } from '../../api/diagnostics.js';
import { objectAttr, OBJECT_ACTIONS, primaryAction, RUN_SECTION_TABS, SHEET_TABS, type ObjectRef } from '../../board/objectActions.js';
import { parseSessionId, runChatIdOf, sessionPath, sessionTitle } from '../../board/sessionModel.js';
import { splitAskContext } from '../../board/askPack.js';
import { unitStepName } from '../../board/chainModel.js';
import { UnitConsidered } from '../decisions/ConsideredLine.js';
import { useRunModel } from '../../hooks/useRunModel.js';
import { agentFixPath, type Navigate } from '../../hooks/useRoute.js';
import { useRoster } from '../../hooks/useRoster.js';
import { useRunRawEvents } from '../../hooks/useRunRawEvents.js';
import { useCapabilities } from '../../store/capabilities.js';
import { useProvenanceStore } from '../../store/provenance.js';
import { closeSheet, setSheetTab, useSheets } from '../../store/sheets.js';
import { useIsSystemWorkflow } from '../../store/workflowCache.js';
import { DeliveryFreezeSwitch } from '../DeliveryFreezeSwitch.js';
import { StandingOrdersPanel } from '../StandingOrdersPanel.js';
import { FileViewer } from '../FileViewer.js';
import { seatStandingWord } from '../HealthRailSection.js';
import { AgentModal } from '../agents/AgentModal.js';
import { signInLapsed } from '../../board/deskModel.js';
import { uncheckedNeeds } from '../../board/nerveCenter.js';
import { useSystemStore } from '../../store/systemSnapshot.js';
import { LiveNarration } from '../LiveNarration.js';
import { RunSectionBody, runSections, type AccordionId } from '../RightPanel.js';
import { Sheet } from './Sheet.js';
import { Markdown } from '../Markdown.js';
import { TechDetails } from '../ui/index.js';
import { useDisplayText } from '../../hooks/useHomePath.js';
import { useRunEvents } from '../../hooks/useRunEvents.js';
import { VerdictDetail } from '../VerdictDetail.js';
import { SheetRunActions } from '../session/RunActions.js';
import { isCommandPath } from '../../board/responder.js';

/** A run can take a message only while a helper is working in it (crew's inject surface). */
const MESSAGEABLE = new Set(['executing', 'distributing', 'planning']);
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

const UNIT_WORD: Record<string, string> = {
  pending: 'not started', running: 'working', done: 'done', rejected: 'stopped', distributed: 'handed to a helper',
};

/** A step's plain name off its unit: the chain's word for its phase, else the stage. */
const stepName = unitStepName;

function sheetTitle(title: string): string {
  const at = title.indexOf('[studio context pack');
  const head = (at < 0 ? title : title.slice(0, at)).replace(/\s+---\s*$/, '').trim();
  return head || 'This session';
}

function helperStanding(seat: RosterSeat): string {
  const standing = seatStandingWord(seat);
  return standing.kind === 'ineligible' ? 'unavailable for checks'
    : standing.kind === 'signed-out' ? 'signed out'
      : standing.kind === 'no-sign-in-needed' ? 'no sign-in needed'
        : standing.kind === 'signed-in' ? 'signed in' : 'sign-in status unknown';
}

/** The runs a session holds, oldest first. */
function sessionRuns(sessionId: string, runs: readonly SessionView[], runChatId: boolean): SessionView[] {
  const ref = parseSessionId(sessionId);
  const mine = ref.kind === 'run' ? runs.filter((v) => v.session.id === ref.runId)
    : runChatId ? runs.filter((v) => runChatIdOf(v) === ref.chatId) : [];
  const at = (v: SessionView): number => Number((v.session as unknown as { created_at?: number }).created_at ?? 0);
  return [...mine].sort((a, b) => at(a) - at(b));
}

/** Every helper (CLI) a run's units were given to; a program's path (crew's tool step) is not a helper (e2e-1105). */
function helpersOf(v: SessionView): string[] {
  return [...new Set(v.units.map((u) => u.assigned_cli).filter((c): c is string => typeof c === 'string' && c !== '' && !isCommandPath(c)))];
}

/**
 * THE OPEN SHEET (S11), mounted once by App: whichever object `store/sheets` has open — a step, a
 * helper, a session or the Desk — with its tabs (DESIGN-simple §4) and its one primary action. The
 * rest of each object's actions are ⌘K for it (`sheets/objectCommands.ts`).
 */
/** The step in hand — none when Needs you holds the run (a stall, an orphan, an open question):
 *  its DTO's cursor is not live work (studio#805). */
const executingOrd: typeof rawExecutingOrd = (session, units) => (isHeldRun(session) ? null : rawExecutingOrd(session, units));

export function ObjectSheet({ runs, navigate, needCount }: { runs: SessionView[]; navigate: Navigate; needCount: number }): React.ReactElement | null {
  const open = useSheets((s) => s.open);
  if (open === null) return null;
  const { ref, tab } = open;
  switch (ref.kind) {
    case 'step': return <StepSheet key={objectAttr(ref)} r={ref} tab={tab} runs={runs} navigate={navigate} />;
    case 'helper': return <HelperSheet key={objectAttr(ref)} r={ref} tab={tab} runs={runs} navigate={navigate} />;
    case 'session': return <SessionSheet key={objectAttr(ref)} r={ref} tab={tab} runs={runs} navigate={navigate} />;
    case 'desk': return <DeskSheet tab={tab} runs={runs} navigate={navigate} needCount={needCount} />;
  }
}

/** "Message it": a box that sends to the working helper (`POST /runs/:id/inject`). */
function MessageBox({ runId, target, can }: { runId: string; target: string; can: string | null }): React.ReactElement {
  const [text, setText] = useState('');
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string; reason: string | null }>({ kind: 'idle' });
  const send = (): void => {
    const body = text.trim();
    if (body === '' || can !== null) return;
    setState({ kind: 'sending' });
    api.injectMessage(runId, body, target)
      .then(() => { setText(''); setState({ kind: 'sent' }); })
      // studio#1458: a refusal (crew's 409, the engine's sentence: a step mid-turn reads no new message) is said in the
      // open, with its way on; anything else stays behind the details.
      .catch((e: unknown) => setState({ kind: 'error', message: e instanceof Error ? e.message : String(e), reason: e instanceof ApiError && e.status === 409 && e.wire.trim() !== '' ? e.message : null }));
  };
  return (
    <div data-testid="sheet-message" className="wk-sheet-message">
      <textarea
        data-testid="sheet-message-input"
        aria-label="Message it"
        rows={2}
        value={text}
        disabled={can !== null}
        placeholder={can ?? 'Say what to change or check — it reads it at its next step'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        className="wk-desk-input"
      />
      <button type="button" data-testid="sheet-message-send" disabled={can !== null || text.trim() === '' || state.kind === 'sending'} onClick={send} className="wk-btn wk-btn--secondary">Send</button>
      {state.kind === 'sent' && <span data-testid="sheet-message-sent" role="status" className="wk-sheet-hint">Sent — it reads it at its next step.</span>}
      {state.kind === 'error' && <><span data-testid="sheet-message-error" role="alert" className="wk-composer-note wk-composer-note--bad">{state.reason !== null ? `The message could not be sent: ${state.reason}` : 'The message could not be sent.'}</span><TechDetails text={state.message} /></>}
    </div>
  );
}

function UnitOutput({ runId, unit }: { runId: string; unit: SessionView['units'][number] }): React.ReactElement {
  const showText = useDisplayText();
  const [out, setOut] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setOut(null);
    setError(null);
    const key = unit.id.startsWith(`${runId}:`) ? unit.id.slice(runId.length + 1) : `u${unit.ord}`;
    api.getUnitOutput(runId, key)
      .then(({ output, outputUnavailable }) => {
        if (cancelled) return;
        // The service's reason for no output is technical detail; the default layer says it plainly.
        if (output === null || output === undefined) { setOut(''); if (outputUnavailable) setError(outputUnavailable); return; }
        setOut(output);
      })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [runId, unit.id, unit.ord]);
  return <div data-testid="sheet-output">
    {error !== null && out === '' ? <><p className="wk-session-grey">Nothing was captured for this step.</p><TechDetails text={error} /></>
      : out === '' ? <p className="wk-session-grey">Nothing was captured for this step.</p>
      : error !== null ? <><p role="alert" className="wk-sheet-line">Could not read what this step did.</p><TechDetails text={error} /></>
      : out === null ? <p className="wk-session-grey">Reading…</p>
        : <pre className="wk-sheet-pre">{showText(out)}</pre>}
  </div>;
}

function StepSheet({ r, tab, runs, navigate }: { r: Extract<ObjectRef, { kind: 'step' }>; tab: string; runs: SessionView[]; navigate: Navigate }): React.ReactElement {
  const view = runs.find((v) => v.session.id === r.runId) ?? null;
  const unit = view?.units.find((u) => u.ord === r.ord) ?? null;
  const live = view !== null ? executingOrd(view.session, view.units) : null;
  const events = useRunRawEvents(r.runId);
  const name = unit !== null ? stepName(unit) : `Step ${r.ord + 1}`;
  const can = view === null ? "This run is not available from Studio's service."
    : !MESSAGEABLE.has(view.session.status) ? 'It is not working right now, so it cannot read a message.' : null;
  const [messaging, setMessaging] = useState(false);
  // "Message this step" (the thread's working line ⋯) opens the sheet with the box out.
  const compose = useSheets((s) => s.open?.compose);
  useEffect(() => { if (compose !== undefined) setMessaging(true); }, [compose]);
  const p = primaryAction('step');
  return (
    <Sheet
      title={name}
      sub={view !== null ? sheetTitle(view.session.problem ? sessionTitle([], [view]) : 'This session') : null}
      objectAttr={objectAttr(r)}
      tabs={SHEET_TABS.step}
      tab={tab}
      onTab={setSheetTab}
      primary={{ label: p.label, onClick: () => setMessaging((m) => !m), disabled: can }}
      onClose={closeSheet}
    >
      {messaging && can === null && <MessageBox runId={r.runId} target={unit?.assigned_cli ?? 'all'} can={can} />}
      {tab === 'happening' && (
        <div data-testid="sheet-happening" className="wk-sheet-section">
          <p className="wk-sheet-line"><b>{name}</b> is {unit !== null ? (unit.ord === live ? 'working' : UNIT_WORD[unit.status] ?? unit.status) : 'not started'}{unit?.assigned_cli ? ` · ${seatKeyName(unit.assigned_cli, null)}` : ''}.</p>
          {unit !== null && unit.ord === live && <LiveNarration runId={r.runId} ord={unit.ord} phase={name} />}
          {unit === null && <p className="wk-session-grey">Nothing has run for this step yet.</p>}
          {/* DC-S8 (B10): the rules this step was given — considered · set aside · cited (unchecked). */}
          {unit !== null && unit.status !== 'pending' && <UnitConsidered runId={r.runId} ord={unit.ord} status={unit.status} navigate={navigate} />}
        </div>
      )}
      {tab === 'events' && (
        <div data-testid="sheet-events" className="wk-sheet-section">
          {events.state === 'loading' && <p className="wk-session-grey">Reading the events…</p>}
          {events.state === 'error' && <><p role="alert" className="wk-composer-note wk-composer-note--bad">Could not read the events.</p><TechDetails text={events.message} /></>}
          {events.state === 'ok' && (() => {
            const mine = events.events.filter((e) => (e as { ord?: unknown }).ord === r.ord);
            return mine.length === 0
              ? <p data-testid="sheet-events-empty" className="wk-session-grey">No events for this step yet.</p>
              : <TechDetails summary="Recorded events" text={JSON.stringify(mine.slice(-50), null, 2)} />;
          })()}
        </div>
      )}
      {tab === 'did' && (unit !== null ? <UnitOutput runId={r.runId} unit={unit} /> : <p className="wk-session-grey">Nothing has run for this step yet.</p>)}
      {tab === 'changes' && (
        <div data-testid="sheet-changes" className="wk-sheet-section wk-sheet-fill">
          <FileViewer inline runId={r.runId} defaultTab="diff" base="merge-base" onClose={() => setSheetTab('happening')} onUnsupported={() => setSheetTab('happening')} />
        </div>
      )}
      <p className="wk-sheet-hint">
        <a className="wk-link" href={sessionPath(`run:${r.runId}`)} data-testid="sheet-record" onClick={(e) => { e.preventDefault(); closeSheet(); navigate(sessionPath(`run:${r.runId}`)); }}>Open its thread →</a>
      </p>
    </Sheet>
  );
}

function SeatFacts({ seat, navigate }: { seat: RosterSeat | undefined; navigate: Navigate }): React.ReactElement {
  // Amendment 5, decision 5: a signed-out helper's sheet offers the one plain-words sign-in panel.
  const [signIn, setSignIn] = useState(false);
  if (seat === undefined) return <p className="wk-session-grey">This helper is not on the roster.</p>;
  const health = (seat.health as { status?: string; message?: string } | undefined) ?? undefined;
  return (
    <div data-testid="sheet-seat" data-seat={seat.key} className="wk-sheet-section">
      <p className="wk-sheet-line"><b>{seat.display_name || seat.key}</b> — {helperStanding(seat)}</p>
      {seatStandingWord(seat).kind === 'ineligible' && <TechDetails text={seatStandingWord(seat).detail ?? ''} />}
      {health?.message !== undefined && health.message !== '' && <TechDetails text={health.message} />}
      <p className="wk-session-grey">{seat.enabled_for_council ? 'Takes part in checks.' : 'Does not take part in checks.'}</p>
      {signInLapsed(seat) && (
        <button type="button" data-testid="sheet-seat-signin" onClick={() => setSignIn(true)} className="wk-btn wk-btn--secondary">Sign in</button>
      )}
      {/* DES-seats-page §2.2: the same modal inline, plus a door to the agent on the Agents page. */}
      <p className="wk-sheet-hint"><a className="wk-link" href={agentFixPath(seat.key)} data-testid="sheet-seat-agents" onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); closeSheet(); navigate(agentFixPath(seat.key)); }}>Open in Helpers</a></p>
      {signIn && <AgentModal agentKey={seat.key} onClose={() => setSignIn(false)} />}
    </div>
  );
}

function HelperSheet({ r, tab, runs, navigate }: { r: Extract<ObjectRef, { kind: 'helper' }>; tab: string; runs: SessionView[]; navigate: Navigate }): React.ReactElement {
  const view = runs.find((v) => v.session.id === r.runId) ?? null;
  const roster = useRoster();
  // A stand-in (`claude~1`) is its base helper checking again: its sign-in facts are the base seat's (studio#1437).
  const seat = roster?.find((s) => s.key === (standInBase(r.cli) ?? r.cli));
  const units = (view?.units ?? []).filter((u) => u.assigned_cli === r.cli).sort((a, b) => a.ord - b.ord);
  const live = view !== null ? executingOrd(view.session, view.units) : null;
  const liveUnit = units.find((u) => u.ord === live) ?? null;
  const [typing, setTyping] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const can = view === null || !MESSAGEABLE.has(view.session.status) ? 'It is not working right now, so it cannot read a message.' : null;
  return (
    <Sheet
      title={standInBase(r.cli) !== null ? seatKeyName(r.cli, roster) : seat?.display_name || r.cli}
      sub={view !== null ? `on “${sheetTitle(view.session.problem ? sessionTitle([], [view]) : 'This session')}”` : null}
      objectAttr={objectAttr(r)}
      tabs={SHEET_TABS.helper}
      tab={tab}
      onTab={setSheetTab}
      primary={{ label: primaryAction('helper').label, onClick: () => setMessaging((m) => !m), disabled: can }}
      onClose={closeSheet}
    >
      {messaging && can === null && <MessageBox runId={r.runId} target={r.cli} can={can} />}
      {tab === 'terminal' && (
        <div data-testid="sheet-terminal" data-typing={typing ? 'on' : 'off'} className="wk-sheet-section">
          <p className="wk-sheet-hint">Read-only: typing into it is off unless you turn it on.</p>
          <button type="button" role="switch" aria-checked={typing} data-testid="sheet-terminal-typing" onClick={() => setTyping((t) => !t)} className="wk-btn wk-btn--secondary">
            {typing ? 'Typing is on — turn it off' : 'Let me type into it'}
          </button>
          {liveUnit !== null
            ? <LiveNarration runId={r.runId} ord={liveUnit.ord} phase={stepName(liveUnit)} />
            : units.length > 0
              ? <UnitOutput runId={r.runId} unit={units[units.length - 1]!} />
              : <p className="wk-session-grey">It has not worked on this run yet.</p>}
          {typing && <MessageBox runId={r.runId} target={r.cli} can={can} />}
        </div>
      )}
      {tab === 'did' && (
        <ul data-testid="sheet-did" className="wk-sheet-list">
          {units.length === 0 && <li className="wk-session-grey">Nothing on this run yet.</li>}
          {units.map((u) => (
            <li key={u.id} data-testid="sheet-did-row" className="wk-sheet-line">{stepName(u)} — {u.ord === live ? 'working' : UNIT_WORD[u.status] ?? u.status}</li>
          ))}
        </ul>
      )}
      {tab === 'signin' && (roster === null ? <p className="wk-session-grey">Reading the roster…</p> : <SeatFacts seat={seat} navigate={navigate} />)}
    </Sheet>
  );
}

/** Match only the injected pack, including storage that flattened its separator. */
export function GoalBrief({ problem }: { problem: string }): React.ReactElement {
  const split = splitAskContext(problem);
  const flat = split.pack === null ? /\s+---\s+(?=\[studio context pack\b)/i.exec(problem) : null;
  const typed = (flat === null ? split.typed : problem.slice(0, flat.index)).trim();
  const pack = flat === null ? split.pack : problem.slice(flat.index + flat[0].length);
  const first = typed.split('\n').find((line) => line.trim() !== '') ?? 'No brief was recorded.';
  // A brief is "long" only when its first line is not the whole of it (one long paragraph shows once).
  const long = first.trim() !== typed && (typed.length > 320 || typed.split('\n').length > 6);
  return <>
    <Markdown className="wk-sheet-brief">{long ? first : typed || first}</Markdown>
    {long && <details className="wk-sheet-brief-full">
      <summary className="wk-tech-details-summary">Show full brief</summary>
      <Markdown className="wk-sheet-brief">{typed}</Markdown>
    </details>}
    {pack !== null && <TechDetails summary="What studio sent with it" text={pack} data-testid="sheet-goal-pack" />}
  </>;
}

function SessionSheet({ r, tab: asked, runs, navigate }: { r: Extract<ObjectRef, { kind: 'session' }>; tab: string; runs: SessionView[]; navigate: Navigate }): React.ReactElement {
  const runChatId = useCapabilities((s) => s.runChatId);
  const mine = useMemo(() => sessionRuns(r.sessionId, runs, runChatId), [r.sessionId, runs, runChatId]);
  const newest = mine[mine.length - 1] ?? null;
  const roster = useRoster();
  const isSystem = useIsSystemWorkflow();
  const sections = newest !== null ? runSections(newest, isSystem) : [];
  // The run's sections — and its steps, changes and evidence — only where the run has them (none
  // when no run of it is on this daemon).
  const runTab = new Set<string>(['steps', 'changes', 'evidence', ...RUN_SECTION_TABS.map((t) => t.id)]);
  const availableTabs = SHEET_TABS.session.filter((t) => !runTab.has(t.id) || (newest !== null && (!RUN_SECTION_TABS.some((r) => r.id === t.id) || sections.some((x) => x.id === t.id))));
  const firstTabs = ['goal', 'steps', 'changes', 'helpers', 'activity'];
  const tabs = [...firstTabs.flatMap((id) => availableTabs.filter((t) => t.id === id)), ...availableTabs.filter((t) => !firstTabs.includes(t.id))];
  // A tab that went away under the open sheet (the run finished, Plan left) falls back to the first.
  const tab = tabs.some((t) => t.id === asked) ? asked : tabs[0]!.id;
  const title = sessionTitle([], mine);
  // S16a-2c: "Open its thread" — the newest run's session (only closes when that thread is on screen).
  const record = newest !== null ? sessionPath(`run:${newest.session.id}`) : null;
  return (
    <Sheet
      title={sheetTitle(mine[0]?.session.problem ? title : 'This session')}
      sub={mine.length > 1 ? `${mine.length} runs` : null}
      objectAttr={objectAttr(r)}
      tabs={tabs}
      tab={tab}
      onTab={setSheetTab}
      primary={{ label: primaryAction('session').label, onClick: () => { if (record !== null) { closeSheet(); navigate(record); } }, disabled: record === null ? "Nothing in this session is available from Studio's service." : null }}
      onClose={closeSheet}
      {...(newest !== null ? { actions: <SheetRunActions key={newest.session.id} view={newest} /> } : {})}
    >
      {tab === 'goal' && (
        <ul data-testid="sheet-goal" className="wk-sheet-list">
          {mine.length === 0 && <li className="wk-session-grey">Nothing in this session is available from Studio's service.</li>}
          {mine.map((v, i) => (
            <li key={v.session.id} className="wk-sheet-line">
              {mine.length > 1 && <p className="wk-section-title wk-sheet-goal-label">{i === 0 ? 'First request' : `Later run ${i + 1}`}</p>}
              <GoalBrief problem={v.session.problem} />
            </li>
          ))}
        </ul>
      )}
      {tab === 'steps' && (newest !== null ? <StepsList view={newest} /> : <p className="wk-session-grey">Nothing in this session is available from Studio's service.</p>)}
      {tab === 'helpers' && <HelpersList runs={mine} sessionId={r.sessionId} onSignIn={() => setSheetTab('signins')} roster={roster} />}
      {tab === 'changes' && newest !== null && (
        <div data-testid="sheet-session-changes" className="wk-sheet-section wk-sheet-fill">
          <FileViewer inline runId={newest.session.id} defaultTab="diff" base="merge-base" onClose={() => setSheetTab('steps')} onUnsupported={() => setSheetTab('steps')} />
        </div>
      )}
      {tab === 'evidence' && newest !== null && <EvidenceTab runId={newest.session.id} />}
      {tab === 'activity' && newest !== null && <ActivityTail view={newest} />}
      {tab === 'signins' && <SignIns roster={roster} navigate={navigate} />}
      {newest !== null && sections.some((s) => s.id === tab) && <RunSection id={tab as AccordionId} view={newest} runs={runs} navigate={navigate} />}
    </Sheet>
  );
}

export function RunSection({ id, view, runs, navigate }: { id: AccordionId; view: SessionView; runs: readonly SessionView[]; navigate: Navigate }): React.ReactElement {
  const model = useRunModel(view.session.id, view);
  const provenance = useProvenanceStore((s) => s.byRun[view.session.id] ?? null);
  useEffect(() => { useProvenanceStore.getState().load(view.session.id); }, [view.session.id]);
  // Forward lineage (§4.3): the retries of THIS run, from the already-loaded index — as the run page's panel derives it.
  const retriedAs = useMemo(
    () => runs.filter((r) => r.session.retry_of === view.session.id).map((r) => r.session.id),
    [runs, view.session.id],
  );
  return (
    <div data-testid="sheet-section" data-section={id}>
      <RunSectionBody id={id} view={view} model={model} provenance={provenance} retriedAs={retriedAs} navigate={navigate} />
    </div>
  );
}

/**
 * S15d: the run's steps in order — the old run page's timeline in plain words. Each row names the
 * step, what state it is in and who has it; the row opens the step's own sheet on "What it did"
 * (its transcript; Changes and Live events are its other tabs). A stopped step says why.
 */
/** S16a-1c: a finished run's deciding verdict (the run page's VerdictDetail) above its steps — the
 *  deciding evaluation, its criteria, a skipped judge, an ungated run. The log is read once when no
 *  surface on the page has hydrated it. */
function FinishedVerdict({ view }: { view: SessionView }): React.ReactElement | null {
  const runId = view.session.id;
  const terminal = ['completed', 'failed', 'cancelled'].includes(view.session.status);
  // The session's ONE run-event read (studio#558); no log yet → nothing, never a guessed verdict.
  const events = useRunEvents(runId, terminal).events;
  if (!terminal || events === null) return null;
  const units = [...view.units].sort((a, b) => a.ord - b.ord);
  return <div data-testid="sheet-verdict" className="wk-sheet-section"><VerdictDetail runId={runId} units={units} completed={view.session.status === 'completed'} /></div>;
}

export function StepsList({ view }: { view: SessionView }): React.ReactElement {
  const live = executingOrd(view.session, view.units);
  const units = [...view.units].sort((a, b) => a.ord - b.ord);
  return (
    <>
    <FinishedVerdict view={view} />
    <ul data-testid="sheet-steps" className="wk-sheet-list">
      {units.length === 0 && <li className="wk-session-grey">No step has been planned yet.</li>}
      {units.map((u, i) => {
        const word = u.ord === live ? 'working' : UNIT_WORD[u.status] ?? u.status;
        // A re-planned step repeats its name: say it ran again, so two rows are told apart.
        const again = i > 0 && stepName(units[i - 1]!) === stepName(u);
        const ref: ObjectRef = { kind: 'step', runId: view.session.id, ord: u.ord };
        return (
          <li key={u.id} data-testid="sheet-step-row" data-ord={u.ord} data-status={u.status} className="wk-sheet-line" data-object={objectAttr(ref)}>
            <button type="button" data-testid="sheet-step-open" aria-label={`What ${stepName(u)} did`} onClick={() => useSheets.setState({ open: { ref, tab: 'did' } })} className="wk-link">
              {stepName(u)}{again ? ' (again)' : ''} — {word}{u.assigned_cli && !isCommandPath(u.assigned_cli) ? ` · ${standInBase(u.assigned_cli) !== null ? cliLabel(u.assigned_cli) : u.assigned_cli}` : ''}
            </button>
            {u.denial_reason ? <TechDetails data-testid="sheet-step-why" text={u.denial_reason} /> : null}
          </li>
        );
      })}
    </ul>
    </>
  );
}

/** S15d: the run's evidence bundle (`GET /runs/:id/evidence`) — what the old run page offered as a download. */
export function EvidenceTab({ runId }: { runId: string }): React.ReactElement {
  const [state, setState] = useState<'idle' | 'getting' | 'got' | 'failed'>('idle');
  const get = (): void => {
    setState('getting');
    downloadRunEvidence(runId).then(() => setState('got')).catch(() => setState('failed'));
  };
  return (
    <div data-testid="sheet-evidence" className="wk-sheet-section">
      <p className="wk-sheet-line">Everything the run recorded — its events, verdicts and files — as one file you can keep or hand to a reviewer.</p>
      <button type="button" data-testid="sheet-evidence-download" disabled={state === 'getting'} onClick={get} className="wk-btn wk-btn--secondary">{state === 'getting' ? 'Getting it…' : 'Download the evidence'}</button>
      {state === 'got' && <p role="status" className="wk-sheet-hint">Downloaded.</p>}
      {state === 'failed' && <p role="alert" className="wk-composer-note wk-composer-note--bad">Could not get the evidence from Studio's service.</p>}
    </div>
  );
}

/** ASK-S3 (DES-ASK-TEAM-CHAT-001 §10): the session's ask path — who answers, who reviews, who helped —
 *  read from `GET /chats/:id.path` under the capability. `null` when the session is not a chat, the
 *  daemon predates paths, or the read failed (the run rows below still say who was given work). */
function useAskPath(sessionId: string | null): ChatPathView | null {
  const askOn = useCapabilities((s) => s.askPath);
  const [path, setPath] = useState<{ id: string; path: ChatPathView | null } | null>(null);
  useEffect(() => {
    if (!askOn || sessionId === null) return;
    let cancelled = false;
    api.getChat(sessionId)
      .then((d) => { if (!cancelled) setPath({ id: sessionId, path: (d as { path?: ChatPathView | null }).path ?? null }); })
      .catch(() => { if (!cancelled) setPath({ id: sessionId, path: null }); });
    return () => { cancelled = true; };
  }, [askOn, sessionId]);
  return askOn && path?.id === sessionId ? path.path : null;
}

export function HelpersList({ runs, sessionId = null, onSignIn, roster = null }: { runs: readonly SessionView[]; sessionId?: string | null; onSignIn?: () => void; roster?: RosterSeat[] | null }): React.ReactElement {
  const rows = runs.flatMap((v) => helpersOf(v).map((cli) => ({ v, cli })));
  // studio#724: each helper by its one name (the card's "Claude Code"), never the raw key.
  const nameOf = (cli: string): string => {
    const seat = roster?.find((s) => s.key === cli);
    return seat !== undefined ? seatLabel(seat) : seatLabel({ key: cli });
  };
  const path = useAskPath(sessionId);
  // The path's seats come first, by ROLE — what the wire records, nothing about what a seat is doing
  // right now (the path view carries identities, not liveness): the primary helper and how it was
  // picked, the reviewer, the helpers that answered a HELP: line (a seat that is also the reviewer
  // keeps that fact on its row). "Only <pa> is signed in" is said only when the roster shows no other
  // seat — otherwise the reviewer simply has not attached (codex on ASK-S3).
  const helped = new Set(path?.helpers ?? []);
  const alsoHelped = ' · also answered a question the primary helper asked';
  // F1's "only <pa> is signed in" needs EVIDENCE: the roster says the PA looks signed in and every other
  // seat looks signed out (`signed_in` is the daemon's heuristic; unknown → the neutral words).
  const onlyPa = roster !== null && path?.pa !== null && path?.pa !== undefined
    && roster.some((s) => s.key === path.pa && s.signed_in !== false)
    && roster.filter((s) => s.key !== path.pa).every((s) => s.signed_in === false);
  const roles: Array<{ cli: string | null; role: string; key: string; action?: 'signin'; runId?: string }> = path === null ? [] : [
    { key: 'pa', cli: path.pa, runId: path.runId, role: path.pa === null ? 'primary helper (not picked yet)' : `primary helper · ${path.selection === 'chosen' ? 'your pick' : 'picked at random'}${helped.has(path.pa) ? alsoHelped : ''}` },
    path.reviewer !== null
      ? { key: 'reviewer', cli: path.reviewer, runId: path.runId, role: `reviewer${helped.has(path.reviewer) ? alsoHelped : ''}` }
      : onlyPa
        ? { key: 'reviewer', cli: null, role: `No reviewer — only ${path.pa} is signed in.`, action: 'signin' }
        : { key: 'reviewer', cli: null, role: 'No reviewer attached.' },
    ...path.helpers.filter((h) => h !== path.pa && h !== path.reviewer).map((h) => ({ key: `helper:${h}`, cli: h, runId: path.runId, role: 'helped — answered a question the primary helper asked' })),
  ];
  return (
    <ul data-testid="sheet-helpers" className="wk-sheet-list">
      {roles.map((x) => {
        const ref: ObjectRef | null = x.cli !== null && x.runId !== undefined ? { kind: 'helper', runId: x.runId, cli: x.cli } : null;
        return (
          <li key={x.key} data-testid="sheet-helper-role" data-role={x.key.split(':')[0]} className="wk-sheet-line" {...(ref !== null ? { 'data-object': objectAttr(ref) } : {})}>
            {x.cli !== null && ref !== null && <><button type="button" data-testid="sheet-helper-open" data-cli={x.cli} onClick={() => useSheets.setState({ open: { ref, tab: SHEET_TABS.helper[0]!.id } })} className="wk-btn wk-btn--secondary">{nameOf(x.cli)}</button>{' '}</>}
            {x.role}
            {x.action === 'signin' && onSignIn !== undefined && <>{' '}<button type="button" data-testid="sheet-helper-signin" onClick={onSignIn} className="wk-btn wk-btn--secondary">Sign in</button></>}
          </li>
        );
      })}
      {rows.length === 0 && roles.length === 0 && <li className="wk-session-grey">No helper has been given work here yet.</li>}
      {rows.map(({ v, cli }) => {
        const live = executingOrd(v.session, v.units);
        const working = v.units.some((u) => u.ord === live && u.assigned_cli === cli);
        const ref: ObjectRef = { kind: 'helper', runId: v.session.id, cli };
        return (
          <li key={`${v.session.id}:${cli}`} className="wk-sheet-line" data-object={objectAttr(ref)}>
            <button type="button" data-testid="sheet-helper-open" data-cli={cli} onClick={() => useSheets.setState({ open: { ref, tab: SHEET_TABS.helper[0]!.id } })} className="wk-btn wk-btn--secondary">{nameOf(cli)}</button>
            {' '}— {working ? 'working' : TERMINAL.has(v.session.status) ? 'finished' : 'waiting'} on “{sheetTitle(v.session.problem ? sessionTitle([], [v]) : 'This session')}”
          </li>
        );
      })}
    </ul>
  );
}

/** A frame's own clock, when the trail carries one (`ts` / `at`, ms or s epoch, or an ISO string). */
function eventAtMs(e: CoreEvent): number | null {
  const raw = (e as { ts?: unknown; at?: unknown }).ts ?? (e as { at?: unknown }).at;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string') { const t = Date.parse(raw); return Number.isFinite(t) ? t : null; }
  return null;
}

/**
 * S18b: the run's activity in the narrator's words — one sentence per frame with its tone glyph and
 * its age (the retired home page's Recent activity, per run). A frame the narrator does not speak is
 * left out, never printed as its raw type; a frame with no clock gets the age pill that says so.
 */
/** Engine wording a person should not have to read: seats, councils, units, the discipline skill. */
const DETAIL_TYPES = new Set(['stepFailed', 'failureTriaged', 'gateEscalated', 'workerStallEscalated', 'deliverLiftEvaluated', 'evaluatorToolCallDenied', 'workerToolCallDenied', 'error']);
const ENGINE_WORDS = /\bseats?\b|council|\bunits?\b|discipline|verdict|NOT PASS|failing over|\bjudge\b/i;

/**
 * studio#724: one Activity line in plain words. The dispatch line drops its discipline-skill tail; a
 * gate waiting on you says its question the way the thread does (`plainGateQuestion`); any line whose
 * tail is engine wording keeps its plain head and moves the tail into Technical details.
 */
export function activityLine(e: CoreEvent, ctx: Parameters<typeof narrate>[1]): { line: NarrationLine | null; detail: string | null } {
  if (e.type === 'unitDispatched') {
    const rest = { ...(e as Record<string, unknown>) };
    delete rest['baseSkill'];
    return { line: narrate(rest as unknown as CoreEvent, ctx), detail: null };
  }
  const line = narrate(e, ctx);
  if (line === null) return { line: null, detail: null };
  if (e.type === 'awaitingHuman') {
    const prompt = typeof (e as Record<string, unknown>)['prompt'] === 'string' ? (e as Record<string, unknown>)['prompt'] as string : '';
    const kind = typeof (e as Record<string, unknown>)['gateKind'] === 'string' ? (e as Record<string, unknown>)['gateKind'] as string : undefined;
    return { line: { ...line, text: prompt !== '' ? `Waiting on you — ${plainGateQuestion(prompt, kind)}` : 'Waiting on you' }, detail: prompt !== '' ? prompt : null };
  }
  const cut = line.text.indexOf(' — ');
  // A failure's or refusal's tail is the engine's own report: always Technical details.
  if (cut > 0 && (DETAIL_TYPES.has(String(e.type)) || ENGINE_WORDS.test(line.text.slice(cut + 3)))) {
    return { line: { ...line, text: line.text.slice(0, cut) }, detail: line.text.slice(cut + 3) };
  }
  return { line, detail: null };
}

export function ActivityTail({ view }: { view: SessionView }): React.ReactElement {
  const ev = useRunRawEvents(view.session.id);
  // studio#618: a narrated line can quote a home path (a deliver gate's push target): `~/…` here.
  const showText = useDisplayText();
  // studio#724: each step by its plain name ("Security check"), never its key ("security_review").
  const ctx = useMemo(() => {
    const base = narratorCtxOf(view);
    return { ...base, phaseOf: (ord: number | null | undefined) => {
      const unit = typeof ord === 'number' ? view.units.find((u) => u.ord === ord) : undefined;
      return unit !== undefined ? unitStepName(unit) : base.phaseOf(ord);
    } };
  }, [view]);
  if (ev.state === 'loading') return <p className="wk-session-grey">Reading the activity…</p>;
  if (ev.state === 'error') return <><p role="alert" className="wk-composer-note wk-composer-note--bad">Could not read the activity.</p><TechDetails text={ev.message} /></>;
  const lines = ev.events
    // How a step was routed (council polls, distributions, seat picks) is technical detail: the raw
    // events keep it; the activity says what happened to the work.
    .filter((e) => !/^(council|unitDistributed)/.test(String(e.type)))
    .map((e) => ({ ...activityLine(e, ctx), at: eventAtMs(e) }))
    .filter((x): x is { line: NarrationLine; detail: string | null; at: number | null } => x.line !== null)
    .slice(-30)
    .reverse();
  const now = Date.now();
  return (
    <ul data-testid="sheet-activity" className="wk-sheet-list">
      {lines.length === 0 && <li className="wk-session-grey">Nothing has happened yet.</li>}
      {lines.map((x, i) => (
        <li key={i} data-testid="sheet-activity-line" data-tone={x.line.tone} className="wk-sheet-line">
          <span aria-hidden>{TONE_GLYPH[x.line.tone]}</span> {showText(x.line.text)} · <AgeStamp at={x.at} now={now} />
          {x.detail !== null && <TechDetails text={x.detail} />}
        </li>
      ))}
    </ul>
  );
}

export function SignIns({ roster, navigate }: { roster: RosterSeat[] | null; navigate: Navigate }): React.ReactElement {
  // Amendment 5, decision 5: a signed-out seat's row offers the one plain-words sign-in panel.
  const [signIn, setSignIn] = useState<RosterSeat | null>(null);
  if (roster === null) return <p className="wk-session-grey">Reading the roster…</p>;
  return (
    <ul data-testid="sheet-signins" className="wk-sheet-list">
      {roster.length === 0 && <li className="wk-session-grey">No helper is set up with Studio's service yet.</li>}
      {roster.map((s) => (
        <li key={s.key} data-testid="sheet-signin-row" data-seat={s.key} className="wk-sheet-line">
          <b>{s.display_name || s.key}</b> — {helperStanding(s)}
          {seatStandingWord(s).kind === 'ineligible' && <TechDetails text={seatStandingWord(s).detail ?? ''} />}
          {signInLapsed(s) && <> <button type="button" data-testid="sheet-signin-action" data-seat={s.key} onClick={() => setSignIn(s)} className="wk-btn wk-btn--secondary">Sign in</button>{' '}<a className="wk-link" href={agentFixPath(s.key)} data-testid="sheet-signin-agents" onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); closeSheet(); navigate(agentFixPath(s.key)); }}>Open in Helpers</a></>}
        </li>
      ))}
      {signIn !== null && <AgentModal agentKey={signIn.key} onClose={() => setSignIn(null)} />}
    </ul>
  );
}

function fmtBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.round(n / 1e3)} kB`;
}

function DeskSheet({ tab, runs, navigate, needCount }: { tab: string; runs: SessionView[]; navigate: Navigate; needCount: number }): React.ReactElement {
  const roster = useRoster();
  const [diag, setDiag] = useState<{ d: Diagnostics } | { error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    getDiagnostics()
      .then((d) => { if (!cancelled) setDiag({ d }); })
      .catch((e: unknown) => { if (!cancelled) setDiag({ error: e instanceof Error ? e.message : String(e) }); });
    return () => { cancelled = true; };
  }, []);
  const unchecked = useSystemStore(uncheckedNeeds);
  const live = runs.filter((v) => !TERMINAL.has(v.session.status));
  // S18b: what this session observed in reported `cliUsage` dollars — said only once a frame reported one.
  const logs = useRuntimeStore((s) => s.logs);
  const spend = useMemo(() => observedSpend(logs), [logs]);
  return (
    <Sheet
      title="The Desk"
      sub={needCount === 0 ? `${unchecked ?? 'Nothing needs you'}.` : `${needCount} ${needCount === 1 ? 'thing needs' : 'things need'} you.`}
      objectAttr="desk"
      tabs={SHEET_TABS.desk}
      tab={tab}
      onTab={setSheetTab}
      primary={{ label: primaryAction('desk').label, onClick: () => { closeSheet(); navigate(everythingPath()); } }}
      onClose={closeSheet}
    >
      {tab === 'studio' && (
        <div data-testid="sheet-studio" className="wk-sheet-section">
          {diag === null && <p className="wk-session-grey">Asking Studio's service…</p>}
          {diag !== null && 'error' in diag && <><p role="alert" className="wk-composer-note wk-composer-note--bad">Studio's service could not report its status.</p><TechDetails text={diag.error} /></>}
          {diag !== null && 'd' in diag && (
            <>
              <p className="wk-sheet-line">wicked-crew {diag.d.components.crew}{diag.d.components.studioBundle ? ` · studio ${diag.d.components.studioBundle}` : ''}{diag.d.components.coreTs ? ` · engine ${diag.d.components.coreTs}` : ''}</p>
              <p className="wk-session-grey">Up {Math.round(diag.d.daemon.uptimeMs / 60_000)} min · {diag.d.recentErrors.length === 0 ? 'no recent errors' : `${diag.d.recentErrors.length} recent errors`}</p>
            </>
          )}
          {spend.frames > 0 && <p data-testid="sheet-studio-spend" data-frames={spend.frames} className="wk-sheet-line">${spend.total.toFixed(2)} observed this session</p>}
        </div>
      )}
      {tab === 'computer' && (
        <ul data-testid="sheet-computer" className="wk-sheet-list">
          {diag !== null && 'd' in diag && diag.d.stores.map((s) => <li key={s.name} className="wk-sheet-line">{s.name} — {fmtBytes(s.bytes)}</li>)}
          {diag !== null && 'd' in diag && diag.d.stores.length === 0 && <li className="wk-session-grey">Studio's service lists no stores.</li>}
          {diag !== null && 'error' in diag && <li role="alert" className="wk-composer-note wk-composer-note--bad">Studio's service could not report its status.<TechDetails text={diag.error} /></li>}
          {diag === null && <li className="wk-session-grey">Asking Studio's service…</li>}
        </ul>
      )}
      {tab === 'signins' && <SignIns roster={roster} navigate={navigate} />}
      {tab === 'helpers' && <HelpersList runs={live} />}
      {tab === 'hold' && (
        <div data-testid="sheet-hold" className="wk-sheet-section">
          <p className="wk-sheet-hint">Holds every hand-over: nothing is pushed until you let it go. It asks you first.</p>
          {/* studio#421 r3 (change 17): the two controls that change what studio does while you are
              away live on the Desk, not in the rail's navigation-only "Additional settings" menu.
              Successor of the retired rail `desk-rail-controls` group. */}
          <div data-testid="desk-sheet-controls" aria-label="Standing orders and deliveries" role="group" className="wk-rail-controls">
            <StandingOrdersPanel />
            <DeliveryFreezeSwitch placement="inline" />
          </div>
        </div>
      )}
    </Sheet>
  );
}

export { OBJECT_ACTIONS };
