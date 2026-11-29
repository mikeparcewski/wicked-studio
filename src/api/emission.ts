/**
 * Fields a transport adds to one emission: they are not part of what was emitted. The event log stamps `ts` and `seq`
 * on the recorded copy, and `daemon` on a watchdog frame crew replays from its trail (studio#284). Crew stamps
 * `relayAt` on the live `/ws` copy (wicked-crew#2031); the recorded copy never carries it.
 */
const TRANSPORT_FIELDS: ReadonlySet<string> = new Set(['ts', 'seq', 'daemon', 'relayAt']);

/** Order-stable JSON: object keys sorted at every depth, so two copies of one payload print alike. */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x !== null && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(x) ?? 'null';
}

/**
 * The identity of one emission: its live copy and its recorded copy print the same, whatever their key order at any
 * depth. Every place that matches a live copy against a recorded one uses it, so none can drift: the store's backfill
 * merge (`store/events.ts`), the Desk stream (`store/deskStream.ts`), the plan-gate reader (`board/jobStream.ts`) and
 * the plugin feed (`editors/runEvents.ts`).
 */
export function emissionPrint(event: object): string {
  const rest: Record<string, unknown> = { ...(event as Record<string, unknown>) };
  for (const key of TRANSPORT_FIELDS) delete rest[key];
  return stable(rest);
}
