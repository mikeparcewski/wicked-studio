import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtifactProposal } from '../src/api/chatArtifacts-wire.js';

/**
 * One helper would check its own work on a document from a chat: crew refuses the Start and the card asks. The OK is the
 * person's own press, for this job only, on the text they see. The stand-in crew here answers as the consent patch does:
 * it refuses with `retryWith`, writes the card back as it would start it, and never keeps the OK on a card.
 */
const { ArtifactProposalCard } = await import('../src/components/chat/ArtifactProposalCard.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { foldChatProposals, resetSettledProposals } = await import('../src/board/artifactProposal.js');
const { DOCUMENT_CHANGED, DOCUMENT_UNREAD, documentStandInOf, documentStandInWords, EVERY_JOB_SAVED, standInStartEdits, startsAs } = await import('../src/board/documentStandIn.js');
const { ApiError } = await import('../src/api/errors.js');

const CHECK = { kind: 'same_cli_different_model' as const, writerModel: 'model-a', reviewerModel: 'model-b' };
const ONE = { seats: ['claude'], label: 'Claude Code: writes, then a same CLI / different-model check of the page (not an independent review)', check: CHECK };
const TWO = { seats: ['codex', 'claude'], label: 'Codex and Claude Code: one writes, the other checks' };

function doc(over: Partial<ArtifactProposal> = {}): ArtifactProposal {
  return {
    pid: 'c1:t1', chatId: 'c1', turnId: 't1', kind: 'create', seat: 'claude', what: { entry: 'report', title: 'Plan', label: 'Report · Plan', outcome: null },
    brief: 'The first text.', reason: null, sources: [], repos: [], helpers: ONE, time: null, stops: null, filedIn: { projectId: null, label: 'Not in a project · this chat' }, blocked: null, ...over,
  };
}
const refine = (over: Partial<ArtifactProposal> = {}): ArtifactProposal => doc({
  kind: 'refine', what: { entry: null, title: 'Deck', label: 'Change · Deck', outcome: null }, brief: 'Shorter notes', target: { ref: 'p/deck', title: 'Deck', base: 3 },
  protected: [{ id: 'text:h#1', kind: 'text', label: 'slide 1', wid: 'h', touched: true }], ...over,
});
type Body = { decision: string; standIns?: true; edits?: { title?: string; brief?: string; ask?: string; allow?: string[] } };

/** Crew, as far as one chat's card goes. */
const crew = {
  records: [] as Array<Record<string, unknown>>, posts: [] as Body[], started: [] as ArtifactProposal[], at: 10,
  always: false, asks: true, readable: true, settingsReadable: true, next: null as null | (() => Response), beforeAnswer: null as null | (() => Promise<void>),
  propose(p: ArtifactProposal) { this.records.push({ at: ++this.at, turnId: 't1', kind: 'proposal', proposal: p }); },
  card() { return foldChatProposals(this.records).at(-1)!; },
};
const json = (b: unknown, status = 200): Response => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function decide(body: Body): Response {
  crew.posts.push(body);
  if (crew.next !== null) { const n = crew.next; crew.next = null; return n(); }
  const held = crew.card();
  if (body.decision === 'not_now') {
    crew.records.push({ at: ++crew.at, turnId: 't1', kind: 'proposal_decided', pid: held.pid, actor: 'me', decision: 'not_now', result: null });
    return json({ view: { proposal: held.proposal, state: 'decided', decision: 'not_now', result: null } });
  }
  if (body.standIns === true && !crew.asks) return json({ error: 'Unrecognized key: standIns' }, 400); // an older crew
  const p = held.proposal;
  const e = body.edits ?? {};
  const resolution: ArtifactProposal = { ...p, brief: e.ask ?? e.brief ?? p.brief, ...(e.title !== undefined ? { what: { ...p.what, title: e.title, label: `Report · ${e.title}` } } : {}) };
  const at = ++crew.at;
  crew.records.push({ at, turnId: 't1', kind: 'proposal_accepting', pid: p.pid, actor: 'me', edits: body.edits ?? null, resolution: body.standIns === true ? { ...resolution, standIns: true } : resolution, identity: { artifactRef: null, runId: 'r' } });
  if (crew.asks && resolution.helpers?.check !== undefined && body.standIns !== true && !crew.always) {
    crew.propose(resolution);
    return json({ code: 'stand_in_choice', error: 'Only one helper can work on this document … not an independent review …', acceptingAt: at, retryWith: { standIns: true }, view: { proposal: resolution, state: 'open' } }, 409);
  }
  const accepted = body.standIns === true ? { ...resolution, standIns: true as const } : resolution;
  crew.started.push(accepted);
  const result = { runId: `run-${crew.started.length}`, artifactRef: null, adopted: false, stub: false };
  crew.records.push({ at: ++crew.at, turnId: 't1', kind: 'proposal_decided', pid: p.pid, actor: 'me', decision: 'go', result });
  return json({ view: { proposal: accepted, state: 'decided', decision: 'go', result } });
}

beforeEach(() => {
  Object.assign(crew, { records: [], posts: [], started: [], at: 10, always: false, asks: true, readable: true, settingsReadable: true, next: null, beforeAnswer: null });
  resetSettledProposals();
  useCapabilities.setState({ loaded: true, chatProposals: true });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api\/v1/, '');
    if (init?.method === 'POST') { const r = decide(JSON.parse(String(init.body)) as Body); await crew.beforeAnswer?.(); return r; }
    if (path === '/settings') return crew.settingsReadable ? json({ settings: { standInReview: crew.always ? 'always' : 'ask' } }) : json({}, 500);
    if (path === '/chats/c1' || path === '/chats/c1/messages') { return crew.readable ? json({ seats: ['claude'], messages: crew.records }) : json({ error: 'x' }, 500); }
    return json({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** A tab: draws the chat as it last read it, and reads again when the card says so (or when crew's frame arrives). */
let frame: () => void = () => {};
function Tab({ compact = false }: { compact?: boolean }): React.ReactElement {
  const [entry, setEntry] = useState(() => crew.card());
  frame = () => setEntry(crew.card());
  return <><textarea aria-label="Message" /><ArtifactProposalCard chatId="c1" entry={entry} seatName="Claude Code" stub={false} compact={compact} onChanged={() => setEntry(crew.card())} /></>;
}
const open = (p: ArtifactProposal, compact = false) => { crew.propose(p); return render(<Tab compact={compact} />); };
const start = () => fireEvent.click(screen.getByTestId('artifact-proposal-confirm'));
const ID = 'artifact-proposal-standin';
const question = () => screen.findByTestId(ID);
const press = (id: 'job' | 'sign_in' | 'cancel') => fireEvent.click(screen.getByTestId(`${ID}-${id}`));

describe('the question', () => {
  it('says a different model is asked for, offers three ways, suggests none, and starts nothing', async () => {
    open(doc());
    expect(screen.queryByTestId(ID)).toBeNull(); // never before crew asks
    start();
    const q = await question();
    expect(q).toHaveTextContent('Claude Code is the only helper for this document. It would write it, then check the result in a separate session. Crew asks for a different model for that check.');
    expect(q).toHaveTextContent('That is the same helper, with a different model asked for.');
    expect(document.body.textContent!.replace(ONE.label, '')).not.toMatch(/independent/i);
    expect(q.textContent).not.toMatch(/model-[ab]/);
    const buttons = within(q).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Allow it for this job', 'Sign in a second helper', 'Back']);
    for (const b of buttons) { expect(b.className).not.toContain('primary'); expect(b).not.toHaveFocus(); }
    expect(screen.queryByTestId('artifact-proposal-confirm')).toBeNull(); // no Start beside it
    expect(screen.queryByTestId('artifact-proposal-error')).toBeNull();
    expect(crew.posts).toEqual([{ decision: 'go' }]);
    expect(crew.started).toEqual([]);
  });

  it('is honest when crew shows no other model', () => {
    for (const reviewerModel of ['model-a', '']) {
      const w = documentStandInWords(doc({ helpers: { ...ONE, check: { ...CHECK, reviewerModel } } }), 'Claude Code');
      expect(w.why).toContain('it may be the same one');
      expect(`${w.why} ${w.meaning}`).not.toContain('different model');
    }
  });

  it('never says that another model checked, or will check: only that one is asked for', () => {
    for (const kind of ['create', 'refine'] as const) {
      const w = documentStandInWords(doc({ kind }), 'Claude Code');
      const all = [w.title, w.why, w.meaning, w.record, ...w.choices.flatMap((c) => [c.label, c.next]), EVERY_JOB_SAVED].join(' ');
      for (const [sentence] of all.matchAll(/[^.]*\bmodel\b[^.]*\./gu)) expect(sentence).toMatch(/\bask(s|ed) for\b/);
      expect(all).not.toMatch(/independent|using a different model|on another model|reviewed by/i);
    }
  });

  it('keyboard and screen reader: the group is named, described, takes the lost focus and is announced; Back returns to Start', async () => {
    open(doc());
    screen.getByTestId('artifact-proposal-confirm').focus();
    start();
    const q = await question();
    expect(q).toHaveAccessibleName('The same helper would check its own work');
    await waitFor(() => expect(q).toHaveFocus());
    expect(screen.getByTestId(`${ID}-status`)).toHaveTextContent('Nothing started. This document needs your answer');
    expect(screen.getByRole('button', { name: 'Allow it for this job' })).toHaveAccessibleDescription('Starts this document now. You will be asked again next time.');
    press('cancel');
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(document.activeElement).toHaveAttribute('data-ask-option', 'go');
    expect(crew.posts).toHaveLength(1);
  });

  it('never takes the focus from where the person went meanwhile', async () => {
    open(doc());
    start();
    screen.getByLabelText('Message').focus();
    await question();
    expect(screen.getByLabelText('Message')).toHaveFocus();
  });

  it('Sign in a second helper opens Helpers and starts nothing', async () => {
    open(doc());
    start();
    await question();
    press('sign_in');
    expect(window.location.pathname).toBe('/agents');
    expect(crew.posts).toHaveLength(1);
    window.history.replaceState(null, '', '/');
  });

  it('in a compact chat the text that would start is opened', async () => {
    open(doc(), true);
    expect(screen.getByText('Proposal details').closest('details')).not.toHaveAttribute('open');
    start();
    await question();
    expect(screen.getByText('Proposal details').closest('details')).toHaveAttribute('open');
  });
});

describe('the OK', () => {
  it('goes with the person’s press, once, with the words on screen, and is recorded for this job only', async () => {
    open(doc());
    start();
    await question();
    press('job');
    press('job');
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(crew.posts).toEqual([{ decision: 'go' }, { decision: 'go', edits: { title: 'Plan', brief: 'The first text.' }, standIns: true }]);
    fireEvent.click(await screen.findByTestId('artifact-proposal-details'));
    expect(screen.getByTestId('artifact-proposal-standin-allowed')).toHaveTextContent('The same helper checks its own work, for this job only');
  });

  it('the next document asks again', async () => {
    open(doc());
    start(); await question(); press('job');
    await waitFor(() => expect(crew.started).toHaveLength(1));
    cleanup();
    open(doc({ pid: 'c1:t2' }));
    start(); await question();
    expect(crew.posts.at(-1)).toEqual({ decision: 'go' });
    expect(crew.started).toHaveLength(1);
  });

  it('a retry card asks again', async () => {
    open(doc({ pid: 'c1:retry:run-1', turnId: null, sourceRunId: 'run-1', artifactRef: '_unfiled/plan', reason: 'The last attempt ended without a draft: x.' }));
    start(); await question(); press('job');
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(crew.posts.map((b) => b.standIns)).toEqual([undefined, true]);
  });

  it('changing an existing document: the same question, with the person’s own choices about their edits', async () => {
    open(refine());
    fireEvent.click(screen.getByTestId('artifact-proposal-let-change'));
    start();
    const q = await question();
    expect(q).toHaveTextContent('It would change it, then check the result');
    press('job');
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(crew.posts.at(-1)).toEqual({ decision: 'go', standIns: true, edits: { ask: 'Shorter notes', allow: ['text:h#1'] } });
  });

  it('a Start refused for another reason takes the OK with it: the next Start asks again', async () => {
    open(doc());
    start(); await question();
    crew.next = () => { crew.propose(crew.card().proposal); return json({ code: 'source_gone', error: 'a source is gone', view: { proposal: crew.card().proposal, state: 'open' } }, 409); };
    press('job');
    expect(await screen.findByTestId('artifact-proposal-error')).toHaveTextContent('a source is gone');
    await waitFor(() => expect(screen.queryByTestId(ID)).toBeNull());
    start(); await question();
    expect(crew.posts.map((b) => b.standIns)).toEqual([undefined, true, undefined]);
    expect(crew.started).toEqual([]);
  });

  it('Not now, an answer in the chat or a re-render never sends it', async () => {
    const { rerender } = open(doc());
    start(); await question();
    rerender(<Tab />);
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId(ID), { key: 'Enter' });
    expect(crew.posts).toHaveLength(1);
  });
});

describe('only what is on screen may start (two tabs)', () => {
  it('a card changed in another tab before this tab’s Start: the question comes with the text that would start', async () => {
    open(doc());
    crew.propose(doc({ brief: 'The other tab’s text.' })); // this tab has not read it
    start();
    await question();
    expect(screen.getByTestId('artifact-proposal-brief')).toHaveTextContent('The other tab’s text.');
    press('job');
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(crew.started[0]!.brief).toBe('The other tab’s text.');
  });

  it('changed after the question, unseen: the press starts nothing, shows the new text and asks to look again', async () => {
    open(doc());
    start(); await question();
    crew.propose(doc({ brief: 'Changed since.' }));
    press('job');
    expect(await screen.findByTestId(`${ID}-said`)).toHaveTextContent(DOCUMENT_CHANGED);
    expect(screen.getByTestId('artifact-proposal-brief')).toHaveTextContent('Changed since.');
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(crew.posts).toHaveLength(1);
    start(); await question(); press('job');
    await waitFor(() => expect(crew.started.map((p) => p.brief)).toEqual(['Changed since.']));
  });

  it('changed after the question, seen by a frame: the question goes at once', async () => {
    open(doc());
    start(); await question();
    crew.propose(doc({ brief: 'Changed since.' }));
    const { act } = await import('@testing-library/react');
    act(() => frame());
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(screen.getByTestId(`${ID}-said`)).toHaveTextContent(DOCUMENT_CHANGED);
    expect(crew.posts).toHaveLength(1);
  });

  it('a card that can’t be read again starts nothing and keeps the question', async () => {
    open(doc());
    start(); await question();
    crew.readable = false;
    press('job');
    expect(await screen.findByTestId(`${ID}-said`)).toHaveTextContent(DOCUMENT_UNREAD);
    expect(screen.getByTestId(`${ID}-job`)).toBeEnabled();
    expect(crew.posts).toHaveLength(1);
  });

  it('answered in another tab meanwhile: nothing more is sent', async () => {
    open(doc());
    start(); await question();
    decide({ decision: 'not_now' });
    press('job');
    await waitFor(() => expect(screen.getByTestId('artifact-proposal')).toHaveAttribute('data-state', 'decided'));
    expect(crew.posts.filter((b) => b.decision === 'go')).toHaveLength(1);
    expect(crew.started).toEqual([]);
  });
});

describe('without the question', () => {
  it('a saved "every job" is said, not asked for again, and no OK for this job is sent', async () => {
    crew.always = true;
    open(doc());
    expect(await screen.findByTestId(`${ID}-every`)).toHaveTextContent(EVERY_JOB_SAVED);
    start();
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(crew.posts).toEqual([{ decision: 'go' }]);
  });

  it('an unread setting claims nothing', async () => {
    crew.settingsReadable = false;
    open(doc());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId(`${ID}-every`)).toBeNull();
  });

  it('an older crew never asks: no button, before or after Start', async () => {
    crew.asks = false;
    open(doc());
    start();
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(crew.posts).toEqual([{ decision: 'go' }]);
  });

  it('a crew that lets one helper check itself without asking: one press starts it, nothing more is asked or claimed', async () => {
    crew.asks = false;
    open(doc());
    start();
    await waitFor(() => expect(crew.started).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('artifact-proposal')).toHaveAttribute('data-state', 'decided'));
    expect(crew.posts).toEqual([{ decision: 'go' }]);
    expect(screen.queryByTestId(ID)).toBeNull();
    expect(screen.queryByTestId(`${ID}-every`)).toBeNull();
    expect(screen.queryByTestId('artifact-proposal-standin-allowed')).toBeNull();
  });

  it('two helpers: no setting is read, nothing is said', async () => {
    open(doc({ helpers: TWO }));
    start();
    await waitFor(() => expect(crew.started).toHaveLength(1));
    expect(screen.queryByTestId(`${ID}-status`)).toBeNull();
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/settings'))).toBe(false);
  });

  it.each([
    ['no retryWith', { code: 'stand_in_choice', error: 'x', view: { proposal: doc(), state: 'open' } }],
    ['no card', { code: 'stand_in_choice', error: 'x', retryWith: { standIns: true } }],
    ['a card with two helpers', { code: 'stand_in_choice', error: 'x', retryWith: { standIns: true }, view: { proposal: doc({ helpers: TWO }), state: 'open' } }],
    ['a card that is not open', { code: 'stand_in_choice', error: 'x', retryWith: { standIns: true }, view: { proposal: doc(), state: 'superseded' } }],
    ['a blocked card', { code: 'stand_in_choice', error: 'x', retryWith: { standIns: true }, view: { proposal: doc({ blocked: 'no' }), state: 'open' } }],
    ['another code', { code: 'source_gone', error: 'x', retryWith: { standIns: true }, view: { proposal: doc(), state: 'open' } }],
  ])('a refusal with %s offers nothing', (_n, body) => {
    expect(documentStandInOf(new ApiError(409, 'x', body))).toBeNull();
  });
});

describe('the board model', () => {
  it('startsAs moves with everything a Start would use, not with the order of fields', () => {
    const p = doc();
    expect(startsAs(Object.fromEntries(Object.entries(p).reverse()) as unknown as ArtifactProposal)).toBe(startsAs(p));
    for (const q of [doc({ brief: 'x' }), doc({ helpers: TWO }), doc({ filedIn: { projectId: 'p', label: 'P' } }), doc({ pid: 'z' }),
      doc({ sources: [{ token: 'run:1', label: 'r', status: 'ok' } as never] }), doc({ helpers: { ...ONE, check: { ...CHECK, reviewerModel: 'model-c' } } }), refine()]) {
      expect(startsAs(q)).not.toBe(startsAs(p));
    }
    expect(startsAs(refine({ target: { ref: 'p/deck', title: 'Deck', base: 4 } }))).not.toBe(startsAs(refine()));
  });
  it('words crew would refuse as an edit are left out; a label crew words otherwise keeps its title', () => {
    expect(standInStartEdits(doc({ brief: 'x'.repeat(8001) }), new Set())).toEqual({ title: 'Plan' });
    expect(standInStartEdits(refine({ brief: 'x'.repeat(4001) }), new Set())).toEqual({});
    expect(standInStartEdits(doc({ what: { entry: null, title: 'Plan', label: 'A plan' } as never }), new Set())).toEqual({ brief: 'The first text.' });
  });
});
