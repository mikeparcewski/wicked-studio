import { scrollBehavior } from './ui/motion.js';

/** The sections of the two long Settings tabs, in page order: the id its `SectionTitle` carries, and that title. */
export const SETTINGS_SECTIONS = {
  general: [
    ['set-theme', 'Theme'], ['set-schedules', 'Schedules'], ['set-build', 'Build & settings'], ['set-notifications', 'Notifications'], ['set-view', 'View'], ['set-work', 'Work'], ['set-graph', 'Code graph'],
    ['set-reviews', 'Reviews'], ['set-helpers', 'Helper configuration'], ['set-login', 'Start at login'], ['set-maintenance', 'Maintenance'],
  ],
  advanced: [
    ['set-isolation', 'Helper isolation'], ['set-stalled', 'Stalled helpers'], ['set-time', 'Time limits'], ['set-resources', 'Resources and cleanup'],
    ['set-network', 'Network'], ['set-delivery', 'Delivery'], ['set-learning', 'Learning'], ['set-councils', 'Councils'],
  ],
} as const satisfies Record<string, readonly (readonly [id: string, title: string])[]>;

/** The jump links at the top of a long Settings tab. Each brings its section up and moves the focus to its title, so the
 *  next Tab lands on that section's first setting. The address stays: the tab is what it names, and unsaved edits stay. */
export function SettingsJump({ tab }: { tab: keyof typeof SETTINGS_SECTIONS }): React.ReactElement {
  const go = (id: string): void => {
    const title = document.getElementById(id);
    if (title === null) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    title.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
  };
  return (
    <nav aria-label="On this page" className="wk-set-jump" data-testid="settings-jump">
      {SETTINGS_SECTIONS[tab].map(([id, title]) => <button key={id} type="button" className="wk-link" data-testid="settings-jump-link" data-section={id} onClick={() => go(id)}>{title}</button>)}
    </nav>
  );
}
