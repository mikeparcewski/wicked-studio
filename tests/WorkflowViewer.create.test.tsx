/** The workflow page says what a workflow is, and offers the chat first and the builder second. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkflowViewer } from '../src/components/WorkflowViewer.js';
import { useCapabilities } from '../src/store/capabilities.js';

const seed = vi.hoisted(() => vi.fn());
const list = vi.hoisted(() => vi.fn());
vi.mock('../src/board/chatMoves.js', () => ({ seedNewChat: seed }));
vi.mock('../src/api/client.js', () => ({ api: { listWorkflows: list }, apiFetch: vi.fn() }));
vi.mock('../src/api/teamPlan.js', () => ({ teamPlanApi: {
  presets: vi.fn().mockResolvedValue({ presets: [] }), catalog: vi.fn().mockResolvedValue({ entries: [] }),
} }));

const original = useCapabilities.getState();
const ready = { loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true, chatWorkflows: ['workflow-author'] };
beforeEach(() => { seed.mockReset(); list.mockReset().mockResolvedValue({ workflows: [] }); useCapabilities.setState({ ...original, ...ready }); });
afterEach(() => { cleanup(); useCapabilities.setState(original, true); });

it('says what a workflow is, then offers the chat before the builder', async () => {
  render(<WorkflowViewer projectId="notes" />);
  expect(screen.getByText(/^A workflow is a list of steps for work you repeat/)).toBeInTheDocument();
  const hand = screen.getByRole('button', { name: 'Build by hand' });
  await waitFor(() => expect(hand).toBeEnabled());
  const chat = screen.getByRole('button', { name: 'Create in chat' });
  expect(chat).toHaveClass('wk-btn--primary');
  expect(hand).not.toHaveClass('wk-btn--primary');
  expect(chat.compareDocumentPosition(hand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(chat);
  // An unsent draft in this project: the command waits in the box.
  expect(seed.mock.calls).toEqual([['notes', '/workflow ']]);
  fireEvent.click(hand);
  expect(screen.getByRole('textbox', { name: 'Workflow name' })).toBeInTheDocument();
  expect(screen.queryByTestId('workflow-create')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByTestId('workflow-create')).toBeInTheDocument();
});

it('the chat stays open to use while the list is loading or cannot be read; the builder says why it waits', async () => {
  let fail!: (e: Error) => void;
  list.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
  render(<WorkflowViewer />);
  expect(screen.getByRole('button', { name: 'Create in chat' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Build by hand' })).toBeDisabled();
  expect(screen.getByText('Wait for workflows to load before building one.')).toBeInTheDocument();
  await act(async () => { fail(new Error('down')); });
  expect(await screen.findByText('Refresh workflows before building one.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create in chat' })).toBeEnabled();
});

it.each([
  ['cannot draft workflows', { chatWorkflows: [] }],
  ['cannot serve the chat', { chatList: false }],
])('a crew that %s gets the builder alone, and the page says why', async (_name, caps) => {
  useCapabilities.setState(caps);
  render(<WorkflowViewer />);
  const build = screen.getByRole('button', { name: 'New workflow' });
  await waitFor(() => expect(build).toBeEnabled());
  expect(build).toHaveClass('wk-btn--primary');
  expect(screen.queryByRole('button', { name: 'Create in chat' })).toBeNull();
  expect(screen.getByText(/not available with this version of crew/)).toBeInTheDocument();
});

it('claims nothing about crew before it has answered', () => {
  useCapabilities.setState({ loaded: false, chatWorkflows: [] });
  render(<WorkflowViewer />);
  expect(screen.queryByText(/version of crew/)).toBeNull();
});
