import { afterEach, describe, expect, it, vi } from 'vitest';
import { lineId, useVoiceStore } from '../store/voice.js';
import { hear, resetVoice, resetVoiceDeps, setVoiceDeps } from './controller.js';

describe('streaming voice during an interruption', () => {
  afterEach(() => { resetVoice(); resetVoiceDeps(); });

  function start() {
    const ask = vi.fn(async () => 'Ask me about a job.');
    const decide = vi.fn(async () => 'unreachable');
    setVoiceDeps({ ask, decide, recent: async () => [] });
    const partial = { id: lineId(), who: 'you' as const, spoken: true, text: 'What can I ask', partial: true };
    useVoiceStore.setState({ phase: 'full', mode: 'stream', readAloud: false, lines: [partial] });
    return { partial, ask, decide };
  }

  it('finalizes the original spoken line once even if a gate alert came in after the partial', async () => {
    const { partial, ask, decide } = start();
    const alert = { id: lineId(), who: 'it' as const, text: 'Another job is waiting on you. Approve the plan?' };
    useVoiceStore.setState({ lines: [partial, alert], awaitingGate: 'other-job' });
    const question = 'What can I ask in voice mode?';
    await hear(question);
    const state = useVoiceStore.getState();
    expect(state.lines.filter(l => l.who === 'you')).toEqual([{ ...partial, text: question, partial: false }]);
    expect(state.lines[1]).toEqual(alert);
    expect(state.lines[2]).toMatchObject({ who: 'it', text: 'Ask me about a job.', partial: false });
    expect(state.awaitingGate).toBe('other-job');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(decide).not.toHaveBeenCalled();
  });

  it('keeps typed input separate from the speech that is still being transcribed', async () => {
    const { partial, ask } = start();
    await hear('What time is it?', 'typed');
    expect(useVoiceStore.getState().lines[0]).toEqual(partial);
    await hear('What can I ask in voice mode?');
    expect(useVoiceStore.getState().lines.filter(l => l.who === 'you')).toMatchObject([
      { id: partial.id, spoken: true, partial: false, text: 'What can I ask in voice mode?' },
      { spoken: false, text: 'What time is it?' },
    ]);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
