/**
 * A repository floor that let a step through with no check to run tested nothing: both cards that show a floor say so in
 * the headline, in a neutral tone. Told apart from one real passing check, and from a failure before any check ran.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';
import { DeliverLift } from '../src/components/DeliverLift.js';
import type { DeliverLiftView } from '../src/components/deliverLiftModel.js';
import { GateVerdict } from '../src/components/GateVerdict.js';
import { floorOf, gateVerdict } from '../src/components/gateVerdictModel.js';

const CHECK = { name: 'test', exitCode: 0, durationMs: 1200, source: 'package.json', timedOut: false };
const NEUTRAL = { color: 'var(--ink-muted)' };
const GREEN = { color: 'var(--status-done)' };
const RED = { color: 'var(--status-fail)' };

const floorEvent = (passed: boolean, checks: unknown[], skipped: string[] = []): CoreEvent => ({
  type: 'repoChecksEvaluated', session: 'r1', ord: 1, attempt: 0, passed, criterion: 'repository checks pass', checks, skipped,
} as unknown as CoreEvent);

afterEach(cleanup);

describe('the gate verdict', () => {
  function show(passed: boolean, checks: unknown[], over: Record<string, unknown> = {}, skipped: string[] = []): void {
    const events = [floorEvent(passed, checks, skipped), {
      type: 'gateEvaluated', session: 'r1', ord: 1, criterion: 'repository checks pass', hasDeterministicFloor: true,
      deterministicPass: passed, agentVerdict: passed ? 'pass' : null, agentReasoning: null, evaluatorPass: null, evaluatorPolicies: [],
      denialReason: passed ? null : 'the floor could not start', denial: null, combined: passed, judgeCli: passed ? 'codex' : null, judgeDistinct: true, ...over,
    } as unknown as CoreEvent];
    render(<GateVerdict view={gateVerdict(events, 1)!} phase="build" />);
  }
  const floor = () => screen.getByTestId('gate-verdict-floor');

  it('no check at all: the headline and the floor say none ran, in a neutral tone', () => {
    show(true, []);
    expect(screen.getByText('Build went through its gate. No repository checks ran.')).toBeInTheDocument();
    expect(floor()).toHaveAttribute('data-floor', 'not_run');
    expect(screen.getByText('No repository checks ran')).toHaveStyle(NEUTRAL);
    expect(floor()).toHaveTextContent('The engine detected no repository checks for this step.');
    expect(floor()).not.toHaveTextContent(/pass$|— pass/);
    expect(screen.getByTestId('gate-verdict-layers')).toHaveTextContent('no repository check result');
  });

  it('no check at all and no judge: never "repository checks ran", and still said as not reviewed', () => {
    show(true, [], { combined: true, agentVerdict: null, judgeCli: null, ungated: true, ungatedReason: 'no eligible judge seat' });
    expect(screen.getByTestId('gate-verdict')).toHaveAttribute('data-verdict', 'ungated');
    expect(screen.getByText('No repository checks ran for build, and no independent review ran')).toBeInTheDocument();
    expect(screen.getByTestId('gate-verdict-ungated')).toHaveTextContent('no repository checks ran and no judge reviewed the work');
  });

  it('one real passing check: a green pass', () => {
    show(true, [CHECK]);
    expect(screen.getByText('Checks passed for build')).toBeInTheDocument();
    expect(floor()).toHaveAttribute('data-floor', 'pass');
    expect(screen.getByText('repository checks — pass')).toHaveStyle(GREEN);
  });

  it('a failure before any check ran stays a red failure', () => {
    show(false, []);
    expect(screen.getByText('Build was stopped by a check')).toBeInTheDocument();
    expect(floor()).toHaveAttribute('data-floor', 'fail');
    expect(screen.getByText('repository checks — fail')).toHaveStyle(RED);
    expect(floor()).toHaveTextContent('the floor failed before any check ran');
  });

  it('skipped checks are still listed when none gave a result', () => {
    show(true, [], {}, ['lint']);
    expect(floor()).toHaveTextContent('No repository check gave a result for this step.');
    expect(screen.getByTestId('gate-verdict-skipped')).toHaveTextContent('lint');
  });
});

describe('the delivery card', () => {
  function show(passed: boolean, checks: unknown[], skipped: string[] = []): HTMLElement {
    const view: DeliverLiftView = {
      ord: 5, attempt: 0, outcome: 'lifted', baseRef: 'origin/main', baseBefore: 'aaaaaaa1', baseAfter: 'ccccccc1',
      treeBefore: 'bbbbbbb1', treeAfter: 'ddddddd1', conflicts: [], note: null, reverify: floorOf(floorEvent(passed, checks, skipped)), failure: null,
    };
    render(<DeliverLift view={view} />);
    return screen.getByTestId('deliver-lift-floor');
  }

  it('no check at all: says none ran on the tree that would ship, in a neutral tone', () => {
    const floor = show(true, []);
    expect(floor).toHaveAttribute('data-floor', 'not_run');
    expect(screen.getByText('No repository checks ran on the tree that would ship')).toHaveStyle(NEUTRAL);
    expect(floor).toHaveTextContent('The engine detected no repository checks for this tree.');
    expect(floor).not.toHaveTextContent('— pass');
  });

  it('one real passing check: a green pass', () => {
    expect(show(true, [CHECK])).toHaveAttribute('data-floor', 'pass');
    expect(screen.getByText('repository checks re-run on the tree that would ship — pass')).toHaveStyle(GREEN);
  });

  it('a failure before any check ran stays a red failure', () => {
    const floor = show(false, []);
    expect(floor).toHaveAttribute('data-floor', 'fail');
    expect(screen.getByText('repository checks re-run on the tree that would ship — fail')).toHaveStyle(RED);
    expect(floor).toHaveTextContent('the re-verify failed before any check ran');
  });

  it('skipped checks are still listed when none gave a result', () => {
    expect(show(true, [], ['lint'])).toHaveTextContent('No repository check gave a result for this tree.');
    expect(screen.getByTestId('deliver-lift-skipped')).toHaveTextContent('lint');
  });
});
