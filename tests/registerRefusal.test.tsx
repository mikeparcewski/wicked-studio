// What a person reads when Crew refuses to add a repository, for each answer Crew 0.29.0 can give.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const diag = vi.fn<() => Promise<unknown>>();
vi.mock('../src/api/diagnostics.js', async (load) => ({ ...await load<object>(), getDiagnostics: () => diag() }));
const registerRepo = vi.fn();
const cloneAndRegisterRepo = vi.fn();
vi.mock('../src/api/client.js', () => ({
  api: new Proxy({}, {
    get: (_t, k) => k === 'registerRepo' ? registerRepo
      : k === 'cloneAndRegisterRepo' ? cloneAndRegisterRepo
        : k === 'listRepos' ? () => Promise.resolve({ repos: [] })
          : k === 'listProjects' ? () => Promise.resolve({ projects: [{ id: 'proj_a', name: 'Alpha', description: null, status: 'active', scope: '', created_at: 0, updated_at: 0 }] })
            : k === 'listRuns' ? () => Promise.resolve({ runs: [] })
            : () => new Promise(() => {}),
  }),
}));
const { RepositoriesPanel } = await import('../src/components/RepositoriesPanel.js');
const { ApiError } = await import('../src/api/errors.js');
const { setAuthToken, clearAuthToken } = await import('../src/api/authToken.js');
const { clearRepoCache } = await import('../src/store/repoCache.js');

beforeEach(() => {
  diag.mockReset().mockResolvedValue({});
  registerRepo.mockReset(); cloneAndRegisterRepo.mockReset(); clearRepoCache(); clearAuthToken();
});
afterEach(() => { cleanup(); clearAuthToken(); });

const PATH = '~/code/sample';
const GARDEN = 'npx wicked-installer install wicked-garden';
const refuse = (status: number, error: string, extra: object = {}) => new ApiError(status, error, { error, ...extra });
const skillRefusal = () => refuse(422, 'the base skill "secret-skill" is REQUIRED but no published snapshot is handed to the engine; set baseSkillRef ""',
  { code: 'base_skill_refused', baseSkill: { name: 'secret-skill', present: false, inCatalog: true, policy: 'require' }, remedy: 'run evil-command' });
const skills = (state: string, kind: string, message: string, severity = 'error') => ({ skills: { state, current: null, findings: [{ kind, severity, message }] } });
const NO_UV = skills('blocked', 'skills.blocked', "Skills can't be published: uv isn't installed, so the skills' Python tools can't be set up. Install uv: https://docs.astral.sh/uv/ then press Publish on the Skills page.");
const BAD_SYNC = skills('blocked', 'skills.blocked', "Skills can't be published: The skills’ Python environment could not be built (uv sync failed; the daemon log has the output).");
const NO_DOWNLOAD = skills('blocked', 'skills.blocked', "Skills can't be published: The skills’ Python packages could not be downloaded (uv sync failed; the daemon log has the output).");
const NO_GARDEN = skills('fallback', 'skills.fallback', `no plugin source: ${GARDEN}; evil-command`, 'warning');
const OLD_GARDEN = skills('fallback', 'skills.garden', 'wicked-garden 0.40.0 is too old: npm i -g wicked-garden@latest');
const later = () => { let resolve!: (v: unknown) => void; const promise = new Promise<unknown>((r) => { resolve = r; }); return { promise, resolve }; };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const path = () => screen.getByTestId<HTMLInputElement>('repo-path');
const banner = () => screen.getByTestId('repo-register-error');
/** What a person reads without opening Technical details. */
const visible = (b: HTMLElement): string => { const c = b.cloneNode(true) as HTMLElement; c.querySelector('details')?.remove(); return c.textContent ?? ''; };
const closedDetails = (b: HTMLElement): string => { const d = b.querySelector('details'); expect(d).not.toBeNull(); expect(d!.open).toBe(false); return d!.textContent ?? ''; };
const send = () => fireEvent.click(screen.getByTestId('repo-register-submit'));

async function open() {
  render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
  await screen.findByTestId('repo-path');
  fireEvent.change(path(), { target: { value: PATH } });
}
async function refused(error: unknown) {
  registerRepo.mockRejectedValueOnce(error);
  await open(); send();
  await screen.findByTestId('repo-register-error'); await settle();
  return banner();
}

describe('skills aren’t ready', () => {
  it.each([
    ['uv missing', NO_UV, ['Crew reported uv was missing. Install uv on the computer running Crew if needed, then restart Crew and retry.']],
    ['uv sync failed', BAD_SYNC, ['uv couldn’t set up the Python tools', 'Crew log', 'restart Crew']],
    ['download failed (newer Crew)', NO_DOWNLOAD, ['uv couldn’t download the Python tools', 'internet connection', 'restart Crew']],
    ['Garden missing', NO_GARDEN, ['wicked-garden) was missing', GARDEN, 'restart Crew']],
    ['Garden too old', OLD_GARDEN, ['too old', GARDEN]],
    ['still publishing', { skills: { state: 'publishing', findings: [] } }, ['still preparing its skills']],
    ['ready since', { skills: { state: 'published', current: { gen: 2 }, findings: [] } }, ['look ready now']],
    ['publish failed for another reason', skills('blocked', 'skills.blocked', 'evil-command must run'), ['something in the skills stopped them', 'Open Skills and choose Publish']],
    ['no known cause', skills('blocked', 'skills.other', 'evil-command must run'), ['Open Skills to see its state']],
    ['no skills block', {}, ['Open Skills to see its state']],
  ])('%s: own words, no text of the server', async (_name, answer, words) => {
    diag.mockResolvedValue(answer);
    const b = await refused(skillRefusal());
    for (const w of words) expect(visible(b)).toContain(w);
    expect(visible(b)).not.toMatch(/evil-command|secret-skill|baseSkillRef|docs\.astral|Couldn’t load/);
  });

  it.each([
    ['named', NO_UV, false], ['named', BAD_SYNC, false], ['named', NO_GARDEN, false],
    ['general', {}, true], ['general', { skills: { state: 'published', current: { gen: 2 }, findings: [] } }, true],
  ])('Crew’s answer is offered exactly where the sentence is general (%s, %#)', async (_kind, answer, offered) => {
    diag.mockResolvedValue(answer);
    const b = await refused(skillRefusal());
    if (offered) expect(closedDetails(b)).toMatch(/secret-skill[\s\S]*run evil-command/); // its reason and its step
    else expect(b.querySelector('details')).toBeNull();
  });

  // The challenge of the first patch, S2 and S3: a newer Crew names uv in its answer, the diagnostics do not.
  it.each([
    ['cannot be read (S2)', () => Promise.reject(new Error('x'))],
    ['show an older published generation (S3)', () => Promise.resolve({ skills: { state: 'published', current: { gen: 1 }, findings: [{ kind: 'skills.base-skill', severity: 'error', message: 'REQUIRED but the published snapshot (gen 1) does not hold it' }] } })],
  ])('a cause that only the answer names is reachable when the diagnostics %s', async (_name, read) => {
    diag.mockImplementation(read);
    const said = 'The last time Crew tried to publish its skills, uv was missing.';
    const b = await refused(refuse(422, said, { code: 'base_skill_refused', baseSkill: { name: 'x', present: false, inCatalog: true, policy: 'require' }, remedy: 'Install uv on the computer running Crew if it isn’t there yet, then restart Crew.' }));
    expect(visible(b)).toContain('Open Skills to see its state');
    expect(closedDetails(b)).toMatch(/uv was missing\.[\s\S]*Install uv/);
  });

  it('a slow diagnosis claims no cause, and the answer replaces the sentence when it comes', async () => {
    const d = later(); diag.mockReturnValue(d.promise);
    const b = await refused(skillRefusal());
    expect(b).toHaveTextContent('Open Skills to see its state');
    expect(b.textContent).not.toMatch(/uv|Publish/);
    d.resolve(NO_UV); await settle();
    expect(b).toHaveTextContent('uv was missing');
  });

  it('a failed diagnosis claims no cause', async () => {
    diag.mockRejectedValue(new Error('evil-command'));
    const b = await refused(skillRefusal());
    expect(b).toHaveTextContent('Open Skills to see its state');
    expect(visible(b)).not.toMatch(/uv|Publish|evil/);
  });

  it('a stale diagnosis is dated: it never says uv is missing now', async () => {
    // Crew keeps the reason of its last start after uv was installed and a Publish was blocked by something else.
    diag.mockResolvedValue(NO_UV);
    const b = await refused(skillRefusal());
    expect(b).toHaveTextContent('Crew reported uv was missing');
    expect(b.textContent).not.toMatch(/uv is missing|uv isn’t installed|need uv/);
  });

  it('two refusals in a row: the first answer never explains the second', async () => {
    const first = later(); const second = later();
    diag.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await refused(skillRefusal());
    registerRepo.mockRejectedValueOnce(skillRefusal()); send();
    await waitFor(() => expect(diag).toHaveBeenCalledTimes(2));
    second.resolve(BAD_SYNC); await settle();
    expect(banner()).toHaveTextContent('Python tools');
    first.resolve(NO_UV); await settle();
    expect(banner()).toHaveTextContent('Python tools');
    expect(banner().textContent).not.toContain('uv was missing');
  });

  it('an answered refusal, then a new one: the earlier cause is not shown while the new one is read', async () => {
    diag.mockResolvedValueOnce(NO_UV).mockReturnValueOnce(new Promise(() => {}));
    expect(await refused(skillRefusal())).toHaveTextContent('uv was missing');
    registerRepo.mockRejectedValueOnce(skillRefusal()); send();
    await waitFor(() => expect(diag).toHaveBeenCalledTimes(2)); await settle();
    expect(banner()).toHaveTextContent('Open Skills to see its state');
    expect(banner().textContent).not.toContain('uv');
  });

  it('a late diagnosis does not land on a different refusal', async () => {
    const d = later(); diag.mockReturnValue(d.promise);
    await refused(skillRefusal());
    registerRepo.mockRejectedValueOnce(refuse(400, `${PATH} is not a git repository`)); send();
    await waitFor(() => expect(banner()).toHaveTextContent('as a repository'));
    d.resolve(NO_UV); await settle();
    expect(banner().textContent).not.toContain('uv');
    expect(diag).toHaveBeenCalledTimes(1);
  });

  it('a late diagnosis after the form changed keeps what was typed', async () => {
    const d = later(); diag.mockReturnValue(d.promise);
    await refused(skillRefusal());
    fireEvent.change(path(), { target: { value: '~/code/other' } });
    d.resolve(NO_UV); await settle();
    expect(path().value).toBe('~/code/other');
    expect(banner()).toHaveTextContent('uv was missing');
    expect(registerRepo).toHaveBeenCalledTimes(1);
  });
});

describe('other refusals', () => {
  it.each([
    // Crew 0.29.0 sends this only once it is corrected: see KNOWN GAP below.
    ['git missing for a folder', refuse(400, 'git could not run: No such file or directory (os error 2)'), ['couldn’t run git', 'git --version'], null],
    ['git missing for a clone', refuse(400, 'spawn git ENOENT'), ['couldn’t run git'], null],
    ['not a repository', refuse(400, `${PATH} is not a git repository`), [`couldn’t open ${PATH} as a repository`, 'git status'], null],
    ['no commit', refuse(400, `${PATH} has no commits yet (a worktree needs at least one commit)`), [`${PATH} has no commits yet`, 'first commit'], null],
    ['data folder', refuse(409, 'configuration error: evil-command', { code: 'state_home_unregistered', remedy: 'evil-command' }), ['own data folder', 'Move it out', 'restart Crew'], 'Nerve Center'],
  ] as const)('%s', async (_name, error, words, help) => {
    const b = await refused(error);
    for (const w of words) expect(b).toHaveTextContent(w);
    expect(b.textContent).not.toMatch(/evil-command|os error|ENOENT|Publish|Couldn’t load|Technical details/);
    const links = screen.queryAllByRole('link', { name: /in a new tab/ });
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual(
      help === null ? [] : [[`Open ${help} in a new tab`, '/watch?tab=infra']]);
    expect(diag).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown code', refuse(422, 'evil-command', { code: 'brand_new' })],
    ['a git sentence under an unknown code', refuse(400, `${PATH} is not a git repository`, { code: 'brand_new' })],
    ['a git sentence inside other text', refuse(400, 'x is not a git repository, so run evil-command')],
    ['another 409', refuse(409, 'evil-command', { code: 'other' })],
    ['a server fault', refuse(500, 'git could not run: evil-command')],
  ])('%s: says that the reason is unknown and keeps the answer closed', async (_name, error) => {
    const b = await refused(error);
    expect(b.querySelector('.wk-state-banner-text')?.textContent).toMatch(/Studio doesn’t recognise the reason/);
    const details = b.querySelector('details');
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    expect(details!.textContent).toMatch(/evil-command|not a git repository/);
    expect(screen.queryByRole('link', { name: /in a new tab/ })).toBeNull();
  });

  it('KNOWN GAP: Crew 0.29.0 answers a missing git for a folder with its missing-folder code, which Studio cannot tell apart', async () => {
    const said = 'There is no folder at ~/code/sample. Check the path and try again.';
    const b = await refused(refuse(400, said, { code: 'repo_path_missing' }));
    expect(b).toHaveTextContent(said);
    expect(b.textContent).not.toContain('git');
  });

  // The challenge of the first patch, C6/S1 and C9: Crew's own text for each state.
  const HELD = (why: string) => `the published skills (generation 1) come from wicked-garden 1.0.0, older than the required 1.1.0: scripts this crew calls are missing, so launches and onboarding are held — wicked-garden 1.1.0 is installed but was not published (${why}): POST /skills/refresh-baseline (resolve any conflict it reports) then POST /skills/publish, each with {expectedRevision}`;
  it.each([
    ['an old package is installed', 'wicked-garden 0.40.0 is older than the required 12.68.0', ['too old', GARDEN, 'restart Crew'], /isn’t there|Refresh baseline/],
    ['C9: a newer package is installed, a skill was edited', HELD('the catalog holds operator changes (skills/gamma) — refresh and publish by hand to merge them'), ['is installed, but Crew hasn’t published it', 'choose Refresh baseline, then Publish'], /npx|too old|restart/],
    ['C6: a newer package is installed, uv is missing', HELD("the baseline was refreshed but the publish was blocked: venv-failed: uv isn't installed, so the skills' Python tools can't be set up. Install uv: https://docs.astral.sh/uv/ then press Publish on the Skills page. — the previous generation stays current"), ['uv was missing. Install uv', 'restart Crew and retry', 'If this comes back, open Skills and choose Publish.'], /npx|too old|docs\.astral/],
  ])('garden_required, %s: the step that works, and Crew’s answer closed below', async (_name, said, words, never) => {
    const b = await refused(refuse(422, said, { code: 'garden_required', required: '1.1.0' }));
    for (const w of words) expect(visible(b)).toContain(w);
    expect(visible(b)).not.toMatch(never);
    expect(closedDetails(b)).toContain(said.slice(0, 60));
    expect(screen.getByRole('link', { name: 'Open Skills in a new tab' })).toHaveAttribute('href', '/skills');
    expect(diag).not.toHaveBeenCalled();
  });

  it('names the folder that was sent, not the one typed since', async () => {
    await refused(refuse(400, `${PATH} is not a git repository`));
    fireEvent.change(path(), { target: { value: '~/code/other' } });
    expect(banner()).toHaveTextContent(PATH);
    expect(banner().textContent).not.toContain('other');
  });

  it('never repeats a URL: it can hold a credential', async () => {
    cloneAndRegisterRepo.mockRejectedValueOnce(refuse(400, '/x/y has no commits yet (a worktree needs at least one commit)'));
    render(<RepositoriesPanel navigate={vi.fn()} autoShowRegister />);
    await screen.findByTestId('repo-path');
    fireEvent.click(screen.getByRole('radio', { name: 'From a URL' }));
    fireEvent.change(screen.getByTestId('repo-git-url'), { target: { value: 'https://user:hunter2@example.org/sample.git' } });
    send();
    expect(await screen.findByTestId('repo-register-error')).toHaveTextContent('The repository has no commits yet');
    expect(banner().textContent).not.toMatch(/hunter2|example\.org/);
  });

  it('a lost connection is not called a refusal', async () => {
    const b = await refused(new TypeError('Failed to fetch'));
    expect(b).toHaveTextContent('Studio can’t reach its service right now.');
    expect(b.textContent).not.toMatch(/recognise the reason/);
  });
});

describe('a newer Crew names the cause', () => {
  // The words around each code are Crew's real ones, or none at all: the code alone must be enough.
  const skill = (cause: string, gen: number | null = null) => refuse(422, 'evil-command', { code: 'base_skill_refused', cause, remedy: 'evil-command', baseSkill: { name: 'secret-skill', present: false, inCatalog: true, policy: 'require', gen } });
  it.each([
    ['uv_missing', skill('uv_missing'), ['Crew reported uv was missing', 'restart Crew'], 'skills'],
    ['download_failed', skill('download_failed'), ['uv couldn’t download', 'internet connection'], 'skills'],
    ['setup_failed', skill('setup_failed'), ['uv couldn’t set up the Python tools', 'Crew log'], 'skills'],
    ['publish_blocked', skill('publish_blocked'), ['something in the skills stopped them', 'choose Publish'], 'skills'],
    ['publish_error', skill('publish_error'), ['stopped with an error', 'choose Publish'], 'skills'],
    ['garden_missing', skill('garden_missing'), ['wicked-garden) was missing', GARDEN], 'skills'],
    ['garden_too_old', refuse(422, 'evil-command', { code: 'garden_required', cause: 'garden_too_old', required: '1.1.0' }), ['too old', GARDEN], 'skills'],
    ['garden_not_published', refuse(422, 'evil-command', { code: 'garden_required', cause: 'garden_not_published', required: '1.1.0' }), ['hasn’t published it', 'Refresh baseline'], 'skills'],
    ['garden and uv', refuse(422, 'evil-command', { code: 'garden_required', cause: 'uv_missing', required: '1.1.0' }), ['newer skills package', 'Install uv', 'If this comes back, open Skills and choose Publish.'], 'skills'],
    ['git_missing', refuse(400, 'evil-command', { cause: 'git_missing' }), ['couldn’t run git', 'git --version'], null],
    ['not_a_repository', refuse(400, 'evil-command', { cause: 'not_a_repository' }), [`couldn’t open ${PATH} as a repository`], null],
    ['no_commits', refuse(400, 'evil-command', { cause: 'no_commits' }), [`${PATH} has no commits yet`], null],
  ] as const)('%s: own words at once, without the diagnostics', async (_name, error, words, help) => {
    diag.mockResolvedValue(NO_GARDEN); // would say something else
    const b = await refused(error);
    for (const w of words) expect(visible(b)).toContain(w);
    expect(visible(b)).not.toMatch(/evil-command|secret-skill|doesn’t recognise/);
    expect(screen.queryAllByRole('link', { name: 'Open Skills in a new tab' })).toHaveLength(help === null ? 0 : 1);
    expect(diag).not.toHaveBeenCalled();
  });

  it('while an older generation is published, uv is not the last step', async () => {
    expect(visible(await refused(skill('uv_missing', 3)))).toContain('If this comes back, open Skills and choose Publish.');
    cleanup();
    expect(visible(await refused(skill('uv_missing')))).not.toContain('If this comes back');
  });

  it('a cause this Studio does not know, or that is no text: the diagnostics and the sentences go on as before', async () => {
    diag.mockResolvedValue(BAD_SYNC);
    expect(visible(await refused(skill('brand_new')))).toContain('uv couldn’t set up the Python tools');
    cleanup();
    expect(visible(await refused(refuse(400, `${PATH} is not a git repository`, { cause: 7 })))).toContain('as a repository');
    cleanup();
    expect(visible(await refused(refuse(400, 'evil-command', { cause: 'brand_new' })))).toContain('Studio doesn’t recognise the reason');
  });

  it('a cause under a code of its own does not decide', async () => {
    expect(visible(await refused(refuse(409, 'evil-command', { code: 'other', cause: 'git_missing' })))).toContain('Studio doesn’t recognise the reason');
  });
});

describe('the way back to the form', () => {
  it('announces the link with the sentence', async () => {
    const b = await refused(skillRefusal());
    expect(b).toHaveAttribute('role', 'alert');
    const link = screen.getByRole('link', { name: 'Open Skills in a new tab' });
    expect(b).toContainElement(link);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('says that the new tab asks for sign-in only when this tab is signed in', async () => {
    expect((await refused(skillRefusal())).textContent).not.toContain('sign in');
    cleanup(); setAuthToken('fixture');
    const b = await refused(skillRefusal());
    expect(b).toHaveTextContent('The new tab asks you to sign in again. This form stays as it is.');
    expect(b.textContent).not.toContain('fixture');
  });

  it('keeps the folder, name and project after a refusal, and sends them again', async () => {
    registerRepo.mockRejectedValue(skillRefusal());
    await open();
    const project = screen.getByLabelText<HTMLSelectElement>(/project/i);
    await screen.findByRole('option', { name: 'Alpha' });
    fireEvent.change(project, { target: { value: 'proj_a' } });
    send(); await screen.findByTestId('repo-register-error'); await settle();
    expect(path().value).toBe(PATH);
    expect(project.value).toBe('proj_a');
    expect(screen.getByTestId('repo-register-submit')).toBeEnabled();
    send(); await waitFor(() => expect(registerRepo).toHaveBeenCalledTimes(2));
    expect(registerRepo.mock.calls[1]).toEqual(registerRepo.mock.calls[0]);
    expect(registerRepo.mock.calls[1]?.[2]).toBe('proj_a');
  });
});
