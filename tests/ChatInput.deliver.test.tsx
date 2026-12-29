import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatInput } from '../src/components/ChatInput.js';
import * as client from '../src/api/client.js';
import * as governance from '../src/api/governanceSwitches.js';
import type { LaunchBodyWithDeliver } from '../src/api/types.js';
import { DEFAULT_COMPOSER_PREFS, useComposerPrefsStore } from '../src/store/composerPrefs.js';
import { clearRetryPrefill, setRetryPrefill } from '../src/store/retryPrefill.js';
import { teamPlanApi } from '../src/api/teamPlan.js';
import { resetPlanCatalog } from '../src/store/planCatalog.js';
import { pickLaunchWorkflow } from './launchWorkflowPick.js';

/**
 * studio#123, wire reworked by crew#393 (api-types 0.18.0) — the composer's
 * "Open a PR when done" toggle:
 *   - a BUILD-kind run with a workflow AND a repo bound ALWAYS carries the key:
 *     `'pr'` with the toggle on, `'none'` with it off. Explicit-off matters —
 *     the 0.18.0 daemon defaults an OMITTED `deliver` to `'pr'` for exactly
 *     these launches, so omission would deliver against the operator's OFF;
 *   - either guard unmet ⇒ the run still LAUNCHES, without the key — crew 400s
 *     on `deliver` without `workflow` (and older daemons 400 on `'none'`), and
 *     the deliver phase pushes to a remote it would not have;
 *   - the toggle is VISIBLE exactly where the key can go (repo-scoped build
 *     work), hidden for repo-less/freeform/system launches, defaulted from the
 *     persisted `studio.composer` preference (ships ON), per-launch override;
 *   - and in every case the verdict is VISIBLE text above the composer before
 *     the operator sends, never a tooltip.
 */

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(governance, 'readAutoDelivery').mockResolvedValue('asks_unless_reviewed');
  vi.spyOn(client.api, 'getRoster').mockResolvedValue({
    roster: [{ key: 'claude', display_name: 'claude', binary: 'claude', enabled_for_council: true }],
  });
  vi.spyOn(client.api, 'listRepos').mockResolvedValue({
    repos: [{ id: 'studio-api', name: 'studio-api', root_path: '/tmp/studio-api' } as never],
  });
  vi.spyOn(client.api, 'listWorkflows').mockResolvedValue({
    workflows: [{ id: 'feature', is_system: false, phases: [] }],
  });
  vi.spyOn(client.api, 'listProjects').mockResolvedValue({ projects: [] });
  vi.spyOn(client.api, 'launchRun').mockResolvedValue({ runId: 'r-new' });
  // A daemon that KEEPS the deliver gate (crew ≥ 0.7.33 on core-ts ≥ 0.7.24) — the F-E2E-030
  // cases below assume it; the capability-absent case overrides this mock.
  vi.spyOn(client.api, 'getHealth').mockResolvedValue({
    status: 'ok', version: '0.7.33', ping: 'ok', capabilities: { deliverGate: true },
  });
  // The default-ON preference, as a fresh install loads it (no stored key).
  useComposerPrefsStore.setState({
    prefs: DEFAULT_COMPOSER_PREFS, loaded: true, persist: 'unknown',
  });
  localStorage.clear();
  clearRetryPrefill();
});

/** Bind workflow and/or repo through the launch options drawer — the controls
 *  the operator actually uses, not a prefill shortcut. */
async function bind(
  user: ReturnType<typeof userEvent.setup>,
  opts: { workflow?: string; repo?: string },
): Promise<void> {
  // S19b: the workflow is named in the problem box (`/` → the menu), before the options drawer.
  if (opts.workflow !== undefined) await pickLaunchWorkflow(user, opts.workflow);
  await user.click(screen.getByRole('button', { name: /open launch options/i }));
  if (opts.repo !== undefined) {
    await user.click(screen.getByTestId(`launch-repo-${opts.repo}`));
  }
  await user.click(screen.getByRole('button', { name: /open launch options/i }));
}

async function send(user: ReturnType<typeof userEvent.setup>, text: string): Promise<void> {
  await user.type(screen.getByTestId('launch-problem'), text);
  await waitFor(() => expect(screen.getByTestId('launch-submit')).toBeEnabled());
  await user.click(screen.getByTestId('launch-submit'));
}

function sentBody(): LaunchBodyWithDeliver {
  return vi.mocked(client.api.launchRun).mock.calls[0]![0];
}

describe('ChatInput delivery (#123)', () => {
  it('a build run with workflow + repo bound sends deliver: pr, and says so first', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });

    // Visible before the send — the operator reads that a PR is coming.
    const notice = screen.getByTestId('deliver-notice');
    expect(notice.dataset.deliverState).toBe('on');
    // F-028: the notice NAMES the repo the PR lands on.
    expect(notice.textContent).toMatch(/pushes its branch to the origin of studio-api → opens a PR there if/i);
    expect(notice.dataset.deliverRepo).toBe('studio-api');
    expect(notice.textContent).toMatch(/Merging stays yours/i);

    await send(user, 'add the delivery toggle');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.deliver).toBe('pr');
    expect(body.workflow).toBe('feature');
    expect(body.repoRef).toBe('studio-api');
  });

  // F-E2E-030 — the deliver gate: the default posture promises the gate and sends no opt-out;
  // only the explicitly unattended "No gates" posture sends `deliverGate: 'auto'`, and it is
  // said in plain words wherever the composer shows it.
  it('the default posture keeps the deliver gate: the notice says so, the confirm line says so, the body sends no opt-out', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });

    const notice = screen.getByTestId('deliver-notice');
    await waitFor(() => expect(notice.dataset.deliverGate).toBe('human'));
    expect(notice.textContent).toMatch(/pauses at the deliver gate/i);
    expect(notice.textContent).not.toMatch(/auto-deliver/i);
    expect(screen.getByTestId('launch-confirm-deliver').textContent).toMatch(/after you approve the deliver gate/i);
    expect(screen.getByTestId('launch-confirm-deliver').dataset.deliverGate).toBe('human');
    // The "No gates" option says what opting out does while this launch delivers.
    expect(screen.getByRole('option', { name: /^Never, except before sending work no other agent has reviewed$/ })).toBeInTheDocument();

    await send(user, 'ship the archive control');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.deliver).toBe('pr');
    expect(body.deliverGate).toBeUndefined();
    expect(body.humanConfirm).toBe('before:1');
  });

  it('"No gates" is the explicit opt-out: what it does is said before Send, and the body carries deliverGate: auto', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });
    await user.selectOptions(screen.getByTestId('gate-posture'), 'none');

    const notice = screen.getByTestId('deliver-notice');
    await waitFor(() => expect(notice.dataset.deliverGate).toBe('auto'));
    expect(notice.textContent).toMatch(/It asks you first, unless another agent has reviewed the work\./);
    expect(screen.getByTestId('launch-confirm-deliver').dataset.deliverGate).toBe('auto');

    await send(user, 'ship the archive control');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.deliver).toBe('pr');
    expect(body.deliverGate).toBe('auto');
    expect(body.humanConfirm).toBeUndefined();
  });

  it('Autonomous mode is the other explicit opt-out: deliverGate: auto, no humanConfirm (review F-4)', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} mode="autonomous" />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });
    const notice = screen.getByTestId('deliver-notice');
    await waitFor(() => expect(notice.dataset.deliverGate).toBe('auto'));
    expect(notice.textContent).toMatch(/It asks you first, unless another agent has reviewed the work\./);

    await send(user, 'ship it unattended');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.deliver).toBe('pr');
    expect(body.deliverGate).toBe('auto');
    expect(body.humanConfirm).toBeUndefined();
  });

  it('a daemon WITHOUT the deliver gate gets a truthful notice, and the body never sends deliverGate (review F-2)', async () => {
    // crew ≤ 0.7.32: `/health` has no `capabilities` — the push follows verify unattended, and the
    // older launch schema rejects `deliverGate`, so "No gates" must not send it either.
    vi.mocked(client.api.getHealth).mockResolvedValue({ status: 'ok', version: '0.7.32', ping: 'ok' });
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });
    const notice = screen.getByTestId('deliver-notice');
    await waitFor(() => expect(notice.dataset.deliverGate).toBe('unsupported'));
    expect(notice.textContent).toMatch(/delivers WITHOUT a deliver gate/);
    expect(notice.textContent).toMatch(/upgrade crew to 0\.7\.33\+/);
    expect(notice.textContent).not.toMatch(/pauses at the deliver gate/i);
    expect(screen.getByTestId('launch-confirm-deliver').dataset.deliverGate).toBe('unsupported');
    expect(screen.getByTestId('launch-confirm-deliver').textContent).toMatch(/no gate on this daemon/i);
    // The opt-out label is not offered — there is nothing to opt out of.
    expect(screen.queryByRole('option', { name: /^Never, except/ })).toBeNull();
    expect(screen.getByRole('option', { name: /^Never: run straight through$/ })).toBeInTheDocument();

    await user.selectOptions(screen.getByTestId('gate-posture'), 'none');
    await send(user, 'ship the archive control');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.deliver).toBe('pr');
    expect(body.deliverGate).toBeUndefined();
  });

  it('Ask mode ignores the gate select, so "No gates" is not labelled auto-deliver there (review F-3)', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} mode="ask" />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });
    const notice = screen.getByTestId('deliver-notice');
    await waitFor(() => expect(notice.dataset.deliverGate).toBe('human'));
    expect(screen.queryByRole('option', { name: /^Never, except/ })).toBeNull();
    expect(screen.getByRole('option', { name: /^Never: run straight through$/ })).toBeInTheDocument();
    // Selecting it changes nothing: Ask gates every unit, the deliver gate included.
    await user.selectOptions(screen.getByTestId('gate-posture'), 'none');
    expect(notice.dataset.deliverGate).toBe('human');
    await send(user, 'ship it, asking first');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.humanConfirm).toBe('all');
    expect(body.deliverGate).toBeUndefined();
  });

  it('GUARD — no workflow: launches WITHOUT deliver (crew would 400), and says nothing before anything is chosen (D2)', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { repo: 'studio-api' });

    // D2 (dogfood 2026-09-27): the "needs a workflow" notice showed before anything was chosen.
    // The no-PR notice is for a build launch without a repo only.
    expect(screen.queryByTestId('deliver-notice')).toBeNull();

    // A non-code-shaped intent, so the §7.8 preflight is not what stops us here.
    await send(user, 'summarise the roster');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect('deliver' in body, 'no workflow = no deliver key at all').toBe(false);
    expect('workflow' in body).toBe(false);
  });

  it('GUARD — no repo: launches WITHOUT deliver (nothing to push to), and names the guard', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature' });

    const notice = screen.getByTestId('deliver-notice');
    expect(notice.dataset.deliverState).toBe('no-repo');
    expect(notice.textContent).toMatch(/none is attached/i);

    // A workflow with no repo is code-shaped: §7.8 warn-and-blocks first, and
    // the override is the launch. Either way the body must carry no deliver.
    await send(user, 'add the delivery toggle');
    expect(client.api.launchRun).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('preflight-override'));
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect('deliver' in body, 'no repoRef = no deliver key at all').toBe(false);
    expect(body.workflow).toBe('feature');
  });

  it('the preference OFF sends an EXPLICIT deliver: none — omission would deliver (crew#393)', async () => {
    // The 0.18.0 wire reshape: the daemon now defaults an omitted `deliver` to
    // `'pr'` for repo-scoped code work, so "off" must be said on the wire. The
    // consequence is visible text, not silence: the run's work will strand.
    useComposerPrefsStore.setState({ prefs: { deliverPr: false, startInChat: false } });
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });

    const notice = screen.getByTestId('deliver-notice');
    expect(notice.dataset.deliverState).toBe('off');
    expect(notice.textContent).toMatch(/stay in the run.s worktree/i);
    // The toggle reflects the preference-seeded default.
    expect(screen.getByTestId('deliver-toggle')).not.toBeChecked();

    await send(user, 'add the delivery toggle');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    expect(sentBody().deliver, 'off = explicit none, never omission').toBe('none');
  });

  it('the toggle defaults ON for a repo-scoped build launch, and unchecking it sends none', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    // Hidden until the launch is repo-scoped build work — nowhere for the key to go.
    expect(screen.queryByTestId('deliver-toggle')).toBeNull();
    await bind(user, { workflow: 'feature', repo: 'studio-api' });

    const toggle = screen.getByTestId('deliver-toggle');
    expect(toggle).toBeChecked(); // the shipped default: ON

    await user.click(toggle);
    expect(screen.getByTestId('deliver-toggle')).not.toBeChecked();
    expect(screen.getByTestId('deliver-notice').dataset.deliverState).toBe('off');

    await send(user, 'add the delivery toggle');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    expect(sentBody().deliver).toBe('none');
  });

  it('the per-launch override flips back ON over an OFF preference', async () => {
    useComposerPrefsStore.setState({ prefs: { deliverPr: false, startInChat: false } });
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature', repo: 'studio-api' });

    await user.click(screen.getByTestId('deliver-toggle'));
    expect(screen.getByTestId('deliver-toggle')).toBeChecked();
    expect(screen.getByTestId('deliver-notice').dataset.deliverState).toBe('on');

    await send(user, 'add the delivery toggle');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    expect(sentBody().deliver).toBe('pr');
  });

  it('the toggle stays hidden for a repo-less launch — nothing to push to', async () => {
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await bind(user, { workflow: 'feature' });
    // Repo-less: the guard notice explains; the toggle would promise a choice
    // the body cannot honor, so it does not render at all.
    expect(screen.queryByTestId('deliver-toggle')).toBeNull();
    expect(screen.getByTestId('deliver-notice').dataset.deliverState).toBe('no-repo');
  });

  it('a retry prefill of an is_system workflow NOT on the denylist never delivers', async () => {
    // The denylist only "catches system workflows that predate the is_system
    // flag". A daemon shipping a system workflow under a NEW id is invisible to
    // it, and the retry prefill seeds `workflow` directly — bypassing the
    // selector that DOES read is_system. The authoritative flag must win.
    vi.mocked(client.api.listWorkflows).mockResolvedValue({
      workflows: [
        { id: 'feature', is_system: false, phases: [] },
        { id: 'estate-reindex', is_system: true, phases: [] },
      ],
    });
    setRetryPrefill({
      retryOf: 'r-old', problem: 'redo it', clis: ['claude'], workflowId: 'estate-reindex',
      repoRef: 'studio-api', entityMode: 'shared', humanConfirm: 'none', projectId: null,
    });
    const user = userEvent.setup();
    render(<ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} />);
    await waitFor(() => expect(client.api.listWorkflows).toHaveBeenCalled());

    // A system workflow has nothing to deliver — no notice, and no key.
    await waitFor(() => expect(screen.queryByTestId('deliver-notice')).toBeNull());
    await send(user, ' now');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.workflow).toBe('estate-reindex');
    expect('deliver' in body, 'is_system:true is not build work').toBe(false);
  });

  it('the chat surface (workflowOverride: chat) never delivers and stays silent', async () => {
    // The daemon flags chat `is_system` (studio keeps no system-id list of its own).
    vi.mocked(client.api.listWorkflows).mockResolvedValue({
      workflows: [{ id: 'feature', is_system: false, phases: [] }, { id: 'chat', is_system: true, phases: [] }],
    });
    const user = userEvent.setup();
    render(
      <ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} workflowOverride="chat" />,
    );
    await bind(user, { repo: 'studio-api' });
    await waitFor(() => expect(client.api.listWorkflows).toHaveBeenCalled());

    // A system workflow has nothing to deliver — no notice, no key.
    expect(screen.queryByTestId('deliver-notice')).toBeNull();

    await send(user, 'what changed in the api last week');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.workflow).toBe('chat');
    expect('deliver' in body, 'chat is not build work').toBe(false);
  });

  it('chat as the engine built-in PRESET (DES-TEAMING-002 M3): no chat def, the preset says system — the launch is unchanged', async () => {
    // A daemon on api-types 0.48.0: `GET /workflows` no longer lists `chat`, and `GET /presets`
    // serves it with `system: true`. The chat surface's launch body must be exactly the one above.
    resetPlanCatalog();
    vi.spyOn(teamPlanApi, 'presets').mockResolvedValue({
      presets: [
        { name: 'chat', scope: 'global', steps: [{ catalog: 'understand', id: 'explore' }], created_by: 'builtin', updated_at: 0, system: true },
        { name: 'feature', scope: 'global', steps: [{ catalog: 'build', id: 'build' }], created_by: 'builtin', updated_at: 0, system: false },
      ],
    });
    const preview = vi.spyOn(teamPlanApi, 'previewPlan');
    const user = userEvent.setup();
    render(
      <ChatInput runId={null} runStatus={null} onLaunched={vi.fn()} workflowOverride="chat" />,
    );
    await bind(user, { repo: 'studio-api' });
    await waitFor(() => expect(teamPlanApi.presets).toHaveBeenCalled());
    await waitFor(() => expect(client.api.listWorkflows).toHaveBeenCalled());

    expect(screen.queryByTestId('deliver-notice')).toBeNull();
    expect(screen.queryByTestId('launch-preview'), 'a system preset previews nothing').toBeNull();

    await send(user, 'what changed in the api last week');
    await waitFor(() => expect(client.api.launchRun).toHaveBeenCalledTimes(1));
    const body = sentBody();
    expect(body.workflow).toBe('chat');
    expect('deliver' in body, 'chat is not build work').toBe(false);
    expect(preview).not.toHaveBeenCalled();
    resetPlanCatalog();
  });
});
