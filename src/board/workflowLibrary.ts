import type { WorkflowCatalogV2Response } from 'wicked-crew-api-types';
import type { WorkflowDef } from '../api/types.js';
import type { Preset } from '../api/teamPlan.js';
import { allCommandRows } from './slashCatalog.js';
import { workflowLabel } from './workflowNames.js';

export type WorkflowTab = 'chat' | 'saved' | 'steps';
export interface LibraryRow {
  key: string;
  title: string;
  summary: string;
  group: string;
  command: string | null;
  outcome: string;
  needs: string[];
  checks: string[];
  changes: string;
  definition: WorkflowDef | null;
}

const GATES = new Map([
  ['cited-findings', 'Sources for findings'], ['qe-acceptance', 'Acceptance review'],
  ['parity', 'Behavior matches the original'], ['fidelity-to-source', 'Matches the source'],
  ['install-consent', 'Permission to install'], ['evidence-floor', 'Supporting evidence'],
  ['pick', 'Your choice'], ['draft-floor', 'Draft quality'], ['walkthrough', 'Walkthrough'],
  ['traces-to-requirements', 'Requirement coverage'], ['proposal-only', 'Proposal for review'],
  ['review', 'Review'],
]);
const CHANGES = new Map([
  ['nothing', 'Read only'], ['repo', 'Repository files'], ['documents', 'Documents'], ['proposals', 'Proposals'],
]);

/** Use the same supported cards and options as the composer. Only a run names
 * a phase definition. A document, for example, can have its own checks and no
 * matching run. Never infer eligibility from an engine id or a similar name. */
export function chatLibrary(view: WorkflowCatalogV2Response, defs: readonly WorkflowDef[]): LibraryRow[] {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const cards = new Map(view.cards.map((c) => [c.id, c]));
  const rows: LibraryRow[] = [];
  for (const row of allCommandRows(view)) {
    const card = cards.get(row.card);
    if (!card || !row.command || row.kind === 'yours') continue;
    const detail = row.option ? card.variant?.options.find((o) => o.id === row.option) : card;
    if (!detail) continue;
    const definition = detail.launch.kind === 'run' ? byId.get(detail.launch.workflow) ?? null : null;
    const title = row.option && detail.title !== card.title ? row.title : card.title;
    rows.push({
      key: row.key, title, group: row.groupTitle, summary: row.line, command: row.command, definition,
      outcome: row.option ? row.line : card.outcome || row.line,
      needs: detail.inputs.filter((i) => i.required).map((i) => i.kind === 'text' && i.id === 'intent' ? 'Brief' : i.label),
      checks: detail.gate.map((g) => GATES.get(g) ?? workflowLabel(g)),
      changes: CHANGES.get(detail.writes) ?? workflowLabel(detail.writes),
    });
  }
  return rows;
}

export function stepLibrary(defs: readonly WorkflowDef[], presets: ReadonlyMap<string, Preset>, savedOnly: boolean): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const def of defs) {
    const preset = presets.get(def.id);
    const saved = !!preset && !preset.system && preset.created_by !== 'builtin';
    if (savedOnly && !saved) continue;
    const steps = def.phases.length;
    rows.push({
      key: def.id, title: workflowLabel(def.id), group: saved ? 'Saved' : def.is_system ? 'System' : 'Workflow',
      summary: steps === 1 ? '1 step' : `${steps} steps`, command: null, definition: def,
      outcome: '', needs: [], checks: [], changes: '',
    });
  }
  return rows;
}

export function filterLibrary(rows: readonly LibraryRow[], query: string, group: string): LibraryRow[] {
  const words = query.toLowerCase().trim().split(/\s+/u);
  return rows.filter((r) => {
    if (group && r.group !== group) return false;
    const text = [r.title, r.summary, r.group, r.command, r.definition?.id, r.outcome, ...r.checks].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
