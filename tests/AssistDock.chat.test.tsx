import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CoreEvent } from '../src/api/types.js';
import type { AssistVerbs } from '../src/components/AssistDock.js';

/**
 * The assist dock's CHAT launches (the generic contract's second launch shape): a
 * `verbs.send` that answers `{chatId}` mounts ONE chat block for the session —
 * the block streams `chatDelta` frames per seat (FIFO), lets the terminal
 * `chatReply` REPLACE the accumulated deltas (authoritative), marks failed seats,
 * and a later send into the same session never mounts a duplicate block.
 */

const getChat = vi.fn();

vi.mock('../src/api/diagnostics.js', () => ({
  // The chat surface probes the daemon's engine version once a chat is live (F-W1-004 guard).
  getDiagnostics: () => Promise.resolve({ components: { coreTs: '0.7.27' } }),
  isDiagnosticsUnsupported: () => false,
}));

vi.mock('../src/api/client.js', () => ({
  api: {
    getChat: (...a: unknown[]) => getChat(...a),
    getRun: () => Promise.reject(new Error('no run snapshot in this rig')),
    confirmGate: vi.fn(),
    cancelRun: vi.fn(),
  },
  apiFetch: vi.fn(() => Promise.reject(new Error('no wire in this rig'))),
}));

// Capture the dock's event-stream fold so the test can push frames through it.
let emit: ((ev: CoreEvent) => void) | null = null;
vi.mock('../src/hooks/useEventStream.js', () => ({
  useEventStream: (handler: (ev: CoreEvent) => void) => {
    emit = handler;
  },
}));

const { AssistDock } = await import('../src/components/AssistDock.js');

function frame(f: Record<string, unknown>): CoreEvent {
  return f as unknown as CoreEvent;
}

function dock(v: AssistVerbs): void {
  render(
    <AssistDock
      context={{ surface: 'rig', title: 'Assistant', contextLabel: 'Rig', placeholder: 'Type…' }}
      verbs={v}
      open
      onOpenChange={() => undefined}
    />,
  );
}

beforeEach(() => {
  cleanup();
  emit = null;
  getChat.mockReset();
  getChat.mockResolvedValue({ chatId: 'chat-1', seats: ['claude', 'pi'] });
  try { localStorage.clear(); } catch { /* stubbed */ }
});

describe('AssistDock — Enter sends (studio#1568)', () => {
  it('plain Enter sends the question; Shift+Enter does not; an IME composition Enter does not', async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue({ chatId: 'chat-1' });
    dock({ send } as AssistVerbs);
    const box = screen.getByTestId('assist-input');
    await user.type(box, 'first line{Shift>}{Enter}{/Shift}second');
    expect(send).not.toHaveBeenCalled();
    expect((box as HTMLTextAreaElement).value).toBe('first line\nsecond');
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(send).not.toHaveBeenCalled();
    await user.type(box, '{Enter}');
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });
  it('Cmd/Ctrl+Enter still sends', async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue({ chatId: 'chat-1' });
    dock({ send } as AssistVerbs);
    await user.type(screen.getByTestId('assist-input'), 'hi{Control>}{Enter}{/Control}');
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });
});

describe('AssistDock — the chat block', () => {
  it('a {chatId} send mounts the block with the snapshot seats; deltas stream FIFO and the reply replaces them', async () => {
    const user = userEvent.setup();
    const v: AssistVerbs = { send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) };
    dock(v);

    await user.type(screen.getByTestId('assist-input'), 'what changed?');
    await user.click(screen.getByTestId('assist-send'));

    const block = await screen.findByTestId('assist-chat');
    expect(block).toHaveAttribute('data-chat-id', 'chat-1');
    // Seats from the one GET /chats/:id snapshot.
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-seat')).toHaveLength(2));
    expect(screen.getByTestId('assist-chat-waiting')).toBeInTheDocument();

    // Foreign chat frames are ignored; this session's stream in.
    act(() => {
      emit?.(frame({ type: 'chatDelta', chat: 'other-chat', cliKey: 'claude', text: 'WRONG' }));
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: 'The repo ' }));
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: 'gained a parser.' }));
    });
    const msg = screen.getByTestId('assist-chat-msg');
    expect(msg).toHaveTextContent('The repo gained a parser.');
    expect(msg).toHaveAttribute('data-pending', 'true');
    expect(screen.queryByText(/WRONG/)).toBeNull();

    // The terminal reply is authoritative — it REPLACES the deltas.
    act(() => {
      emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'The repo gained a parser module (src/parse.ts).', ok: true }));
    });
    expect(screen.getByTestId('assist-chat-msg')).toHaveTextContent('The repo gained a parser module (src/parse.ts).');
    expect(screen.getByTestId('assist-chat-msg')).toHaveAttribute('data-pending', 'false');
  });

  it('a failed seat is marked; a second send into the SAME session mounts no duplicate block', async () => {
    const user = userEvent.setup();
    const v: AssistVerbs = { send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) };
    dock(v);

    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');

    act(() => {
      emit?.(frame({ type: 'chatSessionFailed', chat: 'chat-1', cliKey: 'pi', reason: 'session died' }));
    });
    const seats = screen.getAllByTestId('assist-chat-seat');
    const pi = seats.find((s) => s.getAttribute('data-agent') === 'pi');
    expect(pi).toHaveAttribute('data-state', 'failed');

    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    // The follow-up joins the session's one block (where its reply streams), not the thread after it.
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg').filter((m) => m.getAttribute('data-agent') === 'you').map((m) => m.textContent)).toEqual(['youq2']));
    expect(screen.getAllByTestId('assist-user-msg')).toHaveLength(1);
    expect(screen.getAllByTestId('assist-chat')).toHaveLength(1); // one session, one block
  });

  // Journey 2026-11-04 (apps-k5-chat, shot 5-chat-query-on): in the system chat the second question was drawn AFTER
  // the chat block while its reply streamed INTO the block, so the reply sat above its own question.
  it('each reply sits under its own question: a follow-up joins the block before its reply streams in', async () => {
    const user = userEvent.setup();
    const v: AssistVerbs = { send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) };
    dock(v);

    await user.type(screen.getByTestId('assist-input'), 'how many open tickets per region?');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'first answer', ok: true })));

    await user.type(screen.getByTestId('assist-input'), 'and with query on?');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(2));
    act(() => {
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: 'second ' }));
      emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'second answer', ok: true }));
    });

    // The thread in reading order: q1, a1, q2, a2.
    const thread = screen.getByTestId('assist-thread');
    const order = [...thread.querySelectorAll('[data-testid="assist-user-msg"], [data-testid="assist-chat-msg"]')].map((el) => {
      const own = el.getAttribute('data-agent') === 'you' || el.getAttribute('data-testid') === 'assist-user-msg';
      return `${own ? 'Q' : 'A'}:${(el.textContent ?? '').replace(/^(you|Claude)/u, '').trim()}`;
    });
    expect(order).toEqual(['Q:how many open tickets per region?', 'A:first answer', 'Q:and with query on?', 'A:second answer']);
  });

  it('a late first-turn reply stays above a follow-up already sent', async () => {
    const user = userEvent.setup();
    dock({ send: vi.fn().mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't1' })
      .mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't2' }) });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getByTestId('assist-input')).toHaveValue(''));
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', turn_id: 't1', text: 'late first answer', ok: true })));
    expect(screen.getAllByTestId('assist-chat-msg').map((m) => (m.textContent ?? '').replace(/^(you|Claude)/u, '')))
      .toEqual(['late first answer', 'q2']);
  });

  it('keeps an unacknowledged tagged follow-up reply after earlier follow-ups, then under its question', async () => {
    const user = userEvent.setup();
    let ack!: (v: { chatId: string; turnId: string }) => void;
    dock({ send: vi.fn().mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't1' })
      .mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't2' })
      .mockImplementationOnce(() => new Promise((resolve) => { ack = resolve; })) });
    for (const q of ['q1', 'q2']) {
      await user.type(screen.getByTestId('assist-input'), q);
      await user.click(screen.getByTestId('assist-send'));
      await waitFor(() => expect(screen.getByTestId('assist-input')).toHaveValue(''));
    }
    await user.type(screen.getByTestId('assist-input'), 'q3');
    await user.click(screen.getByTestId('assist-send'));
    act(() => emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', turn_id: 't3', text: 'third answer' })));
    const words = () => screen.getAllByTestId('assist-chat-msg').map((m) => (m.textContent ?? '').replace(/^(you|Claude)/u, '').replace(/ …$/u, ''));
    expect(words()).toEqual(['q2', 'third answer']);
    await act(async () => { ack({ chatId: 'chat-1', turnId: 't3' }); });
    expect(words()).toEqual(['q2', 'q3', 'third answer']);
  });

  it('a late previous-turn reply stays under its question after the next send began', async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't1' })
      .mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't2' })
      .mockResolvedValueOnce({ chatId: 'chat-1', turnId: 't3' });
    dock({ send });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', turn_id: 't1', text: 'a1', ok: true })));
    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getByTestId('assist-input')).toHaveValue(''));
    await user.type(screen.getByTestId('assist-input'), 'q3');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getByTestId('assist-input')).toHaveValue(''));
    act(() => {
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', turn_id: 't3', text: 'third ' }));
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', turn_id: 't2', text: 'second ' }));
      emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', turn_id: 't2', text: 'second answer', ok: true }));
      emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', turn_id: 't3', text: 'third answer', ok: true }));
    });
    expect(screen.getAllByTestId('assist-chat-msg').map((m) => (m.textContent ?? '').replace(/^(you|Claude)/u, '')))
      .toEqual(['a1', 'q2', 'second answer', 'q3', 'third answer']);
  });

  it('a resumed history read after the POST shows the follow-up once by turn id', async () => {
    const user = userEvent.setup();
    let release!: (v: { records: readonly unknown[]; closed: boolean }) => void;
    render(<AssistDock context={{ surface: 'ask', title: 'Chat', contextLabel: 'Rig', placeholder: 'Ask…' }}
      verbs={{ send: vi.fn().mockResolvedValue({ chatId: 'chat-1', turnId: 't2' }) }}
      open onOpenChange={() => undefined} variant="window" resumeChatId="chat-1"
      loadHistory={() => new Promise((r) => { release = r; })} />);
    await screen.findByTestId('assist-chat');
    await user.type(screen.getByTestId('assist-input'), 'follow-up');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(1));
    await act(async () => { release({ records: [
      { kind: 'user', turnId: 't1', text: 'first question' },
      { kind: 'seat', turnId: 't1', cliKey: 'claude', text: 'first answer', ok: true },
      { kind: 'user', turnId: 't2', text: 'follow-up' },
    ], closed: false }); });
    expect(screen.getAllByTestId('assist-chat-msg').map((m) => (m.textContent ?? '').replace(/^(you|Claude)/u, '')))
      .toEqual(['first question', 'first answer', 'follow-up']);
  });

  // Review r1 (codex): a reply's frames can arrive before its send is acknowledged; the question still sits above it.
  it('a reply that streams in before its send is acknowledged still sits under its question', async () => {
    const user = userEvent.setup();
    let ack: ((v: { chatId: string }) => void) | null = null;
    const send = vi.fn()
      .mockResolvedValueOnce({ chatId: 'chat-1' })
      .mockImplementationOnce(() => new Promise<{ chatId: string }>((res) => { ack = res; }));
    dock({ send });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'a1', ok: true })));
    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    // The reply streams before POST /messages answers.
    act(() => emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: 'a' })));
    await act(async () => { ack!({ chatId: 'chat-1' }); });
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'a2', ok: true })));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(3));
    expect(screen.getAllByTestId('assist-chat-msg').map((m) => `${m.getAttribute('data-agent')}:${(m.textContent ?? '').replace(/^(you|Claude)/u, '')}`))
      .toEqual(['claude:a1', 'you:q2', 'claude:a2']);
  });

  // Review r1 (codex): a failed follow-up was drawn after the block, so a retry that succeeded read above it.
  it('a failed follow-up and its error stay where they were asked; the retry and its answer come after them', async () => {
    const user = userEvent.setup();
    const send = vi.fn()
      .mockResolvedValueOnce({ chatId: 'chat-1' })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ chatId: 'chat-1' });
    dock({ send });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'a1', ok: true })));
    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByText(/network down/);
    // The failed draft stays in the box; the person rewrites it.
    expect(screen.getByTestId('assist-input')).toHaveValue('q2');
    await user.clear(screen.getByTestId('assist-input'));
    await user.type(screen.getByTestId('assist-input'), 'q2 again');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(3));
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'a2', ok: true })));
    const thread = screen.getByTestId('assist-thread');
    const order = [...thread.querySelectorAll('[data-testid="assist-user-msg"], [data-testid="assist-chat-msg"], [data-testid="assist-note"]')]
      .map((el) => (el.textContent ?? '').replace(/^(you|Claude)/u, '').replace(/^· /u, '').trim());
    expect(order).toEqual(['q1', 'a1', 'q2', 'network down', 'q2 again', 'a2']);
  });

  // Review r2 (codex): with a note after the chat's block (a probe error, a gate line), a failed follow-up still joins it.
  it('a failed follow-up joins its chat even when a note follows the block', async () => {
    const user = userEvent.setup();
    const send = vi.fn()
      .mockResolvedValueOnce({ chatId: 'chat-1' })
      .mockResolvedValueOnce({ chatId: 'chat-1' })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ chatId: 'chat-1' });
    dock({ send });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'a1', ok: true })));
    // An attachment writes a thread note after the block ("Attached notes.txt for analysis …").
    await user.upload(screen.getByTestId('assist-attach'), new File(['some notes'], 'notes.txt', { type: 'text/plain' }));
    await waitFor(() => expect(screen.getByTestId('assist-thread').lastElementChild).toHaveAttribute('data-testid', 'assist-note'));
    await user.type(screen.getByTestId('assist-input'), 'q2');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(2));
    await user.clear(screen.getByTestId('assist-input'));
    await user.type(screen.getByTestId('assist-input'), 'q3');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByText(/network down/);
    await user.clear(screen.getByTestId('assist-input'));
    await user.type(screen.getByTestId('assist-input'), 'q3 again');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(4));
    const block = screen.getByTestId('assist-chat');
    expect([...block.querySelectorAll('[data-testid="assist-chat-msg"], [data-testid="assist-note"]')].map((el) => (el.textContent ?? '').replace(/^(you|Claude)/u, '').replace(/^· /u, '').trim()))
      .toEqual(['a1', 'q2📎 notes.txt', 'q3', 'network down', 'q3 again']);
  });

  // Review r1 (codex, pi): a follow-up sent while a past chat's history was loading made the replay drop the history.
  it('a follow-up sent while a resumed chat replays its history comes after that history', async () => {
    const user = userEvent.setup();
    let release: ((v: { records: readonly unknown[]; closed: boolean }) => void) | null = null;
    render(
      <AssistDock
        context={{ surface: 'ask', title: 'Chat', contextLabel: 'Seeing: the Desk', placeholder: 'Ask…' }}
        verbs={{ send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) }}
        open
        onOpenChange={() => undefined}
        variant="window"
        resumeChatId="chat-1"
        loadHistory={() => new Promise((res) => { release = res; })}
      />,
    );
    await screen.findByTestId('assist-chat');
    await user.type(screen.getByTestId('assist-input'), 'one more thing');
    await user.click(screen.getByTestId('assist-send'));
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(1));
    await act(async () => { release!({ records: [{ kind: 'user', text: 'first question' }, { cliKey: 'claude', text: 'first answer', ok: true }], closed: false }); });
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-msg')).toHaveLength(3));
    expect(screen.getAllByTestId('assist-chat-msg').map((m) => (m.textContent ?? '').replace(/^(you|Claude)/u, ''))).toEqual(['first question', 'first answer', 'one more thing']);
  });

  it('the narrow dock keeps its boxed block: the seat header and the capped scroller', async () => {
    const user = userEvent.setup();
    dock({ send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) });
    await user.type(screen.getByTestId('assist-input'), 'q1');
    await user.click(screen.getByTestId('assist-send'));
    const block = await screen.findByTestId('assist-chat');
    expect(block).not.toHaveAttribute('data-flow');
    await waitFor(() => expect(screen.getAllByTestId('assist-chat-seat')[0]).toBeVisible());
    expect(block.querySelector('.max-h-72')).not.toBeNull();
  });

  it('seat replies render as MARKDOWN — the shared component, never ##-visible raw text (E3)', async () => {
    const user = userEvent.setup();
    const v: AssistVerbs = { send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) };
    dock(v);

    await user.type(screen.getByTestId('assist-input'), 'diagnose');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');

    act(() => {
      emit?.(frame({
        type: 'chatReply', chat: 'chat-1', cliKey: 'claude',
        text: '## Root cause\n\nThe daemon dropped `/ws` — check `core.db`.\n\n<script>window.pwnedByScript=1</script>\n\n<img src=x onerror="window.pwned=1">',
        ok: true,
      }));
    });

    const msg = screen.getByTestId('assist-chat-msg');
    // Markdown structure, not raw syntax:
    expect(msg.querySelector('h2')).toHaveTextContent('Root cause');
    const codes = Array.from(msg.querySelectorAll('code')).map((c) => c.textContent);
    expect(codes).toContain('/ws');
    expect(codes).toContain('core.db');
    expect(msg.textContent).not.toContain('##');
    expect(msg.textContent).not.toContain('`');
    // …and SANITIZED: raw HTML in a reply never becomes live DOM (react-markdown
    // parses no raw HTML — there is no rehype-raw anywhere in this app). A
    // <script> payload neither mounts nor runs, and the onerror vector is inert.
    expect(msg.querySelector('script')).toBeNull();
    expect(document.querySelector('script[data-testid], [data-testid="assist-chat-msg"] script')).toBeNull();
    expect((window as { pwnedByScript?: number }).pwnedByScript).toBeUndefined();
    expect(msg.querySelector('img')).toBeNull();
    expect((window as { pwned?: number }).pwned).toBeUndefined();
  });

  it('a terminal reply SHORTER than the accumulated deltas never clobbers them (the wire has no history)', async () => {
    const user = userEvent.setup();
    const v: AssistVerbs = { send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) };
    dock(v);

    await user.type(screen.getByTestId('assist-input'), 'plan it');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');

    const streamed = `the whole plan ${'x'.repeat(2000)} plan tail`;
    act(() => {
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: streamed.slice(0, 900) }));
      emit?.(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: streamed.slice(900) }));
      emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'plan tail', ok: true }));
    });

    const msg = screen.getByTestId('assist-chat-msg');
    expect(msg).toHaveAttribute('data-pending', 'false');
    expect(msg.textContent).toContain(streamed); // every streamed byte retained
  });
});

describe('AssistDock — the system chat\'s window (DES-SYSTEM-CHAT mockup v4)', () => {
  // Journey 2026-11-04 (shot 5-chat-query-on): the window drew the dock's boxed block, its "chat session · claude ·
  // codex · pi · copilot" header over a 288 px inner scroller pinned to its tail, so a long answer's first lines sat
  // clipped right under the header.
  it('draws the chat as the conversation itself: no seat header over it, no inner scroller to tuck its start under', async () => {
    const user = userEvent.setup();
    render(
      <AssistDock
        context={{ surface: 'ask', title: 'Chat', contextLabel: 'Seeing: the Desk', placeholder: 'Ask…' }}
        verbs={{ send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) }}
        open
        onOpenChange={() => undefined}
        variant="window"
        fill
      />,
    );
    await user.type(screen.getByTestId('assist-input'), 'how many open tickets per region?');
    await user.click(screen.getByTestId('assist-send'));
    const block = await screen.findByTestId('assist-chat');
    await waitFor(() => expect(getChat).toHaveBeenCalled());
    act(() => emit?.(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: '```sql\nSELECT r.name, count(*)\nFROM t\n```', ok: true })));
    expect(block).toHaveAttribute('data-flow', 'true');
    // No seat-chip header is drawn over the answer.
    expect(screen.queryAllByTestId('assist-chat-seat')).toHaveLength(0);
    expect(screen.queryByText('chat session')).toBeNull();
    // No scroller of its own: the window's thread is the one scroller.
    expect(block.querySelector('.max-h-72, .overflow-y-auto')).toBeNull();
    expect(block.className).not.toContain('overflow-hidden');
    expect(screen.getByTestId('assist-chat-msg')).toHaveTextContent('SELECT r.name, count(*)');
  });
});

describe('AssistDock — the system chat\'s footer and status (DES-SYSTEM-CHAT §3, §5)', () => {
  it('an answer is footed with who answered and what it saw, fixed when it landed; a failed turn is not "answered"', async () => {
    const user = userEvent.setup();
    const statuses: string[] = [];
    let sources = 2;
    render(
      <AssistDock
        context={{ surface: 'ask', title: 'Chat', contextLabel: 'Seeing: the Desk', placeholder: 'Ask…' }}
        verbs={{ send: vi.fn().mockResolvedValue({ chatId: 'chat-1' }) }}
        open
        onOpenChange={() => undefined}
        onStatus={(s) => statuses.push(s)}
        answerFooter={(key) => `Answered by ${key} · saw ${sources} sources`}
      />,
    );
    await user.type(screen.getByTestId('assist-input'), 'hi');
    await user.click(screen.getByTestId('assist-send'));
    await screen.findByTestId('assist-chat');
    expect(statuses).toEqual(['thinking']);
    act(() => emit!(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'claude', text: 'hel' })));
    act(() => emit!(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'claude', text: 'hello', ok: true })));
    expect(statuses.at(-1)).toBe('answered');
    expect(screen.getByTestId('assist-answer-footer')).toHaveTextContent('Answered by claude · saw 2 sources');
    // Later chip changes never rewrite an earlier answer's footer.
    sources = 5;
    act(() => emit!(frame({ type: 'chatDelta', chat: 'chat-1', cliKey: 'pi', text: 'x' })));
    expect(screen.getAllByTestId('assist-answer-footer')[0]).toHaveTextContent('saw 2 sources');
    // A failed turn: back to ready, and no footer.
    act(() => emit!(frame({ type: 'chatReply', chat: 'chat-1', cliKey: 'pi', text: 'quota', ok: false })));
    expect(statuses.at(-1)).toBe('ready');
    expect(screen.getAllByTestId('assist-answer-footer')).toHaveLength(1);
  });
});
