/** Every topic has a stable address, including links from setup and QE refusals. */
export const SETTINGS_TOPICS = [
  { id: 'general', label: 'Display & startup', group: 'Studio', intro: 'Choose what Studio shows and when it starts.' },
  { id: 'theme', label: 'Theme', intro: 'Choose the colors and branding for your workspace.' },
  { id: 'notifications', label: 'Notifications', intro: 'Choose when Studio alerts you and whether to play a sound.' },
  { id: 'schedules', label: 'Schedules', group: 'Work', intro: 'Choose when to review recent work and run evaluations, and which projects to include.' },
  { id: 'reviews', label: 'Reviews', intro: 'Choose when quality checks are required and how many helpers review a decision.' },
  { id: 'delivery', label: 'Delivery', intro: 'Choose when to open a pull request and which GitHub account to use.' },
  { id: 'commits', label: 'Commits & checks', intro: 'Set commit details, repository accounts and how long to wait for pull request checks.' },
  { id: 'resources', label: 'Resources', group: 'Service', intro: 'Set memory and disk limits and choose when to clean up finished work.' },
  { id: 'maintenance', label: 'Maintenance', intro: 'Pause new work for maintenance or disconnect this browser from Studio.' },
] as const;

/**
 * THE SETTINGS PAGE'S TABS (studio-settings-tabs, operator 2026-10-25: "merge general and theme … as
 * tabs (current general as default view)"): `/system` is the General tab, `/system?tab=theme` the
 * Theme tab, and the retired `/theme` address redirects to the Theme tab. Pure. crew#2013 adds a
 * third tab, Advanced (`/system?tab=advanced`): the settings that were environment variables only.
 * Schedules (`/system?tab=schedules`) is the one place for work that starts by itself.
 */
export type SettingsTab = 'general' | 'theme' | 'schedules' | 'advanced' | 'local';

export const SETTINGS_TABS: readonly SettingsTab[] = ['general', 'theme', 'schedules', 'advanced', 'local'];

/** The Local models tab's address (core#2204: local model servers for helpers, declared here instead of a file). */
export const SETTINGS_LOCAL_PATH = '/system?tab=local';

/** The Advanced tab's address. */
export const SETTINGS_ADVANCED_PATH = '/system?tab=advanced';

/** The Schedules tab's address: every link to the schedules opens it. */
export const SETTINGS_SCHEDULES_PATH = '/system?tab=schedules';

/** The Theme tab's address (the one every "Theme" link and the palette's Theme row open). */
export const SETTINGS_THEME_PATH = '/system?tab=theme';

/** `?tab=` on the address; anything it does not know is the default, General. */
export function readSettingsTab(search: string): SettingsTab {
  const tab = new URLSearchParams(search).get('tab');
  return SETTINGS_TABS.find((known) => known === tab) ?? 'general';
}

/** A tab's address. */
export function settingsPath(tab: SettingsTab): string {
  return tab === 'general' ? '/system' : `/system?tab=${tab}`;
}
