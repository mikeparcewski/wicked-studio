/** The Workflows page's library: the chat's tasks, the saved workflows and every workflow's steps, one search over each. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkflowViewer } from '../src/components/WorkflowViewer.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const seed = vi.hoisted(() => vi.fn());
const list = vi.hoisted(() => vi.fn());
const presets = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => vi.fn());
vi.mock('../src/board/chatMoves.js', () => ({ seedNewChat: seed }));
vi.mock('../src/api/client.js', () => ({ api: { listWorkflows: list }, apiFetch: read, WORKFLOW_CATALOG_PATH: '/workflows/catalog' }));
vi.mock('../src/api/teamPlan.js', () => ({ teamPlanApi: { presets, catalog: vi.fn().mockResolvedValue({ entries: [] }) } }));

const original = useCapabilities.getState();
const phase = { id: 'plan', role: 'creator', gate: 'auto' };
const WORKFLOWS = [{ id: 'feature', phases: [phase, { ...phase, id: 'build' }] }, { id: 'night-watch', phases: [phase], is_system: true }];
const MINE = { name: 'weekly-brief', created_by: 'human-1', steps: [{ id: 'read', catalog: 'understand' }] };
const tab = (name: string) => screen.getByRole('tab', { name });
const choices = () => screen.queryAllByTestId('workflow-choice').map((b) => b.firstElementChild!.textContent);
const details = () => within(screen.getByTestId('workflow-details'));

beforeEach(() => {
  resetCatalogV2();
  seed.mockReset();
  list.mockReset().mockResolvedValue({ workflows: WORKFLOWS });
  presets.mockReset().mockResolvedValue({ presets: [MINE] });
  read.mockReset().mockResolvedValue(catalog);
  useCapabilities.setState({ ...original, loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true, chatWorkflows: ['workflow-author'] });
});
afterEach(() => { cleanup(); useCapabilities.setState(original, true); });

describe('with a crew that serves the chat', () => {
  it('opens on the chat’s tasks, for this project, and a task opens as an unsent draft', async () => {
    render(<WorkflowViewer projectId="notes" />);
    await waitFor(() => expect(choices().length).toBeGreaterThan(3));
    expect(tab('In chat')).toHaveAttribute('aria-selected', 'true');
    expect(String(read.mock.calls[0]![0])).toContain('projectId=notes');
    const all = choices().length;
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search workflows' }), { target: { value: '/bug' } });
    expect(choices().length).toBeLessThan(all);
    fireEvent.click(details().getByRole('button', { name: 'Open in chat' }));
    expect(seed).toHaveBeenCalledTimes(1);
    expect(seed.mock.calls[0]![0]).toBe('notes');
    expect(seed.mock.calls[0]![1]).toMatch(/^\/bug\b.* $/u);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like this' } });
    expect(screen.getByText('0 results')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(choices()).toHaveLength(all);
  });

  it('Saved holds the person’s own, to open, edit or copy; All steps holds every one', async () => {
    render(<WorkflowViewer />);
    await waitFor(() => expect(choices().length).toBeGreaterThan(3));
    fireEvent.click(tab('Saved'));
    expect(choices()).toEqual(['Weekly brief']);
    fireEvent.click(details().getByRole('button', { name: 'Open in chat' }));
    expect(seed.mock.calls).toEqual([[null, '/use weekly-brief ']]);
    fireEvent.click(tab('All steps'));
    expect(choices()).toEqual(expect.arrayContaining(['Feature', 'Night watch', 'Weekly brief']));
    fireEvent.click(screen.getByRole('button', { name: 'Night watch' }));
    expect(screen.getByRole('heading', { name: 'Steps in Night watch' })).toBeInTheDocument();
    // One Studio runs in the background is not offered to start.
    expect(details().queryByRole('button', { name: 'Open in chat' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Night watch' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Edit', 'Duplicate']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(screen.getByRole('textbox', { name: 'Workflow name' })).toHaveValue('night-watch-copy');
  });

  it('a list of tasks that cannot be read says so, can be read again, and leaves the steps', async () => {
    read.mockRejectedValue(new Error('down'));
    render(<WorkflowViewer />);
    expect(await screen.findByText(/Couldn’t load the tasks/)).toBeInTheDocument();
    fireEvent.click(tab('All steps'));
    expect(choices()).toContain('Feature');
    fireEvent.click(tab('In chat'));
    read.mockResolvedValue(catalog);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(choices().length).toBeGreaterThan(3));
  });

  it('nothing saved is said; saved ones that could not be read are not called none', async () => {
    presets.mockResolvedValue({ presets: [] });
    const view = render(<WorkflowViewer />);
    await waitFor(() => expect(choices().length).toBeGreaterThan(3));
    fireEvent.click(tab('Saved'));
    expect(screen.getByText('No saved workflows yet.')).toBeInTheDocument();
    view.unmount();
    presets.mockRejectedValue(new Error('down'));
    render(<WorkflowViewer />);
    await screen.findByText(/Saved presets could not be read/);
    fireEvent.click(tab('Saved'));
    expect(screen.queryByText('No saved workflows yet.')).toBeNull();
  });
});

it('a crew without the chat has every workflow’s steps, no tabs and nothing that opens a chat', async () => {
  useCapabilities.setState({ chatList: false });
  render(<WorkflowViewer />);
  await waitFor(() => expect(choices()).toContain('Feature'));
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open in chat' })).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
