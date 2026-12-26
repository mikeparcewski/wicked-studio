import type { ChatContextAppearance } from '../api/chatArtifacts-wire.js';
import { effectiveAppearance, useAppearanceStore } from './appearance.js';

/** `context.appearance`: the five scalars the tab shows (a theme preview included), and the preview's name. */
export function appearanceContext(chatId?: string | null): ChatContextAppearance {
  const st = useAppearanceStore.getState();
  const preview = chatId === undefined || st.preview?.chatId === chatId ? st.preview : null;
  const a = effectiveAppearance({ appearance: st.appearance, preview });
  return {
    theme: a.theme, accent_h: a.accent_h, accent_s: a.accent_s, accent_l: a.accent_l,
    ambient: a.ambient === true, ambient_still: a.ambient_still === true,
    ...(preview !== null ? { previewOf: preview.name.slice(0, 120) } : {}),
  };
}
