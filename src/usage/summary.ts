import type { StudioUsageResponse } from './types.js';
import type { UsageCatalog } from './catalog.js';

const LABELS: Record<string, string> = {
  'new-chat': 'New conversation', conversation: 'Conversation', 'run-detail': 'Job',
  'conversation-detail': 'Place in a conversation', artifact: 'Saved output', session: 'Old conversation link',
  'run-insights': 'Run reviews', usage: 'Studio usage', 'old-desk': 'Old workspace tab',
  'old-settings': 'Old settings link', 'old-campaigns': 'Old campaign link', 'old-steering': 'Old steering link',
  'old-helpers': 'Old helpers tab', 'mcp-inspect': 'MCP inspector',
  'project.work': 'Project work', 'project.repositories': 'Project repositories',
  'project.memory': 'Project memory', 'project.settings': 'Project settings',
  'project.overview': 'Project overview', 'project.runs': 'Project jobs', 'project.report': 'Project insights',
  'project.agents': 'Project helpers', 'project.understand': 'Project understanding', 'project.steer': 'Project steering', 'project.evaluate': 'Project evaluation',
  'everything': 'Everything · Sessions', 'everything.made': 'Everything · Made',
  'everything.handed': 'Everything · Handed over', 'everything.projects': 'Everything · Projects',
  'policies': 'Steering policies', 'proposals': 'Steering proposals',
  'start-conversation': 'Start conversation', 'create-project': 'Create project', 'index-repository': 'Index repository',
  'data-sources': 'Data sources', 'not-found': 'Page not found',
  SessionRail: 'Sidebar', CommandPalette: 'Search', DeskV2: 'Workspace pages', ChatWorkspace: 'Chat', UsagePage: 'Studio usage page', ReportPage: 'Insights page',
  'mcp': 'MCP', watch: 'Nerve Center', needs: 'Needs you', evaluation: 'Evaluate', build: 'Build and settings', rules: 'Steering', workspace: 'Home', 'add-repository': 'Add repository', 'propose-job': 'Propose job', 'start-job': 'Start job',
  'decide-proposal': 'Proposal decision', 'change-helper': 'Change helper', gate: 'Gate decision',
  'settings.general': 'Settings', 'settings.theme': 'Theme settings', 'settings.advanced': 'Advanced settings', 'settings.local': 'Local models', 'settings.schedules': 'Schedules',
  'learn.style': 'Learn · Style', 'learn.rules': 'Learn · Rules', 'learn.personality': 'Learn · Personality', 'learn.brand': 'Learn · Brand', 'learn.capture': 'Learn · Capture',
  'history': 'Back / forward', direct: 'Direct or reload', internal: 'Within Studio', redirect: 'Old link',
  'Attach': 'Attach a file', 'attach': 'Upload attachment', message: 'Send a message',
};
export function usageLabel(key: string): string {
  return LABELS[key] ?? key.replace(/^settings\./u, 'Settings · ').replaceAll('-', ' ')
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2').replace(/^./u, first => first.toUpperCase());
}
const count = (map: Map<string, number>, name: string, n: number): void => { map.set(name, (map.get(name) ?? 0) + n); };
export const byCount = (map: Map<string, number>): [string, number][] => [...map].sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
const sorted = <T extends { key: string; n: number }>(a: T, b: T): number => b.n - a.n || a.key.localeCompare(b.key);

// Exposure and activation can fall on different UTC dates or arrive in
// separate uploads. An unmatched use is evidence of use, never a valid rate.
export function usageRate(shown: number, used: number): string {
  if (!shown || used > shown) return '—';
  if (used > 0 && used / shown < 0.01) return '<1%';
  if (used < shown && used / shown > 0.99) return '>99%';
  return Math.round(100 * used / shown) + '%';
}

export function usageTotals(report: StudioUsageResponse, catalog: UsageCatalog, days: number, scope: string | null) {
  const since = new Date(Date.parse(report.today + 'T00:00:00Z') - (days - 1) * 86400000).toISOString().slice(0, 10);
  const rows = report.rows.filter(e => e.date >= since && e.date <= report.today);
  const views = new Map<string, number>(), shown = new Map<string, number>(), used = new Map<string, number>();
  const redirected = new Map<string, number>(), accepted = new Map<string, number>(), failed = new Map<string, number>();
  const entries = new Map<string, Map<string, number>>(), previous = new Map<string, Map<string, number>>();
  const onViews = new Map<string, Map<string, number>>();
  function remember(map: Map<string, Map<string, number>>, key: string, name: string, n: number): void {
    const bucket = map.get(key) ?? new Map<string, number>();
    count(bucket, name, n);
    map.set(key, bucket);
  }
  let visits = 0, redirects = 0, attempts = 0;
  for (const e of rows) {
    if (e.kind === 'view') {
      count(views, e.view, e.count);
      visits += e.count;
      remember(entries, e.view, e.entry, e.count);
      if (e.previous) remember(previous, e.view, e.previous, e.count);
    } else if (e.kind === 'redirect') {
      count(redirected, e.view, e.count);
      redirects += e.count;
    } else if (!scope || e.view === scope) {
      if (e.kind === 'shown') { count(shown, e.component, e.count); remember(onViews, e.component, e.view, e.count); }
      if (e.kind === 'used') count(used, e.component, e.count);
      if (e.kind === 'accepted') { count(accepted, e.action, e.count); attempts += e.count; }
      if (e.kind === 'failed') { count(failed, e.action, e.count); attempts += e.count; }
    }
  }
  const components = [...new Set([...(scope ? [] : catalog.components), ...shown.keys(), ...used.keys()])].map(key => ({
    key, n: shown.get(key) ?? 0, used: used.get(key) ?? 0, onViews: byCount(onViews.get(key) ?? new Map()),
  })).sort((a, b) => b.used - a.used || sorted(a, b));
  const pages = [...new Set([...views.keys(), ...catalog.views.filter(k =>
    !k.startsWith('old-') && !['session', 'steering', 'testing', 'campaigns', 'theme', 'health', 'product', 'settings'].includes(k))])].map(key => ({
    key, n: views.get(key) ?? 0, via: byCount(entries.get(key) ?? new Map()), previous: byCount(previous.get(key) ?? new Map()),
  })).sort(sorted);
  const outcomes = [...new Set([...catalog.actions, ...accepted.keys(), ...failed.keys()])].map(key => ({
    key, n: (accepted.get(key) ?? 0) + (failed.get(key) ?? 0), ok: accepted.get(key) ?? 0, failed: failed.get(key) ?? 0,
  })).sort(sorted);
  const observedDays = new Set(rows.map(row => row.date)).size;
  const unmatched = components.some(c => c.used > c.n);
  return { since, rows, observedDays, unmatched, visits, pages, components, seen: shown.size, used: used.size, visited: views.size,
    redirects, links: byCount(redirected), attempts, outcomes };
}
