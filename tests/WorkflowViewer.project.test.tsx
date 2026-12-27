/** Exercise the real client, viewer, draft store and chat parser against Crew's effective preset listing. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkflowDraftReview, WorkflowViewer } from '../src/components/WorkflowViewer.js';
import { chatCommandList, parseChatCommand } from '../src/board/slashCatalog.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { catalogV2Now, resetCatalogV2 } from '../src/store/catalogV2.js';
import { freshChat, takePendingSend, useChatFlow } from '../src/store/chatFlow.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { fakeDaemon, type FakeDaemon } from './learnFakeDaemon.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const caps = useCapabilities.getState();
const row = (name: string, id: string, scope = 'global') => ({
  name, scope, created_by: 'api', updated_at: 1, steps: [{ id, catalog: 'understand' }],
});
const shared = row('shared', 'everywhere');
const local = row('weekly-brief', 'local-check', 'project:notes');
const feature = row('feature', 'project-feature', 'project:notes');
const builtin = { ...row('feature', 'standard-feature'), created_by: 'builtin' };
const only = row('notes-only', 'read-notes', 'project:notes');
const globalRows = [row('weekly-brief', 'workspace-check'), builtin, shared];
const projectRows = [local, only, shared, feature];
const projectOf = (path: string) => new URL(path, 'https://fixture.invalid').searchParams.get('projectId');
const button = (name: string) => screen.getByRole('button', { name });
const choose = (name: string) => fireEvent.click(button(name));
const saved = async () => fireEvent.click(await screen.findByRole('tab', { name: 'Saved' }));
const action = (name: string, what = 'Edit') => {
  choose(name);
  choose('More actions for ' + name);
  fireEvent.click(screen.getByRole('menuitem', { name: what }));
};
let daemon: FakeDaemon;

beforeEach(() => {
  resetCatalogV2();
  useChatFlow.setState({ request: null, fresh: {} });
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState({ ...caps, loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  daemon = fakeDaemon();
  daemon.on('GET /catalog', { entries: [{ id: 'understand', executor: 'agent', role: 'creator' }] });
  daemon.on('GET /workflows', { workflows: [{ id: 'feature', phases: [{ id: 'registered' }] }] });
  daemon.on('GET /presets', (_, path) => ({ presets: projectOf(path) === 'notes' ? projectRows : globalRows }));
  daemon.on('GET /workflows/catalog', (_, path) => {
    const rows = projectOf(path) === 'notes' ? projectRows : globalRows;
    const cards = rows.filter((p) => p.created_by !== 'builtin').map((p) => ({
      ...catalog.cards.find((card) => card.id === 'feature'), category: 'yours', source: 'saved',
      command: null, title: p.name, aliases: [],
      id: p.name === 'feature' ? 'run:feature' : p.name, launch: { kind: 'run', workflow: p.name },
    }));
    const tasks = catalog.cards.map((c) => c.id === 'feature' && projectOf(path) === 'notes'
      ? { ...c, status: 'unavailable' } : c);
    return { ...catalog, cards: [...tasks, ...cards] };
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useCapabilities.setState(caps, true); });

it('keeps a weaker project version off the built-in command and opens its own saved card as an unsent draft', async () => {
  render(<WorkflowViewer projectId="notes" />);
  const search = await screen.findByRole('searchbox');
  fireEvent.change(search, { target: { value: '/feature' } });
  expect(screen.queryByText('/feature')).toBeNull();
  await saved();
  choose('Notes only');
  expect(screen.getByTestId('workflow-details')).toHaveTextContent('Step 1: read notes');
  choose('Feature');
  expect(screen.getByTestId('workflow-details')).toHaveTextContent('Step 1: project feature');
  choose('Open in chat');
  const chat = useChatFlow.getState().request!.chatId;
  const draft = useSessionDrafts.getState().drafts[chat]!;
  expect(freshChat(chat)?.projectId).toBe('notes');
  expect(takePendingSend(chat)).toBe(false);
  expect(draft).toBe('/use feature ');
  const load = await catalogV2Now('notes');
  expect(load.state === 'ready' && parseChatCommand(load.view, draft)).toMatchObject({ wireCard: 'run:feature', refused: null });
  const choices = load.state === 'ready' && chatCommandList(load.view, '/use notes', null);
  expect(choices && choices.open && choices.rows.map((c) => c.command)).toEqual(['/use notes-only']);
  fireEvent.click(screen.getByRole('tab', { name: 'All steps' }));
  expect(screen.getAllByRole('button', { name: 'Feature' })).toHaveLength(1);
  choose('Feature');
  expect(screen.getByTestId('workflow-details')).toHaveTextContent('Step 1: project feature');
  expect(daemon.calls.every((c) => c.method === 'GET')).toBe(true);
  expect(daemon.calls.filter((c) => c.path.startsWith('/presets')).map((c) => c.path)).toEqual(['/presets?projectId=notes']);
});

it.each([
  ['Edit', 'weekly-brief'],
  ['Duplicate', 'weekly-brief-copy'],
])('%s of project steps saves to this project and refreshes its listing', async (what, name) => {
  daemon.on('PUT /presets/' + name, { preset: { ...local, name } });
  render(<WorkflowViewer projectId="notes" />);
  await saved();
  action('Weekly brief', what);
  expect(screen.getByLabelText('Workflow name')).toHaveValue(name);
  const step = (screen.getByLabelText('Step name') as HTMLInputElement).value;
  const scope = screen.queryByText(/for this project only/);
  choose('Save preset');
  await screen.findByRole('tab', { name: 'Saved' });
  expect(daemon.sent('PUT /presets/' + name)).toEqual([{ steps: local.steps, projectId: 'notes' }]);
  expect(step).toBe('local-check');
  expect(scope).not.toBeNull();
  expect(daemon.calls.filter((c) => c.path.startsWith('/presets?')).map((c) => c.path)).toEqual([
    '/presets?projectId=notes', '/presets?projectId=notes',
  ]);
});

it('edits an inherited workflow in the workspace, without writing behind a project workflow', async () => {
  daemon.on('PUT /presets/shared', { preset: shared });
  render(<WorkflowViewer projectId="notes" />);
  await saved();
  action('Shared');
  expect(screen.getByText(/for the whole workspace/)).toBeVisible();
  const name = screen.getByLabelText('Workflow name');
  fireEvent.change(name, { target: { value: 'feature' } });
  expect(button('Save preset')).toBeDisabled();
  fireEvent.change(name, { target: { value: 'shared' } });
  choose('Save preset');
  await screen.findByRole('tab', { name: 'Saved' });
  expect(daemon.sent('PUT /presets/shared')).toEqual([{ steps: shared.steps }]);
  expect(daemon.sent('PUT /presets/feature')).toEqual([]);
});

it('keeps a failed read from carrying another project’s presets across a scope change', async () => {
  const view = render(<WorkflowViewer projectId="notes" />);
  await saved();
  expect(button('Notes only')).toBeVisible();
  daemon.on('GET /presets', () => { throw new Error('offline'); });
  view.rerender(<WorkflowViewer projectId="other" />);
  await screen.findByText(/Saved presets could not be read/);
  await saved();
  expect(screen.queryByRole('button', { name: 'Notes only' })).toBeNull();
  expect(screen.queryByTestId('workflow-use')).toBeNull();
  daemon.on('GET /presets', { presets: globalRows });
  view.rerender(<WorkflowViewer />);
  await saved();
  choose('Weekly brief');
  expect(screen.getByTestId('workflow-details')).toHaveTextContent('Step 1: workspace check');
  expect(daemon.calls.filter((c) => c.path.startsWith('/presets')).map((c) => c.path)).toEqual([
    '/presets?projectId=notes', '/presets?projectId=other', '/presets',
  ]);
});

it('checks names in this project before saving a chat draft to the workspace', async () => {
  const use = vi.fn();
  const draft = { name: only.name, summary: 'Review the notes', steps: only.steps };
  const next = row('fresh-notes', 'read-notes');
  daemon.on('PUT /presets/fresh-notes', { preset: next });
  render(<WorkflowDraftReview draft={draft} projectId="notes" onUse={use} />);
  choose('Review workflow');
  await screen.findByRole('dialog');
  expect(button('Save workflow')).toBeDisabled();
  expect(daemon.sent('PUT /presets/notes-only')).toEqual([]);
  fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: next.name } });
  choose('Save workflow');
  await waitFor(() => expect(button('Use workflow')).toBeEnabled());
  expect(daemon.sent('PUT /presets/fresh-notes')).toEqual([{ steps: next.steps }]);
  expect(use).not.toHaveBeenCalled();
  choose('Use workflow');
  expect(use.mock.calls).toEqual([['/use fresh-notes ']]);
});

it('the manual builder cannot create a workspace workflow hidden by a project-only name', async () => {
  useCapabilities.setState({ chatList: false });
  render(<WorkflowViewer projectId="notes" />);
  await waitFor(() => expect(button('New workflow')).toBeEnabled());
  choose('New workflow');
  fireEvent.change(screen.getByLabelText('Workflow name'), { target: { value: only.name } });
  expect(button('Save preset')).toBeDisabled();
  expect(screen.getByTestId('builder-save-blocker')).toHaveTextContent('This project already has a workflow');
  expect(daemon.calls.every((c) => c.method === 'GET')).toBe(true);
});

it('does not offer a workspace receipt in a project that uses another version of that workflow', async () => {
  const draft = { name: local.name, summary: 'Review the notes', steps: local.steps };
  const key = 'wicked:workflow-save:turn-1';
  localStorage.setItem(key, JSON.stringify({ name: local.name, at: 1 }));
  try {
    const view = render(<WorkflowDraftReview draft={draft} projectId={null} receipt="turn-1" />);
    await screen.findByRole('button', { name: 'Use workflow' });
    view.rerender(<WorkflowDraftReview draft={draft} projectId="notes" receipt="turn-1" />);
    await waitFor(() => expect(button('Review workflow')).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Use workflow' })).toBeNull();
    expect(daemon.calls.filter((c) => c.path.startsWith('/presets')).map((c) => c.path))
      .toEqual(['/presets', '/presets?projectId=notes']);
  } finally { localStorage.removeItem(key); }
});
