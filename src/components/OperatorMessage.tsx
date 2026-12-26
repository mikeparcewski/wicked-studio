import { useState } from 'react';
import { useDisplayText } from '../hooks/useHomePath.js';
import { splitAskContext } from '../board/askPack.js';

/**
 * The operator's own message in a transcript (studio#468). Ask sends a context pack with the first
 * message — the route, run counts, the daemon's diagnostics — and the daemon stores it as part of
 * that message. What the operator typed is what the transcript shows; the pack is one quiet line
 * that opens to show what was sent (with paths under the home directory as `~/…` in the default
 * layer — a transcript stored before the pack dropped its paths still holds them).
 *
 * Phrasing content only (a button and spans), so it sits inside a bubble's `<p>` or `<div>` alike.
 */
export function OperatorMessage({ text, compact = false }: { text: string; compact?: boolean }): React.ReactElement {
  const showText = useDisplayText();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { typed, pack } = splitAskContext(text);
  const lines = typed.split('\n');
  const long = compact && (typed.length > 900 || lines.length > 9);
  const shown = long && !expanded ? lines.slice(0, 7).join('\n').slice(0, 560).trimEnd() + '…' : typed;
  // Privacy (e2e-1105): a run's first message is crew's intent, which can name a file under the home folder.
  return (
    <>
      {showText(shown)}
      {long && <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm wk-user-message-toggle" aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}>{expanded ? 'Show less' : 'Show full message'}</button>}
      {pack !== null && <span data-testid="context-sent" data-open={open} className="wk-context-sent">
        <button type="button" data-testid="context-sent-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="wk-since-toggle">
          {open ? 'Hide what studio sent with this' : 'Sent with studio’s context'}
        </button>
        {open && <span data-testid="context-sent-pack" className="wk-context-pack">{showText(pack)}</span>}
      </span>}
    </>
  );
}
