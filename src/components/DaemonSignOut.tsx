import { useState } from 'react';
import { apiBase } from '../api/client.js';
import { hasAuthToken, signOut } from '../api/authToken.js';

/**
 * Team mode: the access token this tab holds (`api/authToken.ts`) can be put down on a shared computer. Shown only while a
 * token is held, so a local daemon with no auth never sees it. Signing out forgets the token and asks the daemon for a
 * read, which answers 401 and opens the sign-in screen again.
 */
export function DaemonSignOut(): React.ReactElement | null {
  const [done, setDone] = useState(false);
  if (!hasAuthToken() && !done) return null;
  return (
    <section data-testid="daemon-signout" className="wk-card">
      <h3>Daemon access</h3>
      <p className="wk-field-note">You are signed in to this daemon with an access token. It is kept in this browser tab only; sign out to forget it now.</p>
      <button
        type="button" data-testid="daemon-signout-button" className="wk-btn wk-btn--secondary"
        onClick={() => { signOut(); setDone(true); void fetch(`${apiBase()}/health`).catch(() => undefined); }}
      >Sign out of this daemon</button>
    </section>
  );
}
