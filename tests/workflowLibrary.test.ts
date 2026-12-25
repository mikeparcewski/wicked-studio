import { describe, expect, it } from 'vitest';
import type { WorkflowCatalogV2Response } from 'wicked-crew-api-types';
import type { WorkflowDef } from '../src/api/types.js';
import type { Preset } from '../src/api/teamPlan.js';
import { allCommandRows, parseCommandLine } from '../src/board/slashCatalog.js';
import { chatLibrary, filterLibrary, stepLibrary } from '../src/board/workflowLibrary.js';
import rig from './fixtures/workflowCatalogV2-rig.json';

const view = rig as unknown as WorkflowCatalogV2Response;
const defs = ['bug', 'document', 'docs', 'review-recent-work', 'detect-shape'].map((id) => (
  { id, phases: [], is_system: id === 'detect-shape' }
)) as WorkflowDef[];
describe('The workflow library', () => {
  it('lists the same supported slash commands as chat and faithfully resolves each option', () => {
    const rows = chatLibrary(view, defs);
    expect(rows.map((r) => r.command)).toEqual(allCommandRows(view).map((c) => c.command).filter(Boolean));
    for (const r of rows) {
      expect(parseCommandLine(view, r.command! + ' describe the task')?.refused, r.command!).toBeNull();
    }
    expect(rows.some((r) => r.definition?.id === 'detect-shape')).toBe(false);
    expect(rows.find((r) => r.command === '/bug')).toMatchObject({
      definition: defs[0], changes: 'Repository files', checks: ['Acceptance review'],
    });
    // A document is a launch kind. A definition also named document is unrelated.
    expect(rows.find((r) => r.command === '/document deck')).toMatchObject({ definition: null, changes: 'Documents' });
    expect(rows.find((r) => r.command === '/document repo')?.definition).toEqual(defs[2]);
  });
  it('keeps hidden, unavailable and unknown input kinds out of the chat choices even with a matching definition', () => {
    const bug = view.cards.find((c) => c.id === 'bug')!;
    for (const patch of [{ hidden: true }, { status: 'unavailable' }, { inputs: [{ kind: 'unrecognised' }] }]) {
      const changed = { ...view, cards: [{ ...bug, ...patch }] } as WorkflowCatalogV2Response;
      expect(chatLibrary(changed, defs)).toEqual([]);
    }
  });
  it('combines text, categories, review checks and commands, and recovers on reset', () => {
    const all = chatLibrary(view, defs);
    const bug = all.find((r) => r.command === '/bug')!;
    expect(filterLibrary(all, '/Bug acceptance', bug.group)).toEqual([bug]);
    expect(filterLibrary(all, '/Bug acceptance', 'Unrelated')).toEqual([]);
    expect(filterLibrary(all, 'no-such-workflow-714', '')).toEqual([]);
    expect(filterLibrary(all, '', '')).toEqual(all);
  });
  it('lists system steps without suggesting that people authored them', () => {
    const presets = new Map([
      ['bug', { created_by: 'builtin' } as Preset],
      ['document', { created_by: 'studio' } as Preset],
      ['detect-shape', { created_by: 'studio', system: true } as Preset],
    ]);
    expect(stepLibrary(defs, presets, false).map((r) => r.key)).toEqual(defs.map((d) => d.id));
    expect(stepLibrary(defs, presets, true).map((r) => r.key)).toEqual(['document']);
  });
});
