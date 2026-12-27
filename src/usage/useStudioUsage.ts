import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { onSignedIn } from '../api/authToken.js';
import { apiFetch } from '../api/client.js';
import { formerPath, formerView } from '../board/formerPaths.js';
import { legacyDeskTarget } from '../board/navModel.js';
import { parseSessionId } from '../board/sessionModel.js';
import type { Route } from '../hooks/useRoute.js';
import type { SessionTarget } from '../hooks/useSessionTarget.js';
import { useCapabilities } from '../store/capabilities.js';
import { panels, views, type UsageCatalog } from './catalog.js';
import { allowedHere, CHANGED, PREFERENCE, setUsagePerson, turnedOnHere, usageCollector, type Visit } from './collector.js';

type Page = Route & { pathname: string; search: string };
export type HomeView = 'desk' | 'chat' | 'update' | 'waiting';

const alias = (view: string): Visit => ({ view, redirect: true });
const tabView = (prefix: string, tab: string | null, fallback: string): Visit => ({ view: views.find((v) => v === `${prefix}.${tab}`) ?? fallback });

/** The page on screen as one of Studio's own names. Nothing of the address itself goes further. */
export function describeVisit(r: Page, home: HomeView, session: SessionTarget): Visit | null {
  const q = new URLSearchParams(r.search);
  const tab = q.get('tab');
  switch (r.panel) {
    case 'not-found': {
      // Only the old chat addresses still open something (App); every other one stays not found.
      const from = formerPath(r.pathname);
      return from !== null && /\/chats?(?:\/|$)|^\/vibe$/u.test(from.shape) ? alias(formerView(from.shape)) : { view: panels['not-found'] };
    }
    case 'home':
      if (legacyDeskTarget(r.search, true) !== null) return alias('old-desk');
      if (home === 'waiting' || home === 'update') return null;
      if (home === 'desk') return { view: panels.home };
      return { view: q.get('view') === 'knowledge' ? 'knowledge' : q.has('conversation') ? 'conversation' : 'new-chat' };
    case 'session':
      if (r.artifactKey !== null) return { view: 'artifact' };
      if (session === 'checking') return null;
      if (session === 'redirect') return alias('session');
      return { view: r.artifactId !== null && parseSessionId(r.artifactId).kind === 'run' ? 'run-detail' : 'conversation-detail' };
    case 'testing':
      if (r.pathname.startsWith('/campaigns')) return alias('old-campaigns');
      if (r.campaignId !== null) return { view: 'campaign' };
      if (r.testingPage !== 'evals') return alias(r.testingPage === 'campaigns' ? 'campaigns' : 'testing');
      break;
    case 'steering': return r.steeringSection ? { view: r.steeringSection } : alias('old-steering');
    case 'mcp': if (r.artifactId === 'inspect') return { view: 'mcp-inspect' }; break;
    case 'everything': return tab === 'helpers' ? alias('old-helpers') : tabView('everything', tab, panels.everything);
    case 'system': return r.pathname.startsWith('/system') ? tabView('settings', tab, 'settings.general') : alias('old-settings');
    case 'report': if (tab === 'usage') return { view: 'usage' }; break;
    case 'repos': if (r.showRegisterRepo) return { view: 'add-repository' }; break;
    case 'apps': if (r.artifactId !== null) return { view: 'app' }; break;
    case 'runs': if (r.showLaunch) return { view: 'launch' }; break;
    case 'learn': return tabView('learn', tab, panels.learn);
    case 'project-detail': return tabView('project', tab, panels['project-detail']);
    case 'product':
    case 'health':
    case 'theme': return alias(panels[r.panel]);
  }
  return { view: panels[r.panel] };
}

/** The same closed list crew reads from the build. Loaded only when usage is opened or switched on. */
export async function usageCatalog(): Promise<UsageCatalog> {
  return (await import('virtual:wicked-usage-catalog')).default;
}

/** Whether crew lets the person here count and read: a human who may make changes, by crew's own answer. */
interface UsageAccess { state: 'unknown' | 'yes' | 'no' | 'failed'; accounts: boolean }
export const useUsageAccess = create<UsageAccess>(() => ({ state: 'unknown', accounts: false }));
let asked = 0;
export async function readUsageAccess(): Promise<void> {
  const mine = ++asked;
  try {
    const who = await apiFetch<{ actor: { id: string; kind: string; trust: string }; authMode: string }>('/whoami');
    if (mine !== asked) return;
    const accounts = who.authMode !== 'off';
    const yes = who.actor.kind === 'human' && (who.actor.trust === 'operator' || who.actor.trust === 'admin');
    setUsagePerson(accounts ? who.actor.id : null);
    useUsageAccess.setState({ state: yes ? 'yes' : 'no', accounts });
  } catch {
    if (mine === asked) useUsageAccess.setState({ state: 'failed' });
  }
}
onSignedIn(() => {
  asked++;
  setUsagePerson(null);
  useUsageAccess.setState({ state: 'unknown', accounts: false });
});

function useChoice(read: () => boolean): boolean {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = (e: Event): void => {
      if (!(e instanceof StorageEvent) || e.key === null || e.key === PREFERENCE) setValue(read());
    };
    setValue(read());
    window.addEventListener(CHANGED, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(CHANGED, update); window.removeEventListener('storage', update); };
  }, [read]);
  return value;
}
/** The switch: on only by this person's own choice in this browser. */
export const useUsagePreference = (): boolean => useChoice(allowedHere);

/** Off, this does nothing: no request, no list, no listener on the page. */
export function useStudioUsage(route: Page, home: HomeView, session: SessionTarget): void {
  const supported = useCapabilities((s) => s.loaded && s.studioUsage);
  const access = useUsageAccess((s) => s.state);
  const wanted = useChoice(turnedOnHere) && supported;
  const on = useUsagePreference() && supported && access === 'yes';
  const [catalog, setCatalog] = useState<UsageCatalog | null>(null);
  const collector = useRef<ReturnType<typeof usageCollector> | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => { if (wanted && access === 'unknown') void readUsageAccess(); }, [wanted, access]);
  useEffect(() => {
    if (!on || catalog !== null) return;
    let live = true;
    void usageCatalog().then((c) => { if (live) setCatalog(c); }, () => undefined);
    return () => { live = false; };
  }, [on, catalog]);
  useLayoutEffect(() => {
    if (!on || catalog === null) return;
    const c = usageCollector(catalog, false, () => useUsageAccess.setState({ state: 'no' }));
    collector.current = c;
    return () => {
      c.dispose();
      collector.current = null;
      last.current = null;
    };
  }, [on, catalog]);
  useLayoutEffect(() => {
    const c = collector.current;
    if (!on || c === null) return;
    const visit = describeVisit(route, home, session);
    if (visit === null) return;
    // Compared here only, never kept: another conversation is a new visit, a filter or a new drawing of the page is not.
    const q = new URLSearchParams(route.search);
    const identity = [visit.view, route.pathname, q.get('conversation'), q.get('draft'), q.get('tab')].join('\n');
    if (last.current === identity) return;
    last.current = identity;
    c.enter(visit);
  }, [on, catalog, home, route, session]);
}
