import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * DES-KNOWLEDGE-DATA-001 §10, §19 B4 in studio: data-shape proposals in the one review (kind `knowledge`), Understand's
 * Knowledge view (the review on top, crew's map below, drawn and listed in words) and the source sheet's Profile box.
 *
 * NEGATIVE CONTROL (studio's half): the view draws ONLY what crew's map answers. A shape still pending, or declined, is
 * in the review queue (or gone from it) but never in the map, so it is never drawn or listed as a connection, even
 * when its payload names joins (crew's half, the map's own read, is crew's knowledge-shapes-estate-live test).
 */

const apiFetch = vi.fn();
vi.mock('../src/api/client.js', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
// The canvas is cytoscape's (it has its own tests in the graph modal); here it shows what it was handed.
vi.mock('../src/components/desk/KnowledgeGraph.js', () => ({
  KnowledgeGraph: ({ nodes, edges, onSelect }: { nodes: Array<{ key: string; label: string }>; edges: Array<{ rel: string; from: string; to: string }>; onSelect?: (n: unknown) => void }) => (
    <div data-testid="knowledge-graph-stub" data-nodes={nodes.map((n) => n.label).join('|')} data-rels={edges.map((e) => e.rel).join('|')} data-edges={edges.map((e) => `${e.rel}:${e.from}->${e.to}`).join('|')}>
      {nodes.map((n) => <button key={n.key} type="button" data-testid="graph-stub-node" data-key={n.key} onClick={() => onSelect?.(n)}>{n.label}</button>)}
    </div>
  ),
}));

const { KnowledgeView, edgeWords } = await import('../src/components/desk/KnowledgeView.js');
const { PROFILE_MEANS, ProfileBox, profileRefusal, profileWords } = await import('../src/components/sources/ProfileBox.js');
const { readKnowledgeMap, readSourceProfile, knowledgePayload, KNOWLEDGE_VIEW_PATH, ProfileWireError } = await import('../src/api/knowledgeShapes.js');
const { ProposalsList } = await import('../src/components/ProposalsList.js');
const { proposalConsequence, proposalConsequenceLine } = await import('../src/board/proposalTriage.js');
const { proposalKind } = await import('../src/api/proposals.js');
const { ApiError } = await import('../src/api/errors.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
type Proposal = import('../src/api/proposals.js').Proposal;

const SID = '3f0c9a1e-0000-4000-8000-00000000b4a1';
const T = `knowledge:kdoc synthetic source:${SID}/support.tickets:`;
const R = `knowledge:kdoc synthetic source:${SID}/support.regions:`;
const A = `knowledge:kdoc synthetic source:${SID}/support.assignments:`;
const SHAPE_OK = 'knowledge:kconcept synthetic proposal:p-ok:';
const SHAPE_A = 'knowledge:kconcept synthetic proposal:p-pend:';
const CODE = 'estate:scip-typescript npm escalations 1.0 src/`ticket.ts`/Ticket#';

function shapeProposal(id: string, relation: string, joinsTo: string, state: Proposal['state'] = 'pending'): Proposal {
  return {
    id,
    kind_type: 'knowledge',
    payload: {
      content: `${relation} in data source support-pg: 100-9,999 rows. It joins ${joinsTo}.`,
      class: 'concept',
      scope: `source:${SID}`,
      capture: 'profile',
      relate: [{ rel: 'derived_from', to: 'x' }],
      relate_code: [],
      shape: { format: 1, sourceId: SID, source: 'support-pg', relation, profile: { key: relation, rows: '100-9,999', columns: [], error: null }, joins: [{ from: relation, columns: ['ticket_id'], to: joinsTo, references: ['id'], basis: 'name_type', overlap: 'all' }], describes: [] },
    },
    facets: {},
    provenance: {},
    state,
    created_at: 1_700_000_000,
  };
}

/** The map crew answers: one approved shape (tickets joins regions, describes Ticket). */
const MAP = {
  nodes: [
    { key: `source:${SID}`, kind: 'source', label: 'support-pg' },
    { key: T, kind: 'table', label: 'support.tickets', source: 'support-pg' },
    { key: R, kind: 'table', label: 'support.regions', source: 'support-pg' },
    { key: A, kind: 'table', label: 'support.assignments', source: 'support-pg' },
    { key: SHAPE_OK, kind: 'shape', label: 'support.tickets shape', proposalId: 'p-ok', summary: 'support.tickets in data source support-pg …' },
    { key: 'repo:escalations', kind: 'repo', label: 'escalations' },
    { key: CODE, kind: 'code', label: 'Ticket', repo: 'escalations' },
    { key: 'bad', kind: 'nonsense', label: 'dropped' },
  ],
  edges: [
    { rel: 'contains', from: `source:${SID}`, to: T, confidence: null, evidence: null, owner: null },
    { rel: 'derived_from', from: SHAPE_OK, to: T, confidence: 1, evidence: null, owner: 'kconcept synthetic proposal:p-ok:' },
    { rel: 'joins', from: T, to: R, confidence: 0.95, evidence: { basis: 'fk', on: [{ columns: ['region_id'], references: ['id'], basis: 'fk', overlap: 'all' }] }, owner: 'kconcept synthetic proposal:p-ok:' },
    { rel: 'describes', from: T, to: CODE, confidence: 0.6, evidence: { basis: 'name' }, owner: 'kconcept synthetic proposal:p-ok:' },
    { rel: 'joins', from: T, to: 'knowledge:nowhere', confidence: 1, evidence: null, owner: null },
  ],
  sources: [{ id: SID, name: 'support-pg', described: true, inKnowledge: true, tables: 3 }],
  shapes: 1,
  skipped: 0,
  truncated: false,
  notes: [],
};

let queue: Proposal[] = [];
const calls: string[] = [];
beforeEach(() => {
  calls.length = 0;
  queue = [shapeProposal('p-pend', 'support.assignments', 'support.tickets'), { ...shapeProposal('p-mem', 'x', 'y'), kind_type: 'memory', payload: { content: 'a memory' } }];
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: unknown, init?: { method?: string }) => {
    const s = String(path);
    calls.push(`${init?.method ?? 'GET'} ${s}`);
    if (s === '/knowledge/map') return Promise.resolve(structuredClone(MAP));
    if (s.endsWith('/approve') || s.endsWith('/reject')) {
      const id = s.split('/')[2];
      queue = queue.filter((p) => p.id !== id);
      return Promise.resolve(s.endsWith('/approve') ? { outcome: 'promoted', active_id: `kconcept synthetic proposal:${id}:` } : { ok: true });
    }
    if (s.startsWith('/proposals')) return Promise.resolve({ proposals: queue });
    if (s.endsWith('/profile')) return Promise.resolve(PROFILE);
    return Promise.reject(new Error(`unexpected ${s}`));
  });
});
afterEach(() => cleanup());

describe('the wire, read defensively', () => {
  it('keeps only well-formed nodes and edges whose both ends are kept', () => {
    const m = readKnowledgeMap(MAP);
    expect(m.nodes.map((n) => n.kind)).toEqual(['source', 'table', 'table', 'table', 'shape', 'repo', 'code']);
    expect(m.edges.map((e) => e.rel)).toEqual(['contains', 'derived_from', 'joins', 'describes']);
    expect(readKnowledgeMap(null)).toEqual({ nodes: [], edges: [], sources: [], shapes: 0, skipped: 0, truncated: false, notes: [] });
  });

  it('folds kind_type knowledge to its own kind, and says a shape\'s links in words', () => {
    const p = shapeProposal('p1', 'support.assignments', 'support.tickets');
    expect(proposalKind(p)).toBe('knowledge');
    expect(knowledgePayload(p)).toMatchObject({ relation: 'support.assignments', source: 'support-pg', links: [{ rel: 'joins', text: 'joins support.tickets on ticket_id = id (matching name and type; every value matches)' }] });
  });

  it('with more than one source, a connection says which source each table is in', () => {
    const byKey = new Map([
      ['a', { key: 'a', kind: 'table' as const, label: 'public.customers', source: 'eu-pg' }],
      ['b', { key: 'b', kind: 'table' as const, label: 'public.addresses', source: 'eu-pg' }],
    ]);
    const e = { rel: 'joins', from: 'a', to: 'b', confidence: 1, evidence: null, owner: null };
    expect(edgeWords(e, byKey, true)).toBe('public.customers in eu-pg joins public.addresses in eu-pg');
    expect(edgeWords(e, byKey)).toBe('public.customers joins public.addresses');
  });

  it('says an edge in words, with its evidence', () => {
    const m = readKnowledgeMap(MAP);
    const byKey = new Map(m.nodes.map((n) => [n.key, n]));
    expect(edgeWords(m.edges[2]!, byKey)).toBe('support.tickets joins support.regions on region_id = id (a foreign key)');
    expect(edgeWords(m.edges[3]!, byKey)).toBe('support.tickets describes Ticket in escalations (named alike)');
    const two = { ...m.edges[2]!, evidence: { basis: 'fk', on: [{ columns: ['reporter_id'], references: ['id'] }, { columns: ['assignee_id'], references: ['id'], cut: true }], more: 2 } };
    expect(edgeWords(two, byKey)).toBe('support.tickets joins support.regions on reporter_id = id; assignee_id = id…, and 2 more (a foreign key)');
  });
});

describe('Understand → Knowledge', () => {
  it('reviews the pending data shapes (only kind knowledge) above the map of what is approved', async () => {
    render(<KnowledgeView />);
    const review = await screen.findByTestId('proposals-section');
    expect(review.getAttribute('data-kind')).toBe('knowledge');
    const cards = await within(review).findAllByTestId('proposal-card');
    // It holds every knowledge proposal (data shapes and agents' notes), so its heading names neither alone.
    expect(within(review).getByRole('heading').textContent).toContain('Knowledge to review');
    expect(cards.map((c) => c.getAttribute('data-proposal-id'))).toEqual(['p-pend']);
    expect(within(cards[0]!).getByTestId('proposal-kind-chip').textContent).toBe('Data shape');
    expect(within(cards[0]!).getByTestId('proposal-knowledge-subject').textContent).toContain('support.assignments');
    expect(within(cards[0]!).getByTestId('proposal-knowledge-links').textContent).toContain('joins support.tickets on ticket_id = id');
    expect(within(cards[0]!).getByTestId('proposal-knowledge-effect').textContent).toContain('Knowledge map');
    expect(within(cards[0]!).getByTestId('proposal-provenance').textContent).toContain('crew’s profiler, when you profiled the source');
    const connections = await screen.findAllByTestId('knowledge-connection');
    expect(connections.map((c) => c.textContent)).toEqual([
      'support.tickets joins support.regions on region_id = id (a foreign key)',
      'support.tickets describes Ticket in escalations (named alike)',
    ]);
    expect(screen.getByTestId('knowledge-map-summary').textContent).toBe('1 data source · 3 tables · 1 data shape · 2 connections');
  });

  it('NEGATIVE CONTROL: a pending or declined shape is never drawn (no node, no edge, no line); approved, it is', async () => {
    const user = userEvent.setup();
    render(<KnowledgeView />);
    await screen.findByTestId('knowledge-graph-stub');
    // p-pend (pending) is about support.assignments -> support.tickets: the map has no such shape or edge.
    const drawn = (): string => {
      const stub = screen.getByTestId('knowledge-graph-stub');
      return [...screen.getAllByTestId('knowledge-connection').map((c) => c.textContent ?? ''), stub.getAttribute('data-nodes') ?? '', stub.getAttribute('data-edges') ?? ''].join('\n');
    };
    expect(drawn()).not.toContain('support.assignments joins');
    expect(screen.getByTestId('knowledge-graph-stub').getAttribute('data-edges')).not.toContain(`->${A}`);
    expect(screen.getByTestId('knowledge-graph-stub').getAttribute('data-edges')).not.toContain(`${A}->`);
    expect(drawn()).not.toContain('support.assignments shape');
    // Decline it: it leaves the review, and still nothing draws it.
    await user.click(within(await screen.findByTestId('proposal-card')).getByTestId('proposal-reject'));
    await waitFor(() => expect(screen.queryByTestId('proposal-card')).toBeNull());
    await waitFor(() => expect(calls.filter((c) => c === 'GET /knowledge/map')).toHaveLength(2));
    expect(drawn()).not.toContain('support.assignments joins');
    expect(screen.getByTestId('knowledge-graph-stub').getAttribute('data-edges')).not.toContain(`${A}->`);
    expect(calls).toContain('POST /proposals/p-pend/reject');
  });

  it('approving a shape reads the map again and draws what crew now answers', async () => {
    const user = userEvent.setup();
    let approved = false;
    const after = structuredClone(MAP);
    after.nodes.push({ key: SHAPE_A, kind: 'shape', label: 'support.assignments shape', proposalId: 'p-pend', summary: 's' } as never);
    after.edges.push({ rel: 'joins', from: A, to: T, confidence: 0.75, evidence: { basis: 'name_type', on: [{ columns: ['ticket_id'], references: ['id'], basis: 'name_type' }] }, owner: 'kconcept synthetic proposal:p-pend:' } as never);
    apiFetch.mockImplementation((path: unknown) => {
      const s = String(path);
      if (s === '/knowledge/map') return Promise.resolve(structuredClone(approved ? after : MAP));
      if (s.endsWith('/approve')) {
        approved = true;
        queue = queue.filter((p) => p.id !== 'p-pend');
        return Promise.resolve({ outcome: 'promoted', active_id: 'kconcept synthetic proposal:p-pend:' });
      }
      return Promise.resolve({ proposals: queue });
    });
    render(<KnowledgeView />);
    await user.click(within(await screen.findByTestId('proposal-card')).getByTestId('proposal-approve'));
    await waitFor(() => expect(screen.getByTestId('knowledge-graph-stub').getAttribute('data-edges')).toContain(`joins:${A}->${T}`));
    expect(screen.getAllByTestId('knowledge-connection').map((c) => c.textContent)).toContain('support.assignments joins support.tickets on ticket_id = id (matching name and type)');
  });

  it('only the newest map read is shown; a selection the map no longer holds is cleared', async () => {
    const user = userEvent.setup();
    const pending: Array<(v: unknown) => void> = [];
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? new Promise((r) => pending.push(r)) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    await waitFor(() => expect(pending).toHaveLength(1));
    pending[0]!(structuredClone(MAP));
    await user.click((await screen.findAllByTestId('graph-stub-node')).find((b) => b.getAttribute('data-key') === SHAPE_OK)!);
    expect(screen.getByTestId('knowledge-selected').textContent).toContain('support.tickets shape');
    // Two refreshes: the older answers last, and must not win; the newer one no longer holds the shape.
    await user.click(screen.getByTestId('knowledge-map-refresh'));
    await user.click(screen.getByTestId('knowledge-map-refresh'));
    const without = structuredClone(MAP);
    without.nodes = without.nodes.filter((n) => n.key !== SHAPE_OK);
    pending[2]!(without);
    await waitFor(() => expect(screen.queryByTestId('knowledge-selected')).toBeNull());
    pending[1]!(structuredClone(MAP));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('knowledge-graph-stub').getAttribute('data-nodes')).not.toContain('support.tickets shape');
  });

  it('crew#1625: a profiled shape that connects nothing is not sent to an approval that does not exist', async () => {
    const lone = { ...structuredClone(MAP), edges: MAP.edges.filter((e) => e.rel === 'contains' || e.rel === 'derived_from') };
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? Promise.resolve(lone) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    const empty = await screen.findByTestId('knowledge-connections-empty');
    expect(empty.textContent).toContain('When a profile finds what a table joins');
    expect(empty.textContent).not.toContain('Approve a data shape above');
    expect(screen.getByTestId('knowledge-map-summary').textContent).toBe('1 data source · 3 tables · 1 data shape · 0 connections');
  });

  it('says what crew noted even when the map is empty, and how many approved shapes it could not draw', async () => {
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? Promise.resolve({ nodes: [], edges: [], sources: [], shapes: 0, skipped: 2, truncated: true, notes: ["pg's tables could not be read from estate just now"] }) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    expect((await screen.findByTestId('knowledge-map-note')).textContent).toContain('could not be read');
    expect(screen.getByTestId('knowledge-map-skipped').textContent).toContain('2 approved shapes are not drawn');
  });

  it('holds the whole map as a list: every node the map draws, each selectable from the keyboard', async () => {
    const user = userEvent.setup();
    const odd = structuredClone(MAP);
    odd.nodes.push({ key: 'knowledge:ksection x', kind: 'knowledge', label: 'a section' } as never);
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? Promise.resolve(odd) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    const inv = await screen.findByTestId('knowledge-inventory');
    const listed = new Set([
      ...within(inv).getAllByTestId('knowledge-inventory-node').map((x) => x.getAttribute('data-key')),
      ...within(inv).getAllByTestId('knowledge-inventory-group').map((g) => g.textContent),
    ]);
    const keysListed = within(inv).getAllByTestId('knowledge-inventory-node').map((x) => x.getAttribute('data-key'));
    const drawn = readKnowledgeMap(odd).nodes.filter((n) => n.kind !== 'shape' && n.kind !== 'source' && n.kind !== 'repo').map((n) => n.key);
    expect(keysListed.sort()).toEqual([...drawn].sort());
    expect(listed.size).toBeGreaterThan(0);
    expect(within(inv).getAllByTestId('knowledge-inventory-shape')).toHaveLength(1);
    // Selecting from the list shows the node's detail (no pointer on the canvas needed).
    await user.click(within(inv).getByRole('button', { name: 'Ticket' }));
    expect(screen.getByTestId('knowledge-selected').textContent).toContain('In repository escalations');
  });

  it('under Strict Mode too, an older read answering last never replaces the newest', async () => {
    const pending: Array<{ ok: (v: unknown) => void; fail: (e: unknown) => void }> = [];
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? new Promise((ok, fail) => pending.push({ ok, fail })) : Promise.resolve({ proposals: [] })));
    render(<StrictMode><KnowledgeView /></StrictMode>);
    await waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
    const last = pending.length - 1;
    pending[last]!.ok(structuredClone(MAP));
    await screen.findByTestId('knowledge-graph-stub');
    for (let i = 0; i < last; i++) pending[i]!.fail(new Error('old read failed'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('knowledge-map-error')).toBeNull();
    expect(screen.getByTestId('knowledge-graph-stub')).toBeTruthy();
  });

  it('a profile field of the wrong type is narrowed, never coerced', () => {
    const p = readSourceProfile({ name: 'pg', relations: [{ key: 's.t', rows: '1-99', columns: [{ name: 'c', cardinality: ['unique'] }, { name: 'd', cardinality: { toString: null } }] }], written: [], joins: [{ from: 's.t', to: 's.u', overlap: ['all'] }, { from: 's.t', to: 's.v', overlap: { toString: null } }] });
    expect(p.relations[0]!.columns.map((c) => c.cardinality)).toEqual(['unknown', 'unknown']);
    expect(p.joins.map((j) => j.overlap)).toEqual([null, null]);
  });

  // Journey 2026-11-04 (apps-k5-chat, shot 8-knowledge-before): all 30 cards in Understand's review said "Data shape",
  // though 24 were knowledge notes agents filed about repositories (one a "__PROBE__ test"). Payloads as :7721 held them.
  it('labels each knowledge proposal by what it is: only one that links something is a data shape', () => {
    const note = (id: string, content: string, source: string, rev: string, agent: string): Proposal => ({
      id, kind_type: 'knowledge', payload: { content, class: 'concept', source, source_rev: rev },
      facets: { project: 'wicked-core', repo: 'wicked-core' }, provenance: { run_agent: agent, run_id: 'r-1' }, state: 'pending', created_at: 1_700_000_000,
    });
    const gardenShape: Proposal = {
      id: 'p-garden', kind_type: 'knowledge', facets: {}, provenance: { run_agent: 'claude', run_id: 'r-2' }, state: 'pending', created_at: 1_700_000_000,
      // Only `relate_code` (review r2: each link key on its own makes a shape).
      payload: { content: 'support.tickets: one row per ticket.', source: 'garden:data-shapes/support-pg/support.tickets', class: 'concept', scope: `source:${SID}`, capture: 'shapes', relate_code: [{ rel: 'describes', code_id: 'x', repo: 'escalations' }] },
    };
    const cards = [
      note('p-probe', '__PROBE__ test', 'wicked-core:src/actor.rs', 'probe', 'pi'),
      note('p-note', 'src/actor.rs single-writer model: one thread owns the writable store.', 'wicked-core:src/actor.rs', 'a340826', 'pi'),
      shapeProposal('p-shape', 'support.assignments', 'support.tickets'),
      gardenShape,
    ];
    render(<ProposalsList proposals={cards} loading={false} error={null} decidingIds={new Set()} onApprove={() => undefined} onReject={() => undefined} />);
    const shown = screen.getAllByTestId('proposal-card').map((c) => [c.getAttribute('data-proposal-id'), within(c).getByTestId('proposal-kind-chip').textContent]);
    expect(shown).toEqual([['p-probe', 'Knowledge note'], ['p-note', 'Knowledge note'], ['p-shape', 'Data shape'], ['p-garden', 'Data shape']]);
    // A note is never promised a place on the map; a shape is.
    const effect = (id: string): string => within(screen.getAllByTestId('proposal-card').find((c) => c.getAttribute('data-proposal-id') === id)!).getByTestId('proposal-knowledge-effect').textContent ?? '';
    expect(effect('p-note')).toContain('the Knowledge map does not draw it');
    expect(effect('p-shape')).toContain('Approving adds it to the Knowledge map');
    // The needs-you line says the same.
    expect(proposalConsequenceLine(cards[1]!)).toBe('Adds a knowledge note agents recall; no rule changes');
    expect(proposalConsequenceLine(cards[3]!)).toBe('Adds a data shape to the Knowledge map; no rule changes');
  });

  it('a data shape takes no memory or policy path: its consequence is its own, and it is reviewed in the Knowledge map', () => {
    const k = shapeProposal('p1', 'support.t', 'support.u');
    expect(proposalConsequence(k)).toBe('unknown');
    expect(proposalConsequenceLine(k)).toBe('Adds a data shape to the Knowledge map; no rule changes');
  });

  it('says what to do when there is nothing to map, and a failed read with a retry', async () => {
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? Promise.resolve({ nodes: [], edges: [], sources: [], shapes: 0, skipped: 0, truncated: false, notes: [] }) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    expect((await screen.findByTestId('knowledge-map-empty')).textContent).toContain('profile it on its sheet');
    cleanup();
    apiFetch.mockImplementation((path: unknown) => (String(path) === '/knowledge/map' ? Promise.reject(new ApiError(502, 'estate could not be read')) : Promise.resolve({ proposals: [] })));
    render(<KnowledgeView />);
    expect(await screen.findByTestId('knowledge-map-error')).toBeTruthy();
  });
});

const PROFILE = {
  name: 'support-pg',
  sourceId: SID,
  profiledAt: '2026-11-04T10:00:00Z',
  relations: [
    { key: 'support.tickets', rows: '100-9,999', error: null, columns: [{ name: 'id', type: 'integer', nullPct: 0, hasNulls: false, cardinality: 'unique', keyCandidate: true }] },
    { key: 'support.audit_log', rows: null, error: 'timeout', columns: [] },
  ],
  joins: [{ from: 'support.tickets', columns: ['region_id'], to: 'support.regions', references: ['id'], basis: 'fk', overlap: 'all' }],
  describes: [],
  // crew's route body since crew#1625 (wicked-crew packages/crew/src/knowledge/shapes/routes.ts, the SourceProfileResponse it answers).
  written: [{ id: 'p1', relation: 'support.tickets' }, { id: 'p2', relation: 'support.audit_log' }],
  unchanged: 0,
  replaced: 0,
  proposed: [],
  alreadyProposed: 0,
  codeSearch: { searched: [], notSearched: [] },
};

describe('the source sheet\'s Profile box', () => {
  it('profiles on a click, says what it found in bands and wrote into knowledge, and links to the map', async () => {
    const user = userEvent.setup();
    render(<ProfileBox source="support-pg" />);
    await user.click(screen.getByTestId('source-profile-run'));
    const out = await screen.findByTestId('source-profile-result');
    expect(calls).toEqual(['POST /sources/support-pg/profile']);
    expect(out.textContent).toContain('Profiled 1 table, found 1 join. Wrote 2 data shapes into knowledge. 1 table could not be read.');
    expect(out.textContent).not.toContain('review');
    expect(within(out).getByTestId('source-profile-rows').textContent).toBe('support.tickets: 100-9,999 rows · key id · joins support.regionssupport.audit_log: not read (timeout)');
    expect(within(out).getByTestId('source-profile-review').getAttribute('href')).toBe(KNOWLEDGE_VIEW_PATH);
    expect(screen.getByTestId('source-profile-run').textContent).toBe('Profile again');
  });

  it('a re-profile says what it wrote, left unchanged and replaced, read through the parser', async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation(() => Promise.resolve({ ...PROFILE, written: [{ id: 'p3', relation: 'support.tickets' }], unchanged: 1, replaced: 1 }));
    render(<ProfileBox source="support-pg" />);
    await user.click(screen.getByTestId('source-profile-run'));
    const out = await screen.findByTestId('source-profile-result');
    expect(out.textContent).toContain('Wrote 1 data shape into knowledge. 1 shape was already in knowledge, unchanged. Replaced 1 older shape.');
  });

  it('reads a profile defensively: a malformed answer is an error the box says, never a crash', async () => {
    expect(() => readSourceProfile({ name: 'support-pg' })).toThrow(ProfileWireError);
    const p = readSourceProfile({ name: 'pg', relations: [{ key: 's.t', rows: 'lots', columns: [{ name: 'c', cardinality: 'weird' }, 7] }, 'x'], written: [{ id: 'p1' }, null], joins: [{ from: 's.t' }], unchanged: 'x', replaced: -1 });
    expect(p.relations).toEqual([{ key: 's.t', rows: null, error: 'unreadable', columns: [{ name: 'c', type: '', nullPct: null, hasNulls: false, cardinality: 'unknown', keyCandidate: false }] }]);
    expect(p.joins).toEqual([]);
    expect(p.written).toEqual([{ id: 'p1', relation: '' }]);
    expect([p.unchanged, p.replaced]).toEqual([0, 0]);
    // Counts are narrowed, never coerced: a numeric string or a fraction is 0; a count crew sent is kept.
    expect(readSourceProfile({ name: 'pg', relations: [], written: [], unchanged: '2', replaced: 1.5 })).toMatchObject({ unchanged: 0, replaced: 0 });
    expect(readSourceProfile({ name: 'pg', relations: [], written: [], unchanged: 3, replaced: 1 })).toMatchObject({ unchanged: 3, replaced: 1 });
    // crew#1625: a crew that still files the profile for review (no `written`) is said, never shown as nothing written.
    expect(() => readSourceProfile({ name: 'pg', relations: [], proposed: [{ id: 'p1', relation: 's.t' }], alreadyProposed: 0 })).toThrow(ProfileWireError);
    const user = userEvent.setup();
    apiFetch.mockImplementation(() => Promise.resolve({ name: 'support-pg' }));
    render(<ProfileBox source="support-pg" />);
    await user.click(screen.getByTestId('source-profile-run'));
    expect((await screen.findByTestId('source-profile-error')).textContent).toContain('does not read');
  });

  it('says what a profile did: written, unchanged, replaced, unread, left out', () => {
    const base = PROFILE as unknown as import('../src/api/knowledgeShapes.js').SourceProfileResponse;
    expect(profileWords({ ...base, written: [], unchanged: 2 })).toContain('2 shapes were already in knowledge, unchanged.');
    expect(profileWords({ ...base, written: [{ id: 'p3', relation: 'support.tickets' }], unchanged: 1, replaced: 1 })).toContain('Wrote 1 data shape into knowledge. 1 shape was already in knowledge, unchanged. Replaced 1 older shape.');
    const none = profileWords({ ...base, written: [], unchanged: 0, notInKnowledge: 3, catalogTruncated: true });
    expect(none).toContain('No data shape was written.');
    expect(none).toContain('3 tables that knowledge holds are not in crew');
    expect(none).toContain('more tables than one profile reads');
    expect(profileWords(base)).toContain('Profiled 1 table, found 1 join. Wrote 2 data shapes into knowledge. 1 table could not be read.');
    expect(PROFILE_MEANS).not.toContain('review');
  });

  it('never throws on a payload whose fields are not strings', () => {
    const odd = shapeProposal('p9', 'support.x', 'support.y');
    (odd.payload as { shape: { joins: unknown[]; describes: unknown[] } }).shape.joins = [{ to: { toString: null }, columns: [{ toString: null }] }];
    (odd.payload as { shape: { joins: unknown[]; describes: unknown[] } }).shape.describes = [{ name: { toString: null } }];
    expect(() => knowledgePayload(odd)).not.toThrow();
    const m = readKnowledgeMap(MAP);
    const byKey = new Map(m.nodes.map((n) => [n.key, n]));
    expect(() => edgeWords({ ...m.edges[2]!, evidence: { on: [{ columns: [{ toString: null }], references: ['id'] }] } }, byKey)).not.toThrow();
  });

  it('calls a shape crew\'s profiler only when no run or agent filed it', () => {
    const run = { ...shapeProposal('p1', 'support.t', 'support.u'), provenance: { run_id: 'r1', run_agent: 'worker' } };
    const mine = shapeProposal('p2', 'support.t', 'support.u');
    render(<ProposalsList proposals={[run, mine]} loading={false} error={null} decidingIds={new Set()} onApprove={() => undefined} onReject={() => undefined} />);
    const [a, b] = screen.getAllByTestId('proposal-provenance');
    expect(a!.textContent).toContain('worker');
    expect(a!.textContent).not.toContain('profiler');
    expect(b!.textContent).toContain('crew’s profiler');
  });

  it('says on the card that a person let its job go on without the review it needed, and nothing otherwise', () => {
    const words = 'Not reviewed by another agent: priya let this job go on without that review.';
    const plain: Proposal = { ...shapeProposal('p-plain', 'a', 'b'), kind_type: 'memory', payload: { content: 'A learning.', capture: 'gotcha', tier: 'semantic' } };
    render(<ProposalsList proposals={[{ ...plain, id: 'p-released', payload: { ...(plain.payload as object), released: words } }, plain]} loading={false} error={null} decidingIds={new Set()} onApprove={() => undefined} onReject={() => undefined} />);
    expect(screen.getAllByRole('note').map((n) => n.textContent)).toEqual([words]);
  });

  it('says why a profile did not run', () => {
    expect(profileRefusal(new ApiError(409, 'x', { code: 'not_in_knowledge', error: 'x' }))).toContain('Test its connection again');
    expect(profileRefusal(new ApiError(404, 'Not Found'))).toContain('does not profile sources yet');
    expect(profileRefusal(new ApiError(403, 'x', { code: 'profile_human_only' }))).toContain('operator');
  });
});

describe('DES-PM-001: trackers and projects on the map', () => {
  const PM_MAP = {
    ...MAP,
    nodes: [...MAP.nodes, { key: 'source:trk_bill', kind: 'tracker', label: 'BILL · Jira', tracker: { source: 'acme-jira', key: 'BILL' } }, { key: 'control:project:proj_b', kind: 'project', label: 'Billing' }],
    edges: [...MAP.edges, { rel: 'tracked_in', from: 'source:trk_bill', to: 'control:project:proj_b', confidence: null, evidence: null, owner: 'd' }],
  };
  afterEach(() => useCapabilities.setState({ trackerLinks: false }));
  const renderWith = async (on: boolean): Promise<void> => {
    useCapabilities.setState({ loaded: true, trackerLinks: on });
    apiFetch.mockImplementation((path: unknown) => {
      const s = String(path);
      if (s === '/knowledge/map') return Promise.resolve(structuredClone(PM_MAP));
      if (s.startsWith('/proposals')) return Promise.resolve({ proposals: [] });
      return Promise.reject(new Error(`unexpected ${s}`));
    });
    render(<KnowledgeView />);
    await screen.findByTestId('knowledge-graph-stub');
  };
  it('with tracker links: drawn, counted and listed in words', async () => {
    await renderWith(true);
    expect(screen.getByTestId('knowledge-graph-stub').dataset.nodes).toContain('BILL · Jira');
    expect(screen.getByTestId('knowledge-map-trackers')).toHaveTextContent('1 tracker in 1 project');
    expect(screen.getAllByTestId('knowledge-connection').map((c) => c.textContent)).toContain('BILL · Jira tracked in Billing');
  });
  it('NC1: without them, none of it is drawn, counted or listed', async () => {
    await renderWith(false);
    expect(screen.getByTestId('knowledge-graph-stub').dataset.nodes).not.toContain('BILL · Jira');
    expect(screen.getByTestId('knowledge-graph-stub').dataset.rels).not.toContain('tracked_in');
    expect(screen.queryByTestId('knowledge-map-trackers')).toBeNull();
    expect(screen.getAllByTestId('knowledge-connection').map((c) => c.textContent)).not.toContain('BILL · Jira tracked in Billing');
  });
});

describe('crew#1697 (studio#1248): Forget a piece of document knowledge', () => {
  // A document node as crew's map draws it (crew `knowledge/shapes/map.ts`: `nodeKey(store, id)` = `knowledge:<id>`,
  // kind `knowledge` for a non-table node reached through an approved shape's neighbourhood).
  const DOC_ID = 'kdoc synthetic ingest:runbooks/escalation.md:';
  const DOC = `knowledge:${DOC_ID}`;
  const DOC_MAP = { ...MAP, nodes: [...MAP.nodes, { key: DOC, kind: 'knowledge', label: 'Escalation runbook' }], edges: [...MAP.edges, { rel: 'describes', from: DOC, to: T, confidence: 0.8, evidence: null, owner: 'kconcept synthetic proposal:p-ok:' }] };
  const forgets: unknown[] = [];
  let answer: () => Promise<unknown> = () => Promise.resolve({ forgotten: 1, skipped_live_source: 0 });
  afterEach(() => useCapabilities.setState({ knowledgeForget: false }));
  const renderWith = async (on: boolean, map: typeof DOC_MAP = DOC_MAP): Promise<void> => {
    forgets.length = 0;
    useCapabilities.setState({ loaded: true, knowledgeForget: on });
    apiFetch.mockImplementation((path: unknown, init?: { method?: string; body?: string }) => {
      const s = String(path);
      calls.push(`${init?.method ?? 'GET'} ${s}`);
      if (s === '/knowledge/map') return Promise.resolve(structuredClone(map));
      if (s === '/knowledge/forget') { forgets.push(JSON.parse(init?.body ?? '{}')); return answer(); }
      if (s.startsWith('/proposals')) return Promise.resolve({ proposals: [] });
      return Promise.reject(new Error(`unexpected ${s}`));
    });
    render(<KnowledgeView />);
    await screen.findByTestId('knowledge-graph-stub');
  };
  const pick = async (user: ReturnType<typeof userEvent.setup>, key: string): Promise<void> => {
    await user.click((await screen.findAllByTestId('graph-stub-node')).find((b) => b.getAttribute('data-key') === key)!);
  };

  it('forgets a document by its estate id after a confirm, says so and reads the map again', async () => {
    answer = () => Promise.resolve({ forgotten: 1, skipped_live_source: 0 });
    await renderWith(true);
    const user = userEvent.setup();
    await pick(user, DOC);
    await user.click(within(screen.getByTestId('knowledge-selected')).getByTestId('knowledge-forget'));
    expect(forgets).toEqual([]);
    expect(screen.getByTestId('knowledge-forget-confirm')).toHaveTextContent('This can’t be undone.');
    const reads = calls.filter((c) => c === 'GET /knowledge/map').length;
    await user.click(screen.getByTestId('knowledge-forget-go'));
    expect(await screen.findByTestId('knowledge-forget-note')).toHaveTextContent('Forgot “Escalation runbook”. Agents no longer recall it.');
    expect(forgets).toEqual([{ id: DOC_ID }]);
    expect(calls.filter((c) => c === 'POST /knowledge/forget')).toHaveLength(1);
    await waitFor(() => expect(calls.filter((c) => c === 'GET /knowledge/map').length).toBe(reads + 1));
    expect(screen.queryByTestId('knowledge-selected')).toBeNull();
  });

  it('a late Forget answer for one document leaves a newer selection and its confirm alone', async () => {
    const DOC2 = 'knowledge:kdoc synthetic ingest:runbooks/oncall.md:';
    let finish: (v: unknown) => void = () => {};
    answer = () => new Promise((resolve) => { finish = resolve; });
    await renderWith(true, { ...DOC_MAP, nodes: [...DOC_MAP.nodes, { key: DOC2, kind: 'knowledge', label: 'On-call runbook' }] });
    const user = userEvent.setup();
    await pick(user, DOC);
    await user.click(screen.getByTestId('knowledge-forget'));
    await user.click(screen.getByTestId('knowledge-forget-go'));
    await pick(user, DOC2);
    await user.click(screen.getByTestId('knowledge-forget'));
    expect(screen.getByTestId('knowledge-forget-confirm')).toBeInTheDocument();
    await act(async () => { finish({ forgotten: 1, skipped_live_source: 0 }); await Promise.resolve(); });
    expect(await screen.findByTestId('knowledge-forget-note')).toHaveTextContent('Forgot “Escalation runbook”.');
    expect(screen.getByTestId('knowledge-selected')).toHaveTextContent('On-call runbook');
    expect(screen.getByTestId('knowledge-forget-confirm')).toBeInTheDocument();
  });

  it('a live data source\'s table is never offered Forget: it is refreshed through its source; a shape has no Forget', async () => {
    await renderWith(true);
    const user = userEvent.setup();
    await pick(user, T);
    expect(within(screen.getByTestId('knowledge-selected')).getByTestId('knowledge-forget-live')).toHaveTextContent('refreshed through the source, not forgotten');
    expect(screen.queryByTestId('knowledge-forget')).toBeNull();
    await pick(user, SHAPE_OK);
    expect(screen.queryByTestId('knowledge-forget')).toBeNull();
    expect(screen.queryByTestId('knowledge-forget-live')).toBeNull();
  });

  it('a refusal (409 live source structure) or an old estate (501) says nothing was deleted, and the selection stays', async () => {
    answer = () => Promise.reject(new ApiError(409, 'refused'));
    await renderWith(true);
    const user = userEvent.setup();
    await pick(user, DOC);
    await user.click(screen.getByTestId('knowledge-forget'));
    await user.click(screen.getByTestId('knowledge-forget-go'));
    expect(await screen.findByTestId('knowledge-forget-note')).toHaveTextContent('refreshed through its source, not forgotten. Nothing was deleted.');
    expect(screen.getByTestId('knowledge-selected')).toHaveTextContent('Escalation runbook');
    answer = () => Promise.reject(new ApiError(501, 'estate_upgrade_required'));
    await user.click(screen.getByTestId('knowledge-forget'));
    await user.click(screen.getByTestId('knowledge-forget-go'));
    await waitFor(() => expect(screen.getByTestId('knowledge-forget-note')).toHaveTextContent('can’t forget yet, so nothing was deleted'));
  });

  it('a crew without knowledgeForget offers no Forget', async () => {
    await renderWith(false);
    const user = userEvent.setup();
    await pick(user, DOC);
    expect(screen.queryByTestId('knowledge-forget')).toBeNull();
    expect(screen.queryByTestId('knowledge-forget-live')).toBeNull();
    expect(screen.queryByTestId('knowledge-forget-source')).toBeNull();
  });

  // studio#1248: everything one file or web address taught. The answer is crew's own body (wicked-crew
  // `packages/crew/src/api/routes.ts` POST /knowledge/forget: `{ forgotten, skipped_live_source }`), estate counting
  // the live-source structure a source target leaves in place (wicked-estate `knowledge/src/engine.rs` forget_in_batch).
  const forgetSource = async (user: ReturnType<typeof userEvent.setup>, source: string): Promise<void> => {
    const box = screen.getByTestId('knowledge-forget-source');
    await user.clear(within(box).getByTestId('knowledge-forget-source-input'));
    await user.type(within(box).getByTestId('knowledge-forget-source-input'), source);
    await user.click(within(box).getByTestId('knowledge-forget-source-ask'));
    expect(screen.getByTestId('knowledge-forget-source-confirm').textContent).toContain(`Forget everything learned from “${source}”?`);
    expect(screen.getByTestId('knowledge-forget-source-confirm')).toHaveTextContent('This can’t be undone.');
    await user.click(screen.getByTestId('knowledge-forget-source-go'));
  };

  it('forgets everything from one source after a confirm: sends {source}, says how many went and reads the map again', async () => {
    answer = () => Promise.resolve({ forgotten: 12, skipped_live_source: 0 });
    await renderWith(true);
    const user = userEvent.setup();
    expect(screen.getByTestId('knowledge-forget-source-ask')).toBeDisabled();
    const reads = calls.filter((c) => c === 'GET /knowledge/map').length;
    await forgetSource(user, 'runbooks/escalation.md');
    expect(await screen.findByTestId('knowledge-forget-source-note')).toHaveTextContent('Forgot 12 pieces of knowledge learned from “runbooks/escalation.md”. Agents no longer recall them.');
    expect(forgets).toEqual([{ source: 'runbooks/escalation.md' }]);
    await waitFor(() => expect(calls.filter((c) => c === 'GET /knowledge/map').length).toBe(reads + 1));
    expect(screen.getByTestId('knowledge-forget-source-input')).toHaveValue('');
  });

  it('says the live data source structure it left, and that a source nothing came from deleted nothing', async () => {
    answer = () => Promise.resolve({ forgotten: 1, skipped_live_source: 3 });
    await renderWith(true);
    const user = userEvent.setup();
    await forgetSource(user, 'https://example.com/guide');
    expect(await screen.findByTestId('knowledge-forget-source-note')).toHaveTextContent('Forgot 1 piece of knowledge learned from “https://example.com/guide”. Agents no longer recall it. 3 pieces from it are a live data source’s structure: they are refreshed through that source on the Data sources page, not forgotten.');
    answer = () => Promise.resolve({ forgotten: 0, skipped_live_source: 1 });
    await forgetSource(user, 'source-structure');
    await waitFor(() => expect(screen.getByTestId('knowledge-forget-source-note')).toHaveTextContent('Nothing was deleted. 1 piece from it is a live data source’s structure: it is refreshed through that source on the Data sources page, not forgotten.'));
    answer = () => Promise.resolve({ forgotten: 0, skipped_live_source: 0 });
    await forgetSource(user, 'docs/typo.md');
    await waitFor(() => expect(screen.getByTestId('knowledge-forget-source-note')).toHaveTextContent('Nothing in the knowledge store came from “docs/typo.md”, so nothing was deleted. Type the source exactly as it was added: the same file path or web address.'));
    // Nothing went, so what was typed stays to correct.
    expect(screen.getByTestId('knowledge-forget-source-input')).toHaveValue('docs/typo.md');
  });

  it('sends the source exactly as typed: estate matches it exactly, so a space is part of it and is said (review r1)', async () => {
    answer = () => Promise.resolve({ forgotten: 0, skipped_live_source: 0 });
    await renderWith(true);
    const user = userEvent.setup();
    const box = screen.getByTestId('knowledge-forget-source');
    await user.type(within(box).getByTestId('knowledge-forget-source-input'), '   ');
    expect(within(box).getByTestId('knowledge-forget-source-ask')).toBeDisabled();
    await forgetSource(user, 'docs/handbook.md ');
    expect(forgets).toEqual([{ source: 'docs/handbook.md ' }]);
    await user.click(within(box).getByTestId('knowledge-forget-source-ask'));
    expect(screen.getByTestId('knowledge-forget-source-confirm')).toHaveTextContent('What you typed starts or ends with a space, and that space is part of the source.');
  });

  it('a refusal (409) or an old estate (501) says nothing was deleted; Cancel sends nothing', async () => {
    answer = () => Promise.reject(new ApiError(409, 'knowledge.forget refused'));
    await renderWith(true);
    const user = userEvent.setup();
    await forgetSource(user, 'catalog');
    expect(await screen.findByTestId('knowledge-forget-source-note')).toHaveTextContent('refreshed through its source, not forgotten. Nothing was deleted.');
    answer = () => Promise.reject(new ApiError(501, 'estate_upgrade_required'));
    await forgetSource(user, 'catalog');
    await waitFor(() => expect(screen.getByTestId('knowledge-forget-source-note')).toHaveTextContent('can’t forget yet, so nothing was deleted'));
    forgets.length = 0;
    await user.click(screen.getByTestId('knowledge-forget-source-ask'));
    await user.click(screen.getByTestId('knowledge-forget-source-cancel'));
    expect(screen.queryByTestId('knowledge-forget-source-confirm')).toBeNull();
    expect(forgets).toEqual([]);
  });
});
