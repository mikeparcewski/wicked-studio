import type { Navigate } from '../../hooks/useRoute.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { listEditors } from '../../api/editors.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { originOf, useOriginTarget } from '../../editors/apps/appOrigin.js';
import { loadAppsDirectory, setArchived, type AppTileData, type AppsDirectory } from '../../editors/apps/appsDirectory.js';
import { fetchGrants } from '../../editors/model.js';
import { APPS_EDITOR } from '../../editors/protocol.js';
import { knowledgeAvailable, type SuggestionGrounds } from '../../editors/apps/suggestionGrounds.js';
import { TileScheduler, TILE_TICK_MS } from '../../editors/apps/liveTiles.js';
import { useProjectsStore } from '../../store/projects.js';
import { sharedKinds } from '../../api/shared-wire.js';
import { useSharedRefresh } from '../../hooks/useSharedRefresh.js';
import { useReportShown } from '../../store/reportShown.js';
import { PageFrame, WaitingUpdate } from '../ui/index.js';
import { AppCard, appPath, type PreviewEditor } from './AppCard.js';
import { NewAppChat } from './NewAppChat.js';
import { ShareSheet } from './ShareSheet.js';
import { ShowOnReport } from './ShowOnReport.js';
import { useFramed } from '../../store/scratchDaemon.js';

export { appPath } from './AppCard.js';

/**
 * APPS (operator 2026-11-03: "a dashboard itself, just of the available apps"): one card per app — its name and line,
 * a live preview of its first page drawn by the `wicked-apps` runtime at card size (read-only: nothing inside reacts),
 * its headline KPI values, its version and receipt, when it last changed and what it reads. The card opens the app
 * in Preview; Edit and Share sit on it, and its ⋯ menu holds Show on Report (DES-REPORT-DASHBOARDS-001 §2). With crew's
 * app store the cards are crew's apps; without it, the two sample apps, labelled as samples, with their own rows.
 *
 * `?project=<id>` lists one project's apps (crew's `GET /apps?project=`), saying so with "Show all apps"; a Report's
 * "Choose what shows here" opens it with its origin, and the page then offers "Back to Report".
 *
 * (plugins G16, operator ruling D5) Archive with Restore, never a delete: a card's ⋯ menu holds Archive, which hides the
 * app from this list (crew keeps it, closed to changes); "Archived" lists those, each with Restore. A phone is view +
 * chat (the approved exception): its cards offer no Edit, menu (Show on Report, Archive) or Restore.
 */

/** A window under 640 px: the phone layout, where an app is view + chat only. */
function usePhone(): boolean {
  const q = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 639px)') : null;
  const [phone, setPhone] = useState(q?.matches ?? false);
  useEffect(() => {
    if (q === null) return undefined;
    const on = (): void => setPhone(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, [q]);
  return phone;
}

/** Archive in a card's ⋯ menu: one click (nothing is lost, Restore brings it back), saying what it does. */
function ArchiveItem({ tile, onArchive }: { tile: AppTileData; onArchive: (t: AppTileData) => void }): React.ReactElement {
  return (
    <div className="wk-apps-archive-item" data-testid="apps-card-archive-item">
      <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="apps-card-archive" onClick={() => onArchive(tile)}>Archive</button>
      <p className="wk-apps-archive-help">Hides it from Apps and stops changes. Nothing is deleted: restore it from Archived.</p>
    </div>
  );
}

/** The `?project=` filter, when it is an id-shaped value (anything else lists every app). */
export function projectFilterOf(search: string): string | null {
  const v = new URLSearchParams(search).get('project');
  return v !== null && /^[A-Za-z0-9_-]{1,128}$/u.test(v) ? v : null;
}

export function AppsPage({ navigate, search = '' }: { navigate: Navigate; search?: string }): React.ReactElement {
  const filter = projectFilterOf(search);
  const origin = originOf(search);
  const back = useOriginTarget(search);
  const projects = useProjectsStore((s) => s.projects);
  useEffect(() => { const p = useProjectsStore.getState(); if (filter !== null && p.projects.length === 0 && !p.loading) void p.load(); }, [filter]);
  const shown = useReportShown((s) => s.shown);
  const [dir, setDir] = useState<AppsDirectory | null>(null);
  const [editor, setEditor] = useState<PreviewEditor>({ kind: 'loading' });
  const [chosenProject, setChosenProject] = useState<string | null>(null);
  const [grounds, setGrounds] = useState<SuggestionGrounds | null>(null);
  const knows = knowledgeAvailable(grounds !== null && grounds.projectId === chosenProject ? grounds.summary : undefined);
  const [sharing, setSharing] = useState<AppTileData | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [turnsOn, setTurnsOn] = useState(false);
  const [queriesOn, setQueriesOn] = useState(false);
  const [publishEnabled, setPublishEnabled] = useState(false);
  /** (G16) Which apps the page lists: the active ones, or the archived ones. */
  const [scope, setScope] = useState<'active' | 'archived'>('active');
  /** What the last Archive or Restore did, with its way back (the inverse, fixed when it landed), or why it did not. */
  const [line, setLine] = useState<{ text: string; undo: { tile: AppTileData; to: boolean } | null; fail: boolean } | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const phone = usePhone();
  /** crew archives (seen once, kept): the switch stays mounted while the list reloads, so its focus is not lost. */
  const [archivesSeen, setArchivesSeen] = useState(false);
  const lineRef = useRef<HTMLParagraphElement | null>(null);
  // A framed studio changes nothing (§7.1, S8): no app is made from inside another page.
  const framed = useFramed();
  // ONE scheduler for the page: every card's live reads share its limit (at most 3 at once) and its stagger.
  const scheduler = useMemo(() => new TileScheduler(), []);
  useEffect(() => {
    const tick = (): void => scheduler.tick();
    const t = setInterval(tick, TILE_TICK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [scheduler]);
  useEffect(() => {
    let cancelled = false;
    setDir(null);
    setEditor({ kind: 'loading' });
    void (async () => {
      // A daemon that can't be reached is an error to retry, never "no app store" (codex r9: samples stood in for
      // crew's apps when health failed).
      let hasStore: boolean;
      try {
        const caps = (await api.getHealth()).capabilities?.apps;
        hasStore = caps !== undefined;
        if (!cancelled) { setTurnsOn(caps?.turns === true); setQueriesOn(caps?.query === true); setPublishEnabled(caps?.publish === true); }
      } catch (e) {
        if (!cancelled) setDir({ source: 'error', message: `the daemon did not answer (${e instanceof Error ? e.message : String(e)})` });
        return;
      }
      void loadAppsDirectory(hasStore, filter, scope).then((d) => { if (!cancelled) setDir(d); });
      try {
        const editors = await listEditors();
        if (cancelled) return;
        const e = editors?.find((x) => x.id === APPS_EDITOR && x.enabled !== false);
        if (e === undefined) { setEditor({ kind: 'absent' }); return; }
        const decided = await fetchGrants(e.id, e.version, e.sha256, null);
        if (!cancelled) setEditor({ kind: 'ready', entry: { version: e.version, sha: e.sha256, grants: decided.grants } });
      } catch {
        if (!cancelled) setEditor({ kind: 'unread', message: 'Preview not shown: the editors list did not answer' });
      }
    })();
    return () => { cancelled = true; };
  }, [attempt, filter, scope]);

  // A teammate's app, version or archive: the cards stay until the new list lands, and when the read fails.
  const listed = useRef({ filter, scope });
  listed.current = { filter, scope };
  const update = useSharedRefresh(sharedKinds('app'), async () => {
    // The list could not be read before: the page's own load starts over (it asks crew what it serves first).
    if (dir?.source === 'error') { setAttempt((n) => n + 1); return undefined; }
    const asked = listed.current;
    const next = await loadAppsDirectory(true, asked.filter, asked.scope);
    if (next.source !== 'crew') return false;
    return () => { if (listed.current.filter === asked.filter && listed.current.scope === asked.scope) setDir((cur) => (cur === null ? cur : next)); };
  }, { enabled: dir !== null && (dir.source === 'crew' || dir.source === 'error'), blocked: acting !== null });

  /** (G16) Archive (`to` true) or restore an app; the list is read again after it, and the line says what happened. */
  const setTileArchived = async (t: AppTileData, to: boolean, undoable: boolean): Promise<void> => {
    if (framed || acting !== null) return;
    setActing(t.slug);
    try {
      const r = await setArchived(t.slug, to);
      if (!r.ok) { setLine({ text: `${to ? 'Not archived' : 'Not restored'}: ${r.message}`, undo: null, fail: true }); return; }
      setLine({ text: to ? `Archived “${t.name}”. It is under Archived; nothing was deleted.` : `Restored “${t.name}” to Apps.`, undo: undoable ? { tile: t, to: !to } : null, fail: false });
      update.covered();
      setAttempt((n) => n + 1);
      // The card (and the control that was focused) leaves this list: the focus goes to the line that says so.
      requestAnimationFrame(() => lineRef.current?.focus());
    } finally {
      setActing(null);
    }
  };
  // What shows on Report: the cards' "On Report" pill and their ⋯ menu's switch read it.
  const crewDir = dir !== null && dir.source === 'crew';
  // `?new=1` (Create an app): the box for a new app takes the focus once this page can offer it; the address drops it.
  const startApp = new URLSearchParams(search).get('new') === '1';
  useEffect(() => {
    if (!startApp) return;
    if (scope !== 'active') { setScope('active'); setLine(null); return; }
    if (!turnsOn || !crewDir) return;
    const params = new URLSearchParams(search);
    params.delete('new');
    navigate('/apps' + (params.size === 0 ? '' : '?' + params.toString()), { replace: true });
  }, [startApp, search, scope, turnsOn, crewDir, navigate]);
  useEffect(() => { if (crewDir) void useReportShown.getState().loadShown(); }, [crewDir]);
  const apps = dir !== null && dir.source !== 'error' ? dir.apps : [];
  // Archive is offered only where crew says it archives (its records carry `archived`, read from the whole list, so the
  // switch stays when every app is archived); Archived is listed with it.
  const archives = archivesSeen || scope === 'archived' || (dir !== null && dir.source === 'crew' && dir.archives === true);
  useEffect(() => { if (dir !== null && dir.source === 'crew' && dir.archives === true) setArchivesSeen(true); }, [dir]);
  const skipped = dir !== null && dir.source !== 'error' ? dir.skipped : 0;
  // Opened from a Report: the cards (and Edit) carry the way back on to the app, whose crumb then leads there.
  const carry = back !== null ? origin : null;
  const filterName = filter === null ? null : projects.find((p) => p.id === filter)?.name ?? filter;
  const keep = origin === null ? '' : `?from=${encodeURIComponent(origin.kind === 'report' ? 'report' : `project:${origin.id}`)}`;
  return (
    <PageFrame data-testid="apps-page" title={PAGE_NAMES.apps}
      intro={`Dashboards and tools over your data${knows ? ' and what your projects know' : ''}, built by chat. Open one to use it and to ask for changes; Edit is for fine-tuning by hand.`}>
      {(filter !== null || back !== null) && (
        <p className="wk-apps-filterline" data-testid="apps-filter">
          {filter !== null && (
            <>
              <span data-testid="apps-filter-project">Showing <b>{filterName}</b></span>{' · '}
              <a href={`/apps${keep}`} className="wk-link" data-testid="apps-filter-all" onClick={(e) => { e.preventDefault(); navigate(`/apps${keep}`); }}>Show all apps</a>
            </>
          )}
          {back !== null && (
            <>
              {filter !== null && ' · '}
              <a href={back.path} className="wk-link" data-testid="apps-back-report" onClick={(e) => { e.preventDefault(); navigate(back.path); }}>Back to Report</a>
            </>
          )}
        </p>
      )}
      {archives && (
        <p className="wk-apps-scope" data-testid="apps-scope">
          <span className="wk-seg" role="group" aria-label="Which apps">
            <button type="button" className={`wk-seg-btn${scope === 'active' ? ' wk-seg-btn--on' : ''}`} data-testid="apps-scope-active" aria-pressed={scope === 'active'} onClick={() => { setScope('active'); setLine(null); }}>Apps</button>
            <button type="button" className={`wk-seg-btn${scope === 'archived' ? ' wk-seg-btn--on' : ''}`} data-testid="apps-scope-archived" aria-pressed={scope === 'archived'} onClick={() => { setScope('archived'); setLine(null); }}>Archived</button>
          </span>
        </p>
      )}
      {line !== null && (
        <p ref={lineRef} tabIndex={-1} className={`wk-apps-dash-line${line.fail ? ' wk-apps-dash-line--fail' : ''}`} data-testid="apps-archive-line" aria-live="polite">
          {line.text}
          {line.undo !== null && !phone && !framed && <> <button type="button" className="wk-btn wk-btn--link" data-testid="apps-archive-undo" disabled={acting !== null} onClick={() => void setTileArchived(line.undo!.tile, line.undo!.to, false)}>Undo</button></>}
        </p>
      )}
      {turnsOn && dir !== null && dir.source === 'crew' && scope === 'active' && (
        <NewAppChat focusComposer={startApp} onProject={setChosenProject} onGrounds={setGrounds} navigate={navigate} projectOfApps={filter ?? dir.apps.find((a) => a.detail !== null)?.detail?.projectId ?? null} framed={framed} />
      )}
      {dir === null && <div className="wk-apps-grid" data-testid="apps-loading">{[0, 1, 2].map((i) => <div key={i} className="wk-appcard wk-appcard--ghost" />)}</div>}
      {dir !== null && dir.source === 'error' && (
        <p className="wk-apps-dash-line wk-apps-dash-line--fail" data-testid="apps-error">
          The apps could not be read: {dir.message}. <button type="button" className="wk-btn wk-btn--link" data-testid="apps-retry" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </p>
      )}
      {skipped > 0 && (
        <p className="wk-apps-dash-line" data-testid="apps-skipped">{skipped === 1 ? 'One app crew lists has' : `${skipped} apps crew lists have`} an address studio can’t open, so {skipped === 1 ? 'it is' : 'they are'} not shown.</p>
      )}
      <WaitingUpdate update={update} />
      {dir !== null && dir.source === 'sample' && (
        <p className="wk-apps-dash-line" data-testid="apps-samples-note">This daemon has no app store yet: these are two sample apps, with made-up rows. Nothing reaches a source.</p>
      )}
      {dir !== null && dir.source !== 'error' && apps.length === 0 && (
        <div className="wk-apps-grid" data-testid="apps-empty">
          <div className="wk-appcard wk-appcard--ghost wk-appcard--empty">
            <div className="wk-appcard-prev wk-appcard-prev--ghost"><i /><i /><i /><i /></div>
            <p className="wk-appcard-desc">{scope === 'archived' ? (phone ? 'No archived app. Archiving is on a larger screen.' : 'No archived app. Archive one from its card’s ⋯ menu; it comes back with Restore.') : filter !== null ? `${filterName ?? 'This project'} has no app yet.` : 'Apps are dashboards and tools over your data: describe one above and it is built for you.'}</p>
          </div>
        </div>
      )}
      {apps.length > 0 && (
        <div ref={update.ref} className="wk-apps-grid" data-testid="apps-grid">
          {apps.map((t) => t.archived != null ? (
            // (G16) An archived app: open it to look (read-only), or Restore it to Apps. No Edit, Share or menu.
            <AppCard key={t.slug} tile={t} editor={editor} navigate={navigate} scheduler={dir?.source === 'crew' && queriesOn ? scheduler : null} origin={carry}
              badge={<span className="wk-pill" data-testid="apps-card-archived">Archived</span>}
              actions={!phone && !framed ? (
                <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="apps-card-unarchive" disabled={acting !== null} onClick={() => void setTileArchived(t, false, true)}>Restore</button>
              ) : null} />
          ) : (
            <AppCard key={t.slug} tile={t} editor={editor} navigate={navigate} scheduler={dir?.source === 'crew' && queriesOn ? scheduler : null} origin={carry}
              badge={!t.sample && shown.includes(t.slug) ? <span className="wk-pill wk-pill--good" data-testid="apps-card-onreport">On Report</span> : null}
              // A phone is view + chat: no menu (Show on Report and Archive both change something).
              menu={dir?.source === 'crew' && !t.sample && !phone ? (
                <>
                  <ShowOnReport slug={t.slug} name={t.name} projectId={t.projectId ?? null} variant="menu" navigate={navigate} framed={framed} />
                  {t.archived === null && !framed && <ArchiveItem tile={t} onArchive={(x) => void setTileArchived(x, true, true)} />}
                </>
              ) : null}
              actions={(
                <>
                  {/* A phone is view + chat (operator ruling D5): no Edit there. */}
                  {!phone && <a href={appPath(t.slug, 'edit', carry)} className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="apps-card-edit" onClick={(e) => { e.preventDefault(); navigate(appPath(t.slug, 'edit', carry)); }}>Edit</a>}
                  {/* Share says whether a published copy exists, which only the app's detail tells. */}
                  {t.detail !== null && <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="apps-card-share" onClick={() => setSharing(t)}>Share</button>}
                </>
              )} />
          ))}
        </div>
      )}
      {sharing !== null && <ShareSheet name={sharing.name} slug={sharing.slug} published={sharing.published} {...(sharing.detail !== null ? { detail: sharing.detail } : {})}
        publishEnabled={publishEnabled} publishDisabledWhy={framed ? 'Open studio on its own to publish.' : sharing.sample ? 'Sample apps cannot be published.' : null}
        onStarted={() => navigate(appPath(sharing.slug))} onClose={() => setSharing(null)} />}
    </PageFrame>
  );
}
