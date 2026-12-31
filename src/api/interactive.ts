// Typed client for the wicked-interactive bridge, reached ONLY through crew's
// reverse proxy (DES-MERGE-001 §5.3, slice 2 of §6.1).
//
// Every URL is built from `apiBase()` — the same origin-aware resolver the crew
// client uses — under `/projects/:projectId/interactive/` (§7.2: the proxy path
// encodes the project, so crew resolves `interactiveRoot` per project and pools
// bridges by resolved root). Consequences the design cares about: no second
// origin, no CORS, and no port literal (the bridge's dynamically-allocated port
// is resolved server-side from `.wi-serve.json` and never reaches the bundle).
//
// Path shapes mirror the bridge's own routing (ADR-0015): the doc registry and
// the bus-emit bridge are top-level, while per-document state/commands live
// under a `/d/<docId>` prefix.
import { hasAuthToken } from './authToken.js';
import { apiBase, apiFetch } from './client.js';
import { ApiError, isRouteAbsent } from './errors.js';
import { docsIndexOf, type InteractiveDocsIndexRow } from './wave6-wire.js';
import type {
  InteractiveDemoStepDraft,
  InteractiveDocCreateRequest,
  InteractiveDocDeleteLedgerReport,
  InteractiveDocDeleteResponse,
} from './types.js';

// Re-exported so delete consumers import every doc-registry shape from one place.
export type { InteractiveDocDeleteLedgerReport, InteractiveDocDeleteResponse };

// ── Wire shapes ─────────────────────────────────────────────────────────────
// Narrow by intent: only the fields the UI consumes. The bridge is a Node
// service that speaks snake_case; these mirror it verbatim rather than
// renaming, so there is one spelling of each field across the seam.

/** Manifest `kind`. Only "demo" is ever persisted; everything else — including
 *  source- and brief-derived docs — reports "doc" (`listDocs` defaults it). */
export type DocKind = 'doc' | 'demo';

export type ExportFormat = 'html' | 'pdf' | 'pptx';

/** One row of `GET /api/docs`. `name` is the doc's slug id; `versions` is a count. */
export interface DocSummary {
  name: string;
  kind: DocKind;
  /** The style the document was created with (`web` | `doc` | `ppt` | `brochure`), when one was
   *  recorded — the author's declaration of what it is (the bridge omits the field otherwise).
   *  Typed open: a newer bridge may name another. */
  style?: string;
  artifact_kind?: string;
  head: number;
  versions: number;
  updated_at: string | null;
  /** studio#567 / crew#512 (api-types 0.93.0 `InteractiveDocSummary.grounding`): the repository
   *  grounding the draft seam resolved, from the `crew-grounding.json` sidecar. Absent on an older
   *  daemon and on a document grounded before the sidecar existed. */
  grounding?: DocGrounding;
}

/** api-types 0.93.0 `InteractiveDocGroundingSkip` — a requested repository that grounded nothing. */
export interface DocGroundingSkip {
  ref: string;
  /** `not-a-member` | `ambiguous` | `unsnapshotable` — typed open: a newer daemon may name another. */
  reason: string;
}

/** api-types 0.93.0 `InteractiveDocGrounding` — the structured twin of the "Grounded on …" line. */
export interface DocGrounding {
  repo_refs: string[];
  /** `named` | `brief` | `sole-member` | `none` — typed open. */
  source: string;
  skipped: DocGroundingSkip[];
  member_count: number;
}

export interface VersionEntry {
  version: number;
  parent: number | null;
  feedback_file: string | null;
  html_file: string;
  created_at: string;
  /** Written by the bridge at commit when a `sourceMessageId` was supplied with the
   *  generation or fork request (§7.6). Null on pre-merge documents; the scroll
   *  affordance disables rather than guessing which message produced the version. */
  meta?: { sourceMessageId?: string | null };
  /** (interactive 0.15.0, I1) What landed it (`generated`, `structural`, `deterministic`, `fork`, `theme`, `demo`);
   *  absent on a version from before. */
  kind?: string;
  /** Saved beside this version, which was current then and stayed current (`board/sideVersion.ts`); absent otherwise. */
  beside?: number;
  /** (I1) The run that made it; `null` = by hand (a write, a move, a fork); absent = from before runs were recorded. */
  run_id?: string | null;
}

/** `GET /d/:docId/api/versions` — the version manifest and optional bridge capabilities. */
export interface VersionManifest {
  head: number;
  /** This bridge can report the outcome of each guarded feedback submission. */
  feedback_receipt?: true;
  /** Advertised by the current document engine for whole-field speaker notes edits. */
  notes_sections?: true;
  kind?: DocKind;
  versions: VersionEntry[];
}

export type SourceStatus = 'pending' | 'indexing' | 'indexed' | 'error';

export interface SourceEntry {
  path: string;
  note: string;
  status: SourceStatus;
  added_at: string;
  indexed_at: string | null;
}

/** `POST /d/:docId/api/fork` — the new version and the one it branched from. */
export interface ForkResult {
  version: number;
  parent: number | null;
}

/** `POST /d/:docId/api/export`. `download` is bridge-root-relative (built from
 *  the doc's mount `baseUrl`) — pass it through `interactiveUrl` to fetch it. */
export interface ExportResult {
  format: ExportFormat;
  path: string;
  file: string;
  download: string;
  /**
   * The additive layout report (wicked-interactive #219): what the export actually printed.
   * Every field is optional — an older bridge sends none — and read null-safely
   * (`exportReportOf`). `page_size` is measured from the produced PDF (`A4 portrait`,
   * `16:9 (960 × 540 pt)`); `layout_source` says why that layout was chosen.
   */
  /** `'document'` | `'deck'` today; typed open because a newer bridge may name another layout. */
  layout?: string;
  layout_source?: string;
  page_size?: string;
  pages?: number;
  /** The dependency receipt. A PDF prints without the document's remote content unless `allow_remote` is sent; each
   *  item it did without carries `blocked: true`. Read through `exportGapOf`; an older bridge marks none. */
  dependencies?: { remote?: { ref: string; kind: string; blocked?: boolean }[] };
}

/**
 * One step as the ordered wizard authored it (§4.5, §4.1: the demo path is the one path
 * with genuinely ordered steps, so the wizard survives there). `index` is the AUTHORING
 * position and is what the service's spec order must agree with; a step is a `subject`
 * (what the step is about) plus an `action` (what happens to it) — never a bare label,
 * for the same reason a status line is never bare (§3.3).
 */
/**
 * The create body IS the shared wire declaration (`wicked-crew-api-types` 0.30.0,
 * `InteractiveDocCreateRequest`) — crew's proxy reads exactly this shape, so there is no local
 * mirror to drift (F-046). The bridge consumes `name/kind/html/source_paths/brief/url/demo_steps/
 * style/project/source_message_id`; crew consumes `repo_ref`/`repo_refs` before forwarding
 * (validated against the project — a miss is a 400 `InteractiveDocCreateRefusal` with nothing
 * created — and grounds the governed run on THOSE repositories) and canonicalizes `project` from
 * the route. NOTE (issue #65): the retired `theme_id` never existed on either side.
 */
export type CreateDocBody = InteractiveDocCreateRequest;
/** `kind: "demo"` — one hand-pinned step (ADR-0018: the agent authors, the service records). */
export type DemoStepDraft = InteractiveDemoStepDraft;

/**
 * The synthesized Unfiled mount (DES-UX-001 §6.2, slice U): crew's proxy
 * synthesizes `/projects/default/interactive` by design — `proxy-routes.ts`
 * `rootFor()` skips the existence check for `default` — so the picker's
 * Unfiled routes THERE, the daemon's own unfiled home.
 */
export const UNFILED_MOUNT = 'default';

/**
 * The create body's binding half (§8.4.1 probe 3): a real project binds
 * (`project` present — registration is the authority, a refused bind is the
 * loud 502 with nothing created); the Unfiled mount OMITS the field, because
 * a project-unbound doc is the bridge's native shape there — `default` is
 * synthesized, and asking crew to register against it would be refused.
 */
export function docBinding(projectId: string): Pick<CreateDocBody, 'project'> {
  return projectId === UNFILED_MOUNT ? {} : { project: projectId };
}

export interface CreateDocResult {
  name: string;
  head: number;
  kind?: DocKind;
  /** Set when the bridge kicked off async generation for a source-derived doc. */
  generating?: boolean;
  /** Set when a demo workspace is still learning the target URL. */
  learning?: boolean;
  project_id?: string;
}

/** UI-originated bus intent. The emittable whitelist stays server-side and
 *  authoritative (§5.4): unknown types 400, non-emittable ones 403. */
export interface InteractiveEvent {
  event_type: string;
  payload?: Record<string, unknown>;
}

export interface EventAck {
  ok: true;
  event_id: string;
  correlation_id: string;
  feedback_receipt?: true;
}

// ── Errors ──────────────────────────────────────────────────────────────────

/**
 * The proxy's `503 {code:"bridge_unavailable", hint}` (§7.12): the bridge could
 * not be started — missing install, port exhaustion. `hint` is a named
 * install/fix command and is carried verbatim so the UI can render an
 * *actionable* status rather than a bare failure (§3.3).
 */
export class BridgeUnavailableError extends Error {
  readonly hint: string;
  constructor(hint: string) {
    super(`Interactive bridge unavailable: ${hint}`);
    this.name = 'BridgeUnavailableError';
    this.hint = hint;
  }
}

/** The most of crew's hint a page shows. */
const HINT_MAX = 300;

/** Crew's words for a document service it cannot use (a 503 with a hint), as one short line, or `null` for any other
 *  failure. Always shown as text. */
export function unavailableHint(e: unknown): string | null {
  const hint = e instanceof BridgeUnavailableError || (e instanceof ServiceHintError && e.status === 503) ? e.hint.replace(/\s+/g, ' ').trim() : '';
  if (hint === '') return null;
  return hint.length > HINT_MAX ? `${hint.slice(0, HINT_MAX - 1).trimEnd()}…` : hint;
}

/**
 * A 4xx the service answered with a NAMED fix. §4.4's lazy dependency is the case this
 * exists for: a PPTX export on a box without python-pptx is a clean 400 carrying its
 * install command — never a crash, and never the install gate that blocks ordinary
 * documents. `hint` is carried verbatim so the UI renders an *actionable* message rather
 * than a bare failure (§3.3), exactly as `BridgeUnavailableError` does for the 503.
 * An `ApiError` (slice X2) so the shared status/wire matchers and the EC33
 * translated message apply to hinted refusals too.
 */
export class ServiceHintError extends ApiError {
  readonly hint: string;
  constructor(status: number, wire: string, hint: string) {
    super(status, wire);
    this.name = 'ServiceHintError';
    this.hint = hint;
  }
}

// ── URL resolution ──────────────────────────────────────────────────────────

/** The proxy mount for one project: `<apiBase>/projects/:projectId/interactive`. */
function interactiveBase(projectId: string): string {
  return `${apiBase()}/projects/${encodeURIComponent(projectId)}/interactive`;
}

/**
 * Resolve a bridge-root-relative path (an `ExportResult.download`, a
 * `/d/<id>/doc/<v>` frame src) to a URL on the app's own origin.
 */
export function interactiveUrl(projectId: string, bridgePath: string): string {
  return `${interactiveBase(projectId)}${bridgePath.startsWith('/') ? bridgePath : `/${bridgePath}`}`;
}

/**
 * The one iframe src both mode surfaces use (DES-FEEDBACK-001 §7.4): the rendered
 * version HTML at `GET /d/:docId/doc/:version` — a REAL bridge route (`server.js`
 * `app.get("/doc/:version")` under the per-doc mount), on the app's own origin
 * through crew's proxy. A demo's storyboard is a document version like any other,
 * which is exactly why Video mode needs no route of its own.
 */
export function interactiveDocUrl(projectId: string, docId: string, version: number): string {
  return `${docBase(projectId, docId)}/doc/${version}`;
}

/** Per-document mount (ADR-0015): state reads + artifact commands are prefixed. */
function docBase(projectId: string, docId: string): string {
  return `${interactiveBase(projectId)}/d/${encodeURIComponent(docId)}`;
}

// ── Transport ───────────────────────────────────────────────────────────────

/**
 * Mirrors `apiFetch`'s contract (bodyless requests send no `Content-Type`;
 * failures throw `API <status>: <message>`) with one addition: the 503
 * bridge-unavailable shape becomes a typed error before the generic path.
 */
async function iFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers =
    init?.body !== undefined && init?.body !== null
      ? { 'Content-Type': 'application/json', ...init?.headers }
      : { ...init?.headers };
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const text = await res.text();
    let body: { code?: unknown; hint?: unknown; error?: unknown; message?: unknown } | undefined;
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) body = parsed;
    } catch { /* not JSON — fall through to the raw text */ }
    if (res.status === 503 && body?.code === 'bridge_unavailable') {
      throw new BridgeUnavailableError(typeof body.hint === 'string' ? body.hint : '');
    }
    // The bridge reports failures as `{error}`; crew's own layers use `{message}`.
    const raw = body?.error ?? body?.message ?? text;
    const msg = (typeof raw === 'string' ? raw : JSON.stringify(raw)) || res.statusText;
    // A refusal that NAMED its fix keeps that name typed all the way to the surface.
    if (typeof body?.hint === 'string' && body.hint.trim() !== '') {
      throw new ServiceHintError(res.status, msg, body.hint.trim());
    }
    // EC33: the translated ApiError — never the raw `API NNN:` framing.
    // body is passed so callers can extract typed fields (e.g. the 409 in_flight remedy).
    throw new ApiError(res.status, msg, body);
  }
  return res.json() as Promise<T>;
}

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

// ── Wrappers ────────────────────────────────────────────────────────────────

/** `GET /api/docs` — the doc registry, most-recently-updated first. */
export function listDocs(projectId: string, init?: { signal?: AbortSignal }): Promise<DocSummary[]> {
  return iFetch<DocSummary[]>(`${interactiveBase(projectId)}/api/docs`, init?.signal === undefined ? undefined : { signal: init.signal });
}

/**
 * `GET /interactive/docs` — the DAEMON-WIDE document index (api-types 0.36.0, the wave-6 crew PR):
 * every project's docs from the state-home doc ledgers, served by the daemon itself — no project
 * root is resolved, no bridge is spawned (independent review of #263, F-1). Presence-checked: a
 * pre-0.36 daemon answers the unknown-route 404 and this resolves `null` ("the index is not
 * served"); a named refusal surfaces. PROVISIONAL row spelling — see `wave6-wire.ts`.
 */
export async function listAllDocs(): Promise<InteractiveDocsIndexRow[] | null> {
  const read = await listDocsIndex();
  return read === null ? null : read.rows;
}

/** The same listing with the projects crew could not read (their documents are unknown, not gone). */
export async function listDocsIndex(): Promise<{ rows: InteractiveDocsIndexRow[]; unreachable: string[] } | null> {
  try {
    const body = await apiFetch<unknown>('/interactive/docs');
    const named = (body as { unreachable?: unknown } | null)?.unreachable;
    const unreachable = (Array.isArray(named) ? named : []).map((u: { projectId?: unknown } | null) => u?.projectId).filter((p): p is string => typeof p === 'string');
    const rows = docsIndexOf(body);
    return rows === null ? null : { rows, unreachable };
  } catch (e) {
    if (isRouteAbsent(e)) return null;
    throw e;
  }
}

/** `GET /d/:docId/api/versions` — the version manifest (head + lineage). */
export function getVersions(projectId: string, docId: string): Promise<VersionManifest> {
  return iFetch<VersionManifest>(`${docBase(projectId, docId)}/api/versions`);
}

/** `POST /api/docs`. The bridge slugifies `name`; 409 if the doc already exists. */
export function createDoc(projectId: string, body: CreateDocBody, init?: { signal?: AbortSignal }): Promise<CreateDocResult> {
  return iFetch<CreateDocResult>(`${interactiveBase(projectId)}/api/docs`, { ...jsonPost(body), ...(init?.signal === undefined ? {} : { signal: init.signal }) });
}

// ── Doc delete — the GOVERNED route, adopted (studio#119) ─────────────────────
//
// For two releases this module carried a loud "the registry is CREATE + READ only"
// block here, with a vitest guard and an e2e pin holding the absence honest. The
// wire has now landed on BOTH sides, and both guards moved in this same change,
// exactly as they instructed:
//
//   - wicked-interactive (interactive#189): `DELETE /api/docs/:doc` retires the
//     lineage — a soft, idempotent tombstone (versions kept, name reserved,
//     `wicked.interactive.doc.retired` emitted once; 409 while a build is in flight).
//   - wicked-crew (crew#338): `DELETE /api/v1/projects/:id/interactive/docs/:doc`
//     — the retire above PLUS the sweep of crew's own handoff-ledger rows
//     (`~/.wicked-crew/interactive-*-ledger.json`). The draft leg keys by document
//     id ("one first draft per document lifetime"), so a row that outlives its doc
//     claims the name's first draft forever — the ghost this route exists to kill.
//
// Studio speaks the CREW route, never a raw `DELETE …/interactive/api/docs/:doc`
// through the pure-transport proxy: only the governed route drops crew's ledger
// rows synchronously and reports both halves, loud on divergence. That makes this
// the ONE wrapper in this module whose URL is NOT under the proxy mount — it is a
// crew-owned route one static segment more specific than the proxy's wildcard.

/**
 * The crew-owned governed delete route for one doc:
 * `<apiBase>/projects/:projectId/interactive/docs/:doc` — deliberately NOT
 * `interactiveBase()` + a bridge path (see the block comment above).
 */
export function docDeleteUrl(projectId: string, docId: string): string {
  return `${apiBase()}/projects/${encodeURIComponent(projectId)}/interactive/docs/${encodeURIComponent(docId)}`;
}

/**
 * The 500 PARTIAL — the one state needing operator attention: interactive
 * retired (or the doc was already gone) but crew's ledger sweep failed, so the
 * two stores DIVERGED. Typed so the surface can render it LOUD and verbatim
 * (the wire's own sentence says the retry instruction), never as a generic
 * failure. Retry-safe: the same DELETE again — retire answers already_retired,
 * the sweep is idempotent.
 */
export class DocDeletePartialError extends ApiError {
  /** Crew's ledger report — `ok: false`, with the per-ledger errors named. */
  readonly ledger: InteractiveDocDeleteLedgerReport;
  constructor(wire: string, ledger: InteractiveDocDeleteLedgerReport) {
    super(500, wire);
    this.name = 'DocDeletePartialError';
    this.ledger = ledger;
  }
}

/**
 * What `deleteDoc` resolves with — both settled shapes:
 *  - the retire answer (`retired: true`, possibly `already_retired`) with crew's
 *    ledger report riding along, or
 *  - the GHOST cleanup: interactive answered "unknown doc" (a hand-deleted
 *    workspace) and crew still swept its ledgers — from the UI's seat the doc is
 *    equally gone, so this is a resolution, not an error.
 */
export type DocDeleteResult =
  | (InteractiveDocDeleteResponse & { ghost?: undefined })
  | { ghost: true; name: string; ledger: InteractiveDocDeleteLedgerReport };

/**
 * `DELETE /projects/:projectId/interactive/docs/:doc` — retire the doc on the
 * bridge AND drop crew's handoff-ledger rows, in one governed call (crew#338).
 *
 * Failure shapes, each kept typed for the surface:
 *  - 500 partial   → {@link DocDeletePartialError} (LOUD; carries the ledger report);
 *  - 503 bridge    → {@link BridgeUnavailableError} with the runnable hint;
 *  - 409 in-flight / 502 not-retired / 404 unknown project → `ApiError` with the
 *    wire's own sentence (match on `status`).
 *
 * Own transport rather than `iFetch`: the non-200 answers here carry structured
 * bodies (`ledger`, the ghost 404) that the shared path would flatten to a string.
 */
export async function deleteDoc(projectId: string, docId: string): Promise<DocDeleteResult> {
  const res = await fetch(docDeleteUrl(projectId, docId), { method: 'DELETE' });
  const text = await res.text();
  let body: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null) body = parsed as Record<string, unknown>;
  } catch { /* not JSON — fall through to the generic error path */ }
  if (res.ok) {
    // A 200 whose body is not a JSON object cannot be the wire's delete response — fail at
    // the fetch boundary, not as an undefined-read crash far downstream.
    if (body === undefined) {
      throw new ApiError(res.status, `the delete answered 200 with an unreadable body: ${text.slice(0, 200)}`);
    }
    return body as unknown as InteractiveDocDeleteResponse;
  }
  if (res.status === 503 && body?.['code'] === 'bridge_unavailable') {
    throw new BridgeUnavailableError(typeof body['hint'] === 'string' ? body['hint'] : '');
  }
  const ledger = body?.['ledger'] as InteractiveDocDeleteLedgerReport | undefined;
  // The ghost path: unknown to interactive, ledgers swept anyway (`ledger` present
  // distinguishes it from the unknown-PROJECT 404, which carries none).
  if (res.status === 404 && body?.['error'] === 'unknown doc' && ledger !== undefined) {
    return { ghost: true, name: String(body['name'] ?? docId), ledger };
  }
  const raw = body?.['error'] ?? body?.['message'] ?? text;
  const wire = (typeof raw === 'string' ? raw : JSON.stringify(raw)) || res.statusText;
  // The PARTIAL: crew says so with a 500 whose body names both halves.
  if (res.status === 500 && ledger !== undefined) {
    throw new DocDeletePartialError(wire, ledger);
  }
  throw new ApiError(res.status, wire);
}

/**
 * `POST /d/:docId/api/fork` — branch a new version off `version`. `sourceMessageId`
 * (§7.6) is the thread message the branch came from, carried for the manifest's
 * `meta`; it is omitted entirely when the fork had no message behind it (the strip's
 * own Fork button), rather than sent as null.
 */
export function postFork(
  projectId: string,
  docId: string,
  version: number,
  sourceMessageId?: string,
  expectHead?: number,
): Promise<ForkResult> {
  return iFetch<ForkResult>(
    `${docBase(projectId, docId)}/api/fork`,
    jsonPost({
      from: version,
      ...(sourceMessageId ? { source_message_id: sourceMessageId } : {}),
      // C5 (interactive 0.10.0): the head the caller believes is current. The bridge answers
      // `409 {error: "head_moved", head}` and creates nothing when another version landed.
      ...(expectHead === undefined ? {} : { expect_head: expectHead }),
    }),
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
      const b = e.body as { error?: unknown; head?: unknown } | undefined;
      if (b?.error === 'head_moved' && typeof b.head === 'number') throw new HeadMovedError(b.head);
    }
    throw e;
  });
}

/** `POST /api/fork` with `expect_head` refused: a version landed since. `head` is the current one. */
export class HeadMovedError extends ApiError {
  readonly head: number;
  constructor(head: number) {
    super(409, 'head_moved', { error: 'head_moved', head });
    this.name = 'HeadMovedError';
    this.head = head;
  }
}

/** `POST /d/:docId/api/export` — renders the artifact and returns its download URL. */
export function postExport(
  projectId: string,
  docId: string,
  version: number,
  format: ExportFormat,
  /** Load remote content while the PDF is printed (`allow_remote`): sent only when the person asked for it. */
  opts: { allowRemote?: boolean } = {},
): Promise<ExportResult> {
  return iFetch<ExportResult>(
    `${docBase(projectId, docId)}/api/export`,
    jsonPost({ version, format, ...(opts.allowRemote === true ? { allow_remote: true } : {}) }),
  );
}

/** One finished export on disk — a row of `GET /d/:docId/api/export` (wicked-interactive#236). */
export interface ExportListEntry {
  version: number;
  format: ExportFormat;
  /** The download name (`<doc>_v<N>.<format>`); served at `GET /d/:docId/api/export/file/:name`. */
  name: string;
  bytes: number;
  generated_at: string;
}

/** `GET /d/:docId/api/export` — the doc's finished exports, oldest first (studio#234: a reload
 *  finds the files made in an earlier session). */
export function listExports(projectId: string, docId: string): Promise<ExportListEntry[]> {
  return iFetch<ExportListEntry[]>(`${docBase(projectId, docId)}/api/export`);
}

/** Where a listed export downloads from, on the app's own origin. */
export function exportFileUrl(projectId: string, docId: string, name: string): string {
  return `${docBase(projectId, docId)}/api/export/file/${encodeURIComponent(name)}`;
}

/**
 * One line of `GET /d/:docId/api/conversation` — the doc's announce history
 * (user chat + agent narration, error states included), read from disk
 * (`conversation.jsonl`) so it survives a full bridge restart. Fidelity is
 * PINNED by BRIDGE-UX-1 probe 2 (§8.4.1): `{role, text, ts[, state]}` ONLY —
 * `source_message_id` is dropped at append and `version.created` never enters
 * the transcript, so version anchors CANNOT be rehydrated from this surface;
 * they stay the session-storage stopgap (threadStopgap.ts).
 */
export interface ConversationEntry {
  role: string;
  text: string;
  ts?: string | number;
  /** Set on error narration (`status.posted {state:"error"}` at append time). */
  state?: string;
}

/**
 * `GET /d/:docId/api/conversation` — the §6.3 thread-history read (BRIDGE-UX-1
 * probe 2: a REAL surface, verified against the live bridge). The ONE sanctioned
 * doc-open fetch slice T adds: called once per thread per session, only while
 * the client projection is empty. Entries the wire returns malformed are
 * dropped rather than rendered under a guessed shape.
 */
export function getConversation(projectId: string, docId: string): Promise<ConversationEntry[]> {
  return iFetch<unknown>(`${docBase(projectId, docId)}/api/conversation`)
    .then((body) => (Array.isArray(body) ? body : []).filter((e): e is ConversationEntry =>
      typeof e === 'object' && e !== null
      && typeof (e as ConversationEntry).role === 'string'
      && typeof (e as ConversationEntry).text === 'string'));
}

/** `GET /d/:docId/api/sources` — attached reference files and their index status. */
export function getSources(projectId: string, docId: string): Promise<SourceEntry[]> {
  return iFetch<{ sources: SourceEntry[] }>(`${docBase(projectId, docId)}/api/sources`)
    .then((r) => r.sources);
}

/**
 * `POST /api/events` — emit one UI-originated bus intent. Top-level, never
 * doc-prefixed (§5.4: one bus stream for all docs); route it to a workspace by
 * setting `payload.document_id`.
 */
export function postEvent(projectId: string, evt: InteractiveEvent): Promise<EventAck> {
  return iFetch<EventAck>(
    `${interactiveBase(projectId)}/api/events`,
    jsonPost({ event_type: evt.event_type, payload: evt.payload ?? {} }),
  );
}

// ── Theme learn (§4.6) — the CORRECTED wire (issue #65) ──────────────────────

export type LearnKind = 'url' | 'pdf' | 'image';

/**
 * The learn form's shape, client-side. On the wire it becomes the
 * `wicked.interactive.theme.requested` payload: `url` OR `path` (never both) —
 * exactly the two fields the bridge's `materializeThemeRequested` reads
 * (`wicked-interactive/src/service/handlers.js`). `kind` never travels: it only
 * decides which field the form fills and what the UI says about it.
 */
export interface LearnThemeBody {
  kind: LearnKind;
  /** Live URL rendered to a PDF via headless chrome (kind: 'url'). Never fetched by the
   *  SPA — the bridge owns the SSRF guard (theme-grab.js: http(s) only, reject
   *  loopback/link-local/private, pin resolved addresses). */
  url?: string;
  /** Absolute path of a local PDF or image (kind: 'pdf' | 'image'). Read server-side in
   *  place; the client sends the PATH ONLY — nothing is uploaded from the browser. */
  path?: string;
}

/**
 * Queue a theme learn for one document — the CORRECTED wire (issue #65).
 *
 * Slice 16 invented `POST /api/theme/learn` (and a `GET /api/themes` library); the
 * bridge has NEVER served either (verified against `wicked-interactive/src/service/
 * server.js` — no theme route exists in its history). The real trigger is the bus,
 * exactly as `requestRecord`'s corrected demo wire: `wicked.interactive.theme.requested`
 * is UI-emittable (`events.js` ownership table) and a COMMAND the per-doc workspace
 * materializes (`materializeThemeRequested`: grab the URL to a PDF — or take the local
 * file as-is — then announce it via `theme.learned` for the agent to read).
 *
 * Consequences the caller must design to:
 *   - the learn is DOC-SCOPED: the learned tokens land at `<doc>/theme/learned.theme.json`
 *     and every subsequent version of THAT document wears them (theme-source.js). There
 *     is no cross-doc theme registry and no theme id; what a learn produced for THIS doc
 *     is readable back at `GET /d/:docId/api/theme/learned` (interactive#181 —
 *     `getLearnedTheme` below), which is what the /theme page's brand-learn flow polls.
 *   - the ack is an EventAck, not a result: progress and refusals (including the SSRF
 *     guard's) arrive async as the bridge's own `status.posted` messages in the thread.
 */
export function requestThemeLearn(
  projectId: string,
  docId: string,
  body: LearnThemeBody,
): Promise<EventAck> {
  return postEvent(projectId, {
    event_type: 'wicked.interactive.theme.requested',
    payload: {
      document_id: docId,
      ...(body.kind === 'url' ? { url: body.url } : { path: body.path }),
    },
  });
}

/**
 * `GET /d/:docId/api/theme/learned` — the learned-theme READBACK
 * (wicked-interactive#181, the wire studio#73 was waiting for).
 *
 * What the doc's learn produced, served through the bridge's own apply-seam
 * resolver (`resolveLearnedTheme`), so this body is exactly what every new
 * version of the doc will wear: `{document_id, learned_at, tokens}` where
 * `tokens` is `<doc>/theme/learned.theme.json` VERBATIM — nested
 * `{name, colors:{background,surface,primary,secondary,accent,text_primary,…},
 * fonts:{heading,body,mono}, …}`, partials legal. `learned_at` is the file's
 * mtime (advisory; null when unstattable).
 *
 * Resolves `null` on the route's own `404 {"error":"no learned theme"}` —
 * the doc exists but no learn has landed (or the file is corrupt, which the
 * apply seam degrades past identically). Every OTHER failure still throws:
 * an unknown doc is an express-default 404 with no JSON error to match, a
 * dead bridge is the usual typed 503.
 */
/** What the document engine answers for an uploaded brand source (`PUT /d/:doc/api/theme/source`). */
export interface ThemeSourceUpload {
  document_id: string;
  /** Where the engine stored the file — the path `theme.requested {path}` then names. */
  path: string;
  format: 'pdf' | 'image';
  bytes: number;
}

/** The content types the engine takes for a brand source, and the most it takes (it re-checks both). */
export const THEME_SOURCE_TYPES: Record<'pdf' | 'image', readonly string[]> = {
  pdf: ['application/pdf'],
  image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
};
export const THEME_SOURCE_MAX_BYTES = 20 * 1024 * 1024;

/**
 * `PUT /d/:docId/api/theme/source` — the operator's chosen PDF or image (operator 2026-10-17: "it's impossible
 * to guess what paths it would take but it could be an upload or select file"). The bytes ride a raw body with
 * the file's own content type (no form encoding); the engine checks the type against the first bytes, stores
 * the file in the document's theme dir and answers the path the learn then names. Nothing is served back.
 * An engine without the route answers 404 (crew spawns an older wicked-interactive).
 */
export function uploadThemeSource(projectId: string, docId: string, file: Blob, signal?: AbortSignal): Promise<ThemeSourceUpload> {
  return iFetch<ThemeSourceUpload>(`${docBase(projectId, docId)}/api/theme/source`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
    ...(signal !== undefined ? { signal } : {}),
  });
}

export function getLearnedTheme(
  projectId: string,
  docId: string,
): Promise<LearnedTheme | null> {
  return iFetch<LearnedTheme>(`${docBase(projectId, docId)}/api/theme/learned`)
    .catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404 && e.wire === 'no learned theme') return null;
      throw e;
    });
}

/**
 * `PUT /d/:docId/api/theme/learned {tokens, apply}` — write the doc's theme tokens (EP-I2; protocol 2 `theme.set`,
 * DES-EDITOR-PLUGIN-CONTRACT-001 §6). Interactive re-checks every token with its own grammar (400, nothing
 * written). `apply: true` lands one re-themed version of the head: `{version, parent, kind:'theme'}`, or
 * `{version:null, unchanged:true}` when the tokens change nothing.
 */
export function putLearnedTheme(
  projectId: string,
  docId: string,
  tokens: Record<string, unknown>,
  apply: boolean,
): Promise<{ document_id: string; written: boolean; version: number | null; parent: number | null; kind: string | null; unchanged?: boolean; reason?: string; message?: string }> {
  return iFetch(`${docBase(projectId, docId)}/api/theme/learned`, { method: 'PUT', body: JSON.stringify({ tokens, apply }) });
}

/** `GET /d/:docId/api/theme/learned`'s 200 body (interactive#181). */
export interface LearnedTheme {
  document_id: string;
  /** ISO mtime of the learned file — advisory, null when unstattable. */
  learned_at: string | null;
  /** The learned.theme.json object verbatim. The bridge owns this vocabulary
   *  (it is the same object `themed()` applies), so studio reads it TOLERANTLY
   *  — `adaptLearnedTokens` narrows it — rather than pinning a shape here. */
  tokens: Record<string, unknown>;
}

/**
 * `POST /d/:docId/api/sources { path }` — attach a local reference path (§4.9).
 *
 * The body is `application/json` carrying only the path string — the service reads the files
 * server-side. Nothing is uploaded from the browser. The E2E AC uses `page.on('request')` to
 * confirm no `multipart/form-data` body leaves the page.
 */
export function attachSource(projectId: string, docId: string, path: string): Promise<SourceEntry> {
  return iFetch<SourceEntry>(`${docBase(projectId, docId)}/api/sources`, jsonPost({ path }));
}

// ── Preflight (§5.6, §4.9, slice 17) ─────────────────────────────────────────

/**
 * `GET /api/preflight` — the bridge's own dependency check, proxied like everything
 * else (§5.6). The body is returned RAW: the service owns the dependency vocabulary
 * (which deps exist, what installs each one), so studio reads it tolerantly in
 * `normalizeDeps` rather than pinning a shape the service is free to extend.
 *
 * Rejects with `BridgeUnavailableError` when the bridge itself could not be started
 * (the 503 of §7.12). A dependency that is merely MISSING is reported in the body —
 * the service answered, it just answered with bad news.
 */
export function getPreflight(projectId: string): Promise<unknown> {
  return iFetch<unknown>(`${interactiveBase(projectId)}/api/preflight`);
}

// ── Demo wrappers ─────────────────────────────────────────────────────────────

/**
 * The demos in a project — `GET /api/docs` narrowed to `kind: "demo"`.
 *
 * The registry is ONE list (a demo is a doc whose manifest says so, §4.5), so this is a
 * filter over the existing endpoint rather than a second route: a bridge that only ever
 * served documents still answers, and Video mode shows an empty picker instead of a 404.
 */
export function listDemos(projectId: string): Promise<DocSummary[]> {
  return listDocs(projectId).then((docs) => docs.filter((d) => d.kind === 'demo'));
}

/**
 * `GET /d/:demoId/api/demo/status` — the demo's current recording state
 * (crew#501 / wicked-interactive). Polled on mount and on every `status.posted`
 * thread frame to drive the video-record button from the doc's in_flight state
 * rather than local request flags.
 */
export interface DemoStatus {
  /** The recording's current state name (e.g. `'working'`, `'idle'`). */
  state: string;
  /** True while a recording is in progress — the authoritative busy signal. */
  in_flight: boolean;
  /** Current step number (1-based) when in_flight. */
  step?: number;
  /** Current step label when in_flight. */
  label?: string;
  /** ISO timestamp of when the recording started. */
  since?: string;
  /** ISO timestamp the bridge started the recording job. */
  started_at?: string;
  /**
   * Operator-facing remedy text the bridge sends on a 409 `in_flight` refusal —
   * tells the user what to do instead of queueing a new recording.
   */
  remedy?: string;
}

/** `GET /d/:demoId/api/demo/status` — the demo's recording state. */
export function getDemoStatus(projectId: string, demoId: string): Promise<DemoStatus> {
  return iFetch<DemoStatus>(`${docBase(projectId, demoId)}/api/demo/status`);
}

/**
 * The INJECT wire (§2.2 case 2, §7.7): one `chat.posted` carrying the anchor id into the
 * live agent's session. Both authors of a user message use it — the composer's steer and
 * the feedback overlay's submitted batch — so there is one spelling of "put this in the
 * run" rather than two payloads that drift.
 */
export function injectDocMessage(
  projectId: string,
  docId: string,
  text: string,
  sourceMessageId: string,
): Promise<EventAck> {
  // NOTE (issue #65): slice 16 also rode a `theme_id` on this payload. Nothing consumed
  // it — not the bridge, not the assist skill — because the theme registry it named never
  // existed. The doc's learned theme (requestThemeLearn) is applied server-side at every
  // version creation, so the message carries no theme field.
  return postEvent(projectId, {
    event_type: 'wicked.interactive.chat.posted',
    payload: { role: 'user', text, document_id: docId, source_message_id: sourceMessageId },
  });
}

// ── A deck's own operations and review (DES-PRESENTATION-EDITOR-001 I-D1, I-D2; P-D1) ───────────

/** One deck op as the engine takes it (`POST /d/:doc/api/deck {expect_head, op}`). */
export interface DeckOpWire { type: 'slide-insert' | 'slide-duplicate' | 'slide-move' | 'notes-set'; slide: string; after?: string | null; text?: string; all_notes_text?: string }

/** What the deck route answers: the version it made, or that nothing changed. */
export type DeckOpResult = { version: number; parent: number } | { unchanged: true; head: number };

/** `POST /d/:doc/api/deck`: one op, one version, no model. `expect_head` is required (C5): a moved
 *  head throws {@link HeadMovedError}. A slide the version does not have is a 422 with its reason. */
export function postDeckOp(projectId: string, docId: string, expectHead: number, op: DeckOpWire): Promise<DeckOpResult> {
  return iFetch<DeckOpResult>(`${docBase(projectId, docId)}/api/deck`, jsonPost({ expect_head: expectHead, op })).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
      const b = e.body as { error?: unknown; head?: unknown } | undefined;
      if (b?.error === 'head_moved' && typeof b.head === 'number') throw new HeadMovedError(b.head);
    }
    throw e;
  });
}

export type SlideDecisionKind = 'approved' | 'changes_requested';
export type AudiencePresetWire = 'exec' | 'eng' | 'customer' | 'custom';

/** One slide of a version's review: the newest decision on it (given on this version or one it
 *  descends from) and whether it still holds here (`current`: the slide's content hash is unchanged). */
export interface SlideReview {
  slide_id: string | null;
  hash: string;
  decision: { decision: SlideDecisionKind; version: number; note: string | null; at: string | null; current: boolean } | null;
}
export interface DeckAudience { preset: AudiencePresetWire; label: string | null; version: number | null; at: string | null }
export interface DeckProposal { base: number; preset: AudiencePresetWire; label: string | null; at: string }
export interface DeckReview { version: number; head: number; audience: DeckAudience | null; proposal: DeckProposal | null; slides: SlideReview[] }

/** `GET /d/:doc/api/deck/review?version=`. `null` when the engine has no review store yet (404 on the
 *  route itself), so the rail says so instead of guessing. */
export async function getDeckReview(projectId: string, docId: string, version: number): Promise<DeckReview | null> {
  try {
    return await iFetch<DeckReview>(`${docBase(projectId, docId)}/api/deck/review?version=${encodeURIComponent(String(version))}`);
  } catch (e) {
    // The route missing (an older engine) answers express's own 404 page, never JSON with an `error`.
    if (e instanceof ApiError && e.status === 404 && (e.body as { error?: unknown } | undefined)?.error === undefined) return null;
    throw e;
  }
}

/** `POST /d/:doc/api/deck/decisions`: a person's decision on a slide as it reads in `version`. */
export function postSlideDecision(projectId: string, docId: string, body: { version: number; slide_id: string; decision: SlideDecisionKind | 'cleared'; note?: string }): Promise<{ decision: unknown }> {
  return iFetch(`${docBase(projectId, docId)}/api/deck/decisions`, jsonPost({ ...body, author: 'studio' }));
}

/** `PUT /d/:doc/api/deck/audience`. */
export function putDeckAudience(projectId: string, docId: string, body: { version: number; preset: AudiencePresetWire; label?: string }): Promise<{ audience: DeckAudience }> {
  return iFetch(`${docBase(projectId, docId)}/api/deck/audience`, { method: 'PUT', body: JSON.stringify(body) });
}

/** `POST /d/:doc/api/deck/proposal`: one audience proposal at a time (409 `proposal_open`). */
export function openDeckProposal(projectId: string, docId: string, body: { base: number; preset: AudiencePresetWire; label?: string }): Promise<{ proposal: DeckProposal }> {
  return iFetch(`${docBase(projectId, docId)}/api/deck/proposal`, jsonPost(body));
}

/** `POST /d/:doc/api/deck/proposal/close`: kept (the audience becomes the proposal's) or dropped. */
export function closeDeckProposal(projectId: string, docId: string, body: { outcome: 'kept'; version: number } | { outcome: 'dropped' }): Promise<{ outcome: string }> {
  return iFetch(`${docBase(projectId, docId)}/api/deck/proposal/close`, jsonPost(body));
}

/**
 * crew#2216: the URL for a document version's iframe. Auth off (no held bearer): the plain URL, at once. Signed in: a
 * browser frame cannot send a bearer, so ask crew (through the authenticated fetch) for the same path with a one-minute
 * grant for exactly that version. Any failure (an older daemon with no route, a refusal, a network error) returns the
 * plain URL, which then behaves as it did.
 */
export async function frameUrlFor(projectId: string, docId: string, version: number): Promise<string> {
  const plain = interactiveDocUrl(projectId, docId, version);
  if (!hasAuthToken()) return plain;
  try {
    const res = await fetch(`${interactiveBase(projectId).replace(/\/interactive$/, '/interactive-frames')}/${encodeURIComponent(docId)}/${version}/grant`, { method: 'POST' });
    if (!res.ok) return plain;
    const body = (await res.json()) as { url?: unknown };
    if (typeof body.url !== 'string') return plain;
    const want = new URL(plain, document.baseURI);
    const got = new URL(body.url, want.origin);
    // Only the same path on the same daemon: the reply never points the frame anywhere else.
    return got.origin === want.origin && got.pathname === want.pathname ? got.href : plain;
  } catch {
    return plain;
  }
}
