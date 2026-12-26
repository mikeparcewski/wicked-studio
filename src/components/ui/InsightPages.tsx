import { INSIGHT_PAGES } from '../../board/navModel.js';
import type { Navigate } from '../../hooks/useRoute.js';

/**
 * The two pages behind the sidebar's Insights, as a pair of links on top of both of them: the charts (`/report`) and
 * Understand (`/understand`). A project's page has its own tabs for the two, so it does not show this pair.
 */
export function InsightPages({ here, navigate }: { here: 'report' | 'understand'; navigate: Navigate }): React.ReactElement {
  return (
    <nav aria-label="Insights pages" data-testid="insight-pages" className="wk-insight-pages">
      {INSIGHT_PAGES.map((p) => (
        <a key={p.id} href={p.path} data-testid={p.testId} aria-current={p.id === here ? 'page' : undefined}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            navigate(p.path);
          }}>{p.label}</a>
      ))}
    </nav>
  );
}
