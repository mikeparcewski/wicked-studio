import { TechDetails } from './ui/TechDetails.js';
import { useState, useEffect, useMemo, useRef } from 'react';
import { api } from '../api/client.js';
import type { RepoEntry, CodeGraphNode, CodeGraphEdge, CodeGraphData, DomainGraph } from '../api/types.js';
import { coverageOf, requirementsNotGenerated, type RequirementsCoverage } from '../board/requirementsState.js';
import { RequirementsCoverageSummary } from './RequirementsCoverageSummary.js';
import { BlastRings } from './graph/BlastRings.js';
import { blastCompleteness } from '../graph/blastRings.js';
import { CytoGraph } from './CytoGraph.js';
import { HotspotsView } from './HotspotsView.js';
import { useModalEscape } from './Modal.js';

interface Props {
  repo: RepoEntry;
  onClose: () => void;
  onSelectRun?: (runId: string) => void;
  /** Deep-link: open focused on this symbol (ego-slice + selected node). */
  initialFocus?: string | null;
  /** Which graph it opens on: the code graph (default) or the requirements (domain) graph. */
  initialView?: 'code' | 'domain';
}

type TabId = 'graph' | 'hotspots';
type GraphType = 'code' | 'domain';

// Wicked design tokens (matches tokens.css)
const T = {
  canvas:       'var(--surface-base)',
  canvas2:      'var(--surface-rail)',
  surface:      'var(--surface-card)',
  surface2:     'var(--surface-rail)',
  ink:          'var(--ink-high)',
  muted:        'var(--ink-muted)',
  faint:        'var(--ink-dim)',
  hairline:     'var(--surface-raised)',
  hairlineS:    'var(--surface-raised)',
  accent:       'var(--accent)',
  accentInk:    'var(--accent-fg)',
  link:         'var(--accent)',
  ok:           'var(--status-run)',
  deny:         'var(--status-fail)',
  // The former "blue modal" surfaces, now on the surface ramp.
  blue:         'var(--surface-overlay)',
  blue2:        'var(--surface-raised)',
};

const KIND_COLORS: Record<string, string> = {
  function:    'var(--status-run)',
  method:      'var(--status-run)',
  constructor: 'var(--status-run)',
  class:       'var(--status-gate)',
  struct:      'var(--status-gate)',
  interface:   'var(--accent)',
  type_alias:  'var(--accent)',
  trait:       'var(--accent)',
  enum:        'var(--accent-dim)',
  macro:       'var(--accent-dim)',
};
const LANG_COLORS: Record<string, string> = {
  typescript: 'var(--status-run)',
  javascript: 'var(--status-run)',
  rust:       'var(--status-gate)',
  python:     'var(--accent)',
  go:         'var(--accent-dim)',
};
function symbolColor(n: CodeGraphNode): string {
  return KIND_COLORS[n.kind?.toLowerCase()] ?? LANG_COLORS[n.lang?.toLowerCase()] ?? 'var(--ink-muted)';
}

function NodeDetailPanel({
  node,
  edges,
  onClose,
  onBlast,
  onExpand,
  blast,
  blastBusy,
  expandBusy,
}: {
  node: CodeGraphNode;
  edges: CodeGraphEdge[];
  onClose: () => void;
  onBlast?: (node: CodeGraphNode) => void;
  onExpand?: (node: CodeGraphNode) => void;
  blast?: import('../api/types.js').BlastRadius | null;
  blastBusy?: boolean;
  expandBusy?: boolean;
}): React.ReactElement {
  const calledBy = edges.filter((e) => e.tgt === node.id);
  const calls = edges.filter((e) => e.src === node.id);
  const color = symbolColor(node);

  function shortName(symbolId: string): string {
    const parts = symbolId.split('/');
    return parts[parts.length - 1] ?? symbolId;
  }

  return (
    <div
      className="w-full max-h-[45%] md:w-64 md:max-h-none shrink-0 flex flex-col md:border-l overflow-hidden"
      style={{ background: T.canvas2, borderColor: T.hairline }}
    >
      <div
        className="flex items-center gap-1.5 px-3 py-2 border-b shrink-0 min-w-0"
        style={{ borderColor: T.hairline }}
      >
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
        <span
          className="text-xs font-semibold truncate flex-1 font-mono"
          style={{ color: T.ink }}
          title={node.name || node.id}
        >
          {node.name || node.id.split('/').pop()}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          title="Close details"
          className="shrink-0 leading-none text-base"
          style={{ color: T.faint }}
        >
          ×
        </button>
      </div>

      <div className="overflow-y-auto flex-1 p-3 flex flex-col gap-3 text-xs">
        {(onBlast !== undefined || onExpand !== undefined) && (
          <div className="flex gap-2">
            {onBlast !== undefined && (
              <button
                type="button"
                onClick={() => onBlast(node)}
                disabled={blastBusy}
                className="wk-btn wk-btn--secondary wk-btn--sm flex-1"
              >
                {blastBusy ? 'Computing…' : 'Blast radius'}
              </button>
            )}
            {onExpand !== undefined && (
              <button
                type="button"
                onClick={() => onExpand(node)}
                disabled={expandBusy}
                className="wk-btn wk-btn--secondary wk-btn--sm flex-1"
              >
                {expandBusy ? 'Expanding…' : 'Expand neighbors'}
              </button>
            )}
          </div>
        )}
        {blast != null && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium" style={{ color: T.muted }}>
              Blast radius: {blast.dependents.length} {blast.dependents.length === 1 ? 'dependent' : 'dependents'}
            </span>
            {blast.unresolved > 0 && (
              <span
                className="text-xs"
                style={{ color: T.deny }}
                title="References no resolver could bind — repeat call sites of resolved relationships are not counted; 0 is normal for fully-resolved symbols"
              >
                +{blast.unresolved} unresolved call(s) — impact may be larger
              </span>
            )}
            {blast.unresolved === -1 && (
              <span className="text-xs" style={{ color: T.deny }}>Couldn’t work out the blast radius</span>
            )}
            {/* studio#1290: every dependent is drawn as rings by hop in the graph panel (BlastRings), not listed here. */}
            {blast.dependents.length > 0 && blast.unresolved !== -1 && (
              <span data-testid="blast-rings-pointer" className="text-xs" style={{ color: T.faint }}>Drawn as rings by hop in the Graph tab.</span>
            )}
            {/* codex r1: an empty answer cut by its horizon or size limit is not "nothing depends on this". */}
            {blast.dependents.length === 0 && blast.unresolved !== -1 && blastCompleteness(blast).map((n) => (
              <span key={n} data-testid="blast-empty-note" className="text-xs" style={{ color: T.muted }}>{n}</span>
            ))}
          </div>
        )}
        {node.kind && (
          <div className="flex items-center gap-2">
            <span
              className="wk-tag"
              style={{ background: T.surface, color: T.muted }}
            >
              {node.kind}
            </span>
            <span className="capitalize" style={{ color: T.faint }}>{node.lang || ''}</span>
          </div>
        )}

        {node.file && (
          <div>
            <p className="text-xs font-medium mb-0.5" style={{ color: T.faint }}>File</p>
            <p className="font-mono text-xs break-all" style={{ color: T.muted }}>{node.file}</p>
          </div>
        )}

        <div className="flex gap-4">
          <div>
            <p className="text-xs font-medium mb-0.5" style={{ color: T.faint }}>Callers</p>
            <p className="font-mono font-bold" style={{ color: T.ink }}>{node.inDeg}</p>
          </div>
          <div>
            <p className="text-xs font-medium mb-0.5" style={{ color: T.faint }}>Calls</p>
            <p className="font-mono font-bold" style={{ color: T.ink }}>{node.outDeg}</p>
          </div>
        </div>

        {calledBy.length > 0 && (
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: T.faint }}>
              Called by (in view) <span style={{ color: T.muted }}>{calledBy.length}</span>
            </p>
            <div className="flex flex-col gap-0.5">
              {calledBy.slice(0, 10).map((e) => (
                <p key={e.src} className="font-mono text-xs truncate" style={{ color: T.muted }} title={e.src}>{shortName(e.src)}</p>
              ))}
              {calledBy.length > 10 && <p className="text-xs" style={{ color: T.faint }}>+{calledBy.length - 10} more</p>}
            </div>
          </div>
        )}

        {calls.length > 0 && (
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: T.faint }}>
              Calls (in view) <span style={{ color: T.muted }}>{calls.length}</span>
            </p>
            <div className="flex flex-col gap-0.5">
              {calls.slice(0, 10).map((e) => (
                <p key={e.tgt} className="font-mono text-xs truncate" style={{ color: T.muted }} title={e.tgt}>{shortName(e.tgt)}</p>
              ))}
              {calls.length > 10 && <p className="text-xs" style={{ color: T.faint }}>+{calls.length - 10} more</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DomainGraphView({ graph, coverage }: { graph: DomainGraph; coverage: RequirementsCoverage | null }): React.ReactElement {
  // A real GRAPH, not a listing (operator feedback): domains are nodes in the path
  // hierarchy (the only edge material the current artifact carries — requirement
  // `dependencies`/`entities` are empty at this fidelity), sized by requirement
  // count via the CytoGraph inDeg channel. Clicking a node opens its requirements
  // in a detail rail. The filter narrows to matching domains plus their ancestors
  // so the visible slice stays connected.
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const { nodes, edges, reqCounts } = useMemo(() => {
    const paths = Object.keys(graph.domains);
    const present = new Set(paths);
    const counts = new Map<string, number>();
    for (const p of paths) counts.set(p, Object.keys(graph.domains[p]?.requirements ?? {}).length);
    const parentOf = (p: string): string | null => {
      if (p === '(root)') return null;
      let cur = p;
      while (cur.includes('/')) {
        cur = cur.slice(0, cur.lastIndexOf('/'));
        if (present.has(cur)) return cur;
      }
      return present.has('(root)') ? '(root)' : null;
    };
    const childCount = new Map<string, number>();
    const es: CodeGraphEdge[] = [];
    for (const p of paths) {
      const par = parentOf(p);
      if (par !== null) {
        es.push({ src: par, tgt: p });
        childCount.set(par, (childCount.get(par) ?? 0) + 1);
      }
    }
    const ns: CodeGraphNode[] = paths.map((p) => ({
      id: p,
      name: p === '(root)' ? '(root)' : p.slice(p.lastIndexOf('/') + 1),
      kind: 'domain',
      file: p,
      inDeg: Math.min(counts.get(p) ?? 0, 60),
      outDeg: childCount.get(p) ?? 0,
      lang: 'domain',
    }));
    return { nodes: ns, edges: es, reqCounts: counts };
  }, [graph]);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (q === '') return { nodes, edges };
    const direct = new Set(
      nodes
        .filter(
          (n) =>
            n.id.toLowerCase().includes(q) ||
            Object.values(graph.domains[n.id]?.requirements ?? {}).some((r) =>
              (r.title ?? '').toLowerCase().includes(q),
            ),
        )
        .map((n) => n.id),
    );
    // Keep ancestors so the filtered slice stays a connected hierarchy.
    const keep = new Set(direct);
    const byId = new Map(edges.map((e) => [e.tgt, e.src]));
    for (const id of direct) {
      let cur = byId.get(id);
      while (cur !== undefined && !keep.has(cur)) {
        keep.add(cur);
        cur = byId.get(cur);
      }
    }
    return {
      nodes: nodes.filter((n) => keep.has(n.id)),
      edges: edges.filter((e) => keep.has(e.src) && keep.has(e.tgt)),
    };
  }, [nodes, edges, q, graph]);

  const selectedDomain = selected !== null ? graph.domains[selected] : undefined;

  if (nodes.length === 0) {
    return (
      <div className="h-full overflow-y-auto p-4">
        <p className="text-sm text-center mt-8" style={{ color: T.faint }}>No domains in this graph.</p>
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col">
      {coverage !== null && (
        <div className="px-4 py-2 shrink-0 border-b" style={{ borderColor: T.hairline }}>
          <RequirementsCoverageSummary coverage={coverage} testId="domain-graph-coverage" inline />
        </div>
      )}
      <div className="flex items-center gap-3 px-4 py-2 shrink-0 border-b" style={{ borderColor: T.hairline }}>
        <span className="text-xs shrink-0" style={{ color: T.muted }}>
          {nodes.length} domains · {[...reqCounts.values()].reduce((a, b) => a + b, 0)} requirements
        </span>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter domains + requirement titles…"
          className="flex-1 text-xs px-3 py-1.5 rounded-lg border outline-none"
          style={{ border: `1px solid ${T.hairlineS}`, background: T.canvas2, color: T.ink }}
        />
        {q !== '' && (
          <span className="text-xs shrink-0" style={{ color: T.faint }}>
            {visible.nodes.length === 1 ? '1 match' : `${visible.nodes.length} matches`}
          </span>
        )}
      </div>
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-hidden" style={{ background: T.canvas }}>
          <CytoGraph
            nodes={visible.nodes}
            edges={visible.edges}
            externalSelectedId={selected}
            onNodeSelect={(n) => setSelected(n ? n.id : null)}
          />
        </div>
        {selected !== null && selectedDomain && (
          <DomainDetailPanel
            domainId={selected}
            domain={selectedDomain}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  );
}

function DomainDetailPanel({
  domainId,
  domain,
  onClose,
}: {
  domainId: string;
  domain: DomainGraph['domains'][string];
  onClose: () => void;
}): React.ReactElement {
  const REQ_CAP = 150;
  const reqs = Object.entries(domain.requirements ?? {});
  return (
    <div
      className="w-[380px] shrink-0 border-l flex flex-col"
      style={{ borderColor: T.hairlineS, background: T.surface2 }}
    >
      <div className="px-4 py-2.5 border-b flex items-center gap-2 shrink-0" style={{ borderColor: T.hairline, background: T.canvas2 }}>
        <span className="text-xs font-semibold font-mono truncate" style={{ color: T.ink }}>{domainId}</span>
        <span className="text-xs ml-auto shrink-0" style={{ color: T.faint }}>{reqs.length} reqs</span>
        <button type="button" onClick={onClose} aria-label="Close domain details" className="text-sm shrink-0 px-1" style={{ color: T.muted }}>
          ×
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {domain.description && (
          <p className="text-xs px-4 pt-3 pb-1" style={{ color: T.muted }}>{domain.description}</p>
        )}
        {reqs.length === 0 ? (
          <p className="text-xs px-4 py-3" style={{ color: T.faint }}>No requirements recorded for this domain.</p>
        ) : (
          <div className="divide-y" style={{ borderColor: T.hairline }}>
            {reqs.slice(0, REQ_CAP).map(([reqId, req]) => (
              <div key={reqId} className="px-4 py-2.5" style={{ borderColor: T.hairline }}>
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-mono" style={{ color: T.faint }}>{reqId}</span>
                  {req.status && (
                    <span
                      className="text-xs font-semibold px-1.5 py-0.5 rounded"
                      style={{
                        background: req.status === 'active' ? 'var(--status-run-dim)' : req.status === 'deprecated' ? 'var(--status-fail-dim)' : T.surface,
                        color: req.status === 'active' ? T.ok : req.status === 'deprecated' ? T.deny : T.muted,
                      }}
                    >
                      {req.status}
                    </span>
                  )}
                </div>
                <p className="text-xs" style={{ color: T.ink }}>{req.title}</p>
                {req.description && req.description !== req.title && (
                  <p className="text-xs mt-0.5" style={{ color: T.muted }}>{req.description.slice(0, 160)}</p>
                )}
              </div>
            ))}
            {reqs.length > REQ_CAP && (
              <p className="text-xs px-4 py-2" style={{ color: T.faint }}>
                +{reqs.length - REQ_CAP} more requirements
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Traffic-light dots — the wicked "panel" signature header decoration. */
function PanelDots(): React.ReactElement {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-3 h-3 rounded-full" style={{ background: T.deny }} />
      <span className="w-3 h-3 rounded-full" style={{ background: 'var(--status-gate)' }} />
      <span className="w-3 h-3 rounded-full" style={{ background: T.ok }} />
    </div>
  );
}

export function RepoGraphModal({ repo, onClose, onSelectRun, initialFocus, initialView = 'code' }: Props): React.ReactElement {
  const [tab, setTab] = useState<TabId>('graph');
  const [graphType, setGraphType] = useState<GraphType>(initialView);
  const [loading, setLoading] = useState(true);
  const [codeData, setCodeData] = useState<CodeGraphData | null>(null);
  const [domainData, setDomainData] = useState<DomainGraph | null>(null);
  // The real-requirements share (domain-real WIRE 2026-11-01), read off the requirements read: the domain graph's own
  // `coverage` counts placeholders as covered, so it is not shown.
  const [domainCoverage, setDomainCoverage] = useState<RequirementsCoverage | null>(null);
  const [domainLoading, setDomainLoading] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const [annotateError, setAnnotateError] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<CodeGraphNode | null>(null);
  const [hideTests, setHideTests] = useState(true);

  async function runAnnotation(): Promise<void> {
    setAnnotating(true);
    setAnnotateError(null);
    try {
      const { runId } = await api.rerunOnboarding(repo.id);
      onSelectRun?.(runId);
      onClose();
    } catch (e: unknown) {
      setAnnotateError(e instanceof Error ? e.message : String(e));
      setAnnotating(false);
    }
  }

  // §7.7 (slice AC): the shared modal-family Escape — one press, one layer.
  useModalEscape(onClose);

  useEffect(() => {
    setLoading(true);
    const opts = initialFocus != null && initialFocus !== '' ? { focus: initialFocus, limit: 120 } : undefined;
    api
      .getRepoGraph(repo.id, opts)
      .then(({ graph }) => {
        setCodeData(graph);
        // Deep-linked focus (e.g. from a requirement's component): select it on arrival.
        if (opts !== undefined && graph !== null) {
          const hit = graph.nodes.find((n) => n.id === initialFocus || n.name === initialFocus);
          if (hit) {
            setSelectedNode(hit);
            setHighlightId(hit.id);
          }
        }
      })
      .catch(() => setCodeData(null))
      .finally(() => setLoading(false));
  }, [repo.id, initialFocus]);

  useEffect(() => {
    if (graphType !== 'domain' || domainData !== null) return;
    setDomainLoading(true);
    api
      .getRepoDomainGraph(repo.id)
      .then(({ graph }) => { setDomainData(graph); })
      .catch(() => { setDomainData(null); })
      .finally(() => setDomainLoading(false));
    api
      .listRequirements(repo.id, { limit: 1 })
      .then((page) => setDomainCoverage(coverageOf(page)))
      .catch((e: unknown) => setDomainCoverage(requirementsNotGenerated(e)?.share ?? null));
  }, [graphType, domainData, repo.id]);

  function handleNodeSelect(node: CodeGraphNode | null): void {
    setSelectedNode(node);
    if (node !== null) setHighlightId(node.id);
    dropBlast();
  }

  // ── Navigation actions (estate primitives via crew) ──────────────────────
  const [blast, setBlast] = useState<import('../api/types.js').BlastRadius | null>(null);
  const [blastBusy, setBlastBusy] = useState(false);
  /** An impact answer belongs to the symbol it was asked for: a later choice makes the running request stale. */
  const blastRequest = useRef(0);
  const [expandBusy, setExpandBusy] = useState(false);

  function endBlastRequest(): void {
    blastRequest.current += 1;
    setBlastBusy(false);
  }

  function dropBlast(): void {
    endBlastRequest();
    setBlast(null);
  }

  function blastRadius(node: CodeGraphNode): void {
    const request = ++blastRequest.current;
    const current = (): boolean => blastRequest.current === request;
    setBlastBusy(true);
    api
      .getBlastRadius(repo.id, node.name || node.id)
      .then((answer) => { if (current()) setBlast(answer); })
      .catch(() => { if (current()) setBlast({ target: node.name, dependents: [], unresolved: -1 }); })
      .finally(() => { if (current()) setBlastBusy(false); });
  }

  /** MERGE a fetched ego-slice into the current view (progressive navigation). */
  function mergeSlice(graph: NonNullable<Awaited<ReturnType<typeof api.getRepoGraph>>['graph']>): void {
    setCodeData((prev) => {
          if (prev === null) return prev;
          const nodeIds = new Set(prev.nodes.map((n) => n.id));
          const mergedNodes = [...prev.nodes, ...graph.nodes.filter((n) => !nodeIds.has(n.id))];
          const edgeKey = (e: CodeGraphEdge): string => `${e.src}→${e.tgt}`;
          const edgeKeys = new Set(prev.edges.map(edgeKey));
          const mergedEdges = [...prev.edges, ...graph.edges.filter((e) => !edgeKeys.has(edgeKey(e)))];
          return {
            nodes: mergedNodes,
            edges: mergedEdges,
            stats: { nodeCount: mergedNodes.length, edgeCount: mergedEdges.length, fileCount: new Set(mergedNodes.map((n) => n.file)).size },
          };
    });
  }

  function expandNeighbors(node: CodeGraphNode): void {
    setExpandBusy(true);
    api
      .getRepoGraph(repo.id, { focus: node.id, limit: 60 })
      .then(({ graph }) => {
        if (graph !== null) mergeSlice(graph);
      })
      .catch(() => undefined)
      .finally(() => setExpandBusy(false));
  }

  /** Focus a blast-radius dependent: select in-slice, or fetch its ego-slice and merge first. */
  function focusDependent(dep: { id: string; name: string }): void {
    dropBlast();
    const hit = codeData?.nodes.find((n) => n.id === dep.id);
    if (hit) {
      handleNodeSelect(hit);
      return;
    }
    api
      .getRepoGraph(repo.id, { focus: dep.id, limit: 60 })
      .then(({ graph }) => {
        if (graph === null) return;
        mergeSlice(graph);
        const fetched = graph.nodes.find((n) => n.id === dep.id) ?? graph.nodes.find((n) => n.name === dep.name);
        if (fetched) handleNodeSelect(fetched);
      })
      .catch(() => undefined);
  }

  function isTestFile(file: string): boolean {
    const lower = file.toLowerCase();
    const parts = lower.split('/');
    const basename = parts[parts.length - 1] ?? '';
    return (
      parts.some((p) => p === 'test' || p === 'tests' || p === 'spec' || p === 'specs' || p === '__tests__' || p === 'e2e') ||
      basename.startsWith('test_') ||
      /_(test|spec|tests|suite)\.[^.]+$/.test(basename) ||
      /\.(test|spec)\.[^.]+$/.test(basename)
    );
  }

  const allLocalNodes = codeData
    ? codeData.nodes.filter((n) => !!n.file && !n.file.startsWith('node_modules/'))
    : [];
  const localNodes = hideTests
    ? allLocalNodes.filter((n) => !isTestFile(n.file ?? ''))
    : allLocalNodes;
  // Slice W (§5.3): the hidden-tests default is a SILENT filter no longer —
  // the count pill declares what it holds back, in the same breath.
  const hiddenTests = allLocalNodes.length - localNodes.length;
  const codeEmpty = localNodes.length === 0;

  // ── Shared tab pill renderer ────────────────────────────────────────────
  function TabPill<T extends string>({
    value, current, label, onChange,
  }: { value: T; current: T; label: string; onChange: (v: T) => void }): React.ReactElement {
    const active = value === current;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onChange(value)}
        className="rounded px-2.5 py-1 text-xs font-medium transition-colors"
        style={{
          background: active ? T.surface : 'transparent',
          color: active ? T.ink : T.muted,
          boxShadow: active ? 'var(--shadow-card)' : 'none',
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'var(--scrim)' }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Modal card — wicked teal-blue */}
      <div
        className="w-[92vw] h-[92vh] rounded-2xl flex flex-col overflow-hidden"
        style={{
          background: T.blue,
          border: `1px solid ${T.hairlineS}`,
          boxShadow: 'var(--shadow-overlay)',
        }}
      >
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div
          className="flex items-center gap-3 px-5 py-3 border-b shrink-0"
          style={{ background: T.blue2, borderColor: T.hairline }}
        >
          {/* Repo name */}
          <span className="text-sm font-semibold mr-1" style={{ color: T.ink }}>
            {repo.name}
          </span>

          {/* Graph-type pills */}
          <div
            className="flex gap-0.5 rounded p-0.5"
            style={{ background: 'var(--surface-rail)' }}
          >
            {(['code', 'domain'] as GraphType[]).map((t) => (
              <TabPill key={t} value={t} current={graphType} label={t === 'code' ? 'Code' : 'Domain'} onChange={setGraphType} />
            ))}
          </div>

          {/* Sub-tabs (code graph only) */}
          {graphType === 'code' && (
            <div
              className="flex gap-0.5 rounded p-0.5"
              style={{ background: 'var(--surface-rail)' }}
            >
              {(['graph', 'hotspots'] as TabId[]).map((t) => (
                <TabPill key={t} value={t} current={tab} label={t === 'graph' ? 'Graph' : 'Hotspots'} onChange={setTab} />
              ))}
            </div>
          )}

          {/* Tests toggle */}
          {graphType === 'code' && (
            <button
              type="button"
              onClick={() => setHideTests((h) => !h)}
              className="flex items-center gap-1.5 px-2 py-1 rounded text-xs font-medium transition-colors border"
              style={{
                borderColor: hideTests ? T.hairline : 'var(--accent-dim)',
                background:  hideTests ? 'var(--surface-rail)' : 'var(--accent-subtle)',
                color:       hideTests ? T.faint : T.accent,
              }}
            >
              {hideTests ? 'Tests hidden' : 'Tests shown'}
            </button>
          )}

          {/* Node / edge counts */}
          {codeData && graphType === 'code' && (
            <span
              data-testid="graph-node-stats"
              data-hidden-tests={hiddenTests}
              className="text-xs px-2 py-0.5 rounded"
              style={{ background: 'var(--surface-rail)', color: T.muted }}
            >
              {localNodes.length} nodes
              {hiddenTests > 0 ? ` (${hiddenTests} test ${hiddenTests === 1 ? 'file' : 'files'} hidden)` : ''}
              {' · '}{codeData.stats.edgeCount} edges
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close graph"
            title="Close graph"
            className="ml-auto text-xl leading-none w-7 h-7 flex items-center justify-center rounded transition-colors"
            style={{ color: T.faint }}
            onMouseEnter={(e) => (e.currentTarget.style.color = T.ink)}
            onMouseLeave={(e) => (e.currentTarget.style.color = T.faint)}
          >
            ×
          </button>
        </div>

        {/* ── Content ────────────────────────────────────────────────────── */}
        <div className="flex-1 overflow-hidden" style={{ background: T.blue }}>
          {loading && graphType === 'code' ? (
            <div className="flex items-center justify-center h-full">
              <span className="text-sm" style={{ color: T.muted }}>Loading…</span>
            </div>
          ) : graphType === 'domain' ? (
            domainLoading ? (
              <div className="flex items-center justify-center h-full">
                <span className="text-sm" style={{ color: T.muted }}>Loading domain graph…</span>
              </div>
            ) : !domainData ? (
              <div className="flex items-center justify-center h-full">
                <div
                  className="max-w-sm w-full mx-auto p-6 rounded-xl border flex flex-col gap-4"
                  style={{ border: `1px solid ${T.hairlineS}`, background: T.canvas2 }}
                >
                  <p className="text-sm font-semibold" style={{ color: T.ink }}>No domain map yet</p>
                  <p className="text-xs leading-relaxed" style={{ color: T.muted }}>
                    The domain map needs every part of the code linked to a requirement first. Run the
                    domain extraction workflow for this repository, then re-run onboarding to build it.
                  </p>
                  {domainCoverage !== null && domainCoverage.behaviorBearing > 0 ? (
                    <div className="rounded-lg p-4 border" style={{ border: `1px solid ${T.hairline}` }}>
                      <RequirementsCoverageSummary coverage={domainCoverage} testId="domain-graph-coverage" bar />
                    </div>
                  ) : (
                    <p className="text-xs" style={{ color: T.faint }}>
                      No requirements counted yet. Run the domain extraction workflow for this repository first.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => void runAnnotation()}
                    disabled={annotating}
                    className="self-start rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
                    style={{ background: T.accent, color: T.accentInk }}
                  >
                    {annotating ? 'Starting…' : 'Run annotation workflow →'}
                  </button>
                  {/* §7.8 (slice AC, EC43): the named action's blast radius. */}
                  <p data-testid="action-preview" className="text-xs" style={{ color: T.faint }}>
                    launches the annotation workflow as a governed run — writes behavior
                    annotations into this repo's domain model; typically minutes
                  </p>
                  {annotateError && (
                    <div><p className="wk-field-note wk-field-note--bad">Couldn’t start the annotation. Try again in a moment.</p><TechDetails text={annotateError} /></div>
                  )}
                </div>
              </div>
            ) : (
              <DomainGraphView graph={domainData} coverage={domainCoverage} />
            )
          ) : codeEmpty ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm" style={{ color: T.muted }}>
                Code graph not yet available — run onboarding first.
              </p>
            </div>
          ) : (
            <div className="h-full flex flex-col md:flex-row p-4 gap-4 overflow-y-auto md:overflow-y-visible">
              {/* studio#1290: on a phone the detail panel goes under the graph, so the canvas (and the rings) keep the width,
                  and the graph keeps 440px with the body scrolling below it (coord round 2: a 320px phone left it 140px). */}
              {/* ── Left: graph panel + hotspots ─────────────────────────── */}
              <div data-testid="repo-graph-main" className="flex-1 flex flex-col gap-3 min-w-0 overflow-hidden min-h-[440px] md:min-h-0">

                {/* Graph panel — wicked .wf-preview / .gc style */}
                <div
                  className="rounded-xl overflow-hidden flex flex-col"
                  style={{
                    display: tab === 'graph' ? 'flex' : 'none',
                    flex: 1,
                    border: `1px solid ${T.hairlineS}`,
                    background: T.canvas2,
                    boxShadow: 'var(--shadow-overlay)',
                  }}
                >
                  {/* Panel header — traffic lights + title */}
                  <div
                    className="flex items-center gap-3 px-4 py-2.5 border-b shrink-0"
                    style={{ background: T.canvas, borderColor: T.hairline }}
                  >
                    <PanelDots />
                    <span className="font-mono text-xs ml-1" style={{ color: T.faint }}>
                      code-graph · <span style={{ color: T.link }}>{repo.name}</span>
                    </span>
                    <span
                      className="ml-auto font-mono text-xs px-2 py-0.5 rounded"
                      style={{ background: T.surface, color: T.muted }}
                    >
                      {localNodes.length} nodes
                    </span>
                  </div>
                  {/* Graph canvas */}
                  <div className="flex-1 overflow-hidden" style={{ background: T.canvas }}>
                    {/* Mounted only while the Graph tab shows: a canvas laid out in a hidden panel fits to nothing
                        (a Blast radius asked from Hotspots draws when Graph opens). */}
                    {tab === 'graph' && blast != null && blast.dependents.length > 0 && blast.unresolved !== -1 ? (
                      <BlastRings blast={blast} onOpen={focusDependent} onBack={() => setBlast(null)} />
                    ) : (
                      <CytoGraph
                        nodes={localNodes}
                        edges={codeData!.edges}
                        externalSelectedId={highlightId}
                        onNodeSelect={handleNodeSelect}
                      />
                    )}
                  </div>
                </div>

                {/* Hotspots panel */}
                <div
                  className="rounded-xl overflow-hidden flex flex-col"
                  style={{
                    display: tab === 'hotspots' ? 'flex' : 'none',
                    flex: 1,
                    border: `1px solid ${T.hairlineS}`,
                    background: T.canvas2,
                    boxShadow: 'var(--shadow-overlay)',
                  }}
                >
                  <div
                    className="flex items-center gap-3 px-4 py-2.5 border-b shrink-0"
                    style={{ background: T.canvas, borderColor: T.hairline }}
                  >
                    <PanelDots />
                    <span className="font-mono text-xs ml-1" style={{ color: T.faint }}>
                      hotspots · <span style={{ color: T.link }}>{repo.name}</span>
                    </span>
                  </div>
                  <div className="flex-1 overflow-hidden" style={{ background: T.surface2 }}>
                    <HotspotsView
                      nodes={localNodes}
                      selectedId={selectedNode?.id ?? null}
                      onSelect={handleNodeSelect}
                    />
                  </div>
                </div>
              </div>

              {/* ── Right: node detail panel ──────────────────────────────── */}
              {selectedNode && (
                <NodeDetailPanel
                  node={selectedNode}
                  edges={codeData!.edges}
                  onClose={() => { setSelectedNode(null); endBlastRequest(); }}
                  onBlast={blastRadius}
                  onExpand={expandNeighbors}
                  blast={blast}
                  blastBusy={blastBusy}
                  expandBusy={expandBusy}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
