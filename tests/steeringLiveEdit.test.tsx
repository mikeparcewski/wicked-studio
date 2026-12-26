import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';
import type { SteeringRule } from '../src/api/steering.js';

/** Two people on the Rules table: a cell someone merely opened, or a value someone else changed, never overwrites a rule. */

const listConformanceRules = vi.fn();
const upsertConformanceRule = vi.fn();
vi.mock('../src/api/client.js', async (original) => {
  const mod = await original<typeof import('../src/api/client.js')>();
  return {
    ...mod,
    api: { ...mod.api, listConformanceRules: () => listConformanceRules(), upsertConformanceRule: (r: unknown) => upsertConformanceRule(r), listClaims: async () => ({ claims: [] }) },
    apiFetch: async () => { throw new Error('not served'); },
  };
});
const { SteerSurface } = await import('../src/components/steer/SteerSurface.js');
const { SteeringRuleFormModal } = await import('../src/components/SteeringRuleForm.js');
const { publishCoreEvent } = await import('../src/hooks/eventTap.js');

const rule = (over: Partial<SteeringRule> = {}): SteeringRule => ({
  id: 'PAT-001', rule_type: 'pattern', statement: 'A', severity: 'error', confidence: 0.9, targets: {}, weight: 1,
  provenance: { source: 'ui', source_kinds: ['doc'] }, steering_type: 'architecture', applies_to: ['build'], excludes: [], ...over,
});
const other = rule({ id: 'PAT-002', statement: 'Another rule' });
let stored: SteeringRule[] = [];
const tick = (ms = 0): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** A teammate saves, and crew says so. */
const teammate = async (next: SteeringRule[], ms = 1_000): Promise<void> => {
  stored = next;
  act(() => { publishCoreEvent({ type: 'sharedChanged', kind: 'rule', id: 'PAT-001' } as unknown as CoreEvent); });
  await tick(ms);
};
const open = async (): Promise<void> => {
  render(<SteerSurface search="?view=table" pathname="/rules" navigate={() => {}} runs={[]} />);
  await tick(50);
};
const cell = (name: string): HTMLElement => screen.getAllByTestId(`steering-cell-${name}`)[0]!;
const edit = async (name: string): Promise<HTMLInputElement> => { fireEvent.click(cell(name)); await tick(); return screen.getByTestId(`steering-cell-${name}-input`) as HTMLInputElement; };

beforeEach(() => {
  vi.useFakeTimers();
  stored = [rule(), other];
  listConformanceRules.mockReset().mockImplementation(async () => ({ rules: stored }));
  upsertConformanceRule.mockReset().mockImplementation(async (r: SteeringRule) => { stored = stored.map((x) => (x.id === r.id ? r : x)); return { status: 'ok' }; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('a cell opened and left', () => {
  it.each([['statement', { statement: 'B' }], ['weight', { weight: 3 }], ['applies', { applies_to: ['review'] }]] as [string, Partial<SteeringRule>][])('%s: leaving it untouched after a teammate saved sends nothing', async (name, change) => {
    await open();
    const input = await edit(name);
    await teammate([rule(change), other]);
    fireEvent.blur(input);
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(stored[0]).toMatchObject(change);
    expect(screen.queryByTestId('rule-conflict')).toBeNull();
    // Where the focus is back on the cell, the teammate's value waits for a press.
    const waiting = screen.queryByTestId('shared-update-show');
    if (waiting !== null) fireEvent.click(waiting);
    if (name === 'statement') expect(cell('statement')).toHaveTextContent('B');
  });

  it('also when the change was heard but not read yet', async () => {
    await open();
    const input = await edit('statement');
    await teammate([rule({ statement: 'B' }), other], 10);
    fireEvent.blur(input);
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('shared-update-show'));
    expect(cell('statement')).toHaveTextContent('B');
  });
});

describe('the same field, changed by both', () => {
  it.each([[1_000, 'already read'], [10, 'heard, not read yet']])('text: both values are shown and nothing is sent until the person chooses (%i ms: %s)', async (ms) => {
    await open();
    const input = await edit('statement');
    fireEvent.change(input, { target: { value: 'C' } });
    await teammate([rule({ statement: 'B' }), other], ms);
    expect((screen.getByTestId('steering-cell-statement-input') as HTMLInputElement).value).toBe('C');
    fireEvent.blur(input);
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('rule-conflict-mine')).toHaveTextContent('C');
    expect(screen.getByTestId('rule-conflict-theirs')).toHaveTextContent('B');
    fireEvent.click(screen.getByTestId('rule-conflict-use-mine'));
    await tick(1_000);
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
    expect(stored[0]!.statement).toBe('C');
  });

  it('chips: a conflict, with both sets; keeping theirs sends nothing', async () => {
    await open();
    const input = await edit('applies');
    fireEvent.change(input, { target: { value: 'deliver' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await teammate([rule({ applies_to: ['build', 'review'] }), other]);
    fireEvent.blur(screen.getByTestId('steering-cell-applies-input'));
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('rule-conflict-mine')).toHaveTextContent('build, deliver');
    expect(screen.getByTestId('rule-conflict-theirs')).toHaveTextContent('build, review');
    fireEvent.click(screen.getByTestId('rule-conflict-keep'));
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(stored[0]!.applies_to).toEqual(['build', 'review']);
  });

  it('a rule retired while its cell is open keeps the words and cannot be saved over', async () => {
    await open();
    const input = await edit('statement');
    fireEvent.change(input, { target: { value: 'C' } });
    await teammate([rule({ retired: true }), other]);
    fireEvent.blur(screen.getByTestId('steering-cell-statement-input'));
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('rule-conflict-mine')).toHaveTextContent('C');
    expect(screen.queryByTestId('rule-conflict-use-mine')).toBeNull();
  });
});

it('different fields: this person\'s change goes on top of the teammate\'s', async () => {
  await open();
  const input = await edit('statement');
  fireEvent.change(input, { target: { value: 'C' } });
  await teammate([rule({ severity: 'warn' }), other]);
  fireEvent.blur(input);
  await tick(1_000);
  expect(stored[0]).toMatchObject({ statement: 'C', severity: 'warn' });
});

it('a refused save does not lose a teammate\'s change to another rule', async () => {
  await open();
  const input = await edit('statement');
  fireEvent.change(input, { target: { value: 'C' } });
  await teammate([rule(), { ...other, statement: 'Changed by a teammate' }]);
  upsertConformanceRule.mockRejectedValueOnce(new Error('refused'));
  fireEvent.blur(input);
  await tick(2_000);
  expect(screen.getAllByTestId('steering-cell-statement').map((c) => c.textContent)).toEqual(['A', 'Changed by a teammate']);
});

describe('the full rule form', () => {
  const form = async (now: SteeringRule): Promise<ReturnType<typeof vi.fn>> => {
    const onClose = vi.fn();
    render(<SteeringRuleFormModal type="architecture" initial={rule()} current={async () => now} onClose={onClose} onSaved={() => {}} />);
    await tick();
    return onClose;
  };
  const save = async (): Promise<void> => { fireEvent.click(screen.getByTestId('steering-form-save')); await tick(); };
  const statement = (): HTMLElement => screen.getByTestId('steering-form-statement');

  it('saved untouched sends nothing; a field both changed shows both values', async () => {
    const onClose = await form(rule({ statement: 'B' }));
    fireEvent.change(statement(), { target: { value: 'C' } });
    await save();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('rule-conflict-theirs')).toHaveTextContent('B');
    fireEvent.change(statement(), { target: { value: 'A' } });
    await save();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('choosing one\'s own keeps the fields the teammate changed elsewhere', async () => {
    await form(rule({ statement: 'B', severity: 'warn' }));
    fireEvent.change(statement(), { target: { value: 'C' } });
    await save();
    fireEvent.click(screen.getByTestId('rule-conflict-use-mine'));
    await tick();
    expect(upsertConformanceRule.mock.calls[0]![0]).toMatchObject({ statement: 'C', severity: 'warn' });
  });
});

describe('"Save mine instead" counts for exactly what was shown', () => {
  const mine = (): HTMLElement => screen.getByTestId('rule-conflict-use-mine');
  const words = (side: 'mine' | 'theirs'): string[] => screen.getAllByTestId(`rule-conflict-${side}`).map((e) => e.textContent ?? '');
  /** A changed statement and weight in the form; B changed the statement: the conflict on the statement is on screen. */
  const formConflict = async (): Promise<{ now: (r: SteeringRule | Error) => void; click: (id: string) => Promise<void> }> => {
    let current: SteeringRule | Error = rule({ statement: 'B' });
    render(<SteeringRuleFormModal type="architecture" initial={rule()} current={async () => { if (current instanceof Error) throw current; return current; }} onClose={() => {}} onSaved={() => {}} />);
    const click = async (id: string): Promise<void> => { fireEvent.click(screen.getByTestId(id)); await tick(); };
    fireEvent.change(screen.getByTestId('steering-form-statement'), { target: { value: 'C' } });
    fireEvent.change(screen.getByTestId('steering-form-weight'), { target: { value: '2' } });
    await click('steering-form-save');
    expect(words('theirs')).toHaveLength(1);
    return { now: (r) => { current = r; }, click };
  };

  it('form: another edited field changed after the display shows both, and sends nothing', async () => {
    const { now, click } = await formConflict();
    now(rule({ statement: 'B', weight: 5 }));
    await click('rule-conflict-use-mine');
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('theirs').join('|')).toMatch(/B.*\|.*5/);
    await click('rule-conflict-use-mine');
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
    expect(upsertConformanceRule.mock.calls[0]![0]).toMatchObject({ statement: 'C', weight: 2 });
  });

  it('form: a third value of the same field is shown, and sends nothing', async () => {
    const { now, click } = await formConflict();
    now(rule({ statement: 'D' }));
    await click('rule-conflict-use-mine');
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('theirs')).toEqual([expect.stringContaining('D')]);
  });

  it('form: words changed after the display are shown again, and send nothing', async () => {
    const { click } = await formConflict();
    fireEvent.change(screen.getByTestId('steering-form-statement'), { target: { value: 'E' } });
    await click('rule-conflict-use-mine');
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('mine')).toEqual([expect.stringContaining('E')]);
  });

  it('form: a rule that cannot be read again sends nothing and keeps both values', async () => {
    const { now, click } = await formConflict();
    now(new Error('down'));
    await click('rule-conflict-use-mine');
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('theirs')).toEqual([expect.stringContaining('B')]);
    expect(screen.getByTestId('steering-form-error')).toHaveTextContent('down');
  });

  it('form: nothing changed since the display saves once, pressed twice', async () => {
    await formConflict();
    fireEvent.click(mine());
    fireEvent.click(screen.queryByTestId('rule-conflict-use-mine') ?? screen.getByTestId('steering-form-save'));
    await tick();
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
    expect(upsertConformanceRule.mock.calls[0]![0]).toMatchObject({ statement: 'C', weight: 2 });
  });

  /** The same conflict from a table cell. */
  const cellConflict = async (): Promise<void> => {
    await open();
    const input = await edit('statement');
    fireEvent.change(input, { target: { value: 'C' } });
    await teammate([rule({ statement: 'B' }), other]);
    fireEvent.blur(input);
    await tick(1_000);
    expect(words('theirs')).toEqual([expect.stringContaining('B')]);
    // Everything heard so far is on screen: what changes next is known only by asking.
    const waiting = screen.queryByTestId('shared-update-show');
    if (waiting !== null) fireEvent.click(waiting);
    await tick(1_000);
  };

  it.each([['a third value', { statement: 'D' }, 'D'], ['a retired rule', { statement: 'B', retired: true }, 'B']] as [string, Partial<SteeringRule>, string][])('cell: %s nobody announced is shown, and nothing is sent', async (_name, change, theirs) => {
    await cellConflict();
    stored = [rule(change), other];
    fireEvent.click(mine());
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('theirs')).toEqual([expect.stringContaining(theirs)]);
  });

  it('cell: a rule that is no longer there is not made again', async () => {
    await cellConflict();
    stored = [other];
    fireEvent.click(mine());
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('mine')).toEqual([expect.stringContaining('C')]);
  });

  it('cell: a field this person did not touch, changed after the display, is kept; unchanged values save once', async () => {
    await cellConflict();
    stored = [rule({ statement: 'B', weight: 5 }), other];
    fireEvent.click(mine());
    await tick(1_000);
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
    expect(stored[0]).toMatchObject({ statement: 'C', weight: 5 });
    expect(screen.queryByTestId('rule-conflict')).toBeNull();
  });

  it('cell: a rule that cannot be read again sends nothing and keeps both values', async () => {
    await cellConflict();
    listConformanceRules.mockRejectedValueOnce(new Error('down'));
    fireEvent.click(mine());
    await tick(1_000);
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(words('mine')).toEqual([expect.stringContaining('C')]);
    expect(words('theirs')).toEqual([expect.stringContaining('B')]);
  });
});

describe('a new rule never replaces one a teammate made with the same id', () => {
  const field = (name: string): HTMLInputElement => screen.getByTestId(`steering-draft-${name}`) as HTMLInputElement;
  const type = (name: string, value: string): void => { act(() => field(name).focus()); fireEvent.change(field(name), { target: { value } }); };
  const enter = async (): Promise<void> => { fireEvent.keyDown(field('statement'), { key: 'Enter' }); await tick(1_000); };
  /** B opened Add and got the next free id. */
  const draft = async (): Promise<string> => { await open(); fireEvent.click(screen.getByTestId('steering-grid-add')); await tick(); return field('id').value; };

  it.each(['announced, still waiting behind the button', 'not announced'])('the id both were offered (%s): nothing is sent, the words stay, another id saves once', async (how) => {
    const id = await draft();
    type('statement', 'B\'s rule');
    const theirs = rule({ id, statement: 'A\'s rule' });
    if (how.startsWith('announced')) await teammate([rule(), other, theirs]);
    else stored = [rule(), other, theirs];
    await enter();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('steering-draft-error')).toHaveTextContent('A\'s rule');
    expect(field('statement').value).toBe('B\'s rule');
    type('id', 'PAT-777');
    await enter();
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
    expect(stored.find((r) => r.id === id)?.statement).toBe('A\'s rule');
  });

  it('once the teammate\'s rule is on screen the row says the id was taken, never "will UPDATE"', async () => {
    const id = await draft();
    type('statement', 'B\'s rule');
    await teammate([rule(), other, rule({ id, statement: 'A\'s rule' })]);
    fireEvent.click(screen.getByTestId('shared-update-show'));
    await tick();
    expect(screen.getByTestId('steering-draft-issue')).toHaveTextContent('was taken');
    expect(screen.getByTestId('steering-draft-issue')).not.toHaveTextContent('UPDATE');
    await enter();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
  });

  it('an id typed on purpose updates the rule it named, unless that rule changed since', async () => {
    await draft();
    type('id', 'PAT-002');
    expect(screen.getByTestId('steering-draft-issue')).toHaveTextContent('UPDATE');
    type('statement', 'Mine');
    stored = [rule(), { ...other, statement: 'Changed since' }];
    await enter();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('steering-draft-error')).toHaveTextContent('Changed since');
    stored = [rule(), other];
    await enter();
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
  });

  it('a list that cannot be read again sends nothing and keeps the words', async () => {
    await draft();
    type('statement', 'B\'s rule');
    listConformanceRules.mockRejectedValueOnce(new Error('down'));
    await enter();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('steering-draft-error')).toHaveTextContent('down');
    expect(field('statement').value).toBe('B\'s rule');
  });

  it('the new-rule form checks the same way', async () => {
    let taken: SteeringRule | undefined = rule({ id: 'PAT-100', statement: 'A\'s rule' });
    render(<SteeringRuleFormModal type="architecture" initial={rule({ id: 'PAT-100', statement: '' })} create current={async () => taken} onClose={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByTestId('steering-form-statement'), { target: { value: 'B\'s rule' } });
    fireEvent.click(screen.getByTestId('steering-form-save'));
    await tick();
    expect(upsertConformanceRule).not.toHaveBeenCalled();
    expect(screen.getByTestId('steering-form-error')).toHaveTextContent('A\'s rule');
    expect((screen.getByTestId('steering-form-statement') as HTMLTextAreaElement).value).toBe('B\'s rule');
    taken = undefined;
    fireEvent.click(screen.getByTestId('steering-form-save'));
    await tick();
    expect(upsertConformanceRule).toHaveBeenCalledTimes(1);
  });
});
