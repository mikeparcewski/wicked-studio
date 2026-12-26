import { apiFetch } from './client.js';
import { ApiError } from './errors.js';

export const rigorProfiles = ['auto', 'low', 'medium', 'high'] as const;
export type RigorProfile = typeof rigorProfiles[number];

export function isRigorProfile(value: unknown): value is RigorProfile {
  return rigorProfiles.some((profile) => profile === value);
}

export const rigorLabel: Record<RigorProfile, string> = {
  auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High',
};

interface RigorCapabilities {
  profiles?: unknown;
  jobProfiles?: unknown;
  chatModelClis?: string[];
  modelCatalogClis?: string[];
  modelsAtOpen?: boolean;
  handoff?: { supported?: boolean; modes?: string[] };
  seats?: { ready?: string[]; line?: string | null };
}

// Mirrors AgentModelCatalog in the preview Crew API contract until Studio's pinned package carries it.
export interface AgentModelCatalog {
  defaultModel: string | null;
  models: { id: string; label: string; alias?: string }[];
}

interface RecordedUnit {
  unit?: string | number;
  role?: string;
  seat?: string;
  kind?: string;
  evidence?: 'E0' | 'E1' | 'E2' | 'E3' | 'E4' | 'unverified';
  counted_as_independent?: boolean;
  checks?: string[];
  tokens?: number | { fresh?: number; cache_read?: number; out?: number } | null;
  seconds?: number | null;
}

interface RigorEvidence {
  requested?: { profile?: RigorProfile };
  actual?: { units?: RecordedUnit[]; lead?: string };
  escalations?: { at_unit?: number; why?: string }[];
  missing?: { role?: string; need?: string; needs?: string; unlocks?: string }[];
  floor?: { explain?: string };
  minimum?: { role?: string; class?: string; source?: string }[];
  omitted?: { role?: string; why?: string }[];
  budget?: { seconds?: number; fresh_tokens?: number };
  publish?: {
    state?: 'none' | 'refused' | 'launched';
    attempts?: { outcome?: 'refused'; stop?: RigorStop }[];
    readiness_stop?: RigorStop | null;
  };
}

interface RigorStop {
  code?: unknown;
  needs?: unknown;
  actions?: unknown[];
  role_label?: string;
  profile_added?: boolean;
  how?: string;
}

export function describeReviewStop(stop: RigorStop): string {
  if (stop.profile_added === true && stop.role_label) {
    return `This rigor profile asks for ${stop.role_label} to be independent.${stop.how ? ` ${stop.how}.` : ''}`;
  }
  if (typeof stop.needs !== 'string') return '';
  return stop.role_label
    ? `${stop.role_label.charAt(0).toUpperCase()}${stop.role_label.slice(1)} needs ${stop.needs}.`
    : `This step requires ${stop.needs}.`;
}

export function readIndependentReviewStop(body: unknown): { reason: string; seat?: string } | undefined {
  const stop = (body as { stop?: RigorStop } | null)?.stop;
  if (stop?.code !== 'independent_review_missing' || typeof stop.needs !== 'string') return;
  const signIn = Array.isArray(stop.actions) ? stop.actions.find((action) => {
    const candidate = action as { id?: unknown; seat?: unknown; allowed?: unknown } | null;
    return candidate?.id === 'sign_in' && candidate.allowed !== false && typeof candidate.seat === 'string';
  }) as { seat: string } | undefined : undefined;
  return { reason: describeReviewStop(stop), ...(signIn ? { seat: signIn.seat } : {}) };
}

const jobPath = (id: string) => `/rigor/jobs/${encodeURIComponent(id)}`;

interface ChatHandoff { from_chat: string | null; new_chat: string | null; to: string }
interface ChatOpinion { thread: string | null; seat: string; question: string; at?: number; kind: 'advisory'; counted: false }
interface ChatRigorRecord {
  profile?: RigorProfile;
  handoffs?: ChatHandoff[];
  advisory?: ChatOpinion[];
}

export const readRigor = (signal: AbortSignal, job?: string) => apiFetch<RigorCapabilities>(
  job === undefined ? '/rigor' : `/rigor?job=${encodeURIComponent(job)}`, { signal },
);
export const readAgentModels = (seat: string, signal: AbortSignal) =>
  apiFetch<AgentModelCatalog>(`/rigor/models/${encodeURIComponent(seat)}`, { signal });
export const readRigorEvidence = (id: string, signal: AbortSignal) => apiFetch<RigorEvidence>(`${jobPath(id)}/evidence`, { signal });
export const readRunRigor = (id: string, signal: AbortSignal) => apiFetch<ChatRigorRecord>(jobPath(id), { signal });

/** Resolve the thread and its opinions from Crew's recorded handoffs, including from an older History entry. */
export async function readRigorConversation(id: string, signal: AbortSignal) {
  const records = new Map<string, ChatRigorRecord>();
  const previous = new Map<string, string>();
  let chat = id;
  let lead: string | undefined;
  for (;;) {
    const record = await readRunRigor(chat, signal);
    records.set(chat, record);
    for (const edge of record.handoffs ?? []) {
      if (edge.from_chat !== null && edge.new_chat !== null) previous.set(edge.new_chat, edge.from_chat);
    }
    const next = (record.handoffs ?? []).filter((edge) => edge.from_chat === chat).at(-1);
    if (next?.new_chat == null || records.has(next.new_chat)) break;
    chat = next.new_chat;
    lead = next.to;
  }
  const ancestors: string[] = [];
  const seen = new Set([chat]);
  for (let parent = previous.get(chat); parent !== undefined && !seen.has(parent); parent = previous.get(parent)) {
    seen.add(parent);
    ancestors.unshift(parent);
  }
  const lineage = await Promise.all([...ancestors, chat].map((key) => records.get(key) ?? readRunRigor(key, signal)));
  const opinions = new Map<string, Omit<ChatOpinion, 'thread' | 'at'> & { thread: string; source: string; at: number | null }>();
  const sources = [...ancestors, chat];
  for (const [index, record] of lineage.entries()) {
    for (const opinion of record.advisory ?? []) {
      if (opinion.thread !== null && opinion.kind === 'advisory' && opinion.counted === false) opinions.set(opinion.thread, {
        ...opinion, thread: opinion.thread, source: sources[index]!, at: opinion.at ?? null,
      });
    }
  }
  return { chat, ancestors, lead, profile: records.get(chat)?.profile, opinions: [...opinions.values()] };
}
export const readCompactGate = (id: string, signal: AbortSignal) => apiFetch<{
  gateSeq?: number; ord?: number; compact?: { consequential?: boolean };
}>(
  `/rigor/gate/${encodeURIComponent(id)}`, { signal },
);
export const setRunRigor = (id: string, profile: RigorProfile) => apiFetch<{ effective_from_unit?: number; profile?: RigorProfile }>(
  `${jobPath(id)}/rigor`, { method: 'PUT', body: JSON.stringify({ profile }) },
);
export const requestHandoff = (id: string, to: string, at: string, model?: string | null) => apiFetch<{
  state?: 'scheduled' | 'done' | 'refused';
  refused?: { why?: string };
  lead?: string;
  conversationId?: string;
  new_chat?: string | null;
  warning?: { why?: string } | null;
  packet?: { tokens_est?: number };
}>(`${jobPath(id)}/handoff`, { method: 'POST', body: JSON.stringify({ to, at, model }) });

export const requestAdvisory = (id: string, seat: string, question: string) => apiFetch<{
  advisory?: { thread?: string | null; kind?: string; counted?: boolean };
}>(`${jobPath(id)}/advisory`, { method: 'POST', body: JSON.stringify({ seat, question }) });

interface ConversationOpinion extends ChatOpinion {
  thread: string;
  source: string;
  inputs?: Array<{ kind: string; version?: number }>;
  stale?: boolean;
}

const opinionsPath = (id: string) => `/conversations/${encodeURIComponent(id)}/advisories`;

export async function readConversationOpinions(id: string, signal: AbortSignal): Promise<ConversationOpinion[] | null> {
  try {
    const { advisory } = await apiFetch<{ advisory: ConversationOpinion[] }>(opinionsPath(id), { signal });
    return advisory.filter((opinion) => opinion.kind === 'advisory' && opinion.counted === false && typeof opinion.thread === 'string');
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) return null;
    throw cause;
  }
}

export const requestConversationOpinion = (id: string, seat: string, question: string) => apiFetch<{ advisory?: ConversationOpinion }>(
  opinionsPath(id), { method: 'POST', body: JSON.stringify({ seat, question }) },
);
