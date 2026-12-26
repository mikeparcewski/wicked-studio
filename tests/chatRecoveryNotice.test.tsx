import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import { ChatRecoveryNotice } from '../src/components/chat/ChatRecoveryNotice.js';
import { useChatSendRecovery } from '../src/components/chat/useChatSendRecovery.js';

afterEach(cleanup);

const RUN = '5f28def3-7c6a-4612-9416-2a20a9e78a6e';
const pathFailed = () => new ApiError(409, `chat 'c1': its path ${RUN} is failed, not waiting for your turn — nothing was sent`,
  { code: 'turn_in_flight', chatId: 'c1', runId: RUN, status: 'failed' });
const busy = () => new ApiError(409, 'claude is still answering the previous message in this chat — wait for the reply. Nothing was sent.',
  { code: 'turn_in_flight', chatId: 'c1', runId: RUN, status: 'executing' });

/** A stand-in for the workspace's send: the same begin / accepted / refused / end wiring, one POST per press. */
function Harness({ post, onNewChat, chat = 'c1' }: { post: (text: string) => Promise<unknown>; onNewChat: (d: string) => void; chat?: string }) {
  const [draft, setDraft] = useState('please list two headings');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const history = ['earlier question', 'earlier answer'];
  const rec = useChatSendRecovery({ chat, getDraft: () => draft, onNewChat, focusComposer: () => input.current?.focus() });
  async function send() {
    const turn = rec.begin();
    if (turn === null) return;
    setError(null);
    try {
      rec.posted(turn);
      await post(draft);
      setDraft('');
      rec.accepted(turn);
    } catch (cause) {
      const said = rec.refused(turn, cause);
      if (said !== null) setError(said);
    } finally {
      rec.end(turn);
    }
  }
  return (
    <div>
      <ol data-testid="history">{history.map((h) => <li key={h}>{h}</li>)}</ol>
      <textarea ref={input} aria-label="Message" value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button type="button" onClick={() => void send()}>Send</button>
      {error !== null && <p role="alert">{error}</p>}
      <ChatRecoveryNotice state={rec.state} onContinue={rec.continueInNewChat} onKeep={rec.keepHere} />
    </div>
  );
}

const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement;

describe('failed-path recovery', () => {
  it('a path-failed 409 shows the plain state, keeps the draft and the history, and sends nothing more', async () => {
    const post = vi.fn().mockRejectedValue(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    const before = screen.getByTestId('history').innerHTML;
    await userEvent.click(screen.getByText('Send'));
    const notice = await screen.findByTestId('chat-recovery');
    expect(notice.textContent).toMatch(/helper path failed\. Nothing was sent\./);
    expect(notice.textContent).not.toContain(RUN);
    expect(document.body.textContent).not.toContain(RUN);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(box().value).toBe('please list two headings');
    expect(screen.getByTestId('history').innerHTML).toBe(before);
    await new Promise((r) => setTimeout(r, 50));
    expect(post).toHaveBeenCalledTimes(1); // no auto-retry
  });

  it('is announced politely and moves focus to the headline, not into the draft', async () => {
    render(<Harness post={vi.fn().mockRejectedValue(pathFailed())} onNewChat={vi.fn()} />);
    const live = screen.getByTestId('chat-recovery-live');
    expect(live.getAttribute('role')).toBe('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    await waitFor(() => expect(document.activeElement?.id).toBe('chat-recovery-head'));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByTestId('chat-recovery-new'));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByTestId('chat-recovery-keep'));
  });

  it('recovery needs an explicit action; Continue hands the draft over once and sends nothing', async () => {
    const post = vi.fn().mockRejectedValue(pathFailed());
    const onNewChat = vi.fn();
    render(<Harness post={post} onNewChat={onNewChat} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    expect(onNewChat).not.toHaveBeenCalled();
    const b = screen.getByTestId('chat-recovery-new');
    await act(async () => { b.click(); b.click(); });
    expect(onNewChat).toHaveBeenCalledTimes(1);
    expect(onNewChat).toHaveBeenCalledWith('please list two headings');
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('chat-recovery')).toBeNull();
  });

  it('keyboard: Keep editing closes the notice, returns focus to the box and keeps the draft', async () => {
    const post = vi.fn().mockRejectedValue(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    screen.getByTestId('chat-recovery-keep').focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByTestId('chat-recovery')).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe('please list two headings');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('a double click on Send is one POST', async () => {
    let release: (v?: unknown) => void = () => undefined;
    const post = vi.fn(() => new Promise((r) => { release = r; }));
    render(<Harness post={post} onNewChat={vi.fn()} />);
    const send = screen.getByText('Send');
    await act(async () => { send.click(); send.click(); send.click(); });
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => { release(); });
  });

  it('a pressed Send after the notice is a new turn: one more POST, and success clears the state', async () => {
    const post = vi.fn().mockRejectedValueOnce(pathFailed()).mockResolvedValueOnce({ turnId: 't' });
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    await userEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(screen.queryByTestId('chat-recovery')).toBeNull());
    expect(post).toHaveBeenCalledTimes(2);
    expect(box().value).toBe('');
  });

  it('a busy 409 is said as busy, never as a failed path, and the draft stays', async () => {
    render(<Harness post={vi.fn().mockRejectedValue(busy())} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/still answering your previous message/);
    expect(screen.queryByTestId('chat-recovery')).toBeNull();
    expect(document.body.textContent).not.toMatch(/path failed/);
    expect(box().value).toBe('please list two headings');
  });

  it('another error keeps its own sentence and no recovery', async () => {
    render(<Harness post={vi.fn().mockRejectedValue(new Error('offline'))} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByRole('alert')).textContent).toBe('offline Your message may or may not have been sent: check the conversation before you send it again.');
    expect(screen.queryByTestId('chat-recovery')).toBeNull();
  });

  it('moving to another chat drops the notice', async () => {
    const post = vi.fn().mockRejectedValue(pathFailed());
    const { rerender } = render(<Harness post={post} onNewChat={vi.fn()} chat="c1" />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    rerender(<Harness post={post} onNewChat={vi.fn()} chat="c2" />);
    await waitFor(() => expect(screen.queryByTestId('chat-recovery')).toBeNull());
  });
});

describe('an earlier press that never got an answer', () => {
  const lost = () => new TypeError('Failed to fetch');
  it('says it may have been sent, and offers the hand-over as a copy, not as safe', async () => {
    const post = vi.fn().mockRejectedValueOnce(lost()).mockRejectedValueOnce(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/may or may not have been sent/);
    await userEvent.click(screen.getByText('Send'));
    const notice = await screen.findByTestId('chat-recovery');
    expect(notice.textContent).toMatch(/may or may not have been sent/);
    expect(notice.textContent).not.toMatch(/Nothing was sent/);
    expect(screen.getByTestId('chat-recovery-new').textContent).toBe('Copy my message to a new chat');
    expect(notice.textContent).toMatch(/delivers it again/);
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('a definite 4xx answer or an error before any POST is not "unknown"', async () => {
    const post = vi.fn().mockRejectedValueOnce(new ApiError(403, 'no')).mockRejectedValueOnce(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByRole('alert')).textContent).not.toMatch(/may or may not/);
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByTestId('chat-recovery')).textContent).toMatch(/Nothing was sent/);
  });
  it('an accepted press clears the record', async () => {
    const post = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValueOnce({}).mockRejectedValueOnce(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(box().value).toBe(''));
    await userEvent.type(box(), 'again');
    await userEvent.click(screen.getByText('Send'));
    expect((await screen.findByTestId('chat-recovery')).textContent).toMatch(/Nothing was sent/);
  });
});

describe('notice upkeep', () => {
  it('a second refusal while it is open re-announces and returns focus to the headline', async () => {
    const post = vi.fn().mockRejectedValue(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    const first = await screen.findByTestId('chat-recovery');
    box().focus();
    await userEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(screen.getByTestId('chat-recovery')).not.toBe(first));
    await waitFor(() => expect(document.activeElement?.id).toBe('chat-recovery-head'));
  });
  it('a busy answer replaces a stale notice instead of sitting beside it', async () => {
    const post = vi.fn().mockRejectedValueOnce(pathFailed()).mockRejectedValueOnce(busy());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    await userEvent.click(screen.getByText('Send'));
    await screen.findByRole('alert');
    expect(screen.queryByTestId('chat-recovery')).toBeNull();
  });
  it('a later accepted press clears a stale notice', async () => {
    const post = vi.fn().mockRejectedValueOnce(pathFailed()).mockResolvedValueOnce(undefined);
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    await userEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(screen.queryByTestId('chat-recovery')).toBeNull());
  });
  it('an unrecognised turn_in_flight state is said generally, without ids', async () => {
    const e = new ApiError(409, `its path ${RUN} is paused`, { code: 'turn_in_flight', status: 'paused', runId: RUN });
    render(<Harness post={vi.fn().mockRejectedValue(e)} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    const said = (await screen.findByRole('alert')).textContent ?? '';
    expect(said).toMatch(/not ready for another message/);
    expect(said).not.toContain(RUN);
  });
});

describe('lost response, then a busy or not-ready answer', () => {
  const lost = () => new TypeError('Failed to fetch');
  const notReady = () => new ApiError(409, `its path ${RUN} is paused`, { code: 'turn_in_flight', status: 'paused', runId: RUN });
  it.each([['busy', busy], ['not ready', notReady]])('%s keeps the maybe-sent warning', async (_n, second) => {
    const post = vi.fn().mockRejectedValueOnce(lost()).mockRejectedValueOnce(second());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/earlier message may have reached it/));
    const said = screen.getByRole('alert').textContent ?? '';
    expect(said).not.toMatch(/Wait for the reply, then press Send|Try again in a moment/);
    expect(said).not.toContain(RUN);
    expect(box().value).toBe('please list two headings');
  });
  it('the Keep hint is different when an earlier press is unknown', async () => {
    const post = vi.fn().mockRejectedValueOnce(lost()).mockRejectedValueOnce(pathFailed());
    render(<Harness post={post} onNewChat={vi.fn()} />);
    await userEvent.click(screen.getByText('Send'));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByText('Send'));
    await screen.findByTestId('chat-recovery');
    expect(document.getElementById('chat-recovery-keep-hint')!.textContent).toMatch(/check the conversation first/);
  });
});
