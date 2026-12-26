import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppStagedActions } from '../src/components/apps/AppStagedActions.js';

const draft = {
  id: 'action-1', app: 'weekly', action: 'create_followup', version: 2,
  conversationId: 'weekly-chat', state: 'staged',
};
const preview = {
  digest: 'resolved-preview', expiresAt: Date.now() + 120_000,
  card: {
    kind: 'api', app: 'weekly', action: 'create_followup', source: 'harbor', sourceKind: 'rest',
    operation: 'POST /tasks', args: [], request: 'POST http://127.0.0.1/tasks',
  },
};
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('staged actions in a conversation', () => {
  it('approves the exact displayed preview, then reconciles an uncertain outcome without approving again', async () => {
    let stored: typeof draft & { result?: { id: string } } = draft;
    const posts: { operation: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const operation = new URL(input, 'http://local').pathname.split('/').at(-1);
      if (init?.method !== 'POST') return json({ stages: [stored, { ...draft, id: 'other', conversationId: 'other-chat' }] });
      posts.push({ operation: operation ?? '', body: init.body === undefined ? null : JSON.parse(String(init.body)) });
      if (operation === 'preview') return json({ ...stored, preview });
      if (operation === 'approve') {
        stored = { ...draft, state: 'needs_reconcile' };
        return json({ code: 'outcome_unknown', stage: stored }, 409);
      }
      if (operation === 'reconcile') {
        stored = { ...draft, state: 'applied', result: { id: 'HARBOR-42' } };
        return json({ outcome: 'applied', stage: stored });
      }
      return json({}, 404);
    }));
    const applied = vi.fn();
    render(<AppStagedActions slug="weekly" conversation="weekly-chat" revision={0} onApplied={applied}
      renderPreview={(p, approve) => <section aria-label="Prepared request"><p>{p.card.operation}</p><button type="button" onClick={approve}>Approve action</button></section>} />);
    expect(await screen.findAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Preview action' }));
    const request = await screen.findByRole('region', { name: 'Prepared request' });
    expect(within(request).getByText('POST /tasks')).toBeTruthy();
    expect(posts).toEqual([{ operation: 'preview', body: null }]);
    fireEvent.click(within(request).getByRole('button', { name: 'Approve action' }));
    expect(await screen.findByText(/outcome is unknown/)).toBeTruthy();
    expect(applied).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Approve action' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check the tracker' }));
    expect(await screen.findByText('Applied · Tracker task HARBOR-42')).toBeTruthy();
    expect(applied).toHaveBeenCalledExactlyOnceWith('create_followup');
    expect(posts).toEqual([
      { operation: 'preview', body: null },
      { operation: 'approve', body: { preview: 'resolved-preview' } },
      { operation: 'reconcile', body: null },
    ]);
  });

  it('declines the staged action without opening a preview or approving', async () => {
    let stored = draft;
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const operation = new URL(input, 'http://local').pathname.split('/').at(-1);
      if (init?.method !== 'POST') return json({ stages: [stored] });
      posts.push(operation ?? '');
      stored = { ...draft, state: 'declined' };
      return json(stored);
    }));
    render(<AppStagedActions slug="weekly" conversation="weekly-chat" revision={0} onApplied={vi.fn()} renderPreview={() => null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Declined')).toBeTruthy();
    await waitFor(() => expect(posts).toEqual(['decline']));
    expect(screen.queryByRole('button', { name: 'Preview action' })).toBeNull();
  });

  it('holds approval until an independent receipt covers the stage and resolved request', async () => {
    const strict = { ...draft, digest: 'stage-digest', reviewRequirement: 'independent' };
    let stored: Record<string, unknown> = strict;
    let attempts = 0;
    const approvePosts = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const operation = new URL(input, 'http://local').pathname.split('/').at(-1);
      if (init?.method !== 'POST') return json({ stages: [stored] });
      if (operation === 'preview') return json({ ...stored, preview });
      if (operation === 'review') {
        attempts += 1;
        stored = { ...strict, preview, review: {
          state: 'passed', evidenceClass: 'E3', standIn: false, seat: 'codex', model: 'review-model',
          digest: attempts === 1 ? 'another-stage-digest' : strict.digest,
          basisDigest: attempts === 2 ? 'earlier-resolved-request' : preview.digest,
        } };
        return json(stored);
      }
      approvePosts(operation);
      stored = { ...stored, state: 'applied' };
      return json({ stage: stored });
    }));
    render(<AppStagedActions slug="weekly" conversation="weekly-chat" revision={0} onApplied={vi.fn()}
      renderPreview={(_p, approve, close, hold) => <section aria-label="Prepared request">
        {hold !== null && <p>{hold}</p>}
        <button type="button" onClick={approve} disabled={hold !== null}>Approve action</button>
        <button type="button" onClick={close}>Close preview</button>
      </section>} />);
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(await screen.findByRole('button', { name: 'Preview action' }));
      const approve = await screen.findByRole<HTMLButtonElement>('button', { name: 'Approve action' });
      expect(approve.disabled).toBe(true);
      if (index === 2) expect(screen.getByText('The resolved request changed. Close this preview and ask for another review.')).toBeTruthy();
      fireEvent.click(approve);
      fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
      fireEvent.click(screen.getByRole('button', { name: 'Ask for a review' }));
      await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Preview action' }).disabled).toBe(false));
    }
    expect(approvePosts).not.toHaveBeenCalled();
    expect(await screen.findByText('Independent review passed · codex · review-model')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preview action' }));
    const approve = await screen.findByRole<HTMLButtonElement>('button', { name: 'Approve action' });
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(approvePosts).toHaveBeenCalledExactlyOnceWith('approve'));
  });
});
