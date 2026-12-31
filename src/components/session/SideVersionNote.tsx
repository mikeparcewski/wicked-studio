import { openSideVersion, sideVersionWords, type SideEntry } from '../../board/sideVersion.js';

/** The document's own word about a result that was saved beside the current version, and the one press that opens the list. */
export function SideVersionNote({ list, head, onOpen }: { list: readonly SideEntry[]; head: number | null; onOpen: (version: number) => void }): React.ReactElement | null {
  const side = openSideVersion(list, head);
  if (side === null) return null;
  return (
    <p data-testid="side-version" data-version={side.version} role="status" className="wk-artifact-line">
      {sideVersionWords(side, list)}{' '}
      <button type="button" data-testid="side-version-open" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={() => onOpen(side.version)}>Open Versions</button>
    </p>
  );
}
