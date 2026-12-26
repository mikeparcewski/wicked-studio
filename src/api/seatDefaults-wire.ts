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

export const readSeatProviders = (signal: AbortSignal) =>
  apiFetch<{ providers: SeatProvider[] }>('/seat-defaults', { signal });

export const saveSeatDefaults = (defaults: SeatDefaults, key?: string) =>
  apiFetch<{ key: string; defaults: SeatDefaults }>(key === undefined ? '/seat-defaults' : '/seat-defaults/' + encodeURIComponent(key), {
    method: key === undefined ? 'POST' : 'PUT',
    body: JSON.stringify(defaults),
  });
