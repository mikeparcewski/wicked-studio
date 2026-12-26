import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { api } from '../src/api/client.js';
import { ConnectionStatus } from '../src/components/ConnectionStatus.js';
import { useConnectionStore } from '../src/store/connection.js';
import { resetSystemStore, useSystemStore } from '../src/store/systemSnapshot.js';

function renderWithStatus(status: 'connecting' | 'connected' | 'disconnected') {
  useConnectionStore.setState({ status });
  return render(<ConnectionStatus />);
}

describe('ConnectionStatus — the lost-connection banner (crew#551)', () => {
  it('renders nothing while connecting or connected (the health rail pill owns those)', () => {
    for (const status of ['connecting', 'connected'] as const) {
      const { unmount } = renderWithStatus(status);
      expect(screen.queryByTestId('connection-status')).toBeNull();
      unmount();
    }
  });

  it('when disconnected: an alert that names the same one-line fix `wicked-crew status` prints (SC-S05)', () => {
    renderWithStatus('disconnected');
    const el = screen.getByTestId('connection-status');
    expect(el).toHaveAttribute('role', 'alert');
    expect(el).toHaveAttribute('aria-label', 'disconnected');
    const remedy = screen.getByTestId('connection-remedy').textContent ?? '';
    expect(remedy).toContain('wicked-crew serve');
    expect(remedy).toContain('wicked-crew serve --install-service');
    expect(remedy).toContain('wicked-crew status');
  });

  it('goes away when the socket reconnects', () => {
    renderWithStatus('disconnected');
    expect(screen.getByTestId('connection-status')).toBeInTheDocument();
    act(() => useConnectionStore.setState({ status: 'connected' }));
    expect(screen.queryByTestId('connection-status')).toBeNull();
  });
});

describe('ConnectionStatus: updates paused, or the service stopped', () => {
  const PAUSED = 'Live updates paused.';
  const banner = (): string => screen.getByTestId('connection-status').textContent ?? '';
  const tick = (ms: number): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    // The last read before the drop succeeded a moment ago: it says nothing about the service now.
    useSystemStore.setState({ healthAt: Date.now(), healthError: null });
  });
  afterEach(() => {
    act(() => useConnectionStore.setState({ status: 'connecting' }));
    resetSystemStore();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('a stopped service: the start command shows as soon as the socket drops, and stays', async () => {
    vi.spyOn(api, 'getHealth').mockRejectedValue(new Error('Failed to fetch'));
    renderWithStatus('disconnected');
    expect(screen.getByTestId('connection-remedy')).toHaveTextContent('wicked-crew serve');
    await tick(10_000);
    expect(screen.getByTestId('connection-remedy')).toHaveTextContent('wicked-crew serve');
    expect(banner()).not.toContain(PAUSED);
  });

  it('a service that answers after the drop: updates are paused; when it then stops, the start command is back', async () => {
    const health = vi.spyOn(api, 'getHealth').mockResolvedValue({ status: 'ok' } as never);
    renderWithStatus('disconnected');
    await tick(0);
    expect(banner()).toContain(PAUSED);
    health.mockRejectedValue(new Error('Failed to fetch'));
    await tick(3000);
    expect(banner()).not.toContain(PAUSED);
    expect(screen.getByTestId('connection-remedy')).toHaveTextContent('wicked-crew serve');
  });

  it('a service that hangs is not called running, and an earlier answer does not outlive a reconnect', async () => {
    const health = vi.spyOn(api, 'getHealth').mockResolvedValue({ status: 'ok' } as never);
    renderWithStatus('disconnected');
    await tick(0);
    expect(banner()).toContain(PAUSED);
    await act(async () => { useConnectionStore.setState({ status: 'connected' }); });
    health.mockReturnValue(new Promise(() => {}));
    await act(async () => { useConnectionStore.setState({ status: 'disconnected' }); });
    expect(banner()).not.toContain(PAUSED);
    await tick(10_000);
    expect(banner()).not.toContain(PAUSED);
  });
});
