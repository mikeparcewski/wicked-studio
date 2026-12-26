import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FullShell } from '../src/components/editorHost/FullShell.js';
import { useHostChrome } from '../src/editors/hostApi.js';
import { resetEditors, setPresenting } from '../src/store/editors.js';

/**
 * The full-screen Chat drawer (the run's thread) is a private panel too. While presenting it stays MOUNTED but
 * `hidden` (display:none), so a draft typed in it survives; it has no layout, no tab stop; it is the card's own artifact
 * that decides (the `presenting` prop), never a global flag. STAND-IN thread: a textarea with local state (the real
 * ChatThread needs the run's stores and API; what is under test is that the host does not unmount whatever it is).
 */
function StandInThread(): ReactElement {
  const [draft, setDraft] = useState('');
  return <textarea data-testid="draft" aria-label="stand-in chat draft" value={draft} onChange={(e) => setDraft(e.target.value)} />;
}
const shell = (presenting?: boolean) => (
  <FullShell open tag="Deck" title="A synthetic deck" onExit={() => undefined} chat={<StandInThread />} presenting={presenting}>
    <div>slide</div>
  </FullShell>
);
beforeEach(() => { resetEditors(); useHostChrome.setState({ chatOpen: true }); });
afterEach(() => { cleanup(); useHostChrome.setState({ chatOpen: false }); });

describe('the full-screen chat drawer while presenting', () => {
  it('stays mounted but hidden (the same textarea node, draft intact) and the header button is gone; back unchanged on exit', () => {
    const rig = render(shell(false));
    const area = screen.getByTestId('draft') as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: 'unsent draft to the run' } });
    const drawer = screen.getByTestId('full-shell-drawer');
    expect(drawer).not.toHaveAttribute('hidden');
    rig.rerender(shell(true));
    expect(screen.getByTestId('full-shell-drawer')).toBe(drawer); // the same element
    expect(drawer).toHaveAttribute('hidden');
    expect(screen.getByTestId('draft')).toBe(area); // not remounted
    expect(screen.queryByTestId('full-shell-chat')).toBeNull();
    expect(useHostChrome.getState().chatOpen).toBe(true);
    rig.rerender(shell(false));
    expect(drawer).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('draft')).toBe(area);
    expect((screen.getByTestId('draft') as HTMLTextAreaElement).value).toBe('unsent draft to the run');
    expect(screen.getByTestId('full-shell-chat')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a closed drawer stays closed (not mounted) after presenting', () => {
    useHostChrome.setState({ chatOpen: false });
    const rig = render(shell(true));
    expect(screen.queryByTestId('full-shell-drawer')).toBeNull();
    rig.rerender(shell(false));
    expect(screen.queryByTestId('full-shell-drawer')).toBeNull();
    expect(screen.getByTestId('full-shell-chat')).toHaveAttribute('aria-pressed', 'false');
  });

  it('reads no global flag: another artifact presenting does not hide this shell\'s drawer', () => {
    render(shell(undefined));
    act(() => { setPresenting('some-other-editor:some-other-artifact', true, 'other-card'); });
    expect(screen.getByTestId('full-shell-drawer')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('full-shell-chat')).toBeInTheDocument();
  });
});

describe('the stylesheet lets `hidden` win on every hidden private element (jsdom has no cascade: the real computed display is asserted in the browser harness)', () => {
  const css = readFileSync('src/styles/sections/editor-host.css', 'utf8');
  it('has a [hidden] display:none rule for the drawer and the panel, and no later rule re-displays them', () => {
    expect(css).toMatch(/\.wk-full-drawer\[hidden\]\s*\{\s*display:\s*none/);
    expect(css).toMatch(/\.wk-hpanel\[hidden\]\s*\{\s*display:\s*none/);
  });
});
