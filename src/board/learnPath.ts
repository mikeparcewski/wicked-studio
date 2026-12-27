import { LEARN_PATH } from './navModel.js';

/** Learn's tabs, in the order the page shows them. */
export type LearnTabId = 'style' | 'rules' | 'personality' | 'brand' | 'capture';

/** The Learn address for a tab (and, for Personality, a project's override). */
export function learnPath(tab: LearnTabId = 'style', project?: string | null): string {
  const q = new URLSearchParams();
  if (tab !== 'style') q.set('tab', tab);
  if (project !== undefined && project !== null && project !== '') q.set('project', project);
  const s = q.toString();
  return s === '' ? LEARN_PATH : `${LEARN_PATH}?${s}`;
}
