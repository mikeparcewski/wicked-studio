import { vi } from 'vitest';
import type { RosterSeat } from '../../src/api/types.js';
import catalog from './workflowCatalogV2-rig.json';

/** What Crew says when it serves the chat: saved conversations, jobs proposed in a chat, and the command catalog. */
export const READY_CHAT_CAPS = { chatList: true, chatJobProposals: true, workflowCatalogV2: true } as const;

const admission = { scoped: { ok: true }, unscoped: { ok: true } };
export const CHAT_ROSTER = ['codex', 'claude'].map((key) => ({
  key, name: key, signed_in: true, work_eligible: true, enabled_for_council: true, chat_admission: admission,
})) as unknown as RosterSeat[];

export interface ChatCrew {
  /** Every request that was not a read, in order. */
  writes: { method: string; path: string; body: unknown }[];
  /** Answers a request before the defaults do; `null` leaves it to them. */
  answer: (path: string, init: RequestInit | undefined, url: URL) => Response | Promise<Response> | null;
  /** The saved records of each conversation. */
  records: Record<string, unknown[]>;
  status: Record<string, 'open' | 'closed'>;
  repos: unknown[];
  projects: unknown[];
  runs: unknown[];
}

/** A Crew that serves the chat, stubbed at `fetch`, so each case reads what was sent off the wire. */
export function stubChatCrew(over: Partial<Omit<ChatCrew, 'writes'>> = {}): ChatCrew {
  const crew: ChatCrew = { writes: [], answer: () => null, records: {}, status: {}, repos: [], projects: [], runs: [], ...over };
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, window.location.href);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body ?? null;
    if (method !== 'GET') crew.writes.push({ method, path, body });
    const own = crew.answer(path, init, url);
    if (own !== null) return own;
    const chat = /^\/chats\/([^/]+)(?:\/([a-z]+))?$/.exec(path);
    const id = chat === null ? '' : decodeURIComponent(chat[1]!);
    if (method === 'POST' && path === '/chats') {
      const asked = body as { chatId?: string; clis?: string[]; projectId?: string; repoRefs?: string[] };
      return Response.json({
        chatId: asked.chatId ?? 'opened', seats: (asked.clis ?? ['codex']).map((cliKey) => ({ cliKey, ok: true })),
        scope: { kind: asked.repoRefs ? 'repos' : asked.projectId ? 'project' : 'system', ...(asked.projectId ? { projectId: asked.projectId } : {}),
          repos: (asked.repoRefs ?? []).map((repo) => ({ id: repo, name: repo })), graph: { bound: true, reason: 'indexed' }, dangling: [] },
      });
    }
    if (method === 'POST' && chat?.[2] === 'messages') return Response.json({ seats: ['codex'], turnId: 'turn-1' }, { status: 202 });
    if (method === 'POST' && chat?.[2] === 'attachments') {
      const files = (body as FormData).getAll('files').concat((body as FormData).getAll('file')) as File[];
      return Response.json({ attachments: files.map((file, i) => ({ id: `att-${i + 1}`, name: file.name })) }, { status: 201 });
    }
    if (method === 'POST' && chat?.[2] === 'close') {
      crew.status[id] = 'closed';
      return Response.json({ ok: true, chat: { id, status: 'closed' } });
    }
    if (method !== 'GET') return Response.json({}, { status: 404 });
    if (path === '/roster') return Response.json({ roster: CHAT_ROSTER });
    if (path === '/projects') return Response.json({ projects: crew.projects });
    if (path === '/repos') return Response.json({ repos: crew.repos });
    if (path === '/runs') return Response.json({ runs: crew.runs });
    if (path === '/workflows/catalog') return Response.json(catalog);
    if (path === '/chats') return Response.json({ chats: [], items: [], nextCursor: null });
    if (chat?.[2] === 'messages') {
      return Response.json({
        chat: { id, cli: 'codex', title: 'Lantern', status: crew.status[id] ?? 'open' }, messages: crew.records[id] ?? [], attachments: [],
      });
    }
    if (chat !== null && chat[2] === undefined) return Response.json({ chatId: id, seats: ['codex'], scope: { kind: 'system', repos: [] } });
    return Response.json({}, { status: 404 });
  }));
  return crew;
}
