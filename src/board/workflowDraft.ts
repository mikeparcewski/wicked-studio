import type { PresetStep } from '../api/types.js';
import type { CommandRow } from './slashCatalog.js';
import type { LibraryRow } from './workflowLibrary.js';

export const AUTHOR_ID = 'workflow-author';
export const AUTHOR_COMMAND = '/workflow';
export const AUTHOR_ROW: CommandRow = {
  key: 'chat:' + AUTHOR_ID, kind: 'card', group: 'make', groupTitle: 'Create', command: AUTHOR_COMMAND,
  title: 'Create a workflow', line: 'Describe a recurring task and review a draft before saving it.',
  card: AUTHOR_ID, option: null, depth: null, launchId: AUTHOR_ID,
};

export const AUTHOR_TASK: LibraryRow = {
  key: AUTHOR_ROW.key, title: AUTHOR_ROW.title, summary: AUTHOR_ROW.line, group: AUTHOR_ROW.groupTitle,
  command: AUTHOR_COMMAND, outcome: 'An editable workflow you can use again.',
  needs: ['What you want to repeat', 'How to check the result'],
  checks: ['Review the draft', 'Choose when to ask for approval'],
  changes: 'Only saves a workflow when you choose Save. Running it is a separate decision.', definition: null,
};

export function isWorkflowDraftRequest(text: string): boolean {
  return /^\s*\/workflow(?:\s|$)/iu.test(text);
}

/** A command is useful in the transcript. Recents lead with the request. */
export function conversationTopic(title: string): string {
  return title.replace(/^\s*\/(?:workflow|infra(?:\s+@[a-z][a-z0-9-]{0,47})?)\s+(?=\S)/iu, '');
}

export interface WorkflowDraft {
  name: string;
  steps: PresetStep[];
  summary: string;
}

// Generated drafts are untrusted. Only accept plain agent instructions. Never
// spread a model-supplied object into the builder or pass through extra fields.
const agentTypes = new Set(['understand', 'design', 'architecture', 'test_plan', 'build', 'produce',
  'test', 'review', 'security_review', 'critique']);
const validId = (value: unknown): value is string => typeof value === 'string' && value.length <= 48
  && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function readWorkflowDraft(text: string): WorkflowDraft | null {
  if (text.length > 24000) return null;
  const fenced = /(?:^|\n)[ \t]*```wicked-workflow[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```\s*$/iu.exec(text);
  if (!fenced || !fenced[1] || fenced[1].includes('```')) return null;
  let data: unknown;
  try { data = JSON.parse(fenced[1]); } catch { return null; }
  if (!record(data) || !validId(data.name) || !Array.isArray(data.steps) || Object.keys(data).length !== 2
    || data.steps.length < 1 || data.steps.length > 8) return null;
  const ids = new Set<string>();
  const steps: PresetStep[] = [];
  for (const step of data.steps) {
    if (!record(step) || Object.keys(step).length !== 3 || !validId(step.id) || ids.has(step.id)
      || typeof step.catalog !== 'string' || !agentTypes.has(step.catalog)
      || typeof step.instructions !== 'string' || !step.instructions.trim() || step.instructions.length > 1200
      || /[\p{Cc}\p{Cf}]/u.test(step.instructions.replace(/[\r\n\t]/gu, ''))) return null;
    ids.add(step.id);
    steps.push({ id: step.id, catalog: step.catalog, instructions: step.instructions.trim() });
  }
  return { name: data.name, steps, summary: text.slice(0, fenced.index).trim() };
}
