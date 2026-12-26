/**
 * Guided asks (DES-GUIDED-CHAT; mockup learn-and-panels state h): the one renderer for every question a person answers
 * inline — six kinds, the recommended option marked and preselected, the consequence of the option you are on, a
 * reason for a danger option, keyboard and screen-reader names — and the mappers that put the existing wire shapes on
 * it (an elicitation's options / recommended / multi; its answer back as `{response}` or `{values}`).
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ask, AskAnswer } from '../src/api/ask.js';
import * as client from '../src/api/client.js';
import { askFromElicitation, elicitationContent, initialOption, isYesNo, recordLine } from '../src/board/askModel.js';
import { AskCard, AskRecord } from '../src/components/ask/AskCard.js';
import { ElicitationPrompt } from '../src/components/ElicitationPrompt.js';
import { RunQuestions } from '../src/components/session/ThreadQuestions.js';
import { useAnsweredAsks } from '../src/store/answeredAsks.js';
import { answerShapeOf, useElicitationStore } from '../src/store/elicitations.js';
import { makeView } from './factories.js';

afterEach(() => cleanup());

const PAUSE: Ask = {
  id: 'p1', host: 'power', from: { kind: 'engine', id: 'engine', label: 'Wren paused' }, prompt: 'This got bigger. How do you want to go on?',
  kind: 'choose', answeredBy: 'person', record: 'You chose: {label}', default: 'split',
  options: [
    { id: 'split', token: 'split', label: 'Split into two lanes', consequence: 'Two jobs from here.', recommended: true },
    { id: 'phased', token: 'switch_phased', label: 'Switch to phased', consequence: 'Ends the power session.' },
    { id: 'frozen', token: 'x', label: 'Ship to release', disabled: 'Frozen: nothing merges there' },
    { id: 'stop', token: 'stop', label: 'Stop', tone: 'danger', needsReason: true, consequence: 'Stops the job.' },
  ],
};

function renderAsk(ask: Ask, extra: Partial<React.ComponentProps<typeof AskCard>> = {}): { onAnswer: ReturnType<typeof vi.fn> } {
  const onAnswer = vi.fn<(a: AskAnswer) => void>();
  render(<AskCard ask={ask} onAnswer={onAnswer} {...extra} />);
  return { onAnswer };
}
const opt = (id: string): HTMLElement => document.querySelector<HTMLElement>(`[data-ask-option="${id}"]`)!;

describe('choose', () => {
  it('keeps the primary action visible in compact mode and reveals other choices on request', () => {
    const { onAnswer } = renderAsk(PAUSE, { compact: true });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByTestId('ask-consequence')).toHaveTextContent('Two jobs from here.');
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Other options' }));
    expect(screen.getByRole('radio', { name: 'Ship to release' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Switch to phased' }));
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'phased' });
  });

  it('#1092: a gate choice is named by its visible label and describes every rendered hint', () => {
    renderAsk({ ...PAUSE, host: 'gate', options: [{
      id: 're check rules', token: 'recheck', label: 'Re-check the rules', sub: 'Run the rules again',
      meta: 'Rules gate', recommended: true,
    }] }, { optionExtra: () => <span>Track record: 4 passes</span> });
    const choice = screen.getByRole('radio', { name: 'Re-check the rules' });
    expect(choice).toHaveAccessibleDescription('Run the rules again Rules gate Track record: 4 passes Recommended');
    const labelId = choice.getAttribute('aria-labelledby')!;
    expect(document.getElementById(labelId)).toHaveTextContent('Re-check the rules');
    expect(labelId).not.toMatch(/\s/);
  });

  it('#1092: caller descriptions merge with the disabled reason and omitted hints leave no dangling ids', () => {
    render(<><p id="host-why">Delivery is refused until QE acceptance passes.</p><AskCard
      ask={{ ...PAUSE, options: [{ id: 'go with spaces', token: 'go', label: 'Deliver', disabled: 'Refused until QE acceptance passes' }] }}
      onAnswer={() => {}} optionProps={() => ({ 'aria-describedby': 'host-why' })}
    /></>);
    const choice = screen.getByRole('radio');
    expect(choice).toHaveAccessibleDescription('Refused until QE acceptance passes Delivery is refused until QE acceptance passes.');
    expect(choice).toHaveAccessibleName('Deliver');
    const ids = choice.getAttribute('aria-describedby')!.split(/\s+/);
    expect(ids).toContain('host-why');
    expect(ids.every((id) => document.getElementById(id) !== null)).toBe(true);
  });

  it('marks and preselects the recommendation, says its consequence, and sends nothing until the primary', () => {
    const { onAnswer } = renderAsk(PAUSE);
    expect(screen.getByRole('radiogroup', { name: PAUSE.prompt })).toBeTruthy();
    expect(opt('split').getAttribute('aria-checked')).toBe('true');
    expect(within(opt('split')).getByTestId('ask-recommended').textContent).toBe('Recommended');
    expect(screen.getByTestId('ask-consequence').textContent).toBe('If you choose this: Two jobs from here.');
    expect(screen.getByTestId('ask-confirm').textContent).toBe('Split into two lanes');
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(opt('phased'));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByTestId('ask-consequence').textContent).toBe('If you choose this: Ends the power session.');
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'phased' });
  });

  it('#1100: hovering another option never changes what the selection says or sends; the hover is a marked preview that leaves with the pointer', () => {
    const { onAnswer } = renderAsk(PAUSE);
    fireEvent.click(opt('split'));
    const line = screen.getByTestId('ask-consequence');
    const preview = screen.getByTestId('ask-consequence-preview');
    fireEvent.mouseEnter(opt('stop'));
    expect(line.textContent).toBe('If you choose this: Two jobs from here.');
    expect(line.getAttribute('data-option')).toBe('split');
    expect(screen.getByTestId('ask-confirm').textContent).toBe('Split into two lanes');
    expect(preview.getAttribute('data-preview')).toBe('true');
    expect(preview.textContent).toMatch(/^Preview: .*Stops the job\.$/);
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'split' });
    fireEvent.mouseLeave(opt('stop'));
    expect(preview.textContent).toBe('');
    expect(preview.hasAttribute('data-preview')).toBe(false);
    expect(line.getAttribute('data-option')).toBe('split');
  });

  it('#1100: with Stop selected, hovering a safe option leaves Stop described, named on the button and sent', () => {
    renderAsk(PAUSE);
    fireEvent.click(opt('stop'));
    fireEvent.mouseEnter(opt('split'));
    expect(screen.getByTestId('ask-consequence').textContent).toBe('If you choose this: Stops the job.');
    expect(screen.getByTestId('ask-consequence').getAttribute('data-option')).toBe('stop');
    expect(screen.getByTestId('ask-consequence-preview').textContent).toMatch(/^Preview: /);
    expect(screen.getByRole('radiogroup').getAttribute('aria-describedby')).toBe(screen.getByTestId('ask-consequence').id);
    expect((screen.getByTestId('ask-send') as HTMLElement).getAttribute('data-option')).toBe('stop');
  });

  it('a picked option brings its "If you choose this:" into view (studio#1101 shots), never on render or a hover', () => {
    const calls: Element[] = [];
    // tests/setup.ts stubs HTMLElement.prototype.scrollIntoView (jsdom has none): spy on that one.
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { calls.push(this); });
    try {
      renderAsk(PAUSE);
      expect(calls).toEqual([]);
      fireEvent.mouseEnter(opt('phased'));
      expect(calls).toEqual([]);
      fireEvent.click(opt('phased'));
      expect(calls).toEqual([screen.getByTestId('ask-consequence')]);
      // The keyboard picks too: an arrow to the next card brings its line into view.
      fireEvent.keyDown(opt('phased'), { key: 'ArrowUp' });
      expect(opt('split').getAttribute('aria-checked')).toBe('true');
      expect(calls.filter((e) => e === screen.getByTestId('ask-consequence'))).toHaveLength(2);
      // An option that opens a reason box scrolls the box, not the line.
      fireEvent.click(opt('stop'));
      expect(calls.filter((e) => e === screen.getByTestId('ask-consequence'))).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  it.each(['default', 'start', 'updated start'] as const)('a refused %s uses the enabled recommendation, then the first enabled option', (source) => {
    const ask: Ask = { ...PAUSE, default: 'frozen', options: [PAUSE.options![1]!, PAUSE.options![0]!, PAUSE.options![2]!] };
    expect(initialOption(ask)).toBe('split');
    const onAnswer = vi.fn();
    const { rerender } = render(<AskCard ask={ask} onAnswer={onAnswer} {...(source === 'default' ? {} : { start: source === 'start' ? 'frozen' : 'phased' })} />);
    if (source === 'updated start') rerender(<AskCard ask={ask} onAnswer={onAnswer} start="frozen" />);
    expect(opt('split')).toHaveAttribute('aria-checked', 'true');
    const noRec: Ask = { ...ask, options: ask.options!.map((o) => ({ ...o, recommended: false })) };
    expect(initialOption(noRec)).toBe('phased');
    cleanup();
    render(<AskCard ask={noRec} onAnswer={onAnswer} start="frozen" />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('when every option is refused, nothing is selected and the primary waits for a choice', () => {
    renderAsk({ ...PAUSE, options: PAUSE.options!.map((o) => ({ ...o, disabled: 'Not available' })) }, { start: 'split' });
    expect(document.querySelector('[aria-checked="true"]')).toBeNull();
    expect(screen.getByTestId('ask-confirm')).toBeDisabled();
    expect(screen.getByTestId('ask-confirm')).toHaveTextContent('Choose an option');
  });

  it.each([undefined, 'go', null])('a late enabled recommendation selects itself unless start is explicitly null (%s)', (start) => {
    const refused: Ask = { ...PAUSE, default: 'go', options: [{ id: 'go', token: 'go', label: 'Deliver', disabled: 'QE refused' }] };
    const onAnswer = vi.fn();
    const startProps = start === undefined ? {} : { start };
    const { rerender } = render(<AskCard ask={refused} {...startProps} onAnswer={onAnswer} />);
    expect(screen.getByTestId('ask-confirm')).toBeDisabled();
    const ready: Ask = { ...refused, options: [...refused.options!, { id: 'skip-qe', token: 'skip_qe', label: 'Skip QE with a reason…', recommended: true, needsReason: true }] };
    rerender(<AskCard ask={ready} {...startProps} onAnswer={onAnswer} />);
    expect(opt('skip-qe')).toHaveAttribute('aria-checked', start === null ? 'false' : 'true');
    const primary = screen.getByTestId('ask-confirm');
    if (start === null) expect(primary).toBeDisabled();
    else {
      expect(primary).toBeEnabled();
      expect(primary).toHaveTextContent('Skip QE with a reason…');
    }
    expect(screen.queryByTestId('ask-reason')).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('an untouched selection that becomes refused switches to the enabled recommendation', () => {
    const onAnswer = vi.fn();
    const { rerender } = render(<AskCard ask={PAUSE} onAnswer={onAnswer} />);
    const updated: Ask = { ...PAUSE, options: PAUSE.options!.map((o) => o.id === 'split' ? { ...o, disabled: 'QE refused' } : { ...o, recommended: o.id === 'phased' }) };
    rerender(<AskCard ask={updated} onAnswer={onAnswer} />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('ask-confirm')).toBeEnabled();
    expect(screen.getByTestId('ask-confirm')).toHaveTextContent('Switch to phased');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it.each(['pointer', 'keyboard'])('an options update never replaces a person’s %s pick, even if it becomes refused', (input) => {
    const onAnswer = vi.fn();
    const { rerender } = render(<AskCard ask={PAUSE} onAnswer={onAnswer} />);
    if (input === 'pointer') fireEvent.click(opt('phased'));
    else fireEvent.keyDown(opt('split'), { key: 'ArrowRight' });
    const updated: Ask = { ...PAUSE, options: [...PAUSE.options!, { id: 'new', token: 'new', label: 'New choice', recommended: true }] };
    rerender(<AskCard ask={updated} onAnswer={onAnswer} />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
    rerender(<AskCard ask={{ ...updated, options: updated.options!.map((o) => o.id === 'phased' ? { ...o, disabled: 'QE refused' } : o) }} onAnswer={onAnswer} />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('ask-confirm')).toBeDisabled();
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('a selected action that becomes refused disables the primary and explains why', () => {
    const onAnswer = vi.fn();
    const { rerender } = render(<AskCard ask={PAUSE} onAnswer={onAnswer} />);
    fireEvent.click(opt('split'));
    const refused: Ask = { ...PAUSE, options: PAUSE.options!.map((o) => o.id === 'split' ? { ...o, disabled: 'Refused until QE acceptance passes' } : o) };
    rerender(<AskCard ask={refused} onAnswer={onAnswer} />);
    const go = screen.getByTestId('ask-confirm');
    expect(go).toBeDisabled();
    expect(go).toHaveTextContent('Choose an option');
    expect(go).toHaveAttribute('title', 'Refused until QE acceptance passes');
    fireEvent.click(go);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('a derived start that arrives after the person picked never replaces their pick (a late gate read)', () => {
    const onAnswer = vi.fn();
    const { rerender } = render(<AskCard ask={PAUSE} onAnswer={onAnswer} start="split" />);
    fireEvent.click(opt('phased'));
    rerender(<AskCard ask={PAUSE} onAnswer={onAnswer} start="stop" />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
    // Without a pick, a new start still moves the selection.
    cleanup();
    const second = render(<AskCard ask={PAUSE} onAnswer={onAnswer} start="split" />);
    second.rerender(<AskCard ask={PAUSE} onAnswer={onAnswer} start="phased" />);
    expect(opt('phased')).toHaveAttribute('aria-checked', 'true');
  });

  it('a disabled option stays visible with why, and cannot be chosen', () => {
    const { onAnswer } = renderAsk(PAUSE);
    const frozen = opt('frozen') as HTMLButtonElement;
    expect(frozen.disabled).toBe(true);
    expect(within(frozen).getByTestId('ask-option-why').textContent).toBe('Frozen: nothing merges there');
    fireEvent.click(frozen);
    expect(frozen.getAttribute('aria-checked')).toBe('false');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('known rule ids stay together and retain their text, including long ids and punctuation', () => {
    const ids = ['DEV-2004', 'learn-linked-issue', 'rule-with-a-very-long-id-that-cannot-fit-on-a-phone', 'rule[a].b'];
    const consequence = `Skip ${ids.join(', ')}. Recorded as skipped by you.`;
    renderAsk({ ...PAUSE, default: 'skip', options: [{ id: 'skip', token: 'skip', label: 'Skip 4 rules', consequence }] }, { consequenceIds: ids });
    const line = screen.getByTestId('ask-consequence');
    expect(line.textContent).toBe(`If you choose this: ${consequence}`);
    expect([...line.querySelectorAll('.wk-rule-id')].map((el) => [el.textContent, el.getAttribute('title')])).toEqual(ids.map((id) => [id, id]));
  });

  it('a reason choice scrolls its label and textarea above the measured sticky primary', () => {
    const calls: Array<{ el: HTMLElement; margin: string }> = [];
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) {
      calls.push({ el: this, margin: this.style.scrollMarginBottom });
    });
    try {
      render(<div className="wk-dock-surface" style={{ paddingBottom: '18px' }}><AskCard ask={PAUSE} header={false} onAnswer={vi.fn()} /></div>);
      const go = document.querySelector<HTMLElement>('.wk-ask-go')!;
      go.style.position = 'sticky';
      Object.defineProperty(go, 'offsetHeight', { configurable: true, value: 124 });
      expect(calls).toEqual([]);
      fireEvent.click(opt('stop'));
      expect(calls).toEqual([{ el: screen.getByTestId('ask-reason'), margin: '150px' }]);
      expect(document.activeElement).toBe(screen.getByTestId('ask-reason-text'));
      expect(screen.getByTestId('ask-reason').contains(screen.getByTestId('ask-reason-label'))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('Stop asks for a reason (required) before it is sent, with the reason in the answer', () => {
    const { onAnswer } = renderAsk(PAUSE);
    fireEvent.click(opt('stop'));
    const box = screen.getByLabelText(/Why stop\? \(kept with the record\)/) as HTMLTextAreaElement;
    expect(box.getAttribute('aria-required')).toBe('true');
    expect(document.activeElement).toBe(box);
    const send = screen.getByTestId('ask-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(box, { target: { value: '  ' } });
    expect(send.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'wrong repo' } });
    fireEvent.click(send);
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'stop', reason: 'wrong repo' });
  });

  it('a preselected option that asks for words never opens its box (or sends prefilled words) until taken', () => {
    const ask: Ask = { ...PAUSE, default: 'back', options: [{ id: 'back', token: 'b', label: 'Send back', needsReason: true, recommended: true }, { id: 'ok', token: 'ok', label: 'Approve' }] };
    const { onAnswer } = renderAsk(ask, { reasonFor: () => ({ label: 'What to fix', prefill: 'the failing test', send: 'Send back' }) });
    expect(screen.queryByTestId('ask-reason')).toBeNull();
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).not.toHaveBeenCalled();
    const box = screen.getByLabelText('What to fix') as HTMLTextAreaElement;
    expect(box.value).toBe('the failing test');
    expect(box.selectionStart).toBe(box.value.length);
    fireEvent.click(screen.getByTestId('ask-send'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'back', reason: 'the failing test' });
  });

  it('keyboard: one tab stop; arrows / Home / End / a digit move the selection; Enter answers; nothing sends on a move', () => {
    const { onAnswer } = renderAsk(PAUSE);
    const stops = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].filter((b) => b.tabIndex === 0);
    expect(stops.map((b) => b.dataset['askOption'])).toEqual(['split']);
    act(() => opt('split').focus());
    fireEvent.keyDown(opt('split'), { key: 'ArrowDown' });
    expect(opt('phased').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(opt('phased'));
    // The disabled option is skipped.
    fireEvent.keyDown(opt('phased'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(opt('stop'));
    fireEvent.keyDown(opt('stop'), { key: 'Home' });
    expect(document.activeElement).toBe(opt('split'));
    fireEvent.keyDown(opt('split'), { key: '2' });
    expect(opt('phased').getAttribute('aria-checked')).toBe('true');
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.keyDown(opt('phased'), { key: 'Enter' });
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'phased' });
  });

  it('with no recommendation nothing is preselected (none is invented), and the primary waits for a choice', () => {
    const { default: _d, ...rest } = PAUSE;
    void _d;
    renderAsk({ ...rest, options: PAUSE.options!.map((o) => ({ ...o, recommended: false })) });
    expect(document.querySelector('[aria-checked="true"]')).toBeNull();
    const go = screen.getByTestId('ask-confirm') as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(go.textContent).toBe('Choose an option');
  });
});

describe('confirm, pick, scale, text', () => {
  it('confirm: two halves; picking one is the answer', () => {
    const { onAnswer } = renderAsk({ id: 'c', host: 'learn', from: { kind: 'studio', id: 's', label: 'Learn' }, prompt: 'Learn from your handbook?', kind: 'confirm', answeredBy: 'any', record: 'You said: {label}',
      options: [{ id: 'yes', token: 'yes', label: 'Yes, use it' }, { id: 'no', token: 'no', label: 'Not now' }] });
    expect(screen.queryByTestId('ask-confirm')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Not now' }));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'c', option: 'no' });
  });

  const PICK: Ask = { id: 'k', host: 'elicitation', from: { kind: 'seat', id: 'codex', label: 'Codex asks' }, prompt: 'Which branches does this apply to?', kind: 'pick', answeredBy: 'any', record: 'You picked: {labels}',
    default: ['main'], multi: { min: 1 },
    options: [{ id: 'main', token: 'main', label: 'main', meta: 'default' }, { id: 'r10', token: 'release/2026.10', label: 'release/2026.10' }, { id: 'r09', token: 'release/2026.09', label: 'release/2026.09', disabled: 'Frozen: nothing merges there' }, { id: 'dev', token: 'develop', label: 'develop' }] };

  it('pick: checkbox chips, the count and bounds, Select all skips what cannot be picked; the answer is in option order', () => {
    const { onAnswer } = renderAsk(PICK);
    const chip = (name: RegExp) => screen.getByRole('checkbox', { name });
    expect(chip(/^main/).getAttribute('aria-checked')).toBe('true');
    expect(chip(/release\/2026\.09.*not available: Frozen/)).toBeDisabled();
    expect(screen.getByTestId('ask-options-off').textContent).toContain('release/2026.09: Frozen: nothing merges there');
    expect(screen.getByTestId('ask-confirm').textContent).toBe('Use main');
    fireEvent.click(chip(/^main/));
    expect(screen.getByTestId('ask-count').textContent).toBe('0 picked · pick at least 1');
    expect(screen.getByTestId('ask-confirm')).toBeDisabled();
    fireEvent.click(chip(/^develop/));
    fireEvent.click(chip(/^release\/2026\.10/));
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).toHaveBeenLastCalledWith({ askId: 'k', options: ['r10', 'dev'] });
    fireEvent.click(screen.getByTestId('ask-select-all'));
    expect(screen.getByTestId('ask-count').textContent).toBe('3 picked');
  });

  it('pick: at most max — the rest wait until one is taken off', () => {
    renderAsk({ ...PICK, default: [], multi: { min: 1, max: 2 } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^main/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^develop/ }));
    expect(screen.getByRole('checkbox', { name: /^release\/2026\.10/ })).toBeDisabled();
    expect(screen.queryByTestId('ask-select-all')).toBeNull();
    expect(screen.getByTestId('ask-count').textContent).toBe('2 picked · at most 2');
  });

  it('pick with multi.min 0: nothing ticked is an answer — "Keep none" sends an empty pick; the default still needs one', () => {
    const { onAnswer } = renderAsk({ ...PICK, default: [], multi: { min: 0 } });
    const go = screen.getByTestId('ask-confirm') as HTMLButtonElement;
    expect(go.disabled).toBe(false);
    expect(go.textContent).toBe('Keep none');
    expect(go.dataset['none']).toBe('true');
    expect(screen.getByTestId('ask-count').textContent).toBe('None picked · that is an answer too');
    fireEvent.click(go);
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'k', options: [] });
    fireEvent.click(screen.getByRole('checkbox', { name: /^develop/ }));
    expect(go.textContent).toBe('Use develop');
    fireEvent.click(screen.getByRole('checkbox', { name: /^develop/ }));
    expect(go.textContent).toBe('Keep none');
    cleanup();
    // Without an explicit 0 the bound stays 1.
    renderAsk({ ...PICK, default: [], multi: {} });
    expect((screen.getByTestId('ask-confirm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('scale: a slider over named steps with its words and consequence; the answer is the step', () => {
    const { onAnswer } = renderAsk({ id: 's', host: 'learn', from: { kind: 'studio', id: 's', label: 'Learn' }, prompt: 'How strict should the rules start?', kind: 'scale', answeredBy: 'any', record: 'You set: {label}', default: 1,
      scale: { steps: ['Suggest only', 'Should', 'Must'], consequences: ['Advice.', 'Warned.', 'Fails the check.'] } });
    const slider = screen.getByRole('slider', { name: 'How strict should the rules start?' });
    expect(slider.getAttribute('aria-valuetext')).toBe('Should');
    fireEvent.change(slider, { target: { value: '2' } });
    expect(screen.getByTestId('ask-scale-value').textContent).toBe('Must');
    expect(screen.getByTestId('ask-consequence').textContent).toBe('Fails the check.');
    fireEvent.click(screen.getByTestId('ask-confirm'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 's', value: 2 });
  });

  it('text: a labelled box; Enter sends; an optional one offers Nothing to add', () => {
    const { onAnswer } = renderAsk({ id: 't', host: 'learn', from: { kind: 'studio', id: 's', label: 'Learn' }, prompt: 'Anything these docs get wrong?', kind: 'text', answeredBy: 'any', record: 'You noted: {text}', text: { optional: true, placeholder: 'e.g. we stopped using release branches' } });
    const box = screen.getByRole('textbox', { name: 'Anything these docs get wrong?' });
    fireEvent.change(box, { target: { value: 'no release branches' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onAnswer).toHaveBeenCalledWith({ askId: 't', text: 'no release branches' });
    fireEvent.click(screen.getByTestId('ask-skip'));
    expect(onAnswer).toHaveBeenLastCalledWith({ askId: 't', text: '' });
  });

  it('confirm_reason: the reason is required before the one move', () => {
    const { onAnswer } = renderAsk({ id: 'r', host: 'gate', from: { kind: 'engine', id: 'e', label: 'The engine asks' }, prompt: 'Skip QE for this delivery?', kind: 'confirm_reason', answeredBy: 'person', record: 'You chose: {label}', default: 'skip',
      options: [{ id: 'skip', token: 'skip_qe', label: 'Skip QE', tone: 'danger' }] });
    fireEvent.click(opt('skip'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'manual check done' } });
    fireEvent.click(screen.getByTestId('ask-send'));
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'r', option: 'skip', reason: 'manual check done' });
  });
});

describe('the record line and the mappers', () => {
  it('collapses to one plain line', () => {
    render(<AskRecord line="You chose: Split into two lanes" meta="sent" />);
    expect(screen.getByRole('status').textContent).toContain('You chose: Split into two lanes');
    expect(recordLine(PAUSE, { askId: 'p1', option: 'stop', reason: 'wrong repo' })).toBe('You chose: Stop · “wrong repo”');
  });

  it('an elicitation maps to text / confirm / choose / pick, and its answer back to {response} or {values}', () => {
    const text = askFromElicitation({ elicitationId: 'e', message: 'Which region?', options: null }, 'Codex');
    expect(text.kind).toBe('text');
    expect(elicitationContent(text, { askId: 'e', text: ' eu-west ' })).toEqual({ response: 'eu-west' });
    expect(askFromElicitation({ elicitationId: 'e', message: 'Proceed?', options: ['yes', 'no'] }, 'x').kind).toBe('confirm');
    expect(isYesNo(['Approve', 'Reject'])).toBe(true);
    expect(isYesNo(['A', 'B'])).toBe(false);
    const choose = askFromElicitation({ elicitationId: 'e', message: 'Pick', options: ['a', 'b', 'c'], recommended: 2 }, 'x');
    expect(choose.kind).toBe('choose');
    expect(choose.options![2]!.recommended).toBe(true);
    expect(elicitationContent(choose, { askId: 'e', option: '1' })).toEqual({ response: 'b' });
    const pick = askFromElicitation({ elicitationId: 'e', message: 'Which?', options: ['main', 'rel', 'dev'], multi: { min: 1, max: 2 }, recommended: 0 }, 'x');
    expect(pick.kind).toBe('pick');
    expect(pick.default).toEqual(['0']);
    expect(pick.detail).toBe('You can pick more than one (up to 2).');
    expect(elicitationContent(pick, { askId: 'e', options: ['2', '0'] })).toEqual({ values: ['main', 'dev'] });
  });

  it('the store keeps recommended and multi only when well-formed against the options', () => {
    expect(answerShapeOf({ options: ['a', 'b'], recommended: 1, multi: { min: 1, max: 2 } })).toEqual({ recommended: 1, multi: { min: 1, max: 2 } });
    expect(answerShapeOf({ options: ['a', 'b'], recommended: 2, multi: { min: 2, max: 3 } })).toEqual({});
    expect(answerShapeOf({ options: null, recommended: 0 })).toEqual({});
  });
});

describe('ElicitationPrompt as a guided ask', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useElicitationStore.setState({ elicitations: {}, generations: {} } as never);
    useAnsweredAsks.setState({ byKey: {} });
  });

  it('a multi-select question answers with content.values, then leaves one line where it was', async () => {
    const respond = vi.spyOn(client.api, 'respondToElicitation').mockResolvedValue({ status: 'resolved' });
    const view = makeView({ id: 'r1', status: 'running' } as never, []);
    act(() => { useElicitationStore.getState().setElicitation({ runId: 'r1', elicitationId: 'e1', message: 'Which branches?', options: ['main', 'release', 'develop'], receivedAt: new Date().toISOString(), multi: { min: 1, max: 3 }, recommended: 0 }); });
    render(<RunQuestions view={view} />);
    const prompt = screen.getByTestId('elicitation-prompt');
    expect(prompt.dataset['kind']).toBe('pick');
    fireEvent.click(within(prompt).getByRole('checkbox', { name: 'develop' }));
    await act(async () => { fireEvent.click(within(prompt).getByTestId('ask-confirm')); });
    expect(respond).toHaveBeenCalledWith('r1', { elicitationId: 'e1', action: 'accept', content: { values: ['main', 'develop'] } });
    expect(screen.queryByTestId('elicitation-prompt')).toBeNull();
    expect(screen.getByTestId('ask-record').textContent).toBe('You picked: main, develop');
  });

  it('Don’t answer declines with no content', async () => {
    const respond = vi.spyOn(client.api, 'respondToElicitation').mockResolvedValue({ status: 'resolved' });
    render(<ElicitationPrompt e={{ runId: 'r2', elicitationId: 'e2', message: 'Which region?', options: null, receivedAt: new Date().toISOString() }} who="Codex" />);
    expect(screen.getByText('Codex asks · a question, not a gate')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId('elicitation-decline')); });
    expect(respond).toHaveBeenCalledWith('r2', { elicitationId: 'e2', action: 'decline' });
  });
});


describe('studio#1177: optional reason', () => {
  it('labels the box optional and answers empty without a reason', () => {
    const { onAnswer } = renderAsk({ ...PAUSE, options: [{ id: 'note', token: 'note', label: 'Send back', needsReason: true, reasonOptional: true }] });
    fireEvent.click(opt('note'));
    expect(screen.getByTestId('ask-reason-label')).toHaveTextContent('(optional)');
    expect(screen.getByTestId('ask-reason-text')).toHaveAttribute('aria-required', 'false');
    expect(screen.getByTestId('ask-send')).toBeEnabled();
    fireEvent.keyDown(screen.getByTestId('ask-reason-text'), { key: 'Enter', ctrlKey: true });
    expect(screen.getByTestId('ask-reason-text')).not.toHaveAttribute('aria-invalid');
    expect(onAnswer).toHaveBeenCalledWith({ askId: 'p1', option: 'note' });
  });
});
