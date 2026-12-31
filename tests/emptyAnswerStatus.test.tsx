import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { railGroups, railRowWords } from '../src/board/deskModel.js';
import { outcomeOf } from '../src/board/deskInsights.js';
import { statusSentence } from '../src/board/proposalCard.js';
import { chatStatusWord, statusWord } from '../src/board/statusWords.js';
import { askTurnSystemStatus, seatSystemStatus, systemStatusOf } from '../src/board/systemStatus.js';
import { ChatThread, replayTranscript } from '../src/components/ChatThread.js';
import { RunChatDrawer, type DrawerEntry } from '../src/components/session/RunChatDrawer.js';
import { makeUnit, makeView } from './factories.js';

/**
 * Pi wrote its whole reply inside crew's hidden decisions block, so the person saw nothing, yet every surface
 * said "Answered". Crew now records the reply as failed (`ok: false`, its visible text empty) with a SYSTEM STATUS, and
 * names it on the run (`ask_turn_system_status`). Recents, the job view and the conversation must all say the same: not
 * answered, crew's reason shown as a status, never as the model's words, and nothing invented.
 */

const REASON = 'The reply had no visible text. Send your message again to retry.';
const STATUS = { code: 'empty_reply', reason: REASON } as const;
const T0 = 1_798_670_853;

function askRun(id: string, status: unknown = undefined) {
  return makeView({
    id, status: 'awaiting_human', problem: 'Name the organization, room and one-run timing', chat_id: `chat-${id}`, created_at: T0,
    ask_path: true, ask_turn: true, ...(status !== undefined ? { ask_turn_system_status: status } : {}),
  } as never, [makeUnit({ id: `${id}:answer-1`, session_id: id, ord: 1, status: 'done', assigned_cli: 'pi' })]);
}
const chain = { source: 'units', steps: [], proposed: false, transportLine: null, done: 1, total: 1, checked: null } as never;

afterEach(cleanup);

describe('the status helpers read only crew\'s own system status', () => {
  it('accepts the empty-reply status and nothing else', () => {
    expect(systemStatusOf(STATUS)).toEqual(STATUS);
    expect(systemStatusOf({ code: 'model_said', reason: 'x' })).toBeNull();
    expect(systemStatusOf({ code: 'empty_reply', reason: '  ' })).toBeNull();
    expect(seatSystemStatus({ ok: true, system_status: STATUS })).toBeNull();
    expect(seatSystemStatus({ ok: false, system_status: STATUS })).toEqual(STATUS);
    expect(askTurnSystemStatus(askRun('a', STATUS).session)).toEqual(STATUS);
    expect(askTurnSystemStatus(askRun('b').session)).toBeNull();
    // Only on a parked ask turn: a job or a real gate never reads it.
    expect(askTurnSystemStatus(makeView({ id: 'j', status: 'awaiting_human', ask_turn_system_status: STATUS } as never).session)).toBeNull();
  });
});

describe('Recents and the job word', () => {
  it('a failed answer is never "Answered"; a real one still is', () => {
    expect(statusWord(askRun('a', STATUS))).toEqual({ word: 'Failed', tone: 'fail' });
    expect(chatStatusWord([askRun('a', STATUS)])).toEqual({ word: 'Failed', tone: 'fail' });
    expect(statusWord(askRun('b'))).toEqual({ word: 'Answered', tone: 'ok' });
  });

  it('the Recents row says it in its dot, its words and its label', () => {
    const [group] = railGroups([], [askRun('a', STATUS), askRun('b')], {}, 5, {}, true);
    const by = Object.fromEntries(group!.sessions.map((s) => [s.runId, s]));
    expect(by['a']!.status).toEqual({ word: 'Failed', tone: 'fail' });
    expect(railRowWords(by['a']!, T0 * 1000).label).toContain('Failed');
    expect(railRowWords(by['a']!, T0 * 1000).label).not.toContain('Answered');
    expect(by['b']!.status).toEqual({ word: 'Answered', tone: 'ok' });
  });

  it('the job view\'s status sentence gives crew\'s reason, and the Desk buckets it as failed', () => {
    expect(statusSentence(askRun('a', STATUS), chain, undefined)).toBe(`Not answered: ${REASON}`);
    expect(statusSentence(askRun('b'), chain, undefined)).toBe('Answered · 1 of 1 done');
    expect(outcomeOf(askRun('a', STATUS))).toBe('Failed');
    expect(outcomeOf(askRun('b'))).toBe('Answered');
  });
});

const records = [
  { at: 1, turnId: 't1', kind: 'user', text: 'Name the organization, room and one-run timing.', seats: ['pi'] },
  { at: 2, turnId: 't1', kind: 'seat', cliKey: 'pi', text: '', ok: false, usage: null, system_status: STATUS },
] as never[];

describe('the conversation', () => {
  it('keeps the recorded reply as it was and carries crew\'s status beside it', () => {
    const seat = replayTranscript(records).messages[1]!;
    expect(seat).toMatchObject({ kind: 'seat', text: '', ok: false, systemStatus: STATUS });
  });

  it('shows the status as crew\'s status line: no bubble, no avatar, nothing in the helper\'s voice', () => {
    const { messages } = replayTranscript(records);
    render(<ChatThread messages={messages} view="full" layout="list" seatOrder={[]} items={[]} compactReplies answerName={() => 'Pi CLI'} />);
    const line = document.querySelector('[data-studio-part="SystemStatus"]')!;
    expect(line).not.toBeNull();
    expect(line.getAttribute('role')).toBe('status');
    expect(line.getAttribute('data-system-status')).toBe('empty_reply');
    expect(line.textContent).toBe(`Crew · Pi CLI did not answer. ${REASON}`);
    expect(screen.queryByTestId('seat-bubble')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Answered/);
  });

  it('a real answer, and an older failure with no status, render as before', () => {
    const before = [
      records[0],
      { at: 2, turnId: 't1', kind: 'seat', cliKey: 'pi', text: 'Cedar Studio, Maple Room, seven minutes.', ok: true, usage: null },
      { at: 3, turnId: 't2', kind: 'user', text: 'Again?', seats: ['pi'] },
      { at: 4, turnId: 't2', kind: 'seat', cliKey: 'pi', text: 'pi did not answer: the run failed at this step', ok: false, usage: null },
      // A status on an ok reply is not crew's failure status: ignored.
      { at: 5, turnId: 't3', kind: 'seat', cliKey: 'pi', text: 'Fine.', ok: true, usage: null, system_status: STATUS },
    ] as never[];
    const { messages } = replayTranscript(before);
    expect(messages.some((m) => m.kind === 'seat' && m.systemStatus !== undefined)).toBe(false);
    render(<ChatThread messages={messages} view="full" layout="list" seatOrder={[]} items={[]} compactReplies answerName={() => 'Pi CLI'} />);
    expect(screen.getAllByTestId('seat-bubble')).toHaveLength(3);
    expect(document.querySelector('[data-studio-part="SystemStatus"]')).toBeNull();
    expect(screen.getByText('Cedar Studio, Maple Room, seven minutes.')).toBeInTheDocument();
  });
});

describe('the job\'s chat drawer', () => {
  type Turn = Extract<DrawerEntry, { kind: 'turn' }>;
  const you: Turn = { kind: 'turn', key: 't1', turnId: 't1', who: 'you', responder: { role: 'operator', cli: null, name: 'You' } as never, text: 'Name the room.', ok: true, pending: false, at: 1_700_000_000_000, citations: undefined };
  const failed: Turn = { kind: 'turn', key: 'm2', turnId: 't1', who: 'pi', responder: { role: 'seat', cli: 'pi', name: 'Pi CLI' } as never, text: '', ok: false, pending: false, at: 1_700_000_001_000, citations: undefined, systemStatus: STATUS };

  it('shows crew\'s status line for the failed answer, never a helper bubble', () => {
    render(<RunChatDrawer title="Name the room" whose="The conversation this job came from" entries={[you, failed]} earlier={false} composer={<textarea aria-label="Box" />} />);
    const [, second] = screen.getAllByTestId('run-chat-turn');
    const line = second!.querySelector('[data-studio-part="SystemStatus"]');
    expect(line?.textContent).toBe(`Crew · Pi CLI did not answer. ${REASON}`);
    expect(within(second!).queryByTestId('seat-bubble')).toBeNull();
  });
});
