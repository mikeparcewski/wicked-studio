/**
 * Two helpers that run the same AI tool are one helper to crew: it keeps one and leaves the other off the job, naming
 * it in `leftOut` on its stand-in question (409) and on its launch answer (201). Studio never offers the helper crew
 * just left out as one to pick, and shows crew's sentence.
 *
 * The 409 body is the writer's output of `stand-in-choice-picked-one.crew.json`; `leftOut` is crew's `SeatLeftOut`
 * with the sentence its `oneSeatPerLogin` writes.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import type { RosterSeat } from '../src/api/types.js';
import { helperNamer, standInChoiceOf, standInChoiceWords } from '../src/board/standIn.js';
import { LeftOutNote } from '../src/components/session/LeftOutNote.js';
import { StandInChoice } from '../src/components/StandInChoice.js';
import { useLaunchNotices } from '../src/store/launchNotices.js';

const CHOICE = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/stand-in-choice-picked-one.crew.json'), 'utf8')) as { body: Record<string, unknown> };
const CLAUDE = (CHOICE.body['preflight'] as { signedIn: string[] }).signedIn[0]!;
const CLAUDE_2 = 'claude-2';
const WHY = 'Claude 2 runs the same CLI as Claude, so Crew does not count it as an independent reviewer and it is not on this job.';
const LEFT_OUT = [{ seat: CLAUDE_2, sharesWith: CLAUDE, why: WHY }];
const refusal = (leftOut?: unknown) => standInChoiceOf(new ApiError(409, 'x', { ...CHOICE.body, ...(leftOut === undefined ? {} : { leftOut }) }))!;

const seat = (key: string, display: string): RosterSeat =>
  ({ key, display_name: display, binary: key, enabled_for_council: true, health: { status: 'active', since: 'x' }, signed_in: true, auth: 'signed_in' }) as RosterSeat;
const name = helperNamer([seat(CLAUDE, 'Claude'), seat(CLAUDE_2, 'Claude 2'), seat('codex', 'Codex')]);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the stand-in card', () => {
  it('Claude and Claude 2 only: Claude 2 is never suggested, its reason is shown, and signing in is the way on', () => {
    const w = standInChoiceWords(refusal(LEFT_OUT), name, [CLAUDE, CLAUDE_2]);
    expect(w.leftOut).toEqual([WHY]);
    expect(w.why).not.toMatch(/Claude 2/);
    expect(w.choices.map((c) => c.id)).toEqual(['job', 'always', 'sign_in', 'cancel']);
    expect(w.title).toBe('Only one helper can check this job');
    // Claude 2 is signed in too, so the card may not say Claude is the only one.
    expect(w.why).not.toMatch(/only helper signed in/);
    expect(w.why).toMatch(/^Only Claude can take this job\./);
  });

  it('Codex signed in as well: Codex is the one to pick, Claude 2 still is not', () => {
    const w = standInChoiceWords(refusal(LEFT_OUT), name, [CLAUDE, CLAUDE_2, 'codex']);
    expect(w.why).toMatch(/ Codex is signed in but not picked: pick it /);
    expect(w.why).not.toMatch(/Claude 2/);
    expect(w.choices.map((c) => c.id)).toContain('pick');
    expect(w.leftOut).toEqual([WHY]);
  });

  it('draws the reason on the card, and nothing for a crew that left nobody out', () => {
    const draw = (r: ReturnType<typeof refusal>) => render(<StandInChoice refusal={r} name={name} signedInNow={[CLAUDE, CLAUDE_2]} busy={null} onChoose={vi.fn()} testId="card" />);
    draw(refusal(LEFT_OUT));
    expect(screen.getByTestId('card-leftout')).toHaveTextContent(WHY);
    expect(screen.queryByTestId('card-pick')).toBeNull();
    cleanup();
    draw(refusal());
    expect(screen.queryByTestId('card-leftout')).toBeNull();
    expect(screen.getByTestId('card-pick')).toBeInTheDocument();
  });

  it('an older crew, or entries studio cannot read, change nothing', () => {
    const today = standInChoiceWords(refusal(), name, [CLAUDE, CLAUDE_2]);
    expect(today.leftOut).toEqual([]);
    expect(today.why).toMatch(/ Claude 2 is signed in but not picked/);
    for (const bad of ['x', null, [null, 'claude-2', { seat: 3, why: WHY }, { why: WHY }]]) {
      expect(standInChoiceWords(refusal(bad), name, [CLAUDE, CLAUDE_2])).toEqual(today);
    }
    // A seat named with no sentence is still never suggested.
    const silent = standInChoiceWords(refusal([{ seat: CLAUDE_2 }]), name, [CLAUDE, CLAUDE_2]);
    expect(silent.choices.map((c) => c.id)).not.toContain('pick');
    expect(silent.leftOut).toEqual([]);
  });
});

describe('a launch that started without a helper', () => {
  const answer = (body: unknown): void => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 201, headers: { 'Content-Type': 'application/json' } })));
  };
  beforeEach(() => { useLaunchNotices.setState({ bySession: {}, relaunching: {}, leftOut: {} }); });

  it('is said on the job’s session and the chat it went into, until it is closed', async () => {
    answer({ runId: 'r1', leftOut: LEFT_OUT });
    await expect(api.launchRun({ problem: 'x', chatId: 'chat-1' } as never)).resolves.toMatchObject({ runId: 'r1' });
    for (const id of ['run:r1', 'chat-1']) {
      render(<LeftOutNote sessionId={id} />);
      expect(screen.getByTestId('session-left-out')).toHaveTextContent(WHY);
      if (id === 'run:r1') cleanup();
    }
    fireEvent.click(screen.getByTestId('session-left-out-dismiss'));
    expect(screen.queryByTestId('session-left-out')).toBeNull();
    expect(useLaunchNotices.getState().leftOut).toEqual({});
  });

  it('a later launch in the same chat that left nobody out clears the chat’s older note', async () => {
    answer({ runId: 'r1', leftOut: LEFT_OUT });
    await api.launchRun({ problem: 'x', chatId: 'chat-1' } as never);
    answer({ runId: 'r2' });
    await api.launchRun({ problem: 'y', chatId: 'chat-1' } as never);
    expect(Object.keys(useLaunchNotices.getState().leftOut)).toEqual(['run:r1']);
  });

  it('an older crew’s answer keeps nothing', async () => {
    answer({ runId: 'r1' });
    await api.launchRun({ problem: 'x' } as never);
    expect(useLaunchNotices.getState().leftOut).toEqual({});
    const { container } = render(<LeftOutNote sessionId="run:r1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
