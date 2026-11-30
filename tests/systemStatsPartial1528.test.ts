import { describe, expect, it } from 'vitest';
import { normalizeSnapshot } from '../src/api/system.js';
import { cliTile } from '../src/board/nerveOverview.js';
import { systemPartialNote } from '../src/board/reportModel.js';

// studio#1528 (wicked-crew#2050, PR wicked-crew#2054): crew's 7-day seat stats say when the week is partial:
// `gapped` (read jobs whose event log marks lost records) and `truncated` (the run cap cut the read). The stats
// object below is the shape crew's writer sends: packages/crew/src/api/system-snapshot.ts at wicked-crew 578cf987,
// emptyStats (:867-885, `gapped: 0` at :883) filled by foldWeek (:1043-1046: runsRead, truncated, gapped on every
// seat) and the empty-seat fallback in buildClis (:1209).

const NOW = Date.UTC(2026, 10, 29, 12);
const stats = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  days: 7, since: NOW - 7 * 86_400_000, asOf: NOW, units: 4, gated: 3, firstPass: 2, passPct: 67, medianUnitMs: 90_000,
  rateLimited: 0, benches: 0, fallbacks: 0, perDay: [0, 0, 1, 1, 0, 2, 0], runsRead: 12, truncated: false, gapped: 0, ...over,
});
const snap = (s: Record<string, unknown> | null) => normalizeSnapshot({
  checkedAt: new Date(NOW).toISOString(), attention: [], infra: [], governance: [], runs: [],
  clis: [{ cli: 'claude', label: 'Claude Code', state: 'signed_in', stateReason: null, canSignIn: true, stats: s }],
});
const cliOf = (s: Record<string, unknown> | null) => snap(s).clis[0]!;

describe('the parser: one field says why the week is partial, or null', () => {
  it('whole logs under the cap: null', () => {
    expect(cliOf(stats()).statsPartial).toBeNull();
  });
  it('gapped 2: names the jobs whose history lost records', () => {
    expect(cliOf(stats({ gapped: 2 })).statsPartial).toBe('the history of 2 jobs lost records');
    expect(cliOf(stats({ gapped: 1 })).statsPartial).toBe('the history of 1 job lost records');
  });
  it('truncated: only the newest runsRead jobs were read', () => {
    expect(cliOf(stats({ truncated: true, runsRead: 150 })).statsPartial).toBe('only the newest 150 jobs were read');
  });
  it('both: one clause each, gap first', () => {
    expect(cliOf(stats({ truncated: true, runsRead: 150, gapped: 1 })).statsPartial).toBe('the history of 1 job lost records; only the newest 150 jobs were read');
  });
  it('an older crew (no `gapped` key) is not told, never "whole": null from gapped, truncated still read', () => {
    const old = stats();
    delete old['gapped'];
    expect(cliOf(old).statsPartial).toBeNull();
    expect(cliOf({ ...old, truncated: true, runsRead: 150 }).statsPartial).toBe('only the newest 150 jobs were read');
  });
  it('no stats: null', () => {
    expect(cliOf(null).statsPartial).toBeNull();
  });
});

describe('the helper tile says part of the week', () => {
  it('a partial week ends its line with "part of the week"; a whole one does not', () => {
    expect(cliTile(cliOf(stats({ gapped: 2 }))).line).toBe('4 steps · 67% pass · part of the week');
    expect(cliTile(cliOf(stats())).line).toBe('4 steps · 67% pass');
  });
});

describe('the report note under "By helper"', () => {
  const sys = (partial: string | null) => [{ key: 'claude', name: 'Claude Code', medianMs: 90_000, rateLimited: 0, partial }];
  it('says once that crew\'s week is partial, with why', () => {
    expect(systemPartialNote(sys('the history of 2 jobs lost records'), true)).toBe('Part of crew’s week is missing (the history of 2 jobs lost records), so the median step and 429s may be off.');
  });
  it('nothing when the week is whole, or when /system does not apply to this period', () => {
    expect(systemPartialNote(sys(null), true)).toBeNull();
    expect(systemPartialNote(sys('the history of 2 jobs lost records'), false)).toBeNull();
    expect(systemPartialNote(null, true)).toBeNull();
  });
});
