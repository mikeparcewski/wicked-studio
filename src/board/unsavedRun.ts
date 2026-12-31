import { documentCheckWords } from './documentCheckWords.js';
import { askTurnSystemStatus, notAnsweredSentence } from './systemStatus.js';

/**
 * a run crew recorded as NOT landed (`session.landing_failed`) reads as the chat card reads it
 * (ChatWorkspace's job summary): "Finished, not saved" when the document check refused the draft, "Couldn’t save" for
 * any other reason. The engine's `completed` is true for the steps, but the job delivered nothing, so no status view
 * may call it "Finished" alone or call its review "accepted". The reason itself is never shown: it may hold paths and
 * words of the document; {@link documentCheckWords} is the only plain reading of it. Pure.
 */
export type UnsavedWord = 'Finished, not saved' | 'Couldn’t save';

type Landing = { landing_failed?: { reason?: unknown } | null };

const reasonOf = (session: Landing): string | null => {
  const failed = session.landing_failed;
  if (failed === undefined || failed === null) return null;
  return typeof failed.reason === 'string' ? failed.reason : '';
};

/** The chat card's word for a run that did not land, or null for a run that did (or has not ended). */
export function unsavedWord(session: Landing): UnsavedWord | null {
  const reason = reasonOf(session);
  if (reason === null) return null;
  return documentCheckWords(reason) !== null ? 'Finished, not saved' : 'Couldn’t save';
}

/** the one reading of a run that did not land, computed once by its view and handed to every surface it
 *  draws (the run tab's delivery line and the phase report's section): the chat card's word and the safe sentence. */
export interface UnsavedOutcome { word: UnsavedWord; sentence: string }
export function unsavedOutcome(session: Landing): UnsavedOutcome | null {
  const word = unsavedWord(session);
  const sentence = unsavedSentence(session);
  return word === null || sentence === null ? null : { word, sentence };
}

/** The privacy-safe sentence for a run that did not land: the document check's own words, else a plain line. */
export function unsavedSentence(session: Landing): string | null {
  const reason = reasonOf(session);
  if (reason === null) return null;
  return documentCheckWords(reason) ?? 'The job finished, but its result could not be saved.';
}

/**
 * an assurance receipt never says "Accepted …" for a result crew did not land. A passed decision reads as
 * not known (`null`: "Checked …", what checked it); a decision that did not pass keeps saying so. Every receipt caller
 * (run tab, run delivery panel, proposal card, gate row) reads its `passed` through this. Pure.
 */
export function passedUnlessUnsaved(session: Landing | null | undefined, passed: boolean | null): boolean | null {
  if (session === null || session === undefined || unsavedWord(session) === null) return passed;
  return passed === true ? null : passed;
}

/**
 * the phase report's folded line in the run panel's chrome, from local Studio state only (no plugin-bus
 * event). For a run crew recorded as not landed, a leading "Finished" becomes the chat card's word and the tone is
 * fail; a line with no such lead is prefixed with the word. A run that landed keeps the plugin's own line. Pure.
 */
export function unsavedSummary<T extends { text: string; tone: string }>(summary: T | null, word: OutcomeWord | null): T | null {
  if (summary === null || word === null || summary.text === '') return summary;
  const text = summary.text.startsWith(word) ? summary.text
    : /^(?:Finished|Answered)(?= ·|$)/u.test(summary.text) ? summary.text.replace(/^(?:Finished|Answered)/u, word) : `${word} · ${summary.text}`;
  return { ...summary, text, tone: 'fail' };
}

/**
 * the one note a run's phase report carries over its own event-derived word, from
 * the run view's recorded state. A result crew did not land reads as {@link unsavedOutcome}; a chat turn whose latest
 * recorded answer failed with crew's system status (`askTurnSystemStatus`, the shared reading the status views use)
 * reads "Not answered" with crew's reason (`notAnsweredSentence`). The run's status group is unchanged (Failed, in
 * statusWords and deskInsights): this is the words on the item, not another result. `null` for every other run. Pure.
 */
export type OutcomeWord = UnsavedWord | 'Not answered';
export interface RunOutcomeNote { word: OutcomeWord; sentence: string }
export function runOutcomeNote(session: Landing & Parameters<typeof askTurnSystemStatus>[0]): RunOutcomeNote | null {
  const unsaved = unsavedOutcome(session);
  if (unsaved !== null) return unsaved;
  const status = askTurnSystemStatus(session);
  return status === null ? null : { word: 'Not answered', sentence: notAnsweredSentence(status) };
}
