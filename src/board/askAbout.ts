import { api } from '../api/client.js';
import { artifactRefOf } from '../api/chatArtifacts-wire.js';
import type { QuestionChip } from './aboutChips.js';
import { composerOnScreen, focusComposer } from '../components/editorHost/composerBridge.js';
import type { ArtifactBinding } from '../editors/hostApi.js';
import { useGroupShown } from '../editors/hostApi.js';
import { artifactContext, inViewByKey } from '../store/artifactInView.js';
import { useCapabilities } from '../store/capabilities.js';
import { openArtifactQuestion } from '../store/chatFlow.js';
import { addAboutChip } from '../store/composerChips.js';
import { useLiveChatsStore } from '../store/liveChats.js';

/**
 * "ASK ABOUT THIS" WORKS EVERYWHERE (DES-CHAT-ARTIFACTS-001 §6.3, slice A1). It used to focus a composer by key, and
 * Made has none, so the press did nothing. Now:
 *  1. a composer with the binding's key on screen gets the artifact chip and the focus;
 *  2. else the chat the document was made in (its draft run's `chat_id`), if that chat is still open, comes back with
 *     the artifact;
 *  3. else a new chat opens beside it, in the document's project, with the artifact chip. An Unfiled document opens a
 *     chat in no project whose repositories crew seeds from the document's binding (`POST /chats {seedFromArtifact}`).
 */

export type AskAboutRoute =
  | { to: 'composer'; composerKey: string }
  | { to: 'chat'; chatId: string }
  | { to: 'new'; projectId: string | null; seed: boolean };

/** Where an Ask about this goes (pure). */
export function askAboutRoute(input: {
  composerKey: string;
  projectId: string;
  composerOnScreen: boolean;
  /** The chat the document was made in, when its draft run says. */
  madeInChat: string | null;
  chatLive: (chatId: string) => boolean;
  /** The daemon takes `seedFromArtifact` (`capabilities.chatArtifacts.context`). */
  seedable: boolean;
}): AskAboutRoute {
  if (input.composerOnScreen) return { to: 'composer', composerKey: input.composerKey };
  if (input.madeInChat !== null && input.chatLive(input.madeInChat)) return { to: 'chat', chatId: input.madeInChat };
  const unfiled = input.projectId === '' || input.projectId === 'default';
  return { to: 'new', projectId: unfiled ? null : input.projectId, seed: unfiled && input.seedable };
}

const unfiled = (projectId: string | null | undefined): boolean => projectId === undefined || projectId === null || projectId === '' || projectId === 'default';

/** Verify both the live chat and its project before carrying a subject to it. */
async function chatLiveNow(chatId: string, projectId: string): Promise<boolean> {
  if (useLiveChatsStore.getState().retired.has(chatId)) return false;
  try {
    const detail = await api.getChat(chatId);
    if (!detail.seats.length || useLiveChatsStore.getState().retired.has(chatId)) return false;
    // A matching run record alone cannot authorize a handoff. Check the actual
    // open conversation, including after a restart that lost its read scope.
    return detail.chatId === chatId && detail.scope != null &&
      (unfiled(projectId) ? unfiled(detail.scope.projectId) : detail.scope.projectId === projectId);
  } catch {
    return false;
  }
}

/** The open chat a document was made in: of the runs that answered it in its own mount, the newest whose chat is
 *  still open. `null` when none is (or the doc↔run index cannot be read). */
async function madeInChatOf(docId: string, projectId: string): Promise<string | null> {
  let runs;
  try {
    ({ runs } = await api.listRunsForDoc(docId));
  } catch {
    return null;
  }
  const chats = runs
    .filter((v) => {
      const s = v.session as { chat_id?: string | null; project_id?: string | null };
      return typeof s.chat_id === 'string' && s.chat_id !== '' && (unfiled(s.project_id) ? unfiled(projectId) : s.project_id === projectId);
    })
    .sort((a, b) => Number((b.session as { created_at?: number }).created_at ?? 0) - Number((a.session as { created_at?: number }).created_at ?? 0))
    .map((v) => (v.session as { chat_id: string }).chat_id);
  for (const id of [...new Set(chats)]) if (/^[A-Za-z0-9._:-]{1,128}$/u.test(id) && await chatLiveNow(id, projectId)) return id;
  return null;
}

/** The version this placement shows, for a chat opened after its card has gone: its own registration, else the
 *  version its group last read. */
function shownVersion(b: ArtifactBinding): number | null {
  const placed = inViewByKey(b.artifactKey);
  if (placed !== null) return placed.ref === artifactRefOf(b.projectId, b.docId) && placed.composerKey === b.composerKey ? placed.shown() : null;
  const groups = useGroupShown.getState().shown;
  const own = Object.entries(groups).find(([k]) => k.endsWith(`::${b.artifactKey}`));
  return own?.[1] ?? null;
}

/** Each press supersedes the one before: a slower lookup for an earlier press changes nothing. */
let pressSeq = 0;

async function questionFrom(b: ArtifactBinding, ref: string | null, version: number | null): Promise<QuestionChip> {
  const projectId = unfiled(b.projectId) ? null : b.projectId;
  const label = b.title.trim() || ref || 'this work';
  if (ref === null || !useCapabilities.getState().chatContext) {
    return { kind: 'about', key: 'art:' + b.artifactKey, label, origin: { projectId, version: null } };
  }
  const picked = await artifactContext(ref, [], version, undefined, b.composerKey, b.artifactKey);
  return { kind: 'artifact', key: 'art:' + ref, ref, label, origin: { projectId, version: picked?.version ?? null } };
}

/** Ask about this artifact (the card's `host:ask`). */
export async function askAbout(b: ArtifactBinding): Promise<void> {
  const press = ++pressSeq;
  const source = window.location.href;
  const ref = b.source === 'interactive-doc' ? artifactRefOf(b.projectId, b.docId) : null;
  // What is on screen at the press, before anything awaits.
  const version = shownVersion(b);
  const onScreen = composerOnScreen(b.composerKey);
  if (onScreen) {
    // The version is read first: an edit still on its way to this artifact is part of what the person asks about.
    const chip = await questionFrom(b, ref, version);
    if (press !== pressSeq || source !== window.location.href || !composerOnScreen(b.composerKey)) return;
    addAboutChip(b.composerKey, chip);
    focusComposer(b.composerKey);
    return;
  }
  // Whether the daemon takes `seedFromArtifact` decides the new chat's scope: known before deciding.
  if (!useCapabilities.getState().loaded) await useCapabilities.getState().load().catch(() => undefined);
  const [madeIn, chip] = await Promise.all([
    ref !== null && b.docId !== undefined ? madeInChatOf(b.docId, b.projectId) : null,
    questionFrom(b, ref, version),
  ]);
  if (press !== pressSeq || source !== window.location.href) return;
  const route = askAboutRoute({
    composerKey: b.composerKey,
    projectId: b.projectId,
    composerOnScreen: false,
    madeInChat: madeIn,
    chatLive: () => madeIn !== null,
    seedable: useCapabilities.getState().chatContext,
  });
  if (route.to === 'composer') return;
  openArtifactQuestion(route.to === 'chat' ? route.chatId : null, chip);
}
