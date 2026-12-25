import type { Recording } from '../../board/walkthroughModel.js';

/** Read-only preview of the approved input. The presenter script is a separate file. */
export function RecordingPlan({ rec, expanded = false }: { rec: Recording; expanded?: boolean }): React.ReactElement | null {
  if (!rec.storyline?.length) return null;
  return (
    <details open={expanded} data-testid="demo-storyline" className="wk-walk-edit">
      <summary className="wk-walk-quiet">Recording plan · {rec.skin === 'wicked-labs' ? 'Wicked Labs · ' : ''}{rec.storyline.length} chapter{rec.storyline.length === 1 ? '' : 's'}, read-only against the app</summary>
      <ol className="wk-demo-storyline">
        {rec.storyline.map((c) => (
          <li key={c.key}>
            <strong>{c.title}</strong>
            {c.steps.length > 0 && <ul>{c.steps.map((st, i) => <li key={i}>{st}</li>)}</ul>}
          </li>
        ))}
      </ol>
    </details>
  );
}
