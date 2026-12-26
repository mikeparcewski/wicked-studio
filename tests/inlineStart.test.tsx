import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
/**
 * ux-tonight (operator 2026-11-04 on :7721): "clicking on a workflow opens a modal rather than starting an inline chat,
 * needs to be removed and chat done inline"; "are apps showing as coming soon (in chat)"; "don't I see a way to onboard
 * a repo anymore".
 *
 *  - a `/` pick puts the card on the chat's composer (no modal, nothing sent); Enter starts it INTO this chat, stopped
 *    at its plan (`humanConfirm: before:1`, and `power: false` on a daemon with power mode, which has no plan gate);
 *  - what the start still needs (the words, a repository, a project) is asked on the composer, never in a form;
 *  - New job's card click starts it in a chat too (a new chat when none is in view);
 *  - Apps (crew's `{kind: 'app'}`) is a new app by chat; Add a repository (`{kind: 'repo'}`) opens the register form.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPowerDefault, useReviewPlan } from '../src/store/reviewPlan.js';
import type { RepoEntry, RosterSeat, WorkflowDef } from '../src/api/types.js';
import { catalogFromWire } from '../src/board/workflowCatalog.js';
import { LaunchWizard } from '../src/components/launch/LaunchWizard.js';
import { Composer } from '../src/components/session/Composer.js';
import { INLINE_START_LIMITS } from '../src/components/session/InlineStart.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetChatFlow, useChatFlow } from '../src/store/chatFlow.js';
import { addAboutChip, chipsOf, useComposerChips } from '../src/store/composerChips.js';
import { workflowChipFor } from '../src/store/inlineStart.js';
import { resetComposerSeats } from '../src/store/composerSeats.js';
import { openLaunchWizard, resetLaunchWizard, useLaunchWizard } from '../src/store/launchWizard.js';
import { resetPlanCatalog } from '../src/store/planCatalog.js';
import { useProjectsStore } from '../src/store/projects.js';
import { useProvenanceStore } from '../src/store/provenance.js';
import { clearRepoCache } from '../src/store/repoCache.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { useLaunchNotices } from '../src/store/launchNotices.js';
import { clearCachedWorkflows, setCachedWorkflows } from '../src/store/workflowCache.js';
import { resetWorkflowCatalog } from '../src/store/workflowCatalog.js';
import rig from './fixtures/workflowCatalog-rig.json';

const def = (id: string): WorkflowDef => ({ id, phases: [{ id: 'work', executes_code: true }] }) as unknown as WorkflowDef;
const SEATS = [
  { key: 'claude', display_name: 'Claude', binary: 'claude', enabled_for_council: true, signed_in: true },
  { key: 'codex', display_name: 'Codex', binary: 'codex', enabled_for_council: true, signed_in: true },
] as RosterSeat[];
const repo = (id: string): RepoEntry => ({ id, name: id, root_path: `/srv/${id}`, default_branch: 'main', registered_at: 0 }) as RepoEntry;
const PROJECT = { id: 'p1', name: 'Payments', description: null, status: 'active', scope: 'project:p1', created_at: 0, updated_at: 0 };

/** The rig's catalog as crew serves it after crew#1349: Apps a new app by chat, Add a repository a card. */
const entries = (rig as { entries: Array<Record<string, unknown>> }).entries
  .filter((e) => e['id'] !== 'apps-turn' && e['id'] !== 'apps-publish')
  .map((e) => (e['id'] === 'apps' ? { ...e, status: 'available', statusNote: null, launch: { kind: 'app' },
    inputs: [{ id: 'intent', label: 'What should the app show?', kind: 'text', required: true }, { id: 'project', label: 'Project', kind: 'project', required: true }] } : e));
const CATALOG = { ...rig, entries: [...entries, {
  ...entries.find((e) => e['id'] === 'start-chat')!, id: 'add-repo', title: 'Add a repository', launch: { kind: 'repo' }, needs: ['nothing'],
  inputs: [{ id: 'project', label: 'Project', kind: 'project', required: false }], delivers: 'none',
}] };

let repos: RepoEntry[] = [];
/** The presets the scope serves (a built-in `bug` preset makes the launch preview run), and what the preview says. */
let presets: unknown[] = [];
let preview: unknown = { steps: [] };
/** A health read that never answers (the capabilities stay unread). */
let holdHealth = false;
/** What `GET /health` answers: power mode on the daemon, or a failed read. */
let healthPower = true;
let healthFails = false;
let qeOverride = false;
let qeSetting = 'required';
/** `GET /settings`: the Power-mode default (operator ruling 2026-11-06). Off here = today's chat start. */
let powerModeDefault: boolean | undefined = false;
/** A `/settings` read that waits until released (the start's own read of the setting). */
let settingsGate: Promise<void> | null = null;
let read: string[] = [];
const gets = (): string[] => read;
let posts: Array<{ path: string; body: Record<string, unknown> }> = [];
/** `POST /runs` → 201: crew's answer (a full-assurance launch on a one-CLI roster adds `assuranceNotice`). */
let runsAnswer: Record<string, unknown> = { runId: 'run-new' };
/** (studio#1444) Answers for `POST /runs` before `runsAnswer`, in order: crew's 409 stand-in choice, as its route writes it. */
let runsFirst: Array<{ status: number; body: Record<string, unknown> }> = [];
/** What `GET /roster` answers (studio#1459 F1 swaps in the picked-one roster). */
let rosterWire: RosterSeat[] = SEATS;
function stubWire(): void {
  posts = [];
  read = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    const json = (body: unknown, status = 200): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    if (init?.method !== undefined && init.method !== 'GET') {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {};
      posts.push({ path, body });
      if (path === '/runs') { const f = runsFirst.shift(); return f !== undefined ? json(f.body, f.status) : json(runsAnswer, 201); }
      if (path === '/plans/preview') return json(preview);
      if (path === '/apps') return json({ app: { slug: String(body['slug']), name: 'x', projectId: body['projectId'], head: { version: 1 } } }, 201);
      if (/^\/apps\/[^/]+\/turns$/.test(path)) return json({ runId: 'turn-run', turnId: 't1' }, 202);
      return json({ ok: true });
    }
    read.push(path);
    if (path === '/settings' && settingsGate !== null) return settingsGate.then(() => json({ settings: powerModeDefault === undefined ? {} : { powerModeDefault } }));
    if (path === '/health' && holdHealth) return new Promise<Response>(() => {});
    if (path === '/health') return healthFails ? json({ error: 'down' }, 503) : json({ capabilities: { powerMode: healthPower, chatIdOnLaunch: true, qeAcceptanceOverride: qeOverride, qeAcceptance: qeSetting } });
    if (path === '/workflows/catalog') return json(CATALOG);
    return json(path === '/workflows' ? { workflows: ['bug', 'feature', 'domain-extraction', 'review-recent-work'].map(def) }
      : path === '/roster' ? { roster: rosterWire } : path === '/repos' ? { repos }
        : path === '/presets' ? { presets } : path === '/projects' ? { projects: [PROJECT] } : path === '/settings' ? { settings: powerModeDefault === undefined ? {} : { powerModeDefault } } : {});
  }));
}

function Harness({ navigate, composerKey = 'chat-1' }: { navigate: (p: string) => void; composerKey?: string }): React.ReactElement {
  const [text, setText] = useState('');
  return <Composer composerKey={composerKey} text={text} setText={setText} onSend={() => {}} placeholder="p" ariaLabel="a" variant="session" navigate={navigate} />;
}
const box = (): HTMLTextAreaElement => screen.getByTestId('session-composer-input') as HTMLTextAreaElement;
function type(text: string): void {
  fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });
  box().setSelectionRange(text.length, text.length);
  fireEvent.select(box());
}
const row = (entry: string): HTMLElement => document.querySelector<HTMLElement>(`[data-testid="composer-menu-item"][data-entry="${entry}"]`)!;
async function pick(entry: string, query: string): Promise<void> {
  type(`/${query}`);
  // Press the row in the same check that finds it: the menu can re-render between a waitFor that saw the row and a
  // separate press (CI: "Unable to fire a mousedown event"), and then the press found nothing.
  await waitFor(() => {
    const r = row(entry);
    expect(r).not.toBeNull();
    fireEvent.mouseDown(r);
  });
}
const enter = (): void => { fireEvent.keyDown(box(), { key: 'Enter' }); };
const wfChip = (key: string): { workflowId: string; entryId?: string } | undefined =>
  chipsOf(useComposerChips.getState(), key).find((c) => c.kind === 'workflow') as { workflowId: string; entryId?: string } | undefined;
const launches = (): Array<Record<string, unknown>> => posts.filter((p) => p.path === '/runs').map((p) => p.body);

beforeEach(() => {
  runsAnswer = { runId: 'run-new' };
  runsFirst = [];
  useLaunchNotices.setState({ bySession: {} });
  repos = [repo('svc')];
  presets = [];
  preview = { steps: [] };
  holdHealth = false;
  healthPower = true;
  healthFails = false;
  qeOverride = false;
  qeSetting = 'required';
  powerModeDefault = false;
  settingsGate = null;
  resetPowerDefault();
  useReviewPlan.setState({ on: false });
  try { window.localStorage.removeItem('studio.chatReviewPlan'); } catch { /* jsdom */ }
  stubWire();
  resetWorkflowCatalog();
  resetPlanCatalog();
  resetLaunchWizard();
  resetChatFlow();
  resetComposerSeats();
  clearRepoCache();
  rosterWire = SEATS;
  setCachedRoster(SEATS);
  setCachedWorkflows(['bug', 'feature', 'domain-extraction', 'review-recent-work'].map(def));
  useComposerChips.setState({ byComposer: {} });
  useSessionDrafts.setState({ drafts: {} });
  useProjectsStore.setState({ projects: [PROJECT] as never, loading: false, error: null });
  useCapabilities.setState({ loaded: true, chatIdOnLaunch: true, powerMode: true, runChatId: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCachedRoster();
  clearCachedWorkflows();
  useCapabilities.setState({ chatIdOnLaunch: false, powerMode: false });
});

describe('crew\'s two new launch kinds', () => {
  it('reads Apps (app) and Add a repository (repo) as kinds studio starts; an unknown kind stays unstarted', () => {
    const view = catalogFromWire({ ...CATALOG, entries: [...CATALOG.entries, { id: 'later', launch: { kind: 'teleport' }, status: 'available' }] })!;
    const by = (id: string) => view.entries.find((e) => e.id === id)!;
    expect([by('apps').launchKind, by('apps').status]).toEqual(['app', 'ready']);
    expect([by('add-repo').launchKind, by('add-repo').status]).toEqual(['repo', 'ready']);
    expect([by('later').launchKind, by('later').status]).toEqual(['none', 'unavailable']);
  });
});

describe('a / pick starts the work in this chat', () => {
  it('puts the card on the composer: no modal, nothing sent, the words kept, the box asks the card\'s question', async () => {
    render(<><Harness navigate={() => {}} /><LaunchWizard navigate={() => {}} /></>);
    await pick('bug', 'bug');
    expect(wfChip('chat-1')).toMatchObject({ workflowId: 'bug', entryId: 'bug' });
    expect(useLaunchWizard.getState().open).toBe(false);
    expect(screen.queryByTestId('launch-wizard')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('Enter starts Fix a bug in svc in this chat. It asks you to approve the plan before any step runs.'));
    expect(box().placeholder).not.toBe('p');
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(posts.filter((p) => p.path !== '/plan/preview')).toEqual([]);
  });

  it('Enter launches into this chat, held at its plan (before:1, power off): the plan gate still holds', async () => {
    const nav = vi.fn();
    render(<Harness navigate={nav} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    const body = launches()[0]!;
    expect(body).toMatchObject({ workflow: 'bug', problem: 'the charge never clears', repoRef: 'svc', chatId: 'chat-1', humanConfirm: 'before:1', power: false, deliver: 'pr' });
    expect(body['deliverGate']).toBeUndefined();
    expect(JSON.parse(String(body['clisJson'])).map((s: RosterSeat) => s.key)).toEqual(['claude', 'codex']);
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/?workspace=chat&conversation=chat-1&job=run-new'));
    expect(wfChip('chat-1')).toBeUndefined();
  });

  it('on a job page whose job is not read, a question waits, but a workflow starts and a question that names its project goes', async () => {
    const asked = vi.fn();
    function Unread(): React.ReactElement {
      const [text, setText] = useState('');
      return <Composer composerKey="chat-1" text={text} setText={setText} onSend={asked} questionBlocked placeholder="p" ariaLabel="a" variant="session" navigate={() => {}} />;
    }
    render(<Unread />);
    type('What changed here?');
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    enter();
    expect(asked).not.toHaveBeenCalled();
    expect(box()).toHaveValue('What changed here?');
    act(() => addAboutChip('chat-1', { kind: 'project', key: 'p:p1', label: 'Payments', projectId: 'p1' }));
    expect(screen.getByTestId('session-composer-send')).toBeEnabled();
    enter();
    expect(asked).toHaveBeenCalledWith('What changed here?', expect.objectContaining({ projectId: 'p1' }));
    act(() => useComposerChips.setState({ byComposer: {} }));
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    expect(screen.getByTestId('session-composer-send')).toBeEnabled();
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]).toMatchObject({ workflow: 'bug', problem: 'the charge never clears' });
  });

  it('studio#1239: crew\u2019s assuranceNotice is kept for the job\u2019s session (its chat and its run), with the body as sent', async () => {
    // crew routes.ts POST /runs (~:4367-4370) adds `assuranceNotice` (core/assurance.ts): code, message, seats, retryWith.
    const notice = { code: 'single_cli_roster', message: 'Every seat that can work (claude) runs the same CLI, so no other CLI can evaluate or judge this run\'s work.', seats: ['claude'], retryWith: { retryOf: 'run-new', reducedAssurance: true } };
    runsAnswer = { runId: 'run-new', assuranceNotice: notice };
    const nav = vi.fn();
    render(<Harness navigate={nav} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/?workspace=chat&conversation=chat-1&job=run-new'));
    const kept = useLaunchNotices.getState().bySession;
    expect(kept['chat-1']).toMatchObject({ runId: 'run-new', notice: { code: 'single_cli_roster', retryWith: { retryOf: 'run-new', reducedAssurance: true } } });
    expect(kept['chat-1']!.body).toEqual(launches()[0]);
    expect(kept['run:run-new']).toBe(kept['chat-1']);
  });

  it('without power mode on the daemon, the launch says nothing of power (an older schema) and still asks before step 1', async () => {
    healthPower = false;
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['power']).toBeUndefined();
    expect(launches()[0]!['humanConfirm']).toBe('before:1');
  });

  it('asks for a missing repository inline, as choices on the composer, and starts once one is picked', async () => {
    repos = [repo('svc'), repo('web')];
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getAllByTestId('composer-start-repo')).toHaveLength(2));
    expect(screen.getByTestId('composer-start-add-repo')).toHaveAttribute('href', '/repos/new');
    enter();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    fireEvent.click(screen.getAllByTestId('composer-start-repo')[1]!);
    expect(screen.queryByTestId('composer-start-repos')).toBeNull();
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['repoRef']).toBe('web');
  });

  it('asks for the words when the card needs them: Enter with an empty box starts nothing', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    expect(box().value).toBe('');
    enter();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
  });

  it('asks for a missing project inline when the card works within one (Map the domain)', async () => {
    useProjectsStore.setState({ projects: [PROJECT, { ...PROJECT, id: 'p2', name: 'Web' }] as never });
    render(<Harness navigate={() => {}} />);
    await pick('domain-extraction', 'map');
    type('billing');
    await waitFor(() => expect(screen.getAllByTestId('composer-start-project')).toHaveLength(2));
    enter();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
    fireEvent.click(screen.getAllByTestId('composer-start-project')[1]!);
    // That project's presets are read before the gate is placed (codex r1 P1).
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).not.toBeDisabled());
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['projectId']).toBe('p2');
  });

  it('/workflow-<key> typed whole puts that card on the composer with the rest of the line as its words', async () => {
    render(<><Harness navigate={() => {}} /><LaunchWizard navigate={() => {}} /></>);
    await waitFor(() => expect(gets()).toContain('/workflows/catalog'));
    type('/workflow-bug the charge never clears');
    enter();
    await waitFor(() => expect(wfChip('chat-1')).toMatchObject({ workflowId: 'bug' }));
    expect(box().value).toBe('the charge never clears');
    expect(useLaunchWizard.getState().open).toBe(false);
  });
});

describe('studio#1444: crew holds a start for want of helpers: the stand-in card, not a line of text', () => {
  // crew's own 409 body for a one-helper launch (its `preflightRefusal` writer, kept unedited by studio#1446).
  const CHOICE = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/stand-in-choice.learn-one-helper.crew.json'), 'utf8')) as { status: number; body: Record<string, unknown> };

  it('Enter shows the card; "this job" starts it again with crew\'s retryWith, opens the chat and clears the words', async () => {
    runsFirst = [CHOICE];
    // The retry lands as Enter's would: filed as started here, and crew's assuranceNotice kept with the body as sent.
    const notice = { code: 'single_cli_roster', message: 'm', seats: ['claude'], retryWith: { retryOf: 'run-new', reducedAssurance: true } };
    runsAnswer = { runId: 'run-new', assuranceNotice: notice };
    useProvenanceStore.setState({ launchedHere: {} });
    const nav = vi.fn();
    render(<Harness navigate={nav} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await screen.findByTestId('composer-start-standin');
    expect(screen.queryByTestId('composer-start-error')).toBeNull();
    expect(nav).not.toHaveBeenCalled();
    expect(box().value).toBe('the charge never clears');
    fireEvent.click(screen.getByTestId('composer-start-standin-job'));
    await waitFor(() => expect(launches()).toHaveLength(2));
    expect(launches()[1]).toEqual({ ...launches()[0], ...(CHOICE.body['retryWith'] as Record<string, unknown>) });
    await waitFor(() => expect(nav).toHaveBeenCalledWith('/?workspace=chat&conversation=chat-1&job=run-new'));
    expect(wfChip('chat-1')).toBeUndefined();
    expect(box().value).toBe('');
    expect(screen.queryByTestId('composer-start-standin')).toBeNull();
    expect(useProvenanceStore.getState().launchedHere['run-new']).toBe(true);
    const kept = useLaunchNotices.getState().bySession;
    expect(kept['chat-1']).toMatchObject({ runId: 'run-new', notice: { code: 'single_cli_roster' } });
    expect(kept['chat-1']!.body).toEqual(launches()[1]);
    expect(kept['run:run-new']).toBe(kept['chat-1']);
  });

  it('r1: another repository after the refusal is another job: the card retires and Enter starts the new one', async () => {
    repos = [repo('svc'), repo('web')];
    runsFirst = [CHOICE];
    function WithRun(): React.ReactElement {
      const [text, setText] = useState('');
      const run = { session: { id: 'r-1', status: 'completed', problem: 'p', repo_ref: 'svc' }, units: [] } as never;
      return <Composer composerKey="chat-1" text={text} setText={setText} onSend={() => {}} placeholder="p" ariaLabel="a" variant="session" navigate={() => {}} runs={[run]} />;
    }
    render(<WithRun />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await screen.findByTestId('composer-start-standin');
    fireEvent.click(screen.getByTestId('composer-start-repo-change'));
    await waitFor(() => expect(screen.queryByTestId('composer-start-standin')).toBeNull());
    fireEvent.click(screen.getAllByTestId('composer-start-repo').find((b) => b.dataset.repo === 'web')!);
    enter();
    await waitFor(() => expect(launches()).toHaveLength(2));
    expect(launches().map((b) => b['repoRef'])).toEqual(['svc', 'web']);
    expect(launches()[1]!['standIns']).toBeUndefined();
  });

  it('r1: a refusal that lands after another card replaced this one holds nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = globalThis.fetch;
    let sent = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/runs') || init?.method !== 'POST') return base(url, init);
      sent += 1;
      return gate.then(() => base(url, init));
    }));
    runsFirst = [CHOICE];
    render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(sent).toBe(1));
    // A New job card clicked into this chat while crew has not answered yet: the start row stays, for the new card.
    act(() => { addAboutChip('chat-1', workflowChipFor({ id: 'feature', title: 'Feature', launchId: 'feature' })); });
    await waitFor(() => expect(wfChip('chat-1')).toMatchObject({ workflowId: 'feature' }));
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toHaveLength(1);
    expect(screen.queryByTestId('composer-start-standin')).toBeNull();
  });

  it('r2: Review plan turned on after the refusal is another job: the card retires and Enter holds at the plan', async () => {
    powerModeDefault = true;
    runsFirst = [CHOICE];
    render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    const toggle = await screen.findByTestId('composer-start-review-plan-toggle');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    enter();
    await screen.findByTestId('composer-start-standin');
    expect(launches()[0]!['power']).toBe(true);
    fireEvent.click(screen.getByTestId('composer-start-review-plan-toggle'));
    await waitFor(() => expect(screen.queryByTestId('composer-start-standin')).toBeNull());
    enter();
    await waitFor(() => expect(launches()).toHaveLength(2));
    expect(launches()[1]).toMatchObject({ power: false, humanConfirm: 'before:1' });
  });

  it('r2: words changed while "this job" starts, and the start fails: the old job is not left on the card', async () => {
    let fail!: () => void;
    const gate = new Promise<void>((r) => { fail = r; });
    const base = globalThis.fetch;
    let sent = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/runs') || init?.method !== 'POST') return base(url, init);
      sent += 1;
      if (sent !== 2) return base(url, init);
      return gate.then(() => new Response(JSON.stringify({ error: 'busy' }), { status: 503, headers: { 'content-type': 'application/json' } }));
    }));
    runsFirst = [CHOICE];
    render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    fireEvent.click(await screen.findByTestId('composer-start-standin-job'));
    await waitFor(() => expect(sent).toBe(2));
    type('something else entirely');
    expect(screen.getByTestId('composer-start-standin')).toBeInTheDocument();
    await act(async () => { fail(); await new Promise((r) => setTimeout(r, 100)); });
    expect(screen.queryByTestId('composer-start-standin')).toBeNull();
    expect(box().value).toBe('something else entirely');
  });

  it('r2: a refusal that lands after the page moved to another chat with the same draft holds nothing there', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = globalThis.fetch;
    let sent = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/runs') || init?.method !== 'POST') return base(url, init);
      sent += 1;
      return gate.then(() => base(url, init));
    }));
    runsFirst = [CHOICE];
    const view = render(<Harness navigate={vi.fn()} composerKey="chat-1" />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(sent).toBe(1));
    // The session page is reused for chat B, whose composer holds the same workflow and words.
    act(() => { addAboutChip('chat-2', workflowChipFor({ id: 'bug', title: 'Bug', launchId: 'bug' })); });
    view.rerender(<Harness navigate={vi.fn()} composerKey="chat-2" />);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 100)); });
    expect(screen.queryByTestId('composer-start-standin')).toBeNull();
  });

  it('r2: the drawer\'s composer closes while "this job" starts: the job is still filed and its card spent', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = globalThis.fetch;
    let sent = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/runs') || init?.method !== 'POST') return base(url, init);
      sent += 1;
      return sent === 2 ? gate.then(() => base(url, init)) : base(url, init);
    }));
    runsFirst = [CHOICE];
    useProvenanceStore.setState({ launchedHere: {} });
    const view = render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    fireEvent.click(await screen.findByTestId('composer-start-standin-job'));
    await waitFor(() => expect(sent).toBe(2));
    view.unmount();
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 100)); });
    expect(useProvenanceStore.getState().launchedHere['run-new']).toBe(true);
    expect(wfChip('chat-1')).toBeUndefined();
  });

  it('r1: while a choice starts its job, the chat\'s other composer starts nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = globalThis.fetch;
    let sent = 0;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/runs') || init?.method !== 'POST') return base(url, init);
      sent += 1;
      // The stand-in retry (the second start) waits; any other answers at once.
      return sent === 2 ? gate.then(() => base(url, init)) : base(url, init);
    }));
    runsFirst = [CHOICE];
    // Two composers of one chat (its thread and its full-screen drawer): one key, so one workflow card on both.
    render(<><Harness navigate={vi.fn()} composerKey="chat-1" /><Harness navigate={vi.fn()} composerKey="chat-1" /></>);
    const [first, second] = screen.getAllByTestId('session-composer-input') as HTMLTextAreaElement[];
    const typeIn = (b: HTMLTextAreaElement, text: string): void => {
      fireEvent.change(b, { target: { value: text, selectionStart: text.length } });
      b.setSelectionRange(text.length, text.length);
      fireEvent.select(b);
    };
    typeIn(first!, '/bug');
    await waitFor(() => { const r = document.querySelector<HTMLElement>('[data-testid="composer-menu-item"][data-entry="bug"]'); expect(r).not.toBeNull(); fireEvent.mouseDown(r!); });
    typeIn(first!, 'the charge never clears');
    typeIn(second!, 'something else');
    await waitFor(() => expect(screen.getAllByTestId('composer-start-line')[0]).toHaveTextContent('in svc'));
    expect(screen.getAllByTestId('composer-start')).toHaveLength(2);
    fireEvent.keyDown(first!, { key: 'Enter' });
    fireEvent.click(await screen.findByTestId('composer-start-standin-job'));
    await waitFor(() => expect(sent).toBe(2));
    fireEvent.keyDown(second!, { key: 'Enter' });
    await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
    expect(sent).toBe(2);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 50)); });
  });

  it('Cancel closes the card and starts nothing; the words stay', async () => {
    runsFirst = [CHOICE];
    render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    fireEvent.click(await screen.findByTestId('composer-start-standin-cancel'));
    await waitFor(() => expect(screen.queryByTestId('composer-start-standin')).toBeNull());
    expect(launches()).toHaveLength(1);
    expect(box().value).toBe('the charge never clears');
  });
});

describe('studio#1459 F1 (round 2): a helper signed in but left out of this start is not called "not signed in"', () => {
  // studio#1445's writer's output: crew 0.18.22's preflightRefusal over the engine's preflight for a launch that picked
  // one helper (`preflight.signedIn` is the launch's own seats, `tr2-claude`).
  const PICKED_ONE = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/stand-in-choice-picked-one.crew.json'), 'utf8')) as { status: number; body: Record<string, unknown> };
  const seatOf = (key: string, display: string): RosterSeat =>
    ({ key, display_name: display, binary: key, enabled_for_council: true, health: { status: 'active', since: 'x' }, signed_in: true, auth: 'signed_in' }) as RosterSeat;
  const ROSTER = [seatOf('tr2-claude', 'Claude Code'), seatOf('codex', 'Codex')];
  const seatChip = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-testid="composer-seat"][data-key="${key}"]`)!;

  async function refusedWithCodexOff(): Promise<void> {
    rosterWire = ROSTER;
    setCachedRoster(ROSTER);
    runsFirst = [PICKED_ONE];
    render(<Harness navigate={vi.fn()} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    await waitFor(() => expect(seatChip('codex')).not.toBeNull());
    fireEvent.click(seatChip('codex'));
    await waitFor(() => expect(seatChip('codex')).toHaveAttribute('aria-pressed', 'false'));
    enter();
    await screen.findByTestId('composer-start-standin');
    expect((JSON.parse(String(launches()[0]!['clisJson'])) as Array<{ key: string }>).map((x) => x.key)).toEqual(['tr2-claude']);
  }

  it('the card says Claude Code is the one picked, names Codex as signed in but not picked, and offers to pick it', async () => {
    await refusedWithCodexOff();
    const card = screen.getByTestId('composer-start-standin');
    expect(card).toHaveTextContent('Only one helper is picked for this job');
    expect(card).toHaveTextContent('Only Claude Code is picked for this job.');
    expect(card).toHaveTextContent(/Codex (is|are) signed in but not picked/);
    expect(card).not.toHaveTextContent('tr2-claude');
    expect(card).not.toHaveTextContent(/only helper signed in/);
    expect(screen.queryByTestId('composer-start-standin-sign_in')).toBeNull();
    expect(screen.getByTestId('composer-start-standin-pick')).toBeInTheDocument();
  });

  it('"Pick another helper" closes the card and puts focus on the helpers row, at the helper left out', async () => {
    await refusedWithCodexOff();
    fireEvent.click(screen.getByTestId('composer-start-standin-pick'));
    await waitFor(() => expect(screen.queryByTestId('composer-start-standin')).toBeNull());
    expect(document.activeElement).toBe(seatChip('codex'));
    expect(launches()).toHaveLength(1);
  });

  it('MAIN-RED 8ed2e5c2: a box focus still waiting for its frame (the menu pick\'s) does not take focus back after the pick', async () => {
    // CI ordering made deterministic: the `/bug` pick asks for the box's focus on the next animation frame; on a busy
    // runner that frame can land after "Pick another helper" has put focus on the helpers row. Hold every frame until
    // after the pick, then run them.
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length; });
    try {
      await refusedWithCodexOff();
      fireEvent.click(screen.getByTestId('composer-start-standin-pick'));
      await waitFor(() => expect(screen.queryByTestId('composer-start-standin')).toBeNull());
      expect(frames.length).toBeGreaterThan(0);
      act(() => { for (const cb of frames.splice(0)) cb(performance.now()); });
      expect(document.activeElement).toBe(seatChip('codex'));
    } finally {
      raf.mockRestore();
    }
  });
});

describe('codex r1 on #982: the plan gate and the request are exactly what the row shows', () => {
  it('P1: a start reads what the daemon can do first; a failed read starts nothing (power could not be turned off)', async () => {
    healthFails = true;
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('did not say what it can do'));
    expect(launches()).toEqual([]);
    healthFails = false;
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['power']).toBe(false);
  });

  it('a card re-picked while the first start places its gate: the first start sends nothing, the new words stay', async () => {
    presets = [{ name: 'bug', scope: 'global', steps: [{ id: 'build', catalog: 'build' }], created_by: 'builtin', updated_at: 1 }];
    let release: (v: Response) => void = () => {};
    const slow = new Promise<Response>((r) => { release = r; });
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (String(url).includes('/plans/preview') && launches().length === 0 && !released ? slow : base(url, init))));
    let released = false;
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('old words');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    try {
      // Remove the card, re-pick it and say something else before the first start's preview answers.
      fireEvent.click(screen.getByTestId('composer-chip-remove'));
      await pick('bug', 'bug');
      type('new words');
    } finally {
      await act(async () => { released = true; release(new Response(JSON.stringify({ steps: [] }), { status: 200, headers: { 'content-type': 'application/json' } })); await new Promise((r) => setTimeout(r, 150)); });
    }
    expect(launches().map((b) => b['problem'])).not.toContain('old words');
    expect(box().value).toBe('new words');
    expect(wfChip('chat-1')).toMatchObject({ workflowId: 'bug' });
  });

  it('a New job card click into a chat that already holds a draft keeps that draft', async () => {
    useSessionDrafts.setState({ drafts: { 'chat-1': 'my unsent question' } });
    function Page(): React.ReactElement {
      const text = useSessionDrafts((st) => st.drafts['chat-1'] ?? '');
      return <><Composer composerKey="chat-1" text={text} setText={(t) => useSessionDrafts.getState().setDraft('chat-1', t)} onSend={() => {}} placeholder="p" ariaLabel="a" variant="session" navigate={() => {}} /><LaunchWizard navigate={() => {}} /></>;
    }
    render(<Page />);
    act(() => openLaunchWizard({ composerKey: 'chat-1' }));
    await waitFor(() => expect(screen.getByTestId('launch-catalog').dataset.source).toBe('catalog'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-testid="launch-catalog-results"] [data-job="bug"]')!);
    await waitFor(() => expect(wfChip('chat-1')).toMatchObject({ workflowId: 'bug' }));
    expect(useSessionDrafts.getState().drafts['chat-1']).toBe('my unsent question');
  });

  it('P1: a scoped preset holds before its first WORK step (before:2 past the scope step), off the preview', async () => {
    presets = [{ name: 'bug', scope: 'global', steps: [{ id: 'build', catalog: 'build' }], created_by: 'builtin', updated_at: 1 }];
    preview = { steps: [{ id: 'pa-scope', catalog: 'pa-scope' }, { id: 'build', catalog: 'build' }] };
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['humanConfirm']).toBe('before:2');
    expect(posts.some((p) => p.path === '/plans/preview')).toBe(true);
  });

  it('codex r3 P1: a failed presets read holds the start (fail closed) until a retry reads them', async () => {
    let presetsDown = true;
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (String(url).includes('/presets') && presetsDown
      ? Promise.resolve(new Response(JSON.stringify({ error: 'busy' }), { status: 503, headers: { 'content-type': 'application/json' } }))
      : base(url, init))));
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-retry')).toBeInTheDocument());
    enter();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
    presetsDown = false;
    presets = [{ name: 'bug', scope: 'global', steps: [{ id: 'build', catalog: 'build' }], created_by: 'builtin', updated_at: 1 }];
    preview = { steps: [{ id: 'pa-scope', catalog: 'pa-scope' }, { id: 'build', catalog: 'build' }] };
    fireEvent.click(screen.getByTestId('composer-start-retry'));
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).not.toBeDisabled());
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['humanConfirm']).toBe('before:2');
  });

  it('codex r3: a health read that never answers gives up, frees the start, and a retry in the same chat starts', async () => {
    INLINE_START_LIMITS.healthWaitMs = 300;
    try {
      holdHealth = true;
      render(<Harness navigate={() => {}} />);
      await pick('bug', 'bug');
      type('x');
      await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
      enter();
      await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('did not say what it can do'));
      expect(launches()).toEqual([]);
      holdHealth = false;
      enter();
      await waitFor(() => expect(launches()).toHaveLength(1));
    } finally {
      INLINE_START_LIMITS.healthWaitMs = 15_000;
    }
  });

  it('a signed-out helper is off on the row and not sent; turned on by hand, it is', async () => {
    setCachedRoster([...SEATS, { key: 'pi', display_name: 'Pi', binary: 'pi', enabled_for_council: true, signed_in: false } as RosterSeat]);
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    const pi = (): HTMLElement => screen.getAllByTestId('composer-seat').find((b) => b.dataset.key === 'pi')!;
    await waitFor(() => expect(pi().getAttribute('aria-pressed')).toBe('false'));
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(JSON.parse(String(launches()[0]!['clisJson'])).map((x: RosterSeat) => x.key)).toEqual(['claude', 'codex']);
  });

  it('a default repository (the only one, or the session\'s) can be changed inline', async () => {
    repos = [repo('svc'), repo('web')];
    function WithRun(): React.ReactElement {
      const [text, setText] = useState('');
      const run = { session: { id: 'r-1', status: 'completed', problem: 'p', repo_ref: 'svc' }, units: [] } as never;
      return <Composer composerKey="chat-1" text={text} setText={setText} onSend={() => {}} placeholder="p" ariaLabel="a" variant="session" navigate={() => {}} runs={[run]} />;
    }
    render(<WithRun />);
    await pick('bug', 'bug');
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    fireEvent.click(screen.getByTestId('composer-start-repo-change'));
    fireEvent.click(screen.getAllByTestId('composer-start-repo').find((b) => b.dataset.repo === 'web')!);
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['repoRef']).toBe('web');
  });

  it('Unfiled is not a project: Apps still asks which one', async () => {
    useProjectsStore.setState({ projects: [PROJECT, { ...PROJECT, id: 'p2', name: 'Web' }] as never });
    useComposerChips.setState({ byComposer: { 'chat-1': [{ kind: 'project', key: 'p:default', label: 'Unfiled', projectId: 'default' }] } });
    render(<Harness navigate={() => {}} />);
    await pick('apps', 'apps');
    type('Open tickets');
    await waitFor(() => expect(screen.getAllByTestId('composer-start-project')).toHaveLength(2));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
  });

  it('a card a catalog refresh retargets to another workflow is not started under the old chip', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    // The same card id now launches another workflow: the composer holds, naming no card.
    act(() => useComposerChips.setState({ byComposer: { 'chat-1': [{ kind: 'workflow', key: 'wf', label: 'Fix a bug', workflowId: 'bug-v2', entryId: 'bug' }] } }));
    await waitFor(() => expect(screen.getByTestId('composer-start').dataset.entry).toBe(''));
    enter();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
  });

  it('a card removed while its gate is being placed sends nothing', async () => {
    presets = [{ name: 'bug', scope: 'global', steps: [{ id: 'build', catalog: 'build' }], created_by: 'builtin', updated_at: 1 }];
    let release: (v: Response) => void = () => {};
    const slow = new Promise<Response>((r) => { release = r; });
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (String(url).includes('/plans/preview') ? slow : base(url, init))));
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    act(() => useComposerChips.setState({ byComposer: { 'chat-1': [] } }));
    await act(async () => { release(new Response(JSON.stringify({ steps: [] }), { status: 200, headers: { 'content-type': 'application/json' } })); await new Promise((r) => setTimeout(r, 100)); });
    expect(launches()).toEqual([]);
  });

  it('on a run\'s page the start is its own job (no chat id), and says so', async () => {
    render(<Harness navigate={() => {}} composerKey="run:r-9" />);
    await pick('bug', 'bug');
    type('x');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('as its own job'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['chatId']).toBeUndefined();
  });
});

describe('Apps and Add a repository from the / menu', () => {
  it('Apps is offered (not coming soon) and Enter makes a new app by chat, opening its page', async () => {
    const nav = vi.fn();
    render(<Harness navigate={nav} />);
    type('/apps');
    await waitFor(() => expect(row('apps')).not.toBeNull());
    expect(row('apps')).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.mouseDown(row('apps'));
    expect(wfChip('chat-1')).toMatchObject({ entryId: 'apps' });
    expect(screen.queryByTestId('composer-seats')).toBeNull();
    type('Open tickets by region');
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
    enter();
    await waitFor(() => expect(nav).toHaveBeenCalledTimes(1));
    expect(posts.map((p) => p.path)).toEqual(['/apps', expect.stringMatching(/^\/apps\/[^/]+\/turns$/)]);
    expect(posts[0]!.body['projectId']).toBe('p1');
    expect(nav.mock.calls[0]![0]).toMatch(/^\/apps\//);
    expect(launches()).toEqual([]);
  });

  it('Add a repository opens the register form in the project the pick is made in; nothing is sent', async () => {
    const nav = vi.fn();
    render(<Harness navigate={nav} />);
    await pick('add-repo', 'add');
    expect(nav).toHaveBeenCalledWith('/repos/new');
    expect(posts).toEqual([]);
  });
});

describe('New job\'s card click starts the work in a chat, not in the modal', () => {
  it('from the Desk: the modal closes and a new chat opens with the card on its composer and the words kept', async () => {
    render(<LaunchWizard navigate={() => {}} />);
    act(() => openLaunchWizard({ intent: 'the charge never clears', composerKey: 'desk' }));
    await waitFor(() => expect(screen.getByTestId('launch-catalog').dataset.source).toBe('catalog'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-testid="launch-catalog-results"] [data-job="bug"]')!);
    expect(useLaunchWizard.getState().open).toBe(false);
    const chatId = useChatFlow.getState().request?.chatId ?? '';
    expect(chatId).not.toBe('');
    expect(wfChip(chatId)).toMatchObject({ workflowId: 'bug', entryId: 'bug' });
    expect(useSessionDrafts.getState().drafts[chatId]).toBe('the charge never clears');
    expect(posts).toEqual([]);
  });

  it('Demo video keeps its own steps in New job (its form is not inline yet)', async () => {
    render(<LaunchWizard navigate={() => {}} />);
    act(() => openLaunchWizard({ composerKey: 'desk' }));
    await waitFor(() => expect(screen.getByTestId('launch-catalog').dataset.source).toBe('catalog'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-testid="launch-catalog-results"] [data-job="demo-video"]')!);
    expect(useLaunchWizard.getState().open).toBe(true);
    expect(screen.getByTestId('launch-wizard-step').dataset.step).toBe('demo');
  });
});


describe('a chat start follows the Power-mode default, with Review plan (operator ruling 2026-11-06)', () => {
  async function startBug(): Promise<void> {
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
  }

  it('default on, Review plan off: a power run (power: true), said before Enter', async () => {
    powerModeDefault = true;
    render(<Harness navigate={() => {}} />);
    await startBug();
    const toggle = await screen.findByTestId('composer-start-review-plan-toggle');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('composer-start-review-plan').textContent).toContain('Power run: no plan review.');
    expect(screen.getByTestId('composer-start-line').textContent).toContain('one power run');
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['power']).toBe(true);
  });

  it('default on, Review plan on: phased, held at its plan (power: false); the choice is remembered', async () => {
    powerModeDefault = undefined; // absent = on
    render(<Harness navigate={() => {}} />);
    await startBug();
    fireEvent.click(await screen.findByTestId('composer-start-review-plan-toggle'));
    expect(screen.getByTestId('composer-start-review-plan').textContent).toContain('You’ll review the plan first.');
    expect(window.localStorage.getItem('studio.chatReviewPlan')).toBe('true');
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]).toMatchObject({ power: false, humanConfirm: 'before:1' });
  });

  it('default off: no toggle, and exactly today’s body (power: false)', async () => {
    powerModeDefault = false;
    render(<Harness navigate={() => {}} />);
    await startBug();
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(screen.queryByTestId('composer-start-review-plan')).toBeNull();
    expect(launches()[0]).toMatchObject({ power: false, humanConfirm: 'before:1' });
  });

  it('an older daemon without power mode: no toggle and no power word, whatever the setting', async () => {
    powerModeDefault = true;
    healthPower = false;
    useCapabilities.setState({ powerMode: false });
    render(<Harness navigate={() => {}} />);
    await startBug();
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(screen.queryByTestId('composer-start-review-plan')).toBeNull();
    expect(launches()[0]!['power']).toBeUndefined();
  });
});


describe('Review plan: the setting the box showed is the one that starts (review fold)', () => {
  async function startBug(): Promise<void> {
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
  }

  it('a default turned on between the box and Enter starts nothing, and the box then offers Review plan', async () => {
    powerModeDefault = false;
    render(<Harness navigate={() => {}} />);
    await startBug();
    expect(screen.queryByTestId('composer-start-review-plan')).toBeNull();
    powerModeDefault = true;
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('Power mode for new jobs is on now'), { timeout: 10_000 });
    expect(launches()).toEqual([]);
    expect(await screen.findByTestId('composer-start-review-plan-toggle')).toBeTruthy();
  }, 20_000);

  it('a card removed while the start reads the setting launches nothing', async () => {
    powerModeDefault = true;
    render(<Harness navigate={() => {}} />);
    await startBug();
    await screen.findByTestId('composer-start-review-plan-toggle');
    let release: () => void = () => undefined;
    settingsGate = new Promise<void>((r) => { release = r; });
    enter();
    await waitFor(() => expect(gets().filter((g) => g === '/settings').length).toBeGreaterThan(1));
    act(() => { useComposerChips.setState({ byComposer: {} }); });
    await act(async () => { release(); await Promise.resolve(); });
    await new Promise((r) => setTimeout(r, 50));
    expect(launches()).toEqual([]);
  }, 20_000);
});

describe('Review plan: round 2 folds', () => {
  it('a start whose capability read was stale redraws with Review plan, and the next Enter is the person’s choice', async () => {
    powerModeDefault = true;
    useCapabilities.setState({ powerMode: false }); // the startup read missed power mode
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    expect(screen.queryByTestId('composer-start-review-plan')).toBeNull();
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('Power mode for new jobs is on now'), { timeout: 10_000 });
    expect(launches()).toEqual([]);
    await screen.findByTestId('composer-start-review-plan-toggle', {}, { timeout: 10_000 });
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1), { timeout: 10_000 });
    expect(launches()[0]!['power']).toBe(true);
  }, 30_000);

  it('the start checks the setting with its own request, made after the press', async () => {
    powerModeDefault = true;
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('the charge never clears');
    await screen.findByTestId('composer-start-review-plan-toggle', {}, { timeout: 10_000 });
    const before = gets().filter((g) => g === '/settings').length;
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1), { timeout: 10_000 });
    expect(gets().filter((g) => g === '/settings').length).toBeGreaterThan(before);
  }, 30_000);
});


describe('inline QE choices and project catalog (#990)', () => {
  async function qeBug(): Promise<void> {
    qeOverride = true;
    setCachedWorkflows([{ ...def('bug'), required_instruments: ['qe_acceptance'] }]);
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('fix the charge');
  }

  it('sends a QE skip with its reason as skipQeAcceptance', async () => {
    await qeBug();
    fireEvent.click(await screen.findByTestId('composer-start-qe-skip'));
    fireEvent.change(screen.getByTestId('composer-start-qe-skip-reason'), { target: { value: 'Covered by the release checks' } });
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['skipQeAcceptance']).toEqual({ reason: 'Covered by the release checks' });
    expect(launches()[0]).not.toHaveProperty('forceQeAcceptance');
  });

  it('forces QE acceptance on a QE-off daemon', async () => {
    qeSetting = 'off';
    await qeBug();
    fireEvent.click(await screen.findByTestId('composer-start-qe-off-force'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['forceQeAcceptance']).toBe(true);
    expect(launches()[0]).not.toHaveProperty('skipQeAcceptance');
  });

  it('blocks Enter when QE skip is ticked without a reason', async () => {
    await qeBug();
    fireEvent.click(await screen.findByTestId('composer-start-qe-skip'));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    enter();
    expect(screen.getByTestId('composer-start-error')).toHaveTextContent('Say why QE acceptance is skipped.');
    expect(launches()).toEqual([]);
  });

  async function pickProject(catalogAnswer: (url: URL) => Promise<Response>): Promise<void> {
    useProjectsStore.setState({ projects: [PROJECT, { ...PROJECT, id: 'p2', name: 'Web' }] as never });
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      const parsed = new URL(url, 'http://x');
      if (parsed.pathname.endsWith('/workflows/catalog')) return catalogAnswer(parsed);
      return base(url, init);
    }));
    render(<Harness navigate={() => {}} />);
    await pick('bug', 'bug');
    type('fix the charge');
    fireEvent.click(await screen.findByRole('button', { name: 'Web' }));
  }
  const projectCatalog = (unavailable = false): unknown => ({ ...CATALOG, entries: CATALOG.entries.map((e) => e['id'] === 'bug'
    ? { ...e, needs: ['repo', 'project'], inputs: [{ id: 'project', kind: 'project', required: true }],
      ...(unavailable ? { status: 'unavailable', statusNote: 'Connect Web first' } : {}) } : e) });
  const catalogJson = (body: unknown): Promise<Response> => Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));

  it('blocks a workflow unavailable in the project picked inline', async () => {
    await pickProject((url) => catalogJson(projectCatalog(url.searchParams.get('projectId') === 'p2')));
    await waitFor(() => expect(gets().filter((path) => path === '/presets').length).toBeGreaterThan(0));
    await act(async () => { await Promise.resolve(); });
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('Connect Web first'));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    expect(launches()).toEqual([]);
  });

  it('blocks a picked-project card retargeted to another workflow', async () => {
    await pickProject((url) => {
      const catalog = projectCatalog() as typeof CATALOG;
      return catalogJson(url.searchParams.get('projectId') === 'p2'
        ? { ...catalog, entries: catalog.entries.map((e) => e['id'] === 'bug'
          ? { ...e, launch: { kind: 'run', workflow: 'feature' } } : e) }
        : catalog);
    });
    await act(async () => { await Promise.resolve(); });
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('This workflow is not listed in Web.'));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    expect(launches()).toEqual([]);
  });

  it('retries a failed picked-project catalog through its named button', async () => {
    let failed = true;
    await pickProject((url) => url.searchParams.get('projectId') === 'p2' && failed
      ? Promise.resolve(new Response('{}', { status: 503 })) : catalogJson(projectCatalog()));
    const retry = await screen.findByTestId('composer-start-catalog-retry');
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    failed = false;
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId('composer-start-catalog-retry')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('session-composer-send')).toBeEnabled());
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]).toMatchObject({ workflow: 'bug', projectId: 'p2' });
  });

  it('uses the composer catalog without rereading it when its start row opens', async () => {
    render(<Harness navigate={() => {}} />);
    type('/bug');
    await waitFor(() => expect(row('bug')).not.toBeNull());
    const before = gets().filter((path) => path === '/workflows/catalog').length;
    fireEvent.mouseDown(row('bug'));
    await screen.findByTestId('composer-start-line');
    await act(async () => { await Promise.resolve(); });
    expect(gets().filter((path) => path === '/workflows/catalog')).toHaveLength(before);
  });

  it('holds Enter while the inline project catalog is loading', async () => {
    await pickProject((url) => url.searchParams.get('projectId') === 'p2' ? new Promise<Response>(() => {}) : catalogJson(projectCatalog()));
    enter();
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('Checking this workflow for Web…'));
    expect(screen.getByTestId('session-composer-send')).toBeDisabled();
    expect(launches()).toEqual([]);
  });
});

describe('studio#1399: the MCP server card’s “Also expose as a REST API” on the start row', () => {
  it('off by default with its one line; ticked, the intent carries the REST ask; another card never shows it', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('mcp-server', 'mcp');
    type('Wrap the weather API');
    const toggle = await screen.findByTestId('composer-start-rest-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveTextContent('Also expose as a REST API');
    expect(screen.getByTestId('composer-start-rest')).toHaveTextContent('Adds HTTP routes and an OpenAPI description, built from the same tools.');
    fireEvent.click(toggle);
    expect(screen.getByTestId('composer-start-rest-toggle')).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]).toMatchObject({
      workflow: 'mcp-server',
      problem: 'Wrap the weather API\n\nAlso expose the tools as a REST API (mcp-scaffold --rest): HTTP routes and an OpenAPI description built from the same tools.',
    });
  });

  it('unticked, the words go as typed; a bug card has no such option', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('mcp-server', 'mcp');
    type('Wrap the weather API');
    await screen.findByTestId('composer-start-rest-toggle');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(launches()[0]!['problem']).toBe('Wrap the weather API');
    cleanup();
    render(<Harness navigate={() => {}} composerKey="chat-2" />);
    await pick('bug', 'bug');
    await screen.findByTestId('composer-start-line');
    expect(screen.queryByTestId('composer-start-rest-toggle')).toBeNull();
  });

  it('a new pick of the same card in the same composer starts with the switch off (its own start)', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('mcp-server', 'mcp');
    fireEvent.click(await screen.findByTestId('composer-start-rest-toggle'));
    expect(screen.getByTestId('composer-start-rest-toggle')).toHaveAttribute('aria-checked', 'true');
    // A second pick replaces the chip on the composer (one at a time, a fresh key), the row staying mounted.
    const chip = chipsOf(useComposerChips.getState(), 'chat-1').find((c) => c.kind === 'workflow')!;
    act(() => { addAboutChip('chat-1', workflowChipFor({ id: 'mcp-server', title: 'Build an MCP server', launchId: 'mcp-server' })); });
    expect(chipsOf(useComposerChips.getState(), 'chat-1').find((c) => c.kind === 'workflow')?.key).not.toBe(chip.key);
    await waitFor(() => expect(screen.getByTestId('composer-start-rest-toggle')).toHaveAttribute('aria-checked', 'false'));
  });

  it('the switch changed while the start was being checked: nothing starts, and the next Enter sends what it shows', async () => {
    render(<Harness navigate={() => {}} />);
    await pick('mcp-server', 'mcp');
    type('Wrap the weather API');
    await waitFor(() => expect(screen.getByTestId('composer-start-line')).toHaveTextContent('in svc'));
    let release: () => void = () => undefined;
    settingsGate = new Promise<void>((r) => { release = r; });
    const before = gets().filter((g) => g === '/settings').length;
    enter();
    await waitFor(() => expect(gets().filter((g) => g === '/settings').length).toBeGreaterThan(before));
    fireEvent.click(screen.getByTestId('composer-start-rest-toggle'));
    await act(async () => { release(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByTestId('composer-start-error')).toHaveTextContent('This job changed while it was being checked.'));
    expect(launches()).toEqual([]);
    settingsGate = null;
    enter();
    await waitFor(() => expect(launches()).toHaveLength(1));
    expect(String(launches()[0]!['problem'])).toBe('Wrap the weather API\n\nAlso expose the tools as a REST API (mcp-scaffold --rest): HTTP routes and an OpenAPI description built from the same tools.');
  }, 20_000);
});

