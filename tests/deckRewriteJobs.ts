import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ProposalRunLike } from '../src/board/deckReview.js';

/** Synthetic GET /runs samples cover five rewrites for Executives and one plain edit.
 * As in Crew edit jobs, created_at is absent. */
export const SAMPLE_JOBS = JSON.parse(readFileSync(resolve('tests/fixtures/deck-rewrite-jobs.json'), 'utf8')) as Array<Required<Pick<ProposalRunLike, 'id' | 'workflow_id' | 'status' | 'problem'>> & { project_id: string; document_id: string }>;

/** Set the deck, project and reserved number for a rewrite. */
export function rewriteJob(docId: string, projectId: string, reserved: number, over: Partial<ProposalRunLike> = {}): ProposalRunLike {
  const sample = SAMPLE_JOBS[0]!;
  return { ...sample, id: 'edit-run', project_id: projectId, problem: sample.problem.replaceAll(sample.document_id, docId).replace('(editing version 2)', `(editing version ${reserved})`), ...over };
}
