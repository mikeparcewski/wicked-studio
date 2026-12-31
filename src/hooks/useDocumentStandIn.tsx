import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import type { ArtifactProposal, ProposalEdits } from '../api/chatArtifacts-wire.js';
import { foldChatProposals, shownProposal, type ProposalEntry } from '../board/artifactProposal.js';
import { DOCUMENT_CHANGED, DOCUMENT_UNREAD, documentStandInWords, EVERY_JOB_SAVED, oneHelperDocument, standInStartEdits, startsAs } from '../board/documentStandIn.js';
import { seatKeyName } from '../board/seatNames.js';
import type { StandInChoiceLineId } from '../board/standIn.js';
import { StandInChoiceCard } from '../components/StandInChoice.js';
import { getCachedRoster } from '../store/rosterCache.js';
import { AGENTS_PATH } from './useRoute.js';

/** The card as crew holds it now; `null` when it could not be read. An ended chat's records are in its kept history. */
async function readCard(chatId: string, pid: string): Promise<ProposalEntry | null> {
  const find = (records: unknown): ProposalEntry | null => (Array.isArray(records) ? foldChatProposals(records).find((e) => e.pid === pid) ?? null : null);
  const live = await api.getChat(chatId).then((d) => find((d as { messages?: unknown }).messages), () => null);
  return live ?? api.getChatMessages(chatId).then((r) => find(r.messages), () => null);
}

/** The helper as Studio names it; before its list is read, as crew names it on this card ("Claude Code: writes, then …"). */
const helperName = (p: ArtifactProposal): string => {
  const key = p.helpers?.seats[0] ?? '';
  const roster = getCachedRoster() ?? [];
  return roster.some((seat) => seat.key === key) ? seatKeyName(key, roster) : /^([^:]+): /u.exec(p.helpers?.label ?? '')?.[1] ?? seatKeyName(key, roster);
};

const goTo = (path: string): void => {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

/**
 * One helper would check its own work on a document from a chat: crew refused the Start and asks the person
 * (`board/documentStandIn.ts`). Shared by the two places that answer such a card: `ArtifactProposalCard` and the job
 * passage. The question stands only while the card on screen is the one crew asked about; the person's press counts for
 * this job, and the card is read once more right before it is sent. Nothing here allows anything by itself.
 */
export function useDocumentStandIn({ chatId, shown, open, letChange, box, startSelector, send, onMoved, testId, withText = false }: {
  chatId: string;
  /** The proposal on screen. */
  shown: ArtifactProposal;
  /** Its Start is open (not starting, answered or replaced). */
  open: boolean;
  letChange: ReadonlySet<string>;
  /** The card, for its focus. */
  box: React.RefObject<HTMLElement | null>;
  /** The card's own Start, which gets the focus on Back. */
  startSelector: string;
  /** Start with the person's OK (`standIns: true`) and these words. */
  send: (edits: ProposalEdits) => Promise<unknown>;
  /** The read right before the press found another card: draw it. */
  onMoved: (read: ProposalEntry) => void;
  testId: string;
  /** The card does not show its brief: the question does, so what would start is always in view. */
  withText?: boolean;
}): {
  /** Crew refused a Start of this card and asks about `asked`, which is what it would start. */
  ask: (asked: ArtifactProposal) => void;
  /** Another answer is on its way: the question and what was said about it go. */
  clear: () => void;
  asking: boolean;
  /** The question, or `null`: the host hides its own Start while it shows. */
  card: React.ReactElement | null;
  /** What is said beside the card: mounted while the card is open. */
  notes: React.ReactElement | null;
} {
  // `from`: what was on screen when crew asked. `seen`: the card crew asked about has been drawn.
  const [asked, setAsked] = useState<{ id: number; as: string; from: string; seen: boolean } | null>(null);
  const ids = useRef(0);
  const [said, setSaid] = useState<string | null>(null);
  const [allowing, setAllowing] = useState(false);
  const running = useRef(false);
  const group = useRef<HTMLElement | null>(null);
  const as = startsAs(shown);
  const mine = oneHelperDocument(shown);
  const asking = asked !== null && open && mine && as === asked.as;
  const everyJob = useEveryJobSaved(open && mine);

  const onScreen = useRef<{ as: string; asking: boolean } | null>(null);
  useEffect(() => {
    onScreen.current = { as, asking };
    return () => { onScreen.current = null; };
  }, [as, asking]);

  useEffect(() => {
    if (asked === null) return;
    if (asking) {
      if (!asked.seen) setAsked({ ...asked, seen: true });
      return;
    }
    // Crew's newer card is still on its way to the screen.
    if (!asked.seen && (!open || as === asked.from)) return;
    // Another tab or a newer version changed it: the person looks again before anything starts.
    setAsked(null);
    if (open) setSaid(DOCUMENT_CHANGED);
  }, [asked, asking, open, as]);

  // The pressed Start is gone from the page: the question takes its focus, never one a person has put elsewhere.
  useEffect(() => {
    const at = document.activeElement;
    if (asking && (at === null || at === document.body || box.current?.contains(at) === true)) group.current?.focus();
  }, [asking, box]);
  const back = useRef(false);
  useEffect(() => {
    if (asked !== null || !back.current) return;
    back.current = false;
    box.current?.querySelector<HTMLElement>(startSelector)?.focus();
  }, [asked, box, startSelector]);

  const allow = async (): Promise<void> => {
    if (!asking || running.current) return;
    const pressed = as;
    const answering = asked?.id;
    running.current = true;
    setAllowing(true);
    setSaid(null);
    try {
      const read = await readCard(chatId, shown.pid);
      const now = onScreen.current;
      // Closed, or changed while it was read: the card says so itself.
      if (now === null || !now.asking || now.as !== pressed) return;
      if (read === null) { setSaid(DOCUMENT_UNREAD); return; }
      if (read.state !== 'open' || startsAs(shownProposal(read)) !== pressed) {
        setAsked(null);
        if (read.state === 'open') setSaid(DOCUMENT_CHANGED);
        onMoved(read);
        return;
      }
      await send(standInStartEdits(shown, letChange));
      // Refused for another reason: the OK was for that Start, and the next one asks again.
      setAsked((a) => (a?.id === answering ? null : a));
    } finally {
      running.current = false;
      setAllowing(false);
    }
  };
  const choose = (id: StandInChoiceLineId): void => {
    if (id === 'job') void allow();
    else if (id === 'sign_in') goTo(AGENTS_PATH);
    else {
      back.current = true;
      setSaid(null);
      setAsked(null);
    }
  };

  return {
    ask: (p) => {
      setSaid(null);
      ids.current += 1;
      setAsked({ id: ids.current, as: startsAs(p), from: as, seen: false });
    },
    clear: () => {
      setSaid(null);
      setAsked(null);
    },
    asking,
    card: asking ? (
      <>
        {withText && (
          <p className="wk-standin-choice-text" data-testid={`${testId}-text`}><b>What would start:</b> {shown.what.title}{shown.brief !== null && shown.brief.trim() !== '' ? `: ${shown.brief}` : ''}</p>
        )}
        <StandInChoiceCard words={documentStandInWords(shown, helperName(shown))}
        busy={allowing ? 'job' : null} error={null} onChoose={choose} testId={testId} groupRef={group} />
      </>
    ) : null,
    notes: open && mine ? (
      <>
        {/* Mounted before it says anything: heard also when the question did not take the focus. */}
        <p role="status" className="wk-sr-only" data-testid={`${testId}-status`}>
          {asking ? 'Nothing started. This document needs your answer: the same helper would check its own work.' : ''}
        </p>
        {said !== null && <p role="alert" className="wk-proposal-error" data-testid={`${testId}-said`}>{said}</p>}
        {everyJob && !asking && <p className="wk-proposal-note" data-testid={`${testId}-every`}>{EVERY_JOB_SAVED}</p>}
      </>
    ) : null,
  };
}

/** Whether the person allowed stand-in checks for every job (Settings), read while a one-helper document's card is open.
 *  An unread setting says nothing: crew decides at Start either way. */
function useEveryJobSaved(on: boolean): boolean {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    api.getSettings().then(({ settings }) => {
      if (live) setSaved((settings as { standInReview?: unknown }).standInReview === 'always');
    }, () => { /* unread: nothing is claimed */ });
    return () => { live = false; };
  }, [on]);
  return on && saved;
}
