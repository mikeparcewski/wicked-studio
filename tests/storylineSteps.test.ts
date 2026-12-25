import { describe, expect, it } from 'vitest';
import { storylineChapters, type DemoView } from '../src/api/demo.js';

const steps = (...list: unknown[]): string[] =>
  storylineChapters({ storyline: { segments: [{ key: 'a', title: 'A', steps: list }] } } as unknown as DemoView)[0]!.steps;

describe('the recording plan names every step the person approves', () => {
  it('reads the verb beside an optional flag, in either order', () => {
    const click = { click: { target: { button: 'Save' } } };
    expect(steps({ optional: false, ...click })).toEqual(steps(click));
    expect(steps({ ...click, optional: true })).toEqual(steps(click));
    expect(steps(click)).toEqual(['Click button “Save”']);
  });

  it('shows an attached file and names a step it does not know', () => {
    expect(steps({ attach: { target: { button: 'Upload' }, file: 'plan.pdf' } })).toEqual(['Attach “plan.pdf” to button “Upload”']);
    expect(steps({ swipe: { target: { button: 'Next' } } })).toEqual(['Other step: swipe']);
  });

  it('still leaves out pauses and pointer clean-up', () => {
    expect(steps({ hold: { ms: 200 } }, { unpoint: null })).toEqual([]);
  });
});
