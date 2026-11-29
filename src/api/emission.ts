/**
 * Fields a transport adds to one emission: they are not part of what was emitted. The event log stamps `ts` and `seq`
 * on the recorded copy, and `daemon` on a watchdog frame crew replays from its trail (studio#284). Crew stamps
 * `relayAt` on the live `/ws` copy (wicked-crew#2031); the recorded copy never carries it.
 */
const TRANSPORT_FIELDS: ReadonlySet<string> = new Set(['ts', 'seq', 'daemon', 'relayAt']);

/**
 * The identity of one emission: its live copy and its recorded copy print the same. Key order is normalized. The
 * store's backfill merge (`store/events.ts`), the plan-gate reader (`board/jobStream.ts`) and the plugin feed
 * (`editors/runEvents.ts`) all match copies with it, so they cannot drift apart.
 */
export function emissionPrint(event: object): string {
  const bag: Record<string, unknown> = {};
  for (const key of Object.keys(event).sort()) {
    if (TRANSPORT_FIELDS.has(key)) continue;
    bag[key] = (event as Record<string, unknown>)[key];
  }
  return JSON.stringify(bag);
}
