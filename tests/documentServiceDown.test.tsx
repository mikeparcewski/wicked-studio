import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from '../src/api/editors.js';
import { PluginCard } from '../src/components/editorHost/PluginCard.js';
import { NoEditorPage, PluginArtifact } from '../src/components/session/PluginArtifact.js';
import type { ArtifactBinding } from '../src/editors/hostApi.js';
import { resetArtifactSizes } from '../src/store/artifactSizes.js';

/** Crew answers 503 with a hint when it cannot use the document service. The first load of a document shows that hint. */
const HINT = 'Another document service (0.17.0) runs for this folder. <b>Save your work</b>, then ask to have it stopped.';
const EDITOR = {
  id: 'wicked-page', title: 'Page', version: '0.1.0', sha256: 'b'.repeat(64), protocol: [1],
  kinds: ['page'], sizes: ['inline', 'pane', 'full'], enabled: true, first_party: true,
} as EditorView;
const BINDING: ArtifactBinding = {
  artifactKey: 'made:notes/plan', title: 'Plan', kind: 'page', source: 'interactive-doc', projectId: 'notes', docId: 'plan', composerKey: 'made:notes/plan',
};
let versions: () => Response;
const refused = (hint = HINT, status = 503, code = 'bridge_unavailable') => () => Response.json({ code, error: 'refused', hint }, { status });
const served = () => Response.json({ head: 2, versions: [{ version: 1, kind: 'generated' }, { version: 2, kind: 'generated' }] });

beforeEach(() => {
  versions = refused();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = new URL(url, 'http://x').pathname;
    if (/plan\/api\/versions$/.test(path) || /\/versions$/.test(path)) return versions();
    return Response.json(/grants/.test(path) ? { grants: [], decided: true } : {});
  }));
});
afterEach(() => { cleanup(); resetArtifactSizes(); vi.unstubAllGlobals(); });

const HOSTS: [string, () => React.ReactElement, () => Element | null][] = [
  ['the card', () => <PluginCard binding={BINDING} editor={EDITOR} />, () => document.querySelector('[data-testid="plugin-card-frame"] iframe')],
  ['the session page', () => <PluginArtifact projectId="notes" docId="plan" title="Plan" composerKey="k" size="pane" morph={() => {}} editor={EDITOR} />, () => document.querySelector('[data-testid="plugin-artifact"] iframe')],
  ['the preview without an editor', () => <NoEditorPage projectId="notes" docId="plan" size="pane" reason={null} />, () => document.querySelector('[data-testid="artifact-no-editor"] iframe')],
];

describe.each(HOSTS)('a document on %s while the document service is refused', (_name, host, frame) => {
  it('shows crew’s hint as text, starts no editor, and Reload it works after recovery', async () => {
    render(host());
    expect(await screen.findByTestId('plugin-torn')).toHaveTextContent(HINT);
    expect(document.querySelector('b')).toBeNull();
    expect(frame()).toBeNull();
    versions = served;
    fireEvent.click(screen.getByTestId('plugin-reload'));
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(screen.queryByTestId('plugin-torn')).toBeNull();
  });

  it('cuts a very long hint', async () => {
    versions = refused('word '.repeat(400));
    render(host());
    const said = (await screen.findByTestId('plugin-torn')).textContent!;
    expect(said.length).toBeLessThan(400);
    expect(said).toContain('…');
  });

  it.each([['a refusal without a hint', refused('')], ['another failure', refused('Do this', 500, 'boom')]])('%s stays as it was', async (_what, answer) => {
    versions = answer;
    render(host());
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/versions'))).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId('plugin-torn')).toBeNull();
  });

  it('says nothing after the document was closed', async () => {
    let answer: (r: Response) => void = () => {};
    const waiting = new Promise<Response>((r) => { answer = r; });
    versions = () => waiting as unknown as Response;
    const errors = vi.spyOn(console, 'error');
    const { unmount } = render(host());
    unmount();
    answer(refused()());
    await new Promise((r) => setTimeout(r, 20));
    expect(errors).not.toHaveBeenCalled();
    expect(frame()).toBeNull();
  });
});
