import { useEffect, useRef, useState } from 'react';
import { getVersions, HeadMovedError, postFork, type VersionEntry } from '../../api/interactive.js';
import { useFrameSrc } from './useFrameSrc.js';
import { AgeStamp } from '../AgeStamp.js';
import { besideOf } from '../../board/sideVersion.js';

/**
 * S16a-4b: a page, document or deck opened FULL screen in its session lists its versions, newest
 * first — "Version N · <age>", the head marked "working". Picking one is a lens, not an edit: `?v=N`
 * joins the artifact's address and the frame shows that version read-only. "Make this the working
 * version" is the one write: `POST …/api/fork {from: N, expect_head: head}`; a refusal for a moved
 * head says so and creates nothing. Compare, takes (pick / remix) and the theme tab are not carried.
 */

/** The manifest's head and versions (newest first) for the artifact, re-read when the head moves, or when `again` does (a
 *  side version adds an entry without moving the head). */
export function useVersionRead(projectId: string, docId: string, head: number | null, enabled: boolean, again = 0) {
  const key = JSON.stringify([projectId, docId, head, again]);
  const [read, setRead] = useState<{ key: string; head: number | null; list: VersionEntry[] | null } | null>(null);
  useEffect(() => {
    if (!enabled) { setRead(null); return; }
    let cancelled = false;
    getVersions(projectId, docId)
      .then((m) => { if (!cancelled) setRead({ key, head: m.head, list: [...m.versions].sort((a, b) => b.version - a.version) }); })
      .catch(() => { if (!cancelled) setRead({ key, head: null, list: null }); });
    return () => { cancelled = true; };
  }, [projectId, docId, key, enabled]);
  return enabled && read?.key === key ? read : null;
}

export function useVersionList(projectId: string, docId: string, head: number | null, enabled: boolean, again = 0): VersionEntry[] | null {
  return useVersionRead(projectId, docId, head, enabled, again)?.list ?? null;
}

/** The version the address asks to look at, when it is a real one that is not the head; else null. */
export function lensVersion(pinned: number | null, head: number | null, list: readonly VersionEntry[] | null): number | null {
  if (pinned === null || list === null || pinned === head) return null;
  return list.some((v) => v.version === pinned) ? pinned : null;
}

/** A restore done by the artifact's own data plane (a demo cut renders the version again, G7 piece 3) instead of
 *  interactive's HTML fork. A refusal comes back in words; `head` set means another version landed since. */
export type RestoreVersion = (version: number, expectHead: number) => Promise<{ version: number } | { error: string; message: string; head?: number }>;

export function ArtifactVersions({ projectId, docId, head, list, lens, onLook, onRestored, restore: restoreWith, asked = null }: {
  projectId: string;
  docId: string;
  head: number | null;
  list: readonly VersionEntry[] | null;
  /** The version being looked at (a real, non-head one), or null. */
  lens: number | null;
  /** Look at a version, or back at the working one (`null`). */
  onLook: (version: number | null) => void;
  /** A restore landed: the new head. */
  onRestored: (newHead: number) => void;
  /** "Open Versions" named this entry: the keyboard and the view go to it once (per `n`). */
  asked?: { version: number; n: number } | null;
  /** The artifact restores through its own data plane; absent = interactive's fork. */
  restore?: RestoreVersion;
}): React.ReactElement {
  const [line, setLine] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = useRef<HTMLOListElement | null>(null);
  const went = useRef(0);
  useEffect(() => {
    if (asked === null || went.current === asked.n) return;
    const row = rows.current?.querySelector<HTMLElement>(`[data-version="${asked.version}"]`);
    if (row == null) return;
    went.current = asked.n;
    row.scrollIntoView?.({ block: 'nearest' });
    row.querySelector<HTMLButtonElement>('[data-testid="artifact-version-lens"]')?.focus({ preventScroll: true });
  }, [asked, list]);
  // A side version was never the working one: it becomes it, not "again".
  const isNow = (version: number, made: number): string => (besideOf(list?.find((v) => v.version === version) ?? { version, parent: null }) !== null
    ? `Version ${version} is now the working version, as version ${made}.` : `Version ${version} is the working version again — as version ${made}.`);
  const restore = async (version: number): Promise<void> => {
    if (busy || head === null) return;
    setBusy(true);
    try {
      if (restoreWith !== undefined) {
        const r = await restoreWith(version, head);
        if ('error' in r) {
          setLine({ bad: true, text: r.error === 'head_moved' ? `Not restored — ${r.head !== undefined ? `version ${r.head}` : 'a newer version'} landed since. Look again.` : `Not restored — ${r.message}` });
          return;
        }
        setLine({ bad: false, text: isNow(version, r.version) });
        onRestored(r.version);
        return;
      }
      const r = await postFork(projectId, docId, version, undefined, head);
      setLine({ bad: false, text: isNow(version, r.version) });
      onRestored(r.version);
    } catch (e) {
      setLine(e instanceof HeadMovedError
        ? { bad: true, text: `Not restored — version ${e.head} landed since. Look again.` }
        : { bad: true, text: `Not restored — ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <aside data-testid="artifact-versions" aria-label="Versions" className="wk-artifact-versions">
      <p className="wk-artifact-versions-title">Versions</p>
      {list === null && <p className="wk-session-grey">Reading the versions…</p>}
      <ol ref={rows} className="wk-artifact-versions-list">
        {(list ?? []).map((v) => {
          const working = v.version === head;
          const looking = v.version === lens;
          return (
            <li key={v.version} data-testid="artifact-version-row" data-version={v.version} data-working={working ? 'true' : 'false'} data-looking={looking ? 'true' : 'false'} className={`wk-artifact-version${looking ? ' wk-artifact-version--on' : ''}`}>
              <button type="button" data-testid="artifact-version-lens" aria-pressed={looking || (lens === null && working)} onClick={() => onLook(working ? null : v.version)} className="wk-since-toggle">
                Version {v.version}
              </button>
              {' · '}<AgeStamp at={Date.parse(v.created_at) || null} now={Date.now()} testId="artifact-version-age" />
              {working && <span className="wk-session-grey"> · working</span>}
              {!working && besideOf(v) !== null && <span data-testid="artifact-version-beside" className="wk-session-grey"> · saved beside version {besideOf(v)}</span>}
              {/* studio#616: the age and the restore arm apart ("18h · Make this the working version"). */}
              {!working && <>{' · '}
                <button type="button" data-testid="artifact-version-restore" disabled={busy || head === null} onClick={() => void restore(v.version)} className="wk-since-toggle">
                  Make this the working version
                </button>
              </>}
            </li>
          );
        })}
      </ol>
      {line !== null && <p data-testid="artifact-version-line" className={`wk-artifact-line${line.bad ? ' wk-artifact-line--bad' : ''}`}>{line.text}</p>}
    </aside>
  );
}

/** The lens: the picked version, read-only in the same sandboxed frame — nothing picks, nothing edits. */
export function VersionLens({ projectId, docId, version, onBack, verify = false }: {
  projectId: string; docId: string; version: number; onBack: () => void;
  /** A URL can name a missing version. A pick from a loaded manifest is already verified. */
  verify?: boolean;
}): React.ReactElement {
  const read = useVersionRead(projectId, docId, null, verify);
  const available = !verify || read?.list?.some(entry => entry.version === version) === true;
  const frameSrc = useFrameSrc(projectId, docId, available ? version : null);
  if (!available) {
    const message = read === null ? 'Checking version ' + version + '…'
      : read.list === null ? 'Couldn’t check the saved versions for this file.'
      : 'Version ' + version + ' is unavailable for this file.';
    return (
      <div className="wk-artifact-body wk-version-message" data-testid="artifact-version-message">
        <p role="status">{message}</p>
        <button type="button" className="wk-link" data-testid="artifact-lens-back" onClick={onBack}>Back to the working version</button>
      </div>
    );
  }
  return (
    <div className="wk-artifact-body" data-testid="artifact-version-frame" data-version={version}>
      {/* studio#616: the lens line carries a CONTROL — its own class, stacked above the frame and taking
          the pointer (the read-only hint style is `pointer-events: none` and paints under the frame). */}
      <p data-testid="artifact-lens-line" className="wk-artifact-hint wk-artifact-hint--control">
        Looking at version {version} — <button type="button" data-testid="artifact-lens-back" onClick={onBack} className="wk-since-toggle">Back to the working version</button>
      </p>
      {frameSrc !== null && <iframe title={`${docId} version ${version}`} className="wk-artifact-frame" sandbox="allow-scripts" src={frameSrc} />}
    </div>
  );
}
