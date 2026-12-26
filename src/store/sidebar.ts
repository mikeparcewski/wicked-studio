import { create } from 'zustand';

/**
 * THE SIDEBAR'S OWN STATE: whether the rail is folded to its icons (desktop only; a phone keeps its drawer). Kept in
 * this browser's localStorage under ONE versioned key, read once when the app starts, written on every change;
 * nothing goes to the daemon. An earlier sidebar also kept which headings were open under this key (`open`): that
 * part is ignored, the fold is kept. The two menus at the foot open over the page and are never remembered.
 *
 * Every storage access is wrapped: the sidebar never fails over its own memory.
 */
export const SIDEBAR_KEY = 'studio.sidebar.v1';

export interface SidebarPrefs {
  icons: boolean;
}

/** What a stored value means (never trusted: it is outside the app). */
export function parseSidebar(raw: string | null): SidebarPrefs {
  try {
    const v: unknown = raw === null ? null : JSON.parse(raw);
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) return { icons: (v as Record<string, unknown>)['icons'] === true };
  } catch {
    // Unreadable: the defaults.
  }
  return { icons: false };
}

export function readSidebar(): SidebarPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SIDEBAR_KEY);
  } catch {
    // Storage unavailable: the defaults.
  }
  return parseSidebar(raw);
}

function writeSidebar(p: SidebarPrefs): void {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, JSON.stringify({ icons: p.icons }));
  } catch {
    // Not saved: the state still holds for this page's life.
  }
}

interface SidebarStore extends SidebarPrefs {
  /** Fold the rail to its icons, or unfold it, and remember it. */
  setIcons: (icons: boolean) => void;
}

export const useSidebar = create<SidebarStore>((set, get) => ({
  ...readSidebar(),
  setIcons: (icons) => {
    if (icons === get().icons) return;
    set({ icons });
    writeSidebar({ icons });
  },
}));

/** Tests: start again from what storage holds now (what a reload reads). */
export function resetSidebar(): void {
  useSidebar.setState(readSidebar());
}
