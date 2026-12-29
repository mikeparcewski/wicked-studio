/** The freeze says what it holds and what it does not, on the switch and on the sheet. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { FREEZE_CONSEQUENCE, UNFREEZE_CONSEQUENCE } from '../src/api/deliveryFreeze.js';

it('names its limit, and promises no more', () => {
  const sheet = readFileSync(join(__dirname, '..', 'src', 'components', 'sheets', 'ObjectSheet.tsx'), 'utf8');
  for (const words of [FREEZE_CONSEQUENCE, sheet]) {
    expect(words).toContain('Holds every delivery Wicked makes itself, automatic ones too');
    expect(words).toContain('a step of your own workflow that pushes with its own command');
    expect(words).not.toMatch(/no run pushes|Holds every hand-over: nothing is pushed/);
  }
  expect(UNFREEZE_CONSEQUENCE).toContain('Nothing that was held pushes by itself');
});
