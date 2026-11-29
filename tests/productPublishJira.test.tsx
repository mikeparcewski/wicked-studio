// wicked-crew#1901 (DES-1901-studio, approved by coord 2026-11-28): Publish the plan to a Jira project linked to the
// job's project, beside GitHub. Every crew answer here is the route's own (tests/fixtures/product-publish-jira.wire.json:
// captured from crew's registerProductPublishRoutes on crew main f000b617 against the fake Atlassian server). A mixed
// answer is two real answers joined the way crew joins them (crew product-publish.ts:1384: the GitHub targets, then the
// Jira ones). The GitHub tests (productPublish.test.tsx) are unchanged.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError } from '../src/api/errors.js';
import { type ProductPublishResponse, productPublishApi, publicationOf, publicationsOf, publishCardOf, publishRefusal, publishResponseOf, targetName } from '../src/api/productPublish.js';
import { ProductPublish, itemStateWords, jiraKeyOf } from '../src/components/product/ProductPublish.js';

interface Answer { status: number; body: Record<string, unknown> }
const JIRA = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'product-publish-jira.wire.json'), 'utf8')) as { runId: string; projectId: string; answers: Record<string, Answer> };
const GH = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'product-publish.wire.json'), 'utf8')) as { answers: Record<string, Answer> };
const J = (name: string): Answer => structuredClone(JIRA.answers[name]!);
const RUN = JIRA.runId;
const PID = JIRA.projectId;
type Item = Record<string, unknown>;
type Pub = { system?: string; repo: string; source: string; publishHash: string; published: boolean; items: Item[] };
const pubOf = (name: string): Pub => (J(name).body as { publication: Pub }).publication;
/** crew's GET with a GitHub repository and a Jira project linked: GitHub's targets first, then Jira's (crew product-publish.ts:1384). */
const mixed = (): Record<string, unknown> => {
  const gh = structuredClone(GH.answers['get-before']!.body) as { targets: unknown[] };
  return { ...gh, targets: [...gh.targets, ...(J('get-before').body['targets'] as unknown[])] };
};
const refusal = (a: Answer): ApiError => new ApiError(a.status, String(a.body['error']), a.body);

describe('reading crew’s Jira answers', () => {
  it('reads every Jira answer the route gives, whole', () => {
    for (const n of ['get-before', 'get-after', 'get-unsure', 'get-resolved', 'get-jira-only-publishable', 'get-jira-not-publishable', 'get-hostless', 'get-two-sites', 'get-after-hostless', 'get-after-relink', 'get-after-relink-hostless', 'get-after-relink-unlinked', 'get-after-hostless-relink-unlinked', 'get-after-retry-relink-unlinked']) expect(publicationsOf(J(n).body, RUN), n).not.toBeNull();
    for (const n of ['post-card', 'post-done', 'post-unsure', 'post-card-over-unsure', 'post-resolve-exists', 'post-resolve-absent', 'post-differs', 'post-card-task', 'post-card-hostless', 'post-done-hostless']) expect(publishResponseOf(J(n).body, RUN, PID), n).not.toBeNull();
    expect(publicationOf((J('post-unresolved').body as { publication: unknown }).publication)).not.toBeNull();
    expect(publicationsOf(mixed(), RUN)!.targets.map((t) => [t.system ?? 'github', t.repo, t.label ?? null])).toEqual([['github', 'owner/app', null], ['jira', 'PROJA@c1', 'PROJA on acme.atlassian.net']]);
  });

  it('a card says the system, the site and each item’s issue type; a publication says each issue’s key and page', () => {
    const card = publishResponseOf(J('post-card').body, RUN, PID)!.card;
    expect([card.system, card.repo, card.site, card.identity]).toEqual(['jira', 'PROJA@c1', 'acme.atlassian.net', 'acct-1']);
    expect(card.items.map((i) => [i.key, i.issueType])).toEqual([['e1', 'Epic'], ['e1.f1', 'Story'], ['e1.f1.s1', 'Sub-task'], ['e1.f1.s2', 'Sub-task']]);
    const p = publicationsOf(J('get-after').body, RUN)!.publications[0]!;
    expect([p.system, p.published]).toEqual(['jira', true]);
    expect(p.items.map((i) => [i.ref, i.number, i.url])).toEqual([100, 101, 102, 103].map((n) => [`PROJA-${n}`, null, `https://acme.atlassian.net/browse/PROJA-${n}`]));
    // A GitHub answer reads as GitHub, as before: crew names no system for it.
    expect(publishResponseOf(GH.answers['post-card']!.body, RUN, PID)!.card.system).toBeUndefined();
  });

  it('an unknown system is unreadable, never read as GitHub (a target, a card, a publication)', () => {
    const t = mixed() as { targets: Array<Record<string, unknown>> };
    t.targets[0]!['system'] = 'gitlab';
    expect(publicationsOf(t, RUN)).toBeNull();
    const card = structuredClone(GH.answers['post-card']!.body) as { card: Record<string, unknown> };
    card.card['system'] = 'ado';
    expect(publishResponseOf(card, RUN, PID)).toBeNull();
    const pub = structuredClone(GH.answers['post-done']!.body) as { publication: Record<string, unknown> };
    pub.publication['system'] = 'linear';
    expect(publicationOf(pub.publication)).toBeNull();
  });

  it('a label crew sent but can’t be read makes the answer unreadable; with no label the target is named by its selector', () => {
    const bad = J('get-before').body as { targets: Array<Record<string, unknown>> };
    bad.targets[0]!['label'] = 42;
    expect(publicationsOf(bad, RUN)).toBeNull();
    const none = J('get-before').body as { targets: Array<Record<string, unknown>> };
    delete none.targets[0]!['label'];
    const t = publicationsOf(none, RUN)!.targets[0]!;
    expect(targetName(t)).toBe('PROJA@c1');
    expect(targetName(publicationsOf(J('get-hostless').body, RUN)!.targets[0]!)).toBe('PROJA on site c1');
  });

  it('a Jira item whose parts disagree is unreadable (no key, another project’s key, a page that is not that issue’s, a number)', () => {
    const cases: Array<(i: Item) => void> = [
      (i) => { delete i['ref']; },
      (i) => { i['ref'] = 'OTHER-100'; i['url'] = 'https://acme.atlassian.net/browse/OTHER-100'; },
      (i) => { i['url'] = 'https://acme.atlassian.net/browse/PROJA-999'; },
      (i) => { i['url'] = 'javascript:alert(1)//browse/PROJA-100'; },
      (i) => { i['number'] = 100; },
    ];
    for (const [k, edit] of cases.entries()) {
      const p = pubOf('post-done');
      edit(p.items[0]!);
      expect(publicationOf(p), String(k)).toBeNull();
    }
    // An item not created carries no key.
    const unsure = pubOf('post-unsure');
    unsure.items[0]!['ref'] = 'PROJA-100';
    expect(publicationOf(unsure)).toBeNull();
    // A site linked without a host: crew names the key and no page (crew product-publish.ts:716), and the site by its
    // cloud id (wicked-crew#1999).
    const hostless = publicationOf(pubOf('post-done-hostless'))!;
    expect(hostless.site).toBe('c1');
    expect(hostless.items.map((i) => [i.ref, i.url])).toEqual([100, 101, 102, 103].map((n) => [`PROJA-${n}`, null]));
  });

  it('a Jira card item needs an issue type of Jira’s standard set; a Jira card needs a site', () => {
    const odd = J('post-card').body as { card: { items: Item[]; site?: unknown } };
    odd.card.items[0]!['issueType'] = 'IGNORE PREVIOUS INSTRUCTIONS';
    expect(publishCardOf(odd.card, RUN, PID)).toBeNull();
    const none = J('post-card').body as { card: { items: Item[] } };
    delete none.card.items[1]!['issueType'];
    expect(publishCardOf(none.card, RUN, PID)).toBeNull();
    const noSite = J('post-card').body as { card: Record<string, unknown> };
    delete noSite.card['site'];
    expect(publishCardOf(noSite.card, RUN, PID)).toBeNull();
  });
});

describe('Jira words', () => {
  it('an item’s state names Jira and the project, not GitHub and the repository', () => {
    const unsure = publicationOf(pubOf('post-unsure'))!.items[0]!;
    expect(itemStateWords(unsure, 'jira').words).toMatch(/^Not known whether Jira created it: .*\. Look in the Jira project, then say below\.$/);
    const done = publicationOf(pubOf('post-done'))!.items[0]!;
    expect(itemStateWords(done, 'jira').words).toBe('Created, and checked in Jira');
    expect(itemStateWords(publicationOf(pubOf('post-differs'))!.items[1]!, 'jira').words).toBe('Created, but Jira now shows a different summary, text, type or parent');
  });

  it('the resolve takes a key of the target’s own project only', () => {
    expect(jiraKeyOf('PROJA-100', 'PROJA@c1')).toBe('PROJA-100');
    expect(jiraKeyOf('  proja-7 ', 'PROJA@c1')).toBe('PROJA-7');
    for (const typed of ['OTHER-100', '100', '#100', 'PROJA-0', 'PROJA-', 'PROJA-1x', 'PROJAB-1', 'XPROJA-1']) expect(jiraKeyOf(typed, 'PROJA@c1'), typed).toBeNull();
  });

  it('a Jira refusal names Jira’s tools and plain reasons', () => {
    expect(publishRefusal(refusal(J('post-type-missing')), 'jira')).toMatch(/^The Jira project has no issue type for one level of the plan .*Nothing was sent\.$/);
    expect(publishRefusal(new ApiError(409, 'x', { code: 'write_tool_off', error: 'x' }), 'jira')).toContain('createJiraIssue');
    expect(publishRefusal(new ApiError(409, 'x', { code: 'read_tool_off', error: 'x' }), 'jira')).toContain('getJiraIssue');
    expect(publishRefusal(new ApiError(409, 'x', { code: 'write_tool_shape', error: 'x' }), 'jira')).toContain('Nothing was sent.');
    expect(publishRefusal(refusal(J('post-resolve-differs')), 'jira')).toBe('That issue isn’t this item: its summary or text isn’t what was approved for it. Nothing was recorded.');
    // GitHub's words are GitHub's.
    expect(publishRefusal(new ApiError(409, 'x', { code: 'write_tool_off', error: 'x' }))).toContain('issue_write');
  });
});

describe('the Publish block, to Jira', () => {
  let read: ReturnType<typeof vi.spyOn>;
  let post: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    read = vi.spyOn(productPublishApi, 'read');
    post = vi.spyOn(productPublishApi, 'post');
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  const mount = async (): Promise<void> => { await act(async () => { render(<ProductPublish projectId={PID} runId={RUN} />); }); };

  it('show, then create: the card names the project, its site, the account and each issue type; the issues link by key', async () => {
    read.mockResolvedValueOnce(J('get-before').body).mockResolvedValueOnce(J('get-after').body);
    post.mockResolvedValueOnce(J('post-card').body).mockResolvedValueOnce(J('post-done').body);
    await mount();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Publish the plan$/);
    expect(screen.getByTestId('product-publish-show')).toHaveTextContent('Show the 4 issues for PROJA on acme.atlassian.net');
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(post).toHaveBeenLastCalledWith(PID, { runId: RUN, repo: 'PROJA@c1' });
    const card = screen.getByTestId('product-publish-card');
    expect(screen.getByTestId('product-publish-card-what')).toHaveTextContent('crew creates these 4 issues in the Jira project PROJA on acme.atlassian.net as the Atlassian account acct-1 on jira');
    expect(within(card).getAllByTestId('product-publish-card-type').map((s) => s.textContent)).toEqual(['Epic', 'Story', 'Sub-task', 'Sub-task']);
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-confirm')); });
    expect(post).toHaveBeenLastCalledWith(PID, { runId: RUN, repo: 'PROJA@c1', confirm: J('post-card').body['publishHash'] });
    expect(screen.getByTestId('product-publish-verdict')).toHaveTextContent('Published: all 4 issues created and checked in Jira.');
    const links = screen.getAllByTestId('product-publish-link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([100, 101, 102, 103].map((n) => [`PROJA-${n} ↗`, `https://acme.atlassian.net/browse/PROJA-${n}`]));
    expect(within(screen.getByTestId('product-publish-publication')).getByText('PROJA on acme.atlassian.net')).toBeTruthy();
    expect(screen.queryByTestId('product-publish-show')).toBeNull();
  });

  it('a Jira project and a GitHub repository: the pick names each by crew’s label, and each says whether it can take the plan', async () => {
    const both = mixed() as { publishable: unknown; targets: Array<Record<string, unknown>> };
    // The plan is fine for GitHub, and too long a title for Jira (crew's per-target answer).
    both.targets[1]!['publishable'] = (J('get-jira-not-publishable').body['targets'] as Array<Record<string, unknown>>)[0]!['publishable'];
    read.mockResolvedValue(both);
    await mount();
    const pick = screen.getByTestId('product-publish-pick') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(['owner/app (gh)', 'PROJA on acme.atlassian.net (jira)']);
    expect(screen.getByTestId('product-publish-show')).toBeTruthy();
    expect(screen.queryByTestId('product-publish-blocked')).toBeNull();
    await act(async () => { fireEvent.change(pick, { target: { value: '1' } }); });
    expect(screen.getByTestId('product-publish-blocked')).toHaveTextContent('For PROJA on acme.atlassian.net: the title of e1 is longer than the 255 characters a Jira summary holds.');
    expect(screen.queryByTestId('product-publish-show')).toBeNull();
    // The pick stays, so a person can go back to the repository.
    expect(screen.getByTestId('product-publish-pick')).toBeTruthy();
  });

  it('a plan GitHub can’t take can still go to Jira when crew says so', async () => {
    read.mockResolvedValue(J('get-jira-only-publishable').body);
    await mount();
    expect(screen.queryByTestId('product-publish-blocked')).toBeNull();
    expect(screen.getByTestId('product-publish-show')).toHaveTextContent('Show the 4 issues for PROJA on acme.atlassian.net');
  });

  it('a not-known item is settled by its Jira key, of the target’s project only', async () => {
    read.mockResolvedValueOnce(J('get-unsure').body).mockResolvedValue(J('get-resolved').body);
    post.mockResolvedValueOnce(J('post-resolve-exists').body);
    await mount();
    const resolve = screen.getByTestId('product-publish-resolve');
    const input = within(resolve).getByRole('textbox');
    expect(input).toHaveAttribute('placeholder', 'Issue key, like PROJA-12');
    const exists = screen.getByTestId('product-publish-resolve-exists');
    for (const typed of ['100', 'OTHER-100', '#100']) {
      fireEvent.change(input, { target: { value: typed } });
      expect(exists, typed).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: 'proja-100' } });
    expect(exists).toBeEnabled();
    await act(async () => { fireEvent.click(exists); });
    expect(post).toHaveBeenLastCalledWith(PID, { runId: RUN, repo: 'PROJA@c1', resolve: { key: 'e1', issue: 'PROJA-100' } });
    expect(screen.getAllByTestId('product-publish-link')[0]).toHaveTextContent('PROJA-100 ↗');
  });

  it('a site with no host shows each key without a link', async () => {
    // crew's own answer for a site linked without a host (wicked-crew#1999 recapture): the site is the cloud id, no page.
    read.mockResolvedValue(J('get-after-hostless').body);
    await mount();
    expect(screen.queryByTestId('product-publish-link')).toBeNull();
    expect(screen.getAllByTestId('product-publish-ref').map((s) => s.textContent)).toEqual(['PROJA-100', 'PROJA-101', 'PROJA-102', 'PROJA-103']);
  });

  it('a project with nothing linked names both kinds of tracker', async () => {
    read.mockResolvedValue({ ...J('get-before').body, targets: [] });
    await mount();
    expect(screen.getByTestId('product-publish-no-target')).toHaveTextContent('link a GitHub repository to this project as a tracker, or a Jira project');
  });

  it('a Jira refusal on Show is said in Jira’s words', async () => {
    read.mockResolvedValue(J('get-before').body);
    post.mockRejectedValueOnce(refusal(J('post-type-missing')));
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(screen.getByTestId('product-publish-refused')).toHaveTextContent(/^The Jira project has no issue type for one level of the plan/);
  });
});

describe('review round 1 (codex and agy on #1514)', () => {
  let read: ReturnType<typeof vi.spyOn>;
  let post: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    read = vi.spyOn(productPublishApi, 'read');
    post = vi.spyOn(productPublishApi, 'post');
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  const mount = async (): Promise<void> => { await act(async () => { render(<ProductPublish projectId={PID} runId={RUN} />); }); };
  const deferred = <T,>() => { let res!: (v: T) => void; const promise = new Promise<T>((a) => { res = a; }); return { promise, res }; };

  it('CONTRACT: a Jira target without its own answer on the plan is unreadable (it never borrows GitHub’s)', () => {
    const g = J('get-jira-not-publishable').body as { targets: Array<Record<string, unknown>> };
    delete g.targets[0]!['publishable'];
    expect(publicationsOf(g, RUN)).toBeNull();
  });

  // wicked-crew#1999 (R-B on #1527, W16): a page off the site is never linked, and no longer makes the answer unreadable.
  it('SECURITY: a card’s site binds its issue pages: another host or a page on a hostless site is never linked; a degenerate host is unreadable', () => {
    const urls = (r: ProductPublishResponse | null) => r!.publication!.items.map((i) => i.url);
    const other = J('post-done').body as { publication: Pub };
    for (const i of other.publication.items) i['url'] = String(i['url']).replace('acme.atlassian.net', 'elsewhere.example');
    expect(urls(publishResponseOf(other, RUN, PID))).toEqual([null, null, null, null]);
    // A hostless card (its site is the target's cloud id): crew gives no page, so any page is not crew's.
    const hostless = J('post-done').body as { card: Record<string, unknown>; publication: Pub & { site?: string } };
    hostless.card['site'] = 'c1';
    hostless.publication.site = 'c1';
    expect(urls(publishResponseOf(hostless, RUN, PID))).toEqual([null, null, null, null]);
    // A publication on the publication's site but beside a card on another: only the card's site is linked.
    const offCard = J('post-done').body as { card: Record<string, unknown> };
    offCard.card['site'] = 'acme-two.atlassian.net';
    expect(urls(publishResponseOf(offCard, RUN, PID))).toEqual([null, null, null, null]);
    // A created issue with no page shows its key; the others keep theirs.
    const pageless = J('post-done').body as { publication: Pub };
    pageless.publication.items[0]!['url'] = null;
    expect(urls(publishResponseOf(pageless, RUN, PID))).toEqual([null, ...[101, 102, 103].map((n) => `https://acme.atlassian.net/browse/PROJA-${n}`)]);
    for (const site of ['..', '.atlassian.net', '-a.b']) {
      const card = J('post-card').body as { card: Record<string, unknown> };
      card.card['site'] = site;
      expect(publishCardOf(card.card, RUN, PID), site).toBeNull();
    }
    const dots = pubOf('post-done');
    for (const i of dots.items) i['url'] = String(i['url']).replace('acme.atlassian.net', '..');
    expect(publicationOf(dots)).toBeNull();
    // A site of one label is a host crew can name (crew jiraUrl); a hostless card names the target's own cloud id only.
    const single = J('post-done').body as { card: Record<string, unknown>; publication: Pub & { site?: string } };
    single.card['site'] = 'jira';
    single.publication.site = 'jira';
    for (const i of single.publication.items) i['url'] = String(i['url']).replace('acme.atlassian.net', 'jira');
    expect(publishResponseOf(single, RUN, PID)).not.toBeNull();
    const otherCloud = J('post-card-hostless').body as { card: Record<string, unknown> };
    otherCloud.card['site'] = 'c2';
    // `c2` reads as a one-label host now, which is still a site: the page check above is what binds it.
    expect(publishCardOf(otherCloud.card, RUN, PID)!.site).toBe('c2');
  });

  it('CORRECTNESS: a Jira card shows each text as crew sends it ({{parent}} is literal there: the parent is a field)', async () => {
    read.mockResolvedValue(J('get-before').body);
    const c = J('post-card').body as { card: { items: Item[] } };
    c.card.items[2]!['body'] = `Render {{parent}} literally${String(c.card.items[2]!['body']).slice(String(c.card.items[2]!['body']).indexOf('\n\nPublished'))}`;
    post.mockResolvedValueOnce(c);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(screen.getAllByTestId('product-publish-card-item')[2]!.querySelector('pre')!.textContent).toMatch(/^Render \{\{parent\}\} literally\n\nPublished by wicked-crew/);
  });

  it('CORRECTNESS: once its only target is published, a plan only Jira could take shows no GitHub refusal', async () => {
    const after = J('get-after').body;
    after['publishable'] = (J('get-jira-only-publishable').body as { publishable: unknown }).publishable;
    read.mockResolvedValue(after);
    await mount();
    expect(screen.getByTestId('product-publish-verdict')).toHaveTextContent('Published: all 4 issues created and checked in Jira.');
    expect(screen.queryByTestId('product-publish-blocked')).toBeNull();
  });

  it('CORRECTNESS: the pick follows the target, not its place: a refusal for one target is not shown for another', async () => {
    // A repository and the same Jira key on two sites (crew's get-two-sites targets after GitHub's).
    const three = { ...mixed(), targets: [...(GH.answers['get-before']!.body['targets'] as unknown[]), ...(J('get-two-sites').body['targets'] as unknown[])] };
    // The repository holds a not-known issue from an earlier attempt (crew's GitHub get-unsure publication).
    read.mockResolvedValueOnce({ ...three, publications: GH.answers['get-unsure']!.body['publications'] });
    post.mockRejectedValueOnce(refusal(J('post-type-missing'))).mockResolvedValueOnce(GH.answers['post-resolve-absent']!.body);
    await mount();
    await act(async () => { fireEvent.change(screen.getByTestId('product-publish-pick'), { target: { value: '1' } }); });
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(post).toHaveBeenLastCalledWith(PID, { runId: RUN, repo: 'PROJA@c1' });
    expect(screen.getByTestId('product-publish-refused')).toHaveTextContent('The Jira project has no issue type');
    // A person settles the repository's issue, and crew's next read says the repository is published: the list
    // shrinks, and the pick stays on PROJA@c1 with its refusal.
    read.mockResolvedValue({ ...three, publications: [GH.answers['post-done']!.body['publication']] });
    await act(async () => { fireEvent.click(screen.getAllByTestId('product-publish-resolve-absent')[0]!); });
    const pick = screen.getByTestId('product-publish-pick') as HTMLSelectElement;
    expect(pick.options[pick.selectedIndex]!.textContent).toBe('PROJA on acme.atlassian.net (jira)');
    expect(screen.getByTestId('product-publish-refused')).toHaveTextContent('The Jira project has no issue type');
    // Picking the other site clears the refusal shown for the first.
    await act(async () => { fireEvent.change(pick, { target: { value: '1' } }); });
    expect(pick.options[pick.selectedIndex]!.textContent).toBe('PROJA on acme-two.atlassian.net (jira)');
    expect(screen.queryByTestId('product-publish-refused')).toBeNull();
  });

  it('CORRECTNESS: a blocked Jira target left alone beside a published repository is named', async () => {
    const both = mixed() as { targets: Array<Record<string, unknown>>; publications: unknown[] };
    both.targets[1]!['publishable'] = (J('get-jira-not-publishable').body['targets'] as Array<Record<string, unknown>>)[0]!['publishable'];
    both.publications = [GH.answers['post-done']!.body['publication']];
    read.mockResolvedValue(both);
    await mount();
    expect(screen.getByTestId('product-publish-blocked')).toHaveTextContent('For PROJA on acme.atlassian.net: the title of e1 is longer than the 255 characters a Jira summary holds.');
  });

  it('TESTS: a confirm’s and a resolve’s own answers show before any refresh lands', async () => {
    const g1 = deferred<unknown>();
    read.mockResolvedValueOnce(J('get-before').body).mockReturnValueOnce(g1.promise);
    post.mockResolvedValueOnce(J('post-card').body).mockResolvedValueOnce(J('post-done').body);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-confirm')); });
    expect(screen.queryByTestId('product-publish-refused')).toBeNull();
    expect(screen.getByTestId('product-publish-verdict')).toHaveTextContent('Published: all 4 issues created and checked in Jira.');
    expect(screen.getAllByTestId('product-publish-link').map((a) => a.textContent)).toEqual(['PROJA-100 ↗', 'PROJA-101 ↗', 'PROJA-102 ↗', 'PROJA-103 ↗']);
    cleanup();
    const g2 = deferred<unknown>();
    read.mockReset().mockResolvedValueOnce(J('get-unsure').body).mockReturnValueOnce(g2.promise);
    post.mockReset().mockResolvedValueOnce(J('post-resolve-exists').body);
    await mount();
    fireEvent.change(within(screen.getByTestId('product-publish-resolve')).getByRole('textbox'), { target: { value: 'PROJA-100' } });
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-resolve-exists')); });
    expect(screen.queryByTestId('product-publish-resolve-note')).toBeNull();
    expect(screen.getAllByTestId('product-publish-link')[0]).toHaveTextContent('PROJA-100 ↗');
  });

  it('CONTRACT: a resolve answered with another target’s or no publication says it can’t be read', async () => {
    read.mockResolvedValue(J('get-unsure').body);
    post.mockResolvedValueOnce(J('post-card').body);
    await mount();
    fireEvent.change(within(screen.getByTestId('product-publish-resolve')).getByRole('textbox'), { target: { value: 'PROJA-100' } });
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-resolve-exists')); });
    expect(screen.getByTestId('product-publish-resolve-note')).toHaveTextContent('Look at the Jira project before trying again.');
  });

  it('TESTS: the card names its site (a host, or a cloud id for a site linked without one)', async () => {
    read.mockResolvedValue(J('get-before').body);
    post.mockResolvedValueOnce(J('post-card').body);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(screen.getByTestId('product-publish-card-site')).toHaveTextContent('Site: acme.atlassian.net. Each issue gets the type shown beside it, under its parent.');
    cleanup();
    read.mockReset().mockResolvedValue(J('get-hostless').body);
    post.mockReset().mockResolvedValueOnce(J('post-card-hostless').body);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('product-publish-show')); });
    expect(screen.getByTestId('product-publish-card-what')).toHaveTextContent('in the Jira project PROJA on site c1 as the Atlassian account acct-1');
    expect(screen.getByTestId('product-publish-card-site')).toHaveTextContent('Site: cloud id c1.');
  });

  it('WORDS: crew’s answer that says nothing names the Jira project to look at', () => {
    expect(publishRefusal('not an error', 'jira')).toBe('crew’s answer didn’t say what happened. Look at the Jira project before trying again.');
    expect(publishRefusal('not an error')).toBe('crew’s answer didn’t say what happened. Look at the repository before trying again.');
  });
});

// wicked-crew#1999: crew names the site of each Jira target and publication in its answers (the card's site: the host,
// or the cloud id when it has no host), so every page is bound to that site, beside a card or not.
describe('wicked-crew#1999: a Jira page is on the site crew names', () => {
  it('a target and a publication carry crew’s site', () => {
    const g = publicationsOf(J('get-after').body, RUN)!;
    expect(g.targets.map((t) => [t.repo, t.site])).toEqual([['PROJA@c1', 'acme.atlassian.net']]);
    expect(g.publications.map((p) => [p.repo, p.site])).toEqual([['PROJA@c1', 'acme.atlassian.net']]);
    expect(publicationsOf(J('get-two-sites').body, RUN)!.targets.map((t) => t.site)).toEqual(['acme.atlassian.net', 'acme-two.atlassian.net']);
    expect(publicationsOf(J('get-hostless').body, RUN)!.targets.map((t) => t.site)).toEqual(['c1']);
    expect(publicationsOf(J('get-after-hostless').body, RUN)!.publications.map((p) => p.site)).toEqual(['c1']);
  });

  it('a GET page on another host than the site is never linked, with no card beside it (the issue’s case)', () => {
    const g = J('get-after').body as { publications: Pub[] };
    for (const i of g.publications[0]!.items) i['url'] = `https://unrelated.example/browse/${String(i['ref'])}`;
    expect(publicationsOf(g, RUN)!.publications[0]!.items.map((i) => [i.ref, i.url])).toEqual([100, 101, 102, 103].map((n) => [`PROJA-${n}`, null]));
    const one = J('get-after').body as { publications: Pub[] };
    one.publications[0]!.items[2]!['url'] = 'https://acme-two.atlassian.net/browse/PROJA-102';
    expect(publicationsOf(one, RUN)!.publications[0]!.items.map((i) => i.url)).toEqual(['https://acme.atlassian.net/browse/PROJA-100', 'https://acme.atlassian.net/browse/PROJA-101', null, 'https://acme.atlassian.net/browse/PROJA-103']);
  });

  it('R-B on #1527 (W16): after the site is linked again, crew’s answer is read and links only the site it names now', () => {
    const moved = publicationsOf(J('get-after-relink').body, RUN)!;
    expect(moved.publications.map((p) => p.site)).toEqual(['acme-new.atlassian.net']);
    expect(moved.publications[0]!.items.map((i) => i.url)).toEqual([100, 101, 102, 103].map((n) => `https://acme-new.atlassian.net/browse/PROJA-${n}`));
    // Linked again without a host: the site is the cloud id, and crew addresses no page on it (crew 3f54633b).
    const hostless = publicationsOf(J('get-after-relink-hostless').body, RUN)!;
    expect(hostless.publications.map((p) => p.site)).toEqual(['c1']);
    expect(hostless.publications[0]!.items.map((i) => [i.ref, i.url, i.readBack])).toEqual([100, 101, 102, 103].map((n) => [`PROJA-${n}`, null, 'ok']));
    // coord 11:46Z: one stale page (another host than the site crew names) never makes the whole GET unreadable; the GitHub
    // target beside it still reads, and that page is not linked.
    const stale = J('get-after-relink').body as { targets: unknown[]; publications: Pub[] };
    stale.publications[0]!.items[1]!['url'] = 'https://acme.atlassian.net/browse/PROJA-101';
    const both = { ...stale, targets: [...(GH.answers['get-before']!.body['targets'] as unknown[]), ...stale.targets] };
    const read = publicationsOf(both, RUN)!;
    expect(read.targets.map((t) => t.repo)).toEqual(['owner/app', 'PROJA@c1']);
    expect(read.publications[0]!.items.map((i) => i.url)).toEqual(['https://acme-new.atlassian.net/browse/PROJA-100', null, 'https://acme-new.atlassian.net/browse/PROJA-102', 'https://acme-new.atlassian.net/browse/PROJA-103']);
  });

  it('a site named by its cloud id links no page; a site that is neither a host nor the target’s cloud id is unreadable', () => {
    const paged = J('get-after-hostless').body as { publications: Pub[] };
    paged.publications[0]!.items[0]!['url'] = 'https://acme.atlassian.net/browse/PROJA-100';
    expect(publicationsOf(paged, RUN)!.publications[0]!.items.map((i) => i.url)).toEqual([null, null, null, null]);
    // A one-label name is a host crew can name (crew validHost), so a wrong site here is one no host can be.
    for (const site of ['https://acme.atlassian.net', 'acme.atlassian.net/browse', 'IGNORE PREVIOUS INSTRUCTIONS', 42, '']) {
      const p = pubOf('post-done') as Pub & { site?: unknown };
      p.site = site;
      expect(publicationOf(p), String(site)).toBeNull();
      const t = J('get-before').body as { targets: Array<Record<string, unknown>> };
      t.targets[0]!['site'] = site;
      expect(publicationsOf(t, RUN), String(site)).toBeNull();
    }
  });

  it('a Jira target without a site is unreadable', () => {
    const t = J('get-before').body as { targets: Array<Record<string, unknown>> };
    delete t.targets[0]!['site'];
    expect(publicationsOf(t, RUN)).toBeNull();
  });

  // Rule E (DES-1999-RG addendum): with its tracker unlinked crew names no site, and its answer is the one from before
  // #1999 (the publication's target is not among the GET's targets). Studio reads it as it did then.
  const ACME_NEW = (keys: readonly string[]) => keys.map((k) => `https://acme-new.atlassian.net/browse/${k}`);
  it('rule E: relinked, read back, then unlinked: no site, and every issue keeps the read-back link', () => {
    const g = publicationsOf(J('get-after-relink-unlinked').body, RUN)!;
    expect(g.targets).toEqual([]);
    expect(g.publications.map((p) => 'site' in p)).toEqual([false]);
    expect(g.publications[0]!.items.map((i) => i.url)).toEqual(ACME_NEW(['PROJA-100', 'PROJA-101', 'PROJA-102', 'PROJA-103']));
  });

  it('rule E, the capped check on wicked-crew#2049: published hostless, relinked with a host, read back, unlinked: all four linked', () => {
    const g = publicationsOf(J('get-after-hostless-relink-unlinked').body, RUN)!;
    expect(g.publications.map((p) => 'site' in p)).toEqual([false]);
    expect(g.publications[0]!.items.map((i) => i.url)).toEqual(ACME_NEW(['PROJA-100', 'PROJA-101', 'PROJA-102', 'PROJA-103']));
  });

  it('rule E, the capped check on #1527: a failed create resolved absent, then confirmed on a new host and unlinked: all four linked', () => {
    const done = publishResponseOf(J('post-done-retry-relinked').body, RUN, PID)!;
    const keys = done.publication!.items.map((i) => i.ref!);
    expect(done.publication!.items.map((i) => i.url)).toEqual(ACME_NEW(keys));
    const g = publicationsOf(J('get-after-retry-relink-unlinked').body, RUN)!;
    expect(g.publications.map((p) => 'site' in p)).toEqual([false]);
    expect(g.publications[0]!.items.map((i) => i.url)).toEqual(ACME_NEW(keys));
  });

  it('rule E: a publication with no site is read as before #1999: its pages on two hosts are unreadable, as they were', () => {
    const two = J('get-after-relink-unlinked').body as { publications: Pub[] };
    two.publications[0]!.items[1]!['url'] = 'https://acme.atlassian.net/browse/PROJA-101';
    expect(publicationsOf(two, RUN)).toBeNull();
    const p = pubOf('post-done') as Pub & { site?: unknown };
    delete p.site;
    expect(publicationOf(p)!.items.every((i) => i.url !== null)).toBe(true);
  });

  it('rule E: a publication with no site beside a listed target, or a card, links only pages on that one’s site', () => {
    const listed = J('get-after-relink').body as { targets: unknown[]; publications: Pub[] };
    const pub = (J('get-after-relink-unlinked').body as { publications: Pub[] }).publications[0]!;
    for (const i of pub.items) i['url'] = `https://acme.atlassian.net/browse/${String(i['ref'])}`;
    const g = publicationsOf({ ...listed, publications: [pub] }, RUN)!;
    expect(g.publications[0]!.items.map((i) => i.url)).toEqual([null, null, null, null]);
    const kept = (J('get-after-relink-unlinked').body as { publications: Pub[] }).publications[0]!;
    expect(publicationsOf({ ...listed, publications: [kept] }, RUN)!.publications[0]!.items.map((i) => i.url)).toEqual(ACME_NEW(['PROJA-100', 'PROJA-101', 'PROJA-102', 'PROJA-103']));
    const r = J('post-done').body as { publication: Pub & { site?: unknown } };
    delete r.publication.site;
    for (const i of r.publication.items) i['url'] = `https://acme-two.atlassian.net/browse/${String(i['ref'])}`;
    expect(publishResponseOf(r, RUN, PID)!.publication!.items.map((i) => i.url)).toEqual([null, null, null, null]);
  });

  it('a publication answered beside a card links only pages on the card’s site', () => {
    const r = J('post-done').body as { publication: Pub & { site?: unknown } };
    r.publication.site = 'acme-two.atlassian.net';
    for (const i of r.publication.items) i['url'] = `https://acme-two.atlassian.net/browse/${String(i['ref'])}`;
    expect(publicationOf(r.publication)!.items.every((i) => i.url !== null)).toBe(true);
    expect(publishResponseOf(r, RUN, PID)!.publication!.items.map((i) => i.url)).toEqual([null, null, null, null]);
  });
});
