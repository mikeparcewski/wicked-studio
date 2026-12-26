/** Anonymous daily counts. Names are restricted to the served build's usage catalog. */
export type StudioUsageEvent =
  | { kind: 'view'; view: string; entry: 'direct' | 'sidebar' | 'recents' | 'search' | 'history' | 'internal' | 'redirect'; previous?: string }
  | { kind: 'redirect'; view: string }
  | { kind: 'shown' | 'used'; view: string; component: string }
  | { kind: 'accepted' | 'failed'; view: string; action: string };
export type StudioTraffic = 'browser' | 'automated';
export interface StudioUsageBatch { traffic: StudioTraffic; events: StudioUsageEvent[] }
export interface StudioUsageReceipt { received: number }
export interface StudioUsageResponse {
  today: string;
  retentionDays: number;
  dropped: number;
  traffic: StudioTraffic;
  rows: (StudioUsageEvent & { date: string; count: number })[];
}
