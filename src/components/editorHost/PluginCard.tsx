import { ChevronLeft, ChevronRight, Download, Expand, PanelRight } from 'lucide-react';
import { OverflowMenu, type MenuItem } from '../ui/OverflowMenu.js';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { apiBase } from '../../api/client.js';
import { editorSaves, type EditorView } from '../../api/editors.js';
import { editedLine, notUndoneLine, undoneLine, writtenWords, type EditorKind, type UndoSubject, type WriteVerb } from '../../board/artifactMorph.js';
import { adapterWritesSettled, EditorHost, type HostLogEntry, type HostUi } from '../../editors/host.js';
import {
  LIVE_FRAME_CAP, CHAT_TAB, PANEL_RIBBON_BELOW_PX, adapterFor, dropLive, firstTabOf, setGroupShown, groupKey, hostTabsFor, isLive, joinGroup, relay, replayGroupSelection, touchLive, useGroupShown, useHostChrome, useHostPanel, useLiveCards,
  type ArtifactBinding, type ExportOutcome, type ExportedFile, type PluginCardProps, type SurfaceAdapter,
} from '../../editors/hostApi.js';
import { bundleUrl, fetchGrants } from '../../editors/model.js';
import { grantNote } from './GrantNote.js';
import type { PermissionId } from '../../editors/protocol.js';
import type { CardAction, FullMode, Surfaces } from '../../editors/surfaces.js';
import { readThemeTokens } from '../../editors/theme.js';
import { artifactSizeOf, registerArtifact, setArtifactSize, useArtifactSizes } from '../../store/artifactSizes.js';
import { useArtifactAddress } from '../session/ArtifactAddress.js';
import { VersionLens } from '../session/ArtifactVersions.js';
import { SideVersionNote } from '../session/SideVersionNote.js';
import { openSideVersion } from '../../board/sideVersion.js';
import { askVersion, docOf, takeAsk, useVersionAsk } from '../../store/versionAsk.js';
import { clearAdvisoryNotes, setAdvisoryNotes, setOptionsOverFull, setPresenting, useAdvisoryNotes, useEditorChoices, useEditorFor, useEditorPicks, useOptionsOverFull, usePresenting, isPresenting } from '../../store/editors.js';
import { consumeWalkthroughSeek, useWalkthroughSeek } from '../../store/walkthroughSeek.js';
import '../../editors/adapters/index.js';
import './hostTabs.js';
import { chipsToComposer, forwardedKey, typedToComposer } from './composerBridge.js';
import { askAbout } from '../../board/askAbout.js';
import { artifactRefOf } from '../../api/chatArtifacts-wire.js';
import { unavailableHint } from '../../api/interactive.js';
import { useCapabilities } from '../../store/capabilities.js';
import { noteShown, noteWritten, placementEntry, registerInView } from '../../store/artifactInView.js';
import { onCutLanded, retryCutLanded } from '../../store/chatCutLanded.js';
import { authedDownloadClick } from '../../api/authedMedia.js';
import { ExportMissing } from './ExportMissing.js';
import { FullShell, focusFullOptions } from './FullShell.js';
import { useRunHost } from './RunHostContext.js';

/**
 * THE CARD (DES-EDITOR-PLUGIN-CONTRACT-001 §7.1; HOST-API §5): one plugin's artifact in the thread, in host chrome on
 * every side — the plugin tag, the title, host pills, the plugin's declared actions as HOST buttons, the gate's host
 * controls, Options and Full screen. The frame inside is the card/full instance: Full screen morphs this same
 * section into {@link FullShell} (the iframe never re-parents). Rendered from the declaration; no kind branches.
 */

/** Idle: how often the head is re-read, so a version a helper lands reaches every instance. */
const IDLE_MS = 5_000;

type Line =
  | { kind: 'edited'; version: number; base: number; what: string; verb: WriteVerb; status?: string }
  | { kind: 'undone'; version: number }
  | { kind: 'not-undone'; head: number }
  | { kind: 'working' | 'status'; text: string }
  | { kind: 'failed'; text: string; headMoved?: boolean }
  | { kind: 'drafted'; editor: string; text: string }
  /** `again`: the same export of the same version with its remote content, offered when some was left out. */
  | { kind: 'export'; out: ExportOutcome; again?: () => Promise<void> };

/** F37: a status line over the current one. Over "edited · Undo" it rides beside it, so Undo is never taken away. */
function statusOver(cur: Line | null, text: string): Line {
  // The plugin reads the newer document after a conflict. Its read status must not hide the failed save.
  if (cur?.kind === 'failed' && cur.headMoved) return cur;
  return cur?.kind === 'edited' ? { ...cur, status: text } : { kind: 'status', text };
}

/** A plugin's own request to change a host surface (`ui.morph`, `ui.fullscreen`) is honoured only under the
 *  operator's real click INSIDE that plugin's frame (codex h2a-r1 P1): never a scripted morph. */
export function clickedIn(frame: HTMLIFrameElement | null | undefined): boolean {
  const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive === true;
  return active && frame != null && document.activeElement === frame;
}

/** crew#1814: where the chat can change the cut, it says what to ask for (each change is a card the person approves). */
const VIDEO_CHAT_NOTE_CHANGE = "Ask here to drop, move, rename or trim a chapter, or to change what a chapter's caption says. You see each change as a card and approve it before the video changes.";
/** studio#1140: what the chat beside a video can't do, and where the video does change (an older crew). */
const VIDEO_CHAT_NOTE_CUT = "This chat can't change the video. Change it here by hand in Options: Chapters (rename, move, trim), Captions and Theme. Caption words can't be edited yet; for new words, make a new demo video.";
/** What the Undo lines call this artifact (R2 F3): a video, whether recorded (`demo`) or a sample of one, else a page. */
export const undoSubject = (b: ArtifactBinding): UndoSubject => (b.source === 'demo' || b.kind === 'demo-video' || b.kind === 'walkthrough' ? 'video' : 'page');
/** The write line for a version a chat's cut card made (crew#1814): "Changed the video from the chat — version N. Undo". */
const chatWrite = (version: number, base: number): Parameters<NonNullable<HostUi['written']>>[0] =>
  ({ version, base, summary: 'the video from the chat', words: 'the video from the chat', anchors: [], verb: 'changed' });
const VIDEO_CHAT_NOTE_RECORDING = "This chat can't change the video. Once the run is done, Edit the cut makes a copy you can change by hand; at the review gate, Record it again records a new take.";

export function PluginCard(props: PluginCardProps): React.ReactElement {
  const fromRegistry = useEditorFor(props.binding.kind);
  const editor = props.editor ?? fromRegistry;
  if (editor === undefined) return <section data-testid="plugin-card" data-state="opening" className="wk-pcard wk-pcard--opening" aria-busy="true" />;
  if (editor === null) {
    return (
      <section data-testid="plugin-card" data-state="no-editor" className="wk-pcard">
        <p className="wk-host-note" data-testid="plugin-card-no-editor">No editor is installed for {props.binding.kind}.</p>
      </section>
    );
  }
  return <CappedCard key={editor.id} {...props} editor={editor} />;
}

/** One editor's name in the "Open with" choice: its title, and "only views" when it cannot save (no `artifact.write`). */
export function openWithLabel(e: EditorView): string {
  return `${e.title}${e.first_party ? '' : ' (installed)'}${editorSaves(e) ? '' : ' · only views, can’t save changes'}`;
}

/**
 * "Open with" (artifact-runs-fix), drawn by the artifact host (`ArtifactMorph`, its one caller): when more than one
 * editor declares this kind — an installed pack beside the
 * first-party editor — the person picks which opens it; the pick is remembered for the kind. Nothing shows when one
 * editor fits. An editor that cannot save says so here, before it is picked.
 */
export function OpenWith({ kind, current }: { kind: string; current: EditorView }): React.ReactElement | null {
  const choices = useEditorChoices(kind);
  const pick = useEditorPicks((s) => s.pick);
  if (choices.length < 2) return null;
  const selected = openWithLabel(current);
  return (
    <div data-testid="plugin-card-open-with" className="wk-host-note wk-pcard-openwith">
      Open with
      <OverflowMenu
        data-testid="plugin-card-open-with-select"
        label={`Open with ${selected}`}
        text={selected}
        items={choices.map((editor, index) => ({
          id: editor.id,
          label: openWithLabel(editor),
          checked: editor.id === current.id,
          onSelect: () => pick(kind, index === 0 ? null : editor.id),
        }))}
      />
    </div>
  );
}

/** The cards whose Options group an address opened: Back closes it (codex h2-r8/r9 P2). Kept outside the live card,
 *  which may rest (unmount) while its group stays open; the mounted wrapper does the closing. */
const openedByAddress = new Set<string>();

/** Only the newest cards on the page run a frame (§7.1, §8.1): an older one shows its title and "Show it live". A
 *  full-screen card is always live. */
function CappedCard(props: PluginCardProps & { editor: EditorView }): React.ReactElement {
  const key = props.binding.artifactKey;
  const cap = useRunHost()?.liveFrameCap ?? LIVE_FRAME_CAP;
  const live = useLiveCards((s) => isLive(s.order, key, cap));
  const full = useHostChrome((s) => s.full === key);
  useEffect(() => { touchLive(key); return () => dropLive(key); }, [key]);
  // The artifact address sees every mounted card, live or resting; a deep link to a resting one wakes it (codex h2-r7 P2).
  useEffect(() => registerArtifact(key), [key]);
  const asked = useArtifactSizes((st) => artifactSizeOf(st, key) !== 'inline');
  const routeKey = useArtifactAddress()?.routeKey ?? null;
  const seekRun = props.binding.kind === 'walkthrough' ? props.binding.runId : undefined;
  const seek = useWalkthroughSeek((s) => seekRun === undefined ? undefined : s.byRun[seekRun]);
  // Evidence can point at a resting card too. Wake it; its live host answers after the handshake.
  useEffect(() => { if (seek !== undefined && !live) touchLive(key); }, [seek, live, key]);
  useEffect(() => {
    if (!openedByAddress.has(key) || routeKey === key) return;
    openedByAddress.delete(key);
    const panel = useHostPanel.getState();
    if (panel.group?.key === groupKey(props.editor.id, key)) panel.closeGroup();
  }, [routeKey, key, props.editor.id]);
  useEffect(() => { if (asked && !live) touchLive(key); }, [asked, live, key]);
  // "Open Versions" from a chat wakes the resting card; its live one answers once its editor is ready.
  const versionAsked = useVersionAsk((s) => (s.ask !== null && s.ask.n > s.taken && s.ask.doc === docOf(props.binding.projectId, props.binding.docId ?? '') ? s.ask.n : 0));
  useEffect(() => { if (versionAsked > 0 && !live) touchLive(key); }, [versionAsked, live, key]);
  // One adapter per artifact for as long as its card is on the page, across resting and waking: the Options group
  // and a woken frame must share it, or a write's Undo loses the adapter's history (codex fu r2 P2).
  const bindingRef = useRef(props.binding);
  bindingRef.current = props.binding;
  const { adapter: adapterProp } = props;
  const b = props.binding;
  const adapter = useMemo<SurfaceAdapter | null>(
    () => adapterProp ?? adapterFor(bindingRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the artifact's identity; the binding is read through its ref
    [adapterProp, b.artifactKey, b.source, b.projectId, b.docId, b.kind],
  );
  const [, bumpTitle] = useState(0);
  useEffect(() => {
    if (!live && !full) return adapter?.subscribe?.(() => bumpTitle((n) => n + 1));
    return undefined;
  }, [adapter, live, full]);
  if (live || full) return <LiveCard {...props} {...(adapter !== null ? { adapter } : {})} />;
  return (
    <section data-testid="plugin-card" data-state="still" data-editor={props.editor.id} className="wk-pcard">
      <header className="wk-pcard-head">
        <span className="wk-card-tag" data-testid="plugin-card-tag">{props.editor.title}</span>
        <span className="wk-pcard-title">{adapter?.docTitle?.() ?? props.binding.title}</span>
      </header>
      <div className="wk-pcard-frame wk-pcard-still" data-testid="plugin-card-thumb">
        <button type="button" className="wk-host-btn" onClick={() => touchLive(key)}>Show it live</button>
      </div>
      <p className="wk-host-note">Older cards rest so the newest stay quick.</p>
    </section>
  );
}

function LiveCard({ binding, editor, adapter: adapterProp, src: srcProp, grants: grantsProp, regrant: regrantProp, declared }: PluginCardProps & { editor: EditorView }): React.ReactElement {
  const run = useRunHost();
  const frameBox = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<EditorHost | null>(null);
  /** Versions an Options write made while this card had no connected host: adopted at its handshake. */
  const pendingAdopt = useRef<{ group: string; version: number }[]>([]);
  const logRef = useRef<HostLogEntry[]>([]);
  const [decl, setDecl] = useState<Surfaces | null>(null);
  const [protocol, setProtocol] = useState(1);
  const [note, setNote] = useState<React.ReactNode>(null);
  const [torn, setTorn] = useState<string | null>(null);
  const [line, setLine] = useState<Line | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [mode, setMode] = useState<FullMode | undefined>(undefined);
  const [mountKey, setMountKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  /** The plugin asked to grow: a host button offers it; nothing grows until the operator presses it. */
  const [offer, setOffer] = useState<'full' | 'options' | null>(null);
  /** The plugin asked for an export the host makes: offered the same way (plugins-complete G25). */
  const [exportOffer, setExportOffer] = useState<{ format: string; label: string } | null>(null);
  /** An Ask pressed in full screen, run once the screen it needs (the drawer, or the card) has rendered (G24). */
  const [pendingAsk, setPendingAsk] = useState<ArtifactBinding | null>(null);
  const [, bump] = useState(0);
  const loaded = useRef<{ src: string; grants: readonly PermissionId[]; regrant?: () => Promise<readonly PermissionId[]> } | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  // One adapter per artifact, not per render: a caller's binding object is a fresh literal every render.
  const bindingRef = useRef(binding);
  bindingRef.current = binding;
  const adapter = useMemo<SurfaceAdapter | null>(
    () => adapterProp ?? adapterFor(bindingRef.current),
    // Not the title: renaming an artifact must not tear its frame down (codex h2a-r1 P2).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the artifact's identity; the binding is read through its ref
    [adapterProp, binding.artifactKey, binding.source, binding.projectId, binding.docId, binding.kind],
  );
  const title = adapter?.docTitle?.() ?? binding.title;
  const group = groupKey(editor.id, binding.artifactKey);
  const full = useHostChrome((s) => s.full === binding.artifactKey);
  // This card instance owns its own presenting flag (`owner`): a twin card of the same artifact unmounting or tearing
  // clears only its own. The artifact is "presenting" while any of its cards holds one, and only this artifact's.
  const owner = useId();
  const presenting = usePresenting((s) => isPresenting(s, group));
  const advisory = useAdvisoryNotes((s) => s.byGroup[group]);
  // The notes belong to this card's session with the plugin: gone with the card, never shown stale on a later one.
  useEffect(() => () => clearAdvisoryNotes(group), [group]);
  // DES-CHAT-ARTIFACTS-001 §5.1: a document card on screen is what a chat message from its composer (or the floating
  // chat beside it) is about. The send reads the version it shows after its writes in flight have settled.
  // studio#1140: an edited demo cut (a document) too, where crew reads a cut as a video the chat can't change.
  const cutInView = useCapabilities((s) => s.chatCutInView);
  const chatCut = useCapabilities((s) => s.chatCut);
  const inViewRef = binding.source === 'interactive-doc' || (binding.source === 'demo' && cutInView)
    ? artifactRefOf(binding.projectId, binding.docId)
    : null;
  const inViewRefNow = useRef(inViewRef);
  inViewRefNow.current = inViewRef;
  const lensRef = useRef<number | null>(null);
  useEffect(() => {
    if (adapter === null || inViewRef === null) return undefined;
    const key = binding.artifactKey;
    return registerInView(placementEntry({
      key,
      ref: inViewRef,
      title: bindingRef.current.title,
      composerKey: bindingRef.current.composerKey,
      surface: () => {
        if (useHostChrome.getState().full === key) return 'full';
        const panel = useHostPanel.getState();
        // The panel's own visibility rule: below its ribbon width it shows only as the overlay, else unless folded.
        const narrow = typeof matchMedia === 'function' && matchMedia(`(max-width: ${PANEL_RIBBON_BELOW_PX - 1}px)`).matches;
        const visible = narrow ? panel.overlay : !panel.folded;
        return panel.group?.key === group && visible && panel.tab.owner !== 'run' ? 'pane' : 'inline';
      },
      lens: () => lensRef.current,
      groupShown: () => useGroupShown.getState().shown[group] ?? null,
      adapter: adapter as SurfaceAdapter & { made?: ReadonlySet<number> },
      // Every host of this artifact (its card's and its Options') shares the adapter, and so the write barrier.
      host: () => ({ writesSettled: () => adapterWritesSettled(adapter) }),
    }));
  }, [adapter, inViewRef, binding.artifactKey, binding.composerKey, group]);
  const enterFull = useHostChrome((s) => s.enterFull);
  const exitFull = useHostChrome((s) => s.exitFull);
  const openGroup = useHostPanel((s) => s.openGroup);
  const optionsOpen = useHostPanel((s) => s.group?.key === group);
  // Options drawn over this card's full screen end with that full screen or with the options.
  useEffect(() => {
    if ((!full || useHostPanel.getState().group?.key !== group) && useOptionsOverFull.getState().group === group) setOptionsOverFull(null);
  }, [full, optionsOpen, group]);
  const fullRef = useRef(full);
  fullRef.current = full;
  // Every way out of full screen ends a presentation of this card, whatever the plugin said last.
  useEffect(() => { if (!full) setPresenting(group, false, owner); }, [full, group, owner]);
  /** Leave full screen — only this card's own. */
  const leaveFull = useCallback((): void => { if (useHostChrome.getState().full === binding.artifactKey) exitFull(); }, [binding.artifactKey, exitFull]);

  useEffect(() => adapter?.subscribe?.(() => bump((n) => n + 1)), [adapter]);

  const openOptions = useCallback((): void => {
    if (adapter === null || decl === null || loaded.current === null) return;
    const panel = useHostPanel.getState();
    // Already open: reveal it (unfold, back to its tabs) without remounting its options instance (codex h2-r11 P3).
    if (panel.group?.key === group) {
      panel.reveal();
      if (panel.tab.owner === 'run' || panel.tab.owner === 'chat') panel.setTab(firstTabOf(panel.group));
      return;
    }
    openGroup({ key: group, binding, editor, surfaces: decl, protocol, ...loaded.current, adapter });
  }, [adapter, decl, group, binding, editor, protocol, openGroup]);
  const openOptionsRef = useRef(openOptions);
  /** Every host-approved Options opener (button, the plugin's accepted offer, the options-only catch) goes through the
   *  address (codex h2-r11 P2). */
  const pressOptionsRef = useRef<() => void>(() => undefined);
  openOptionsRef.current = openOptions;

  /** The card's write line (its Undo), for a version a chat made (crew#1814). Set by the host effect below. */
  const writtenRef = useRef<NonNullable<HostUi['written']> | null>(null);
  // crew#1814: a version of this video that a chat's cut card made plays here at once, with Undo beside it. Only when it
  // is the head the video tool now answers (R5): a later hand edit, or another chat's change, is never shown as this.
  useEffect(() => {
    if (adapter === null || inViewRef === null || binding.source !== 'demo' || !chatCut) return undefined;
    // This subscription's own lifetime: a landing whose re-read finishes after the card moved to another video (or
    // unmounted) leaves it for that video's editor, never touching this card's host or line.
    let active = true;
    const off = onCutLanded(inViewRef, async (l) => {
      await adapter.refresh?.();
      if (!active || !live.current) return false;
      if (adapter.artifact().head !== l.version) return true;
      const host = hostRef.current;
      // No live host yet (grants, start, Reload it): the landing stays in the store, and the host's start asks for it
      // again (retryCutLanded), re-reading the head then.
      if (host?.alive !== true || writtenRef.current === null) return false;
      host.adopt(l.version);
      host.artifactChanged(l.version, 'generated');
      writtenRef.current(chatWrite(l.version, l.base));
      return true;
    });
    return () => { active = false; off(); };
  }, [adapter, inViewRef, binding.source, chatCut]);

  // One host per mount (EP-D2): the frame is made once; card ↔ full is the same element. "Reload it" remounts.
  useEffect(() => {
    if (frameBox.current === null || adapter === null) return undefined;
    let cancelled = false;
    setTorn(null);
    // Card and Options writes use the same host words, edit line and Undo handler.
    const written: NonNullable<HostUi['written']> = (w) => {
      announced.current = w.version;
      // A chat message sent before the plugin re-reads names the version this edit made (DES-CHAT-ARTIFACTS-001 §5.1).
      if (inViewRefNow.current !== null) noteWritten(inViewRefNow.current, w.version);
      relay(group, 'card', { type: 'changed', head: w.version, kind: w.verb === 'restyled' ? 'theme' : 'deterministic' });
      if (live.current) setLine({ kind: 'edited', version: w.version, base: w.base, what: w.words ?? writtenWords(w.anchors, binding.kind as EditorKind), verb: w.verb });
    };
    writtenRef.current = written;
    const start = async (): Promise<void> => {
      const decided = grantsProp !== undefined ? { grants: grantsProp, note: null } : await fetchGrants(editor.id, editor.version, editor.sha256, binding.projectId === '' ? null : binding.projectId);
      const down = await adapter.refresh?.().then(() => null, unavailableHint) ?? null;
      // Nothing counts as announced yet: the first idle re-read tells every instance of the group (an open Options
      // frame included) the head as it stands, however it moved meanwhile (codex h2-r16/r17 P2).
      announced.current = null;
      if (cancelled || frameBox.current === null) return;
      // Without the document service the editor would only say that the page has no version.
      if (down !== null) { setTorn(down); return; }
      setNote(grantNote(decided));
      const src = srcProp ?? bundleUrl(apiBase(), editor.id, editor.version, editor.sha256);
      const regrant = grantsProp === undefined
        ? async () => (await fetchGrants(editor.id, editor.version, editor.sha256, binding.projectId === '' ? null : binding.projectId)).grants
        : regrantProp;
      loaded.current = { src, grants: decided.grants, ...(regrant === undefined ? {} : { regrant }) };
      const bridge = adapter.mcpBridge?.();
      const startedFull = fullRef.current;
      const host = new EditorHost({
        container: frameBox.current,
        src,
        editor: editor.id,
        version: editor.version,
        name: editor.title,
        title: `${editor.title}: ${binding.title}`,
        size: startedFull ? 'full' : 'inline',
        surface: startedFull ? 'full' : 'card',
        grants: decided.grants,
        ...(regrant === undefined ? {} : { regrant }),
        theme: readThemeTokens(frameBox.current),
        prefs: { reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, techDetails: false, locale: navigator.language },
        firstParty: editor.first_party,
        adapter,
        declared: declared ?? editor.surfaces,
        ...(bridge !== undefined ? { mcp: bridge } : {}),
        sizes: editor.sizes,
        ui: {
          // The binding is read through its ref: a composer that changes while the card stays mounted gets the chips.
          chips: (chips) => chipsToComposer(bindingRef.current, chips),
          draft: (text, chips) => { if (live.current) setLine({ kind: 'drafted', editor: editor.title, text: chips.length > 0 ? `${text} (about ${chips.map((c) => c.label).join(', ')})` : text }); },
          typed: (g) => typedToComposer(bindingRef.current.composerKey, g),
          key: (k) => {
            // Escape is honoured only with the focus in this frame (codex h2a-r3 P1), like every plugin-made shrink. In full
            // screen it is the full screen's Esc: the options open over it close first (G24).
            if (k === 'Escape') { if ((clickedIn(hostRef.current?.frame) || document.activeElement === hostRef.current?.frame) && fullRef.current) onEscapeRef.current(); }
            else forwardedKey(k, hostRef.current?.frame ?? null);
          },
          // v1 sizes: pane is the Options group (the "Editor" tab), full is full screen, inline is the card.
          // A plugin never changes a host surface itself (codex h2a-r1/r2 P1): its ask to grow becomes a host-drawn
          // offer the operator presses; its ask to shrink is honoured only under a click in its own frame, and only
          // for this card's own full screen.
          morph: (to) => {
            if (to === 'inline') { if (clickedIn(hostRef.current?.frame)) leaveFull(); return; }
            if (live.current && (to !== 'full' || !fullRef.current)) setOffer(to === 'full' ? 'full' : 'options');
          },
          // F37: a status line ("Saved as version 2", or the host's own "not changed yet") is shown beside the host's
          // "edited · Undo" line, never instead of it: the person's Undo stays until the next write or undo.
          status: (l) => { if (live.current) setLine((cur) => statusOver(cur, l)); },
          notes: () => undefined,
          // Present (full screen only): the host's private panels stay out of the audience's view meanwhile.
          present: (on) => { if (live.current && (!on || fullRef.current)) setPresenting(group, on, owner); },
          advisory: (notes) => setAdvisoryNotes(group, notes),
          // A plugin's export.request becomes a host offer; the operator's press makes the file (G25).
          // One offer at a time, unchanged until the operator answers it: a later ask cannot swap what they are pressing.
          exportOffer: (o) => { if (live.current) setExportOffer((cur) => cur ?? o); },
          // `written` owns the structured line and the group announcement.
          thread: () => undefined,
          written,
          writeFailed: (text, code) => { if (live.current) setLine({ kind: 'failed', text, headMoved: code === 'head_moved' }); },
          shown: (v) => { if (inViewRefNow.current !== null) noteShown(inViewRefNow.current); setGroupShown(group, v); },
          fullscreen: async () => {
            if (fullRef.current) return true;
            if (live.current) setOffer('full');
            return false;
          },
          torn: (reason) => { if (live.current) { setTorn(reason); setPresenting(group, false, owner); } },
          log: (e) => { logRef.current.push(e); if (logRef.current.length > 200) logRef.current.shift(); },
          surfaces: (s, p, n) => {
            replayGroupSelection(group, 'card');
            // A morph made before the handshake had no port: say the surface now shown (codex h2-r8 P2).
            const now = fullRef.current ? 'full' : 'card';
            if (now !== (startedFull ? 'full' : 'card')) queueMicrotask(() => hostRef.current?.setSurface(fullRef.current ? 'full' : 'card'));
            if (!live.current) return;
            setDecl(s); setProtocol(p); if (n !== null) setNote(n);
            // Edit the cut keeps the same card open. Rebind its panel only after the new
            // host has read the cut and its own grants. Keep the selected tab and fold.
            const open = useHostPanel.getState().group;
            if (!cancelled && binding.source === 'demo' && binding.docId && binding.runId &&
              open?.key === group && open.binding.source === 'demo' && !open.binding.docId &&
              open.binding.runId === binding.runId && loaded.current !== null) {
              useHostPanel.setState({ group: { key: group, binding, editor, adapter, surfaces: s, protocol: p, ...loaded.current } });
            }
            if (s.full?.modes != null) setMode((m) => m ?? s.full?.default);
          },
          cardHeight: (px) => { if (live.current) setHeight(px); },
          selected: (anchors) => relay(group, 'card', { type: 'selection', anchors }),
          // Every MCP call is the host's line (DES-MCP-INSPECTOR-001 §4: no call is quiet; codex h2-r6 P2).
          mcpCall: (c) => {
            if (!live.current) return;
            const what = c.tool ?? c.method;
            if (c.phase === 'sent') setLine({ kind: 'working', text: `Calling ${what}…` });
            else setLine({ kind: c.outcome === 'ok' ? 'status' : 'failed', text: `${what}: ${c.outcome === 'ok' ? 'answered' : c.outcome}${c.ms !== null ? ` · ${c.ms} ms` : ''}${c.sent ? '' : ' (not sent)'}` });
          },
        },
      });
      hostRef.current = host;
      // Writes from Options that landed while there was no host: this card's, as soon as it has one (only this
      // group's; a queue left by another artifact's group is dropped).
      for (const p of pendingAdopt.current.splice(0)) if (p.group === group) host.adopt(p.version);
      host.mount();
      // crew#1814: a chat's version that landed before this host existed is offered again now.
      if (inViewRefNow.current !== null) retryCutLanded(inViewRefNow.current);
    };
    void start();
    const leave = joinGroup(group, 'card', (e) => {
      if (e.type === 'selection') hostRef.current?.relaySelection(e.anchors);
      else if (e.type === 'changed') hostRef.current?.artifactChanged(e.head, e.kind);
      else if (e.type === 'write') {
        if (e.ok) {
          // A write that lands while the frame is being remade (Reload it, waking) is adopted once the new host
          // has shaken hands, so its Undo is this card's (codex fu r2 P2).
          // adopt() needs no handshake: the version is this card's as soon as a host exists (codex fu r3 P2).
          // Only a live host records it; a torn one would drop it (codex fu r4 P2) — queued for the next host instead.
          if (hostRef.current?.alive === true) hostRef.current.adopt(e.write.version);
          else pendingAdopt.current.push({ group, version: e.write.version });
          hostRef.current?.artifactChanged(e.write.version, e.write.verb === 'restyled' ? 'theme' : 'deterministic');
          written(e.write);
        } else if (live.current) setLine({ kind: 'failed', text: e.message, headMoved: e.code === 'head_moved' });
      } else if (e.type === 'status') { if (live.current) setLine((cur) => statusOver(cur, e.text)); }
      else {
        // A version the host's own chrome wrote for this artifact (Match a website): this card owns its Undo — offered
        // only once the adapter has re-read the manifest, so Undo knows the version's parent (codex h2-r11 P2).
        const v = e.version;
        // The plugin hears it once the adapter's head is the new version (codex h2-r13 P2).
        void Promise.resolve(adapter?.refresh?.()).then(
          () => {
            hostRef.current?.adopt(v);
            hostRef.current?.artifactChanged(v, 'theme');
            written({ version: v, base: e.base ?? v, summary: e.words, words: e.words, anchors: [], verb: 'restyled' });
          },
          // The manifest could not be re-read: say what changed, with no Undo that could not find its parent (codex h2-r12 P2).
          // No announcement either: the head has not moved here yet; the idle re-read announces it when it does
          // (codex h2-r14 P2).
          () => { if (live.current) setLine({ kind: 'status', text: `The theme changed · version ${v}` }); },
        );
      }
    }, () => hostRef.current?.connected === true);
    return () => {
      cancelled = true;
      setPresenting(group, false, owner);
      leave();
      hostRef.current?.teardown('The card was closed');
      hostRef.current = null;
    };
    // The frame is made once per editor and artifact; size/mode changes are posted, never remounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, editor.id, editor.version, editor.sha256, mountKey, group, owner]);

  // Card ↔ full: the same instance hears `host.surface` (v1: `host.size`).
  useEffect(() => { hostRef.current?.setSurface(full ? 'full' : 'card', mode); }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every way out of full screen also leaves the browser's own fullscreen of this card (codex h2a-r3 P2).
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (full) return;
    const fs = document.fullscreenElement;
    if (fs !== null && sectionRef.current !== null && (fs === sectionRef.current || sectionRef.current.contains(fs))) void document.exitFullscreen?.().catch(() => undefined);
  }, [full]);

  // The artifact address (S16a-4a) keeps working (codex h2-r6 P2): the card registers while mounted, a deep link or
  // Back that sizes it opens or closes full screen (a pane is the Options group), and its own full screen is written
  // to the size store and the address.
  // (Registration is the mounted wrapper's, CappedCard: a resting card is still on the page.)
  const address = useArtifactAddress();
  const key = binding.artifactKey;
  const size = useArtifactSizes((st) => artifactSizeOf(st, key));
  const ready = decl !== null;
  const seekRun = binding.kind === 'walkthrough' ? binding.runId : undefined;
  const seek = useWalkthroughSeek((s) => seekRun === undefined ? undefined : s.byRun[seekRun]);
  const lensVersion = address !== null && address.routeKey === key ? address.routeVersion : null;
  // A full-screen version lens shows an older version over the editor: a chat message is about that one.
  lensRef.current = full && lensVersion !== null ? lensVersion : null;
  useEffect(() => {
    const owner = useHostChrome.getState().full;
    if (size === 'full' && owner !== key) enterFull(key);
    else if (size === 'pane') {
      // A pane is this card's Options group: wait for the handshake's declaration, then leave full screen (Back from
      // full lands here) and open the group (codex h2-r7 P2).
      if (!ready) return;
      setArtifactSize(key, 'inline');
      if (owner === key) exitFull();
      openOptionsRef.current();
      openedByAddress.add(key);
    }
    // Only this card's own full screen: another card's deep link may already own it (codex h2-r7 P2).
    else if (size === 'inline' && owner === key) exitFull();
  }, [size, key, ready, enterFull, exitFull]);
  useEffect(() => {
    const host = hostRef.current;
    if (seekRun === undefined || seek === undefined || !ready || protocol < 2 || !host?.connected) return;
    // Run evidence names an artifact and a time, independent of which editor claims its kind.
    // Keep the ask until the port is ready; the plugin buffers it while loading the recording.
    if (decl?.full != null) enterFull(key);
    host.relaySelection([{ kind: 'time', atSec: seek.sec }]);
    consumeWalkthroughSeek(seekRun, seek.n);
  }, [seekRun, seek, ready, protocol, decl, key, enterFull]);
  // The address says "pane" exactly while this card's Options group is open (operator: it said pane with nothing open):
  // the Options button pushes it, closing the group (×) takes it back.
  const pressOptions = (): void => {
    // Over full screen the options are the host's overlay, which the browser's own fullscreen of this card would cover
    // ("Whole display"): that gives way first, and the app's full screen stays (G24).
    if (fullRef.current && document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    openOptions();
    // Pressed in full screen: these options are drawn over it (G24).
    if (fullRef.current) setOptionsOverFull(group);
    if (address !== null && address.routeKey !== key && !fullRef.current) address.write(key, 'inline', 'pane');
  };
  pressOptionsRef.current = pressOptions;
  // "Open Versions" (this card's own word about a side version, or a chat's): the options open on the Versions tab, and the
  // list goes to the entry asked for.
  const doc = binding.docId !== undefined && binding.docId !== '' ? docOf(binding.projectId, binding.docId) : null;
  const versionAsk = useVersionAsk((s) => (s.ask?.doc === doc ? s.ask : null));
  useEffect(() => {
    if (versionAsk === null || adapter === null || !ready || !takeAsk(versionAsk.n)) return;
    pressOptionsRef.current();
    if (hostTabsFor(adapter).some((t) => t.id === 'versions')) useHostPanel.getState().setTab({ owner: 'host', id: 'versions' });
  }, [versionAsk, adapter, ready]);
  const wasOpen = useRef(optionsOpen);
  useEffect(() => {
    const closed = wasOpen.current && !optionsOpen;
    wasOpen.current = optionsOpen;
    // Only a pane address is closed here. Leaving full screen closes the group too, and the full-screen effect below
    // owns that step: a second Back from the same entry would leave the app (desk_doc_editors_test, paragraph-edit).
    if (closed && address !== null && address.routeKey === key && address.routeSize === 'pane' && !fullRef.current) address.write(key, 'pane', 'inline');
  }, [optionsOpen, address, key]);
  const wasFull = useRef(full);
  useEffect(() => {
    if (wasFull.current === full) return;
    wasFull.current = full;
    const from = artifactSizeOf(useArtifactSizes.getState(), key);
    const to = full ? 'full' : 'inline';
    if (from === to) return;
    setArtifactSize(key, to);
    // Leaving full screen with this card's Options group open lands on its pane address, so the group (and a
    // Versions tab in it) stays (desk_artifact_versions: the lens's own Back, then Restore in the panel).
    address?.write(key, from, !full && useHostPanel.getState().group?.key === group ? 'pane' : to);
  }, [full, key, address, group]);

  // Leaving the page while full restores the shell.
  useEffect(() => () => { if (useHostChrome.getState().full === binding.artifactKey) useHostChrome.getState().exitFull(); }, [binding.artifactKey]);

  useEffect(() => {
    if (typeof MutationObserver !== 'function') return undefined;
    const apply = (): void => {
      if (frameBox.current) hostRef.current?.setTheme(readThemeTokens(frameBox.current));
    };
    apply();
    const seen = new MutationObserver(apply);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
    return () => seen.disconnect();
  }, [full]);

  // A version a helper lands: this instance hears it, and so does the group's options instance.
  /** The head every instance was last told about (the card's own writes and host-chrome writes included). */
  const announced = useRef<number | null>(null);
  const sideShown = useRef<number | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  useEffect(() => {
    if (adapter?.refresh === undefined) return undefined;
    const timer = setInterval(() => {
      if (busyRef.current) return;
      void adapter.refresh?.().then((moved) => {
        if (!live.current) return;
        // Announced by head, not only by a move this re-read saw: another read (an options frame's
        // artifact.versions) may have moved the shared adapter's head first (codex h2-r15 P2).
        const head = adapter.artifact().head;
        // A side version adds an entry and leaves the head: the card says it on this re-read.
        const beside = openSideVersion(adapter.versionList?.() ?? [], head)?.version ?? null;
        if (beside !== sideShown.current) { sideShown.current = beside; bump((n) => n + 1); }
        if (moved === null && head === announced.current) return;
        announced.current = head;
        const kind = moved?.kind ?? 'generated';
        hostRef.current?.artifactChanged(head, kind);
        relay(group, 'card', { type: 'changed', head, kind });
      }).catch(() => undefined);
    }, IDLE_MS);
    return () => clearInterval(timer);
  }, [adapter, group]);

  const chooseMode = async (m: FullMode): Promise<void> => {
    const shown = await hostRef.current?.setMode(m);
    // The plugin's echo is the mode now shown; no answer leaves the toggle where it was.
    if (live.current && shown !== null && shown !== undefined) setMode(shown);
  };

  const undo = async (): Promise<void> => {
    const host = hostRef.current;
    if (line === null || line.kind !== 'edited' || host === null || busy || adapter === null) return;
    setBusy(true);
    const { version } = line;
    setLine({ kind: 'working', text: 'Undoing…' });
    const r = await host.undo(version);
    if (!live.current) return;
    const head = adapter.artifact().head;
    if ('error' in r) setLine(r.error === 'head_moved' ? { kind: 'not-undone', head: r.head ?? head } : { kind: 'failed', text: `Could not undo: ${r.message}` });
    else {
      const made = r.moved?.made ?? head;
      setLine({ kind: 'undone', version: made });
      relay(group, 'card', { type: 'changed', head, kind: 'fork' });
      // The undo's own version is what the person now sees (a chat message names it, not the undone one).
      if (inViewRef !== null) noteWritten(inViewRef, made);
    }
    setBusy(false);
  };

  // Export needs the adapter's capability AND the editor's decided artifact.export grant (ev2-ports codex h4b-r2).
  const exportGranted = loaded.current?.grants.includes('artifact.export') === true;
  const exports = exportGranted && adapter?.capabilities().includes('export') === true ? (adapter.exports?.() ?? []) : [];
  const head = adapter?.artifact().head ?? 0;
  // Under the full screen's version lens an older version is on screen while Export makes the head: no export then.
  const lensShown = full && lensVersion !== null;
  useEffect(() => { if (lensShown) setExportOpen(false); }, [lensShown]);
  const exportAs = async (format: string): Promise<void> => {
    setExportOpen(false);
    if (adapter?.exportFile === undefined || head < 1 || lensShown) return;
    const label = exports.find((x) => x.format === format)?.label ?? format;
    // The document and version are fixed here: the head may move before "again" is pressed.
    const make = async (allowRemote: boolean): Promise<void> => {
      setLine({ kind: 'working', text: `Making the ${label} of version ${head}${allowRemote ? ' with remote content' : ''}…` });
      const out = await (allowRemote ? adapter.exportFile!(format, head, { allowRemote }) : adapter.exportFile!(format, head));
      if (!live.current) return;
      setLine({ kind: 'export', out, ...(out.ok && out.missing !== undefined && !allowRemote ? { again: () => make(true) } : {}) });
      if (out.ok) setDiskReads((n) => n + 1);
    };
    await make(false);
  };
  // studio#234: the files already exported for the version shown, from the adapter's listing — re-read on a new head
  // and after an export, so a download made in an earlier session is still offered after a reload.
  // The rows belong to the (artifact, version) they were read for: after a head or document change they are not shown
  // until the new listing lands (codex h4-fix r1 P2).
  const [onDisk, setOnDisk] = useState<{ of: string; rows: readonly ExportedFile[] } | null>(null);
  const [diskReads, setDiskReads] = useState(0);
  const listsExports = exports.length > 0 && head >= 1 && adapter?.exported !== undefined;
  const diskOf = `${binding.artifactKey}@${head}`;
  useEffect(() => {
    if (!listsExports || adapter?.exported === undefined) { setOnDisk(null); return undefined; }
    let cancelled = false;
    adapter.exported(head).then((rows) => { if (!cancelled) setOnDisk({ of: diskOf, rows }); }, () => { if (!cancelled) setOnDisk(null); });
    return () => { cancelled = true; };
  }, [listsExports, adapter, head, diskReads, diskOf]);
  const linkedFile = line?.kind === 'export' && line.out.ok ? line.out.file : null;
  const filesOnDisk = listsExports && onDisk !== null && onDisk.of === diskOf ? onDisk.rows.filter((x) => x.name !== linkedFile) : [];

  const runAction = async (a: CardAction): Promise<void> => {
    if (a.verb === 'host:export') { setExportOpen((o) => !o); return; }
    // DES-CHAT-ARTIFACTS-001 §6.3: the composer on screen gets the artifact chip, else a chat opens beside it.
    if (a.verb === 'host:ask') { askFrom(fullRef.current); return; }
    const r = await hostRef.current?.action(a.id);
    if (!live.current) return;
    if (r === null || r === undefined) setLine((cur) => statusOver(cur, `${a.label}: no answer from ${editor.title}`));
    else if (r.status !== null) { const text = r.status; setLine((cur) => statusOver(cur, text)); }
  };

  /** Ask about this from the card or from full screen (plugins-complete G24). Full screen covers the page's composer
   *  and the chat window, so: with the run's chat drawer, the drawer opens and its composer (the same key) takes the
   *  chip; with none (a document Made opened on its own), full screen gives way to the card and the chat opens beside
   *  it. Either way the ask runs in an effect once that render has committed, for the binding pressed; a card that
   *  goes away first asks nothing. */
  const askFrom = (inFull: boolean): void => {
    if (!inFull && run?.chatPanel && (binding.source === 'demo' || binding.source === 'walkthrough')) {
      openOptionsRef.current();
      const panel = useHostPanel.getState();
      if (panel.group?.key === group) {
        panel.reveal();
        panel.setTab(CHAT_TAB);
        return;
      }
    }
    if (!inFull) {
      if (run?.askArtifact !== undefined) run.askArtifact(binding);
      else void askAbout(binding);
      return;
    }
    if (run?.renderChat !== undefined) useHostChrome.getState().setChatOpen(true);
    else leaveFull();
    setPendingAsk(binding);
  };
  const askArtifact = run?.askArtifact;
  useEffect(() => {
    if (pendingAsk === null) return;
    setPendingAsk(null);
    if (askArtifact !== undefined) askArtifact(pendingAsk);
    else void askAbout(pendingAsk);
  }, [pendingAsk, askArtifact]);

  const hostTabs = adapter === null ? [] : hostTabsFor(adapter);
  const hasOptions = (decl?.options?.tabs.length ?? 0) > 0 || hostTabs.length > 0;
  const hasFull = decl?.full != null;
  const interactive = decl?.card.interactive === true && protocol >= 2;
  const aspect = decl?.card.aspect ?? '16:9';
  const pills = adapter?.pills?.(binding.attempt) ?? [];
  const pillWhy = pills.find((p) => p.why !== undefined)?.why;
  const actions = decl?.card.actions ?? [];
  const gate = run?.gateActions?.(binding) ?? null;
  const docked = useOptionsOverFull((s) => full && optionsOpen && s.group === group);
  const folded = useHostPanel(state => state.folded);
  const dockReady = hasOptions && ready && lensVersion === null;
  const inChat = run?.chatPanel === true;
  // Open once per expanded placement. Closing a pane must stick through adapter
  // refresh, header changes and subsequent renders. The frame is never reparented.
  useLayoutEffect(() => {
    if (!full || !dockReady) return;
    const before = useHostPanel.getState();
    if (before.group?.key !== group) {
      openOptionsRef.current();
      if (useHostPanel.getState().group?.key !== group) return;
    }
    before.setFolded(false);
    if (inChat) before.setTab(CHAT_TAB);
    setOptionsOverFull(group);
    setOffer(null);
    return () => {
      const now = useHostPanel.getState();
      if (useOptionsOverFull.getState().group === group) setOptionsOverFull(null);
      if (now.group !== null && now.group.key !== group) return;
      // An ordinary entry should not leave options or a mobile sheet over the chat.
      if (now.group?.key === group && before.group?.key !== group) now.closeGroup();
      if (before.group?.key === group && now.group?.key === group) now.setTab(before.tab);
      now.setOverlay(before.overlay);
      now.setFolded(before.folded);
    };
  }, [full, dockReady, group, inChat]);
  const returning = useRef(false);
  useLayoutEffect(() => {
    if (!full && returning.current) {
      const card = sectionRef.current;
      queueMicrotask(() => {
        if (card?.isConnected && useHostChrome.getState().full === null) {
          card.querySelector<HTMLButtonElement>('[data-testid="plugin-card-full"], [data-testid="plugin-card-catch"]')?.focus({ preventScroll: true });
        }
      });
    }
    returning.current = full;
  }, [full]);
  const onExit = leaveFull;
  /** Esc in full screen with this card's options open over it closes those options first, and the focus goes back to
   *  the full screen's Options (G24). */
  const onEscape = useCallback((): void => {
    if (useHostPanel.getState().group?.key !== group || useOptionsOverFull.getState().group !== group) { leaveFull(); return; }
    useHostPanel.getState().closeGroup();
    queueMicrotask(focusFullOptions);
  }, [group, leaveFull]);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  // A paired set of manifest actions is also usable on very narrow cards.
  // Keep third-party actions reachable even if they share these identifiers.
  const paired = ['prev', 'next'].every(id => actions.some(a => a.id === id && a.verb === 'plugin'));
  const stepAction = (a: CardAction): boolean => paired && a.verb === 'plugin' && (a.id === 'prev' || a.id === 'next');
  const ownTimeline = editor.first_party && (editor.id === 'wicked-deck' || editor.id === 'wicked-video');
  const visibleActions = actions.filter(a => {
    if (!full) return true;
    if (inChat && dockReady && a.verb === 'host:ask') return false;
    return !(ownTimeline && stepAction(a));
  });
  const actionRow = useRef<HTMLElement>(null);
  const [rowWidth, setRowWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = actionRow.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const measure = (): void => { if (el.clientWidth > 0) setRowWidth(el.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [full]);
  const cardNav = (a: CardAction): boolean => !full && stepAction(a);
  // The inline card is often nested several levels inside a conversation. Size to
  // its own row, with one compact menu for the actions that cannot fit.
  const widthNeeded = visibleActions.reduce((width, a) => width + (cardNav(a) ? 38 : 42 + a.label.length * 9), 220);
  const compact = !full && rowWidth !== null && rowWidth < widthNeeded;
  const keep = (a: CardAction): boolean => !compact || cardNav(a)
    || (visibleActions.find(v => v.primary) === a && (rowWidth ?? 0) > 320 && a.label.length <= 18);
  const more: MenuItem[] = [];
  for (const action of visibleActions.filter(a => !keep(a))) {
    if (action.verb === 'host:export' && exports.length > 0 && head > 0 && !lensShown) {
      for (const format of exports) more.push({
        id: action.id + '-' + format.format, label: 'Export ' + format.label, onSelect: () => { void exportAs(format.format); },
      });
    } else more.push({
      id: action.id, label: action.label, onSelect: () => { void runAction(action); },
      ...(action.verb === 'host:export' ? { disabled: 'Export is unavailable for this version.' } : {}),
    });
  }
  const actionButtons = (
    <>
      {visibleActions.filter(keep).map((a) => (
        <span key={a.id} className="wk-pcard-action-wrap"
          // Esc with the Export menu open closes the menu, not what the card sits in (the Made list's close), and
          // gives Export its focus back (codex h4-fix r1 P2).
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || a.verb !== 'host:export' || !exportOpen) return;
            e.preventDefault();
            setExportOpen(false);
            (e.currentTarget.querySelector('[data-verb="host:export"]') as HTMLButtonElement | null)?.focus();
          }}>
          <button type="button" data-testid="plugin-card-action" data-action={a.id} data-verb={a.verb} aria-label={cardNav(a) || a.verb === 'host:export' ? a.label : undefined}
            aria-haspopup={a.verb === 'host:export' ? 'menu' : undefined}
            aria-expanded={a.verb === 'host:export' ? exportOpen : undefined}
            data-card-nav={cardNav(a) ? a.id : undefined}
            // Under the full screen's version lens an older version is on screen: Export makes the head, so it waits.
            disabled={a.verb === 'host:export' && (exports.length === 0 || head < 1 || lensShown)}
            title={cardNav(a) ? a.label : a.verb === 'host:export' && lensShown ? `Export makes version ${head}; go back to it to export` : undefined}
            className={a.primary ? 'wk-host-btn wk-host-btn--primary' : 'wk-host-btn'} onClick={() => void runAction(a)}>
            {cardNav(a) ? (a.id === 'prev' ? <ChevronLeft size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />)
              : a.verb === 'host:export'
                ? <><Download aria-hidden size={16} className="wk-card-export-icon" /><span className="wk-card-export-label">{a.label} ▾</span></>
                : a.label}
          </button>
          {a.verb === 'host:export' && exportOpen && !lensShown && (
            <span role="menu" aria-label="Export as" data-testid="artifact-export-menu" className="wk-artifact-menu">
              {exports.map((x) => (
                <button key={x.format} type="button" role="menuitem" data-testid="artifact-export-format" data-format={x.format} onClick={() => void exportAs(x.format)} className="wk-artifact-menu-item">{x.label}</button>
              ))}
            </span>
          )}
        </span>
      ))}
    </>
  );
  const optionsButton = hasOptions && (
    <button type="button" data-testid="plugin-card-options" aria-pressed={full ? docked && !folded : optionsOpen && !folded} className="wk-host-btn"
      aria-label={full ? (docked && !folded ? 'Collapse editor panel' : 'Show editor panel') : 'Options'}
      title={full ? (docked && !folded ? 'Collapse editor panel' : 'Show editor panel') : 'Options'}
      onClick={full && docked && !folded ? () => useHostPanel.getState().setFolded(true) : pressOptions} disabled={decl === null}>
      <PanelRight size={17} aria-hidden />{!full && !compact && <span>Options</span>}
    </button>
  );

  const frameStyle: React.CSSProperties = full ? {} : aspect === 'auto' ? { height: `${height ?? 240}px` } : { aspectRatio: aspect === '4:3' ? '4 / 3' : '16 / 9' };

  return (
    <section
      ref={sectionRef}
      data-testid="plugin-card"
      data-editor={editor.id}
      data-docked={docked && !presenting ? 'true' : undefined}
      data-rail-collapsed={docked && folded ? 'true' : undefined}
      data-protocol={protocol}
      data-surface={full ? 'full' : 'card'}
      data-artifact={binding.artifactKey}
      aria-label={`${editor.title}: ${title}`}
      className={`wk-pcard${full ? ' wk-pcard--full' : ''}${optionsOpen ? ' wk-pcard--options' : ''}`}
    >
      {!full && binding.producedBy != null && binding.producedBy !== '' && (
        <p className="wk-pcard-who" data-testid="plugin-card-who">{binding.producedBy}</p>
      )}
      {!full && (
        <header className="wk-pcard-head">
          <span className="wk-card-tag" data-testid="plugin-card-tag">{editor.title}</span>
          <span className="wk-pcard-title">{title}</span>
          {pills.map((p) => <span key={p.id} data-testid="plugin-card-pill" data-tone={p.tone} className={`wk-pill wk-pill--${p.tone}`}>{p.text}</span>)}
        </header>
      )}
      {!full && pillWhy !== undefined && <p data-testid="plugin-card-pill-why" className="wk-host-note wk-pcard-why">{pillWhy}</p>}
      <FullShell
        open={full}
        tag={editor.title}
        title={title}
        phase={run?.phase ?? null}
        presenting={presenting}
        modes={decl?.full?.modes ?? null}
        mode={mode}
        onMode={(m) => void chooseMode(m)}
        gateActions={gate}
        actions={full ? <>{actionButtons}{optionsButton}</> : null}
        chat={run?.renderChat?.()}
        // studio#1140: the drawer says how this video changes. Where crew draws cut cards (chatArtifacts.cut), a cut
        // changes from this chat, one approved card at a time; on an older crew it changes by hand in Options (the seat
        // is told the same by crew). A run's recording changes only through its gate verbs.
        chatNote={binding.source === 'demo' ? <p className="wk-host-note wk-full-drawer-note" data-testid="host-video-chat-note">{binding.docId !== undefined && binding.docId !== '' ? (chatCut ? VIDEO_CHAT_NOTE_CHANGE : VIDEO_CHAT_NOTE_CUT) : VIDEO_CHAT_NOTE_RECORDING}</p> : undefined}
        onExit={onExit}
        onEscape={onEscape}
      >
        <div className="wk-pcard-frame" data-testid="plugin-card-frame" data-interactive={interactive ? 'true' : 'false'} style={frameStyle}>
          {/* Under the read-only lens the live editor is inert: no Tab or typing reaches it (codex h2-r19 P2). */}
          <div ref={frameBox} key={mountKey} className="wk-plugin-frame-box" {...(full && lensVersion !== null ? { inert: '' as unknown as boolean, 'aria-hidden': true } : {})} />
          {/* A version lens from the address (`?v=N`): read-only, over the live frame, which stays mounted. */}
          {full && lensVersion !== null && binding.docId !== undefined && binding.docId !== '' && (
            <div className="wk-pcard-lens">
              <VersionLens verify projectId={binding.projectId} docId={binding.docId} version={lensVersion} onBack={() => { leaveFull(); }} />
            </div>
          )}
          {!interactive && !full && torn === null && (
            // The v1 hit layer (and `interactive:false`): a click is the host's — it opens, never reaches the frame.
            <button type="button" data-testid="plugin-card-catch" aria-label={`Open ${title}`} className="wk-artifact-catch"
              onClick={() => { if (hasFull) enterFull(binding.artifactKey); else if (hasOptions) pressOptionsRef.current(); }} />
          )}
          {torn !== null && (
            <p data-testid="plugin-torn" className="wk-host-note">
              This part didn’t start · {torn} · <button type="button" data-testid="plugin-reload" onClick={() => setMountKey((k) => k + 1)} className="wk-since-toggle">Reload it</button>
            </p>
          )}
        </div>
      </FullShell>
      {line !== null && !presenting && (
        <p data-testid="page-line" data-kind={line.kind} className={`wk-artifact-line${line.kind === 'not-undone' || line.kind === 'failed' || (line.kind === 'export' && !line.out.ok) ? ' wk-artifact-line--bad' : ''}`}>
          {line.kind === 'edited' && (
            <>
              {editor.first_party ? editedLine(line.version, line.what, line.verb) : `${editor.title} ${line.verb} ${line.what} — version ${line.version}.`}{' '}
              <button type="button" data-testid="page-undo" disabled={busy} onClick={() => void undo()} className="wk-since-toggle">Undo</button>
              {line.status !== undefined && line.status !== '' && <span data-testid="page-line-status"> · {line.status}</span>}
            </>
          )}
          {line.kind === 'undone' && undoneLine(line.version, undoSubject(binding))}
          {line.kind === 'not-undone' && notUndoneLine(line.head, undoSubject(binding))}
          {(line.kind === 'working' || line.kind === 'failed' || line.kind === 'status') && line.text}
          {line.kind === 'drafted' && <>Suggested by {line.editor}: {line.text}</>}
          {line.kind === 'export' && <>{line.out.text}{line.out.ok && <> <a data-testid="artifact-export-download" href={line.out.href} download={line.out.file} onClick={authedDownloadClick(line.out.href, line.out.file)} className="wk-since-toggle">Download</a></>}</>}
        </p>
      )}
      {line?.kind === 'export' && line.out.ok && line.out.missing !== undefined && !presenting && (
        <ExportMissing missing={line.out.missing} again={line.again} />
      )}
      {doc !== null && !presenting && adapter?.versionList !== undefined && <SideVersionNote list={adapter.versionList()} head={head} onOpen={(v) => askVersion(doc, v)} />}
      {!full && filesOnDisk.length > 0 && (
        <p data-testid="artifact-exports" className="wk-artifact-line">
          Exported version {head}:{' '}
          {filesOnDisk.map((x, i) => (
            <span key={x.name}>
              {i > 0 && ' · '}
              <a data-testid="artifact-export-file" data-format={x.format} href={x.href} download={x.name} onClick={authedDownloadClick(x.href, x.name)} className="wk-since-toggle">{x.label}</a>
            </span>
          ))}
        </p>
      )}
      {offer !== null && !full && (
        <p data-testid="plugin-card-offer" className="wk-artifact-line">
          {editor.title} asks to open {offer === 'full' ? 'full screen' : 'its options'}.{' '}
          <button type="button" data-testid="plugin-card-offer-accept" className="wk-host-btn wk-host-btn--primary"
            onClick={() => { setOffer(null); if (offer === 'full') enterFull(binding.artifactKey); else pressOptionsRef.current(); }}>{offer === 'full' ? 'Open full screen' : 'Open options'}</button>{' '}
          <button type="button" className="wk-since-toggle" onClick={() => setOffer(null)}>Not now</button>
        </p>
      )}
      {exportOffer !== null && exportGranted && (
        <p data-testid="plugin-card-export-offer" className="wk-artifact-line">
          {editor.title} asks to export this as {exportOffer.label}.{' '}
          <button type="button" data-testid="plugin-card-export-offer-accept" className="wk-host-btn wk-host-btn--primary" disabled={head < 1 || lensShown}
            onClick={() => { const f = exportOffer.format; setExportOffer(null); void exportAs(f); }}>Make the {exportOffer.label}</button>{' '}
          <button type="button" className="wk-since-toggle" onClick={() => setExportOffer(null)}>Not now</button>
        </p>
      )}
      {torn === null && note !== null && <p data-testid="plugin-card-note" className="wk-host-note">{note}</p>}
      {!full && advisory !== undefined && advisory.length > 0 && (
        // plugins-complete G25: the plugin's own notes, said to be its own and advisory — not a review, not a check.
        <details data-testid="plugin-card-advisory" className="wk-host-note wk-pcard-advisory">
          <summary>{editor.title}’s own notes ({advisory.length}) · advisory, not a review</summary>
          <ul>{advisory.map((n, i) => <li key={`${n.id}:${i}`} data-testid="plugin-card-advisory-note">{n.text}</li>)}</ul>
        </details>
      )}
      {!full && gate}
      {!full && (
        <footer className="wk-pcard-foot" ref={actionRow} data-compact={compact ? 'true' : undefined}>
          {actionButtons}
          <span className="wk-pcard-gap" />
          {more.length > 0 && <OverflowMenu label={editor.title + ' actions'} items={more} />}
          {optionsButton}
          {hasFull && (
            <button type="button" data-testid="plugin-card-full" className="wk-host-btn wk-card-expand" aria-label="Open editor" title="Open editor" onClick={() => enterFull(binding.artifactKey)}>
              <Expand size={16} aria-hidden />{(rowWidth === null || rowWidth >= 310) && <span>Open editor</span>}
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
