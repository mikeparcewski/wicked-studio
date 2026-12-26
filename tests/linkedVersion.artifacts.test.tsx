// A session link that names a version (`?v=N`), on the host's own artifact section: an older version is read-only and
// can be restored from the list; the current version is the working copy, so it opens in its editor.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { EditorView } from '../src/api/editors.js';
import * as interactive from '../src/api/interactive.js';

vi.mock('../src/api/interactive.js', async (orig) => ({
  ...await orig<typeof import('../src/api/interactive.js')>(), getVersions: vi.fn(),
}));
vi.mock('../src/components/session/PluginArtifact.js', async (orig) => ({
  ...await orig<typeof import('../src/components/session/PluginArtifact.js')>(),
  PluginArtifact: ({ editor, kind }: { editor: { id: string }; kind: string }) => <div data-testid="editing" data-editor={editor.id} data-kind={kind} />,
}));
const { ArtifactMorph } = await import('../src/components/session/ArtifactMorph.js');
const { ArtifactAddressProvider } = await import('../src/components/session/ArtifactAddress.js');
const { resetEditors, useEditors } = await import('../src/store/editors.js');
const { resetArtifactSizes } = await import('../src/store/artifactSizes.js');

const KEY = 'r1:notes/doc';
const editor = {
  id: 'wicked-doc', title: 'Document', version: '1.0.0', protocol: [1], kinds: ['document'], sizes: ['inline', 'pane', 'full'],
  permissions: [{ id: 'artifact.read', why: 'show' }], sha256: 'a'.repeat(64), bytes: 1, first_party: true, enabled: true, source: 'studio-bundle',
  entry_url: '/api/v1/editors/wicked-doc/1.0.0/entry',
} as unknown as EditorView;

function open(version: number, props: { kind: string; styleKind?: string } = { kind: 'document' }): void {
  render(
    <ArtifactAddressProvider sessionId="s1" routeKey={KEY} routeSize="full" routeVersion={version} navigate={vi.fn()}>
      <ArtifactMorph artifactKey={KEY} title="Doc" projectId="notes" docId="doc" composerKey="c" {...props} />
    </ArtifactAddressProvider>,
  );
}

beforeEach(() => {
  resetEditors(); resetArtifactSizes();
  vi.mocked(interactive.getVersions).mockReset().mockResolvedValue({
    head: 2,
    versions: [1, 2].map((v) => ({ version: v, parent: null, feedback_file: null, html_file: `v${v}.html`, created_at: '2026-10-08T09:00:00Z' })),
  });
});
afterEach(cleanup);

describe('a session link to a version', () => {
  it('an older version with no installed editor: the working row is marked and the restore is enabled', async () => {
    useEditors.setState({ state: 'none', editors: [], reason: null });
    open(1);
    expect(await screen.findByTestId('artifact-version-frame')).toHaveAttribute('data-version', '1');
    await waitFor(() => expect(screen.getByTestId('artifact-version-restore')).toBeEnabled());
    expect(screen.getAllByTestId('artifact-version-row').map((r) => r.dataset['working'])).toEqual(['true', 'false']);
  });

  it('the current version opens in the editor, not in the read-only frame', async () => {
    useEditors.setState({ state: 'ready', editors: [editor], reason: null });
    open(2);
    expect(await screen.findByTestId('editing')).toHaveAttribute('data-editor', 'wicked-doc');
    expect(screen.queryByTestId('artifact-version-frame')).toBeNull();
  });

  it('an older version never shows the editor', async () => {
    useEditors.setState({ state: 'ready', editors: [editor], reason: null });
    open(1);
    await screen.findByTestId('artifact-version-frame');
    expect(screen.queryByTestId('editing')).toBeNull();
  });
});

describe('a recorded custom kind', () => {
  const custom = { kind: 'workshop-checklist', styleKind: 'document' };
  it('opens in the editor for its style while no installed editor claims the kind', async () => {
    useEditors.setState({ state: 'ready', editors: [editor, { ...editor, id: 'checklist', kinds: ['workshop-checklist'], enabled: false }], reason: null });
    open(2, custom);
    const editing = await screen.findByTestId('editing');
    expect(editing).toHaveAttribute('data-editor', 'wicked-doc');
    expect(editing).toHaveAttribute('data-kind', 'document');
    expect(screen.queryByTestId('artifact-no-editor')).toBeNull();
  });

  it('opens in its own editor while one is installed', async () => {
    useEditors.setState({ state: 'ready', editors: [editor, { ...editor, id: 'checklist', kinds: ['workshop-checklist'] }], reason: null });
    open(2, custom);
    expect(await screen.findByTestId('editing')).toHaveAttribute('data-editor', 'checklist');
  });
});
