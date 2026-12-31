// "Require review by another agent" was turned off while a job still waits for that review: a person may let it go on. Studio
// draws the answer only because the gate's list names it, and shows crew's own sentence (who turned the rule off, and when).
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProposalCard } from '../src/components/session/ProposalCard.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { gateFromInfo, useGateStore } from '../src/store/gates.js';
import { makeUnit, makeView } from './factories.js';
import { contractChoices, RELEASE_REVIEW_LABEL, type GateAction } from '../src/board/gateContract.js';
import { plainGateQuestion, RELEASE_AT_DELIVERY } from '../src/board/deskWords.js';
import { describeDecision } from '../src/board/undoQueue.js';

const RELEASE = { action: 'release_review', intent: 'approve', note: 'none', humanOnly: true, ruleOff: { by: 'ann', at: 1_798_000_000_000 } } as unknown as GateAction;
const STOP = { action: 'reject', intent: 'stop', note: 'optional' } as GateAction;
const SAYS = "The rule was turned off by ann on December 23, 2026. You can let this job go on without another agent's review; the record says so.";

describe('a job released from another agent’s review', () => {
  it('is offered only when it is listed, and sends exactly that answer', () => {
    const drawn = contractChoices([RELEASE, STOP], (k) => k).choices;
    expect(drawn.map((c) => c.label)).toEqual([RELEASE_REVIEW_LABEL, 'Stop']);
    expect(drawn[0]).toMatchObject({ decision: { approve: true, action: 'release_review' }, note: 'none' });
    expect(drawn[0]!.title).toContain('the review by another agent is missing');
    expect(contractChoices([STOP], (k) => k).choices.map((c) => c.label)).toEqual(['Stop']);
  });
  it('the question is crew’s sentence at every kind of hold, and before that the job says what it needs', () => {
    for (const kind of ['review_required', 'escalation', undefined]) expect(plainGateQuestion(SAYS, kind)).toBe(SAYS);
    expect(plainGateQuestion('REVIEW_REQUIRED: step 2 needs an independent review by another agent for this version.', 'review_required')).toContain('needs a review by another agent');
  });
  it('the preview before Undo says what stays missing', () => {
    expect(describeDecision({ approve: true, action: 'release_review' } as never).preview).toMatch(/without another agent’s review.*review is missing.*the sending are asked separately/);
  });
});

describe('at a hand-over that waits for the review', () => {
  const RUN = 'r-release';
  const SENDS = `${SAYS} Nothing is sent by this: you are asked about the sending separately.`;
  const show = (prompt: string, actions: GateAction[]) => {
    useGateStore.setState({ gates: { [RUN]: gateFromInfo({ runId: RUN, ord: 2, prompt, lifecycle: 'open', receivedAt: new Date().toISOString(), gateKind: 'deliver', actions } as never) } });
    render(<ProposalCard chain={null as never} view={makeView({ id: RUN, status: 'awaiting_human', problem: 'Add a lamp page', clis: ['claude'], repo_ref: 'lamp-shop' }, [
      makeUnit({ id: `${RUN}:build`, session_id: RUN, ord: 1, stage: 'build', role: 'creator', status: 'done', assigned_cli: 'claude' }),
      makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 2, stage: 'build', phase_ref: 'deliver', role: 'neutral', status: 'pending' }),
    ])} />);
  };
  beforeEach(() => { useCapabilities.setState({ gateActions: true } as never); });
  afterEach(() => { cleanup(); useGateStore.setState({ gates: {} }); });
  it.each([[SENDS, SENDS], ['Approve delivery before unit 2 runs. Pushes branch wicked/x to o/r.', RELEASE_AT_DELIVERY]])('asks about the review and never says "ready to hand it over" (%s)', (prompt, says) => {
    show(prompt, [RELEASE, STOP]);
    expect(screen.getByTestId('session-proposal-text')).toHaveTextContent(says);
    const card = screen.getByTestId('session-proposal');
    expect(card).toHaveTextContent(RELEASE_REVIEW_LABEL);
    expect(card).not.toHaveTextContent(/Ready to hand it over|Pushes your changes/);
  });
  it('the hand-over question says that no other agent reviewed the work, only when Crew says so', () => {
    expect(plainGateQuestion('Approve delivery before unit 3 runs.\n\nNo other agent has accepted this work as it is now.', 'deliver')).toBe('Approve the hand-over. No other agent has accepted this work as it is now.');
    expect(plainGateQuestion('Approve delivery before unit 3 runs.', 'deliver')).toBe('Approve the hand-over');
  });
});
