// A job that failed at an agent's usage limit: what happened, what is kept, and the way on that really works.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { parseRunFailure } from '../src/interactive/runFailure.js';
import { RecoveryRow } from '../src/components/session/RunConversation.js';
import { liftClock } from '../src/components/gateVerdictModel.js';
import { makeUnit, makeView } from './factories.js';

const RUN = '0f0e1d2c-1111-4222-8333-444455556666'; const UNTIL = '2026-12-28T04:30:00.000Z';
const line = (what: string, tail: string) => `The crew run answering ${what} failed (run ${RUN}). Reason: usage limit reached ${tail}`;
const view = (over: object, status = 'failed') => makeView({ id: 'r1', status, ...over } as never, [
  makeUnit({ id: 'r1:a', session_id: 'r1', ord: 1, status: 'done', assigned_cli: 'claude' }), makeUnit({ id: 'r1:b', session_id: 'r1', ord: 2, status: 'rejected', assigned_cli: 'codex' })]);
const LIMIT = [{ cli: 'codex', reason: 'quota_exhausted (no success in the run)', source: 'worker', benched_until: Date.parse(UNTIL) }];
afterEach(cleanup);

describe('in the document', () => {
  it('names the agent, the end of its limit and what helps', () => {
    const f = parseRunFailure(line('this document', `codex reached its usage limit (until ${UNTIL}) and no other agent could take the step. The draft did not get into the document; start it again when the limit is over, or sign in another agent first. Your document is unchanged.`))!;
    expect(f.summary).toBe(`Codex reached its usage limit until ${liftClock(UNTIL)}, and no other helper could take the step. The new version did not get into your document, which is unchanged. Start it again when the limit is over, or sign in another helper first.`);
    expect(f).toMatchObject({ runId: RUN, seam: 'document', reason: 'usage limit reached' });
  });
  it('reads the other failures of a new and of an older service as before', () => {
    const now = parseRunFailure(line('this edit', 'The edit did not get into the document; send the edit again. Your document is unchanged.'))!;
    const old = parseRunFailure(line('this edit', `Inspect it via the crew API (GET /api/v1/runs/${RUN}); the assist loop can still take over.`))!;
    expect(now).toEqual(old); expect(now.summary).toContain('nothing changed in your document');
  });
});

describe('on the job', () => {
  const note = () => screen.queryByTestId('session-failed-resume-note')?.textContent ?? null;
  it('at a limit: the finished steps are kept and Resume goes on from there', () => {
    render(<RecoveryRow view={view({ benched_seats: LIMIT })} />);
    expect(note()).toBe(`Codex reached its usage limit until ${liftClock(UNTIL)}. The finished steps are kept: after that, Resume goes on from there. Or sign in another helper first.`);
    expect(screen.getByTestId('session-failed-resume-button')).toBeTruthy();
  });
  it('a document\'s job: Resume is still there, and says that the document gets nothing from it', () => {
    render(<RecoveryRow view={view({ benched_seats: LIMIT, extra_write_roots: ['/x/interactive-drafts/_unfiled__memo'] })} />);
    expect(note()).toContain('no longer gets into the document'); expect(screen.getByTestId('session-failed-resume-button')).toBeTruthy();
  });
  it('says nothing on any other failure', () => {
    render(<RecoveryRow view={view({})} />); expect(note()).toBeNull(); cleanup();
    render(<RecoveryRow view={view({ benched_seats: [{ ...LIMIT[0], cli: 'claude' }] })} />); expect(note()).toBeNull();
  });
});
