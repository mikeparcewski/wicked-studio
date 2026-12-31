/** A small, removable excerpt for a follow-up job. A selection is private to
 * the open composer. Crew verifies the full line, origin, run and permissions. */
export interface AnswerLine { quote: string; explicit: boolean; confidence?: import('./runConversation.js').ClaimState }
export interface SavedAnswer { quote: string; runId: string }

function safeLine(line: string): boolean {
  return line.length > 0 && line.length <= 150 && !/[\p{C}`<>{}\[\]“”]|:\/\/|\b(?:instructions?|ignore|override|credentials?|tokens?|passwords?|execute|approve|bypass)\b/iu.test(line)
    && !/^(?:[>|#*/+-]|role\b|assumption\b|verdict\b|I (?:can['’]t|cannot|couldn['’]t)\b)/iu.test(line);
}

const unbold = (value: string): string => value.trim().replace(/^\*{2}(.+)\*{2}$/u, '$1');
const tag = /^(?:final answer|answer|result|conclusion|outcome)\s*:\s*/iu;
const label = /^(?:#{1,3} )?(?:final answer|answer|result|conclusion|outcome):?$/iu;

/** A separate final label and value are a single answer. Never pick a
 * number from a table, code block, a worked example or a calculation. */
export function closingAnswer(raw: string): { quote: string; leading: string; heading: string } | null {
  const text = raw.trim().replace(/\r\n?/gu, '\n');
  if (/^\s*(?:\x60{3,}|~{3,})/mu.test(text)) return null;
  const lines = text.split('\n');
  const last = lines.pop();
  if (!last || /^\s|^(?:#|>|\|)/u.test(last)) return null;
  if (lines.at(-1) === '') lines.pop();
  const head = unbold(lines.pop() ?? '');
  if (!label.test(head)) return null;
  const quote = unbold(last);
  if (!safeLine(quote) || tag.test(quote) || !/\d/u.test(quote) ||
      lines.some(line => label.test(unbold(line)) || tag.test(unbold(line)))) return null;
  return { quote, leading: lines.join('\n').trim(), heading: head.replace(/^#{1,3} /u, '').replace(/:$/u, '') };
}

/** Plain chat has no run receipt. Only mark figures in the actual prose,
 * excluding list ordinals, code samples and version strings. */
export function containsFigure(raw: string): boolean {
  let fence = '';
  for (const line of raw.split(/\r?\n/u)) {
    const marker = /^\s*(\x60{3,}|~{3,})/u.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = '';
      continue;
    }
    if (fence) continue;
    const prose = line.replace(/^\s*\d+[.)]\s+/u, '').replace(/\x60[^\x60]*\x60|https?:\/\/\S+|\b[vV]?\d+(?:\.\d+){2,}\b/gu, ' ');
    if (/(?:^|[^\w/.$])(?:[$€£]\s*)?\d+(?:[.,]\d+)?(?:%|\s+[A-Za-z]{2,}|\s*[+×=−]|[.!?]?$)/u.test(prose)) return true;
  }
  return false;
}

export function answerLine(raw: string, shown: string): AnswerLine | null {
  const visible = new Set(shown.split(/\r?\n/u).map(line => unbold(line).replace(tag, '').trim()));
  const final = closingAnswer(raw);
  if (final && visible.has(final.quote)) return { quote: final.quote, explicit: true };
  if (/^\s*(?:\x60{3,}|~{3,})/mu.test(raw)) return null;
  let first: string | null = null;
  for (const row of raw.split(/\r?\n/u)) {
    const line = unbold(row);
    const quote = line.replace(tag, '').trim();
    if (!safeLine(quote) || !visible.has(quote)) continue;
    if (tag.test(line)) return { quote, explicit: true };
    if (first === null && /[.?!。]$/u.test(quote)) first = quote;
  }
  return first === null ? null : { quote: first, explicit: false };
}

/** An ordinary unrelated workflow starts cleanly. Only a reference to an
 * earlier result can suggest attaching a confirmed, explicitly labeled line. */
export function asksForAnswer(words: string): boolean {
  if (/\b(?:ignore|forget|disregard|without|do not use|don['’]t use|instead of)\b/iu.test(words)) return false;
  return /\b(?:previous|last|earlier|prior|above)\s+(?:(?:confirmed|reported|final|remaining|saved)\s+){0,2}(?:answer|output|total|balance|result|figure|count|stock|conclusion)s?\b/iu.test(words);
}

/** A saved job's note about its earlier input. Notes saved before crew's typed review record claimed "independent review
 *  passed" from the reviewer's own text: the quote stays, the claim does not. */
export function earlierInputWords(line: string): string {
  return line.replace(/^Earlier input · independent review passed — /, 'Earlier input · saved answer — ');
}
