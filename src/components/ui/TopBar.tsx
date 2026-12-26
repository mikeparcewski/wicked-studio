import type { RefObject } from 'react';
import { Search, SquarePen } from 'lucide-react';
import { WORKSPACE_OVERVIEW } from '../../board/navModel.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { goTo } from '../AnswerInThread.js';
import { openSearch } from '../../store/searchModal.js';
import { seedNewChat } from '../../board/chatMoves.js';
import { SiteBrand } from './SiteBrand.js';

/** The phone top bar (design/UI-CONTRACT.md §3): a 44x44 menu button, the brand (the site name when one is set), the Desk badge, then
 *  New (an unsent chat) and Search, as the sidebar in the drawer starts. */
export function TopBar({ onMenu, menuOpen, badge, toggleRef, ambientProject = null }: {
  onMenu: () => void; menuOpen: boolean; badge: React.ReactNode; toggleRef?: RefObject<HTMLButtonElement>;
  /** The project on screen: New starts there. */
  ambientProject?: string | null;
}): React.ReactElement {
  return (
    <header data-testid="phone-topbar" className="wk-topbar">
      <button
        ref={toggleRef} type="button" data-testid="rail-drawer-toggle" className="wk-btn wk-btn--quiet wk-btn--icon wk-topbar-menu"
        aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="rail-drawer" onClick={onMenu}
      >
        <svg aria-hidden width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
      {/* The rail's brand choice, from the one component (studio#983). */}
      <a href={WORKSPACE_OVERVIEW} data-testid="topbar-brand" className="wk-topbar-brand" aria-label={PAGE_NAMES.home}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          goTo(WORKSPACE_OVERVIEW);
        }}>
        <SiteBrand logoSize={28} nameClass="wk-topbar-brand-name" ids={{
          logo: /* testid */ 'topbar-logo', mark: /* testid */ 'topbar-mark', lettering: /* testid */ 'topbar-lettering',
          lockup: /* testid */ 'topbar-lockup', name: /* testid */ 'topbar-site-name',
        }} />
      </a>
      <span className="wk-topbar-badge">{badge}</span>
      <button type="button" data-testid="topbar-new-chat" className="wk-btn wk-btn--quiet wk-btn--icon wk-topbar-search" aria-label="New chat" title="New chat"
        onClick={() => seedNewChat(ambientProject !== null && ambientProject !== 'default' ? ambientProject : null)}>
        <SquarePen size={19} aria-hidden />
      </button>
      <button type="button" data-testid="topbar-search" className="wk-btn wk-btn--quiet wk-btn--icon wk-topbar-search" aria-label="Search" onClick={() => openSearch()}>
        <Search size={18} aria-hidden />
      </button>
    </header>
  );
}
