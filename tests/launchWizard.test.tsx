/**
 * The launch wizard (operator 2026-10-11 15:15Z): picking a workflow opens ONE modal — what, where,
 * options, review — instead of the composer's inline strip, and Launch sends exactly the body the
 * strip sent for the same choices (EXPECTED was recorded from the strip on main 7cf54b7).
 */
import { asTeam, expectJobNoticeBefore, expectNoJobNotice } from './secondaryLaunchNotice.js';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoEntry, RosterSeat, WorkflowDef } from '../src/api/types.js';
import { Composer } from '../src/components/session/Composer.js';
import { LaunchWizard } from '../src/components/launch/LaunchWizard.js';
import { openLaunchWizard, resetLaunchWizard, useLaunchWizard } from '../src/store/launchWizard.js';
import { resetWorkflowCatalog } from '../src/store/workflowCatalog.js';
import { useComposerChips } from '../src/store/composerChips.js';
import { useNewWorkSeatsStore } from '../src/store/newWorkSeats.js';
import { resetComposerSeats, useLaunchSeats } from '../src/store/composerSeats.js';
import { resetPlanCatalog } from '../src/store/planCatalog.js';
import { clearRepoCache } from '../src/store/repoCache.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { clearCachedWorkflows, setCachedWorkflows } from '../src/store/workflowCache.js';
import { useCapabilities } from '../src/store/capabilities.js';
import * as governance from '../src/api/governanceSwitches.js';
import { launchLead, workflowLaunchBody } from '../src/board/launchModel.js';
import { postureFieldsOfBody } from '../src/board/launchPosture.js';
import { sessionPath } from '../src/board/sessionModel.js';

const seat = (key: string): RosterSeat =>
  ({ key, display_name: key, binary: key, enabled_for_council: true, health: { status: 'active', since: 'x' }, signed_in: true }) as RosterSeat;
const ROSTER = [seat('claude'), seat('codex'), seat('pi'), seat('copilot')];
const WF = [{ id: 'mcp-server', phases: [{ id: 'build', executes_code: true }] }] as unknown as WorkflowDef[];
const REPO = { id: 'repo-1', name: 'svc', root_path: '/srv/svc', default_branch: 'main', registered_at: 0 } as RepoEntry;

const EXPECTED = {
  problem: 'build an MCP server for the ledger',
  workflow: 'mcp-server',
  clisJson: JSON.stringify([ROSTER[0], ROSTER[2], ROSTER[3]]),
  repoRef: 'repo-1',
  humanConfirm: 'all',
  deliver: 'pr',
};

let posts: Array<{ path: string; body: Record<string, unknown> }> = [];
function stubWire(): void {
  posts = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') {
      posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
      return Promise.resolve(new Response(JSON.stringify({ runId: 'r-new' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    const body = path === '/roster' ? { roster: ROSTER } : path === '/repos' ? { repos: [REPO] } : path === '/workflows' ? { workflows: WF } : path === '/projects' ? { projects: [] } : {};
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  }));
}

function Harness({ navigate = () => {} }: { navigate?: (path: string) => void } = {}): React.ReactElement {
  const [text, setText] = useState('');
  return (
    <>
      <Composer composerKey="desk" text={text} setText={setText} onSend={() => {}} placeholder="p" ariaLabel="a" variant="desk" navigate={() => {}} />
      <LaunchWizard navigate={navigate} />
    </>
  );
}
const next = (): void => { fireEvent.click(screen.getByTestId('launch-wizard-next')); };

beforeEach(() => {
  stubWire();
  // Settings read already, and nobody picked for new work: every ordinary helper starts on.
  useNewWorkSeatsStore.setState({ seats: null, state: 'ok', loaded: true, saving: false, error: null });
  clearCachedRoster();
  setCachedRoster(ROSTER);
  resetComposerSeats();
  resetPlanCatalog();
  clearCachedWorkflows();
  setCachedWorkflows(WF);
  clearRepoCache();
  resetLaunchWizard();
  resetWorkflowCatalog();
  useComposerChips.setState({ byComposer: {} });
  useCapabilities.setState({ launchPrimary: false });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetComposerSeats(); });

describe('the helpers picked for new work, in the wizard', () => {
  async function options(): Promise<void> {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', intent: 'build it' }); });
    await screen.findByTestId('launch-wizard-intent');
    next();
    await screen.findByTestId('launch-wizard-repo');
    next();
    await screen.findByTestId('launch-wizard-helpers');
  }
  const on = () => screen.getAllByTestId('launch-wizard-seat').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset['key']);
  function settings(answer: () => Response | Promise<Response>): void {
    useNewWorkSeatsStore.setState({ seats: null, state: 'idle', loaded: false });
    const inner = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (new URL(url, 'http://x').pathname.endsWith('/settings') ? Promise.resolve(answer()) : inner(url, init))));
  }

  it('after a failed read only one helper starts on, it says so, and Try again brings the picks', async () => {
    let answer = () => Response.json({ error: 'busy' }, { status: 503 });
    settings(() => answer());
    await options();
    expect(await screen.findByTestId('launch-wizard-picks-retry')).toBeVisible();
    expect(screen.getByTestId('launch-wizard-picks-note')).toHaveTextContent(/could not read which helpers are picked for new work/);
    expect(on()).toEqual(['claude']);
    // One turned on by hand still joins.
    fireEvent.click(screen.getAllByTestId('launch-wizard-seat').find((b) => b.dataset['key'] === 'pi')!);
    expect(on()).toEqual(['claude', 'pi']);
    fireEvent.click(screen.getAllByTestId('launch-wizard-seat').find((b) => b.dataset['key'] === 'pi')!);
    answer = () => Response.json({ settings: { newWorkSeats: ['codex', 'pi'] } });
    fireEvent.click(screen.getByTestId('launch-wizard-picks-retry'));
    await waitFor(() => expect(on()).toEqual(['codex', 'pi']));
    expect(screen.queryByTestId('launch-wizard-picks-note')).toBeNull();
  });

  const press = (key: string) => fireEvent.click(screen.getAllByTestId('launch-wizard-seat').find((b) => b.dataset['key'] === key)!);

  it.each(['settings first', 'helper list first'])('after a failed read a helper switched off turns nobody else on (%s)', async (order) => {
    let release: () => void = () => {};
    const later = new Promise<void>((done) => { release = done; });
    if (order === 'settings first') {
      settings(() => Response.json({ error: 'busy' }, { status: 503 }));
      clearCachedRoster();
      const inner = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { if (new URL(url, 'http://x').pathname.endsWith('/roster')) await later; return inner(url, init); }));
      render(<Harness />);
      await waitFor(() => expect(useNewWorkSeatsStore.getState().state).toBe('failed'));
      act(() => { openLaunchWizard({ workflowId: 'mcp-server', intent: 'build it' }); });
      await act(async () => { release(); await later; });
      await screen.findByTestId('launch-wizard-intent');
      next();
      await screen.findByTestId('launch-wizard-repo');
      next();
      await screen.findByTestId('launch-wizard-helpers');
    } else {
      settings(async () => { await later; return Response.json({ error: 'busy' }, { status: 503 }); });
      await options();
      expect(on()).toEqual(['claude']);
      press('claude');
      expect(on()).toEqual([]);
      await act(async () => { release(); await later; });
    }
    expect(await screen.findByTestId('launch-wizard-picks-retry')).toBeVisible();
    if (order === 'settings first') { expect(on()).toEqual(['claude']); press('claude'); }
    expect(on()).toEqual([]);
    expect(screen.getByTestId('launch-wizard-picks-note')).toHaveTextContent('it turns on at most one by itself');
    // Every choice stays: another one on, the first one back, off again.
    press('pi');
    expect(on()).toEqual(['pi']);
    press('claude');
    expect(on()).toEqual(['claude', 'pi']);
    press('claude');
    expect(on()).toEqual(['pi']);
  });

  it('naming another lead after a failed read switches no helper off', async () => {
    useCapabilities.setState({ launchPrimary: true });
    settings(() => Response.json({ error: 'busy' }, { status: 503 }));
    await options();
    await screen.findByTestId('launch-wizard-picks-retry');
    press('pi');
    fireEvent.change(screen.getByTestId('launch-wizard-lead'), { target: { value: 'pi' } });
    expect(on()).toEqual(['claude', 'pi']);
  });

  it('while the read is out nobody but one helper is on', async () => {
    settings(() => new Promise<Response>(() => {}));
    await options();
    expect(on()).toEqual(['claude']);
    expect(screen.getByTestId('launch-wizard-picks-note')).toHaveTextContent('Reading which helpers are picked');
  });
});

describe('launch wizard', () => {
  // ux-tonight: a composer's `/` pick starts in its chat (tests/inlineStart.test.tsx); the wizard is what a named
  // opener (Learn, Settings' editor plugin, Testing) opens on its workflow.
  it('a named opener opens the wizard (a modal dialog) on its workflow, not the inline strip', async () => {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', composerKey: 'desk' }); });
    const dialog = await screen.findByTestId('launch-wizard');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.queryByTestId('composer-launch-row')).toBeNull();
    expect(screen.getByTestId('launch-wizard-step').dataset.step).toBe('what');
  });

  it('Launch sends the same body the strip sent for the same choices', async () => {
    asTeam();
    render(<Harness />);
    act(() => { useLaunchSeats.getState().toggle('codex'); });
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', composerKey: 'desk' }); });
    await screen.findByTestId('launch-wizard');
    expectNoJobNotice();
    fireEvent.change(screen.getByTestId('launch-wizard-intent'), { target: { value: 'build an MCP server for the ledger' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
    fireEvent.change(screen.getByTestId('launch-wizard-gate'), { target: { value: 'all' } });
    next();
    expect(screen.getByTestId('launch-wizard-step').dataset.step).toBe('review');
    expectJobNoticeBefore(screen.getByTestId('launch-wizard-launch'));
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    expect(posts.find((p) => p.path === '/runs')!.body).toEqual(EXPECTED);
  });

  it('Escape closes it and the draft survives a reopen', async () => {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'keep me' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('launch-wizard')).toBeNull());
    expect(posts).toEqual([]);
    act(() => { openLaunchWizard({}); });
    expect(((await screen.findByTestId('launch-wizard-intent')) as HTMLTextAreaElement).value).toBe('keep me');
    expect(useLaunchWizard.getState().draft?.workflowId).toBe('mcp-server');
  });

  it('opened with no workflow it asks which one first, listing the daemon catalog; a card click starts it in a chat', async () => {
    render(<Harness />);
    act(() => { openLaunchWizard({}); });
    expect((await screen.findByTestId('launch-wizard-step')).dataset.step).toBe('workflow');
    fireEvent.click(await screen.findByTestId('launch-wizard-workflow-mcp-server'));
    // ux-tonight: the modal closes and the job is shaped in a chat (tests/inlineStart.test.tsx).
    expect(screen.queryByTestId('launch-wizard')).toBeNull();
    expect(posts).toEqual([]);
  });

  it('codex r1: a draft from one composer never resumes in another (a fresh job there)', () => {
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', composerKey: 'chat-a', intent: 'job for chat a' }); });
    act(() => { useLaunchWizard.getState().close(); });
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', composerKey: 'chat-b' }); });
    expect(useLaunchWizard.getState().draft).toMatchObject({ composerKey: 'chat-b', intent: '' });
  });

  it('studio#1667: reopened from the same project page, the draft keeps its words and the project chosen in it', () => {
    const { openWith, update, close } = useLaunchWizard.getState();
    const open = (projectId: string): void => openWith({ workflowId: 'mcp-server', projectId });
    for (const chosen of ['b', null]) {
      useLaunchWizard.setState({ open: false, draft: null });
      open('a');
      update({ intent: 'keep me', projectId: chosen });
      close();
      open('a');
      expect(useLaunchWizard.getState().draft).toMatchObject({ intent: 'keep me', projectId: chosen });
      close();
      open('c'); // another project's page
      expect(useLaunchWizard.getState().draft).toMatchObject({ intent: '', projectId: 'c' });
    }
  });

  it('operator ruling 2026-10-11: opencode is UNTICKED in the wizard with "opt-in: known to stall", and is sent only once ticked', async () => {
    const withOpencode = [...ROSTER, seat('opencode')];
    setCachedRoster(withOpencode);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
        return Promise.resolve(new Response(JSON.stringify({ runId: 'r-new' }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      const body = path === '/roster' ? { roster: withOpencode } : path === '/repos' ? { repos: [REPO] } : path === '/workflows' ? { workflows: WF } : path === '/projects' ? { projects: [] } : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'build it' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
    const chips = screen.getAllByTestId('launch-wizard-seat');
    const oc = chips.find((c) => c.dataset.key === 'opencode')!;
    expect(oc.getAttribute('aria-pressed')).toBe('false');
    expect(chips.filter((c) => c.dataset.key !== 'opencode').every((c) => c.getAttribute('aria-pressed') === 'true')).toBe(true);
    const note = screen.getByTestId('launch-wizard-optin-note');
    expect(note).toHaveTextContent('opt-in: known to stall');
    expect(oc.getAttribute('aria-describedby')).toBe(note.id);
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    const sent = JSON.parse(String(posts.find((p) => p.path === '/runs')!.body.clisJson)) as Array<{ key: string }>;
    expect(sent.map((x) => x.key)).not.toContain('opencode');
    // An explicit tick is the operator's choice: it is sent.
    expect(oc.getAttribute('aria-pressed')).toBe('false');
    act(() => { useLaunchSeats.getState().toggle('opencode'); });
    expect(useLaunchSeats.getState().picked).toContain('opencode');
  });

  it('PRODUCT-WORKS J4: only helpers that can take work are picked; a benched or signed-out one is greyed out with why, and joins only when ticked', async () => {
    const lift = new Date(Date.now() + 3_600_000).toISOString();
    const roster = [
      seat('claude'),
      seat('codex'),
      { ...seat('copilot'), benchedUntil: lift, benchReason: 'quota_exhausted', recent_bench: { kind: 'quota_exhausted', runs: 1, last_at: lift, lifts_at: lift, until_source: 'engine', strikes: 1, source: 'worker', reason: 'quota_exhausted' } } as RosterSeat,
      { ...seat('pi'), signed_in: false, auth: 'signed_out' } as RosterSeat,
    ];
    setCachedRoster(roster);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
        return Promise.resolve(new Response(JSON.stringify({ runId: 'r-new' }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      const body = path === '/roster' ? { roster } : path === '/repos' ? { repos: [REPO] } : path === '/workflows' ? { workflows: WF } : path === '/projects' ? { projects: [] } : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'build it' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
    const chips = screen.getAllByTestId('launch-wizard-seat');
    const pressed = Object.fromEntries(chips.map((c) => [c.dataset.key, c.getAttribute('aria-pressed')]));
    expect(pressed).toEqual({ claude: 'true', codex: 'true', copilot: 'false', pi: 'false' });
    expect(chips.filter((c) => c.dataset.unusable === 'true').map((c) => c.dataset.key)).toEqual(['copilot', 'pi']);
    const note = screen.getByTestId('launch-wizard-unusable-note');
    expect(note).toHaveTextContent('copilot (out of quota — back by');
    expect(note).toHaveTextContent('pi (signed out)');
    // Each greyed helper's Sign in opens its own sign-in modal over the wizard (operator 2026-10-27: it
    // used to close the wizard and open General settings); closing it leaves the wizard where it was.
    const signIns = screen.getAllByTestId('launch-wizard-signin');
    expect(signIns.map((b) => b.dataset.key)).toEqual(['copilot', 'pi']);
    fireEvent.click(signIns[1]!);
    expect((await screen.findByTestId('agents-modal')).dataset.agent).toBe('pi');
    expect(screen.getByTestId('launch-wizard-unusable-note')).toBeTruthy();
    fireEvent.click(screen.getByTestId('agents-modal-close'));
    await waitFor(() => expect(screen.queryByTestId('agents-modal')).toBeNull());
    expect(useLaunchWizard.getState().open).toBe(true);
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    const sent = JSON.parse(String(posts.find((p) => p.path === '/runs')!.body.clisJson)) as Array<{ key: string }>;
    expect(sent.map((x) => x.key)).toEqual(['claude', 'codex']);
    // The operator may still choose one: a tick is an explicit pick.
    act(() => { useLaunchSeats.getState().toggle('copilot', true); });
    expect(useLaunchSeats.getState().picked).toContain('copilot');
  });
});

describe('Draft epics — a launch-wizard job (operator 2026-10-12: the Product page retired)', () => {
  const REQS = {
    projectId: 'shop', offset: 0, limit: 50, totals: { repos: 1, ok: 1, absent: 0, errors: 0, dangling: 0, total: 2, corpus: 2 },
    rows: [{ repo: { id: 'r-api', name: 'shop-api' }, state: 'ok', total: 2, corpus: 2, orphanedOverrides: 0, items: [
      { key: 'k1', domain: 'billing', reqId: 'REQ-1', title: 'Refund rule 1', category: 'functional', statement: 's', status: 'draft', risk: false, riskSource: null, edited: false },
      { key: 'k2', domain: 'billing', reqId: 'REQ-2', title: 'Refund rule 2', category: 'functional', statement: 's', status: 'draft', risk: false, riskSource: null, edited: false },
    ] }],
  };
  function wireDraft(): void {
    posts = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
        return Promise.resolve(new Response(JSON.stringify({ runId: 'r-draft', requirements: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      const body = path === '/projects' ? { projects: [{ id: 'shop', name: 'Shop', description: null, status: 'active', scope: 'project:shop', created_at: 1, updated_at: 1 }] }
        : path === '/projects/shop/requirements' ? REQS : path === '/workflows' ? { workflows: WF } : path === '/roster' ? { roster: ROSTER } : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
  }

  it('is offered beside the daemon’s workflows, asks for the requirements, and launches crew’s compose run', async () => {
    wireDraft();
    const navigate = vi.fn();
    render(<LaunchWizard navigate={navigate} />);
    act(() => openLaunchWizard({ projectId: 'shop' }));
    fireEvent.click(await screen.findByTestId('launch-wizard-workflow-draft-epics'));
    expect(screen.getByTestId('launch-wizard-step')).toHaveAttribute('data-step', 'requirements');
    expect(screen.getByTestId('launch-wizard-next')).toBeDisabled();
    const picks = await screen.findAllByTestId('requirement-pick');
    fireEvent.click(picks[1]!);
    fireEvent.change(screen.getByTestId('launch-wizard-draft-instructions'), { target: { value: 'one epic per domain' } });
    expect(screen.getByTestId('launch-wizard-chosen')).toHaveTextContent('1 requirement chosen');
    next();
    expect(screen.getByTestId('launch-wizard-review')).toHaveTextContent('Refund rule 2');
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/s/run%3Ar-draft'));
    expect(posts).toEqual([{ path: '/projects/shop/product/compose', body: { requirements: [{ repoId: 'r-api', key: 'k2' }], instructions: 'one epic per domain' } }]);
  });

  it('opened from a project with picks already chosen, it starts on its requirements step with them', async () => {
    wireDraft();
    render(<LaunchWizard navigate={vi.fn()} />);
    act(() => openLaunchWizard({ workflowId: 'draft-epics', projectId: 'shop', requirements: [{ repoId: 'r-api', key: 'k1', title: 'Refund rule 1' }] }));
    expect(await screen.findByTestId('launch-wizard-requirements')).toBeInTheDocument();
    expect(screen.getByTestId('launch-wizard-chosen')).toHaveTextContent('1 requirement chosen');
    expect(screen.getByTestId('launch-wizard-next')).toBeEnabled();
    expect(useLaunchWizard.getState().draft?.requirements).toHaveLength(1);
  });

  it('instructions carried in longer than a draft takes block the launch, so the review is what is sent', async () => {
    wireDraft();
    render(<LaunchWizard navigate={vi.fn()} />);
    act(() => openLaunchWizard({ workflowId: 'draft-epics', projectId: 'shop', intent: 'x'.repeat(600), requirements: [{ repoId: 'r-api', key: 'k1', title: 'Refund rule 1' }] }));
    await screen.findByTestId('launch-wizard-requirements');
    expect(screen.getByTestId('launch-wizard-next')).toBeDisabled();
    expect(screen.getByTestId('launch-wizard-blocker')).toHaveTextContent('Shorten the instructions to 500 characters.');
    expect(posts).toEqual([]);
  });

  it('a refused draft keeps the choice and says crew’s words; nothing navigates', async () => {
    wireDraft();
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') return Promise.resolve(new Response(JSON.stringify({ error: 'requirement r-api/k1 is not in the project' }), { status: 400, headers: { 'content-type': 'application/json' } }));
      return Promise.resolve(new Response(JSON.stringify(path === '/projects/shop/requirements' ? REQS : {}), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    const navigate = vi.fn();
    render(<LaunchWizard navigate={navigate} />);
    act(() => openLaunchWizard({ workflowId: 'draft-epics', projectId: 'shop', requirements: [{ repoId: 'r-api', key: 'k1', title: 'Refund rule 1' }] }));
    await screen.findByTestId('launch-wizard-requirements');
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    expect(await screen.findByTestId('launch-wizard-error')).toBeInTheDocument();
    expect(useLaunchWizard.getState().draft?.requirements).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  // studio#1468: crew asks a person's Draft the stand-in choice (crew#1884). Its 409 is the card a job's Launch shows,
  // not an error, and each answer is carried out. The body is crew's own route output (the fixture's $comment).
  describe('a short roster: the stand-in choice (studio#1468)', () => {
    const CHOICE = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/compose-stand-in-choice.crew.json'), 'utf8')) as { status: number; body: Record<string, unknown> };
    let calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
    let composeAnswers: Array<{ status: number; body: unknown }> = [];
    function wireChoice(): void {
      calls = [];
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
        const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
        const method = init?.method ?? 'GET';
        const json = (status: number, body: unknown): Promise<Response> => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
        if (method !== 'GET') calls.push({ method, path, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
        if (method === 'POST' && path === '/projects/shop/product/compose') {
          const a = composeAnswers.shift() ?? { status: 202, body: { runId: 'r-draft', requirements: 1 } };
          return json(a.status, a.body);
        }
        if (method === 'PUT' && path === '/settings') return json(200, { settings: { standInReview: 'always' } });
        return json(200, path === '/projects/shop/requirements' ? REQS : path === '/roster' ? { roster: ROSTER } : {});
      }));
    }
    async function launchDraft(navigate: (p: string) => void): Promise<void> {
      render(<LaunchWizard navigate={navigate} />);
      act(() => openLaunchWizard({ workflowId: 'draft-epics', projectId: 'shop', requirements: [{ repoId: 'r-api', key: 'k1', title: 'Refund rule 1' }] }));
      await screen.findByTestId('launch-wizard-requirements');
      next();
      fireEvent.click(screen.getByTestId('launch-wizard-launch'));
      await screen.findByTestId('launch-wizard-standin');
    }
    const composes = () => calls.filter((c) => c.path === '/projects/shop/product/compose');
    beforeEach(() => { composeAnswers = [{ status: CHOICE.status, body: CHOICE.body }]; wireChoice(); });

    it('shows the card, not an error, and nothing navigates', async () => {
      const navigate = vi.fn();
      await launchDraft(navigate);
      expect(screen.queryByTestId('launch-wizard-error')).toBeNull();
      for (const id of ['job', 'always', 'sign_in', 'cancel']) expect(screen.getByTestId(`launch-wizard-standin-${id}`)).toBeInTheDocument();
      expect(navigate).not.toHaveBeenCalled();
      expect(composes()).toHaveLength(1);
    });

    it('"this job" sends the same draft again with crew\'s retryWith (standIns: true) and opens the run', async () => {
      const navigate = vi.fn();
      await launchDraft(navigate);
      fireEvent.click(screen.getByTestId('launch-wizard-standin-job'));
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/s/run%3Ar-draft'));
      expect(composes().map((c) => c.body)).toEqual([
        { requirements: [{ repoId: 'r-api', key: 'k1' }] },
        { requirements: [{ repoId: 'r-api', key: 'k1' }], standIns: true },
      ]);
    });

    it('"every job" saves the setting, then sends the draft with no standIns of its own', async () => {
      const navigate = vi.fn();
      await launchDraft(navigate);
      fireEvent.click(screen.getByTestId('launch-wizard-standin-always'));
      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/s/run%3Ar-draft'));
      expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /projects/shop/product/compose', 'PUT /settings', 'POST /projects/shop/product/compose']);
      expect(composes()[1]!.body).not.toHaveProperty('standIns');
    });

    it('Cancel closes the card and sends nothing more', async () => {
      const navigate = vi.fn();
      await launchDraft(navigate);
      fireEvent.click(screen.getByTestId('launch-wizard-standin-cancel'));
      expect(screen.queryByTestId('launch-wizard-standin')).toBeNull();
      expect(composes()).toHaveLength(1);
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});

describe('the Lead agent (DES-TEAMING-002 §8.1)', () => {
  async function toOptions(): Promise<void> {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'build an MCP server for the ledger' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
  }

  it('is not offered, and nothing is sent, on a daemon that does not take it', async () => {
    await toOptions();
    expect(screen.queryByTestId('launch-wizard-lead')).toBeNull();
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    expect(posts.find((p) => p.path === '/runs')!.body).not.toHaveProperty('primary');
  });

  it('defaults to Random (no primary sent), lists every helper on, and sends the one picked', async () => {
    useCapabilities.setState({ launchPrimary: true });
    await toOptions();
    const pick = screen.getByTestId('launch-wizard-lead') as HTMLSelectElement;
    expect(pick.value).toBe('');
    expect(screen.getByRole('combobox', { name: /^Lead helper/ })).toBe(pick);
    expect([...pick.options].map((o) => o.textContent)).toEqual(['Random', 'claude', 'codex', 'pi', 'copilot']);
    fireEvent.change(pick, { target: { value: 'codex' } });
    next();
    expect(screen.getByTestId('launch-wizard-review-lead').textContent).toContain('codex');
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    expect(posts.find((p) => p.path === '/runs')!.body).toMatchObject({ primary: 'codex' });
  });

  it('a signed-out helper is not offered as the lead', async () => {
    useCapabilities.setState({ launchPrimary: true });
    setCachedRoster([seat('claude'), { ...seat('codex'), signed_in: false } as RosterSeat, seat('pi')]);
    await toOptions();
    const pick = screen.getByTestId('launch-wizard-lead') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.value)).toEqual(['', 'claude', 'pi']);
  });

  it('studio#856: a reviewer-only helper joins the job but is not offered as the lead', async () => {
    useCapabilities.setState({ launchPrimary: true });
    const reviewer = { ...seat('codex'), auth: 'signed_in', council_eligible: true, work_eligible: false, work_ineligible_reason: 'seat not eligible for work' } as RosterSeat;
    setCachedRoster([seat('claude'), reviewer, seat('pi')]);
    await toOptions();
    const chips = screen.getAllByTestId('launch-wizard-seat');
    expect(Object.fromEntries(chips.map((c) => [c.dataset.key, c.getAttribute('aria-pressed')]))).toEqual({ claude: 'true', codex: 'true', pi: 'true' });
    expect(chips.filter((c) => c.dataset.unusable === 'true')).toEqual([]);
    const pick = screen.getByTestId('launch-wizard-lead') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.value)).toEqual(['', 'claude', 'pi']);
  });

  // studio#1311: a work-only helper (crew's roster: `enabled_for_council: false`, `work_eligible: true`, as
  // crew `seat-work-default.ts` leaves a custom council-off seat) is listed off; a reviewer-only chip says so in words.
  it('studio#1311: a work-only helper is listed off by default, sent only once turned on; a reviewer-only chip says "reviews only"', async () => {
    const worker = { ...seat('pi'), enabled_for_council: false, auth: 'signed_in', council_eligible: false, work_eligible: true } as RosterSeat;
    const reviewer = { ...seat('codex'), auth: 'signed_in', council_eligible: true, work_eligible: false, work_ineligible_reason: 'seat not eligible for work' } as RosterSeat;
    const roster = [seat('claude'), reviewer, worker];
    setCachedRoster(roster);
    await toOptions();
    const chips = screen.getAllByTestId('launch-wizard-seat');
    expect(Object.fromEntries(chips.map((c) => [c.dataset.key, c.getAttribute('aria-pressed')]))).toEqual({ claude: 'true', codex: 'true', pi: 'false' });
    const chip = (k: string): HTMLElement => chips.find((c) => c.dataset.key === k)!;
    expect(chip('codex')).toHaveTextContent('codex · reviews only');
    expect(chip('pi')).toHaveTextContent('pi · no council vote');
    expect(chip('claude').textContent).toBe('claude');
    expect(screen.getByTestId('launch-wizard-workonly-note')).toHaveTextContent('pi: takes work, casts no council vote; off unless you turn it on.');
    fireEvent.click(chip('pi'));
    expect(chip('pi').getAttribute('aria-pressed')).toBe('true');
    expect(useLaunchSeats.getState().picked).toContain('pi');
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    const sent = JSON.parse(String(posts.find((p) => p.path === '/runs')!.body.clisJson)) as Array<{ key: string }>;
    expect(sent.map((x) => x.key)).toEqual(['claude', 'codex', 'pi']);
  });

  it('studio#1311: untouched, or turned on and off again, the work-only helper is not sent (codex r1 on #1349)', async () => {
    const worker = { ...seat('pi'), enabled_for_council: false, auth: 'signed_in', council_eligible: false, work_eligible: true } as RosterSeat;
    setCachedRoster([seat('claude'), seat('codex'), worker]);
    await toOptions();
    const pi = (): HTMLElement => screen.getAllByTestId('launch-wizard-seat').find((c) => c.dataset.key === 'pi')!;
    fireEvent.click(pi());
    fireEvent.click(pi());
    expect(pi().getAttribute('aria-pressed')).toBe('false');
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    const sent = JSON.parse(String(posts.find((p) => p.path === '/runs')!.body.clisJson)) as Array<{ key: string }>;
    expect(sent.map((x) => x.key)).toEqual(['claude', 'codex']);
  });

  it('studio#1311: a work-only helper never touched is left out of the launch', async () => {
    setCachedRoster([seat('claude'), seat('codex'), { ...seat('pi'), enabled_for_council: false, work_eligible: true } as RosterSeat]);
    await toOptions();
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    const sent = JSON.parse(String(posts.find((p) => p.path === '/runs')!.body.clisJson)) as Array<{ key: string }>;
    expect(sent.map((x) => x.key)).toEqual(['claude', 'codex']);
  });

  it('studio#1311: a seat out of the council pool that the daemon does not seat for work is still not listed', async () => {
    setCachedRoster([seat('claude'), { ...seat('pi'), enabled_for_council: false } as RosterSeat, { ...seat('agy'), enabled_for_council: false, work_eligible: false } as RosterSeat]);
    await toOptions();
    expect(screen.getAllByTestId('launch-wizard-seat').map((c) => c.dataset.key)).toEqual(['claude']);
    expect(screen.queryByTestId('launch-wizard-workonly-note')).toBeNull();
  });

  it('studio#856: a job whose only helper reviews is refused, by name (codex r1)', async () => {
    useCapabilities.setState({ launchPrimary: true });
    setCachedRoster([{ ...seat('codex'), auth: 'signed_in', council_eligible: true, work_eligible: false } as RosterSeat]);
    await toOptions();
    expect(screen.getByTestId('launch-wizard-blocker')).toHaveTextContent('only reviews');
  });

  it('a lead whose helper is turned off reads as Random again', () => {
    expect(launchLead('codex', [seat('claude'), seat('pi')], true)).toBeNull();
    expect(launchLead('pi', [seat('claude'), seat('pi')], true)).toBe('pi');
    expect(launchLead('pi', [seat('claude'), seat('pi')], false)).toBeNull();
    const base = { workflowId: 'bug', intent: 'x', seats: [seat('claude')], repoRef: null, projectId: null, humanConfirm: undefined, deliver: null, autoDeliverGate: false, reducedAssurance: false, skipQeReason: null, chatId: null };
    expect(workflowLaunchBody({ ...base, primary: 'codex' })).not.toHaveProperty('primary');
    expect(workflowLaunchBody({ ...base, primary: 'claude' })).toMatchObject({ primary: 'claude' });
  });
});

describe('power mode in the New job form (DES-POWER-MODE §2)', () => {
  let settings: Record<string, unknown> = {};
  /** The workflows this daemon resolves to a preset; any other is a registered def crew plans the legacy way. */
  let presets = new Set(['mcp-server']);
  /** `POST /runs/preview`, answered by crew's rule (crew `core/launch-posture.ts`, the route's shape at
   *  `api/routes.ts` `${V}/runs/preview`): power when wanted (the body's `power`, else Settings, on when unset) for a
   *  repo-scoped preset launch; else phased, with `powerNotice` when power was wanted. */
  function crewPreview(b: Record<string, unknown>): Record<string, unknown> {
    const wanted = typeof b['power'] === 'boolean' ? b['power'] : b['repoRef'] !== undefined && b['workflow'] !== undefined ? settings['powerModeDefault'] !== false : false;
    const runsPower = wanted && b['repoRef'] !== undefined && presets.has(String(b['workflow']));
    const deliver = b['deliver'] === 'pr' ? 'pr' : 'none';
    return {
      posture: {
        power: runsPower,
        ...(runsPower ? { humanConfirm: 'none' } : {}),
        deliver,
        autoDeliver: b['deliverGate'] === 'auto',
        ...(wanted && !runsPower ? { powerNotice: 'power mode runs a repo-scoped plan or preset launch; this launch runs phased' } : {}),
      },
    };
  }
  beforeEach(() => {
    settings = {};
    presets = new Set(['mcp-server']);
    // Capabilities read once (a first test's own /health read would reset powerMode under it).
    useCapabilities.setState({ loaded: true });
    const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/settings' && init?.method !== 'POST' && init?.method !== 'PUT' && init?.method !== 'PATCH') {
        return Promise.resolve(new Response(JSON.stringify({ settings }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      if (path === '/runs/preview' && init?.method === 'POST') {
        const b = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        posts.push({ path, body: b });
        return Promise.resolve(new Response(JSON.stringify(crewPreview(b)), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      return inner(url, init);
    }));
  });
  afterEach(() => { useCapabilities.setState({ powerMode: false }); });

  async function toOptions(): Promise<void> {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId: 'mcp-server' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'build an MCP server for the ledger' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
  }
  async function launched(): Promise<Record<string, unknown>> {
    // Launch waits for crew's posture answer (studio#1305).
    await waitFor(() => expect((screen.getByTestId('launch-wizard-launch') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    return posts.find((p) => p.path === '/runs')!.body;
  }

  it('is not offered, and `power` is never sent, on a daemon without capabilities.powerMode', async () => {
    await toOptions();
    expect(screen.queryByTestId('launch-wizard-power')).toBeNull();
    next();
    expect(await launched()).not.toHaveProperty('power');
  });

  it('is preset On from Settings (absent = on): the Ask me choice gives way to the one hand-off question; power: true is sent', async () => {
    useCapabilities.setState({ powerMode: true });
    await toOptions();
    const sw = screen.getByTestId('launch-wizard-power-toggle');
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('true'));
    expect(screen.queryByTestId('launch-wizard-gate')).toBeNull();
    expect(screen.getByTestId('launch-wizard-power-gates').textContent).toMatch(/once, at hand-off/);
    next();
    expect(screen.getByTestId('launch-wizard-review-power').textContent).toContain('On');
    expect(await launched()).toMatchObject({ power: true });
  });

  it('a job that never asks says what it does before it sends, as crew’s own switch has it', async () => {
    const read = vi.spyOn(governance, 'readAutoDelivery').mockResolvedValue('asks_unless_reviewed');
    useCapabilities.setState({ deliverGate: true });
    try {
      await toOptions();
      fireEvent.change(screen.getByTestId('launch-wizard-gate'), { target: { value: 'none' } });
      if (screen.getByTestId('launch-wizard-deliver-toggle').getAttribute('aria-checked') !== 'true') fireEvent.click(screen.getByTestId('launch-wizard-deliver-toggle'));
      await waitFor(() => expect(screen.getByTestId('launch-wizard-deliver')).toHaveTextContent('It pushes and opens the pull request. It asks you first, unless another agent has reviewed the work.'));
      next();
      expect(screen.getByTestId('launch-wizard-review')).toHaveTextContent('Never, except before sending work no other agent has reviewed');
    } finally {
      read.mockRestore();
      useCapabilities.setState({ deliverGate: false });
    }
  });

  it('is preset Off when Settings say "Power mode for new jobs: Off", and can be turned on for this job', async () => {
    settings = { powerModeDefault: false };
    useCapabilities.setState({ powerMode: true });
    await toOptions();
    const sw = screen.getByTestId('launch-wizard-power-toggle');
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByTestId('launch-wizard-gate')).toBeTruthy();
    fireEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await waitFor(() => expect(posts.some((p) => p.path === '/runs/preview' && p.body['power'] === true)).toBe(true));
    next();
    await waitFor(() => expect(screen.queryByTestId('launch-wizard-blocker')).toBeNull());
    expect(await launched()).toMatchObject({ power: true });
  });

  // studio#1305: crew runs a registered (non-preset) workflow phased. The switch, the gates and the review say what crew
  // will do, with crew's reason, and Launch sends power: false (never the On the form used to promise).
  it('a workflow crew runs phased reads Off with crew’s reason, keeps the Ask me choice, and launches phased', async () => {
    presets = new Set();
    useCapabilities.setState({ powerMode: true });
    await toOptions();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-notice').textContent).toMatch(/repo-scoped plan or preset launch/));
    expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('launch-wizard-gate')).toBeTruthy();
    expect(screen.queryByTestId('launch-wizard-power-gates')).toBeNull();
    next();
    expect(screen.getByTestId('launch-wizard-review-power').textContent).toMatch(/Off: phased \(power mode runs a repo-scoped plan or preset launch/);
    expect(screen.getByTestId('launch-wizard-review').textContent).not.toMatch(/At hand-off/);
    const body = await launched();
    expect(body).toMatchObject({ power: false, humanConfirm: expect.any(String) });
    // The preview asked about exactly the posture fields of the body Launch sent (and no power: the person chose none).
    expect(posts.filter((p) => p.path === '/runs/preview').at(-1)!.body).toEqual(postureFieldsOfBody(body as never));
  });

  it('Launch waits while crew is asked, and then sends power as crew answered', async () => {
    useCapabilities.setState({ powerMode: true });
    const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/runs/preview') return held.then(() => inner(url, init));
      return inner(url, init);
    }));
    await toOptions();
    next();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-blocker').textContent).toBe('Checking how this job will run…'));
    expect((screen.getByTestId('launch-wizard-launch') as HTMLButtonElement).disabled).toBe(true);
    release();
    expect(await launched()).toMatchObject({ power: true });
  });

  it('a preview that fails says so with Retry, and Launch runs phased', async () => {
    useCapabilities.setState({ powerMode: true });
    const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
    let fail = true;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/runs/preview' && fail) return Promise.resolve(new Response(JSON.stringify({ error: 'down' }), { status: 503, headers: { 'content-type': 'application/json' } }));
      return inner(url, init);
    }));
    await toOptions();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-unchecked').dataset['reason']).toBe('failed'));
    expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('false');
    fail = false;
    fireEvent.click(screen.getByTestId('launch-wizard-power-retry'));
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('true'));
    expect(screen.queryByTestId('launch-wizard-power-unchecked')).toBeNull();
  });

  // codex r2: while crew is asked about the person's On, the form promises nothing about the run.
  it('an On still being checked says so, and crew’s phased answer then reads Off with its reason', async () => {
    presets = new Set();
    useCapabilities.setState({ powerMode: true });
    await toOptions();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-notice')).toBeTruthy());
    const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/runs/preview') return held.then(() => inner(url, init));
      return inner(url, init);
    }));
    fireEvent.click(screen.getByTestId('launch-wizard-power-toggle'));
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power').textContent).toContain('Power mode: checking…'));
    expect(screen.getByTestId('launch-wizard-power-note').textContent).toMatch(/^Checking with Studio’s service/);
    expect(screen.getByTestId('launch-wizard-power').textContent).not.toMatch(/One orchestrator/);
    expect(screen.queryByTestId('launch-wizard-power-gates')).toBeNull();
    release();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('false'));
    expect(screen.getByTestId('launch-wizard-power').textContent).toContain('Power mode: Off');
    expect(screen.getByTestId('launch-wizard-power-notice').textContent).toMatch(/repo-scoped plan or preset launch/);
  });

  it('a failed preview launches phased, with the gate chosen here; so does an older daemon with no preview (404)', async () => {
    for (const status of [503, 404]) {
      cleanup();
      resetLaunchWizard();
      posts.length = 0;
      useCapabilities.setState({ powerMode: true });
      const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
        const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
        if (path === '/runs/preview') return Promise.resolve(new Response(JSON.stringify({ error: 'no' }), { status, headers: { 'content-type': 'application/json' } }));
        return inner(url, init);
      }));
      await toOptions();
      await waitFor(() => expect(screen.getByTestId('launch-wizard-power-unchecked').dataset['reason']).toBe(status === 404 ? 'unsupported' : 'failed'));
      // Turned on by the person, still no answer: the switch says Off, as Launch runs it (codex r1).
      fireEvent.click(screen.getByTestId('launch-wizard-power-toggle'));
      await waitFor(() => {
        expect(screen.getByTestId('launch-wizard-power-unchecked')).toBeTruthy();
        expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('false');
        expect(useLaunchWizard.getState().draft?.power).toBe(true);
      });
      expect(screen.getByTestId('launch-wizard-gate')).toBeTruthy();
      next();
      expect(await launched()).toMatchObject({ power: false, humanConfirm: expect.any(String) });
      vi.stubGlobal('fetch', inner);
    }
  });

  it('turned off for this job, it sends power: false and the gate posture again', async () => {
    useCapabilities.setState({ powerMode: true });
    await toOptions();
    await waitFor(() => expect(screen.getByTestId('launch-wizard-power-toggle').getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(screen.getByTestId('launch-wizard-power-toggle'));
    expect(screen.getByTestId('launch-wizard-gate')).toBeTruthy();
    next();
    expect(await launched()).toMatchObject({ power: false, humanConfirm: expect.any(String) });
  });

  it('workflowLaunchBody sends power only when chosen', () => {
    const base = { workflowId: 'bug', intent: 'x', seats: [seat('claude')], repoRef: null, projectId: null, humanConfirm: undefined, deliver: null, autoDeliverGate: false, reducedAssurance: false, skipQeReason: null, chatId: null };
    expect(workflowLaunchBody(base)).not.toHaveProperty('power');
    expect(workflowLaunchBody({ ...base, power: null })).not.toHaveProperty('power');
    expect(workflowLaunchBody({ ...base, power: false })).toMatchObject({ power: false });
  });
});


// studio#1239: `POST /runs` → 201 `assuranceNotice` (crew `core/assurance.ts` launchAssuranceNotice, the
// `single_cli_roster` words): the job started under full assurance and will wait for a judge. New job says crew's
// words before it goes to the job, and offers the relaunch in reduced assurance as an explicit, confirmed choice.
describe('studio#1239: New job shows crew’s assurance notice', () => {
  const NOTICE = {
    code: 'single_cli_roster',
    message: 'Every seat that can work (claude) runs the same CLI, so no other CLI can evaluate or judge this run\'s work. Under full assurance the engine refuses a review on its builder\'s seat and holds a gate that needs a judge, so if this run reviews or changes code it will wait at a gate for a distinct seat. Sign a second CLI in, or relaunch with "reducedAssurance": true to let it evaluate its own work, disclosed on every receipt.',
    seats: ['claude'],
    retryWith: { retryOf: 'r-new', reducedAssurance: true },
  };
  beforeEach(() => {
    const inner = (globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>);
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (path === '/runs' && init?.method === 'POST') {
        const b = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        posts.push({ path, body: b });
        const answer = b['retryOf'] !== undefined ? { runId: 'r-reduced' } : { runId: 'r-new', assuranceNotice: NOTICE };
        return Promise.resolve(new Response(JSON.stringify(answer), { status: 201, headers: { 'content-type': 'application/json' } }));
      }
      return inner(url, init);
    }));
  });
  beforeEach(() => { useCapabilities.setState({ chatIdOnLaunch: true }); });
  afterEach(() => { useCapabilities.setState({ reducedAssurance: false, chatIdOnLaunch: false }); });

  const nav = vi.fn();
  async function launchOnce(): Promise<void> {
    nav.mockReset();
    render(<Harness navigate={nav} />);
    // From a chat: the first launch binds to it (chatIdOnLaunch), so the relaunch's dropping it is observable.
    act(() => { openLaunchWizard({ workflowId: 'mcp-server', composerKey: 'chat-abc' }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'build an MCP server for the ledger' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await screen.findByTestId('launch-wizard-assurance');
  }

  it('says crew’s notice after the launch, and the relaunch is confirmed before it is sent with retryWith', async () => {
    useCapabilities.setState({ reducedAssurance: true });
    await launchOnce();
    expect(screen.getByTestId('launch-wizard-assurance-message').textContent).toBe(NOTICE.message);
    expect(useLaunchWizard.getState().open).toBe(true);
    fireEvent.click(screen.getByTestId('launch-wizard-assurance-reduced'));
    // Nothing more is sent until the person confirms.
    expect(posts.filter((p) => p.path === '/runs')).toHaveLength(1);
    expect(screen.getByTestId('launch-wizard-assurance-confirm').textContent).toMatch(/labelled “Reduced assurance”/);
    fireEvent.click(screen.getByTestId('launch-wizard-assurance-relaunch'));
    await waitFor(() => expect(posts.filter((p) => p.path === '/runs')).toHaveLength(2));
    const [first, again] = posts.filter((p) => p.path === '/runs');
    expect(first!.body['chatId']).toBe('chat-abc');
    const { chatId: _c, ...sameJob } = first!.body;
    void _c;
    expect(again!.body).toEqual({ ...sameJob, retryOf: 'r-new', reducedAssurance: true });
    await waitFor(() => expect(useLaunchWizard.getState().open).toBe(false));
    expect(nav).toHaveBeenCalledWith(sessionPath('run:r-reduced'));
  });

  it('Open the job goes to it and sends nothing more; a daemon without reduced assurance offers no relaunch', async () => {
    await launchOnce();
    expect(screen.queryByTestId('launch-wizard-assurance-reduced')).toBeNull();
    expect(nav).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('launch-wizard-assurance-open'));
    await waitFor(() => expect(useLaunchWizard.getState().open).toBe(false));
    expect(nav).toHaveBeenCalledWith('/?workspace=chat&conversation=chat-abc&job=r-new');
    expect(posts.filter((p) => p.path === '/runs')).toHaveLength(1);
  });

  // codex r2: the notice belongs to the job that drew it; another job opened over the dialog starts without it.
  it('another job opened over the notice starts fresh: no notice, no relaunch of the first job', async () => {
    useCapabilities.setState({ reducedAssurance: true });
    await launchOnce();
    act(() => { openLaunchWizard({ workflowId: 'other-wf', composerKey: 'desk' }); });
    await waitFor(() => expect(screen.queryByTestId('launch-wizard-assurance')).toBeNull());
    expect(screen.getByTestId('launch-wizard-step').dataset.step).not.toBe('launched');
    expect(posts.filter((p) => p.path === '/runs')).toHaveLength(1);
  });
});

// (wicked-core#1843 P3) One helper: a workflow that takes stand-ins never offers reduced assurance (crew asks the
// stand-in question instead); one that takes none (here the evals) still does.
describe('the reduced-assurance tick on one helper', () => {
  const ONE = [seat('claude')];
  const WF_EVALS = [...WF, { id: 'fix-bug', phases: [{ id: 'build', executes_code: true }] }, { id: 'run-evals', phases: [{ id: 'evals', executes_code: true }] }] as unknown as WorkflowDef[];
  beforeEach(() => {
    posts = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown> });
        return Promise.resolve(new Response(JSON.stringify({ runId: 'r-new' }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      // The capability is served too: the store re-reads /health, and a read without it would hide the tick everywhere.
      const body = path === '/roster' ? { roster: ONE } : path === '/repos' ? { repos: [REPO] } : path === '/workflows' ? { workflows: WF_EVALS } : path === '/projects' ? { projects: [] }
        : path === '/health' ? { status: 'ok', version: 'test', capabilities: { reducedAssurance: true } } : {};
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    clearCachedRoster();
    setCachedRoster(ONE);
    clearCachedWorkflows();
    setCachedWorkflows(WF_EVALS);
    useCapabilities.setState({ reducedAssurance: true });
  });
  afterEach(() => { useCapabilities.setState({ reducedAssurance: false }); });

  async function toOptions(workflowId: string): Promise<void> {
    render(<Harness />);
    act(() => { openLaunchWizard({ workflowId }); });
    fireEvent.change(await screen.findByTestId('launch-wizard-intent'), { target: { value: 'the ledger service' } });
    next();
    await waitFor(() => expect((screen.getByTestId('launch-wizard-repo') as HTMLSelectElement).value).toBe('repo-1'));
    next();
  }

  it('a workflow that takes stand-ins: not offered, and not sent', async () => {
    await toOptions('fix-bug');
    // The tick would show once the one-helper roster is drawn: wait for that seat, not for a timer (agy r1).
    expect(await screen.findAllByTestId('launch-wizard-seat')).toHaveLength(1);
    expect(useCapabilities.getState().reducedAssurance).toBe(true);
    expect(screen.queryByTestId('launch-wizard-reduced')).toBeNull();
    // A draft that already holds the tick (a resumed draft) still sends none for this job (agy r1: seed it, so "not
    // sent" is not vacuous).
    act(() => { useLaunchWizard.setState((st) => ({ draft: st.draft === null ? null : { ...st.draft, reduced: true } })); });
    expect(useLaunchWizard.getState().draft?.reduced).toBe(true);
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    expect(posts.find((p) => p.path === '/runs')!.body).not.toHaveProperty('reducedAssurance');
  });

  it('the evals (no stand-ins): offered, and sent once ticked', async () => {
    await toOptions('run-evals');
    fireEvent.click(await screen.findByTestId('launch-wizard-reduced-toggle'));
    next();
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    await waitFor(() => expect(posts.some((p) => p.path === '/runs')).toBe(true));
    expect(posts.find((p) => p.path === '/runs')!.body.reducedAssurance).toBe(true);
  });
});

describe('a job no agent can review (Crew 98)', () => {
  const WHY = "This work needs a review by another agent, and no other agent of this job can do it, so it did not start. Add another agent to the job, or sign one in, and start it again.\nGitHub Copilot can't review here: it is signed out. Sign it in under Agents.";
  const refuse = (body: object, status = 409) => {
    stubWire();
    const wired = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (init?.method === 'POST' && new URL(url, 'http://x').pathname.endsWith('/runs')
      ? Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) : wired(url, init))));
  };
  const launch = async () => {
    render(<LaunchWizard navigate={vi.fn()} />);
    act(() => openLaunchWizard({ workflowId: 'mcp-server', intent: 'build it', repoRef: 'repo-1' } as never));
    await screen.findByTestId('launch-wizard-next');
    for (let i = 0; i < 6 && screen.queryByTestId('launch-wizard-launch') === null; i += 1) { await waitFor(() => expect(screen.getByTestId('launch-wizard-next')).toBeEnabled()); next(); }
    await waitFor(() => expect(screen.getByTestId('launch-wizard-launch')).toBeEnabled());
    fireEvent.click(screen.getByTestId('launch-wizard-launch'));
    return screen.findByTestId('launch-wizard-error');
  };
  it.each(['review_required', 'no_usable_helper'])('%s: Crew\u2019s own text is the message, each reason on its line, and the choices are kept', async (code) => {
    refuse({ code, error: WHY, preflight: { benched: [{ seat: 'copilot', detail: 'RAW DETAIL' }] } });
    const box = await launch();
    const said = screen.getByTestId('launch-wizard-no-reviewer');
    expect(said.textContent).toBe(WHY);
    expect(said.style.whiteSpace).toBe('pre-line');
    expect(box.textContent).toContain('Your choices are kept, so you can change the agents and try again.');
    expect(box.textContent).not.toMatch(/daemon|Couldn\u2019t launch|RAW DETAIL/);
    expect(screen.queryByTestId('launch-wizard-error-detail')).toBeNull();
    expect(useLaunchWizard.getState()).toMatchObject({ open: true });
  });
  it.each([[409, { code: 'something_else', error: 'other words' }], [500, { code: 'review_required', error: 'other words' }], [400, { error: 'other words' }]] as const)('%i, anything else: as before, the text under technical details', async (status, body) => {
    refuse(body, status);
    const box = await launch();
    expect(box.textContent).toContain('Couldn\u2019t launch this. Your choices are kept, so you can try again.');
    expect(screen.getByTestId('launch-wizard-error-detail').textContent).toContain('other words');
    expect(screen.queryByTestId('launch-wizard-no-reviewer')).toBeNull();
  });
});
