import type { SystemStatus } from '../board/systemStatus.js';

/**
 * a failed answer's crew system status, shown as a STATUS from crew, never as the helper's words: no bubble, no
 * avatar, no Markdown, its own role and part name. `who` names the helper that did not answer.
 */
export function SystemStatusLine({ status, who }: { status: SystemStatus; who: string }): React.ReactElement {
  return (
    <p
      role="status"
      data-studio-part="SystemStatus"
      data-system-status={status.code}
      data-agent={who}
      className="wk-chatws-status text-sm"
      style={{ color: 'var(--ink-dim)', borderLeft: '2px solid var(--status-fail-dim)', paddingLeft: '0.5rem' }}
    >
      <span className="font-mono text-xs">Crew</span>{' · '}{who} did not answer. {status.reason}
    </p>
  );
}
