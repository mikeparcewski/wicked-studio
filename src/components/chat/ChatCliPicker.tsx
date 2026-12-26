import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { healthText } from '../../board/rowHeadline.js';
import { ChevronDown } from 'lucide-react';
import type { CliOption } from '../../board/chatCli.js';
import { OPT_IN_NOTE } from '../../store/composerSeats.js';

/** The menu's width (as the stylesheet's `.wk-chatcli-menu`) and the gap it keeps from the dock's edge. */
const MENU_W = 300;
const MENU_EDGE_PX = 8;

/**
 * The system chat's CLI picker (DES-SYSTEM-CHAT §5): one answering CLI. The menu lists every CLI; one
 * that cannot answer now is greyed out and says why, with Sign in when signing in is the fix. Fixed once
 * the chat is open (that chat's CLI answers it).
 */
export function ChatCliPicker({ options, value, onChange, locked, onSignIn, moreHelpersHref, moreHelpersLabel = 'Sign in to more CLIs' }: {
  options: readonly CliOption[];
  value: string | null;
  onChange: (key: string) => void;
  locked: boolean;
  /** Go to the Agents page's sign-in for a CLI (the window stays as it is). */
  onSignIn?: (path: string) => void;
  /** A single setup link when the caller only lists signed-in helpers. */
  moreHelpersHref?: string;
  moreHelpersLabel?: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const menuRows = () => Array.from(boxRef.current?.querySelectorAll<HTMLElement>(
    '[role="menuitemradio"]:not(:disabled), .wk-chatcli-signin',
  ) ?? []);
  // The menu opens leftward from the picker. Beside past chats the dock is narrower than the menu, so it
  // takes only the room up to the dock's left edge (the dock clips anything that runs past it).
  const [menuW, setMenuW] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const box = boxRef.current;
    const dock = box?.closest('[data-testid="assist-dock"]') ?? null;
    if (box === null || dock === null) { setMenuW(null); return; }
    const room = Math.floor(box.getBoundingClientRect().right - dock.getBoundingClientRect().left - MENU_EDGE_PX);
    setMenuW(room > 0 && room < MENU_W ? room : null);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent): void => { if (boxRef.current !== null && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      if (boxRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const chosen = options.find((o) => o.key === value) ?? null;
  const name = chosen?.label ?? (options.length === 0 ? 'No helper' : 'Pick a helper');
  return (
    <div ref={boxRef} className="wk-chatcli" data-no-drag>
      <button
        ref={triggerRef}
        type="button"
        data-testid="chat-cli"
        data-key={value ?? ''}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Answering helper: ${name}${locked ? ' (set for this chat)' : ''}`}
        title={locked ? `${name} answers this chat — start a new chat to ask another helper` : 'Which helper answers'}
        disabled={locked}
        onClick={(event) => {
          // WebKit pointer clicks can leave focus outside the picker. Escape only
          // restores focus while the picker owns it.
          event.currentTarget.focus();
          setOpen((v) => !v);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const last = event.key === 'ArrowUp';
          setOpen(true);
          requestAnimationFrame(() => menuRows().at(last ? -1 : 0)?.focus());
        }}
        className="wk-chatcli-btn"
      >
        <span className="wk-chatcli-name">{name}</span>
        {!locked && <ChevronDown size={12} aria-hidden />}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="Answering helper" data-testid="chat-cli-menu" className="wk-chatcli-menu" style={menuW !== null ? { width: menuW } : undefined}
          onKeyDown={(event) => {
            const rows = menuRows();
            const current = rows.indexOf(document.activeElement as HTMLElement);
            if (current < 0) return;
            const next = event.key === 'ArrowDown' ? (current + 1) % rows.length
              : event.key === 'ArrowUp' ? (current + rows.length - 1) % rows.length
              : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            rows[next]?.focus();
          }}>
          {options.map((o) => (
            <div key={o.key} className="wk-chatcli-row" data-ok={o.ok ? 'true' : 'false'}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={o.key === value}
                data-testid="chat-cli-option"
                data-key={o.key}
                disabled={!o.ok}
                aria-describedby={o.reason !== null ? `chat-cli-why-${o.key}` : undefined}
                onClick={() => { onChange(o.key); setOpen(false); triggerRef.current?.focus(); }}
                className="wk-chatcli-option"
              >
                <span aria-hidden className="wk-chatcli-check">{o.key === value ? '✓' : ''}</span>
                <span className="wk-chatcli-label">{o.label}</span>
                {o.optIn && o.ok && <span className="wk-chatcli-why">{OPT_IN_NOTE}</span>}
                {o.reason !== null && <span id={`chat-cli-why-${o.key}`} data-testid="chat-cli-why" className="wk-chatcli-why">{healthText(o.reason)}</span>}
              </button>
              {o.signInPath !== null && (
                <a
                  href={o.signInPath}
                  data-testid="chat-cli-signin"
                  className="wk-link wk-chatcli-signin"
                  onClick={(e) => {
                    if (onSignIn === undefined || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    setOpen(false);
                    onSignIn(o.signInPath!);
                  }}
                >
                  Sign in
                </a>
              )}
            </div>
          ))}
          {moreHelpersHref !== undefined && (
            <a href={moreHelpersHref} role="menuitem" className="wk-chatcli-signin wk-chatcli-more" onClick={(event) => {
              if (onSignIn === undefined || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              event.preventDefault();
              setOpen(false);
              onSignIn(moreHelpersHref);
            }}>{moreHelpersLabel}</a>
          )}
        </div>
      )}
    </div>
  );
}
