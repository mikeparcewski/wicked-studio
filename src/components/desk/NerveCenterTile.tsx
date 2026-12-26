import { healthText } from '../../board/rowHeadline.js';
import { Activity, TriangleAlert } from 'lucide-react';
import { toneWord } from '../../board/nerveCenter.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useNerveState } from '../../hooks/useNerveState.js';

/** Where Nerve Center lives. `/health` redirects here. */
export const NERVE_CENTER_PATH = '/watch';

/**
 * THE NERVE CENTER TILE (DES-SYSTEM-VIEW, "The rail entry"): ONE label pinned to the bottom of the
 * rail, larger than every other rail item, replacing the separate Health and Watchtower links. The
 * WHOLE tile takes the state colour (theme tokens `--nc-*`, AA text on each fill): a soft green fill
 * when all clear, solid amber when something needs a look, solid red when work is blocked; red
 * pulses once when it turns red. One line (operator 2026-12-23): the light and the name. Colour is never
 * the only signal: a badge counts what needs a look (`NerveState.count`), the light is a warning sign when there is
 * nothing to count, the words show beside the tile on hover and on keyboard focus, and the accessible name carries the state.
 *
 * Green only over a fresh, successful read (`nerveState`): a failed or stale read is yellow; a read that
 * has not answered yet is neutral grey (no verdict). The words are a summary ("disk low · 1 needs you"),
 * never an item's title.
 *
 * `compact` (the rail folded to icons, operator 2026-11-04: "nerve center should have colored icon too"): the
 * same tile at icon size, filled the same way by the same state, its words beside it on hover and focus.
 */
export function NerveCenterTile({ navigate, pathname, waitingOnYou, needs, compact = false }: {
  navigate: Navigate;
  pathname: string;
  /** The Desk's settled needs-you count (an older crew's "run waiting on you"). */
  waitingOnYou: number;
  /** Whether that count has settled (`useSettledNeeds`'s phase). It never changes the verdict; it is written as
   *  `data-needs`, so a check compares tones only once the count they fold has settled (studio#949). */
  needs?: 'loading' | 'complete' | 'partial';
  compact?: boolean;
}): React.ReactElement {
  const state = useNerveState(waitingOnYou);
  const here = pathname === NERVE_CENTER_PATH || pathname === '/health';
  // While crew has not answered yet the tile is neutral: no verdict, in colour or in words.
  // The quiet note (a CLI nobody set up) rides the name and tooltip of a green tile; it never colours
  // the tile, and never crowds a tile that has something to act on.
  const note = state.read === 'fresh' && state.tone === 'green' && state.info != null ? state.info : null;
  const info = note !== null ? `. ${note}` : '';
  const label = state.read === 'checking' ? `${PAGE_NAMES.watch}: ${healthText(state.words)}` : `${PAGE_NAMES.watch}: ${healthText(state.words)} — ${toneWord(state.tone)}${info}`;
  // Something is wrong but there is nothing to count (live updates paused, crew not answering): a sign, never a number.
  const Light = state.count === 0 && state.read !== 'checking' && state.tone !== 'green' ? TriangleAlert : Activity;
  return (
    <a
      href={NERVE_CENTER_PATH}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(NERVE_CENTER_PATH);
      }}
      data-testid="desk-rail-nerve"
      data-nav-dest="watch"
      data-tone={state.tone}
      data-read={state.read}
      data-needs={needs}
      data-info={note !== null ? healthText(note) : undefined}
      aria-current={here ? 'page' : undefined}
      aria-label={healthText(label)}
      data-rail-heading={compact ? 'watch' : undefined}
      className={`wk-nc-tile${compact ? ' wk-nc-tile--icon' : ''}`}
    >
      <span aria-hidden data-testid="nerve-center-light" data-tone={state.tone} className="wk-nc-light">
        <Light size={compact ? 15 : 13} strokeWidth={2.5} />
      </span>
      {!compact && <span className="wk-nc-name">{PAGE_NAMES.watch}</span>}
      {state.count > 0 && <span aria-hidden data-testid="nerve-center-badge" className="wk-nc-badge">{state.count}</span>}
      {/* The overview, on hover and on keyboard focus. The link's name already says it, so it is not read twice. */}
      <span aria-hidden data-testid="nerve-center-overview" className="wk-nc-overview">
        <span data-testid="nerve-center-words" className="wk-nc-words">{healthText(state.words)}</span>
        {note !== null && <span className="wk-nc-note">{healthText(note)}</span>}
      </span>
    </a>
  );
}
