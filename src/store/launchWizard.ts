import { create } from 'zustand';
import type { ConfirmMode } from '../components/ContextPopover.js';
import { openChatFlow } from './chatFlow.js';
import { commandsOnNow } from './catalogV2.js';
import { useCapabilities } from './capabilities.js';
import { pageComposerKey, seedComposer } from './composerSeed.js';
import { startInChat } from './inlineStart.js';
import { chipsOf, useComposerChips } from './composerChips.js';
import { useSessionDrafts } from './sessionDrafts.js';
import { composerPrefsLoading, useComposerPrefsStore } from './composerPrefs.js';

/**
 * THE LAUNCH WIZARD's state (operator 2026-10-11 15:15Z): every way to start a job — a `/workflow`
 * pick in a composer, ⌘K "New job", Learn's "Learn something new", Settings' "Create an editor
 * plugin" — opens the one modal through `openLaunchWizard`. The draft lives here, so closing the
 * modal (Escape, ✕, the scrim) keeps every choice for the next open; only a launch, or naming a
 * different workflow, starts a fresh draft.
 */
export interface LaunchDraft {
  /** The daemon's workflow id; null until picked (the wizard then asks for one first). */
  workflowId: string | null;
  intent: string;
  /** null = not chosen yet (the wizard defaults it from context or a sole repository). */
  repoRef: string | null;
  projectId: string | null;
  /** The project whose page opened it last, also when another one was chosen in the form (studio#1667). */
  openedFor: string | null;
  confirmMode: ConfirmMode;
  deliverOn: boolean;
  reduced: boolean;
  /** The seat that leads the job (the primary agent); null = Random, the engine picks. */
  lead: string | null;
  /** Power mode for this job; null = the Settings default ("Power mode for new jobs"). */
  power: boolean | null;
  skipQe: boolean;
  skipQeReason: string;
  /** The composer that opened it (a chat's composer launches into its chat). */
  composerKey: string | null;
  /** The repository the opening context already names (a session's work), used as the default. */
  contextRepo: string | null;
  /** "Draft epics" (operator 2026-10-12): the requirements chosen to draft from (repo + key + title). */
  requirements: readonly { repoId: string; key: string; title: string }[];
  /** "Demo video" (studio#664): the running app the recorder films, and who the video is for.
   *  What it should show is the draft's `intent`. */
  demoUrl: string;
  demoAudience: string;
  /** "Record in a throwaway copy of Studio": the person's consent that the recording may change things in a copy crew
   *  starts for it (never in their real projects); `demoUrl` is then the start PATH there, `demoScratchRepos` the
   *  repositories (git URLs or folders, one per line) the copy may add. */
  demoScratch: boolean;
  demoScratchRepos: string;
  /** studio#767: the words typed for each OTHER kind of job, by its id. `intent` is the current
   *  kind's; changing kinds parks it here and brings back the new kind's own (empty the first time). */
  intentsByKind: Readonly<Record<string, string>>;
  /** launch-modal: the catalog card picked (two cards may launch one workflow; the shaping step reads
   *  this card's needs and form). null = opened by a workflow id, not from the catalog. */
  catalogEntryId: string | null;
  /** studio#1399: the MCP server workflow also exposes its tools as a REST API (`board/mcpRest.ts`). Off when unset. */
  restApi?: boolean;
}

/** The wizard's own job kind that is not a daemon workflow: drafting epics from a project's
 *  requirements (crew's compose route, `POST /projects/:id/product/compose`). */
export const DRAFT_EPICS_ID = 'draft-epics';

/** The wizard's other own job kind (studio#664, DES-PRESENTATION-EDITOR-001 D-S1): a demo video of a
 *  running app, launched through crew's demo route (`POST /projects/:id/demo`), which mints the run's
 *  demo folder and brief. The `demo` preset itself stays a system preset, hidden from the `/` menu. */
export const DEMO_VIDEO_ID = 'demo-video';

/** New job's first card (operator 2026-10-16): not a job at all — a chat on its own page (the chat flow). */
export const START_CHAT_ID = 'start-chat';

export interface OpenLaunchWizard {
  workflowId?: string | null;
  intent?: string;
  projectId?: string | null;
  composerKey?: string | null;
  contextRepo?: string | null;
  requirements?: readonly { repoId: string; key: string; title: string }[];
  /** The catalog card picked (a box's `/` row names its entry, as New job's own card pick does). */
  catalogEntryId?: string | null;
  /** (studio#1472) A named job that takes the person's words first: the question they answer (see `StartInChat.askWords`). */
  askWords?: string;
}

interface LaunchWizardStore {
  open: boolean;
  draft: LaunchDraft | null;
  openWith: (init: OpenLaunchWizard) => void;
  close: () => void;
  update: (patch: Partial<LaunchDraft>) => void;
  /** After a launch: the draft is spent. */
  finish: () => void;
}

export function freshDraft(init: OpenLaunchWizard): LaunchDraft {
  return {
    workflowId: init.workflowId ?? null,
    intent: init.intent ?? '',
    repoRef: null,
    projectId: init.projectId ?? null,
    openedFor: init.projectId ?? null,
    confirmMode: 'before',
    deliverOn: true,
    reduced: false,
    lead: null,
    power: null,
    skipQe: false,
    skipQeReason: '',
    composerKey: init.composerKey ?? null,
    contextRepo: init.contextRepo ?? null,
    requirements: init.requirements ?? [],
    demoUrl: '',
    demoAudience: '',
    demoScratch: false,
    demoScratchRepos: '',
    intentsByKind: {},
    catalogEntryId: init.catalogEntryId ?? null,
  };
}

/**
 * studio#767: the draft after the operator changes the kind of job. Every kind starts with its own
 * words: Demo video's "What it should show" never prefills Draft epics' instructions. The words
 * typed for the kind being left are kept for it, so changing back finds them. The FIRST pick (no
 * kind yet) keeps what the opener brought — that text was written for this pick.
 */
export function withJobKind(draft: LaunchDraft, id: string): LaunchDraft {
  if (id === draft.workflowId) return draft;
  const prev = draft.workflowId;
  const intentsByKind = prev === null ? draft.intentsByKind : { ...draft.intentsByKind, [prev]: draft.intent };
  // Own keys only (xreview r2): a workflow named `constructor` must not read Object's.
  const intent = prev === null ? draft.intent : (Object.prototype.hasOwnProperty.call(intentsByKind, id) ? intentsByKind[id]! : '');
  // codex r1 (S5): another kind of job starts its own options (nothing carried over).
  // launch-modal (xreview r2): and its own repository choice (a repository picked for one kind is not
  // carried into a kind that may need none, nor a "none" into one that needs one).
  return { ...draft, workflowId: id, intent, intentsByKind, reduced: false, skipQe: false, skipQeReason: '', catalogEntryId: null, repoRef: null, restApi: false };
}

export const useLaunchWizard = create<LaunchWizardStore>((set, get) => ({
  open: false,
  draft: null,
  openWith: (init) => {
    const cur = get().draft;
    const wf = init.workflowId ?? null;
    // Reopening without naming a workflow, or naming the draft's own, resumes the draft (words the
    // caller brings fill an empty intent only). Another workflow starts fresh.
    // codex r1: a draft resumes only for the composer that made it (or a caller naming none).
    const sameOrigin = init.composerKey === undefined || init.composerKey === cur?.composerKey;
    // A Draft-epics open that names its project or its picks starts from them (the requirements page).
    const freshPicks = wf === DRAFT_EPICS_ID && (init.requirements !== undefined || (init.projectId ?? null) !== cur?.projectId);
    // An open that names another project starts fresh, whatever the job (codex on S5: /testing/campaigns
    // ?project=B must not resume a saved test draft for A).
    const otherProject = typeof init.projectId === 'string' && init.projectId !== cur?.projectId && init.projectId !== cur?.openedFor;
    if (cur !== null && sameOrigin && (wf === null || wf === cur.workflowId) && !freshPicks && !otherProject) {
      const intent = cur.intent.trim() === '' && (init.intent ?? '').trim() !== '' ? init.intent ?? '' : cur.intent;
      // A pick of a card (a `/` row) names that card for the resumed draft too; another card for the same
      // workflow starts its own options and repository choice, as New job's own card pick does (codex r1).
      const named = init.catalogEntryId ?? null;
      const card = named === null || named === cur.catalogEntryId ? {}
        : { catalogEntryId: named, reduced: false, skipQe: false, skipQeReason: '', repoRef: null, restApi: false };
      set({ open: true, draft: { ...cur, openedFor: init.projectId ?? cur.openedFor, intent, ...card } });
      return;
    }
    set({ open: true, draft: freshDraft(init) });
  },
  close: () => set({ open: false }),
  update: (patch) => set((s) => (s.draft === null ? s : { draft: { ...s.draft, ...patch } })),
  finish: () => set({ open: false, draft: null }),
}));

/** A plain "New job": no job named and no picks. Only these follow "start in chat"; every opener that
 *  names a job (Learn, an editor plugin, a demo video, Draft epics, a composer's `/workflow-<key>`)
 *  keeps its wizard and its context. The Desk's buttons pass `composerKey: 'desk'`, so the composer key
 *  says nothing about intent and is not part of the rule. */
export function isGenericNewJob(init: OpenLaunchWizard): boolean {
  return (init.workflowId ?? null) === null && init.requirements === undefined;
}

/** Bumped by every open: a New job waiting on the settings read gives way to anything opened since. */
let openGeneration = 0;

export function openLaunchWizard(init: OpenLaunchWizard): void {
  const gen = ++openGeneration;
  // Which New job this daemon gets is its capabilities' to say: a click before they are read waits for them (a failed
  // read is an older daemon: today's flow), never opens the modal a capable daemon no longer has.
  const caps = useCapabilities.getState();
  if (!caps.loaded) {
    void caps.load().catch(() => undefined).then(() => { if (gen === openGeneration) openLaunchWizardNow(init, gen); });
    return;
  }
  openLaunchWizardNow(init, gen);
}

function openLaunchWizardNow(init: OpenLaunchWizard, gen: number): void {
  // DES-CATALOG-002 §8.6 (Lane E2): on a daemon that takes job proposals from a chat and serves the v2 catalog, New
  // job's steps and card grid are gone. A named job starts in a chat (`startInChat`: its proposal, then Start); a plain
  // New job is the `/` command list on this page's composer, or in a new chat. A job with no card on the wire (a saved
  // workflow, an older card) keeps today's form.
  if (commandsOnNow()) {
    if ((init.workflowId ?? null) !== null) {
      void startInChat({
        workflowId: init.workflowId!, words: init.intent ?? '', projectId: init.projectId ?? null, repoRef: init.contextRepo ?? null,
        ...(init.requirements !== undefined ? { requirements: init.requirements } : {}),
        ...(init.askWords !== undefined ? { askWords: init.askWords } : {}),
      }, () => gen === openGeneration).then((ok) => { if (!ok && gen === openGeneration) useLaunchWizard.getState().openWith(init); },
        () => { if (gen === openGeneration) useLaunchWizard.getState().openWith(init); });
      return;
    }
    openCommandList(init);
    return;
  }
  if (!isGenericNewJob(init)) {
    useLaunchWizard.getState().openWith(init);
    return;
  }
  // A click right after the page loads must follow the SAVED choice, not the default the store holds
  // until the settings read lands.
  const loading = composerPrefsLoading();
  if (loading !== null) {
    void loading.then(() => { if (gen === openGeneration) openGenericNewJob(init); });
    return;
  }
  openGenericNewJob(init);
}

function openGenericNewJob(init: OpenLaunchWizard): void {
  // "Start in chat" saved: New job is a new chat on its own page (the chat flow), not the Ask dock.
  if (useComposerPrefsStore.getState().prefs.startInChat) {
    openChatFlow({ projectId: init.projectId ?? null, seedText: init.intent ?? '' });
    return;
  }
  useLaunchWizard.getState().openWith(init);
}

/**
 * A plain New job on a capable daemon: words brought along wait in a new chat's composer (Enter sends them; the chat
 * proposes the job), and with none the `/` command list opens on the composer on screen, else in a new chat.
 * Nothing is sent.
 */
function openCommandList(init: OpenLaunchWizard): void {
  const intent = (init.intent ?? '').trim();
  if (intent !== '') {
    openChatFlow({ projectId: init.projectId ?? null, seedText: init.intent ?? '' });
    return;
  }
  // The composer on screen takes the list only when it is the one the opener names and it holds nothing yet (codex r1:
  // another project's New job, or a draft already on the box, gets a new chat instead of overwriting it).
  const here = typeof document === 'undefined' ? null : pageComposerKey();
  const empty = here !== null && chipsOf(useComposerChips.getState(), here).length === 0 && (useSessionDrafts.getState().drafts[here] ?? '').trim() === '';
  if (here !== null && here === init.composerKey && empty) {
    seedComposer(here, '/');
    return;
  }
  const chatId = openChatFlow({ projectId: init.projectId ?? null });
  seedComposer(chatId, '/');
}

/** Test hook. */
export function resetLaunchWizard(): void {
  useLaunchWizard.setState({ open: false, draft: null });
}
