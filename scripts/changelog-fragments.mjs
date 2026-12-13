#!/usr/bin/env node
// Per-PR changelog fragments. Dependency-free (node >= 18).
//
// Every PR adds ONE new file, changelog.d/<slug>.md, and never edits CHANGELOG.md, so two PRs can never
// conflict on the changelog. At release time `assemble` folds the fragments into a CHANGELOG.md section.
//
// Fragment file:
//     category: fixed
//     The text of the entry, one or more lines. A leading "- " is optional.
//
// category: added | changed | deprecated | removed | fixed | security | known-limits
//           | none  (no user-visible change: the file says why, and nothing is published)
//
// Commands:
//   validate                      check every fragment in changelog.d/
//   check-pr                      CI: fail a PR that has no fragment and is not exempt (env below)
//   flush                         put the fragments' bullets at the top of [Unreleased] and delete them (for a repo
//                                 whose release step curates [Unreleased] by hand, e.g. wicked-core, wicked-crew)
//   assemble <version> [--date D] [--dry-run] [--refresh]
//                                 write "## [<version>] — D" into CHANGELOG.md, delete the fragments;
//                                 --refresh folds fragments that landed later into that section (date kept)
//
// check-pr environment (set by the workflow): BASE (default HEAD^1), HEAD (default HEAD),
// PR_LABELS (comma list), PR_AUTHOR, PR_HEAD_REF, PR_FORK ("true" for a fork PR). Exempt: label
// `changelog-exempt`, a `[bot]` author, a release vehicle (a same-repo release branch, or a PR that deletes
// fragments and edits CHANGELOG.md; either must leave NO fragment behind, so a fragment merged after the release
// was assembled fails the vehicle until it is re-assembled), a PR whose files are all in EXEMPT_PATHS, or a
// fragment with `category: none`.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = 'changelog.d';
const FILE = 'CHANGELOG.md';
// Per-repo: paths whose change is never user-visible (docs only). Keep this list narrow.
const EXEMPT_PATHS = [/^docs\//, /^README\.md$/, /^CONTRIBUTING\.md$/, /^AGENTS\.md$/, /^CLAUDE\.md$/, /^changelog\.d\/README\.md$/];
const RELEASE_BRANCH = /^(release|rc|chore\/release|chore-release|version)[/-]v?\d+\.\d+\.\d+(-rc\.\d+)?$/; // release/1.2.3, rc/1.2.3-rc.1, chore/release-1.2.3; not version/2fa
// Transition: a PR that still edits CHANGELOG.md itself passes with a warning. Set false once in-flight PRs drain.
const LEGACY_CHANGELOG_EDIT_OK = true;
const CATEGORIES = [
  ['added', 'Added'], ['changed', 'Changed'], ['deprecated', 'Deprecated'], ['removed', 'Removed'],
  ['fixed', 'Fixed'], ['security', 'Security'], ['known-limits', 'Known limits'],
];
const LINKDEF = /^\[[^\]]+\]:\s*https?:\/\/\S+\s*$/;
const SLUG = /^[a-z0-9][a-z0-9._-]*\.md$/;

const fail = (m) => { console.error(`changelog: ${m}`); process.exit(1); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });

export function parseFragment(name, text) {
  const errs = [];
  if (!SLUG.test(name)) errs.push(`file name must match ${SLUG} (lowercase slug, e.g. pr-1234-fix-login.md)`);
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  const m = /^category:\s*([a-z-]+)\s*$/.exec(lines[i] ?? '');
  if (!m) return { errs: [...errs, 'first line must be "category: <added|changed|deprecated|removed|fixed|security|known-limits|none>"'] };
  const category = m[1];
  if (category !== 'none' && !CATEGORIES.some(([k]) => k === category)) errs.push(`unknown category "${category}"`);
  const body = lines.slice(i + 1).join('\n').trim();
  if (!body) errs.push('no text after the category line' + (category === 'none' ? ' (say why no entry is needed)' : ''));
  if (/^(<{7}|={7}|>{7})/m.test(text)) errs.push('conflict markers');
  return { category, body, errs };
}

function readFragments() {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR).filter((f) => f !== 'README.md' && !f.startsWith('.')).sort()
    .map((f) => ({ f, ...parseFragment(f, readFileSync(join(DIR, f), 'utf8')) }));
}

function validate() {
  const frags = readFragments();
  const bad = frags.filter((x) => x.errs.length);
  for (const x of bad) for (const e of x.errs) console.error(`changelog: ${DIR}/${x.f}: ${e}`);
  if (bad.length) process.exit(1);
  console.log(`changelog: ${frags.length} fragment(s) valid`);
  return frags;
}

function bullet(body) {
  const t = body.startsWith('- ') ? body : `- ${body}`;
  return t.split('\n').map((l, k) => (k === 0 || l === '' || /^\s/.test(l) || l.startsWith('- ') ? l : `  ${l}`)).join('\n');
}

export function flush(changelog, frags) {
  const lines = changelog.split('\n');
  const u = lines.findIndex((l) => /^## \[Unreleased\]/i.test(l));
  if (u < 0) throw new Error(`${FILE} has no "## [Unreleased]" heading`);
  const eol = /\r$/.test(lines[u]) ? '\r' : '';
  const items = frags.filter((x) => x.category !== 'none').map((x) => bullet(x.body));
  if (!items.length) return changelog;
  const rest = lines.slice(u + 1);
  if (rest.length && rest[0].trim() === '') rest.shift(); // our own blank line replaces the existing one
  const tail = /^- /.test(rest[0] ?? '') ? [] : ['']; // stay one tight list when bullets follow
  const block = ['', ...items.join('\n').split('\n'), ...tail].map((l) => l + eol);
  return [...lines.slice(0, u + 1), ...block, ...rest].join('\n');
}

export function assemble(changelog, version, date, frags, refresh = false) {
  // Split on \n only: each line keeps its own \r, so mixed line endings elsewhere in the file survive byte-for-byte.
  const crlf = /\r\n/.test(changelog.split(/^## \[Unreleased\]/im)[1]?.split(/^## \[/m)[0] ?? changelog);
  const lines = changelog.split('\n');
  const isVer = (l) => /^## \[/.test(l);
  let u = lines.findIndex((l) => /^## \[Unreleased\]/i.test(l));
  let hv = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  let at;
  let legacy = [];
  let late = [];
  const linkdefs = [];
  if (hv >= 0 && refresh) {
    // Only the NEWEST section (the first one below [Unreleased]) may be refreshed: refreshing an older one would
    // pull the newer sections into its window and corrupt the release history.
    const newest = lines.findIndex((l, k) => k > Math.max(u, -1) && isVer(l) && !/^## \[Unreleased\]/i.test(l));
    if (hv !== newest) {
      const err = new Error(`--refresh only refreshes the newest section below [Unreleased]; ${version} is not it (${newest >= 0 ? lines[newest].replace(/\r$/, '') : 'none'} is). Recovery: re-cut the release PR from current main (git switch -c <new-branch> origin/main, then node scripts/changelog-fragments.mjs assemble <version>), or move the late fragment's bullet into the newer section by hand and delete the file.`);
      err.code = 2;
      throw err;
    }
  }
  if (hv >= 0 && refresh && u >= 0 && u < hv) {
    // Hand-written [Unreleased] text that landed after the first assemble belongs to this release too.
    late = lines.slice(u + 1, hv).map((l) => l.replace(/\r$/, '')).filter((l) => l.trim() !== '');
    if (late.length) { lines.splice(u + 1, hv - (u + 1), ''); hv = u + 2; }
  }
  let heading = `## [${version}] — ${date}`;
  if (hv >= 0) {
    // --refresh: a fragment landed after this section was assembled; fold it into the section, keep its date.
    if (!refresh) throw new Error(`${FILE} already has a section for ${version} (add --refresh to fold late fragments into it)`);
    let e = lines.findIndex((l, k) => k > hv && isVer(l));
    if (e < 0) e = lines.length;
    legacy = lines.slice(hv + 1, e).map((l) => l.replace(/\r$/, '')).filter((l) => l.trim() !== 'No user-visible changes.');
    // Trailing compare-link definitions ("[1.2.3]: https://...") are not entries: set them aside, re-append below.
    while (legacy.length && (legacy[legacy.length - 1].trim() === '' || LINKDEF.test(legacy[legacy.length - 1]))) {
      const l = legacy.pop();
      if (l.trim() !== '') linkdefs.unshift(l);
    }
    legacy = [...late, ...legacy];
    heading = lines[hv].replace(/\r$/, '');
    at = hv;
    lines.splice(hv, e - hv);
    u = -1;
  } else if (u >= 0) {
    let e = lines.findIndex((l, k) => k > u && isVer(l));
    if (e < 0) e = lines.length;
    legacy = lines.slice(u + 1, e).map((l) => l.replace(/\r$/, ''));
    at = u + 1; // replace the Unreleased body; it moves into the new section
    lines.splice(u + 1, e - (u + 1));
  } else {
    at = lines.findIndex(isVer);
    if (at < 0) at = lines.length;
    u = -1;
  }
  // Legacy hand-written Unreleased text: keep any preamble and merge its "### X" subsections by name.
  const buckets = new Map();
  const add = (key, label, text) => { if (!buckets.has(key)) buckets.set(key, { label, items: [] }); buckets.get(key).items.push(text); };
  let pre = [];
  let cur = null;
  for (const l of legacy) {
    const h = /^### (.+?)\s*$/.exec(l);
    if (h) {
      const key = h[1].toLowerCase();
      if (!buckets.has(key)) buckets.set(key, { label: h[1], items: [], raw: [] });
      cur = buckets.get(key); // a repeated "### Fixed" appends to the first one
      continue;
    }
    (cur ? cur.raw : pre).push(l);
  }
  for (const v of buckets.values()) { const t = v.raw.join('\n').trim(); v.items = t ? [t] : []; }
  const preText = pre.join('\n').trim();
  for (const x of frags) {
    if (x.category === 'none') continue;
    const label = CATEGORIES.find(([c]) => c === x.category)[1];
    add(label.toLowerCase(), label, bullet(x.body));
  }
  const out = [heading, ''];
  if (preText) out.push(preText, '');
  const order = [...CATEGORIES.map(([, l]) => l.toLowerCase()), ...[...buckets.keys()].filter((k) => !CATEGORIES.some(([, l]) => l.toLowerCase() === k))];
  for (const k of order) {
    const b = buckets.get(k);
    if (!b || !b.items.length) continue;
    out.push(`### ${b.label}`, '', b.items.join('\n\n'), '');
  }
  if (out.length <= 2) out.push('No user-visible changes.', '');
  if (linkdefs.length) out.push(...linkdefs, '');
  const before = u >= 0 ? [''] : [];
  // Collapse blank runs only inside the inserted block; the rest of the file stays byte-for-byte.
  const block = out.join('\n').replace(/\n{3,}/g, '\n\n').split('\n');
  const eol = crlf ? '\r' : '';
  lines.splice(at, 0, ...[...before, ...block].map((l) => l + eol));
  return lines.join('\n');
}

function checkPr() {
  const base = process.env.BASE || 'HEAD^1';
  const head = process.env.HEAD || 'HEAD';
  // -z: NUL-delimited, unquoted paths (git quotes non-ASCII names otherwise)
  const tok = git('diff', '--name-status', '--no-renames', '-z', base, head).split('\0').filter(Boolean);
  const rows = [];
  for (let i = 0; i + 1 < tok.length; i += 2) rows.push([tok[i], tok[i + 1]]);
  const added = rows.filter(([s, p]) => s === 'A' && p.startsWith(`${DIR}/`) && p !== `${DIR}/README.md`).map(([, p]) => p);
  const deleted = rows.filter(([s, p]) => s === 'D' && p.startsWith(`${DIR}/`) && p !== `${DIR}/README.md`).length;
  const paths = rows.map(([, p]) => p);
  const labels = (process.env.PR_LABELS || '').split(',').map((s) => s.trim());
  const author = process.env.PR_AUTHOR || '';
  const ref = process.env.PR_HEAD_REF || '';
  const fork = process.env.PR_FORK === 'true';
  const frags = existsSync(DIR) ? validate() : [];
  // A release vehicle must have assembled everything: no fragment may remain in the tree.
  const vehicle = (!fork && RELEASE_BRANCH.test(ref)) || (deleted > 0 && paths.includes(FILE));
  if (vehicle && frags.length) {
    console.error(`changelog: this release PR leaves ${frags.length} unassembled fragment(s) (${frags.map((x) => x.f).join(', ')}). ` +
      'If this release is still the newest section after merging main, run "npm run changelog:assemble -- <version> --refresh". ' +
      "If a newer release landed, --refresh refuses: re-cut the release PR from current main (git switch -c <new-branch> origin/main, then node scripts/changelog-fragments.mjs assemble <version>) or move the late fragment's bullet into the newer section by hand and delete the file.");
    process.exit(1);
  }
  const mine = frags.filter((x) => added.includes(`${DIR}/${x.f}`));
  if (mine.length) return console.log(`changelog: OK, this PR adds ${mine.map((x) => x.f).join(', ')}`);
  const why =
    labels.includes('changelog-exempt') ? 'label changelog-exempt' :
    /\[bot\]$/.test(author) ? `bot author ${author}` :
    vehicle ? 'release vehicle (all fragments assembled)' :
    paths.length && paths.every((p) => EXEMPT_PATHS.some((re) => re.test(p))) ? 'docs-only' : '';
  if (why) return console.log(`changelog: exempt (${why})`);
  if (paths.includes(FILE) && LEGACY_CHANGELOG_EDIT_OK) {
    return console.log(`::warning::this PR edits ${FILE} directly; add ${DIR}/<slug>.md instead (see ${DIR}/README.md)`);
  }
  console.error(`changelog: this PR adds no ${DIR}/<slug>.md fragment. Add one (see ${DIR}/README.md): ` +
    '"category: fixed" then the text. If nothing user-visible changes, add one with "category: none" and say why, ' +
    'or label the PR changelog-exempt. Do not edit CHANGELOG.md.');
  process.exit(1);
}

const [cmd, ...rest] = process.argv.slice(2);
// Compare real paths: argv[1] may go through a symlink (macOS /var, /tmp) or hold a # or space that a URL compare mangles.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  if (cmd === 'validate') validate();
  else if (cmd === 'check-pr') checkPr();
  else if (cmd === 'flush') {
    const frags = validate();
    let next;
    try { next = flush(readFileSync(FILE, 'utf8'), frags); } catch (e) { fail(e.message); }
    if (rest.includes('--dry-run')) { process.stdout.write(next); process.exit(0); }
    writeFileSync(FILE, next);
    for (const x of frags) unlinkSync(join(DIR, x.f));
    console.log(`changelog: flushed ${frags.length} fragment(s) into [Unreleased]`);
  } else if (cmd === 'assemble') {
    const version = (rest[0] || '').replace(/^v/, '');
    // X.Y.Z only: scripts/changelog-section.py (the Release-notes reader) matches only numeric headings.
    if (!/^\d+\.\d+\.\d+$/.test(version)) fail('assemble needs a version X.Y.Z, e.g. assemble 1.2.3');
    const di = rest.indexOf('--date');
    const date = di >= 0 ? rest[di + 1] : new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) fail('--date must be YYYY-MM-DD');
    const frags = validate();
    const cl = readFileSync(FILE, 'utf8');
    let next;
    try { next = assemble(cl, version, date, frags, rest.includes('--refresh')); } catch (e) { console.error(`changelog: ${e.message}`); process.exit(e.code || 1); }
    if (rest.includes('--dry-run')) { process.stdout.write(next); process.exit(0); }
    writeFileSync(FILE, next);
    for (const x of frags) unlinkSync(join(DIR, x.f));
    console.log(`changelog: assembled ${frags.length} fragment(s) into ${FILE} for ${version}`);
  } else fail('usage: changelog-fragments.mjs validate | check-pr | flush | assemble <version> [--date YYYY-MM-DD] [--dry-run] [--refresh]');
}
