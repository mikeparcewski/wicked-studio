import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/api/client.js';
import { ApiError } from '../src/api/errors.js';
import * as steering from '../src/api/steering.js';
import { PageChatColumn, pageText } from '../src/components/chat/PageChat.js';
import { LearnHub } from '../src/components/learn/LearnHub.js';
import { AuthorPanel } from '../src/components/SteeringAuthorPanel.js';
import { SteerSurface } from '../src/components/steer/SteerSurface.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { useFirstRun } from '../src/store/firstRun.js';
import { useGateStore } from '../src/store/gates.js';
import { usePageChat } from '../src/store/pageChat.js';
import { clearCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import { useSteerDraft } from '../src/store/steerDraft.js';
import { clearCachedWorkflows } from '../src/store/workflowCache.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const input = () => screen.getByTestId('assist-input');
const send = () => screen.getByTestId('assist-send');
const attach = (file: File) => fireEvent.change(screen.getByTestId('assist-attach'), { target: { files: [file] } });
const props = () => ({ type: 'security' as const, surface: 'steering' as const, onAuthored: vi.fn(), onClose: vi.fn(), navigate: vi.fn() });

beforeEach(() => {
  clearCachedWorkflows();
  useGateStore.setState({ gates: {} });
  useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true, voice: false });
  vi.spyOn(client.api, 'getRun').mockRejectedValue(new Error('Snapshot unavailable'));
  vi.spyOn(client.api, 'confirmGate').mockResolvedValue({ status: 'ok' });
  vi.spyOn(steering, 'authorSteeringRules').mockResolvedValue({ runId: 'actual-run' });
  vi.spyOn(steering, 'importSteeringRules').mockResolvedValue({ results: [{ status: 'imported', ids: ['R-1'] }] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('governed rule drafts', () => {
  it('uses the scoped controls, keeps slash and mentions literal, and offers no invented seat or competing chat', async () => {
    const v1 = vi.spyOn(client.api, 'getWorkflowCatalog');
    const wf = vi.spyOn(client.api, 'listWorkflows');
    const v2 = vi.spyOn(client, 'apiFetch');
    const { container } = render(<AuthorPanel {...props()} initialText="/build @someone" />);
    expect(container.querySelectorAll('.wk-editor-conversation')).toHaveLength(1);
    expect(container.querySelectorAll('textarea')).toHaveLength(1);
    expect(container.querySelector('.wk-editor-compose-slot .wk-composer')).toContainElement(input());
    expect(input()).toHaveAttribute('data-type-target', 'page');
    expect(screen.queryByTestId('assist-dock')).toBeNull();
    expect(screen.queryByTestId('composer-workflows')).toBeNull();
    expect(screen.queryByTestId('seat-bubble')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(steering.authorSteeringRules).not.toHaveBeenCalled();
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
    expect(steering.authorSteeringRules).not.toHaveBeenCalled();
    fireEvent.keyDown(input(), { key: 'Enter', metaKey: true });
    expect(await screen.findByTestId('user-bubble')).toHaveTextContent('/build @someone');
    expect(steering.authorSteeringRules).toHaveBeenCalledExactlyOnceWith({ instructions: '/build @someone', type: 'security' });
    expect(v1).not.toHaveBeenCalled();
    expect(wf).not.toHaveBeenCalled();
    expect(v2).not.toHaveBeenCalled();
  });

  it('leaves imports explicit and sends selected Markdown and dropped text to the current policy type', async () => {
    const p = props();
    const view = render(<AuthorPanel {...p} />);
    attach(new File(['# Proof'], 'rules.md'));
    fireEvent.drop(screen.getByTestId('steering-author-panel'), { dataTransfer: { files: [new File(['details'], 'memo.txt')] } });
    fireEvent.click(screen.getByTestId('assist-analyze'));
    expect(input()).toHaveFocus();
    view.rerender(<AuthorPanel {...p} type="architecture" />);
    expect(screen.getByText('Steering · Architecture')).toBeVisible();
    fireEvent.change(input(), { target: { value: '  cover first-party dependencies  ' } });
    fireEvent.click(send());
    await screen.findByTestId('assist-run');
    expect(steering.authorSteeringRules).toHaveBeenCalledExactlyOnceWith({
      type: 'architecture', instructions: 'cover first-party dependencies',
      documents: [{ name: 'rules.md', content: '# Proof' }, { name: 'memo.txt', content: 'details' }],
    });
    expect(steering.importSteeringRules).not.toHaveBeenCalled();
    expect(screen.getByText('rules.md · memo.txt')).toBeVisible();
    expect(screen.queryByTestId('steering-author-file-chip')).toBeNull();
    expect(input()).toHaveValue('');
    fireEvent.click(screen.getByRole('link', { name: 'Open job' }));
    expect(p.navigate).toHaveBeenCalledWith('/s/run%3Aactual-run');
  });

  it('imports exactly the selected file, reports the result, and leaves the pending message alone', async () => {
    const p = props();
    render(<AuthorPanel {...p} initialText="Use this second file" />);
    attach(new File(['[{"id":"R-1"}]'], 'rules.json'));
    attach(new File(['pending text'], 'next.txt'));
    expect(steering.importSteeringRules).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('assist-import-now'));
    expect(await screen.findByText('imported R-1')).toBeVisible();
    expect(steering.importSteeringRules).toHaveBeenCalledExactlyOnceWith({
      type: 'security', entries: [{ kind: 'rule', rule: { id: 'R-1' } }],
    });
    expect(p.onAuthored).toHaveBeenCalledTimes(1);
    expect(input()).toHaveValue('Use this second file');
    expect(screen.getByTestId('steering-author-file-chip')).toHaveTextContent('next.txt');
    expect(steering.authorSteeringRules).not.toHaveBeenCalled();
  });

  it('keeps a refused import available for analysis and shows invalid JSON without a server write', async () => {
    const p = props();
    render(<AuthorPanel {...p} />);
    attach(new File(['not JSON'], 'bad.json'));
    fireEvent.click(screen.getByTestId('assist-import-now'));
    expect(await screen.findByText(/bad.json is not valid JSON/)).toBeVisible();
    expect(screen.getByTestId('assist-analyze')).toBeVisible();
    expect(steering.importSteeringRules).not.toHaveBeenCalled();
    expect(p.onAuthored).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove bad.json' }));
    expect(screen.queryByTestId('steering-author-file-chip')).toBeNull();
  });

  it('sends once, preserves newer text and attachments, and resolves each real gate in its own thread', async () => {
    let resolve!: (response: { runId: string }) => void;
    vi.mocked(steering.authorSteeringRules).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const p = props();
    render(<AuthorPanel {...p} initialText="First" />);
    fireEvent.click(send());
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(steering.authorSteeringRules).toHaveBeenCalledTimes(1));
    expect(send()).toBeDisabled();
    fireEvent.change(input(), { target: { value: 'Next' } });
    attach(new File(['later'], 'second.txt'));
    await act(async () => { resolve({ runId: 'first' }); });
    expect(input()).toHaveValue('Next');
    expect(screen.getByTestId('steering-author-file-chip')).toHaveTextContent('second.txt');
    fireEvent.click(send());
    await waitFor(() => expect(screen.getAllByTestId('assist-run')).toHaveLength(2));
    expect(steering.authorSteeringRules).toHaveBeenLastCalledWith({ instructions: 'Next', type: 'security', documents: [{ name: 'second.txt', content: 'later' }] });
    for (const runId of ['first', 'actual-run']) {
      act(() => useGateStore.getState().setGate({ runId, ord: 2, prompt: 'Review rules?', lifecycle: 'open', receivedAt: 1 }));
    }
    const links = screen.getAllByTestId('answer-in-thread-open');
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/s/run%3Afirst#gate', '/s/run%3Aactual-run#gate']);
    fireEvent.click(links[0]!);
    expect(p.navigate).toHaveBeenCalledWith('/s/run%3Afirst#gate');
    expect(p.onAuthored).not.toHaveBeenCalled();
    act(() => useGateStore.getState().clearGate('first'));
    await waitFor(() => expect(p.onAuthored).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('answer-in-thread-open')).toHaveAttribute('href', '/s/run%3Aactual-run#gate');
    expect(client.api.confirmGate).not.toHaveBeenCalled();
  });

  it('preserves the draft and files on failed requests and distinguishes unsupported endpoints', async () => {
    vi.mocked(steering.authorSteeringRules).mockRejectedValueOnce(new Error('Read denied')).mockRejectedValueOnce(new ApiError(501, 'Unsupported'));
    const user = userEvent.setup();
    render(<AuthorPanel {...props()} initialText="Draft offline rules" />);
    attach(new File(['unreviewed'], 'input.md'));
    await user.click(send());
    expect(await screen.findByRole('alert')).toHaveTextContent('Read denied');
    expect(input()).toHaveValue('Draft offline rules');
    expect(screen.getByTestId('steering-author-file-chip')).toHaveTextContent('input.md');
    await user.click(send());
    expect(await screen.findByTestId('steering-author-unsupported')).toHaveTextContent(steering.STEERING_UNSUPPORTED_COPY);
    expect(steering.importSteeringRules).not.toHaveBeenCalled();
    expect(screen.queryByTestId('user-bubble')).toBeNull();
    await user.click(send());
    expect(await screen.findByTestId('user-bubble')).toHaveTextContent('Draft offline rules');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps Learn uploads on the authoring contract even for JSON and Markdown', async () => {
    render(<AuthorPanel type="development" onClose={vi.fn()} onAuthored={vi.fn()} />);
    const box = screen.getByTestId('steering-author-instructions');
    const file = screen.getByTestId('steering-author-files-input');
    fireEvent.change(file, { target: { files: [new File(['# cases'], 'cases.md'), new File(['[]'], 'context.json')] } });
    expect(screen.queryByTestId('assist-import-now')).toBeNull();
    fireEvent.change(box, { target: { value: 'Development review' } });
    fireEvent.click(screen.getByTestId('steering-author-launch'));
    expect(await screen.findByTestId('steering-author-waiting')).toHaveTextContent('actual-run');
    expect(steering.authorSteeringRules).toHaveBeenCalledExactlyOnceWith({
      type: 'development', instructions: 'Development review',
      documents: [{ name: 'cases.md', content: '# cases' }, { name: 'context.json', content: '[]' }],
    });
    expect(screen.queryByTestId('steering-author-instructions')).toBeNull();
    expect(screen.getByTestId('user-bubble')).toHaveTextContent('Development review');
  });
});

describe('Page questions and rule drafts', () => {
  beforeEach(() => {
    useFirstRun.setState({ read: 'ok' });
    vi.spyOn(client.api, 'listConformanceRules').mockResolvedValue({ rules: [] });
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(input, window.location.href).pathname.replace(/^\/api\/v1/, '');
      if (path === '/workflows/catalog') return Response.json(catalog);
      if (path === '/roster') return Response.json({ roster: [] });
      if (path === '/projects') return Response.json({ projects: [] });
      if (path === '/repos') return Response.json({ repos: [] });
      return Response.json({}, { status: 404 });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    clearCachedRoster();
    resetCatalogV2();
    useSessionDrafts.setState({ drafts: {} });
    usePageChat.setState({ open: {} });
    localStorage.clear();
  });

  it('swaps Learn chat and Draft rules, preserving each draft, uploads and pending decisions separately', async () => {
    const mark = vi.spyOn(useFirstRun.getState(), 'markLearnUsed').mockResolvedValue();
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<><LearnHub navigate={navigate} search="?tab=rules" /><PageChatColumn runs={[]} navigate={navigate} /></>);
    const toggle = await screen.findByRole('button', { name: 'Draft rules' });
    const ask = screen.getByTestId('learn-page-ask');
    await user.click(ask);
    const question = await screen.findByTestId('session-composer-input');
    fireEvent.change(question, { target: { value: 'What is in force?' } });
    await user.click(toggle);
    expect(screen.queryByTestId('page-chat')).toBeNull();
    const rule = screen.getByTestId('steering-author-instructions');
    expect(rule).toHaveFocus();
    expect(rule).toHaveValue('');
    fireEvent.change(rule, { target: { value: 'Use a review checklist' } });
    fireEvent.change(screen.getByTestId('steering-author-files-input'), { target: { files: [new File(['items'], 'draft.md')] } });
    await user.keyboard('{Escape}');
    expect(toggle).toHaveFocus();
    expect(rule).not.toBeVisible();
    await user.click(toggle);
    await user.click(ask);
    expect(rule).not.toBeVisible();
    expect(screen.getByTestId('session-composer-input')).toHaveValue('What is in force?');
    expect(pageText(screen.getByTestId('learn-hub'))).not.toContain('draft.md');
    expect(steering.authorSteeringRules).not.toHaveBeenCalled();
    await user.click(toggle);
    expect(rule).toHaveValue('Use a review checklist');
    expect(screen.getByTestId('steering-author-file-chip')).toHaveTextContent('draft.md');
    await user.click(screen.getByTestId('steering-author-launch'));
    expect(await screen.findByTestId('steering-author-waiting')).toBeVisible();
    expect(steering.authorSteeringRules).toHaveBeenCalledExactlyOnceWith({
      type: 'development', instructions: 'Use a review checklist', documents: [{ name: 'draft.md', content: 'items' }],
    });
    expect(mark).not.toHaveBeenCalled();
    await user.click(ask);
    act(() => useGateStore.getState().setGate({ runId: 'actual-run', ord: 1, prompt: 'Review rules?', lifecycle: 'open', receivedAt: 1 }));
    await user.click(toggle);
    await user.click(screen.getByTestId('answer-in-thread-open'));
    expect(navigate).toHaveBeenCalledWith('/s/run%3Aactual-run#gate');
    expect(mark).not.toHaveBeenCalled();
    act(() => useGateStore.getState().clearGate('actual-run'));
    await waitFor(() => expect(mark).toHaveBeenCalledTimes(1));
    expect(client.api.listConformanceRules).toHaveBeenCalledTimes(2);
    expect(client.api.confirmGate).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('steering-author-close'));
    await user.click(toggle);
    expect(screen.getByTestId('steering-author-instructions')).toHaveValue('');
  });

  it('reveals the unsent Evaluate handoff when a Steering question was open last time', async () => {
    usePageChat.getState().setOpen('steering', true);
    useSteerDraft.getState().put('security', 'Draft a credential-handling rule');
    render(<SteerSurface pathname="/steering/policies" search="?type=security" runs={[]} navigate={vi.fn()} />);
    expect(await screen.findByTestId('assist-input')).toBeVisible();
    expect(input()).toHaveValue('Draft a credential-handling rule');
    expect(usePageChat.getState().open.steering).toBe(false);
    expect(steering.authorSteeringRules).not.toHaveBeenCalled();
  });
});
