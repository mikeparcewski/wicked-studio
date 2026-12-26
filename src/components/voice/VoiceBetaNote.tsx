/** The dialog that shows the note points `aria-describedby` here, so a screen reader reads it when the dialog opens. */
export const VOICE_BETA_NOTE_ID = 'voice-beta-note';

/** Voice is in beta: said the whole time voice is open. Plain text, never focused, never in the way. */
export function VoiceBetaNote(): React.ReactElement {
  return (
    <p id={VOICE_BETA_NOTE_ID} className="wk-voice-beta" role="note" data-testid="voice-beta-note">
      <strong>Voice is in beta.</strong> When you stream, a pause of 2 seconds after “yes” confirms before you finish speaking.
      Check the job and the decision on the screen, and use the on-screen buttons for decisions.
    </p>
  );
}
