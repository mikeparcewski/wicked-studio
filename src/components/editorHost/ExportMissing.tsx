import { GAP_RECORD_LIMIT } from '../../interactive/exportReport.js';

/** What a PDF was made without, and the export again with it. `again` absent: remote content was already allowed. */
export function ExportMissing({ missing, again }: {
  missing: { count: number; refs: readonly string[] };
  again?: (() => Promise<void>) | undefined;
}): React.ReactElement {
  return (
    <section role="group" aria-label="Missing from the export" data-testid="artifact-export-missing" className="wk-artifact-line wk-export-missing">
      <p>{missing.refs.length > 0 ? 'Missing from this file:' : 'Some remote content is missing from this file.'}</p>
      {missing.refs.length > 0 && (
        <ul tabIndex={0} aria-label="Items left out">
          {missing.refs.map((ref) => <li key={ref} data-testid="artifact-export-missing-ref">{ref}</li>)}
        </ul>
      )}
      {missing.count >= GAP_RECORD_LIMIT && <p>{`There may be more: the record stops at ${GAP_RECORD_LIMIT} items the page asked for while printing.`}</p>}
      {again !== undefined ? (
        <>
          <p>You can load them for this export. Do that only for a document you trust: its page can then reach any address the server can, including internal ones.</p>
          <button type="button" data-testid="artifact-export-again" className="wk-host-btn wk-host-btn--primary" onClick={() => void again()}>Export again with remote content</button>
        </>
      ) : <p>Remote content was allowed, and these still did not load.</p>}
    </section>
  );
}
