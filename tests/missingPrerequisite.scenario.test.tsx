/**
 * "Respond to a missing prerequisite", the whole way in one test: a person adds a repository, Crew refuses because uv is
 * missing, the person follows the step, and finishes with the same form. Crew is a stand-in that behaves like 0.29.0:
 * it looks for uv when it starts and on Publish, it records the reason only when it starts, and it registers nothing
 * while it refuses.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError } from '../src/api/errors.js';

const UV = "Skills can't be published: uv isn't installed, so the skills' Python tools can't be set up. Install uv: https://docs.astral.sh/uv/getting-started/installation/ then press Publish on the Skills page.";
const crew = {
  uv: false, ready: false, recorded: UV, sent: [] as unknown[][], repos: [] as { id: string; name: string }[],
  start() { this.ready = this.uv; this.recorded = this.uv ? '' : UV; },
  register(...args: unknown[]) {
    this.sent.push(args);
    if (!this.ready) return Promise.reject(new ApiError(422, 'REQUIRED but no published snapshot', { code: 'base_skill_refused', error: 'REQUIRED but no published snapshot', remedy: 'POST /skills/publish' }));
    const repo = { id: 'repo_1', name: String(args[0]), root_path: String(args[1]), registered_at: 1 };
    this.repos.push(repo);
    return Promise.resolve({ repo, onboardRunId: 'run_1', projectAttached: true });
  },
  diagnostics() {
    return { skills: this.ready
      ? { state: 'published', current: { gen: 1, path: '/s/1' }, root: '/s', engineInput: '/s/1', findings: [] }
      : { state: 'blocked', current: null, root: '/s', engineInput: '/s/refused/skills.blocked', findings: [{ kind: 'skills.blocked', severity: 'error', message: this.recorded }] } };
  },
};
vi.mock('../src/api/diagnostics.js', async (load) => ({ ...await load<object>(), getDiagnostics: () => Promise.resolve(crew.diagnostics()) }));
vi.mock('../src/api/client.js', () => ({
  // A seeded catalog remains readable after a blocked publish. No current snapshot is a normal 200.
  apiFetch: (path: string) => path === '/diagnostics' ? Promise.resolve(crew.diagnostics())
    : path === '/skills' ? Promise.resolve({ revision: 1, root: '/s', current: null, manifest: {
      version: 2, revision: 1, baseline: 'b'.repeat(16), baselines: { ['b'.repeat(16)]: {
        plugin_version: '12.68.0', source: { kind: 'claude-plugin-cache', path: '/p' },
        git_sha: null, captured_at: '2026-11-23T00:00:00Z', venv: 'pending' } },
      skills: {}, files: { '.claude-plugin/plugin.json': {
        baselineHash: 'a'.repeat(64), effectiveHash: 'a'.repeat(64), lastPublishedHash: null, conflict: false,
      } }, published: null } }) : Promise.reject(new ApiError(404, 'Not Found')),
  api: new Proxy({}, { get: (_t, k) => {
    if (k === 'registerRepo') return (...a: unknown[]) => crew.register(...a);
    if (k === 'listRepos') return () => Promise.resolve({ repos: [...crew.repos] });
    if (k === 'listRuns') return () => Promise.resolve({ runs: [] });
    if (k === 'listProjects') return () => Promise.resolve({ projects: [{ id: 'proj_a', name: 'Alpha', description: null, status: 'active', scope: '', created_at: 0, updated_at: 0 }] });
    return () => new Promise(() => {});
  } }),
}));
const { RepositoriesPanel } = await import('../src/components/RepositoriesPanel.js');
const { SkillsPage } = await import('../src/components/SkillsPage.js');
const { clearRepoCache } = await import('../src/store/repoCache.js');

beforeEach(() => { clearRepoCache(); Object.assign(crew, { uv: false, sent: [], repos: [] }); crew.start(); });
afterEach(cleanup);

const navigate = vi.fn();
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const path = () => screen.getByTestId<HTMLInputElement>('repo-path');
const name = () => screen.getByTestId<HTMLInputElement>('repo-name');
const project = () => screen.getByLabelText<HTMLSelectElement>(/project/i);
const send = async () => { fireEvent.click(screen.getByTestId('repo-register-submit')); await settle(); };
async function fillAndSend() {
  navigate.mockReset();
  const page = render(<RepositoriesPanel navigate={navigate} autoShowRegister />);
  await screen.findByTestId('repo-path');
  fireEvent.change(path(), { target: { value: '~/code/sample' } });
  fireEvent.change(name(), { target: { value: 'my-sample' } });
  await screen.findByRole('option', { name: 'Alpha' });
  fireEvent.change(project(), { target: { value: 'proj_a' } });
  await send();
  return page;
}
const filled = () => [path().value, name().value, project().value];
const FORM = ['~/code/sample', 'my-sample', 'proj_a'];

it('refused for uv, uv installed, Crew restarted, same form sent again: one repository and no old message', async () => {
  await fillAndSend();
  const banner = screen.getByTestId('repo-register-error');
  expect(banner).toHaveTextContent('Crew reported uv was missing. Install uv on the computer running Crew if needed, then restart Crew and retry.');
  expect(banner).not.toHaveTextContent(/docs\.astral|base_skill_refused|REQUIRED/);
  expect(crew.repos).toHaveLength(0);

  // The link opens Skills in another tab, which says the same thing.
  expect(within(banner).getByRole('link', { name: 'Open Skills in a new tab' })).toHaveAttribute('target', '_blank');
  const tab = render(<SkillsPage navigate={vi.fn()} />);
  const skills = await screen.findByTestId('skills-engine-status');
  expect(skills).toHaveAttribute('data-stage', 'install-uv');
  expect(skills).toHaveTextContent('Crew reported uv was missing. Install uv on the computer running Crew if needed, then restart Crew. Choose Publish to check again.');
  expect(skills).not.toHaveTextContent(/docs\.astral|skills\.blocked/);
  expect(screen.getByTestId('skills-snapshot')).toHaveAttribute('data-generation', 'none');
  expect(screen.getByTestId('skills-publish')).toBeEnabled();
  expect(screen.queryByTestId('skills-unavailable')).toBeNull();
  expect(screen.queryByTestId('skills-recovery')).toBeNull();
  const detail = screen.getByTestId('skills-root');
  expect(detail).not.toHaveAttribute('open');
  expect(detail).toHaveTextContent(UV);
  const support = screen.getByTestId('skills-behind-support');
  expect(support).not.toHaveAttribute('open');
  expect(within(support).getByText('Unpublished support files')).toBeInTheDocument();
  expect(within(tab.container).getAllByText('Technical details')).toHaveLength(1);
  tab.unmount();

  crew.uv = true; crew.start();
  expect(filled()).toEqual(FORM); // nothing was typed again
  await send();
  expect(crew.sent).toHaveLength(2); // the refused one and exactly one more
  expect(crew.sent[1]).toEqual(crew.sent[0]);
  expect(crew.repos.map((r) => r.name)).toEqual(['my-sample']);
  expect(screen.queryByTestId('repo-register-error')).toBeNull();
  expect(navigate).toHaveBeenCalledTimes(1);
});

it('a newer Crew includes a cause in the 422 prose and a changed finding after another blocked Publish', async () => {
  const refusal = (why: string, remedy: string) => {
    const error = `Crew can’t start this work yet: a skill that every job needs isn’t published. The last time Crew tried to publish its skills, ${why}`;
    return new ApiError(422, error, { code: 'base_skill_refused', error, remedy,
      baseSkill: { name: 'wicked-garden-governed-worker', policy: 'require', present: false, inCatalog: true } });
  };
  const register = vi.spyOn(crew, 'register')
    .mockRejectedValueOnce(refusal('uv was missing.', 'Install uv on the computer running Crew if it isn’t there yet, then restart Crew.'))
    .mockRejectedValueOnce(refusal('uv couldn’t download the Python packages they need.', 'Check the internet connection of the computer running Crew, then choose Publish on the Skills page.'));
  try {
    await fillAndSend();
    const banner = screen.getByTestId('repo-register-error');
    expect(banner).toHaveTextContent('Crew reported uv was missing.');
    expect(banner.textContent).not.toMatch(/last time Crew tried|wicked-garden-governed-worker|docs[.]astral/);
    crew.uv = true;
    crew.recorded = 'The skills’ Python packages could not be downloaded (uv sync failed; the daemon log has the output).';
    await send();
    const next = screen.getByTestId('repo-register-error');
    expect(next).toHaveTextContent('uv couldn’t download the Python tools');
    expect(next.textContent).not.toMatch(/uv was missing|daemon log/);
    expect(filled()).toEqual(FORM);
    expect(crew.repos).toHaveLength(0);
  } finally { register.mockRestore(); }
});

it('the message goes as soon as the form is sent again, before Crew answers', async () => {
  await fillAndSend();
  const wait = vi.spyOn(crew, 'register').mockReturnValueOnce(new Promise(() => {}));
  await send();
  expect(screen.queryByTestId('repo-register-error')).toBeNull();
  expect(screen.getByTestId('repo-register-submit')).toBeDisabled();
  await send(); // a second click while it is on its way sends nothing
  expect(wait).toHaveBeenCalledTimes(1);
  wait.mockRestore();
});

it('a second refusal for another reason replaces the first and still keeps the form', async () => {
  await fillAndSend();
  vi.spyOn(crew, 'register').mockRejectedValueOnce(new ApiError(400, '~/code/sample has no commits yet (a worktree needs at least one commit)', { error: '~/code/sample has no commits yet (a worktree needs at least one commit)' }));
  await send();
  const banner = screen.getByTestId('repo-register-error');
  expect(banner).toHaveTextContent('has no commits yet');
  expect(banner.textContent).not.toContain('uv');
  expect(filled()).toEqual(FORM);
  expect(crew.repos).toHaveLength(0);
});

it('KNOWN LOSS: a page that is reloaded or left comes back empty, and sends nothing by itself', async () => {
  (await fillAndSend()).unmount();
  crew.uv = true; crew.start(); clearRepoCache();
  render(<RepositoriesPanel navigate={navigate} autoShowRegister />);
  await screen.findByTestId('repo-path');
  expect([path().value, name().value]).toEqual(['', '']);
  expect(screen.queryByTestId('repo-register-error')).toBeNull();
  expect(crew.sent).toHaveLength(1);
});

it('coming from the Skills tab: after a Publish that worked, the open form still finishes without a reload', async () => {
  await fillAndSend();
  crew.uv = true; crew.ready = true; // Publish in the other tab; Crew was not restarted
  expect(filled()).toEqual(FORM);
  await send();
  expect(crew.repos).toHaveLength(1);
  expect(screen.queryByTestId('repo-register-error')).toBeNull();
});

it('uv installed but Publish blocked by something else: Crew 0.29.0 still records uv, and the words stay true', async () => {
  await fillAndSend();
  crew.uv = true; // the blocked Publish changed nothing that Crew records
  await send();
  const banner = screen.getByTestId('repo-register-error');
  expect(banner).toHaveTextContent('Crew reported uv was missing');
  expect(banner).toHaveTextContent('if needed, then restart Crew and retry');
  expect(filled()).toEqual(FORM);
});
