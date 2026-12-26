import { api } from './client.js';
import { ApiError } from './errors.js';
import { CHAT_ATTACHMENT_LIMITS, type ChatAttachmentError } from './chatHistory-wire.js';

/** Refuse an upload crew would refuse, before anything is opened: too many, too big, or a type the
 *  seat cannot read (images, UTF-8 text and pdfs). The daemon still decides. */
export function checkUpload(files: readonly File[], limits = CHAT_ATTACHMENT_LIMITS): void {
  if (files.length > limits.maxFiles) throw new Error(`Attach at most ${limits.maxFiles} files to one message (${files.length} attached).`);
  // Rounded UP, so a file just over a limit never reads as exactly the limit.
  const mb = (n: number): string => `${Math.ceil((n / (1024 * 1024)) * 10) / 10} MB`;
  const big = files.find((f) => f.size > limits.maxFileBytes);
  if (big !== undefined) throw new Error(`${big.name} is ${mb(big.size)}; one file can be at most ${mb(limits.maxFileBytes)}.`);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > limits.maxMessageBytes) throw new Error(`These files come to ${mb(total)}; one message can carry at most ${mb(limits.maxMessageBytes)}.`);
  const readable = (t: string): boolean => /^image\/(png|jpeg|gif|webp)$/.test(t) || t.startsWith('text/') || t === 'application/pdf';
  const odd = files.find((f) => f.type !== '' && !readable(f.type));
  if (odd !== undefined) throw new Error(`${odd.name} can't be read by the chat: attach an image, a text file or a pdf.`);
}

/** Upload a message's files to its chat; their ids ride the send. A refusal reads in crew's words. */
export async function uploadChatFiles(chatId: string, files: readonly File[]): Promise<string[] | undefined> {
  if (files.length === 0) return undefined;
  const res = await api.uploadChatAttachments(chatId, files).catch((e: unknown) => {
    const body = e instanceof ApiError && typeof e.body === 'object' && e.body !== null ? (e.body as Partial<ChatAttachmentError>) : null;
    throw new Error(typeof body?.error === 'string' && body.error !== '' ? `The upload was refused — ${body.error}` : `The upload failed — ${e instanceof Error ? e.message : String(e)}`);
  });
  return res.attachments.map((a) => a.id);
}
