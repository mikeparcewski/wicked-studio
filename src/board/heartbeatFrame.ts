/**
 * A frame that proves a seat is alive but says nothing it did (studio#1368): the engine's `heartbeat`, and a quiet
 * seat's `toolActivity` frame in state `working`, sent every 15 s while the seat prints nothing (core#1207). Crew keeps
 * both off its stall clock (crew#1501, `isHeartbeatFrame` in crew's stall watchdog); every studio clock does the same,
 * so a wedged seat that still heartbeats reads silent, then stalled, never "Working".
 */
export function isHeartbeatFrame(event: { type?: unknown; state?: unknown; kind?: unknown }): boolean {
  return event.type === 'heartbeat' || (event.type === 'toolActivity' && (event.state === 'working' || event.kind === 'working'));
}

/**
 * A seat CLI's own "cannot reach my model" line (wicked-crew#2007): MIRRORED from crew's `readReconnectNoise`
 * (`api/stall-watchdog.ts`), the same pattern as {@link isHeartbeatFrame}. Recorded per CLI with the model gateway
 * scaled away mid-turn; only codex loops on text: `Reconnecting... waiting for network (Connection failed: <why>)`, once
 * a minute, cut across `unitOutputDelta` frames at any point. Such a frame is not output: no studio clock moves on it,
 * as crew's does not. The fixture strings are shared with crew's tests (`tests/fixtures/reconnect-frames-2026-11-28.json`).
 */
const RECONNECT_OPENERS: readonly string[] = ['Reconnecting... waiting for network (Connection failed: '];
/** Bound on the open (unclosed) reconnect text carried from one frame to the next. */
const RECONNECT_OPEN_MAX = 400;
/** The reason text an opener runs to: no newline, no bracket. */
const RECONNECT_REASON = /^[^\n()]*/;

/** What one `unitOutputDelta` is, read against the open reconnect text the run's previous delta left. */
export interface ReconnectRead {
  /** The text after the last complete line, still open at the frame's end (the next frame continues it); `undefined` when none. */
  open: string | undefined;
  /** The newest complete reconnect line in the text, or the open fragment when none completed. */
  line: string;
}

/**
 * crew#2007: is this delta's text NOTHING BUT a seat's reconnect message? `open` is the unclosed reconnect
 * text the same run's previous delta ended with (`undefined` when it ended clean or was output). The text
 * is read as `open + text`: whitespace, complete reconnect lines, and at most one unclosed line at the end.
 * Anything else in it, even one character, makes it output (`null`), so a real frame is never swallowed and
 * a mixed frame counts as work. An unclosed end only counts once its opener has reached `Reconnecting...`.
 *
 * With no open text (a restart mid-reconnect, or a lost frame), the frame may still start with the tail of a
 * line it never saw (`error sending request)`), but only when a reconnect opener follows it: the steady-state
 * frame resynchronises on its own, while a lone `done)` stays output.
 */
export function readReconnectNoise(text: string, open: string | undefined): ReconnectRead | null {
  const read = readReconnectText((open ?? '') + text);
  if (read !== null || open !== undefined) return read;
  const tail = /^[^\n()]*\)/.exec(text);
  if (tail === null) return null;
  const after = text.slice(tail[0].length);
  return after.trimStart().startsWith('Reconnecting...') ? readReconnectText(after) : null;
}

function readReconnectText(text: string): ReconnectRead | null {
  let rest = text;
  let line: string | undefined;
  for (;;) {
    const ws = /^\s+/.exec(rest);
    if (ws !== null) rest = rest.slice(ws[0].length);
    if (rest === '') break;
    const opener = RECONNECT_OPENERS.find((o) => rest.startsWith(o));
    if (opener !== undefined) {
      const reason = RECONNECT_REASON.exec(rest.slice(opener.length))?.[0] ?? '';
      const end = opener.length + reason.length;
      if (rest[end] === ')') {
        line = rest.slice(0, end + 1);
        rest = rest.slice(end + 1);
        continue;
      }
      if (end === rest.length && rest.length <= RECONNECT_OPEN_MAX) return { open: rest, line: line ?? rest };
      return null;
    }
    // An opener cut at the frame's end (`Reconnecting... `): open, once it reaches `Reconnecting...`.
    if (rest.startsWith('Reconnecting...') && RECONNECT_OPENERS.some((o) => o.startsWith(rest))) {
      return { open: rest, line: line ?? rest };
    }
    return null;
  }
  return line !== undefined ? { open: undefined, line } : null;
}

/** The `unitOutputDelta` frames of a log that are only reconnect lines (wicked-crew#2007), read in order per run: the
 *  open text one delta leaves carries to the run's next delta, as in crew's watchdog. */
export function reconnectNoiseFrames<E extends { type?: unknown; session?: unknown; text?: unknown }>(events: readonly E[]): Set<E> {
  return reconnectTrail(events).noise;
}

/** {@link reconnectNoiseFrames}, plus the open reconnect text each run's log ENDS with (absent when none), so a live stream
 *  that follows the log continues it. As in crew's watchdog, a frame that is neither a heartbeat nor a reconnect-only
 *  delta (real output, a dispatch, a reassignment) ends the open text: the next seat starts clean. */
export function reconnectTrail<E extends { type?: unknown; session?: unknown; text?: unknown }>(
  events: readonly E[],
): { noise: Set<E>; open: Map<unknown, string> } {
  const open = new Map<unknown, string>();
  const noise = new Set<E>();
  for (const e of events) {
    if (isHeartbeatFrame(e)) continue;
    const read = e.type === 'unitOutputDelta' && typeof e.text === 'string' ? readReconnectNoise(e.text, open.get(e.session)) : null;
    if (read?.open !== undefined) open.set(e.session, read.open);
    else open.delete(e.session);
    if (read !== null) noise.add(e);
  }
  return { noise, open };
}
