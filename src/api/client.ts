import { observeRequest } from '../usage/collector.js';
import { seatsLeftOut } from '../board/leftOut.js';
import { useLaunchNotices } from '../store/launchNotices.js';
import type { SearchResponse, SearchType } from './search.js';
import type {
  ActivityPage,
  AttachMemberBody,
  AuditPage,
  ChatDetailResponse,
  ChatListResponse,
  ChatMessageResponse,
  ChatOpenBody,
  ChatOpenResponse,
  ChatSeatOutcome,
  ChatSeatRefusal,
  CodeGraphNode,
  CoreEvent,
  CreateProjectBody,
  DeliverRunResult,
  RunPullRequest,
  RedeliverRunResult,
  GateDecision,
  GateInfo,
  HealthResponse,
  LaunchBodyWithDeliver,
  OnboardRef,
  LinkedIssuesPreviewBody,
  LinkedIssuesPreviewResponse,
  OpenTerminalBody,
  SeatSessionBody,
  SeatSessionResponse,
  SeatContainerLoginOutcome,
  SeatContainerLoginResponse,
  SeatContainerLogoutResponse,
  Project,
  ProjectDetail,
  ProjectMember,
  RepoEntry,
  RepoGraphResponse,
  RosterResponse,
  SessionView,
  ElicitationInfo,
  ElicitationResponse,
  UpdateProjectBody,
} from './types.js';

import { ApiError, apiStatus } from './errors.js';
import { useCapabilities } from '../store/capabilities.js';
import { connectionGen, gateGen, useGateStore, type OpenGate } from '../store/gates.js';
import type { GuidanceUpdate } from './guidance.js';
import type { ElicitationAnswerBody } from './ask.js';
import type { ChatAttachmentUploadResponse, ChatCloseResponse, ChatHistoryPage, ChatMessagesResponse } from './chatHistory-wire.js';
import type { ChatMessageContext, ChatProposalDecisionBody, ChatProposalDecisionResponse } from './chatArtifacts-wire.js';
import type { PersonProposalBody, PersonProposalResponse, PersonRevisionBody, ReshapeRunBody, ReshapeRunResponse } from 'wicked-crew-api-types';
import { noteCrewAnswer } from './crewHeard.js';

export type * from './types.js';

/**
 * DES-CATALOG-002 §4.6 (api-types 0.192.0 `ChatOpenBody.accepts` / `ChatMessageBody.accepts`): what this client renders.
 * Studio draws job proposals as wicked's passage, so it declares `accepts: ['job']` on a chat's open and on each
 * message — crew makes a job proposal only for a chat whose newest declaration accepts it, and otherwise tells the seat
 * to point at a command. ONLY where `GET /health.capabilities.chatJobProposals` is true: an older daemon's strict body
 * would refuse the field, so it gets exactly today's request.
 */
/** `POST /repos` → 201 (crew 0.18.2 adds `projectAttached` / `projectAttachError` for a `projectId`). */
export interface RegisterRepoAnswer {
  repo: RepoEntry;
  onboardRunId: string | null;
  onboardError?: string;
  projectAttached?: boolean;
  projectAttachError?: string;
}

/** `POST /repos` options beyond the location and project (studio#1083). */
export interface RegisterRepoOpts {
  /** `false`: no Capture learnings job follows this onboarding (crew#552's one-off opt-out). */
  autoCapture?: boolean;
}

function jobAccepts(): { accepts?: Array<'job' | 'onboard' | 'cut'> } {
  const caps = useCapabilities.getState();
  // (crew 0.18.2) `onboard`: studio draws a chat's "add a repository" card; only where crew advertises it.
  // (crew#1814) `cut`: studio draws a chat's "change the video" card; only where crew advertises it.
  const accepts = [...(caps.chatJobProposals ? ['job' as const] : []), ...(caps.chatOnboard ? ['onboard' as const] : []), ...(caps.chatCut ? ['cut' as const] : [])];
  return accepts.length > 0 ? { accepts } : {};
}
export { sessionGuidance, type GuidanceUpdate } from './guidance.js';
export { ApiError, apiStatus, apiWire, isRouteAbsent, translateWireError } from './errors.js';

/**
 * Origin-aware API base resolution (DES-STUDIO-SERVING-001 §4.2).
 *
 * - Prod / daemon-served (same-origin): derive from `window.location`, so the
 *   SPA calls whatever origin/port the daemon actually bound (`--port`/`CREW_PORT`
 *   "just work"; no hardcoded `7701` literal ships in the bundle).
 * - Dev (:4200 split): `VITE_API_HOST` (Vite env, set in `.env.development`)
 *   overrides both REST and WS so the dev server points at `127.0.0.1:7701`.
 */
function devApiHost(): string | undefined {
  const host = import.meta.env?.VITE_API_HOST;
  return typeof host === 'string' && host.length > 0 ? host : undefined;
}

/** REST base, e.g. `http://127.0.0.1:7701/api/v1`. */
export function apiBase(): string {
  const dev = devApiHost();
  if (dev) return `http://${dev}/api/v1`;
  return `${window.location.origin}/api/v1`;
}

/** WS origin, e.g. `ws://127.0.0.1:7701`. */
export function wsBase(): string {
  const dev = devApiHost();
  if (dev) return `ws://${dev}`;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}`;
}

/**
 * The dedicated per-terminal WS channel (DES-TERMINAL-001 §6): raw PTY bytes flow
 * both ways over it — xterm keystrokes in, PTY output out. Distinct from the
 * daemon's `/ws` CoreEvent fan-out.
 */
export const terminalWsUrl = (id: string): string =>
  `${wsBase()}/ws/terminals/${encodeURIComponent(id)}`;

/** The largest gate-answer body sent with `keepalive` (under the browser's 64 KiB shared budget). */
export const KEEPALIVE_MAX_BYTES = 48 * 1024;

/** The catalog route New job reads (wf-catalog WIRE). */
export const WORKFLOW_CATALOG_PATH = '/workflows/catalog';

// WebKit may reconnect live subscriptions as it tears down the old document.
// Cancel only transient reads. Decisions and attachment uploads must finish.
let pageReads: AbortController | undefined;
let pendingExit: Promise<void> | undefined;
if (typeof window !== 'undefined' && typeof AbortController !== 'undefined') {
  pageReads = new AbortController();
  // WebKit cancels in-flight reads before pagehide. A cancelled request
  // otherwise frees a slot for another read in a document already leaving.
  // Cross-document loads can take seconds under load. Restarting after
  // 500 ms lets the whole question queue fail against the departing page.
  // Input in this document means the operator stayed. The
  // watchdog also covers a cancelled navigation without further input.
  let settle: (() => void) | undefined;
  window.addEventListener('beforeunload', (event) => {
    if (event.defaultPrevented || pendingExit) return;
    pendingExit = new Promise<void>(resolve => {
      const resume = () => settle?.();
      const timeout = window.setTimeout(resume, 10_000);
      window.addEventListener('pointerdown', resume, true);
      window.addEventListener('keydown', resume, true);
      settle = () => {
        window.clearTimeout(timeout);
        window.removeEventListener('pointerdown', resume, true);
        window.removeEventListener('keydown', resume, true);
        pendingExit = undefined;
        settle = undefined;
        resolve();
      };
    });
  });
  window.addEventListener('pagehide', () => { pageReads?.abort(); settle?.(); });
  window.addEventListener('pageshow', () => {
    if (pageReads?.signal.aborted) pageReads = new AbortController();
    settle?.();
  });
}

// A saved file can open inside a long conversation. Fetching history for
// every job at normal priority can queue the selected editor for seconds.
// These are browser scheduling hints only. Always issue every read, and
// leave approvals, questions, writes and explicit priorities alone.
export function savedFileReadHints(path: string, init?: RequestInit): Pick<RequestInit, 'priority'> {
  if ((init?.method ?? 'GET').toUpperCase() !== 'GET' || init?.keepalive || init?.priority !== undefined) return {};
  const { pathname, search, hash } = window.location;
  if (!/^\/s\/[^/]+\/a\/[^/]+\/?$/.test(pathname) || hash || new URLSearchParams(search).has('jump')) return {};
  const [resource = ''] = path.split('?', 1);
  if (/^\/editors(?:\/|$)|^\/interactive\/|^\/projects\/[^/]+\/interactive\//.test(resource)) return { priority: 'high' };
  if (/^\/runs\/[^/]+\/(?:team|events|inventory|learnings|units\/[^/]+\/output)$/.test(resource)
      || resource === '/audit' || resource === '/watch') return { priority: 'low' };
  return {};
}

/**
 * G19 request volume: the same `GET /runs/:id/team` or `/runs/:id/events` asked while it is still on its way shares that
 * one request (two surfaces mounting together each paid one). Nothing outlives the answer: the entry goes the moment the
 * request settles, so no later read is served from it. A write (any non-GET) bumps the epoch when it starts and again
 * when it settles, and a read joins only a request begun in the current epoch: a read asked after a decision is never
 * handed an answer to a question asked before it. The same holds for a read begun before the connection dropped. Only a bare read with no signal, headers or body is shared.
 */
const SHARED_READ = /^\/runs\/([^/?#]+)\/(?:team|events)(?:\?[^#]*)?$/;
// A new gate can arrive without a write in this window. Compare the opening
// at request time, including a late refinement from the daemon. Its prompt
// stays in the store and never becomes part of a request or cache key.
const sharedReads = new Map<string, { gate: OpenGate | undefined; result: Promise<unknown> }>();
let writeEpoch = 0;

export function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  if ((init?.method ?? 'GET').toUpperCase() !== 'GET') {
    writeEpoch += 1;
    return fetchOnce<T>(path, init).finally(() => { writeEpoch += 1; });
  }
  const match = init === undefined ? SHARED_READ.exec(path) : null;
  if (match === null) return fetchOnce<T>(path, init);
  let id: string;
  try { id = decodeURIComponent(match[1]!); } catch { return fetchOnce<T>(path, init); }
  const gate = useGateStore.getState().gates[id];
  const key = `${apiBase()} ${writeEpoch} ${connectionGen} ${gateGen(id)} ${path}`;
  const pending = sharedReads.get(key);
  if (pending !== undefined && pending.gate === gate) return pending.result as Promise<T>;
  const read = fetchOnce<T>(path).finally(() => { if (sharedReads.get(key)?.result === read) sharedReads.delete(key); });
  sharedReads.set(key, { gate, result: read });
  return read;
}

async function fetchOnce<T>(path: string, init?: RequestInit): Promise<T> {
  // Only advertise a JSON body when we actually send one — Fastify v5 rejects
  // an empty body with Content-Type: application/json (FST_ERR_CTP_EMPTY_JSON_BODY),
  // which would 400 every bodyless POST (cancel / resume). This bit us before.
  // A multipart body (FormData) sets its own Content-Type, boundary included.
  const headers =
    init?.body !== undefined && init?.body !== null && !(typeof FormData !== 'undefined' && init.body instanceof FormData)
      ? { 'Content-Type': 'application/json', ...init?.headers }
      : { ...init?.headers };
  const report = observeRequest(path, init?.method);
  const reads = (init?.method ?? 'GET').toUpperCase() === 'GET' && !init?.keepalive ? pageReads : undefined;
  if (reads && pendingExit) await pendingExit;
  if (reads?.signal.aborted) throw new DOMException('Page closed', 'AbortError');
  let signal = init?.signal;
  if (reads && !signal) signal = reads.signal;
  else if (reads && signal && typeof AbortSignal.any === 'function') signal = AbortSignal.any([reads.signal, signal]);
  let res: Response;
  try {
    res = await fetch(apiBase() + path, { ...init, ...savedFileReadHints(path, init), headers, ...(signal ? { signal } : {}) });
  } catch (err) {
    if (!signal?.aborted) report?.(false);
    throw err;
  }
  report?.(res.ok);
  // wicked-crew#1950: crew answered (the Nerve Center tells a slow crew from an unreachable one by it).
  noteCrewAnswer(res.status);
  if (!res.ok) {
    const text = await res.text();
    let msg: string;
    let parsed: unknown;
    try {
      const body = JSON.parse(text) as { error?: unknown; message?: unknown };
      parsed = body;
      const raw = body.error ?? body.message ?? text;
      msg = typeof raw === 'string' ? raw : JSON.stringify(raw);
    } catch { msg = text; }
    if (!msg) msg = res.statusText;
    // EC33 (DES-UX-001 §7.10): the raw `API NNN:` framing never reaches the
    // DOM — ApiError's message is the translated operator sentence; matchers
    // read the typed `status`/`wire` fields instead of parsing a prefix. The
    // parsed body rides along for the fields a refusal carries beside its
    // sentence (a skills 409's `revision`).
    throw new ApiError(res.status, msg, parsed);
  }
  // A 204 has no body to parse (crew's `DELETE /tracker-links/:id`): the caller gets `undefined`.
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/**
 * Fetch a run's evidence bundle (`GET /runs/:id/evidence`) and hand it to the
 * browser as a file download.
 *
 * Deliberately NOT an `apiFetch` call: the response is an attachment the operator
 * keeps, not a JSON body the UI renders. The daemon names the file via
 * `Content-Disposition`; the `<run-id>-evidence.json` fallback keeps the download
 * named sensibly if a proxy strips the header.
 */
export async function downloadRunEvidence(runId: string): Promise<void> {
  const res = await fetch(`${apiBase()}/runs/${encodeURIComponent(runId)}/evidence`);
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      const body = JSON.parse(text) as { error?: unknown };
      if (typeof body.error === 'string') msg = body.error;
    } catch { /* not JSON — keep the raw text */ }
    throw new ApiError(res.status, msg || res.statusText);
  }
  const filename =
    /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1]
    ?? `${runId.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 128)}-evidence.json`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick — revoking synchronously can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The daemon `/api/v1` surface, re-pointed onto the run model (DES-STUDIO-001
 * §2). `session`/`phase` verbs are gone; every call is a thin wrapper over one
 * daemon endpoint backed by one core-ts method.
 */
export const api = {
  /** Global search (crew `GET /search`, api-types 0.127.0): grouped, ranked hits over every major
   *  entity. A daemon without the route answers the bare 404 (`isRouteAbsent`). */
  search: (q: string, opts: { types?: readonly SearchType[]; limit?: number; cursor?: string | null; signal?: AbortSignal } = {}) => {
    const p = new URLSearchParams({ q });
    if (opts.types !== undefined && opts.types.length > 0) p.set('types', opts.types.join(','));
    if (opts.limit !== undefined) p.set('limit', String(opts.limit));
    if (opts.cursor !== undefined && opts.cursor !== null) p.set('cursor', opts.cursor);
    return apiFetch<SearchResponse>(`/search?${p.toString()}`, opts.signal !== undefined ? { signal: opts.signal } : undefined);
  },

  /** Run list, actionable-first (daemon-sorted). Reconciles the daemon gate cache.
   *  Archived runs are excluded server-side by default (crew#265); pass `includeArchived`
   *  to get the complete history. */
  listRuns: (includeArchived?: boolean, signal?: AbortSignal) =>
    apiFetch<{ runs: SessionView[] }>(includeArchived ? '/runs?include=archived' : '/runs',
      // On older browsers keep the page teardown signal if the two cannot be combined.
      signal !== undefined && typeof AbortSignal.any === 'function' ? { signal } : undefined),
  /** The runs that answered one interactive document (`GET /runs?doc=<id>`, crew's doc↔run index): "Ask about this"
   *  finds the chat a document was made in from its draft run's `chat_id` (DES-CHAT-ARTIFACTS-001 §6.3). */
  listRunsForDoc: (docId: string) =>
    apiFetch<{ runs: SessionView[] }>(`/runs?doc=${encodeURIComponent(docId)}`),

  /** Archive (or unarchive) a TERMINAL run (crew#265) — write-off, not delete.
   *  404 unknown; 409 when the run is non-terminal. */
  archiveRun: (id: string, archived: boolean, note?: string) =>
    apiFetch<{ runId: string; archived: boolean }>(`/runs/${encodeURIComponent(id)}/archive`, {
      method: 'POST',
      body: JSON.stringify(note === undefined ? { archived } : { archived, note }),
    }),

  /**
   * Resolve an unresolved run (crew api-types 0.140.0, `capabilities.attentionRanked`): archive it
   * with a reason (required), or close it as superseded by another run. A run parked at a gate is
   * stopped first; a running job is refused (409).
   */
  resolveRun: (id: string, body: { action: 'archive'; reason: string } | { action: 'superseded'; by: string; reason?: string }) =>
    apiFetch<{ runId: string; action: 'archive' | 'superseded'; archived: true; cancelled: boolean; note: string }>(`/runs/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** One run's detail (`SessionView`). */
  getRun: (id: string) => apiFetch<{ run: SessionView }>(`/runs/${encodeURIComponent(id)}`),

  /**
   * The daemon's audit trail filtered to one run (`GET /audit?runId=`, newest
   * first) — the system of record for "who launched that run" (DES-UX-001 §3.2;
   * crew routes.ts:266/570). One fetch per detail view, cached per run id in
   * the provenance store — the §3.3-sanctioned exception, named in its AC.
   */
  getAudit: (runId: string) =>
    apiFetch<AuditPage>(`/audit?runId=${encodeURIComponent(runId)}`),

  /**
   * The audit trail filtered by ACTION (`GET /audit?action=`, newest first —
   * crew routes.ts:292 accepts `?runId=` / `?action=` / `?limit=`). The work
   * chronicle's guidance summary reads `gate.decided` this way — ONE request,
   * gesture-gated, filtered client-side to the project's runs (DES-UX-002
   * §3.3; a `?projectId=` filter does not exist on this wire, §10).
   */
  getAuditByAction: (action: string, limit?: number) =>
    apiFetch<AuditPage>(`/audit?action=${encodeURIComponent(action)}${limit !== undefined ? `&limit=${Math.max(1, Math.floor(limit))}` : ''}`),

  /**
   * The audit trail since an instant (`GET /audit?since=<epoch ms>`, crew#677 — inclusive,
   * newest first) — the handover's "what the system did for you". A daemon predating
   * `since` ignores it and answers the newest page of the whole trail, so callers filter
   * on `ts` themselves too.
   */
  getAuditSince: (since: number, limit = 200) =>
    apiFetch<AuditPage>(`/audit?since=${Math.max(0, Math.floor(since))}&limit=${limit}`),

  /** A run's durably-persisted event trail (`GET /runs/:id/events`). Used to backfill the event
   * store on a reload with no live `/ws` replay so Burn/insight panels are not empty (FINDING-013).
   * Rejects (503) when the engine build has no event-log binding — callers treat that as "no backfill". */
  getRunEvents: (id: string, types?: readonly string[], opts?: { fresh?: boolean }) =>
    // `fresh`: this read classifies a decision (an escalation, a held turn), so it is never joined to a read begun earlier
    // (G19 in-flight sharing, `apiFetch`): a request with an init is its own.
    apiFetch<{ events: CoreEvent[] }>(`/runs/${encodeURIComponent(id)}/events${types !== undefined && types.length > 0 ? `?type=${types.map(encodeURIComponent).join(',')}` : ''}`,
      opts?.fresh === true ? { cache: 'no-store' } : undefined),

  /** The acceptance view (`GET /runs/:id/acceptance`): the QE gate plus — on crew ≥ 0.8 — the
   * conformance section (run-scoped governance claims with wiki-rule citations + enforcement
   * honesty). Callers treat a missing `conformance` as "older daemon" and fall back (AW-18). */
  getRunAcceptance: (id: string) =>
    apiFetch<import('./types.js').RunAcceptanceView>(`/runs/${encodeURIComponent(id)}/acceptance`),

  /** Whether each enumerating step's inventory is complete (`GET /runs/:id/inventory`, crew#721).
   * Rejects on a daemon without the route (404) — callers render nothing then. */
  getRunInventory: (id: string) =>
    apiFetch<import('./types.js').RunInventoryResponse>(`/runs/${encodeURIComponent(id)}/inventory`),

  /** Launch a run → the new run id. (`LaunchBodyWithDeliver` = `LaunchRunBody`
   *  with 0.18.0's widened `deliver: 'pr' | 'none'` — see api/types.ts.) */
  launchRun: (body: LaunchBodyWithDeliver) =>
    apiFetch<{ runId: string }>('/runs', { method: 'POST', body: JSON.stringify(body) }).then((out) => {
      // Every launcher goes through here, so the helpers crew left off are kept for the job's session in one place.
      useLaunchNotices.getState().noteLeftOut(out.runId, seatsLeftOut(out).map((s) => s.why).filter((w) => w !== ''), body.chatId ?? null);
      return out;
    }),

  /** (studio#1150) The human gates a launch of `body` would keep — crew's one decision, the same one `POST /runs`
   *  makes (api-types 0.212.0). Nothing is launched. Rejects on an older daemon (404): show nothing then. */
  previewLaunchPosture: (body: import('../board/launchPosture.js').LaunchPreviewBody) =>
    apiFetch<{ posture?: import('../board/launchPosture.js').LaunchPreviewPosture }>('/runs/preview', { method: 'POST', body: JSON.stringify(body) }),
  /** (J6 S1) The scope card of a domain model launch: `POST /runs/preview` with the scope and the repository (crew
   *  api-types 0.230.0). Nothing is launched and no model is called. */
  previewDomainScope: (body: { workflow: string; repoRef: string; domainScope: import('./domainModel-wire.js').DomainScope }, opts: { signal?: AbortSignal } = {}) =>
    apiFetch<import('./domainModel-wire.js').DomainPreviewResponse>('/runs/preview', { method: 'POST', body: JSON.stringify(body), ...(opts.signal !== undefined ? { signal: opts.signal } : {}) }),

  /**
   * What a workflow launch of `problem` WOULD append as linked issues (crew#825, crew ≥ 0.8.8): the
   * same read `POST /runs` does, nothing launched. Call only when `GET /health.capabilities
   * .linkedIssuesExclude === true`.
   */
  previewLinkedIssues: (body: LinkedIssuesPreviewBody) =>
    apiFetch<LinkedIssuesPreviewResponse>('/linked-issues/preview', { method: 'POST', body: JSON.stringify(body) }),

  /**
   * Post-hoc delivery (crew#393): lift a COMPLETED run's stranded worktree into
   * a PR — the same hardened script the deliver phase runs, idempotent (a
   * delivered run answers the same `prUrl` without re-running it). The only
   * body is the `approvalId` of the question a person answers (store/deliveryHeld.ts). Failure is LOUD: 404 unknown run; 409 not-completed / repo-less /
   * worktree-gone / in-flight / the script's own refusal (the message carries
   * the script's own words); 500 no verifiable PR URL or spawn failure.
   */
  deliverRun: (id: string, approvalId?: string) =>
    apiFetch<DeliverRunResult>(`/runs/${encodeURIComponent(id)}/deliver`, { method: 'POST', ...(approvalId === undefined ? {} : { body: JSON.stringify({ approvalId }) }) }),

  runPullRequest: (id: string) =>
    apiFetch<RunPullRequest>(`/runs/${encodeURIComponent(id)}/pr`),

  redeliverRun: (id: string, approvalId?: string) =>
    apiFetch<RedeliverRunResult>(`/runs/${encodeURIComponent(id)}/redeliver`, { method: 'POST', ...(approvalId === undefined ? {} : { body: JSON.stringify({ approvalId }) }) }),

  /**
   * The steering gate (§11.1). `{approve:true}` = approve; `{approve:true, amend}`
   * = approve-with-steer; `{approve:false}` = reject (cancels the run).
   */
  confirmGate: (id: string, decision: GateDecision) => {
    const body = JSON.stringify(decision);
    return apiFetch<{ status: string }>(`/runs/${encodeURIComponent(id)}/gate`, {
      method: 'POST',
      body,
      // studio#606 (3): this POST goes out only AFTER the undo window — the operator saw the
      // decision and let it land. On a slow daemon it can still be in flight when the tab closes;
      // `keepalive` lets it finish instead of dropping the answer with the page. The browser caps
      // keepalive bodies (64 KiB, shared), so a long note goes as an ordinary POST (codex r1) — the
      // in-flight unload warning still covers it.
      ...(new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES ? { keepalive: true } : {}),
    });
  },

  /** Cancel a running or paused run (the distinct third action, §11.1). */
  /** (crew api-types 0.161.0 `CancelRunRequest`) `reason` and `input` ride the `run.cancelled` audit line; with neither,
   *  the POST stays bodiless (an older crew reads no body). */
  cancelRun: (id: string, body?: { reason?: string; input?: 'voice' }) =>
    apiFetch<{ status: string }>(`/runs/${encodeURIComponent(id)}/cancel`, body !== undefined && (body.reason !== undefined || body.input !== undefined)
      ? { method: 'POST', body: JSON.stringify(body) }
      : { method: 'POST' }),

  /**
   * Upsert the run's ONE durable operator guidance note (CREW-UX-7, crew#312 —
   * DES-UX-002 §7.2's "CREW-UX-4", renamed; see api/guidance.ts). `''` clears;
   * 404 unknown run; a named 400 past the 8KB cap. Slice BE's write side of
   * the durable annotation layer — the read side is the DTO's `guidance` echo.
   */
  /**
   * (crew#1984, wicked-core#2023) Set a repository's own seat base image, or clear it with `null`: crew's
   * `PUT /repos/:id/seat-base`. Resolves to the engine's updated `RepoEntry` (its `seat_base_image` and
   * `seat_layers`, read as a bag: studio pins an api-types older than those fields). Refusals: 400
   * `seat_base_invalid` (the engine's words), 404 `repo_not_found`, 501 `repo_seat_base_unsupported`.
   */
  setRepoSeatBase: (repoId: string, image: string | null) =>
    apiFetch<RepoEntry>(`/repos/${encodeURIComponent(repoId)}/seat-base`, {
      method: 'PUT',
      body: JSON.stringify({ image }),
    }),

  putGuidance: (id: string, text: string) =>
    apiFetch<GuidanceUpdate>(`/runs/${encodeURIComponent(id)}/guidance`, {
      method: 'PUT',
      body: JSON.stringify({ text }),
    }),

  /** Advance a run: confirm-gate if paused, else resume from the cursor (§11.8). */
  resumeRun: (id: string) =>
    apiFetch<{ status: string }>(`/runs/${encodeURIComponent(id)}/resume`, { method: 'POST' }),

  /** A unit's captured transcript (string, or `null`). Pass the unit key (the suffix after `<run>:`). */
  // ── Chat sessions (crew#165): warm seats + group fan-out ─────────────────
  /** `projectId` files the chat into a project at open time (`crew.chat`
   *  membership, DES-PROJECT-001) — omitted = unfiled, the backend default.
   *  Since crew#502 (api-types 0.32.0) the body also SCOPES the chat: `repoRefs`
   *  (ids or names) or the project's `crew.repo` members become the seats' read
   *  roots, and the 201 states the resolved `scope` (studio#248). */
  openChat: (body: ChatOpenBody & { model?: string }) =>
    apiFetch<ChatOpenResponse>(`/chats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, ...jobAccepts() }),
    }),
  // `turnId` (api-types 0.38.0) is the daemon's id for the turn this send opened: every
  // `chatDelta` / `chatReply` / `chatCitations` frame that answers it is stamped with it, so a
  // verdict can be matched to the reply it belongs to rather than to the newest one. Absent on a
  // daemon predating the turn index.
  // `attachments` (api-types 0.137.0, `capabilities.chatAttachments`): ids from `uploadChatAttachments`;
  // never sent to a daemon without the capability (the caller holds the gate).
  // `context` (api-types 0.169.0, `capabilities.chatArtifacts.context`): what studio shows beside the message; never
  // sent to a daemon without the capability (the caller holds the gate; its strict body would refuse the field).
  sendChatMessage: (chatId: string, text: string, targets?: string[], attachments?: string[], context?: ChatMessageContext) =>
    apiFetch<ChatMessageResponse>(`/chats/${encodeURIComponent(chatId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        ...(targets !== undefined ? { targets } : {}),
        ...(attachments !== undefined && attachments.length > 0 ? { attachments } : {}),
        ...(context !== undefined && Object.keys(context).length > 0 ? { context } : {}),
        ...jobAccepts(),
      }),
    }),
  /** F-W1-005: re-seat NAMED seats on a LIVE chat — the engine's per-seat `chat_ensure` with the
   *  scope recorded at open, same pool key (crew ≥ 0.7.36 `POST /chats/:id/seats`; api-types 0.39.0
   *  types it). Answers the 201's shapes; 404 on an older daemon or a chat that is gone. */
  reseatChat: (chatId: string, clis: string[]) =>
    apiFetch<{ chatId: string; seats: ChatSeatOutcome[]; refused: ChatSeatRefusal[] }>(
      `/chats/${encodeURIComponent(chatId)}/seats`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clis }) },
    ),
  closeChat: (chatId: string) =>
    apiFetch<{ ok: boolean }>(`/chats/${encodeURIComponent(chatId)}`, { method: 'DELETE' }),
  /** A chat's warm seats (+ the scope recorded at open, `null` for a chat this daemon did not
   *  open — crew#502). Empty seats mean the chat is gone — the daemon does not 404 an unknown id. */
  getChatFollowUps: (chatId: string, runId: string, signal: AbortSignal) =>
    apiFetch<{ runId: string; shown: number; count: number; text: string }>(
      `/chats/${encodeURIComponent(chatId)}/followups/${encodeURIComponent(runId)}`, { signal }),
  getChat: (chatId: string) =>
    apiFetch<ChatDetailResponse & { model?: string | null; offeredActions?: unknown[] }>(`/chats/${encodeURIComponent(chatId)}`),
  /** Every live chat (FINDING-027). `idleSecs` is `number | null` — see the route's adapter. */
  listChats: () => apiFetch<ChatListResponse>(`/chats`),
  // ── The system chat's history, Close and attachments (DES-SYSTEM-CHAT; api-types 0.137.0) ──────
  /** The past and open system chats, newest first (`capabilities.chatList`). */
  listChatHistory: (opts: { limit?: number; cursor?: string | null; status?: 'all' | 'open' | 'closed' } = {}) => {
    const q = new URLSearchParams({ limit: String(opts.limit ?? 20), status: opts.status ?? 'all' });
    if (opts.cursor !== undefined && opts.cursor !== null && opts.cursor !== '') q.set('cursor', opts.cursor);
    return apiFetch<ChatListResponse & ChatHistoryPage>(`/chats?${q.toString()}`);
  },
  /** A chat's messages, open or closed (`capabilities.chatList`); 404 for an id with no history. */
  getChatMessages: (chatId: string) => apiFetch<ChatMessagesResponse>(`/chats/${encodeURIComponent(chatId)}/messages`),
  /** (api-types 0.170.0, DES-CHAT-ARTIFACTS-001 §4.3) Answer a chat's proposal: the only way one starts anything. A
   *  repeat of the same decision answers the stored result again, so a retry after a lost response is safe. */
  decideChatProposal: (chatId: string, pid: string, body: ChatProposalDecisionBody) =>
    apiFetch<ChatProposalDecisionResponse>(`/chats/${encodeURIComponent(chatId)}/proposals/${encodeURIComponent(pid)}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** (api-types 0.192.0, DES-CATALOG-002 §4.6; `capabilities.chatJobProposals`) A person's revision of the open job
   *  proposal (a token swap, a suggestion, a question's choice): crew merges it and writes a new proposal superseding
   *  the parent. 409 `proposal_stale` / `proposal_revising` / `catalog_changed`, 400 `edits_invalid`. */
  /** (api-types 0.192.0) A person-made proposal in the chat (a `/` pick, a typed command, a hand-off such as "Fix it as
   *  a bug" or "Try again"): crew resolves it and posts it as a new job; only the person's Start runs it. */
  proposeInChat: (chatId: string, body: PersonProposalBody) =>
    apiFetch<PersonProposalResponse>(`/chats/${encodeURIComponent(chatId)}/proposals`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reviseChatProposal: (chatId: string, body: PersonRevisionBody) =>
    apiFetch<PersonProposalResponse>(`/chats/${encodeURIComponent(chatId)}/proposals`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** (api-types 0.192.0/0.194.0, DES-CATALOG-002 §2.5; `capabilities.reshapeRun`) Start a run held at its first
   *  work-plan approval again as another shape, bound to the plan version it was offered on (`ord` + `planRev`). */
  reshapeRun: (runId: string, body: ReshapeRunBody) =>
    apiFetch<ReshapeRunResponse>(`/runs/${encodeURIComponent(runId)}/reshape`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** End a chat and KEEP its history (`capabilities.chatList`) — unlike `closeChat` (DELETE), which
   *  on that daemon also deletes it. Idempotent. */
  endChat: (chatId: string) => apiFetch<ChatCloseResponse>(`/chats/${encodeURIComponent(chatId)}/close`, { method: 'POST' }),
  /** Upload files to a chat (`capabilities.chatAttachments`); a message references the ids. */
  uploadChatAttachments: (chatId: string, files: readonly File[]) => {
    const form = new FormData();
    for (const f of files) form.append('file', f, f.name);
    return apiFetch<ChatAttachmentUploadResponse>(`/chats/${encodeURIComponent(chatId)}/attachments`, { method: 'POST', body: form });
  },

  /**
   * A unit's stored transcript.
   *
   * `output` is `null` whenever the daemon holds no transcript, and `outputUnavailable` then
   * says WHY — the unit was denied (deny-dominates stores no output past a deny), has not
   * finished, or the store disagrees with itself. Render that text rather than inventing a
   * message: "no transcript captured" is false for a denied unit, whose output was captured
   * and then deliberately not retained (FINDING-006).
   *
   * Optional because a daemon predating the field sends `{output: null}` alone — the studio
   * bundle is served BY the daemon, so that only happens against a separately-run older one,
   * and the callers fall back rather than render an empty pane.
   */
  getUnitOutput: (id: string, unitKey: string) =>
    apiFetch<{ output: string | null; outputUnavailable?: string; attempt?: number; latestAttempt?: number; attempts?: number[]; superseded?: boolean; partial?: boolean }>(
      `/runs/${encodeURIComponent(id)}/units/${encodeURIComponent(unitKey)}/output`,
    ),

  /** The daemon-cached gate prompt for a paused run (late-join reconcile, §3.3). */
  // F31: a gate read passes an abort signal (gateActions ends it after 10 s), so a hung request ends instead of holding
  // its read slot.
  getGate: (id: string, signal?: AbortSignal) => apiFetch<GateInfo>(`/runs/${encodeURIComponent(id)}/gate`, signal !== undefined ? { signal } : undefined),

  /** The run's open elicitation, or null when there is none (404 -> null, DES-002). */
  getElicitation: async (id: string, signal?: AbortSignal): Promise<ElicitationInfo | null> => {
    try {
      return await apiFetch<ElicitationInfo>(`/runs/${encodeURIComponent(id)}/elicitation`, signal ? { signal } : undefined);
    } catch (e) {
      // A 404 is the normal "nothing pending" answer, not a failure. Anything else propagates —
      // swallowing a 500 here would show an empty panel for a broken daemon. Matched on the
      // typed status (slice X2, EC33): the translated message no longer carries the number.
      if (apiStatus(e) === 404) return null;
      throw e;
    }
  },

  /** Answer an open elicitation. A 409 means our elicitationId was stale (DES-002 v0.22). */
  respondToElicitation: (id: string, body: ElicitationResponse | ElicitationAnswerBody) =>
    apiFetch<{ status: string }>(`/runs/${encodeURIComponent(id)}/elicitation`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** The council seats for the launch form. */
  /** `GET /roster`; with `refresh` the daemon re-runs that agent's sign-in check and waits for it (≤ 20 s, api-types 0.115.0 A3b). */
  getRoster: (refresh?: string) => apiFetch<RosterResponse>(refresh === undefined ? '/roster' : `/roster?refresh=${encodeURIComponent(refresh)}`),
  /** TR-W8: the watch feed (`GET /watch`, crew TR-W5a) — a late join's page, or one run's
   *  findings + coverage with `run`. A daemon before the registry 404s: callers read that as "no feed". */
  getWatch: (q: { run?: string; project?: string; kind?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const tail = qs.toString();
    return apiFetch<import('./watch-wire.js').WatchFeedResponse>(`/watch${tail === '' ? '' : `?${tail}`}`);
  },
  /** Each seat's week (`GET /roster/record`, crew#690) — the Health panel's weekly 1:1. */
  getSeatRecord: (days = 7, projectId?: string) =>
    apiFetch<import('./seatRecord.js').SeatRecordResponse & { project?: string }>(
      `/roster/record?days=${days}${projectId !== undefined ? `&project=${encodeURIComponent(projectId)}` : ''}`,
    ),

  /** Registered repos → the target-repo picker. */
  listRepos: () => apiFetch<{ repos: RepoEntry[] }>('/repos'),

  /** Register a local git repo and launch an onboarding run. Returns the repo and run id. */
  /** (crew 0.18.2) With `projectId` crew attaches the repo there and files its onboarding run (`projectAttached`), or says
   *  why not (`projectAttachError`); an older crew answers with neither. */
  /** (studio#1083, crew#552) `opts.autoCapture: false`: register and onboard only, with no chained Capture learnings
   *  job. Only the opt-out is ever sent: whether a capture follows otherwise is crew's (the setting, the project's). */
  registerRepo: (name: string, rootPath: string, projectId?: string, opts?: RegisterRepoOpts) =>
    apiFetch<RegisterRepoAnswer>('/repos', {
      method: 'POST',
      body: JSON.stringify({ name, rootPath, ...(projectId !== undefined ? { projectId } : {}), ...(opts?.autoCapture === false ? { autoCapture: false } : {}) }),
    }),

  /** Clone a remote git URL, register it, and launch an onboarding run.
   *  `checkoutPath` (absolute) overrides the daemon’s repositories folder (`<name>` in it). */
  cloneAndRegisterRepo: (name: string, gitUrl: string, checkoutPath?: string, projectId?: string, opts?: RegisterRepoOpts) =>
    apiFetch<RegisterRepoAnswer>('/repos', {
      method: 'POST',
      body: JSON.stringify({ name, gitUrl, ...(checkoutPath ? { rootPath: checkoutPath } : {}), ...(projectId !== undefined ? { projectId } : {}), ...(opts?.autoCapture === false ? { autoCapture: false } : {}) }),
    }),

  /** (crew#1230) Remove a repository's registration. Its checkout and code map stay on disk. */
  unregisterRepo: (repoId: string) =>
    apiFetch<import('./maintenance-wire.js').UnregisterRepoResponse>(`/repos/${encodeURIComponent(repoId)}`, { method: 'DELETE' }),

  /** (crew#1475) Whether crew admits new work, and the runs working now. */
  getMaintenance: () => apiFetch<import('./maintenance-wire.js').MaintenanceState>('/maintenance'),

  /** (crew#1475) Drain (refuse new launches, resumes and gate answers that start work) or admit work again. */
  setMaintenance: (drain: boolean) =>
    apiFetch<import('./maintenance-wire.js').MaintenanceState>('/maintenance', {
      method: 'POST',
      body: JSON.stringify({ drain } satisfies import('./maintenance-wire.js').MaintenanceRequest),
    }),

  /** Get the onboarding run id for a repo (null if not launched this daemon session). */
  getOnboardRun: (repoId: string) =>
    apiFetch<OnboardRef>(`/repos/${encodeURIComponent(repoId)}/onboard`),

  /** (Re-)launch the onboarding workflow for an already-registered repo. */
  rerunOnboarding: (repoId: string) =>
    apiFetch<{ runId: string }>(`/repos/${encodeURIComponent(repoId)}/onboard`, { method: 'POST' }),

  /** Liveness (also proves the actor + event pump are up). `HealthResponse` (api-types 0.37.0):
   *  `capabilities.deliverGate` — the daemon's engine pauses before the deliver phase pushes
   *  (F-E2E-030); absent on a daemon before crew 0.7.33 ⇒ delivery follows verify unattended. */
  getHealth: () => apiFetch<HealthResponse>('/health'),

  /**
   * Open a PTY terminal session → its id. Drive it over the terminal WS
   * (`terminalWsUrl(id)`); raw output arrives there. `governed` omitted = the safe
   * governed default (DES-TERMINAL-001 §7).
   */
  openTerminal: (body: OpenTerminalBody) =>
    apiFetch<{ id: string }>('/terminals', { method: 'POST', body: JSON.stringify(body) }),

  /**
   * Run a seat's own sign-out in a daemon-opened PTY (crew#615, crew 0.8.9: the engine roster's
   * `logout_invocation`, verbatim) → its terminal id, driven over `terminalWsUrl` like any other.
   * 404 when the seat is unknown or its CLI documents no logout.
   */
  seatLogout: (cli: string, body: SeatSessionBody) =>
    apiFetch<SeatSessionResponse>(`/seats/${encodeURIComponent(cli)}/logout`, { method: 'POST', body: JSON.stringify(body) }),

  /**
   * Open a seat's disposable login container in a daemon PTY (crew#1006, `WICKED_SEAT_FLOOR=container`)
   * → its terminal id, driven over `terminalWsUrl`. When that terminal exits, crew moves the credential
   * into its broker (studio never sees it) and records the outcome for `seatContainerLoginOutcome`.
   * 404: the seat has no container sign-in; 409: one is already open; 502: the engine refused.
   * The first one can take minutes (the engine prepares the seat's image).
   */
  seatContainerLogin: (cli: string, body: SeatSessionBody) =>
    apiFetch<SeatContainerLoginResponse>(`/seats/${encodeURIComponent(cli)}/container-login`, { method: 'POST', body: JSON.stringify(body) }),

  /** Close an unfinished helper sign-in (crew#1438). Older services may answer 404/405. */
  closeSeatContainerLogin: (cli: string) =>
    apiFetch<{ closed: boolean }>(`/seats/${encodeURIComponent(cli)}/container-login`, { method: 'DELETE' }),

  /** The last container sign-in's outcome for this seat (crew#1006); 404 until its terminal closed and crew ingested it. */
  seatContainerLoginOutcome: (cli: string, signal?: AbortSignal) =>
    apiFetch<SeatContainerLoginOutcome>(`/seats/${encodeURIComponent(cli)}/container-login`, signal === undefined ? undefined : { signal }),

  /**
   * (wicked-core#2202) Paste back the address a HOST sign-in's browser page ended on (codex, pi, opencode:
   * `http://localhost:1455/auth/callback?code=…`) when that page could not load because studio runs on another
   * computer than the daemon. Crew replays it once to the CLI's listener on the daemon host and answers the
   * listener's status. 400: not one of the seat's callback addresses; 404: no host sign-in (or an older crew);
   * 409: its sign-in is not open; 502: nothing answered. The address holds a one-time code: never log it.
   */
  seatLoginCallback: (cli: string, url: string) =>
    apiFetch<{ delivered: true; status: number }>(`/seats/${encodeURIComponent(cli)}/login-callback`, { method: 'POST', body: JSON.stringify({ url }) }),

  /** Sign a container seat out of crew's broker (crew#1006): the broker's files are emptied. 404: no container sign-in. */
  seatContainerLogout: (cli: string) =>
    apiFetch<SeatContainerLogoutResponse>(`/seats/${encodeURIComponent(cli)}/container-logout`, { method: 'POST' }),

  /** Resize a live terminal's PTY to `cols`x`rows`. */
  resizeTerminal: (id: string, cols: number, rows: number) =>
    apiFetch<{ status: string }>(`/terminals/${encodeURIComponent(id)}/resize`, {
      method: 'POST',
      body: JSON.stringify({ cols, rows }),
    }),

  /** Close a live terminal (kill child, join reader). */
  closeTerminal: (id: string) =>
    apiFetch<{ status: string }>(`/terminals/${encodeURIComponent(id)}/close`, { method: 'POST' }),

  /**
   * Ask the daemon to open a file/folder with the OS default application
   * (crew#273: `POST /open {path, runId?}` → macOS `open` / linux `xdg-open` /
   * windows `start`, validated daemon-side against the run's workdir + evidence
   * roots). The open MUST happen daemon-side — the studio is a browser SPA and
   * cannot spawn a process. A daemon predating the route 404s; callers treat
   * that as "unsupported" and fall back to copy-path.
   */
  openPath: (path: string, runId?: string) =>
    apiFetch<{ status: string }>('/open', {
      method: 'POST',
      body: JSON.stringify(runId === undefined ? { path } : { path, runId }),
    }),

  /**
   * A capped, contained file read from the run's allowed roots (crew#305:
   * `GET /runs/:id/files?path=<absolute>`). 512 KB cap (`truncated: true` past
   * it, first 512 KB served), NUL-in-first-8KB binary sniff (`binary: true`,
   * `content: ""`). Error ladder: 404 unknown run / missing file, 400
   * non-absolute or repeated `path`, 403 outside every allowed root.
   */
  getRunFile: (runId: string, path: string) =>
    apiFetch<import('./types.js').RunFileContent>(
      `/runs/${encodeURIComponent(runId)}/files?path=${encodeURIComponent(path)}`,
    ),

  /**
   * The run worktree's unified diff against HEAD (crew#305: `GET /runs/:id/diff`,
   * staged + unstaged, untracked appended as all-addition hunks), whole-tree or
   * narrowed to one absolute in-worktree `path`. 1 MB output cap (`truncated`).
   * `diff: ""` = clean tree — a real answer, not an error. 409 when the run has
   * no workdir or it was reaped; 507 past the server's execution buffer.
   */
  getRunDiff: (runId: string, path?: string, base?: 'merge-base') => {
    // `base=merge-base` (studio #244 / BC-54): committed + uncommitted run work vs the fork point
    // (the route's `source: worktree` answer, or the branch fallback) — what "the run's diff" means
    // to a reviewer. Omitted = the worktree vs HEAD, exactly the pre-field call.
    const q = new URLSearchParams();
    if (path !== undefined) q.set('path', path);
    if (base !== undefined) q.set('base', base);
    const qs = q.toString();
    return apiFetch<import('./types.js').RunDiff>(`/runs/${encodeURIComponent(runId)}/diff${qs === '' ? '' : `?${qs}`}`);
  },

  /**
   * Inject a message into one or all active agent sessions (POST /runs/:id/inject).
   * `target` is either `"all"` (broadcast) or a session-specific discriminator.
   * Used by the manager dashboard's send-to-agents panel (crew#73).
   */
  /** The in-flight check on a working step (crew `POST /runs/:id/units/:ord/inspect`, api-types 0.153.0): a seat that is
   *  not the step's own reads its record and says how it is going. A person only; 404 on a crew without it. */
  inspectUnit: (runId: string, ord: number) =>
    apiFetch<{ inspection: import('./inspect.js').UnitInspection }>(`/runs/${encodeURIComponent(runId)}/units/${ord}/inspect`, { method: 'POST', body: '{}' }),
  /** The step's checks, newest first (`GET /runs/:id/units/:ord/inspections`). */
  getInspections: (runId: string, ord: number) =>
    apiFetch<{ inspections: import('./inspect.js').UnitInspection[] }>(`/runs/${encodeURIComponent(runId)}/units/${ord}/inspections`),

  injectMessage: (runId: string, message: string, target: string, opts?: { input?: 'voice' }) =>
    apiFetch<{ status: string }>(`/runs/${encodeURIComponent(runId)}/inject`, {
      method: 'POST',
      body: JSON.stringify(opts?.input !== undefined ? { message, target, input: opts.input } : { message, target }),
    }),

  // ── Workflow viewer + domain-model browser (crew#44) ─────────────────────────

  /** All registered workflow definitions (built-ins + any loaded drop-ins). */
  // (wicked-crew#718) `unavailable` names the drop-ins the ENGINE refused, with its reason. It is
  // absent on an older daemon; `refusedWorkflowsOf` reads either shape.
  listWorkflows: () =>
    apiFetch<{ workflows: import('./types.js').WorkflowDef[]; unavailable?: import('./wave6-wire.js').RefusedWorkflow[] }>('/workflows'),

  /**
   * (launch-modal, wf-catalog WIRE v1) The workflow catalog for New job: categories, each entry's
   * metadata and this operator's usage (`?projectId` counts that project's runs and adds its saved presets). Read as `unknown` (`catalogFromWire` parses it); an older
   * daemon answers 404 and New job falls back to `listWorkflows`.
   */
  // A 200 whose body is not JSON (an older service's HTML page) is "not a catalog" (null), not a failure.
  getWorkflowCatalog: (projectId?: string | null) =>
    apiFetch<unknown>(projectId != null && projectId !== '' ? `${WORKFLOW_CATALOG_PATH}?projectId=${encodeURIComponent(projectId)}` : WORKFLOW_CATALOG_PATH)
      .catch((err: unknown) => { if (err instanceof SyntaxError) return null; throw err; }),

  /** One workflow definition by id; 404 if unknown. */
  getWorkflow: (id: string) => apiFetch<{ workflow: import('./types.js').WorkflowDef }>(`/workflows/${encodeURIComponent(id)}`),


  /**
   * Save an inline script to `~/.wicked/scripts/` and return its absolute path.
   * The path can then be used as the command in a Tool-executor phase.
   */
  saveScript: (name: string, content: string, lang: 'bash' | 'python' | 'sh') =>
    apiFetch<{ path: string }>('/scripts', {
      method: 'POST',
      body: JSON.stringify({ name, content, lang }),
    }),

  /** Server-side requirements search: tokenized AND-match + risk/domain filters + pagination. */
  listRequirements: async (repoId: string, params: { q?: string; risk?: 'risk' | 'no-risk'; category?: 'functional' | 'config-data'; mismatch?: 'yes' | 'no'; domain?: string; offset?: number; limit?: number }, opts: { signal?: AbortSignal } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.mismatch) qs.set('mismatch', params.mismatch);
    if (params.risk) qs.set('risk', params.risk);
    if (params.category) qs.set('category', params.category);
    if (params.domain) qs.set('domain', params.domain);
    qs.set('offset', String(params.offset ?? 0));
    qs.set('limit', String(params.limit ?? 50));
    const body = await apiFetch<import('./types.js').RequirementsPage | { code?: unknown; error?: unknown }>(`/repos/${encodeURIComponent(repoId)}/requirements?${qs.toString()}`, opts.signal !== undefined ? { signal: opts.signal } : undefined);
    // studio#986: crew answers "not generated yet" with a 200 (an older daemon with a 404) carrying the same typed
    // body. Every caller reads that state off the refusal (`requirementsNotGenerated`, the document adapter's 404), so
    // the 200 answer is raised as the very ApiError the older daemon's 404 produced: one shape for both daemons, and
    // the browser no longer logs a 404 for every repository without requirements.
    if (typeof body === 'object' && body !== null && 'code' in body && body.code === 'notGenerated') {
      throw new ApiError(404, typeof body.error === 'string' ? body.error : 'No requirements graph yet for this repository', body);
    }
    return body as import('./types.js').RequirementsPage;
  },
  /** (J6 S1) A person's Confirm or Reject on the domain model (crew api-types 0.230.0
   *  `POST /repos/:id/requirements/rulings`); the key and target hash come from the model the person read. */
  domainRuling: (repoId: string, body: import('./domainModel-wire.js').DomainRulingBody) =>
    apiFetch<import('./domainModel-wire.js').DomainRulingResponse>(`/repos/${encodeURIComponent(repoId)}/requirements/rulings`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getRequirement: (repoId: string, key: string) =>
    apiFetch<{ requirement: import('./types.js').RequirementDetail }>(`/repos/${encodeURIComponent(repoId)}/requirements/${encodeURIComponent(key)}`),
  patchRequirement: (repoId: string, key: string, patch: import('./types.js').RequirementPatch) =>
    apiFetch<{ requirement: import('./types.js').RequirementDetail }>(`/repos/${encodeURIComponent(repoId)}/requirements/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  /** (studio#1386, crew#1858) Retire a requirement whose code was deleted (crew lists it `uncounted: 'unindexed'`): the
   *  engine drops it from the stored graph and never reuses its id. 409 `{error}` when crew or the engine refuses. */
  retireRequirement: (repoId: string, key: string) =>
    apiFetch<{ retired: string }>(`/repos/${encodeURIComponent(repoId)}/requirements/${encodeURIComponent(key)}/retire`, { method: 'POST' }),
  /** The requirements_graph.json domain model; `graph` is null when not generated yet. */
  getDomainGraph: () => apiFetch<{ graph: import('./types.js').DomainGraph | null }>('/domain-graph'),

  /** Symbol-level code graph for a repo via wicked-estate graph-view; `graph` is null when not yet built.
   *  `focus` switches to ego-graph mode (slice seeded from one symbol; the navigation primitive). */
  getRepoGraph: async (repoId: string, opts?: { focus?: string; limit?: number }): Promise<RepoGraphResponse> => {
    const qs = new URLSearchParams();
    if (opts?.focus) qs.set('focus', opts.focus);
    if (opts?.limit) qs.set('limit', String(opts.limit));
    const suffix = qs.size > 0 ? `?${qs.toString()}` : '';
    type LegacyGraph = Omit<NonNullable<RepoGraphResponse['graph']>, 'nodes'> & {
      nodes: Array<Omit<CodeGraphNode, 'kind'> & { kind: unknown }>;
    };
    const response = await apiFetch<Omit<RepoGraphResponse, 'graph'> & { graph: LegacyGraph | null }>(
      `/repos/${encodeURIComponent(repoId)}/graph${suffix}`,
    );
    const { graph } = response;
    if (graph === null) return { ...response, graph };
    // Older daemons return Estate's tagged custom kinds verbatim.
    const nodes = graph.nodes.map(({ kind, ...node }) => ({
      ...node,
      kind: typeof kind === 'string' ? kind
        : kind !== null && typeof kind === 'object' && 'other' in kind && typeof kind.other === 'string'
          ? kind.other : 'other',
    }));
    return { ...response, graph: { ...graph, nodes } };
  },
  /** Preserve name lookups for older callers. A selected symbol requires a matching ID. */
  getBlastRadius: async (repoId: string, name: string, id?: string) => {
    const query = 'name=' + encodeURIComponent(name) + (id === undefined ? '' : '&id=' + encodeURIComponent(id));
    const result = await apiFetch<import('./types.js').BlastRadius>(
      `/repos/${encodeURIComponent(repoId)}/graph/blast-radius?${query}`,
    );
    if (id !== undefined && result.target !== id) throw new Error('Impact did not match the selected symbol.');
    return result;
  },

  /** Git commit history for a repo (last 20 commits via git log). */
  /** `limit`: crew's `?limit=` (1..500; the daemon's default is 20). A daemon from before it ignores it. */
  getRepoGitHistory: (repoId: string, limit?: number) =>
    apiFetch<{ commits: import('./types.js').GitCommit[] }>(
      `/repos/${encodeURIComponent(repoId)}/git-history${limit === undefined ? '' : `?limit=${limit}`}`,
    ),

  /** R3: where a delivering launch on this repo would push (crew's deliver-gate origin
   *  preflight). `null` when the daemon cannot say — an older crew without the route, or any
   *  error — so the caller states a condition, never a promise. */
  getDeliverTarget: async (repoId: string): Promise<import('./types.js').DeliverTargetResponse | null> => {
    try {
      return await apiFetch<import('./types.js').DeliverTargetResponse>(`/repos/${encodeURIComponent(repoId)}/deliver-target`);
    } catch {
      return null;
    }
  },

  /** Top contributors for a repo by commit count (via git shortlog). */
  getRepoContributors: (repoId: string) =>
    apiFetch<{ contributors: import('./types.js').GitContributor[] }>(`/repos/${encodeURIComponent(repoId)}/contributors`),

  /** Per-repo domain graph from <repo>/.wicked-estate/requirements/requirements_graph.json.
   *  Also returns coverage stats (if available) so the UI can show annotation progress. */
  getRepoDomainGraph: (repoId: string) =>
    apiFetch<{ graph: import('./types.js').DomainGraph | null; coverage: import('./types.js').DomainCoverage | null }>(`/repos/${encodeURIComponent(repoId)}/domain-graph`),

  // ── Governance reads (crew#40/41/43) ────────────────────────────────────────

  /** All registered governance policies. */
  listPolicies: () => apiFetch<{ policies: import('./types.js').GovernancePolicy[] }>('/governance/policies'),

  /** All registered conformance rules. */
  listConformanceRules: () => apiFetch<{ rules: import('./types.js').ConformanceRule[] }>('/governance/rules'),

  /** Front-half coverage gate report; `report` is `null` on an empty store. */
  getCoverageReport: (opts: { signal?: AbortSignal } = {}) =>
    apiFetch<{ report: import('./types.js').CoverageReport | null }>('/governance/coverage', opts.signal !== undefined ? { signal: opts.signal } : undefined),

  /** Coverage for ONE registered repo, over that repo's OWN code graph (FINDING-009) — not the
   *  vacuous daemon-store report. The daemon rejects an unknown repo, surfaced here as a 404 throw. */
  getCoverageReportForRepo: (repoRef: string, opts: { signal?: AbortSignal } = {}) =>
    apiFetch<{ report: import('./types.js').CoverageReport | null }>(
      `/governance/coverage?repo=${encodeURIComponent(repoRef)}`,
      opts.signal !== undefined ? { signal: opts.signal } : undefined,
    ),

  /** A repo's code-graph summary — node counts by kind, over that repo's OWN store (#122). Repo-scoped
   *  only; the daemon 404s an unknown repo and 400s a missing one. */
  getGraphKindsForRepo: (repoRef: string, opts: { signal?: AbortSignal } = {}) =>
    apiFetch<{ kinds: import('./types.js').GraphKind[] }>(
      `/governance/graph?repo=${encodeURIComponent(repoRef)}`,
      opts.signal !== undefined ? { signal: opts.signal } : undefined,
    ),

  /** All recorded governance claims (decisions) from the conformance store. */
  listClaims: () => apiFetch<{ claims: import('./types.js').GovernanceClaim[] }>('/governance/claims'),

  // ── Governance writes (crew#42) ─────────────────────────────────────────────

  /** Upsert (create or update) a governance policy. */
  upsertPolicy: (policy: import('./types.js').GovernancePolicy) =>
    apiFetch<{ status: string }>('/governance/policies', { method: 'POST', body: JSON.stringify(policy) }),

  /** Upsert (create or update) a conformance rule. */
  upsertConformanceRule: (rule: import('./types.js').ConformanceRule) =>
    apiFetch<{ status: string }>('/governance/rules', { method: 'POST', body: JSON.stringify(rule) }),

  /**
   * Retire a governance policy — withdraw it from enforcement without deleting it. The record stays
   * listed (past decisions cite it), it just stops deciding gates. 404 if no policy has that id.
   */
  retirePolicy: (id: string) =>
    apiFetch<{ status: string; id: string }>(`/governance/policies/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /** Retire a conformance rule — withdraw it from recall. Same contract as `retirePolicy`. */
  retireConformanceRule: (id: string) =>
    apiFetch<{ status: string; id: string }>(`/governance/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /**
   * Preview which conformance rules match a facet query (read-only, no actor impact).
   * Any omitted facet matches all values for that dimension.
   */
  recallRulesPreview: (query: import('./types.js').RulePreviewQuery) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v) params.set(k, v);
    }
    const queryString = params.toString();
    const qs = queryString ? `?${queryString}` : '';
    return apiFetch<{ rules: import('./types.js').ConformanceRule[] }>(`/governance/rules/preview${qs}`);
  },

  // ── System settings ──────────────────────────────────────────────────────────

  /** Read persisted system settings (defaults applied server-side). */
  getSettings: () => apiFetch<import('./types.js').SettingsResponse>('/settings'),

  /** (studio#1324, crew#1829) Whether this daemon's port starts when the person signs in, and the commands that set it.
   *  Read only: installing and removing are CLI steps. */
  getStartOnLogin: () => apiFetch<import('./startOnLogin-wire.js').StartOnLoginStatus>('/settings/start-on-login'),

  /** Persist a partial settings update; returns the merged result. */
  /** Local model servers (crew `/local-models`, core#2204): declared here instead of in a hand-placed file. Writes are the operator's. */
  getLocalModels: () => apiFetch<import('./localModels.js').LocalModelsView>('/local-models'),
  putLocalModels: (body: import('./localModels.js').LocalModelsBody) =>
    apiFetch<import('./localModels.js').LocalModelsView>('/local-models', { method: 'PUT', body: JSON.stringify(body) }),
  deleteLocalModel: (name: string) =>
    apiFetch<import('./localModels.js').LocalModelsView>(`/local-models/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  putLocalModelSecret: (name: string, value: string) =>
    apiFetch<{ ref: string; set: true }>(`/local-models/${encodeURIComponent(name)}/secret`, { method: 'PUT', body: JSON.stringify({ value }) }),
  testLocalModel: (target: { name: string } | { baseUrl: string }) =>
    apiFetch<import('./localModels.js').LocalModelProbe>('/local-models/test', { method: 'POST', body: JSON.stringify(target) }),

  updateSettings: (patch: Partial<import('./types.js').SystemSettings>) =>
    apiFetch<{ settings: import('./types.js').SystemSettings }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  /**
   * The per-install studio appearance rides the SAME settings store under the
   * namespaced key `studio.appearance` (DES-VISION-001 §3.3). GET reads the
   * whole settings object untyped — the key is studio-owned, not part of the
   * daemon's `SystemSettings` contract, and may be absent on a daemon that has
   * never persisted one; PUT writes just that key, leaving every other setting
   * untouched (the daemon merges partial PUTs).
   */
  getAppearanceSettings: () => apiFetch<{ settings: Record<string, unknown> }>('/settings'),

  putAppearanceSettings: (appearance: import('../theming/appearance.js').StudioAppearance) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.appearance': appearance }),
    }),

  /** Slice L (DES-FEEDBACK-002 §8.2): `studio.notifications` rides the SAME
   *  settings store, same namespaced-key contract as `studio.appearance`. */
  putNotifSettings: (prefs: import('../store/notifPrefs.js').StudioNotifPrefs) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.notifications': prefs }),
    }),

  /** studio#123: `studio.composer` rides the SAME settings store, same
   *  namespaced-key contract as `studio.appearance`. The returned merged blob
   *  is the read-back the store checks — an unfixed daemon (wicked-crew#323)
   *  answers 200 with the key silently absent. */
  putComposerSettings: (prefs: import('../store/composerPrefs.js').StudioComposerPrefs) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.composer': prefs }),
    }),

  /** DES-seats-page §5: `studio.setup` (first use: when setup completed or was skipped) rides the SAME
   *  settings store; the merged blob it returns is the read-back. */
  putSetupSettings: (setup: import('../board/firstUse.js').SetupState) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.setup': setup }),
    }),

  /** DES-studio-rebuild S3: `studio.view` ("Show technical details") rides the SAME settings
   *  store; the merged blob it returns is the read-back the store checks (wicked-crew#323). */
  putViewSettings: (prefs: import('../store/viewPrefs.js').StudioViewPrefs) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.view': prefs }),
    }),

  /** DES-REPORT-DASHBOARDS-001 §2: `studio.report` (`{shown: [slug…]}`, the apps Report shows) rides the SAME settings
   *  store. Only `store/reportShown.ts`'s one writer calls it; the merged blob it returns is the read-back it judges. */
  putReportShown: (shown: readonly string[]) =>
    apiFetch<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ 'studio.report': { shown } }),
    }),

  // ── Projects (DES-PROJECT-001) ───────────────────────────────────────────────

  /** The apps (`GET /apps`): each app's own repository is `repoId` in the repo registry (the Repositories list marks it). */
  listApps: () => apiFetch<import('./types.js').AppsListResponse>('/apps'),

  /** All projects; `status=active` (default) or `archived` filters. Includes the synthesized "Unfiled" default. */
  listProjects: (status?: 'active' | 'archived') => {
    const qs = status ? `?status=${status}` : '';
    return apiFetch<{ projects: Project[] }>(`/projects${qs}`);
  },

  /** One project's detail (project + members). */
  getProject: (id: string) =>
    apiFetch<ProjectDetail>(`/projects/${encodeURIComponent(id)}`),

  /** Create a project. 409 when name collides with an active project. */
  createProject: (body: CreateProjectBody) =>
    apiFetch<{ project: Project }>('/projects', { method: 'POST', body: JSON.stringify(body) }),

  /** Rename / describe / archive / restore a project. Rejects the `default` project. */
  updateProject: (id: string, body: UpdateProjectBody) =>
    apiFetch<{ project: Project }>(`/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  /** Members of a project. */
  listProjectMembers: (id: string) =>
    apiFetch<{ members: ProjectMember[] }>(`/projects/${encodeURIComponent(id)}/members`),

  /** The project's open prompt inbox (durable interaction requests) — the
   *  per-project wire used the way it scales (DES-FEEDBACK-002 §5.2): search
   *  mode queries it for the CURRENT project only, never as a cross-project
   *  fan-out. */
  listProjectPrompts: (id: string) =>
    apiFetch<import('./types.js').ProjectPrompts>(`/projects/${encodeURIComponent(id)}/prompts`),

  /** Attach a member (run, chat, repo, doc …) to a project. */
  attachProjectMember: (id: string, body: AttachMemberBody) =>
    apiFetch<{ member: ProjectMember }>(`/projects/${encodeURIComponent(id)}/members`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /** Detach a member by its id. */
  detachProjectMember: (id: string, memberId: string) =>
    apiFetch<{ ok: boolean }>(`/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    }),

  /** Activity feed (newest-first, cursor-paginated). `cursor` is opaque. */
  getProjectActivity: (id: string, cursor?: string) => {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return apiFetch<ActivityPage>(`/projects/${encodeURIComponent(id)}/activity${qs}`);
  },

  /**
   * `POST /runs/:id/reassign` — the manual seat lever (crew#442; acceptance finding F-7R2-007):
   * recycle the run's CURSOR unit onto `cli` through the engine's `reassignUnit` (the same path the
   * stall watchdog's automatic escalation takes); `cli` omitted lets the council re-pick. The
   * daemon accepts it only while the run is `executing` (409 otherwise — an awaiting-human run
   * must be approved first), and `cli` must be in the run's own pool (`session.clis`; 400).
   */
  reassignRun: (id: string, cli?: string, note?: string, ord?: number, gateSeq?: number) =>
    apiFetch<{ status: string; ord: number; cli?: string }>(`/runs/${encodeURIComponent(id)}/reassign`, {
      method: 'POST',
      // studio#1121 (crew#1676, api-types 0.217.0 `ReassignRequest.ord`; local until studio pins it): the gate the card
      // showed, or on an executing run the step it showed; crew answers 409 `gate_changed` when that is not the one now.
      // studio#1493 (api-types 0.231.0 `ReassignRequest.gateSeq`): on a gate, the opening the card showed.
      body: JSON.stringify({ ...(cli === undefined ? {} : { cli }), ...(note?.trim() ? { note: note.trim() } : {}), ...(ord === undefined ? {} : { ord }), ...(gateSeq === undefined ? {} : { gateSeq }) }),
    }),

  /** `POST /runs/:id/seats/return`: an agent that is out of this job for its silence may take later steps again. */
  returnSeat: (id: string, cli: string) =>
    apiFetch<{ status: string; cli: string; stillOut?: string }>(`/runs/${encodeURIComponent(id)}/seats/return`, {
      method: 'POST',
      body: JSON.stringify({ cli }),
    }),

  /**
   * `GET /projects/:id/graph` — the project graph's standing (crew `projects/routes.ts`): always
   * 200 for a known project, `state` naming what it holds and `detail` its cause + remedy;
   * `default` answers the synthesized no-graph status. 404 unknown project; 501 engine too old.
   */
  getProjectGraph: (id: string) =>
    apiFetch<{ status: import('./types.js').ProjectGraphStatus }>(`/projects/${encodeURIComponent(id)}/graph`),

  /**
   * `POST /projects/:id/graph/refresh` — the incremental (re)build over every `crew.repo` member
   * (acceptance finding F-2R2-008: the ONE control that builds a project graph from the UI).
   * SYNCHRONOUS on the daemon: the answer describes a graph that IS built, so this can take as
   * long as the slowest member's index. `{}` is the plain refresh; `force` re-indexes every repo.
   * 404 unknown project; 409 the `default` project; 501 engine too old.
   */
  refreshProjectGraph: (id: string, body?: import('./types.js').RefreshProjectGraphBody) =>
    apiFetch<import('./types.js').ProjectGraphRefreshResult>(`/projects/${encodeURIComponent(id)}/graph/refresh`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  /**
   * studio#1079: `GET /projects/:id/graph/blast-radius?name=` (crew `projects/routes.ts`): the symbol's dependents in
   * every member repo, each attributed, with the package crossings the walk took, its completeness causes, and
   * whether the links are stale. 400 no name; 404 unknown project or no graph to ask (`status` says why); 501 engine
   * too old.
   */
  getProjectBlastRadius: (id: string, name: string) =>
    apiFetch<import('./projectGraph-wire.js').ProjectBlastRadiusWire>(
      `/projects/${encodeURIComponent(id)}/graph/blast-radius?name=${encodeURIComponent(name)}`,
    ),

  /**
   * studio#1079: `GET /projects/:id/graph/path?from=&to=&maxDepth=` (crew#1476): a route from one symbol to another
   * across member repos, every endpoint attributed. `maxDepth` is 1-16 (crew refuses anything else with 400).
   */
  getProjectGraphPath: (id: string, from: string, to: string, maxDepth?: number) =>
    apiFetch<import('./projectGraph-wire.js').ProjectGraphPath>(
      `/projects/${encodeURIComponent(id)}/graph/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${maxDepth === undefined ? '' : `&maxDepth=${maxDepth}`}`,
    ),

  /**
   * studio#1079: `GET /projects/:id/graph/boundaries` (crew#1477): each member's link coverage and the imports estate
   * could not prove are links to another member ("possible": never edges).
   */
  getProjectGraphBoundaries: (id: string) =>
    apiFetch<import('./projectGraph-wire.js').ProjectGraphBoundaries>(`/projects/${encodeURIComponent(id)}/graph/boundaries`),
};
