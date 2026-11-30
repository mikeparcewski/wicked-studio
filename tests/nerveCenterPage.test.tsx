import { useViewPrefsStore } from '../src/store/viewPrefs.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RosterSeat } from '../src/api/types.js';
import { useConnectionStore } from '../src/store/connection.js';

/**
 * NERVE CENTER (`/watch`, DES-SYSTEM-VIEW) against a crew WITH the system snapshot (a fixture
 * `GET /system`) and against an older crew without it. Pins the DONE WHEN: the header (verdict,
 * sentence, summary chips) and five tabs render, each tab holding its panel (`?tab=` on the address);
 * infra down tops attention with its remedy and turns the tile red; a stalled run
 * says `stalled` (never "Working") and a run at a gate links straight to the gate; a signed-out or
 * benched CLI says why and offers Sign in; every fact the old Health page showed is on the page in
 * both modes; a failed snapshot read is yellow, never green.
 */

const NOW = Date.now();
let caps: Record<string, unknown> = { system: true };
let systemAnswer: () => Promise<unknown>;
let diagnosticsExtra: Record<string, unknown> = {};
const rebuildPost = vi.fn();
let rosterAnswer: () => Promise<unknown> = () => Promise.resolve({ roster: SEATS });
const getHealth = vi.fn(() => Promise.resolve({ status: 'ok', version: '0.16.0', ping: 'pong', capabilities: caps }));
const SEATS: RosterSeat[] = [
  { key: 'claude', display_name: 'Claude Code', binary: 'claude', enabled_for_council: true, health: { status: 'active', since: '2026-10-20T00:00:00Z' }, signed_in: true },
  { key: 'pi', display_name: 'Pi', binary: 'pi', enabled_for_council: true, health: { status: 'active', since: '2026-10-20T00:00:00Z' }, signed_in: false },
];
const GOVERNANCE = {
  store: { path: '/state/governance.db', source: 'core-db-sidecar' },
  records: { total: 892, sinceBoot: 25 },
  deadletters: { path: '/state/emit-outbox.ndjson', count: 2, byType: { verdict: 2 }, byReason: { 'store-busy': 2 }, timestamped: 2, untimestamped: 0, oldestTs: NOW - 60_000, newestTs: NOW - 30_000, truncated: false, legacyOutbox: null },
  findings: [{ kind: 'governance.deadletters', severity: 'warning', message: 'Two records wait in the outbox.' }],
};
const WEEK = { days: 7, since: NOW - 7 * 86_400_000, until: NOW, runsRead: 4, truncated: false, seats: [] };

const apiFetch = vi.fn((path: string, init?: RequestInit) => {
  if (path === '/system/seat-images/rebuild') return rebuildPost(init);
  if (path === '/system') return systemAnswer();
  if (path === '/diagnostics') return Promise.resolve({ governance: GOVERNANCE, ...diagnosticsExtra });
  return Promise.resolve({});
});

vi.mock('../src/api/client.js', () => ({
  api: {
    getHealth: () => getHealth(),
    getRoster: () => rosterAnswer(),
    getSeatRecord: () => Promise.resolve(WEEK),
    upsertConformanceRule: () => Promise.resolve({}),
    listRepos: () => Promise.resolve({ repos: [] }),
  },
  apiFetch: (path: string, init?: RequestInit) => apiFetch(path, init),
}));
vi.mock('../src/components/agents/AgentModal.js', () => ({
  AgentModal: ({ agentKey }: { agentKey: string }) => <div data-testid="agent-modal" data-agent={agentKey} />,
}));

const { NerveCenterPage } = await import('../src/components/nerve/NerveCenterPage.js');
const { NerveCenterTile } = await import('../src/components/desk/NerveCenterTile.js');
const { resetSystemStore } = await import('../src/store/systemSnapshot.js');
const { useSeatImageRebuild } = await import('../src/store/seatImageRebuild.js');
const { gateOpenPath } = await import('../src/board/gateActions.js');
const { clearCachedRoster } = await import('../src/store/rosterCache.js');

const iso = (ms: number): string => new Date(ms).toISOString();
const stats = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  days: 7, since: NOW - 7 * 86_400_000, asOf: NOW, units: 0, gated: 0, firstPass: 0, passPct: null, medianUnitMs: null,
  rateLimited: 0, benches: 0, fallbacks: 0, perDay: [0, 0, 0, 0, 0, 0, 0], runsRead: 9, truncated: false, ...over,
});
const cli = (over: Record<string, unknown>): Record<string, unknown> => ({
  state: 'signed_in', stateReason: null, canSignIn: true, councilEligible: true, workEligible: true, version: null, versionPin: null,
  governanceClass: null, governanceMode: null, transport: 'acp', sandbox: 'none', lastError: null, stats: stats(), details: { acp: null, seatGovernance: null, health: null }, ...over,
});
const run = (over: Record<string, unknown>): Record<string, unknown> => ({
  status: 'executing', phase: null, unitOrd: null, seat: null, lastEventAt: null, evidence: 'event_log', quietForMs: null,
  quietAfterMs: 600_000, stallAfterMs: 1_200_000, createdAt: iso(NOW - 86_400_000), ...over,
});

/** The settled wire (api-types 0.136.0, WIRE.md): `GET /api/v1/system`. */
const SNAPSHOT = {
  checkedAt: iso(NOW), budgetMs: 4000, tookMs: 812, level: 'red',
  attention: [
    { id: 'infra:gateway', severity: 'red', source: 'infra', title: 'gateway down', reason: 'No answer from the model gateway on :7721.', remedy: 'Start the gateway: wicked-crew gateway start', blocks: 2, target: { kind: 'infra', key: 'gateway' }, action: { kind: 'recheck', label: 'Re-check' } },
    { id: 'run:9b43ee44', severity: 'red', source: 'run', title: 'run 9b43ee44 held at floor 3h', reason: 'The floor failed and no judge is free.', remedy: 'Open the gate and decide.', blocks: 1, target: { kind: 'run', runId: '9b43ee44', gateOrd: 8 }, action: { kind: 'open_gate', label: 'Open the gate' } },
    { id: 'cli:copilot', severity: 'yellow', source: 'cli', title: 'copilot benched (quota)', reason: 'Rate limited by its provider.', remedy: 'Wait for the limit to reset; Codex can judge meanwhile.', blocks: 0, target: { kind: 'cli', cli: 'copilot' }, action: null },
  ],
  clis: [
    cli({ cli: 'claude', label: 'Claude Code', version: '2.1.0', versionPin: { pinned: '2.1.0', observed: '2.1.0', matched: true }, governanceMode: { unscoped: 'admitted' }, sandbox: 'host:sandbox-exec',
      stats: stats({ units: 42, gated: 40, firstPass: 36, passPct: 90, medianUnitMs: 192_000, rateLimited: 0, fallbacks: 1, perDay: [3, 5, 8, 6, 9, 7, 4] }) }),
    cli({ cli: 'copilot', label: 'GitHub Copilot CLI', state: 'benched', stateReason: '429 rate limited since 08:12', benchedUntil: iso(NOW + 3_600_000), canSignIn: false, versionPin: { pinned: '1.0.3', observed: '1.0.2', matched: false },
      stats: stats({ units: 12, gated: 12, firstPass: 9, passPct: 75, medianUnitMs: 300_000, rateLimited: 7, benches: 7, fallbacks: 2, perDay: [1, 2, 2, 3, 2, 2, 0], tokens: { input: 900, output: 300 } }),
      lastError: { at: iso(NOW - 600_000), message: 'HTTP 429 Too Many Requests' } }),
    cli({ cli: 'pi', label: 'Pi', state: 'signed_out', stateReason: 'No credential found for Pi.', stats: null, statsNote: 'This engine has no event-log read binding.' }),
  ],
  runs: [
    run({ runId: 'r-gate', title: 'Settle the CHANGELOG lift', status: 'awaiting_human', liveness: 'waiting_on_you', phase: 'deliver', lastEventAt: iso(NOW - 3_600_000), reason: 'waiting on you: deliver', gate: { interactionId: 'i-1', ord: 8, kind: 'approval', prompt: 'Deliver?' } }),
    run({ runId: 'r-stalled', title: 'Pin the OTel exporter', liveness: 'stalled', phase: 'check', seat: 'codex', lastEventAt: iso(NOW - 2 * 3_600_000), quietForMs: 7_200_000, reason: 'no event for 2 h' }),
    run({ runId: 'r-work', title: 'Add retry to the uploader', liveness: 'working', phase: 'fix', seat: 'claude', lastEventAt: iso(NOW - 30_000), quietForMs: 30_000, reason: 'working' }),
  ],
  infra: [
    { key: 'gateway', label: 'Model gateway', state: 'down', reason: 'Connection refused on :7721.', remedy: 'Start the gateway: wicked-crew gateway start', checkedAt: iso(NOW), durationMs: 3, timeoutMs: 3000, details: { probe: 'GET http://127.0.0.1:7721/healthz -> ECONNREFUSED' } },
    { key: 'broker', label: 'Broker', state: 'unknown', reason: 'The probe did not answer.', remedy: 'Re-check; restart the broker if it stays unknown.', checkedAt: iso(NOW), durationMs: 3000, timeoutMs: 3000, details: {} },
    { key: 'estate', label: 'Estate', state: 'ok', reason: 'answered in 12 ms', remedy: null, checkedAt: iso(NOW), durationMs: 12, details: {} },
    { key: 'interactive', label: 'Interactive', state: 'off', reason: 'No bridge is running; one starts when a document opens.', remedy: null, checkedAt: iso(NOW), durationMs: 0, details: {} },
  ],
  governance: [
    { key: 'judges', label: 'Judges available', state: 'ok', value: 2, reason: 'A distinct judge is free for every waiting gate.', remedy: null },
    { key: 'floor_outcomes', label: 'Floor outcomes (7 days)', state: 'degraded', value: 21, breakdown: { pass: 18, fail: 3 }, reason: 'Floors run in the last 7 days.', remedy: null, since: NOW - 7 * 86_400_000 },
    { key: 'qe_acceptance', label: 'QE pass rate', state: 'ok', value: 86, reason: 'Percent of QE acceptance verdicts that passed.', remedy: null },
    { key: 'gates_answered', label: 'Gates answered', state: 'ok', value: 40, breakdown: { you: 9, judges: 31 }, reason: 'Gates answered in 7 days.', remedy: null },
    { key: 'dead_letters', label: 'Dead letters', state: 'degraded', value: 2, reason: 'Records waiting in the outbox.', remedy: 'Replay them: wicked-crew governance replay' },
    { key: 'steering_rules', label: 'Steering rules loaded', state: 'ok', value: 64, reason: 'Rules the engine loaded.', remedy: null },
  ],
};

beforeEach(() => {
  useViewPrefsStore.setState({ prefs: { technical_details: false } });
  resetSystemStore();
  useSeatImageRebuild.setState({ phase: 'idle', refusal: null });
  clearCachedRoster();
  caps = { system: true };
  systemAnswer = () => Promise.resolve(SNAPSHOT);
  rosterAnswer = () => Promise.resolve({ roster: SEATS });
  getHealth.mockClear();
  apiFetch.mockClear();
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    if (path === '/system/seat-images/rebuild') return rebuildPost(init);
    if (path === '/system') return systemAnswer();
    if (path === '/diagnostics') return Promise.resolve({ governance: GOVERNANCE, ...diagnosticsExtra });
    return Promise.resolve({});
  });
  diagnosticsExtra = {};
  rebuildPost.mockReset().mockResolvedValue({ started: true, rebuild: null });
  useConnectionStore.setState({ status: 'connected' });
  window.history.replaceState(null, '', '/watch');
});
afterEach(cleanup);

/** The page as the router mounts it: `navigate` to a `/watch?…` address moves `search`, like App. */
function Harness({ navigate, initial }: { navigate: (...a: unknown[]) => void; initial: string }): React.ReactElement {
  const [search, setSearch] = useState(initial);
  const nav = (...args: [string, ...unknown[]]): void => {
    navigate(...args);
    if (args[0].startsWith('/watch')) setSearch(args[0].slice('/watch'.length));
  };
  return (
    <>
      <NerveCenterTile navigate={nav} pathname="/watch" waitingOnYou={0} />
      <NerveCenterPage navigate={nav} search={search} feed={<div data-testid="feed-stub" />} />
    </>
  );
}

function renderBoth(navigate = vi.fn(), search = ''): ReturnType<typeof vi.fn> {
  render(<Harness navigate={navigate as unknown as (...a: unknown[]) => void} initial={search} />);
  return navigate;
}

/** The overview's way into the detail: "All the details" (the landing tab: Attention when anything
 *  needs attention, else CLIs). */
function openDetails(): void {
  fireEvent.click(screen.getByTestId('nc-details'));
}

/** Open a tab the way a user does: its tab button (from the overview, through All the details first). */
function openTab(id: string): HTMLElement {
  if (screen.queryAllByTestId('nc-tab').length === 0) openDetails();
  const tab = screen.getAllByTestId('nc-tab').find((t) => t.getAttribute('data-tab') === id)!;
  fireEvent.click(tab);
  expect(tab).toHaveAttribute('aria-selected', 'true');
  return screen.getByTestId('nc-tabpanel');
}

const chip = (area: string): HTMLElement => screen.getAllByTestId('nc-chip').find((c) => c.getAttribute('data-area') === area)!;

describe('against a crew with the system snapshot', () => {
  it('lands on Attention; each tab holds its panel; infra down tops attention and the tile is red', async () => {
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'system'));
    await screen.findAllByTestId('nc-slow');
    openDetails();
    const page = screen.getByTestId('nerve-center-page');
    const items = await screen.findAllByTestId('nc-attention-item');
    expect(page).toHaveAttribute('data-tab', 'attention');
    // Red first (crew's order within a level), then yellow.
    expect(items.map((i) => i.getAttribute('data-id'))).toEqual(['infra:gateway', 'run:9b43ee44', 'cli:copilot']);
    expect(items[0]).toHaveTextContent('gateway down');
    expect(within(items[0]!).getByTestId('nc-attention-remedy')).toHaveTextContent('Start the gateway');
    const tile = screen.getByTestId('desk-rail-nerve');
    expect(tile).toHaveAttribute('data-tone', 'red');
    // A summary, never an item's title: the system's worst (and how many more), then the jobs waiting on you.
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('3 need a look (a service is down and 1 more, 1 job)');
    expect(tile).toHaveAccessibleName('Nerve Center: 3 need a look (a service is down and 1 more, 1 job) — work is blocked');
    expect(screen.queryByTestId('nc-upgrade-note')).toBeNull();
    // The header's sentence is the same verdict, in full.
    expect(screen.getByTestId('nc-headline')).toHaveTextContent('Work is stopped: 3 need a look (a service is down and 1 more, 1 job).');
    // One tab, one panel: the other tabs' panels are not on screen until opened.
    expect(screen.queryByTestId('nc-panel-clis')).toBeNull();
    for (const [tab, id] of [['clis', 'nc-panel-clis'], ['runs', 'nc-panel-runs'], ['runs', 'nc-feed'], ['infra', 'nc-panel-infra'], ['governance', 'nc-panel-governance'], ['attention', 'nc-attention']] as const) {
      expect(within(openTab(tab)).getByTestId(id)).toBeInTheDocument();
    }
  });

  it('the summary chips count each area and are coloured by its worst state; a chip opens its tab', async () => {
    const navigate = renderBoth(vi.fn(), '?tab=attention');
    await screen.findAllByTestId('nc-attention-item');
    const words = Object.fromEntries(screen.getAllByTestId('nc-chip').map((c) => [c.getAttribute('data-area'), [within(c).getByTestId('nc-chip-words').textContent, c.getAttribute('data-tone')]]));
    expect(words).toEqual({
      attention: ['3', 'fail'],
      clis: ['1/3 signed in', 'warn'],
      // r-gate waits on you; crew's red held-run item makes the area red.
      runs: ['1 waiting', 'fail'],
      infra: ['1 down', 'fail'],
      governance: ['2 degraded', 'warn'],
    });
    // Every tab label carries its state (a dot, and its word for a screen reader); Attention its count.
    const tabs = screen.getAllByTestId('nc-tab');
    expect(tabs.map((t) => t.getAttribute('data-tab'))).toEqual(['attention', 'clis', 'runs', 'infra', 'governance']);
    expect(tabs[0]).toHaveAccessibleName('Attention (3), blocking');
    expect(tabs[3]).toHaveAccessibleName('Infra, blocking');
    expect(tabs[1]!.querySelector('.wk-tab-dot')).toHaveAttribute('data-tone', 'warn');
    fireEvent.click(chip('infra'));
    expect(navigate).toHaveBeenLastCalledWith('/watch?tab=infra');
    expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-tab', 'infra');
    expect(chip('infra')).toHaveAttribute('aria-current', 'true');
    expect(screen.getAllByTestId('nc-infra').length).toBe(4);
  });

  it('the tab rides the address: ?tab= opens it, a feed filter opens Runs, and arrow keys move between tabs', async () => {
    renderBoth(vi.fn(), '?tab=governance');
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'system'));
    expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-tab', 'governance');
    expect(await screen.findAllByTestId('nc-gov')).toHaveLength(6);
    const gov = screen.getAllByTestId('nc-tab').find((t) => t.getAttribute('data-tab') === 'governance')!;
    gov.focus();
    fireEvent.keyDown(gov, { key: 'Home' });
    expect(document.activeElement).toHaveAttribute('data-tab', 'attention');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toHaveAttribute('data-tab', 'clis');
    cleanup();
    renderBoth(vi.fn(), '?filter=decision');
    expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-tab', 'runs');
    expect(screen.getByTestId('feed-stub')).toBeInTheDocument();
  });

  it('lands on CLIs when nothing needs attention, and the Attention tab then says all clear', async () => {
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, level: 'green', attention: [], infra: SNAPSHOT.infra.map((r) => ({ ...r, state: r.state === 'off' ? 'off' : 'ok', remedy: null })) });
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-tone', 'green'));
    openDetails();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-tab', 'clis'));
    expect(await screen.findAllByTestId('nc-cli')).toHaveLength(3);
    expect(chip('attention')).toHaveAttribute('data-tone', 'ok');
    expect(chip('infra')).toHaveAttribute('data-tone', 'ok');
    openTab('attention');
    expect(screen.getByTestId('nc-attention-empty')).toHaveTextContent('All clear');
    expect(screen.queryByTestId('nc-attention-item')).toBeNull();
  });

  it('Infra: down with its remedy and raw probe; a hung probe is unknown with its timeout; Re-check re-reads', async () => {
    renderBoth(vi.fn(), '?tab=infra');
    const rows = await screen.findAllByTestId('nc-infra');
    const gw = rows.find((r) => r.getAttribute('data-key') === 'gateway')!;
    expect(gw).toHaveAttribute('data-state', 'down');
    expect(within(gw).getByTestId('nc-infra-remedy')).toHaveTextContent('Start the gateway');
    expect(within(gw).getByTestId('nc-infra-detail')).toBeInTheDocument();
    const broker = rows.find((r) => r.getAttribute('data-key') === 'broker')!;
    expect(within(broker).getByTestId('nc-infra-state')).toHaveTextContent('unknown — no answer in 3 s');
    const ok = rows.find((r) => r.getAttribute('data-key') === 'estate')!;
    expect(within(ok).queryByTestId('nc-infra-remedy')).toBeNull();
    // `off` is not a problem: said quietly, never in attention.
    expect(within(rows.find((r) => r.getAttribute('data-key') === 'interactive')!).getByTestId('nc-infra-state')).toHaveTextContent('off');
    // The gateway comes back: Re-check reads ok and the tile leaves red.
    const calls = apiFetch.mock.calls.filter(([p]) => p === '/system').length;
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, level: 'green', attention: [], infra: SNAPSHOT.infra.map((r) => ({ ...r, state: 'ok', remedy: null })) });
    fireEvent.click(within(gw).getByTestId('nc-infra-recheck'));
    await waitFor(() => expect(apiFetch.mock.calls.filter(([p]) => p === '/system').length).toBeGreaterThan(calls));
    await waitFor(() => expect(screen.getAllByTestId('nc-infra').find((r) => r.getAttribute('data-key') === 'gateway')).toHaveAttribute('data-state', 'ok'));
    await waitFor(() => expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-tone', 'green'));
    expect(chip('infra')).toHaveAttribute('data-tone', 'ok');
    expect(within(openTab('attention')).getByTestId('nc-attention-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('nc-attention')).toBeNull();
  });

  it('Infra: the k8s runner\'s Kubernetes cluster row renders like every row (down with its remedy, then ok)', async () => {
    const cluster = { key: 'cluster', label: 'Kubernetes cluster', state: 'down' as const, reason: "Kubernetes isn't answering (context rancher-desktop), so governed seats cannot start", remedy: 'Start Rancher Desktop (or Docker Desktop) with Kubernetes on, then re-check.', checkedAt: iso(NOW), durationMs: 900, details: { context: 'rancher-desktop', reachable: false } };
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, infra: [...SNAPSHOT.infra, cluster] });
    renderBoth(vi.fn(), '?tab=infra');
    const row = (await screen.findAllByTestId('nc-infra')).find((r) => r.getAttribute('data-key') === 'cluster')!;
    expect(row).toHaveAttribute('data-state', 'down');
    expect(row).toHaveTextContent('Kubernetes cluster');
    expect(row).toHaveTextContent("Kubernetes isn't answering");
    expect(within(row).getByTestId('nc-infra-remedy')).toHaveTextContent('with Kubernetes on');
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, infra: [...SNAPSHOT.infra, { ...cluster, state: 'ok' as const, reason: 'ready (context rancher-desktop): 1 run namespace', remedy: null }] });
    fireEvent.click(within(row).getByTestId('nc-infra-recheck'));
    await waitFor(() => expect(screen.getAllByTestId('nc-infra').find((r) => r.getAttribute('data-key') === 'cluster')).toHaveAttribute('data-state', 'ok'));
    expect(within(screen.getAllByTestId('nc-infra').find((r) => r.getAttribute('data-key') === 'cluster')!).queryByTestId('nc-infra-remedy')).toBeNull();
  });

  it('the landing is decided once: All the details opens Attention on the address, and it stays there when attention empties', async () => {
    const navigate = renderBoth();
    await screen.findAllByTestId('nc-slow');
    openDetails();
    expect(navigate).toHaveBeenLastCalledWith('/watch?tab=attention');
    await screen.findAllByTestId('nc-attention-item');
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, level: 'green', attention: [] });
    fireEvent.click(screen.getByTestId('nc-recheck'));
    await waitFor(() => expect(screen.getByTestId('nc-attention-empty')).toBeInTheDocument());
    expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-tab', 'attention');
  });

  it('Runs: worst first; a stalled run says stalled (never "Working"); a run at a gate links straight to it', async () => {
    const navigate = renderBoth(vi.fn(), '?tab=runs');
    const runs = await screen.findAllByTestId('nc-run');
    // Crew's order, worst first: waiting on you, held, stalled, quiet, working.
    expect(runs.map((r) => r.getAttribute('data-run-id'))).toEqual(['r-gate', 'r-stalled', 'r-work']);
    const stalled = runs[1]!;
    expect(within(stalled).getByTestId('nc-run-liveness')).toHaveTextContent('stalled');
    expect(stalled.textContent).not.toMatch(/working/i);
    expect(within(stalled).getByTestId('nc-run-last')).toHaveTextContent(/last event 2 h/);
    const gate = within(runs[0]!).getByTestId('nc-run-gate');
    expect(gate).toHaveAttribute('href', gateOpenPath('', 'r-gate'));
    fireEvent.click(gate);
    expect(navigate).toHaveBeenCalledWith(gateOpenPath('', 'r-gate'));
    // The attention item's action opens the held run's gate too.
    openTab('attention');
    const held = screen.getAllByTestId('nc-attention-item').find((i) => i.getAttribute('data-id') === 'run:9b43ee44')!;
    fireEvent.click(within(held).getByTestId('nc-attention-action'));
    expect(navigate).toHaveBeenCalledWith(gateOpenPath('', '9b43ee44'));
  });

  it('CLIs (studio#1528): a partial week says so on the card, with why; a whole week and an older crew say nothing', async () => {
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, clis: [
      cli({ cli: 'claude', label: 'Claude Code', stats: stats({ units: 42, passPct: 90, medianUnitMs: 192_000, gapped: 2 }) }),
      cli({ cli: 'copilot', label: 'GitHub Copilot CLI', stats: stats({ units: 12, gapped: 0 }) }),
      cli({ cli: 'pi', label: 'Pi', stats: stats({ units: 3 }) }),
    ] });
    renderBoth(vi.fn(), '?tab=clis');
    const cards = await screen.findAllByTestId('nc-cli');
    expect(within(cards[0]!).getByTestId('nc-cli-partial')).toHaveTextContent('Part of the week: the history of 2 jobs lost records. Counts may miss steps; pass and median may be off.');
    expect(within(cards[0]!).getByTestId('nc-cli-units')).toHaveTextContent('42');
    expect(within(cards[1]!).queryByTestId('nc-cli-partial')).toBeNull();
    expect(within(cards[2]!).queryByTestId('nc-cli-partial')).toBeNull();
  });

  it('CLIs: one card each with the week; a signed-out CLI says why and offers Sign in; a rate-limited one says why, no Sign in', async () => {
    renderBoth(vi.fn(), '?tab=clis');
    const cards = await screen.findAllByTestId('nc-cli');
    expect(cards.map((c) => c.getAttribute('data-cli'))).toEqual(['claude', 'copilot', 'pi']);
    const claude = cards[0]!;
    expect(within(claude).getByTestId('nc-cli-units')).toHaveTextContent('42');
    expect(within(claude).getByTestId('nc-cli-pass')).toHaveTextContent('90%');
    expect(within(claude).getByTestId('nc-cli-median')).toHaveTextContent('3.2 min');
    expect(within(claude).getByTestId('nc-cli-429')).toHaveTextContent('0');
    expect(within(claude).getByTestId('nc-cli-fallbacks')).toHaveTextContent('1');
    // Tokens only where the CLI reports them: absent, never 0.
    expect(within(claude).queryByTestId('nc-cli-tokens')).toBeNull();
    expect(within(claude).getByTestId('nc-cli-spark')).toBeInTheDocument();
    expect(within(claude).getByTestId('nc-cli-pin')).toHaveAttribute('data-matched', 'true');
    expect(within(claude).queryByTestId('nc-cli-signin')).toBeNull();
    const copilot = cards[1]!;
    expect(within(copilot).getByTestId('nc-cli-reason')).toHaveTextContent('429 rate limited');
    expect(within(copilot).getByTestId('nc-cli-tokens')).toHaveTextContent('1,200');
    expect(within(copilot).queryByTestId('nc-cli-signin')).toBeNull();
    expect(within(copilot).getByTestId('nc-cli-pin')).toHaveAttribute('data-matched', 'false');
    const pi = cards[2]!;
    expect(within(pi).getByTestId('nc-cli-state')).toHaveTextContent('signed out');
    expect(within(pi).getByTestId('nc-cli-reason')).toHaveTextContent('No credential found');
    // No stats: said why, and every number reads "—", never 0.
    expect(within(pi).getByTestId('nc-cli-statsnote')).toHaveTextContent('no event-log read binding');
    expect(within(pi).getByTestId('nc-cli-units')).toHaveTextContent('—');
    // Sign in opens the one sign-in panel for that CLI (the roster knows it).
    await screen.findAllByTestId('rail-seat-row');
    fireEvent.click(within(pi).getByTestId('nc-cli-signin'));
    expect(screen.getByTestId('agent-modal')).toHaveAttribute('data-agent', 'pi');
  });

  it('Governance: judge availability, floor outcomes, QE pass rate, gates you vs judges, dead letters, steering rules', async () => {
    renderBoth(vi.fn(), '?tab=governance');
    const cards = await screen.findAllByTestId('nc-gov');
    expect(cards.map((c) => c.getAttribute('data-key'))).toEqual(['judges', 'floor_outcomes', 'qe_acceptance', 'gates_answered', 'dead_letters', 'steering_rules']);
    expect(cards[0]).toHaveTextContent('Judges available');
    expect(cards[0]).toHaveTextContent('2');
    expect(within(cards[3]!).getByTestId('nc-gov-breakdown')).toHaveTextContent('you 9 · judges 31');
    expect(cards[4]).toHaveTextContent('Replay them');
    expect(cards[5]).toHaveTextContent('64');
  });

  it('a failed snapshot read is yellow "can\'t reach crew", never green — even after a green one', async () => {
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, level: 'green', attention: [] });
    renderBoth(vi.fn(), '?tab=clis');
    const tile = screen.getByTestId('desk-rail-nerve');
    await waitFor(() => expect(tile).toHaveAttribute('data-tone', 'green'));
    systemAnswer = () => Promise.reject(new Error('Failed to fetch'));
    fireEvent.click(screen.getByTestId('nc-recheck'));
    await waitFor(() => expect(tile).toHaveAttribute('data-read', 'failed'));
    expect(tile).toHaveAttribute('data-tone', 'yellow');
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent("can't reach crew");
    expect(screen.getByTestId('nc-verdict')).toHaveAttribute('data-tone', 'yellow');
    expect(screen.getByTestId('nc-headline')).toHaveTextContent("Can't reach crew");
    // No chip and no tab dot stays green over the failed read.
    for (const c of screen.getAllByTestId('nc-chip')) {
      expect(c.getAttribute('data-tone')).not.toBe('ok');
      expect(c).toHaveAttribute('data-stale', 'true');
    }
    for (const t of screen.getAllByTestId('nc-tab')) expect(t.querySelector('.wk-tab-dot')!.getAttribute('data-tone')).not.toBe('ok');
    // Attention says why, with Re-check (the page stays on the tab it landed on; one click away).
    openTab('attention');
    const reach = screen.getAllByTestId('nc-attention-item').find((i) => i.getAttribute('data-id') === 'crew-unreachable')!;
    expect(within(reach).getByTestId('nc-attention-action')).toHaveAttribute('data-kind', 'recheck');
  });
});

/** Every fact the old `/health` page showed, by its testid and words — each one tab away. */
async function expectEveryOldHealthFact(): Promise<void> {
  // Connection: the socket and the API server (status · version · checked clock) — Infra.
  let page = openTab('infra');
  const conn = within(page).getByTestId('health-card-connection');
  expect(conn).toHaveTextContent('WebSocket');
  expect(conn).toHaveTextContent('Connected');
  await waitFor(() => expect(within(conn).getByTestId('rail-api-server')).toHaveTextContent('ok · 0.16.0'));
  expect(within(conn).getByTestId('rail-probe-checked')).toBeInTheDocument();
  // Helpers: a row per seat, its standing, and Sign in where it is signed out — CLIs.
  page = openTab('clis');
  const seats = within(page).getByTestId('health-card-seats');
  const rows = await within(seats).findAllByTestId('rail-seat-row');
  expect(rows.map((r) => r.getAttribute('data-seat'))).toEqual(['claude', 'pi']);
  expect(within(seats).getByTestId('rail-seat-signin')).toHaveAttribute('data-seat', 'pi');
  // This week: the window caption.
  const week = within(page).getByTestId('health-card-week');
  await waitFor(() => expect(within(week).getByTestId('rail-seat-week-window')).toHaveAttribute('data-state', 'ok'));
  expect(within(week).getByTestId('rail-seat-week-window')).toHaveTextContent('4 runs read');
  // Governance: the store, the records, undelivered evidence and every finding, plus the technical details.
  page = openTab('governance');
  const gov = within(page).getByTestId('health-card-governance');
  await waitFor(() => expect(within(gov).getByTestId('rail-governance')).toHaveAttribute('data-state', 'warning'));
  expect(gov).toHaveTextContent('Evidence store');
  expect(gov).toHaveTextContent('892 records · 25 since the service started');
  expect(gov).toHaveTextContent('2 waiting to be replayed');
  expect(within(gov).getByTestId('rail-governance-finding')).toHaveTextContent('Two records wait in the outbox.');
  expect(within(gov).getByTestId('rail-governance-detail')).toBeInTheDocument();
}

describe("every fact the old Health page showed is on Nerve Center", () => {
  it('with the system snapshot', async () => {
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'system'));
    await expectEveryOldHealthFact();
  });

  it('against an older crew (no system capability)', async () => {
    caps = {};
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'fallback'));
    await expectEveryOldHealthFact();
  });
});

describe('against an older crew (no system capability)', () => {
  it("shows today's Health cards plus the feed with an upgrade note, and never asks for /system", async () => {
    caps = {};
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'fallback'));
    expect(screen.getByTestId('nc-upgrade-note')).toHaveTextContent('Upgrade crew');
    openTab('runs');
    expect(screen.getByTestId('nc-runs-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('feed-stub')).toBeInTheDocument();
    openTab('clis');
    expect(screen.queryByTestId('nc-cli')).toBeNull();
    expect(screen.getByTestId('health-card-seats')).toBeInTheDocument();
    openTab('infra');
    expect(screen.queryByTestId('nc-infra')).toBeNull();
    expect(apiFetch.mock.calls.some(([p]) => p === '/system')).toBe(false);
    // The tile still says something true: the governance warning finding is yellow, in words.
    await waitFor(() => expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-tone', 'yellow'));
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('governance warning');
    // The chips still say something true from what this crew can say.
    await waitFor(() => expect(chip('governance')).toHaveAttribute('data-tone', 'warn'));
    expect(within(chip('governance')).getByTestId('nc-chip-words')).toHaveTextContent('governance warning');
    await waitFor(() => expect(within(chip('clis')).getByTestId('nc-chip-words')).toHaveTextContent('1/2 signed in'));
  });

  it('a roster re-read that fails keeps the last seats on the CLIs tab, and its chip leaves green', async () => {
    caps = {};
    rosterAnswer = () => Promise.resolve({ roster: SEATS.map((s) => ({ ...s, signed_in: true })) });
    renderBoth(vi.fn(), '?tab=clis');
    await waitFor(() => expect(chip('clis')).toHaveAttribute('data-tone', 'ok'));
    expect(within(chip('clis')).getByTestId('nc-chip-words')).toHaveTextContent('2/2 signed in');
    rosterAnswer = () => Promise.reject(new Error('ECONNRESET'));
    fireEvent.click(screen.getByTestId('nc-recheck'));
    await waitFor(() => expect(chip('clis')).toHaveAttribute('data-tone', 'warn'));
    expect(within(chip('clis')).getByTestId('nc-chip-words')).toHaveTextContent("roster can't be read");
    expect(chip('clis')).toHaveAttribute('data-stale', 'true');
  });

  it('a crew that claims the capability but has no route falls back instead of failing', async () => {
    const { ApiError } = await import('../src/api/errors.js');
    systemAnswer = () => Promise.reject(new ApiError(404, 'Not Found', 'Not Found'));
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'fallback'));
    expect(screen.getByTestId('nc-upgrade-note')).toBeInTheDocument();
  });
});

describe('the overview (/watch with no ?tab=, the approved ui-v2-nerve mockup)', () => {
  it('one sentence, the system items slowing work with their fix, a tile per helper and three System tiles', async () => {
    const navigate = renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-view', 'overview'));
    const slow = await screen.findAllByTestId('nc-slow');
    // The gateway and the benched helper are the system's; the held run is Needs you's, in one line.
    expect(slow.map((s) => s.getAttribute('data-id'))).toEqual(['infra:gateway', 'cli:copilot']);
    expect(screen.getByTestId('nc-headline')).toHaveTextContent('Work is stopped by two things.');
    expect(screen.getByTestId('nc-waiting')).toHaveAttribute('data-count', '1');
    expect(screen.getByTestId('nc-waiting')).toHaveTextContent('One job needs you.');
    // An item with an action does it (Re-check); one without opens the detail where its remedy is.
    expect(within(slow[0]!).getByTestId('nc-slow-fix')).toHaveAttribute('data-kind', 'recheck');
    // No run ids, paths or raw checks on the face.
    expect(screen.getByTestId('nerve-center-page')).not.toHaveTextContent('9b43ee44');
    expect(screen.getByTestId('nerve-center-page')).not.toHaveTextContent('ECONNREFUSED');
    expect(screen.queryByTestId('nc-tab')).toBeNull();
    fireEvent.click(within(slow[1]!).getByTestId('nc-slow-fix'));
    expect(navigate).toHaveBeenLastCalledWith('/watch?tab=clis');
  });

  it('helpers say their state; a signed-out helper offers Sign in, which opens the sign-in flow (not Settings)', async () => {
    const navigate = renderBoth();
    await waitFor(() => expect(screen.getAllByTestId('nc-tile').length).toBeGreaterThanOrEqual(6));
    const tile = (id: string): HTMLElement => screen.getAllByTestId('nc-tile').find((t) => t.getAttribute('data-tile') === id)!;
    expect(within(tile('claude')).getByTestId('nc-tile-state')).toHaveTextContent('Ready');
    expect(within(tile('claude')).getByTestId('nc-tile-line')).toHaveTextContent('42 steps · 90% pass');
    expect(within(tile('copilot')).getByTestId('nc-tile-state')).toHaveTextContent(/^Back at /);
    expect(within(tile('copilot')).queryByTestId('nc-tile-signin')).toBeNull();
    // Pi is in no job: it is optional (operator 2026-11-05); its week was not read, so "Signed out".
    expect(within(tile('pi')).getByTestId('nc-tile-state')).toHaveTextContent('Signed out');
    await waitFor(() => expect(screen.queryAllByTestId('rail-seat-row').length + 1).toBeGreaterThan(0));
    fireEvent.click(within(tile('pi')).getByTestId('nc-tile-signin'));
    await waitFor(() => expect(screen.getByTestId('agent-modal')).toHaveAttribute('data-agent', 'pi'));
    expect(navigate).not.toHaveBeenCalledWith(expect.stringMatching(/^\/system/));
    // System: services (the gateway down), the machine (not reported by this snapshot) and governance.
    expect(within(tile('services')).getByTestId('nc-tile-state')).toHaveTextContent('1 down');
    expect(within(tile('machine')).getByTestId('nc-tile-state')).toHaveTextContent('Not reported');
    expect(within(tile('governance')).getByTestId('nc-tile-state')).toHaveTextContent('2 need a look');
    // Every tile opens its details.
    fireEvent.click(within(tile('services')).getByTestId('nc-tile-open'));
    expect(navigate).toHaveBeenLastCalledWith('/watch?tab=infra');
    expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-view', 'detail');
    fireEvent.click(screen.getByTestId('nc-back'));
    expect(navigate).toHaveBeenLastCalledWith('/watch');
  });

  it('against an older crew: the roster as helpers, what studio can say as System, never a green over nothing', async () => {
    caps = {};
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('nerve-center-page')).toHaveAttribute('data-mode', 'fallback'));
    await waitFor(() => expect(screen.getAllByTestId('nc-tile').map((t) => t.getAttribute('data-tile'))).toEqual(['claude', 'pi', 'services', 'machine', 'governance']));
    const tile = (id: string): HTMLElement => screen.getAllByTestId('nc-tile').find((t) => t.getAttribute('data-tile') === id)!;
    expect(within(tile('pi')).getByTestId('nc-tile-signin')).toBeInTheDocument();
    expect(within(tile('machine')).getByTestId('nc-tile-state')).toHaveTextContent('Not reported');
    await waitFor(() => expect(within(tile('governance')).getByTestId('nc-tile-state')).toHaveTextContent('1 warning'));
  });
});

describe('the rail tile while crew has not answered', () => {
  it('is neutral (no verdict in colour or words) until the first answer', () => {
    getHealth.mockImplementationOnce(() => new Promise(() => undefined) as never);
    renderBoth();
    const tile = screen.getByTestId('desk-rail-nerve');
    // data-read="checking" is the neutral grey fill (nerve.css), with no verdict word in its name.
    expect(tile).toHaveAttribute('data-read', 'checking');
    expect(tile).toHaveAccessibleName('Nerve Center: checking crew');
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('checking crew');
  });
});

/**
 * THE TONE RULE (operator 2026-11-05: "people aren't going to have all the cli's … keeping yellow for a
 * fix someone can't make makes the status system less useful"). Yellow is crew's attention only: too few
 * signed-in agents to review, or a signed-out seat a job needs. A CLI nobody set up is a quiet line.
 */
describe('the tone rule: a CLI nobody set up never turns Nerve Center yellow', () => {
  const quiet = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    checkedAt: iso(NOW), budgetMs: 4000, tookMs: 300, level: 'green', attention: [], unresolved: [],
    clis: [
      cli({ cli: 'claude', label: 'Claude Code' }), cli({ cli: 'codex', label: 'Codex' }), cli({ cli: 'pi', label: 'Pi' }),
      cli({ cli: 'copilot', label: 'GitHub Copilot CLI' }),
      cli({ cli: 'opencode', label: 'OpenCode', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false }),
    ],
    runs: [run({ runId: 'r-work', title: 'Add retry to the uploader', liveness: 'working', seat: 'claude', lastEventAt: iso(NOW - 30_000), quietForMs: 30_000, reason: 'working' })],
    infra: [{ key: 'seat_images', label: 'Seat images', state: 'ok', reason: '6 seat image(s) present and held; not built until signed in: opencode', remedy: null, checkedAt: iso(NOW), durationMs: 5, details: {} }],
    governance: [{ key: 'judges', label: 'Judges available', state: 'ok', value: 4, reason: 'a distinct judge can be seated', remedy: null }],
    ...over,
  });
  const tileOf = (key: string): HTMLElement => screen.getAllByTestId('nc-tile').find((t) => t.getAttribute('data-tile') === key)!;

  it('4 of 5 signed in: the tile is green, with the optional CLI in one quiet line', async () => {
    systemAnswer = () => Promise.resolve(quiet());
    renderBoth();
    const tile = screen.getByTestId('desk-rail-nerve');
    await waitFor(() => expect(tile).toHaveAttribute('data-read', 'fresh'));
    expect(tile).toHaveAttribute('data-tone', 'green');
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('all clear');
    expect(tile).toHaveAttribute('data-info', 'Not set up: OpenCode — optional');
    expect(tile).toHaveAccessibleName('Nerve Center: all clear — nothing needs you. Not set up: OpenCode — optional');
    expect(await screen.findByTestId('nc-not-set-up')).toHaveTextContent('Not set up: OpenCode — optional');
    expect(screen.getByTestId('nc-headline')).toHaveTextContent('Nothing is slowing work. Everything is healthy.');
    expect(within(tileOf('opencode')).getByTestId('nc-tile-state')).toHaveTextContent('Not set up');
    expect(tileOf('opencode')).toHaveAttribute('data-tone', 'quiet');
    openDetails();
    expect(chip('clis')).toHaveAttribute('data-tone', 'ok');
    expect(within(chip('clis')).getByTestId('nc-chip-words')).toHaveTextContent('4/5 signed in');
  });

  it('1 seat signed in: yellow, "Sign in a second agent so a different one can review"', async () => {
    const out = (key: string, label: string) => cli({ cli: key, label, state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false });
    systemAnswer = () => Promise.resolve(quiet({
      level: 'yellow',
      clis: [cli({ cli: 'claude', label: 'Claude Code' }), out('codex', 'Codex'), out('opencode', 'OpenCode')],
      attention: [{ id: 'cli:one-reviewer', severity: 'yellow', source: 'cli', kind: 'slows', title: 'Sign in a second agent so a different one can review', reason: 'Only claude is signed in, so no different agent can review its work: governed jobs would need reduced assurance', remedy: 'Sign in another agent on the Agents page.', blocks: 0, blockedRunIds: [], target: { kind: 'cli', cli: 'codex' }, action: { kind: 'sign_in', label: 'Sign in' } }],
    }));
    renderBoth();
    const tile = screen.getByTestId('desk-rail-nerve');
    await waitFor(() => expect(tile).toHaveAttribute('data-read', 'fresh'));
    expect(tile).toHaveAttribute('data-tone', 'yellow');
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('sign in a second helper');
    const slow = await screen.findByTestId('nc-slow');
    expect(slow).toHaveTextContent('Sign in a second agent so a different one can review');
    // While too few agents are signed in, none of the others is "optional".
    expect(screen.queryByTestId('nc-not-set-up')).toBeNull();
    expect(tile).not.toHaveAttribute('data-info');
  });

  it('a seat that dropped while a job needs it turns the tile yellow and its helper tile amber', async () => {
    systemAnswer = () => Promise.resolve(quiet({
      level: 'yellow',
      clis: [cli({ cli: 'claude', label: 'Claude Code' }), cli({ cli: 'codex', label: 'Codex' }), cli({ cli: 'pi', label: 'Pi', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false }),
        cli({ cli: 'opencode', label: 'OpenCode', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false })],
      attention: [{ id: 'cli:out:pi', severity: 'yellow', source: 'cli', kind: 'slows', title: 'Pi is signed out', reason: '1 job you picked it for needs it, and it can’t take its work until it is signed in again', remedy: 'Sign Pi in again, or let the job carry on with the other agents.', blocks: 1, blockedRunIds: ['r-work'], target: { kind: 'cli', cli: 'pi' }, action: { kind: 'sign_in', label: 'Sign in' } }],
    }));
    renderBoth();
    const tile = screen.getByTestId('desk-rail-nerve');
    await waitFor(() => expect(tile).toHaveAttribute('data-read', 'fresh'));
    expect(tile).toHaveAttribute('data-tone', 'yellow');
    expect(screen.getByTestId('nerve-center-words')).toHaveTextContent('a helper is signed out');
    await screen.findAllByTestId('nc-tile');
    expect(tileOf('pi')).toHaveAttribute('data-tone', 'warn');
    expect(within(tileOf('pi')).getByTestId('nc-tile-state')).toHaveTextContent('Signed out');
    // The one nobody set up stays quiet, beside it.
    expect(tileOf('opencode')).toHaveAttribute('data-tone', 'quiet');
    expect(screen.getByTestId('nc-not-set-up')).toHaveTextContent('Not set up: OpenCode — optional');
  });

  it('a signed-out seat a held job names (its reviewer) is not optional; one that worked this week is "Signed out"', async () => {
    systemAnswer = () => Promise.resolve(quiet({
      level: 'red',
      clis: [cli({ cli: 'claude', label: 'Claude Code' }), cli({ cli: 'codex', label: 'Codex' }),
        cli({ cli: 'pi', label: 'Pi', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false }),
        cli({ cli: 'copilot', label: 'GitHub Copilot CLI', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false, stats: stats({ units: 12 }) }),
        cli({ cli: 'opencode', label: 'OpenCode', state: 'signed_out', stateReason: 'signed out', councilEligible: false, workEligible: false })],
      attention: [{ id: 'judge:r1', severity: 'red', source: 'run', kind: 'prevents', title: 'A job has no independent reviewer', reason: 'No helper in the pool can review codex’s work (pi signed out)', remedy: 'Sign in another helper in the job’s pool.', blocks: 1, blockedRunIds: ['r1'], target: { kind: 'run', runId: 'r1' }, action: { kind: 'open_run', label: 'Open the job' } }],
    }));
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-read', 'fresh'));
    await screen.findAllByTestId('nc-tile');
    // Named by the held job as the reviewer it waits on: amber, and counted as needing a look.
    expect(within(tileOf('pi')).getByTestId('nc-tile-state')).toHaveTextContent('Signed out');
    expect(tileOf('pi')).toHaveAttribute('data-tone', 'warn');
    expect(within(tileOf('copilot')).getByTestId('nc-tile-state')).toHaveTextContent('Signed out');
    expect(tileOf('copilot')).toHaveAttribute('data-tone', 'quiet');
    expect(screen.getByTestId('nc-not-set-up')).toHaveTextContent('Not set up: OpenCode · Signed out: GitHub Copilot CLI — optional');
  });

  it('an optional CLI never signed in never turns the CLIs chip yellow, against an older crew too', async () => {
    caps = {};
    // Governance with no finding: nothing else is yellow on this crew.
    apiFetch.mockImplementation((path: string) => (path === '/diagnostics' ? Promise.resolve({ governance: { ...GOVERNANCE, deadletters: { ...GOVERNANCE.deadletters, count: 0 }, findings: [] } }) : Promise.resolve({})));
    rosterAnswer = () => Promise.resolve({ roster: [...SEATS, { ...SEATS[0]!, key: 'codex', display_name: 'Codex', binary: 'codex' }] });
    try {
      renderBoth(vi.fn(), '?tab=clis');
      await waitFor(() => expect(within(chip('clis')).getByTestId('nc-chip-words')).toHaveTextContent('2/3 signed in'));
      expect(chip('clis')).toHaveAttribute('data-tone', 'ok');
      await waitFor(() => expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-read', 'fresh'));
      expect(screen.getByTestId('desk-rail-nerve')).toHaveAttribute('data-tone', 'green');
    } finally {
      apiFetch.mockImplementation((path: string) => {
        if (path === '/system') return systemAnswer();
        if (path === '/diagnostics') return Promise.resolve({ governance: GOVERNANCE, ...diagnosticsExtra });
        return Promise.resolve({});
      });
    }
  });
});

it('slice C: no home paths or long IDs in the page, rail tile or their attributes', async () => {
  const paths = [
    ['', 'Users', 'alice', 'repo'].join('/'),
    ['', 'home', 'alice', 'repo'].join('/'),
    'C:' + '\\' + ['Users', 'alice', 'repo'].join('\\'),
  ];
  const id = 'abcdef0123456789'.repeat(3);
  const words = `A helper needs a look in ${paths.join(' and ')} (${id})`;
  useViewPrefsStore.setState({ prefs: { technical_details: true } });
  rosterAnswer = () => Promise.resolve({ roster: SEATS.map((seat) => ({ ...seat, display_name: words, health: { status: 'inactive', since: iso(NOW), message: words } })) });
  systemAnswer = () => Promise.resolve({
    ...SNAPSHOT,
    attention: SNAPSHOT.attention.map((a) => ({ ...a, title: words, reason: words + ' (estate is optional)', remedy: words, action: a.action === null ? null : { ...a.action, label: words } })),
    clis: [cli({ cli: 'claude', label: words, state: 'benched', stateReason: words, version: words, sandbox: words, statsNote: words, stats: null, lastError: { at: iso(NOW), message: words }, versionPin: { pinned: words, observed: words, matched: false } })],
    runs: [run({ runId: 'r-safe', title: words, liveness: 'held', reason: words, phase: words, seat: words })],
    infra: SNAPSHOT.infra.map((r) => ({ ...r, label: words, reason: words, remedy: words, details: { note: words } })),
    governance: SNAPSHOT.governance.map((g) => ({ ...g, label: words, reason: words, remedy: words, details: { note: words } })),
  });
  renderBoth();
  await screen.findAllByTestId('nc-slow');
  const assertSafe = (): void => {
    const roots = [screen.getByTestId('nerve-center-page'), screen.getByTestId('desk-rail-nerve')];
    for (const root of roots) {
      const text = [root.textContent ?? '', ...[root, ...root.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value))].join(' ');
      for (const path of paths) {
        expect(text).not.toContain(path.split('alice')[0]);
        expect(text).not.toContain(JSON.stringify(path).slice(1, -1));
      }
      expect(text).not.toContain(id);
    }
  };
  assertSafe();
  expect(screen.getAllByTestId('nc-slow')[0]).toHaveAttribute('data-level', 'red');
  expect(screen.getAllByTestId('nc-slow')[0]).toHaveTextContent('(estate is optional)');
  expect(screen.getByTestId('nerve-center-page')).toHaveTextContent(id.slice(0, 8) + '…');
  for (const tab of ['attention', 'clis', 'runs', 'infra', 'governance']) {
    openTab(tab);
    assertSafe();
  }
  useViewPrefsStore.setState({ prefs: { technical_details: false } });
});

// studio#931 / #936 / #1096: the cause has its remedy and its one concrete move.
it('the overview gateway card shows its remedy beside Re-check', async () => {
  renderBoth();
  const slow = (await screen.findAllByTestId('nc-slow'))[0]!;
  expect(within(slow).getByTestId('nc-slow-remedy')).toHaveTextContent('Start the gateway: wicked-crew gateway start');
});

it("the overview says no remedy line for crew's bare 'Re-check.' (the button says it)", async () => {
  systemAnswer = () => Promise.resolve({ ...SNAPSHOT, attention: [{ ...SNAPSHOT.attention[0], remedy: 'Re-check.' }] });
  renderBoth();
  const slow = (await screen.findAllByTestId('nc-slow'))[0]!;
  expect(within(slow).queryByTestId('nc-slow-remedy')).toBeNull();
});

function imagesSnapshot(rebuild: unknown = null): unknown {
  return { ...SNAPSHOT,
    attention: [{ ...SNAPSHOT.attention[0], id: 'infra:seat_images', title: 'Seat images need rebuilding', reason: 'Images are missing', remedy: 'Rebuild the seat images.', target: { kind: 'infra', key: 'seat_images' }, action: { kind: 'rebuild_seat_images', label: 'Rebuild seat images' } }],
    infra: [{ key: 'seat_images', label: 'Seat images', state: 'degraded', details: { rebuild } }],
  };
}

it('the overview Rebuild seat images button POSTs once then re-checks', async () => {
  systemAnswer = () => Promise.resolve(imagesSnapshot());
  let finish!: (v: unknown) => void;
  rebuildPost.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const recheck = vi.fn();
  window.addEventListener('wicked:health-rechecked', recheck);
  try {
    renderBoth();
    fireEvent.click(await screen.findByRole('button', { name: 'Rebuild seat images' }));
    await waitFor(() => expect(rebuildPost).toHaveBeenCalledTimes(1));
    expect(rebuildPost).toHaveBeenCalledWith({ method: 'POST' });
    const button = screen.getByRole('button', { name: 'Rebuild seat images' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(rebuildPost).toHaveBeenCalledTimes(1);
    finish({ started: true, rebuild: null });
    await waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
  } finally { window.removeEventListener('wicked:health-rechecked', recheck); }
});

it('a refused rebuild shows the 503 reason', async () => {
  const { ApiError } = await import('../src/api/errors.js');
  rebuildPost.mockRejectedValue(new ApiError(503, 'unavailable', { reason: 'The engine cannot start.' }));
  systemAnswer = () => Promise.resolve(imagesSnapshot());
  renderBoth();
  fireEvent.click(await screen.findByTestId('nc-slow-fix'));
  expect(await screen.findByTestId('seat-image-rebuild')).toHaveTextContent('The engine cannot start.');
});

it('a refusal clears once crew answers a newer snapshot (the row speaks then)', async () => {
  const { ApiError } = await import('../src/api/errors.js');
  const { useSystemStore } = await import('../src/store/systemSnapshot.js');
  rebuildPost.mockRejectedValue(new ApiError(503, 'unavailable', { reason: 'The engine cannot start.' }));
  systemAnswer = () => Promise.resolve(imagesSnapshot());
  renderBoth();
  fireEvent.click(await screen.findByTestId('nc-slow-fix'));
  expect(await screen.findByTestId('seat-image-rebuild')).toHaveTextContent('The engine cannot start.');
  const at = useSeatImageRebuild.getState().refusal!.at;
  act(() => { useSystemStore.setState({ snapshotAt: at + 1 }); });
  expect(screen.queryByTestId('seat-image-rebuild')).toBeNull();
});

it('a running rebuild shows only its last three safe tail lines and disables its fixes', async () => {
  systemAnswer = () => Promise.resolve(imagesSnapshot({ running: true, rc: null, error: null, tail: ['old output', 'Building /home/alice/repo', 'Holding codex', 'Building claude'] }));
  renderBoth();
  expect(await screen.findByTestId('nc-slow-fix')).toBeDisabled();
  const note = screen.getByTestId('seat-image-rebuild');
  expect(note).toHaveTextContent('Rebuilding seat images…');
  expect(note).toHaveTextContent('Holding codex');
  expect(note).not.toHaveTextContent('old output');
  expect(note).not.toHaveTextContent('/home/alice');
  openTab('attention');
  expect(screen.getByTestId('nc-attention-action')).toBeDisabled();
  openTab('infra');
  expect(screen.getByTestId('seat-image-rebuild')).toHaveTextContent('Building claude');
});

it.each([true, false])('the disk row shows floor cache only when diagnostics reports it (%s)', async (present) => {
  diagnosticsExtra = { stores: [], floorCache: present ? { path: '~/.cache/floors', bytes: 17.7e9, totalCapBytes: 20e9, logs: { bytes: 1e9 } } : null };
  systemAnswer = () => Promise.resolve({ ...SNAPSHOT, attention: [{ ...SNAPSHOT.attention[0], id: 'infra:disk', target: { kind: 'infra', key: 'disk' } }], infra: [{ key: 'disk', label: 'Free disk', state: 'degraded', reason: 'Low free space', details: {} }] });
  renderBoth();
  await screen.findAllByTestId('nc-slow');
  if (present) await screen.findByText('Repo-checks floor cache: 18 GB of its 20 GB cap (~/.cache/floors)');
  openTab('infra');
  await screen.findByTestId('nc-infra');
  if (present) expect(await screen.findByTestId('nc-infra-floor-cache')).toHaveTextContent('Repo-checks floor cache: 18 GB of its 20 GB cap (~/.cache/floors)');
  else expect(screen.queryByTestId('nc-infra-floor-cache')).toBeNull();
});

/**
 * studio#1430 F2: a ranked crew holds a snoozed item out of `attention[]` (wicked-crew `holdSnoozed`) and lists it in
 * `snoozed[]`. The Attention tab's count agrees with /needs; the way back to the held item is said under the list.
 */
describe('studio#1430 F2: the Attention tab says what a snooze holds back', () => {
  const HELD_AT = iso(NOW - 6 * 3_600_000);
  const held = {
    id: 'run:290a7fee', severity: 'red', source: 'run', kind: 'prevents', title: 'wicked-core#840: a dead seat', reason: 'held at an escalation gate',
    remedy: 'Open the gate.', blocks: 1, blockedRunIds: ['290a7fee'], waitedSince: HELD_AT, unitsLeft: 4,
    target: { kind: 'run', runId: '290a7fee', gateOrd: 4, interactionId: 'ir_4' }, action: { kind: 'open_gate', label: 'Open the gate' },
    snooze: { key: `attention:run:290a7fee@ir_4@${HELD_AT}`, rank: 201 }, until: iso(NOW + 3 * 3_600_000),
  };

  it('"1 snoozed", with a link to Needs you', async () => {
    caps = { system: true, attentionRanked: true };
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, unresolved: [], snoozed: [held] });
    const navigate = renderBoth(vi.fn(), '?tab=attention');
    const note = await screen.findByTestId('nc-snoozed');
    expect(note).toHaveTextContent('1 snoozed, not counted until it comes back');
    fireEvent.click(within(note).getByTestId('nc-snoozed-open'));
    expect(navigate).toHaveBeenCalledWith('/needs');
  });

  it('nothing held back: no note', async () => {
    caps = { system: true, attentionRanked: true };
    systemAnswer = () => Promise.resolve({ ...SNAPSHOT, unresolved: [], snoozed: [] });
    renderBoth(vi.fn(), '?tab=attention');
    await screen.findByTestId('nc-to-resolve');
    expect(screen.queryByTestId('nc-snoozed')).toBeNull();
  });
});
