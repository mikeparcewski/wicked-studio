import { formerView, RETIRED_ADDRESSES } from '../board/formerPaths.js';
import type { Panel } from '../hooks/useRoute.js';
import { SETTINGS_TABS } from '../board/settingsTabs.js';

// Exhaustive on purpose. Adding a new route requires describing the view in Insights.
export const panels = {
  home: 'workspace', needs: 'needs', projects: 'projects', jobs: 'jobs', report: 'insights',
  understand: 'understand', build: 'build', runs: 'runs', 'run-events': 'events', 'run-files': 'files',
  workflows: 'workflows', skills: 'skills', mcp: 'mcp', steering: 'steering', memory: 'memory',
  testing: 'evaluation', repos: 'repositories', system: 'settings', theme: 'theme',
  'repo-detail': 'repository', 'project-detail': 'project.overview', session: 'session', editors: 'editors',
  watch: 'watch', rules: 'rules', everything: 'everything', product: 'product',
  'project-requirements': 'requirements', plugins: 'plugins', agents: 'helpers', learn: 'learn.style',
  insights: 'run-insights', health: 'health', sources: 'data-sources', apps: 'apps', 'not-found': 'not-found',
} as const satisfies Record<Panel, string>;

export const views = [
  ...RETIRED_ADDRESSES.map(formerView), ...Object.values(panels), 'new-chat', 'conversation', 'run-detail', 'conversation-detail', 'artifact',
  'app', 'add-repository', 'launch', 'campaign', 'campaigns', 'testing', 'usage', 'knowledge',
  'policies', 'proposals', 'old-desk', 'old-settings', 'old-campaigns', 'old-steering', 'old-helpers',
  'mcp-inspect', 'everything.made', 'everything.handed', 'everything.projects',
  'learn.rules', 'learn.personality', 'learn.brand', 'learn.capture',
  'project.work', 'project.runs', 'project.repositories', 'project.report', 'project.understand', 'project.steer',
  'project.memory', 'project.agents', 'project.evaluate', 'project.settings',
  ...SETTINGS_TABS.map(t => 'settings.' + t),
];

export const actions = ['message', 'propose-job', 'decide-proposal', 'gate', 'resume', 'attach', 'change-helper', 'start-job', 'add-repository', 'create-project', 'start-conversation', 'index-repository'];
// Stable product names for controls that share a component, independent of their displayed text.
export const controls: Record<string, string> = {
  'nav-report': 'SidebarInsights', 'nav-projects': 'SidebarProjects', 'nav-apps': 'SidebarApps',
  'nav-repos': 'SidebarRepositories', 'nav-evaluate': 'SidebarEvaluate', 'nav-steering': 'SidebarSteering',
  'nav-memory': 'SidebarMemory', 'nav-agents': 'SidebarHelpers', 'nav-sources': 'SidebarDataSources',
  'nav-learn': 'SidebarLearn', 'nav-mcp': 'SidebarMCP', 'nav-plugins': 'SidebarPlugins',
  'nav-skills': 'SidebarSkills', 'nav-workflows': 'SidebarWorkflows', 'rail-workspace-settings': 'SidebarSettings',
  'rail-sec-toggle-govern': 'GovernanceMenu', 'rail-sec-toggle-behaviors': 'BehaviorsMenu',
  'desk-rail-wordmark': 'SidebarHome', 'desk-rail-nerve': 'SidebarNerveCenter', 'rail-fold': 'FoldSidebar',
  'insights-link-report': 'InsightsReportLink', 'nav-understand': 'InsightsUnderstandLink', 'report-usage-link': 'InsightsUsageLink',
  'rail-add-repos': 'NewRepository', 'rail-add-apps': 'NewApp', 'rail-add-skills': 'NewSkill',
  'rail-add-sources': 'NewDataSource', 'rail-add-mcp': 'NewMCPServer', 'rail-add-workflows': 'NewWorkflow',
  'rail-add-plugins': 'NewPlugin', 'rail-recent-more': 'MoreRecentConversations',
  'workflow-earlier-answer': 'EarlierAnswer',
  'chat-cli': 'HelperPicker', 'chatws-model': 'ModelPicker', 'chatws-context': 'ContextPicker',
  'chatws-rigor': 'RigorPicker', 'chatws-project': 'ProjectPicker', 'chatws-opinion-settings': 'AskForOpinion',
  'composer-workflows': 'WorkflowPicker', 'session-composer-voice': 'VoiceInput', 'desk-composer-voice': 'VoiceInput',
  'session-composer-send': 'SendMessage', 'desk-composer-send': 'SendMessage',
  'desk-rail-chat': 'NewConversation', 'desk-rail-search': 'OpenSearch', 'desk-rail-new-project': 'NewProject',
  'rail-recent-filter': 'FilterRecents', 'rail-recent-keyword': 'FilterRecents', 'rail-group-new': 'NewWorkInProject', 'rail-session': 'RecentConversation', 'rail-all-jobs': 'AllJobs',
  'chat-step-more': 'ExpandAnswer', 'job-passage-plan-controls': 'PlanControls', 'decision-dock': 'DecisionDock',
  'run-gate-approve': 'ApproveGate', 'run-gate-actions': 'GateControls',
  'host-panel-tab': 'PanelTabs', 'host-panel-fold': 'FoldPanel', 'report-insights-line': 'RunReviews',
};

export const parts = ['ArtifactConversation', 'EditorRecord', 'ChatIntelligence', 'ChatAttachment', 'JobDetails', 'JobHistory', 'KnowledgeAndAnalysis',
  'ResumeConversation', 'UsePreviousAnswer', 'AnswerConfidence', 'EarlierAnswerSource', 'OpenBlockingJob', 'UsageSettings', 'UsageEvidence', 'UsageExport', 'UsageViews', 'UsageComponents'];

// Build only. Compile unambiguous literal selectors to component names. A runtime
// id is a lookup key only. Never fall back to a selector value, suffix, text or an id.
export function makeUsageCatalog(inventory: { static: { testId: string; files: string[] }[] }) {
  const selectors: Record<string, string> = Object.create(null) as Record<string, string>;
  const used = new Set<string>();
  for (const { testId, files } of inventory.static) {
    if (files.length !== 1) continue;
    const file = files[0]?.match(/\/([A-Z][A-Za-z0-9]{0,79})\.tsx$/u)?.[1];
    if (file === undefined) continue;
    selectors[testId] = file;
    used.add(file);
  }
  const components = [...new Set([...used, ...Object.values(controls), ...parts])].sort();
  return { views, components, actions, selectors };
}
export type UsageCatalog = ReturnType<typeof makeUsageCatalog>;
