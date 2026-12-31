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

// A JSON object may not repeat a key. JSON.parse keeps the last value silently, so
// {"catalog":"understand","catalog":"build"} would hide a conflict. Only call this on
// text JSON.parse has already accepted.
function hasDuplicateKey(json: string): boolean {
  const stack: Array<{ keys: Set<string>; expectKey: boolean } | null> = [];
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (c === '{') stack.push({ keys: new Set(), expectKey: true });
    else if (c === '[') stack.push(null);
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') { const top = stack[stack.length - 1]; if (top) top.expectKey = true; }
    else if (c === '"') {
      let j = i + 1;
      while (json[j] !== '"') j += json[j] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top && top.expectKey) {
        const key = JSON.parse(json.slice(i, j + 1)) as string;
        if (top.keys.has(key)) return true;
        top.keys.add(key);
        top.expectKey = false;
      }
      i = j;
    }
  }
  return false;
}

// Anything that looks like a fence opening for this label, after compatibility
// folding: backticks, tildes and their lookalikes (fullwidth forms fold to ASCII;
// modifier letters, primes and quotes are listed; invisible format characters between
// fence and label still count). Prose that only names the label is not counted.
const LABEL_LIKE = /[`~\u00b4\u02b9-\u02bd\u02cb\u02f4\u2018\u2019\u2032\u2035]{2,}[ \t\p{Cf}]*wicked-workflow/giu;
// The one block: an opening fence alone on its line (indentation allowed, as before),
// then the first later line that is only three backticks.
const BLOCK = /(?:^|\n)[ \t]*```wicked-workflow[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*(?=\r?\n|$)/iu;

// A reply carries exactly one wicked-workflow block, anywhere. Prose before and after
// it is ignored for parsing and kept as the summary. Two or more fence-like labels,
// lookalike fences, an unterminated fence, any fence inside the block, prose inside
// the block, or a repeated key is refused. The steps are never normalized.
export function readWorkflowDraft(text: string): WorkflowDraft | null {
  if (text.length > 24000) return null;
  if ((text.normalize('NFKC').match(LABEL_LIKE) ?? []).length !== 1) return null;
  const fenced = BLOCK.exec(text);
  if (!fenced || !fenced[1] || fenced[1].includes('```')) return null;
  let data: unknown;
  try { data = JSON.parse(fenced[1]); } catch { return null; }
  if (hasDuplicateKey(fenced[1])) return null;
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
  const before = text.slice(0, fenced.index).trim();
  const after = text.slice(fenced.index + fenced[0].length).trim();
  return { name: data.name, steps, summary: after === '' ? before : before === '' ? after : before + '\n\n' + after };
}
