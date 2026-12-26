import { apiFetch } from './client.js';
import type { RosterSeat } from './types.js';

// Mirrors Crew's wire contract until the pinned package carries seat defaults.
export interface SeatDefaults {
  name: string;
  provider: { kind: 'cli'; key: string };
  model: string | null;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null;
}

export interface SeatProvider {
  key: string;
  name: string;
  ready: boolean;
  modelCatalog: boolean;
  efforts: Array<NonNullable<SeatDefaults['effort']>>;
}

export function seatDefaultsOf(seat: RosterSeat | undefined): SeatDefaults | undefined {
  return seat?.seat_defaults as SeatDefaults | undefined;
}

/** What crew takes as a model ID (its `chatModelId`). */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

/**
 * Whether crew lets the person asking add and change helpers: a human with operator rights or more. `true` when crew
 * does not say, and then its 403 on the save does.
 */
export const readMayManageSeats = (signal: AbortSignal): Promise<boolean> =>
  apiFetch<{ actor?: { kind?: string; trust?: string } }>('/whoami', { signal }).then(
    (who) => (who?.actor?.kind ?? 'human') === 'human' && who?.actor?.trust !== 'observer', () => true);

export const readSeatProviders = (signal: AbortSignal) =>
  apiFetch<{ providers: SeatProvider[] }>('/seat-defaults', { signal });

export const saveSeatDefaults = (defaults: SeatDefaults, key?: string) =>
  apiFetch<{ key: string; defaults: SeatDefaults }>(key === undefined ? '/seat-defaults' : '/seat-defaults/' + encodeURIComponent(key), {
    method: key === undefined ? 'POST' : 'PUT',
    body: JSON.stringify(defaults),
  });
