import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { api } from '../../api/client.js';
import { conversationPath } from '../../board/sessionModel.js';
import { ChatThread, replayTranscript, type Msg } from '../ChatThread.js';

export type Opinion = { key: string; name: string; chatId?: string; error?: string; appVersion?: number | undefined; stale?: boolean | undefined };

export function ReplyStatus({ name }: { name: string }): React.ReactElement {
  return <p role="status" className="wk-chatws-reply-status"><LoaderCircle size={14} aria-hidden /> {name} is answering…</p>;
}

export function OpinionReply({ opinion }: { opinion: Opinion }): React.ReactElement {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState(opinion.error);
  useEffect(() => {
    const id = opinion.chatId;
    if (id === undefined) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read(chatId: string) {
      try {
        const result = await api.getChatMessages(chatId);
        if (!live) return;
        const answers = replayTranscript(result.messages).messages.filter((item) => item.kind === 'seat');
        // Crew may stage the chat history before the responding seat has written a reply.
        setMessages(answers);
        if (answers.length === 0) {
          if (result.chat.status === 'closed') setError(`${opinion.name}’s thread closed before a reply arrived.`);
          else timer = setTimeout(() => { void read(chatId); }, 1200);
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : 'Could not read the reply.');
      }
    }
    void read(id);
    return () => { live = false; clearTimeout(timer); };
  }, [opinion.chatId, opinion.name]);
  return <div className="wk-chatws-opinion">
    {opinion.appVersion !== undefined && <p className="wk-chatws-side-prompt">App v{opinion.appVersion}{opinion.stale === true ? ' · Earlier version' : ''}</p>}
    {error !== undefined ? <p role="alert">{error}</p> : messages.length > 0
      ? <ChatThread messages={messages} view="full" layout="list" seatOrder={[]} items={[]} compactReplies /> : <ReplyStatus name={opinion.name} />}
    {opinion.chatId !== undefined && (messages.length > 0 || error !== undefined) && <a className="wk-link wk-chatws-thread-link" href={conversationPath({ conversation: opinion.chatId })}>Open {opinion.name}’s thread</a>}
  </div>;
}
