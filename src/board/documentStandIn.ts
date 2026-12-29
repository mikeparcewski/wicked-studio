/**
 * A chat's document card with ONE helper: that helper writes the document and checks it again in a fresh session, with
 * another model asked for where crew knows one. Only a person may allow that. Crew refuses the Start (`409 stand_in_choice`, `retryWith: { standIns: true }`), starts nothing,
 * and sends the card back as it would start. This module reads that refusal and words the choice; `StandInChoice` draws it.
 *
 * It is a smaller body than a code job's: no preflight and no choices (`board/standIn.ts` reads those), because the card
 * itself says who works. The words never call the check one by a different helper, and say of the other model only that
 * it is asked for: which one answered is known afterwards, from the job's record. Where crew starts a one-helper document
 * by itself (an older crew, or a consent it already holds) it never answers this: no button, no second press.
 */
import { ApiError } from '../api/errors.js';
import type { ArtifactProposal, ProposalEdits } from '../api/chatArtifacts-wire.js';
import { proposalRefusal, refineGoEdits } from './artifactProposal.js';
import { isJobProposal, proposalTarget } from './jobStream.js';
import { STAND_IN_CHOICE_CODE, type StandInChoiceWords } from './standIn.js';

/** The proposal a document's Start may be allowed for, exactly as crew would start it now; `null` for any other refusal. */
export function documentStandInOf(err: unknown): ArtifactProposal | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const retry = (err.body as { retryWith?: { standIns?: unknown } | null } | null)?.retryWith;
  const { code, view } = proposalRefusal(err);
  if (code !== STAND_IN_CHOICE_CODE || retry?.standIns !== true || view === null || view.state !== 'open') return null;
  return oneHelperDocument(view.proposal) ? view.proposal : null;
}

/** A document one helper both writes and checks (crew's `helpers.check`). */
export function oneHelperDocument(p: ArtifactProposal): boolean {
  return (p.kind === 'create' || p.kind === 'refine') && p.helpers?.check !== undefined && p.helpers.seats.length === 1 && p.blocked === null;
}

/**
 * What a Start of this card would start, as one text: two cards with the same text start the same document from the same
 * words. Field by field, so the order crew writes them in never matters.
 */
export function startsAs(p: ArtifactProposal): string {
  return JSON.stringify([
    p.pid, p.kind, p.what.title, p.brief, p.sources.map((s) => [s.token, s.status]), p.repoRefs ?? p.repos, p.filedIn.projectId,
    p.artifactRef ?? null, p.target?.ref ?? null, p.target?.base ?? null, (p.protected ?? []).map((e) => e.id), p.touches ?? [],
    // A document made from a chat's job sentence: everything a press on it answers, as the job passage binds it.
    isJobProposal(p) ? proposalTarget(p) : null,
    p.helpers?.seats ?? [], p.helpers?.check?.writerModel ?? null, p.helpers?.check?.reviewerModel ?? null, p.blocked,
  ]);
}

/**
 * The edits an allowed Start carries: the words on screen (and the edits of their own the person lets a change touch), so
 * crew starts exactly those even if another tab changes the card between the last look and the press. Words longer than
 * crew takes as an edit are left out; the look right before the press still compares them.
 */
export function standInStartEdits(p: ArtifactProposal, letChange: ReadonlySet<string>): ProposalEdits {
  const brief = p.brief ?? '';
  if (p.kind === 'refine') return { ...(brief.trim() !== '' && brief.length <= 4000 ? { ask: brief } : {}), ...refineGoEdits(p, letChange) };
  // Crew words the label again from a title it is sent: left out where that would read differently.
  const title = p.what.title;
  const same = p.what.label === `${p.what.label.split(' · ')[0]!} · ${title}`;
  return { ...(same && title.trim() !== '' && title.length <= 200 ? { title } : {}), ...(p.brief !== null && brief.length <= 8000 ? { brief } : {}) };
}

/** Said when the card is no longer what the person was asked about. */
export const DOCUMENT_CHANGED = 'Not started: this document’s card changed. Check what it says now, then start it again.';
/** Said when the card could not be read again right before the press. */
export const DOCUMENT_UNREAD = 'Not started: Studio couldn’t check that this card is still the same. Try again.';
/** On a card whose person already allowed it for every job: crew does not ask again. */
export const EVERY_JOB_SAVED = 'Allowed for every job in Settings: the same helper may check its own work. Crew asks for a different model where it knows one.';

/** The choice's words. `name`: the helper as Studio names it. */
export function documentStandInWords(p: ArtifactProposal, name: string): StandInChoiceWords {
  const check = p.helpers?.check;
  const other = check !== undefined && check.reviewerModel !== '' && check.writerModel !== '' && check.reviewerModel !== check.writerModel;
  const act = p.kind === 'refine' ? 'change it' : 'write it';
  return {
    title: 'The same helper would check its own work',
    why: other
      ? `${name} is the only helper for this document. It would ${act}, then check the result in a separate session. Crew asks for a different model for that check.`
      : `${name} is the only helper for this document. It would ${act}, then check the result in a separate session. Crew doesn’t say which model would check it, so it may be the same one.`,
    leftOut: [],
    meaning: other
      ? 'That is the same helper, with a different model asked for. A different helper would not look at the document.'
      : 'That is the same helper again. A different helper would not look at the document.',
    record: 'The job will say that the same helper checked it.',
    choices: [
      { id: 'job', label: 'Allow it for this job', next: 'Starts this document now. You will be asked again next time.' },
      { id: 'sign_in', label: 'Sign in a second helper', next: 'Opens Helpers. Nothing starts.' },
      { id: 'cancel', label: 'Back', next: 'Nothing starts. The card stays as it is.' },
    ],
  };
}
