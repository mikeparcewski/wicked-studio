import type { CapabilityGuide, ClusterInspection, ClusterSetupMode, ClusterSetupOptions } from '../api/types.js';
import type { CommandRow } from './slashCatalog.js';
import type { LibraryRow } from './workflowLibrary.js';

export const INFRA_ID = 'infrastructure';
/** Where helpers and their setup are shown. Studio has no separate runtime page: the chat plans, an administrator sets up. */
export const SETUP_PATH = '/agents';
export const INFRA_COMMAND = '/infra';
export const infraRequest = (s: string): boolean => /^\s*\/infra(?:\s|$)/iu.test(s);
// The saved draft always retains its portable /infra @provider selector.
// Only a completed selector disappears from the editable question.
export function infraDraft(text: string): { provider: string; prefix: string; words: string } | null {
  const head = /^\s*\/infra(?:\s|$)/iu.exec(text);
  if (!head) return null;
  const rest = text.slice(head[0].length);
  const selector = /^@([a-z][a-z0-9-]{0,47})(?:\s|$)/iu.exec(rest);
  const prefix = head[0] + (selector && /\s$/u.test(selector[0]) ? selector[0] : '');
  return { provider: selector?.[1]?.toLowerCase() ?? 'kubernetes', prefix, words: rest.replace(/^@\S*(?:\s|$)/u, '') };
}

export function selectGuide(text: string, provider: string): string {
  const parsed = infraDraft(text);
  return parsed ? INFRA_COMMAND + ' @' + provider + ' ' + parsed.words : text;
}

export const INFRA_ROW: CommandRow = {
  key: 'chat:' + INFRA_ID, kind: 'card', group: 'make', groupTitle: 'Create', command: INFRA_COMMAND,
  title: 'Set up infrastructure', line: 'Ask a helper for a read-only plan.',
  card: INFRA_ID, option: null, depth: null, launchId: INFRA_ID,
};
export const INFRA_TASK: LibraryRow = {
  key: INFRA_ROW.key, title: INFRA_ROW.title, summary: INFRA_ROW.line, group: INFRA_ROW.groupTitle,
  command: INFRA_COMMAND, outcome: 'A plan for your environment.',
  needs: ['A goal for your environment'],
  checks: ['Check the target and its controller', 'Review changes before setup'],
  changes: 'Planning is read-only. Setup is a separate step for an administrator.', definition: null,
};

const accessReason: Record<ClusterSetupOptions['access'], string> = {
  ready: '',
  admin: 'Ask a Studio administrator to check this computer. You can still plan in chat.',
  configuration: 'No trusted Kubernetes configuration was found. Start a local cluster with Kubernetes enabled, then refresh. An administrator can also configure a trusted file when starting Studio.',
  unavailable: 'Studio needs a local engine and a workspace profile before it can check Kubernetes.',
  host: 'This profile runs helpers on the host. Cluster setup is available for container-based helpers.',
  scratch: 'A recording session cannot change this computer. Use the original Studio window.',
  profile: 'This profile already has a worker configuration. Check its status or use a separate profile to connect a different runtime.',
};
export function accessWords(value: ClusterSetupOptions['access']): string {
  return accessReason[value] || '';
}

export function unavailableReason(check: ClusterInspection, mode: ClusterSetupMode): string | null {
  if (check.reasons.includes('not_local')) return 'This address is outside the supported desktop runtime. Use a local HTTPS context, or choose a guide to plan a hosted environment.';
  if (check.allowedModes.includes(mode)) return null;
  if (check.scopedCredential.present) return 'This profile already has a credential. Check its status in Nerve Center. Setup will not replace it.';
  if (check.namespace.state === 'foreign' || check.reasons.some((s) => s === 'object_foreign' || s === 'namespace_foreign')) {
    return 'A resource belongs to another profile. Choose a separate context. Studio will leave that resource alone.';
  }
  if (check.singleNode === false) return 'Studio currently needs a single-node local cluster with a shared image store. Choose another context or plan in chat.';
  if (check.allowedModes.includes('existing')) return 'A compatible controller is already running. Choose Connect an existing runtime to keep it.';
  if (check.allowedModes.includes('new')) return 'No controller was found. Choose Set up a new runtime to review the installation.';
  if (check.controller.state === 'incompatible') return 'The controller does not match the required version. Ask its administrator to check it before continuing.';
  return 'Studio could not verify ownership, node count or controller readiness. Ask an administrator to check the context.';
}

/** Hand the helper a bounded factual summary only. No names, endpoints, credentials, raw errors or access paths. */
export function guidanceBrief(guide: CapabilityGuide, mode: ClusterSetupMode, check: ClusterInspection | null): string {
  const goal = mode === 'new' ? 'set up a new runtime' : 'connect an existing runtime';
  const known = check ? ' The local check found the controller ' + check.controller.state + ' and the profile namespace ' + check.namespace.state
    + '. Single node ' + (check.singleNode === null ? 'unknown' : check.singleNode ? 'yes' : 'no') + '.' : '';
  return '/infra @' + guide.provider + ' Help me ' + goal + '.' + known
    + ' What do I need, what should I verify first and which changes require approval? Plan only.';
}
