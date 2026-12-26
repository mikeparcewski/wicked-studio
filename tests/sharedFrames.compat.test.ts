import { beforeAll, describe, expect, it } from 'vitest';
import type { CoreEvent } from '../src/api/types.js';

/**
 * A crew that announces shared changes, and a studio store that does not know the notice: each of App's folds takes the
 * new frames without an error and without changing what it holds. (It names no module the notice brought with it, so the
 * same file also runs on an older studio's source.)
 */
const NEW_FRAMES = [
  ...['run', 'project', 'member', 'schedule', 'learn_schedule', 'rule', 'app', 'proposal', 'memory', 'knowledge', 'a-kind-of-tomorrow']
    .map((kind) => ({ type: 'sharedChanged', kind, id: 'x', run_id: 'r1', project_id: 'p1', member: { kind: 'crew.run', ref: 'r1' } })),
  { type: 'decisionChanged', id: 'never-seen', state: 'recorded', project_id: 'p1' },
] as unknown as CoreEvent[];

type Fold = { getState: () => { ingest: (e: never) => void } };
const folds: Record<string, Fold> = {};
beforeAll(async () => {
  const load = async (name: string, key: string, mod: Promise<Record<string, unknown>>): Promise<void> => { folds[name] = (await mod)[key] as Fold; };
  await Promise.all([
    load('gates', 'useGateStore', import('../src/store/gates.js')), load('campaigns', 'useCampaignsStore', import('../src/store/campaigns.js')),
    load('annotations', 'useAnnotationStore', import('../src/store/annotations.js')), load('elicitations', 'useElicitationStore', import('../src/store/elicitations.js')),
    load('notifications', 'useNotificationStore', import('../src/store/notifications.js')), load('runtime', 'useRuntimeStore', import('../src/store/runtime.js')),
    load('runEvents', 'useRunEventStore', import('../src/store/events.js')),
    load('docThread', 'useDocThreadStore', import('../src/store/docThread.js')), load('liveChats', 'useLiveChatsStore', import('../src/store/liveChats.js')),
    load('stalls', 'useStallEscalationStore', import('../src/store/stallEscalations.js')), load('watch', 'useWatchStore', import('../src/store/watch.js')),
    load('teamPlan', 'useTeamPlanStore', import('../src/store/teamPlan.js')), load('askThread', 'useAskThreadStore', import('../src/store/askThread.js')),
    load('decisions', 'useDecisionsStore', import('../src/store/decisions.js')),
  ]);
});

describe('the new frames on the folds App runs them through', () => {
  it('no fold throws or changes', () => {
    const data = (f: Fold): string => JSON.stringify(f.getState(), (_k, v: unknown) => (v instanceof Set ? [...v] : v));
    expect(Object.keys(folds)).toHaveLength(14);
    for (const [name, fold] of Object.entries(folds)) {
      const before = data(fold);
      for (const e of NEW_FRAMES) expect(() => fold.getState().ingest(e as never), name).not.toThrow();
      expect(data(fold), name).toBe(before);
    }
  });
});
