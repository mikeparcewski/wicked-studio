import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { getKnowledgeMap, type KnowledgeMapEdge, type KnowledgeMapNode, type KnowledgeMapResponse } from '../../api/knowledgeShapes.js';
import { readErrorKind } from '../../api/errors.js';
import { sourcesPath } from '../../api/sources.js';
import { useTrackerLinksSupported } from '../../api/trackers.js';
import { forgetFailureWords, forgetKnowledge, forgetSourceWords, forgettableKnowledgeId } from '../../api/knowledgeForget.js';
import { useCapabilities } from '../../store/capabilities.js';
import { ProposalsSection } from '../ProposalsSection.js';
import { EmptyState, Skeleton, StateBanner, WaitingUpdate } from '../ui/index.js';
import { sharedKinds } from '../../api/shared-wire.js';
import { useSharedRefresh } from '../../hooks/useSharedRefresh.js';

const KnowledgeGraph = lazy(() => import('./KnowledgeGraph.js').then((m) => ({ default: m.KnowledgeGraph })));

/** The typed relations listed in words (the drawn structure, `contains` and `derived_from`, is not). */
const LISTED = new Set(['describes', 'joins', 'governed_by', 'measures', 'tracked_in', 'addresses', 'closes']);

const KIND_WORDS: Record<KnowledgeMapNode['kind'], string> = {
  source: 'Data source',
  table: 'Table',
  shape: 'Data shape',
  code: 'Code',
  repo: 'Repository',
  knowledge: 'Knowledge',
  tracker: 'Tracker',
  project: 'Project',
  issue: 'Issue',
  run: 'Job',
  pr: 'Pull request',
};

type MapRead = { phase: 'loading' } | { phase: 'ok'; map: KnowledgeMapResponse } | { phase: 'failed'; kind: 'offline' | 'error'; message: string };

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * One typed edge in words: "support.tickets joins support.regions on region_id = id (a foreign key)". With more than
 * one source on the map, a table says its source too ("public.customers in eu-pg"), as code says its repository.
 * Never throws.
 */
export function edgeWords(e: KnowledgeMapEdge, byKey: ReadonlyMap<string, KnowledgeMapNode>, sourceOfTables = false): string {
  const name = (k: string): string => {
    const n = byKey.get(k);
    if (n === undefined) return k;
    if (n.kind === 'code' && n.repo !== undefined) return `${n.label} in ${n.repo}`;
    return sourceOfTables && n.kind === 'table' && n.source !== undefined ? `${n.label} in ${n.source}` : n.label;
  };
  const ev = e.evidence ?? {};
  const basis = ev['basis'] === 'fk' ? 'a foreign key' : ev['basis'] === 'name_type' ? 'matching name and type' : ev['basis'] === 'name' ? 'named alike' : null;
  // A join's conditions (`on`, api-types 0.186.0): each `columns = references`; any cut or left out is said.
  const on = Array.isArray(ev['on']) ? (ev['on'] as unknown[]).filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null) : [];
  const conds = on
    .map((c) => {
      const cols = strs(c['columns']);
      const refs = strs(c['references']);
      return cols.length > 0 && refs.length > 0 ? `${cols.join(', ')} = ${refs.join(', ')}${c['cut'] === true ? '…' : ''}` : null;
    })
    .filter((c): c is string => c !== null);
  const more = typeof ev['more'] === 'number' && ev['more'] > 0 ? `, and ${ev['more']} more` : '';
  const cols = conds.length > 0 ? ` on ${conds.join('; ')}${more}` : '';
  return `${name(e.from)} ${e.rel.replace('_', ' ')} ${name(e.to)}${cols}${basis !== null ? ` (${basis})` : ''}`;
}

/**
 * UNDERSTAND → KNOWLEDGE (DES-KNOWLEDGE-DATA-001 §10.3, a third view beside the code and requirements graphs): what is
 * connected to what across the stores. On top, the data shapes waiting for review (crew's one proposal queue, kind
 * `knowledge`); below, the map crew reads from estate: the source catalogs and only the APPROVED shapes, with their
 * typed edges, drawn, listed in words, and its whole content as a list (the list is the map for a narrow screen or a
 * screen reader). Only the newest read is shown; a selection that the map no longer holds is cleared.
 */
export function KnowledgeView(): React.ReactElement {
  const [read, setRead] = useState<MapRead>({ phase: 'loading' });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  /** Each read's number (only ever counts up, Strict Mode's remount included): only the newest read's answer, or
   *  failure, is applied, and none while unmounted. */
  const gen = useRef(0);
  const mounted = useRef(false);
  const load = useCallback((): void => {
    const mine = ++gen.current;
    setRead((cur) => (cur.phase === 'ok' ? cur : { phase: 'loading' }));
    getKnowledgeMap().then(
      (map) => {
        if (mounted.current && gen.current === mine) setRead({ phase: 'ok', map });
      },
      (e: unknown) => {
        if (mounted.current && gen.current === mine) setRead({ phase: 'failed', kind: readErrorKind(e), message: e instanceof Error ? e.message : String(e) });
      },
    );
  }, []);
  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  // Knowledge added or forgotten elsewhere: the map stays until the new one lands, and when the read fails.
  const update = useSharedRefresh(sharedKinds('knowledge'), async () => {
    const at = gen.current;
    const map = await getKnowledgeMap();
    if (at !== gen.current) return undefined;
    const mine = ++gen.current;
    return () => { if (mounted.current && gen.current === mine) setRead({ phase: 'ok', map }); };
  });

  // (DES-PM-001) Trackers, projects and the trail are drawn only on a crew with tracker links: without the capability
  // the map holds what it held before PM-1, whatever the answer carried.
  const trackerLinks = useTrackerLinksSupported();
  // crew#1697: Forget is offered only on a crew that serves `POST /knowledge/forget`.
  const canForget = useCapabilities((s) => s.knowledgeForget);
  useEffect(() => { void useCapabilities.getState().load(); }, []);
  const [forgetNote, setForgetNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  const map = useMemo(() => (read.phase !== 'ok' ? null : trackerLinks ? read.map : withoutPm(read.map)), [read, trackerLinks]);
  const byKey = useMemo(() => new Map((map?.nodes ?? []).map((n) => [n.key, n])), [map]);
  const typed = useMemo(() => (map?.edges ?? []).filter((e) => LISTED.has(e.rel)), [map]);
  const shapes = useMemo(() => (map?.nodes ?? []).filter((n) => n.kind === 'shape'), [map]);
  const tableCount = (map?.nodes ?? []).filter((n) => n.kind === 'table').length;
  // (DES-PM-001 §3.4) Linked trackers and the projects they are tracked in.
  const trackers = useMemo(() => (map?.nodes ?? []).filter((n) => n.kind === 'tracker'), [map]);
  const projectsOnMap = useMemo(() => (map?.nodes ?? []).filter((n) => n.kind === 'project').length, [map]);
  const selected = selectedKey === null ? null : byKey.get(selectedKey) ?? null;
  // The inventory holds EVERY node the map draws: each source with its tables, each repository with its code (by the
  // node's own source/repo, or a drawn `contains` edge), and every other node on its own.
  const groups = useMemo(() => {
    const nodes = map?.nodes ?? [];
    const contains = (map?.edges ?? []).filter((e) => e.rel === 'contains');
    const placed = new Set<string>();
    const out: Array<{ node: KnowledgeMapNode; members: KnowledgeMapNode[] }> = [];
    for (const g of nodes.filter((n) => n.kind === 'source' || n.kind === 'repo')) {
      const viaEdge = new Set(contains.filter((e) => e.from === g.key).map((e) => e.to));
      const members = nodes.filter((n) => viaEdge.has(n.key) || (g.kind === 'source' && n.kind === 'table' && n.source === g.label) || (g.kind === 'repo' && n.kind === 'code' && n.repo === g.label));
      for (const m of members) placed.add(m.key);
      placed.add(g.key);
      out.push({ node: g, members });
    }
    return { out, others: nodes.filter((n) => n.kind !== 'shape' && !placed.has(n.key)) };
  }, [map]);

  const notes = map !== null && (
    <>
      {map.notes.map((n) => <p key={n} className="wk-gk-muted" data-testid="knowledge-map-note">{n}</p>)}
      {map.skipped > 0 && (
        <p className="wk-gk-muted" data-testid="knowledge-map-skipped">
          {map.skipped === 1 ? '1 approved shape is' : `${map.skipped} approved shapes are`} not drawn: estate no longer holds it, or it links something you cannot see.
        </p>
      )}
    </>
  );

  return (
    <div className="wk-knowview" data-testid="knowledge-view">
      <p className="wk-ue-sentence">
        Your data sources, your repositories and their data shapes, in one map. A shape says what a table is: what it joins, which code describes it, which rule governs it. A profile you run writes its shapes here at once; a shape an agent proposes is added only when you approve it here.
      </p>

      {/* Data shapes and the knowledge notes agents filed: one kind on the wire, each card says which it is. */}
      <ProposalsSection kind="knowledge" heading="Knowledge to review" onDecision={load} />

      <WaitingUpdate update={update} />
      <section ref={update.ref} className="wk-know-map" aria-labelledby="wk-know-map-title" data-testid="knowledge-map">
        <div className="wk-gk-row">
          <h2 id="wk-know-map-title" className="wk-section-title">The map</h2>
          <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="knowledge-map-refresh" onClick={load}>Refresh</button>
        </div>
        {read.phase === 'loading' && <Skeleton data-testid="knowledge-map-loading" variant="card" />}
        {read.phase === 'failed' && <StateBanner data-testid="knowledge-map-error" kind={read.kind} what="the knowledge map" error={read.message} onRetry={load} />}
        {map !== null && map.nodes.length === 0 && (
          <>
            <EmptyState
              data-testid="knowledge-map-empty"
              title="Nothing to map yet."
              body="Add a data source and test its connection, then profile it on its sheet. Its tables and their shapes appear here."
              action={<a className="wk-link" href={sourcesPath()} data-testid="knowledge-map-sources">Open Data sources</a>}
            />
            {notes}
          </>
        )}
        {map !== null && map.nodes.length > 0 && (
          <>
            <p className="wk-gk-muted" data-testid="knowledge-map-summary">
              {map.sources.length === 1 ? '1 data source' : `${map.sources.length} data sources`}
              {' · '}{tableCount === 1 ? '1 table' : `${tableCount} tables`}
              {' · '}{shapes.length === 1 ? '1 data shape' : `${shapes.length} data shapes`}
              {' · '}{typed.length === 1 ? '1 connection' : `${typed.length} connections`}
              {trackers.length > 0 && <span data-testid="knowledge-map-trackers">{' · '}{trackers.length === 1 ? '1 tracker' : `${trackers.length} trackers`}{projectsOnMap > 0 ? ` in ${projectsOnMap === 1 ? '1 project' : `${projectsOnMap} projects`}` : ''}</span>}
              {map.truncated && ' · the largest maps are cut to fit'}
            </p>
            <ul className="wk-know-legend" aria-label="What the map draws">
              <li data-kind="source"><span className="wk-know-swatch" data-kind="source" aria-hidden />Data source</li>
              <li data-kind="table"><span className="wk-know-swatch" data-kind="table" aria-hidden />Table</li>
              <li data-kind="shape"><span className="wk-know-swatch" data-kind="shape" aria-hidden />Data shape</li>
              <li data-kind="repo"><span className="wk-know-swatch" data-kind="repo" aria-hidden />Repository</li>
              <li data-kind="code"><span className="wk-know-swatch" data-kind="code" aria-hidden />Code</li>
              {map.nodes.some((n) => n.kind === 'knowledge') && <li data-kind="knowledge"><span className="wk-know-swatch" data-kind="knowledge" aria-hidden />Other knowledge</li>}
              {trackers.length > 0 && <li data-kind="tracker"><span className="wk-know-swatch" data-kind="tracker" aria-hidden />Tracker</li>}
              {projectsOnMap > 0 && <li data-kind="project"><span className="wk-know-swatch" data-kind="project" aria-hidden />Project</li>}
              {map.nodes.some((n) => n.kind === 'issue') && <li data-kind="issue"><span className="wk-know-swatch" data-kind="issue" aria-hidden />Issue</li>}
              {map.nodes.some((n) => n.kind === 'run') && <li data-kind="run"><span className="wk-know-swatch" data-kind="run" aria-hidden />Job</li>}
              {map.nodes.some((n) => n.kind === 'pr') && <li data-kind="pr"><span className="wk-know-swatch" data-kind="pr" aria-hidden />Pull request</li>}
              <li data-rel="joins"><span className="wk-know-line" data-rel="joins" aria-hidden />joins</li>
              <li data-rel="describes"><span className="wk-know-line" data-rel="describes" aria-hidden />describes</li>
              <li data-rel="governed_by"><span className="wk-know-line" data-rel="governed_by" aria-hidden />governed by</li>
              {typed.some((e) => e.rel === 'tracked_in') && <li data-rel="tracked_in"><span className="wk-know-line" data-rel="tracked_in" aria-hidden />tracked in</li>}
              {typed.some((e) => e.rel === 'addresses' || e.rel === 'closes') && <li data-rel="addresses"><span className="wk-know-line" data-rel="addresses" aria-hidden />the trail (addresses, closes)</li>}
            </ul>
            <div className="wk-know-body">
              <div className="wk-know-canvas" data-testid="knowledge-graph">
                <Suspense fallback={<Skeleton variant="card" />}>
                  <KnowledgeGraph nodes={map.nodes} edges={map.edges} onSelect={(n) => setSelectedKey(n?.key ?? null)} />
                </Suspense>
              </div>
              <div className="wk-know-side">
                {selected !== null && (
                  <div className="wk-gk-card" data-testid="knowledge-selected">
                    <span className="wk-tag">{KIND_WORDS[selected.kind]}</span>
                    <p className="wk-gk-strong">{selected.label}</p>
                    {selected.source !== undefined && <p className="wk-gk-muted">In data source {selected.source}</p>}
                    {selected.repo !== undefined && <p className="wk-gk-muted">In repository {selected.repo}</p>}
                    {selected.summary !== undefined && <p className="wk-gk-content">{selected.summary}</p>}
                    {selected.kind === 'tracker' && <TrackerFacts node={selected} edges={map.edges} byKey={byKey} />}
                    {canForget && (
                      <ForgetKnowledge key={selected.key} node={selected}
                        onDone={(tone, text) => {
                          setForgetNote({ tone, text });
                          // A late answer for A must not dismiss B, picked while A's Forget was in flight (codex r1 #1339).
                          if (tone === 'ok') { const gone = selected.key; setSelectedKey((cur) => (cur === gone ? null : cur)); load(); }
                        }} />
                    )}
                  </div>
                )}
                {forgetNote !== null && (
                  <p className={forgetNote.tone === 'fail' ? 'wk-gk-muted wk-learn-bad' : 'wk-gk-muted'} role="status" data-testid="knowledge-forget-note">
                    {forgetNote.text} <button type="button" className="wk-link wk-se-x" onClick={() => setForgetNote(null)} aria-label="Dismiss">Dismiss</button>
                  </p>
                )}
                <h3 className="wk-know-subtitle">Connections</h3>
                {typed.length === 0 ? (
                  <p className="wk-gk-muted" data-testid="knowledge-connections-empty">No shape connects anything yet. When a profile finds what a table joins or which code describes it, or you approve a shape an agent proposed, it is drawn here.</p>
                ) : (
                  <ul className="wk-know-edges" data-testid="knowledge-connections">
                    {typed.map((e) => (
                      <li key={`${e.rel}:${e.from}:${e.to}:${e.owner ?? ''}`} data-rel={e.rel} data-testid="knowledge-connection">
                        <span className="wk-know-line" data-rel={e.rel} aria-hidden />
                        <span>{edgeWords(e, byKey, map.sources.length > 1)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {notes}
              </div>
            </div>
            {/* The whole map as text: every shape (with its summary), every source's tables and every repository's code. */}
            <details className="wk-know-inventory" data-testid="knowledge-inventory">
              <summary>Everything on the map, as a list</summary>
              {shapes.length > 0 && (
                <>
                  <h3 className="wk-know-subtitle">Approved data shapes</h3>
                  <ul className="wk-know-list">
                    {shapes.map((n) => (
                      <li key={n.key} data-testid="knowledge-inventory-shape">
                        <button type="button" className="wk-ue-link wk-ue-linkbtn" onClick={() => setSelectedKey(n.key)}>{n.label}</button>
                        {n.summary !== undefined && <span className="wk-gk-muted"> {n.summary}</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {groups.out.map((g) => (
                <div key={g.node.key} data-testid="knowledge-inventory-group">
                  <h3 className="wk-know-subtitle">{KIND_WORDS[g.node.kind]}: {g.node.label}</h3>
                  {g.members.length === 0 ? <p className="wk-gk-muted">Nothing listed.</p> : (
                    <ul className="wk-know-list">
                      {g.members.map((m) => (
                        <li key={m.key} data-testid="knowledge-inventory-node" data-key={m.key}>
                          <button type="button" className="wk-ue-link wk-ue-linkbtn" onClick={() => setSelectedKey(m.key)}>{m.label}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {groups.others.length > 0 && (
                <>
                  <h3 className="wk-know-subtitle">Also on the map</h3>
                  <ul className="wk-know-list">
                    {groups.others.map((m) => (
                      <li key={m.key} data-testid="knowledge-inventory-node" data-key={m.key}>
                        <button type="button" className="wk-ue-link wk-ue-linkbtn" onClick={() => setSelectedKey(m.key)}>{m.label}</button>
                        <span className="wk-gk-muted"> {KIND_WORDS[m.kind]}{m.source !== undefined ? ` in ${m.source}` : ''}{m.repo !== undefined ? ` in ${m.repo}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </details>
          </>
        )}
      </section>

      {canForget && <ForgetSource onForgot={load} />}
    </div>
  );
}

/**
 * Forget everything learned from one source (crew#1697 `POST /knowledge/forget {source}`, studio#1248): a file or web
 * address added to the knowledge store, matched exactly as it was added. After a confirm; says how many pieces went
 * and how many were a live data source's structure (left in place: it is refreshed through its source).
 */
function ForgetSource({ onForgot }: { onForgot: () => void }): React.ReactElement {
  const [source, setSource] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'fail'; text: string } | null>(null);
  const inputId = useId();
  const typed = source.trim();
  const forget = async (target: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const out = await forgetKnowledge({ source: target });
      setNote(forgetSourceWords(target, out));
      if (out.forgotten > 0) { setSource(''); onForgot(); }
    } catch (e) {
      setNote({ tone: 'fail', text: forgetFailureWords(e) });
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };
  return (
    <section className="wk-know-map" aria-labelledby={`${inputId}-title`} data-testid="knowledge-forget-source">
      <h2 id={`${inputId}-title`} className="wk-section-title">Forget a source</h2>
      <p className="wk-gk-muted">Agents recall what was learned from the files and web pages added to the knowledge store. To forget everything one of them taught, type it exactly as it was added.</p>
      <form
        className="wk-gk-row"
        onSubmit={(e) => { e.preventDefault(); if (typed !== '') { setNote(null); setAsking(source); } }}
      >
        <label htmlFor={inputId} className="wk-gk-muted">File path or web address</label>
        <input
          id={inputId}
          className="wk-field"
          style={{ flex: '1 1 260px', minWidth: 0, minHeight: 'var(--control-h)', padding: '0 var(--space-3)' }}
          data-testid="knowledge-forget-source-input"
          value={source}
          placeholder="e.g. docs/handbook.md"
          disabled={busy || asking !== null}
          onChange={(e) => setSource(e.target.value)}
        />
        <button type="submit" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="knowledge-forget-source-ask" disabled={typed === '' || busy || asking !== null}>Forget…</button>
      </form>
      {asking !== null && (
        <div role="group" aria-label="Forget this source" data-testid="knowledge-forget-source-confirm">
          <p className="wk-gk-muted">Forget everything learned from “{asking}”? Agents stop recalling it and the knowledge store deletes it. This can’t be undone.{asking !== asking.trim() ? ' What you typed starts or ends with a space, and that space is part of the source.' : ''}</p>
          {/* Not a wk-gk-row: its last quiet button is pushed to the far edge, away from the one it pairs with. */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <button type="button" className="wk-btn wk-btn--danger wk-btn--sm" data-testid="knowledge-forget-source-go" disabled={busy} onClick={() => void forget(asking)}>{busy ? 'Forgetting…' : 'Forget everything from it'}</button>
            <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="knowledge-forget-source-cancel" disabled={busy} onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </div>
      )}
      {note !== null && (
        <p className={note.tone === 'fail' ? 'wk-gk-muted wk-learn-bad' : 'wk-gk-muted'} role="status" data-testid="knowledge-forget-source-note">
          {note.text} <button type="button" className="wk-link wk-se-x" onClick={() => setNote(null)} aria-label="Dismiss">Dismiss</button>
        </p>
      )}
    </section>
  );
}

/**
 * Forget one piece of document knowledge (crew#1697 `POST /knowledge/forget {id}`), after a confirm. Only an "Other
 * knowledge" node can be ({@link forgettableKnowledgeId}); a table says it is refreshed through its data source.
 */
function ForgetKnowledge({ node, onDone }: { node: KnowledgeMapNode; onDone: (tone: 'ok' | 'fail', text: string) => void }): React.ReactElement | null {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = forgettableKnowledgeId(node);
  if (node.kind === 'table') return <p className="wk-gk-muted" data-testid="knowledge-forget-live">A data source’s tables are refreshed through the source, not forgotten.</p>;
  if (id === null) return null;
  const forget = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const out = await forgetKnowledge({ id });
      onDone('ok', out.forgotten > 0 ? `Forgot “${node.label}”. Agents no longer recall it.` : `The knowledge store no longer held “${node.label}”, so nothing was deleted.`);
    } catch (e) {
      onDone('fail', forgetFailureWords(e));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return asking ? (
    <div className="wk-gk-row" role="group" aria-label="Forget this knowledge" data-testid="knowledge-forget-confirm">
      <p className="wk-gk-muted">Forget it for good? Agents stop recalling it and the knowledge store deletes it. This can’t be undone.</p>
      <button type="button" className="wk-btn wk-btn--danger wk-btn--sm" data-testid="knowledge-forget-go" disabled={busy} onClick={() => void forget()}>{busy ? 'Forgetting…' : 'Forget'}</button>
      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="knowledge-forget-cancel" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
    </div>
  ) : (
    <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="knowledge-forget" onClick={() => setAsking(true)}>Forget…</button>
  );
}

/** A selected tracker: its tool, where it is tracked in (its `tracked_in` edges), and where its links are changed. */
function TrackerFacts({ node, edges, byKey }: { node: KnowledgeMapNode; edges: readonly KnowledgeMapEdge[]; byKey: ReadonlyMap<string, KnowledgeMapNode> }): React.ReactElement {
  const ins = edges.filter((e) => e.rel === 'tracked_in' && e.from === node.key).map((e) => byKey.get(e.to)).filter((n): n is KnowledgeMapNode => n !== undefined);
  return (
    <div data-testid="knowledge-selected-tracker">
      {node.tracker !== undefined && <p className="wk-gk-muted">In {node.tracker.source} as {node.tracker.key}</p>}
      <p className="wk-gk-muted">Tracked in: {ins.length === 0 ? 'nothing you can see' : ins.map((n) => `${n.label} (${n.kind === 'project' ? 'project' : 'repository'})`).join(', ')}</p>
      <p className="wk-gk-muted">Linked on the Projects and Repositories pages. Removing a link there takes away that way in: another link may still bring the tracker to the same jobs, and the map follows once crew has updated it.</p>
    </div>
  );
}

const PM_KINDS: ReadonlySet<string> = new Set(['tracker', 'project', 'issue', 'run', 'pr']);
/** The map without its PM nodes, and without any edge that touched one. */
export function withoutPm(m: KnowledgeMapResponse): KnowledgeMapResponse {
  const nodes = m.nodes.filter((n) => !PM_KINDS.has(n.kind));
  const keys = new Set(nodes.map((n) => n.key));
  return { ...m, nodes, edges: m.edges.filter((e) => keys.has(e.from) && keys.has(e.to)) };
}
