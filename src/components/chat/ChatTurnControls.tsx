import { useState } from 'react';
import { stopRun, useSheets } from '../../store/sheets.js';
import { InlineUndo } from '../InlineUndo.js';

export function ChatTurnControls({ runId, active, onPrepareNote }: {
  runId: string; active: boolean; onPrepareNote: (note: string) => void;
}): React.ReactElement {
  const [mode, setMode] = useState<'stop' | 'steer' | null>(null);
  const [draft, setDraft] = useState('');
  const stopping = useSheets((s) => s.stopping[runId] !== undefined);
  const [queued, setQueued] = useState(false);
  function prepareNote(): void {
    onPrepareNote(draft.trim());
    setDraft('');
    setMode(null);
  }
  return <>
    {active && mode === null && <div className="wk-chat-turn-actions" aria-label="Active turn controls" role="group">
      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setMode('steer')}>Steer next turn</button>
      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={stopping} onClick={() => setMode('stop')}>Stop</button>
    </div>}
    {active && mode === 'stop' && <div className="wk-chat-turn-actions" role="group" aria-label="Stop the run answering this turn?">
      <span>Stop the run answering this turn?</span>
      <button type="button" className="wk-btn wk-btn--sm wk-stop-btn" disabled={stopping}
        onClick={() => { setQueued(stopRun([runId], 'this conversation’s run') !== null); setMode(null); }}>Confirm stop</button>
      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={() => setMode(null)}>Keep going</button>
    </div>}
    {mode === 'steer' && (active || draft !== '') && <div className="wk-chat-steer">
      <label>Note for the next turn<textarea className="wk-field" rows={2} value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)} /></label>
      <div className="wk-chat-turn-actions">
        <button type="button" className="wk-btn wk-btn--sm wk-btn--primary" disabled={draft.trim() === ''}
          onClick={prepareNote}>Add to message</button>
        <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm"
          onClick={() => { setMode(null); setDraft(''); }}>Cancel</button>
      </div>
    </div>}
    {queued && <InlineUndo host="session-header" keys={[`stop:${runId}`]} />}
  </>;
}
