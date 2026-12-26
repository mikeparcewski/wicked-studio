import { parseArtifactRef } from '../api/chatArtifacts-wire.js';
import type { ComposerSend } from '../components/session/Composer.js';
import { artifactContext, inViewFor, shownForRef } from '../store/artifactInView.js';
import { useCapabilities } from '../store/capabilities.js';
import { openChat, openChatFlow } from '../store/chatFlow.js';
import { addAboutChip, chipsOf, useComposerChips } from '../store/composerChips.js';
import { useSessionDrafts } from '../store/sessionDrafts.js';
import type { QuestionChip } from './aboutChips.js';
import { questionOf } from './artifactQuestion.js';
import { chatComposerKey } from './sessionModel.js';

export { conversationPath } from './sessionModel.js';

/** The sidebar, phone, palette, project and typing shortcuts all start an unsent conversation. */
export function seedNewChat(projectId: string | null, seedText = ''): void {
  openChatFlow({ projectId, seedText });
}

/** The artifact a job page's message is about, at the version shown there once its edits have settled. */
async function questionOfSend(artifact: NonNullable<ComposerSend['artifact']>): Promise<QuestionChip | null> {
  const doc = parseArtifactRef(artifact.ref);
  if (doc === null || !useCapabilities.getState().chatContext) return null;
  const shown = inViewFor(artifact.composerKey);
  const label = shown?.ref === artifact.ref && shown.title.trim() !== '' ? shown.title.trim() : doc.docId;
  const picked = await artifactContext(artifact.ref, artifact.anchors, shownForRef(artifact.ref, artifact.composerKey), undefined, artifact.composerKey);
  // What the person selected goes along as checked at that version. With no version the chat keeps the words unsent and says so.
  const anchors = picked === null ? artifact.anchors : picked.anchors ?? [];
  return {
    kind: 'artifact', key: 'art:' + artifact.ref, ref: artifact.ref, label,
    origin: { projectId: doc.projectId === 'default' ? null : doc.projectId, version: picked?.version ?? null, ...(anchors.length > 0 ? { anchors } : {}) },
  };
}

/**
 * A message typed on a job's page goes to the chat. Into an open conversation the words are put in its composer, after
 * anything already typed there, and the person sends them. Otherwise a new conversation opens with the page's project,
 * repositories, helper and job, and sends this one message, as the person already pressed Send.
 */
export function handToChat(text: string, opts: ComposerSend & { jobId?: string } = {}): void {
  if (opts.artifact === undefined) { deliver(text, opts, null); return; }
  void questionOfSend(opts.artifact).then((chip) => deliver(text, opts, chip), () => deliver(text, opts, null));
}

function deliver(text: string, opts: ComposerSend & { jobId?: string }, chip: QuestionChip | null): void {
  if (opts.chatId !== undefined && opts.fresh !== true) {
    const key = chatComposerKey(opts.chatId);
    const { drafts, setDraft } = useSessionDrafts.getState();
    const typed = drafts[key] ?? '';
    setDraft(key, typed.trim() === '' ? text : typed.trimEnd() + '\n\n' + text);
    const held = questionOf(chipsOf(useComposerChips.getState(), key));
    // Another document already attached there stays. A newer pick in the same document replaces the older one.
    if (chip !== null && (held === null || held.key === chip.key)) addAboutChip(key, chip);
    openChat(opts.chatId);
    return;
  }
  const projectId = opts.projectId ?? chip?.origin.projectId ?? null;
  openChatFlow({
    projectId, seedText: text, send: true,
    ...(opts.repos !== undefined ? { repos: opts.repos.map((r) => r.id) } : {}),
    ...(opts.primary !== undefined ? { primary: opts.primary } : {}),
    ...(opts.jobId !== undefined ? { jobs: [opts.jobId] } : {}),
    ...(chip !== null ? { question: chip } : {}),
  });
}
