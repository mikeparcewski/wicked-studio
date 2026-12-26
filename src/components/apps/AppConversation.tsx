import { chatWorkspaceReady, useCapabilities } from '../../store/capabilities.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AppDetail, SessionView } from '../../api/types.js';
import { conversationPath, runChatIdOf } from '../../board/sessionModel.js';
import { busyText, changeLine, componentWords, decideAppTurn, endedLine, hasTurnLog, readCheckedAppDraft, readConversationApps, seatWord, sendTurn, suggestionsFor, turnsOf, type AppTurnRecord, type CheckedAppDraft } from '../../editors/apps/appTurns.js';
import { TurnRules } from './TurnRules.js';
import { addAboutChip, chipsOf, removeAboutChip, useComposerChips } from '../../store/composerChips.js';
import type { ComposerSuggestion } from '../session/Composer.js';
import { knowledgeAddition } from '../../editors/apps/knowledgeSeeds.js';
import { readSuggestionGrounds, type SuggestionGrounds } from '../../editors/apps/suggestionGrounds.js';
import { ChatThread } from '../ChatThread.js';
import { ChatConversation } from '../chat/ChatConversation.js';
import { openSheet } from '../../store/sheets.js';
import { appComposerKey, dropDraft, peekDraft } from './AppChat.js';
import { AppComposer, AppReviewChoice } from './AppComposer.js';
import { LiveActivity } from '../session/LiveActivity.js';
import { RunQuestions } from '../session/ThreadQuestions.js';
import { GateRow } from '../session/GateRow.js';
import { useOwnGateRead } from '../../hooks/useOwnGateRead.js';
import { useGateStore } from '../../store/gates.js';
import { useTurnRulesHold } from '../../editors/apps/turnHold.js';
import { RigorRunPanel } from '../chat/RigorRunPanel.js';
import { agentFixPath, runEventsPath } from '../../hooks/useRoute.js';

/**
 * THE APP'S CHAT (DES-APPS-001 §6.1-§6.2, §9.2; operator 2026-11-04: "I should be driving the changes mostly via chat"):
 * the column beside the app, open on every app page. Each message is one `apps-turn` run on crew — a seat builds the
 * change, crew checks it against the app's data sources, a different seat reviews it — and it lands as a new version
 * or says why it did not. The thread IS crew's record of the app's turns (`AppDetail.turns`), so a reload and a second
 * tab read the same thing; while a turn runs the reply shows which step it is on, the run's live activity and any
 * question it asks (studio's own run machinery: {@link LiveActivity}, {@link RunQuestions}). (F22) A review held on
 * steering rules no judge ruled on ("the work was not rejected") is answered here with the run page's own
 * {@link GateRow}: Re-check the rules and Confirm or skip, exactly as the run page offers them.
 *
 * Selecting a component in Edit puts an "about:" chip on this composer (its words from the spec); the message names
 * the component by id and crew describes it to the builder from the spec, never from these words.
 */

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : new Date(at).toLocaleDateString();
}

/** A run is a job, not a conversation ID. Keep the app in place when the job stands alone. */
function AppJob({ view, runId, navigate }: {
  view: SessionView | null; runId: string; navigate: (p: string) => void;
}): React.ReactElement {
  const ready = useCapabilities(chatWorkspaceReady);
  const chat = view !== null && ready ? runChatIdOf(view) : null;
  if (view !== null && chat === null) {
    return <button type="button" className="wk-btn wk-btn--link" data-testid="app-chat-job"
      onClick={() => openSheet({ kind: 'session', sessionId: 'run:' + runId }, 'steps')}>Job details</button>;
  }
  const path = chat === null ? runEventsPath(runId) : conversationPath({ conversation: chat, job: runId });
  return <a className="wk-link" data-testid="app-chat-job" href={path}
    onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); navigate(path); } }}>
    {chat === null ? 'Job events' : 'Open job in chat'}
  </a>;
}

/** A publish run's gates (consent, QE acceptance) are answered in the app's thread, as on the run page. A turn's are
 *  not: TurnReply answers only a verified rules hold (F22) and every other gate keeps See the job, one gate row each. */
export function AppRunQuestions({ view, navigate }: { view: SessionView; navigate: (p: string) => void }): React.ReactElement | null {
  const gate = useGateStore((s) => s.gates[view.session.id]);
  // After a reload the shared read covers the first eight waiting jobs only (studio#1663), so this page reads its own.
  useOwnGateRead(view.session.id, view.session.status);
  if (['completed', 'failed', 'cancelled'].includes(view.session.status)) return null;
  return <><GateRow view={view} gate={gate} navigate={navigate} /><RunQuestions view={view} /></>;
}

function TurnReply({ t, view, detail, onUndo, onSent, navigate, now, latestLanded, framed, pending, draft, showDraft, undoOff = false }: {
  /** (G16) No Undo here (a phone: view + chat only). */
  undoOff?: boolean;
  t: AppTurnRecord; view: SessionView | null; detail: AppDetail; onUndo: () => void; onSent: () => void; navigate: (p: string) => void; now: number; latestLanded: boolean;
  /** The person's own edits still saving: a turn's Undo waits (it would undo those instead). */
  pending: number;
  /** A framed studio changes nothing: no Undo, and the run's questions are not answered here (xreview r1 on K5). */
  framed: boolean;
  draft?: CheckedAppDraft | null;
  showDraft?: (next: CheckedAppDraft | null) => void;
}): React.ReactElement {
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const handleDraft = async (decision: 'preview' | 'accept' | 'discard'): Promise<void> => {
    if (framed || decisionBusy) return;
    setDecisionBusy(true);
    setDecisionError(null);
    try {
      if (decision === 'preview') {
        showDraft?.(await readCheckedAppDraft(detail.slug, t.runId));
        return;
      }
      let result: Awaited<ReturnType<typeof decideAppTurn>>;
      if (decision === 'accept') {
        const current = await readCheckedAppDraft(detail.slug, t.runId);
        if (!current.acceptable || current.digest !== draft?.digest) {
          showDraft?.(current);
          throw new Error(current.acceptanceBlock ?? 'The checked draft changed. Review this preview before accepting it.');
        }
        result = await decideAppTurn(detail.slug, t.runId, { kind: 'accept', expectedDigest: current.digest });
      } else result = await decideAppTurn(detail.slug, t.runId, { kind: 'discard' });
      if (!result.ok) throw new Error(result.message);
      showDraft?.(null);
      onSent();
    } catch (error) {
      setDecisionError(error instanceof Error ? error.message : String(error));
    } finally {
      setDecisionBusy(false);
    }
  };
  // A refused launch gets a request id but no run. Other refusals can
  // happen after a real job started, including one now in the archive.
  const job = view === null && t.state === 'refused' && t.code === 'launch_refused'
    ? <span>Job never started</span> : <AppJob view={view} runId={t.runId} navigate={navigate} />;
  // (F22) The one reading of a rules hold on this turn's run (the busy line, the gate and the app page's strip share it).
  const hold = useTurnRulesHold(t.runId, view, { running: t.state === 'running', framed });
  const gate = hold.gate;
  if (t.state === 'running') {
    const busy = busyText(view, hold.held);
    // The held step shows as the step waiting on you, never as failed.
    const heldOrd = gate !== undefined && hold.heldNow ? gate.ord : null;
    // Answered here: only a rules hold this gate's recorded trail shows (so the row carries Re-check and Confirm or skip).
    // Every other gate an app turn can park on is a refusal crew stops (the turn cannot land through it), or one this
    // chat does not know. The job remains accessible alongside the recorded status.
    const answerable = hold.held;
    const steps = view?.session.workflow_id === 'apps-turn-solo' ? ['build', 'check'] as const : ['build', 'check', 'review'] as const;
    return (
      <div className="wk-appchat-reply wk-appchat-reply--busy" data-testid="app-chat-busy" data-step={busy.step ?? ''} aria-live="polite">
        <p className="wk-appchat-busyline"><span className="wk-appchat-pulse" aria-hidden="true" />{busy.line}</p>
        <ol className="wk-appchat-steps" aria-label="Steps">
          {steps.map((s) => {
            const u = view?.units.find((x) => x.id === `${t.runId}:${s}`) ?? null;
            const state = u === null ? 'pending' : u.ord === heldOrd ? 'now' : u.status === 'done' ? 'done' : u.status === 'rejected' ? 'failed' : u.status === 'distributed' ? 'now' : 'pending';
            const label = s === 'build' ? 'Build' : s === 'check' ? 'Check' : 'Review';
            const who = u?.assigned_cli != null && u.assigned_cli !== '' && s !== 'check' ? ` · ${seatWord(u.assigned_cli)}` : '';
            return <li key={s} data-testid="app-chat-step" data-state={state}>{label}{who}</li>;
          })}
        </ol>
        {/* The live activity offers Steer and Stop: never inside another page (xreview r2 on K5). */}
        {view !== null && busy.ord !== null && !framed && <LiveActivity runId={t.runId} ord={busy.ord} seat={busy.seat} />}
        {view !== null && !framed && <RunQuestions view={view} />}
        {/* (F22) The gate, answered here as on the run page; never inside another page (no answers there). */}
        {view !== null && gate !== undefined && answerable && !framed && (
          <div className="wk-appchat-gate" data-testid="app-chat-gate"><GateRow view={view} gate={gate} navigate={navigate} /></div>
        )}
        <p className="wk-appchat-meta">The app is read-only until this lands. Preview still works. · {job}</p>
      </div>
    );
  }
  if (t.state === 'awaiting_acceptance') {
    const viewing = draft?.runId === t.runId;
    return (
      <div className="wk-appchat-reply wk-appchat-reply--busy">
        <p className="wk-appchat-busyline">Draft checked and waiting for your review</p>
        {t.change !== null && <p>{t.change}</p>}
        <p className="wk-appchat-meta">{viewing ? (/^if you accept/i.test(draft.label) ? draft.label : 'If you accept, the record will say “' + draft.label + '”.') : 'Automated checks passed. Open the checked draft to review it.'} · {job}</p>
        {!framed && <div className="wk-apps-card-foot">
          {showDraft !== undefined && !viewing && <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" disabled={decisionBusy} onClick={() => void handleDraft('preview')}>Preview checked draft</button>}
          {viewing && <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" disabled={decisionBusy || !draft.acceptable} onClick={() => void handleDraft('accept')}>Accept draft</button>}
          <button type="button" className="wk-btn wk-btn--link" disabled={decisionBusy} onClick={() => void handleDraft('discard')}>Discard draft</button>
        </div>}
        {decisionError !== null && <p role="alert">{decisionError}</p>}
      </div>
    );
  }
  if (t.state === 'landed') {
    const undoable = !framed && !undoOff && pending === 0 && latestLanded && detail.head.version === t.version && detail.history.canUndo && detail.turn == null;
    const accepted = detail.versions.some((v) => v.version === t.version && String(v.receipt?.kind) === 'accepted');
    return (
      <div className="wk-appchat-reply wk-appchat-reply--landed" data-testid="app-chat-landed">
        <p className="wk-appchat-change" data-testid="app-chat-change">{changeLine(t, accepted)}</p>
        {t.summary !== null && t.summary !== '' && t.summary !== t.change && (
          <div data-testid="app-chat-lines">
            {t.builder ? (
              <ChatThread messages={[{ kind: 'seat', cliKey: t.builder, text: t.summary, pending: false, ok: true }]}
                view="full" layout="list" seatOrder={[t.builder]} items={[]} />
            ) : <p>{t.summary}</p>}
          </div>
        )}
        <p className="wk-appchat-meta">
          {t.builder !== null && <>Built by {seatWord(t.builder)} · </>}{t.endedAt !== null && <>{ago(t.endedAt, now)} · </>}{job}
          {undoable && <> · <button type="button" className="wk-btn wk-btn--link" data-testid="app-chat-undo" onClick={onUndo}>Undo</button></>}
        </p>
      </div>
    );
  }
  return (
    <div className="wk-appchat-reply wk-appchat-reply--ended" data-testid="app-chat-refused" data-code={t.code ?? ''}>
      <p className="wk-appchat-why" data-testid="app-chat-reason">{endedLine(t)}</p>
      <TurnRules rules={t.rules} navigate={navigate} />
      <p className="wk-appchat-meta">{t.code !== null && <span className="wk-appchat-code" data-testid="app-chat-code">{t.code}</span>} {t.endedAt !== null && <>{ago(t.endedAt, now)} · </>}{job}</p>
    </div>
  );
}

export function AppConversation({ slug, visible = true, detail, runs, framed, navigate, onSent, onUndo, prepareSend, pending = 0, undoOff = false, closedWhy = null, publishRunId = null, typedInto, draftPreview = null, showDraft, conversation = null }: {
  /** Hidden tabs and a folded panel keep the same draft and scroll position. */
  visible?: boolean;
  typedInto?: React.MutableRefObject<((g: string) => void) | null>;
  publishRunId?: string | null;
  /** (G16) Why nothing can be sent now (an archived app), or null. The chat stays mounted, so a typed message is kept. */
  closedWhy?: string | null;
  /** (G16, operator ruling D5) A phone is view + chat: the chat offers no Undo there. */
  undoOff?: boolean;
  slug: string;
  detail: AppDetail | null;
  runs: readonly SessionView[];
  framed: boolean;
  navigate: (p: string) => void;
  /** A turn was launched (the host re-reads the app so the busy state shows at once). */
  onSent: () => void;
  onUndo: () => void;
  /** Settle the host's pending edit burst first and answer the head to send on (null: it could not be saved). */
  prepareSend?: () => Promise<number | null>;
  /** The host's edits still saving. */
  pending?: number;
  draftPreview?: CheckedAppDraft | null;
  showDraft?: (next: CheckedAppDraft | null) => void;
  conversation?: string | null;
}): React.ReactElement {
  const key = appComposerKey(slug);
  const ready = useCapabilities(chatWorkspaceReady);
  const [text, setTextState] = useState(() => peekDraft(slug));
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (typedInto === undefined || framed || closedWhy !== null) return;
    typedInto.current = (g) => {
      setTextState((t) => t + g);
      // The host opens Chat in the same turn; focus after that render makes its input visible.
      requestAnimationFrame(() => box.current?.querySelector<HTMLTextAreaElement>('[data-testid="app-composer-input"]')?.focus());
    };
    return () => { typedInto.current = null; };
  }, [typedInto, framed, closedWhy]);
  useEffect(() => { dropDraft(slug); }, [slug]);
  /** Messages crew did not take while a newer one was typed: each kept whole, to put back (xreview r4: a list). */
  const [kept, setKept] = useState<Array<{ id: number; words: string; about: string[] }>>([]);
  const keptId = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;
  const setText = (t: string): void => setTextState(t);
  const [note, setNote] = useState<string | null>(null);
  const [signInSeat, setSignInSeat] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const thread = useRef<HTMLDivElement | null>(null);
  const turns = useMemo(() => turnsOf(detail), [detail]);
  const [oneSeat, setOneSeat] = useState(false);
  const publishes = runs.filter((v) => v.session.id === publishRunId || (detail !== null && v.session.workflow_id === 'apps-publish' && v.session.repo_ref === detail.repoId));
  const publishMark = publishes.map((v) => `${v.session.id}:${v.session.status}`).join('|');
  const busy = detail?.turn != null;
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const last = turns[turns.length - 1];
  const needsDraftReview = last?.state === 'awaiting_acceptance';
  // A folded sheet has no scroll range. Follow the newest reply once the
  // sheet is visible, unless the reader left it on an earlier line.
  const readingAt = useRef<number | null>(null);
  const changes = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = thread.current;
    if (!visible || !el) return;
    const remember = (): void => {
      if (el.clientHeight === 0) return;
      readingAt.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 2 ? null : el.scrollTop;
    };
    const position = (): void => {
      if (el.clientHeight > 0) el.scrollTop = readingAt.current ?? el.scrollHeight;
    };
    position();
    el.addEventListener('scroll', remember);
    // The composer, a late turn summary or a change in orientation can
    // change the visible range after the panel opens.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(el);
    if (changes.current) observer?.observe(changes.current);
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', remember);
    };
  }, [visible, turns.length, last?.state, publishMark, publishRunId]);
  const latestLandedRun = [...turns].reverse().find((t) => t.state === 'landed')?.runId ?? null;
  const supported = detail === null || hasTurnLog(detail);
  // (DES-KNOWLEDGE-DATA-001 §9.1) What the app's project knows: one chip offers to add it when the app reads none yet.
  const projectId = detail?.projectId ?? null;
  const [grounds, setGrounds] = useState<SuggestionGrounds | null>(null);
  useEffect(() => {
    setGrounds(null);
    if (projectId === null || framed) return;
    let live = true;
    void readSuggestionGrounds(projectId).then((g) => { if (live) setGrounds(g); });
    return () => { live = false; };
  }, [projectId, framed]);
  const current = grounds !== null && grounds.projectId === projectId ? grounds : null;
  const addKnowledge = useMemo(() => knowledgeAddition(current?.summary ?? null), [current]);
  // A suggestion names only a source the current project's summary lists as built on AND an app query can read
  // (`dataSourcesFor`: a Toolbox-runtime source is not one); none without a summary.
  const buildable = useMemo(() => current?.data ?? [], [current]);
  const suggestions: ComposerSuggestion[] = useMemo(() => (busy || needsDraftReview || framed ? [] : suggestionsFor(detail?.spec ?? null, buildable, addKnowledge, current?.readable ?? null).map((s, i) => ({
    id: `app-suggest-${i}`, label: s, title: 'Put this in the box', onPick: () => setTextState(s),
  }))), [busy, needsDraftReview, framed, detail, buildable, addKnowledge, current]);

  /** The composer's submit: true when the message was taken (the box and the chips then clear). */
  const send = async (words: string, about: string[]): Promise<boolean> => {
    if (words === '' || detail === null || framed || closedWhy !== null || sending) return false;
    setSignInSeat(null);
    if (busy || needsDraftReview || !supported) return false;
    setSending(true);
    setNote(null);
    // An edit burst the person just made lands first, and the turn is sent on the head it made (xreview r1 on K5).
    let r: Awaited<ReturnType<typeof sendTurn>>;
    try {
      const base = prepareSend !== undefined ? await prepareSend() : detail.head.version;
      if (base === null) {
        setSending(false);
        setNote('Your last edit is still saving or was not saved. Send this again in a moment.');
        return false;
      }
      const linked = conversation !== null && (await readConversationApps(conversation)) !== null ? conversation : undefined;
      r = await sendTurn(slug, base, words, about, oneSeat, linked);
    } catch (error) {
      r = { ok: false, code: 'conversation_unavailable', message: error instanceof Error ? error.message : String(error) };
    }
    setSending(false);
    if (r.ok) { onSent(); return true; }
    if (r.code === 'independent_review_missing' && textRef.current.trim() === words) {
      setNote(r.message);
      setSignInSeat(r.signInSeat ?? null);
      return false;
    }
    const why = r.code === 'stale_base' ? 'the app changed meanwhile and was read again: send it once more'
      : r.code === 'turn_in_flight' ? 'a turn is already running on this app: send it when that lands'
        : `${r.code}: ${r.message}`;
    if (r.code === 'stale_base') onSent();
    // The box still holds this message (it was not taken), unless the person has typed another meanwhile: then the
    // refused one is named in the note and the newer draft is left alone.
    if (textRef.current.trim() !== words) {
      keptId.current += 1;
      const id = keptId.current;
      setKept((k) => [...k, { id, words, about }].slice(-10));
      setNote(`Not sent (${why}). It is kept below: put it back when you are ready.`);
    } else {
      setNote(`Not sent: ${why}.`);
    }
    return false;
  };

  const waiting = sending || busy || needsDraftReview || !supported || detail === null;
  return (
    <section ref={box} className="wk-app-conversation" data-testid="app-chat" aria-label={'Chat about ' + (detail?.name ?? 'this app')}>
      <ChatConversation historyRef={thread} historyTestId={/* testid */ 'app-chat-thread'} historyLabel="App changes"
        header={<>
          <strong>{detail?.name ?? 'This app'}{detail && ' · v' + detail.head.version}</strong>
          <p>{needsDraftReview ? 'Review the checked draft before sending another change.' : busy ? 'Changing this app…' : 'Messages here go to the agents working on this app.'}</p>
        </>}
        composer={<div className="wk-chatws-compose">
          {note !== null && <p className="wk-appchat-note" data-testid="app-chat-note" role="status">{note}{signInSeat !== null && (
            <> <a className="wk-link" href={agentFixPath(signInSeat)}>Sign in {seatWord(signInSeat)}</a></>
          )}</p>}
          {kept.map((k) => (
            // Kept until it is put back, whatever is sent meanwhile (xreview r3, r4).
            <p key={k.id} className="wk-appchat-note wk-appchat-kept" data-testid="app-chat-kept">
              Kept, not sent: “{k.words.length > 80 ? `${k.words.slice(0, 79)}…` : k.words}”{' '}
              <button type="button" className="wk-btn wk-btn--link" data-testid="app-chat-putback" disabled={sending || framed || closedWhy !== null}
                title={sending ? 'Wait for the message being sent' : undefined} onClick={() => {
                // Swap, with each message's own components: the kept one goes in the box with ITS chips; the draft there
                // (with its chips) is kept in its place. Not while a send is in flight (it owns the box and its chips).
                if (sending || framed || closedWhy !== null) return;
                const nowWords = textRef.current;
                const nowChips = chipsOf(useComposerChips.getState(), key).filter((c) => c.kind === 'about' && c.key.startsWith('cmp:'));
                for (const c of nowChips) removeAboutChip(key, c.key);
                setTextState(k.words);
                for (const id of k.about) addAboutChip(key, { kind: 'about', key: `cmp:${id}`, label: componentWords(detail?.spec ?? null, id) ?? id });
                keptId.current += 1;
                const swapped = nowWords.trim() !== '' || nowChips.length > 0 ? [{ id: keptId.current, words: nowWords, about: nowChips.map((c) => c.key.slice(4)) }] : [];
                setKept((all) => [...all.filter((x) => x.id !== k.id), ...swapped]);
                setNote(null);
              }}>Put it back in the box</button>
            </p>
          ))}
          <AppComposer composerKey={key} text={text} setText={setText} onSubmit={send} busy={waiting}
            controls={ready && !framed && closedWhy === null
              ? <div className="wk-chatws-tools"><AppReviewChoice oneSeat={oneSeat} onChange={setOneSeat} busy={waiting} /></div> : undefined}
            voiceFocusRun={busy && last?.state === 'running' && runs.some((v) => v.session.id === last.runId) ? last.runId : null}
            placeholder={needsDraftReview || busy ? 'Type the next change…' : 'Ask for a change…'} ariaLabel="Ask for a change to this app"
            suggestions={suggestions} readOnly={framed ? 'This page is inside another page, so the app cannot be changed here: open studio on its own.' : closedWhy} />
        </div>}>
        <div ref={changes}>
          {!supported && <p className="wk-appchat-empty" data-testid="app-chat-unsupported">This daemon does not run chat turns yet: change the app in Edit.</p>}
          {supported && turns.length === 0 && (
            <div className="wk-appchat-empty" data-testid="app-chat-empty">
              <p>Ask for a change to this app. Select a component in Edit to focus the request.</p>
              <p>The builder sees the data structure, never the rows. {oneSeat ? 'You review the checked draft.' : 'A second seat reviews each change.'}</p>
            </div>
          )}
          {detail !== null && turns.map((t) => (
            <article key={t.runId} className="wk-chatws-round" data-testid="app-chat-turn" data-state={t.state} data-run={t.runId}>
              <div data-testid="app-chat-you">
                <ChatThread messages={[{ kind: 'user', text: t.message }]} view="full" layout="list" seatOrder={[]} items={[]}
                  userDetails={{ at: Number.isFinite(new Date(t.at).getTime()) ? t.at : undefined,
                    author: t.actor === 'local' ? 'You' : t.actor.trim() || 'Contributor' }} />
                {t.about.length > 0 && (
                  <p className="wk-appchat-about">{t.about.map((id) => <span key={id} className="wk-source-chip">about: {componentWords(detail.spec, id) ?? id}</span>)}</p>
                )}
              </div>
              <TurnReply t={t} view={runs.find((v) => v.session.id === t.runId) ?? null} detail={detail} onUndo={onUndo} onSent={onSent} navigate={navigate} now={now} latestLanded={t.runId === latestLandedRun} framed={framed || closedWhy !== null} pending={pending} undoOff={undoOff}
                draft={draftPreview} {...(showDraft !== undefined ? { showDraft } : {})} />
            </article>
          ))}
          {publishes.map((view) => (
            <article key={view.session.id} className="wk-chatws-round" data-testid="app-chat-publish" data-run={view.session.id}>
              <p className="wk-appchat-change">Publish · {view.session.status === 'completed' ? 'finished' : view.session.status === 'failed' ? 'failed' : view.session.status === 'cancelled' ? 'cancelled' : 'running'}</p>
              <ol className="wk-appchat-steps" aria-label="Publish steps">{view.units.map((u) => <li key={u.id} data-state={u.status === 'done' ? 'done' : u.status === 'rejected' ? 'failed' : u.status === 'distributed' ? 'now' : 'pending'}>{u.id.endsWith(':check') ? 'Publish check' : u.id.endsWith(':produce') ? 'Your consent → Produce' : u.id.endsWith(':qe') || u.id.endsWith(':acceptance') ? 'QE acceptance' : u.description}</li>)}</ol>
              {!framed && <AppRunQuestions view={view} navigate={navigate} />}
              <AppJob view={view} runId={view.session.id} navigate={navigate} />
            </article>
          ))}
          {publishRunId !== null && !runs.some((v) => v.session.id === publishRunId) && <p className="wk-appchat-meta">Starting the publish run… <AppJob view={null} runId={publishRunId} navigate={navigate} /></p>}
          {ready && !framed && closedWhy === null && detail !== null && (
            <RigorRunPanel key={slug} runId={`app:${slug}`}
              running={busy || publishes.some((v) => !['completed', 'failed', 'cancelled'].includes(v.session.status))}
              {...(detail.published ? { publishedVersion: detail.published.version } : {})} />
          )}
        </div>
      </ChatConversation>
    </section>
  );
}
