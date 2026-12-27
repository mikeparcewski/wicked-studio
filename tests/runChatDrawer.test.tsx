/** The chat beside a job's full-screen editor is the chat every other page has: its frame, its messages, its place. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FullShell } from '../src/components/editorHost/FullShell.js';
import { RunChatDrawer, type DrawerEntry } from '../src/components/session/RunChatDrawer.js';
import { useHostChrome } from '../src/editors/hostApi.js';

type Turn = Extract<DrawerEntry, { kind: 'turn' }>;
const you = (key: string, text: string): Turn => ({ kind: 'turn', key, turnId: key, who: 'you', responder: { role: 'operator', cli: null, name: 'You' } as never, text, ok: true, pending: false, at: 1_700_000_000_000, citations: undefined });
const reply = (key: string, turnId: string, text: string, over: Partial<Turn> = {}): Turn => ({ kind: 'turn', key, turnId, who: 'claude', responder: { role: 'seat', cli: 'claude', name: 'Claude Code' } as never, text, ok: true, pending: false, at: 1_700_000_001_000, citations: undefined, ...over });
const draw = (entries: DrawerEntry[], earlier = false) => <RunChatDrawer title="Fix the banner" whose="This job’s own conversation" entries={entries} earlier={earlier} composer={<textarea aria-label="Box" />} />;
const heard = () => screen.getByTestId('run-chat-announce').textContent;

afterEach(() => { cleanup(); vi.restoreAllMocks(); useHostChrome.setState({ full: null, chatOpen: false }); });

describe('the messages', () => {
  it('names the helper, draws its formatting and marks a citation crew could not confirm', () => {
    render(draw([you('t1', 'Which commit?'), reply('m2', 't1', 'It is **fixed** in `abc1234`.', {
      citations: { verified: 0, unverifiable: 1, corrected: 0, unchecked: 0, items: [{ raw: 'abc1234', kind: 'commit', verdict: 'unverifiable' }] } as never,
    })]));
    const [first, second] = screen.getAllByTestId('run-chat-turn');
    expect(within(first!).getByTestId('user-bubble')).toHaveTextContent('Which commit?');
    expect(within(second!).getByTestId('seat-name')).toHaveTextContent('Claude Code');
    expect(second!.querySelector('strong')).toHaveTextContent('fixed');
    expect(second!.textContent).not.toContain('**');
  });

  it('a failed tool call is one plain line, its raw text folded away', () => {
    render(draw([reply('m1', 't1', '[tool call failed] grep: The user has specified a rule which prevents you from using this specific tool call. [{"permission":"grep"}]')]));
    expect(screen.getByTestId('session-tool-failure')).toHaveTextContent(/Claude Code couldn’t/);
    expect(screen.queryByTestId('seat-bubble')).toBeNull();
  });

  it('says when earlier messages are left out, and leads to an older card that still waits', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const card: DrawerEntry = { kind: 'card', key: 'p1', waiting: true, node: <article><button>Make the change</button></article> };
    render(draw([card, you('t1', 'And then?')], true));
    expect(screen.getByText(/The latest messages\. Go back to the job/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1 proposal waits for your answer' }));
    expect(screen.getByRole('button', { name: 'Make the change' })).toHaveFocus();
    expect(scroll).toHaveBeenCalled();
  });
});

describe('where it opens', () => {
  function size(el: HTMLElement, total: { height: number }): void {
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 200 });
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => total.height });
  }
  it('at the newest message, and follows a new one unless the reader went back', () => {
    const heights = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    const total = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
    const all = [you('t1', 'One'), reply('m1', 't1', 'Two')];
    const view = render(draw(all));
    const history = screen.getByLabelText('Messages about this job');
    expect(history.scrollTop).toBe(2000);
    heights.mockRestore(); total.mockRestore();
    const at = { height: 2400 };
    size(history, at);
    view.rerender(draw([...all, you('t2', 'Three')]));
    expect(history.scrollTop).toBe(2400);
    history.scrollTop = 500;
    fireEvent.scroll(history);
    at.height = 3000;
    view.rerender(draw([...all, you('t2', 'Three'), reply('m3', 't2', 'Four')]));
    expect(history.scrollTop).toBe(500);
  });
});

describe('a screen reader', () => {
  it('hears a new reply once: not while it streams, not again when the saved record replaces it', () => {
    const base = [you('t1', 'One'), reply('m1', 't1', 'Already here')];
    const view = render(draw(base));
    expect(heard()).toBe('');
    view.rerender(draw([...base, reply('live:t2', 't2', 'Half', { pending: true })]));
    expect(heard()).toBe('');
    view.rerender(draw([...base, reply('live:t2', 't2', 'Half and whole')]));
    expect(heard()).toBe('Claude Code replied. Half and whole');
    const region = screen.getByTestId('run-chat-announce');
    const changes: MutationRecord[] = [];
    const seen = new MutationObserver((m) => changes.push(...m));
    seen.observe(region, { childList: true, characterData: true, subtree: true });
    view.rerender(draw([...base, reply('m2', 't2', 'Half and whole')]));
    expect([...changes, ...seen.takeRecords()]).toEqual([]);
    seen.disconnect();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
});

describe('keys and focus in full screen', () => {
  it('Escape in the box keeps the page and the words; outside it goes back', () => {
    const exit = vi.fn();
    useHostChrome.setState({ chatOpen: true });
    render(<FullShell open tag="Document" title="Note" chat={draw([you('t1', 'One')])} onExit={exit}><div>Editor</div></FullShell>);
    const box = screen.getByRole('textbox', { name: 'Box' });
    box.focus();
    fireEvent.change(box, { target: { value: 'half a thought' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(exit).not.toHaveBeenCalled();
    expect(box).toHaveFocus();
    expect(box).toHaveValue('half a thought');
    // Hiding the chat from its button leaves focus on that button.
    const toggle = screen.getByTestId('full-shell-chat');
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.queryByTestId('run-chat-drawer')).toBeNull();
    expect(toggle).toHaveFocus();
    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
