import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import type { SessionView } from '../../api/types.js';
import { refreshKnownRuns } from '../../board/hydrationScope.js';
import { runBenchesOf } from '../gateVerdictModel.js';

/** An agent the watchdog took out of this job because it stopped answering, with its minutes when the reason says them. */
export interface SilentSeat { cli: string; minutes: number | null }

/** The agents out for silence alone. One that is also out for its quota or sign-in is not listed: a click would not bring it back. */
export function silentSeats(view: SessionView): SilentSeat[] {
  return runBenchesOf(view.session).filter((b) => b.source === 'silence')
    .map((b) => ({ cli: b.cli, minutes: Number(/for (\d+) min/.exec(b.reason)?.[1]) || null }));
}

/** One line per agent that dropped out of the job, with the way back: it may take the next steps again. */
export function SilentSeatNote({ view, name }: { view: SessionView; name: (cli: string) => string }): React.ReactElement | null {
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, { tone: 'ok' | 'fail'; text: string; left?: true }>>({});
  const out = silentSeats(view);
  // Back in the job, then out once more: that is a new drop-out, so the old answer goes and the button returns.
  const outNow = out.map((s) => s.cli).join('\n');
  useEffect(() => {
    const isOut = new Set(outNow.split('\n'));
    setNotes((n) => {
      const next = Object.fromEntries(Object.entries(n).filter(([cli, v]) => !(v.left && isOut.has(cli)))
        .map(([cli, v]) => [cli, v.tone === 'ok' && !v.left && !isOut.has(cli) ? { ...v, left: true as const } : v]));
      return Object.keys(next).length === Object.keys(n).length && Object.keys(n).every((cli) => next[cli] === n[cli]) ? n : next;
    });
  }, [outNow, notes]);
  const back = Object.keys(notes).filter((cli) => notes[cli]!.tone === 'ok' && !out.some((s) => s.cli === cli));
  if (out.length === 0 && back.length === 0) return null;
  const bringBack = async (cli: string): Promise<void> => {
    setBusy(cli);
    try {
      const { stillOut } = await api.returnSeat(view.session.id, cli);
      setNotes((n) => ({ ...n, [cli]: stillOut === undefined
        ? { tone: 'ok', text: `${name(cli)} can take the next steps again.` }
        : { tone: 'fail', text: `${name(cli)} is still out: ${stillOut}.` } }));
      refreshKnownRuns();
    } catch (e) {
      setNotes((n) => ({ ...n, [cli]: { tone: 'fail', text: e instanceof Error ? e.message : String(e) } }));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section data-testid="silent-seats" aria-label="Agents that dropped out of this job" className="wk-silent">
      {out.map(({ cli, minutes }) => (
        <div key={cli} data-testid={`silent-seat-${cli}`} className="wk-silent-btns" style={{ alignItems: 'center' }}>
          <p className="wk-silent-q">{name(cli)} dropped out: no answer{minutes !== null ? ` for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : ''}</p>
          {notes[cli]?.tone !== 'ok' && (
            <button type="button" disabled={busy !== null} onClick={() => void bringBack(cli)} className="wk-btn wk-btn--secondary wk-btn--sm">
              {busy === cli ? 'Bringing it back…' : `Use ${name(cli)} again`}
            </button>
          )}
          {notes[cli] !== undefined && <p role={notes[cli]!.tone === 'fail' ? 'alert' : 'status'} className="wk-silent-note" data-tone={notes[cli]!.tone}>{notes[cli]!.text}</p>}
        </div>
      ))}
      {back.map((cli) => <p key={cli} role="status" className="wk-silent-note" data-tone="ok">{notes[cli]!.text}</p>)}
    </section>
  );
}
