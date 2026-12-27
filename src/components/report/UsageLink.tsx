import type { Navigate } from '../../hooks/useRoute.js';
import { useCapabilities } from '../../store/capabilities.js';

/** Studio usage: a page of Insights, for the whole workspace. */
export const USAGE_PATH = '/report?tab=usage';

/** The way there from Insights, on a crew that keeps these totals. */
export function UsageLink({ navigate }: { navigate: Navigate }): React.ReactElement | null {
  const served = useCapabilities((s) => s.studioUsage);
  if (!served) return null;
  return (
    <p className="wk-nc-insights">
      <a href={USAGE_PATH} data-testid="report-usage-link" onClick={(e) => { e.preventDefault(); navigate(USAGE_PATH); }}>Studio usage →</a>
    </p>
  );
}
