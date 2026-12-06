import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { RepoForgeAccess } from '../src/components/RepoForgeAccess.js';
import type { RepoAccessCheckResponse } from '../src/api/types.js';

/**
 * (operator order 2026-12-05) A repository's forge is connected by its own browser sign-in; Check access asks crew
 * `GET /repos/:id/access-check` and shows each row as OK, the forge's own words, or not checked.
 *
 * FIXTURE PROVENANCE: the answers are what crew's route answers (crew core/deliver-adapters.ts `repoAccessCheck`, the rows
 * and words its tests/forge-access-check.test.ts pins: GitLab Owner, GitLab signed out, GitHub read-only, not checked).
 */
const SIGN_IN = 'glab auth login --hostname gitlab.com --web --setup-git-credential-helper';
const glOwner: RepoAccessCheckResponse = {
  repo: 'r-gl', provider: 'gitlab', host: 'gitlab.com',
  credentials: { provider: 'gitlab', status: 'configured', source: 'glab_login', missing: [], message: '' },
  signIn: SIGN_IN,
  check: { target: 'acme-group/sub/tracker', account: 'gl-user-a', rows: [
    { check: 'read_issues', ok: true, words: 'Reads issues.' },
    { check: 'read_repository', ok: true, words: 'Reads the repository.' },
    { check: 'push_branch', ok: true, words: 'Your role (Owner) can push a branch; protected-branch rules are not checked.' },
    { check: 'open_change', ok: true, words: 'Can open a merge request.' },
  ] },
};
const glSignedOut: RepoAccessCheckResponse = {
  repo: 'r-gl', provider: 'gitlab', host: 'gitlab.com',
  credentials: { provider: 'gitlab', status: 'missing', source: null, missing: [SIGN_IN], message: 'GitLab credentials not configured: glab is not signed in to gitlab.com.' },
  signIn: SIGN_IN, check: null,
};
const ghMixed: RepoAccessCheckResponse = {
  repo: 'r-gh', provider: 'github', host: 'github.com',
  credentials: { provider: 'github', status: 'configured', source: 'gh_login', missing: [], message: '' },
  signIn: 'gh auth login --hostname github.com --web',
  check: { target: 'acme/widgets', account: 'gh-user', rows: [
    { check: 'read_issues', ok: true, words: 'Reads issues.' },
    { check: 'read_repository', ok: null, words: 'Not checked: no answer in time' },
    { check: 'push_branch', ok: false, words: 'GitHub: your role on acme/widgets is read; pushing a branch needs write or above.' },
    { check: 'open_change', ok: false, words: 'Needs a branch it can push first.' },
  ] },
};

beforeEach(() => { apiFetch.mockReset(); });
afterEach(cleanup);

const rowText = (check: string): string => screen.getAllByTestId('repo-forge-row').find((r) => r.getAttribute('data-check') === check)!.textContent ?? '';

describe('a repository connects its forge by sign-in, then checks access live', () => {
  it('asks crew only when Check access is pressed, then shows the account and each row in the forge’s words', async () => {
    apiFetch.mockResolvedValue(glOwner);
    render(<RepoForgeAccess repoId="r-gl" />);
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    expect(apiFetch).toHaveBeenCalledWith('/repos/r-gl/access-check');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('Signed in to GitLab (gitlab.com) as gl-user-a.');
    expect(rowText('push_branch')).toBe('Push a branch: OK. Your role (Owner) can push a branch; protected-branch rules are not checked.');
    expect(screen.getAllByTestId('repo-forge-row').map((r) => r.getAttribute('data-ok'))).toEqual(['yes', 'yes', 'yes', 'yes']);
    expect(within(screen.getByTestId('repo-forge-signin')).getByText(SIGN_IN)).toBeInTheDocument();
    expect(screen.getByTestId('repo-forge-check')).toHaveTextContent('Check again');
  });

  it('signed out: the one browser sign-in command, and no rows', async () => {
    apiFetch.mockResolvedValue(glSignedOut);
    render(<RepoForgeAccess repoId="r-gl" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-signin');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('Not signed in to GitLab (gitlab.com) on the computer crew runs on.');
    expect(screen.getByTestId('repo-forge-signin')).toHaveTextContent(`Sign in${SIGN_IN}`);
    expect(screen.queryByTestId('repo-forge-rows')).toBeNull();
  });

  it('a refusal says No with the forge’s words; a read crew could not check says so, never OK or No', async () => {
    apiFetch.mockResolvedValue(ghMixed);
    render(<RepoForgeAccess repoId="r-gh" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    expect(screen.getAllByTestId('repo-forge-row').map((r) => r.getAttribute('data-ok'))).toEqual(['yes', 'unknown', 'no', 'no']);
    expect(rowText('read_repository')).toBe('Read the repository: Not checked: no answer in time');
    expect(rowText('push_branch')).toBe('Push a branch: No. GitHub: your role on acme/widgets is read; pushing a branch needs write or above.');
  });

  it('a remote on no forge, and a check crew could not run, say so in plain words', async () => {
    apiFetch.mockResolvedValueOnce({ repo: 'r-x', provider: null, host: null, credentials: null, signIn: null, check: null });
    render(<RepoForgeAccess repoId="r-x" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-none');
    apiFetch.mockRejectedValueOnce(new Error('a forge access check reads what the daemon’s forge sign-in can do: a human operator’s only'));
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    expect(await screen.findByTestId('repo-forge-error')).toHaveTextContent('crew could not run the check: a forge access check reads');
  });
  it('xreview: a failed Check again takes the earlier answer away, so old OK rows never stand beside the failure', async () => {
    apiFetch.mockResolvedValueOnce(glOwner);
    render(<RepoForgeAccess repoId="r-gl" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    apiFetch.mockRejectedValueOnce(new Error('network down'));
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-error');
    expect(screen.queryByTestId('repo-forge-answer')).toBeNull();
    expect(screen.queryByTestId('repo-forge-rows')).toBeNull();
  });

  it('xreview: a token in the daemon environment says so in crew’s words, and offers no browser sign-in that would not change it', async () => {
    apiFetch.mockResolvedValue({ ...ghMixed, credentials: { provider: 'github', status: 'configured', source: 'gh_token', missing: [], message: 'GitHub credentials: GH_TOKEN in the daemon environment.' } });
    render(<RepoForgeAccess repoId="r-gh" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('GitHub credentials: GH_TOKEN in the daemon environment.');
    // xreview r2: whose access the rows are still shows.
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('Checked as gh-user.');
    expect(screen.queryByTestId('repo-forge-signin')).toBeNull();
  });

  it('xreview: Azure DevOps with no credential shows crew’s instructions, and a missing host is never printed as (null)', async () => {
    const message = "Azure DevOps credentials not configured: set CREW_ADO_TENANT_ID, CREW_ADO_CLIENT_ID, CREW_ADO_CLIENT_SECRET (a service principal) or AZURE_DEVOPS_EXT_PAT in the daemon's environment and restart it.";
    apiFetch.mockResolvedValue({ repo: 'r-ado', provider: 'azure_devops', host: null, credentials: { provider: 'azure_devops', status: 'missing', source: null, missing: ['AZURE_DEVOPS_EXT_PAT'], message }, signIn: null, check: null });
    render(<RepoForgeAccess repoId="r-ado" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-answer');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('Not signed in to Azure DevOps on the computer crew runs on.');
    expect(screen.getByTestId('repo-forge-access')).toHaveTextContent(message);
    expect(screen.getByTestId('repo-forge-access').textContent).not.toContain('(null)');
  });

  it('xreview a11y: the card is a named region, the button keeps focus while checking, and the result is announced', async () => {
    let settle: (v: RepoAccessCheckResponse) => void = () => undefined;
    apiFetch.mockImplementation(() => new Promise((r) => { settle = r; }));
    render(<RepoForgeAccess repoId="r-gl" />);
    expect(screen.getByRole('region', { name: 'Connect and check access' })).toBeInTheDocument();
    const button = screen.getByTestId('repo-forge-check');
    button.focus();
    fireEvent.click(button);
    // Two presses before React re-renders start one check (xreview r2: a ref guards it, not the rendered state).
    fireEvent.click(button);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    settle(glOwner);
    await screen.findByTestId('repo-forge-rows');
    expect(button).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Checked: signed in to GitLab; 4 of 4 OK.');
    // xreview r2: the same result again is announced again: the status empties while checking, then fills.
    fireEvent.click(button);
    expect(screen.getByRole('status')).toHaveTextContent('Checking access…');
    settle(glOwner);
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Checked: signed in to GitLab; 4 of 4 OK.'));
  });

  it('xreview: a row whose answer is missing reads as not checked in its data too', async () => {
    apiFetch.mockResolvedValue({ ...glOwner, check: { ...glOwner.check!, rows: [{ check: 'read_issues', words: 'Not checked' } as never] } });
    render(<RepoForgeAccess repoId="r-gl" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    expect(screen.getByTestId('repo-forge-row')).toHaveAttribute('data-ok', 'unknown');
  });
  it('xreview r2: crew’s missing-credential words show beside the sign-in command (a push identity names its account)', async () => {
    const message = 'GitHub credentials not configured: gh holds no token for bob on this machine and no GH_TOKEN is exported. Run `gh auth login` as bob on this machine or export GH_TOKEN in the daemon’s environment.';
    apiFetch.mockResolvedValue({ repo: 'r-gh', provider: 'github', host: 'github.com', credentials: { provider: 'github', status: 'missing', source: null, missing: ['gh auth login (as bob)', 'GH_TOKEN'], message }, signIn: 'gh auth login --hostname github.com --web', check: null });
    render(<RepoForgeAccess repoId="r-gh" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-signin');
    expect(screen.getByTestId('repo-forge-message')).toHaveTextContent(message);
  });

  it('xreview r2: empty or absent words fall back to plain ones, and what is said aloud matches what is shown', async () => {
    apiFetch.mockResolvedValueOnce({ repo: 'r-x', provider: 'gitlab', host: '', credentials: null, signIn: null, check: null });
    render(<RepoForgeAccess repoId="r-x" />);
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-answer');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent('GitLab: no sign-in state.');
    expect(screen.getByRole('status')).toHaveTextContent('Checked: GitLab: no sign-in state.');
    apiFetch.mockResolvedValueOnce({ ...glOwner, host: '', credentials: { ...glOwner.credentials!, source: 'gh_token', message: '' }, check: { ...glOwner.check!, account: '' } });
    fireEvent.click(screen.getByTestId('repo-forge-check'));
    await screen.findByTestId('repo-forge-rows');
    expect(screen.getByTestId('repo-forge-status')).toHaveTextContent(/^Signed in to GitLab\.$/);
  });
});
