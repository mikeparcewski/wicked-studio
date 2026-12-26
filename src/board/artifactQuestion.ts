import { parseArtifactRef, type ChatArtifactContext } from '../api/chatArtifacts-wire.js';
import { getVersions } from '../api/interactive.js';
import type { ChatScope } from '../api/types.js';
import { addAboutChip, chipsOf, removeAboutChip, useComposerChips } from '../store/composerChips.js';
import type { AboutChip, QuestionChip } from './aboutChips.js';

export function questionOf(chips: readonly AboutChip[]): QuestionChip | null {
  return chips.find((chip): chip is QuestionChip =>
    (chip.kind === 'artifact' || chip.kind === 'about') && chip.origin !== undefined) ?? null;
}

/** If a version had to be read, make it visible and keep it fixed through a failed send. */
export function pinQuestion(key: string, chip: QuestionChip, context: ChatArtifactContext | null): QuestionChip {
  if (questionOf(chipsOf(useComposerChips.getState(), key)) !== chip) {
    throw new Error('The attachment changed. Check your question before sending again.');
  }
  if (!context || chip.origin.version !== null) return chip;
  const pinned = { ...chip, origin: { ...chip.origin, version: context.version } };
  addAboutChip(key, pinned);
  return pinned;
}

/** A failed send keeps the attachment on the new conversation. Never spend a newer pick. */
export function moveQuestion(from: string, chip: QuestionChip, to?: string): void {
  if (to === from || questionOf(chipsOf(useComposerChips.getState(), from)) !== chip) return;
  if (to !== undefined) addAboutChip(to, chip);
  removeAboutChip(from, chip.key);
}

const projectOf = (id?: string | null) => !id || id === 'default' ? null : id;
const wrongProject = 'This attachment belongs to another project. Return to its project or remove it before sending.';

/** Recheck the actual recipient after opening a chat or changing helpers. */
export function verifyQuestionScope(chip: QuestionChip, scope: ChatScope | null | undefined): void {
  if (scope == null) throw new Error('Could not confirm the conversation’s project. Your question is still here.');
  if (projectOf(scope.projectId) !== chip.origin.projectId) throw new Error(wrongProject);
}

/** A displayed version is authoritative, including zero. Only a document that had no
 * version at all may use its saved head. Do not borrow a different editor's current view. */
export async function questionContext(chip: QuestionChip, project: string, available: boolean): Promise<ChatArtifactContext | null> {
  if (projectOf(project) !== chip.origin.projectId) throw new Error(wrongProject);
  if (chip.kind === 'about') return null;
  // A part belongs to the version it was picked in. Without that version it could name another part, so nothing is sent.
  const anchors = chip.origin.anchors ?? [];
  if (anchors.length > 0 && chip.origin.version === null) {
    throw new Error('Could not confirm the part you selected. Select it again, or remove the attachment before sending.');
  }
  if (!available) throw new Error('This service can’t read the attachment. Remove it to send the question alone.');
  const doc = parseArtifactRef(chip.ref);
  if (!doc || projectOf(doc.projectId) !== chip.origin.projectId) throw new Error(wrongProject);
  const version = chip.origin.version ?? (await getVersions(doc.projectId, doc.docId).catch(() => null))?.head;
  if (version == null || !Number.isSafeInteger(version) || version < 0) {
    throw new Error('Could not confirm the document version. Reopen it or remove the attachment before sending.');
  }
  return { ref: chip.ref, version, ...(anchors.length > 0 ? { anchors: [...anchors] } : {}) };
}
