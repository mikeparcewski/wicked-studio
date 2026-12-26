import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { resetChatFlow } from '../src/store/chatFlow.js';

vi.mock('../src/hooks/useEventStream.js', () => ({ useEventStream: () => undefined }));
vi.mock('../src/hooks/useRuns.js', () => {
  const state = { runs: [], loaded: true, error: null, refresh: () => undefined };
  return { useRuns: () => state };
});

beforeEach(() => {
  resetChatFlow();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No daemon in shell test')));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function shell(phone: boolean, path: string): Promise<HTMLElement> {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: phone && q.includes('767'), media: q,
    addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
  window.history.replaceState(null, '', path);
  await act(async () => { render(<App />); });
  return document.getElementById('main')!;
}

describe('the shell reserves the phone Ask bubble band', () => {
  it('marks main while the phone bubble is shown', async () => {
    const main = await shell(true, '/repos');
    expect(screen.getByTestId('ask-launcher')).toBeInTheDocument();
    expect(main).toHaveAttribute('data-ask-bubble', 'true');
  });

  it.each([
    ['desktop', false, '/repos'],
    ['session', true, '/s/chat-1'],
  ] as const)('%s leaves main unmarked with no bubble', async (_name, phone, path) => {
    const main = await shell(phone, path);
    expect(screen.queryByTestId('ask-launcher')).toBeNull();
    expect(main).not.toHaveAttribute('data-ask-bubble');
  });

  it('removes the reserved band once the chat it opens has a message box of its own', async () => {
    const main = await shell(true, '/repos');
    expect(main).toHaveAttribute('data-ask-bubble', 'true');
    await act(async () => { fireEvent.click(screen.getByTestId('ask-launcher')); });
    expect(window.location.search).toMatch(/^\?workspace=chat&draft=/);
    expect(screen.queryByTestId('ask-launcher')).toBeNull();
    expect(main).not.toHaveAttribute('data-ask-bubble');
  });
});
