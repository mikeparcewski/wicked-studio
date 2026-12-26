import { useCallback, useEffect, useState } from 'react';
import { listEditors, type EditorView } from '../../api/editors.js';
import { openLaunchWizard } from '../../store/launchWizard.js';
import { EmptyState, PageFrame, Skeleton, StateBanner } from '../ui/index.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { OpenDocumentList } from './OpenDocumentList.js';
import { mcpInspectPath } from '../../api/mcpInspect.js';
import { withProject } from '../../hooks/ambientProject.js';
import { MCP_SERVER_KIND } from '../../api/editors.js';
import { PERMISSION_WORDS } from '../../editors/model.js';

/**
 * The Plugins page (operator 2026-10-12; was Settings → Developer → Editor plugins, ruling X3, 2026-10-10;
 * DES-EDITOR-PLUGINS-001 §3.2).
 *
 * The editors this studio's service has: the built-in ones that ship with studio and the ones a run of
 * the `editor-plugin` workflow installed. A built-in one lists the documents it opens, each opening the
 * real document in it (editors-document, 2026-10-12); every one can also be tried in the editor test
 * page (`/editors/dev`), the real sandboxed host over a sample page. "Create an editor plugin" opens the launch wizard on the editor-plugin workflow (was: put `/workflow-editor-plugin` in the
 * Desk's message box; nothing is sent until you send it.
 *
 * The same list (compact) is the editor test page's empty state.
 */

/** The workflow command the Create button seeds (the core preset `editor-plugin`). */
/** The editor-plugin workflow's id (the launch wizard opens on it). */
export const CREATE_EDITOR_WORKFLOW_ID = 'editor-plugin';


const KIND_WORDS: Record<string, string> = {
  page: 'pages',
  document: 'documents',
  deck: 'decks',
  'demo-video': 'demo videos',
  walkthrough: 'walkthroughs',
  'rfp-response': 'RFP responses',
  app: 'apps',
  [MCP_SERVER_KIND]: 'MCP servers',
};

/** "pages and documents" — the kinds an editor opens, in plain words. */
export function kindsInWords(kinds: readonly string[]): string {
  const words = kinds.map((k) => KIND_WORDS[k] ?? k.replace(/-/g, ' '));
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Every permission in plain words, never an id: what it can do, and its internet access on its own line. */
export function permissionsInWords(permissions: readonly { id: string }[]): { can: string; internet: string | null } {
  const can = permissions.filter((p) => p.id !== 'network.media').map((p) => PERMISSION_WORDS[p.id as keyof typeof PERMISSION_WORDS] ?? p.id);
  return {
    can: can.length === 0 ? 'Asks for nothing.' : `Can: ${can.join(' · ')}`,
    internet: permissions.some((p) => p.id === 'network.media') ? 'Also loads images and fonts from the internet.' : null,
  };
}

/** The kinds a document can be (`editorKindOf`): an editor claiming one of them opens real documents. */
const DOCUMENT_KINDS: readonly string[] = ['page', 'document', 'deck'];

/** The editor test page for one editor. */
export function devHostHref(e: Pick<EditorView, 'id' | 'version' | 'sha256' | 'title'> & { kinds?: readonly string[] }): string {
  const q = new URLSearchParams({ editor: e.id, version: e.version, sha: e.sha256, title: e.title });
  // Choose the content the editor accepts; an unknown kind gets the test page's no-sample explanation.
  // An app editor (DES-APPS-001 K4) opens over a sample app, or crew's own app when the page names one.
  if (e.kinds?.includes('run-insights') === true && !e.kinds.includes('page')) q.set('kind', 'run-insights');
  else if (e.kinds?.includes('app') === true && !e.kinds.includes('page')) q.set('kind', 'app');
  else if (e.kinds?.includes('deck') === true && !e.kinds.includes('page')) q.set('kind', 'deck');
  else if ((e.kinds?.includes('demo-video') === true || e.kinds?.includes('walkthrough') === true) && !e.kinds.includes('page')) q.set('kind', 'demo-video');
  else if (e.kinds !== undefined && e.kinds.length > 0 && !e.kinds.includes('page')) q.set('kind', e.kinds[0]!);
  return `/editors/dev?${q.toString()}`;
}

/** Where a row's Open goes: an MCP inspector opens on `/mcp/inspect` (a server, not a sample page,
 *  is what it opens: DES-MCP-INSPECTOR-001 §5), keeping the project in view; every other editor, the test page. */
export function openHref(e: Pick<EditorView, 'id' | 'version' | 'sha256' | 'title' | 'kinds'>, project: string | null = null): { href: string; text: string } {
  if (e.kinds.includes(MCP_SERVER_KIND)) return { href: withProject(mcpInspectPath(), project), text: 'Inspect an MCP server' };
  // A deck editor's sample is a deck (P-D1).
  if (e.kinds.includes('app') && !e.kinds.includes('page')) return { href: devHostHref(e), text: 'Try it on a sample app' };
  return { href: devHostHref(e), text: e.kinds.includes('deck') && !e.kinds.includes('page') ? 'Try it on a sample deck' : 'Try it on a sample page' };
}

type Load =
  | { state: 'loading' }
  | { state: 'ready'; editors: EditorView[] }
  | { state: 'unsupported' }
  | { state: 'error'; error: string };

/** The registry, re-read every time the surface mounts (an install made by a run shows on the next visit). */
export function useEditorList(): { load: Load; retry: () => void; retrying: boolean } {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    let live = true;
    listEditors()
      .then((editors) => { if (live) setLoad(editors === null ? { state: 'unsupported' } : { state: 'ready', editors }); })
      .catch((e: unknown) => { if (live) setLoad({ state: 'error', error: e instanceof Error ? e.message : String(e) }); })
      .finally(() => { if (live) setRetrying(false); });
    return () => { live = false; };
  }, [attempt]);
  const retry = useCallback(() => { setRetrying(true); setAttempt((n) => n + 1); }, []);
  return { load, retry, retrying };
}

function EditorRow({ e, navigate, compact, project }: { e: EditorView; navigate: (p: string) => void; compact: boolean; project: string | null }): React.ReactElement {
  const door = openHref(e, project);
  const href = door.href;
  const words = permissionsInWords(e.permissions);
  // A built-in editor of documents opens the real ones from here, not only the sample.
  const opensDocuments = !compact && e.enabled && e.first_party && e.kinds.some((k) => DOCUMENT_KINDS.includes(k));
  const elsewhere = opensDocuments && !e.kinds.includes('document') && !e.kinds.includes('deck');
  return (
    <li data-testid="editor-plugin-row" data-editor={e.id} className="py-3 border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
      <p className="flex flex-wrap items-center gap-2" style={{ fontSize: 'var(--text-md)', color: 'var(--ink-high)', fontWeight: 'var(--weight-strong)' }}>
        <span>{e.title}</span>
        <span data-testid="editor-plugin-source" className="wk-tag">{e.first_party ? 'Built in' : 'Installed'}</span>
        {!e.enabled && <span data-testid="editor-plugin-off" className="wk-tag">Off</span>}
      </p>
      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-body)', marginTop: 2 }}>
        Version {e.version} · opens {kindsInWords(e.kinds)}
      </p>
      {!compact && (
        <div data-testid="editor-plugin-permissions" style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-body)', marginTop: 4 }}>
          <p>{words.can}</p>
          {words.internet !== null && <p data-testid="editor-plugin-internet">{words.internet}</p>}
        </div>
      )}
      {opensDocuments && (
        <div style={{ marginTop: 10 }}>
          <p className="wk-plugin-docs-label">Open a document in it</p>
          <OpenDocumentList kinds={e.kinds} navigate={navigate} />
          {elsewhere && (
            <p data-testid="editor-plugin-elsewhere" className="wk-plugin-docs-note">Written documents open in studio’s own editor for now; decks open in Slides.</p>
          )}
        </div>
      )}
      <p style={{ marginTop: 6 }}>
        {e.enabled ? (
          <a href={href} data-testid="editor-plugin-open" className={`wk-btn ${opensDocuments ? 'wk-btn--quiet' : 'wk-btn--secondary'} wk-btn--sm`} aria-label={compact ? `Open ${e.title}` : `${door.text}: ${e.title}`} onClick={(ev) => { ev.preventDefault(); navigate(href); }}>
            {compact ? 'Open' : door.text}
          </a>
        ) : (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-body)' }}>Turned off, so it opens nowhere.</span>
        )}
      </p>
    </li>
  );
}

/** The list itself, with its loading, error, unsupported and empty states. */
export function EditorPluginList({ navigate, compact = false, project = null }: { navigate: (p: string) => void; compact?: boolean; project?: string | null }): React.ReactElement {
  const { load, retry, retrying } = useEditorList();
  if (load.state === 'loading') return <Skeleton rows={2} data-testid="editor-plugins-loading" />;
  if (load.state === 'error') {
    return <StateBanner kind="error" what="the editor plugins" error={load.error} onRetry={retry} retrying={retrying} data-testid="editor-plugins-error" />;
  }
  if (load.state === 'unsupported') {
    return <EmptyState data-testid="editor-plugins-unsupported" title="This version of studio’s service has no editor plugins to list." body="Update it to see them here." />;
  }
  if (load.editors.length === 0) {
    return <EmptyState data-testid="editor-plugins-empty" title="No editor plugins yet." body="Create one, and it shows here once it is installed." />;
  }
  return (
    <ul data-testid="editor-plugins-list" aria-label="Editor plugins">
      {load.editors.map((e) => <EditorRow key={e.id} e={e} navigate={navigate} compact={compact} project={project} />)}
    </ul>
  );
}

/** The editor test page with no editor named (UX audit row 39): the installed editors to open. */
export function EditorTestPagePicker({ navigate, project = null }: { navigate: (p: string) => void; project?: string | null }): React.ReactElement {
  const plugins = withProject('/plugins', project);
  return (
    <PageFrame
      data-testid="editor-host-pick"
      title="Editor test page"
      intro="Pick an editor to open it in the real sandbox over a sample page."
      actions={<a href={plugins} className="wk-link" data-testid="editor-host-back" onClick={(ev) => { ev.preventDefault(); navigate(plugins); }}>Back to {PAGE_NAMES.plugins}</a>}
    >
      <EditorPluginList navigate={navigate} compact project={project} />
    </PageFrame>
  );
}

/** Open the launch wizard for the editor-plugin workflow (the one start point for a new job), in the project in view. */
export function startCreateEditorPlugin(projectId: string | null = null): void {
  openLaunchWizard({ workflowId: CREATE_EDITOR_WORKFLOW_ID, projectId });
}

