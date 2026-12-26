import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoView } from '../src/api/demo.js';
import type { EditorView } from '../src/api/editors.js';
import { HostPanel } from '../src/components/editorHost/HostPanel.js';
import { RecordingGateActions } from '../src/components/editorPorts/RecordingGateActions.js';
import { RunHostProvider } from '../src/components/editorHost/RunHostContext.js';
import { RunArtifacts } from '../src/components/session/RunArtifacts.js';
import { RUN_TAB, useHostChrome, useHostPanel } from '../src/editors/hostApi.js';
import { resetArtifactSizes } from '../src/store/artifactSizes.js';
import { useEditors } from '../src/store/editors.js';
import { makeView } from './factories.js';
import surfaces from '../src/plugins/wicked-video/surfaces.json';

const editor = {
  id: 'wicked-video', title: 'Video', version: '0.1.0', sha256: 'a'.repeat(64), protocol: [1, 2],
  kinds: ['demo-video'], sizes: ['inline', 'pane', 'full'], enabled: true, first_party: true,
} as EditorView;
function demo(id: string, overrides: Partial<DemoView> = {}): DemoView {
  return {
    runId: id, stage: 'done', url: null, audience: null, script: null, chapters: [], markers: [], sheets: [],
    video: { path: 'demo-video/demo.mp4', bytes: 20 }, recording: { readOnly: true },
    review: { verdict: 'accept', findings: [], text: null, rejected: false }, seats: { recorder: 'recorder', reviewer: 'reviewer' },
    syntheticLabelled: true, document: null, ...overrides,
  };
}
const frameForCard = () => screen.getByTestId('plugin-card-frame').querySelector('iframe');
async function ready(previous?: HTMLIFrameElement): Promise<HTMLIFrameElement> {
  await waitFor(() => {
    expect(frameForCard()).toBeTruthy();
    expect(frameForCard()).not.toBe(previous);
  });
  const frame = frameForCard()!;
  const source = frame.contentWindow!;
  const bridge = vi.spyOn(source, 'postMessage').mockImplementation(() => {});
  act(() => { window.dispatchEvent(new MessageEvent('message', { source, data: {
    p: 'wicked.editor', v: 1, type: 'plugin.ready',
    payload: { editor: editor.id, version: editor.version, protocol: [2], surfaces },
  } })); });
  await waitFor(() => expect(bridge).toHaveBeenCalled());
  return frame;
}
async function expand(): Promise<HTMLIFrameElement> {
  const frame = await ready();
  fireEvent.click(await screen.findByTestId('plugin-card-full'));
  expect(screen.getByTestId('plugin-card')).toHaveAttribute('data-surface', 'full');
  return frame;
}
const writes: string[] = [];
let state: Record<string, DemoView>;
function show(id: string, host = id) {
  const view = makeView({ id, status: state[id]?.stage === 'review_gate' ? 'awaiting_human' : 'completed',
    workflow_id: 'demo', project_id: 'p', team_plan: { preset: 'demo' } as never });
  return <RunHostProvider value={{ runId: host, chatPanel: true }}>
    <RunArtifacts view={view} composerKey="chat" only="made" />
  </RunHostProvider>;
}

beforeEach(() => {
  useEditors.setState({ state: 'ready', editors: [editor], reason: null });
  useHostPanel.setState({ group: null, tab: RUN_TAB, folded: false });
  useHostChrome.setState({ full: null, navCollapsed: false, chatOpen: false, navBefore: false });
  resetArtifactSizes();
  writes.length = 0;
  state = { first: demo('first'), next: demo('next', { stage: 'review_gate' }) };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, location.href).pathname.replace(/^\/api\/v1/, '');
    const id = path.split('/')[2] ?? '';
    if (init?.method && init.method !== 'GET') {
      writes.push(path);
      if (init.method === 'POST' && path === '/runs/first/demo/document') {
        const doc = { projectId: 'p', docId: 'copy' };
        state.first = demo('first', { document: doc });
        return Response.json({ ...doc, created: true });
      }
    } else if (path === '/runs/' + id + '/demo' && state[id]) return Response.json(state[id]);
    return Response.json({}, { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Chat demo recording in the protocol 2 video card', () => {
  it('has one Edit the cut action on the card and in full screen, creates only its own copy and reopens it', async () => {
    const mounted = render(<>{show('first')}<HostPanel /></>);
    expect(await screen.findByTestId('demo-edit-cut')).toBeEnabled();
    expect(screen.queryByTestId('demo-record-again')).toBeNull();
    expect(writes).toEqual([]);
    const frame = await expand();
    const panel = useHostPanel.getState();
    expect(panel.group?.adapter.artifact().readonly).toBe(true);
    act(() => panel.setTab({ owner: 'plugin', id: 'theme' }));
    expect(screen.queryByLabelText('Video skin')).toBeNull();
    expect(screen.getAllByText(/This is the original recording/).some(line => !line.closest('[hidden]'))).toBe(true);
    fireEvent.click(await screen.findByTestId('demo-edit-cut'));
    await waitFor(() => expect(screen.queryByTestId('demo-edit-cut')).toBeNull());
    expect(writes).toEqual(['/runs/first/demo/document']);
    await ready(frame);
    await waitFor(() => expect(useHostPanel.getState().group?.binding.docId).toBe('copy'));
    expect(useHostPanel.getState().group?.adapter.artifact().readonly).toBe(false);
    expect(screen.getByLabelText('Video skin')).toBeVisible();
    expect(screen.getByLabelText('Title')).toBeVisible();
    fireEvent.click(screen.getByTestId('full-shell-exit'));
    mounted.unmount();
    resetArtifactSizes();
    render(show('first'));
    expect(await screen.findByTestId('plugin-card')).toBeTruthy();
    await expand();
    await waitFor(() => expect(useHostPanel.getState().group?.binding.docId).toBe('copy'));
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(writes).toEqual(['/runs/first/demo/document']);
  });

  it('offers a retake at review without a second script editor or a second approval', async () => {
    render(show('next'));
    expect(await screen.findByTestId('demo-record-again')).toBeEnabled();
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(screen.queryByTestId('demo-script-edit')).toBeNull();
    expect(screen.queryByTestId('session-gate-confirm')).toBeNull();
    expect(screen.queryByText('Review and retake')).toBeNull();
    await expand();
    const summary = await screen.findByText('Review and retake');
    expect(summary).toBeVisible();
    expect(screen.getByTestId('demo-record-again')).not.toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByTestId('demo-record-again')).toBeVisible();
    expect(screen.queryByTestId('session-gate-confirm')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('changes runs without leaking an earlier action', async () => {
    const mounted = render(show('first'));
    expect(await screen.findByTestId('demo-edit-cut')).toBeEnabled();
    mounted.rerender(show('next'));
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(await screen.findByTestId('demo-record-again')).toBeEnabled();
    mounted.rerender(show('first', 'next'));
    expect(await screen.findByTestId('plugin-card')).toBeTruthy();
    expect(screen.queryByTestId('demo-record-again')).toBeNull();
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('refuses verbs when the demo read names another run', async () => {
    state.first = demo('other');
    render(<RecordingGateActions runId="first" kind="demo-video" step={null} units={[]} cutOpens />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(screen.queryByTestId('demo-record-again')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('exposes no action for an unfinished recording or a recording without a video', async () => {
    state.first = demo('first', { video: null });
    state.next = demo('next', { stage: 'recording' });
    render(<>{show('first')}{show('next')}</>);
    await waitFor(() => expect(screen.getAllByTestId('plugin-card')).toHaveLength(2));
    expect(screen.queryByTestId('demo-edit-cut')).toBeNull();
    expect(screen.queryByTestId('demo-record-again')).toBeNull();
    expect(writes).toEqual([]);
  });
});
