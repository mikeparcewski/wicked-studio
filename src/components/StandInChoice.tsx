import { useId } from 'react';
import { standInChoiceWords, type StandInChoiceId, type StandInChoiceLineId, type StandInChoiceRefusal, type StandInChoiceWords } from '../board/standIn.js';

/**
 * THE STAND-IN CHOICE CARD (DES-STANDIN-001 §2.1, studio S0). A launch crew refused because too few helpers are
 * signed in to check the job: what is missing, what a stand-in is, what the record will say, and the choices crew
 * listed, each with what happens next. Nothing has started while this shows (DES §4: the refusal comes before any
 * write). The host form does what a choice means (`onChoose`).
 */
export function StandInChoice({ refusal, name, signedInNow, busy, error = null, onChoose, testId }: {
  refusal: StandInChoiceRefusal;
  /** A helper key as studio names it ("claude" → "Claude Code"). */
  name: (cli: string) => string;
  /** The keys of the helpers the form offers that can take work now: one the job did not pick is named, with `pick` (studio#1436). */
  signedInNow?: readonly string[] | undefined;
  /** The choice being carried out (its button says so; every button waits). */
  busy: StandInChoiceId | null;
  /** A choice that could not be carried out (the setting was not saved): said here, and the choices stay. */
  error?: string | null;
  onChoose: (id: StandInChoiceLineId) => void;
  testId: string;
}): React.ReactElement {
  return <StandInChoiceCard words={standInChoiceWords(refusal, name, signedInNow)} busy={busy} error={error} onChoose={onChoose} testId={testId} preferFirst />;
}

/** The choice as drawn, from words already made: a code job's refusal above, a document card's (`documentStandIn.ts`). */
export function StandInChoiceCard({ words, busy, error, onChoose, testId, preferFirst = false, groupRef }: {
  words: StandInChoiceWords;
  busy: StandInChoiceId | null;
  error: string | null;
  onChoose: (id: StandInChoiceLineId) => void;
  testId: string;
  /** The first choice reads as the main one. Off: no choice stands out, so nothing is suggested. */
  preferFirst?: boolean;
  /** The group takes the focus a person had on the control this replaced. */
  groupRef?: React.Ref<HTMLElement>;
}): React.ReactElement {
  const titleId = useId();
  return (
    <section role="group" aria-labelledby={titleId} data-testid={testId} className="wk-standin-choice" {...(groupRef !== undefined ? { ref: groupRef, tabIndex: -1 } : {})}>
      <p id={titleId} className="wk-standin-choice-title" data-testid={`${testId}-title`}>{words.title}</p>
      <p className="wk-standin-choice-text" data-testid={`${testId}-why`}>{words.why}</p>
      {words.leftOut.length > 0 && <p className="wk-standin-choice-text" data-testid={`${testId}-leftout`}>{words.leftOut.join(' ')}</p>}
      <p className="wk-standin-choice-text" data-testid={`${testId}-meaning`}>{words.meaning}</p>
      <p className="wk-standin-choice-text" data-testid={`${testId}-record`}>{words.record}</p>
      <ul className="wk-standin-choice-list">
        {words.choices.map((c, i) => {
          const nextId = `${titleId}-${c.id}`;
          return (
            <li key={c.id} className="wk-standin-choice-row">
              <button
                type="button"
                className={`wk-btn wk-btn--sm ${i === 0 && preferFirst ? 'wk-btn--primary' : 'wk-btn--secondary'}`}
                data-testid={`${testId}-${c.id}`}
                aria-describedby={nextId}
                disabled={busy !== null}
                onClick={() => onChoose(c.id)}
              >
                {busy === c.id ? 'Starting…' : c.label}
              </button>
              <span id={nextId} className="wk-standin-choice-next" data-testid={`${testId}-${c.id}-next`}>{c.next}</span>
            </li>
          );
        })}
      </ul>
      {error !== null && error.trim() !== '' && (
        <p role="alert" className="wk-standin-choice-text wk-standin-choice-error" data-testid={`${testId}-error`}>{error}</p>
      )}
    </section>
  );
}
