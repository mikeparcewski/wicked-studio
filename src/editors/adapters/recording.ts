import { demoFileUrl, getDemo, type DemoView } from '../../api/demo.js';
import { interactiveUrl } from '../../api/interactive.js';
import { walkthroughApi, walkthroughFileUrl } from '../../api/walkthrough.js';
import { checksTrack, demoReviewLine, exportOptions, failedChapter, recordingOf, recordingOfDemo, SHEET_LABEL, takeFingerprint, type Recording } from '../../board/walkthroughModel.js';
import { DemoCutAdapter } from '../demoCutAdapter.js';
import { defaultVideoStyle, type DemoChapter, type DemoCut, type RecordingProof, type RecordingReview } from '../demoCutModel.js';
import type { AdapterResult, ArtifactRef } from '../host.js';
import { registerAdapter, type AdapterCapability, type ArtifactBinding, type ExportOption, type ExportOutcome, type StatusPill, type SurfaceAdapter } from '../hostApi.js';
import type { MediaRef } from '../protocol.js';
import { publishRecording, withdrawRecording } from '../../store/recordings.js';

/**
 * The video data planes (HOST-API §3, slice H6), so `wicked-video` edits what `WalkthroughEditor` showed:
 *
 *  - `demo` with a document id: the demo's interactive cut (E1: chapters, takes, re-cut, style), through
 *    {@link DemoCutAdapter} — every chapter edit and style change is a new rendered version, Undo from the host.
 *  - `demo` without one, and `walkthrough`: the run's own recording, read-only (crew's `GET /runs/:id/demo` and
 *    `/walkthrough`). The plugin shows its chapters and plays it; edits are refused `refused` in the host's words.
 *    Record it again, Edit the cut and "Ask helpers to fix" stay the run's gate controls (RecordingGateActions), never the plugin's.
 */

const CUT_EXPORTS: readonly ExportOption[] = [{ format: 'mp4', label: 'Video' }, { format: 'gif', label: 'GIF' }, { format: 'poster', label: 'Poster' }];

const FINDING_VERB: Readonly<Record<string, string>> = { 're-record': 'Record again', 're-encode': 'Re-encode', 'fix-app': 'Fix the app' };

/**
 * A demo's model review in the plugin's proof shape (G22): accept is PASS, changes (or a review the engine rejected) is
 * FAIL, and each finding is a check at its moment on its chapter. Null when no model has said anything yet — the
 * plugin then shows no Checks (a person-reviewed demo has none).
 */
export function proofOfDemoReview(rec: Recording): RecordingProof | null {
  const r = rec.review;
  if (r === undefined || r.by !== 'model' || (r.verdict === null && !r.rejected && r.findings.length === 0)) return null;
  const failed = r.rejected || r.verdict === 'changes';
  const verdict = failed ? 'FAIL' : r.verdict === 'accept' ? 'PASS' : null;
  const checks = r.findings.map((f, i) => ({
    id: `finding-${i + 1}`, chapter: f.chapterKey ?? '', atSec: f.atSec,
    text: `${FINDING_VERB[f.verdict] ?? f.verdict}: ${f.issue}`,
    // A finding under an accepting review is a note, not a failure.
    state: failed ? 'FAIL' as const : 'PENDING' as const,
  }));
  return { verdict, failedAtSec: failed ? checks.find((k) => k.atSec !== null)?.atSec ?? null : null, checks };
}

/** What the plugin's Review tab says about a demo, and which sheets it may ask for. */
export function reviewOfRecording(rec: Recording): RecordingReview | null {
  const line = demoReviewLine(rec);
  if (line === null || rec.review === undefined) return null;
  return { by: rec.review.by, line, sheets: (rec.sheets ?? []).map((sh) => ({ name: sh.name, label: SHEET_LABEL[sh.name] ?? sh.name })) };
}

function proofOfRecording(rec: Recording): RecordingProof {
  return {
    verdict: rec.state === 'passed' ? 'PASS' : rec.state === 'failed' ? 'FAIL' : rec.state === 'inconclusive' ? 'INCONCLUSIVE' : null,
    failedAtSec: failedChapter(rec)?.failedAbsSec ?? null,
    checks: checksTrack(rec).map(k => ({
      id: k.id, chapter: k.chapter.key, atSec: k.atAbsSec,
      text: [k.sentence, k.detail, k.evidence.length > 0 ? `Evidence: ${k.evidence.join(', ')}` : null, k.vaultEntry ? `vault ${k.vaultEntry}` : null].filter(Boolean).join(' · '),
      state: k.passed === true ? 'PASS' : k.passed === false ? 'FAIL' : 'PENDING',
    })),
  };
}

/** A run's recording as the cut shape the plugin reads (no takes: a recording is one take). */
export function cutOfRecording(rec: Recording, title: string): DemoCut {
  const starts = rec.chapters.map((c) => c.startSec ?? -1);
  const chapters: DemoChapter[] = rec.chapters.map((c, i) => {
    const startSec = starts[i]!;
    const next = starts.slice(i + 1).find(start => start >= 0) ?? rec.markers.find(m => m.sec > startSec)?.sec ?? rec.durationSec;
    const durationSec = startSec >= 0 && next !== undefined && Number.isFinite(next) && next >= startSec ? next - startSec : -1;
    return { id: c.key, title: c.title, say: c.blurb ?? '', take: '', inSec: 0, outSec: durationSec, durationSec, startSec,
      ...(rec.kind === 'walkthrough' ? { verdict: c.verdict } : {}) };
  });
  const style = defaultVideoStyle(title);
  style.theme.titleCard.on = false;
  style.theme.endCard.on = false;
  const demoProof = rec.kind === 'demo-video' ? proofOfDemoReview(rec) : null;
  const review = reviewOfRecording(rec);
  return { type: 'demo-cut', title, rev: 1, version: 1, chapters, takes: {}, style, ffmpeg: { ok: false, burnIn: false },
    ...(rec.kind === 'walkthrough' ? { proof: proofOfRecording(rec) } : demoProof !== null ? { proof: demoProof } : {}),
    ...(review !== null ? { review } : {}) };
}

function labsOption(tab: string, control: string, option: string): boolean {
  return tab === 'theme' && control === 'palette' && option === 'wicked-labs';
}

export class RecordingSurfaceAdapter implements SurfaceAdapter {
  optionAvailable(tab: string, control: string, option: string): boolean { return !labsOption(tab, control, option); }
  readonly source: 'demo' | 'walkthrough';
  private rec: Recording | null = null;
  private head = 1;
  private announcedHead: number | null = null;
  private contentSeen: string | null = null;
  private readonly mediaCache = new Map<string, { type: string; blob: Blob }>();
  private readonly listeners = new Set<() => void>();
  constructor(private readonly binding: ArtifactBinding, source: 'demo' | 'walkthrough') { this.source = source; }

  capabilities(): readonly AdapterCapability[] {
    // No 'checks' capability: the host's Checks tab reads an interactive document's checks, which a run's recording
    // is not. The proof is drawn by the plugin (timeline marks, verdicts, Advanced's Checks list) and served by checks().
    // No 'versions' either: a recording is one take, and the host's Versions tab reads an interactive document's
    // history, so it hung on "Reading the versions…" for one (codex final review P2). artifact.versions still answers.
    const caps: AdapterCapability[] = ['read', 'media'];
    if (this.exports().length > 0) caps.push('export');
    return caps;
  }
  exports(): readonly ExportOption[] { return this.rec === null ? [] : exportOptions(this.rec).map(({ format, label }) => ({ format, label })); }
  pills(): readonly StatusPill[] {
    if (this.rec === null) return [{ id: 'state', text: 'Reading…', tone: 'neutral' }];
    return [{ id: 'state', text: `${this.rec.chapters.length} chapter${this.rec.chapters.length === 1 ? '' : 's'}`, tone: 'neutral' }];
  }
  subscribe(onChange: () => void): () => void { this.listeners.add(onChange); return () => { this.listeners.delete(onChange); }; }

  artifact(): ArtifactRef {
    return { kind: this.binding.kind, title: this.binding.title, version: this.head, head: this.head, readonly: true, lockedParts: [] };
  }

  private async load(): Promise<Recording> {
    const runId = this.binding.runId ?? '';
    let demo: DemoView | null;
    let rec: Recording;
    try {
      demo = this.source === 'demo' ? await getDemo(runId) : null;
      rec = demo !== null ? recordingOfDemo(demo) : recordingOf(await walkthroughApi.view(runId, this.binding.docId || null));
      publishRecording(rec);
    } catch (e) {
      if (this.source === 'walkthrough') withdrawRecording(runId);
      throw e;
    }
    const content = JSON.stringify({
      cut: cutOfRecording(rec, this.binding.title), video: rec.video, step: rec.step,
      state: rec.state, chapters: rec.chapters.length,
      // The stills too: a failing frame that appears or changes is a new head (codex h6-r5).
      poster: rec.poster, failedFrame: failedChapter(rec)?.failedFrame ?? null,
      take: demo !== null ? demo.video?.bytes ?? null : takeFingerprint(rec),
    });
    const contentChanged = this.contentSeen !== null && this.contentSeen !== content;
    const changed = contentChanged || JSON.stringify(this.rec) !== JSON.stringify(rec);
    if (contentChanged) {
      this.head++;
      this.mediaCache.clear();
    }
    this.contentSeen = content;
    this.rec = rec;
    if (this.announcedHead === null) this.announcedHead = this.head;
    if (changed) for (const l of this.listeners) l();
    return rec;
  }

  async refresh(): Promise<{ head: number; kind: 'generated' } | null> {
    await this.load();
    if (this.head === this.announcedHead) return null;
    this.announcedHead = this.head;
    return { head: this.head, kind: 'generated' };
  }

  async exportFile(format: string, version: number): Promise<ExportOutcome> {
    if (!['mp4', 'gif', 'poster'].includes(format)) return { ok: false, text: 'That export format is not available for this recording.' };
    try {
      const rec = await this.load();
      if (version !== this.head) return { ok: false, text: 'The recording changed; read it again before exporting.' };
      const option = exportOptions(rec).find(o => o.format === format);
      if (option === undefined) return { ok: false, text: 'That export format is not available for this recording.' };
      let path = option.path;
      if (option.how === 'request' && (option.format === 'gif' || option.format === 'poster')) path = (await walkthroughApi.demoExport(rec.runId, option.format)).path;
      if (path === undefined) return { ok: false, text: 'The export file is not available.' };
      const href = rec.kind === 'demo-video' ? demoFileUrl(rec.runId, path) : walkthroughFileUrl(rec.runId, rec.step, path);
      return { ok: true, text: `${option.label} ready.`, href, file: path.split('/').at(-1) ?? path };
    } catch (e: unknown) { return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
  }

  async read(): Promise<AdapterResult<{ version: number; content: Record<string, unknown> }>> {
    try {
      const rec = await this.load();
      return { version: this.head, content: { ...cutOfRecording(rec, this.binding.title), version: this.head, readonly: true } };
    } catch (e: unknown) {
      return { error: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
  }

  async versions(): Promise<AdapterResult<{ versions: { version: number; parent: number | null; createdAt: string }[]; head: number }>> {
    return { versions: [{ version: this.head, parent: null, createdAt: new Date(0).toISOString() }], head: this.head };
  }

  async checks(): Promise<AdapterResult<{ checks: { id: string; text: string }[]; total: number }>> {
    try {
      const rec = this.rec ?? await this.load();
      const proof = rec.kind === 'walkthrough' ? proofOfRecording(rec) : proofOfDemoReview(rec) ?? { checks: [] };
      const checks = proof.checks.map(k => ({
        id: `${k.chapter}/${k.id}`,
        text: `${k.state} · ${rec.chapters.find(c => c.key === k.chapter)?.title ?? k.chapter} · ${k.text}`,
      }));
      return { checks, total: checks.length };
    } catch (e: unknown) { return { error: 'unavailable', message: e instanceof Error ? e.message : String(e) }; }
  }

  async media(ref: MediaRef): Promise<AdapterResult<{ type: string; blob: Blob }>> {
    const rec = this.rec ?? await this.load().catch(() => null);
    if (rec === null) return { error: 'unavailable', message: 'the recording could not be read' };
    // A demo's contact sheet (G8): only one crew listed for this take, by name; the path is crew's, never the plugin's.
    if (typeof ref === 'object' && 'sheet' in ref) {
      const sheet = rec.kind === 'demo-video' ? rec.sheets?.find((sh) => sh.name === ref.sheet) : undefined;
      if (sheet === undefined) return { error: 'unsupported', message: 'no such contact sheet for this recording' };
      return this.fetchMedia(demoFileUrl(rec.runId, sheet.path), 'image/png');
    }
    // A failed walkthrough's still is its failing frame (the poster only when it has none); otherwise the poster.
    const path = ref === 'video' ? rec.video : ref === 'poster' ? (rec.state === 'failed' ? failedChapter(rec)?.failedFrame ?? rec.poster : rec.poster ?? failedChapter(rec)?.failedFrame) ?? null : null;
    if (path === null) return { error: 'unsupported', message: ref === 'video' || ref === 'poster' ? 'no file for that yet' : 'a recording is one take' };
    const url = rec.kind === 'demo-video' ? demoFileUrl(rec.runId, path) : walkthroughFileUrl(rec.runId, rec.step, path);
    return this.fetchMedia(url, ref === 'poster' ? 'image/png' : 'video/mp4');
  }

  private async fetchMedia(url: string, fallbackType: string): Promise<AdapterResult<{ type: string; blob: Blob }>> {
    const cached = this.mediaCache.get(url);
    if (cached !== undefined) return cached;
    const content = this.contentSeen;
    const res = await fetch(url);
    if (!res.ok) return { error: 'unavailable', message: `the file could not be read (${res.status})` };
    const blob = await res.blob();
    const media = { type: blob.type || fallbackType, blob };
    // An older fetch may finish after refresh replaced the take at this same URL.
    if (this.contentSeen === content) this.mediaCache.set(url, media);
    return media;
  }

  write(): Promise<AdapterResult<{ version: number }>> { return Promise.resolve({ error: 'refused', message: 'this recording is shown as it was recorded; re-cut it from its demo document' }); }
  undo(): Promise<AdapterResult<{ undone: true }>> { return Promise.resolve({ error: 'unsupported', message: 'nothing to undo on a recording' }); }
  fork(): Promise<AdapterResult<{ version: number }>> { return Promise.resolve({ error: 'unsupported', message: 'a recording has one version' }); }
}

/** E1's cut, as a surface adapter: chapters are its parts, the style is its theme. */
export class DemoCutSurfaceAdapter extends DemoCutAdapter implements SurfaceAdapter {
  optionAvailable(tab: string, control: string, option: string): boolean {
    return this.labsAvailable || !labsOption(tab, control, option);
  }
  readonly source = 'demo' as const;
  constructor(private readonly binding: ArtifactBinding) { super(binding.projectId, binding.docId ?? '', binding.title, binding.kind); }
  capabilities(): readonly AdapterCapability[] {
    const caps: AdapterCapability[] = ['read', 'write', 'versions', 'media', 'theme'];
    if (this.exports().length > 0) caps.push('export');
    return caps;
  }
  exports(): readonly ExportOption[] { return this.binding.docId ? CUT_EXPORTS : []; }
  /** A rendered version as MP4, GIF (interactive encodes it from that version's MP4, then caches it) or its poster
   *  (every render writes one). */
  async exportFile(format: string, version: number): Promise<ExportOutcome> {
    const option = this.exports().find(o => o.format === format);
    if (option === undefined) return { ok: false, text: 'This cut exports as a video, a GIF or a poster.' };
    if (!Number.isInteger(version) || version < 1) return { ok: false, text: 'Choose a rendered version to export.' };
    const doc = `/d/${encodeURIComponent(this.binding.docId ?? '')}/api/demo`;
    const fileHref = (file: string): string => interactiveUrl(this.binding.projectId, `${doc}/recording/${encodeURIComponent(file)}`);
    if (format === 'gif') {
      try {
        const res = await fetch(interactiveUrl(this.binding.projectId, `${doc}/gif`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }) });
        const body = await res.json().catch(() => ({})) as { file?: unknown; error?: unknown };
        if (!res.ok || typeof body.file !== 'string' || !/^[A-Za-z0-9._-]+$/.test(body.file)) {
          return { ok: false, text: typeof body.error === 'string' ? `The GIF was not made: ${body.error}` : `The GIF was not made (${res.status}).` };
        }
        return { ok: true, text: 'GIF ready.', href: fileHref(body.file), file: body.file };
      } catch (e: unknown) { return { ok: false, text: e instanceof Error ? e.message : String(e) }; }
    }
    const file = format === 'poster' ? `_v${version}-poster.jpg` : `_v${version}.mp4`;
    return { ok: true, text: `${option.label} ready.`, href: fileHref(file), file };
  }
}

registerAdapter('demo', (b) => (b.docId !== undefined && b.docId !== '' ? new DemoCutSurfaceAdapter(b) : new RecordingSurfaceAdapter(b, 'demo')));
registerAdapter('walkthrough', (b) => new RecordingSurfaceAdapter(b, 'walkthrough'));
