import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useConnectionStore } from '../store/connection.js';
import { useAuthGate } from '../api/authToken.js';

/**
 * The lost-connection banner (crew#551). Studio is served by the wicked-crew daemon, so
 * when the socket drops the most likely cause is that the daemon is gone (a reboot, a
 * crash), and the only fix is on the operator's machine. The banner names that fix in
 * the same words `wicked-crew status` prints, and stays up until the socket reconnects
 * (useEventStream retries every 3 s). Nothing renders while connecting or connected:
 * the health rail's pill already reports those.
 */
export const START_DAEMON_COMMAND = 'wicked-crew serve';
export const INSTALL_SERVICE_COMMAND = 'wicked-crew serve --install-service';

/** How often the banner asks `/health` while the socket is down (the socket's own retry pace); no answer by then is none. */
const HEALTH_CHECK_MS = 3000;

export function ConnectionStatus(): React.ReactElement | null {
  const status = useConnectionStore((s) => s.status);
  // Team mode: while the token screen is up the daemon IS answering (it asked for a token), so "start the daemon" is wrong.
  const needsToken = useAuthGate((s) => s.needsToken);
  const lost = status === 'disconnected' && !needsToken;
  // Only an answer asked for after the socket dropped says the daemon is up; until one lands the banner names the fix.
  const [answering, setAnswering] = useState(false);
  useEffect(() => {
    if (!lost) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
      const ok = await Promise.race([
        Promise.resolve().then(() => api.getHealth()).then(() => true, () => false),
        new Promise<boolean>((resolve) => { setTimeout(() => resolve(false), HEALTH_CHECK_MS); }),
      ]);
      if (!live) return;
      setAnswering(ok);
      timer = setTimeout(() => void ask(), HEALTH_CHECK_MS);
    };
    void ask();
    return () => { live = false; clearTimeout(timer); setAnswering(false); };
  }, [lost]);
  if (status !== 'disconnected' || needsToken) return null;

  return (
    <div
      data-testid="connection-status"
      aria-label={status}
      role="alert"
      style={{
        position: 'fixed',
        top: 'var(--space-3)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 50,
        maxWidth: 'min(720px, calc(100vw - 32px))',
        padding: 'var(--space-2) var(--space-4)',
        borderRadius: 6,
        border: '1px solid var(--status-fail)',
        background: 'var(--surface-card)',
        color: 'var(--status-fail)',
        fontSize: 'var(--text-xs)',
        lineHeight: 1.5,
        boxShadow: 'var(--shadow-overlay)',
      }}
    >
      {answering ? <>Live updates paused. Studio is reconnecting. Saved job details may be out of date.</> : <>
      <strong>Lost the connection to the wicked-crew daemon</strong> — reconnecting.{' '}
      <span data-testid="connection-remedy">
        If it is not running, start it with <code>{START_DAEMON_COMMAND}</code> (or at every login:{' '}
        <code>{INSTALL_SERVICE_COMMAND}</code>); <code>wicked-crew status</code> says which.
      </span>
      </>}
    </div>
  );
}
