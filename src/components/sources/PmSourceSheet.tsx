import { useEffect, useId, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { ApiError, isGhCliRefusal } from '../../api/errors.js';
import { mcpApi } from '../../api/mcp.js';
import { sourcesApi, type McpPreviewResponse, type McpServer, type McpServerConfigBody } from '../../api/sources.js';
import type { McpGhCliState, McpSignInState, McpSignInStatus } from '../../api/mcp-wire.js';
import { agentAccessOf, type SourceAgentAccess } from '../../api/sourceAgents.js';
import {
  sourceTrackersOf,
  systemName,
  trackerLinksListOf,
  trackerRefusal,
  trackersApi,
  trackerTitle,
  type PmSystem,
  type SourceTracker,
  type TrackerLink,
} from '../../api/trackers.js';
import { useProjectsStore } from '../../store/projects.js';
import { useModalEscape } from '../Modal.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { TrackerBadge } from '../trackers/TrackerParts.js';
import { AgentAccess } from './AgentAccess.js';
import { PublishReady } from './PublishReady.js';
import { SecretField, type SecretHandle } from './SecretField.js';
import { elsewhereWords, ghCliLoginOf, ghCliRef, refusalWords, rekeyFailure, rekeyPending, rekeySource, secretRefKind, secretShapeProblem, takeRekeyOutcome, tellPagesWhenSettled } from './rekey.js';
import { keychainRef, NAME_RE } from './sourceModel.js';
import { useDialogFocus } from './useDialogFocus.js';

/**
 * THE PROJECT-MANAGEMENT SOURCE SHEETS: "Add Jira", "Add GitHub Issues" (DES-PM-001 §2, §3.1; mockup screens 1a/1b) and
 * "Add Azure DevOps" (wicked-crew#2011 A2: Microsoft's own server, started by crew over stdio for one organization).
 *
 * COORD DEFAULT (2026-11-04): DES-PM-001 has registration on the generated A2UI connection surface (DES-GENUI-001),
 * which is not built yet. These two sheets are hand-built from studio's own parts so PM-1 ships; the generated surface
 * replaces them in a later wave (the same preview and save, the same switches).
 *
 * What it does: the vendor's own MCP server and a token, kept in the keychain (the token is typed once into an
 * uncontrolled field, sent only with the preview, and never shown again); the advice on restricting the token; Test,
 * which connects and lists the tools crew found, each reviewed for agents ("Reviewed": bound to the linked trackers;
 * "Not for agents": crew can't bind it; "Asks you": a write, asked where it is used: a plan's issues in the job's Publish
 * the plan block, a comment or a move at the deliver gate);
 * Save, which registers exactly what the test saw; then Test connection on the saved source, which shows the sites or
 * repositories the token reaches (a live read, no issue read); and the Agents switches.
 */
export type PmSheetSystem = 'jira' | 'github' | 'ado' | 'gitlab';
export type PmSheetTarget = { mode: 'new'; system: PmSheetSystem } | { mode: 'saved'; server: McpServer };

/** The server field's first value: the vendor's URL, or (Azure DevOps) the organization, which the person types. */
const SERVERS: Record<PmSheetSystem, string> = {
  jira: 'https://mcp.atlassian.com/v2/mcp',
  github: 'https://api.githubcopilot.com/mcp/',
  ado: '',
  gitlab: 'gitlab.com',
};
/** The name a new sheet suggests. */
const NAMES: Record<PmSheetSystem, string> = { jira: 'jira', github: 'github', ado: 'azure-devops', gitlab: 'gitlab' };

/**
 * (wicked-crew#2011 A2) Azure DevOps: Microsoft's MCP server at the version crew's ado profile was built against, with
 * the three domains it binds (core for the project picker, work-items, search). crew reads the organization from these
 * arguments (the launch proof), so it is the one place the organization is named.
 */
const ADO_PACKAGE = '@azure-devops/mcp@2.11.1';
const ADO_ORG = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$/;

/** The organization typed (its name, or the https://dev.azure.com/<organization> address), or `null` when it is not one. */
export function adoOrgOf(typed: string): string | null {
  const t = typed.trim();
  const m = /^https:\/\/dev\.azure\.com\/([^/\s]+)\/?$/i.exec(t);
  const org = m !== null ? m[1]! : t;
  return ADO_ORG.test(org) ? org : null;
}

/**
 * GitLab: crew's own GitLab server, which reads through glab's sign-in on the computer crew runs on (one GitLab
 * connection, the one delivery uses; no token is typed or kept). crew answers the reserved command itself and reads the
 * host from `--hostname` (the launch proof).
 */
const GITLAB_COMMAND = 'wicked-crew-gitlab';
const GITLAB_HOST = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** The GitLab host typed (a host name, or its https:// address), lower-case, or `null` when it is not one. */
export function gitlabHostOf(typed: string): string | null {
  const t = typed.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  return t.length <= 253 && GITLAB_HOST.test(t) ? t : null;
}

/**
 * (crew#2083) The instance's own token prefix, as crew takes it (profiles/gitlab.ts `TOKEN_PREFIX`): set only when a
 * self-managed GitLab's administrator replaced `glpat-`; crew then refuses and masks tokens starting with it too.
 */
const GITLAB_TOKEN_PREFIX = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,19}$/;

/** A saved GitLab source's host and token prefix, read from its start as crew reads it (profiles/gitlab.ts
 *  `gitlabGlabEntry`: `--hostname <host>`, then optionally `--token-prefix <prefix>`), or `null`. */
export function gitlabLaunchOf(command: unknown, args: unknown): { host: string; tokenPrefix: string | null } | null {
  if (command !== GITLAB_COMMAND || !Array.isArray(args) || args[0] !== '--hostname' || typeof args[1] !== 'string' || args[1].length > 253 || !GITLAB_HOST.test(args[1])) return null;
  if (args.length === 2) return { host: args[1], tokenPrefix: null };
  return args.length === 4 && args[2] === '--token-prefix' && typeof args[3] === 'string' && GITLAB_TOKEN_PREFIX.test(args[3]) ? { host: args[1], tokenPrefix: args[3] } : null;
}

/**
 * A saved Azure DevOps source's organization, read from its start as crew reads it (profiles/ado.ts adoLaunchOrg): the
 * first argument of the package's own bin (`mcp-server-azuredevops`), else the argument after `@azure-devops/mcp[@v]`.
 */
export function adoOrgOfLaunch(command: unknown, args: unknown): string | null {
  if (!Array.isArray(args)) return null;
  const pkg = args.findIndex((a) => typeof a === 'string' && /^@azure-devops\/mcp(?:@[0-9A-Za-z.+-]{1,40})?$/.test(a));
  const org = typeof command === 'string' && /(?:^|[/\\])mcp-server-azuredevops(?:\.cmd)?$/.test(command) ? args[0] : pkg === -1 ? undefined : args[pkg + 1];
  return typeof org === 'string' && ADO_ORG.test(org) ? org : null;
}

/** What crew found for one tool, as the review list says it. */
export interface ToolReview {
  name: string;
  kind: 'issues' | 'account' | 'reads' | 'writes';
  verdict: 'reviewed' | 'not_for_agents' | 'asks' | 'review_again' | 'unknown';
  note: string;
  /** A saved write tool: whether a person granted it (`McpTool.enabled`), at the save or on the saved sheet; `null`:
   *  crew's answer to a grant or revoke on this sheet was lost, so it is not known until the list is read again. */
  granted?: boolean | null;
  /**
   * A saved write tool: the subject a grant or revoke names (`PATCH /mcp/tools/:subject`), the saved schema a grant
   * names (`null`: none saved), and why it cannot be granted now (`null`: it can): crew no longer has it as saved
   * (`status` not `registered`), or the server's schema is not the saved one. A revoke is always possible.
   */
  grantRef?: { subject: string; schemaHash: string | null; stale: null | 'not_registered' | 'changed' };
}

/** (studio#1544) Why a saved write cannot be granted now (`ToolReview.grantRef.stale`). */
const STALE_WORDS: Record<'not_registered' | 'changed', string> = {
  not_registered: 'the server no longer offers it as it was saved.',
  changed: 'it changed on the server since it was saved.',
};

/** The binding notes the mockup names for the tools crew binds (DES-PM-001 §3.1); others get the general line. */
const BOUND_NOTES: Record<string, string> = {
  searchJiraIssuesUsingJql: 'crew sets the site (cloudId) and adds your linked projects to the JQL; it keeps items whose key is linked, and recounts the totals.',
  getJiraIssue: 'The issue key’s project must be linked.',
  listJiraIssueComments: 'The issue key’s project must be linked. Comments limited to a role or group, and internal notes, are left out.',
  atlassianUserInfo: 'Account details: the token owner’s account id, nothing else.',
  getAccessibleAtlassianResources: 'Account details: only the sites of the trackers you link.',
  list_issues: 'The repository (owner/repo) must be linked.',
  issue_read: 'The repository must be linked.',
  search_issues: 'crew adds repo: for the linked repositories; foreign items are dropped and the total recounted.',
  wit_work_item: 'Reads one work item (its comments only after it): its project must be linked, and the organization is the one crew started the server for.',
  search_workitem: 'crew limits the search to your linked projects; items of any other project are dropped.',
};
const UNBOUND_NOTES: Record<string, string> = {
  getVisibleJiraProjects: 'No project argument: it lists the whole site.',
  // An older crew holds no binding for it: then it is not the agents'.
  getAccessibleAtlassianResources: 'It lists every site the token reaches.',
  search_repositories: 'No repository argument: it lists everything the token sees.',
};

/**
 * One tool's review, from crew's own answer: its class and its binding (`binding` on a saved tool is
 * `{policy, schemaHash, inForce} | null`, on a preview tool `{policy} | null`). A write always asks; a read is for agents
 * only while crew holds a binding for it (and, saved, while that binding is in force).
 */
/** A note for a tool crew names, looked up by the tool's OWN key only (a hostile name like `__proto__` finds nothing). */
const noteFor = (notes: Record<string, string>, name: string): string | undefined => (Object.hasOwn(notes, name) ? notes[name] : undefined);
const CLASSES: ReadonlySet<string> = new Set(['read', 'write', 'destructive']);

/**
 * (studio#1552) The write each system's product publish sends (crew's PM profile `write.tool`): the job's "Publish the
 * plan" block asks for it ("Create N issues"), never the deliver gate. GitHub's is also its move (`transition`).
 */
const PUBLISH_TOOLS: Partial<Record<PmSheetSystem, string>> = { jira: 'createJiraIssue', github: 'issue_write' };

/** Where a write is asked for: the job's Publish block, the deliver gate, or (GitHub's `issue_write`) both. */
export type WriteAsk = 'publish' | 'both' | 'deliver';
export function writeAskOf(system: PmSheetSystem | undefined, name: string): WriteAsk {
  if (system === undefined || PUBLISH_TOOLS[system] !== name) return 'deliver';
  return system === 'github' ? 'both' : 'publish';
}
const WRITE_NOTES: Record<WriteAsk, string> = {
  publish: 'A write: crew sends it only when you publish a finished plan, from the job’s “Publish the plan” block (Create N issues).',
  both: 'A write: crew sends it when you publish a finished plan, from the job’s “Publish the plan” block (Create N issues), and for a helper’s move, which the deliver gate asks you about.',
  deliver: 'A write: it happens only through an action the deliver gate asks you about.',
};
/** The grant checkbox's words on a new source. */
export const GRANT_WORDS: Record<WriteAsk, string> = {
  publish: 'Grant it: a finished plan’s job can then ask you to create its issues, in its “Publish the plan” block. Not granted, nothing can use it.',
  both: 'Grant it: a finished plan’s job can then ask you to create its issues (its “Publish the plan” block), and the deliver gate can ask you to use it for a move. Not granted, nothing can use it.',
  deliver: 'Grant it: the deliver gate may then ask you to use it (a comment, a move). Not granted, no action can use it.',
};
/** A saved source's granted line. */
export const GRANTED_WORDS: Record<WriteAsk, string> = {
  publish: 'Granted: a finished plan’s job asks you before it creates issues, in its “Publish the plan” block.',
  both: 'Granted: a finished plan’s job asks you in its “Publish the plan” block, and the deliver gate asks before a move.',
  deliver: 'Granted: the deliver gate may ask you to use it.',
};

export function toolReview(tool: { name: string; class: string; binding?: unknown }, saved = false, system?: PmSheetSystem): ToolReview {
  // A class this studio can't read claims nothing either way.
  if (!CLASSES.has(tool.class)) return { name: tool.name, kind: 'reads', verdict: 'unknown', note: 'crew named a kind of tool this studio can’t read, so it claims nothing about it.' };
  if (tool.class === 'write' || tool.class === 'destructive') {
    const { enabled, subject, schemaHash, observedSchemaHash, status } = tool as { enabled?: unknown; subject?: unknown; schemaHash?: unknown; observedSchemaHash?: unknown; status?: unknown };
    return {
      name: tool.name, kind: 'writes', verdict: 'asks', note: WRITE_NOTES[writeAskOf(system, tool.name)],
      ...(saved && typeof enabled === 'boolean' ? { granted: enabled } : {}),
      ...(saved && typeof subject === 'string' && subject !== '' ? {
        grantRef: {
          subject,
          schemaHash: typeof schemaHash === 'string' && schemaHash !== '' ? schemaHash : null,
          stale: status !== 'registered' ? 'not_registered' as const : typeof schemaHash !== 'string' || schemaHash === '' || observedSchemaHash !== schemaHash ? 'changed' as const : null,
        },
      } : {}),
    };
  }
  const b = tool.binding;
  if (b === null) return { name: tool.name, kind: 'reads', verdict: 'not_for_agents', note: noteFor(UNBOUND_NOTES, tool.name) ?? 'crew can’t limit it to the trackers you link, so no helper gets it.' };
  // A binding studio can't read whole, or none sent at all, claims nothing either way.
  const unknown: ToolReview = { name: tool.name, kind: 'reads', verdict: 'unknown', note: 'crew’s review of this tool could not be read, so studio claims nothing about it.' };
  if (typeof b !== 'object' || typeof (b as { policy?: unknown }).policy !== 'string') return unknown;
  const inForce = (b as { inForce?: unknown }).inForce;
  if (saved && inForce === false) {
    return { name: tool.name, kind: 'issues', verdict: 'review_again', note: 'Its schema or crew’s binding changed since it was reviewed: helpers can’t use it until you save this source again.' };
  }
  // A saved tool is reviewed only while its binding is in force.
  if (saved && inForce !== true) return unknown;
  return { name: tool.name, kind: ACCOUNT_TOOLS.has(tool.name) ? 'account' : 'issues', verdict: 'reviewed', note: noteFor(BOUND_NOTES, tool.name) ?? 'Bound to the trackers you link: crew names the site and project, and drops anything else from an answer.' };
}

/** The account-metadata tools crew binds (no issue rows): labelled `account` rather than `issues`. */
const ACCOUNT_TOOLS: ReadonlySet<string> = new Set(['atlassianUserInfo', 'getAccessibleAtlassianResources']);

/** One group of the tool list: a one-line reason, then its tools (each with its own row, or as a list of names). */
export interface ToolGroup {
  key: 'agents' | 'writes' | 'again' | 'unscoped' | 'confluence' | 'graph' | 'product' | 'code';
  title: string;
  reason: string;
  /** Each tool gets its own row (its note, a write's grant); otherwise the group lists the names only. */
  rows: boolean;
  tools: ToolReview[];
}

/** Atlassian's generic tools: they run any operation, on any project, so no binding can limit them. */
const GENERIC: ReadonlySet<string> = new Set(['discover', 'search', 'fetch', 'execute', 'executeRead', 'executeWrite', 'executeDestructive']);

/**
 * The tool list in groups, each with the one line that says why (instead of one long "Not for agents" list). A tool
 * crew binds is always the agents'; the rest are grouped by why no agent gets them. Tools of another product are
 * "not part of trackers" whatever their kind (a Confluence write is not a tracker write the deliver gate offers).
 */
export function toolGroupsOf(system: PmSheetSystem, reviews: readonly ToolReview[]): ToolGroup[] {
  const where = system === 'jira' ? 'Jira projects' : system === 'ado' ? 'Azure DevOps projects' : system === 'gitlab' ? 'GitLab projects' : 'repositories';
  const groups: ToolGroup[] = [
    { key: 'agents', title: 'Helpers can use', reason: `Limited to the ${where} you link: crew names the ${scopeWords(system)}, and drops anything else from an answer.`, rows: true, tools: [] },
    // Azure DevOps: no card can ask for a write yet, so they are listed by name, with no "Asks you" row and no grant.
    { key: 'writes', title: 'Writes', reason: system === 'ado' ? NO_ADO_WRITES : PUBLISH_TOOLS[system] !== undefined ? 'You confirm each one where it is asked: a plan’s issues in its job’s “Publish the plan” block, a comment or a move at the deliver gate. A helper never sends one itself.' : 'You confirm each one at the deliver gate: a helper never sends one itself.', rows: system !== 'ado', tools: [] },
    { key: 'again', title: 'Check again', reason: 'Its review changed since the save, or could not be read, so no helper gets it for now: save this source again.', rows: false, tools: [] },
    { key: 'unscoped', title: 'Not for helpers', reason: `Can’t be limited to your linked ${where}.`, rows: false, tools: [] },
    { key: 'confluence', title: 'Not for helpers', reason: 'Not part of trackers (Confluence).', rows: false, tools: [] },
    { key: 'graph', title: 'Not for helpers', reason: 'Not part of trackers (Teamwork Graph, people and Loom).', rows: false, tools: [] },
    { key: 'product', title: 'Not for helpers', reason: 'Not part of trackers (other Atlassian products).', rows: false, tools: [] },
    { key: 'code', title: 'Not for helpers', reason: system === 'ado' ? 'Not part of trackers (code and wiki search).' : 'Not part of trackers (code, pull requests and the rest of GitHub).', rows: false, tools: [] },
  ];
  const put = (k: ToolGroup['key'], t: ToolReview): void => { groups.find((g) => g.key === k)!.tools.push(t); };
  // crew's review state first (bound, changed, unreadable); then a tool of another product or a generic one, whatever its
  // kind; then the tracker's writes; the rest can't be limited. A name only says WHY a tool is not the agents'.
  for (const t of reviews) {
    if (t.verdict === 'reviewed') put('agents', t);
    else if (t.verdict === 'review_again' || t.verdict === 'unknown') put('again', t);
    else if (system === 'jira' && /confluence/i.test(t.name)) put('confluence', t);
    else if (system === 'jira' && /graph|loom|people|collaborators|workactivity|workportfolio/i.test(t.name)) put('graph', t);
    else if (system === 'jira' && /compass|bitbucket/i.test(t.name)) put('product', t);
    else if (system === 'jira' && GENERIC.has(t.name)) put('unscoped', t);
    else if (system === 'github' && !/issue/i.test(t.name) && t.name !== 'get_me' && t.name !== 'search_repositories') put('code', t);
    else if (system === 'ado' && (t.name === 'search_code' || t.name === 'search_wiki')) put('code', t);
    else if (t.verdict === 'asks') put('writes', t);
    else put('unscoped', t);
  }
  return groups.filter((g) => g.tools.length > 0);
}

/** What crew names in each call it limits: the argument a bound tool must carry. */
const scopeWords = (system: PmSheetSystem): string => (system === 'jira' ? 'site and project' : system === 'ado' ? 'organization and project' : system === 'gitlab' ? 'project' : 'repository');
/** What a sheet can reach on each system, in the Test lines. */
const reachWords = (system: PmSheetSystem): string => (system === 'jira' ? 'sites' : system === 'ado' || system === 'gitlab' ? 'projects' : 'repositories');
/**
 * (wicked-crew#2011 A2) crew's ado profile names no signed-in account (the server has no "me" tool), so crew refuses
 * every comment or transition card on it (409 `pm_writes_unavailable`): a grant would promise a write nothing can ask for.
 */
const NO_ADO_WRITES = 'crew offers no comment or move on Azure DevOps yet, so neither a helper nor a delivery card uses these.';

/** What the sheet may say about the saved source when its test failed: no more than crew's answer supports. */
export function savedWords(crew: { code: string | null; cause: string | null } | null, refKind: 'own' | 'env' | 'other' | 'gh' | 'glab' | 'signin' | 'none' = 'own'): string {
  if (crew?.code === 'source_not_found') return 'crew no longer has this source: it was removed since this page was read.';
  // A signed-in source has no token to type: its credential is replaced by signing in again.
  if (refKind === 'signin') {
    return crew?.cause === 'secret_missing' ? 'The source is saved, but crew has no sign-in for it: sign in again above.'
      : 'The source is saved. This test, which reads what the sign-in reaches, failed: if the sign-in expired or was revoked, sign in again above; nothing else changed.';
  }
  if (refKind === 'glab') return 'The source is saved. This test failed: crew reads GitLab through glab’s sign-in, so check that glab is signed in where crew runs; nothing else changed.';
  if (refKind === 'gh') return 'The source is saved. This test failed: crew reads its login from the GitHub CLI, so check that gh is signed in where crew runs; nothing else changed.';
  if (crew?.cause === 'secret_missing') {
    return refKind === 'env' || refKind === 'other' ? `The source is saved, but crew can’t read its token. ${elsewhereWords(refKind, 'token')}`
      : 'The source is saved, but crew can’t read its token: type it again above and choose Save token.';
  }
  return 'The source is saved. This test, which reads what the token reaches, failed; nothing else changed.';
}

/** crew's code and cause, each shown only when it is a code word, once when they are the same. */
export function codeWords(crew: { code: string | null; cause: string | null }): string | null {
  const parts = [crew.code, crew.cause].filter((x, i, a): x is string => x !== null && a.indexOf(x) === i);
  return parts.length === 0 ? null : parts.join(': ');
}

/** crew's own words for a refused read of what a saved source reaches: its sentence, its code and the cause it names. */
export function reachFailureOf(e: unknown): { said: string; code: string | null; cause: string | null } | null {
  if (!(e instanceof ApiError)) return null;
  const b = e.body as { error?: unknown; code?: unknown; cause?: unknown } | undefined;
  const whole = typeof b?.error === 'string' && b.error.trim() !== '' ? b.error.trim() : null;
  const said = whole === null ? null : whole.length <= 1_200 ? whole : `${whole.slice(0, 1_200)}… (cut at 1200 characters)`;
  if (said === null) return null;
  const tok = (v: unknown): string | null => (typeof v === 'string' && /^[a-z][a-z0-9_]{1,63}$/.test(v) ? v : null);
  return { said, code: tok(b?.code), cause: tok(b?.cause) };
}

/** Every tool crew listed, reviewed, or `null` when the list is not crew's whole list (one unreadable entry included). */
export function toolReviewsOf(tools: unknown, saved: boolean, system?: PmSheetSystem): ToolReview[] | null {
  if (!Array.isArray(tools)) return null;
  const out: ToolReview[] = [];
  for (const t of tools as unknown[]) {
    if (typeof t !== 'object' || t === null || typeof (t as { name?: unknown }).name !== 'string' || typeof (t as { class?: unknown }).class !== 'string') return null;
    out.push(toolReview(t as { name: string; class: string; binding?: unknown }, saved, system));
  }
  return out;
}

const VERDICT_WORDS: Record<ToolReview['verdict'], string> = { reviewed: 'Reviewed', not_for_agents: 'Not for helpers', asks: 'Asks you', review_again: 'Review again', unknown: 'Not known' };
const VERDICT_TONE: Record<ToolReview['verdict'], string> = { reviewed: 'ok', not_for_agents: 'warn', asks: 'gate', review_again: 'warn', unknown: 'muted' };

/** The Basic credential Atlassian's server takes for an API token: base64 of `email:token` (UTF-8). */
export function jiraBasic(email: string, token: string): string {
  const bytes = new TextEncoder().encode(`${email}:${token}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * The registration crew previews: the vendor's MCP server over HTTP, marked as a PM system, its token as a header. Azure
 * DevOps: Microsoft's server started by crew over stdio for the organization (`url` holds what was typed), its PAT in
 * the environment variable the server's `-a pat` mode reads, sent as `<user>:<PAT>` in base64 (`encode: 'basic-user'`,
 * crew A1): the person pastes the PAT itself.
 */
export function pmConfigBody(system: PmSheetSystem, name: string, url: string, hasSecret: boolean, ghLogin: string | null = null, signIn = false, tokenPrefix = ''): McpServerConfigBody {
  const n = name.trim();
  if (system === 'gitlab') {
    const prefix = tokenPrefix.trim();
    return { name: n, kind: 'mcp-stdio', command: GITLAB_COMMAND, args: ['--hostname', gitlabHostOf(url) ?? url.trim(), ...(prefix === '' ? [] : ['--token-prefix', prefix])], auth: null, pm: { system } } as McpServerConfigBody;
  }
  if (system === 'ado') {
    return {
      name: n,
      kind: 'mcp-stdio',
      command: 'npx',
      args: ['-y', ADO_PACKAGE, adoOrgOf(url) ?? url.trim(), '-a', 'pat', '-d', 'core', 'work-items', 'search'],
      auth: hasSecret ? { ref: keychainRef(n), env: 'PERSONAL_ACCESS_TOKEN', encode: 'basic-user' } : null,
      pm: { system },
    };
  }
  // The GitHub CLI option: the same header and prefix as a typed token, the ref naming the login crew reads from gh at use
  // (and no secret rides the preview).
  const ref = system === 'github' && ghLogin !== null ? ghCliRef(ghLogin) : hasSecret || signIn ? keychainRef(n) : null;
  return {
    name: n,
    kind: 'mcp-http',
    url: url.trim(),
    // (wicked-crew DES-MCP-OAUTH) A sign-in: crew keeps it in the source's own keychain entry and sends its access token.
    auth: ref === null ? null : signIn ? { ref, header: 'Authorization', prefix: 'Bearer ', oauth: true } : { ref, header: 'Authorization', prefix: system === 'jira' ? 'Basic ' : 'Bearer ' },
    pm: { system },
  } as McpServerConfigBody;
}

/**
 * How the GitHub sheet offers its credential, from what crew reported about the GitHub CLI (`ghCli` on its server list):
 * `none` (Jira, or an older crew that reports nothing: the token field as ever), `missing` (gh isn't installed where crew
 * runs), `signedOut` (installed, no account), or `ready` (accounts to choose from; `login` is the one chosen by default:
 * the active account when it is listed, else the first).
 */
export type GhSheetMode = { kind: 'none' | 'missing' | 'signedOut' } | { kind: 'ready'; accounts: readonly string[]; login: string };

export function ghSheetMode(system: PmSheetSystem, gh: McpGhCliState | null | undefined): GhSheetMode {
  if (system !== 'github' || gh == null || typeof gh !== 'object') return { kind: 'none' };
  if (gh.available === false) return { kind: 'missing' };
  const accounts = Array.isArray(gh.accounts) ? gh.accounts.filter((a): a is string => typeof a === 'string' && a !== '') : [];
  if (accounts.length === 0) return { kind: 'signedOut' };
  return { kind: 'ready', accounts, login: typeof gh.active === 'string' && accounts.includes(gh.active) ? gh.active : accounts[0]! };
}

/** What Test connection on a saved PM source read: the sites (or the host) its token reaches, and how many projects. */
export type Reach = { tenants: Array<{ tenant: string; label: string; count: number }>; more: boolean };

export function reachOf(trackers: readonly SourceTracker[], next: string | null): Reach {
  const by = new Map<string, { tenant: string; label: string; count: number }>();
  for (const t of trackers) {
    const cur = by.get(t.tenant) ?? { tenant: t.tenant, label: t.tenantLabel ?? t.tenant, count: 0 };
    cur.count += 1;
    by.set(t.tenant, cur);
  }
  return { tenants: [...by.values()], more: next !== null };
}

/** The Test box's lines for a reach, in the mockup's words. */
export function reachLines(system: PmSystem, r: Reach, signedIn = false): string[] {
  // A sign-in reaches what the person's account can see; a token what it was given.
  const who = signedIn ? 'This sign-in' : 'This token';
  // One page was read: with more pages, the counts are a floor ("at least").
  const least = r.more ? 'at least ' : '';
  if (system === 'jira') {
    if (r.tenants.length === 0) return [`${who} reaches no Jira project.`];
    const sites = r.tenants.map((t) => t.label);
    const [first, ...rest] = r.tenants;
    return [
      r.tenants.length === 1 ? `${who} reaches 1 site${r.more ? ' or more' : ''}: ${sites[0]}.` : `${who} reaches ${least}${r.tenants.length} sites: ${sites.join(', ')}. Each tracker you link names its site.`,
      `${r.more ? 'At least ' : ''}${first!.count} project${first!.count === 1 ? '' : 's'} visible on ${first!.label}${rest.map((t) => `, ${t.count} on ${t.label}`).join('')}.`,
    ];
  }
  const n = r.tenants.reduce((a, t) => a + t.count, 0);
  if (system === 'gitlab') {
    if (n === 0) return ['glab’s sign-in reaches no GitLab project.'];
    return [`glab’s sign-in reaches ${least}${n} project${n === 1 ? '' : 's'}${r.tenants.length === 1 ? ` on ${r.tenants[0]!.label}` : ''}.`];
  }
  if (system === 'ado') {
    // One organization per source (crew starts the server for it); a reach naming more is said whole.
    if (n === 0) return [`${who} reaches no Azure DevOps project.`];
    return [`${who} reaches ${least}${n} project${n === 1 ? '' : 's'} in ${r.tenants.map((t) => t.label).join(', ')}.`];
  }
  return [n === 0 ? `${who} reaches no repository.` : `${who} reaches ${least}${n} repositor${n === 1 ? 'y' : 'ies'}${r.tenants.length === 1 ? ` on ${r.tenants[0]!.label}` : ''}.`];
}

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A browser sign-in the sheet started: `opening` until crew answers its page; `used` once a test took it. */
export type SheetSignIn = { id: string | null; status: 'opening' | McpSignInStatus | 'used'; words?: string; authorizeUrl?: string; host?: string; blocked?: boolean };

const SIGNIN_POLL_MS = 1500;
/** Polls that fail in a row before the sheet stops waiting: one lost answer does not end a sign-in. */
const SIGNIN_POLL_MISSES = 3;

const SIGNIN_STATES: readonly McpSignInStatus[] = ['pending', 'signed-in', 'failed', 'expired'];
/** crew's answer to a sign-in's state, when this studio can read it: a known status, and words only as text. */
export function signInStateOf(raw: unknown): McpSignInState | null {
  const o = raw as { status?: unknown; host?: unknown; words?: unknown } | null;
  if (typeof o !== 'object' || o === null || !SIGNIN_STATES.includes(o.status as McpSignInStatus)) return null;
  return { status: o.status as McpSignInStatus, host: typeof o.host === 'string' ? o.host : '', ...(typeof o.words === 'string' ? { words: o.words } : {}) };
}
const UNREADABLE_SIGNIN = 'crew answered the sign-in in a form this studio can’t read: update studio or crew, then sign in again.';

/** crew's sign-in page, when studio may open it: https, or http on a loopback host. Anything else is not opened or linked. */
export function safeAuthorizeUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || (x.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname)) ? u : null;
  } catch {
    return null;
  }
}

/** Whether a saved source's credential is a sign-in (crew's `auth.oauth`). */
export function savedSignIn(server: unknown): boolean {
  const auth = (server as { auth?: { oauth?: unknown } | null } | null)?.auth;
  return auth != null && auth.oauth === true;
}

/** What the sign-in line says now. `held`: a new source holds the test's result (a test that failed, or whose name or server changed since, holds none). `kept`: crew holds a sign-in for the saved source. */
export function signInWords(s: SheetSignIn | null, saved: boolean, held = true, kept = true): string {
  if (s === null) return saved ? (kept ? 'Your browser opens Atlassian’s sign-in. The new sign-in replaces the one crew keeps.' : 'Your browser opens Atlassian’s sign-in. crew keeps the new sign-in in your keychain.') : 'Your browser opens Atlassian’s sign-in. crew keeps the sign-in in your keychain and renews it: no token is typed.';
  switch (s.status) {
    case 'opening': return 'Opening Atlassian’s sign-in…';
    case 'pending': return s.blocked === true
      ? 'The browser held the new window. Open Atlassian’s sign-in page with the link below, finish signing in there, then come back here. This waits up to 10 minutes.'
      : 'Finish signing in on Atlassian’s page, then come back here. This waits up to 10 minutes. Closed that page? The link below opens it again.';
    case 'signed-in': return saved ? 'Signed in. crew is saving it.' : `Signed in to ${s.host ?? 'Atlassian'}. crew is testing the connection.`;
    case 'used': return saved ? 'Signed in again. crew keeps the new sign-in in your keychain.'
      : held ? 'Signed in. The test used this sign-in: Save keeps it. To test again, sign in again.'
        : 'The test used this sign-in, and there is no result to save. Sign in again to test again.';
    case 'expired': return 'The sign-in took over 10 minutes. Sign in again.';
    default: {
      const w = typeof s.words === 'string' ? s.words.trim() : undefined;
      return w !== undefined && w !== '' ? w : saved ? 'Atlassian did not sign you in. Sign in again.' : 'Atlassian did not sign you in. Sign in again, or use an API token instead.';
    }
  }
}

/** A preview studio can hold and save from: crew's hash, and a tool list it can read whole. */
export function previewReadable(p: unknown): p is McpPreviewResponse {
  const o = p as { previewHash?: unknown; tools?: unknown } | null;
  return typeof o === 'object' && o !== null && typeof o.previewHash === 'string' && o.previewHash !== '' && toolReviewsOf(o.tools, false) !== null;
}

/** " to atlassian-mcp-server 2.0.3" when crew named the server whole, else nothing. */
function serverInfoWords(p: McpPreviewResponse): string {
  const i = (p as { serverInfo?: unknown }).serverInfo as { name?: unknown; version?: unknown } | null | undefined;
  return typeof i === 'object' && i !== null && typeof i.name === 'string' && typeof i.version === 'string' ? ` to ${i.name} ${i.version}` : '';
}
const codeOf = (e: unknown): string | null => {
  const c = e instanceof ApiError ? (e.body as { code?: unknown } | undefined)?.code : undefined;
  return typeof c === 'string' ? c : null;
};

export function PmSourceSheet({ target, existing, servers, listReads, ghCli, agentsUnverified, onReread, onTool, onSaved, onRekeyed, onSignedOut, onAgents, onClose, navigate }: {
  target: PmSheetTarget;
  existing: readonly string[];
  /** The page's latest read of the registry: a sheet opened as new follows its saved source there. */
  servers?: readonly McpServer[];
  /** (studio#1544) The start number of the page's latest read of crew's list that landed (`onReread` returns the number of
   *  the read it starts): a lost grant answer is not known until a read started after the loss lands. */
  listReads?: number;
  /** (studio#1544) crew's answer to a grant or revoke on this sheet, for the page's list: the source's name and the tool. */
  onTool?: (name: string, tool: McpServer['tools'][number]) => void;
  /** What crew's latest list said about the GitHub CLI (`ghCli`); absent from an older crew, which keeps the token field. */
  ghCli?: McpGhCliState | null;
  agentsUnverified?: ReadonlySet<string>;
  /** Reads crew's list again; a page returns the read's start number (see `listReads`). */
  onReread?: () => number | void;
  onSaved: (server: McpServer) => void;
  /**
   * crew wrote the source's token again (its `authState` is `set`): nothing else about the source changed. A page that
   * passes `servers` merges it there too, since the sheet shows the page's record before its own.
   */
  onRekeyed?: (name: string) => void;
  /** crew deleted the source's sign-in (its `authState` is `missing`); a page that passes `servers` merges it there too. */
  onSignedOut?: (name: string) => void;
  onAgents?: (name: string, agents: SourceAgentAccess) => void;
  onClose: () => void;
  /** (studio#1552) Opens a job: the link from a granted publish write to a job whose plan is ready to publish. */
  navigate?: Navigate;
}): React.ReactElement {
  const titleId = useId();
  const emailRef = useRef<HTMLInputElement | null>(null);
  /** The sheet is on the page: a write that settles after it closed runs no test here (a reopened sheet reads crew). */
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  /** What the last re-key did, for the status line (a rotation is Set before and after: this is what changes). */
  const [rekeyStatus, setRekeyStatus] = useState('');
  const box = useRef<HTMLDivElement | null>(null);
  useModalEscape(onClose);
  useDialogFocus(box);
  const [saved, setSaved] = useState<McpServer | null>(target.mode === 'saved' ? target.server : null);
  const followed = saved !== null ? servers?.find((s) => s.name === saved.name) ?? null : null;
  // The page's latest read, else this sheet's own record (a saved target starts as it; a re-key or the Agents switches
  // update it).
  const shownServer = followed ?? saved;
  const savedSystem = (shownServer as { pm?: { system?: string } } | null)?.pm?.system;
  const system: PmSheetSystem = target.mode === 'new' ? target.system : savedSystem === 'jira' ? 'jira' : savedSystem === 'ado' ? 'ado' : savedSystem === 'gitlab' ? 'gitlab' : 'github';
  const [name, setName] = useState(target.mode === 'saved' ? target.server.name : NAMES[system]);
  // Azure DevOps and GitLab keep no URL: the field shows the organization crew starts the server for, or the GitLab
  // host from its `--hostname`.
  const [url, setUrl] = useState(target.mode === 'saved' ? (system === 'ado' ? adoOrgOfLaunch(target.server.command, target.server.args) ?? '' : system === 'gitlab' ? gitlabLaunchOf(target.server.command, target.server.args)?.host ?? '' : target.server.url ?? '') : SERVERS[system]);
  const [tokenPrefix, setTokenPrefix] = useState(target.mode === 'saved' && system === 'gitlab' ? gitlabLaunchOf(target.server.command, target.server.args)?.tokenPrefix ?? '' : '');
  const [email, setEmail] = useState('');
  const secret = useRef<SecretHandle | null>(null);
  const [hasSecret, setHasSecret] = useState(false);
  const [secretEdits, setSecretEdits] = useState(0);
  /** What the person chose between the GitHub CLI login and a typed token, and which account: unset follows crew's latest word. */
  const [authPick, setAuthPick] = useState<'gh' | 'token' | null>(null);
  /** Jira, new: a browser sign-in (the default) or, behind "Use an API token instead", the email and token. */
  const [jiraAuth, setJiraAuth] = useState<'signin' | 'token'>('signin');
  const [signin, setSignin] = useState<SheetSignIn | null>(null);
  /** A sign-in is opening or waiting on the person: its name and server are fixed, and nothing else is tested meanwhile. */
  const signingIn = signin?.status === 'opening' || signin?.status === 'pending';
  /** The sign-in this sheet waits on: a newer one, a switch or a close stops the older one's poll. */
  const signGen = useRef(0);
  const [loginPick, setLoginPick] = useState<string | null>(null);
  /** The typed token went with a preview and the field let go of it: it is sent once per test, so a new test needs it typed again. */
  const [tokenSent, setTokenSent] = useState(false);
  /** The write tools the person grants at the save (crew's G1 `enabledWrites`): only a granted write can be asked for at the deliver gate. */
  const [grants, setGrants] = useState<{ key: string; names: ReadonlySet<string> }>({ key: '', names: new Set() });
  const [held, setHeld] = useState<{ key: string; preview: McpPreviewResponse } | null>(null);
  const [busy, setBusy] = useState<null | 'test' | 'save' | 'reach' | 'rekey' | 'grant'>(null);
  /** (studio#1544) The tool subject a grant or revoke is being sent for. */
  const [granting, setGranting] = useState<string | null>(null);
  /**
   * (studio#1544) A grant or revoke whose answer was lost, by tool subject: the start number of the list read begun when
   * it settled. The row is not known until that read, or a later one, lands (`listReads` reaches it); a read that landed
   * while the answer was pending, or one that fails, never clears it. No number (no page to read): not known.
   */
  const [lostAt, setLostAt] = useState<Readonly<Record<string, number>>>({});
  /** A saved source whose token is set: the person opened "Replace token" (a missing token's field is always open). */
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reach, setReach] = useState<{ ok: true; r: Reach; at: string } | { ok: false; words: string; crew?: { said: string; code: string | null; cause: string | null } | null } | null>(null);
  const seq = useRef(0);
  const reachGen = useRef(0);
  const inFlight = useRef(false);
  const projects = useProjectsStore((s) => s.projects);

  const isNew = saved === null && target.mode === 'new';
  useEffect(() => () => { ++signGen.current; }, []);
  // A new GitHub sheet reads crew's list once as it opens, so a gh login done after the page loaded is seen (no polling).
  useEffect(() => {
    if (target.mode === 'new' && target.system === 'github') onReread?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the sheet opens
  }, []);
  // The GitHub CLI option, for a new GitHub source while crew reports an account: an account that vanished from crew's
  // latest word falls back to its default, and no account leaves the token field, so a held preview never outlives either.
  const ghMode = ghSheetMode(system, isNew ? ghCli : null);
  const useGh = ghMode.kind === 'ready' && (authPick ?? 'gh') === 'gh';
  const ghLogin = ghMode.kind === 'ready' && useGh ? (loginPick !== null && ghMode.accounts.includes(loginPick) ? loginPick : ghMode.login) : null;
  // A reread of crew's CLI state that moves the token field into or out of the sign-in choice remounts it empty: the typed
  // token goes with it (as on switchAuth), so Test is never enabled for a token the field no longer holds.
  const tokenInChoice = ghMode.kind === 'ready';
  const tokenInChoiceWas = useRef(tokenInChoice);
  useEffect(() => {
    if (tokenInChoiceWas.current === tokenInChoice) return;
    tokenInChoiceWas.current = tokenInChoice;
    setHasSecret(false);
    setTokenSent(false);
    setSecretEdits((n) => n + 1);
  }, [tokenInChoice]);
  const useSignIn = isNew && system === 'jira' && jiraAuth === 'signin';
  const keyOf = (signinId: string | null): string => JSON.stringify([pmConfigBody(system, name, url, hasSecret || tokenSent, ghLogin, useSignIn, tokenPrefix), system === 'jira' && !useSignIn ? email.trim() : '', secretEdits, signinId]);
  const key = keyOf(useSignIn ? signin?.id ?? null : null);
  const preview = held !== null && held.key === key ? held.preview : null;
  const tokenBlocker = !hasSecret ? (tokenSent ? 'Type the token again to test again: it is sent once per test' : system === 'jira' ? 'API token is needed' : 'Personal access token is needed') : null;
  const signInBlocker = signin?.status === 'signed-in' ? null : signin?.status === 'used' ? 'Sign in again to test again: a test uses its sign-in' : 'Sign in with Atlassian first';
  const blocker = !isNew ? null
    : !NAME_RE.test(name.trim()) ? 'Name: 1-63 of a-z 0-9 _ -, starting with a letter or digit'
      : name.trim() === 'crew' ? '"crew" is the built-in source; choose another name'
        : system === 'gitlab' ? (gitlabHostOf(url) === null ? 'GitLab host: gitlab.com, or your GitLab’s host name'
          : tokenPrefix.trim() !== '' && !GITLAB_TOKEN_PREFIX.test(tokenPrefix.trim()) ? 'Token prefix: 2 to 20 of a-z A-Z 0-9 _ . -, starting with a letter or digit' : null)
        : system === 'ado' ? (adoOrgOf(url) === null ? 'Organization: the name in https://dev.azure.com/<organization>' : tokenBlocker)
          : !/^https:\/\/\S+$/.test(url.trim()) ? 'Server is an https URL'
            : useSignIn ? signInBlocker
              : system === 'jira' && !/^\S+@\S+$/.test(email.trim()) ? 'Account email is needed'
                : ghLogin !== null ? null
                  : tokenBlocker;
  /** Name and server are what a sign-in is started for: it can start once they read right. */
  const signInStartBlocker = !isNew ? null
    : !NAME_RE.test(name.trim()) ? 'Name: 1-63 of a-z 0-9 _ -, starting with a letter or digit'
    : name.trim() === 'crew' ? '"crew" is the built-in source; choose another name'
      : !/^https:\/\/\S+$/.test(url.trim()) ? 'Server is an https URL' : null;

  const test = async (signinId?: string): Promise<void> => {
    // A sign-in that just came back runs the test with its own id (this render's state has not caught up with it yet).
    const sid = signinId ?? (useSignIn && signin?.status === 'signed-in' ? signin.id : null);
    if (signinId === undefined && blocker !== null) return;
    const mine = ++seq.current;
    const asked = useSignIn ? keyOf(sid) : key;
    setBusy('test');
    setError(null);
    setHeld(null);
    // The GitHub CLI option sends no token: only the ref naming the login. GitLab has none: glab's sign-in. A sign-in
    // sends none either: only its id.
    const noToken = ghLogin !== null || system === 'gitlab' || useSignIn;
    const token = noToken ? '' : secret.current?.read() ?? '';
    if (!noToken) {
      // Sent once: the field lets go of the token as it goes (a retest needs it typed again; Save uses this preview).
      secret.current?.clear();
      setHasSecret(false);
      setTokenSent(true);
    }
    try {
      const p = useSignIn
        ? await sourcesApi.preview(pmConfigBody(system, name, url, false, null, true), null, sid ?? undefined)
        : await sourcesApi.preview(pmConfigBody(system, name, url, true, ghLogin, false, tokenPrefix), noToken ? null : system === 'jira' ? jiraBasic(email.trim(), token) : token);
      if (mine !== seq.current) return;
      // Held only when it is crew's whole preview: a hash to save, and every tool readable.
      if (!previewReadable(p)) { setError('crew answered the test in a form this studio can’t read, so nothing can be saved from it: update studio or crew.'); return; }
      setHeld({ key: asked, preview: p });
    } catch (e) {
      if (mine === seq.current) {
        setError(codeOf(e) === 'pm_source_human_only' ? 'Only a person signed in to studio can register a project-management tool. Nothing was saved.' : words(e));
        // crew's word on the GitHub CLI changed under the sheet: read it again (the account list follows).
        if (isGhCliRefusal(codeOf(e)) && codeOf(e) !== 'gh_cli_not_allowed') onReread?.();
      }
    } finally {
      // crew takes a sign-in once, with the test that sends it: Save keeps it, and another test needs a new sign-in.
      if (useSignIn) setSignin((cur) => (cur !== null && cur.id === sid ? { ...cur, status: 'used' } : cur));
      if (mine === seq.current) setBusy(null);
    }
  };

  /**
   * (wicked-crew DES-MCP-OAUTH) Sign in with Atlassian: crew answers Atlassian's own sign-in page, which opens in a new
   * window (opened in the click itself, so no popup blocker holds it; a held one leaves a link). The person signs in
   * there; Atlassian sends the browser back to crew, never to studio, and crew keeps the sign-in. The sheet polls crew
   * until it is back, then a new source tests the connection with it and a saved one takes it in place of the old one.
   */
  const startSignIn = async (): Promise<void> => {
    if (signInStartBlocker !== null || busy !== null) return;
    const mine = ++signGen.current;
    const forSaved = !isNew;
    const sourceName = name.trim();
    const win = window.open('', '_blank');
    /** The window went to the sign-in page: from then on it is the person's, and studio never closes it. */
    let navigated = false;
    setError(null);
    setRekeyStatus('');
    setHeld(null);
    setSignin({ id: null, status: 'opening' });
    const current = (): boolean => mine === signGen.current && alive.current;
    try {
      const r = await sourcesApi.startSignIn(sourceName, url.trim(), system);
      if (!current()) { win?.close(); return; }
      if (typeof r?.id !== 'string' || r.id === '') throw new Error(UNREADABLE_SIGNIN);
      const page = safeAuthorizeUrl(r.authorizeUrl);
      if (page === null) throw new Error('crew answered a sign-in page that is not an https address, so studio did not open it.');
      const host = typeof r.host === 'string' && r.host !== '' ? r.host : 'Atlassian';
      if (win !== null) {
        // The page it opens must not reach back into studio.
        win.opener = null;
        win.location.href = page;
        navigated = true;
      }
      setSignin({ id: r.id, status: 'pending', authorizeUrl: page, host, blocked: win === null });
      let misses = 0;
      for (;;) {
        await new Promise((res) => setTimeout(res, SIGNIN_POLL_MS));
        if (!current()) return;
        let raw: unknown;
        try {
          raw = await sourcesApi.signInState(r.id);
          misses = 0;
        } catch (e) {
          // A lost answer is asked again; crew no longer knowing the sign-in, or a run of failures, ends the wait.
          if (codeOf(e) === 'oauth_signin_unknown' || ++misses >= SIGNIN_POLL_MISSES) throw e;
          continue;
        }
        if (!current()) return;
        const st = signInStateOf(raw);
        if (st === null) throw new Error(UNREADABLE_SIGNIN);
        if (st.status === 'pending') continue;
        setSignin({ id: r.id, status: st.status, host, ...(st.words !== undefined ? { words: st.words } : {}) });
        if (st.status !== 'signed-in') return;
        if (!forSaved) { await test(r.id); return; }
        setBusy('rekey');
        try {
          await tellPagesWhenSettled(sourceName, sourcesApi.signInAgain(sourceName, r.id));
          // crew keeps the new sign-in now: the page's record follows even when this sheet closed or moved on.
          onRekeyed?.(sourceName);
          if (!current()) return;
          setSignin({ id: r.id, status: 'used', host });
          setSaved((cur) => (cur !== null && cur.name === sourceName ? ({ ...cur, authState: 'set' } as McpServer) : cur));
        } finally {
          setBusy((b) => (b === 'rekey' ? null : b));
        }
        await readReach(sourceName);
        return;
      }
    } catch (e) {
      if (!navigated) win?.close();
      if (!current()) return;
      setSignin(null);
      setError(codeOf(e) === 'oauth_human_only' ? 'Only a person signed in to studio can sign in for crew.' : words(e));
    }
  };

  /** Stop waiting on a sign-in (its page was closed, or the person changed their mind): the button starts a new one. */
  const stopSignIn = (): void => {
    ++signGen.current;
    setSignin(null);
  };

  const signOut = async (): Promise<void> => {
    if (shownServer === null || busy !== null) return;
    const sourceName = shownServer.name;
    ++signGen.current;
    setBusy('rekey');
    setError(null);
    setSignin(null);
    setReach(null);
    try {
      const r = await tellPagesWhenSettled(sourceName, sourcesApi.signOut(sourceName));
      setSaved((cur) => (cur !== null && cur.name === sourceName ? ({ ...cur, authState: 'missing' } as McpServer) : cur));
      onSignedOut?.(sourceName);
      setRekeyStatus((r as { revoked?: unknown } | null)?.revoked === true ? 'Signed out. Atlassian revoked the sign-in, and crew deleted it from your keychain.' : 'Signed out. crew deleted the sign-in from your keychain; Atlassian did not confirm it revoked it.');
      onReread?.();
    } catch (e) {
      // Only a refusal (4xx) says the sign-in is still kept: any other failure may hide a sign-out (the page reads crew
      // again as the write settles, tellPagesWhenSettled).
      const refused = e instanceof ApiError && e.status >= 400 && e.status < 500;
      setError(refused ? `Signing out was refused: ${words(e)}. The sign-in is kept.` : `Signing out got no clear answer (${words(e)}), so the sign-in may or may not be deleted: crew is read again.`);
    } finally {
      setBusy(null);
    }
  };

  const switchJiraAuth = (to: 'signin' | 'token'): void => {
    if (to === jiraAuth) return;
    ++signGen.current;
    secret.current?.clear();
    setJiraAuth(to);
    setSignin(null);
    setHasSecret(false);
    setTokenSent(false);
    setSecretEdits((n) => n + 1);
    setError(null);
  };

  const readReach = async (sourceName: string): Promise<void> => {
    const mine = ++reachGen.current;
    setBusy('reach');
    setReach(null);
    try {
      // A token write still out goes first: the test reads what the token crew ends up with.
      // (Only then: with none out, the test starts in this same tick.)
      const out = rekeyPending(sourceName);
      if (out !== null) { await out.catch(() => undefined); if (mine !== reachGen.current) return; }
      const r = sourceTrackersOf(await trackersApi.sourceTrackers(sourceName), sourceName);
      if (mine !== reachGen.current) return;
      setReach(r === null ? { ok: false, words: 'crew’s answer could not be read: update studio or crew.' } : { ok: true, r: reachOf(r.trackers, r.next), at: new Date().toISOString() });
      // crew read the source with its credential while the page says it has none: the page's record is stale, read it again.
      if (r !== null && shownServer !== null && shownServer.name === sourceName && shownServer.authState !== 'set') onReread?.();
    } catch (e) {
      if (mine === reachGen.current) {
        const crew = reachFailureOf(e);
        setReach({ ok: false, words: trackerRefusal(e, 'read'), crew });
        // crew can't read the token: the field to type it again opens, and the page reads crew's state again.
        if (crew?.cause === 'secret_missing') { if (canRekey) setReplacing(true); onReread?.(); }
      }
    } finally {
      if (mine === reachGen.current) setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    if (preview === null || inFlight.current) return;
    inFlight.current = true;
    setBusy('save');
    setError(null);
    try {
      const granted = grants.key === key ? [...grants.names] : [];
      const s = await tellPagesWhenSettled(name.trim(), sourcesApi.save(preview.previewHash, undefined, granted)).catch((e: unknown) => {
        if (codeOf(e) === 'preview_stale' || codeOf(e) === 'preview_required' || isGhCliRefusal(codeOf(e))) setHeld(null);
        if (isGhCliRefusal(codeOf(e)) && codeOf(e) !== 'gh_cli_not_allowed') onReread?.();
        throw e;
      });
      // crew wrote the token to the keychain with the save: the field lets go of it now. A sign-in the test used is the
      // saved source's now: the sheet's sign-in line starts over.
      setSaved(s);
      setSignin(null);
      onSaved(s);
      inFlight.current = false;
      // Save registered the held preview (the field let go of the token when the test sent it). Then: which sites or
      // repositories the saved token reaches, a live read, no issue read.
      await readReach(s.name);
    } catch (e) {
      setError(codeOf(e) === 'pm_source_human_only' || codeOf(e) === 'write_grant_human_only' ? 'Only a person signed in to studio can register a project-management tool or grant its writes. Nothing was saved.' : words(e));
      setBusy(null);
    } finally {
      inFlight.current = false;
    }
  };

  /**
   * RE-KEY a saved source: the token typed again goes to crew's keychain write (`PUT /mcp/servers/:name/secret`), the
   * one request that carries it (Jira's as the same Basic credential the preview sends), and nothing else is sent: the
   * registry row (its links, agent access and tools) stays as it is, and only its `authState` is updated here. Then the
   * field lets go of it, and Test connection reads what the new token reaches. Only a source whose token is its own
   * keychain entry can take one (crew#719).
   */
  const savedAuth = !isNew ? (shownServer?.authState ?? 'none') : null;
  const refKind = secretRefKind(shownServer);
  // A saved Jira source that signs in: its sign-in is replaced by signing in again, never by typing a token.
  const signedInSource = !isNew && system === 'jira' && savedSignIn(shownServer);
  const canRekey = !isNew && savedAuth !== 'none' && refKind === 'own' && !signedInSource;
  const rekeyOpen = canRekey && (savedAuth === 'missing' || replacing);
  const rekeyBlocker = !rekeyOpen ? null
    : system === 'jira' && !/^\S+@\S+$/.test(email.trim()) ? 'Account email is needed'
      : !hasSecret ? (system === 'jira' ? 'Type the API token' : 'Type the personal access token') : null;
  // A write sent by a sheet that closed: this one says how it ended (now, or when it settles), takes a saved token's
  // state into its record and the page's, and reads crew again. While it is out, this sheet writes nothing.
  const savedName = !isNew ? shownServer?.name ?? null : null;
  useEffect(() => {
    if (savedName === null) return;
    let live = true;
    const say = (o: 'saved' | 'refused' | 'unknown' | null): void => {
      if (o === null) return;
      if (o === 'saved') {
        setSaved((cur) => (cur !== null && cur.name === savedName ? ({ ...cur, authState: 'set' } as McpServer) : cur));
        onRekeyed?.(savedName);
        setRekeyStatus('The token typed before this sheet was opened again was saved to your keychain.');
      } else {
        setError(o === 'refused' ? 'The token typed before this sheet was opened again was not saved: type it again.'
          : 'studio could not confirm the token typed before this sheet was opened again was saved: Test connection shows whether it works.');
      }
      onReread?.();
    };
    const out = rekeyPending(savedName);
    if (out === null) { say(takeRekeyOutcome(savedName)); return; }
    // The busy state is the write's only while nothing else holds it (a test the sheet opened on waits for the write).
    setBusy((b) => b ?? 'rekey');
    const settle = (): void => {
      if (!live) return;
      setBusy((b) => (b === 'rekey' ? null : b));
      say(takeRekeyOutcome(savedName));
    };
    out.then(settle, settle);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the source the sheet opened on
  }, [savedName]);
  const rekey = async (): Promise<void> => {
    if (shownServer === null || !rekeyOpen || rekeyBlocker !== null || busy !== null || inFlight.current || rekeyPending(shownServer.name) !== null) return;
    const sourceName = shownServer.name;
    const token = secret.current?.read() ?? '';
    if (token === '') return;
    const value = system === 'jira' ? jiraBasic(email.trim(), token) : token;
    // crew's own rule for the value it is sent, said at the field rather than as a refused request.
    const shape = secretShapeProblem(value, 'token');
    if (shape !== null) { setError(shape); return; }
    inFlight.current = true;
    // Any test still out is older than this write: its answer lands nowhere.
    ++reachGen.current;
    setBusy('rekey');
    setError(null);
    setReach(null);
    setRekeyStatus('');
    const letGo = (): void => {
      secret.current?.clear();
      setHasSecret(false);
      setEmail('');
    };
    try {
      await rekeySource(sourceName, value);
      // crew wrote it: the field lets go of it, and of the account email that went with it.
      letGo();
      setReplacing(false);
      // Only the token's state changed: the latest record of THIS source takes it (crew's next list read confirms it).
      setSaved((cur) => (cur !== null && cur.name === sourceName ? ({ ...cur, authState: 'set' } as McpServer) : cur));
      onRekeyed?.(sourceName);
      inFlight.current = false;
      // Closed meanwhile: the outcome is left for the next sheet to say, and no test runs here.
      if (!alive.current) return;
      takeRekeyOutcome(sourceName);
      setRekeyStatus('Token saved to your keychain.');
      await readReach(sourceName);
    } catch (e) {
      if (!alive.current) return;
      takeRekeyOutcome(sourceName);
      const f = rekeyFailure(e);
      if (f.kind === 'unknown') {
        // No answer that proves nothing was written: crew may have written it. The field lets go of it either way, and
        // the page reads crew's state again; Test connection says whether the token works.
        letGo();
        onReread?.();
        setError('studio could not confirm the token was saved. crew may have written it: Test connection shows whether it works; type it again if not.');
      } else {
        setError(refusalWords(f, 'token'));
      }
      setBusy(null);
    } finally {
      inFlight.current = false;
    }
  };
  useEffect(() => {
    // The field opening (Replace, or crew finding the token missing at a test) takes the focus: on Jira the account
    // email, which comes first; on GitHub the token field.
    if (!replacing) return;
    if (system === 'jira') emailRef.current?.focus();
    else box.current?.querySelector<HTMLInputElement>('[data-testid="pm-secret"]')?.focus();
  }, [replacing, system]);

  const tools: ToolReview[] | null = shownServer !== null && !isNew
    ? toolReviewsOf((shownServer as { tools?: unknown }).tools, true, system)?.map((t) => (t.grantRef !== undefined && t.granted !== undefined && Object.hasOwn(lostAt, t.grantRef.subject) && (listReads ?? 0) < (lostAt[t.grantRef.subject] ?? Infinity) ? { ...t, granted: null } : t)) ?? null
    : preview !== null ? toolReviewsOf((preview as { tools?: unknown }).tools, false, system) : [];

  /**
   * (studio#1544) Grant or revoke a saved source's write tool without removing and adding it again: the tool's own
   * switch (`PATCH /mcp/tools/:subject`, the one the MCP tools page uses). A grant names the saved schema this sheet
   * showed (409 `schema_changed` if another save changed it); crew lets only a person turn a write on (403
   * `write_grant_human_only`) and audits the grant. A revoke names no schema: turning a write off needs no review.
   */
  const setGrant = async (t: ToolReview, on: boolean): Promise<void> => {
    const ref = t.grantRef;
    const n = shownServer?.name;
    if (ref === undefined || n === undefined || inFlight.current || signingIn || (on && (ref.stale !== null || ref.schemaHash === null))) return;
    inFlight.current = true;
    setBusy('grant');
    setGranting(ref.subject);
    setError(null);
    let wasLost = false;
    const lost = (): void => {
      wasLost = true;
    };
    /** crew is read again; a lost answer waits for that read (one started after it settled). */
    const reread = (): void => {
      const gen = onReread?.();
      if (wasLost) setLostAt((g) => ({ ...g, [ref.subject]: typeof gen === 'number' ? gen : Infinity }));
    };
    try {
      const tool = await mcpApi.setTool(ref.subject, on ? { enabled: true, expectedSchemaHash: ref.schemaHash! } : { enabled: false });
      if (typeof tool?.enabled !== 'boolean' || tool.name !== t.name || tool.subject !== ref.subject) {
        lost();
        setError(`crew answered ${on ? 'Grant' : 'Revoke'} for ${t.name} in a form this studio can’t read, so it may or may not have changed: it is read again.`);
      } else {
        // crew's answer goes into the page's list (and this sheet's copy); the page then reads crew's list again, and
        // that read, started after this answer, is what the sheet shows from then on.
        setLostAt((g) => (Object.hasOwn(g, ref.subject) ? Object.fromEntries(Object.entries(g).filter(([k]) => k !== ref.subject)) : g));
        onTool?.(n, tool);
        setSaved((cur) => (cur !== null && cur.name === n && Array.isArray(cur.tools) ? ({ ...cur, tools: cur.tools.map((x) => (x.name === tool.name ? tool : x)) } as McpServer) : cur));
        if (tool.enabled !== on) setError(`crew kept ${t.name} ${tool.enabled ? 'granted' : 'not granted'}.`);
      }
      reread();
    } catch (e) {
      const code = codeOf(e);
      // crew refuses a 4xx before it changes anything; any other failure may have landed after crew made the change.
      const refused = e instanceof ApiError && e.status >= 400 && e.status < 500;
      if (!refused) lost();
      setError(code === 'write_grant_human_only' ? `Only a person signed in to studio can grant ${t.name}. Nothing changed.`
        : code === 'schema_changed' ? `${t.name} changed on the server since this sheet read it. Nothing changed: review it on the MCP tools page, then grant it.`
          : refused ? `${on ? 'Granting' : 'Revoking'} ${t.name} was refused: ${words(e)}. Nothing changed.`
            : `${on ? 'Granting' : 'Revoking'} ${t.name} got no clear answer (${e instanceof ApiError ? `HTTP ${e.status}` : words(e)}), so it may or may not have changed: it is read again.`);
      reread();
    } finally {
      setBusy((b) => (b === 'grant' ? null : b));
      setGranting(null);
      inFlight.current = false;
    }
  };
  /** (studio#1184, as studio#1182) The Agents switches come from the page's record, the same list read as
   *  `agentsUnverified`; the sheet's own record only when the page gives no list. A list that no longer holds the
   *  source shows no switches: the sheet's copy is not crew's. */
  const agentsRecord = servers === undefined ? shownServer : followed;
  const agentAccess = !isNew && agentsRecord !== null ? agentAccessOf(agentsRecord as { agents?: unknown }) : null;
  const unverified = shownServer !== null && agentsUnverified?.has(shownServer.name) === true;
  const links: TrackerLink[] | null = !isNew && shownServer !== null ? trackerLinksListOf((shownServer as unknown as { trackers?: unknown }).trackers) : [];
  const projectName = (id: string): string => projects.find((p) => p.id === id)?.name ?? id;
  const replaces = isNew && existing.includes(name.trim());
  const title = isNew ? `Add ${systemName(system)}` : shownServer?.name ?? systemName(system);
  const frozen = busy === 'save';
  const tokenNote = tokenSent ? 'Sent once, with this test. Save keeps it in your keychain; type it again only to test again.' : 'Kept in your keychain. Never shown again, never in a file, a log or a helper’s context.';
  const savedNote = !isNew && savedAuth !== 'none' && (refKind === 'env' || refKind === 'other') ? elsewhereWords(refKind, 'token') : tokenNote;
  /** Between the GitHub CLI login and a typed token: whatever was typed before is let go, so neither mode inherits the other's. */
  const switchAuth = (to: 'gh' | 'token'): void => {
    if (to === (useGh ? 'gh' : 'token')) return;
    setAuthPick(to);
    setHasSecret(false);
    setTokenSent(false);
    setSecretEdits((n) => n + 1);
    setError(null);
  };
  const secretField = (label: string): React.ReactElement => (
    <SecretField ref={secret} label={label} data-testid="pm-secret" note={isNew ? tokenNote : savedNote}
      savedState={savedAuth} disabled={busy !== null}
      rekey={!canRekey ? null : {
        open: replacing,
        onOpen: (open) => { setReplacing(open); setError(null); setRekeyStatus(''); if (!open) setEmail(''); },
        replace: 'Replace token',
        submit: () => void rekey(),
        focusOnOpen: system !== 'jira',
        note: system === 'jira'
          ? 'Type the account email and a new API token. Only the token changes: the links, helper access and tools stay as they are.'
          : 'Type a new token. Only the token changes: the links, helper access and tools stay as they are.',
      }}
      onEdit={(has) => { setHasSecret(has); setTokenSent(false); setSecretEdits((n) => n + 1); setError(null); }} />
  );

  /** The Sign in button, its state in words, and the link when the browser held the new window. */
  const signInBlock = (forSaved: boolean): React.ReactElement => {
    const done = signin?.status === 'signed-in' || signin?.status === 'used';
    // A new source's test used the sign-in: only a result it can save is "Signed in".
    const spent = !forSaved && signin?.status === 'used' && preview === null;
    const failed = signin?.status === 'failed' || signin?.status === 'expired' || spent;
    return (
      <div className="wk-pm-auth-pick" data-testid="pm-signin" data-state={signin?.status ?? 'none'}>
        <div className="wk-src-rekey">
          <button type="button" className={`wk-btn ${forSaved ? 'wk-btn--secondary' : 'wk-btn--primary'} wk-btn--sm`} data-testid="pm-signin-run"
            disabled={signingIn || busy !== null || signInStartBlocker !== null} title={signInStartBlocker ?? undefined} onClick={() => void startSignIn()}>
            {signin?.status === 'opening' ? 'Opening…' : signin?.status === 'pending' ? 'Waiting for Atlassian…' : done || failed || forSaved ? 'Sign in again' : 'Sign in with Atlassian'}
          </button>
          {signingIn && <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-signin-stop" onClick={stopSignIn}>Stop waiting</button>}
          {forSaved && savedAuth === 'set' && (
            <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" data-testid="pm-signout" disabled={signingIn || busy !== null} onClick={() => void signOut()}>
              {busy === 'rekey' && signin === null ? 'Signing out…' : 'Sign out'}
            </button>
          )}
          {!forSaved && done && !spent && <span className="wk-tag wk-tag--ok" data-testid="pm-signin-ok"><Check size={12} aria-hidden />Signed in</span>}
        </div>
        {!signingIn && signInStartBlocker !== null && <span className="wk-src-note wk-src-tone-warn" data-testid="pm-signin-blocker">{signInStartBlocker}</span>}
        <span role="status" className={`wk-src-note${failed ? ' wk-src-tone-fail' : ''}`} data-testid="pm-signin-note">{signInWords(signin, forSaved, !spent, savedAuth === 'set')}</span>
        {signin?.status === 'pending' && signin.authorizeUrl !== undefined && (
          <a className="wk-src-note wk-link" data-testid="pm-signin-link" data-blocked={signin.blocked === true ? 'true' : 'false'} href={signin.authorizeUrl} target="_blank" rel="noopener noreferrer">
            {signin.blocked === true ? 'The browser held the new window: open Atlassian’s sign-in page' : 'Open Atlassian’s sign-in page again'}
          </a>
        )}
      </div>
    );
  };

  return (
    <div className="wk-src-scrim" data-testid="pm-sheet-scrim">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="wk-src-sheet wk-pm-sheet" data-testid="pm-sheet" data-system={system} data-mode={isNew ? 'new' : 'saved'}>
        <header className="wk-src-sheet-head">
          <TrackerBadge system={system} />
          <h2 id={titleId} className="wk-src-title" data-testid="pm-sheet-title">{title}</h2>
          <span className="wk-tag">Project management</span>
          <button type="button" aria-label="Close" className="wk-btn wk-btn--quiet wk-btn--icon" data-testid="pm-sheet-close" onClick={onClose}><X size={16} aria-hidden /></button>
        </header>
        <div className="wk-src-sheet-main">
          <div className="wk-src-grid">
            <div className="wk-src-col" data-testid="pm-sheet-form">
              <p className="wk-pm-lede">
                {system === 'jira'
                  ? 'crew talks to Jira through Atlassian’s own MCP server. Helpers read issues only from the Jira projects you link to a project or a repository.'
                  : system === 'ado'
                    ? 'crew talks to Azure DevOps through Microsoft’s own MCP server, which it starts where it runs for your organization. Helpers read work items only from the Azure DevOps projects you link to a project or a repository.'
                  : system === 'gitlab'
                    ? 'crew reads GitLab issues through glab’s sign-in where it runs: the same GitLab connection delivery uses. Helpers read issues only from the GitLab projects you link to a project or a repository.'
                  : 'crew talks to GitHub through GitHub’s own MCP server. Helpers read issues only from the repositories you link as trackers.'}
              </p>
              <div className="wk-src-pair wk-pm-pair">
                <label className="wk-src-field"><span className="wk-src-label">Name</span>
                  <input data-testid="pm-name" className="wk-field wk-src-input" spellCheck={false} disabled={!isNew || frozen || signingIn} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} />
                  {replaces && <span className="wk-src-note wk-src-tone-warn" data-testid="pm-replaces">A source named {name.trim()} exists: saving replaces it.</span>}
                </label>
                <label className="wk-src-field"><span className="wk-src-label" data-testid="pm-url-label">{system === 'ado' ? 'Organization' : system === 'gitlab' ? 'GitLab host' : 'Server'}</span>
                  <input data-testid="pm-url" className="wk-field wk-src-input wk-src-mono" spellCheck={false} disabled={!isNew || frozen || signingIn} value={url} placeholder={system === 'ado' ? 'your-organization' : undefined} onChange={(e) => { setUrl(e.target.value); setError(null); }} />
                  {system === 'ado' && isNew && <span className="wk-src-note" data-testid="pm-ado-org-note">crew starts {ADO_PACKAGE} for it with npx: the first test may take a minute while npx fetches it.</span>}
                </label>
              </div>
              {system === 'gitlab' ? (
                <>
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-gitlab-signin">
                  <b>Sign in with glab, no token.</b> On the computer crew runs on, run <code>{`glab auth login --hostname ${gitlabHostOf(url) ?? '<host>'} --web --setup-git-credential-helper`}</code> once: GitLab asks you in your browser. Test connection says whether glab is signed in.
                </div>
                <label className="wk-src-field"><span className="wk-src-label">Token prefix on this instance <span className="wk-src-cap">(optional)</span></span>
                  <input data-testid="pm-gitlab-prefix" className="wk-field wk-src-input wk-src-mono" spellCheck={false} autoComplete="off" disabled={!isNew || frozen} value={tokenPrefix} placeholder="glpat-" onChange={(e) => { setTokenPrefix(e.target.value); setError(null); }} />
                  <span className="wk-src-note" data-testid="pm-gitlab-prefix-note">gitlab.com needs nothing here. Fill it in only if your GitLab’s administrator changed the token prefix from glpat-: every personal, project and group access token made on your GitLab starts with it. crew then also refuses and masks most tokens that start with it.</span>
                </label>
                </>
              ) : system === 'jira' && isNew ? (
                // (wicked-crew DES-MCP-OAUTH) New: a browser sign-in by default; the email and token behind the second option.
                <fieldset className="wk-pm-auth" data-testid="pm-auth-mode" disabled={frozen || busy === 'test'}>
                  <legend className="wk-src-label">Connect to Jira with</legend>
                  <label className="wk-pm-auth-opt">
                    <input type="radio" name={`${titleId}-auth`} data-testid="pm-auth-signin" checked={useSignIn} onChange={() => switchJiraAuth('signin')} />
                    <span>Sign in with Atlassian</span>
                  </label>
                  {useSignIn && signInBlock(false)}
                  <label className="wk-pm-auth-opt">
                    <input type="radio" name={`${titleId}-auth`} data-testid="pm-auth-token" checked={!useSignIn} onChange={() => switchJiraAuth('token')} />
                    <span>Use an API token instead</span>
                  </label>
                  {!useSignIn && (
                    <div className="wk-src-pair">
                      <label className="wk-src-field"><span className="wk-src-label">Account email</span>
                        <input ref={emailRef} data-testid="pm-email" type="email" autoComplete="off" className="wk-field wk-src-input" spellCheck={false} disabled={frozen} value={email} placeholder="crew-bot@example.com"
                          onChange={(e) => { setEmail(e.target.value); setError(null); }} />
                      </label>
                      {secretField('API token')}
                    </div>
                  )}
                </fieldset>
              ) : signedInSource ? (
                <div className="wk-src-stack" data-testid="pm-signin-saved">
                  <div className="wk-pm-guide" data-tone={savedAuth === 'set' ? 'ok' : 'warn'} data-testid="pm-auth-saved">
                    {savedAuth === 'set'
                      ? <><b>Signed in with Atlassian.</b> crew keeps the sign-in in your keychain and renews it. No token is typed or shown.</>
                      : <><b>Not signed in.</b> crew holds no sign-in for this source: sign in again for helpers to read Jira.</>}
                  </div>
                  {signInBlock(true)}
                </div>
              ) : system === 'jira' ? (
                // Saved with a token: the token under its state, with the email above it while it is typed again.
                <div className="wk-src-stack">
                  {rekeyOpen && (
                    <label className="wk-src-field"><span className="wk-src-label">Account email</span>
                      <input ref={emailRef} data-testid="pm-email" type="email" autoComplete="off" className="wk-field wk-src-input" spellCheck={false} disabled={busy !== null} value={email} placeholder="crew-bot@example.com"
                        onChange={(e) => { setEmail(e.target.value); setError(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void rekey(); } }} />
                    </label>
                  )}
                  {secretField('API token')}
                </div>
              ) : !isNew && refKind === 'gh' ? (
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-auth-saved">
                  <b>Uses the GitHub CLI login.</b> crew reads the login of {ghCliLoginOf(shownServer)} from the GitHub CLI where it runs, so there is no token to replace here.
                </div>
              ) : ghMode.kind === 'ready' ? (
                <fieldset className="wk-pm-auth" data-testid="pm-auth-mode" disabled={frozen || busy !== null}>
                  <legend className="wk-src-label">Sign in to GitHub with</legend>
                  <label className="wk-pm-auth-opt">
                    <input type="radio" name={`${titleId}-auth`} data-testid="pm-auth-gh" checked={useGh} onChange={() => switchAuth('gh')} />
                    <span>Use the GitHub CLI login</span>
                  </label>
                  {useGh && (
                    <div className="wk-pm-auth-pick">
                      <label className="wk-src-field"><span className="wk-src-label">GitHub account</span>
                        <select className="wk-field wk-src-input wk-pm-auth-select" data-testid="pm-gh-account" aria-describedby={`${titleId}-gh-note`} value={ghLogin ?? ''}
                          onChange={(e) => { setLoginPick(e.target.value); setError(null); }}>
                          {ghMode.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </label>
                      <span id={`${titleId}-gh-note`} className="wk-src-note" data-testid="pm-gh-note">crew uses this account’s login from the GitHub CLI where it runs. No token is typed or stored by studio.</span>
                    </div>
                  )}
                  <label className="wk-pm-auth-opt">
                    <input type="radio" name={`${titleId}-auth`} data-testid="pm-auth-token" checked={!useGh} onChange={() => switchAuth('token')} />
                    <span>Type a token</span>
                  </label>
                  {!useGh && secretField('Personal access token')}
                </fieldset>
              ) : (
                <>
                  {(ghMode.kind === 'missing' || ghMode.kind === 'signedOut') && (
                    <div className="wk-pm-guide" data-tone="warn" data-testid="pm-gh-state" data-state={ghMode.kind}>
                      {ghMode.kind === 'missing'
                        ? <><b>The GitHub CLI isn’t installed</b> where crew runs, so it can’t supply a login. Type a token instead.</>
                        : <><b>The GitHub CLI is installed but signed out.</b> Run <code>gh auth login</code> where crew runs, or type a token instead.</>}
                    </div>
                  )}
                  {secretField('Personal access token')}
                </>
              )}
              {rekeyOpen && (
                <div className="wk-src-rekey" data-testid="pm-rekey">
                  <button type="button" className="wk-btn wk-btn--primary wk-btn--sm" data-testid="pm-rekey-save" disabled={rekeyBlocker !== null || busy !== null} title={rekeyBlocker ?? undefined} onClick={() => void rekey()}>
                    {busy === 'rekey' ? 'Saving…' : 'Save token'}
                  </button>
                  <span className="wk-src-note" data-testid="pm-rekey-note">{rekeyBlocker ?? 'Writes it to your keychain, then tests the connection.'}</span>
                </div>
              )}
              {(canRekey || signedInSource) && <span role="status" className="wk-src-note wk-src-tone-ok" data-testid="pm-rekey-status">{rekeyStatus}</span>}
              {system === 'gitlab' ? null : system === 'ado' ? (
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-token-advice">
                  <b>Use a personal access token for this organization only</b>, with Work Items: Read and Project and Team: Read, and a short expiry. crew still limits every call to the projects you link. It offers no comment or move on Azure DevOps yet, so the token needs no write scope.
                </div>
              ) : system === 'jira' && (useSignIn || signedInSource) ? (
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-token-advice">
                  <b>The sign-in acts as you</b> and reaches what your Atlassian account can see. crew asks Atlassian only for Jira (read, search, write), your account and its sites, and staying signed in. crew limits every call to the Jira projects you link: it sets the site, adds your linked projects to every search, and drops anything else from an answer before a helper sees it.
                </div>
              ) : system === 'jira' ? (
                <div className="wk-pm-guide" data-tone="warn" data-testid="pm-token-advice">
                  <b>Jira API tokens can’t be limited to projects.</b> crew limits every call to the Jira projects you link: it sets the site, adds your linked projects to every search, and drops anything else from an answer before a helper sees it.
                </div>
              ) : ghLogin !== null || (!isNew && refKind === 'gh') ? (
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-token-advice">
                  <b>No token is kept.</b> crew reads the login from the GitHub CLI each time it connects, and still limits every call to the repositories you link.
                </div>
              ) : (
                <div className="wk-pm-guide" data-tone="ok" data-testid="pm-token-advice">
                  <b>Use a fine-grained token</b> limited to the repositories you’ll link, with Issues: read (and write, if helpers should comment). crew still limits every call to the linked repositories.
                </div>
              )}
              <div className="wk-src-box" data-testid="pm-test">
                <div className="wk-src-box-head">
                  {isNew ? (
                    <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="pm-test-run" disabled={blocker !== null || busy !== null} title={blocker ?? undefined} onClick={() => void test()}>
                      {busy === 'test' ? 'Testing…' : held !== null ? 'Test again' : 'Test connection'}
                    </button>
                  ) : (
                    <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="pm-test-reach" disabled={busy !== null || signingIn} onClick={() => { if (shownServer !== null) void readReach(shownServer.name); }}>
                      {busy === 'reach' ? 'Testing…' : 'Test connection'}
                    </button>
                  )}
                  {((isNew && preview !== null) || (!isNew && reach?.ok === true)) && <span className="wk-tag wk-tag--ok" data-testid="pm-test-ok"><Check size={12} aria-hidden />Connected</span>}
                  {!isNew && reach?.ok === false && <span className="wk-tag wk-tag--fail" data-testid="pm-test-fail">Test failed</span>}
                  <span className="wk-src-cap">reads no issues</span>
                </div>
                {isNew && preview === null && busy !== 'test' && <p className="wk-src-note">{blocker ?? `Test connects to the server with ${system === 'gitlab' ? 'glab’s sign-in' : ghLogin !== null ? 'the GitHub CLI login' : useSignIn ? 'your Atlassian sign-in' : 'your token'} and lists its tools. It reads no issues.`}</p>}
                {isNew && preview !== null && (
                  <ul className="wk-pm-lines" data-testid="pm-test-lines">
                    <li>Connected{serverInfoWords(preview)}: {tools?.length ?? 0} tool{tools?.length === 1 ? '' : 's'}, each listed with its review.</li>
                    <li>Save it, and crew reads which {reachWords(system)} {system === 'gitlab' ? 'glab’s sign-in' : useSignIn ? 'this sign-in' : 'this token'} reaches.</li>
                  </ul>
                )}
                {!isNew && reach === null && busy !== 'reach' && <p className="wk-src-note" data-testid="pm-test-note">Test connection reads which {system === 'jira' ? 'sites and projects' : reachWords(system)} {system === 'gitlab' ? 'glab’s sign-in' : signedInSource ? 'the saved sign-in' : 'the saved token'} reaches. It reads no issues.</p>}
                {!isNew && reach?.ok === true && <ul className="wk-pm-lines" data-testid="pm-test-reach-lines">{reachLines(system, reach.r, signedInSource).map((l) => <li key={l}>{l}</li>)}</ul>}
                {!isNew && reach?.ok === false && (
                  <div data-testid="pm-test-reach-error">
                    <p className="wk-src-note" data-testid="pm-test-saved">{savedWords(reach.crew ?? null, system === 'gitlab' ? 'glab' : signedInSource ? 'signin' : refKind)}</p>
                    {reach.crew != null ? (
                      <p className="wk-src-note wk-src-tone-fail" data-testid="pm-test-crew-said">
                        crew said: “{reach.crew.said}”{codeWords(reach.crew) !== null && <> <code data-testid="pm-test-crew-code">{codeWords(reach.crew)}</code></>}
                      </p>
                    ) : <p className="wk-src-note wk-src-tone-fail">{reach.words}</p>}
                  </div>
                )}
              </div>
              {links === null && <p className="wk-src-note wk-src-tone-fail" data-testid="pm-links-unreadable">crew’s list of this source’s linked trackers could not be read, so none is shown.</p>}
              {links !== null && links.length > 0 && (
                <div className="wk-src-box" data-testid="pm-links">
                  <p className="wk-src-strong">Linked trackers</p>
                  <ul className="wk-src-plain">
                    {links.map((l) => <li key={l.id} className="wk-src-note">{trackerTitle(l)}: linked to {l.target.kind === 'project' ? `project ${projectName(l.target.id)}` : `repository ${l.target.id}`}</li>)}
                  </ul>
                  <p className="wk-src-note">Link and remove trackers on a project’s Repositories tab or on a repository’s page.</p>
                </div>
              )}
            </div>
            <div className="wk-src-col" data-testid="pm-sheet-tools">
              <div className="wk-src-field">
                <span className="wk-src-label">Tools, reviewed before helpers can use them</span>
                <span className="wk-src-note">Each tool is bound to the trackers a project links: which argument names the {scopeWords(system)}, and which field says where an answer came from.</span>
              </div>
              {tools === null ? <p className="wk-src-note wk-src-tone-fail" data-testid="pm-tools-unreadable">crew’s list of this source’s tools could not be read, so no review is shown.</p> : tools.length === 0 ? <p className="wk-src-note" data-testid="pm-tools-empty">{isNew ? 'Test the connection, and each tool crew finds is listed here with its review.' : 'crew listed no tools for this source.'}</p> : (
                <div className="wk-pm-groups" data-testid="pm-tools">
                  {toolGroupsOf(system, tools).map((grp) => (
                    <section key={grp.key} className="wk-pm-group" data-testid="pm-tool-group" data-group={grp.key} aria-labelledby={`${titleId}-${grp.key}`}>
                      <h3 className="wk-src-note wk-pm-group-head" id={`${titleId}-${grp.key}`} data-testid="pm-tool-group-head"><span className="wk-src-strong">{grp.title}</span>{grp.rows ? '' : ` (${grp.tools.length})`}: {grp.reason}</h3>
                      {grp.rows ? (
                        <ul className="wk-pm-tools">
                          {grp.tools.map((t) => (
                              <li key={t.name} className="wk-pm-tool" data-testid="pm-tool" data-tool={t.name} data-verdict={t.verdict}>
                                <div className="wk-pm-tool-head">
                                  <code>{t.name}</code><span className="wk-tag wk-pm-kind">{t.kind}</span><span className="wk-src-sp" />
                                  <span className={`wk-tag wk-tag--${VERDICT_TONE[t.verdict]}`} data-testid="pm-tool-verdict">{VERDICT_WORDS[t.verdict]}</span>
                                </div>
                                <p className="wk-src-note">{t.note}</p>
                                {t.verdict === 'asks' && isNew && preview !== null && system !== 'ado' && (
                                  <label className="wk-src-check-row" data-testid="pm-tool-grant">
                                    <input type="checkbox" checked={grants.key === key && grants.names.has(t.name)} disabled={busy !== null}
                                      onChange={(e) => {
                                        const on = e.target.checked;
                                        setGrants((g) => { const names = new Set(g.key === key ? g.names : []); if (on) names.add(t.name); else names.delete(t.name); return { key, names }; });
                                      }} />
                                    <span className="wk-src-note">{GRANT_WORDS[writeAskOf(system, t.name)]}</span>
                                  </label>
                                )}
                                {t.verdict === 'asks' && !isNew && system !== 'ado' && t.granted !== undefined && (
                                  <div className="wk-src-check-row" data-testid="pm-tool-granted" data-granted={t.granted === null ? 'unknown' : t.granted ? 'yes' : 'no'}>
                                    <p className="wk-src-cap">{t.granted === null ? 'Not known: crew’s answer was lost, and the list is read again.'
                                      : t.granted ? (t.grantRef?.stale == null ? GRANTED_WORDS[writeAskOf(system, t.name)] : `Granted, but no action can use it: ${STALE_WORDS[t.grantRef.stale]} Revoke it, or review it on the MCP tools page.`)
                                        : t.grantRef !== undefined && t.grantRef.stale !== null ? `Not granted: ${STALE_WORDS[t.grantRef.stale]} Review it on the MCP tools page before granting it.`
                                          : 'Not granted: no action can use it.'}</p>
                                    {t.grantRef !== undefined && t.granted !== null && (t.granted || t.grantRef.stale === null) && (
                                      <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid={t.granted ? 'pm-tool-revoke' : 'pm-tool-grant-saved'} disabled={busy !== null || signingIn}
                                        aria-label={`${t.granted ? 'Revoke' : 'Grant'} ${t.name}`} onClick={() => void setGrant(t, !t.granted)}>
                                        {granting === t.grantRef.subject ? 'Saving…' : t.granted ? 'Revoke' : 'Grant'}
                                      </button>
                                    )}
                                  </div>
                                )}
                                {/* studio#1552: a granted publish write is asked for in a finished plan's job: the jobs ready now. */}
                                {t.verdict === 'asks' && !isNew && shownServer !== null && t.granted === true && t.grantRef?.stale == null && writeAskOf(system, t.name) !== 'deliver' && (
                                  <PublishReady source={shownServer.name} readKey={shownServer.authState} {...(navigate !== undefined ? { navigate } : {})} />
                                )}
                              </li>
                          ))}
                        </ul>
                      ) : (
                        <ul className="wk-pm-tool-names" data-testid="pm-tool-names">
                          {grp.tools.map((t) => (
                            <li key={t.name} className="wk-pm-tool-name" data-testid="pm-tool-chip" data-tool={t.name} data-verdict={t.verdict}>
                              <code>{t.name}</code>
                              {/* A write's grant is shown wherever the write is listed: a grant kept from a save stays visible. */}
                              {t.kind === 'writes' && t.granted === true && <span className="wk-pm-granted" data-testid="pm-tool-chip-granted"> · granted</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ))}
                </div>
              )}
              {!isNew && shownServer !== null && agentAccess !== null && (
                <AgentAccess
                  source={shownServer.name}
                  dialect="pm"
                  agents={agentAccess}
                  unverified={unverified}
                  {...(onReread !== undefined ? { onReread } : {})}
                  data-testid="pm-agent-controls"
                  onChanged={(agents) => {
                    const n = shownServer.name;
                    setSaved((cur) => (cur !== null && cur.name === n ? ({ ...cur, agents } as McpServer) : cur));
                    onAgents?.(n, agents);
                  }}
                />
              )}
              {isNew && <p className="wk-src-note" data-testid="pm-agents-after-save">The Helpers switches come with the saved source: helpers can see its structure once you choose their projects, and read issues only once you turn that on.</p>}
            </div>
          </div>
        </div>
        <footer className="wk-src-sheet-foot">
          {error !== null ? <p role="alert" className="wk-src-note wk-src-tone-fail wk-src-foot-msg" data-testid="pm-sheet-error">{error}</p>
            : <span className="wk-src-cap wk-src-foot-msg" data-testid="pm-sheet-foot">{isNew ? (preview !== null ? (system === 'gitlab' ? 'Saving keeps no token: crew uses glab’s sign-in.' : ghLogin !== null ? 'Saving keeps no token: crew reads the login from the GitHub CLI.' : useSignIn ? 'Saving keeps the sign-in in your keychain.' : 'Saving keeps the token in your keychain.') : blocker ?? 'Test it first: Save registers exactly what the test saw.') : 'Saved. Link its trackers on a project or a repository.'}</span>}
          {isNew ? (
            <>
              <button type="button" className="wk-btn wk-btn--secondary" data-testid="pm-cancel" onClick={onClose}>Cancel</button>
              <button type="button" className="wk-btn wk-btn--primary" data-testid="pm-save" disabled={preview === null || busy !== null} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
            </>
          ) : <button type="button" className="wk-btn wk-btn--primary" data-testid="pm-done" onClick={onClose}>Done</button>}
        </footer>
      </div>
    </div>
  );
}
