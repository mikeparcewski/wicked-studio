import { useCallback, useEffect, useRef, useState } from 'react';
import { agentSwitchWrites } from '../../api/sourceAgents.js';
import { CREW_SOURCE, readSourceDeepLink, sourcesApi, sourcesPath, type McpServer, type RenamedServerFields, type SourceCatalogRelation, type SourceCatalogResponse, type SourcePrivilegeReport, type SourceRowWrite } from '../../api/sources.js';
import type { McpGhCliState } from '../../api/mcp-wire.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { useCapabilities } from '../../store/capabilities.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { CalmAction, CalmHead, CalmPage } from '../calm/Calm.js';
import { Tabs } from '../ui/Tabs.js';
import { DataPanel, type PanelRowWrite } from './DataPanel.js';
import { NO_APP_GRANTS, RowWriteDialog, type RowWriteGrantPort } from './RowWriteDialog.js';
import { SourceSheet, type SheetTarget } from './SourceSheet.js';
import { relationName, rowWriteKey } from './sourceModel.js';
import { PmSourceSheet, type PmSheetSystem, type PmSheetTarget } from './PmSourceSheet.js';
import { onRekeySettled } from './rekey.js';
import { hasPmMarker, pmSystemOf, systemName, trackerLinksListOf, useTrackerLinksSupported } from '../../api/trackers.js';
import { agentAccessOf } from '../../api/sourceAgents.js';
import { TrackerBadge } from '../trackers/TrackerParts.js';
import { Globe } from 'lucide-react';
import { readWebSetup, type WebSourceSetup } from '../../api/webSource.js';
import { WebSourceSheet } from './WebSourceSheet.js';

/** A declared row write as the page keeps it: granted FOR one connection descriptor of its source. */
interface PageRowWrite extends Omit<PanelRowWrite, 'granted'> {
  /** The source descriptor the host granted it under (`null` = not granted). A re-saved source's
   *  grants were for its old descriptor, so they do not show as granted on the new one. */
  grantedFor: string | null;
}

/** The registered servers an app may read from: data sources, REST APIs and MCP servers. */
const appReadable = (s: McpServer): boolean => s.kind === 'sql' || s.kind === 'graphql' || s.kind === 'rest' || s.kind === 'mcp-http';

/**
 * DATA SOURCES (`/sources`, Build & settings): the data panel over every source an app can read, the
 * "Add a data source" sheet, and the row-write declaration from a table's menu. A grant belongs to an
 * app's action (DES §9.4), so here the checks run and `NO_APP_GRANTS` says where the grant is made; the
 * Apps section (K5) mounts the same panel with its app's grant port.
 */
export function SourcesPage(props: { navigate: Navigate; search: string; grants?: RowWriteGrantPort }): React.ReactElement {
  // A crew from before Apps data sources (K1) serves none of the routes: the page says so, by address only
  // (the sidebar shows the entry only when crew advertises them, `HealthCapabilities.apps.uploads`).
  const loaded = useCapabilities((s) => s.loaded);
  const supported = useCapabilities((s) => s.dataSources);
  useEffect(() => { if (!loaded) void useCapabilities.getState().load(); }, [loaded]);
  if (!loaded) {
    return (
      <CalmPage data-testid="sources-page" className="wk-src-page">
        <CalmHead title={PAGE_NAMES.sources} sentence="Checking what this crew supports…" />
      </CalmPage>
    );
  }
  if (!supported) {
    return (
      <CalmPage data-testid="sources-page" className="wk-src-page">
        <CalmHead title={PAGE_NAMES.sources} sentence="This crew doesn’t support data sources yet." sentenceTestId="sources-unsupported" />
        <p className="wk-src-note" data-testid="sources-unsupported-why">
          Data sources (databases, APIs and files that apps read from) come with a newer crew. Update crew, then open this page again. Nothing was read or changed.
        </p>
      </CalmPage>
    );
  }
  return <SourcesPageBody {...props} />;
}

function SourcesPageBody({ navigate, search, grants = NO_APP_GRANTS }: { navigate: Navigate; search: string; grants?: RowWriteGrantPort }): React.ReactElement {
  const [sources, setSources] = useState<McpServer[]>([]);
  /** (DES-PM-001) The project-management sources (Jira, GitHub Issues): their own list and sheet, never an app's data. */
  const pmOn = useTrackerLinksSupported();
  const [pmSources, setPmSources] = useState<McpServer[]>([]);
  /** What crew's latest list said about the GitHub CLI: absent from an older crew (the sheet then keeps the token field). */
  const [ghCli, setGhCli] = useState<McpGhCliState | null>(null);
  const [pmSheet, setPmSheet] = useState<PmSheetTarget | null>(null);
  /** (CS9) The web source: `null` = this crew has none (the box is not shown). */
  const [web, setWeb] = useState<WebSourceSetup | 'unreadable' | null>(null);
  const [webOpen, setWebOpen] = useState(false);
  const readWeb = useCallback(async (): Promise<void> => {
    try {
      setWeb(await readWebSetup());
    } catch {
      setWeb('unreadable');
    }
  }, []);
  useEffect(() => { void readWeb(); }, [readWeb]);
  const [loading, setLoading] = useState(true);
  /** (studio#1544) The start number (`listGen`) of the latest read of crew's list that landed: a PM sheet holds a lost
   *  grant answer as not known until a read started after the loss lands. */
  const [listReads, setListReads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  /** What the sheet of ONE source opens on, from the data panel's menu (test at once, or the question):
   *  used once, and forgotten when that sheet closes (Back, then Forward, does not test again). */
  const [sheetFocus, setSheetFocus] = useState<{ name: string; focus: 'test' | 'ask' | 'rename' } | null>(null);
  const [actions, setActions] = useState<PageRowWrite[]>([]);
  const [dialog, setDialog] = useState<{ source: string; relation: SourceCatalogRelation; privileges: SourcePrivilegeReport | null; declared: PageRowWrite | null } | null>(null);
  /** Per source, bumped when the sheet described it again: the panel reads its tables afresh. */
  const [epochs, setEpochs] = useState<Record<string, number>>({});
  /** The Grant button's catalog read: only the latest one opens the dialog; Close, another Grant, a new
   *  declaration or a source sheet opening cancels it. */
  const openGen = useRef(0);
  /** Per source, bumped when its grants are withdrawn (Allow writes off) or it is saved again: a grant
   *  answer that arrives after either is not recorded. */
  const revoked = useRef(new Map<string, number>());
  const bumpRevoked = (name: string): void => { revoked.current.set(name, (revoked.current.get(name) ?? 0) + 1); };

  /** Each list read's generation: an older answer never replaces a newer one (a save re-reads the list). */
  const listGen = useRef(0);
  /** (DES-KNOWLEDGE-DATA-001 §19 B5) Sources an agent-switch write settled on since the last list read landed: their
   *  shown switches are crew's again only once one does. */
  const toVerify = useRef(new Set<string>());
  /** Sources whose re-read after such a write failed: the box says its switches may be out of date, and holds them. */
  const [unverified, setUnverified] = useState<ReadonlySet<string>>(() => new Set());
  /** Reads crew's list; returns the read's start number at once (a PM sheet waits for the read it started). */
  const refresh = useCallback((): number => {
    const gen = ++listGen.current;
    void (async (): Promise<void> => {
      try {
        const r = await sourcesApi.list();
        if (gen !== listGen.current) return;
        // A PM entry is not an app's data source (crew gives Apps no PM entry in PM-1): it is listed on its own.
        // A record with a PM marker this studio can't read is quarantined with them, never shown as app data.
        setSources(r.servers.filter((x) => appReadable(x) && !hasPmMarker(x as { pm?: unknown })));
        setPmSources(r.servers.filter((x) => hasPmMarker(x as { pm?: unknown })));
        setGhCli(r.ghCli ?? null);
        setListReads(gen);
        setError(null);
        toVerify.current.clear();
        setUnverified((cur) => (cur.size === 0 ? cur : new Set()));
      } catch (e) {
        if (gen !== listGen.current) return;
        setError(e instanceof Error ? e.message : String(e));
        if (toVerify.current.size > 0) setUnverified(new Set(toVerify.current));
      } finally {
        if (gen === listGen.current) setLoading(false);
      }
    })();
    return gen;
  }, []);
  // A re-key settles (whichever sheet sent it, this page's or one that closed with an earlier page): crew is read again.
  useEffect(() => onRekeySettled(() => { void refresh(); }), [refresh]);

  useEffect(() => { void refresh(); }, [refresh]);
  // (DES-KNOWLEDGE-DATA-001 §19 B5) Every agent-switch write that settles, from any sheet (or a page since unmounted),
  // reads crew's switches again: whatever order crew applied overlapping writes in, this page shows crew's.
  useEffect(() => agentSwitchWrites.subscribe((source) => { toVerify.current.add(source); void refresh(); }), [refresh]);

  // `?source=<name>` opens that source's sheet: the address owns it, so Back (or a link to a source that
  // isn't there) closes it. A new source's sheet is the page's own, not the address's.
  const deep = readSourceDeepLink(search);
  const [tab, setTab] = useState('data');
  const tabs = [
    { id: 'data', label: 'Data & APIs' },
    ...(web === null ? [] : [{ id: 'web', label: 'Web' }]),
    ...(pmOn ? [{ id: 'trackers', label: 'Project management' }] : []),
  ];
  // `?tab=trackers` (the tracker picker's link) opens Project management; a crew without it stays on Data & APIs.
  useEffect(() => { if (new URLSearchParams(search).get('tab') === 'trackers') setTab('trackers'); }, [search]);
  const active = tabs.some((t) => t.id === tab) ? tab : 'data';
  /** The source (name and id) a rename crew answered unsure was made on: the address on that name follows only it. */
  const heldId = useRef<{ name: string; id: string } | null>(null);
  if (heldId.current !== null && heldId.current.name !== deep) heldId.current = null;
  useEffect(() => {
    if (deep === null) { setSheet((s) => (s !== null && s.mode !== 'new' ? null : s)); setPmSheet((s) => (s !== null && s.mode !== 'new' ? null : s)); return; }
    // One sheet at a time: the address that opens one closes the other kind's.
    if (deep === CREW_SOURCE) { setTab('data'); setPmSheet(null); setSheet({ mode: 'crew' }); return; }
    // (wicked-crew#1906) A sheet this page follows by id (a rename crew answered unsure) stays with that id, before any
    // lookup by name: another source saved under the name, or one that once had it, is not the one the person had open.
    const held = heldId.current !== null && heldId.current.name === deep ? heldId.current.id : null;
    if (held !== null) {
      const mine = [...sources, ...pmSources].find((x) => x.id === held);
      if (mine === undefined) {
        if (!loading) { setSheet((cur) => (cur !== null && cur.mode !== 'new' ? null : cur)); setPmSheet((cur) => (cur !== null && cur.mode !== 'new' ? null : cur)); setError(`The source open here as ${deep} was removed.`); }
        return;
      }
      if (mine.name !== deep) { navigate(sourcesPath(mine.name), { replace: true }); return; }
    }
    const s = sources.find((x) => x.name === deep);
    if (s !== undefined) { setTab('data'); setPmSheet(null); setSheet({ mode: 'saved', server: s }); return; }
    const pm = pmOn ? pmSources.find((x) => x.name === deep && pmSystemOf(x as { pm?: unknown }) !== null) : undefined;
    if (pm !== undefined) { setTab('trackers'); setSheet(null); setPmSheet((cur) => (cur !== null && cur.mode === 'new' ? cur : { mode: 'saved', server: pm })); return; }
    if (pmSources.some((x) => x.name === deep)) { setTab('trackers'); setSheet(null); setPmSheet(null); setError(`${deep} is a project-management tool this studio can’t read: update studio.`); return; }
    // (wicked-crew#1906) An address from before a rename follows the source to its name now.
    const renamed = [...sources, ...pmSources].find((x) => ((x as McpServer & RenamedServerFields).formerNames ?? []).includes(deep));
    if (renamed !== undefined) { navigate(sourcesPath(renamed.name), { replace: true }); return; }
    if (!loading) { setSheet((cur) => (cur !== null && cur.mode !== 'new' ? null : cur)); setPmSheet((cur) => (cur !== null && cur.mode !== 'new' ? null : cur)); setError(`No source named ${deep}.`); }
  }, [deep, sources, pmSources, pmOn, loading, navigate]);

  /** (crew#1514) The address's source now, for a rename that settles later: only a sheet still on the old name follows. */
  const deepNow = useRef(deep);
  deepNow.current = deep;
  const followRename = (from: string, renamed: McpServer): void => {
    bumpRevoked(from);
    // Row writes declared on this page named the old source; they are drafts, so they go with its name.
    setActions((list) => list.filter((a) => a.source !== from));
    setDialog((d) => (d !== null && d.source === from ? null : d));
    setSources((list) => list.map((s) => (s.name === from || (renamed.id !== undefined && s.id === renamed.id) ? renamed : s)));
    if (deepNow.current === from) navigate(sourcesPath(renamed.name), { replace: true });
  };
  /** A rename whose outcome crew never said: crew's list says where the source is now, by its id (never a resend). */
  const sheetNow = useRef(sheet);
  sheetNow.current = sheet;
  const findRenamed = async (from: string, id: string): Promise<void> => {
    // Only while the sheet that renamed still owns the address: a late answer from a sheet since closed holds nothing.
    const open = sheetNow.current;
    if (deepNow.current === from && open !== null && open.mode === 'saved' && open.server.id === id) heldId.current = { name: from, id };
    try {
      const now = (await sourcesApi.list()).servers.find((s) => s.id === id);
      if (now !== undefined && now.name !== from) followRename(from, now);
    } catch {
      // the list read below says what it can
    }
    void refresh();
  };

  const open = (name: string, focus: 'test' | 'ask' | 'rename' | null = null): void => { openGen.current++; setSheetFocus(focus === null ? null : { name, focus }); navigate(sourcesPath(name)); };
  // A sheet closed by the address (Back) forgets what it was opened for.
  useEffect(() => { if (sheet === null) setSheetFocus(null); }, [sheet]);
  /** "Add a data source" (the page's button and the panel's ＋): a Grant still reading its table never opens over it. */
  const openAdd = useCallback((): void => {
    openGen.current++;
    setWebOpen(false);
    setPmSheet(null);
    setSheet({ mode: 'new' });
  }, []);
  useEffect(() => {
    if (new URLSearchParams(search).get('new') !== '1' || deep !== null) return;
    setTab('data');
    openAdd();
    navigate(sourcesPath(), { replace: true });
  }, [search, deep, navigate, openAdd]);
  const close = (): void => { setSheet(null); setSheetFocus(null); if (deep !== null) navigate(sourcesPath()); };
  const setWrites = (name: string, allowed: boolean): void => {
    setSources((list) => list.map((s) => (s.name === name ? { ...s, allowWrites: allowed } : s)));
    // Turning it off withdraws every row-write grant on the source (crew does; the list says so too).
    if (!allowed) {
      bumpRevoked(name);
      setActions((list) => list.map((a) => (a.source === name ? { ...a, grantedFor: null } : a)));
    }
    // A list read that was out before the switch changed is older than it: read again after it.
    void refresh();
  };
  const declare = (source: McpServer, relation: SourceCatalogRelation, c: SourceCatalogResponse): void => {
    openGen.current++;
    setDialog({ source: source.name, relation, privileges: c.privileges ?? null, declared: null });
  };
  const onDeclared = (source: string, write: SourceRowWrite): void => {
    // The id is the whole declaration with its source: two declarations never share one.
    const id = rowWriteKey(source, write);
    const label = `${write.op} ${write.schema}.${write.table}${write.op === 'update' ? ` (${write.set.join(', ')})` : ''}`;
    setActions((list) => (list.some((a) => a.id === id) ? list : [...list, { id, label, source, write, grantedFor: null }]));
    setDialog((d) => (d === null ? d : { ...d, declared: { id, label, source, write, grantedFor: null } }));
  };
  const grantAction = async (id: string): Promise<void> => {
    const a = actions.find((x) => x.id === id);
    if (a === undefined) return;
    const mine = ++openGen.current;
    try {
      const c = await sourcesApi.catalog(a.source);
      if (mine !== openGen.current) return; // another Grant was clicked since, or the dialog closed
      const rel = 'relations' in c.catalog ? c.catalog.relations.find((r) => r.schema === a.write.schema && r.name === a.write.table) : undefined;
      if (rel === undefined) { setError(`${a.write.schema}.${a.write.table} is no longer in ${a.source}’s catalog: describe it again`); return; }
      setDialog({ source: a.source, relation: rel, privileges: c.privileges ?? null, declared: a });
    } catch (e) {
      if (mine === openGen.current) setError(e instanceof Error ? e.message : String(e));
    }
  };
  const closeDialog = (): void => { openGen.current++; setDialog(null); };
  const dialogSource = dialog === null ? null : sources.find((s) => s.name === dialog.source) ?? null;
  const shownGrants: RowWriteGrantPort = {
    grant: async (source, write, fingerprint) => {
      // The descriptor and withdrawal count the grant is asked under, read before the host answers.
      const descriptor = sources.find((s) => s.name === source)?.descriptorHash ?? null;
      const before = revoked.current.get(source) ?? 0;
      const why = await grants.grant(source, write, fingerprint);
      // Only the exact declaration the host granted is marked granted, only for that descriptor, and
      // never after its grants were withdrawn meanwhile (the host's late "yes" is older than that).
      const id = rowWriteKey(source, write);
      if (why === null && descriptor !== null && (revoked.current.get(source) ?? 0) === before) {
        setActions((list) => list.map((a) => (a.id === id ? { ...a, grantedFor: descriptor } : a)));
      }
      return why;
    },
  };

  const shownActions: PanelRowWrite[] = actions.map(({ grantedFor, ...a }) => {
    const src = sources.find((s) => s.name === a.source);
    // Granted = for this descriptor, and Allow writes on (off withdrew it, and on again needs a new grant).
    return { ...a, granted: grantedFor !== null && src !== undefined && src.allowWrites === true && grantedFor === (src.descriptorHash ?? null) };
  });
  const count = sources.length;
  /** A crew with the agent switches (api-types 0.183.0) sends them on its SQL sources; one studio can't read still
   *  means rows may reach agents, so only a crew that sends none keeps "never their rows". */
  const anyAgentSwitches = sources.some((s) => s.kind === 'sql' && (s as { agents?: unknown }).agents !== undefined);
  return (
    <CalmPage data-testid="sources-page" className="wk-src-page">
      <CalmHead
        title={PAGE_NAMES.sources}
        sentence="Connect the information your chats and apps can use. Apps in every project can use a REST API or MCP server you add as a data source."
        action={<CalmAction label="Add a data source" onClick={openAdd} testId="sources-add" />}
      />
      {tabs.length > 1 && <Tabs aria-label="Source type" idBase="sources" data-testid="sources-tabs" tabs={tabs} active={active} onChange={setTab} />}
      <div className="wk-src-page-body" {...(tabs.length > 1 ? { id: 'sources-panel', role: 'tabpanel', 'aria-labelledby': 'sources-tab-' + active } : {})}>
        {active === 'data' && <>
          <p className="wk-src-intro">
            {loading ? 'Reading sources…' : count === 0 ? 'No data sources yet. Crew’s own data is always here.' : `${count} source${count === 1 ? '' : 's'}, plus crew’s own data.`}{' '}
            Connect a database, file or API. Apps read through checked queries. Helpers see {anyAgentSwitches ? 'a source’s structure, and its rows only where you let them query it' : 'the structure, never the rows'}.
          </p>
          <DataPanel
            sources={sources}
            epochs={epochs}
            loading={loading}
            error={error}
            onAdd={openAdd}
            onOpen={(name) => open(name)}
            onTest={(name) => open(name, 'test')}
            onAsk={(name) => open(name, 'ask')}
            onRename={(name) => open(name, 'rename')}
            onDeclare={declare}
            actions={shownActions}
            onGrantAction={(id) => void grantAction(id)}
          />
        </>}
        {active === 'web' && web !== null && <>
          <p className="wk-src-intro">Give selected projects access to public information. Choose whether helpers can search the web and read pages when researching a question.</p>
          <WebSourceBox setup={web} onOpen={() => { openGen.current++; setSheet(null); setPmSheet(null); setWebOpen(true); }} />
        </>}
        {active === 'trackers' && pmOn && <>
          <p className="wk-src-intro">Connect an issue tracker and link its projects to your work. Helpers can use the issues you link as context for a chat or a job.</p>
          {error !== null && <p role="alert" className="wk-src-note">{error}</p>}
          <PmSourcesList sources={pmSources} onOpen={(name) => open(name)} onAdd={(system) => { openGen.current++; setSheet(null); setPmSheet({ mode: 'new', system }); }} />
        </>}
      </div>
      {sheet !== null && (
        <SourceSheet
          // A saved source's sheet is its connection's: saved again elsewhere (a new descriptor), it opens afresh.
          key={sheet.mode === 'saved' ? `saved:${sheet.server.name}:${sheet.server.descriptorHash ?? ''}` : sheet.mode}
          target={sheet}
          focus={sheet.mode === 'saved' && sheetFocus !== null && sheetFocus.name === sheet.server.name ? sheetFocus.focus : null}
          onFocusUsed={() => setSheetFocus(null)}
          existing={sources.map((s) => s.name)}
          onSaved={(saved) => {
            // The saved record now, before the list re-read lands; a new descriptor withdraws old grants.
            const prior = sources.find((s) => s.name === saved.name);
            if (prior !== undefined && prior.descriptorHash !== saved.descriptorHash) bumpRevoked(saved.name);
            setSources((list) => (list.some((s) => s.name === saved.name) ? list.map((s) => (s.name === saved.name ? saved : s)) : appReadable(saved) ? [...list, saved] : list));
            setTab('data'); // the tab that lists it, whichever tab the header's button was pressed on
            void refresh();
          }}
          // Only the secret's state changed: merged into the latest record (the re-key's settle re-reads crew's list).
          onRekeyed={(name) => setSources((list) => list.map((s) => (s.name === name ? ({ ...s, authState: 'set' } as McpServer) : s)))}
          // (crew#1514) The same source under its new name: the list holds it before the address moves, so the sheet
          // re-opens on it (a fresh sheet: everything keyed by the name reads again).
          onRenamed={(from, renamed) => {
            followRename(from, renamed);
            void refresh();
          }}
          onRenameUnsure={(from, id) => void findRenamed(from, id)}
          onAllowWrites={setWrites}
          servers={sources}
          agentsUnverified={unverified}
          onReread={() => void refresh()}
          // crew's answer now; the read below (every settled write) supersedes any list read that was out before it.
          onAgents={(name, agents) => setSources((list) => list.map((s) => (s.name === name ? ({ ...s, agents } as McpServer) : s)))}
          onDescribed={(name) => setEpochs((m) => ({ ...m, [name]: (Object.hasOwn(m, name) ? (m[name] ?? 0) : 0) + 1 }))}
          onClose={close}
          {...(pmOn ? { onPickPm: (system: PmSheetSystem) => { setTab('trackers'); setSheet(null); setPmSheet({ mode: 'new', system }); } } : {})}
        />
      )}
      {pmOn && pmSheet !== null && (
        <PmSourceSheet
          key={pmSheet.mode === 'saved' ? `saved:${pmSheet.server.name}:${pmSheet.server.descriptorHash ?? ''}` : `new:${pmSheet.system}`}
          target={pmSheet}
          existing={[...sources, ...pmSources].map((s) => s.name)}
          servers={pmSources}
          listReads={listReads}
          ghCli={ghCli}
          agentsUnverified={unverified}
          onReread={refresh}
          onTool={(name, tool) => setPmSources((list) => list.map((s) => (s.name === name ? ({ ...s, tools: s.tools.map((x) => (x.name === tool.name ? tool : x)) } as McpServer) : s)))}
          onSaved={(saved) => {
            setPmSources((list) => (list.some((s) => s.name === saved.name) ? list.map((s) => (s.name === saved.name ? saved : s)) : [...list, saved]));
            void refresh();
          }}
          onRekeyed={(name) => setPmSources((list) => list.map((s) => (s.name === name ? ({ ...s, authState: 'set' } as McpServer) : s)))}
          onSignedOut={(name) => setPmSources((list) => list.map((s) => (s.name === name ? ({ ...s, authState: 'missing' } as McpServer) : s)))}
          onAgents={(name, agents) => setPmSources((list) => list.map((s) => (s.name === name ? ({ ...s, agents } as McpServer) : s)))}
          onClose={() => { setPmSheet(null); if (deep !== null) navigate(sourcesPath()); }}
          navigate={navigate}
        />
      )}
      {webOpen && web !== null && web !== 'unreadable' && (
        <WebSourceSheet
          initial={web}
          onChanged={setWeb}
          onReread={() => void readWeb()}
          onClose={() => { setWebOpen(false); void readWeb(); }}
        />
      )}
      {dialog !== null && dialogSource !== null && (
        <RowWriteDialog
          // One dialog per declaration: opening Grant for another one starts afresh (its own op and columns).
          key={`${dialog.source}:${relationName(dialog.relation)}:${dialog.declared?.id ?? 'new'}`}
          source={dialogSource}
          relation={dialog.relation}
          privileges={dialog.privileges}
          declared={dialog.declared?.write ?? null}
          port={shownGrants}
          onDeclared={(w) => onDeclared(dialog.source, w)}
          onAllowWrites={(allowed) => setWrites(dialog.source, allowed)}
          onClose={closeDialog}
        />
      )}
    </CalmPage>
  );
}

/**
 * (DES-PM-001) PROJECT MANAGEMENT on the Data sources page: each registered Jira, GitHub Issues or Azure DevOps source, how many
 * trackers are linked, and whether agents may use it; each opens its sheet. Shown only on a crew with tracker links.
 */
function PmSourcesList({ sources, onOpen, onAdd }: { sources: readonly McpServer[]; onOpen: (name: string) => void; onAdd: (system: PmSheetSystem) => void }): React.ReactElement {
  return (
    <section className="wk-src-box wk-pm-list" aria-labelledby="wk-pm-list-title" data-testid="pm-sources">
      <div className="wk-src-box-head">
        <h2 id="wk-pm-list-title" className="wk-src-strong wk-pm-list-title">Project management</h2>
        <span className="wk-src-sp" />
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-add-jira" onClick={() => onAdd('jira')}>Add Jira</button>
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-add-github" onClick={() => onAdd('github')}>Add GitHub Issues</button>
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-add-ado" onClick={() => onAdd('ado')}>Add Azure DevOps</button>
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-add-gitlab" onClick={() => onAdd('gitlab')}>Add GitLab</button>
      </div>
      {sources.length === 0 ? (
        <p className="wk-src-note" data-testid="pm-sources-empty">No tracker tool yet. Add Jira, GitHub Issues, Azure DevOps or GitLab, then link its projects to your projects and repositories: helpers read issues only from what you link.</p>
      ) : (
        <ul className="wk-src-list">
          {sources.map((s) => {
            const system = pmSystemOf(s as { pm?: unknown });
            if (system === null) {
              return <li key={s.name} className="wk-src-note" data-testid="pm-source-unreadable"><b>{s.name}</b>: a project-management tool this studio can’t read. Update studio; it is not offered to apps meanwhile.</li>;
            }
            const trackers = trackerLinksListOf((s as unknown as { trackers?: unknown }).trackers);
            const linked = trackers === null ? null : new Set(trackers.map((l) => l.trackerId)).size;
            const a = agentAccessOf(s as { agents?: unknown });
            const agents = a === null ? null : !a.see || (!a.everyProject && a.projects.length === 0) ? 'helpers can’t use it yet' : a.query ? 'helpers can read issues' : 'helpers see its structure';
            return (
              <li key={s.name}>
                <button type="button" className="wk-src-row wk-src-row-main wk-pm-row" data-testid="pm-source" data-name={s.name} onClick={() => onOpen(s.name)}>
                  <TrackerBadge system={system} small />
                  <span className="wk-src-row-name"><b>{s.name}</b> <span className="wk-src-cap">{systemName(system)} · {linked === null ? 'its links can’t be read' : linked === 1 ? '1 tracker linked' : `${linked} trackers linked`}{agents !== null ? ` · ${agents}` : ''}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * (CS9) THE WEB on the Data sources page: whether the web source is installed, whether a container engine is here
 * for its search, and whether agents may use it; it opens the web source's sheet (install consent, or its switches).
 */
function WebSourceBox({ setup, onOpen }: { setup: WebSourceSetup | 'unreadable'; onOpen: () => void }): React.ReactElement {
  if (setup === 'unreadable') {
    return (
      <section className="wk-src-box wk-web-box" data-testid="web-source">
        <p className="wk-src-note" data-testid="web-source-unreadable"><b>The web</b>: this crew’s web source answered in a way this studio can’t read. Update studio.</p>
      </section>
    );
  }
  const a = setup.agents;
  const state = !setup.installed
    ? setup.search.ready ? 'not installed' : 'needs a container engine'
    : a === null || !a.see || (!a.everyProject && a.projects.length === 0) ? 'installed · helpers can’t use it yet' : a.query ? 'installed · helpers can search and read pages' : 'installed · helpers can’t query it yet';
  return (
    <section className="wk-src-box wk-web-box" aria-labelledby="wk-web-box-title" data-testid="web-source" data-installed={setup.installed ? 'yes' : 'no'}>
      <div className="wk-src-box-head">
        <h2 id="wk-web-box-title" className="wk-src-strong wk-pm-list-title">The web</h2>
        <span className="wk-src-sp" />
        {!setup.installed && <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="web-add" onClick={onOpen}>Add the web source</button>}
      </div>
      <ul className="wk-src-list">
        <li>
          <button type="button" className="wk-src-row wk-src-row-main wk-pm-row" data-testid="web-source-row" onClick={onOpen}>
            <Globe size={16} aria-hidden />
            <span className="wk-src-row-name"><b>web</b> <span className="wk-src-cap" data-testid="web-source-state">Search and public pages, for research · {state}</span></span>
          </button>
        </li>
      </ul>
      {!setup.installed && !setup.search.ready && setup.search.reason !== null && <p className="wk-src-note wk-web-why" data-testid="web-source-why">{setup.search.reason}</p>}
    </section>
  );
}
