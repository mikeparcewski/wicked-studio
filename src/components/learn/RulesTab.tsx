import { useCallback, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { api } from '../../api/client.js';
import { readErrorKind } from '../../api/errors.js';
import { STEERING_TYPE_LABELS, steeringTypeOf } from '../../api/steering.js';
import { rulePath } from '../../api/decisions.js';
import { DESK_VIEW_PATH } from '../../board/navModel.js';
import type { ConformanceRule } from '../../api/types.js';
import { rulesYouCareAbout, STARTER_RULES, starterAdoption, starterUpdate, type StarterRule } from '../../board/learnHub.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useFirstRun } from '../../store/firstRun.js';
import { usePageChat, usePageChatOpen } from '../../store/pageChat.js';
import { AuthorPanel } from '../SteeringAuthorPanel.js';
import { ImportDialog } from '../steer/SteerSurface.js';
import { sharedKinds } from '../../api/shared-wire.js';
import { useSharedRefresh } from '../../hooks/useSharedRefresh.js';
import { Skeleton, StateBanner, WaitingUpdate } from '../ui/index.js';

/**
 * Rules (DES-LEARN §3.2): the steering rules the person cares about. Starter tiles are real steering rules —
 * picking one adds it in force, unpicking retires it. Below, the rules the person added or adopted (by hand,
 * a starter, a chat or a Learn run), with Steering's own ways in: Draft rules (the steering-author run) and
 * Import. Adopting a rule counts as using Learn (§3.0).
 */
export function RulesTab({ navigate }: { navigate: Navigate }): React.ReactElement {
  const [rules, setRules] = useState<ConformanceRule[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  // Learn questions and governed drafts have different recipients. Keep unsent files and text
  // here while the page chat uses its own draft, and exclude private drafts from page context.
  const [author, setAuthor] = useState<'idle' | 'open' | 'held'>('idle');
  const pageChat = usePageChatOpen('learn');
  const showingAuthor = author === 'open' && !pageChat;
  const authorRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const started = useRef(false);
  const closeAuthor = (): void => {
    setAuthor(started.current ? 'idle' : 'held');
    started.current = false;
    toggleRef.current?.focus();
  };
  const openAuthor = (): void => {
    usePageChat.getState().setOpen('learn', false);
    setAuthor('open');
  };
  useEffect(() => {
    if (showingAuthor) authorRef.current?.querySelector<HTMLElement>('textarea, a')?.focus();
  }, [showingAuthor]);
  const [importing, setImporting] = useState(false);
  const pageRef = useRef<HTMLDivElement | null>(null);

  const noteRef = useRef<HTMLParagraphElement | null>(null);
  const [focusNote, setFocusNote] = useState(false);

  const load = (): Promise<void> => {
    setError(null);
    return api.listConformanceRules().then((r) => setRules(r.rules), setError);
  };
  useEffect(() => { void load(); }, []);
  // A teammate's change: the rules stay as they are until the new list lands, and when the read fails.
  const shared = useSharedRefresh(sharedKinds('rule'), async () => {
    const next = (await api.listConformanceRules()).rules;
    return () => { setRules(next); setError(null); };
  }, { blocked: busy !== null });
  const heldBox = shared.ref;
  const pageBox = useCallback((el: HTMLDivElement | null) => { pageRef.current = el; heldBox(el); }, [heldBox]);
  // After an Update the offer (and the focused button) is gone: focus moves to the note that says what happened.
  useEffect(() => {
    if (focusNote && note !== null) {
      noteRef.current?.focus();
      setFocusNote(false);
    }
  }, [focusNote, note]);

  const inForce = (s: StarterRule): boolean => rules?.some((r) => r.id === s.id && r.retired !== true) ?? false;
  /**
   * Picking or unpicking a starter decides on a FRESH read, never on this page's copy: a copy adopted or edited
   * elsewhere since the page loaded is shown, not overwritten. Picking a starter the team retired brings their own
   * copy back as it was (F21: never replaced by the starter's defaults).
   */
  const toggle = async (s: StarterRule): Promise<void> => {
    if (busy !== null || rules === null) return;
    const wasOn = inForce(s);
    setBusy(s.id);
    setNote(null);
    try {
      const fresh = (await api.listConformanceRules()).rules;
      const nowOn = fresh.some((r) => r.id === s.id && r.retired !== true);
      if (nowOn !== wasOn) {
        setNote({ tone: 'ok', text: `“${s.title}” changed since this page loaded; here it is as it is now.` });
      } else if (wasOn) {
        await api.retireConformanceRule(s.id);
        setNote({ tone: 'ok', text: `“${s.title}” is no longer in force.` });
      } else {
        const write = starterAdoption(s, fresh);
        if (write !== null) await api.upsertConformanceRule(write);
        const restored = fresh.some((r) => r.id === s.id);
        setNote({ tone: 'ok', text: restored ? `“${s.title}” is in force again, as you had it.` : `“${s.title}” is in force now.` });
        void useFirstRun.getState().markLearnUsed();
      }
      shared.covered();
      await load();
    } catch (e) {
      setNote({ tone: 'fail', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  // (F21, operator Q3) An adopted starter whose text changed is offered the update; nothing is written without the
  // click. The offer is re-derived from a fresh read at the click, so a copy edited meanwhile is never overwritten.
  const update = async (s: StarterRule): Promise<void> => {
    if (busy !== null) return;
    setBusy(s.id);
    setNote(null);
    try {
      const next = starterUpdate(s, (await api.listConformanceRules()).rules);
      if (next === null) {
        setNote({ tone: 'ok', text: `Your “${s.title}” changed since this page loaded, so it was left as it is.` });
      } else {
        await api.upsertConformanceRule(next);
        setNote({ tone: 'ok', text: `“${s.title}” now reads the new starter text.` });
      }
      setFocusNote(true);
      shared.covered();
      await load();
    } catch (e) {
      setNote({ tone: 'fail', text: e instanceof Error ? e.message : String(e) });
      setFocusNote(true);
    } finally {
      setBusy(null);
    }
  };

  if (error !== null) return <StateBanner kind={readErrorKind(error)} what="your rules" error={error instanceof Error ? error.message : String(error)} onRetry={() => void load()} data-testid="learn-rules-error" />;
  if (rules === null) return <Skeleton rows={4} data-testid="learn-rules-loading" />;
  const mine = rulesYouCareAbout(rules);
  const changed = STARTER_RULES.flatMap((s) => {
    const copy = starterUpdate(s, rules) === null ? undefined : rules.find((r) => r.id === s.id && r.retired !== true);
    return copy === undefined ? [] : [{ s, yours: copy.statement }];
  });

  return (
    <div data-testid="learn-rules" ref={pageBox}>
      <WaitingUpdate update={shared} />
      <p className="wk-learn-hero"><b>Pick the rules you care about.</b> Each starter is a real steering rule; picking it puts it in force for every helper. Then test them in Evaluate.</p>
      <div className="wk-learn-starters" role="group" aria-label="Starter rules">
        {STARTER_RULES.map((s) => {
          const on = inForce(s);
          return (
            <button key={s.id} type="button" className="wk-learn-tile" aria-pressed={on} data-testid="learn-starter" data-starter={s.id}
              disabled={busy !== null} onClick={() => void toggle(s)}>
              <span className="wk-learn-tick" aria-hidden><Check size={12} strokeWidth={3} /></span>
              <b>{s.title}</b>
              <span>{s.line}</span>
              <span className="wk-learn-pill">{STEERING_TYPE_LABELS[s.type]}</span>
            </button>
          );
        })}
      </div>
      {changed.map(({ s, yours }) => (
        <section key={s.id} className="wk-learn-changed" aria-label={`This starter changed: ${s.title}`} data-testid="learn-starter-changed" data-starter={s.id}>
          <div className="wk-learn-changed-t">
            <h2>This starter changed: {s.title}</h2>
            {s.changed !== undefined && <span>{s.changed}</span>}
            <dl className="wk-learn-changed-dl">
              <dt>Yours</dt><dd data-testid="learn-starter-yours">{yours}</dd>
              <dt>Now</dt><dd data-testid="learn-starter-now">{s.statement}</dd>
              {s.criteria !== undefined && <><dt>Adds</dt><dd data-testid="learn-starter-criteria">{s.criteria}</dd></>}
            </dl>
          </div>
          <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="learn-starter-update" disabled={busy !== null}
            aria-label={`Update ${s.title}`} onClick={() => void update(s)}>Update</button>
        </section>
      ))}
      {note !== null && <p ref={noteRef} tabIndex={-1} className={`wk-learn-quiet${note.tone === 'fail' ? ' wk-learn-bad' : ''}`} role="status" data-testid="learn-rules-note">{note.text}</p>}
      <div className="wk-learn-res-head">
        <h2 className="wk-learn-h2">In force for you <span className="wk-learn-quiet" data-testid="learn-rules-count">· {mine.length}</span></h2>
        <div className="wk-learn-row">
          <button ref={toggleRef} type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="learn-rules-chat"
            onClick={showingAuthor ? closeAuthor : openAuthor} aria-expanded={showingAuthor}>Draft rules</button>
          <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="learn-rules-import" onClick={() => setImporting(true)}>Import a doc…</button>
          <a href={DESK_VIEW_PATH.evaluate} className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="learn-rules-evaluate" onClick={(e) => { e.preventDefault(); navigate(DESK_VIEW_PATH.evaluate); }}>Test these in Evaluate</a>
        </div>
      </div>
      {author !== 'idle' && (
        <div ref={authorRef} className="wk-learn-chat" data-testid="learn-rules-author" hidden={!showingAuthor} data-page-chat-skip
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.stopPropagation();
            closeAuthor();
          }}>
          <AuthorPanel type="development" navigate={navigate} onClose={closeAuthor} onStarted={() => { started.current = true; }}
            onAuthored={() => { void load(); void useFirstRun.getState().markLearnUsed(); }} />
        </div>
      )}
      {mine.length === 0 ? (
        <p className="wk-learn-quiet" data-testid="learn-rules-empty">None yet. Pick a starter above, draft your own rules, or learn them from your team’s docs in Style.</p>
      ) : (
        <ul className="wk-learn-rules" data-testid="learn-rules-list">
          {mine.map((r) => (
            <li key={r.id} className="wk-learn-rule" data-testid="learn-rule" data-rule-id={r.id}>
              <span className="wk-learn-dot" aria-hidden />
              <span>
                <span className="wk-learn-rule-t">{r.statement}</span>
                <span className="wk-learn-rule-s">{STEERING_TYPE_LABELS[steeringTypeOf(r)]} · {originWords(r)}</span>
              </span>
              <a className="wk-link wk-learn-small" href={rulePath(r.id)} onClick={(e) => { e.preventDefault(); navigate(rulePath(r.id)); }}>Open</a>
            </li>
          ))}
        </ul>
      )}
      {importing && <ImportDialog defaultType="development" background={pageRef} onClose={() => setImporting(false)} onImported={() => { void load(); void useFirstRun.getState().markLearnUsed(); }} />}
    </div>
  );
}

function originWords(r: ConformanceRule): string {
  if (r.provenance.ref === 'learn:starter') return 'a starter you picked';
  if (r.provenance.source === 'chat') return 'drafted with chat, approved by you';
  return 'added by you';
}
