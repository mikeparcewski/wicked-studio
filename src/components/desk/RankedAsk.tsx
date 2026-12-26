import { useState } from 'react';
import type { SessionView } from '../../api/types.js';
import type { SystemAttention, SystemSnapshot } from '../../api/system.js';
import { plainGateQuestion, withoutScaffold } from '../../board/deskWords.js';
import { rankedAnswer, type RankedAnswer } from '../../board/rankedAnswer.js';
import { askingResponder } from '../../board/responder.js';
import { healthText } from '../../board/rowHeadline.js';
import { useGateActions } from '../../hooks/useGateActions.js';
import { useRoster } from '../../hooks/useRoster.js';
import { useRunEventStore } from '../../store/events.js';
import { crewArrivalOf, useGateStore, type OpenGate } from '../../store/gates.js';

/** Whether this item can be answered in its row now, judged against the gate this page holds for its run. */
export function useRankedAnswer(item: SystemAttention, snapshot: SystemSnapshot, view: SessionView | undefined, trusted: boolean): RankedAnswer {
  const run = item.action?.kind === 'open-gate' ? item.runId ?? '' : '';
  const gate = useGateStore((s) => s.gates[run]);
  const events = useRunEventStore((s) => s.byRun[run]);
  // A gate a live frame opened is read once, as its card reads it: the read brings its answers and crew's own time.
  useGateActions(run, gate);
  if (!trusted) return { kind: 'open', why: null };
  return rankedAnswer({ item, snapshot, view, gate, arrivedAt: crewArrivalOf(run), events });
}

/** How much of a request shows before "Read all". */
const ASK_CHARS = 220;

/** What is asked and by whom, in the row of a decision that can be answered there: the request in plain words, then its
 *  own text, all of it one press away in place. */
export function RankedAsk({ gate, view }: { gate: OpenGate; view: SessionView }): React.ReactElement {
  const [all, setAll] = useState(false);
  const roster = useRoster();
  const question = healthText(plainGateQuestion(gate.prompt, gate.gateKind));
  const text = healthText(withoutScaffold(gate.prompt));
  const flat = text.replace(/\s+/g, ' ');
  const cut = flat.length > ASK_CHARS;
  // Plain words of its own lead; a request that is its own question is said once.
  const lead = flat.startsWith(question) ? null : question;
  const said = (
    <span data-testid="needs-item-text" className={`wk-needs-ask-text${all ? ' wk-needs-ask-text--all' : ''}`}>
      {all ? text : cut ? `${flat.slice(0, ASK_CHARS).trimEnd()}…` : flat}
      {cut && <>{' '}<button type="button" className="wk-link" data-testid="needs-item-read-all" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Show less' : 'Read all'}</button></>}
    </span>
  );
  return (
    <span className="wk-needs-ask" data-testid="needs-item-ask">
      <span data-testid="needs-item-who">{askingResponder(view, roster, { ord: gate.ord }).name} asks{lead !== null ? `: ${lead}` : ':'}</span>
      {said}
    </span>
  );
}

/** Said over a list kept from an older read, with the way to read it again. */
export function MaybeIncomplete({ reading, retry, className }: { reading: boolean; retry: () => void; className: string }): React.ReactElement {
  return (
    <p className={className} role="status" data-testid="needs-maybe-incomplete">
      This list may be incomplete: the last read did not finish.{' '}
      <button type="button" className="wk-link" data-testid="needs-read-again" disabled={reading} onClick={retry}>{reading ? 'Reading…' : 'Try again'}</button>
    </p>
  );
}
