import { describe, expect, it } from 'vitest';
import type { CoreEvent, SessionView } from '../src/api/types.js';
import {
  answerWords, confidenceNotes, finishedReviewers, answerCheck, claimState, completedAnswerSteps, heldAnswerSteps, replyPreview, reportedRuleIssues, reviewConclusion, evaluatorFace, conciseAnswer, conciseOutput, sourcedReportText, CONCISE_LINES, decisionMessages, finalWords, planSteps, stepMessages, stepWord, testCountOf,
} from '../src/board/runConversation.js';
import type { ChainModel } from '../src/board/chainModel.js';
import { isReviewUnit } from '../src/board/responder.js';

/** The service's result for another agent's accepting review (`WorkUnit.review`), as Studio reads it. */
const CONFIRMED = { fact: 'another_agent', decidedIn: null, scale: { min: 0, max: 10 }, policy: { version: 1 }, reviewed: true, independent: true, checked: true, level: 7, line: 'SERVICE LINE', words: 'SERVICE LINE', rating: null, explanation: '', tone: 'good', required: null, judge: null, verdict: null, attempt: null, version: 1 };

const RUN = 'r-1';

function unit(key: string, ord: number, status: string, cli: string | null, stage = 'build', role = 'neutral'): SessionView['units'][number] {
  return {
    id: `${RUN}:${key}`, session_id: RUN, ord, description: key, stage, role, assigned_cli: cli, assigned_invocation: null,
    council_task_ref: null, routing: null, denial_reason: null, phase_ref: key, conformance_ref: null, phase_status: null,
    collection_scope: null, status,
  } as unknown as SessionView['units'][number];
}

function run(status: string, units: SessionView['units'], extra: Record<string, unknown> = {}): SessionView {
  return { session: { id: RUN, status, problem: 'fix it', clis: ['claude'], unit_ix: 0, ...extra }, units } as unknown as SessionView;
}

const EMPTY_CHAIN: ChainModel = { source: 'units', steps: [], proposed: false, transportLine: null, done: 0, total: 0, checked: null };

describe('the run as a conversation (DES-CHAT-NATIVE-RUN)', () => {
  it('each finished step speaks once, in run order; the planning and deliver steps do not', () => {
    const view = run('completed', [
      unit('deliver', 4, 'done', null), unit('review', 3, 'done', 'codex', 'review', 'evaluator'),
      unit('pa-scope', 0, 'done', 'claude', 'recon'), unit('understand', 1, 'done', 'claude', 'recon'),
      unit('build', 2, 'rejected', 'claude'), unit('test', 5, 'pending', null),
    ]);
    expect(stepMessages(view)[1]!.version).toBe('rejected:0'); // a step that runs again is read again
    expect(stepMessages(view).map((s) => [s.key, s.label, s.cli, s.state])).toEqual([
      ['understand', 'Research', 'claude', 'done'], ['build', 'Build', 'claude', 'rejected'], ['review', 'Review', 'codex', 'done'],
    ]);
  });

  it('a step’s words are versioned by ITS OWN dispatches, not the run’s cursor attempt (codex r2 #1)', () => {
    const view = run('executing', [unit('review', 1, 'done', 'codex', 'review'), unit('build', 2, 'pending', null)], { attempt: 0 });
    const ev = (ord: number, attempt: number) => ({ type: 'unitDispatched', ord, attempt }) as unknown as CoreEvent;
    expect(stepMessages(view, [ev(1, 0)])[0]!.version).toBe('done:1');
    // The review ran again; the cursor then moved on and its attempt reset to 0: the review is still its 2nd try.
    expect(stepMessages(view, [ev(1, 0), ev(1, 1), ev(2, 0)])[0]!.version).toBe('done:2');
  });

  it('keeps the earlier review failure out of the chat while the replacement attempt runs', () => {
    const review = unit('review', 1, 'rejected', 'opencode', 'review');
    const view = run('executing', [review], { attempt: 2 });
    const events = [
      { type: 'unitDispatched', ord: 1, attempt: 2 },
      { type: 'unitExecuting', ord: 1 },
      { type: 'stepFailed', ord: 1, attempt: 1 },
    ] as CoreEvent[];
    expect(stepMessages(view, events)).toEqual([]);
    const settled = [...events, { type: 'stepFailed', ord: 1, attempt: 2 } as CoreEvent];
    expect(stepMessages(view, settled)[0]?.state).toBe('rejected');
    expect(stepMessages(run('awaiting_human', [review]), events)[0]?.state).toBe('rejected');
  });

  it('the plan is the chain’s steps, else the units’ (without the planning step)', () => {
    const view = run('executing', [unit('pa-scope', 0, 'done', 'claude'), unit('understand', 1, 'pending', null), unit('security_review', 2, 'pending', null)]);
    expect(planSteps(view, EMPTY_CHAIN)).toEqual(['Research', 'Security check']);
    const chain = { ...EMPTY_CHAIN, steps: [{ id: 'build', catalog: 'build', block: 'build', label: 'Build', state: 'todo', addedBy: 'pa' }, { id: 'x', catalog: 'x', block: 'tool', label: 'Gone', state: 'struck', addedBy: 'pa' }] } as ChainModel;
    expect(planSteps(view, chain)).toEqual(['Build']);
    expect(stepWord('walkthrough_review#2')).toBe('Walkthrough');
  });

  it('your gate answers come from the event log, worded by what was asked', () => {
    const events = [
      { type: 'awaitingHuman', ord: 1, prompt: 'Approve plan rev 1 before unit 1 runs', ts: 1 },
      { type: 'gateDecided', ord: 1, allow: true, ts: 2 },
      { type: 'awaitingHuman', ord: 3, prompt: 'Unit 3 verdict is NOT PASS', ts: 3 },
      { type: 'gateDecided', ord: 3, allow: false, ts: 4 },
      // The engine passed step 5 itself: nobody approved it, so nothing is said for it.
      { type: 'gateDecided', ord: 5, allow: true, ts: 5 },
    ] as unknown as CoreEvent[];
    expect(decisionMessages(events)).toEqual([
      { ord: 1, at: 2, text: 'Approved the plan', by: 'you' }, { ord: 3, at: 4, text: 'Sent it back', by: 'you' },
    ]);
    expect(decisionMessages(null)).toEqual([]);
  });

  it('(J4 0.16.6) the job\'s own rounds are the job\'s: "The job retried automatically", never your "Sent it back"', () => {
    // Run 115fabdb ord 6: the floor failed, the engine sent it back itself (the automatic floor round), the no-change
    // answer failed again and the engine asked you; you answered with your own judgment.
    const events = [
      { type: 'gateDecided', ord: 6, allow: false, ts: 10 },
      { type: 'unitReworkAmended', ord: 6, ts: 11 }, { type: 'resumed', ord: 6, ts: 11 },
      { type: 'gateDecided', ord: 6, allow: false, ts: 20 },
      { type: 'gateEscalated', ord: 6, ts: 20 }, { type: 'awaitingHuman', ord: 6, prompt: 'Unit 6 failed its deterministic floor', ts: 20 },
      { type: 'resumed', ord: 6, ts: 30 }, { type: 'gateDecided', ord: 6, allow: true, ts: 30 },
    ] as unknown as CoreEvent[];
    expect(decisionMessages(events)).toEqual([
      { ord: 6, at: 10, text: 'The job retried automatically', by: 'job' },
      { ord: 6, at: 30, text: 'Approved', by: 'you' },
    ]);
  });

  it('a step’s output is concise: the verdict header is lifted, long output is cut at a paragraph, never in a fence', () => {
    const short = conciseOutput('\u001b[32mVERDICT: PASS\u001b[0m\n\nLooks right.');
    expect(short).toEqual({ text: 'Looks right.', more: false, verdict: 'pass' });
    const long = conciseOutput(['Para one.', '', ...Array.from({ length: 30 }, (_, i) => `line ${i}`)].join('\n'));
    expect(long.more).toBe(true);
    expect(long.text).toBe('Para one.');
    const fenced = conciseOutput(['Intro.', '', '```ts', ...Array.from({ length: CONCISE_LINES + 4 }, (_, i) => `x${i}`), '```'].join('\n'));
    expect(fenced.more).toBe(true);
    expect(fenced.text).toBe('Intro.');
    expect(fenced.text).not.toContain('```');
  });

  it('a cut never leaves a heading over nothing: the report\u2019s Commands run table is not shown as an empty section (run b445c17e)', () => {
    // The governed-worker report shape every step writes: What I did, then Commands run + a table.
    const report = [
      '## What I did', '', '**Role:** Neutral (scope).', '', '**Files read (no writes):**', '- `README.md`', '- `src/math.js`',
      '- `test/math.test.js`', '- `tmp/` (empty)', '', '## Commands run', '', '| Command | Exit |', '|---|---|',
      '| `ls -la` | 0 |', '| `git log --oneline -5` | 0 |', '', '## Counts', '', 'derived 0 / submitted 0 / failed 0',
    ].join('\n');
    const c = conciseOutput(report);
    expect(c.more).toBe(true);
    expect(c.text).not.toMatch(/Commands run\s*$/);
    expect(c.text).not.toContain('## Commands run');
    expect(c.text.endsWith('- `tmp/` (empty)')).toBe(true);
    // A bold-only label is a heading too.
    const bold = conciseOutput(['Para one.', '', '**Commands run:**', '', ...Array.from({ length: 30 }, (_, i) => `| c${i} | 0 |`)].join('\n'));
    expect(bold.text).toBe('Para one.');
    // Output that is nothing but a heading before the cut still shows something: the limit cut.
    const onlyHead = conciseOutput(['## Commands run', '', '| Command | Exit |', '|---|---|', ...Array.from({ length: 30 }, (_, i) => `| c${i} | 0 |`)].join('\n'));
    expect(onlyHead.text.startsWith('## Commands run')).toBe(true);
    expect(onlyHead.text).toContain('| c0 | 0 |');
  });

  it('the final message is plain words: tests, the approving reviewer, the pull request', () => {
    const view = run('completed', [unit('review', 1, 'done', 'codex', 'review', 'evaluator'), unit('build', 0, 'done', 'claude')],
      { delivery: 'delivered', deliverUrl: 'https://github.com/acme/shop/pull/12' });
    const reviewers = finishedReviewers(view, isReviewUnit, () => CONFIRMED, CONFIRMED).approved;
    expect(reviewers).toEqual(['codex']);
    // A review the service does not confirm, for the step or for the job, approved nothing: codex only took part.
    for (const [step, job] of [[undefined, CONFIRMED], [CONFIRMED, undefined], [null, CONFIRMED], [{ ...CONFIRMED, independent: false }, CONFIRMED]] as const) {
      expect(finishedReviewers(view, isReviewUnit, () => step, job)).toEqual({ approved: [], tookPart: ['codex'] });
    }
    const w = finalWords(view, { done: 2, total: 2 }, { passed: true, tests: testCountOf('QE acceptance passed: 38 tests pass'), nothing: false, reviewers });
    expect(w.lead).toBe('Done');
    expect(w.line).toBe('Tests pass (38), and codex reviewed and approved it. Pull request #12 is open.');
    expect(w.line).not.toMatch(/QE|acceptance/i);
    expect(w.pr).toEqual({ url: 'https://github.com/acme/shop/pull/12', number: '12' });
  });

  it('says what did not happen, honestly: nothing checked, checks failed, a stop, nothing pushed', () => {
    const stranded = run('completed', [unit('build', 0, 'done', 'claude'), unit('deliver', 1, 'done', null)], { delivery: 'stranded' });
    const plain = finalWords(stranded, { done: 2, total: 2 }, { passed: null, tests: null, nothing: true, reviewers: [] });
    expect(plain.line).toMatch(/^Nothing checked this work\./);
    const failed = finalWords(run('failed', [unit('build', 0, 'done', 'claude')]), { done: 1, total: 3 }, { passed: false, tests: null, nothing: false, reviewers: [] });
    expect(failed).toMatchObject({ lead: 'Stopped', line: 'It stopped after 1 of 3 steps. The checks did not pass.', pr: null });
    const reviewedOnly = finalWords(run('completed', []), { done: 0, total: 0 }, { passed: null, tests: null, nothing: false, reviewers: ['codex', 'pi'] });
    expect(reviewedOnly.line).toBe('Reviewed and approved by codex and pi.');
    const tookPart = finalWords(run('completed', []), { done: 0, total: 0 }, { passed: null, tests: null, nothing: true, reviewers: [], tookPart: ['codex'], review: { ...CONFIRMED, reviewed: false, independent: false } });
    expect(tookPart.line).toBe('codex finished a review step. SERVICE LINE.');
  });
});

describe('read-only job replies in Chat', () => {
  it('includes the answer under a heading and leaves later sections for expansion', () => {
    const start = '## What you need\n\n**Guests:** list each party and whether it is confirmed.';
    const text = start + '\n\n## Details\n\n' + 'extra '.repeat(250);
    expect(replyPreview(text)).toBe(start);
    expect(replyPreview('## Heading\n\n**Group**\n\nThree guests.\n\n' + 'word '.repeat(200))).toContain('Three guests.');
    expect(replyPreview('x'.repeat(900))).toHaveLength(481);
  });
  it('keeps advisory findings visible alongside a passing verdict and ignores examples', () => {
    const output = [
      'ITEM 1: PASS — correct', '~~~text', 'RULE EXAMPLE: BROKEN — ignore this', '~~~',
      'RULE RVWL-1004: BROKEN — Missing a checklist. This is report-only.',
      'RULE MCPS-1001: N/A', 'RULE RVWL-1002: KEPT', 'VERDICT: PASS',
    ].join('\n');
    expect(reportedRuleIssues(output)).toEqual(['RVWL-1004 · Missing a checklist. This is report-only.']);
    expect(evaluatorFace(output, 'Review')?.tone).toBe('pass');
  });
  const answer = { ...unit('brief', 1, 'done', 'claude'), catalog: 'understand' };
  const check = { ...unit('check', 2, 'done', 'codex', 'review', 'evaluator'), catalog: 'critique' };
  it('shows a held check beside the provisional answer without turning the reply into completed work', () => {
    const held = run('awaiting_human', [answer, { ...check, status: 'rejected' }]);
    const steps = heldAnswerSteps(held);
    expect(steps.map(s => s.state)).toEqual(['done', 'rejected']);
    expect(steps.map(s => s.review)).toEqual([false, true]);
    expect(completedAnswerSteps(held)).toEqual([]);
    expect(claimState(answerCheck(held, steps), false, '47 folders.')).toBe('held');
    expect(heldAnswerSteps(run('executing', held.units))).toEqual([]);
    expect(heldAnswerSteps(run('awaiting_human', [answer, check]))).toEqual([]);
    expect(heldAnswerSteps(run('awaiting_human', [{ ...answer, executes_code: true }, { ...check, status: 'rejected' }]))).toEqual([]);
    expect(heldAnswerSteps(run('awaiting_human', [answer, { ...check, id: 'different:check', status: 'rejected' }]))).toEqual([]);
  });
  it('takes the review from the service, never from the report, and only for the saved attempts', () => {
    const solo = run('completed', [answer]);
    expect(claimState(answerCheck(solo, completedAnswerSteps(solo)), false, '42.')).toBe('recorded');
    const simple = run('completed', [answer, check]);
    expect(claimState(answerCheck(simple, completedAnswerSteps(simple)), false, '42.')).toBe('limited');
    const verified = { ...check, phase_status: 'approved', assurance: {
      independence: 'independent', ran: ['distinct_evaluator'], attempt: 1,
      roles: [{ role: 'evaluator', ord: 2, filled: 'real', state: 'answered', seat: 'codex', attempt: 1, standIn: null }],
    } } as unknown as SessionView['units'][number];
    const writer = { ...answer, assurance: { attempt: 0 } } as unknown as SessionView['units'][number];
    const view = { ...run('completed', [writer, verified]), review: CONFIRMED } as SessionView;
    const captured = { answer: 0, review: 1 };
    const read = answerCheck(view, completedAnswerSteps(view));
    expect(claimState(read, true, '45 folders.')).toBe('checking');
    expect(claimState(read, false, '45 folders.', captured)).toBe('recorded');
    for (const earlier of [undefined, { answer: 0, review: 0 }, { answer: 1, review: 1 }]) {
      expect(claimState(read, false, '45 folders.', earlier)).toBe('limited');
    }
    // The service does not confirm a review, or does not say. An approved check by a different helper keeps the answer on
    // offer for the next job, as before; its words are still the service's.
    for (const review of [undefined, { ...CONFIRMED, reviewed: false }]) {
      const open = { ...view, review } as SessionView;
      const held = answerCheck(open, completedAnswerSteps(open));
      expect(claimState(held, false, '45 folders.', captured)).toBe('older');
      expect(confidenceNotes('older', held)).toBe('The job records a separate evaluator for this answer. Open the review for its scope and any caveats.');
      expect(answerWords('older', held.result)).not.toMatch(/independently|passed/i);
      // Without that record, or after a "no", it is not offered.
      expect(claimState({ ...held, independent: false }, false, '45 folders.', captured)).toBe('unreviewed');
    }
    // The service's own word wins over the older fields: nothing to review, not known, does not count, asked for changes.
    const open = { ...CONFIRMED, reviewed: false, independent: false };
    for (const review of [null, { ...open, checked: null }, { ...open, checked: false }, { ...open, verdict: { words: 'Review did not pass' } }]) {
      const said = { ...view, review } as SessionView;
      const read = answerCheck(said, completedAnswerSteps(said));
      expect([review, claimState(read, false, '45 folders.', captured)]).toEqual([review, 'unreviewed']);
      expect(confidenceNotes('unreviewed', read)).toContain('Check the source and reviewer’s notes before using this result.');
    }
    expect(claimState(read, false, 'I cannot see the opening count.', captured)).toBe('limited');
    expect(claimState(read, false, 'Opening balance unverified.', captured)).toBe('limited');
    expect(claimState(answerCheck(solo, completedAnswerSteps(solo)), false, 'Not yet confirmed.')).toBe('limited');
    const stale = run('completed', [answer, { ...verified, assigned_cli: 'claude' }]);
    expect(answerCheck(stale, completedAnswerSteps(stale)).independent).toBe(false);
    const moved = run('completed', [answer, { ...verified, assurance: { ...verified.assurance!, attempt: 2 } }]);
    expect(answerCheck(moved, completedAnswerSteps(moved)).independent).toBe(false);
  });

  it('pairs the stored answer with the actual reviewer and changes the read key on retry', () => {
    const completed = completedAnswerSteps(run('completed', [check, answer], { attempt: 1 }));
    expect(completed.map((s) => [s.cli, s.key, s.review])).toEqual([['claude', 'brief', false], ['codex', 'check', true]]);
    expect(completedAnswerSteps(run('completed', [answer], { attempt: 2 }))[0]!.version).not.toBe(completed[0]!.version);
    expect(completedAnswerSteps(run('completed', [answer]))).toHaveLength(1);
  });
  it('skips a preparatory scope without shifting a plan onto its reviewer', () => {
    const scope = { ...answer, id: RUN + ':scope', ord: 0 };
    const plan = { ...answer, id: RUN + ':plan' };
    const view = run('completed', [check, plan, scope], { workflow_id: 'plan' });
    expect(completedAnswerSteps(view).map(({ key, ord, review }) => [key, ord, review]))
      .toEqual([['plan', 1, false], ['check', 2, true]]);
    expect(stepMessages(view).map(step => step.key)).toEqual(['plan', 'check']);
  });
  it('recognizes scope as the analysis for a read-only review, without exposing a planning or delivery step', () => {
    const scope = { ...answer, id: RUN + ':scope' };
    for (const workflow_id of ['privacy-review', 'security-review', 'compliance-review']) {
      const view = run('completed', [scope, check], { workflow_id });
      expect(completedAnswerSteps(view).map(({ key, review }) => [key, review])).toEqual([['scope', false], ['check', true]]);
    }
    for (const key of ['pa-scope', 'deliver']) {
      expect(completedAnswerSteps(run('completed', [{ ...answer, id: RUN + ':' + key }, check]))).toEqual([]);
    }
    expect(stepMessages(run('completed', [{ ...scope, executes_code: true }, check])).map(s => s.key)).toEqual(['check']);
    expect(completedAnswerSteps(run('completed', [scope, { ...check, id: RUN + ':deliver' }]))).toEqual([]);
  });
  it('never presents an unfinished step or another deliverable as the answer', () => {
    for (const status of ['awaiting_human', 'executing', 'failed', 'cancelled']) {
      expect(completedAnswerSteps(run(status, [answer, check]))).toEqual([]);
    }
    for (const patch of [{ catalog: 'build' }, { tool_cmd: ['run'] }, { executes_code: true },
      { status: 'rejected' as const }, { id: 'another:brief' }, { assigned_cli: null }]) {
      expect(completedAnswerSteps(run('completed', [{ ...answer, ...patch }, check]))).toEqual([]);
    }
    expect(completedAnswerSteps(run('completed', [check]))).toEqual([]);
  });
  it('keeps a concise review conclusion and the answer above the output contract', () => {
    const lead = '**13 confirmed.**\n\nFinch and Wren confirmed. Heron undecided.';
    const evidence = '\n\n### Review evidence\n\nITEM 1: PASS\nVERDICT: PASS';
    expect(reviewConclusion(lead + evidence)).toBe(lead);
    expect(reviewConclusion('**Role:** Evaluator' + evidence)).toBeNull();
    expect(reviewConclusion('## Title' + evidence)).toBeNull();
    expect(reviewConclusion(lead)).toBeNull();
    expect(reviewConclusion('x'.repeat(600) + evidence)).toBeNull();
    const main = '## Result\n\n' + lead;
    const raw = 'Role: neutral (count).\n**Role:** neutral (count).\n\n' + main + '\n\n## Output contract\nNo changes.';
    expect(conciseAnswer(raw)).toMatchObject({ text: main, more: true });
  });
  it('can read the answer after a numbered work log with its stated assumptions', () => {
    const body = ['**Role:** Neutral (calculation).', '## 1. What you did\nI calculated the total.',
      '## 2. Commands run\nNone.', '## 3. Counts\nDerived 1.',
      '## 4. Calculation\n' + 'Checked.\n'.repeat(16),
      '**Answer: 45 blue folders remain.**', '## 5. Not done, skipped, open\n- I assumed the new ones are blue.'].join('\n\n');
    expect(conciseAnswer(body)).toEqual({
      text: '**Answer: 45 blue folders remain.**\n\n- I assumed the new ones are blue.', more: true, verdict: null,
    });
    const review = '## Arithmetic review\n\n**45 blue folders remain.**\n\n### 1. What I did\nI checked the count.';
    expect(reviewConclusion(review)).toBe('**45 blue folders remain.**');
    for (const partial of [body.replace('Calculation', 'History'), body.replace('Commands run', 'Risks'),
      body.replace('Neutral', 'Evaluator'), body.replace('None.', '~~~md\nNone.')]) {
      expect(conciseAnswer(partial)).toEqual(conciseOutput(partial));
    }
  });
  it('leads with the actual final value when a report uses a label on one line and the answer on the next', () => {
    const body = '**Figures from the brief**\n' + '| item | qty |\n'.repeat(16);
    const notes = '**Check:** 45 + 15 = 60.\n\n**Assumptions**\n- All figures are for the same item.';
    const raw = body + '\n' + notes + '\n\n**Counts:** 1 derived\n\nAnswer\n45';
    expect(conciseAnswer(raw)).toEqual({ text: '**Answer**\n\n45\n\n' + notes, verdict: null, more: true });
    expect(conciseAnswer(raw + '\nThis was only a sample.')).toEqual(conciseOutput(raw + '\nThis was only a sample.'));
  });
  it('keeps the amount and its disputed basis together without promoting arbitrary numbers', () => {
    const tables = '**Role:** Neutral (count).\n\n## Figures from the brief\n\n' + '| Input | 3 |\n'.repeat(17);
    const calculation = '\n## Calculation\n\n45 + 7 − 5 = 47\n\n';
    const result = '**47 blue folders remain.**';
    const evidence = '\n\n## Verification against the previous result\n\nThis does not confirm the opening balance.\n\n## Assumptions\n45 is unverified.';
    const raw = tables + calculation + result + evidence;
    expect(conciseAnswer(raw)).toEqual({ text: result + evidence, more: true, verdict: null });
    for (const unsafe of [raw.replace('Neutral', 'Evaluator'), raw.replace('Verification', 'History'),
      raw.replace('45 +', '~~~md\n45 +'), raw.replace('45 +', '**10 other items.**\n\n45 +')]) {
      expect(conciseAnswer(unsafe)).toEqual(conciseOutput(unsafe));
    }
  });
  it('retains findings in order after process sections and keeps an unknown warning visible', () => {
    const findings = '## Findings\nFirst issue.\n\n## Next steps\nFollow up.';
    const raw = 'Role: neutral (review).\n## What I did\nRead the brief.\n## Commands run\nNone.\n## Counts\n1.\n' + findings;
    expect(conciseAnswer(raw)).toEqual({ text: findings, more: true, verdict: null });
    const caution = raw.replace('Counts', 'Caution');
    expect(conciseAnswer(caution)).toEqual(conciseOutput(caution));
  });
  it('opts in only for the synthesis output of an actual sourced report', () => {
    const synthesis = { ...answer, id: RUN + ':synthesize' };
    expect(completedAnswerSteps(run('completed', [synthesis, check],
      { workflow_id: 'sourced-report' })).map(step => Boolean(step.sourcedReport))).toEqual([true, false]);
    expect(completedAnswerSteps(run('completed', [synthesis]))[0]?.sourcedReport).toBeUndefined();
    expect(completedAnswerSteps(run('completed', [answer], { workflow_id: 'sourced-report' }))[0]?.sourcedReport).toBeUndefined();
  });
  it('reads one unambiguous source packet, leaving failed, malformed or quoted examples alone', () => {
    const data = { schema: 1, question: 'How many?', lens: 'research', claims: [], sources: [], stopped: null, report: '## Total\n8 [C2].' };
    const packet = '```json\n' + JSON.stringify(data) + '\n```';
    expect(sourcedReportText('Notes\n\n' + packet + '\n\nDone')).toBe(data.report);
    const receipt = '```json\n' + JSON.stringify({ lens: 'research', ok: true, stopped: null,
      counts: { claims: 1 }, findings: [], unchecked: [] }) + '\n```\n';
    expect(sourcedReportText(receipt + packet)).toBe(data.report);
    for (const other of [receipt.replace('true', 'false'), receipt.replace('research', 'estimate'),
      receipt.replace('[]', '[1]'), receipt.replace('unchecked":[]', 'unchecked":[1]'), receipt + receipt]) {
      expect(sourcedReportText(other + packet)).toBeNull();
    }
    expect(sourcedReportText(packet.replaceAll('\n', '\r\n'))).toBe(data.report);
    for (const raw of ['> ' + packet, '~~~~md\n' + packet + '\n~~~~', packet + '\n' + packet,
      packet.replace('null', '"missing evidence"'), packet.replace('sources', 'inputs'),
      packet.replace('schema":1', 'schema":2'), packet.slice(0, -2), '```json\n{\n```', 'plain']) {
      expect(sourcedReportText(raw)).toBeNull();
    }
  });
  it('leads with the actual brief, keeping the report behind Show all', () => {
    const body = '## Brief\n\nMira has two copies.\n\n**Open**\nThe date is unresolved.';
    const raw = '**Role:** Neutral (read-only).\n\n' + body + '\n\n## Commands run\nNone.';
    expect(conciseAnswer(raw)).toEqual({ text: body, more: true, verdict: null });
    for (const plain of [body, '## Commands run\nThese are the commands.', raw.replace('## Brief', 'Before proceeding, stop.'),
      raw.replace('Mira', '~~~md\nMira')]) expect(conciseAnswer(plain)).toEqual(conciseOutput(plain));
  });
});
