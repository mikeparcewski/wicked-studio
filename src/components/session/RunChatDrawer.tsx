import { Fragment, useEffect, useRef, useState } from 'react';
import type { ChatCitations } from '../../api/chat-wire.js';
import { splitToolFailures } from '../../board/askThread.js';
import type { Responder } from '../../board/responder.js';
import { useNewestInView } from '../../hooks/useNewestInView.js';
import { ChatConversation } from '../chat/ChatConversation.js';
import { ChatThread } from '../ChatThread.js';
import type { SystemStatus } from '../../board/systemStatus.js';
import { TechDetails } from '../ui/index.js';

/** What a helper could not do, one plain line per distinct fact; the raw text stays behind Technical details. */
export function ToolFailures({ who, failures }: { who: string; failures: ReturnType<typeof splitToolFailures>['failures'] }): React.ReactElement | null {
  if (failures.length === 0) return null;
  return (
    <div data-testid="session-tool-failure" className="wk-session-tool-failures">
      {/* One line per distinct fact (two identical refusals read once). */}
      {[...new Set(failures.map((f) => `${who} couldn’t ${f.verb}: ${f.why}.`))].map((line) => (
        <p key={line} className="wk-session-grey wk-session-tool-failure">{line}</p>
      ))}
      <TechDetails data-testid="session-tool-failure-detail" text={failures.map((f) => f.raw)} />
    </div>
  );
}

export type DrawerEntry =
  | { kind: 'turn'; key: string; turnId: string | null; who: string; responder: Responder; text: string; ok: boolean; pending: boolean; at: number | undefined; citations: ChatCitations | undefined;
      /** crew's system status of a failed answer, shown as a status line, never as the helper's words. */
      systemStatus?: SystemStatus }
  | { kind: 'card'; key: string; waiting: boolean; node: React.ReactNode };
type Turn = Extract<DrawerEntry, { kind: 'turn' }>;

/** One reply is one reply while it streams, when it ends, and when the saved record replaces the live one. */
const replyId = (e: Turn): string => (e.turnId === null ? e.key : `${e.turnId}:${e.who}`);
const finished = (entries: readonly DrawerEntry[]): Turn[] =>
  entries.filter((e): e is Turn => e.kind === 'turn' && e.who !== 'you' && !e.pending);
const SPOKEN = 400;

/** What a screen reader hears: each reply that ends while the drawer is open, once. What was there is not read out. */
function useNewReply(entries: readonly DrawerEntry[]): string {
  const heard = useRef<Set<string> | null>(null);
  const [words, setWords] = useState('');
  useEffect(() => {
    const done = finished(entries);
    const before = heard.current;
    heard.current = new Set([...(before ?? []), ...done.map(replyId)]);
    if (before === null) return;
    const fresh = done.filter((e) => !before.has(replyId(e))).at(-1);
    if (fresh === undefined) return;
    const said = splitToolFailures(fresh.text).text.trim();
    setWords(`${fresh.responder.name} replied. ${said.length > SPOKEN ? `${said.slice(0, SPOKEN)}…` : said}`);
  }, [entries]);
  return words;
}

/**
 * The chat beside a job's full-screen editor: the same frame, messages and box as the chat and an app's chat. The
 * caller owns what is in it and where a message goes.
 */
export function RunChatDrawer({ title, whose, entries, earlier, composer }: {
  title: string;
  /** Whose conversation this is, in a few words beside the title. Where a message goes is said under the box. */
  whose: string;
  entries: readonly DrawerEntry[];
  /** Older messages are left out here; the job's page has them. */
  earlier: boolean;
  composer: React.ReactNode;
}): React.ReactElement {
  const history = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const last = entries.at(-1);
  useNewestInView(history, list, true, `${entries.length}:${last?.key ?? ''}`);
  const announced = useNewReply(entries);
  const waiting = entries.flatMap((e, i) => (e.kind === 'card' && e.waiting ? [i] : []));
  const toWaiting = (): void => {
    const card = list.current?.children[waiting[0]!];
    card?.scrollIntoView?.({ block: 'nearest' });
    card?.querySelector<HTMLElement>('button:not(:disabled), a[href]')?.focus();
  };
  return (
    <div data-testid="run-chat-drawer" className="wk-run-chat">
      <ChatConversation historyRef={history} historyLabel="Messages about this job" header={<>
        <strong title={title}>{title}</strong>
        <p data-testid="run-chat-whose">{whose}</p>
        {earlier && <p className="wk-run-chat-more">The latest messages. Go back to the job for the earlier ones.</p>}
        {waiting.length > 0 && <p className="wk-run-chat-more"><button type="button" className="wk-link" data-testid="run-chat-waiting" onClick={toWaiting}>
          {waiting.length === 1 ? '1 proposal waits for your answer' : `${waiting.length} proposals wait for your answer`}
        </button></p>}
      </>} composer={<div className="wk-chatws-compose">{composer}</div>}>
        {entries.length === 0 && <p className="wk-host-note">Nothing has been said in this run yet.</p>}
        <div ref={list} className="wk-run-chat-thread">
          {entries.map((e) => (e.kind === 'card' ? <Fragment key={e.key}>{e.node}</Fragment> : <DrawerTurn key={e.key} e={e} />))}
        </div>
      </ChatConversation>
      <p role="status" className="wk-visually-hidden" data-testid="run-chat-announce">{announced}</p>
    </div>
  );
}

function DrawerTurn({ e }: { e: Turn }): React.ReactElement {
  if (e.who === 'you') {
    return (
      <div data-testid="run-chat-turn" className="wk-chatws-round">
        <ChatThread messages={[{ kind: 'user', text: e.text }]} view="full" layout="list" seatOrder={[]} items={[]} userDetails={{ at: e.at }} />
      </div>
    );
  }
  const { text, failures } = splitToolFailures(e.text);
  return (
    <div data-testid="run-chat-turn" className="wk-chatws-round">
      {(text !== '' || failures.length === 0) && (
        <ChatThread messages={[{ kind: 'seat', cliKey: e.who, text, pending: e.pending, ok: e.ok, ...(e.at !== undefined ? { at: e.at } : {}), ...(e.citations !== undefined ? { citations: e.citations } : {}), ...(e.systemStatus !== undefined ? { systemStatus: e.systemStatus } : {}) }]}
          view="full" layout="list" seatOrder={[]} items={[]} compactReplies answerName={() => e.responder.name} />
      )}
      <ToolFailures who={e.responder.name} failures={failures} />
    </div>
  );
}
