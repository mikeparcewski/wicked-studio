import { hasAuthToken } from '../api/authToken.js';
import { entryUrlFor } from './entryGrant.js';
import { judgeKey, judgeTyped } from './keys.js';
import type { WriteVerb } from '../board/artifactMorph.js';
import { changedBy, chipsFor, elementLabel, type Chip, type VersionKind } from './model.js';
import { chapterInventoryOf, checkOps, inventoryOf, themeTokensOf, type Inventory, type WireItem } from './ops.js';
import type { AppParamsSchema, AppSpec, CoreEvent } from '../api/types.js';
import type { EditorGrantsChangedFrame } from '../api/editorGrants-wire.js';
import { subscribeCoreEvents } from '../hooks/eventTap.js';
import type { AppHostPort, AppMode } from './apps/appAdapter.js';
import { componentWords } from './apps/appOps.js';
import {
  APP_ONLY, APPS_EDITOR, EVENTS, LIMITS, MCP_METHODS, PANEL_SUMMARY_CHARS, REQUESTS, event, negotiate, parseInbound, parseReady, refuse, reply, request, sizeOf,
  type MediaRef, type PanelTone, type AnchorRef, type ErrorCode, type PermissionId, type Size,
} from './protocol.js';
import type { EventsBatch } from './runEvents.js';
import type { ExportOption, ExportOutcome } from './hostApi.js';
import { clampCardHeight, parseSurfaces, parseWireSurfaces, sameSurfaces, v1Surfaces, valuesOk, controlValueOk, type FullMode, type Surfaces } from './surfaces.js';

/** Protocol 2's three surfaces (DES-EDITOR-PLUGIN-CONTRACT-001 §4). */
export type Surface = 'card' | 'options' | 'full';
/** The v1 size a surface is told as, to a protocol-1 plugin. */
export function sizeOfSurface(s: Surface): Size { return s === 'card' ? 'inline' : s === 'options' ? 'pane' : 'full'; }
/** Per options tab (§6): the newest confirmed `rev`, whether a change is in flight, and the queue behind it. */
interface TabState { rev: number; busy: boolean; queue: Map<string, { value: unknown; waiters: Array<(applied: boolean) => void> }> }
/** How long a plugin has to answer a host request (`host.action`, `host.mode`, `options.changed`). */
export const HOST_REPLY_MS = 2_000;

/**
 * THE PLUGIN HOST (DES-EDITOR-PLUGINS-001 §5.3-§5.10, §6, §8; slice EP-P1). One controller per
 * editor frame, framework-free so the conformance harness and the React wrapper drive the same code.
 *
 *  - The frame is created with EXACTLY `sandbox="allow-scripts"` (an opaque origin, no forms, popups,
 *    top navigation, downloads or modals) and no `allow=` features.
 *  - The handshake happens AT MOST ONCE per frame element: the one `plugin.ready` window message is
 *    accepted only from that frame's own window, for the editor/version the host loaded, with a
 *    protocol overlap. The host then transfers a MessagePort and ignores every window message from
 *    the frame. A second `load` of the frame (it navigated) is a teardown; an element is never re-used.
 *  - No `plugin.ready` within 3 s of the frame's document loading: teardown, "didn't start" (a document that never
 *    loads: "didn't load" at 90 s). `host.ping` every 10 s, 2 s to answer.
 *  - Every message is strictly parsed; every request is checked against the host's grant set (crew's
 *    decided set) and answered within 10 s; 200 messages/s, then `rate_limited`, teardown after 5 s.
 *  - Edits: one write in flight; ops checked against the HOST's inventory of the current version,
 *    text escaped, colours by grammar; the thread line and its Undo are the host's.
 *  - Chips carry host-written labels; drafted text is a separate block; forwarded keys are allowlisted
 *    and activation-bound; `ui.typed` is one grapheme with focus in the frame. Three drops tear down.
 *  - Full screen is the host's own container, never the frame.
 *  - MCP (DES-MCP-INSPECTOR-001 §4): `mcp.request` reaches only the server the operator connected in
 *    the host's own chrome (`HostOptions.mcp`), a `tools/call` only under the operator's click, and
 *    every call is reported to the host's call line. `mcp.state` / `mcp.log` reach only a frame that
 *    holds `mcp.session`; the session id, command, URL, env and headers never reach it at all.
 */

export interface ArtifactRef {
  kind: string;
  title: string;
  version: number;
  head: number;
  readonly: boolean;
  lockedParts: AnchorRef[];
}

/** The head moved to a version the reply itself does not make the plugin's current one (EP-P2, codex
 *  r2/r3): a write that landed while a helper's later version was already the head, a match that could
 *  not be told apart, a stale edit's new head, the fork an undo made. The host strips it from the reply
 *  and posts `artifact.changed` for it right after — or alone, when the reply already timed out — so the
 *  plugin shows the head and never stays on the version it wrote or was looking at. `made` is the version an undo
 *  made, set when a later version is already the head: `made` is this editor's to undo, that head is not. */
export interface MovedOn { head: number; kind: VersionKind; made?: number }

/** The result of one `mcp.request` the host's page made for the plugin: the server's answer, or the
 *  protocol code the plugin is told with the host's own words. */
export type McpBridgeResult = { response: unknown; ms: number; truncated: boolean } | { error: ErrorCode; message: string };

/** What the inspector page gives the host (DES-MCP-INSPECTOR-001 §4): the one connected session, held
 *  by the page, never by the plugin. Absent (the dev and conformance hosts) = no session: `unavailable`. */
export interface McpHostBridge {
  request(method: string, params: Record<string, unknown> | undefined): Promise<McpBridgeResult>;
  /** Each surface hears the current session and log backlog on subscribe, then live updates. */
  subscribe?(events: McpSessionEvents): () => void;
  /** The session owner's call line includes calls and refusals from every surface. */
  onCall?(call: McpCall): void;
}

export interface McpSessionEvents {
  state(payload: Record<string, unknown>): void;
  log(entries: readonly unknown[]): void;
}

/** One `mcp.request`, as the host's call line counts it: `sent` when it leaves, `done` with its outcome. */
export type McpCall =
  | { phase: 'sent'; method: string; tool: string | null; call?: number }
  /** `sent: false` = the host refused it before it left (no click, not connected, not a listed method). `call` ties a
   *  sent call's `done` to its `sent` (page-wide, across frames), so a session owner can drop an obsolete completion. */
  | { phase: 'done'; method: string; tool: string | null; sent: boolean; ms: number | null; outcome: 'ok' | 'server-error' | ErrorCode; call?: number };

let mcpCallSeq = 0;

export type AdapterResult<T> = (T & { moved?: MovedOn }) | { error: ErrorCode; message: string; head?: number; moved?: MovedOn };

/** (studio#1252) The items of a write the artifact's engine did not apply while the rest landed as the version: each
 *  item's anchor and the engine's reason code, and the reasons in plain words. */
export interface NotApplied { items: { selector: string; reason: string }[]; words: string }

/** What the host can do with the artifact. A method an artifact does not support answers `unsupported`. */
export interface HostAdapter {
  /** Only a host-side adapter may opt into waiting for a render before acknowledging an edit. */
  readonly rendersOnWrite?: boolean;
  artifact(): ArtifactRef;
  media?(ref: MediaRef): Promise<AdapterResult<{ type: string; blob: Blob }>>;
  read(version?: number): Promise<AdapterResult<{ version: number; content: { type: 'html'; html: string } | Record<string, unknown> }>>;
  versions(): Promise<AdapterResult<{ versions: { version: number; parent: number | null; createdAt: string }[]; head: number }>>;
  /** `notApplied`: part of the write landed as `version`, and these items did not (studio#1252). */
  write(base: number, items: WireItem[], summary: string): Promise<AdapterResult<{ version: number; notApplied?: NotApplied }>>;
  undo(version: number): Promise<AdapterResult<{ undone: true }>>;
  fork(from: number): Promise<AdapterResult<{ version: number }>>;
  checks?(): Promise<AdapterResult<{ checks: { id: string; text: string }[]; total: number }>>;
  exportAs?(format: string): Promise<AdapterResult<{ started: true }>>;
  /** The formats the host's own Export makes, and the call that makes one of `version` (a data plane whose files the
   *  host makes, e.g. interactive): a plugin's `export.request` uses them when the adapter has no `exportAs`. */
  exports?(): readonly ExportOption[];
  exportFile?(format: string, version: number): Promise<ExportOutcome>;
  /** `artifact.sources` (`sources.read`): the reference files the artifact was made from. An adapter without it never
   *  has the grant announced (plugins-complete G25: a grant must be a function the host delivers). */
  sources?(): Promise<AdapterResult<{ sources: { name: string; status: string }[] }>>;
  /** Protocol 2 `theme.set` (§6): write the artifact's theme tokens on `base`, as a new version. */
  theme?(base: number, tokens: Record<string, unknown>): Promise<AdapterResult<{ version: number }>>;
}

/** What the host shows or does in its own chrome — never the plugin's words as the operator's. */
export interface HostUi {
  chips(chips: Chip[]): void;
  draft(text: string, chips: Chip[]): void;
  typed(grapheme: string): void;
  key(key: string): void;
  morph(to: Size): void;
  status(line: string): void;
  notes(count: number): void;
  /** `checks.contribute`: the plugin's own notes, each one line. Advisory: the host shows them as the plugin's, never
   *  as a review or a check that ran (plugins-complete G25). */
  advisory?(notes: readonly { id: string; text: string }[]): void;
  /** A plugin's `export.request` for a format the host's own Export makes (`exportFile`): the host draws it as an
   *  offer the operator presses, never a file made on the plugin's say-so (plugins-complete G25). Absent = this
   *  surface draws no offer (an options instance): the request answers `unsupported`. */
  exportOffer?(offer: { format: string; label: string }): void;
  thread(line: string): void;
  /** A write this editor made, structured, so a host can draw its own line and Undo (EP-P2). `anchors`
   *  are the HOST-checked ids the write touched — the words of the line come from them, never from
   *  the plugin's `summary` (codex r1). */
  written?(w: { version: number; base: number; summary: string; anchors: string[]; verb: WriteVerb; words?: string }): void;
  /** A write refused or failed, for the host's failed line (including writes from Options). */
  writeFailed?(message: string, code?: ErrorCode): void;
  /** EP-P3 (codex r1): the version the plugin read — the one it shows, which the checks panel describes. */
  shown?(version: number): void;
  fullscreen(): Promise<boolean>;
  torn(reason: string): void;
  log(entry: HostLogEntry): void;
  /** Every `mcp.request` the plugin made, for the host-drawn call line (no call is quiet). */
  mcpCall?(call: McpCall): void;
  /** Protocol 2 (DES-EDITOR-PLUGIN-CONTRACT-001): the surfaces the host renders this plugin's three surfaces from,
   *  the protocol negotiated, and why it fell back to the v1 mapping, if it did. Called once, at the handshake. */
  surfaces?(s: Surfaces, protocol: number, note: string | null): void;
  /** A confirmed values snapshot for a host-rendered controls tab (newest `rev` only). */
  optionsValues?(tab: string, values: Record<string, unknown>): void;
  /** A card with `aspect:"auto"` asked for this height (already clamped). */
  cardHeight?(px: number): void;
  /** Another instance of this artifact's group pointed at these anchors: relay them (`host.selection`). */
  selected?(anchors: AnchorRef[]): void;
  /** The plugin began (`true`) or ended (`false`) showing its content to an audience (`ui.present`). */
  present?(on: boolean): void;
  /** Protocol 3: the plugin asked to fold (true) or unfold its own block. The host decides, then says `host.fold`. */
  fold?(folded: boolean): void;
  /** Protocol 3 `steer.propose`: the plugin suggests a steering note. The host draws it with its OWN Send; nothing is
   *  sent until a person presses it. */
  steerProposal?(text: string): void;
  /** Protocol 3 `panel.summary`, from a plugin shown as a panel section (`events.panel`): its folded heading's line. */
  panelSummary?(summary: { text: string; tone: PanelTone }): void;
}

/**
 * Protocol 3 (power mode spike 3): the run's working document, for a run-thread plugin holding `doc.read` /
 * `doc.propose_edit`. The HOST decides whose an edit is ({@link EditorHost}): `operator` only for typed text the plugin
 * sends under a real click or key in its own frame; everything else is the plugin's own (`plugin`).
 */
export interface HostDoc {
  read(): Promise<AdapterResult<{ view: unknown }>>;
  propose(edit: { base: number; section: string; text: string }, by: 'operator' | 'plugin'): Promise<AdapterResult<{ version: number | null; unchanged: boolean; by: 'operator' | 'plugin' }>>;
}

/** The sections a plugin may write as itself (crew's `PLUGIN_SECTIONS`): its own lines under Decisions, Open questions
 *  and Next. Never Goal, Approach or Constraints, and a plugin's text never steers (crew steers a person's edit only). */
export const PLUGIN_DOC_SECTIONS: ReadonlySet<string> = new Set(['decisions', 'questions', 'next']);

/** Protocol 3 (observe): the run events one instance may hear. The host subscribes only after a handshake that
 *  negotiated 3, and posts each batch as `events.batch`; the rows are already filtered to `topics`. */
export interface HostEvents {
  runId: string;
  /** The granted topic patterns, said in `host.hello` so the plugin knows what it will hear. */
  topics: readonly string[];
  /** The part of the run this instance reports on (a power run's phase: its name, label and units), said in
   *  `host.hello` as `observe.scope`. Absent = the whole run. The rows are the run's, unfiltered: the plugin scopes. */
  scope?: { phase: string; label: string; ords: readonly number[] };
  /** The panel section this instance is the body of (DES-LEARN §1.2), said in `host.hello` as `observe.panel`: the
   *  host draws the section's chrome (fold, pin, title, summary), so the plugin draws only the body and says its
   *  folded line with `panel.summary`. Absent = a block of its own (it draws its own summary line). */
  panel?: { slot: 'run.details'; id: string };
  subscribe(deliver: (batch: EventsBatch) => void): () => void;
}

export type HostLogEntry =
  | { at: number; kind: 'handshake'; editor: string; version: string }
  | { at: number; kind: 'ignored-window-message'; why: string }
  | { at: number; kind: 'in'; type: string; ok: boolean; why?: string }
  | { at: number; kind: 'refused'; type: string; code: ErrorCode; why: string }
  | { at: number; kind: 'dropped'; type: string; why: string }
  | { at: number; kind: 'written'; version: number; items: WireItem[] }
  | { at: number; kind: 'teardown'; reason: string }
  | { at: number; kind: 'load'; count: number };

export interface HostOptions {
  container: HTMLElement;
  src: string;
  editor: string;
  version: string;
  /** The editor's own name ("Terms checker"): third-party thread lines start with it. */
  name: string;
  /** The frame's accessible title ("Terms checker: Library proposal, version 3"). */
  title: string;
  size: Size;
  grants: readonly PermissionId[];
  /** Re-read this host's decided grant set after an editor grant change. Absent = a caller-fixed set. */
  regrant?: () => Promise<readonly PermissionId[]>;
  theme: Record<string, string>;
  prefs: { reducedMotion: boolean; techDetails: boolean; locale: string };
  /** Third-party editors' thread lines are prefixed with their title. */
  firstParty: boolean;
  adapter: HostAdapter;
  ui: HostUi;
  /** The inspector page's session (DES-MCP-INSPECTOR-001); absent = `mcp.request` answers `unavailable`. */
  mcp?: McpHostBridge;
  /** Protocol 2: the surface this instance is (default: from `size`), its options tab, its full-screen mode. */
  surface?: Surface;
  tab?: string;
  mode?: FullMode;
  /** The registry's copy of the surfaces (§5.1). When given, `plugin.ready`'s copy must be the same. */
  declared?: unknown;
  /** The registry's sizes, for the v1 mapping. */
  sizes?: readonly string[];
  /** Protocol 3: the run events this instance observes (a run-thread plugin). Absent = no `events.batch`, ever. */
  events?: HostEvents;
  /** Protocol 3: the run's working document (a run-thread plugin). Absent = `doc.*` answers `unavailable`. */
  doc?: HostDoc;
  /** DES-APPS-001 K4: an app (kind `app`). Present = the host answers `spec.edit`, `app.history`, `data.query`,
   *  `data.action` and `link.open`, and gives the first-party `wicked-apps` bundle {@link APP_ONLY}. */
  app?: AppHostPort;
  /** The `ui.height` bounds this instance accepts (a folded run-thread block is one line); default the card's. */
  heightRange?: { min: number; max: number };
  /** The host's real user activation at receipt (`navigator.userActivation.isActive`). */
  activation?: () => boolean;
  /** Whether focus is in this editor's frame (`document.activeElement === frame`). */
  focusInFrame?: (frame: HTMLIFrameElement) => boolean;
  now?: () => number;
}

const NO_ACTIVATION = (): boolean => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive === true;

/** The written line (EP-P3): what the write did, in one verb — every item a remove is "removed", every
 *  item a colour "restyled", anything else (text, or a mix) "changed". */
export function writeVerb(items: readonly WireItem[]): WriteVerb {
  const [first] = items;
  if (items.length === 1 && first?.type === 'deck') {
    return first.op.type === 'slide-insert' ? 'added' : first.op.type === 'slide-duplicate' ? 'duplicated' : first.op.type === 'slide-move' ? 'moved' : 'changed';
  }
  return items.every((it) => it.type === 'remove') ? 'removed' : items.every((it) => it.type === 'style-edit') ? 'restyled' : 'changed';
}

/**
 * The host's own words for a write on a deck (P-D1), from ITS inventory of the version the write was
 * made on — slide numbers are places in the deck, never anchor indexes — or null when the write is not
 * a slide's (an element edit keeps the anchor words).
 */
export function deckWords(items: readonly WireItem[], inv: Inventory): string | null {
  const [first] = items;
  if (first === undefined || inv.slides.size === 0) return null;
  const n = (id: string | null | undefined): number | null => (id == null ? null : inv.slides.get(id)?.n ?? null);
  if (first.type === 'deck') {
    const at = n(first.op.slide);
    if (at === null) return null;
    if (first.op.type === 'slide-insert') {
      const after = n(first.op.after);
      return after === null ? 'a slide at the start' : `a slide after slide ${after}`;
    }
    if (first.op.type === 'slide-move') {
      const after = n(first.op.after);
      return after === null ? `slide ${at} to the start` : `slide ${at} to after slide ${after}`;
    }
    if (first.op.type === 'notes-set') return `slide ${at}’s notes`;
    return `slide ${at}`;
  }
  if (items.length === 1 && first.type === 'remove') {
    for (const s of inv.slides.values()) if (s.wid === first.selector) return `slide ${s.n}`;
  }
  // An element edit on a deck: named by the slide it sits in, by place (codex-proofing the order bug —
  // an anchor's own index stays what it was when the slide was first seen).
  const places = [...new Set(items.map((it) => inv.wids.get(it.selector)?.deckN))];
  if (places.length === 1 && places[0] !== undefined) {
    return items.every((it) => it.type === 'content-edit') ? `slide ${places[0]}’s text` : `a part of slide ${places[0]}`;
  }
  return null;
}

export function threadLine(firstParty: boolean, name: string, items: readonly WireItem[], summary: string, version: number): string {
  return `${firstParty ? 'You' : name} ${writeVerb(items)} ${summary} · Version ${version}`;
}

/** (studio#1252) The longest not-applied line the host draws: its own words, so not held to a plugin's status limit. */
export const NOT_APPLIED_CHARS = 280;

/**
 * (studio#1252) The host's line for a write that landed only in part: which parts were not applied (by their text in
 * the version the edit was made on, as many as fit, the rest counted), and the engine's reasons. Said beside the
 * written line (its Undo stays): the version is the part that landed. Bounded by {@link NOT_APPLIED_CHARS}; the reasons
 * keep their room, so a long list never pushes them out.
 */
export function notAppliedLine(n: NotApplied, inv: Inventory, max = NOT_APPLIED_CHARS): string {
  const parts = [...new Set(n.items.map((i) => i.selector))];
  const labels = parts.flatMap((sel) => {
    const text = (inv.wids.get(sel)?.text ?? '').replace(/\s+/gu, ' ').trim();
    return text === '' ? [] : [`“${text.length > 30 ? `${text.slice(0, 29)}…` : text}”`];
  });
  const head = 'Part of this edit was not applied (';
  const words = n.words.length > max / 2 ? `${n.words.slice(0, Math.floor(max / 2) - 1)}…` : n.words;
  const end = `): ${words}.`;
  const what = (shown: readonly string[]): string => {
    const rest = parts.length - shown.length;
    if (shown.length === 0) return rest === 1 ? 'one part' : `${rest} parts`;
    return rest === 0 ? shown.join(', ') : `${shown.join(', ')}, ${rest === 1 ? 'one more part' : `${rest} more parts`}`;
  };
  let shown: string[] = [];
  for (const l of labels) {
    const next = [...shown, l];
    if (head.length + what(next).length + end.length > max) break;
    shown = next;
  }
  return `${head}${what(shown)}${end}`;
}

/** How long after focus leaves an app's frame a spec op from it is still the person's (see `justInFrame`). */
export const SPEC_EDIT_AFTER_FOCUS_MS = 1_500;
/** How often an app host reads whether focus is in its frame. */
export const FOCUS_POLL_MS = 250;

/** Write refusals the host or adapter makes before anything is sent: nothing was written. */
const UNSENT: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['not_granted', 'bad_request', 'too_large', 'unsupported', 'rate_limited', 'refused', 'head_moved']);


/**
 * DES-CHAT-ARTIFACTS-001 §5.1: write requests accepted from a plugin and not yet answered, per adapter — the card's
 * host and its Options host share the artifact's adapter, so a chat send waits for an edit made in either, from the
 * moment it is accepted (before its inventory read reaches the adapter).
 */
const acceptedWrites = new WeakMap<object, Set<Promise<unknown>>>();
function trackAcceptedWrite(adapter: object, work: Promise<unknown>): void {
  let set = acceptedWrites.get(adapter);
  if (set === undefined) acceptedWrites.set(adapter, (set = new Set()));
  set.add(work);
  const done = (): void => { set.delete(work); };
  work.then(done, done);
}
/** Wait (a few rounds at most) for every write accepted by any host of this adapter to be answered. */
export async function adapterWritesSettled(adapter: object): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    const set = acceptedWrites.get(adapter);
    if (set === undefined || set.size === 0) return;
    await Promise.allSettled([...set]);
  }
}

export class EditorHost {
  readonly frame: HTMLIFrameElement;
  private port: MessagePort | null = null;
  private handshaken = false;
  private torn = false;
  /** The write request whose timeout line the host is showing, while no later line replaced it (codex r5). */
  private timeoutLine: string | null = null;
  /** Wait for every write request accepted so far, by any host of this artifact, to be answered. */
  async writesSettled(): Promise<void> {
    await adapterWritesSettled(this.o.adapter);
  }
  private loads = 0;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingWait: ReturnType<typeof setTimeout> | null = null;
  private pingSeq = 0;
  private drops = 0;
  /** Tool calls refused for want of the operator's click; three tear the frame down. */
  private mcpRefusals = 0;
  /** `mcp.state` / `mcp.log` the page posted before the handshake: delivered right after `host.hello`. */
  private pendingMcpState: Record<string, unknown> | null = null;
  private pendingMcpLog: unknown[] = [];
  private unsubscribeMcp: (() => void) | undefined;
  private unsubscribeEvents: (() => void) | undefined;
  private unsubscribeApp: (() => void) | undefined;
  /** One action card or link question at a time (DES-APPS-001 §7.3). */
  private asking = false;
  /** Window messages after the handshake: counted against the flood limit, logged only the first few. */
  private ignoredWindow = 0;
  /** One typed character per gesture (§5.10): spent by an accepted `ui.typed`, re-armed only when
   *  focus enters the frame again — transient activation lasts seconds and is not consumed (Copilot). */
  private typingSpent = false;
  private readonly onHostBlur = (): void => {
    if (!this.inFrame()) return;
    this.typingRearm();
  };
  /** The last moment this frame held the person's gesture (focus in it AND real activation), for {@link justInFrame}.
   *  Only that moment starts the grace: focus merely leaving the frame does not (codex r9 P1: a frame idle until its
   *  activation expired, then a click on studio's chrome, was a fresh grant). Read by the focus poll and at each request. */
  private gestureAt = Number.NEGATIVE_INFINITY;
  private noteGesture(): void { if (this.clickedNow()) this.gestureAt = this.now(); }
  private focusPoll: ReturnType<typeof setInterval> | null = null;
  private writing = false;
  private grants: Set<PermissionId>;
  private grantSeq = 0;
  private unsubscribeGrants: (() => void) | undefined;
  private ownVersions = new Set<number>();
  private inventory: { version: number; inv: Inventory; tokens: Set<string> } | null = null;
  private rate = { second: 0, count: 0, overSince: null as number | null };
  private readonly now: () => number;
  private readonly onWindow = (e: MessageEvent): void => this.windowMessage(e);
  private readonly onLoad = (): void => this.frameLoaded();
  /** The protocol the handshake negotiated (1 until then), and the surfaces rendered from it. */
  private protocol = 1;
  private decl: Surfaces | null = null;
  /** Host → plugin requests in flight (`host.action`, `host.mode`, `options.changed`). */
  private pending = new Map<string, { resolve: (r: { ok: boolean; payload: unknown }) => void; timer: ReturnType<typeof setTimeout> }>();
  private hostSeq = 0;
  /** Per options tab: the newest confirmed `rev`, the change in flight, and the queue behind it (§6). */
  private tabs = new Map<string, TabState>();

  constructor(private readonly o: HostOptions) {
    this.now = o.now ?? Date.now;
    this.grants = this.appGrants(o.grants);
    const f = document.createElement('iframe');
    // A props-style object, so the testid scanner (scripts/testid-inventory.mjs) sees `editor-frame`.
    const attrs: Record<string, string> = {
      sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', title: o.title, 'data-testid': 'editor-frame', 'data-editor': o.editor,
    };
    for (const [k, v] of Object.entries(attrs)) f.setAttribute(k, v);
    f.className = 'wk-editor-frame';
    this.frame = f;
  }

  mount(): void {
    this.unsubscribeGrants = subscribeCoreEvents((e) => { void this.grantsChanged(e); });
    window.addEventListener('message', this.onWindow);
    window.addEventListener('blur', this.onHostBlur);
    this.frame.addEventListener('load', this.onLoad);
    // An app: whether the frame holds the person's gesture, read every quarter second (Firefox fires no host-window
    // event for a frame's focus, so polling is the one signal every engine gives).
    if (this.o.app !== undefined && this.o.app.tile === undefined) {
      this.focusPoll = setInterval(() => this.noteGesture(), FOCUS_POLL_MS);
    }
    // The 3 s for plugin.ready start when the frame's document has loaded (frameLoaded): a slow daemon serving the
    // bundle is not a plugin that failed to start (orchestrator 2026-10-14: :7701 took 20-59 s to serve the deck's
    // entry, and the card tore down at 3 s). A document that never loads is torn down at loadMs. Armed before the
    // frame is inserted: an insertion may fire its first load synchronously (codex h2 r22 P3).
    this.readyTimer = setTimeout(() => { if (!this.handshaken) this.teardown('This editor didn’t load'); }, LIMITS.loadMs);
    const attach = (src: string): void => {
      if (this.torn) return;
      this.frame.src = src;
      this.o.container.appendChild(this.frame);
    };
    // crew#2213: a signed-in (team) page loads the entry through a short-lived grant URL; auth off attaches at once.
    if (hasAuthToken()) void entryUrlFor(this.o.src).then(attach); else attach(this.o.src);
    this.unsubscribeMcp = this.o.mcp?.subscribe?.({
      state: (payload) => this.mcpState(payload),
      log: (entries) => this.mcpLog(entries),
    });
  }

  get alive(): boolean { return !this.torn; }
  get connected(): boolean { return this.handshaken && !this.torn; }

  private async grantsChanged(e: CoreEvent | EditorGrantsChangedFrame): Promise<void> {
    if (this.torn || e.type !== 'editorGrantsChanged' || e.id !== this.o.editor) return;
    const seq = ++this.grantSeq;
    if (e.reason === 'removed') {
      this.setGrants([]);
      this.log({ kind: 'in', type: e.type, ok: true, why: 'Editor removed; grants dropped' });
    } else if (this.o.regrant !== undefined) {
      let grants: readonly PermissionId[];
      try {
        grants = await this.o.regrant();
      } catch {
        grants = [];
      }
      if (this.torn || seq !== this.grantSeq) return;
      this.setGrants(grants);
      this.log({ kind: 'in', type: e.type, ok: true, why: 'Editor grants re-read' });
    }
  }

  // ── handshake ─────────────────────────────────────────────────────────────────────────────

  private windowMessage(e: MessageEvent): void {
    if (this.torn || e.source !== this.frame.contentWindow) return; // not this frame: not ours
    if (this.handshaken) {
      // The window is not a second channel: it counts toward the flood limit, and a flood of it
      // cannot grow the host log without bound (Copilot).
      this.ignoredWindow += 1;
      if (this.ignoredWindow <= 50) this.log({ kind: 'ignored-window-message', why: 'after the handshake every message rides the port' });
      this.overRate();
      return;
    }
    const ready = parseReady(e.data);
    if (ready === null) { this.log({ kind: 'ignored-window-message', why: 'not a plugin.ready' }); return; }
    if (ready.editor !== this.o.editor || ready.version !== this.o.version) {
      this.log({ kind: 'ignored-window-message', why: `plugin.ready for ${ready.editor}@${ready.version}, loaded ${this.o.editor}@${this.o.version}` });
      return;
    }
    const negotiated = negotiate(ready.protocol);
    if (negotiated === null) { this.teardown('This editor speaks a protocol studio does not'); return; }
    // Protocol 2 needs a surfaces declaration that parses, and that is the registry's own when crew lists one
    // (§5.1); otherwise the host falls back to the v1 mapping and says why.
    let note: string | null = null;
    let decl: Surfaces | null = null;
    if (negotiated >= 2) {
      const mine = parseSurfaces(ready.surfaces);
      if (!mine.ok) note = `This editor's surfaces were refused (${mine.reason}); shown the protocol-1 way.`;
      else if (this.o.declared !== undefined) {
        const reg = parseWireSurfaces(this.o.declared);
        if (!reg.ok || !sameSurfaces(reg.value, mine.value)) note = 'This editor declares other surfaces than its manifest; shown the protocol-1 way.';
        else decl = mine.value;
      } else decl = mine.value;
    }
    this.protocol = decl === null ? 1 : negotiated;
    if (this.protocol === 1 && !ready.protocol.includes(1)) { this.teardown(note ?? 'This editor speaks a protocol studio does not'); return; }
    this.decl = decl ?? v1Surfaces(this.o.sizes ?? ['inline', 'pane', 'full']);
    this.handshaken = true;
    if (this.readyTimer !== null) clearTimeout(this.readyTimer);
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.port.onmessage = (m) => this.portMessage(m.data);
    const a = this.o.adapter.artifact();
    const surface = this.o.surface ?? (this.o.size === 'inline' ? 'card' : this.o.size === 'pane' ? 'options' : 'full');
    // A tab picked before the handshake (the operator clicked Coverage while the frame was loading) is the tab the
    // instance starts on: host.tab before the port existed went nowhere.
    // Only an options instance has a tab, and only one of the plugin-rendered tabs it declared (codex h3-seam r1 P3).
    const pluginTab = (id: string | undefined): boolean => id !== undefined && this.decl?.options?.tabs.some((t) => t.id === id && t.render === 'plugin') === true;
    const tab = surface !== 'options' ? undefined : pluginTab(this.tabWanted) ? this.tabWanted : pluginTab(this.o.tab) ? this.o.tab : undefined;
    const v2 = this.protocol >= 2
      ? { surface, ...(tab !== undefined ? { tab } : {}), ...(surface === 'full' && this.decl.full?.modes != null ? { mode: this.o.mode ?? this.decl.full.default } : {}) }
      : {};
    const observes = this.protocol >= 3 && this.o.events !== undefined;
    const sc = this.o.events?.scope;
    const v3 = observes ? { observe: { runId: this.o.events!.runId, topics: [...this.o.events!.topics], ...(sc !== undefined ? { scope: { phase: sc.phase, label: sc.label, ords: [...sc.ords] } } : {}), ...(this.o.events?.panel !== undefined ? { panel: { slot: this.o.events.panel.slot, id: this.o.events.panel.id } } : {}) } } : {};
    this.frame.contentWindow?.postMessage(event('host.hello', {
      protocol: this.protocol, ...v2, ...v3,
      ...(this.o.app !== undefined ? { app: { framed: this.o.app.framed(), mode: this.o.app.mode(), viewer: this.o.app.viewer(), url: { ...(this.o.app.url?.() ?? {}) }, ...(this.o.app.tile !== undefined ? { tile: true, rows: this.o.app.tile.rows } : {}), ...(this.o.app.propsHost === true ? { propsHost: true } : {}) } } : {}),
      artifact: a, size: this.o.size, grants: [...this.grants],
      theme: this.o.theme, artifactTheme: null, prefs: this.o.prefs,
      limits: { messageBytes: LIMITS.messageBytes, writeOps: LIMITS.writeOps, writeBytes: LIMITS.writeBytes },
    }), '*', [channel.port2]);
    this.log({ kind: 'handshake', editor: ready.editor, version: ready.version });
    this.o.ui.surfaces?.(this.decl, this.protocol, note);
    this.pingTimer = setInterval(() => this.ping(), LIMITS.pingEveryMs);
    // An app: every head the session adopts (a landed burst, an undo, another tab's version) reaches the runtime.
    if (this.o.app !== undefined) {
      this.unsubscribeApp = this.o.app.session.on((e) => {
        if (e.kind !== 'head') return;
        this.post(event('artifact.changed', { version: e.app.head.version, head: e.app.head.version, by: e.by === 'this-session' ? 'this-editor' : 'other', kind: 'deterministic' }));
      });
    }
    // Protocol 3: the events start only now, on the port, after `host.hello` (never on the window, never before).
    if (observes) this.unsubscribeEvents = this.o.events!.subscribe((batch) => this.post(event('events.batch', batch)));
    if (this.pendingMcpState !== null) this.post(event('mcp.state', this.pendingMcpState));
    this.pendingMcpState = null;
    const backlog = this.pendingMcpLog;
    this.pendingMcpLog = [];
    if (backlog.length > 0) this.mcpLog(backlog);
  }

  private frameLoaded(): void {
    this.loads += 1;
    this.log({ kind: 'load', count: this.loads });
    // The window survives navigation; a second document is never trusted with a port or a grant.
    if (this.loads >= 2) { this.teardown('This editor reloaded itself'); return; }
    if (this.handshaken || this.torn) return;
    if (this.readyTimer !== null) clearTimeout(this.readyTimer);
    this.readyTimer = setTimeout(() => { if (!this.handshaken) this.teardown('This editor didn’t start'); }, LIMITS.readyMs);
  }

  // ── the port ──────────────────────────────────────────────────────────────────────────────

  private post(msg: Record<string, unknown>): void {
    if (!this.torn) this.port?.postMessage(msg);
  }

  private overRate(): boolean {
    const sec = Math.floor(this.now() / 1000);
    if (sec !== this.rate.second) {
      // A flood is "sustained" across seconds: only a whole second spent under the limit ends it (codex).
      if (this.rate.count <= LIMITS.ratePerSec || sec - this.rate.second > 1) this.rate.overSince = null;
      this.rate.second = sec;
      this.rate.count = 0;
    }
    this.rate.count += 1;
    if (this.rate.count <= LIMITS.ratePerSec) return false;
    this.rate.overSince ??= this.now();
    if (this.now() - this.rate.overSince >= 5_000) this.teardown('This editor sent too many messages');
    return true;
  }

  private portMessage(data: unknown): void {
    if (this.torn) return;
    if (this.overRate()) {
      const id = typeof (data as { id?: unknown })?.id === 'string' ? (data as { id: string }).id : null;
      if (id !== null) this.post(refuse(id, 'rate_limited', 'too many messages'));
      return;
    }
    const parsed = parseInbound(data, this.protocol);
    if (!parsed.ok) {
      this.log({ kind: 'in', type: String((data as { type?: unknown })?.type ?? '?'), ok: false, why: parsed.reason });
      if (parsed.id !== undefined) this.post(refuse(parsed.id, parsed.reason === 'too large' ? 'too_large' : 'bad_request', parsed.reason));
      return;
    }
    const msg = parsed.msg;
    if (msg.kind === 'reply') {
      const p = this.pending.get(msg.re);
      if (p !== undefined) { this.pending.delete(msg.re); clearTimeout(p.timer); p.resolve({ ok: msg.ok, payload: msg.payload }); return; }
      this.pingReply(msg.re);
      return;
    }
    this.log({ kind: 'in', type: msg.type, ok: true });
    if (msg.kind === 'event') { this.handleEvent(msg.type, msg.payload); return; }
    const need = REQUESTS[msg.type];
    const isWrite = msg.type === 'version.write' || msg.type === 'theme.set' || msg.type === 'spec.edit' || msg.type === 'app.history';
    if (!this.grants.has(need)) {
      this.log({ kind: 'refused', type: msg.type, code: 'not_granted', why: `needs ${need}` });
      this.post(refuse(msg.id, 'not_granted', `needs ${need}`));
      if (isWrite) this.o.ui.writeFailed?.(`Not changed: needs ${need}`);
      return;
    }
    const id = msg.id;
    let settled = false;
    const rendering = this.o.adapter.rendersOnWrite === true && (msg.type === 'theme.set' || msg.type === 'version.write');
    const limitMs = rendering ? LIMITS.renderReplyMs
      : msg.type === 'mcp.request' ? LIMITS.mcpReplyMs : msg.type === 'data.action' || msg.type === 'link.open' ? LIMITS.askReplyMs : LIMITS.replyMs;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      // A write's timeout is the host's line, said NOW, in the host's own order (codex r4): a landing just
      // after the timer puts its written line (with Undo) after this one. Were the plugin to say it on
      // hearing the reply, its status could arrive after that written line and replace it.
      // A torn host says nothing: its replacement owns the line now (codex r5).
      if ((msg.type === 'version.write' || rendering) && !this.torn) {
        this.o.ui.status(rendering ? 'The render has not finished. Check Versions before trying again.' : 'Not changed yet: no answer in 10 s — it may still land');
        this.timeoutLine = id;
      }
      this.post(refuse(id, 'timeout', `no answer in ${Math.round(limitMs / 1000)} s`));
    }, limitMs);
    const work = this.handleRequest(msg.type, msg.payload);
    // DES-CHAT-ARTIFACTS-001 §5.1: a write is in flight from the moment it is accepted (before its inventory read), so
    // a chat message sent right after a hand edit waits for it (`writesSettled`).
    if (isWrite || msg.type === 'version.fork') trackAcceptedWrite(this.o.adapter, work);
    work
      .then((r) => {
        // Settled by the timer: the plugin heard "timeout" and no second reply follows — but what the
        // adapter did meanwhile is real (a write's landing window is 20 s, the reply's 10 s; codex r3), so
        // a version it made, and any head it moved to, still reach the plugin as `artifact.changed`.
        const late = settled;
        settled = true;
        clearTimeout(timer);
        // A head that moved on is the host's to announce, after the reply, never a field of it (codex r2).
        let moved: MovedOn | undefined;
        if (r !== null && typeof r === 'object' && 'moved' in r) {
          const { moved: m, ...rest } = r as { moved?: MovedOn };
          moved = m;
          r = rest;
        }
        const failed = r !== null && typeof r === 'object' && 'error' in r && typeof (r as { error: unknown }).error === 'string';
        if (late) {
          const made = (msg.type === 'version.write' || msg.type === 'version.fork' || msg.type === 'theme.set') && !failed && typeof (r as { version?: unknown }).version === 'number';
          if (made) this.artifactChanged((r as { version: number }).version, msg.type === 'version.fork' ? 'fork' : msg.type === 'theme.set' ? 'theme' : 'deterministic');
          // A definite "no" after the timer replaces "it may still land" — while that line is still shown.
          else if (failed) this.lateEnd(id, (r as { error: ErrorCode }).error, (r as { message: string }).message);
        } else if (failed) {
          const e = r as { error: ErrorCode; message: string; head?: number };
          this.log({ kind: 'refused', type: msg.type, code: e.error, why: e.message });
          this.post({ ...refuse(id, e.error, e.message), ...(e.head !== undefined ? { payload: { head: e.head } } : {}) });
          if (isWrite && !this.torn) this.o.ui.writeFailed?.(UNSENT.has(e.error) ? `Not changed: ${e.message}` : e.message, e.error);
        } else {
          this.post(reply(id, r));
          // EP-P3 (codex r1/r2): the version the plugin now shows is the one a read answered IN TIME —
          // a late read's reply is suppressed above, so the plugin never shows it.
          if (msg.type === 'artifact.read' && !this.torn && typeof (r as { version?: unknown }).version === 'number') this.o.ui.shown?.((r as { version: number }).version);
        }
        if (moved !== undefined) this.artifactChanged(moved.head, moved.kind);
      })
      .catch((e: unknown) => {
        if (settled) { this.lateEnd(id, null, e instanceof Error ? e.message : String(e)); return; }
        settled = true;
        clearTimeout(timer);
        this.post(refuse(id, 'unavailable', e instanceof Error ? e.message : String(e)));
        if (isWrite && !this.torn) this.o.ui.writeFailed?.(`Whether it changed is not known: ${e instanceof Error ? e.message : String(e)}`);
      });
  }

  /** The timed-out write `id` ended without a version: say how, if its timeout line is still the one
   *  shown. Only a refusal made BEFORE the write was sent says "Not changed" (codex r6/r7); what follows
   *  sending (`stale`, `unavailable`: what landed cannot be fully told) is said in the adapter's own
   *  words, and a throw says the outcome is not known. */
  private lateEnd(id: string, code: ErrorCode | null, why: string): void {
    if (this.torn || this.timeoutLine !== id) return;
    this.timeoutLine = null;
    const line = code === null ? `Whether it changed is not known: ${why}` : UNSENT.has(code) ? `Not changed: ${why}` : why;
    this.o.ui.status(line.slice(0, LIMITS.statusChars));
  }

  private async currentInventory(): Promise<{ inv: Inventory; tokens: Set<string>; version: number } | { error: ErrorCode; message: string }> {
    const head = this.o.adapter.artifact().head;
    if (this.inventory?.version === head) return this.inventory;
    const r = await this.o.adapter.read(head);
    if ('error' in r) return { error: r.error as ErrorCode, message: String(r.message) };
    if (r.content.type === 'demo-cut') {
      const cut = r.content as unknown as import('./demoCutModel.js').DemoCut;
      this.inventory = { version: r.version, inv: chapterInventoryOf(cut), tokens: new Set() };
      return this.inventory;
    }
    const content = r.content as { type?: unknown; html?: unknown };
    if (content.type !== 'html' || typeof content.html !== 'string') return { error: 'unsupported', message: 'this artifact has no element edits' };
    this.inventory = { version: head, inv: inventoryOf(content.html), tokens: themeTokensOf(content.html) };
    return this.inventory;
  }

  private async handleRequest(type: keyof typeof REQUESTS, p: Record<string, unknown>): Promise<unknown> {
    const a = this.o.adapter;
    switch (type) {
      case 'artifact.read': return a.read(typeof p['version'] === 'number' ? p['version'] : undefined);
      case 'artifact.versions': return a.versions();
      case 'checks.read': return a.checks !== undefined ? a.checks() : { error: 'unsupported', message: 'no checks for this artifact' };
      case 'artifact.media': return a.media?.(p['ref'] as MediaRef) ?? { error: 'unsupported', message: 'no media for this artifact' };
      case 'version.write': {
        if (this.writing) return { error: 'rate_limited', message: 'one write at a time' };
        if (a.artifact().readonly) return { error: 'refused', message: 'this artifact is read-only here' };
        if (p['base'] !== a.artifact().head) return { error: 'head_moved', message: 'the artifact changed since', head: a.artifact().head };
        // The lock is taken BEFORE the first await (the inventory read): one write in flight (Copilot).
        this.writing = true;
        try {
          const inv = await this.currentInventory();
          if ('error' in inv) return inv;
          const checked = checkOps(p['ops'] as unknown[], inv.inv, inv.tokens);
          if (!checked.ok) return { error: checked.code, message: checked.message };
          const r = await a.write(p['base'] as number, checked.items, String(p['summary']));
          if (!('error' in r)) {
            this.ownVersions.add(r.version);
            this.log({ kind: 'written', version: r.version, items: checked.items });
            const summary = String(p['summary']).slice(0, LIMITS.summaryChars);
            this.timeoutLine = null;
            this.o.ui.thread(threadLine(this.o.firstParty, this.o.name, checked.items, summary, r.version));
            const words = deckWords(checked.items, inv.inv);
            this.o.ui.written?.({ version: r.version, base: p['base'] as number, summary, anchors: [...new Set(checked.items.map((it) => it.selector))], verb: writeVerb(checked.items), ...(words === null ? {} : { words }) });
            // (studio#1252) A partly refused batch is never "done" for the whole edit: what was left out, and why.
            if (r.notApplied !== undefined && r.notApplied.items.length > 0) {
              this.log({ kind: 'refused', type: 'version.write', code: 'refused', why: `not applied: ${r.notApplied.items.map((i) => `${i.selector} (${i.reason})`).join(', ')}` });
              this.o.ui.status(notAppliedLine(r.notApplied, inv.inv));
            }
          }
          return r;
        } finally {
          this.writing = false;
        }
      }
      case 'version.undo': {
        const v = p['version'] as number;
        if (!this.ownVersions.has(v)) return { error: 'refused', message: 'only a version this editor wrote, this session' };
        const r = await a.undo(v);
        // The fork an undo makes is this editor's (as the host-side Undo counts it); it reaches the plugin
        // as `moved`, since the reply itself names no version.
        if (!('error' in r) && r.moved !== undefined) this.ownVersions.add(r.moved.made ?? r.moved.head);
        return r;
      }
      case 'version.fork': {
        const r = await a.fork(p['from'] as number);
        if (!('error' in r)) this.ownVersions.add(r.version);
        return r;
      }
      case 'composer.draft': {
        const chips = await this.chipsOf(p['anchors'] as AnchorRef[]);
        this.o.ui.draft(String(p['text']), chips);
        return { placed: true };
      }
      case 'ui.fullscreen': return { entered: await this.o.ui.fullscreen() };
      case 'mcp.request': return this.mcpRequest(p);
      case 'doc.read': return this.o.doc !== undefined ? this.o.doc.read() : { error: 'unavailable', message: 'this block has no context document' };
      case 'doc.propose_edit': {
        // Whose words, judged AT RECEIPT (before any await): text the plugin calls `typed` is the operator's only when
        // a person's own click or key in THIS frame sent it. Anything else — generated lines, or a "typed" claim with
        // no gesture behind it — is the plugin's, and a plugin writes only its own section.
        const gesture = (this.o.activation ?? NO_ACTIVATION)() && (this.o.focusInFrame ?? ((f) => document.activeElement === f))(this.frame);
        const by: 'operator' | 'plugin' = p['origin'] === 'typed' && gesture ? 'operator' : 'plugin';
        if (this.o.doc === undefined) return { error: 'unavailable', message: 'this block has no context document' };
        if (by === 'plugin' && !PLUGIN_DOC_SECTIONS.has(String(p['section']))) {
          return { error: 'refused', message: p['origin'] === 'typed' ? 'an edit is a person’s only when they save it with their own click or key' : `a plugin writes only its own section (${[...PLUGIN_DOC_SECTIONS].join(', ')})` };
        }
        return this.o.doc.propose({ base: p['base'] as number, section: String(p['section']), text: String(p['text']) }, by);
      }
      case 'steer.propose':
        this.o.ui.steerProposal?.(String(p['text']).trim());
        return { shown: this.o.ui.steerProposal !== undefined };
      case 'artifact.sources':
        return a.sources !== undefined ? a.sources() : { error: 'unsupported', message: 'no sources for this artifact' };
      case 'export.request': {
        const format = String(p['format']);
        if (a.exportAs !== undefined) {
          // A file is made only under the person's click in THIS frame, judged at receipt (as `tools/call` is).
          if (!this.clickedNow()) return { error: 'refused', message: 'an export starts only from a click in the editor' };
          return a.exportAs(format);
        }
        // plugins-complete G25: the data plane's own export (the card's Export menu), for a format it makes. The host
        // draws the ask as an offer; only the operator's press on it makes the file.
        const offered = a.exports?.().find((x) => x.format === format);
        if (a.exportFile === undefined || offered === undefined) return { error: 'unsupported', message: `no ${format} export for this artifact` };
        if (this.o.ui.exportOffer === undefined) return { error: 'unsupported', message: 'export from the card' };
        if (a.artifact().head < 1) return { error: 'unavailable', message: 'there is no version to export yet' };
        this.o.ui.exportOffer({ format, label: offered.label });
        return { offered: true };
      }
      case 'theme.set': {
        if (a.theme === undefined) return { error: 'unsupported', message: 'this artifact has no theme' };
        if (a.artifact().readonly) return { error: 'refused', message: 'this artifact is read-only here' };
        // The same optimistic rule as a write (§6): a theme set on a head that moved is refused with the head.
        if (p['base'] !== a.artifact().head) return { error: 'head_moved', message: 'the artifact changed since', head: a.artifact().head };
        if (this.writing) return { error: 'rate_limited', message: 'one write at a time' };
        this.writing = true;
        try {
          const r = await a.theme(p['base'] as number, p['tokens'] as Record<string, unknown>);
          if (!('error' in r)) {
            this.ownVersions.add(r.version);
            this.inventory = null;
            this.timeoutLine = null;
            this.o.ui.thread(`${this.o.firstParty ? 'You' : this.o.name} changed the theme · Version ${r.version}`);
            this.o.ui.written?.({ version: r.version, base: p['base'] as number, summary: 'the theme', anchors: [], verb: 'restyled', words: 'the theme' });
          }
          return r;
        } finally {
          this.writing = false;
        }
      }
      case 'spec.edit': case 'app.history': case 'data.query': case 'data.action': case 'link.open':
        return this.appRequest(type, p);
      default:
        return { error: 'unsupported', message: `${type} is not available for this artifact` };
    }
  }

  // ── DES-APPS-001 K4: the app requests ─────────────────────────────────────────────────────

  /** Whether this frame holds the person's click right now: real activation with focus in THIS frame (judged at
   *  receipt, before any await, as `mcp.request` is). */
  private inFrame(): boolean { return (this.o.focusInFrame ?? ((f) => document.activeElement === f))(this.frame); }
  private clickedNow(): boolean {
    return (this.o.activation ?? NO_ACTIVATION)() && this.inFrame();
  }
  /** A spec op (only) may also come from a gesture that just left this frame: a field typed in and then left with a
   *  click on studio's own chrome commits on that blur, which reaches the host after focus has gone. It is taken
   *  within 1.5 s of the last moment the frame held focus AND activation, never from focus leaving alone. */
  private justInFrame(): boolean {
    return (this.o.activation ?? NO_ACTIVATION)() && (this.inFrame() || this.now() - this.gestureAt < SPEC_EDIT_AFTER_FOCUS_MS);
  }

  private async appRequest(type: 'spec.edit' | 'app.history' | 'data.query' | 'data.action' | 'link.open', p: Record<string, unknown>): Promise<unknown> {
    const app = this.o.app;
    if (app === undefined) return { error: 'unsupported', message: `${type} is available only on an app` };
    // Everything a refusal depends on is read NOW, before the first await.
    this.noteGesture();
    const clicked = this.clickedNow();
    const editGesture = this.justInFrame();
    const framed = app.framed();
    const mode = app.mode();
    const inEdit = app.editing?.() ?? mode === 'edit';
    const draft = app.draft?.() ?? null;
    if (draft !== null && type !== 'data.query') return { error: 'refused', message: 'The checked draft preview is read-only.' };
    // Every change the runtime asks for — a spec op, an undo or a redo, an action — is the person's: it needs their
    // click or key in THIS frame right now, and a framed host changes nothing at all (§7.1, S8).
    if (framed && type !== 'data.query' && type !== 'link.open') {
      return { error: 'refused', message: type === 'data.action' ? 'Open to make changes: actions never run inside a frame' : 'Open to make changes: an app never changes inside a frame' };
    }
    switch (type) {
      case 'spec.edit': {
        if (!inEdit) return { error: 'refused', message: 'the app changes in Edit; this is Preview' };
        if (!editGesture) return { error: 'refused', message: 'the app changes only from your own gesture in it' };
        const r = app.session.edit(p['base'] as number, p['ops'] as unknown[]);
        if (!r.ok) return { error: r.code, message: r.message, ...(r.head !== undefined ? { head: r.head } : {}) };
        return { spec: r.spec, added: r.added, pending: r.pending };
      }
      case 'app.history': {
        // An undo or a redo moves crew's accepted history: Edit only, and only from the person's own key in the frame.
        if (mode !== 'edit') return { error: 'refused', message: 'undo and redo are in Edit; this is Preview' };
        if (!clicked) return { error: 'refused', message: 'undo and redo only from your own key in the app' };
        const r = await app.session.move(p['move'] as 'undo' | 'redo', p['base'] as number);
        if (!r.ok) return { error: r.code === 'head_moved' ? 'head_moved' : 'refused', message: r.message, ...(r.head !== undefined ? { head: r.head } : {}) };
        return { version: r.version };
      }
      case 'data.query': {
        // §7.2 steps 1-2, the host's half: only a query of THIS app's landed version, with its declared parameters.
        const spec = draft?.spec ?? app.session.landedSpec;
        const q = spec?.queries.find((x) => x.id === p['query']);
        if (spec === null || q === undefined) return { error: 'refused', message: `this app has no query ${String(p['query'])}` };
        const params = (p['params'] ?? {}) as Record<string, unknown>;
        const bad = paramsRefusal(q.params, params);
        if (bad !== null) return { error: 'bad_request', message: bad };
        const r = draft !== null ? await draft.query(q.id, params) : await app.data.query(app.session.head, q.id, params);
        return 'error' in r ? { error: r.error, message: r.message } : r;
      }
      case 'data.action': {
        // §7.1: a framed host refused above, whatever the runtime believes; then Preview only, then the person's click.
        if (mode !== 'preview') return { error: 'refused', message: 'Switch to Preview to run an action: nothing writes to a source in Edit' };
        if (!clicked) return { error: 'refused', message: 'an action runs only from your click in the app' };
        if (this.asking) return { error: 'rate_limited', message: 'another question is waiting for you' };
        const spec = app.session.landedSpec;
        const a = spec?.actions.find((x) => x.id === p['action']);
        if (spec === null || a === undefined) return { error: 'refused', message: `this app has no action ${String(p['action'])}` };
        const params = (p['params'] ?? {}) as Record<string, unknown>;
        const bad = paramsRefusal(a.params, params);
        if (bad !== null) return { error: 'bad_request', message: bad };
        this.asking = true;
        try {
          if (app.stage !== undefined) {
            try {
              await app.stage(app.session.head, a.id, params);
              return { state: 'staged' };
            } catch (err) {
              return { error: 'refused', message: err instanceof Error ? err.message : String(err) };
            }
          }
          const prepared = await app.data.prepare(app.session.head, a.id, params);
          if ('error' in prepared) return { error: prepared.error, message: prepared.message };
          if (this.torn) return { state: 'cancelled' };
          // §7.3: the card is drawn by the HOST, outside the frame; nothing runs without the person's Run there.
          const yes = await app.confirm(prepared);
          // What allowed the question must still hold when the answer comes: still Preview, still not framed, the card
          // not expired. Otherwise nothing runs (the person may have switched to Edit with the card open).
          if (!yes || this.torn || app.mode() !== 'preview' || app.framed() || Date.now() >= prepared.expiresAt) return { state: 'cancelled' };
          const outcome = await app.data.run(a.id, prepared.record);
          app.outcome?.(outcome, prepared.card);
          // Any outcome invalidates what the app shows (§7.2 "Cache and coalescing"): the runtime re-reads.
          this.post(event('data.invalidate', { action: a.id, state: outcome.state }));
          return { state: outcome.state, ...(outcome.reason !== null ? { reason: outcome.reason } : {}) };
        } finally {
          this.asking = false;
        }
      }
      case 'link.open': {
        if (!clicked) return { error: 'refused', message: 'a link opens only from your click in the app' };
        if (this.asking) return { error: 'rate_limited', message: 'another question is waiting for you' };
        const url = linkOf(String(p['href']), app.session.landedSpec);
        if (typeof url !== 'string' || url.startsWith('!')) return { error: 'refused', message: typeof url === 'string' ? url.slice(1) : 'not a link this app may open' };
        this.asking = true;
        try { return { opened: await app.openLink(url) }; } finally { this.asking = false; }
      }
    }
  }

  /** DES-APPS-001: Edit or Preview changed in the host's chrome. */
  setAppMode(mode: AppMode): void { if (this.o.app !== undefined) this.post(event('app.mode', { mode })); }

  appActionApplied(action: string): void {
    if (this.o.app !== undefined) this.post(event('data.invalidate', { action, state: 'succeeded' }));
  }

  private reportMcpCall(call: McpCall): void {
    this.o.ui.mcpCall?.(call);
    this.o.mcp?.onCall?.(call);
  }

  /**
   * `mcp.request` (DES-MCP-INSPECTOR-001 §4). Judged at receipt, before any await: the method must be
   * on the bridge's list, and a `tools/call` needs the operator's real activation (a click or Enter in
   * the frame activates the host) — three calls nobody clicked for tear the frame down. Every call that
   * gets this far is reported to the host's call line, sent and done.
   */
  private async mcpRequest(p: Record<string, unknown>): Promise<unknown> {
    const method = String(p['method']);
    const params = p['params'] as Record<string, unknown> | undefined;
    const tool = method === 'tools/call' && typeof params?.['name'] === 'string' ? params['name'].slice(0, 80) : null;
    if (!MCP_METHODS.has(method)) {
      this.reportMcpCall({ phase: 'done', method: method.slice(0, 80), tool: null, sent: false, ms: null, outcome: 'bad_request' });
      return { error: 'bad_request', message: `${method} is not a method the inspector sends` };
    }
    // A click in the host's own chrome (Connect, Copy log) also activates the page, so the click must
    // be in THIS frame: real activation with focus still in it (codex r1).
    const clicked = (this.o.activation ?? NO_ACTIVATION)() && (this.o.focusInFrame ?? ((f) => document.activeElement === f))(this.frame);
    if (method === 'tools/call' && !clicked) {
      this.mcpRefusals += 1;
      this.reportMcpCall({ phase: 'done', method, tool, ms: null, sent: false, outcome: 'refused' });
      if (this.mcpRefusals >= LIMITS.mcpRefusalsBeforeTeardown) this.teardown('This editor called tools nobody clicked for');
      return { error: 'refused', message: 'a tool call needs your click in the editor' };
    }
    if (this.o.mcp === undefined) {
      this.reportMcpCall({ phase: 'done', method, tool, ms: null, sent: false, outcome: 'unavailable' });
      return { error: 'unavailable', message: 'not connected' };
    }
    mcpCallSeq += 1;
    const call = mcpCallSeq;
    this.reportMcpCall({ phase: 'sent', method, tool, call });
    const r = await this.o.mcp.request(method, params);
    const outcome = 'error' in r ? r.error : (r.response as { error?: unknown } | null)?.error !== undefined ? 'server-error' : 'ok';
    const done: McpCall = { phase: 'done', method, tool, sent: true, ms: 'error' in r ? null : r.ms, outcome, call };
    // The session owner hears every sent call finish, also one whose frame was closed meanwhile (an Options frame):
    // its call line would otherwise wait forever (codex fu r3 P2). The frame's own UI only while it lives.
    if (!this.torn) this.o.ui.mcpCall?.(done);
    this.o.mcp?.onCall?.(done);
    return r;
  }

  /** EP-P3: the host's own "point at it" — a finding in the checks panel becomes a composer chip, in
   *  the host's words, only when the element is in the version's inventory. False = not on this page. */
  async pointAt(wid: string): Promise<boolean> {
    if (this.torn) return false;
    const chips = await this.chipsOf([{ kind: 'element', id: wid }]);
    if (chips.length === 0) return false;
    this.o.ui.chips(chips);
    return true;
  }

  private async chipsOf(anchors: readonly AnchorRef[]): Promise<Chip[]> {
    if (this.o.app !== undefined) {
      // An app's chip: the component's type and title from the HOST's spec, its page and the version (§6.1).
      const spec = this.o.app.session.spec;
      const head = this.o.app.session.head;
      return chipsFor(anchors, (x) => {
        if (x.kind !== 'element' || spec === null) return null;
        const words = componentWords(spec, x.id);
        const page = spec.pages.find((pg) => pg.components.some((c) => c.id === x.id));
        return words === null || page === undefined ? null : `${words} (${page.title}, v${head})`;
      });
    }
    const inv = await this.currentInventory();
    const wids = 'error' in inv ? new Map<string, { text: string }>() : inv.inv.wids;
    // Only anchors the HOST can resolve get a chip: elements in its own inventory. A page has no
    // chapters or times; a plugin-chosen chapter id is never echoed as a label (Copilot). The
    // demo-video adapter resolves those against its own chapter list (EP-P5).
    return chipsFor(anchors, (x) => (x.kind === 'element' && wids.has(x.id) ? elementLabel(wids.get(x.id)?.text, x.id) : x.kind === 'chapter' && !('error' in inv) ? inv.inv.chapters?.get(x.id)?.title ?? null : null));
  }

  private drop(type: string, why: string): void {
    this.drops += 1;
    this.log({ kind: 'dropped', type, why });
    if (this.drops >= LIMITS.dropsBeforeTeardown) this.teardown('This editor sent keys it may not');
  }

  private handleEvent(type: keyof typeof EVENTS, p: Record<string, unknown>): void {
    const need = EVENTS[type];
    if (need !== null && !this.grants.has(need)) { this.log({ kind: 'dropped', type, why: `needs ${need}` }); return; }
    const activation = (this.o.activation ?? NO_ACTIVATION)();
    switch (type) {
      case 'selection.set':
        void this.chipsOf(p['anchors'] as AnchorRef[]).then((c) => this.o.ui.chips(c));
        // Protocol 2: the other instances of this artifact's group hear it as `host.selection` (§4).
        if (this.protocol >= 2) this.o.ui.selected?.(p['anchors'] as AnchorRef[]);
        return;
      case 'options.values': {
        const tab = this.decl?.options?.tabs.find((t) => t.id === p['tab'] && t.render === 'controls');
        if (tab === undefined || !valuesOk(tab, p['values'])) { this.log({ kind: 'dropped', type, why: 'values outside the tab\'s controls' }); return; }
        this.snapshot(tab.id, p['rev'] as number, p['values'] as Record<string, unknown>);
        return;
      }
      case 'ui.gesture':
        this.noteGesture();
        return;
      case 'ui.height':
        if (this.decl?.card.aspect !== 'auto') { this.log({ kind: 'dropped', type, why: 'the card is not aspect:auto' }); return; }
        this.o.ui.cardHeight?.(this.o.heightRange !== undefined
          ? Math.min(this.o.heightRange.max, Math.max(this.o.heightRange.min, Math.round(p['px'] as number)))
          : clampCardHeight(p['px'] as number));
        return;
      case 'ui.fold':
        this.o.ui.fold?.(p['folded'] === true);
        return;
      case 'ui.present':
        this.o.ui.present?.(p['on'] === true);
        return;
      case 'panel.summary':
        // Only a section's body has a heading to put it in: a block drawing its own line has nothing to say it with.
        if (this.o.events?.panel === undefined) { this.log({ kind: 'dropped', type, why: 'not shown as a panel section' }); return; }
        this.o.ui.panelSummary?.({ text: String(p['text']).slice(0, PANEL_SUMMARY_CHARS), tone: (p['tone'] as PanelTone | undefined) ?? 'none' });
        return;
      case 'checks.contribute': {
        // The parser admitted only an array of at most 100 `{id, text}` one-line strings (protocol.ts payloadOk).
        const notes = (p['checks'] as { id: string; text: string }[]).map((c) => ({ id: c.id, text: c.text }));
        this.o.ui.notes(notes.length);
        this.o.ui.advisory?.(notes);
        return;
      }
      case 'ui.morph': {
        const to = String(p['to']);
        this.o.ui.morph(to === 'card' ? 'inline' : (to as Size));
        return;
      }
      case 'ui.key': {
        const key = String(p['key']);
        const v = judgeKey(key, activation);
        if (v.ok) this.o.ui.key(key);
        else this.drop(type, v.why);
        return;
      }
      case 'ui.typed': {
        const focus = (this.o.focusInFrame ?? ((f) => document.activeElement === f))(this.frame);
        const v = judgeTyped(String(p['grapheme']), activation, focus);
        if (!v.ok) { this.drop(type, v.why); return; }
        if (this.typingSpent) { this.drop(type, 'one typed character per gesture'); return; }
        this.typingSpent = true;
        this.o.ui.typed(String(p['grapheme']));
        return;
      }
      case 'ui.status':
        this.timeoutLine = null;
        this.o.ui.status(String(p['line']).slice(0, LIMITS.statusChars));
        return;
      default:
        return; // evidence.open, plugin.error: recorded by the log above, never shown verbatim
    }
  }

  // ── liveness ──────────────────────────────────────────────────────────────────────────────

  private ping(): void {
    if (!this.connected || this.pingWait !== null) return;
    this.pingSeq += 1;
    this.post(request('host.ping', `ping-${this.pingSeq}`, {}));
    this.pingWait = setTimeout(() => this.teardown('This editor stopped responding'), LIMITS.pingReplyMs);
  }

  private pingReply(re: string): void {
    if (re === `ping-${this.pingSeq}` && this.pingWait !== null) { clearTimeout(this.pingWait); this.pingWait = null; }
  }

  // ── host → plugin ─────────────────────────────────────────────────────────────────────────

  /** Focus entered the frame again (a new gesture there): one more typed character may pass. */
  typingRearm(): void { this.typingSpent = false; }

  setSize(size: Size): void { this.post(event('host.size', { size })); }

  /** Protocol 3: the run's working document changed (a version, a steer, a pickup): the plugin re-reads it. */
  docChanged(head: number | null): void { if (this.connected && this.protocol >= 3) this.post(event('doc.changed', { head })); }

  /** Protocol 3: the run-thread block was folded or unfolded by the host (its chrome, a jump row, a pin). */
  setFold(folded: boolean): void { if (this.connected && this.protocol >= 3) this.post(event('host.fold', { folded })); }

  // ── protocol 2: surfaces (DES-EDITOR-PLUGIN-CONTRACT-001 §6) ─────────────────────────────────────

  /** The protocol this frame speaks, and the surfaces the host renders it from (v1 mapping for protocol 1). */
  get negotiated(): number { return this.protocol; }
  get surfaces(): Surfaces | null { return this.decl; }

  private hostRequest(type: string, payload: Record<string, unknown>): Promise<{ ok: boolean; payload: unknown } | null> {
    if (!this.connected || this.protocol < 2) return Promise.resolve(null);
    this.hostSeq += 1;
    const id = `h-${this.hostSeq}`;
    return new Promise((resolve) => {
      // The options control stays pending through theme.set and the confirming artifact.read.
      const rendering = type === 'options.changed' && this.o.adapter.rendersOnWrite === true && this.grants.has('artifact.theme');
      const waitMs = rendering ? LIMITS.renderReplyMs + LIMITS.replyMs + HOST_REPLY_MS : HOST_REPLY_MS;
      const timer = setTimeout(() => { this.pending.delete(id); resolve(null); }, waitMs);
      this.pending.set(id, { resolve, timer });
      this.post(request(type, id, payload));
    });
  }

  /** The card ↔ full morph of this one instance (`host.surface`); v1 hears `host.size`. */
  setSurface(surface: Surface, mode?: FullMode): void {
    if (this.protocol < 2) { this.setSize(sizeOfSurface(surface)); return; }
    const m = surface === 'full' && this.decl?.full?.modes != null ? (mode ?? this.decl.full.default) : undefined;
    this.post(event('host.surface', { surface, ...(m !== undefined ? { mode: m } : {}) }));
  }

  /** Simple/Advanced (`host.mode`): the plugin's echo is the mode it now shows; null = no answer, or no modes. */
  async setMode(mode: FullMode): Promise<FullMode | null> {
    if (this.decl?.full?.modes == null) return null;
    const r = await this.hostRequest('host.mode', { mode });
    const raw = r?.ok === true ? r.payload : null;
    const shown = typeof raw === 'object' && raw !== null ? (raw as { mode?: unknown }).mode : null;
    return shown === 'simple' || shown === 'advanced' ? shown : null;
  }

  /** A declared `verb:"plugin"` card action, after the operator's click on the HOST's button. It grants no
   *  activation (§6): a `tools/call` still needs a click inside the frame. */
  async action(id: string): Promise<{ handled: boolean; status: string | null } | null> {
    const a = this.decl?.card.actions.find((x) => x.id === id && x.verb === 'plugin');
    if (a === undefined) return null;
    const r = await this.hostRequest('host.action', { id });
    if (r === null || !r.ok) return null;
    const pl = typeof r.payload === 'object' && r.payload !== null ? (r.payload as { handled?: unknown; status?: unknown }) : null;
    const status = typeof pl?.status === 'string' ? pl.status.replace(/[\r\n]+/gu, ' ').slice(0, LIMITS.statusChars) : null;
    return { handled: pl?.handled === true, status };
  }

  /** The tab asked for before the handshake: `host.hello` carries it (there is no port to send `host.tab` on yet). */
  private tabWanted: string | undefined = undefined;

  /** The options instance's plugin tab now shown (`host.tab`). */
  setTab(tab: string): void {
    if (!this.handshaken) { this.tabWanted = tab; return; }
    if (this.protocol >= 2 && this.decl?.options?.tabs.some((t) => t.id === tab && t.render === 'plugin')) this.post(event('host.tab', { tab }));
  }

  /** Another instance of this artifact's group pointed (`host.selection`; ids only). */
  relaySelection(anchors: readonly AnchorRef[]): void {
    if (this.protocol >= 2) this.post(event('host.selection', { anchors }));
  }

  private snapshot(tab: string, rev: number, values: Record<string, unknown>): boolean {
    const t = this.tabState(tab);
    // Newest wins, whenever it arrives (§6): a snapshot with a lower or equal rev is discarded.
    if (rev <= t.rev) return false;
    t.rev = rev;
    this.o.ui.optionsValues?.(tab, values);
    return true;
  }

  /**
   * A host-rendered control changed (`options.changed`). Serialized per tab: one change in flight, later ones
   * queued, the newest value per control kept (an earlier queued value for the same control shares the newer
   * one's outcome). Resolves `true` only when the plugin applied it AND confirmed it with a valid snapshot (an
   * integer `rev`, values the tab's controls can hold); on `false`, a timeout or a refusal the caller shows the
   * last confirmed values again (from `optionsValues`).
   */
  changeOption(tab: string, id: string, value: unknown): Promise<boolean> {
    const decl = this.decl?.options?.tabs.find((t) => t.id === tab && t.render === 'controls');
    const control = decl?.controls?.find((c) => c.id === id);
    if (decl === undefined || control === undefined || !controlValueOk(control, value)) return Promise.resolve(false);
    const t = this.tabState(tab);
    return new Promise<boolean>((resolve) => {
      const queued = t.queue.get(id);
      if (queued !== undefined) { queued.value = value; queued.waiters.push(resolve); }
      else t.queue.set(id, { value, waiters: [resolve] });
      if (!t.busy) void this.pump(tab);
    });
  }

  private tabState(tab: string): TabState {
    let t = this.tabs.get(tab);
    if (t === undefined) { t = { rev: -1, busy: false, queue: new Map() }; this.tabs.set(tab, t); }
    return t;
  }

  private async pump(tab: string): Promise<void> {
    const t = this.tabState(tab);
    const decl = this.decl?.options?.tabs.find((x) => x.id === tab && x.render === 'controls');
    t.busy = true;
    try {
      for (let next = t.queue.entries().next(); !next.done; next = t.queue.entries().next()) {
        const [id, entry] = next.value;
        t.queue.delete(id);
        let applied = false;
        if (decl !== undefined && !this.torn) {
          const r = await this.hostRequest('options.changed', { tab, id, value: entry.value });
          // Any reply shape is read defensively: a missing or non-object payload is "not confirmed" (codex h1-r2).
          const raw = r?.ok === true ? r.payload : null;
          const pl = typeof raw === 'object' && raw !== null ? (raw as { applied?: unknown; rev?: unknown; values?: unknown }) : null;
          const confirmed = pl !== null && Number.isInteger(pl.rev) && valuesOk(decl, pl.values);
          if (confirmed) this.snapshot(tab, pl.rev as number, pl.values as Record<string, unknown>);
          applied = confirmed && pl.applied === true;
        }
        for (const w of entry.waiters) w(applied);
      }
    } finally {
      t.busy = false;
    }
  }
  setTheme(theme: Record<string, string>): void { this.post(event('host.theme', { theme, artifactTheme: null })); }
  setGrants(grants: readonly PermissionId[]): void { this.grants = this.appGrants(grants); }

  /** DES-APPS-001 §7.1: `data.read` / `data.write` are the app host's to give, to the first-party `wicked-apps` bundle
   *  only; every other editor (and any host that is not an app host) never holds them, whatever it was handed. */
  private appGrants(grants: readonly PermissionId[]): Set<PermissionId> {
    // `sources.read` only where the adapter serves `artifact.sources` (plugins-complete G25).
    const out = new Set(grants.filter((g) => !APP_ONLY.has(g) && (g !== 'sources.read' || this.o.adapter.sources !== undefined)));
    if (this.o.app !== undefined && this.o.editor === APPS_EDITOR && this.o.firstParty) for (const g of APP_ONLY) out.add(g);
    return out;
  }
  selectionCleared(): void { this.post(event('selection.cleared', {})); }

  /** `mcp.state` (DES-MCP-INSPECTOR-001 §4): only to a frame holding `mcp.session`; the latest one is
   *  kept until the handshake. Never carries the session id, command, URL, env or headers. */
  mcpState(payload: Record<string, unknown>): void {
    if (this.torn || !this.grants.has('mcp.session')) return;
    if (!this.handshaken) { this.pendingMcpState = payload; return; }
    this.post(event('mcp.state', payload));
  }

  /** `mcp.log {entries}`: the bridge's entries as polled, in batches that fit one message. Kept until the
   *  handshake (at most the bridge's ring, 1000). */
  mcpLog(entries: readonly unknown[]): void {
    if (this.torn || !this.grants.has('mcp.session') || entries.length === 0) return;
    if (!this.handshaken) { this.pendingMcpLog = [...this.pendingMcpLog, ...entries].slice(-1000); return; }
    const budget = LIMITS.messageBytes - 1_024;
    let batch: unknown[] = [];
    let bytes = 0;
    for (const e of entries) {
      const size = sizeOf(e);
      if (batch.length > 0 && bytes + size > budget) { this.post(event('mcp.log', { entries: batch })); batch = []; bytes = 0; }
      batch.push(e);
      bytes += size;
    }
    if (batch.length > 0) this.post(event('mcp.log', { entries: batch }));
  }

  /**
   * The host's own Undo (the thread line's button, EP-P2): the same rule as `version.undo` — only a
   * version this editor wrote this session — and the plugin hears the outcome as `artifact.changed`
   * either way: the fork as its own, or the head that moved under it.
   */
  async undo(version: number): Promise<AdapterResult<{ undone: true }>> {
    if (!this.ownVersions.has(version)) return { error: 'refused', message: 'only a version this editor wrote, this session' };
    const was = this.o.adapter.artifact().head;
    const r = await this.o.adapter.undo(version);
    if (this.torn) return r;
    const head = this.o.adapter.artifact().head;
    // Only a head that moved is news (the fork, or what moved under it); a refused or failed undo
    // changed nothing, so the inventory and the plugin's page stand (codex r1).
    if (head === was) return r;
    this.inventory = null;
    if (!('error' in r)) {
      this.ownVersions.add(r.moved?.made ?? head);
      // `other`, not `this-editor` (F37; §5.5 mapping): the plugin never asked for this fork, so what it shows is the
      // edit that was just undone. A plugin that skips re-reading its own versions must still re-read this one.
      this.post(event('artifact.changed', { version: head, head, by: 'other', kind: 'fork' }));
    } else {
      this.post(event('artifact.changed', { version: head, head, by: 'other', kind: 'generated' }));
    }
    return r;
  }

  /** A version the host's own chrome wrote for this artifact (Match a website, HOST-API §4 tab footers): this editor's
   *  session owns it, so the thread line's Undo (`undo`) may fork back from it. */
  adopt(version: number): void { if (!this.torn) this.ownVersions.add(version); }

  /** (K5) The host changed the app itself (its Properties panel): the runtime reads the working spec again. */
  appChangedByHost(): void {
    if (this.torn || this.o.app === undefined) return;
    const head = this.o.adapter.artifact().head;
    this.post(event('artifact.changed', { version: head, head, by: 'this-editor', kind: 'deterministic' }));
  }

  /** A new version landed (interactive `version.created`): the plugin hears who wrote it. */
  artifactChanged(version: number, kind: VersionKind): void {
    const by = changedBy(version, kind, this.ownVersions);
    if (by === null) return;
    this.inventory = null;
    this.post(event('artifact.changed', { version, head: this.o.adapter.artifact().head, by, kind }));
  }

  /** Conformance only: post an arbitrary host message (fuzzing, a scripted case). */
  inject(msg: unknown): void { if (!this.torn) this.port?.postMessage(msg); }

  teardown(reason: string): void {
    if (this.torn) return;
    this.post(event('host.teardown', { reason }));
    this.torn = true;
    this.unsubscribeGrants?.();
    this.unsubscribeGrants = undefined;
    this.unsubscribeMcp?.();
    this.unsubscribeMcp = undefined;
    this.unsubscribeEvents?.();
    this.unsubscribeEvents = undefined;
    this.unsubscribeApp?.();
    this.unsubscribeApp = undefined;
    window.removeEventListener('message', this.onWindow);
    window.removeEventListener('blur', this.onHostBlur);
    this.frame.removeEventListener('load', this.onLoad);
    if (this.focusPoll !== null) clearInterval(this.focusPoll);
    this.focusPoll = null;
    if (this.readyTimer !== null) clearTimeout(this.readyTimer);
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    if (this.pingWait !== null) clearTimeout(this.pingWait);
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.resolve({ ok: false, payload: null }); }
    this.pending.clear();
    this.port?.close();
    this.port = null;
    this.frame.remove();
    this.log({ kind: 'teardown', reason });
    this.o.ui.torn(reason);
  }

  private log(entry: Omit<HostLogEntry, 'at'> & Record<string, unknown>): void {
    this.o.ui.log({ ...entry, at: this.now() } as HostLogEntry);
  }
}

/**
 * The host's parameter check (DES-APPS-001 §7.2 step 3, the host's half; crew checks again): only declared names, and
 * never a viewer-bound one — the server fills those from the viewer's verified sign-in (S15). `null` = fine.
 */
export function paramsRefusal(schema: AppParamsSchema | undefined, params: Record<string, unknown>): string | null {
  const props = schema?.properties ?? {};
  for (const k of Object.keys(params)) {
    if (!Object.hasOwn(props, k)) return `${k} is not a parameter of it`;
    if (props[k]!.from !== undefined) return `${k} is filled from your sign-in, never by the app`;
  }
  return null;
}

/**
 * A link component's URL, if this app may open it (DES-APPS-001 §7.1): `https:` only, no credentials, no port, and the
 * host one the landed spec lists in `linkHosts` (exact, lower case). Otherwise a string starting `!` with the reason.
 */
export function linkOf(href: string, spec: AppSpec | null): string {
  let u: URL;
  try { u = new URL(href); } catch { return '!not a web address'; }
  if (u.protocol !== 'https:') return `!only https links open (this is ${u.protocol.replace(/:$/u, '') || 'none'})`;
  if (u.username !== '' || u.password !== '' || u.port !== '') return '!a link with a sign-in or a port does not open';
  const host = u.hostname.toLowerCase();
  if (spec === null || !spec.linkHosts.some((h) => typeof h === 'string' && h.toLowerCase() === host)) return `!${host} is not one of the hosts this app lists`;
  return u.href;
}
