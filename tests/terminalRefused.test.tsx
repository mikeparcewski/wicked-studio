import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

/**
 * Crew says in `GET /health` whether the person asking may open a terminal (`terminal: { allowed, reason? }`). When it
 * says no, every shell studio offers is shown disabled with crew's reason, and none is asked for. A crew that does not
 * say changes nothing.
 */
vi.mock('../src/components/Terminal.js', () => ({ Terminal: () => <div data-testid="terminal-stub" /> }));

import * as client from '../src/api/client.js';
import { CommandPalette } from '../src/components/CommandPalette.js';
import { RightPanel } from '../src/components/RightPanel.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { makeUnit, makeView } from './factories.js';

const REASON = "a terminal runs programs on the daemon host as the daemon's user: only a human admin may open one (you are 'operator')";
const SHOWN = /^A terminal runs programs on the daemon host/;

async function crewSays(terminal?: unknown): Promise<void> {
  vi.spyOn(client.api, 'getHealth').mockResolvedValue({ status: 'ok', version: 'test', ping: 'ok', capabilities: {}, ...(terminal === undefined ? {} : { terminal }) } as never);
  useCapabilities.setState({ loaded: false });
  await useCapabilities.getState().load();
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(client.api, 'listRepos').mockResolvedValue({ repos: [] });
  vi.spyOn(client.api, 'getUnitOutput').mockResolvedValue({ output: 'text' } as never);
});
afterEach(() => { cleanup(); useCapabilities.setState({ loaded: true, terminalRefused: null }); });

const palette = (): { onClose: ReturnType<typeof vi.fn>; row: () => HTMLElement } => {
  const onClose = vi.fn();
  render(<CommandPalette open onClose={onClose} runs={[]} navigate={vi.fn()} runPath={(id) => `/runs/${id}`} projectId={null} />);
  fireEvent.change(screen.getByTestId('palette-input'), { target: { value: '> open terminal' } });
  return { onClose, row: () => screen.getAllByTestId('palette-row').find((r) => r.textContent?.includes('Open Terminal'))! };
};

describe('the answer in GET /health', () => {
  it.each([
    ['no field (an older crew)', undefined, null],
    ['allowed', { allowed: true }, null],
    ['a malformed answer', { allowed: 'no' }, null],
    ['refused with a reason', { allowed: false, reason: ` ${REASON} ` }, `A${REASON.slice(1)}`],
    ['refused with no reason', { allowed: false }, 'You can’t open a terminal on this server.'],
  ])('%s', async (_name, terminal, want) => {
    await crewSays(terminal);
    expect(useCapabilities.getState().terminalRefused).toBe(want);
  });

  it('a failed read refuses nothing', async () => {
    await crewSays({ allowed: false, reason: REASON });
    vi.spyOn(client.api, 'getHealth').mockRejectedValue(new Error('down'));
    useCapabilities.setState({ loaded: false });
    await useCapabilities.getState().load();
    expect(useCapabilities.getState().terminalRefused).toBeNull();
  });
});

describe('Open Terminal in the command palette', () => {
  it('refused: the row is disabled, says why, and neither a click nor Enter opens anything', async () => {
    await crewSays({ allowed: false, reason: REASON });
    const { onClose, row } = palette();
    expect(row()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('palette-row-refused').textContent).toMatch(SHOWN);
    fireEvent.click(row());
    fireEvent.keyDown(screen.getByTestId('palette-input'), { key: 'Enter' });
    expect(screen.queryByTestId('terminal-stub')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([['an older crew', undefined], ['an allowed person', { allowed: true }]])('%s: it opens as before', async (_name, terminal) => {
    await crewSays(terminal);
    const { onClose, row } = palette();
    expect(row()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByTestId('palette-row-refused')).toBeNull();
    fireEvent.click(row());
    expect(screen.getByTestId('terminal-stub')).toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the operator shell in a run', () => {
  const done = makeView({ id: 'r1', status: 'completed' });
  const withOutput = { ...done, units: [makeUnit({ id: 'r1:u1', ord: 1, status: 'done' })] };
  const empty = { ...makeView({ id: 'r2', status: 'completed' }), units: [] };

  it('refused: the transcript still opens; its shell offer is disabled and says why', async () => {
    await crewSays({ allowed: false, reason: REASON });
    render(<RightPanel view={withOutput} />);
    fireEvent.click(screen.getByRole('button', { name: 'View this run\'s transcript' }));
    const shell = screen.getByTestId('term-open-shell');
    expect(shell).toBeDisabled();
    expect(screen.getByTestId('term-refused').textContent).toMatch(SHOWN);
    fireEvent.click(shell);
    expect(screen.queryByTestId('terminal-stub')).toBeNull();
  });

  it('refused, and the run has no output: the button is disabled with the reason', async () => {
    await crewSays({ allowed: false, reason: REASON });
    render(<RightPanel view={empty} />);
    const open = screen.getByRole('button', { name: 'Open terminal' });
    expect(open).toBeDisabled();
    expect(open.getAttribute('title')).toMatch(SHOWN);
    expect(open).toHaveAccessibleDescription(SHOWN);
  });

  it('an older crew: both open the shell as before', async () => {
    await crewSays();
    render(<RightPanel view={empty} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(screen.getByTestId('terminal-stub')).toBeInTheDocument();
    cleanup();
    render(<RightPanel view={withOutput} />);
    fireEvent.click(screen.getByRole('button', { name: 'View this run\'s transcript' }));
    fireEvent.click(screen.getByTestId('term-open-shell'));
    expect(screen.getByTestId('terminal-stub')).toBeInTheDocument();
  });
});
