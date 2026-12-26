import { useEffect, useRef } from 'react';
import {
  RECOVERY_KEEP, recoveryContinueHint, recoveryContinueLabel, recoveryDetail, recoveryHeadline, recoveryKeepHint,
} from '../../board/chatRecovery.js';
import type { SendRecoveryState } from './useChatSendRecovery.js';

/**
 * The failed-path notice under the composer. The polite live region is always in the DOM so the words are
 * announced when they appear; the notice inside it is keyed by how many refusals it stands for, so a repeated
 * refusal is announced again and focus returns to the headline (never into the draft). Neither action sends:
 * a new chat waits for the person's own Send, and staying only closes the notice.
 */
export function ChatRecoveryNotice({ state, onContinue, onKeep }: {
  state: SendRecoveryState | null;
  onContinue: () => void;
  onKeep: () => void;
}) {
  const head = useRef<HTMLParagraphElement>(null);
  const count = state?.count ?? 0;
  useEffect(() => { if (count > 0) head.current?.focus(); }, [count]);
  return (
    <div role="status" aria-live="polite" data-testid="chat-recovery-live">
      {state !== null && (
        <section key={state.count} className="wk-chatws-status wk-chat-recovery" aria-labelledby="chat-recovery-head" data-testid="chat-recovery">
          <p id="chat-recovery-head" ref={head} tabIndex={-1}><strong>{recoveryHeadline(state.ended, state.earlierUnknown)}</strong></p>
          <p>{recoveryDetail(state.earlierUnknown)}</p>
          <div className="wk-chat-recovery-actions">
            <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="chat-recovery-new"
              aria-describedby="chat-recovery-new-hint" onClick={onContinue}>{recoveryContinueLabel(state.earlierUnknown)}</button>
            <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="chat-recovery-keep"
              aria-describedby="chat-recovery-keep-hint" onClick={onKeep}>{RECOVERY_KEEP}</button>
          </div>
          <p id="chat-recovery-new-hint" className="wk-composer-hint">{recoveryContinueHint(state.earlierUnknown)}</p>
          <p id="chat-recovery-keep-hint" className="wk-composer-hint">{recoveryKeepHint(state.earlierUnknown)}</p>
        </section>
      )}
    </div>
  );
}
