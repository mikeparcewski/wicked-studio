import type { AgentSession, CoreEvent, SessionView, UnitPlannedEvent, WorkUnit } from '../src/api/types.js';

export function makeSession(overrides: Partial<AgentSession> = {}): AgentSession {
  return {
    id: 'run-1',
    workflow_id: 'wf',
    problem: 'do the thing',
    entity_mode: 'shared',
    collection_scope: null,
    clis: ['claude'],
    status: 'executing',
    human_confirm: 'none',
    unit_ix: 0,
    attempt: 0,
    workdir: null,
    repo_ref: null,
  extra_write_roots: [],
  archived_at: null,
  archive_note: null,
    ...overrides,
  };
}

export function makeUnit(overrides: Partial<WorkUnit> = {}): WorkUnit {
  return {
    id: 'run-1:u0',
    session_id: 'run-1',
    ord: 0,
    description: 'a unit of work',
    stage: 'build',
    assigned_cli: null,
    assigned_invocation: null,
    council_task_ref: null,
    routing: null,
    denial_reason: null,
    phase_ref: null,
    conformance_ref: null,
    phase_status: null,
    collection_scope: null,
    status: 'pending',
    ...overrides,
  };
}

export function makeView(session: Partial<AgentSession> = {}, units: WorkUnit[] = []): SessionView {
  return { session: makeSession(session), units };
}

export function makeUnitPlannedEvent(
  overrides: Partial<UnitPlannedEvent> = {}
): UnitPlannedEvent {
  return {
    type: 'unitPlanned',
    session: 'run-1',
    ord: 0,
    description: 'do something',
    stage: 'build',
    role: 'neutral',
    gate: 'auto',
    skill_ref: null,
    has_validator_pin: false,
    executor_type: 'agent',
    ...overrides,
  };
}

/**
 * A step another agent did and the lead accepted, as crew returns it (a recorded job, 28 December): the agent worked at
 * attempt 0, the lead's check of it was dispatched as attempt 1, and the step's own review stays on attempt 0.
 */
export function makeMemberStep(run: string, ord: number, member: Record<string, unknown> | null = {}, over: Record<string, unknown> = {}): WorkUnit {
  return {
    ...makeUnit({ id: `${run}:triage`, session_id: run, ord, status: 'done', assigned_cli: 'codex' }),
    stage: 'recon', role: 'neutral', catalog: 'understand', owner: 'team', gathered_by: ['codex', 'claude'], last_attempt: 1,
    member_step: member === null ? null : { counted: true, member: 'codex', rejections: 0, reviews: [leadWord(0)], ...member },
    review: NO_REVIEW,
    ...over,
  } as unknown as WorkUnit;
}

/** What crew says of every step nobody reviewed: it names the attempt too. */
export const NO_REVIEW = {
  fact: 'no_review', reviewed: false, independent: false, checked: false, level: 0, scale: { min: 0, max: 10 }, words: 'No review on record', rating: 'Review level: 0 of 10',
  explanation: 'No finished review of this work is on record.', verdict: null, tone: 'neutral', required: null, judge: null, attempt: 0, decidedIn: null, policy: { version: 1 },
};

/** The lead's word on one attempt of that step. */
export const leadWord = (reviewedAttempt: number, over: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ dispute: null, held: null, memberReason: null, reason: '', reviewedAttempt, stepId: 'triage', to: null, verdict: 'accepted', ...over });

/** A step that counts, by who let it: the lead, a council against the lead's refusal, or a person after it. */
export const LET_THROUGH: Record<'the lead' | 'a council' | 'a person', Record<string, unknown>> = {
  'the lead': {},
  'a council': { reviews: [leadWord(0, { verdict: 'rejected', held: true, dispute: { verdict: 'yes' } })] },
  'a person': { reviews: [leadWord(0, { verdict: 'rejected' })] },
};

/** The recorded starts of one step, one per attempt. */
export const dispatches = (session: string, ord: number, attempts: readonly number[]): CoreEvent[] =>
  attempts.map((attempt) => ({ type: 'unitDispatched', session, ord, attempt, seq: ord * 100 + attempt + 1 }) as unknown as CoreEvent);
