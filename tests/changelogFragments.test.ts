/**
 * Per-PR changelog fragments (scripts/changelog-fragments.mjs): a PR adds changelog.d/<slug>.md and never
 * edits CHANGELOG.md. These run the real script in a throwaway git repo (cwd is the repo, as in CI).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve(process.cwd(), 'scripts/changelog-fragments.mjs');
let dir = '';
const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, encoding: 'utf8' });
const run = (args: string[], env: Record<string, string> = {}, script = SCRIPT) => {
  try {
    const out = execFileSync('node', [script, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH ?? '', ...env } });
    return { code: 0, out };
  } catch (e) {
    const x = e as { status: number; stdout: string; stderr: string };
    return { code: x.status, out: x.stdout + x.stderr };
  }
};
const write = (p: string, t: string) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), t); };
const commit = (m: string) => { git('add', '-A'); git('commit', '-q', '-m', m); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'chg-'));
  git('init', '-q', '-b', 'main');
  write('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n- old hand-written line\n\n## [1.0.0] — 2026-01-01\n\n### Fixed\n\n- ancient\n');
  write('src/a.ts', 'a');
  commit('base');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('changelog fragments', () => {
  it('validates the format and names every problem', () => {
    write('changelog.d/Bad Name.md', 'category: nope\n');
    write('changelog.d/empty.md', 'category: fixed\n');
    write('changelog.d/nocat.md', 'just text\n');
    const r = run(['validate']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Bad Name\.md: file name must match/);
    expect(r.out).toMatch(/unknown category "nope"/);
    expect(r.out).toMatch(/empty\.md: no text after the category line/);
    expect(r.out).toMatch(/nocat\.md: first line must be "category:/);
  });

  it('check-pr fails a code PR with no fragment, passes one that adds a fragment', () => {
    write('src/a.ts', 'b');
    commit('code');
    expect(run(['check-pr'], { BASE: 'HEAD^1' }).code).toBe(1);
    write('changelog.d/pr-1-thing.md', 'category: fixed\nThe thing works.\n');
    commit('frag');
    const r = run(['check-pr'], { BASE: 'HEAD~2' });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/adds pr-1-thing\.md/);
  });

  it('check-pr exempts docs-only, bots, release branches, the label and a category: none fragment', () => {
    write('docs/x.md', 'd');
    commit('docs');
    expect(run(['check-pr'], { BASE: 'HEAD^1' }).out).toMatch(/exempt \(docs-only\)/);
    write('src/a.ts', 'c');
    commit('code');
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_AUTHOR: 'dependabot[bot]' }).code).toBe(0);
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.2.3' }).code).toBe(0);
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_LABELS: 'x, changelog-exempt' }).code).toBe(0);
    write('changelog.d/pr-2-refactor.md', 'category: none\nInternal rename, no user-visible change.\n');
    commit('none');
    expect(run(['check-pr'], { BASE: 'HEAD~2' }).code).toBe(0);
  });

  it('a PR that edits CHANGELOG.md directly passes with a warning during the transition', () => {
    write('CHANGELOG.md', readFileSync(join(dir, 'CHANGELOG.md'), 'utf8') + '\nx\n');
    write('src/a.ts', 'z');
    commit('legacy');
    const r = run(['check-pr'], { BASE: 'HEAD^1' });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/::warning::/);
  });

  it('assemble folds fragments into a dated section, keeps the old Unreleased text, deletes the fragments', () => {
    write('changelog.d/b-second.md', 'category: fixed\nFixed B.\nSecond line.\n');
    write('changelog.d/a-first.md', 'category: added\n- Added A.\n');
    write('changelog.d/c-none.md', 'category: none\nInternal.\n');
    write('changelog.d/README.md', 'how to\n');
    const r = run(['assemble', 'v1.1.0', '--date', '2026-02-03']);
    expect(r.code).toBe(0);
    const cl = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
    expect(cl).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [1.1.0] — 2026-02-03\n\n- old hand-written line\n\n' +
      '### Added\n\n- Added A.\n\n### Fixed\n\n- Fixed B.\n  Second line.\n\n## [1.0.0] — 2026-01-01\n\n### Fixed\n\n- ancient\n');
    expect(existsSync(join(dir, 'changelog.d/a-first.md'))).toBe(false);
    expect(existsSync(join(dir, 'changelog.d/README.md'))).toBe(true);
    expect(run(['assemble', '1.1.0']).out).toMatch(/already has a section/);
  });

  it('assemble merges fragments into a legacy Unreleased that already has ### subsections', () => {
    write('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- legacy fix\n\n### Known limits\n\n- legacy limit\n\n## [1.0.0] — 2026-01-01\n');
    write('changelog.d/f.md', 'category: fixed\nNew fix.\n');
    write('changelog.d/s.md', 'category: security\nA hole.\n');
    expect(run(['assemble', '1.1.0', '--date', '2026-02-03']).code).toBe(0);
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [1.1.0] — 2026-02-03\n\n### Fixed\n\n- legacy fix\n\n- New fix.\n\n### Security\n\n- A hole.\n\n### Known limits\n\n- legacy limit\n\n## [1.0.0] — 2026-01-01\n');
  });

  it('assemble keeps repeated legacy subsections and does not touch CRLF elsewhere in the file', () => {
    write('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- one\n\n### fixed\n\n- two\n\n## [1.0.0] — 2026-01-01\r\n\r\n- crlf history\r\n');
    write('changelog.d/f.md', 'category: fixed\nThree.\n');
    expect(run(['assemble', '1.1.0', '--date', '2026-02-03']).code).toBe(0);
    const cl = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
    expect(cl).toContain('### Fixed\n\n- one\n\n- two\n\n- Three.\n');
    expect(cl.endsWith('## [1.0.0] — 2026-01-01\r\n\r\n- crlf history\r\n')).toBe(true);
    expect(cl.slice(0, cl.indexOf('## [1.0.0]'))).not.toContain('\r');
  });

  it('assemble refuses a version the release-notes reader cannot find', () => {
    write('changelog.d/f.md', 'category: fixed\nx\n');
    expect(run(['assemble', '1.2.3-rc.1']).code).toBe(1);
  });

  it('runs from a checkout path with a # in it (the main-module test must not skip silently)', () => {
    const odd = join(dir, 'studio#1584');
    mkdirSync(odd);
    copyFileSync(SCRIPT, join(odd, 'c.mjs'));
    write('changelog.d/bad.md', 'category: nope\nx\n');
    expect(run(['validate'], {}, join(odd, 'c.mjs')).code).toBe(1);
  });

  it('check-pr reads non-ASCII paths and treats docs-only as exempt', () => {
    write('docs/日本語.md', 'd');
    commit('docs');
    expect(run(['check-pr'], { BASE: 'HEAD^1' }).out).toMatch(/exempt \(docs-only\)/);
  });

  it('a release vehicle must leave no fragment; a fork branch named release/ gets no exemption', () => {
    write('changelog.d/pending.md', 'category: fixed\nPending.\n');
    commit('main has a pending fragment');
    write('src/a.ts', 'v');
    commit('bump');
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.1.0' }).out).toMatch(/unassembled fragment/);
    expect(run(['assemble', '1.1.0', '--date', '2026-02-03']).code).toBe(0);
    commit('release');
    const ok = run(['check-pr'], { BASE: 'HEAD^1' });
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/release vehicle/);
  });

  it('deleting only the README is not a release vehicle', () => {
    write('changelog.d/README.md', 'r');
    commit('readme');
    rmSync(join(dir, 'changelog.d/README.md'));
    write('src/a.ts', 'q');
    write('CHANGELOG.md', readFileSync(join(dir, 'CHANGELOG.md'), 'utf8').replace('## [Unreleased]', '## [Unreleased]\n'));
    commit('sneaky');
    expect(run(['check-pr'], { BASE: 'HEAD^1' }).out).not.toMatch(/release vehicle/);
  });

  it('a fork branch named release/ gets no exemption; the same branch in the repo does', () => {
    write('src/a.ts', 'f');
    commit('code only');
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.1.0', PR_FORK: 'true' }).code).toBe(1);
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.1.0' }).code).toBe(0);
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release-notes-fix' }).code).toBe(1);
  });

  it('a release vehicle cannot hide unassembled fragments behind a fragment of its own', () => {
    write('changelog.d/pending.md', 'category: fixed\nPending.\n');
    commit('pending on main');
    write('changelog.d/own.md', 'category: none\nrelease housekeeping\n');
    commit('release');
    const r = run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.1.0' });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/unassembled/);
  });

  it('late fragment recovery: assemble --refresh folds it into the existing section and keeps the date', () => {
    write('changelog.d/a.md', 'category: added\nA.\n');
    expect(run(['assemble', '1.1.0', '--date', '2026-02-03']).code).toBe(0);
    commit('release assembled');
    write('changelog.d/late.md', 'category: fixed\nLate fix.\n');
    expect(run(['assemble', '1.1.0']).out).toMatch(/--refresh/);
    expect(run(['assemble', '1.1.0', '--refresh', '--date', '2030-01-01']).code).toBe(0);
    const cl = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
    expect(cl).toContain('## [1.1.0] — 2026-02-03\n\n- old hand-written line\n\n### Added\n\n- A.\n\n### Fixed\n\n- Late fix.\n\n## [1.0.0]');
    expect(existsSync(join(dir, 'changelog.d/late.md'))).toBe(false);
  });

  it('refresh also takes hand-written [Unreleased] text that landed after the first assemble', () => {
    write('changelog.d/a.md', 'category: added\nA.\n');
    expect(run(['assemble', '1.1.0', '--date', '2026-02-03']).code).toBe(0);
    commit('assembled');
    write('CHANGELOG.md', readFileSync(join(dir, 'CHANGELOG.md'), 'utf8').replace('## [Unreleased]\n', '## [Unreleased]\n\n- late hand-written line\n'));
    write('changelog.d/late.md', 'category: fixed\nLate fix.\n');
    expect(run(['assemble', '1.1.0', '--refresh']).code).toBe(0);
    const cl = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
    expect(cl.startsWith('# Changelog\n\n## [Unreleased]\n\n## [1.1.0] — 2026-02-03\n\n- late hand-written line\n\n- old hand-written line')).toBe(true);
    expect(cl).toContain('### Fixed\n\n- Late fix.');
  });

  it('digit-prefixed non-version branches get no release exemption', () => {
    write('src/a.ts', 'g');
    commit('code');
    for (const ref of ['version/2fa', 'release/1-fix-login', 'rc/3d-view']) {
      expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: ref }).code).toBe(1);
    }
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'rc/1.2.3-rc.1' }).code).toBe(0);
  });

  it('flush puts the bullets at the top of [Unreleased] and deletes the fragments', () => {
    write('changelog.d/a.md', 'category: fixed\nFlushed **A**.\n');
    write('changelog.d/n.md', 'category: none\nnothing\n');
    expect(run(['flush']).code).toBe(0);
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(
      '# Changelog\n\n## [Unreleased]\n\n- Flushed **A**.\n- old hand-written line\n\n## [1.0.0] — 2026-01-01\n\n### Fixed\n\n- ancient\n');
    expect(existsSync(join(dir, 'changelog.d/a.md'))).toBe(false);
  });

  it('--refresh acts only on the newest section (real shape: 12.74.1 above 12.74.0) and keeps compare links', () => {
    const real = '# Changelog\n\n## [Unreleased]\n\n## [12.74.1] — 2026-12-08\n\n### Fixed\n\n- newer\n\n[12.74.1]: https://example.com/compare/a...b\n\n## [12.74.0] — 2026-12-06\n\n### Fixed\n\n- older\n';
    write('CHANGELOG.md', real);
    write('changelog.d/late.md', 'category: fixed\nLate.\n');
    const bad = run(['assemble', '12.74.0', '--refresh']);
    expect(bad.code).toBe(2);
    expect(bad.out).toMatch(/only refreshes the newest section/);
    expect(bad.out).toMatch(/re-cut the release PR from current main/);
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(real);
    expect(existsSync(join(dir, 'changelog.d/late.md'))).toBe(true);
    expect(run(['assemble', '12.74.1', '--refresh']).code).toBe(0);
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toBe(
      '# Changelog\n\n## [Unreleased]\n\n## [12.74.1] — 2026-12-08\n\n### Fixed\n\n- newer\n\n- Late.\n\n[12.74.1]: https://example.com/compare/a...b\n\n## [12.74.0] — 2026-12-06\n\n### Fixed\n\n- older\n');
  });

  it('release branch names need a full X.Y.Z (or X.Y.Z-rc.N), nothing after', () => {
    write('src/a.ts', 'h');
    commit('code');
    for (const ref of ['release/1.2.3x', 'release/1.2.3-fix', 'version/2fa']) {
      expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: ref }).code).toBe(1);
    }
    expect(run(['check-pr'], { BASE: 'HEAD^1', PR_HEAD_REF: 'release/1.2.3-rc.2' }).code).toBe(0);
  });
});
