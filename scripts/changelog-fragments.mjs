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
//   assemble <version> [--date D] [--dry-run]
//                                 write "## [<version>] — D" into CHANGELOG.md, delete the fragments
//
// check-pr environment (set by the workflow): BASE (default HEAD^1), HEAD (default HEAD),
// PR_LABELS (comma list), PR_AUTHOR, PR_HEAD_REF. Exempt: label `changelog-exempt`, a `[bot]` author, a
// release-vehicle branch or a PR that deletes fragments (it assembles them), a PR whose files are all in
// EXEMPT_PATHS, or a fragment with `category: none`.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'changelog.d';
const FILE = 'CHANGELOG.md';
// Per-repo: paths whose change is never user-visible (docs only). Keep this list narrow.
const EXEMPT_PATHS = [/^docs\//, /^README\.md$/, /^CONTRIBUTING\.md$/, /^AGENTS\.md$/, /^CLAUDE\.md$/, /^changelog\.d\/README\.md$/];
const RELEASE_BRANCH = /^(release|rc|chore\/release|chore-release|version)([/-]|$)/;
// Transition: a PR that still edits CHANGELOG.md itself passes with a warning. Set false once in-flight PRs drain.
const LEGACY_CHANGELOG_EDIT_OK = true;
const CATEGORIES = [
  ['added', 'Added'], ['changed', 'Changed'], ['deprecated', 'Deprecated'], ['removed', 'Removed'],
  ['fixed', 'Fixed'], ['security', 'Security'], ['known-limits', 'Known limits'],
];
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

export function assemble(changelog, version, date, frags) {
  const nl = changelog.includes('\r\n') ? '\r\n' : '\n';
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const isVer = (l) => /^## \[/.test(l);
  let u = lines.findIndex((l) => /^## \[Unreleased\]/i.test(l));
  let at;
  let legacy = [];
  if (u >= 0) {
    let e = lines.findIndex((l, k) => k > u && isVer(l));
    if (e < 0) e = lines.length;
    legacy = lines.slice(u + 1, e);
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
    if (h) { cur = { key: h[1].toLowerCase(), label: h[1], lines: [] }; buckets.set(cur.key, { label: h[1], items: [], raw: cur.lines }); continue; }
    (cur ? cur.lines : pre).push(l);
  }
  for (const v of buckets.values()) { v.items = []; const t = v.raw.join('\n').trim(); if (t) v.items.push(t); }
  const preText = pre.join('\n').trim();
  for (const x of frags) {
    if (x.category === 'none') continue;
    const label = CATEGORIES.find(([c]) => c === x.category)[1];
    add(label.toLowerCase(), label, bullet(x.body));
  }
  const out = [`## [${version}] — ${date}`, ''];
  if (preText) out.push(preText, '');
  const order = [...CATEGORIES.map(([, l]) => l.toLowerCase()), ...[...buckets.keys()].filter((k) => !CATEGORIES.some(([, l]) => l.toLowerCase() === k))];
  for (const k of order) {
    const b = buckets.get(k);
    if (!b || !b.items.length) continue;
    out.push(`### ${b.label}`, '', b.items.join('\n\n'), '');
  }
  if (out.length <= 2) out.push('No user-visible changes.', '');
  const before = u >= 0 ? [''] : [];
  // Collapse blank runs only inside the inserted block; the rest of the file stays byte-for-byte.
  const block = out.join('\n').replace(/\n{3,}/g, '\n\n').split('\n');
  lines.splice(at, 0, ...before, ...block);
  return lines.join('\n').split('\n').join(nl);
}

function checkPr() {
  const base = process.env.BASE || 'HEAD^1';
  const head = process.env.HEAD || 'HEAD';
  const rows = git('diff', '--name-status', '--no-renames', base, head).split('\n').filter(Boolean).map((l) => l.split('\t'));
  const added = rows.filter(([s, p]) => s === 'A' && p.startsWith(`${DIR}/`) && p !== `${DIR}/README.md`).map(([, p]) => p);
  const deleted = rows.filter(([s, p]) => s === 'D' && p.startsWith(`${DIR}/`)).length;
  const paths = rows.map(([, p]) => p);
  const labels = (process.env.PR_LABELS || '').split(',').map((s) => s.trim());
  const author = process.env.PR_AUTHOR || '';
  const ref = process.env.PR_HEAD_REF || '';
  const frags = existsSync(DIR) ? validate() : [];
  const mine = frags.filter((x) => added.includes(`${DIR}/${x.f}`));
  if (mine.length) return console.log(`changelog: OK, this PR adds ${mine.map((x) => x.f).join(', ')}`);
  const why =
    labels.includes('changelog-exempt') ? 'label changelog-exempt' :
    /\[bot\]$/.test(author) ? `bot author ${author}` :
    RELEASE_BRANCH.test(ref) ? `release-vehicle branch ${ref}` :
    deleted > 0 ? 'release vehicle (assembles and deletes fragments)' :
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
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  if (cmd === 'validate') validate();
  else if (cmd === 'check-pr') checkPr();
  else if (cmd === 'assemble') {
    const version = (rest[0] || '').replace(/^v/, '');
    if (!/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version)) fail('assemble needs a version, e.g. assemble 1.2.3');
    const di = rest.indexOf('--date');
    const date = di >= 0 ? rest[di + 1] : new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) fail('--date must be YYYY-MM-DD');
    const frags = validate();
    const cl = readFileSync(FILE, 'utf8');
    if (cl.includes(`## [${version}]`)) fail(`${FILE} already has a section for ${version}`);
    const next = assemble(cl, version, date, frags);
    if (rest.includes('--dry-run')) { process.stdout.write(next); process.exit(0); }
    writeFileSync(FILE, next);
    for (const x of frags) unlinkSync(join(DIR, x.f));
    console.log(`changelog: assembled ${frags.length} fragment(s) into ${FILE} for ${version}`);
  } else fail('usage: changelog-fragments.mjs validate | check-pr | assemble <version> [--date YYYY-MM-DD] [--dry-run]');
}
