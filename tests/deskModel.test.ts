// @vitest-environment node
import { BUILD_LINKS } from '../src/board/navModel.js';
import { describe, expect, it } from 'vitest';
import type { RosterSeat, SessionView } from '../src/api/types.js';
import type { ChatHistoryEntry } from '../src/api/chatHistory-wire.js';
import type { NeedRow } from '../src/board/needsYou.js';
import { groupAlike, needCount } from '../src/board/needsQueue.js';
import { deskReadState } from '../src/board/deskModel.js';
import {
  noSignedInHelper,
  deskGreeting,
  deskProjects,
  lapsedSeatChores,
  needRunId,
  needsByRun,
  needsHeadline,
  railGroups,
  RECENT_DEFAULTS,
  workspaceRecents,
  sessionLine,
  sessionState,
} from '../src/board/deskModel.js';

/**
 * The Desk's model (DES-STUDIO-REBUILD-001 §5.5, slice S4): pure folds over the SAME inputs the
 * rest of studio reads — the needs-you rows (`useNeedsRows`), the board model's projects and runs,
 * the roster. The counts must never disagree (§10): Desk headline = the Desk rail badge = the
 * needs-you fold's count; the session badges split the run-attached part of it.
 */

function run(id: string, status: string, intent = `do ${id}`, extra: Record<string, unknown> = {}): SessionView {
  return {
    session: { id, status, problem: intent, unit_ix: 0, ...extra },
    units: [],
  } as unknown as SessionView;
}

function need(key: string, kind = 'gate', extra: Partial<NeedRow> = {}): NeedRow {
  return {
    key, kind, severity: 100, stakes: 1, subject: key, text: `line ${key}`, tone: 'gate',
    at: 1, subjectPath: '/', action: { kind: 'open', path: '/', label: 'Open' }, ...extra,
  } as NeedRow;
}

describe('document topics in the recent list', () => {
  const title = 'Produce the first draft of the wicked-interactive document…';
  const now = 1_789_000_300_000;
  const job = (id: string, name = title) => run(id, 'completed', 'Internal job brief', {
    title: name, chat_id: id, created_at: now / 1000, workflow_id: 'interactive-draft',
  });
  const entry = (id: string, name: string): ChatHistoryEntry => ({
    id, title: name, status: 'open', startedOn: null, cli: null, messageCount: 0, attachmentCount: 0,
    createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
  });
  const groups = railGroups([], [job('a'), job('b'), job('c'), job('d', 'Chosen title')], {}, 10, {}, true);
  const saved = [
    entry('a', '/document doc Create one editable document titled Cedar Workshop Notes. Use only…'),
    entry('b', '/document deck Create an editable slide deck for Cedar Orientation. Exactly…'),
    entry('c', '/page Create an editable interactive web Page in Studio named Cedar Welcome.'),
    entry('d', '/document doc Ignored command'),
  ];
  it('uses matching saved conversation titles even when workflow-only chats have no ordinary turns', () => {
    const rows = workspaceRecents(groups, saved, RECENT_DEFAULTS, now);
    expect(Object.fromEntries(rows.map(row => [row.id, row.title]))).toEqual({
      a: 'Cedar Workshop Notes', b: 'Cedar Orientation', c: 'Cedar Welcome', d: 'Chosen title',
    });
    expect(rows.find(row => row.id === 'a')?.session?.title).toBe(title);
    expect(workspaceRecents(groups, saved, { ...RECENT_DEFAULTS, keyword: 'orientation' }, now).map(row => row.id)).toEqual(['b']);
  });
  it('counts a message as activity on the chat’s older job, lists it once, and filters by state and time', () => {
    const old = run('late', 'completed', 'Old job', { title: 'Old job', chat_id: 'late', created_at: now / 1000 - 20 * 86_400 });
    const byChat = railGroups([], [old], {}, 10, {}, true);
    expect(workspaceRecents(byChat, [], RECENT_DEFAULTS, now)).toEqual([]);
    const talked = { ...entry('late', 'Old job'), messageCount: 3, status: 'closed' as const };
    expect(workspaceRecents(byChat, [talked], RECENT_DEFAULTS, now).map((row) => [row.id, row.session?.runId])).toEqual([['late', 'late']]);
    const open = { ...entry('open', 'Just talking'), messageCount: 1 };
    const states = (state: 'active' | 'finished') => workspaceRecents(byChat, [talked, open], { ...RECENT_DEFAULTS, state }, now).map((row) => row.id);
    expect(states('active')).toEqual(['open']);
    expect(states('finished')).toEqual(['late']);
  });
  it('keeps an unmatched session private and leaves ordinary chat titles intact', () => {
    const rows = workspaceRecents(groups, [entry('other', '/document doc Other group'),
      { ...entry('plain', 'Create a document named Example'), messageCount: 1 }], RECENT_DEFAULTS, now);
    expect(rows.find(row => row.id === 'a')?.title).toBe(title);
    expect(rows.find(row => row.id === 'plain')?.title).toBe('Create a document named Example');
    expect(rows.some(row => row.id === 'other')).toBe(false);
  });
});

describe('the greeting and the one sentence', () => {
  it('greets by the local hour and says the date in words', () => {
    expect(deskGreeting(new Date(2026, 8, 30, 9, 0).getTime()).hello).toBe('Good morning');
    expect(deskGreeting(new Date(2026, 8, 30, 14, 0).getTime()).hello).toBe('Good afternoon');
    expect(deskGreeting(new Date(2026, 8, 30, 20, 0).getTime()).hello).toBe('Good evening');
    expect(deskGreeting(new Date(2026, 8, 30, 9, 0).getTime()).date).toBe('Wednesday, Sep 30');
  });

  it('says how many things need you, in words, with the right grammar', () => {
    expect(needsHeadline(0)).toBe('Nothing needs you.');
    expect(needsHeadline(1)).toBe('1 thing needs you.');
    expect(needsHeadline(4)).toBe('4 things need you.');
  });
});

describe('needs per session', () => {
  it('maps every run-scoped row kind to its run, and nothing else', () => {
    // `orphaned:` too (codex calm r2): its run is held off Running now, beside "nothing is working on it".
    for (const k of ['gate:r1', 'fail:r1', 'stall-esc:r1', 'stalled:r1', 'stranded:r1', 'orphaned:r1', 'elicit:r1', 'steer:r1']) {
      expect(needRunId(need(k)), k).toBe('r1');
    }
    for (const k of ['repo:x', 'campaign:c', 'chat:c', 'proposal:p']) expect(needRunId(need(k)), k).toBeNull();
  });

  it('a group counts its members: the per-run badges sum to the run-attached part of the fold', () => {
    const rows = groupAlike([
      need('gate:r1', 'gate', { groupKey: 'approval' }),
      need('gate:r2', 'gate', { groupKey: 'approval' }),
      need('fail:r2', 'failed-run'),
      need('proposal:p1', 'proposal'),
    ], 0);
    const by = needsByRun(rows);
    expect(by).toEqual({ r1: 1, r2: 2 });
    const sum = Object.values(by).reduce((a, b) => a + b, 0);
    expect(sum).toBe(needCount(rows) - 1); // the proposal belongs to no session
  });
});

describe('sessions in the rail and on the project cards', () => {
  const projects = [
    { project: { id: 'kes', name: 'Kestrel' }, runs: [run('r1', 'awaiting_human', 'Checkout rebuild'), run('r2', 'executing'), run('r3', 'completed')] },
    { project: { id: 'off', name: 'Offsite' }, runs: [run('r4', 'failed')] },
  ];
  const unfiled = [run('r9', 'executing', 'Loose run')];

  it('each run is its own session `run:<id>` until crew says which chat it came from (C1)', () => {
    const groups = railGroups(projects as never, unfiled, { r1: 1 });
    expect(groups.map((g) => g.name)).toEqual(['Kestrel', 'Offsite', 'Not in a project']);
    expect(groups[0]!.sessions.map((s) => s.id)).toEqual(['run:r1', 'run:r2', 'run:r3']);
    expect(groups[0]!.sessions[0]!.badge).toBe(1);
    expect(groups[0]!.sessions[1]!.badge).toBe(0);
    // S6a+S15e: a gated waiting session goes to the thread AT the gate.
    expect(groups[0]!.sessions[0]!.path).toBe('/s/run%3Ar1#gate');
  });

  it('with runChatId, runs launched from one chat are one session; its badge sums its runs (S6a)', () => {
    const chatRuns = [{
      project: { id: 'k', name: 'Kestrel' },
      runs: [
        run('c2', 'awaiting_human', 'fix it', { chat_id: 'chat-a', created_at: 20 }),
        run('c1', 'completed', 'find it', { chat_id: 'chat-a', created_at: 10 }),
        run('c3', 'executing', 'other', { created_at: 30 }),
      ],
    }];
    const g = railGroups(chatRuns as never, [], { c2: 1 }, undefined, {}, true);
    expect(g[0]!.sessions.map((s) => [s.id, s.runIds, s.badge, s.runId])).toEqual([
      ['chat-a', ['c1', 'c2'], 1, 'c2'], ['run:c3', ['c3'], 0, 'c3'],
    ]);
    expect(g[0]!.sessions[0]!.path).toBe('/s/chat-a?jumpRun=c2#gate');
    // Without the capability the same runs stay apart, chat_id or not.
    expect(railGroups(chatRuns as never, [], {}, undefined, {}, false)[0]!.sessions).toHaveLength(3);
  });

  it('caps each project at its newest few, waiting and live first, and drops empty groups', () => {
    const many = [{ project: { id: 'p', name: 'P' }, runs: Array.from({ length: 9 }, (_, i) => run(`x${i}`, i === 8 ? 'awaiting_human' : 'completed')) }];
    const g = railGroups(many as never, [], {}, 4);
    expect(g[0]!.sessions).toHaveLength(4);
    expect(g[0]!.sessions[0]!.runId).toBe('x8');
    expect(railGroups([{ project: { id: 'e', name: 'Empty' }, runs: [] }] as never, [], {})).toEqual([]);
  });

  it('the cap never drops a session that needs you (its badge is part of the count)', () => {
    const many = [{ project: { id: 'p', name: 'P' }, runs: Array.from({ length: 7 }, (_, i) => run(`n${i}`, 'awaiting_human')) }];
    const badges = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`n${i}`, 1]));
    const g = railGroups(many as never, [], badges, 4);
    expect(g[0]!.sessions).toHaveLength(7);
    expect(g[0]!.sessions.reduce((n, s) => n + s.badge, 0)).toBe(7);
  });

  it('a card counts every other session, not just the rail\'s newest few', () => {
    const many = [{ project: { id: 'p', name: 'P' }, runs: Array.from({ length: 9 }, (_, i) => run(`x${i}`, 'completed')) }];
    const card = deskProjects(railGroups(many as never, [], {}, Infinity))[0]!;
    expect(card.shown).toHaveLength(2);
    expect(card.quiet).toHaveLength(7);
  });

  it('live work sorts before old failures, so the cap never hides the only running session', () => {
    const p = [{ project: { id: 'p', name: 'P' }, runs: [
      ...Array.from({ length: 5 }, (_, i) => run(`f${i}`, 'failed')), run('live', 'executing')] }];
    expect(railGroups(p as never, [], {}, 5)[0]!.sessions[0]!.runId).toBe('live');
  });

  it('states come from the run status; a session never claims "checked"', () => {
    expect(sessionState(run('a', 'awaiting_human').session.status)).toBe('waiting');
    expect(sessionState(run('a', 'executing').session.status)).toBe('working');
    expect(sessionState(run('a', 'failed').session.status)).toBe('blocked');
    expect(sessionState(run('a', 'completed').session.status)).toBe('done');
    expect(sessionState(run('a', 'cancelled').session.status)).toBe('quiet');
  });

  it('a project card speaks in sentences, never a KPI', () => {
    expect(sessionLine('waiting', 1, 'Gate: waiting on you — approve it')).toBe('Gate: waiting on you — approve it');
    expect(sessionLine('waiting', 0, null)).toBe('Waiting on you');
    expect(sessionLine('working', 0, null)).toBe('Being worked on');
    expect(sessionLine('blocked', 1, 'Failed at build')).toBe('Stopped: Failed at build');
    expect(sessionLine('blocked', 0, null)).toBe('Stopped');
    // A live run asking a question, a finished run stranded: the needs-you line wins.
    expect(sessionLine('working', 1, 'Question: which region?')).toBe('Question: which region?');
    expect(sessionLine('done', 1, 'Finished but not delivered')).toBe('Finished but not delivered');
    expect(sessionLine('done', 0, null)).toBe('Finished');
    const cards = deskProjects(railGroups(projects as never, unfiled, { r1: 1 }), 3);
    expect(deskProjects(railGroups(projects as never, unfiled, {}))[0]!.shown).toHaveLength(2);
    expect(cards.map((c) => c.name)).toEqual(['Kestrel', 'Offsite', 'Not in a project']);
    const kes = cards[0]!;
    expect(kes.shown.map((s) => s.runId)).toEqual(['r1', 'r2', 'r3']);
    const capped = deskProjects(railGroups(projects as never, unfiled, {}), 2)[0]!;
    expect(capped.shown).toHaveLength(2);
    expect(capped.quiet).toEqual(['do r3']);
  });
});

describe('chores for whoever runs studio', () => {
  it('a lapsed sign-in is a chore; a signed-in or no-sign-in seat is not; no disk chore exists', () => {
    const roster = [
      { key: 'claude', display_name: 'claude', signed_in: true },
      { key: 'pi', display_name: 'Pi', signed_in: false },
      { key: 'oc', display_name: 'opencode', auth: 'not_required' },
      { key: 'x', display_name: 'x' },
      { key: 'cx', display_name: 'codex', signed_in: false, health: { status: 'inactive' } },
      { key: 'new', display_name: 'new', signed_in: false, auth: 'signed_in' },
    ] as unknown as RosterSeat[];
    const chores = lapsedSeatChores(roster);
    expect(chores.map((c) => c.seat)).toEqual(['pi', 'cx']);
    expect(chores[0]!.title).toBe('A helper (Pi) needs signing in');
    expect(chores[0]!.action).toEqual({ label: 'Sign in', path: `/agents?fix=${chores[0]!.seat}` });
    expect(chores[0]!.rosterSeat).toBe(roster[1]);
    // A first-run Desk leads with the sign-in only when NO seat is usable; an unread roster never does.
    expect(noSignedInHelper(roster)).toBe(false);
    expect(noSignedInHelper(roster.filter((s) => s.key === 'pi' || s.key === 'cx'))).toBe(true);
    expect(noSignedInHelper(null)).toBe(false);
    expect(noSignedInHelper([])).toBe(true);
    expect(lapsedSeatChores(null)).toEqual([]);
    expect(chores.every((c) => !/disk|space/i.test(c.title))).toBe(true);
  });
});

describe('the rail destinations', () => {
  it('Build & settings lists the old Workspace group: Skills · MCP · Plugins · Workflows · Data sources · Schedules · Settings; no sidebar page', () => {
    expect(BUILD_LINKS.map((l) => [l.label, l.path])).toEqual([
      ['Skills', '/skills'], ['MCP', '/mcp'], ['Plugins', '/plugins'], ['Workflows', '/workflows'], ['Data sources', '/sources'], ['Schedules', '/system?tab=schedules'], ['Settings', '/system'],
    ]);
    // Repositories, Steering, Evaluate and Agents are sidebar pages; the retired overview is not linked.
    for (const d of BUILD_LINKS) {
      expect(['/repos', '/rules', '/testing/evals', '/agents', '/settings']).not.toContain(d.path);
      // Nothing that redirects.
      expect(['/projects', '/chats', '/work', '/execute', '/vibe', '/demo']).not.toContain(d.path);
    }
  });
});

/** studio#466 (codex on #486): what the Desk can say about its work, from the runs read alone. */
describe('deskReadState', () => {
  it('before the first answer: checking; a first read that failed: failed, nothing to show', () => {
    expect(deskReadState(false, null)).toBe('checking');
    expect(deskReadState(false, 'HTTP 500')).toBe('failed');
  });
  it('a refresh that failed after a good read: the failure is said, the last read is kept and named as such', () => {
    expect(deskReadState(true, 'HTTP 500')).toBe('stale');
  });
  it('a good read: the verdict', () => {
    expect(deskReadState(true, null)).toBe('known');
  });
});

it('names the coding CLI category in the settings navigation hint', () => {
  expect(BUILD_LINKS.find((link) => link.id === 'settings')?.hint).toBe('Helpers, notifications and the theme for this computer');
});
