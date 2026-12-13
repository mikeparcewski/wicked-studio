import { useId, useState } from 'react';
import { apiBase } from '../api/client.js';
import { clearAuthToken, setAuthToken, useAuthGate } from '../api/authToken.js';

/**
 * Team mode sign-in: shown when the daemon asks for a bearer token (it answered 401 with `WWW-Authenticate: Bearer`).
 * The token goes into this tab's memory (`authToken.ts`) and onto requests to the daemon, nowhere else: no storage, no
 * URL, no log. The field is a real password field in a real form, so the browser's password manager can fill it.
 */
export function TokenGate(): React.ReactElement | null {
  const { needsToken, expired } = useAuthGate();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const titleId = useId();
  if (!needsToken) return null;

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (value.trim() === '' || busy) return;
    setBusy(true);
    setNote(null);
    setAuthToken(value);
    try {
      // Any authenticated read answers 200 for a good token; `/health` is the cheapest.
      const res = await fetch(`${apiBase()}/health`);
      if (res.ok) {
        setValue('');
        useAuthGate.setState((s) => ({ needsToken: false, expired: false, epoch: s.epoch + 1 }));
        return;
      }
      clearAuthToken();
      // The fetch wrapper marks a refused token as expired; here it is a first try, not a signed-out session.
      useAuthGate.setState({ needsToken: true, expired: false });
      setNote(res.status === 401 ? 'That token was not accepted. Check it and try again.' : `The daemon answered ${res.status}. Try again in a moment.`);
    } catch {
      clearAuthToken();
      setNote('The daemon did not answer. Check that it is running, then try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wk-agents-scrim" data-testid="token-gate-scrim">
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="token-gate" className="wk-agents-modal" onSubmit={(e) => { void submit(e); }}>
        <div className="wk-agents-modal-head"><h2 id={titleId} className="wk-agents-modal-title">Sign in to this daemon</h2></div>
        <div className="wk-agents-modal-body">
          <p data-testid="token-gate-line" role="status">
            {expired ? 'Your token was refused, so you have been signed out. Enter a current one.' : 'This daemon needs an access token (team mode). Ask whoever runs it for yours.'}
          </p>
          <label htmlFor={`${titleId}-t`}>Access token</label>
          <input
            id={`${titleId}-t`} data-testid="token-gate-input" type="password" name="token" autoComplete="current-password"
            className="wk-field" autoFocus spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby={note !== null ? `${titleId}-n` : undefined}
          />
          {note !== null && <p id={`${titleId}-n`} data-testid="token-gate-note" role="alert">{note}</p>}
          <button type="submit" data-testid="token-gate-submit" className="wk-btn wk-btn--primary" disabled={busy || value.trim() === ''}>{busy ? 'Checking…' : 'Sign in'}</button>
          <span className="wk-agents-safe">The token stays in this browser tab only and goes only to this daemon. Closing the tab forgets it.</span>
        </div>
      </form>
    </div>
  );
}

/** The app, remounted when a token is accepted (so every page reads again), with the sign-in over it when asked for. */
export function AuthBoundary({ children }: { children: React.ReactNode }): React.ReactElement {
  const epoch = useAuthGate((s) => s.epoch);
  return <><div key={epoch} style={{ display: 'contents' }}>{children}</div><TokenGate /></>;
}
