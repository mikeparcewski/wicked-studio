/**
 * A draft crew did not save because it failed the document check, in plain words. Crew records the reason as
 * "the draft did not meet the document floor: claims: 5 cite-off, 1 placeholder — …" (crew `interactive/draft-events.ts`, the
 * rules in `interactive/draft-skill.ts`; the kinds are those of garden's `scripts/draft/claims_scan.py`), cut at 300 characters.
 * Nothing went wrong with saving or with the job, so it must read as neither a failed save nor a failed job. Nothing of the
 * reason itself is repeated: it may hold paths and words of the document.
 */
const FAILED_CHECK = 'the draft did not meet the document floor: ';

const many = (one: string, more: string) => (n: number): string => `${n} ${n === 1 ? one : more}.`;
/** The kinds that mean the same to a reader share one line, so they are counted together. */
const CLAIMS: ReadonlyArray<{ kinds: readonly string[]; says: (n: number) => string }> = [
  { kinds: ['cite-off'], says: many('statement could not be confirmed in the source it cites', 'statements could not be confirmed in the sources they cite') },
  { kinds: ['uncited-number'], says: many('statement gives a figure without a source', 'statements give a figure without a source') },
  { kinds: ['uncited-url', 'unsourced-url'], says: many('web address has no source', 'web addresses have no source') },
  { kinds: ['dangling-source'], says: many('source it names could not be found', 'sources it names could not be found') },
  { kinds: ['escaped-source'], says: many('source it names is outside the files it may use', 'sources it names are outside the files it may use') },
  { kinds: ['placeholder'], says: many('placeholder is still in the text', 'placeholders are still in the text') },
  { kinds: ['mock-unlabelled', 'mock-label-hidden'], says: many('made-up example is not labelled as one', 'made-up examples are not labelled as such') },
];

/** The sentences for a draft the check refused; `null` when the reason is anything else. */
export function documentCheckWords(reason: string): string | null {
  if (!reason.startsWith(FAILED_CHECK)) return null;
  const said = reason.slice(FAILED_CHECK.length);
  const lines: string[] = [];
  let more = said.endsWith('…');

  const claims = /(?:^| )claims: ([^—…]*)/u.exec(said)?.[1];
  if (claims !== undefined) {
    const counts = new Map([...claims.matchAll(/(\d+) ([a-z]+(?:-[a-z]+)*)(?=,| $)/gu)].map((m) => [m[2]!, Number(m[1])]));
    for (const { kinds, says } of CLAIMS) {
      const n = kinds.reduce((sum, k) => sum + (counts.get(k) ?? 0), 0);
      for (const k of kinds) counts.delete(k);
      if (n > 0) lines.push(says(n));
    }
    more ||= counts.size > 0;
  }
  if (/(?:^| )leaks: /u.test(said)) lines.push('It contains notes about how it was made.');
  if (/(?:^| )notes: /u.test(said)) lines.push('The list of its sources and assumptions is missing or not valid.');
  const contrast = /(?:^| )contrast: (\d+) text\/background pair\(s\) .*? and (\d+) below the print size/u.exec(said);
  if (contrast !== null) {
    if (Number(contrast[1]) > 0) lines.push(many('piece of text is hard to read against its background', 'pieces of text are hard to read against their background')(Number(contrast[1])));
    if (Number(contrast[2]) > 0) lines.push(many('piece of text is too small', 'pieces of text are too small')(Number(contrast[2])));
  }
  const pages = /(?:^| )pages: the brief's budget is (\d+) printed page\(s\) (exactly|at most) and the document already declares (\d+)/u.exec(said);
  if (pages !== null) lines.push(`It has at least ${pages[3]} pages; the brief asks for ${pages[2]} ${pages[1]}.`);

  return ['The job finished, but the draft was not saved: it didn’t pass the document check.', ...lines, ...(more && lines.length > 0 ? ['The check may have found more.'] : [])].join(' ');
}
