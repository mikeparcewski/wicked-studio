import { menuOwnsEscape } from '../../hooks/useDismissable.js';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, Maximize } from 'lucide-react';
import { useOptionsOverFull } from '../../store/editors.js';
import type { FullShellProps } from '../../editors/hostApi.js';
import { useHostChrome } from '../../editors/hostApi.js';

/**
 * FULL SCREEN (DES-EDITOR-PLUGIN-CONTRACT-001 §7.3; HOST-API §5): the host's shell around the card's own frame.
 * The tree is the same open or closed — header, body, drawer, in that order — so the frame passed as
 * `children` keeps its place and the iframe never re-parents (EP-D2): a playing video keeps playing.
 *
 * The header carries the card's own action set too (plugins-complete G24): Ask, Export and Options, drawn by the card
 * from the same declared actions, so opening full screen never takes a verb away. Below 600 px the header wraps
 * (tag, title and Esc on the first row) and the chat drawer lies over the artifact (G14).
 */
export function FullShell({ open, tag, title, phase, modes, mode, onMode, gateActions, actions, chat, chatNote, presenting: presentingProp, onExit, onEscape, children }: FullShellProps & {
  /** The card's actions (its declared verbs and Options), in the header. */
  actions?: ReactNode;
  /** One line between the drawer's head and its thread (its own row, so the thread and composer keep their height). */
  chatNote?: ReactNode;
  /** What the Esc KEY does (default: leave, as the Esc button does). The card closes its options over the full screen
   *  first (G24). */
  onEscape?: () => void;
}): React.ReactElement {
  const dock = useOptionsOverFull(s => s.group);
  // The iframe stays where it was mounted. The other visible surface lives outside
  // this card, so keep both branches interactive and exclude the covered workspace.
  useLayoutEffect(() => {
    if (!open) return;
    const card = shell.current?.closest<HTMLElement>('[data-testid="plugin-card"]');
    if (!card) return;
    const panel = dock ? document.querySelector<HTMLElement>('.wk-hpanel[data-over-full="true"]') : null;
    const keep = new Set<HTMLElement>();
    for (const start of [card, panel]) {
      for (let el = start; el && el !== document.body; el = el.parentElement) keep.add(el);
    }
    const muted: HTMLElement[] = [];
    for (const el of keep) {
      if (el === card || el === panel) continue;
      for (const sibling of el.children) {
        if (!(sibling instanceof HTMLElement) || keep.has(sibling) || sibling.inert || sibling.hasAttribute('inert')) continue;
        if (sibling.matches('[role="dialog"], [role="alertdialog"], [aria-live], [data-radix-portal]')) continue;
        sibling.inert = true;
        muted.push(sibling);
      }
    }
    return () => { for (const el of muted) el.inert = false; };
  }, [open, dock]);

  const chatOpen = useHostChrome((s) => s.chatOpen);
  const setChatOpen = useHostChrome((s) => s.setChatOpen);
  const exitBtn = useRef<HTMLButtonElement | null>(null);
  const shell = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  // The browser's own fullscreen, on the host's shell, only from this explicit host button (§7.3).
  const fillScreen = (): void => {
    const el = shell.current?.closest('[data-testid="plugin-card"]') ?? shell.current;
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    // The request is asynchronous: if full screen was left meanwhile, leave the browser's fullscreen too (codex h2a-r4).
    else void (el as HTMLElement | null)?.requestFullscreen?.().then(() => { if (!openRef.current && document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined); }).catch(() => undefined);
  };
  // Leaving full screen also leaves the browser's own fullscreen, so the app around it comes back (codex h2a-r2 P2).
  const leave = (): void => { if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined); onExit(); };
  const hasChat = chat !== undefined && chat !== null;
  // Presenting (the plugin's `ui.present` for THIS artifact, passed by its card; honoured only while full screen): the run
  // thread is not displayed for the audience. The drawer stays MOUNTED, only `hidden`, so a draft typed in it and its
  // scroll survive; `chatOpen` is never written. Hidden = display:none (editor-host.css), so no space, tab stop or AT node.
  const presenting = presentingProp === true;
  const drawer = open && hasChat && chatOpen;

  // Esc leaves full screen — unless something inside consumed it (an input, a menu) or the browser's own
  // fullscreen is up (Esc leaves that first).
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || menuOwnsEscape(e) || e.defaultPrevented || document.fullscreenElement) return;
      const t = e.target as HTMLElement | null;
      if (t !== null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault(); // this Esc is spent: nothing around the shell (a Made list's card) acts on it too
      (onEscape ?? onExit)();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onExit, onEscape]);

  useEffect(() => { if (open) exitBtn.current?.focus(); }, [open]);

  return (
    <div ref={shell} data-testid={open ? 'full-shell' : undefined} data-open={open ? 'true' : 'false'} className={open ? 'wk-full' : 'wk-full wk-full--closed'}>
      {open && (
        <header className="wk-full-head" data-testid="full-shell-head">
          <span className="wk-card-tag">{tag}</span>
          <span className="wk-full-title">{title}</span>
          {phase !== undefined && phase !== null && phase !== '' && <span className="wk-full-phase">{phase}</span>}
          <span className="wk-full-gap" />
          {modes !== undefined && modes !== null && (
            <span role="radiogroup" aria-label="Mode" className="wk-seg">
              {modes.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} data-testid="full-shell-mode" data-mode={m}
                  className={`wk-seg-btn${mode === m ? ' wk-seg-btn--on' : ''}`} onClick={() => onMode?.(m)}>
                  {m === 'simple' ? 'Simple' : 'Advanced'}
                </button>
              ))}
            </span>
          )}
          {actions !== undefined && actions !== null && <span className="wk-full-actions" data-testid="full-shell-actions">{actions}</span>}
          {gateActions}
          {hasChat && !presenting && (
            <button type="button" data-testid="full-shell-chat" aria-pressed={chatOpen} className="wk-host-btn" onClick={() => setChatOpen(!chatOpen)}>
              {chatOpen ? 'Hide chat' : 'Chat'}
            </button>
          )}
          <button type="button" data-testid="full-shell-fillscreen" className="wk-host-btn wk-full-icon" onClick={fillScreen} aria-label="Use the whole display" title="Use the whole display"><Maximize size={16} aria-hidden /></button>
          <button ref={exitBtn} type="button" data-testid="full-shell-exit" className="wk-host-btn wk-full-exit" onClick={leave} title="Back to the workspace (Esc)" aria-label="Back to the workspace"><ArrowLeft size={16} aria-hidden /><span>Back</span></button>
        </header>
      )}
      <div className={open ? 'wk-full-row' : 'wk-full-row wk-full-row--closed'}>
        <div className="wk-full-body">{children}</div>
        {drawer && (
          <aside data-testid="full-shell-drawer" aria-label="Chat" className="wk-full-drawer" hidden={presenting} data-presenting={presenting ? 'true' : undefined}>
            <div className="wk-full-drawer-head"><b>Chat</b> <span>the run’s own thread</span></div>
            {chatNote}
            <div className="wk-full-drawer-body">{chat}</div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** The focus back on the open full screen's Options (after the options over it close, G24). */
export function focusFullOptions(): void {
  document.querySelector<HTMLButtonElement>('[data-testid="full-shell-actions"] [data-testid="plugin-card-options"]')?.focus();
}
