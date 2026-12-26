/** The sidebar's recent activity on a crew that serves the chat: saved conversations with or without a job, and jobs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SessionView } from '../src/api/types.js';
import { SessionRail } from '../src/components/desk/SessionRail.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { makeView } from './factories.js';
import { openEveryHeading } from './sidebarOpen.js';

const shared = vi.hoisted(() => ({ runs: [] as unknown[] }));
vi.mock('../src/hooks/useBoardModel.js', () => ({
  useBoardModel: () => ({ items: [], unfiled: shared.runs, loading: false, error: null, failedAt: null }),
}));
const NOW = 1_789_000_300_000;
const RUNS: SessionView[] = [makeView({ id: 'job-1', status: 'completed', problem: 'A finished job', created_at: NOW / 1000 - 60 } as never)];

describe('Recent on a crew that serves the chat', () => {
  const DAY = 86_400_000;
  const saved = (id: string, title: string, daysAgo: number, over: Record<string, unknown> = {}) => {
    const at = new Date(NOW - daysAgo * DAY).toISOString();
    return { id, title, status: 'closed', startedOn: null, cli: null, messageCount: 2, attachmentCount: 0, createdAt: at, updatedAt: at, ...over };
  };
  const before = useCapabilities.getState();
  let answer: () => Promise<Response>;
  beforeEach(() => {
    localStorage.clear();
    shared.runs = [];
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    openEveryHeading();
    answer = async () => Response.json({ items: [saved('talk', 'Lantern question', 1), saved('open', 'Still talking', 2, { status: 'open' }), saved('old', 'Archive question', 12)], nextCursor: null });
    vi.stubGlobal('fetch', vi.fn((url: string) => (String(url).includes('/chats?') ? answer() : Promise.resolve(Response.json({}, { status: 404 })))));
    useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); useCapabilities.setState(before, true); vi.unstubAllGlobals(); });
  const titles = () => screen.queryAllByTestId('rail-session').map((row) => row.querySelector('.wk-rail-session-title')!.textContent);

  it('lists saved chats without a job from the last seven days, and opens them in the chat', async () => {
    const navigate = vi.fn();
    render(<SessionRail runs={[]} needRows={[]} navigate={navigate} pathname="/projects" />);
    await screen.findByText('Lantern question');
    expect(titles()).toEqual(['Lantern question', 'Still talking']);
    fireEvent.click(screen.getByText('Lantern question'));
    expect(navigate).toHaveBeenCalledWith('/?workspace=chat&conversation=talk');
    expect(screen.getByTestId('rail-all-jobs')).toHaveAttribute('href', '/jobs');
  });

  it('filters by keyword, state and time, says how many, and resets', async () => {
    render(<SessionRail runs={[]} needRows={[]} navigate={vi.fn()} pathname="/projects" />);
    await screen.findByText('Lantern question');
    const button = screen.getByRole('button', { name: 'Filter recent activity' });
    fireEvent.click(button);
    expect(screen.getByRole('radio', { name: '7 days' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '30 days' }));
    await waitFor(() => expect(titles()).toHaveLength(3));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by keyword' }), { target: { value: 'QUESTION' } });
    expect(titles()).toEqual(['Lantern question', 'Archive question']);
    fireEvent.click(screen.getByRole('radio', { name: 'Active' }));
    expect(titles()).toEqual([]);
    expect(screen.getByText('No matches.')).toBeVisible();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => expect(titles()).toEqual(['Lantern question', 'Still talking']));
  });

  it('says so when the history could not be read, and still lists the jobs', async () => {
    answer = async () => Response.json({ error: 'down' }, { status: 503 });
    shared.runs = RUNS;
    render(<SessionRail runs={RUNS} needRows={[]} navigate={vi.fn()} pathname="/projects" />);
    expect(await screen.findByText('Some chat history is unavailable.')).toBeVisible();
    expect(titles()).toEqual(['A finished job']);
  });
});
