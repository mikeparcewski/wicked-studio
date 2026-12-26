/** An impact answer belongs to the symbol it was asked for: it never stands under the next one. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getRepoGraph = vi.fn();
const getBlastRadius = vi.fn();
vi.mock('../src/api/client.js', () => ({ api: { getRepoGraph, getBlastRadius, getRepoDomainGraph: vi.fn(), listRequirements: vi.fn() } }));
type Node = { id: string; name: string; kind: string; file: string; line: number };
vi.mock('../src/components/CytoGraph.js', () => ({
  CytoGraph: ({ nodes, onNodeSelect }: { nodes: Node[]; onNodeSelect: (n: Node) => void }) => (
    <div>{nodes.map((n) => <button key={n.id} data-testid={`pick-${n.name}`} onClick={() => onNodeSelect(n)}>{n.name}</button>)}</div>
  ),
}));
vi.mock('../src/components/HotspotsView.js', () => ({
  HotspotsView: ({ nodes, onSelect }: { nodes: Node[]; onSelect: (n: Node) => void }) => (
    <div>{nodes.map((n) => <button key={n.id} data-testid={`hot-${n.name}`} onClick={() => onSelect(n)}>{n.name}</button>)}</div>
  ),
}));

const { RepoGraphModal } = await import('../src/components/RepoGraphModal.js');

const node = (name: string): Node => ({ id: `id-${name}`, name, kind: 'function', file: 'src/week.ts', line: 1 });
const answer = (target: string, callers: string[]) => ({ target, dependents: callers.map((name) => ({ ...node(name), depth: 1 })), unresolved: 0 });
const repo = { id: 'hours', name: 'hours' } as never;

async function openOn(name: string): Promise<void> {
  render(<RepoGraphModal repo={repo} onClose={() => {}} />);
  fireEvent.click(await screen.findByTestId(`pick-${name}`));
}
const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Blast radius' }));
const IMPACT = /Blast radius: \d+ dependent/;

describe('the impact of one symbol never stands under another', () => {
  beforeEach(() => {
    getBlastRadius.mockReset();
    getRepoGraph.mockReset().mockResolvedValue({ graph: { nodes: [node('alpha'), node('beta')], edges: [], stats: { nodeCount: 2, edgeCount: 0, fileCount: 1 } } });
  });

  it('choosing a hotspot drops the impact of the symbol before it', async () => {
    getBlastRadius.mockResolvedValue(answer('alpha', ['caller']));
    await openOn('alpha');
    ask();
    await waitFor(() => expect(document.body).toHaveTextContent(IMPACT));
    fireEvent.click(screen.getByRole('button', { name: 'Hotspots' }));
    fireEvent.click(await screen.findByTestId('hot-beta'));
    expect(document.body).not.toHaveTextContent(IMPACT);
  });

  it.each(['answer', 'failure'])('a late %s for the symbol before it changes nothing, and the next answer counts', async (kind) => {
    let settle = (): void => {};
    getBlastRadius.mockImplementationOnce(() => new Promise((resolve, reject) => {
      settle = () => (kind === 'answer' ? resolve(answer('alpha', ['caller'])) : reject(new Error('no')));
    }));
    await openOn('alpha');
    ask();
    fireEvent.click(screen.getByTestId('pick-beta'));
    let second: (value: unknown) => void = () => {};
    getBlastRadius.mockImplementationOnce(() => new Promise((resolve) => { second = resolve; }));
    ask();
    await act(async () => { settle(); });
    expect(document.body).not.toHaveTextContent(IMPACT);
    expect(screen.getByRole('button', { name: 'Computing…' })).toBeDisabled();
    await act(async () => { second(answer('beta', ['one', 'two'])); });
    expect(document.body).toHaveTextContent(/Blast radius: 2 dependent/);
  });
});
