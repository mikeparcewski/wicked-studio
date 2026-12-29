import { describe, expect, it } from 'vitest';
import { documentCheckWords } from '../src/board/documentCheckWords.js';

// The breaches word for word as crew writes them (crew `interactive/draft-skill.ts`), joined and cut as it records them.
const CLAIMS = (kinds: string) => `claims: ${kinds} — every number, URL and product claim must be cited (data-source path:line), every mock visibly labelled, and no placeholder copy may ship`;
const CONTRAST = (n: number, small: number) => `contrast: ${n} text/background pair(s) below the 4.5:1 floor and ${small} below the print size floor — the reader must be able to read it`;
const PAGES = "pages: the brief's budget is 2 printed page(s) exactly and the document already declares 3 — a page-size/count breach (the count is a lower bound: it cannot see a wrapper that overflows its sheet)";
const LEAKS = 'leaks: 2 narration, 1 run-id in the document — how it was made (paths, run ids, check names, source markers, "I used …") goes in notes.json and the reply, never in the document';
const NOTES = 'notes: notes.json is missing at notes.json: write it beside the document, even with empty lists — notes.json lists what was left out, the sources used and the assumptions';
const reason = (...breaches: string[]): string => {
  const flat = breaches.join(' ');
  return `the draft did not meet the document floor: ${flat.length > 300 ? `${flat.slice(0, 300)}…` : flat}`;
};
const FIRST = 'The job finished, but the draft was not saved: it didn’t pass the document check.';

describe('why a draft was not saved', () => {
  it.each([
    ['5 cite-off', '5 statements could not be confirmed in the sources they cite.'],
    ['1 cite-off', '1 statement could not be confirmed in the source it cites.'],
    ['6 uncited-number, 1 placeholder', '6 statements give a figure without a source. 1 placeholder is still in the text.'],
    ['1 uncited-url, 2 unsourced-url', '3 web addresses have no source.'],
    ['1 mock-label-hidden, 1 mock-unlabelled', '2 made-up examples are not labelled as such.'],
    ['1 dangling-source, 2 escaped-source', '1 source it names could not be found. 2 sources it names are outside the files it may use.'],
  ])('claims: %s', (kinds, words) => {
    expect(documentCheckWords(reason(CLAIMS(kinds)))).toBe(`${FIRST} ${words}`);
  });

  it('the other rules', () => {
    expect(documentCheckWords(reason(CONTRAST(2, 0)))).toBe(`${FIRST} 2 pieces of text are hard to read against their background.`);
    expect(documentCheckWords(reason(CONTRAST(0, 1)))).toBe(`${FIRST} 1 piece of text is too small.`);
    expect(documentCheckWords(reason(PAGES))).toBe(`${FIRST} It has at least 3 pages; the brief asks for exactly 2.`);
    expect(documentCheckWords(reason(LEAKS))).toBe(`${FIRST} It contains notes about how it was made.`);
    expect(documentCheckWords(reason(NOTES))).toBe(`${FIRST} The list of its sources and assumptions is missing or not valid.`);
  });

  it('several rules, a cut reason and a new kind beside a known one: what is known, and that there may be more', () => {
    expect(documentCheckWords(reason(CLAIMS('1 placeholder'), CONTRAST(4, 0), LEAKS))).toBe(`${FIRST} 1 placeholder is still in the text. It contains notes about how it was made. 4 pieces of text are hard to read against their background. The check may have found more.`);
    expect(documentCheckWords(reason(CLAIMS('3 brand-new, 1 placeholder')))).toBe(`${FIRST} 1 placeholder is still in the text. The check may have found more.`);
    // Cut in the middle of a kind: its count is not guessed.
    expect(documentCheckWords('the draft did not meet the document floor: claims: 2 cite-off, 14 uncited-num…')).toBe(`${FIRST} 2 statements could not be confirmed in the sources they cite. The check may have found more.`);
  });

  it('an unknown kind: the first sentence only', () => {
    expect(documentCheckWords(reason(CLAIMS('3 brand-new')))).toBe(FIRST);
    expect(documentCheckWords(reason('the self-check reports FAIL on tables — a verdict this floor cannot attribute to one rule, so the document is not published on it'))).toBe(FIRST);
  });

  it('any other reason is not the check’s', () => {
    for (const r of ['write refused', 'interrupted by a restart', 'the run was stopped', '']) expect(documentCheckWords(r)).toBeNull();
  });
});
