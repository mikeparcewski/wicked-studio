import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * EP-P2 — the `interactive-doc` adapter (DES-EDITOR-PLUGINS-001 §4, §5.6): one feedback batch per
 * write, the edit's own version found in the manifest, Undo as a fork of the version before the
 * change with `expect_head`, and a head that moved under it reported as `head_moved`.
 */
const api = vi.hoisted(() => ({
  theme: vi.fn(),
  manifests: [] as Array<{ head: number; feedback_receipt?: unknown; versions: Array<{ version: number; parent: number | null; feedback_file: string | null; html_file: string; created_at: string }> }>,
  events: [] as unknown[],
  acknowledge: () => ({ ok: true }) as { ok: boolean; feedback_receipt?: unknown; correlation_id?: string },
  forks: [] as unknown[],
  forkAnswer: null as null | { version: number } | { headMoved: number },
}));

vi.mock('../src/api/interactive.js', () => {
  const UNFILED_MOUNT = 'default';
  class HeadMovedError extends Error { head: number; constructor(head: number) { super('head_moved'); this.head = head; } }
  return {
    HeadMovedError,
    putLearnedTheme: api.theme,
    UNFILED_MOUNT,
    getVersions: vi.fn(async () => api.manifests.length > 1 ? api.manifests.shift()! : api.manifests[0]!),
    interactiveDocUrl: (p: string, d: string, v: number) => `/api/v1/projects/${p}/interactive/d/${d}/doc/${v}`,
    postEvent: vi.fn(async (_p: string, evt: unknown) => { api.events.push(evt); return api.acknowledge(); }),
    postFork: vi.fn(async (_p: string, _d: string, from: number, src: unknown, expectHead?: number) => {
      api.forks.push({ from, expectHead });
      const a = api.forkAnswer;
      if (a !== null && 'headMoved' in a) throw new HeadMovedError(a.headMoved);
      return { version: a === null ? 99 : a.version };
    }),
  };
});

import { artifactContext, placementEntry, registerInView, resetInView } from '../src/store/artifactInView.js';
import { InteractiveDocAdapter } from '../src/editors/interactiveDocAdapter.js';
import { EditorHost } from '../src/editors/host.js';
import { ApiError } from '../src/api/errors.js';

const entry = (version: number, parent: number | null, deterministic = false) => ({ version, parent, feedback_file: deterministic ? `f${version}.json` : null, html_file: `v${version}.html`, created_at: '2026-10-03T00:00:00Z' });

beforeEach(() => { api.manifests = []; api.events = []; api.forks = []; api.forkAnswer = null; api.acknowledge = () => ({ ok: true }); });
afterEach(() => { vi.restoreAllMocks(); });

describe('InteractiveDocAdapter', () => {
  it.each(['refresh', 'versions'] as const)('version zero is context only after the first manifest %s', async (read) => {
    resetInView();
    const adapter = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    const remove = registerInView(placementEntry({
      key: 'zero', ref: 'notes/plan', title: 'The plan', composerKey: 'c',
      surface: () => 'inline', lens: () => null, groupShown: () => null, adapter, host: () => null,
    }));
    try {
      expect(await artifactContext('notes/plan')).toBeNull();
      api.manifests = [{ head: 0, versions: [entry(0, null)] }];
      await adapter[read]();
      expect(await artifactContext('notes/plan')).toEqual({ ref: 'notes/plan', version: 0 });
    } finally { remove(); }
  });

  it('DES-CHAT-ARTIFACTS-001 §5.1: flush() waits for a write in flight and answers the version it made', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const writing = a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(a.head).toBe(1);
    expect(await a.flush()).toBe(2);
    expect(await writing).toEqual({ version: 2 });
    expect(await a.flush()).toBe(2);
  });
  it('a write is ONE feedback batch on the base, and its own deterministic child is the version returned', async () => {
    const heads: number[] = [];
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', (h) => heads.push(h));
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const r = await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(r).toEqual({ version: 2 });
    expect(api.events).toEqual([{ event_type: 'wicked.interactive.feedback.submitted', payload: { document_id: 'plan', version: 1, author: 'studio', items: [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }] } }]);
    expect(a.head).toBe(2);
    expect(heads).toEqual([1, 2]);
    expect(a.artifact()).toEqual({ kind: 'page', title: 'The plan', version: 2, head: 2, read: true, readonly: false, lockedParts: [] });
  });
  it('the head moving by another hand (no deterministic child of the base) is `stale`, and the head follows', async () => {
    // The landing window is the adapter's (20 s); here it is short, so the test waits it out.
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 900 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1)] }];
    await a.refresh();
    const r = await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(r).toMatchObject({ error: 'stale', head: 2 });
    expect(a.head).toBe(2);
  });
  it('codex r1: a deterministic child of the base that ALREADY existed before the post is never claimed as this write', async () => {
    // Another tab made v2 off v1 before this edit was posted; the bridge records no correlation id (the
    // real one drops source_message_id), so the manifest read before the post is the fence: the head is
    // already past the base, nothing is sent (r2), and v2 is nobody's to undo here.
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 900 });
    api.manifests = [{ head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const r = await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(r).toMatchObject({ error: 'head_moved', head: 2 });
    expect(api.events).toHaveLength(0);
    expect(a.writes.size).toBe(0);
  });
  it('codex r1: two new deterministic children of the base in the window cannot be told apart — neither is claimed, and it says so', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 900 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 1, true)] }];
    await a.refresh();
    const r = await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(r).toMatchObject({ error: 'unavailable', head: 3, moved: { head: 3, kind: 'deterministic' } });
    expect((r as { message: string }).message).toContain('versions 2 and 3');
    expect(a.writes.size).toBe(0);
    expect(a.head).toBe(3);
  });
  it('codex r1: the head follows the manifest, not the match — this edit at v2 with a helper’s v3 already the head; r2: the result says the head moved on, so the plugin is told', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 2)] }];
    await a.refresh();
    expect(await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }])).toEqual({ version: 2, moved: { head: 3, kind: 'generated' } });
    expect(a.head).toBe(3);
    expect(a.writes.get(2)).toBe(1);
  });
  it('codex r2: the manifest read before the post failing is fail-CLOSED — nothing is sent, nothing can be claimed', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 900 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }];
    await a.refresh();
    api.manifests = []; // the next read throws
    const r = await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    expect(r).toMatchObject({ error: 'unavailable' });
    expect((r as { message: string }).message).toContain('nothing was changed');
    expect(api.events).toHaveLength(0);
    expect(a.writes.size).toBe(0);
  });
  it('codex r2: a head that already moved past the base before the post is head_moved — nothing is sent', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1)] }];
    await a.refresh();
    expect(await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }])).toMatchObject({ error: 'head_moved', head: 2 });
    expect(api.events).toHaveLength(0);
    expect(a.head).toBe(2);
  });
  it('Undo forks the version BEFORE the change with expect_head = the change (C5); a helper in between is head_moved', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    api.forkAnswer = { version: 3 };
    expect(await a.undo(2)).toEqual({ undone: true, moved: { head: 3, kind: 'fork' } });
    expect(api.forks).toEqual([{ from: 1, expectHead: 2 }]);
    expect(a.head).toBe(3);
    api.forkAnswer = { headMoved: 5 };
    const r = await a.undo(2);
    expect(r).toMatchObject({ error: 'head_moved', head: 5 });
    expect(a.head).toBe(5);
    expect(await a.undo(42)).toMatchObject({ error: 'refused' });
  });
  it('codex r3: every head the adapter moves to that the reply does not name is carried as `moved` (head + kind) — stale, head_moved before the post, a head that moved under an undo', async () => {
    // The host announces `moved` after the reply — or alone, when the reply already timed out (a write's
    // poll window is 20 s, the reply's 10 s): a plugin that heard "timeout" still learns where the head went.
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 900 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1)] }];
    await a.refresh();
    expect(await a.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }])).toMatchObject({ error: 'stale', head: 2, moved: { head: 2, kind: 'generated' } });
    const b = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 1)] }];
    await b.refresh();
    expect(await b.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }])).toMatchObject({ error: 'head_moved', head: 3, moved: { head: 3, kind: 'generated' } });
    const c = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await c.refresh();
    await c.write(1, [{ selector: 'headline', type: 'content-edit', value: 'New', before: 'Old' }]);
    api.manifests = [{ head: 5, versions: [entry(1, null), entry(2, 1, true), entry(5, 2, true)] }];
    api.forkAnswer = { headMoved: 5 };
    expect(await c.undo(2)).toMatchObject({ error: 'head_moved', head: 5, moved: { head: 5, kind: 'deterministic' } }); // the manifest is re-read for the kind
    expect(c.head).toBe(5);
  });
  it('refresh says how the head moved: a deterministic version, a generated one, or a fork', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    api.manifests = [{ head: 1, versions: [entry(1, null)] }];
    expect(await a.refresh()).toEqual({ head: 1, kind: 'generated' });
    api.manifests = [{ head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    expect(await a.refresh()).toEqual({ head: 2, kind: 'deterministic' });
    api.manifests = [{ head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 1)] }];
    expect(await a.refresh()).toEqual({ head: 3, kind: 'fork' });
    expect(await a.refresh()).toBeNull();
  });
  it('read serves the version HTML as the proxy does, and names a missing version', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan');
    api.manifests = [{ head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    const fetchMock = vi.fn(async (url: string) => ({ ok: !url.endsWith('/7'), status: url.endsWith('/7') ? 404 : 200, text: async () => `<p data-wid="x">${url}</p>` }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await a.read()).toEqual({ version: 2, content: { type: 'html', html: '<p data-wid="x">/api/v1/projects/notes/interactive/d/plan/doc/2</p>' } });
    expect(await a.read(7)).toMatchObject({ error: 'bad_request' });
    vi.unstubAllGlobals();
  });
});

describe('InteractiveDocAdapter: replies can arrive out of order', () => {
  const manifest = (head: number) => ({ head, versions: [entry(1, null), entry(head, 1)] });
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  };

  it.each(['refresh', 'versions'] as const)('ignores a late %s without losing the current version or its parent', async (method) => {
    const { getVersions } = await import('../src/api/interactive.js');
    const heads: number[] = [];
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan', 'page', (n) => heads.push(n));
    const old = deferred<ReturnType<typeof manifest>>();
    vi.mocked(getVersions).mockReturnValueOnce(old.promise).mockResolvedValueOnce(manifest(8));
    const late = a[method]();
    await a.refresh();
    old.resolve(manifest(7));
    const result = await late;
    expect(heads).toEqual([8]);
    if (method === 'refresh') expect(result).toBeNull();
    else expect(result).toMatchObject({ head: 8, versions: [{ version: 1 }, { version: 8 }] });
    api.forkAnswer = { version: 9 };
    expect(await a.undo(8)).toMatchObject({ undone: true, moved: { head: 9, kind: 'fork' } });
    expect(api.forks).toEqual([{ from: 1, expectHead: 8 }]);
  });

  it('does not send a theme edit after its preflight is overtaken', async () => {
    const { getVersions } = await import('../src/api/interactive.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan', 'page', undefined, { pollForMs: 0 });
    const old = deferred<ReturnType<typeof manifest>>();
    vi.mocked(getVersions).mockResolvedValueOnce(manifest(7)).mockReturnValueOnce(old.promise).mockResolvedValueOnce(manifest(8));
    await a.refresh();
    api.theme.mockClear();
    const write = a.theme(7, {});
    await a.refresh();
    old.resolve(manifest(7));
    expect(await write).toMatchObject({ error: 'head_moved', head: 8 });
    expect(a.head).toBe(8);
    expect(api.theme).not.toHaveBeenCalled();
  });

  it('refreshes an overtaken default read, honoring an explicit historical read and a separate project', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan');
    api.manifests = [manifest(7), manifest(8), manifest(2)];
    await a.refresh();
    const old = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url)).mockReturnValueOnce(old.promise));
    try {
      const late = a.read();
      await a.refresh();
      old.resolve(new Response('older'));
      expect(await late).toMatchObject({ version: 8, content: { html: expect.stringMatching(/doc\/8$/) } });
      expect(await a.read(7)).toMatchObject({ version: 7 });
      expect(await new InteractiveDocAdapter('other', 'plan', 'Other').read()).toMatchObject({ version: 2 });
      expect(await new InteractiveDocAdapter('notes', 'plan', 'Remounted').read()).toMatchObject({ version: 2 });
      expect(a.head).toBe(8);
    } finally { vi.unstubAllGlobals(); }
  });

  it('stops retrying a default read after two changes and never returns the old HTML', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan');
    api.manifests = [manifest(6), manifest(7), manifest(8)];
    await a.refresh();
    const fetchMock = vi.fn(async () => { await a.refresh(); return new Response('old'); });
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(await a.read()).toMatchObject({ error: 'head_moved', head: 8 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps an acknowledged head until its list is available and never authorizes from the cached number alone', async () => {
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan');
    api.manifests = [manifest(6), manifest(7), manifest(7), manifest(8)];
    await a.refresh();
    api.forkAnswer = { version: 8 };
    await a.fork(1);
    expect(await a.versions()).toMatchObject({ error: 'unavailable' });
    api.theme.mockClear();
    expect(await a.theme(8, {})).toMatchObject({ error: 'head_moved', head: 8 });
    expect(api.theme).not.toHaveBeenCalled();
    expect(await a.versions()).toMatchObject({ head: 8, versions: [{ version: 1 }, { version: 8 }] });
  });

  it('retains the actual fork result when a later head is known before its reply', async () => {
    const { postFork } = await import('../src/api/interactive.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'Plan');
    api.manifests = [manifest(6), manifest(8)];
    await a.refresh();
    const old = deferred<{ version: number; parent: number }>();
    vi.mocked(postFork).mockReturnValueOnce(old.promise);
    const fork = a.fork(1);
    await a.refresh();
    old.resolve({ version: 7, parent: 1 });
    expect(await fork).toMatchObject({ version: 7, moved: { head: 8 } });
    expect(a.head).toBe(8);
    expect(a.made.has(7)).toBe(true);
    expect(a.made.has(8)).toBe(false);
  });
});

describe('InteractiveDocAdapter: the engine refused the edit (e2e-1105 P10)', () => {
  const processed = (payload: Record<string, unknown>, correlation_id?: string) => ({ type: 'interactiveEvent', event: { event_type: 'wicked.interactive.feedback.processed', payload, correlation_id } });
  const dropWids = { document_id: 'plan', version: 2, base_version: 1, applied: [], rejected: [{ selector: 'slide-1-list-item-1', reason: 'inv2-would-drop-wids:slide-1-paragraph-2,slide-1-paragraph-3' }], stale: [], landed: false, unchanged: true };

  it('says the edit was refused and why, at once, instead of a timeout', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    // A long window: without the refusal the write would sit here for the whole 20 s and then say "no new version".
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }];
    await a.refresh();
    const t0 = Date.now();
    const writing = a.write(1, [{ selector: 'slide-1-list-item-1', type: 'content-edit', value: 'Done', before: 'Todo' }]);
    await vi.waitFor(() => expect(api.events).toHaveLength(1));
    publishCoreEvent(processed({ ...dropWids, project_id: 'notes' }) as never);
    const r = await writing;
    expect(r).toEqual({ error: 'refused', message: 'the page refused this edit: it would remove 2 parts nested inside what you edited.' });
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(a.writes.size).toBe(0);
    expect(a.head).toBe(1);
  });

  it('another project\'s or document\'s refusal, or one against another base, is not this edit\'s; its own still is', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }];
    await a.refresh();
    let settled = false;
    const writing = a.write(1, [{ selector: 'h', type: 'content-edit', value: 'New', before: 'Old' }]).finally(() => { settled = true; });
    await vi.waitFor(() => expect(api.events).toHaveLength(1));
    publishCoreEvent(processed({ ...dropWids, document_id: 'other', project_id: 'notes' }) as never);
    publishCoreEvent(processed({ ...dropWids, base_version: 3, project_id: 'notes' }) as never);
    publishCoreEvent(processed({ ...dropWids, project_id: 'elsewhere' }) as never);
    publishCoreEvent(processed({ ...dropWids }) as never); // no project: an Unfiled document's frame
    await new Promise((r) => setTimeout(r, 900));
    expect(settled).toBe(false);
    publishCoreEvent(processed({ ...dropWids, project_id: 'notes' }) as never);
    expect(await writing).toMatchObject({ error: 'refused' });
  });

  it('an Unfiled document\'s refusal carries no project, and is its own', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const a = new InteractiveDocAdapter('default', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }];
    await a.refresh();
    const writing = a.write(1, [{ selector: 'h', type: 'content-edit', value: 'New', before: 'Old' }]);
    await vi.waitFor(() => expect(api.events).toHaveLength(1));
    publishCoreEvent(processed({ ...dropWids, project_id: 'notes' }) as never);
    publishCoreEvent(processed({ ...dropWids }) as never);
    expect(await writing).toMatchObject({ error: 'refused' });
  });

  // studio#1252: a batch that lands part of an edit. The frame is the engine's own (interactive
  // src/service/handlers.js:79-90 materializeFeedback emit: version = the landed version, landed true, the refused
  // items in `rejected`), as crew relays it with the bound document's project stamped on.
  const partial = { document_id: 'plan', project_id: 'notes', version: 2, applied: ['headline'], rejected: [{ selector: 'slide-1-list-item-1', reason: 'inv2-would-drop-wids:slide-1-paragraph-2,slide-1-paragraph-3' }], stale: ['footer'], awaiting_structural: 0, structural_items: [], landed: true, unchanged: false, base_version: 1, feedback_file: '_v2.md' };
  const items = [
    { selector: 'headline', type: 'content-edit' as const, value: 'New', before: 'Old' },
    { selector: 'slide-1-list-item-1', type: 'content-edit' as const, value: 'Done', before: 'Todo' },
    { selector: 'footer', type: 'content-edit' as const, value: 'Bye', before: 'Hi' },
  ];

  it.each([undefined, null, false, 1, 'true', {}])('uses the legacy send when the fresh manifest has feedback_receipt %j', async (flag) => {
    api.manifests = [
      { head: 1, versions: [entry(1, null)], feedback_receipt: true },
      { head: 1, versions: [entry(1, null)], feedback_receipt: flag },
      { head: 2, versions: [entry(1, null), entry(2, 1, true)] },
    ];
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { settleMs: 0 });
    await a.refresh();
    expect(await a.write(1, items)).toEqual({ version: 2 });
    expect(api.events).toStrictEqual([{ event_type: 'wicked.interactive.feedback.submitted', payload: { document_id: 'plan', version: 1, author: 'studio', items } }]);
    expect(await a.undo(2)).toMatchObject({ undone: true });
    expect(api.forks).toEqual([{ from: 1, expectHead: 2 }]);
  });

  it.each([
    { ok: true },
    { ok: true, feedback_receipt: false, correlation_id: 'mine' },
    { ok: true, feedback_receipt: 'true', correlation_id: 'mine' },
    { ok: true, feedback_receipt: true },
    { ok: true, feedback_receipt: true, correlation_id: ' ' },
    { ok: false, feedback_receipt: true, correlation_id: 'mine' },
  ])('never claims a peer child when an advertised receipt is lost or malformed (%j)', async (ack) => {
    api.acknowledge = () => ack;
    api.manifests = [
      { head: 1, versions: [entry(1, null)] },
      { head: 1, versions: [entry(1, null)], feedback_receipt: true },
      { head: 2, versions: [entry(1, null), entry(2, 1, true)] },
    ];
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 500, settleMs: 0 });
    await a.refresh();
    expect(await a.write(1, items)).toMatchObject({ error: 'unavailable', message: expect.stringContaining('could not confirm') });
    expect(a.writes.size).toBe(0);
    expect(a.made.size).toBe(0);
    expect(api.forks).toHaveLength(0);
  });

  it('takes the exact version and partial-edit details from its own receipt', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    api.acknowledge = () => {
      publishCoreEvent(processed(partial, 'mine') as never);
      return { ok: true, feedback_receipt: true, correlation_id: 'mine' };
    };
    api.manifests = [{ head: 1, versions: [entry(1, null)], feedback_receipt: true }, { head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 1, true)] }];
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page');
    expect(await a.write(1, items)).toMatchObject({ version: 2, notApplied: { items: expect.any(Array) }, moved: { head: 3 } });
    expect([...a.writes.keys()]).toEqual([2]);
  });

  it('studio#1252: a partly refused batch answers its version AND what was not applied, with the reasons', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const writing = a.write(1, items);
    await vi.waitFor(() => expect(api.events).toHaveLength(1));
    publishCoreEvent(processed(partial) as never);
    expect(await writing).toEqual({
      version: 2,
      notApplied: {
        items: [{ selector: 'slide-1-list-item-1', reason: 'inv2-would-drop-wids:slide-1-paragraph-2,slide-1-paragraph-3' }, { selector: 'footer', reason: 'stale' }],
        words: 'it would remove 2 parts nested inside what you edited; the part you edited changed since you opened it',
      },
    });
    expect(a.writes.get(2)).toBe(1);
    expect(a.head).toBe(2);
  });

  it('studio#1252: the frame may come after the manifest shows the version; it is waited for', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const writing = a.write(1, items);
    await vi.waitFor(() => expect(api.manifests).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 300));
    publishCoreEvent(processed(partial) as never);
    expect(await writing).toMatchObject({ version: 2, notApplied: { items: [{ selector: 'slide-1-list-item-1' }, { selector: 'footer' }] } });
  });

  it('xreview r2: a refresh that moves the head on during the settle wait is kept; the reply says the head moved', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const heads: number[] = [];
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', (h) => heads.push(h), { pollForMs: 20_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }, { head: 3, versions: [entry(1, null), entry(2, 1, true), entry(3, 2)] }];
    await a.refresh();
    const writing = a.write(1, items);
    // The poll has seen v2 (head 2); the card's own refresh then reads a helper's v3 while the write waits for its frame.
    await vi.waitFor(() => expect(api.manifests).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 100));
    await a.refresh();
    expect(a.head).toBe(3);
    publishCoreEvent(processed(partial) as never);
    expect(await writing).toMatchObject({ version: 2, moved: { head: 3, kind: 'generated' } });
    expect(a.head).toBe(3);
    expect(heads.at(-1)).toBe(3);
  });

  it('studio#1252: a batch that applied every item answers its version alone, without waiting out the settle window', async () => {
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const a = new InteractiveDocAdapter('notes', 'plan', 'The plan', 'page', undefined, { pollForMs: 20_000, settleMs: 10_000 });
    api.manifests = [{ head: 1, versions: [entry(1, null)] }, { head: 1, versions: [entry(1, null)] }, { head: 2, versions: [entry(1, null), entry(2, 1, true)] }];
    await a.refresh();
    const t0 = Date.now();
    const writing = a.write(1, items.slice(0, 1));
    await vi.waitFor(() => expect(api.events).toHaveLength(1));
    // Another document's partial frame, and one for another version, are not this edit's.
    publishCoreEvent(processed({ ...partial, document_id: 'other' }) as never);
    publishCoreEvent(processed({ ...partial, version: 7 }) as never);
    publishCoreEvent(processed({ ...partial, applied: ['headline'], rejected: [], stale: [] }) as never);
    expect(await writing).toEqual({ version: 2 });
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('the reasons read in plain words', async () => {
    const { editRefusalWords } = await import('../src/editors/interactiveDocAdapter.js');
    expect(editRefusalWords({ rejected: [{ selector: 'a', reason: 'inv2-would-drop-wids:x' }], stale: [], unchanged: true })).toBe('the page refused this edit: it would remove a part nested inside what you edited');
    expect(editRefusalWords({ rejected: [{ selector: 'a', reason: 'inv2-would-drop-wids:p:one,p:two' }], stale: [], unchanged: true })).toBe('the page refused this edit: it would remove 2 parts nested inside what you edited');
    expect(editRefusalWords({ rejected: [{ selector: 'a', reason: 'selector-not-found' }], stale: ['b'], unchanged: false })).toBe('the page refused this edit: the part you edited is not in this version; the part you edited changed since you opened it');
    expect(editRefusalWords({ rejected: [{ selector: 'a', reason: 'something-new:x' }], stale: [], unchanged: false })).toBe('the page refused this edit');
    expect(editRefusalWords({ rejected: [], stale: [], unchanged: true })).toBe('the page already says that, so nothing changed');
  });
});

it('uses interactive no_visible_change refusal words', async () => {
  api.manifests = [{ head: 1, versions: [entry(1, null)] }];
  const message = 'This theme changes nothing you can see. Draft it again to restyle it.';
  api.theme.mockResolvedValue({ written: false, version: null, unchanged: true, reason: 'no_visible_change', message });
  const a = new InteractiveDocAdapter('notes', 'plan', 'The plan');
  expect(await a.theme(1, {})).toEqual({ error: 'refused', message });
});

/** One document behind the engine's bridge: each batch is applied to the CURRENT head, in order, and its outcome is
 *  announced with the request's correlation id. A batch that names `expect_head` is refused when the head moved. */
describe('InteractiveDocAdapter: two people on one document, with receipts', () => {
  type Item = { selector: string; value: string; before: string };
  const text = (selector: string, value: string) => [{ selector, type: 'content-edit' as const, value, before: `old ${selector}` }];

  async function engine(opts: { hold?: number; lose?: (id: string) => boolean } = {}) {
    const { getVersions, postEvent } = await import('../src/api/interactive.js');
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const pages = new Map<number, Record<string, string>>([[1, { a: 'old a', b: 'old b' }]]);
    const versions = [entry(1, null)];
    const head = () => versions.at(-1)!.version;
    const publish = (correlation_id: string, event_type: string, payload: Record<string, unknown>) => {
      if (opts.lose?.(correlation_id) !== true) publishCoreEvent({ type: 'interactiveEvent', event: { event_type, correlation_id, payload: { document_id: 'plan', project_id: 'notes', ...payload } } } as never);
    };
    const apply = (id: string, payload: { expect_head?: number; items: Item[] }) => {
      if (payload.expect_head !== undefined && payload.expect_head !== head()) {
        publish(id, 'wicked.interactive.status.posted', { state: 'error', code: 'head_moved', head: head(), message: 'moved' });
        return;
      }
      const base = head();
      const page = { ...pages.get(base)! };
      const stale = payload.items.filter((i) => page[i.selector] !== i.before).map((i) => i.selector);
      for (const i of payload.items) if (!stale.includes(i.selector)) page[i.selector] = i.value;
      const landed = stale.length < payload.items.length;
      if (landed) { pages.set(base + 1, page); versions.push(entry(base + 1, base, true)); }
      publish(id, 'wicked.interactive.feedback.processed', { version: base + 1, applied: [], rejected: [], stale, landed, unchanged: !landed, base_version: base });
    };
    vi.mocked(getVersions).mockImplementation(async () => ({ head: head(), feedback_receipt: true, versions: [...versions] }));
    // The first `hold` batches are applied together, in the order they were sent: every sender read the same head.
    const queue: (() => void)[] = [];
    let sent = 0;
    vi.mocked(postEvent).mockImplementation(async (_p, evt) => {
      sent += 1;
      const id = `request-${sent}`;
      queue.push(() => apply(id, evt.payload as never));
      if (sent >= (opts.hold ?? 1)) for (const run of queue.splice(0)) run();
      return { ok: true, event_id: id, correlation_id: id, feedback_receipt: true } as const;
    });
    /** A helper's version: no feedback batch made it, so no receipt names it. */
    const helper = () => { const base = head(); pages.set(base + 1, { ...pages.get(base)!, a: 'helper a' }); versions.push(entry(base + 1, base)); };
    return { pages, head, helper };
  }
  const adapter = (o = {}) => new InteractiveDocAdapter('notes', 'plan', 'Plan', 'page', undefined, { pollForMs: 4_000, ...o });

  afterEach(async () => {
    const { getVersions, postEvent } = await import('../src/api/interactive.js');
    vi.mocked(getVersions).mockImplementation(async () => (api.manifests.length > 1 ? api.manifests.shift()! : api.manifests[0]!) as never);
    vi.mocked(postEvent).mockImplementation(async (_p, evt) => { api.events.push(evt); return api.acknowledge() as never; });
  });

  it('saves both edits to different paragraphs, and Undo of the later one keeps the earlier one', async () => {
    const doc = await engine({ hold: 2 });
    const [first, second] = [adapter(), adapter()];
    const results = await Promise.all([first.write(1, text('a', 'new a')), second.write(1, text('b', 'new b'))]);
    expect(results).toMatchObject([{ version: 2 }, { version: 3 }]);
    expect(doc.pages.get(doc.head())).toEqual({ a: 'new a', b: 'new b' });
    api.forkAnswer = { version: 4 };
    await second.undo(3);
    // Version 2 holds the first person's edit; version 1 would drop it.
    expect(api.forks).toEqual([{ from: 2, expectHead: 3 }]);
  });

  it('saves both edits when a refresh sees the other one while this edit is being prepared', async () => {
    const doc = await engine();
    const { getVersions } = await import('../src/api/interactive.js');
    const [mine, other] = [adapter(), adapter()];
    await mine.refresh();
    const older = await getVersions('notes', 'plan');
    let prepared!: (m: typeof older) => void;
    vi.mocked(getVersions).mockReturnValueOnce(new Promise((done) => { prepared = done; }));
    const writing = mine.write(1, text('a', 'new a'));
    expect(await other.write(1, text('b', 'new b'))).toMatchObject({ version: 2 });
    await mine.refresh();
    prepared(older);
    expect(await writing).toMatchObject({ version: 3 });
    expect(doc.pages.get(doc.head())).toEqual({ a: 'new a', b: 'new b' });
    expect([...mine.writes]).toEqual([[3, 2]]);
  });

  it('reports at once that the same paragraph was changed first by someone else', async () => {
    const doc = await engine({ hold: 2 });
    const [first, second] = [adapter(), adapter()];
    const t0 = Date.now();
    const results = await Promise.all([first.write(1, text('a', 'mine')), second.write(1, text('a', 'theirs'))]);
    expect(results).toMatchObject([{ version: 2 }, { error: 'refused', message: expect.stringContaining('changed since you opened it') }]);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(doc.pages.get(doc.head())).toEqual({ a: 'mine', b: 'old b' });
  });

  it('confirms an edit whose confirmation event was lost after the short wait, with its Undo', async () => {
    await engine({ lose: () => true });
    const a = adapter();
    const t0 = Date.now();
    expect(await a.write(1, text('a', 'new a'))).toEqual({ version: 2 });
    expect(Date.now() - t0).toBeLessThan(3_000);
    api.forkAnswer = { version: 3 };
    expect(await a.undo(2)).toMatchObject({ undone: true });
    expect(api.forks).toEqual([{ from: 1, expectHead: 2 }]);
  });

  it('a lost confirmation never takes the version another request is known to have made', async () => {
    await engine({ hold: 2, lose: (id) => id === 'request-2' });
    const [first, second] = [adapter(), adapter()];
    expect(await Promise.all([first.write(1, text('a', 'new a')), second.write(1, text('b', 'new b'))])).toMatchObject([{ version: 2 }, { version: 3 }]);
    expect([...second.writes]).toEqual([[3, 2]]);
    // Nothing of its own landed: the other person's version is news, not this edit.
    await engine({ hold: 2, lose: (id) => id === 'request-2' });
    const [third, fourth] = [adapter(), adapter({ pollForMs: 1_000, settleMs: 0 })];
    expect(await Promise.all([third.write(1, text('a', 'mine')), fourth.write(1, text('a', 'theirs'))])).toMatchObject([{ version: 2 }, { error: 'stale', head: 2 }]);
    expect(fourth.writes.size).toBe(0);
  });

  it('never takes another person\'s edit made on a helper\'s version when its own was refused and both receipts are lost', async () => {
    const doc = await engine({ hold: 2, lose: () => true });
    const { postEvent } = await import('../src/api/interactive.js');
    const send = vi.mocked(postEvent).getMockImplementation()!;
    // Both people read version 1, then a helper lands version 2 before either edit is applied.
    vi.mocked(postEvent).mockImplementationOnce(async (p, evt) => { doc.helper(); return send(p, evt); });
    const mine = adapter({ pollForMs: 2_500 });
    const [refused] = await Promise.all([mine.write(1, text('a', 'mine')), adapter({ pollForMs: 2_500 }).write(1, text('b', 'theirs'))]);
    expect(doc.pages.get(3)).toEqual({ a: 'helper a', b: 'theirs' });
    expect(refused).toMatchObject({ error: 'stale', head: 3 });
    expect(mine.writes.size).toBe(0);
    expect(mine.made.size).toBe(0);
  });

  it('never takes a helper\'s version made from an older version than this edit\'s base', async () => {
    const { getVersions, postEvent } = await import('../src/api/interactive.js');
    let versions = [entry(1, null), entry(2, 1, true), entry(3, 2, true)];
    vi.mocked(getVersions).mockImplementation(async () => ({ head: versions.length, feedback_receipt: true, versions }));
    // The helper was asked at version 1. This edit, made on version 3, is refused and its receipt is lost.
    vi.mocked(postEvent).mockImplementation(async () => {
      versions = [...versions, entry(4, 1, true)];
      return { ok: true, event_id: 'e', correlation_id: 'mine', feedback_receipt: true } as const;
    });
    const a = adapter({ pollForMs: 2_500 });
    expect(await a.write(3, text('a', 'mine'))).toMatchObject({ error: 'stale', head: 4 });
    expect(a.writes.size).toBe(0);
    expect(a.made.size).toBe(0);
  });

  it('with both receipts lost, two edits are both saved and an Undo that names the other person\'s version is refused', async () => {
    const doc = await engine({ hold: 2, lose: () => true });
    const [first, second] = [adapter(), adapter()];
    const results = await Promise.all([first.write(1, text('a', 'new a')), second.write(1, text('b', 'new b'))]);
    // Without a receipt the second person is told version 2, as with an older engine; theirs is version 3.
    expect(results).toMatchObject([{ version: 2, moved: { head: 3 } }, { version: 2, moved: { head: 3 } }]);
    expect(doc.pages.get(doc.head())).toEqual({ a: 'new a', b: 'new b' });
    api.forkAnswer = { headMoved: 3 };
    expect(await second.undo(2)).toMatchObject({ error: 'head_moved', head: 3 });
    expect(api.forks).toEqual([{ from: 1, expectHead: 2 }]);
  });

  it('another person\'s earlier version does not use up the wait for this edit\'s receipt', async () => {
    const { getVersions, postEvent } = await import('../src/api/interactive.js');
    const { publishCoreEvent } = await import('../src/hooks/eventTap.js');
    const receipt = (correlation_id: string, version: number, stale: string[]) => publishCoreEvent({ type: 'interactiveEvent', event: { event_type: 'wicked.interactive.feedback.processed', correlation_id, payload: { document_id: 'plan', project_id: 'notes', version, base_version: version - 1, landed: true, stale } } } as never);
    let versions = [entry(1, null)];
    vi.mocked(getVersions).mockImplementation(async () => ({ head: versions.length, feedback_receipt: true, versions }));
    vi.mocked(postEvent).mockImplementation(async () => {
      versions = [...versions, entry(2, 1, true)];
      setTimeout(() => { versions = [...versions, entry(3, 2, true)]; receipt('theirs', 2, []); }, 600);
      setTimeout(() => receipt('mine', 3, ['b']), 1_000);
      return { ok: true, event_id: 'e', correlation_id: 'mine', feedback_receipt: true } as const;
    });
    // Its receipt says which part was left out, so the version alone would be a false "saved".
    expect(await adapter({ settleMs: 800 }).write(1, [...text('a', 'new a'), ...text('b', 'new b')])).toMatchObject({ version: 3, notApplied: { items: [{ selector: 'b', reason: 'stale' }] } });
  });

  it.each([new TypeError('Failed to fetch'), new ApiError(502, 'Bad Gateway')])('asks to check the versions when the reply to a saved edit is lost (%s)', async (lost) => {
    const doc = await engine();
    const { postEvent } = await import('../src/api/interactive.js');
    const save = vi.mocked(postEvent).getMockImplementation()!;
    vi.mocked(postEvent).mockImplementation(async (p, evt) => { await save(p, evt); throw lost; });
    expect(await adapter().write(1, text('a', 'new a'))).toMatchObject({ error: 'unavailable', message: expect.stringContaining('Check the versions') });
    expect(doc.head()).toBe(2);
  });
});

describe('Undo while another person saves', () => {
  it.each(['thread line', 'plugin'] as const)('the %s Undo never makes a version that landed after it undoable', async (from) => {
    const { getVersions, postFork } = await import('../src/api/interactive.js');
    const adapter = new InteractiveDocAdapter('notes', 'plan', 'Plan');
    const container = document.body.appendChild(document.createElement('div'));
    const host = new EditorHost({
      container, src: 'about:blank', editor: 'acme', version: '0.1.0', name: 'Acme', title: 'Acme: a page', size: 'pane', grants: ['artifact.read', 'artifact.write'],
      theme: {}, prefs: { reducedMotion: false, techDetails: false, locale: 'en' }, firstParty: false, adapter, activation: () => false,
      ui: { chips: vi.fn(), draft: vi.fn(), typed: vi.fn(), key: vi.fn(), morph: vi.fn(), status: vi.fn(), notes: vi.fn(), thread: vi.fn(), fullscreen: vi.fn(async () => true), torn: vi.fn(), log: vi.fn() },
    });
    host.mount();
    try {
      let port: MessagePort | null = null;
      vi.spyOn(host.frame.contentWindow!, 'postMessage').mockImplementation(((_m: unknown, _o: unknown, tr?: Transferable[]) => { port = tr?.[0] as MessagePort; }) as never);
      const wire = (type: string, payload: unknown, id?: string) => ({ p: 'wicked.editor', v: 1, type, payload, ...(id === undefined ? {} : { id }) });
      window.dispatchEvent(new MessageEvent('message', { data: wire('plugin.ready', { editor: 'acme', version: '0.1.0', protocol: [1] }), source: host.frame.contentWindow }));
      const replies = new Map<string, unknown>();
      port!.onmessage = (m) => { const d = m.data as { re?: string }; if (d.re !== undefined) replies.set(d.re, d); };
      const undo = async (version: number): Promise<unknown> => {
        if (from === 'thread line') return host.undo(version);
        port!.postMessage(wire('version.undo', { version }, `undo-${version}`));
        await vi.waitFor(() => expect(replies.has(`undo-${version}`)).toBe(true));
        return replies.get(`undo-${version}`);
      };

      // This editor wrote version 2. Its Undo makes 3, a peer saves 4, and a refresh sees 4 before the Undo's reply.
      const before = [entry(1, null), entry(2, 1, true)];
      vi.mocked(getVersions).mockResolvedValueOnce({ head: 2, versions: before });
      await adapter.refresh();
      host.adopt(2);
      let answer!: (v: { version: number; parent: number }) => void;
      vi.mocked(postFork).mockReturnValueOnce(new Promise((done) => { answer = done; }));
      const calls = vi.mocked(postFork).mock.calls.length;
      const undoing = undo(2);
      await vi.waitFor(() => expect(vi.mocked(postFork).mock.calls.length).toBe(calls + 1));
      const manifest = { head: 4, versions: [...before, entry(3, 1), entry(4, 3, true)] };
      vi.mocked(getVersions).mockResolvedValueOnce(manifest);
      await adapter.refresh();
      answer({ version: 3, parent: 1 });
      await undoing;

      expect(JSON.stringify(await undo(4))).toContain('only a version this editor wrote');
      expect(api.forks).toEqual([]);
      // Its own version 3 is guarded by the engine, which knows the newer head.
      api.forkAnswer = { headMoved: 4 };
      api.manifests = [manifest];
      expect(JSON.stringify(await undo(3))).toContain('head_moved');
      expect(api.forks).toEqual([{ from: 1, expectHead: 3 }]);
    } finally { host.teardown('done'); container.remove(); }
  });
});
