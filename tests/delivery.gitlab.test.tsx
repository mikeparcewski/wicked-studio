// crew#2011 C2 (studio half) — a GitLab merge request is a pull request on every delivery surface. crew delivers a
// GitLab origin as a merge request (wicked-crew#2042) and records its `web_url`,
// `https://<host>/<group>[/<subgroup>…]/<project>/-/merge_requests/<iid>`, the one GitLab form crew's own SAFE_PR_URL
// admits (wicked-crew packages/crew/src/core/deliver.ts:383). Before this, studio's one PR-href gate (`isPrUrl`) knew
// only GitHub's `/pull/<n>` and Azure DevOps's `/pullrequest/<n>`, so a delivered merge request never read "PR open",
// never got its link or Revise this PR, and a missing glab sign-in read "undefined credentials not configured".
//
// Real shape: the deliver phase's last lines are the live C2 proof's output, written by crew's GitLab deliver arm
// (deliver.ts, the `_glopen`/`say(web_url)` lines; run on gitlab.com, 2026-11-29). Only the namespace path is replaced
// (`grp/sub/app`); the host, the subgroup depth, the `/-/merge_requests/<iid>` form and every line are as crew wrote
// them. The credentials notice carries crew's own `gitlabCredentials` answer (core/deliver-adapters.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RunDelivery } from '../src/components/RunDelivery.js';
import { deliveryOf, isPrUrl, prNumberOf, prUrlFrom } from '../src/components/delivery.js';
import { deliverySummary } from '../src/board/proposalCard.js';
import { DeliverCredentialsNotice } from '../src/components/session/CodebaseDownload.js';
import { useDeliveryStore } from '../src/store/delivery.js';
import { usePostHocDeliverStore } from '../src/store/postHocDeliver.js';
import { clearCachedWorkflows } from '../src/store/workflowCache.js';
import { takeRetryPrefill } from '../src/store/retryPrefill.js';
import { makeUnit, makeView } from './factories.js';
import type { DeliverCredentials, SessionWithDelivery } from '../src/api/types.js';

const GL_MR = 'https://gitlab.com/grp/sub/app/-/merge_requests/3';
const RUN = 'c2-live-20261129b';
const BRANCH = `wicked/${RUN}`;
/** The deliver phase's last lines (crew's GitLab arm: the push, the adopted MR, the URL, then the trusted sentinel). */
const DELIVER_TAIL = [
  `deliver: pushed ${BRANCH} to origin`,
  `deliver: merge request ${GL_MR} already exists for ${BRANCH} (an earlier attempt of this run opened it); the push updated it with 2 commit(s) on top of origin/main — recorded as this run's delivery`,
  `deliver: the merge request text is the launch-time fallback, not the run record — the description of ${GL_MR} is left as it is`,
  GL_MR,
  'deliver: OUTCOME 009a42172f1684807cc4b39988507ffd pr',
  '',
].join('\n');

function delivered(url = GL_MR): ReturnType<typeof makeView> {
  const v = makeView(
    { id: RUN, workflow_id: 'bug', status: 'completed', repo_ref: 'app', problem: 'In the app repo, fix grp/sub/app#1: sum() returns the wrong total.', clis: ['claude', 'codex'], run_branch: BRANCH },
    [makeUnit({ id: `${RUN}:deliver`, session_id: RUN, ord: 5, status: 'done' })],
  );
  (v.session as SessionWithDelivery).delivery = 'delivered';
  (v.session as SessionWithDelivery).deliverUrl = url;
  return v;
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearCachedWorkflows();
  useDeliveryStore.setState({ byRun: {} });
  usePostHocDeliverStore.setState({ byRun: {} });
  takeRetryPrefill();
});
afterEach(() => { cleanup(); clearCachedWorkflows(); });

describe('crew#2011 C2 the GitLab merge request url', () => {
  it('passes the PR-href gate and reads its iid, on gitlab.com and on a self-managed host', () => {
    expect(isPrUrl(GL_MR)).toBe(true);
    expect(prNumberOf(GL_MR)).toBe(3);
    expect(prNumberOf('https://gitlab.example.com/grp/app/-/merge_requests/12')).toBe(12);
    expect(prNumberOf('https://gitlab.example.com/a/b/c/d/app/-/merge_requests/7')).toBe(7);
    // GitLab's deepest project: a top group, 20 subgroups and the project (22 segments; xreview round 2).
    const deepest = `https://gitlab.com/root/${Array.from({ length: 20 }, (_, i) => `sg${i + 1}`).join('/')}/app/-/merge_requests/3`;
    expect(prNumberOf(deepest)).toBe(3);
    expect(prUrlFrom(`${deepest}\n`)).toBe(deepest);
  });

  it('GitHub and Azure DevOps are unchanged', () => {
    expect(prNumberOf('https://github.com/acme/studio/pull/42')).toBe(42);
    expect(prNumberOf('https://dev.azure.com/org/proj/_git/repo/pullrequest/1')).toBe(1);
  });

  it.each([
    ['a query', `${GL_MR}?tab=diffs`],
    ['a fragment', `${GL_MR}#note_1`],
    ['http', GL_MR.replace('https:', 'http:')],
    ['userinfo', GL_MR.replace('https://', 'https://someone@')],
    ['a port (crew writes none)', GL_MR.replace('gitlab.com', 'gitlab.com:8443')],
    ['a project with no group', 'https://gitlab.com/app/-/merge_requests/3'],
    ['the MR list', 'https://gitlab.com/grp/app/-/merge_requests'],
    ['the create form', 'https://gitlab.com/grp/app/-/merge_requests/new'],
    ['a sub-page', `${GL_MR}/diffs`],
    ['no number', 'https://gitlab.com/grp/app/-/merge_requests/'],
    ['no `-` separator', 'https://gitlab.com/grp/app/merge_requests/3'],
    ['an issue', 'https://gitlab.com/grp/app/-/issues/3'],
    ['a `-` group segment', 'https://gitlab.com/-/app/-/merge_requests/3'],
    ['javascript:', 'javascript:alert(1)//gitlab.com/grp/app/-/merge_requests/3'],
    // xreview of studio#1531: spellings `new URL` would normalize into a passing shape; the raw string is the href.
    ['the default port', GL_MR.replace('gitlab.com', 'gitlab.com:443')],
    ['an empty query', `${GL_MR}?`],
    ['an empty fragment', `${GL_MR}#`],
    ['dot segments', 'https://gitlab.com/evil/../../grp/app/-/merge_requests/3'],
    ['a `.` segment', 'https://gitlab.com/grp/./app/-/merge_requests/3'],
    ['no `//` authority', 'https:gitlab.com/grp/app/-/merge_requests/3'],
    ['backslashes', 'https://gitlab.com\\grp\\app\\-\\merge_requests\\3'],
    ['surrounding whitespace', ` ${GL_MR}\n`],
    ['an IPv6 literal', 'https://[::1]/grp/app/-/merge_requests/3'],
    ['an underscore host', 'https://bad_host/grp/app/-/merge_requests/3'],
  ])('refuses %s', (_name, url) => {
    expect(isPrUrl(url)).toBe(false);
    expect(prNumberOf(url)).toBeNull();
  });

  it("is the delivery the deliver transcript names (crew's last-line URL)", () => {
    expect(prUrlFrom(DELIVER_TAIL)).toBe(GL_MR);
  });

  it('a transcript never turns a longer token into a merge request: the digits end the number', () => {
    expect(prUrlFrom(`${GL_MR}garbage\n`)).toBeNull();
    expect(prUrlFrom(`see ${GL_MR}.\n`)).toBe(GL_MR);
  });

  it("a page of the merge request in a transcript names the merge request itself, as GitHub's does (delivery.test.ts)", () => {
    for (const tail of ['/diffs', '?tab=diffs', '#note_1']) expect(prUrlFrom(`${GL_MR}${tail}\n`)).toBe(GL_MR);
  });

  it("the run record's deliverUrl is the delivery: a PR link, and its number", () => {
    const v = delivered();
    expect(deliveryOf(v).url).toBe(GL_MR);
    expect(deliverySummary(v)).toBe('Pull request #3');
  });
});

describe('crew#2011 C2 the Delivery card on a GitLab merge request', () => {
  it('shows the merge request link, never "no PR link"', () => {
    render(<RunDelivery view={delivered()} navigate={vi.fn()} />);
    expect(screen.getByTestId('run-delivery')).toHaveAttribute('data-state', 'pr-open');
    expect(screen.getByTestId('run-delivery-link')).toHaveAttribute('href', GL_MR);
    expect(screen.getByTestId('run-delivery').textContent).not.toMatch(/recorded no PR link/);
  });

  it('offers Revise this PR, which prefills revisesPr 3 on the run branch (crew revises a GitLab MR, deliver.ts)', async () => {
    const navigate = vi.fn();
    render(<RunDelivery view={delivered()} navigate={navigate} />);
    const button = screen.getByTestId('run-revise-pr');
    expect(button).toHaveAttribute('data-pr', '3');
    await userEvent.setup().click(button);
    expect(navigate).toHaveBeenCalledWith('/runs/new');
    const prefill = takeRetryPrefill();
    expect(prefill!.revisesPr).toMatchObject({ number: 3, headRef: BRANCH });
    expect(prefill!.repoRef).toBe('app');
  });
});

describe('crew#2011 C2 a missing glab sign-in', () => {
  it('says GitLab credentials are not configured and names the glab command', () => {
    // crew's `gitlabCredentials` answer (core/deliver-adapters.ts) for a glab that is installed but signed out.
    const missing = {
      provider: 'gitlab',
      status: 'missing',
      source: null,
      missing: ['glab auth login --hostname gitlab.com'],
      message: 'GitLab credentials not configured: glab is not signed in to gitlab.com. Run `glab auth login --hostname gitlab.com` on this machine (a GITLAB_TOKEN in the daemon\'s environment is not used). The deliver phase refuses before anything is staged and the run waits at the deliver gate with its work kept.',
    } as unknown as DeliverCredentials;
    const v = makeView({ id: 'r-gl', workflow_id: 'feature', status: 'awaiting_human', problem: 'Ship it' }, [makeUnit({ id: 'r-gl:deliver', session_id: 'r-gl', ord: 1, status: 'rejected', phase_ref: 'deliver' })]);
    Object.assign(v.session, { deliver_credentials: missing });
    render(<DeliverCredentialsNotice view={v} />);
    const n = screen.getByTestId('run-deliver-credentials');
    expect(n.getAttribute('data-provider')).toBe('gitlab');
    expect(n.textContent).toContain('GitLab credentials not configured — nothing was pushed; the work is kept.');
    expect(n.textContent).not.toContain('undefined');
    expect(n.textContent).toContain('glab auth login --hostname gitlab.com');
  });

  it.each(['gitea', 'constructor', '__proto__', 'toString'])('an unknown provider (%s) reads "Delivery", never a missing word', (provider) => {
    const v = makeView({ id: 'r-x', workflow_id: 'feature', status: 'awaiting_human', problem: 'Ship it' }, [makeUnit({ id: 'r-x:deliver', session_id: 'r-x', ord: 1, status: 'rejected', phase_ref: 'deliver' })]);
    Object.assign(v.session, { deliver_credentials: { provider, status: 'missing', source: null, missing: [], message: 'not configured' } as unknown as DeliverCredentials });
    render(<DeliverCredentialsNotice view={v} />);
    expect(screen.getByTestId('run-deliver-credentials').textContent).toContain('Delivery credentials not configured — nothing was pushed; the work is kept.');
  });
});
