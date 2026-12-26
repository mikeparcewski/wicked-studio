import { sharedChangeOf, sharedKinds } from '../api/shared-wire.js';
import type { CoreEvent } from '../api/types.js';
import { useDecisionsStore } from '../store/decisions.js';
import { useNeedsSources } from '../store/needsSources.js';
import { useProjectsStore } from '../store/projects.js';
import { useSharedRefresh } from './useSharedRefresh.js';

/** Campaign frames that change the campaign list (its nodes' live status is folded from the frames themselves). */
const CAMPAIGN_LIST: ReadonlySet<string> = new Set(['campaignLaunched', 'campaignPaused', 'campaignCompleted', 'campaignFailed', 'campaignCancelled']);

/** Does this frame change a run the list serves? An archive, a delivery recorded after the run ended, a move to a project. */
export function changesRunList(event: CoreEvent): boolean {
  const f = sharedChangeOf(event);
  return f !== null && (f.kind === 'run' || (f.kind === 'member' && f.member?.kind === 'crew.run'));
}

/**
 * The app-wide stores many pages read from (projects, the review queue behind Needs you, campaigns), kept up to date
 * with the team. Mounted once, by App. A page's own list reads itself (`useSharedRefresh` beside it).
 */
export function useSharedStores(): void {
  useSharedRefresh(sharedKinds('project'), () => useProjectsStore.getState().refresh(), { retry: true });
  useSharedRefresh((e) => sharedKinds('proposal')(e) || e.type === 'decisionChanged', async () => { await useNeedsSources.getState().readProposals(); }, { retry: true });
  // Decisions fold their own frames (store/decisions.ts); the frames missed while disconnected are read here.
  useSharedRefresh(() => false, () => useDecisionsStore.getState().readRecent());
  useSharedRefresh((e) => CAMPAIGN_LIST.has(e.type), () => useNeedsSources.getState().refresh('campaigns'), { retry: true });
}
