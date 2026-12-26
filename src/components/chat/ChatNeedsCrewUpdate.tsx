import { useState } from 'react';
import { WORKSPACE_OVERVIEW } from '../../board/navModel.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useCapabilities } from '../../store/capabilities.js';

/**
 * What stands in the chat's place when it cannot open. `update`: Crew answered and lacks what the chat needs, so one
 * plain sentence says so. `unread`: Studio could not read Crew, so nothing is known about it and the read can be retried.
 * The Desk and the jobs keep working in both.
 */
export function ChatNeedsCrewUpdate({ state, navigate, compact = false }: {
  state: 'update' | 'unread'; navigate: Navigate; compact?: boolean;
}): React.ReactElement {
  const [trying, setTrying] = useState(false);
  const retry = (): void => {
    setTrying(true);
    // `load` keeps the first answer; a failed read is not an answer, so it is dropped before asking again.
    useCapabilities.setState({ loaded: false });
    void useCapabilities.getState().load().catch(() => undefined).finally(() => setTrying(false));
  };
  return (
    <section className="wk-chatws-unavailable" data-testid="chatws-unavailable" data-state={state} data-compact={compact || undefined} aria-label="Chat">
      <p role="status">{state === 'update' ? 'Update wicked-crew to use chat.' : 'Studio could not read Crew, so chat cannot open yet.'}</p>
      <div className="wk-chatws-unavailable-acts">
        {state === 'unread' && <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="chatws-retry"
          disabled={trying} onClick={retry}>{trying ? 'Trying…' : 'Try again'}</button>}
        <a className="wk-link" data-testid="chatws-open-desk" href={WORKSPACE_OVERVIEW} onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          event.preventDefault();
          navigate(WORKSPACE_OVERVIEW);
        }}>Open the Desk</a>
      </div>
    </section>
  );
}
