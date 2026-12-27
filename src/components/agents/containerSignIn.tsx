import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api/client.js';
import { ApiError } from '../../api/errors.js';
import type { RosterSeat, SeatContainerLoginOutcome } from '../../api/types.js';
import { seatLabel } from '../../board/seatNames.js';
import { getCachedRoster } from '../../store/rosterCache.js';
import { isShortcutsPaletteOpen } from '../../hooks/useGlobalShortcuts.js';
import { useLayerStore } from '../../store/layers.js';
import { isMacPlatform, selectWords } from '../../board/terminalLinks.js';
import { Terminal } from '../Terminal.js';
import { AgentLoginProvider, GOOGLE_AI_STUDIO_KEY_URL, SignInNotCompleted } from './agentLogin.js';
import { holdInert, useLoginCover } from './inertHold.js';

/**
 * Helper sign-in through crew's container-login endpoint. Crew may open the helper on this
 * computer or in a container. Studio shows the returned terminal and reads the recorded outcome.
 * A user closing the window cancels with DELETE after any opening POST has answered; terminal
 * exit and a completed outcome finish without cancellation. The helper's modal then rechecks
 * the roster. Helpers without `sign_in: 'container'` retain the copy-command steps.
 */

/** How long studio waits for crew's ingest once the login terminal closed (crew bounds an ingest at 30 s). */
export const OUTCOME_WAIT_MS = 45_000;
const OUTCOME_POLL_MS = 1_000;
/** One outcome read's own bound (a local GET answers in milliseconds). */
const READ_TIMEOUT_MS = 10_000;

export const offersContainer = (seat: RosterSeat): boolean => seat.sign_in === 'container';

/**
 * Wait for crew to record the sign-in's ingest (404 = not yet); `null` when it did not answer in time.
 * The deadline also aborts a read in flight (codex r1: a stalled read must not hold the agent's lock).
 */
export async function waitForOutcome(key: string, waitMs = OUTCOME_WAIT_MS, pollMs = OUTCOME_POLL_MS, stop?: AbortSignal): Promise<SeatContainerLoginOutcome | null> {
  const until = Date.now() + waitMs;
  // A function, not a narrowed property read: `stop` can abort while a read is awaited.
  const stopped = (): boolean => stop?.aborted === true;
  for (;;) {
    const left = until - Date.now();
    if (left <= 0 || stopped()) return null;
    const abort = new AbortController();
    const onStop = (): void => abort.abort();
    stop?.addEventListener('abort', onStop);
    // Every read is bounded (codex r3: a stalled read must not stall an unbounded watch); the next one retries.
    const timer = setTimeout(() => abort.abort(), Math.min(left, READ_TIMEOUT_MS));
    try {
      return await api.seatContainerLoginOutcome(key, abort.signal);
    } catch {
      // 404 until the ingest lands; any other failure is retried the same way until the deadline.
    } finally {
      clearTimeout(timer);
      stop?.removeEventListener('abort', onStop);
    }
    if (Date.now() + pollMs >= until || stopped()) return null;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

/**
 * How a sign-in in the terminal is finished, per agent (crew-0182). Pi stays open after `/login`, so the person ends it:
 * quitting pi or closing this window both keep what it saved (crew ingests it on close). codex and opencode end by
 * themselves. A container sign-in (claude, copilot) ends when its own steps finish.
 */
export function loginFinishLine(key: string, name: string, onHost: boolean): string {
  if (key === 'pi') return 'Type /login and press Enter. Choose “Sign in with an account”, then OpenAI Codex, Anthropic or GitHub Copilot (type a name to find it), and finish in your browser. Signed in? Quit pi (ctrl+d) or close this window to save it.';
  if (key === 'opencode') return `Type openai and press Enter, then choose “Codex browser (legacy)”, not “Sign in with ChatGPT”: that one doesn’t work here yet. GitHub Copilot or an API key works too. This closes by itself when ${name} is done, and studio checks the sign-in.`;
  if (key === 'agy' && onHost) return 'Open the Google sign-in link. Paste the authorization code into this terminal and press Enter.';
  if (onHost) return `Follow ${name}’s sign-in steps in this terminal. It closes by itself when ${name} is done, and studio checks the sign-in. Closing it early keeps a sign-in that already finished.`;
  return `Follow ${name}’s sign-in steps in this terminal. When it finishes, this closes and studio checks the sign-in (up to a minute).`;
}

/** While a login terminal is open, how often studio asks whether crew already ingested it (its exit can be missed). */
export const WATCH_POLL_MS = 2_000;

interface Session {
  /** Unique per sign-in: every terminal callback is bound to its own session (codex r1). */
  id: number;
  key: string;
  name: string;
  onHost: boolean;
  googleOAuth?: boolean;
  /** The login container's terminal opened (its POST answered). */
  opened: boolean;
  /** Settled: the terminal closed or failed to open; later events are ignored. */
  done: boolean;
  /** Ends the open-terminal watch for crew's outcome. */
  watch: AbortController;
  /** The container-login POST, once sent (a window closed before it answered waits for it, codex r4). */
  pending: Promise<unknown> | null;
  /** The modal's waiting state: the window closed and crew is checking the sign-in (its ingest). */
  onChecking: (() => void) | undefined;
  resolve: () => void;
  reject: (err: unknown) => void;
}

// (wicked-core#2202, codex r1) Inputs too: the host sign-in's address field must be reachable by Tab inside the trap.
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href], summary, textarea, [tabindex]:not([tabindex="-1"])';

/** What the sign-in link's Copy button says it did (a refused copy leaves the link selected for the keyboard). */
export function linkCopyNote(ok: boolean, mac = isMacPlatform()): string {
  return ok
    ? 'Copied. Paste it into your browser’s address bar.'
    : `Your browser didn’t allow the copy. The link is selected: press ${mac ? '⌘C' : 'Ctrl+C'} to copy it.`;
}

/**
 * (studio#1362) The newest sign-in link the helper printed, outside its terminal: the helper can hold the terminal's
 * mouse, so there a click or drag may never reach the link. Here it is a real link (a click opens it in a new tab, a
 * drag carries it to the address bar), its text can be selected, and Copy link puts it on the clipboard.
 */
export function SignInLink({ url, label = 'Sign-in link' }: { url: string; label?: string }): React.ReactElement | null {
  /** The last copy's answer, for the link it copied (a note for another link is never shown). */
  const [note, setNote] = useState<{ ok: boolean; url: string } | null>(null);
  const anchor = useRef<HTMLAnchorElement | null>(null);
  /** Each copy press, and each new link, is a new request: only the newest one's answer is said (codex r1). */
  const seq = useRef(0);
  useLayoutEffect(() => { seq.current += 1; return () => { seq.current += 1; }; }, [url]);
  // Only a web address is ever a link here (the terminal's reader finds http(s) only; this holds it at the anchor too).
  if (!/^https?:\/\//iu.test(url)) return null;
  const copy = (): void => {
    const mine = ++seq.current;
    const asked = url;
    const done = (ok: boolean): void => {
      // The answer is for the link on screen now, or it is dropped: checked on the drawn link itself, so it holds
      // even before React's effects run after a newer link is drawn (codex delta on studio#1362).
      const el = anchor.current;
      if (seq.current !== mine || el === null || el.getAttribute('href') !== asked) return;
      setNote({ ok, url: asked });
      // A refused copy focuses and selects the link, so the keyboard's copy takes it (not the terminal's).
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (!ok && sel !== null) {
        el.focus();
        const r = document.createRange(); r.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(r);
      }
    };
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (clip === undefined || typeof clip.writeText !== 'function') done(false);
    else clip.writeText(asked).then(() => done(true), () => done(false));
  };
  const shown = note !== null && note.url === url ? note : null;
  return (
    <div className="wk-agents-link" data-testid="agents-login-link">
      <span className="wk-agents-h" id="agents-login-link-label">{label}</span>
      <div className="wk-agents-link-row">
        <a ref={anchor} href={url} target="_blank" rel="noopener noreferrer" data-testid="agents-login-link-url" aria-describedby="agents-login-link-label" className="wk-agents-link-url">{url}</a>
        <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm wk-agents-link-copy" data-testid="agents-login-link-copy" onClick={copy}>Copy link</button>
      </div>
      {shown !== null && <span role="status" data-testid="agents-login-link-note" className={shown.ok ? 'wk-agents-safe' : 'wk-agents-safe wk-agents-link-note--fail'}>{linkCopyNote(shown.ok)}</span>}
    </div>
  );
}

/** What studio says after a pasted address was sent, or why it was not. */
export function callbackPasteNote(name: string, err?: unknown): { ok: boolean; text: string } {
  if (err === undefined) return { ok: true, text: `Sent to ${name}’s sign-in. Watch its terminal: it finishes there.` };
  // An older crew has no such route (404 with no seat words): say so rather than a bare refusal.
  if (err instanceof ApiError && err.status === 404 && !/sign-in/i.test(err.wire)) return { ok: false, text: 'This daemon cannot take a pasted address yet. Update wicked-crew, or open studio on the daemon’s own computer.' };
  return { ok: false, text: err instanceof Error ? err.message : String(err) };
}

/**
 * (wicked-core#2202) A HOST sign-in's browser login ends on a localhost address (codex, pi, opencode) that loads only
 * on the daemon's own computer. When studio runs elsewhere, that page fails to load; pasting its address here sends
 * it to the sign-in on the daemon host. The field clears once sent: the address holds a one-time code.
 */
export function CallbackPaste({ cli, name }: { cli: string; name: string }): React.ReactElement {
  const id = useId();
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Bumped by every edit (codex r1): an earlier send's answer never annotates an address typed after it.
  const draft = useRef(0);
  const send = (e: React.FormEvent): void => {
    e.preventDefault();
    const url = value.trim();
    if (url === '' || sending) return;
    setSending(true);
    setNote(null);
    setValue('');
    const mine = ++draft.current;
    api.seatLoginCallback(cli, url).then(
      () => { if (draft.current === mine) setNote(callbackPasteNote(name)); },
      (err: unknown) => { if (draft.current === mine) setNote(callbackPasteNote(name, err)); },
    ).finally(() => setSending(false));
  };
  return (
    <form className="wk-agents-link wk-agents-callback" data-testid="agents-login-callback" onSubmit={send}>
      <label className="wk-agents-h" htmlFor={id}>Browser page didn’t load? Paste its address here</label>
      <span className="wk-agents-safe" id={`${id}-hint`}>{`After you sign in, your browser goes to a localhost page. If studio runs on another computer than ${name}’s sign-in, that page fails to load: copy its whole address from the address bar and send it here.`}</span>
      <div className="wk-agents-link-row">
        <input id={id} className="wk-field wk-agents-callback-input" data-testid="agents-login-callback-url" type="text" inputMode="url" autoComplete="off" spellCheck={false}
          placeholder="http://localhost:1455/auth/callback?code=…" aria-describedby={`${id}-hint`} value={value} onChange={(e) => { draft.current += 1; setValue(e.target.value); setNote(null); }} />
        <button type="submit" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="agents-login-callback-send" disabled={sending || value.trim() === ''}>{sending ? 'Sending…' : 'Send'}</button>
      </div>
      {note !== null && <span role="status" data-testid="agents-login-callback-note" className={note.ok ? 'wk-agents-safe' : 'wk-agents-safe wk-agents-link-note--fail'}>{note.text}</span>}
    </form>
  );
}

/** The login container's terminal, over the agent's modal (Escape closes it first, like every later layer). */
function LoginTerminal({ session, open, onOpenError, onClosed, onExit }: {
  session: Session;
  open: (cols: number, rows: number) => Promise<{ id: string }>;
  onOpenError: (err: unknown) => void;
  onClosed: () => void;
  onExit: () => void;
}): React.ReactElement {
  const titleId = useId();
  const tabHintId = `${titleId}-tab-hint`;
  const dialog = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClosed);
  closeRef.current = onClosed;
  // Escape closes THIS window first, always (codex r6): it is the top layer even when an agent modal mounted
  // after it (Back, then Forward), so it claims the press before that modal's own listener sees it.
  useEffect(() => {
    const { pushModal, popModal } = useLayerStore.getState();
    const id = pushModal();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || useLayerStore.getState().shortcutOverlayOpen || isShortcutsPaletteOpen()) return;
      e.stopImmediatePropagation();
      closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); popModal(id); };
  }, []);
  // A real modal (codex r1): every other agents layer beneath is inert while it is open, focus starts in
  // it, Tab stays in it, and focus goes back where it was when it closes.
  useEffect(() => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The app root too (codex r5): if the agent's modal goes away beneath (Back), the page stays inert. Agent
    // modals beneath hold themselves inert while the cover is up (AgentModal, codex r6).
    const release = holdInert(document.getElementById('root'));
    useLoginCover.getState().set(true);
    dialog.current?.focus();
    return () => {
      // An agent modal beneath restores focus itself once it is no longer inert (codex r7); anywhere else,
      // focus goes straight back.
      const beneath = back?.closest('.wk-agents-scrim') ?? null;
      useLoginCover.getState().set(false, back);
      release();
      if (beneath === null && back?.isConnected === true && !back.matches(':disabled')) back.focus();
    };
  }, []);
  const trapTab = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || dialog.current === null) return;
    const f = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (f.length === 0) return;
    const first = f[0]!, last = f[f.length - 1]!;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const { key, name, opened, onHost, googleOAuth } = session;
  const geminiKeyLogin = key === 'agy' && !onHost && googleOAuth !== true;
  // (studio#1362) The newest sign-in link the helper printed; kept when its screen moves on (the person may still need it),
  // dropped when the person stops that step to start again or choose another way (`null`).
  const [link, setLink] = useState<string | null>(null);
  const onLinks = useCallback((urls: readonly string[] | null): void => {
    const newest = urls === null ? null : urls[urls.length - 1];
    if (newest !== undefined) setLink(newest);
  }, []);
  return createPortal(
    <div className="wk-agents-scrim wk-agents-scrim--login" data-testid="agents-login-scrim">
      <div ref={dialog} tabIndex={-1} onKeyDown={trapTab} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={tabHintId} data-testid="agents-login" data-agent={key} data-state={opened ? 'open' : 'opening'} className="wk-agents-modal wk-agents-modal--login">
        <div className="wk-agents-modal-head">
          <h2 id={titleId} className="wk-agents-modal-title">{`Sign in to ${name}`}</h2>
          <button type="button" data-testid="agents-login-close" aria-label="Close the sign-in" title="Close" onClick={onClosed} className="wk-btn wk-btn--secondary wk-btn--icon wk-agents-close">✕</button>
        </div>
        <div className="wk-agents-modal-body">
          <p data-testid="agents-login-line" role="status">
            {opened
              ? geminiKeyLogin
                ? 'Wait until the terminal says “paste the key here (it is not shown)”. Then paste your Gemini API key and press Enter.'
                : loginFinishLine(key, name, onHost || googleOAuth === true)
              : onHost ? `Opening ${name}’s own sign-in on this computer…` : `Opening ${name}’s sign-in… The first sign-in can take a few minutes while it is prepared.`}
          </p>
          {/* (studio#1362) A helper's sign-in can keep the mouse for itself: say how to open its link and copy from it. */}
          {geminiKeyLogin && <SignInLink url={GOOGLE_AI_STUDIO_KEY_URL} label="Google sign-in for AI Studio" />}
          {opened && !geminiKeyLogin && <p data-testid="agents-login-copy" className="wk-agents-safe">{link !== null
            ? `Open the sign-in link below, or press Copy link and paste it into your browser. ${selectWords()}`
            : `Click a sign-in link in the terminal to open it in a new tab. ${selectWords()}`}</p>}
          {opened && !geminiKeyLogin && link !== null && <SignInLink url={link} />}
          <p id={tabHintId} className="wk-agents-safe">Press Tab or Shift+Tab to move between the terminal and the sign-in controls.</p>
          <Terminal cwd="." open={open} onOpenError={onOpenError} onExit={onExit} onLinks={onLinks} tabNavigates />
          {opened && onHost && key !== 'agy' && <CallbackPaste cli={key} name={name} />}
          <span className="wk-agents-safe">{geminiKeyLogin ? 'Your key stays hidden as you paste it. Studio checks the helper after the terminal closes.' : <>{onHost ? `Studio opens ${name}’s own sign-in on this computer.` : `Studio opens ${name}’s sign-in; follow its steps there.`} Studio never shows your password or token. {key === 'claude' && 'For Claude, paste the code your browser shows into Claude’s prompt. The sign-in reads the token Claude prints and asks you to paste it without echo only if needed.'}</>}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Wrap the app: the Agents tab's sign-in hooks for container seats, and the host of their login terminal. */
export function ContainerSignInProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [session, setSession] = useState<Session | null>(null);
  /** The one open session, read synchronously (the terminal's callbacks outlive renders). */
  const live = useRef<Session | null>(null);
  const seq = useRef(0);
  const show = (s: Session | null): void => { live.current = s; setSession(s === null ? null : { ...s }); };

  const signIn = useCallback((key: string, onChecking?: () => void, displayedSeat?: RosterSeat): Promise<void> => {
    // One login terminal at a time (crew holds one sign-in per seat; studio shows one window).
    if (live.current !== null) return Promise.reject(new Error(`finish the ${live.current.name} sign-in first`));
    const seat = displayedSeat?.key === key ? displayedSeat : getCachedRoster()?.find((s) => s.key === key);
    const name = seat !== undefined ? seatLabel(seat) : key;
    return new Promise<void>((resolve, reject) => { show({ id: ++seq.current, key, name, onHost: seat?.['sign_in_on'] === 'host', googleOAuth: seat?.['sign_in_method'] === 'google_oauth', opened: false, done: false, watch: new AbortController(), pending: null, onChecking, resolve, reject }); });
  }, []);

  const signOut = useCallback(async (key: string): Promise<void> => { await api.seatContainerLogout(key); }, []);

  /** This session's callbacks: a late answer for an older, settled session touches nothing (codex r1). */
  const bound = (s: Session): { open: (cols: number, rows: number) => Promise<{ id: string }>; closed: (cancel?: boolean) => void; openError: (err: unknown) => void } => {
    const mine = (): boolean => live.current === s && !s.done;
    const closed = (cancel = false): void => {
      if (!mine()) return;
      s.done = true;
      s.watch.abort();
      show(null);
      // Closing during the opening POST hides the window immediately, but keeps this helper held
      // until that POST answers. Only then can DELETE close the sign-in it opened.
      const settled = s.opened ? Promise.resolve(true) : (s.pending ?? Promise.reject(new Error('never sent'))).then(() => true, () => false);
      // Success only when crew's ingest says so: a refused ingest (nothing pasted, a bad token) rejects with crew's
      // reason, so the modal shows it rather than a re-check that reads like the sign-in worked. No answer in time
      // hands back to the re-check, which reads the broker either way.
      // While it waits, the modal says crew is checking the sign-in (the operator has nothing more to do).
      void settled.then(async (o) => {
        if (!o) return null;
        if (cancel) {
          try { await api.closeSeatContainerLogin(s.key); }
          catch (error) {
            if (!(error instanceof ApiError) || error.status !== 404 && error.status !== 405) {
              throw new SignInNotCompleted('Studio couldn’t close the sign-in. Try again in a minute.');
            }
          }
        }
        s.onChecking?.();
        return waitForOutcome(s.key);
      }).then((outcome) => {
        if (outcome !== null && !outcome.ok) s.reject(new SignInNotCompleted(outcome.error?.trim() || 'the sign-in did not finish'));
        else s.resolve();
      }, (error: unknown) => s.reject(error));
    };
    const opened = (): void => {
      if (!mine()) return;
      s.opened = true;
      show(s);
      // crew can record the outcome without this socket ever closing (codex r2: a PTY that exits before the
      // terminal socket registers is never routed to it), so an outcome alone also ends the session.
      void waitForOutcome(s.key, Number.POSITIVE_INFINITY, WATCH_POLL_MS, s.watch.signal).then((o) => { if (o !== null) closed(); });
    };
    return {
      open: (cols, rows) => {
        const post = api.seatContainerLogin(s.key, { cols, rows });
        s.pending = post;
        return post.then((r) => { opened(); return { id: r.terminalId }; });
      },
      // The terminal closed (its PTY exited, its socket dropped, or the user closed it): wait for crew's
      // ingest, then hand back.
      closed,
      openError: (err) => { if (!mine()) return; s.done = true; s.watch.abort(); show(null); s.reject(err); },
    };
  };
  const current = session === null || live.current === null || live.current.id !== session.id ? null : live.current;
  const on = current === null ? null : bound(current);
  return (
    <AgentLoginProvider hooks={{ signIn, signOut, offers: offersContainer }}>
      {children}
      {session !== null && on !== null && (
        <LoginTerminal key={session.id} session={session} open={on.open} onOpenError={on.openError} onClosed={() => on.closed(true)} onExit={() => on.closed()} />
      )}
    </AgentLoginProvider>
  );
}
