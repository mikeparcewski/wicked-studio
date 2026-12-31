import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('nobody spells the ended or the working statuses out again', () => {
  const src = join(process.cwd(), 'src');
  const three = (a: string): RegExp => new RegExp(`\\[\\s*'(${a})',\\s*'(${a})',\\s*'(${a})'\\s*\\]`);
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && f !== join('board', 'jobState.ts'));
  const found = files.filter((f) => { const t = readFileSync(join(src, f), 'utf8'); return three('completed|cancelled|failed').test(t) || three('planning|distributing|executing').test(t); });
  expect(found).toEqual([]);
});
