import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSettings } from '../src/components/desk/ProjectSettings.js';
import { GovernanceSwitches, ReviewMinimum } from '../src/components/GovernanceSwitches.js';
import { readAutoDelivery } from '../src/api/governanceSwitches.js';
import { plainGateQuestion } from '../src/board/deskWords.js';
import { publishCoreEvent } from '../src/hooks/eventTap.js';
import type { CoreEvent, Project } from '../src/api/types.js';

/** "Require review by another agent" against a crew that answers as its own route tests say (crew tests/governance-switches.test.ts). */
interface Row { required: boolean; sequence: number }
let rows: Record<string, Row>;
let who: unknown;
let puts: Array<{ scope: string; body: unknown }>;
let get: ((scope: string) => Response | Promise<Response> | null) | null;
let put: ((scope: string) => Response | null) | null;
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const stateOf = (scope: string): unknown => (scope === 'delivery' ? rows[scope]! : { ...rows[scope]!, effectiveRequired: rows[scope]!.required || rows['']!.required });

beforeEach(() => {
  rows = { '': { required: false, sequence: 0 }, 'p 1': { required: false, sequence: 5 }, p2: { required: true, sequence: 1 }, delivery: { required: true, sequence: 0 } };
  who = { actor: { id: 'ann', kind: 'human', trust: 'admin' }, authMode: 'required' };
  puts = [];
  get = null;
  put = null;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x');
    if (url.pathname.endsWith('/whoami')) return who === null ? json({ error: 'x' }, 500) : json(who);
    const delivery = url.pathname.endsWith('/governance/delivery-approval');
    if (!delivery && !url.pathname.endsWith('/governance/review-minimum')) return json({});
    const scope = delivery ? 'delivery' : url.searchParams.get('projectId') ?? '';
    if ((init?.method ?? 'GET') === 'GET') return (await get?.(scope)) ?? json(stateOf(scope));
    const body = JSON.parse(String(init!.body)) as { required: boolean; expectedSequence: number };
    puts.push({ scope, body });
    const other = put?.(scope) ?? null;
    if (other !== null) return other;
    if (body.expectedSequence !== rows[scope]!.sequence) return json({ error: 'stale', code: 'review_policy_stale' }, 409);
    rows[scope] = { required: body.required, sequence: body.expectedSequence + 1 };
    return json(stateOf(scope));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const settle = (): Promise<void> => act(async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); await new Promise((r) => setTimeout(r, 20)); });
const show = async (projectId?: string): Promise<ReturnType<typeof render>> => { const r = render(projectId === undefined ? <ReviewMinimum /> : <ReviewMinimum projectId={projectId} />); await settle(); return r; };
const sw = (): HTMLButtonElement => screen.getByRole('switch', { name: 'Require review by another agent' });
const on = (): boolean => sw().getAttribute('aria-checked') === 'true';
const note = (): string => document.getElementById(sw().getAttribute('aria-describedby')!)!.textContent!;
const heard = (): string => screen.getByTestId('review-minimum-done').textContent!;
const press = async (): Promise<void> => { fireEvent.click(sw()); await settle(); };

describe('what a job that delivers on its own does before it sends', () => {
  const approval = (required: boolean): void => { rows['delivery'] = { required, sequence: 1 }; };

  it('asks about unreviewed work while the approval is on, without reading the review rule', async () => {
    let read = 0;
    get = (scope) => { if (scope !== 'delivery') read += 1; return null; };
    expect([await readAutoDelivery('p 1'), read]).toEqual(['asks_unless_reviewed', 0]);
  });
  it('switched off: asks nobody, except where a review is required, which still holds unreviewed work', async () => {
    approval(false);
    expect([await readAutoDelivery(), await readAutoDelivery('p 1'), await readAutoDelivery('p2')]).toEqual(['switched_off', 'switched_off', 'asks_unless_reviewed']);
    rows['']!.required = true;
    expect(await readAutoDelivery('p 1')).toBe('asks_unless_reviewed');
  });
  it('the default project is read as the installation', async () => {
    approval(false);
    const asked: string[] = [];
    get = (scope) => { asked.push(scope); return null; };
    expect([await readAutoDelivery('default'), asked]).toEqual(['switched_off', ['delivery', '']]);
  });
  it('an engine without the approval never asks; an answer that did not come promises neither', async () => {
    get = (scope) => (scope === 'delivery' ? json({ code: 'delivery_approval_unsupported' }, 501) : null);
    expect(await readAutoDelivery()).toBe('never_asks');
    get = (scope) => (scope === 'delivery' ? json({ code: 'delivery_approval_unreadable' }, 503) : null);
    expect(await readAutoDelivery()).toBe('unreadable');
    approval(false);
    get = (scope) => (scope === 'delivery' ? null : json({}, 503));
    expect(await readAutoDelivery()).toBe('unreadable');
  });
});

describe('the installation’s switch', () => {
  it('says what it means, turns on and off with the number it read, and shows only what crew saved', async () => {
    await show();
    expect([on(), sw().disabled, note()]).toEqual([false, false, 'Off: work can go on without one.']);
    await press();
    expect([on(), puts]).toEqual([true, [{ scope: '', body: { required: true, expectedSequence: 0 } }]]);
    await press();
    expect([on(), puts[1]]).toEqual([false, { scope: '', body: { required: false, expectedSequence: 1 } }]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says before it is turned on what can’t be sent then, for the installation and for a project', async () => {
    for (const projectId of [undefined, 'p 1']) {
      const { unmount } = render(<ReviewMinimum {...(projectId === undefined ? {} : { projectId })} />);
      expect(await screen.findByRole('switch')).not.toBeChecked();
      const limit = screen.getByTestId('review-minimum-limit');
      expect(limit).toHaveTextContent('Before you turn this on');
      expect(limit).toHaveTextContent('it can’t be sent. Nobody can approve it instead. The work stays saved. Jobs that started under this rule keep it. If one still waits for another agent after you turn the rule off, a person can let it go on without that review, and the record says so.');
      unmount();
    }
  });

  it('is one press, one write', async () => {
    await show();
    fireEvent.click(sw());
    fireEvent.click(sw());
    sw().focus();
    expect([sw().disabled, sw().getAttribute('aria-disabled'), on(), heard()]).toEqual([false, 'true', false, 'Saving…']);
    expect(document.activeElement).toBe(sw());
    await settle();
    expect([puts.length, on(), sw().getAttribute('aria-disabled'), heard()]).toEqual([1, true, null, 'Saved.']);
    expect(document.activeElement).toBe(sw());
  });

  it('crew’s own notice of the save, read before the save is answered, leaves the switch usable', async () => {
    await show();
    let answer: (r: Response) => void = () => undefined;
    const slow = new Promise<Response>((r) => { answer = r; });
    put = () => { rows[''] = { required: true, sequence: 1 }; return slow as unknown as Response; };
    fireEvent.click(sw());
    act(() => { publishCoreEvent({ type: 'sharedChanged', kind: 'rule' } as unknown as CoreEvent); });
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    answer(json(stateOf('')));
    await settle();
    expect([on(), sw().disabled]).toEqual([true, false]);
  });

  it('a save answered after the page moved to another project says nothing there', async () => {
    let answer: (r: Response) => void = () => undefined;
    const slow = new Promise<Response>((r) => { answer = r; });
    put = () => slow as unknown as Response;
    const page = await show('p2');
    fireEvent.click(sw());
    page.rerender(<ReviewMinimum projectId="p 1" />);
    await settle();
    answer(json({ error: 'x' }, 500));
    await settle();
    expect([on(), sw().disabled, screen.queryByRole('alert')]).toEqual([false, false, null]);
  });

  it('a change made elsewhere in between: nothing is written over it, and the current setting is shown', async () => {
    await show();
    rows[''] = { required: false, sequence: 7 };
    await press();
    expect([on(), screen.getByRole('alert').textContent, puts.length]).toEqual([false, 'Someone changed this just now. This is the current setting.', 1]);
    await press();
    expect([on(), puts[1]!.body, screen.queryByRole('alert')]).toEqual([true, { required: true, expectedSequence: 7 }, null]);
  });

  it('a save that fails is said and never shown as done', async () => {
    await show();
    put = () => json({ error: 'locked', code: 'review_minimum_not_saved' }, 500);
    await press();
    expect([on(), screen.getByRole('alert').textContent]).toEqual([false, 'This was not changed. This is the current setting.']);
    put = () => json({ error: 'no', code: 'human_only' }, 403);
    await press();
    expect([on(), screen.getByRole('alert').textContent]).toEqual([false, 'Only an administrator can change this. Nothing was changed.']);
  });

  it('only a human admin gets the switch; everyone reads it', async () => {
    rows['']!.required = true;
    for (const actor of [{ kind: 'human', trust: 'operator' }, { kind: 'human', trust: 'observer' }, { kind: 'agent', trust: 'admin' }]) {
      who = { actor };
      await show();
      expect([on(), sw().disabled, note()], JSON.stringify(actor)).toEqual([true, true, 'On: work waits until another agent has reviewed it. Only an administrator can change this.']);
      cleanup();
    }
    who = null;
    await show();
    expect(sw().disabled).toBe(false); // crew did not say; its own 403 does
  });

  it('unreadable counts as required and is locked; it can be read again', async () => {
    for (const bad of [() => json({ error: 'x', code: 'review_minimum_unreadable' }, 503), () => json({ error: 'Project not found', code: 'review_project_unknown' }, 404), () => json({ required: 'no' }), () => json({ required: false, sequence: 'x', effectiveRequired: false }), () => json(null), () => Promise.reject(new Error('offline'))]) {
      get = bad;
      await show();
      expect([on(), sw().disabled, note()]).toEqual([true, true, 'On: work waits until another agent has reviewed it. Required: this setting can’t be read right now.']);
      get = null;
      fireEvent.click(screen.getByRole('button', { name: 'Read it again' }));
      await settle();
      expect([on(), sw().disabled]).toEqual([false, false]);
      cleanup();
    }
  });

  it('a save the engine did not confirm is said so', async () => {
    await show();
    put = () => { rows[''] = { required: true, sequence: 1 }; return json({ error: 'x', code: 'review_minimum_unconfirmed' }, 500); };
    await press();
    expect([on(), screen.getByRole('alert').textContent, heard()]).toEqual([true, 'Couldn’t confirm the change. This is the current setting.', '']);
  });

  it('a version without the switch never looks as if it required anything', async () => {
    for (const old of [json({ error: 'x', code: 'review_minimum_unsupported' }, 501), json({ message: 'Route not found' }, 404)]) {
      get = () => old.clone();
      await show();
      expect([on(), sw().disabled, note()]).toEqual([false, true, 'Off: work can go on without one. Not available: this version can’t require it, so nothing is required.']);
      cleanup();
    }
  });

  it('follows a change another window made', async () => {
    await show();
    rows[''] = { required: true, sequence: 1 };
    act(() => { publishCoreEvent({ type: 'sharedChanged', kind: 'rule' } as unknown as CoreEvent); });
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect(on()).toBe(true);
  });
});

describe('a project’s switch', () => {
  it('is the project’s own while the installation does not require it', async () => {
    await show('p 1');
    await press();
    expect([on(), puts]).toEqual([true, [{ scope: 'p 1', body: { required: true, expectedSequence: 5 } }]]);
  });

  it('cannot loosen the installation, whatever the project itself says', async () => {
    rows['']!.required = true;
    for (const id of ['p 1', 'p2']) {
      await show(id);
      expect([on(), sw().disabled, note()], id).toEqual([true, true, 'On: work waits until another agent has reviewed it. Your organization requires this for every project.']);
      fireEvent.click(sw());
      cleanup();
    }
    expect(puts).toEqual([]);
  });

  it('not knowing the installation’s setting counts as required too', async () => {
    get = (scope) => (scope === '' ? json({ error: 'x' }, 503) : null);
    await show('p 1');
    expect([on(), sw().disabled, note()]).toEqual([true, true, 'On: work waits until another agent has reviewed it. Required: this setting can’t be read right now.']);
  });

  it('an answer for the project shown before never lands on the next one', async () => {
    let late: (r: Response) => void = () => undefined;
    get = (scope) => (scope === 'p2' ? new Promise<Response>((r) => { late = r; }) : null);
    const page = render(<ReviewMinimum projectId="p2" />);
    page.rerender(<ReviewMinimum projectId="p 1" />);
    await settle();
    late(json({ required: true, sequence: 1, effectiveRequired: true }));
    await settle();
    expect(on()).toBe(false);
  });

  it('stands in the project’s settings', async () => {
    const project = { id: 'p 1', name: 'Harbor', status: 'active', description: '', scope: 'project:p 1', created_at: 1, updated_at: 1 } as unknown as Project;
    render(<ProjectSettings project={project} navigate={() => undefined} onSaved={() => undefined} />);
    await settle();
    expect(screen.getByRole('region', { name: 'Review' }).contains(sw())).toBe(true);
  });
});

describe('delivery without a person’s approval', () => {
  const NAME = 'Allow delivery without a person’s approval when no other agent reviewed the work';
  const MEANING = 'Off: a person approves before such work is pushed, opened as a pull request or published.';
  const both = async (): Promise<void> => { render(<GovernanceSwitches />); await settle(); };
  const bypass = (): HTMLButtonElement => screen.getByRole('switch', { name: NAME });
  const state = (): [boolean, boolean, string] => [bypass().getAttribute('aria-checked') === 'true', bypass().disabled, document.getElementById(bypass().getAttribute('aria-describedby')!)!.textContent!];
  const only = (f: () => Response): void => { get = (scope) => (scope === 'delivery' ? f() : null); };

  it('is off at first; turning it on writes required: false to its own address and moves nothing else', async () => {
    await both();
    expect(state()).toEqual([false, false, MEANING]);
    fireEvent.click(bypass());
    await settle();
    expect(puts).toEqual([{ scope: 'delivery', body: { required: false, expectedSequence: 0 } }]);
    expect([state(), on()]).toEqual([[true, false, 'On: such work can be pushed, opened as a pull request or published without one.'], false]);
    fireEvent.click(bypass());
    await settle();
    expect([puts[1]!.body, state()[0]]).toEqual([{ required: true, expectedSequence: 1 }, false]);
  });

  it('never looks on when it is not known to be on: older version, unreadable, odd answer', async () => {
    for (const [answer, why] of [
      [() => json({ code: 'delivery_approval_unsupported' }, 501), 'Not available in this version.'], [() => json({}, 404), 'Not available in this version.'],
      [() => json({}, 503), 'This setting can’t be read right now, so a person has to approve.'], [() => json({ required: 0, sequence: 1 }), 'This setting can’t be read right now, so a person has to approve.'],
    ] as const) {
      only(answer);
      await both();
      expect(state()).toEqual([false, true, `${MEANING} ${why}`]);
      cleanup();
    }
  });

  it('says that a required review comes first, and is only read by anyone but an admin', async () => {
    rows['']!.required = true;
    await both();
    expect(state()).toEqual([false, false, `${MEANING} A review by another agent is required above, and that comes first.`]);
    cleanup();
    who = { actor: { kind: 'human', trust: 'operator' } };
    await both();
    expect(state()[1]).toBe(true);
  });

  it('is not offered in a project', async () => {
    await show('p 1');
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('a change that reached the setting but not the audit trail is said, with the setting as it is', async () => {
    await both();
    put = () => { rows['delivery'] = { required: false, sequence: 1 }; return json({ code: 'delivery_approval_not_recorded' }, 500); };
    fireEvent.click(bypass());
    await settle();
    expect([state()[0], screen.getByRole('alert').textContent]).toEqual([true, 'This was changed, but the change could not be written to the audit trail.']);
  });
});

it('a job that waits for another agent says so and what helps', () => {
  expect(plainGateQuestion('REVIEW_REQUIRED unit 4', 'review_required')).toBe('This job needs a review before it can go on. Decide what happens next.');
});
