import { useEffect, useLayoutEffect, useRef } from 'react';
import type { SessionView as RunView } from '../../api/types.js';
import { GATE_HASH } from '../../board/gateActions.js';
import { pinAwaiting } from '../../store/awaitingPins.js';
import { Docked, DecisionMarker } from './DecisionDock.js';
import { useElicitationStore } from '../../store/elicitations.js';
import { useGateStore } from '../../store/gates.js';
import { ElicitationPrompt } from '../ElicitationPrompt.js';
import { AskRecord } from '../ask/AskCard.js';
import { useAnsweredAsks } from '../../store/answeredAsks.js';
import { relTime } from '../../board/relTime.js';
import { NeedsYouCard, useNeedsYouState } from '../NeedsYouCard.js';
import { GateRow } from './GateRow.js';
import { askingResponder, CREW } from '../../board/responder.js';
import { useRoster } from '../../hooks/useRoster.js';
import { TurnWho } from './TurnWho.js';
import { SilentStepCard } from './SilentStepCard.js';
import { SilentSeatNote } from './SilentSeatNote.js';
import { useSilentStep } from '../../hooks/useSilentStep.js';
import { seatName } from '../../board/gateHeadline.js';
import { isOver } from '../../board/jobState.js';

/**
 * S16a-4g (DES-STUDIO-REBUILD-001 Amendment 5 §1, §5.5): every question a run or a chat asks the
 * operator is answered in its session thread — one place to answer, never a dock beside it.
 *
 *  - `RunQuestions` — under the run's card in `RunBlock`, while the run is live: an MCP server's
 *    question (`ElicitationPrompt`, keyed by the run id) and the stall watchdog's hand-off
 *    (`NeedsYouCard`). Both reused unchanged.
 *  - `ChatQuestions` — at a chat session's thread foot: the chat-keyed question and gate (the daemon
 *    keys them by the chat id, never in `GET /runs`, so the thread PINS the id while mounted —
 *    `store/awaitingPins.ts` — or the runs reconcile sweeps them).
 *
 * `#gate` on arrival focuses the open gate row (GateRow's own rule), else the question's first
 * control — once per question.
 */

/** On `#gate`, focus the question's first control once per question — unless a gate is open (the
 *  gate row takes the focus) or the caret is already in a text field. */
function useFocusQuestionOnGateHash(questionId: string | null, gateOpen: boolean): React.RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null);
  const focusedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (questionId === null || gateOpen || window.location.hash !== GATE_HASH || focusedFor.current === questionId) return;
    focusedFor.current = questionId;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    // In place, the question's own first control. While the question sits in the decision dock the thread holds only
    // its marker: the dock focuses the docked question's field on `#gate` (DecisionDockFrame), never the marker.
    (ref.current?.querySelector<HTMLElement>('[data-testid="elicitation-prompt"] [data-ask-focus]')
      ?? ref.current?.querySelector<HTMLElement>('[data-testid="elicitation-prompt"] :is(input, textarea, select, button)'))?.focus();
  }, [questionId, gateOpen]);
  return ref;
}

/** What a live job asks or offers: an agent that dropped out, with its way back, then its open questions. */
export function RunQuestions({ view }: { view: RunView }): React.ReactElement | null {
  const roster = useRoster();
  return (
    <>
      {!isOver(view.session) && <SilentSeatNote key={view.session.id} view={view} name={(cli) => seatName(cli, roster?.find((r) => r.key === cli)?.display_name ?? null)} />}
      <OpenRunQuestions view={view} />
    </>
  );
}

function OpenRunQuestions({ view }: { view: RunView }): React.ReactElement | null {
  const id = view.session.id;
  const elicitation = useElicitationStore((s) => s.elicitations[id]);
  const gateOpen = useGateStore((s) => s.gates[id] !== undefined);
  // studio#284: the stall watchdog handed an executing run to a human (reload-safe).
  const needsYou = useNeedsYouState(view);
  const live = !isOver(view.session);
  const ref = useFocusQuestionOnGateHash(live && elicitation !== undefined ? elicitation.elicitationId : null, gateOpen);
  const roster = useRoster();
  // (J4 0.16.6) A step silent past crew's quiet mark: said here, with its levers, until the watchdog hands it over.
  const silent = useSilentStep(view);
  const silentShown = silent !== null && needsYou === null && elicitation === undefined;
  // Guided asks: the question just answered stays as one line where it was, until the next one opens.
  const answered = useAnsweredAsks((st) => st.byKey[id]);
  const record = elicitation === undefined && answered !== undefined ? answered : null;
  if (!live || (elicitation === undefined && needsYou === null && !silentShown && record === null)) return null;
  return (
    <div ref={ref} data-testid="session-run-questions" data-run-id={id} className="wk-session-questions">
      {/* `key`: a half-typed answer to question A never survives into B (v0.24 F3). */}
      {/* H3: a question card says who is asking — the seat that asked (an ask question names it),
          else the seat running the step; the stall watchdog's hand-off is crew's. */}
      {elicitation !== undefined && (
        <Docked dockKey={id} open marker={<DecisionMarker dockKey={id} who={askingResponder(view, roster, elicitation).name} since={null} />}>
          <TurnWho who={askingResponder(view, roster, elicitation)} runId={id} suffix="is asking" at={Date.parse(elicitation.receivedAt) || null} className="wk-who--asking" />
          <ElicitationPrompt key={elicitation.elicitationId} e={elicitation} who={askingResponder(view, roster, elicitation).name} />
        </Docked>
      )}
      {record !== null && <AskRecord line={record.line} meta={relTime(record.at, Date.now())} />}
      {needsYou !== null && <TurnWho who={CREW} suffix="handing this to you" className="wk-who--asking" />}
      {needsYou !== null && <NeedsYouCard view={view} state={needsYou} />}
      {silentShown && <SilentStepCard view={view} silent={silent!} name={(cli) => seatName(cli, roster?.find((r) => r.key === cli)?.display_name ?? null)} roster={roster} />}
    </div>
  );
}

export function ChatQuestions({ chatId }: { chatId: string }): React.ReactElement | null {
  // The chat id is outside the run universe: pin it for the thread's lifetime (counted, so a
  // StrictMode remount or a second surface never unpins early).
  useEffect(() => pinAwaiting(chatId), [chatId]);
  const elicitation = useElicitationStore((s) => s.elicitations[chatId]);
  const gate = useGateStore((s) => s.gates[chatId]);
  const ref = useFocusQuestionOnGateHash(elicitation?.elicitationId ?? null, gate !== undefined);
  const answered = useAnsweredAsks((st) => st.byKey[chatId]);
  const record = elicitation === undefined && answered !== undefined ? answered : null;
  if (elicitation === undefined && gate === undefined && record === null) return null;
  return (
    <div ref={ref} data-testid="session-chat-questions" data-chat-id={chatId} className="wk-session-questions">
      {(elicitation !== undefined || gate !== undefined) && (
        <Docked dockKey={chatId} open marker={<DecisionMarker dockKey={chatId} who={null} since={gate?.receivedAt ?? null} />}>
          {elicitation !== undefined && <ElicitationPrompt key={elicitation.elicitationId} e={elicitation} />}
          {gate !== undefined && <GateRow view={null} gate={gate} chatId={chatId} />}
        </Docked>
      )}
      {record !== null && <AskRecord line={record.line} meta={relTime(record.at, Date.now())} />}
    </div>
  );
}
