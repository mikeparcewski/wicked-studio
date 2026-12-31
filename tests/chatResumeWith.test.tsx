/** A paused conversation: its own helper resumes it, or, when that one is not ready, the one the person picks. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RosterSeat } from '../src/api/types.js';
import { ChatWorkspace } from '../src/components/chat/ChatWorkspace.js';
import { useCapabilities } from '../src/store/capabilities.js';
import { resetCatalogV2 } from '../src/store/catalogV2.js';
import { resetChatFlow } from '../src/store/chatFlow.js';
import { clearCachedRoster, setCachedRoster } from '../src/store/rosterCache.js';
import { useSessionDrafts } from '../src/store/sessionDrafts.js';
import catalog from './fixtures/workflowCatalogV2-rig.json';

const id = 'paused-chat';
const original = useCapabilities.getState();
const resumes: unknown[] = [];
let ready: string[];
let switching: boolean;
let status: 'closed' | 'open';
let cli: string;
const admission = { scoped: { ok: true }, unscoped: { ok: true } };
const roster = () => ['codex', 'claude', 'pi'].map((key) => ({
  key, name: key, signed_in: ready.includes(key), auth: ready.includes(key) ? 'signed_in' : 'signed_out', work_eligible: true, enabled_for_council: true, chat_admission: admission,
}));

beforeEach(() => {
  window.history.replaceState(null, '', '/?workspace=chat&conversation=' + id);
  resumes.length = 0;
  ready = ['claude', 'pi'];
  switching = true;
  status = 'closed';
  cli = 'codex';
  useCapabilities.setState({ loaded: true, chatList: true, chatJobProposals: true, workflowCatalogV2: true });
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, window.location.href).pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST' && path === `/chats/${id}/resume`) {
      const body = init.body === undefined ? null : JSON.parse(String(init.body)) as { lead?: string };
      resumes.push(body);
      cli = body?.lead ?? cli;
      status = 'open';
      return Response.json({ chatId: id, lead: cli });
    }
    if (path === '/workflows/catalog') return Response.json(catalog);
    if (path === `/chats/${id}/messages`) return Response.json({
      chat: { id, cli, title: 'Plan', status, resumable: status === 'closed', closeReason: 'restart_orphan' },
      messages: [{ kind: 'user', turnId: 't1', at: 1000, text: 'The code word is heron', seats: ['codex'] }, { kind: 'seat', turnId: 't1', at: 1070, cliKey: 'codex', text: 'Noted.', ok: true, usage: null }], attachments: [],
    });
    if (path === `/chats/${id}`) return Response.json({ seats: [], scope: { kind: 'system', repos: [] } });
    if (path === '/rigor') return Response.json({ profiles: [], jobProfiles: [], chatModelClis: [], modelCatalogClis: [], modelsAtOpen: false, ...(switching ? { handoff: { supported: true, modes: ['next_safe'] } } : {}) });
    if (path === '/roster') return Response.json({ roster: roster() });
    if (path === '/projects') return Response.json({ projects: [] });
    if (path === '/repos') return Response.json({ repos: [] });
    return Response.json({}, { status: 404 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useSessionDrafts.setState({ drafts: {} });
  useCapabilities.setState(original, true);
  resetCatalogV2();
  resetChatFlow();
  clearCachedRoster();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
async function mount() {
  setCachedRoster(roster() as unknown as RosterSeat[]);
  render(<ChatWorkspace navigate={vi.fn()} runs={[]} runsLoaded runChatId />);
  return screen.findByRole('button', { name: 'Resume conversation' });
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

it('its helper is not ready: every ready one is offered; the pick opens the same conversation with it', async () => {
  await mount();
  const pick = await screen.findByRole('button', { name: /^Resume with Claude/i });
  expect(screen.getByRole('button', { name: /^Resume with Pi/i })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Resume with Codex/i })).toBeNull();
  expect(screen.getByRole('button', { name: 'Resume conversation' })).toBeEnabled();
  expect(resumes).toEqual([]);
  await act(async () => { fireEvent.click(pick); });
  await waitFor(() => expect(resumes).toEqual([{ lead: 'claude' }]));
  expect(await screen.findByRole('textbox', { name: 'Conversation message' })).toBeInTheDocument();
  expect(screen.getByText('The code word is heron')).toBeInTheDocument();
});

it('its helper is ready: one button, and it asks for no other helper', async () => {
  ready = ['codex', 'claude'];
  const resume = await mount();
  await settle();
  expect(screen.queryByRole('button', { name: /^Resume with/ })).toBeNull();
  await act(async () => { fireEvent.click(resume); });
  await waitFor(() => expect(resumes).toEqual([null]));
});

it('a Crew that does not change helpers offers none', async () => {
  switching = false;
  await mount();
  await settle();
  expect(screen.queryByRole('button', { name: /^Resume with/ })).toBeNull();
});
