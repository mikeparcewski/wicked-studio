import type { Navigate } from '../hooks/useRoute.js';
import { PAGE_NAMES } from '../board/pageNames.js';
import { mcpInspectPath } from '../api/mcpInspect.js';
import { ambientProjectId, withProject } from '../hooks/ambientProject.js';
import { useEditors, useInspectorInstalled } from '../store/editors.js';
import { lastEditorsRead, listEditors } from '../api/editors.js';
import { REGISTRY_FRESH_MS } from '../store/runPlugins.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ageOf,
  canApprove,
  cellOf,
  DECISION_LABELS,
  DEFAULT_USAGE_FILTER,
  isMcpUnsupported,
  mcpApi,
  mcpPath,
  mcpUsagePath,
  MODE_LABELS,
  postureSummary,
  readMcpServerDeepLink,
  readMcpView,
  serverSubject,
  serverUsageText,
  type McpApprovalsResponse,
  type McpAuthConfig,
  type McpServerConfigBody,
  type McpDecision,
  type McpPolicyPreviewResponse,
  type McpPolicyPreviewTool,
  type McpPreviewResponse,
  type McpRunMode,
  type McpServer,
  type McpServersResponse,
  type McpDiscoveredServer,
  type McpTool,
  type McpToolDiff,
  type McpUpstreamKind,
  type McpUsageFilter,
  type McpUsageResponse,
  type McpView,
} from '../api/mcp.js';
import { policiesPath } from '../api/steering.js';
import { McpUsage } from './McpUsage.js';
import { PageFrame, SectionTitle } from './ui/PageFrame.js';
import { Segmented } from './ui/Segmented.js';
import { Switch } from './ui/Switch.js';
import { TechDetails } from './ui/TechDetails.js';
import { StateBanner, EmptyState, Skeleton } from './ui/StateBanner.js';
import { ApiError, readErrorKind } from '../api/errors.js';
import { seatLabel } from '../board/seatNames.js';
import { OverflowMenu } from './ui/OverflowMenu.js';
import { Tabs } from './ui/Tabs.js';
import { keychainRef, unconfirmedAddresses, type UnconfirmedAddress } from './sources/sourceModel.js';
import { ownAccountOf, ownsKeychainEntry } from './sources/rekey.js';
import { ReadAcceptance } from './sources/ReadAcceptance.js';

/**
 * MCP tools (DES-MCP-TOOLS-001 §7, slice S6): the operator's registry of upstream MCP servers and
 * what the policies let each unit do with their tools. Every MCP call a worker makes goes through
 * crew's broker and the steering engine, so this page SHOWS decisions, it never makes one:
 *
 *  - **Servers**: health, auth, enabled tools, and a posture summary for the chosen run mode;
 *    expanding a row lists its tools (class, annotations, enable, Approve / Revoke) and the
 *    **Policies** matrix, one row per phase role and one column per seat, each cell the engine's
 *    own decision with the rule ids that fired (`POST /mcp/policies/preview`, recorded nowhere).
 *  - **Add existing**: paste a command or URL, preview (the tools and their decisions if saved
 *    now), then save exactly that preview (the save is bound to its `previewHash`).
 *  - Approving is an audited policy edit crew makes; the first use of any server always asks.
 *  - **Usage** (`?view=usage`, slice S7): calls, decisions split by allow / ask / deny, error rate
 *    and latency from the broker's call records; each server row also says its calls over 7 days
 *    and when it was last used.
 */

const MODES: McpRunMode[] = ['ask', 'balanced', 'autonomous'];

const DECISION_STYLE: Record<McpDecision, { color: string; background: string }> = {
  allow: { color: 'var(--status-ok)', background: 'var(--status-ok-dim)' },
  ask: { color: 'var(--status-gate)', background: 'var(--status-gate-dim)' },
  deny: { color: 'var(--status-fail)', background: 'var(--status-fail-dim)' },
};

type Load =
  | { kind: 'loading' }
  | { kind: 'unsupported' }
  | { kind: 'failed'; message: string; errorKind: ReturnType<typeof readErrorKind> }
  | { kind: 'loaded'; servers: McpServersResponse; policies: McpPolicyPreviewResponse | null; approvals: McpApprovalsResponse | null; usage: McpUsageResponse | null };

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The discovered servers to list: only those in a seat's own settings (crew#2009). An older daemon also sent the
 * daemon user's own CLI servers (`origin: 'operator'`), which seats never load. Retired helper names are left out.
 */
function helperDiscovered(list: readonly McpDiscoveredServer[]): McpDiscoveredServer[] {
  return list.filter((d) => (d.origin as string) === 'worker' && !/agy|antigravity/i.test(d.cli));
}

function Badge({ testid, text, style, title }: { testid?: string | undefined; text: string; style?: React.CSSProperties | undefined; title?: string | undefined }): React.ReactElement {
  return (
    <span
      data-testid={testid}
      title={title}
      className="wk-tag"
      style={style}
    >
      {text}
    </span>
  );
}

function DecisionChip({ decision, ruleIds, navigate }: { decision: McpDecision; ruleIds: string[]; navigate: (p: string) => void }): React.ReactElement {
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span
        data-testid="mcp-cell-decision"
        data-decision={decision}
        className="wk-tag"
        style={DECISION_STYLE[decision]}
      >
        {DECISION_LABELS[decision]}
      </span>
      {ruleIds.map((id) => (
        id.startsWith('engine:') ? (
          <span key={id} data-testid="mcp-cell-rule" data-rule={id} className="" style={{ color: 'var(--ink-dim)' }} title="an engine gate: it holds in every mode and cannot be retired">
            <TechDetails text={id} />
          </span>
        ) : (
          <a
            key={id}
            data-testid="mcp-cell-rule"
            data-rule={id}
            href={`${policiesPath()}?rule=${encodeURIComponent(id)}`}
            onClick={(e) => { e.preventDefault(); navigate(`${policiesPath()}?rule=${encodeURIComponent(id)}`); }}
            className="wk-link"

            title="open this rule in Steering"
          >
            View rule
          </a>
        )
      ))}
    </span>
  );
}

/** The Policies matrix for one tool: rows = phase roles, columns = seats, for one run mode. */
export function PolicyMatrix({ tool, roles, seats, mode, navigate }: {
  tool: McpPolicyPreviewTool;
  roles: McpPolicyPreviewResponse['roles'];
  seats: string[];
  mode: McpRunMode;
  navigate: (p: string) => void;
}): React.ReactElement {
  return (
    <div className="overflow-x-auto">
      <table data-testid="mcp-policy-matrix" data-subject={tool.subject} data-mode={mode} className="border-collapse">
        <thead>
          <tr>
            <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--ink-dim)' }}>{MODE_LABELS[mode]}</th>
            {seats.filter(s => !/agy|antigravity/i.test(s)).map((s) => (
              <th key={s} className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--ink-muted)' }}>{seatLabel({key:s})}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r} data-testid="mcp-matrix-row" data-role={r} >
              <td className="px-2 py-1 font-semibold" style={{ color: 'var(--ink-muted)' }}>{r === 'creator' ? 'Build' : r === 'evaluator' ? 'Review' : 'Explore'}</td>
              {seats.filter(s => !/agy|antigravity/i.test(s)).map((s) => {
                const c = cellOf(tool, r, s, mode);
                return (
                  <td key={s} data-testid="mcp-matrix-cell" data-role={r} data-seat={s} data-decision={c?.decision ?? 'none'} className="px-2 py-1 align-top">
                    {c === null ? <span style={{ color: 'var(--ink-dim)' }}>—</span> : <DecisionChip decision={c.decision} ruleIds={c.ruleIds} navigate={navigate} />}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function annotationText(t: McpTool): string {
  const a = t.annotations;
  if (a === null) return 'no annotations (counts as write)';
  const hints = (['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const)
    .filter((k) => a[k] !== undefined)
    .map((k) => `${k.replace('Hint', '')}:${String(a[k])}`);
  return hints.length > 0 ? hints.join(' ') : 'no hints (counts as write)';
}

function ToolRow({ server, tool, policy, roles, seats, mode, busy, onAct, navigate }: {
  server: McpServer;
  tool: McpTool;
  policy: McpPolicyPreviewTool | null;
  roles: McpPolicyPreviewResponse['roles'];
  seats: string[];
  mode: McpRunMode;
  busy: boolean;
  onAct: (label: string, fn: () => Promise<unknown>) => void;
  navigate: (p: string) => void;
}): React.ReactElement {
  const [showMatrix, setShowMatrix] = useState(false);
  const approvedByTool = policy !== null && (policy.approval.firstUse === 'tool' || policy.approval.write === 'tool');
  const gone = tool.status === 'gone';
  return (
    <li data-testid="mcp-tool-row" data-subject={tool.subject} data-class={tool.class} data-status={tool.status} className="wk-list-row wk-pg-mcp-tool" >
      <div className="flex flex-wrap items-center gap-2">
        <span className="" style={{ color: gone ? 'var(--ink-dim)' : 'var(--ink-high)'  }}>{tool.name}</span>
        <Badge testid="mcp-tool-class" text={tool.class} style={{ color: 'var(--status-warn)' }} title={tool.classOverride !== null ? `operator override (derived: ${tool.derivedClass})` : 'derived from its own annotations'} />
        <TechDetails text={annotationText(tool)} />
        {tool.status !== 'registered' && (
          <Badge testid="mcp-tool-status" text={tool.status} style={{ color: 'var(--status-fail)' }} title={tool.status === 'gone' ? 'the server no longer lists it' : 'its schema changed since the save: denied until previewed and saved again'} />
        )}
        {policy !== null && (policy.approval.firstUse !== null || policy.approval.write !== null) && (
          <Badge
            testid="mcp-tool-approval"
            text={`approved: ${[policy.approval.firstUse !== null ? `first use (${policy.approval.firstUse})` : null, policy.approval.write !== null ? `writes (${policy.approval.write})` : null].filter(Boolean).join(', ')}`}
            style={{ color: 'var(--status-ok)' }}
          />
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {!gone && (
            <Switch data-testid="mcp-tool-enabled" label="Tool enabled" checked={tool.enabled} disabled={busy ? 'Wait for the current change to finish.' : null}
              onChange={(enabled) => onAct(`${enabled ? 'Enabled' : 'Disabled'} ${tool.name}`, () => mcpApi.setTool(tool.subject, {enabled}))} />
          )}
          <span data-testid={approvedByTool ? 'mcp-tool-revoke' : policy !== null && canApprove(policy) ? 'mcp-tool-approve' : undefined} data-disabled={busy}>
            <span data-testid={policy !== null ? 'mcp-tool-policies' : undefined}>
              <OverflowMenu label={`More actions for ${tool.name}`} items={[
                ...(policy !== null && canApprove(policy) && !approvedByTool ? [{id:'approve',label:'Approve tool',disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onAct(`Approved ${tool.name}`, () => mcpApi.approve(tool.subject))}] : []),
                ...(approvedByTool ? [{id:'revoke',label:'Revoke',danger:true,disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onAct(`Revoked ${tool.name}`, () => mcpApi.revoke(tool.subject))}] : []),
                ...(policy !== null ? [{id:'policies',label:showMatrix ? 'Hide policies' : 'Policies',onSelect:() => setShowMatrix(v => !v)}] : []),
              ]} />
            </span>
          </span>
        </span>
      </div>
      {tool.description !== null && tool.description !== '' && (
        <p className="" style={{ color: 'var(--ink-dim)' }}>{tool.description}</p>
      )}
      {showMatrix && policy !== null && <PolicyMatrix tool={policy} roles={roles} seats={seats} mode={mode} navigate={navigate} />}
      {server.enabled === false && <p className="" style={{ color: 'var(--status-warn)' }}>The server is disabled: every call is denied.</p>}
    </li>
  );
}

function ServerRow({ server, policies, usage, open, onToggle, mode, busy, onAct, onReread, navigate, project, inspectable, onSecret }: {
  server: McpServer;
  /** Read the servers again (after a read acceptance settles). */
  onReread: () => void;
  policies: McpPolicyPreviewResponse | null;
  /** The 7-day usage fold; `null` = this daemon does not report usage. */
  usage: McpUsageResponse | null;
  open: boolean;
  onToggle: () => void;
  mode: McpRunMode;
  busy: boolean;
  onAct: (label: string, fn: () => Promise<unknown>) => void;
  navigate: (p: string) => void;
  /** The project in view, carried to the inspector. */
  project: string | null;
  /** studio#1014: `false` when the editor registry lists no MCP inspector plugin, so Inspect would open only its
   *  empty state. The page's own Inspector action stays, and says how to add one. */
  inspectable: boolean;
  /** (studio#1525) Open the form that replaces (or adds) this server's secret. */
  onSecret: (server: McpServer) => void;
}): React.ReactElement {
  const secret = secretAction(server);
  const mine = policies?.tools.filter((t) => t.server === server.name) ?? [];
  const summary = postureSummary(mine, mode);
  const serverApproved = mine.some((t) => t.approval.firstUse === 'server');
  const needsFirstUse = mine.some((t) => t.registered && t.approval.firstUse === null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const health = server.health;
  const live = server.tools.filter((t) => t.status !== 'gone');
  return (
    <li data-testid="mcp-server-row" data-server={server.name} data-open={open} className="wk-card wk-pg-mcp-server" >
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button type="button" data-testid="mcp-server-toggle" aria-expanded={open} onClick={onToggle} className="wk-btn wk-btn--secondary">
          <span aria-hidden style={{ color: 'var(--ink-dim)' }}>›</span>
          <span className="font-semibold" style={{ color: 'var(--ink-high)' }}>{server.name}</span>
        </button>
        <Badge text={server.kind} />
        <Badge
          testid="mcp-server-health"
          text={`health ${health.state} · ${ageOf(health.checkedAt)}`}
          style={{ color: health.state === 'ok' ? 'var(--status-ok)' : health.state === 'failing' ? 'var(--status-fail)' : 'var(--ink-dim)'  }}
          title="Latest service check"
        />
        <Badge testid="mcp-server-auth" text={`auth ${server.authState}`} style={{ color: 'var(--status-fail)' }} />
        <Badge testid="mcp-server-tools" text={`${server.counts.enabled}/${server.counts.total} tools enabled`} />
        {!server.enabled && <Badge text="disabled" style={{ color: 'var(--status-fail)' }} />}
        {usage !== null && (() => {
          const u = usage.servers.find((x) => x.server === server.name);
          return <Badge testid="mcp-server-usage" text={serverUsageText(u, usage.days)} title={u === undefined ? undefined : `${u.decisions.allow} allowed · ${u.decisions.ask} asked · ${u.decisions.deny} denied · ${u.decisions.guard_error} guard errors`} />;
        })()}
        <span data-testid="mcp-server-posture" data-allow={summary.allow} data-ask={summary.ask} data-deny={summary.deny} className="" style={{ color: 'var(--ink-muted)' }} title={`what a creator unit gets in ${MODE_LABELS[mode]} mode`}>
          {policies === null ? 'posture unavailable' : summary.text}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {inspectable && (server.kind === 'mcp-stdio' || server.kind === 'mcp-http') && (
            <a href={withProject(mcpInspectPath(server.name), project)} data-testid="mcp-server-inspect" className="wk-btn wk-btn--secondary wk-btn--sm" aria-label={`Inspect ${server.name}`} onClick={(ev) => { ev.preventDefault(); navigate(withProject(mcpInspectPath(server.name), project)); }}>
              Inspect
            </a>
          )}
          <span data-testid={serverApproved ? 'mcp-server-revoke' : needsFirstUse ? 'mcp-server-approve' : undefined} data-disabled={busy}>
            <span data-testid="mcp-server-test"><span data-testid="mcp-server-remove" data-disabled={busy}>
              <OverflowMenu label={`More actions for ${server.name}`} items={[
                ...(needsFirstUse && !serverApproved ? [{id:'approve',label:'Approve first use',disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onAct(`Approved the first use of ${server.name}`, () => mcpApi.approve(serverSubject(server.name)))}] : []),
                ...(serverApproved ? [{id:'revoke',label:'Revoke server',danger:true,disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onAct(`Revoked ${server.name}`, () => mcpApi.revoke(serverSubject(server.name)))}] : []),
                {id:'test',label:'Test',disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onAct(`Tested ${server.name}`, () => mcpApi.test(server.name))},
                ...(secret !== null ? [{id:'secret',label:secret === 'replace' ? 'Replace secret…' : 'Add a secret…',disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => onSecret(server)}] : []),
                {id:'remove',label:'Remove…',danger:true,disabled:busy ? 'Wait for the current change to finish.' : null,onSelect:() => setConfirmRemove(true)},
              ]} />
            </span></span>
          </span>
          {confirmRemove ? (
            <span className="flex items-center gap-1" style={{ color: 'var(--status-fail)' }}>
              <span data-testid="mcp-server-remove-consequence">
                Removes {live.length} tool{live.length === 1 ? '' : 's'} and withdraws their approvals; calls are refused from the next call.
              </span>
              <button type="button" data-testid="mcp-server-remove-confirm" disabled={busy} onClick={() => { setConfirmRemove(false); onAct(`Removed ${server.name}`, () => mcpApi.remove(server.name)); }} className="wk-btn wk-btn--danger" >
                Remove
              </button>
              <button type="button" onClick={() => setConfirmRemove(false)} className="wk-btn wk-btn--secondary" >Keep</button>
            </span>
          ) : null}
        </span>
      </div>
      {open && (
        <div className="flex flex-col pb-1">
          <TechDetails text={`${server.kind === 'mcp-stdio' ? `${server.command ?? ''} ${server.args.join(' ')}` : server.url}${server.auth !== null ? ` · secret ${server.auth.ref}` : ''}${health.lastError !== null ? ` · ${health.lastError}` : ''}`} />
          <ul>
            {server.tools.map((t) => (
              <ToolRow
                key={t.name}
                server={server}
                tool={t}
                policy={policies?.tools.find((p) => p.subject === t.subject) ?? null}
                roles={policies?.roles ?? []}
                seats={policies?.seats ?? []}
                mode={mode}
                busy={busy}
                onAct={onAct}
                navigate={navigate}
              />
            ))}
          </ul>
          {/* (crew#1295) Each read accepted, or not, as one an app may make: a local stdio server is managed only here. */}
          <div className="px-3 pb-2"><ReadAcceptance server={server} onChanged={onReread} /></div>
        </div>
      )}
    </li>
  );
}

/**
 * Add existing / Wrap an API: paste a command or URL (or a REST API's base URL and its OpenAPI URL)
 * → preview (tools + decisions if saved now) → save that preview.
 */
/**
 * What a typed header scheme sends. The broker builds the header as `${prefix}${secret}`, and a
 * scheme is separated from its credential by ONE space — but a trailing space in a text box is
 * invisible, so typing the natural `Bearer` would send `Bearertoken` and the API would still 401
 * (codex review round 4 on #387). A scheme is therefore trimmed and given exactly one space,
 * unless it ends in a separator that takes none (`token=abc`, `x:abc`).
 */
export function schemePrefix(raw: string): string {
  const scheme = raw.trim();
  if (scheme === '') return '';
  return /[=:]$/.test(scheme) ? scheme : `${scheme} `;
}

const ENV_HUMAN_ONLY_MESSAGE = 'Only a person signed in as the operator can approve settings for a server.';

function parseServerSettings(raw: string): { env?: Record<string, string>; error?: string } {
  const entries: Array<[string, string]> = [];
  const names = new Set<string>();
  for (const [index, rawLine] of raw.split('\n').entries()) {
    const line = rawLine.replace(/\r$/, '');
    if (line.trim() === '') continue;
    const at = line.indexOf('=');
    const where = `Line ${index + 1}`;
    if (at === -1) return { error: `${where}: use NAME=value.` };
    const name = line.slice(0, at).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
      return { error: `${where}: use a name of at most 64 letters, digits or underscores, starting with a letter or underscore.` };
    }
    const key = name.toUpperCase();
    if (names.has(key)) return { error: `${where}: duplicate setting ${name} (names are compared without case).` };
    if (entries.length === 16) return { error: `${where}: at most 16 settings are allowed.` };
    const value = line.slice(at + 1);
    if (value.length > 1024) return { error: `${where}: the value for ${name} must be at most 1024 characters.` };
    names.add(key);
    entries.push([name, value]);
  }
  return entries.length === 0 ? {} : { env: Object.fromEntries(entries) };
}

/** The kinds the register path can probe again from what crew answers for a saved server. */
const REPLAYABLE: ReadonlySet<string> = new Set(['mcp-stdio', 'mcp-http', 'rest']);

/**
 * (studio#1525) What a saved server's menu offers for its secret: `replace` when it references its own keychain entry
 * (crew writes a staged value there only, crew registry.ts:280-284), `add` when it has none, `null` otherwise. A secret
 * crew reads from its own environment or from the GitHub CLI is not kept by crew, so it is changed where it lives. A
 * source kind, or a REST server whose OpenAPI document was pasted (crew does not answer it back), can't be probed again
 * from what crew answers.
 */
export function secretAction(s: McpServer): 'replace' | 'add' | null {
  if (!REPLAYABLE.has(s.kind)) return null;
  if (s.kind === 'rest' && (s.openapiUrl ?? null) === null) return null;
  if (s.auth === null) return 'add';
  return ownsKeychainEntry(s as McpServer & { keychainAccount?: string }) ? 'replace' : null;
}

/**
 * (studio#1525) A saved server as the register request that would save it again, with `auth` in place of its own. Every
 * field crew answered for it is replayed: the command and its arguments with its non-secret settings, or the URL with
 * its confirmed ranges; a REST server's OpenAPI URL and the operations picked; a project-management marker. A re-save
 * by name keeps the server's id and its tools' decisions (crew registry.ts:431-450, :468).
 */
export function savedServerBody(s: McpServer, auth: McpAuthConfig | null): McpServerConfigBody {
  const kind = s.kind as Exclude<McpUpstreamKind, 'web'>;
  const pm = s.pm !== undefined ? { pm: { system: s.pm.system as 'github' | 'jira' } } : {};
  if (kind === 'mcp-stdio') {
    const env = s.env !== undefined && Object.keys(s.env).length > 0 ? { env: { ...s.env } } : {};
    return { name: s.name, kind, command: s.command ?? '', args: [...s.args], ...env, ...pm, auth };
  }
  const address = s.address !== undefined
    ? { address: { allow: [...s.address.allow], ...(s.address.plaintext === true ? { plaintext: true } : {}) } } : {};
  if (kind === 'rest') {
    const operations = s.operations != null ? { operations: [...s.operations] } : {};
    return { name: s.name, kind, url: s.url ?? '', openapiUrl: s.openapiUrl ?? '', ...operations, ...address, auth };
  }
  return { name: s.name, kind, url: s.url ?? '', ...address, ...pm, auth };
}

/** (studio#1525) Save refused: the server was saved again since the rotate form opened. */
export const rotateUnknownMessage = (name: string): string =>
  `The save of ${name}'s secret got no answer, so the outcome is unknown. The list below is what the registry holds now; save again to be sure the new value is the one in use.`;

export const rotateStaleMessage = (name: string): string =>
  `${name} changed since this form opened, so nothing was saved. The form now shows it as saved: enter the secret and preview again.`;

/**
 * (studio#1525) A saved server as the rotate form reads it: its id, the keychain account its own secret lives under,
 * and every field the request replays, its saved `auth` included. Two answers that print alike are the same saved
 * server for the form; any other change (another save, a removal and a new registration under the name) differs.
 */
export function savedServerPrint(s: McpServer): string {
  return JSON.stringify({ id: s.id, account: ownAccountOf(s as McpServer & { keychainAccount?: string }), body: savedServerBody(s, s.auth) });
}

const DIFF_LINES: ReadonlyArray<readonly ['changed' | 'added' | 'removed', string]> = [
  // crew's save keeps a tool's access choice only while its schema is the one it was made for (registry.ts:431-450).
  ['changed', 'Changed, so its saved access choice starts over'],
  ['added', 'New'],
  ['removed', 'No longer offered'],
];

/** (studio#1525) Which tools a re-save changes, by name: the count alone does not say which choice is lost. */
export function DiffNames({ diff }: { diff: McpToolDiff }): React.ReactElement | null {
  const lines = DIFF_LINES.filter(([k]) => diff[k].length > 0);
  if (lines.length === 0) return null;
  return (
    <ul data-testid="mcp-add-diff" className="flex flex-col gap-1">
      {lines.map(([k, label]) => (
        <li key={k} data-testid="mcp-add-diff-line" data-kind={k} style={{ color: 'var(--ink-muted)' }}>
          {label}: {diff[k].map((t, i) => <span key={t}>{i > 0 && ', '}<code className="wk-src-mono">{t}</code></span>)}
        </li>
      ))}
    </ul>
  );
}

function AddServerPanel({ onSaved, onClose, mode, navigate, saved, rotate = null, onStale, onSaving }: {
  /** `current` is false when the form moved on while the save was in flight (an edit, Cancel, or another form opened
   *  in its place): the write happened, but it no longer speaks for whatever form is on the page now. */
  onSaved: (name: string, current: boolean) => void;
  /** (studio#1525) A rotate's save is in flight (`true`) or has settled (`false`), answered or not. */
  onSaving?: (on: boolean) => void;
  onClose: () => void;
  mode: McpRunMode;
  navigate: (p: string) => void;
  /** The servers already registered — a pasted secret for one of these REPLACES its live
   *  credential, which its running calls use from the next call, so it needs consent. */
  saved: ReadonlyArray<string>;
  /** (studio#1525) A saved server whose secret this form replaces (or adds): every other field is the saved one. */
  rotate?: McpServer | null;
  /** (studio#1525) The saved server changed under the form: the page says so and reads the servers again (the form
   *  is keyed by `savedServerPrint`, so it opens fresh on the server as saved now). `'unknown'`: the save got no
   *  answer, so whether it landed is unknown. */
  onStale?: (why?: 'unknown') => void;
}): React.ReactElement {
  const replacing = rotate !== null && secretAction(rotate) === 'replace';
  const [name, setName] = useState(rotate?.name ?? '');
  /** The kinds this form writes; `web` is written by its install route only (the contract's `McpServerConfigBody.kind`). */
  const [kind, setKind] = useState<Exclude<McpUpstreamKind, 'web'>>((rotate?.kind as Exclude<McpUpstreamKind, 'web'> | undefined) ?? 'mcp-stdio');
  const [target, setTarget] = useState(rotate === null ? '' : rotate.kind === 'mcp-stdio' ? [rotate.command ?? '', ...rotate.args].join(' ') : rotate.url ?? '');
  const [settingsText, setSettingsText] = useState('');
  const settings = parseServerSettings(kind === 'mcp-stdio' ? settingsText : '');
  /** `rest` only: where crew fetches the API's OpenAPI document. */
  const [openapiUrl, setOpenapiUrl] = useState(rotate?.openapiUrl ?? '');
  const [asks, setAsks] = useState<Array<UnconfirmedAddress & { forTarget: string }>>([]);
  const [confirmed, setConfirmed] = useState<{ ranges: string[]; forTarget: string } | null>(null);
  /** A range tick speaks only for these dial points. */
  const forTarget = JSON.stringify({ kind, target: target.trim(), openapiUrl: openapiUrl.trim() });
  const asksNow = asks.filter((a) => a.forTarget === forTarget);
  const [authRef, setAuthRef] = useState('');
  const [authEnv, setAuthEnv] = useState('');
  /**
   * The scheme a header-injected secret rides behind (`McpAuthConfig.prefix`, honoured by the
   * broker as `${prefix}${secret}`). Without it every `Authorization: Bearer <token>` API was
   * sent the bare token and answered 401.
   */
  const [authPrefix, setAuthPrefix] = useState('');
  /**
   * (wicked-crew#2011) Send the secret as a user:token pair: crew injects base64 of `crew:<the secret>`
   * (`McpAuthConfig.encode: 'basic-user'`). The Azure DevOps MCP server's `-a pat` reads its PAT that way.
   * An MCP server's injection only; crew refuses it for a REST API.
   */
  const [authBasic, setAuthBasic] = useState(false);
  const basicOffered = kind === 'mcp-stdio' || kind === 'mcp-http';
  /** (studio#1525) The saved server's own user:token encoding: `encode` rides the wire (crew configView spreads the
   *  stored auth) ahead of api-types naming it, so it is read here and kept as saved. */
  const savedBasic = (rotate?.auth as (McpAuthConfig & { encode?: unknown }) | null | undefined)?.encode === 'basic-user';
  /**
   * A pasted secret VALUE (§7: "Paste a command, URL or OpenAPI URL and a secret"). It STAYS in
   * this form and rides the preview body (`secret`, wicked-crew#719): crew probes with it and
   * writes it to the OS keychain as part of the save, so the secret and the registry row commit
   * together. It used to be written by `PUT /mcp/servers/:name/secret` BEFORE the preview — which
   * is what left a keychain entry with no server whenever the save never happened.
   */
  /**
   * Whether a secret VALUE is typed. The value itself lives only in the input node (`secretInput`), never in React
   * state: a controlled input copies its value into the `value` ATTRIBUTE, where any DOM read finds it (the reason
   * `sources/SecretField.tsx` is uncontrolled). It is read once, at the send of the preview that stages it.
   */
  const [hasValue, setHasValue] = useState(false);
  const secretInput = useRef<HTMLInputElement | null>(null);
  /** The node lets go of the value when it leaves the page (the form closed, or saved). */
  const secretRef = useCallback((node: HTMLInputElement | null) => {
    if (node === null && secretInput.current !== null) secretInput.current.value = '';
    secretInput.current = node;
  }, []);
  /**
   * The form's generation: every edit (a field, the secret, the consent switch), and the form closing, moves it on.
   * A preview's answer, and a save waiting on its re-read, act only for the generation they started in.
   */
  const gen = useRef(0);
  useEffect(() => () => { gen.current += 1; }, []);
  const [replaceOk, setReplaceOk] = useState(false);
  /** The preview, bound to the exact request it answered (`key`): only shown and saved while the
   *  form still says the same thing, so a late answer to an older request can never be saved. */
  const [held, setHeld] = useState<{ key: string; preview: McpPreviewResponse } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameOk = /^[a-z0-9_-]{1,63}$/.test(name);
  /** A pasted secret for a name already registered overwrites THAT server's live credential. */
  const replacesLiveSecret = hasValue && saved.includes(name);
  /** (studio#1525, coord 2026-11-29) Choosing Replace secret… or Add a secret… from the server's own menu IS the consent:
   *  the rotate form shows the consent sentence word for word but asks for no switch. Add existing over a saved name
   *  still asks for it, since there the overwrite can be an accident of the name typed. */
  const consented = rotate !== null || replaceOk;
  const ready = rotate !== null
    // Rotating: the value, and where it goes when the server had none.
    ? hasValue && (replacing || authEnv.trim() !== '')
    : nameOk && target.trim() !== '' && (kind !== 'rest' || openapiUrl.trim() !== '')
    && settings.error === undefined
    // A pasted value decides the reference (crew answers it), so a half-typed reference must not
    // block the secret that replaces it (codex review round 6 on #387).
    && (hasValue || authRef.trim() === '' || /^(env|keychain):/.test(authRef.trim()))
    && (!replacesLiveSecret || replaceOk);

  /** (crew#719) The keychain entry a pasted value goes into: this server's own. Studio names it up
   *  front — it is derivable — instead of learning it from a pre-write it no longer makes. */
  const impliedRef = (): string => (hasValue ? keychainRef(rotate !== null ? ownAccountOf(rotate as McpServer & { keychainAccount?: string }) : name) : authRef.trim());

  /** The request for one secret reference — the state's, or the one a pasted value implies. */
  const bodyWith = (ref: string, confirmation = confirmed) => {
    const parts = target.trim().split(/\s+/);
    const into = authEnv.trim() !== '' ? (kind === 'mcp-stdio' ? { env: authEnv.trim() } : { header: authEnv.trim() }) : {};
    // A prefix belongs to a HEADER injection only; an env-injected secret is the value itself.
    const scheme = kind !== 'mcp-stdio' && authPrefix.trim() !== '' ? { prefix: schemePrefix(authPrefix) } : {};
    const encoded = basicOffered && authBasic ? { encode: 'basic-user' as const } : {};
    const auth = ref === '' ? null : { ref, ...into, ...scheme, ...encoded };
    // (studio#1525) The saved server, with the secret it keeps (Replace: its auth as saved, `encode` included) or the
    // one this form gives it (Add). Nothing else changes: its confirmed ranges stay exactly as saved (no address ticks).
    if (rotate !== null) return savedServerBody(rotate, replacing ? rotate.auth : auth);
    if (kind === 'mcp-stdio') return { name, kind, command: parts[0] ?? '', args: parts.slice(1), auth,
      ...(settings.env !== undefined ? { env: settings.env } : {}) };
    const address = confirmation !== null && confirmation.forTarget === forTarget && confirmation.ranges.length > 0
      ? { address: { allow: [...confirmation.ranges] } } : {};
    if (kind === 'rest') return { name, kind, url: target.trim(), openapiUrl: openapiUrl.trim(), auth, ...address };
    return { name, kind, url: target.trim(), auth, ...address };
  };
  const body = (confirmation = confirmed) => bodyWith(impliedRef(), confirmation);

  const previewSeq = useRef(0);
  // Invalid edits must also invalidate an in-flight preview, even when no env can be built.
  const formKey = JSON.stringify(settings.error === undefined ? body() : { invalidSettings: settingsText });
  /** The LIVE form key, readable after an await (the closure's copy is the one it started with). */
  const formKeyRef = useRef(formKey);
  formKeyRef.current = formKey;
  const preview = held !== null && held.key === formKey ? held.preview : null;
  /** Any edit drops the held preview AND the last failure, and moves the generation on: none speaks for the form now. */
  const setPreview = (p: null): void => { gen.current += 1; setHeld(p); setError(null); };

  const doPreview = async (confirmation = confirmed): Promise<void> => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    setHeld(null);
    const seq = ++previewSeq.current;
    // What the operator asked about. The form stays editable while this runs (a late answer is
    // dropped by key, not by freezing the form), so anything written back after an await must
    // check that the form still says the same thing.
    //
    // (crew#719) ONE request now: the secret is STAGED with the preview, and crew writes it to the
    // keychain only when the save commits. Nothing is written before the operator saves, so this
    // no longer re-points `asked` half way through — and the two-step it replaces is exactly what
    // could leave a keychain entry with no server.
    const asked = JSON.stringify(body(confirmation));
    // The value is read from the field at the send, and only here. An edit to it moves the generation on.
    const askedValue = secretInput.current?.value ?? '';
    const askedGen = gen.current;
    const stillMine = (): boolean =>
      seq === previewSeq.current && formKeyRef.current === asked && gen.current === askedGen;
    try {
      const answer = await mcpApi.preview({
        ...(JSON.parse(asked) as ReturnType<typeof body>),
        // The value never enters `formKey`, so it is added here, at the send.
        ...(askedValue !== '' ? { secret: askedValue } : {}),
      });
      // (review of PR #391, HIGH) The SUCCESS path needs the same guard as the failure path. The
      // secret value is not in `formKey`, so a preview probed with a typo would otherwise be shown
      // — and saved by its `previewHash`, committing that typo — beside a form already showing the
      // correction. `stillMine()` reads the value too.
      if (stillMine()) setHeld({ key: asked, preview: answer });
    } catch (e) {
      // A rejection belongs to the form it was asked about (codex review round 3 on #387): "a
      // secret is at least 8 characters" must not land on a form whose secret the operator has
      // already lengthened, or on another server entirely.
      if (!stillMine()) return;
      // (crew#1294) Every address still to confirm, from the refusal's structured fields.
      // (studio#1525) A rotate offers no address ticks: confirming a range would change the server's settings.
      const us = rotate === null && kind !== 'mcp-stdio' && e instanceof ApiError
        && typeof e.body === 'object' && e.body !== null && 'code' in e.body && e.body.code === 'address_unconfirmed'
        ? unconfirmedAddresses(e.body) : [];
      if (us.length > 0) {
        setAsks((list) => [...list, ...us.filter((u) => !list.some((a) => a.forTarget === forTarget && a.range === u.range)).map((u) => ({ ...u, forTarget }))]);
        return;
      }
      setError(e instanceof ApiError && e.status === 403
        && typeof e.body === 'object' && e.body !== null && 'code' in e.body && e.body.code === 'env_human_only'
        ? ENV_HUMAN_ONLY_MESSAGE : msg(e));
    } finally {
      if (seq === previewSeq.current) setBusy(false);
    }
  };

  /** A tick confirms the range and immediately probes under that updated policy. */
  const confirmRange = (range: string, on: boolean): void => {
    const ranges = confirmed?.forTarget === forTarget ? confirmed.ranges.filter((r) => r !== range) : [];
    const next = { ranges: on ? [...ranges, range] : ranges, forTarget };
    setConfirmed(next);
    setPreview(null);
    if (on) void doPreview(next);
  };

  const doSave = async (): Promise<void> => {
    if (preview === null || (replacesLiveSecret && !consented)) return;
    setBusy(true);
    setError(null);
    const savingGen = gen.current;
    try {
      if (rotate !== null) {
        // (studio#1525) A preview pins the request it answered, the saved fields included. If the server was saved
        // again since this form opened, saving would write its old fields back: read it now, and save only while it is
        // still the server this form was opened on.
        const now = (await mcpApi.servers()).servers.find((x) => x.name === rotate.name) ?? null;
        // An edit, a withdrawn consent or Cancel during the read: this save no longer speaks for the form.
        if (gen.current !== savingGen) { setBusy(false); return; }
        if (now === null || savedServerPrint(now) !== savedServerPrint(rotate)) {
          setHeld(null);
          setBusy(false);
          onStale?.();
          return;
        }
      }
      onSaving?.(true);
      let saved: McpServer;
      try { saved = await mcpApi.save(preview.previewHash); } finally { onSaving?.(false); }
      const current = gen.current === savingGen;
      // Still on the page after an edit: it is a form again, not a save in progress.
      if (!current) setBusy(false);
      onSaved(saved.name, current);
    } catch (e) {
      // (crew#2047) Crew refuses a save whose server was saved again, added or removed since the preview: 409
      // `server_changed`. A rotate says so as its own re-read does; nothing was written.
      if (rotate !== null && e instanceof ApiError && e.status === 409 && (e.body as { code?: unknown } | undefined)?.code === 'server_changed') {
        setHeld(null);
        setBusy(false);
        onStale?.();
        return;
      }
      // A save with no answer (the connection dropped, or it timed out) may or may not have landed: say so, and let the
      // page re-read what the registry holds now.
      if (rotate !== null && (!(e instanceof ApiError) || e.status === 504)) {
        setHeld(null);
        setBusy(false);
        onStale?.('unknown');
        return;
      }
      setError(msg(e));
      setBusy(false);
    }
  };

  const input = 'wk-field';
  const pol = preview?.policies ?? null;
  return (
    <section data-testid="mcp-add-panel" className="wk-card wk-pg-mcp-form flex flex-col gap-2" >
      <div className="flex items-center gap-2">
        <SectionTitle>{rotate !== null ? (replacing ? `Replace the secret for ${name}` : `Add a secret to ${name}`) : kind === 'rest' ? 'Wrap a REST API' : 'Add an existing MCP server'}</SectionTitle>
        <button type="button" data-testid="mcp-add-cancel" onClick={onClose} className="wk-btn wk-btn--quiet" >Cancel</button>
      </div>
      {rotate !== null ? (
        <p data-testid="mcp-rotate-intro" className="" style={{ color: 'var(--ink-muted)' }}>
          Everything else stays as saved. Preview probes the server with the new value and writes nothing. Save writes the value and keeps the server, its tools and their settings while their schemas are unchanged; the preview lists any tool that changed.
        </p>
      ) : (
        <p className="" style={{ color: 'var(--ink-muted)' }}>
          Preview the tools and their access settings, then save to register the server.
        </p>
      )}
      {rotate === null && (<>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          Name
          <input data-testid="mcp-add-name" value={name} onChange={(e) => { setName(e.target.value); setReplaceOk(false); setPreview(null); }} placeholder="jira" spellCheck={false} className={`${input} w-32`}  />
        </label>
        <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          Kind
          <select data-testid="mcp-add-kind" value={kind} onChange={(e) => { setKind(e.target.value as Exclude<McpUpstreamKind, 'web'>); setPreview(null); }} className={input} >
            <option value="mcp-stdio">stdio command</option>
            <option value="mcp-http">http URL</option>
            <option value="rest">REST API (OpenAPI)</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          {kind === 'mcp-stdio' ? 'Command (with its arguments)' : kind === 'rest' ? 'Base URL (every call is pinned to it)' : 'URL'}
          <input data-testid="mcp-add-target" value={target} onChange={(e) => { setTarget(e.target.value); setPreview(null); }} placeholder={kind === 'mcp-stdio' ? 'npx -y @acme/jira-mcp' : kind === 'rest' ? 'https://api.example.com/v1' : 'https://mcp.example.com/mcp'} spellCheck={false} className={input}  />
        </label>
        {kind === 'rest' && (
          <label className="flex min-w-0 flex-1 flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
            OpenAPI document URL
            <input data-testid="mcp-add-openapi-url" value={openapiUrl} onChange={(e) => { setOpenapiUrl(e.target.value); setPreview(null); }} placeholder="https://api.example.com/openapi.json" spellCheck={false} className={input}  />
          </label>
        )}
      </div>
      {kind === 'mcp-stdio' && (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
            Settings for the server (not secrets)
            <textarea data-testid="mcp-add-env" value={settingsText}
              onChange={(e) => { setSettingsText(e.target.value); setPreview(null); }}
              rows={3} spellCheck={false} className={input}
              aria-invalid={settings.error !== undefined}
              aria-describedby={settings.error === undefined ? 'mcp-add-env-hint' : 'mcp-add-env-hint mcp-add-env-error'} />
          </label>
          <p id="mcp-add-env-hint" className="wk-field-note">One NAME=value per line. Secrets go in the secret field.</p>
          {settings.error !== undefined && (
            <p id="mcp-add-env-error" data-testid="mcp-add-env-error" role="alert" className="wk-field-note" style={{ color: 'var(--status-fail)' }}>
              {settings.error}
            </p>
          )}
        </div>
      )}
      {kind === 'rest' && (
        <p data-testid="mcp-add-rest-note" className="" style={{ color: 'var(--ink-dim)' }}>
          Each operation becomes a tool: GET reads, POST writes, PUT, PATCH and DELETE are destructive. A call sends only the arguments its operation declares, and only to the base URL; a request or redirect that would leave it is refused and recorded.
        </p>
      )}
      </>)}
      <div className="flex flex-wrap items-end gap-2">
        {rotate === null && (
          <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
            Secret reference (optional)
            <input data-testid="mcp-add-auth-ref" value={authRef} onChange={(e) => { setAuthRef(e.target.value); setPreview(null); }} placeholder="env:JIRA_TOKEN" spellCheck={false} className={`${input} w-48`}  />
          </label>
        )}
        <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          {rotate !== null ? 'New secret value' : 'Secret value (optional)'}
          <input
            data-testid="mcp-add-auth-value"
            type="password"
            autoComplete="off"
            ref={secretRef}
            onChange={(e) => { setHasValue(e.target.value !== ''); setReplaceOk(false); setPreview(null); }}
            placeholder="paste it once"
            spellCheck={false}
            className={`${input} w-44`}

          />
        </label>
        {replacing && rotate?.auth != null && (
          // Where the saved secret goes, as saved: the new value takes its place there.
          <p data-testid="mcp-rotate-into" className="" style={{ color: 'var(--ink-dim)' }}>
            {/* A saved user:token encoding (crew#2011) stays as saved, and the line says so. */}
            {rotate.auth.env !== undefined
              ? <>Sent in env var <code className="wk-src-mono">{rotate.auth.env}</code>{savedBasic && <> as <code className="wk-src-mono">base64(crew:&lt;the secret&gt;)</code></>}</>
              : <>Sent as <code className="wk-src-mono">{rotate.auth.header ?? ''}: {rotate.auth.prefix ?? ''}{savedBasic ? 'base64(crew:<the secret>)' : '<the secret>'}</code></>}
          </p>
        )}
        {!replacing && (
        <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
          {kind === 'mcp-stdio' ? 'Injected as env var' : 'Injected as header'}
          <input data-testid="mcp-add-auth-into" value={authEnv} onChange={(e) => { setAuthEnv(e.target.value); setPreview(null); }} placeholder={kind === 'mcp-stdio' ? 'JIRA_TOKEN' : 'Authorization'} spellCheck={false} className={`${input} w-40`}  />
        </label>
        )}
        {!replacing && kind !== 'mcp-stdio' && (
          <label className="flex flex-col gap-1" style={{ color: 'var(--ink-muted)' }}>
            Behind scheme
            <input data-testid="mcp-add-auth-prefix" value={authPrefix} onChange={(e) => { setAuthPrefix(e.target.value); setPreview(null); }} placeholder="Bearer" spellCheck={false} className={`${input} w-28`}  />
          </label>
        )}
        {!replacing && authEnv.trim() !== '' && (kind !== 'mcp-stdio' || (basicOffered && authBasic)) && (
          // The header as it will be sent, spacing included — a trailing space is invisible in
          // the box, and `Bearertoken` 401s exactly like no header at all.
          <p data-testid="mcp-add-auth-shape" className="" style={{ color: 'var(--ink-dim)' }}>
            {kind === 'mcp-stdio' ? `${authEnv.trim()}=` : `${authEnv.trim()}: ${schemePrefix(authPrefix)}`}{basicOffered && authBasic ? 'base64(crew:<the secret>)' : '<the secret>'}
          </p>
        )}
        {!replacing && basicOffered && (
          // Its own line: the hint under it would otherwise sit beside the shape line and read as one sentence.
          <div className="basis-full">
            <Switch data-testid="mcp-add-auth-basic" label="Send as user:token" checked={authBasic}
              hint="For a server that reads a base64 user:token pair, such as the Azure DevOps MCP server's -a pat. Paste the token itself."
              onChange={(v) => { setAuthBasic(v); setPreview(null); }} />
          </div>
        )}
        <p className="max-w-[22rem]" style={{ color: 'var(--ink-dim)' }}>
          A pasted value is probed with, then written to the OS keychain when you SAVE — together with the server, so neither can land without the other. The registry keeps the reference only. The broker resolves it on each call, sends it {kind === 'mcp-stdio' ? 'in that env var' : 'in that header behind that scheme'}, and takes the value, in the forms crew knows, out of each answer before a worker sees it.
        </p>
        <button type="button" data-testid="mcp-add-preview" disabled={!ready || busy} onClick={() => void doPreview()} className="wk-btn wk-btn--secondary" >
          {busy && preview === null ? 'Probing…' : 'Preview'}
        </button>
      </div>
      {replacesLiveSecret && (
        // The consent line said "Previewing writes this secret over the one X uses now", which was
        // true of the pre-write ordering crew#719 removed. Saving is now the one write, and the
        // effect on a LIVE server is the same either way: its next call uses the new value.
        <div data-testid="mcp-add-replace-secret" className="flex flex-wrap items-start gap-2" style={{ color: 'var(--status-gate)' }}>
          {rotate === null && <Switch data-testid="mcp-add-replace-secret-ok" label="Replace the saved secret" checked={replaceOk} onChange={(on) => { setReplaceOk(on); setPreview(null); }} />}
          {rotate !== null && !replacing ? (
            // (studio#1525) Add a secret: there is no saved value to lose, but the live server changes all the same.
            <span>
              {name} has no saved secret. Saving gives it this one — its next call, and any run in flight, uses it.
              Previewing only probes with it; nothing is written until you save.
            </span>
          ) : (
          <span>
            {name} is already registered. Saving writes this secret over the one {name} uses now — its
            next call, and any run in flight, uses the new value. The old value cannot be recovered.
            Previewing only probes with it; nothing is written until you save.
          </span>
          )}
        </div>
      )}
      {kind !== 'mcp-stdio' && asksNow.map((a) => (
        <label key={a.range} className="wk-src-check-row">
          <input type="checkbox" data-testid="mcp-add-address-tick" data-range={a.range} disabled={busy}
            checked={confirmed?.forTarget === forTarget && confirmed.ranges.includes(a.range)}
            onChange={(e) => confirmRange(a.range, e.target.checked)} />
          <span className="wk-src-note">{a.cls === 'loopback' ? 'Loopback' : 'Private'} address <code className="wk-src-mono">{a.address}</code>: allow this host at <code className="wk-src-mono">{a.range}</code> only.</span>
        </label>
      ))}
      {error !== null && (
        <StateBanner data-testid="mcp-add-error" kind={readErrorKind(error)} what="the server preview" error={error}
          said={error === ENV_HUMAN_ONLY_MESSAGE ? error : null} onRetry={() => void doPreview()} />
      )}
      {preview !== null && (
        <div data-testid="mcp-add-preview-result" data-preview-hash={preview.previewHash} className="flex flex-col gap-2">
          <p className="" style={{ color: 'var(--ink-muted)' }}>
            {preview.serverInfo !== null ? `${preview.serverInfo.name} ${preview.serverInfo.version} · ` : ''}
            {preview.tools.length} tool{preview.tools.length === 1 ? '' : 's'}
            {preview.diff !== null && ` · replaces the saved ${name}: ${preview.diff.added.length} added, ${preview.diff.changed.length} changed, ${preview.diff.removed.length} removed`}
          </p>
          {preview.diff !== null && <DiffNames diff={preview.diff} />}
          {preview.envNames !== undefined && preview.envNames.length > 0 && (
            <>
              <p style={{ color: 'var(--ink-muted)' }}>It starts with these settings, which you approve by saving:</p>
              <ul data-testid="mcp-add-env-names" className="flex flex-col gap-1">
                {preview.envNames.map((setting) => (
                  <li key={setting.name} data-testid="mcp-add-env-name" data-class={setting.class} className="flex items-center gap-2">
                    <code className="wk-src-mono">{setting.name}</code>
                    <span style={{ color: setting.class === 'runtime_control' ? 'var(--status-warn)' : 'var(--ink-dim)' }}>
                      {setting.class === 'runtime_control' ? 'Runtime control' : 'App setting'}
                    </span>
                  </li>
                ))}
              </ul>
              {preview.envNames.some((setting) => setting.class === 'runtime_control') && (
                <p className="wk-field-note">A runtime control can change how the server starts, loads code, finds packages or trusts the network. Approve it only if you expect it.</p>
              )}
            </>
          )}
          {preview.skipped !== undefined && preview.skipped.length > 0 && (
            <div data-testid="mcp-add-skipped">
              <p className="wk-field-note">{preview.skipped.length === 1 ? 'One tool' : `${preview.skipped.length} tools`} can’t be managed here and will be left out.</p>
              <TechDetails text={preview.skipped} />
            </div>
          )}
          <div className="flex items-center gap-2">
            <button type="button" data-testid="mcp-add-save" disabled={busy || (replacesLiveSecret && !consented)} onClick={() => void doSave()} className="wk-btn wk-btn--primary" >
              {busy ? 'Saving…' : `Save ${preview.tools.length} tool${preview.tools.length === 1 ? '' : 's'}`}
            </button>
            <span className="" style={{ color: 'var(--ink-dim)' }}>
              Registers exactly this preview (it expires {ageOf(preview.expiresAt) === 'just now' ? 'soon' : `at ${new Date(preview.expiresAt).toLocaleTimeString()}`}). The first use of the server asks until you approve it.
            </span>
          </div>
          {pol === null ? (
            <p data-testid="mcp-add-no-matrix" className="wk-field-note">Policy previews are unavailable. Your access rules still apply after saving.</p>
          ) : (
            <>
              {pol.withdrawOnSave.length > 0 && (
                <p data-testid="mcp-add-withdraw" className="" style={{ color: 'var(--status-warn)' }}>
                  Saving withdraws these approvals, because a tool&rsquo;s schema changed: {pol.withdrawOnSave.join(', ')}. Their next call asks again.
                </p>
              )}
              <ul className="flex flex-col gap-2">
                {pol.tools.map((t) => (
                  <li key={t.subject} data-testid="mcp-add-preview-tool" data-subject={t.subject} data-class={t.class} className="flex flex-col gap-1">
                    <span className="flex items-center gap-2">
                      <span className="" style={{ color: 'var(--ink-high)' }}>{t.tool}</span>
                      <Badge text={t.class} style={{ color: 'var(--status-warn)' }} />
                    </span>
                    <PolicyMatrix tool={t} roles={pol.roles} seats={pol.seats} mode={mode} navigate={navigate} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function McpToolsPage({ navigate, search }: { navigate: Navigate; search: string }): React.ReactElement {
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const [mode, setMode] = useState<McpRunMode>('balanced');
  const [adding, setAdding] = useState(false);
  /** (studio#1525) The saved server whose secret the form is replacing (or adding): its name, and what was offered. */
  const [rotating, setRotating] = useState<{ name: string; action: 'replace' | 'add' } | null>(null);
  /** The secret form open NOW, for a save that lands after its own form moved on (its callback is that form's). */
  const rotatingNow = useRef(rotating);
  rotatingNow.current = rotating;
  /** The servers with a rotate save in flight: a re-read never closes (or re-keys) their form until it settles. */
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  /** The server the rotate form was last shown for: what it keeps showing while its save is in flight. */
  const shownRotate = useRef<McpServer | null>(null);
  const [busy, setBusy] = useState(false);
  /** `said`: the text is the page's own sentence (not crew's words), so the banner shows it rather than folding it into
   *  Technical details. */
  const [note, setNote] = useState<{ ok: boolean; text: string; said?: true } | null>(null);
  const deepLinked = readMcpServerDeepLink(search);
  const view: McpView = readMcpView(search);
  const project = ambientProjectId('', search);
  // `?new=1` (Add an MCP server beside the sidebar's MCP) opens the form once; the address drops it.
  useEffect(() => {
    if (new URLSearchParams(search).get('new') !== '1') return;
    setRotating(null);
    setAdding(true);
    navigate(withProject(mcpPath(), project), { replace: true });
  }, [search, navigate, project]);
  const inspector = withProject(mcpInspectPath(), project);
  const [usageFilter, setUsageFilter] = useState<McpUsageFilter>(DEFAULT_USAGE_FILTER);
  const [usageRefresh, setUsageRefresh] = useState(0);
  const [openServers, setOpenServers] = useState<Set<string>>(() => new Set(deepLinked !== null ? [deepLinked] : []));
  const inspectorInstalled = useInspectorInstalled();
  // codex r1 on #1303: the registry is read once per tab and kept by its events, which a dropped socket misses (no
  // replay). Opening this page re-reads a registry older than the run plugins' freshness window, and Refresh always
  // does, so a plugin installed meanwhile brings the row's Inspect back. listEditors shares a read already in flight.
  useEffect(() => {
    if (useEditors.getState().state === 'ready' && Date.now() - lastEditorsRead() >= REGISTRY_FRESH_MS) void listEditors().catch(() => undefined);
  }, []);

  // Only the latest load may land: an older, slower answer never overwrites a newer one.
  const loadSeq = useRef(0);
  const load = useCallback(async (): Promise<void> => {
    const seq = ++loadSeq.current;
    try {
      const servers = await mcpApi.servers();
      // The matrix and the approvals are S6; a daemon with the registry but not them still lists servers.
      // Usage is S7: a daemon without it still lists servers, without the usage line.
      const [policies, approvals, usage] = await Promise.all([
        mcpApi.policies({}).catch(() => null),
        mcpApi.approvals().catch(() => null),
        mcpApi.usage(DEFAULT_USAGE_FILTER).catch(() => null),
      ]);
      if (seq !== loadSeq.current) return;
      setState({ kind: 'loaded', servers, policies, approvals, usage });
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setState(isMcpUnsupported(e) ? { kind: 'unsupported' } : { kind: 'failed', message: msg(e), errorKind: readErrorKind(e) });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (deepLinked !== null) setOpenServers((cur) => new Set([...cur, deepLinked]));
  }, [deepLinked]);

  // (studio#1525) A server removed, or no longer offering the secret action it was opened for (another save made its
  // secret an env: reference, say), closes its rotate form: the form never turns into another one under the person.
  const rotatingGone = rotating !== null && state.kind === 'loaded' && !saving.has(rotating.name)
    && (() => { const s = state.servers.servers.find((x) => x.name === rotating.name); return s === undefined || secretAction(s) !== rotating.action; })();
  useEffect(() => {
    if (!rotatingGone || rotating === null) return;
    setRotating(null);
    // It knows only that the server changed: it says nothing about any save.
    setNote({ ok: false, text: `${rotating.name} changed, so its secret form closed.`, said: true });
  }, [rotatingGone, rotating]);

  const onAct = useCallback((label: string, fn: () => Promise<unknown>): void => {
    setBusy(true);
    setNote(null);
    void fn()
      .then(() => setNote({ ok: true, text: `${label}.` }))
      .catch((e: unknown) => setNote({ ok: false, text: `${label} failed: ${msg(e)}` }))
      // Actions stay disabled until the server's answer is on screen, so no control acts on the
      // pre-action state.
      .finally(() => { void load().finally(() => setBusy(false)); });
  }, [load]);

  const loaded = state.kind === 'loaded' ? state : null;
  const pending = loaded?.approvals?.pending;
  const pendingWrites = (pending ?? []).filter((p) => p.needs.includes('write')).length;
  const pendingFirst = useMemo(() => new Set((pending ?? []).filter((p) => p.needs.includes('first-use')).map((p) => p.server)).size, [pending]);

  return (
    <div className="wk-pg-mcp-scroll">
      <PageFrame data-testid="mcp-tools-page" title={PAGE_NAMES.mcp} intro="Choose the tools your helpers can use and when they need your approval."
        actions={<>
          {/* Steering opens the Policies list on its MCP choice: the rules that govern MCP calls. */}
          <a className="wk-btn wk-btn--secondary" href={policiesPath(null, true)} onClick={(e) => { e.preventDefault(); navigate(policiesPath(null, true)); }} data-testid="mcp-steering-link">Steering</a>
          <a className="wk-btn wk-btn--secondary" href={inspector} onClick={(e) => { e.preventDefault(); navigate(inspector); }} data-testid="mcp-inspector-link">Inspector</a>
          {view === 'servers' && loaded !== null && !adding && rotating === null && <button type="button" data-testid="mcp-add-open" onClick={() => setAdding(true)} className="wk-btn wk-btn--primary">Add existing server</button>}
          <button type="button" className="wk-btn wk-btn--secondary" onClick={() => { void load(); setUsageRefresh((n) => n + 1); void listEditors().catch(() => undefined); }}>Refresh</button>
        </>}>
        {view === 'servers' && <div className="wk-pg-mcp-mode">
          <p className="wk-field-label">When helpers use tools</p>
          <div data-testid="mcp-mode-option"><Segmented data-testid="mcp-mode" label="When helpers use tools" value={mode} options={MODES.map(m => ({value:m,label:MODE_LABELS[m]}))} onChange={setMode} /></div>
        </div>}

        <div data-testid="mcp-view-tab"><Tabs data-testid="mcp-view" aria-label="MCP tools view" idBase="mcp-tools" active={view} tabs={[{id:'servers',label:'Servers'},{id:'usage',label:'Usage'}]} onChange={v => navigate(withProject(v === 'usage' ? mcpUsagePath() : mcpPath(), project))} /></div>

        {view === 'usage' && <McpUsage navigate={navigate} filter={usageFilter} onFilter={setUsageFilter} refreshKey={usageRefresh} />}

        {view === 'servers' && state.kind === 'loading' && <Skeleton data-testid="mcp-loading" />}
        {view === 'servers' && state.kind === 'unsupported' && (
          <EmptyState data-testid="mcp-unsupported" title="MCP tools are unavailable in this version" body="Update Studio’s service to register servers here." />
        )}
        {view === 'servers' && state.kind === 'failed' && (
          <StateBanner data-testid="mcp-error" kind={state.errorKind} what="MCP tools" error={state.message} onRetry={() => void load()} />
        )}

        {view === 'servers' && note !== null && (note.ok || state.kind !== 'failed') && (
          <div data-testid="mcp-note" data-ok={note.ok}>
            {note.ok ? <p>{note.text}</p> : <StateBanner kind={readErrorKind(note.text)} what="the change" error={note.text} said={note.said === true ? note.text : null} onRetry={() => { setNote(null); void load(); }} />}
          </div>
        )}

        {view === 'servers' && loaded !== null && adding && (
          <AddServerPanel
            mode={mode}
            navigate={navigate}
            saved={loaded.servers.servers.map((sv) => sv.name)}
            onClose={() => setAdding(false)}
            onSaved={(name) => {
              setAdding(false);
              setNote({ ok: true, text: `Saved ${name}. Its first use asks until you approve it.` });
              setOpenServers((cur) => new Set([...cur, name]));
              void load();
            }}
          />
        )}

        {view === 'servers' && loaded !== null && rotating !== null && (() => {
          // While its save is in flight the form stays as it was shown; a re-read meanwhile is judged once it settles.
          const s = saving.has(rotating.name) && shownRotate.current?.name === rotating.name
            ? shownRotate.current
            : loaded.servers.servers.find((x) => x.name === rotating.name);
          // Gone, or no longer offering what was opened: the effect above closes the form.
          if (s === undefined || secretAction(s) !== rotating.action) return null;
          shownRotate.current = s;
          const replacing = rotating.action === 'replace';
          return (
            <AddServerPanel
              // The form is the saved server's: when another save changes it, the form opens fresh on the new one.
              key={savedServerPrint(s)}
              rotate={s}
              mode={mode}
              navigate={navigate}
              saved={loaded.servers.servers.map((sv) => sv.name)}
              onClose={() => setRotating(null)}
              onSaving={(on) => setSaving((cur) => {
                const next = new Set(cur);
                if (on) next.add(s.name); else next.delete(s.name);
                return next;
              })}
              onStale={(why) => {
                if (why === 'unknown') {
                  // The form's preview may be spent: close it, and show the registry as it is now.
                  setRotating((cur) => (cur !== null && cur.name === s.name ? null : cur));
                  setNote({ ok: false, text: rotateUnknownMessage(s.name), said: true });
                } else {
                  setNote({ ok: false, text: rotateStaleMessage(s.name), said: true });
                }
                void load();
              }}
              onSaved={(name, current) => {
                // A save that finished after its form moved on records what it wrote, and leaves the form that is
                // open now (a newer one, or this one after an edit) as it is. Except an Add form for the server this
                // save just gave a secret: it no longer has none, so that form is closed here, under the success note,
                // rather than by the drift check, which would say nothing was saved.
                const open = rotatingNow.current;
                const addGone = !current && open !== null && open.name === name && open.action === 'add';
                if (current || addGone) setRotating(null);
                const wrote = replacing ? `Replaced the secret for ${name}. Its next call uses the new value.` : `Added a secret to ${name}.`;
                setNote({ ok: true, text: addGone ? `${wrote} The form you were in closed without using what it held: ${name} has a secret now, so change it with Replace secret….` : wrote });
                void load();
              }}
            />
          );
        })()}

        {view === 'servers' && loaded !== null && (
          <>
            {(pendingFirst > 0 || pendingWrites > 0) && (
              <p data-testid="mcp-pending" data-first-use={pendingFirst} data-write={pendingWrites} className="rounded px-3 py-2" style={{ color: 'var(--status-gate)' }}>
                {pendingFirst > 0 && `${pendingFirst} server${pendingFirst === 1 ? '' : 's'} not yet approved for first use`}
                {pendingFirst > 0 && pendingWrites > 0 && ' · '}
                {pendingWrites > 0 && `${pendingWrites} write tool${pendingWrites === 1 ? '' : 's'} ask in Gate by risk`}
                . A call that asks does not run until you approve it from that server’s or tool’s More actions menu.
              </p>
            )}
            {loaded.policies === null && loaded.servers.servers.length > 0 && (
              <p data-testid="mcp-no-policies" className="" style={{ color: 'var(--status-warn)' }}>
                Policy previews are unavailable in this version of Studio’s service.
              </p>
            )}
            {loaded.servers.servers.length === 0 ? (
              <EmptyState data-testid="mcp-empty" title="No MCP servers registered" body="Add an existing server so your helpers can use its tools." />
            ) : (
              <ul data-testid="mcp-servers" className="flex flex-col gap-2">
                {loaded.servers.servers.map((s) => (
                  <ServerRow
                    key={s.name}
                    server={s}
                    policies={loaded.policies}
                    usage={loaded.usage}
                    open={openServers.has(s.name)}
                    onToggle={() => {
                      setOpenServers((cur) => {
                        const next = new Set(cur);
                        if (next.has(s.name)) next.delete(s.name); else next.add(s.name);
                        return next;
                      });
                    }}
                    mode={mode}
                    busy={busy}
                    onAct={onAct}
                    onReread={() => { void load(); }}
                    navigate={navigate}
                    project={project}
                    inspectable={inspectorInstalled !== false}
                    onSecret={(sv) => {
                      const action = secretAction(sv);
                      if (action === null) return;
                      setAdding(false);
                      setRotating({ name: sv.name, action });
                    }}
                  />
                ))}
              </ul>
            )}

            {helperDiscovered(loaded.servers.discovered).length > 0 && (
              <section data-testid="mcp-discovered" className="wk-card flex flex-col gap-1">
                <SectionTitle>Discovered tools</SectionTitle>
                <p className="" style={{ color: 'var(--ink-dim)' }}>
                  Found in your helpers’ own settings. Helpers don’t use a server from there; to use one, add it here with “Add existing server”.
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {helperDiscovered(loaded.servers.discovered).map((d) => (
                    <li key={`${d.cli}-${d.origin}-${d.name}`}>
                      <Badge
                        testid="mcp-discovered-server"
                        text={`${d.name} · ${seatLabel({key:d.cli})} · helper settings${d.managed ? ' · managed' : ''}`}
                        style={{ color: 'var(--status-fail)' }}
                        title="Found in helper settings"
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </PageFrame>
    </div>
  );
}
