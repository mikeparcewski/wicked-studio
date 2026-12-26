/** A helper crew left off a job because it runs the same AI tool as another one there (crew's next api-types
 *  `SeatLeftOut`, local until published). `why` is crew's sentence, shown as is. */
export interface SeatLeftOut { seat: string; why: string }

/** `leftOut` of a refusal or a launch answer; an older crew sends none. */
export function seatsLeftOut(body: unknown): SeatLeftOut[] {
  const raw = typeof body === 'object' && body !== null ? (body as { leftOut?: unknown }).leftOut : undefined;
  return (Array.isArray(raw) ? raw : []).flatMap((x: unknown) => {
    const { seat, why } = (typeof x === 'object' && x !== null ? x : {}) as { seat?: unknown; why?: unknown };
    return typeof seat === 'string' && seat !== '' ? [{ seat, why: typeof why === 'string' ? why.trim() : '' }] : [];
  });
}
