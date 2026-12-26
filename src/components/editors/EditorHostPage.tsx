import { useEffect, useMemo, useRef, useState } from 'react';
import type { CoreEvent } from '../../api/types.js';
import { listEditors, type RunPluginView } from '../../api/editors.js';
import { parsePanels } from '../../board/runPluginPanels.js';
import { RunEventFeed, type EventsBatch } from '../../editors/runEvents.js';
import { runPattern } from '../../store/runPlugins.js';
import { api, apiBase } from '../../api/client.js';
import { EditorHost, sizeOfSurface, type HostLogEntry, type Surface } from '../../editors/host.js';
import type { FullMode } from '../../editors/surfaces.js';
import { InsightsAdapter } from '../../editors/insightsAdapter.js';
import { hasEditorSample, SAMPLE_INSIGHTS } from '../../editors/fixtures/insights.js';
import { FakeDocAdapter, SAMPLE_DECK, SAMPLE_PAGE } from '../../editors/fakeAdapter.js';
import { bundleUrl, fetchGrants, type Chip } from '../../editors/model.js';
import { grantNote } from '../editorHost/GrantNote.js';
import { PERMISSIONS, SIZES, type PermissionId, type Size } from '../../editors/protocol.js';
import { readThemeTokens } from '../../editors/theme.js';
import { ambientProjectId } from '../../hooks/ambientProject.js';
import { EditorTestPagePicker } from './EditorPluginsSettings.js';
import { EditorSurfacesView } from '../editorHost/EditorSurfacesView.js';
import { FakeSurfaceAdapter } from '../../editors/adapters/fake.js';
import { AppHostView } from '../editorHost/AppHostView.js';

/**
 * THE EDITOR HOST PAGE (DES-EDITOR-PLUGINS-001 §10 step 2, §12.1; slice EP-P1): one editor plugin in
 * its sandboxed frame, behind a dev route, with no user surface yet (EP-P2 places the first plugin).
 *
 *  - `/editors/dev?editor=&version=&sha=` loads a plugin from crew's bundle route (EP-C1, or a
 *    fixture of it) over the scripted in-memory page adapter, with grants from crew's decided set.
 *  - `/editors/conformance?…&grants=a,b` is the conformance host the harness drives (§12.1): the same
 *    host, with the grant set given in the address and `window.__wickedEditor` exposing the log,
 *    the adapter and host-side controls (size, theme, an agent version, raw messages for fuzzing).
 *  - `/editors/conformance?plugin=&version=&sha=&observe=&samples=` drives protocol-3 run events,
 *    with replay and remount controls exposed through `window.__wickedRunPlugin`.
 *
 * Everything around the frame is host-drawn: the header, the size controls, the composer the chips
 * and typing land in, the thread lines, and "Reload it".
 */

interface Page {
  editor: string;
  version: string;
  sha: string;
  title: string;
  grants: PermissionId[] | null;
  firstParty: boolean;
  /** The requested sample kind; kinds without a sample are explained before mounting. */
  kind: string;
  /** DES-APPS-001 K4, kind `app`: crew's app to open (`?app=<slug>`), else the named sample (`?sample=`). */
  app: string | null;
  sample: string | null;
  /** Protocol 2 (conformance only): the surface this instance is, its options tab, its full-screen mode. */
  surface: Surface | null;
  tab: string | null;
  mode: FullMode | null;
  /** studio#1516 (dev only): a job's file to open, read-only, in an editor whose kind has no sample (`?run=&path=`). */
  file: { run: string; path: string } | null;
}

/** The test page's read of a job's file (studio#1516). */
type FileRead =
  | { state: 'loading' }
  | { state: 'refused'; text: string }
  | { state: 'ok'; adapter: FakeSurfaceAdapter; name: string };

const FILE_LOADING: FileRead = { state: 'loading' };

function sizeInWords(n: number): string {
  if (n < 1024) return `${n} bytes`;
  return n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function readPage(search: string, mode: 'dev' | 'conformance'): Page {
  const q = new URLSearchParams(search);
  // Grants in the address are the CONFORMANCE host's scripted set only; the dev host always asks
  // crew for its decided set (codex).
  const grants = mode === 'conformance' ? q.get('grants') : null;
  const editor = q.get('editor') ?? '';
  const run = q.get('run') ?? '';
  const path = q.get('path') ?? '';
  const kind = q.get('kind') ?? 'page';
  return {
    editor,
    version: q.get('version') ?? '',
    sha: q.get('sha') ?? '',
    title: q.get('title') ?? (editor === '' ? 'Editor' : editor),
    grants: grants === null ? null : grants.split(',').filter((g): g is PermissionId => PERMISSIONS.includes(g as PermissionId)),
    firstParty: editor.startsWith('wicked-'),
    kind,
    app: q.get('app'),
    sample: q.get('sample'),
    surface: mode === 'conformance' && ['card', 'options', 'full'].includes(q.get('surface') ?? '') ? q.get('surface') as Surface : null,
    // A tab only for an options instance; the host checks it against the declared plugin tabs (codex h3-seam r1 P3).
    tab: mode === 'conformance' && q.get('surface') === 'options' ? q.get('tab') : null,
    mode: mode === 'conformance' && (q.get('mode') === 'simple' || q.get('mode') === 'advanced') ? q.get('mode') as FullMode : null,
    file: mode === 'dev' && run !== '' && path !== '' && !hasEditorSample(kind) ? { run, path } : null,
  };
}

declare global {
  interface Window {
    __wickedRunPlugin?: {
      log: HostLogEntry[];
      delivered: Array<{ mount: number; replay: boolean; gap?: string; rows: Array<{ id: string; topic: string }> }>;
      host(): { alive: boolean; negotiated: number | null } | null;
      feed(): { history: number; held: number; emitted: number };
      emit(n?: number): number;
      remount(): void;
    };
    __wickedEditor?: {
      log: HostLogEntry[];
      adapter: FakeDocAdapter | InsightsAdapter;
      host: () => EditorHost | null;
      setSize: (s: Size) => void;
      setTheme: (t: Record<string, string>) => void;
      agentVersion: () => void;
      inject: (msg: unknown) => void;
      composer: () => { text: string; chips: Chip[]; drafted: { text: string; chips: Chip[] }[]; keys: string[]; thread: string[]; status: string | null; notes: number };
      /** Protocol 2: the newest accepted options values per controls tab (conformance case 15). */
      optionsValues: () => Record<string, Record<string, unknown>>;
    };
  }
}

function ArtifactHostPage({ mode, navigate }: { mode: 'dev' | 'conformance'; navigate?: (path: string) => void }): React.ReactElement {
  // The page is its address: a different query (back/forward between two editors) is a different page.
  const search = window.location.search;
  const page = useMemo(() => readPage(search, mode), [search, mode]);
  const container = useRef<HTMLDivElement | null>(null);
  const frameBox = useRef<HTMLDivElement | null>(null);
  const composerBox = useRef<HTMLTextAreaElement | null>(null);
  const [mountKey, setMountKey] = useState(0);
  const [showProtocol, setShowProtocol] = useState(false);
  const [size, setSize] = useState<Size>(page.surface !== null ? sizeOfSurface(page.surface) : 'pane');
  // A new address (another surface, or the dev page) starts at its own size, not the last one's (codex h3-seam r1 P2).
  // Keyed by the address itself (`page` is memoized on the search and the route mode): any new address, even one with
  // the same default, starts at its own size (codex h3-seam r2 P2).
  const [sizeFor, setSizeFor] = useState(page);
  if (sizeFor !== page) { setSizeFor(page); setSize(page.surface !== null ? sizeOfSurface(page.surface) : 'pane'); }
  const [torn, setTorn] = useState<string | null>(null);
  const [note, setNote] = useState<React.ReactNode>(null);
  const [chips, setChips] = useState<Chip[]>([]);
  const [drafted, setDrafted] = useState<{ text: string; chips: Chip[] }[]>([]);
  const [thread, setThread] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [notes, setNotes] = useState(0);
  const [text, setText] = useState('');
  const keys = useRef<string[]>([]);
  const log = useRef<HostLogEntry[]>([]);
  const optionsSeen = useRef<Record<string, Record<string, unknown>>>({});
  const hostRef = useRef<EditorHost | null>(null);
  // studio#1516: the job's file, read once per address through crew's contained file route; the editor gets it whole
  // and read-only (no write route for a job's file: a change to it goes through a job).
  const [fileRead, setFileRead] = useState<{ page: Page; read: FileRead } | null>(null);
  useEffect(() => {
    const f = page.file;
    if (f === null) return;
    let live = true;
    setFileRead({ page, read: { state: 'loading' } });
    const name = f.path.split(/[\\/]/u).filter((x) => x !== '').pop() ?? f.path;
    api.getRunFile(f.run, f.path)
      .then((r) => {
        if (!live) return;
        if (r.binary) setFileRead({ page, read: { state: 'refused', text: 'This is a binary file, so an editor cannot open it.' } });
        else if (r.truncated) setFileRead({ page, read: { state: 'refused', text: `This file is too large to open in an editor here (${sizeInWords(r.size)}); only part of it could be read.` } });
        else setFileRead({ page, read: { state: 'ok', name, adapter: FakeSurfaceAdapter.ofFile({ kind: page.kind, title: name }, r.content) } });
      })
      .catch((e: unknown) => {
        if (live) setFileRead({ page, read: { state: 'refused', text: `Couldn’t read this file: ${e instanceof Error ? e.message : String(e)}` } });
      });
    return () => { live = false; };
  }, [page]);
  const file: FileRead | null = page.file === null ? null : fileRead?.page === page ? fileRead.read : FILE_LOADING;
  const fileAdapter = file?.state === 'ok' ? file.adapter : null;
  // One object per read (the surfaces view keys its binding on it): a re-render never remounts the card.
  const surfaceFile = useMemo(() => (file?.state === 'ok' && page.file !== null
    ? { adapter: file.adapter, name: file.name, key: `${page.file.run}:${page.file.path}` } : undefined), [file, page]);
  const adapter = useMemo(() => (fileAdapter !== null ? fileAdapter : page.kind === 'run-insights' ? new InsightsAdapter(SAMPLE_INSIGHTS) : page.kind === 'deck'
    ? new FakeDocAdapter(SAMPLE_DECK, 'Library room booking (deck)', { kind: 'deck' })
    : new FakeDocAdapter(SAMPLE_PAGE)), [page.kind, fileAdapter]);
  const live = useRef({ text, chips, drafted, thread, status, notes });
  live.current = { text, chips, drafted, thread, status, notes };

  useEffect(() => {
    if ((!hasEditorSample(page.kind) && fileAdapter === null) || page.editor === '' || page.version === '' || page.sha === '' || frameBox.current === null) return;
    let cancelled = false;
    setTorn(null);
    const start = async (): Promise<void> => {
      const decided = page.grants !== null ? { grants: page.grants, note: null } : await fetchGrants(page.editor, page.version, page.sha, null);
      if (cancelled || frameBox.current === null) return;
      setNote(grantNote(decided, navigate));
      const host = new EditorHost({
        container: frameBox.current,
        src: bundleUrl(apiBase(), page.editor, page.version, page.sha),
        editor: page.editor,
        version: page.version,
        name: page.title,
        title: `${page.title}: ${adapter.artifact().title}, version ${adapter.artifact().version}`,
        size,
        grants: decided.grants,
        ...(page.grants === null ? { regrant: async () => (await fetchGrants(page.editor, page.version, page.sha, null)).grants } : {}),
        theme: readThemeTokens(),
        prefs: { reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, techDetails: false, locale: navigator.language },
        firstParty: page.firstParty,
        adapter,
        ...(page.surface !== null ? { surface: page.surface } : {}),
        ...(page.tab !== null ? { tab: page.tab } : {}),
        ...(page.mode !== null ? { mode: page.mode } : {}),
        ui: {
          chips: (c) => setChips(c),
          draft: (t, c) => setDrafted((d) => [...d, { text: t, chips: c }]),
          typed: (g) => {
            setText((t) => t + g);
            // Focus moves NOW, so the rest of the typing goes straight to the composer.
            composerBox.current?.focus();
          },
          key: (k) => {
            keys.current.push(k);
            if (k === 'Escape') setSize((s) => (s === 'full' ? 'pane' : s));
          },
          morph: (to) => setSize(to),
          status: (line) => setStatus(line),
          notes: (n) => setNotes(n),
          thread: (line) => setThread((t) => [...t, line]),
          fullscreen: async () => {
            const el = container.current;
            if (el === null || document.fullscreenEnabled === false) return false;
            try { await el.requestFullscreen(); return true; } catch { return false; }
          },
          torn: (reason) => setTorn(reason),
          log: (e) => { log.current.push(e); },
          optionsValues: (tab, values) => { optionsSeen.current[tab] = values; },
        },
      });
      hostRef.current = host;
      host.mount();
    };
    void start();
    return () => {
      cancelled = true;
      hostRef.current?.teardown('The editor was closed');
      hostRef.current = null;
    };
    // Size changes are posted to the live frame below; a remount is only "Reload it".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, adapter, mountKey]);

  useEffect(() => { hostRef.current?.setSize(size); }, [size]);

  useEffect(() => {
    window.__wickedEditor = {
      log: log.current,
      adapter,
      host: () => hostRef.current,
      setSize: (s) => setSize(s),
      setTheme: (t) => hostRef.current?.setTheme(t),
      agentVersion: () => { if (adapter instanceof FakeDocAdapter) { const v = adapter.agentEdit(); hostRef.current?.artifactChanged(v, 'generated'); } },
      inject: (msg) => hostRef.current?.inject(msg),
      composer: () => ({ ...live.current, keys: [...keys.current] }),
      optionsValues: () => ({ ...optionsSeen.current }),
    };
    return () => { delete window.__wickedEditor; };
  }, [adapter]);

  if (page.editor === '' || page.version === '' || page.sha === '') {
    // UX audit row 39: with no editor named, the test page lists the installed ones to open (X3).
    return (
      // A single scrolling column (codex): not the two-column host frame, which reserves the host's side panel.
      <div data-testid="editor-host-page" data-mode={mode} className="flex-1 min-w-0 overflow-y-auto">
        <EditorTestPagePicker project={ambientProjectId('', search)} navigate={navigate ?? ((p) => { history.pushState(null, '', p); window.dispatchEvent(new PopStateEvent('popstate')); })} />
      </div>
    );
  }

  if (file !== null && file.state !== 'ok') {
    return (
      <div data-testid="editor-host-page" className="wk-editor-page">
        {file.state === 'loading'
          ? <p data-testid="editor-file-loading" className="wk-host-note">Loading the file…</p>
          : <p data-testid="editor-file-refused" className="wk-host-note">{file.text}</p>}
      </div>
    );
  }

  if (!hasEditorSample(page.kind) && file === null) {
    return (
      <div data-testid="editor-host-page" className="wk-editor-page">
        <p data-testid="editor-no-sample" className="wk-host-note">The test page has no sample of {page.kind.replace(/-/gu, ' ')} to open this editor on.</p>
        <p data-testid="editor-no-sample-way-in" className="wk-host-note">To open a file in it, open the file from a job’s file list and choose Open in {page.title}.</p>
      </div>
    );
  }

  // DES-APPS-001 K4: an app opens in the app host (its own header, the card dock), on the dev page only. The
  // conformance host keeps its one-frame view (it never holds an app's data permissions).
  if (page.kind === 'app' && mode === 'dev') {
    return (
      <div data-testid="editor-host-page" data-mode={mode} className="wk-editor-page wk-editor-page--app">
        <AppHostView editor={page.editor} version={page.version} sha={page.sha} app={page.app} sample={page.sample} />
      </div>
    );
  }

  return (
    <div data-testid="editor-host-page" data-mode={mode} className="wk-editor-page">
      {page.kind === 'run-insights' && <p className="wk-host-note">This is a sample review with made-up runs.</p>}
      {file?.state === 'ok' && (
        <header data-testid="editor-file-head" className="wk-editor-file-head">
          <h1 className="wk-editor-file-name">{file.name} <span className="wk-editor-file-ro">· Read-only, in {page.title}</span></h1>
          <p data-testid="editor-file-note" className="wk-host-note">This is the file the job wrote. A change to it goes through a job.</p>
        </header>
      )}
      {/* H7: the three surfaces, drawn by the run page's own host components from the plugin's declaration. */}
      {mode === 'dev' && (
        <>
          <EditorSurfacesView editor={page.editor} version={page.version} sha={page.sha} title={page.title} kind={page.kind}
            {...(surfaceFile !== undefined ? { file: surfaceFile } : {})} />
          {/* The one-frame protocol view stays for debugging, folded away (operator: it sat below the surfaces). A job's
              file is not a debugging session: no toggle (studio#1516). */}
          {file === null && <p className="wk-editor-protocol-toggle">
            <button type="button" data-testid="editor-protocol-toggle" aria-expanded={showProtocol} className="wk-since-toggle"
              onClick={() => { setShowProtocol((v) => !v); setMountKey((k) => k + 1); }}>
              {showProtocol ? 'Hide the one-frame protocol view' : 'Show the one-frame protocol view (sizes, log)'}
            </button>
          </p>}
        </>
      )}
      {(mode === 'conformance' || showProtocol) && (<>
      <div ref={container} data-testid="editor-artifact-frame" data-size={size} className={`wk-editor-artifact wk-editor-artifact--${size}`}>
        <header className="wk-editor-head">
          <span className="wk-editor-title">{page.title}</span>
          {status !== null && <span data-testid="editor-status" className="wk-editor-status">{status}</span>}
          <span className="wk-editor-sizes" role="group" aria-label="Size">
            {SIZES.map((s) => (
              <button key={s} type="button" data-testid={`editor-size-${s}`} aria-pressed={size === s} onClick={() => setSize(s)} className="wk-editor-size">{s}</button>
            ))}
          </span>
        </header>
        {note !== null && <p data-testid="editor-grants-note" className="wk-session-grey">{note}</p>}
        {torn !== null ? (
          <p data-testid="editor-torn" className="wk-editor-torn">
            {torn} ·{' '}
            <button type="button" data-testid="editor-reload" onClick={() => setMountKey((k) => k + 1)} className="wk-since-toggle">Reload it</button>
          </p>
        ) : null}
        <div ref={frameBox} key={mountKey} className="wk-editor-frame-box" />
      </div>

      <section className="wk-editor-side" aria-label="Host">
        {thread.length > 0 && (
          <ul data-testid="editor-thread" className="wk-editor-thread">{thread.map((t, i) => <li key={i}>{t}</li>)}</ul>
        )}
        {notes > 0 && <p data-testid="editor-notes" className="wk-session-grey">{notes} note{notes === 1 ? '' : 's'} from this editor (its own, not a check)</p>}
        <div className="wk-editor-composer">
          {chips.length > 0 && (
            <p data-testid="editor-chips" className="wk-editor-chips">
              {chips.map((c, i) => <span key={i} data-testid="editor-chip" className="wk-source-chip">about: {c.label}</span>)}
            </p>
          )}
          {drafted.map((d, i) => (
            <p key={i} data-testid="editor-drafted" className="wk-editor-drafted">Suggested by {page.title}: {d.text}</p>
          ))}
          <textarea
            ref={composerBox}
            data-testid="editor-composer"
            aria-label="Ask or tell studio what to do"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="wk-desk-input"
          />
        </div>
      </section>
      </>)}
    </div>
  );
}


/** The harness uses the same host, bundle route and filtered feed as a job's Details panel. */
function RunPluginConformancePage(): React.ReactElement {
  const search = window.location.search;
  const frameBox = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(search);
    const id = q.get('plugin') ?? '';
    const version = q.get('version') ?? '';
    const sha = q.get('sha') ?? '';
    const topics = [...new Set((q.get('observe') ?? '').split(',').filter(runPattern))];
    const log: HostLogEntry[] = [];
    const delivered: NonNullable<Window['__wickedRunPlugin']>['delivered'] = [];
    let cancelled = false;
    let loaded = false;
    let host: EditorHost | null = null;
    let mount = 0;
    let history: CoreEvent[] = [];
    let held: CoreEvent[] = [];
    let emitted = 0;
    const listeners = new Set<(e: CoreEvent) => void>();
    let panel = 'main';
    const start = (): void => {
      if (!loaded || cancelled || frameBox.current === null) return;
      host?.teardown('The conformance frame was remounted');
      setError(null);
      mount += 1;
      const thisMount = mount;
      const next = new EditorHost({
        container: frameBox.current, src: bundleUrl(apiBase(), id, version, sha),
        editor: id, version, name: id, title: `${id}: run events`, size: 'inline', surface: 'card',
        firstParty: false, grants: [], adapter: new FakeDocAdapter(SAMPLE_PAGE),
        theme: readThemeTokens(), prefs: { reducedMotion: true, techDetails: false, locale: navigator.language },
        events: {
          runId: 'conformance-run', topics, panel: { slot: 'run.details', id: panel },
          subscribe: (deliver) => {
            const feed = new RunEventFeed({
              runId: 'conformance-run', granted: topics,
              history: async (types) => history.filter((e) => types.includes(e.type)),
              live: (on) => { listeners.add(on); return () => { listeners.delete(on); }; },
              deliver: (batch: EventsBatch) => {
                if (!next.connected) return;
                deliver(batch);
                delivered.push({ mount: thisMount, replay: batch.replay,
                  ...(batch.gap !== undefined ? { gap: batch.gap } : {}), rows: batch.rows.map(({ id: rowId, topic }) => ({ id: rowId, topic })) });
              },
            });
            feed.start();
            return () => feed.stop();
          },
        },
        ui: {
          chips: () => undefined, draft: () => undefined, typed: () => undefined, key: () => undefined,
          morph: () => undefined, status: () => undefined, notes: () => undefined, thread: () => undefined,
          // Only the current mount reports: a torn earlier mount (remounted past it) never sets this one's error.
          fullscreen: async () => false, torn: (reason) => { if (!cancelled && host === next) setError(reason); },
          log: (entry) => { log.push(entry); },
          surfaces: (_surfaces, protocol) => { if (protocol !== 3) queueMicrotask(() => { if (host === next) next.teardown('This plugin can’t hear run events'); }); },
        },
      });
      host = next;
      next.mount();
    };
    const controls: NonNullable<Window['__wickedRunPlugin']> = {
      log, delivered,
      host: () => host === null ? null : { alive: host.alive, negotiated: host.connected ? host.negotiated : null },
      feed: () => ({ history: history.length, held: held.length, emitted }),
      emit: (n = held.length) => {
        const count = Number.isFinite(n) ? Math.max(0, Math.min(held.length, Math.floor(n))) : 0;
        const events = held.splice(0, count);
        for (const e of events) { history.push(e); emitted += 1; for (const on of listeners) on(e); }
        return events.length;
      },
      remount: start,
    };
    window.__wickedRunPlugin = controls;
    const load = async (): Promise<void> => {
      if (id === '' || version === '' || !/^[0-9a-f]{64}$/u.test(sha)) throw new Error('Choose a plugin, version and entry hash.');
      const samples = new URL(q.get('samples') ?? '', window.location.href);
      if (!q.get('samples') || samples.origin !== window.location.origin) throw new Error('Samples must come from this page’s origin.');
      const [response, editors] = await Promise.all([fetch(samples.href), listEditors().catch(() => null)]);
      if (!response.ok) throw new Error('The sample events could not be read.');
      const text = await response.text();
      const seqs = new Set<number>();
      const events = text.split(/\r?\n/u).filter((line) => line.trim() !== '').map((line) => {
        const e = JSON.parse(line) as Record<string, unknown>;
        if (e === null || typeof e !== 'object' || e['session'] !== 'conformance-run' || typeof e['type'] !== 'string'
          || typeof e['seq'] !== 'number' || !Number.isFinite(e['seq']) || seqs.has(e['seq']) || typeof e['ts'] !== 'number' || !Number.isFinite(e['ts'])) {
          throw new Error('The sample events need a run, unique sequence numbers and timestamps.');
        }
        seqs.add(e['seq']);
        return e as unknown as CoreEvent;
      });
      if (cancelled) return;
      const row = editors?.find((e) => e.id === id && e.version === version) as RunPluginView | undefined;
      // A standalone harness may serve the entry before registering it; the scaffold's default section is main.
      panel = parsePanels(row?.run_panels).find((p) => p.slot === 'run.details')?.id ?? 'main';
      const half = Math.ceil(events.length / 2);
      history = events.slice(0, half);
      held = events.slice(half);
      loaded = true;
      start();
    };
    void load().catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    return () => {
      cancelled = true;
      host?.teardown('The conformance page was closed');
      if (window.__wickedRunPlugin === controls) delete window.__wickedRunPlugin;
    };
  }, [search]);
  return <main><h1>Run plugin test</h1>{error !== null && <p role="alert">{error}</p>}<div ref={frameBox} /></main>;
}

export function EditorHostPage(props: { mode: 'dev' | 'conformance'; navigate?: (path: string) => void }): React.ReactElement {
  return props.mode === 'conformance' && new URLSearchParams(window.location.search).has('plugin')
    ? <RunPluginConformancePage /> : <ArtifactHostPage {...props} />;
}
