import { useEffect } from 'react';
import { Mic } from 'lucide-react';
import { useCapabilities } from '../../store/capabilities.js';
import { openVoice } from '../../voice/controller.js';

/** The mic beside a composer's Send (DES-VOICE §2a; operator 2026-10-31: in EVERY composer). Shown whenever crew has
 *  voice (`capabilities.voice`): it opens voice mode's modal, which offers setup first when the engine or model is not
 *  ready. ⌥V does the same from anywhere. `focus`: the run this composer is on, so "show me this job" means it. */
export function VoiceMicButton({ size = 'sm', testId = 'voice-open', focus = null, keepFocus = false, loadingContext = false }: {
  size?: 'sm' | 'xs'; testId?: string; focus?: string | null; keepFocus?: boolean; loadingContext?: boolean;
}): React.ReactElement | null {
  const voice = useCapabilities((s) => s.voice);
  const loaded = useCapabilities((s) => s.loaded);
  useEffect(() => { if (!loaded) void useCapabilities.getState().load(); }, [loaded]);
  if (!voice) return null;
  return (
    <button
      type="button"
      data-testid={testId}
      className={`wk-btn wk-btn--secondary ${size === 'xs' ? 'wk-voice-micbtn--xs' : 'wk-btn--sm'} wk-voice-micbtn shrink-0`}
      onClick={() => void openVoice({ focus, keepFocus })}
      disabled={loadingContext}
      title={loadingContext ? 'Loading conversation for Voice mode' : 'Voice mode (⌥V)'}
      aria-label="Voice mode"
      aria-keyshortcuts="Alt+V"
    >
      <Mic size={size === 'xs' ? 13 : 15} aria-hidden />
      {size === 'sm' && <span>Voice</span>}
    </button>
  );
}
