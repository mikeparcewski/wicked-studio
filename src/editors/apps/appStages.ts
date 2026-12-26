import { apiFetch } from '../../api/client.js';
import { ApiError } from '../../api/errors.js';
import { parseCard, type ActionCard } from './appData.js';

const stageStates = ['staged', 'applying', 'declined', 'superseded', 'applied', 'needs_reconcile'] as const;
type StageState = typeof stageStates[number];

export interface AppStage {
  id: string;
  action: string;
  title: string | null;
  version: number;
  state: StageState;
  conversationId: string | null;
  reviewRequirement: 'none' | 'independent' | null;
  staleReview: boolean;
  review: { state: string; seat: string | null; model: string | null; reason: string | null; independentPass: boolean } | null;
  preview: { digest: string; card: ActionCard; expiresAt: number } | null;
  reason: string | null;
  resultId: string | number | null;
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

const word = (value: unknown): string | null => typeof value === 'string' ? value : null;
const route = (slug: string): string => `/apps/${encodeURIComponent(slug)}`;

function stageOf(raw: unknown, slug: string): AppStage | null {
  const value = object(raw);
  if (value === null || value['app'] !== slug || typeof value['id'] !== 'string' || typeof value['action'] !== 'string'
    || typeof value['version'] !== 'number' || !stageStates.some((state) => state === value['state'])) return null;
  const preview = object(value['preview']);
  const card = parseCard(preview?.['card'], value['action']);
  const ticket = object(value['result'])?.['id'];
  const title = word(object(value['params'])?.['title'])?.trim();
  const review = object(value['review']);
  const requirement = value['reviewRequirement'];
  const reviewedBasis = word(review?.['basisDigest']);
  const staleReview = value['staleReview'] === true || (reviewedBasis !== null && preview !== null && preview['digest'] !== reviewedBasis);
  return {
    id: value['id'], action: value['action'], title: title ? title.slice(0, 180) : null,
    version: value['version'], state: value['state'] as StageState,
    conversationId: word(value['conversationId']) ?? word(value['conversation']),
    reviewRequirement: requirement === 'none' || requirement === 'independent' ? requirement : null,
    staleReview,
    review: review !== null && typeof review['state'] === 'string' ? {
      state: review['state'], seat: word(review['seat']), model: word(review['model']), reason: word(review['reason']),
      independentPass: !staleReview && review['state'] === 'passed' && review['evidenceClass'] === 'E3' && review['standIn'] === false
        && typeof value['digest'] === 'string' && review['digest'] === value['digest'],
    } : null,
    preview: preview !== null && card !== null && typeof preview['digest'] === 'string' && typeof preview['expiresAt'] === 'number'
      ? { digest: preview['digest'], card, expiresAt: preview['expiresAt'] } : null,
    reason: word(value['reason']),
    resultId: typeof ticket === 'string' || typeof ticket === 'number' ? ticket : null,
  };
}

function stageRequired(raw: unknown, slug: string): AppStage {
  const stage = stageOf(raw, slug);
  if (stage === null) throw new Error('Studio could not read the staged action from Crew.');
  return stage;
}

export async function readAppStages(slug: string, conversationId: string, signal?: AbortSignal): Promise<AppStage[]> {
  const raw = await apiFetch<{ stages?: unknown }>(`${route(slug)}/stages`, signal === undefined ? undefined : { signal });
  if (!Array.isArray(raw.stages)) throw new Error('Studio could not read the staged actions from Crew.');
  return raw.stages.flatMap((row) => {
    const stage = stageOf(row, slug);
    return stage?.conversationId === conversationId ? [stage] : [];
  });
}

export async function stageAppAction(slug: string, conversation: string, version: number, action: string, params: Record<string, unknown>): Promise<AppStage> {
  const raw = await apiFetch<{ stage?: unknown }>(`${route(slug)}/actions/${encodeURIComponent(action)}/stage`, {
    method: 'POST', body: JSON.stringify({ version, conversation, params }),
  });
  return stageRequired(raw.stage, slug);
}

export type AppStageDecision = 'preview' | 'approve' | 'review' | 'decline' | 'reconcile';
export async function decideAppStage(slug: string, stage: AppStage, decision: AppStageDecision): Promise<AppStage> {
  const href = `${route(slug)}/stages/${encodeURIComponent(stage.id)}/${decision}`;
  const preview = stage.preview;
  if (decision === 'approve' && (preview === null || preview.expiresAt <= Date.now())) throw new Error('Open a fresh preview before approving.');
  try {
    const raw = await apiFetch<unknown>(href, {
      method: 'POST', ...(decision === 'approve' && preview !== null ? { body: JSON.stringify({ preview: preview.digest }) } : {}),
    });
    return stageRequired(object(raw)?.['stage'] ?? raw, slug);
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && object(err.body)?.['code'] === 'outcome_unknown') {
      return stageRequired(object(err.body)?.['stage'], slug);
    }
    throw err;
  }
}
