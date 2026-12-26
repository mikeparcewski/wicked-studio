import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../api/errors.js';
import {
  MAYBE_SENT_SUFFIX, busyWords, classifySendRefusal, createTurnGuard, notReadyWords, type PathEnd,
} from '../../board/chatRecovery.js';

export interface SendRecoveryState {
  ended: PathEnd;
  /** An earlier press in this chat was POSTed and never answered: "nothing was sent" cannot be promised. */
  earlierUnknown: boolean;
  /** How many refusals this notice has stood for; a repeat re-announces and re-focuses. */
  count: number;
}

export interface ChatSendRecovery {
  /** The recovery to show, or null. Set only by a 409 the daemon answered for a finished path. */
  state: SendRecoveryState | null;
  /** One press of Send: a turn token, or null while a press is still open. */
  begin(): string | null;
  /** The message is about to be POSTed (call it immediately before the request). */
  posted(turn: string): void;
  /** The send was accepted: the recovery state (if any) clears. */
  accepted(turn: string): void;
  /** The press ended without an answer to report (an early return): frees the turn and clears a stale notice. */
  end(turn: string): void;
  /** The send threw. Returns the sentence to show as an ordinary error, or null when the recovery state took over. */
  refused(turn: string, cause: unknown): string | null;
  /** The person chose a new chat: hands the kept draft to `onNewChat` once, sends nothing. */
  continueInNewChat(): void;
  /** The person chose to stay and edit: the notice goes, the draft and the chat are untouched. */
  keepHere(): void;
}

/**
 * The state behind the failed-path notice. It never calls the daemon: the caller's own Send does, once per
 * press, and reports the outcome here. `chat` resets it when the person moves to another conversation.
 */
export function useChatSendRecovery(opts: {
  chat: string | null;
  getDraft: () => string;
  onNewChat: (draft: string) => void;
  focusComposer?: () => void;
}): ChatSendRecovery {
  const guard = useMemo(() => createTurnGuard(), []);
  const [state, setState] = useState<SendRecoveryState | null>(null);
  const moved = useRef(false);
  const o = useRef(opts);
  o.current = opts;

  useEffect(() => { setState(null); moved.current = false; guard.forgetEarlier(); }, [opts.chat, guard]);

  const begin = useCallback(() => guard.begin(), [guard]);
  const posted = useCallback((turn: string) => guard.posted(turn), [guard]);
  const accepted = useCallback((turn: string) => {
    guard.settle(turn, 'accepted');
    moved.current = false;
    setState(null);
  }, [guard]);
  const end = useCallback((turn: string) => { if (guard.settle(turn, 'answered')) setState(null); }, [guard]);
  const refused = useCallback((turn: string, cause: unknown): string | null => {
    const r = classifySendRefusal(cause);
    const wasPosted = guard.wasPosted(turn);
    if (r.kind === 'path_failed') {
      const earlierUnknown = guard.earlierUnknown();
      guard.settle(turn, 'answered');
      moved.current = false;
      setState((cur) => ({ ended: r.ended, earlierUnknown, count: (cur?.count ?? 0) + 1 }));
      return null;
    }
    // Anything else takes over from a notice that may still be up: one message at a time.
    setState(null);
    if (r.kind === 'busy' || r.kind === 'not_ready') {
      // After a lost response the "busy" may be the answer to THAT message: say so, never "wait and send it again".
      const earlierUnknown = guard.earlierUnknown();
      guard.settle(turn, 'answered');
      return r.kind === 'busy' ? busyWords(earlierUnknown) : notReadyWords(earlierUnknown);
    }
    // A definite refusal from the daemon (a 4xx) delivered nothing; a network failure or a 5xx after the
    // request left may have.
    const lost = wasPosted && !(cause instanceof ApiError && cause.status < 500);
    guard.settle(turn, lost ? 'lost' : 'answered');
    const said = cause instanceof Error ? cause.message : 'Could not send the message.';
    return lost ? said + MAYBE_SENT_SUFFIX : said;
  }, [guard]);
  const continueInNewChat = useCallback(() => {
    if (moved.current) return;
    moved.current = true;
    o.current.onNewChat(o.current.getDraft());
    setState(null);
  }, []);
  const keepHere = useCallback(() => {
    setState(null);
    o.current.focusComposer?.();
  }, []);

  return { state, begin, posted, accepted, end, refused, continueInNewChat, keepHere };
}
