import { LEARN_PATH } from '../board/navModel.js';
import { PAGE_NAMES } from '../board/pageNames.js';
import { readSettingsTab, settingsPath, type SettingsTab } from '../board/settingsTabs.js';
import type { Navigate } from '../hooks/useRoute.js';
import { AdvancedSettings } from './AdvancedSettings.js';
import { LocalModelsSettings } from './LocalModelsSettings.js';
import { MaintenanceSettings } from './MaintenanceSettings.js';
import { StartOnLoginSettings } from './StartOnLoginSettings.js';
import { DaemonSignOut } from './DaemonSignOut.js';
import { SettingsJump } from './SettingsJump.js';
import { SystemSettings } from './SystemSettings.js';
import { ThemeSettings } from './ThemePage.js';
import { SchedulesSection } from './insights/SchedulesSection.js';
import { PageFrame } from './ui/PageFrame.js';
import { Tabs } from './ui/Tabs.js';

/** Each tab's one intro sentence (the pages' own, unchanged). */
const INTRO: Record<SettingsTab, string> = {
  general: 'Choose how Studio displays your work and uses your helpers.',
  theme: 'Choose the colors and branding for your workspace.',
  schedules: 'Choose when Studio reviews recent work and runs evaluations by itself, and which projects to include.',
  advanced: 'Each change applies the next time Studio uses that setting, including in jobs already running.',
  local: 'Run helpers on a model server on this computer, such as Ollama, instead of an online model.',
};

/** SCHEDULES: the one place for work that starts by itself. Topics to follow keep theirs beside each topic in Learn. */
function SchedulesTab({ navigate }: { navigate: Navigate }): React.ReactElement {
  return (
    <div className="wk-pg-set-content" data-testid="settings-schedules">
      <div className="wk-calm wk-calm--inset"><SchedulesSection navigate={navigate} /></div>
      <p className="wk-field-note">Topics you follow refresh on their own schedule, set beside each topic. <a href={LEARN_PATH} className="wk-link" data-testid="schedules-learn-link" onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(LEARN_PATH);
      }}>Open Learn</a></p>
    </div>
  );
}

/**
 * SETTINGS (`/system`, studio-settings-tabs): the General page and the Theme page as two tabs of one
 * page, to free a rail item. General is the default tab; the tab rides the address (`?tab=theme`), so
 * a link, Back/Forward and a reload land on the same tab, and the retired `/theme` redirects to the
 * Theme tab. Each tab's content is the old page's, unchanged. The tabs are the app's `Tabs`
 * (arrow keys move between them, Enter or Space opens one, `aria-selected` marks it).
 */
export function SettingsPage({ navigate, search }: { navigate: Navigate; search: string }): React.ReactElement {
  const tab = readSettingsTab(search);
  return (
    <PageFrame width="narrow" title="Settings" intro={INTRO[tab]} data-testid="settings-page">
      <Tabs
        idBase="settings"
        aria-label="Settings"
        data-testid="settings-tabs"
        tabTestId="settings-tab"
        tabs={[{ id: 'general', label: 'General' }, { id: 'theme', label: PAGE_NAMES.theme }, { id: 'schedules', label: PAGE_NAMES.schedules }, { id: 'advanced', label: 'Advanced' }, { id: 'local', label: 'Local models' }]}
        active={tab}
        onChange={(id) => { if (id !== tab) navigate(settingsPath(id as SettingsTab)); }}
      />
      <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} data-testid="settings-panel" data-tab={tab}>
        {tab === 'general' ? (
          // (crew#1475) Maintenance follows the General settings, one gap apart; (studio#1324) Start at login just before it.
          <div className="wk-pg-set-content"><SettingsJump tab="general" /><SystemSettings navigate={navigate} /><StartOnLoginSettings /><DaemonSignOut /><MaintenanceSettings navigate={navigate} /></div>
        ) : tab === 'advanced' ? <div className="wk-pg-set-content"><SettingsJump tab="advanced" /><AdvancedSettings navigate={navigate} /></div> : tab === 'schedules' ? <SchedulesTab navigate={navigate} /> : tab === 'local' ? <LocalModelsSettings /> : <ThemeSettings navigate={navigate} />}
      </div>
    </PageFrame>
  );
}
