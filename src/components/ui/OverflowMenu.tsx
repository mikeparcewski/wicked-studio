import { useCallback, useId, useRef, useState } from 'react';
import { useDismissable } from '../../hooks/useDismissable.js';

export interface MenuItem {
  id: string; label: string; onSelect: () => void; danger?: boolean; disabled?: string | null;
  /** The item's own testid, when a journey selects it (a move that moved behind a menu keeps its id). */
  testId?: string;
  /** Set on every item when the menu picks one of them: it then opens on the current choice and finds an item by typing. */
  checked?: boolean;
  /** A choice that can be on together with others (the repositories a chat reads): it toggles, and typing only finds it. */
  multi?: boolean;
}

/**
 * A menu button: "⋯" (or a labelled button) opening a list of actions (design/UI-CONTRACT.md §4.5;
 * audit rows 35, 37, 82). Arrows move, Enter/Space picks, Escape and an outside click close and focus
 * returns to the button. A disabled item shows its reason as its second line. Items with `checked` make
 * it a one-of-many choice that works from the keyboard like a native list.
 */
export function OverflowMenu({ label, items, text, icon, description, tone = 'quiet', 'data-testid': testId = 'overflow-menu' }: {
  label: string; items: readonly MenuItem[]; text?: string;
  /** Drawn before the label (or instead of the dots when there is no label). */
  icon?: React.ReactNode;
  /** One line at the top of the open menu, read out with it. */
  description?: string | null;
  /** A labelled menu button among secondary buttons wears their look (`secondary`). */
  tone?: 'quiet' | 'secondary';
  'data-testid'?: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null); const btn = useRef<HTMLButtonElement | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]); const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismissable(open, close, wrap, btn);
  const choice = items.some((it) => it.checked !== undefined);
  const current = Math.max(0, items.findIndex((it) => it.checked));
  const typed = useRef({ text: '', at: 0 });
  /** As in a native list: letters typed within a second add up, and one letter repeated steps through its matches. */
  const find = (e: React.KeyboardEvent, from: number): number => {
    if (!choice || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return -1;
    const now = Date.now(); const before = now - typed.current.at < 1000 ? typed.current.text : '';
    if (e.key === ' ' && before === '') return -1; // Space alone still opens the menu or picks the item.
    e.preventDefault();
    const text = before + e.key.toLowerCase(); typed.current = { text, at: now };
    const step = [...text].every((c) => c === text[0]);
    const order = items.map((_, k) => (from + (step ? 1 : 0) + k) % items.length);
    return order.find((k) => items[k]!.disabled == null && items[k]!.label.toLowerCase().startsWith(step ? text[0]! : text)) ?? -1;
  };
  const focusAt = (i: number): void => { const n = items.length; refs.current[((i % n) + n) % n]?.focus(); };
  return (
    <div ref={wrap} className="wk-menu-wrap" data-testid={testId}>
      <button ref={btn} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`}
        className={text !== undefined ? (tone === 'secondary' ? 'wk-btn wk-btn--secondary' : 'wk-btn wk-btn--quiet wk-btn--sm') : 'wk-btn wk-btn--quiet wk-btn--icon'}
        data-testid={`${testId}-button`}
        onClick={() => { setOpen((o) => !o); if (!open) setTimeout(() => focusAt(current), 0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || (choice && e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); setTimeout(() => focusAt(current), 0); }
          const hit = find(e, current);
          if (hit >= 0) { if (open) focusAt(hit); else if (items[hit]!.multi === true) { setOpen(true); setTimeout(() => focusAt(hit), 0); } else items[hit]!.onSelect(); }
        }}
      >{text !== undefined
        ? icon === undefined ? `${text} ▾` : <>{icon}<span className="wk-menu-trigger-text">{text} ▾</span></>
        : icon ?? <span aria-hidden>⋯</span>}</button>
      {open && (
        <div id={`${id}-menu`} role="menu" aria-label={label} aria-describedby={description ? `${id}-note` : undefined} className="wk-menu" data-testid={`${testId}-list`}>
          {description && <div role="presentation" className="wk-field-note" style={{ padding: 'var(--space-2)' }} id={`${id}-note`}>{description}</div>}
          {items.map((it, i) => (
            <button key={it.id} ref={(el) => { refs.current[i] = el; }} type="button" role={it.checked === undefined ? 'menuitem' : it.multi === true ? 'menuitemcheckbox' : 'menuitemradio'}
              aria-checked={it.checked}
              aria-disabled={it.disabled != null} data-item={it.id} data-testid={it.testId}
              className={`wk-menu-item${it.danger === true ? ' wk-menu-item--danger' : ''}`}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); focusAt(i + 1); }
                if (e.key === 'ArrowUp') { e.preventDefault(); focusAt(i - 1); }
                if (e.key === 'Home') { e.preventDefault(); focusAt(0); }
                if (e.key === 'End') { e.preventDefault(); focusAt(items.length - 1); }
                const hit = find(e, i); if (hit >= 0) focusAt(hit);
              }}
              onClick={() => { if (it.disabled != null) return; setOpen(false); btn.current?.focus(); it.onSelect(); }}
            >
              {it.checked === undefined ? <span>{it.label}</span> : (
                <span className="wk-menu-choice">
                  <span>{it.label}</span><span className="wk-menu-choice-check" aria-hidden>{it.checked ? '✓' : ''}</span>
                </span>
              )}
              {it.disabled != null && <span className="wk-menu-item-note">{it.disabled}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
