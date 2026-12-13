import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiBase } from '../api/client.js';
import { clearAuthToken, setAuthToken, signedIn, useAuthGate } from '../api/authToken.js';
import { holdInert } from './agents/inertHold.js';
import { useLayerStore } from '../store/layers.js';

/** How long a token check may take before the form is released to try again. */
export const VERIFY_TIMEOUT_MS = 10_000;

/**
 * Team mode sign-in: shown when the daemon asks for a bearer token (it answered 401 with `WWW-Authenticate: Bearer`).
 * The token goes into this tab's memory (`authToken.ts`) and onto requests to the daemon, nowhere else: no storage, no
 * URL, no log. The field is an UNCONTROLLED password field in a real form (a controlled one is mirrored into the DOM's
 * `value` attribute, where a page script or a selector could read it): the token is read once on submit and the field is
 * cleared at once. A password manager can still fill it.
 *
 * It is a true modal, outside the app root: the app is inert while it is up (even when another dialog already held it
 * inert), Tab stays in it, and it owns Escape like every layer.
 */
export function TokenGate(): React.ReactElement | null {
  const { needsToken, expired } = useAuthGate();
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const titleId = useId();
  const field = useRef<HTMLInputElement | null>(null);
  const dialog = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!needsToken) return;
    const { pushModal, popModal } = useLayerStore.getState();
    const id = pushModal();
    const release = holdInert(document.getElementById('root'));
    field.current?.focus();
    return () => { release(); popModal(id); };
  }, [needsToken]);

  const trapTab = useCallback((e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || dialog.current === null) return;
    const f = [...dialog.current.querySelectorAll<HTMLElement>('input, button:not([disabled])')];
    const first = f[0], last = f[f.length - 1];
    if (first === undefined || last === undefined) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, []);

  if (!needsToken) return null;

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const input = field.current;
    const value = input?.value.trim() ?? '';
    if (input !== null) input.value = '';
    setFilled(false);
    if (value === '' || busy) return;
    setBusy(true);
    setNote(null);
    setAuthToken(value);
    try {
      // Any authenticated read answers 200 for a good token; `/health` is the cheapest. Bounded, so a stalled daemon
      // releases the form instead of leaving it busy.
      const res = await fetch(`${apiBase()}/health`, { signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });
      if (res.ok) {
        signedIn();
        return;
      }
      clearAuthToken();
      // The fetch wrapper marks a refused token as expired; here it is a first try, not a signed-out session.
      useAuthGate.setState({ needsToken: true, expired: false });
      setNote(res.status === 401 ? 'That token was not accepted. Check it and try again.' : `The daemon answered ${res.status}. Try again in a moment.`);
    } catch {
      clearAuthToken();
      useAuthGate.setState({ needsToken: true, expired: false });
      setNote('The daemon did not answer in time. Check that it is running, then try again.');
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  };

  return createPortal(
    <div className="wk-agents-scrim" data-testid="token-gate-scrim" style={{ zIndex: 200 }}>
      <form ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="token-gate" className="wk-agents-modal" onKeyDown={trapTab} onSubmit={(ev) => { void submit(ev); }}>
        <div className="wk-agents-modal-head"><h2 id={titleId} className="wk-agents-modal-title">Sign in to this daemon</h2></div>
        <div className="wk-agents-modal-body">
          <p data-testid="token-gate-line" role="status">
            {expired ? 'Your token was refused, so you have been signed out. Enter a current one.' : 'This daemon needs an access token (team mode). Ask whoever runs it for yours.'}
          </p>
          <label htmlFor={`${titleId}-t`}>Access token</label>
          <input
            ref={field} id={`${titleId}-t`} data-testid="token-gate-input" type="password" name="token" autoComplete="current-password"
            className="wk-field" autoFocus spellCheck={false} onInput={(ev) => setFilled(ev.currentTarget.value.trim() !== '')} aria-describedby={note !== null ? `${titleId}-n` : undefined}
          />
          {note !== null && <p id={`${titleId}-n`} data-testid="token-gate-note" role="alert">{note}</p>}
          <button type="submit" data-testid="token-gate-submit" className="wk-btn wk-btn--primary" disabled={busy || !filled}>{busy ? 'Checking…' : 'Sign in'}</button>
          <span className="wk-agents-safe">The token stays in this browser tab only and goes only to this daemon. Closing the tab forgets it.</span>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** The app, remounted when a token is accepted (so every page reads again), with the sign-in over it when asked for. */
export function AuthBoundary({ children }: { children: React.ReactNode }): React.ReactElement {
  const epoch = useAuthGate((s) => s.epoch);
  return <><div key={epoch} style={{ display: 'contents' }}>{children}</div><TokenGate /></>;
}
