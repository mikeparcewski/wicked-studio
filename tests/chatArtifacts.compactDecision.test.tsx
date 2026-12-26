import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DES-CHAT-ARTIFACTS-001 slice A5 (studio; plugins-complete G4): a refine card keeps the person's own edits.
 *  - The card lists crew's protected edits: the ones the ask is about inline, the rest folded; each is "Keep it"
 *    (preselected) or "Let this change it". Go sends `edits.allow` with exactly the released ids, none when all are kept.
 *  - A re-resolved card (the document moved before Go) draws the new head's edits, all kept again.
 *  - "Kept your N edits" only once a version made by the run is in the document; a refusal says crew's reason.
 *  - A crew-made retry reads "Try again".
 */

const { ArtifactProposalCard } = await import('../src/components/chat/ArtifactProposalCard.js');
const { useCapabilities } = await import('../src/store/capabilities.js');
const { useGateActionStore, IDLE_GATE_ACTION } = await import('../src/board/gateActions.js');
const { resetSettledProposals } = await import('../src/board/artifactProposal.js');
type Proposal = import('../src/api/chatArtifacts-wire.js').ArtifactProposal;
type Entry = import('../src/board/artifactProposal.js').ProposalEntry;

const PID = 'chat-r:t1';
const RUN = 'bbbbbbbb-1111-5222-8333-444444444444';
const TITLE = { id: 'text:h#0a1b2c3d', kind: 'text' as const, label: 'slide 1 · heading “Release 0.17”', wid: 'h', touched: true };
const ORDER = { id: 'order#11112222', kind: 'order' as const, label: 'your slide order', wid: null, touched: false };
const GONE = { id: 'gone:sec-s5', kind: 'gone' as const, label: 'removed slide 5', wid: 'sec-s5', touched: false };

function proposal(over: Partial<Proposal> = {}): Proposal {
  return {
    pid: PID, chatId: 'chat-r', turnId: 't1', kind: 'refine', seat: 'claude',
    what: { entry: null, title: 'Coverage deck', label: 'Change · Coverage deck', outcome: 'A new version of the document. Your own edits are kept.' },
    brief: 'tighten the speaker notes', reason: null, sources: [], repos: [],
    helpers: { seats: ['codex', 'claude'], label: 'Codex and Claude Code: one writes, the other checks' },
    time: null, stops: 'Stops for you if the check fails.', filedIn: { projectId: 'mikes', label: 'Mikes' },
    target: { ref: 'mikes/coverage-deck', title: 'Coverage deck', base: 3 },
    protected: [TITLE, ORDER, GONE],
    blocked: null,
    ...over,
  };
}
const entry = (p: Proposal, over: Partial<Entry> = {}): Entry => ({ pid: p.pid, turnId: 't1', at: 1, proposal: p, state: 'open', ...over });

const posts: Array<{ path: string; body: unknown }> = [];
const decideAnswer: () => Response = () => new Response('{}', { status: 500 });
let versions: Array<{ version: number; run_id?: string | null }> = [];
const ok = (b: unknown): Response => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  posts.length = 0;
  versions = [];
  resetSettledProposals();
  useCapabilities.setState({ loaded: true, chatProposals: true });
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, 'http://x').pathname;
    if (init?.method === 'POST') {
      posts.push({ path: path.replace(/^\/api\/v1/, ''), body: JSON.parse(String(init.body)) });
      return Promise.resolve(decideAnswer());
    }
    if (path.endsWith('/api/versions')) return Promise.resolve(ok({ head: versions.at(-1)?.version ?? 3, versions: versions.map((v) => ({ parent: null, feedback_file: null, html_file: `_v${v.version}.html`, created_at: '', ...v })) }));
    return Promise.resolve(ok({}));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });



describe('the compact refine card while the run waits on a person', () => {
  const decided = (): Entry => {
    const result = { runId: RUN, artifactRef: 'mikes/coverage-deck', adopted: false, stub: false };
    return entry(proposal(), { state: 'decided', decision: 'go', result, accepted: proposal(), acceptingAt: 2 });
  };
  const draw = (): void => {
    render(<ArtifactProposalCard chatId="chat-r" entry={decided()} seatName="Claude Code" stub={false} onChanged={() => {}} compact
      run={{ session: { id: RUN, status: 'awaiting_human' }, units: [] } as never} />);
  };
  afterEach(() => useGateActionStore.setState({ byGate: {} }));

  it('says Needs a decision while the person has not answered', async () => {
    draw();
    await waitFor(() => expect(screen.getByTestId('artifact-proposal-outcome').textContent).toBe('Needs a decision'));
  });
  it('says the run is taking the answer once the person has chosen (queued, sending or landed), never Needs a decision', async () => {
    useGateActionStore.setState({ byGate: { [RUN]: { ...IDLE_GATE_ACTION, queued: true } } });
    draw();
    await waitFor(() => expect(screen.getByTestId('artifact-proposal-outcome').textContent).toBe('Waiting for the run to take your answer'));
    expect(screen.getByTestId('artifact-proposal-outcome').textContent).not.toContain('Needs a decision');
  });
});
