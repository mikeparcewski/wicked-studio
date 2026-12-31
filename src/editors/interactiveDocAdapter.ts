import { ApiError } from '../api/errors.js';
import { getVersions, HeadMovedError, interactiveDocUrl, postDeckOp, postEvent, postFork, putLearnedTheme, UNFILED_MOUNT, type VersionEntry, type VersionManifest } from '../api/interactive.js';
import { notUndoneLine } from '../board/artifactMorph.js';
import { FEEDBACK_EVENT } from '../interactive/feedbackBatch.js';
import { subscribeCoreEvents } from '../hooks/eventTap.js';
import type { CoreEvent } from '../api/types.js';
import type { DocumentRequirements } from './adapters/requirements.js';
import type { AdapterResult, ArtifactRef, HostAdapter, MovedOn, NotApplied } from './host.js';
import type { VersionKind } from './model.js';
import type { WireItem } from './ops.js';
import { beginThemeWrite, isMatching } from './themeLock.js';

/** The engine's refusal reasons for a deck op (interactive `core/deck.js`), in plain words. */
const SLIDE_REASONS: Readonly<Record<string, string>> = {
  'slide-not-found': 'that slide is not in this version',
  'after-slide-not-found': 'the slide it goes after is not in this version',
  'after-is-the-slide': 'a slide cannot go after itself',
  'multiple-note-sections': 'open this slide in the latest Studio to edit its notes together',
  'notes-hold-anchors': 'these notes hold review anchors, so they can only be changed by asking',
};

/** The engine's answer to a feedback batch (interactive `feedback.processed`, relayed by crew on /ws). */
const PROCESSED = 'wicked.interactive.feedback.processed';

/** One batch the engine processed without landing a version: what it refused, and why. */
export interface FeedbackRefusal { rejected: { selector: string; reason: string }[]; stale: string[]; unchanged: boolean }

/** The engine's reasons for items of a page edit it did not apply (interactive `core/regenerate.js`), in plain words. */
function refusalLines(r: Pick<FeedbackRefusal, 'rejected' | 'stale'>): string[] {
  const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many.replace('#', String(n)));
  const why = (reason: string): string | null => {
    const cut = reason.indexOf(':');
    const code = cut < 0 ? reason : reason.slice(0, cut);
    const detail = cut < 0 ? '' : reason.slice(cut + 1);
    if (code === 'inv2-would-drop-wids') {
      const n = detail.split(',').filter((x) => x.trim() !== '').length;
      return n > 0 ? `it would remove ${plural(n, 'a part', '# parts')} nested inside what you edited` : 'it would remove parts nested inside what you edited';
    }
    if (code === 'selector-not-found') return 'the part you edited is not in this version';
    if (code === 'content-edit-raw-text-element') return 'that part holds code, not text';
    if (code === 'style-edit-rejected') return 'that style change is not allowed here';
    if (code === 'structural-change-requires-llm') return 'that change needs a helper to make it';
    return null;
  };
  const lines = [...new Set(r.rejected.map((x) => why(x.reason)).filter((x): x is string => x !== null))];
  if (r.stale.length > 0) lines.push('the part you edited changed since you opened it');
  return lines;
}

/** The engine's refusal reasons for a page edit (interactive `core/regenerate.js`), in plain words. */
export function editRefusalWords(r: FeedbackRefusal): string {
  const lines = refusalLines(r);
  if (lines.length > 0) return `the page refused this edit: ${lines.join('; ')}`;
  if (r.rejected.length > 0) return 'the page refused this edit';
  return r.unchanged ? 'the page already says that, so nothing changed' : 'the page did not take this edit';
}

/**
 * (studio#1252) The items of a batch that LANDED which the engine did not apply (`rejected`, `stale` on a
 * `landed: true` frame), with its reasons in plain words; `null` when it applied all of them. The version is the part
 * that landed: the host says what was left out, never "done" for the whole edit.
 */
export function notAppliedOf(r: Pick<FeedbackRefusal, 'rejected' | 'stale'>): NotApplied | null {
  const items = [...r.rejected, ...r.stale.filter((s) => !r.rejected.some((x) => x.selector === s)).map((selector) => ({ selector, reason: 'stale' }))];
  if (items.length === 0) return null;
  const lines = refusalLines(r);
  return { items, words: lines.length > 0 ? lines.join('; ') : 'the page did not take it' };
}

/** One batch the engine processed, as its `feedback.processed` frame says: whether it landed a version (`version`, the
 *  batch's own number), and what it did not apply. */
export interface FeedbackProcessed extends FeedbackRefusal { landed: boolean; version: number | null }

function docFeedbackEnvelope(event: CoreEvent, projectId: string, docId: string) {
  if (event.type !== 'interactiveEvent') return null;
  const ev = (event as { event?: unknown }).event;
  if (typeof ev !== 'object' || ev === null) return null;
  const e = ev as Record<string, unknown>;
  const p = (typeof e['payload'] === 'object' && e['payload'] !== null ? e['payload'] : e) as Record<string, unknown>;
  if (p['document_id'] !== docId) return null;
  // The bridge stamps a bound document's project on every frame and none on an Unfiled one (docThread's rule): a
  // same-named document in another project is not this one.
  if ((typeof p['project_id'] === 'string' ? p['project_id'] : UNFILED_MOUNT) !== projectId) return null;
  return { type: e['event_type'] ?? e['type'], correlation: e['correlation_id'], payload: p };
}

/** Decode the result for this document and base. Ownership also requires the request's correlation ID. `base` is null
 *  for a correlated result: the engine applies an edit to its current head, which can be newer than the edit's base. */
export function processedOf(event: CoreEvent, projectId: string, docId: string, base: number | null, before: ReadonlySet<number>): FeedbackProcessed | null {
  const frame = docFeedbackEnvelope(event, projectId, docId);
  if (frame?.type !== PROCESSED) return null;
  const p = frame.payload;
  if (base !== null && typeof p['base_version'] === 'number' && p['base_version'] !== base) return null;
  if (typeof p['version'] === 'number' && before.has(p['version'])) return null;
  const rejected = Array.isArray(p['rejected'])
    ? (p['rejected'] as unknown[]).flatMap((x) => (typeof x === 'object' && x !== null && typeof (x as { reason?: unknown }).reason === 'string'
      ? [{ selector: String((x as { selector?: unknown }).selector ?? ''), reason: (x as { reason: string }).reason }] : []))
    : [];
  const stale = Array.isArray(p['stale']) ? (p['stale'] as unknown[]).map(String) : [];
  return { rejected, stale, unchanged: p['unchanged'] === true, landed: p['landed'] !== false, version: typeof p['version'] === 'number' ? p['version'] : null };
}

/** {@link processedOf} for a batch that landed nothing: what it refused, and why; `null` for any other frame. */
export function refusalOf(event: CoreEvent, projectId: string, docId: string, base: number, before: ReadonlySet<number>): FeedbackRefusal | null {
  const p = processedOf(event, projectId, docId, base, before);
  return p === null || p.landed ? null : { rejected: p.rejected, stale: p.stale, unchanged: p.unchanged };
}

/** After a write: how often, and how long, the manifest is re-read for the edit's own version. */
const POLL_MS = 400;
const POLL_FOR_MS = 20_000;
/** (studio#1252) After the edit's version is seen land: how long its own `feedback.processed` frame (which says what the
 *  batch did not apply) is waited for. The engine sends it right after it records the version; the bus and the
 *  manifest read arrive on two roads, so either can come first. */
const SETTLE_MS = 1_500;

type FeedbackOutcome = FeedbackProcessed | { denied: string };
/** This edit's own outcome, and the versions that other requests' outcomes name. */
interface FeedbackReceipts { mine(): FeedbackOutcome | undefined; others(): ReadonlySet<number> }
type FeedbackLanding = { version: number; parent: number; head: number } | { ambiguous: number[]; head: number } | { other: number } | { refused: FeedbackRefusal } | { denied: string } | null;

/**
 * The `interactive-doc` adapter (DES-EDITOR-PLUGINS-001 §4, EP-P2): the host's one road from a plugin's
 * generic requests to crew's interactive proxy for a page. A plugin never learns the mount or an id's
 * URL; it reads `{type:'html'}` content and writes ops the host has already checked.
 *
 *  - read: the version HTML as served (`GET /d/:doc/doc/:v`), versions: the manifest.
 *  - write: ONE `feedback.submitted` with the deterministic items (one batch = one version), then the
 *    manifest is polled for the edit's own version — a deterministic version branched off `base` — as
 *    S8's PageEditor did: `stale` when the head moved by someone else's hand instead, `unavailable`
 *    when nothing landed in the window.
 *  - undo / fork: `POST /api/fork` — undo forks the version BEFORE the change with `expect_head` (C5),
 *    so a helper's version landed in between answers `head_moved` and nothing is buried.
 */
export class InteractiveDocAdapter implements HostAdapter {
  head = 0;
  private hasRead = false;
  private notesSections = false;
  private entries: VersionEntry[] = [];
  /** The version list as last read (a side version is in it although the head did not move). */
  versionList(): readonly VersionEntry[] { return this.entries; }
  /** The base each version this adapter wrote branched from: Undo's fork target. */
  readonly writes = new Map<number, number>();

  private readonly pollForMs: number;
  private readonly settleMs: number;
  private readonly requirements: (() => Promise<DocumentRequirements>) | undefined;
  /** Writes sent and not yet settled (a text edit is settled when its version is seen land, up to 20 s). */
  private readonly inFlight = new Set<Promise<unknown>>();
  /** Every version THIS adapter made (an edit, an undo, a theme, a fork): what the person did here, as opposed to a
   *  version another hand landed (DES-CHAT-ARTIFACTS-001 §5.1). */
  readonly made = new Set<number>();

  constructor(
    private readonly projectId: string,
    private readonly docId: string,
    private readonly title: string,
    private readonly kind: string = 'page',
    private readonly onHead?: (head: number) => void,
    opts: { pollForMs?: number; settleMs?: number; requirements?: () => Promise<DocumentRequirements> } = {},
  ) {
    this.pollForMs = opts.pollForMs ?? POLL_FOR_MS;
    this.settleMs = opts.settleMs ?? SETTLE_MS;
    this.requirements = opts.requirements;
  }

  async checks(): Promise<AdapterResult<{ checks: { id: string; text: string }[]; total: number }>> {
    if (this.requirements === undefined) return { error: 'unsupported', message: 'no requirements source for this artifact' };
    try {
      const { rows, total } = await this.requirements();
      return { checks: rows.map((r) => ({ id: r.id, text: r.title })), total };
    } catch {
      return { error: 'unavailable', message: 'the requirements could not be read' };
    }
  }

  private track<T>(work: Promise<T>): Promise<T> {
    this.inFlight.add(work);
    const done = (): void => { this.inFlight.delete(work); };
    work.then(done, done);
    return work;
  }

  /**
   * DES-CHAT-ARTIFACTS-001 §5.1: wait for every write this adapter has in flight (an edit, an undo, a theme, a fork) to
   * settle, then answer the head. A chat message sent right after a hand edit reads its version AFTER this, so it
   * names the version the edit made. Writes that start while waiting are waited for too, a few rounds at most.
   */
  async flush(): Promise<number> {
    for (let round = 0; round < 4 && this.inFlight.size > 0; round += 1) await Promise.allSettled([...this.inFlight]);
    return this.head;
  }

  artifact(): ArtifactRef & { read: boolean } {
    return { kind: this.kind, title: this.title, version: this.head, head: this.head, read: this.hasRead, readonly: false, lockedParts: [] };
  }

  // Versions only increase within a binding. Undo and Fork append a version, and viewing
  // history reads an explicit number. A late manifest must not replace the newer parent list.
  private rememberManifest(m: VersionManifest): boolean {
    if (m.head < this.head) return false;
    this.entries = m.versions;
    this.notesSections = m.notes_sections === true;
    return true;
  }

  /** A cached head can never authorize a write when its fresh preflight was overtaken. */
  private checkBase(m: VersionManifest, base: number): MovedOn | null {
    if (!this.rememberManifest(m) || m.head !== base) return this.movedTo(m.head);
    this.moveHead(m.head);
    return null;
  }

  private moveHead(head: number): number {
    this.hasRead = true;
    if (head > this.head) {
      this.head = head;
      this.onHead?.(head);
    }
    return this.head;
  }

  /** A late write still owns its own version. Tell the host when the head is already beyond it. */
  private written(version: number, head = version): AdapterResult<{ version: number }> {
    const latest = this.moveHead(head);
    return latest === version ? { version } : { version, moved: { head: latest, kind: this.kindOf(latest, version) } };
  }

  /**
   * The head moved to a version the reply itself does not make the plugin's current one: said as
   * `moved` (head + how it came to be), which the host announces as `artifact.changed` after the reply —
   * or alone, when the reply already timed out (a write's landing window is 20 s, the reply's 10 s;
   * codex r3). Judged against the head as it stood before the move.
   */
  private movedTo(head: number): MovedOn {
    const was = this.head;
    const latest = this.moveHead(head);
    return { head: latest, kind: this.kindOf(latest, was) };
  }

  /** Re-read the manifest. When the head moved, says to what and how (as the plugin is told). */
  async refresh(): Promise<{ head: number; kind: VersionKind } | null> {
    const m = await getVersions(this.projectId, this.docId);
    if (!this.rememberManifest(m)) return null;
    this.hasRead = true;
    if (m.head === this.head) return null;
    const was = this.head;
    this.moveHead(m.head);
    return { head: m.head, kind: this.kindOf(m.head, was) };
  }

  async read(version?: number): Promise<AdapterResult<{ version: number; notesSections?: true; content: { type: 'html'; html: string } }>> {
    if (!this.hasRead) await this.refresh().catch(() => null);
    if (!this.hasRead) return { error: 'unavailable', message: 'the page has no version yet' };
    // Retry a default read once if a newer head arrived while reading its HTML.
    for (let attempt = 0; attempt < 2; attempt++) {
      const v = version ?? this.head;
      const res = await fetch(interactiveDocUrl(this.projectId, this.docId, v));
      const html = res.ok ? await res.text() : null;
      if (version === undefined && v !== this.head) continue;
      if (html === null) return { error: res.status === 404 ? 'bad_request' : 'unavailable', message: `the page could not be read (${res.status})` };
      return { version: v, content: { type: 'html', html }, ...(this.notesSections ? { notesSections: true } : {}) };
    }
    return { error: 'head_moved', head: this.head, message: 'The page changed while loading. Read it again.' };
  }

  async versions(): Promise<AdapterResult<{ versions: { version: number; parent: number | null; createdAt: string }[]; head: number }>> {
    const m = await getVersions(this.projectId, this.docId);
    if (this.rememberManifest(m)) this.moveHead(m.head);
    else if (!this.entries.some((v) => v.version === this.head)) return { error: 'unavailable', message: 'The current version list is not available yet.' };
    return { versions: this.entries.map((v) => ({ version: v.version, parent: v.parent, createdAt: v.created_at })), head: this.head };
  }

  /**
   * A receipt-capable bridge identifies the exact version, which must also exist in the manifest.
   * Older bridges expose only the manifest and uncorrelated frames, so retain their single-child
   * detection when no receipt was advertised. The same detection is the fallback when the receipt
   * has not come `settleMs` after a version it could name appeared, minus what other receipts claim.
   * When another person's receipt is lost too, it can name their version, as it can with an older bridge.
   */
  private async waitForLanded(base: number, before: ReadonlySet<number>, refused: () => FeedbackRefusal | null, receipts?: FeedbackReceipts): Promise<FeedbackLanding> {
    const until = Date.now() + this.pollForMs;
    let moved: number | null = null;
    let seen = '';
    let seenAt = 0;
    while (Date.now() < until) {
      // The engine said no (e2e-1105: a whole-<li> edit that would drop nested anchors): that is the answer, said now —
      // never "no new version appeared" after the window.
      const answer = receipts?.mine();
      if (answer && 'denied' in answer) return answer;
      const no = receipts ? (answer?.landed === false ? answer : null) : refused();
      if (no !== null) return { refused: no };
      try {
        const m = await getVersions(this.projectId, this.docId);
        const added = (this.rememberManifest(m) ? m.versions : []).filter((v) => v.feedback_file !== null && !before.has(v.version));
        let fresh = added.filter((v) => v.parent === base);
        const own = receipts?.mine();
        if (own !== undefined) {
          fresh = added.filter((v) => 'landed' in own && own.landed && v.version === own.version);
        } else if (receipts) {
          const others = receipts.others();
          const open = added.filter((v) => !others.has(v.version));
          fresh = open.filter((v) => v.parent === base);
          // Another person's edit can land first, and then this one branches off theirs. A version whose parent nobody
          // accounts for (a helper's) is not taken: it can be another person's edit made after this one was refused.
          // Nor is one whose parent is older than the base: a helper's work can branch off the version it was asked at.
          const [only] = open;
          if (fresh.length === 0 && open.length === 1 && only!.parent !== null && only!.parent > base && (others.has(only!.parent) || before.has(only!.parent))) fresh = open;
          // The wait starts again when the candidate changes, so another person's version never uses it up.
          const names = fresh.map((v) => v.version).join();
          if (names !== seen) { seen = names; seenAt = Date.now(); }
          if (Date.now() - seenAt < this.settleMs) fresh = [];
        }
        if (fresh.length === 1) return { version: fresh[0]!.version, parent: fresh[0]!.parent ?? base, head: m.head };
        if (fresh.length > 1) return { ambiguous: fresh.map((v) => v.version).sort((a, b) => a - b), head: m.head };
        if (m.head > base) moved = m.head;
      } catch { /* re-read on the next tick */ }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    const answer = receipts?.mine();
    if (answer && 'denied' in answer) return answer;
    const no = receipts ? (answer?.landed === false ? answer : null) : refused();
    if (no !== null) return { refused: no };
    return moved === null ? null : { other: moved };
  }

  /**
   * A deck op (P-D1): the engine's own route answers with the version it made — no feedback event and
   * no polling. `expect_head` is the base, so a version that landed meanwhile is a `head_moved` with
   * nothing written; an op the version cannot take is `refused` with the engine's reason; an engine
   * without the route (older than I-D1) is `unsupported`, said in plain words.
   */
  private async writeDeckOp(base: number, item: Extract<WireItem, { type: 'deck' }>): Promise<AdapterResult<{ version: number }>> {
    try {
      let op: Parameters<typeof postDeckOp>[3] = item.op;
      if (item.op.type === 'notes-set' && item.op.allSections) {
        if (typeof item.op.text !== 'string') return { error: 'bad_request', message: 'Missing speaker notes text.' };
        const m = await getVersions(this.projectId, this.docId).catch(() => null);
        if (m === null) return { error: 'unsupported', message: 'Could not verify support for these notes. Nothing was sent.' };
        const moved = this.checkBase(m, base);
        if (moved) return { error: 'head_moved', message: 'The slides changed. Read the latest version.', head: moved.head, moved };
        if (!this.notesSections) return { error: 'unsupported', message: 'Update Wicked Interactive to edit these notes. Nothing was sent.' };
        // A previous server also refuses this shape if it replaces the engine after the check.
        op = { type: 'notes-set', slide: item.op.slide, all_notes_text: item.op.text };
      }
      let r: Awaited<ReturnType<typeof postDeckOp>>;
      try {
        r = await postDeckOp(this.projectId, this.docId, base, op);
      } catch (e: unknown) {
        // An answer the engine gave is mapped below; one that never arrived (the network, an unreadable
        // reply) says the outcome is not known — the op may have landed (codex r1).
        if (e instanceof HeadMovedError || e instanceof ApiError) throw e;
        return { error: 'unavailable', message: `Whether the slide change landed is not known (${e instanceof Error ? e.message : String(e)}): see the versions.` };
      }
      if ('unchanged' in r) return { error: 'refused', message: 'Nothing changed: the slide is already there.' };
      this.writes.set(r.version, base);
      this.made.add(r.version);
      // The manifest's head may already be past this write (another hand, just after it): the head
      // follows the manifest, and the host is told it moved on (codex r1).
      let headNow = r.version;
      try {
        const m = await getVersions(this.projectId, this.docId);
        this.rememberManifest(m);
        headNow = Math.max(m.head, r.version);
      } catch { /* the kind and any later head are read on the next refresh */ }
      return this.written(r.version, headNow);
    } catch (e: unknown) {
      if (e instanceof HeadMovedError) {
        const moved = this.movedTo(e.head);
        return { error: 'head_moved', message: `The deck changed (version ${moved.head}) before this was sent; nothing was changed.`, head: moved.head, moved };
      }
      if (e instanceof ApiError) {
        const b = e.body as { error?: unknown; reason?: unknown } | undefined;
        if (e.status === 400 && item.op.allSections && b?.error === 'op.text must be text') {
          return { error: 'unsupported', message: 'Update Wicked Interactive to save these notes.' };
        }
        if (e.status === 422) return { error: 'refused', message: `Not changed: ${SLIDE_REASONS[String(b?.reason)] ?? 'the deck cannot take that'}.` };
        if (e.status === 409 && b?.error === 'not_a_deck') return { error: 'unsupported', message: 'This document is not a deck.' };
        if (e.status === 404 && b?.error === undefined) return { error: 'unsupported', message: 'This document engine has no slide operations yet: update wicked-interactive.' };
        if (e.status === 400) return { error: 'bad_request', message: String(b?.error ?? e.message) };
      }
      // Anything else came back after the op was posted (a gateway's 502/504, a bridge restart): the
      // engine may have landed it, so its outcome is not known, never "not sent" (codex r2).
      return { error: 'unavailable', message: `Whether the slide change landed is not known (${e instanceof Error ? e.message : String(e)}): see the versions.` };
    }
  }

  write(base: number, items: WireItem[]): Promise<AdapterResult<{ version: number; notApplied?: NotApplied }>> {
    return this.track(this.writeNow(base, items));
  }

  private async writeNow(base: number, items: WireItem[]): Promise<AdapterResult<{ version: number; notApplied?: NotApplied }>> {
    const [first] = items;
    if (first?.type === 'deck') {
      if (base < this.head) return { error: 'head_moved', message: 'the artifact changed since', head: this.head };
      return this.writeDeckOp(base, first);
    }
    // What exists before the post: a version already there can never be the one this post makes. The
    // read is fail-CLOSED — without it, a child another tab made meanwhile could be claimed (codex r2)
    // — and a head already past the base means the edit is stale before it is sent.
    let before: Set<number>;
    let expectsReceipt: boolean;
    try {
      const m = await getVersions(this.projectId, this.docId);
      // A refresh can see another person's save during this read. The edit is still sent: the engine applies it to its
      // current head and leaves out a part that changed, so both edits are kept.
      const moved = m.head === base ? null : this.checkBase(m, base);
      if (moved) return { error: 'head_moved', message: `The page changed (version ${moved.head}) before your edit was sent; nothing was changed.`, head: moved.head, moved };
      this.rememberManifest(m);
      this.moveHead(m.head);
      before = new Set([...m.versions, ...this.entries].map((v) => v.version));
      expectsReceipt = m.feedback_receipt === true;
    } catch {
      return { error: 'unavailable', message: 'The page could not be read before sending, so nothing was changed.' };
    }
    // The engine's refusal comes back on the bus, not in the manifest: listen before the post, so it is never missed.
    let refusal: FeedbackRefusal | null = null;
    // Buffer the document's outcomes until the POST returns its server-assigned correlation ID.
    const outcomes = new Map<string, FeedbackOutcome>();
    // Legacy bridge frames, by version, retain partial-edit detail.
    const landedFrames = new Map<number, FeedbackProcessed>();
    const stop = subscribeCoreEvents((ev) => {
      const p = processedOf(ev, this.projectId, this.docId, base, before);
      const frame = docFeedbackEnvelope(ev, this.projectId, this.docId);
      if (typeof frame?.correlation === 'string') {
        const outcome = processedOf(ev, this.projectId, this.docId, null, before);
        if (outcome !== null) outcomes.set(frame.correlation, outcome);
        else if (frame.type === 'wicked.interactive.status.posted') {
          const { code, message } = frame.payload;
          if (code === 'cut_document' && typeof message === 'string') outcomes.set(frame.correlation, { denied: message });
        }
      }
      if (p === null) return;
      if (!p.landed) refusal ??= { rejected: p.rejected, stale: p.stale, unchanged: p.unchanged };
      else if (p.version !== null && !landedFrames.has(p.version)) landedFrames.set(p.version, p);
    });
    let landed: Awaited<ReturnType<InteractiveDocAdapter['waitForLanded']>>;
    let notApplied: NotApplied | null = null;
    const unconfirmed = { error: 'unavailable', message: 'Studio could not confirm that your edit saved. Check the versions before trying again.' } as const;
    try {
      const ack = await postEvent(this.projectId, {
        event_type: FEEDBACK_EVENT,
        payload: { document_id: this.docId, version: base, author: 'studio', items },
      }).catch((e: unknown) => {
        // A lost reply (or a gateway's 5xx) leaves the outcome unknown: the edit may have been saved.
        if (e instanceof ApiError && e.status < 500) throw e;
        return null;
      });
      // Once promised, never infer ownership from a peer's version if the bridge changes mid-write.
      if (ack?.ok !== true || (expectsReceipt && ack.feedback_receipt !== true)
        || (ack.feedback_receipt === true && (typeof ack.correlation_id !== 'string' || !ack.correlation_id.trim()))) {
        return unconfirmed;
      }
      const receipts: FeedbackReceipts | undefined = ack.feedback_receipt !== true ? undefined : {
        mine: () => outcomes.get(ack.correlation_id),
        others: () => new Set([...outcomes].flatMap(([id, o]) => (id !== ack.correlation_id && 'landed' in o && o.landed && o.version !== null ? [o.version] : []))),
      };
      landed = await this.waitForLanded(base, before, () => refusal, receipts);
      // The edit's version is in the manifest: its frame says whether every item of it landed (a partly refused batch
      // lands the rest). It is waited for briefly; an engine whose frame never comes is taken at its version.
      if (landed !== null && 'version' in landed) {
        const mine = landed.version;
        const until = Date.now() + this.settleMs;
        while (!receipts && !landedFrames.has(mine) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
        const frame = receipts ? receipts.mine() : landedFrames.get(mine);
        notApplied = frame && 'landed' in frame ? notAppliedOf(frame) : null;
      }
    } finally {
      stop();
    }
    // A refresh during the settle wait may already have moved the head past what the poll saw (a helper's version):
    // versions only count up, so the head never goes back to the poll's snapshot (xreview r2).
    if (landed !== null && 'head' in landed && this.head > landed.head) landed = { ...landed, head: this.head };
    if (landed === null) return unconfirmed;
    if ('denied' in landed) return { error: 'refused', message: landed.denied };
    if ('refused' in landed) return { error: 'refused', message: `${editRefusalWords(landed.refused)}.` };
    if ('other' in landed) {
      const moved = this.movedTo(landed.other);
      return { error: 'stale', message: `The page changed (version ${moved.head}) while your edit was on its way; it was not seen land as its own version — see the versions.`, head: moved.head, moved };
    }
    this.moveHead(landed.head);
    // The head moved on past what the plugin will be told: the host announces it after the reply.
    // (how the head came to be is judged against the version just before it: this edit's own, or the base)
    const mine = 'version' in landed ? landed.version : base;
    const moved = landed.head !== mine ? { head: landed.head, kind: this.kindOf(landed.head, mine) } : undefined;
    if ('ambiguous' in landed) {
      return { error: 'unavailable', message: `Two edits landed from version ${base} at once (versions ${landed.ambiguous.join(' and ')}); which is yours cannot be told, so nothing here offers to undo it.`, head: landed.head, ...(moved !== undefined ? { moved } : {}) };
    }
    this.writes.set(landed.version, landed.parent);
    this.made.add(landed.version);
    return { version: landed.version, ...(notApplied !== null ? { notApplied } : {}), ...(moved !== undefined ? { moved } : {}) };
  }

  /** How a version came to be, as the plugin is told (`artifact.changed.kind`), from the manifest. */
  private kindOf(version: number, was: number): VersionKind {
    const e = this.entries.find((v) => v.version === version);
    return e === undefined ? 'generated'
      : e.feedback_file !== null ? 'deterministic'
        : was !== 0 && e.parent !== null && e.parent !== was ? 'fork' : 'generated';
  }

  undo(version: number): Promise<AdapterResult<{ undone: true }>> {
    return this.track(this.undoNow(version));
  }

  private async undoNow(version: number): Promise<AdapterResult<{ undone: true }>> {
    const parent = this.writes.get(version) ?? this.entries.find((v) => v.version === version)?.parent ?? null;
    if (parent === null) return { error: 'refused', message: 'nothing to undo' };
    try {
      const r = await postFork(this.projectId, this.docId, parent, undefined, version);
      this.made.add(r.version);
      const head = this.moveHead(r.version);
      return { undone: true, moved: head === r.version ? { head, kind: 'fork' } : { head, kind: this.kindOf(head, r.version), made: r.version } };
    } catch (e: unknown) {
      if (e instanceof HeadMovedError) {
        // The manifest is re-read so `moved` can say HOW the head came to be (a helper's version, a fork);
        // when it cannot be read, the head the server named stands and its kind is unknown ('generated').
        let head = e.head;
        try {
          const m = await getVersions(this.projectId, this.docId);
          this.rememberManifest(m);
          head = Math.max(head, m.head);
        } catch { /* the server's head stands */ }
        const moved = this.movedTo(head);
        return { error: 'head_moved', message: notUndoneLine(moved.head), head: moved.head, moved };
      }
      return { error: 'unavailable', message: `Could not undo: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /**
   * Protocol 2 `theme.set` (DES-EDITOR-PLUGIN-CONTRACT-001 §6): the tokens are written as the doc's learned theme
   * and ONE re-themed version of the head lands (interactive re-checks the grammar). `head_moved` when the head is
   * not `base` (re-read first, so a helper's version in between is never re-themed unseen). Undo is the host's
   * fork of the version before it, like any write.
   */
  async theme(base: number, tokens: Record<string, unknown>, opts: { match?: boolean } = {}): Promise<AdapterResult<{ version: number }>> {
    // A Match in flight owns the document's theme until it lands (src/editors/themeLock.ts).
    if (opts.match !== true && isMatching(this.projectId, this.docId)) return { error: 'rate_limited', message: 'a Match from a website or a PDF is running: try again when it lands' };
    // Counted while in flight, so a Match that starts now waits for it before reading its baseline.
    // Every theme write is counted, the Match's own apply too: a later Match waits for an earlier one's PUT (codex h4-r5).
    const done = beginThemeWrite(this.projectId, this.docId);
    try { return await this.track(this.writeTheme(base, tokens)); } finally { done(); }
  }

  private async writeTheme(base: number, tokens: Record<string, unknown>): Promise<AdapterResult<{ version: number }>> {
    // Fail closed: without a fresh read of the head there is no knowing what the theme would land on (codex h4-r1).
    try {
      const moved = this.checkBase(await getVersions(this.projectId, this.docId), base);
      if (moved) return { error: 'head_moved', message: 'the artifact changed since', head: moved.head, moved };
    } catch (e: unknown) { return { error: 'unavailable', message: e instanceof Error ? e.message : String(e) }; }
    try {
      const r = await putLearnedTheme(this.projectId, this.docId, tokens, true);
      if (r.version === null) return { error: 'refused', message: typeof r.reason === 'string' && typeof r.message === 'string' && r.message.trim() !== '' ? r.message : r.unchanged === true ? 'that theme changes nothing on this version' : 'no version was made' };
      // Interactive's PUT has no expected head, so a helper's version can land between the read above and the
      // re-theme. Undo forks the version the engine says it themed (`parent`), never the `base` we asked for, so a
      // helper's change in between is never discarded (codex h4-r1 P1).
      const parent = typeof r.parent === 'number' ? r.parent : base;
      this.writes.set(r.version, parent);
      this.made.add(r.version);
      return this.written(r.version);
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 400) return { error: 'bad_request', message: e.message };
      return { error: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
  }

  fork(from: number): Promise<AdapterResult<{ version: number }>> {
    return this.track(this.forkNow(from));
  }

  private async forkNow(from: number): Promise<AdapterResult<{ version: number }>> {
    try {
      const r = await postFork(this.projectId, this.docId, from);
      this.made.add(r.version);
      return this.written(r.version);
    } catch (e: unknown) {
      return { error: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
  }
}
