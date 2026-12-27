import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { api } from '../../api/client.js';
import { readErrorKind } from '../../api/errors.js';
import { getCachedRoster, setCachedRoster } from '../../store/rosterCache.js';
import { agentTiles, authOf, fixLabel, newWorkWord, readyNote, type AgentRow, type Cell } from '../../board/agentsModel.js';
import { agentStatus, agentsSentence, agentWeekLine } from '../../board/calmAgents.js';
import { helperNotInstalled, helperRuntimeDown, runtimeStart } from '../../board/agentsCopy.js';
import { relTime } from '../../board/relTime.js';
import { AGENTS_PATH, type Navigate } from '../../hooks/useRoute.js';
import { PAGE_NAMES } from '../../board/pageNames.js';
import { StateBanner } from '../ui/StateBanner.js';
import { OverflowMenu } from '../ui/OverflowMenu.js';
import { TechDetails } from '../ui/TechDetails.js';
import { CalmAction, CalmButton, CalmEmpty, CalmFacts, CalmHead, CalmLoading, CalmRow, CalmRows, CalmSection, type CalmTone } from '../calm/Calm.js';
import { AgentModal } from './AgentModal.js';
import { EFFORT_WORD, SeatDefaultsForm } from './SeatDefaultsForm.js';
import { readMayManageSeats, seatDefaultsOf } from '../../api/seatDefaults-wire.js';
import { isProfileKey, signInKeyOf } from '../../store/composerSeats.js';
import { cliLabel } from '../../board/seatNames.js';
import { useAgentLogin } from './agentLogin.js';
import { setupSettled, withRowRuntime } from '../../board/firstUse.js';
import { useFirstUseReads } from '../../store/firstUseReads.js';
import { SetupPanel, type SetupAuthor } from './SetupPanel.js';
import { NewProjectModal } from '../NewProjectModal.js';
import { useAgentRows } from './useAgentRows.js';
import { PageAskButton, usePageChatFor } from '../chat/PageChat.js';

/**
 * THE AGENTS PAGE (`/agents`, DES-seats-page §3; the calm pages mockup, 2026-10-26): a title, one
 * sentence ("3 of 5 are ready to work"), and one row per AI agent — its name, this week's steps and
 * how many passed first time, and ONE status word (Ready / Out of quota, back at HH:MM / Not signed
 * in → Sign in). The seat's details (sign-in, how it is governed, version, account) open under the
 * row; the row itself opens the agent's modal (what is happening, sign in or out, new work) —
 * `?fix=<key>` opens it. "Add a helper" gives a tool one more name, model and effort. Under the helpers, apart from
 * them, sit the connections: each tool once, the helpers that share it, and its sign-in. The reads are shared with the rail's Agents dot
 * (`store/agentsReads.ts`).
 */

export { AGENTS_PATH };
export const INSTALL_DOCS = 'https://github.com/mikeparcewski/wicked-crew#install--quickstart';
/** An unread sign-in is read again every this many ms, at most {@link UNKNOWN_REREADS} times in a row. */
export const UNKNOWN_REREAD_MS = 15_000;
export const UNKNOWN_REREADS = 8;

const TONE: Record<Cell['tone'], CalmTone> = { ok: 'ok', gate: 'gate', fail: 'fail', quiet: 'quiet' };

/** A cell's word (the testid's text, as the old table had it) and its muted sub. */
function CellWords({ c, testId }: { c: Cell; testId: string }): React.ReactElement {
  return <><span data-testid={testId} className={`wk-agents-word wk-agents-word--${c.tone}`}>{c.word}</span>{c.sub !== null && <span className="wk-calm-sub-inline">{` · ${c.sub}`}</span>}</>;
}

/** The name's second line when there is no week to tell: the account kind, opt-in or left out of new work. */
function agentSub(row: AgentRow): string | null {
  const parts = [row.account, row.optIn ? 'opt-in' : row.picked && row.jobWork ? null : 'not used for new work'].filter((x): x is string => x !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

/** One agent: its name, its week, its one status word; the seat's details open under it. */
function AgentLine({ r, tool, open, edit, editing }: {
  r: AgentRow; open: (key: string) => void;
  /** The tool a named helper runs on, or null for the tool itself. */
  tool: string | null;
  /** Absent when this person may not change helpers. */
  edit?: ((key: string) => void) | undefined;
  editing: boolean;
}): React.ReactElement {
  const defaults = seatDefaultsOf(r.seat);
  const runtime = helperRuntimeDown(r);
  const status = runtime === null ? agentStatus(r) : { word: runtime, tone: 'fail' as const, move: null };
  const fix = fixLabel(r);
  const week = agentWeekLine(r);
  const state = runtime === null && r.sign.word === 'Signed out' ? 'Not signed in' : week ?? agentSub(r);
  const sub = defaults === undefined ? state
    : [tool, defaults.model ?? 'its default model', defaults.effort === null ? null : `${EFFORT_WORD[defaults.effort]} effort`, state].filter((x) => x !== null).join(' · ');
  const notes = r.issues.filter((i) => i.severity === 'note').length;
  return (
    <CalmRow data-testid="agents-row" data={{ agent: r.key, ready: r.ready.word }}
      tone={status.move === 'signin' ? 'quiet' : TONE[status.tone]} title={r.name}
      sub={sub}
      meta={status.move === 'signin' ? undefined : <span data-testid="agents-status">{status.word}</span>} metaTone={TONE[status.tone]}
      onOpen={() => open(r.key)} openTestId={/* testid */ 'agents-open'} openData={{ agent: r.key }} openLabel={`Open ${r.name}: new work, sign-in and sign-out`}
      trailing={runtime !== null ? <CalmButton onClick={() => open(r.key)}>{runtimeStart(runtime).button}</CalmButton> : status.move === 'signin'
        ? <button type="button" data-testid="agents-fix" data-agent={r.key} data-tone={fix?.tone ?? 'fail'} className="wk-calm-btn wk-calm-btn--link"
            aria-label={tool === null ? `Sign in to ${r.name}` : `Sign in to ${tool} for ${r.name}`} onClick={() => open(signInKeyOf(r.key))}>Sign in</button>
        // A problem always shows; a warning only beside a ready word (a bench's word already says what is wrong).
        : fix !== null && (fix.tone === 'fail' || (fix.tone === 'gate' && status.tone === 'ok'))
          ? <button type="button" data-testid="agents-fix" data-agent={r.key} data-tone={fix.tone} className={`wk-calm-btn wk-calm-btn--link wk-agents-fixlink wk-agents-fixlink--${fix.tone}`}
              aria-label={`${fix.label} for ${r.name}: what is happening and how to fix it`} onClick={() => open(r.key)}>{fix.label}</button>
          : null}
      detailsLabel={`${r.name}: helper details`}
      details={(
        <>
          <CalmFacts data-testid="agents-details" facts={[
            ...(defaults !== undefined ? [
              { k: 'Tool', v: tool },
              { k: 'Model', v: defaults.model ?? `${tool}’s own default` },
              { k: 'Effort', v: defaults.effort === null ? `${tool}’s own default` : EFFORT_WORD[defaults.effort] },
            ] : []),
            { k: 'Ready for work', v: <CellWords c={runtime === null ? r.ready : { word: runtime, tone: 'fail', sub: null }} testId="agents-ready" /> },
            { k: 'Sign-in', v: <CellWords c={runtime === null ? r.sign : { word: runtime, tone: 'fail', sub: null }} testId="agents-sign" /> },
            { k: 'How it’s governed', v: <CellWords c={r.governed} testId="agents-governed" /> },
            { k: 'Version', v: <CellWords c={r.version} testId="agents-version" /> },
            ...(r.account !== null ? [{ k: 'Account', v: r.account }] : []),
            { k: 'New work', v: newWorkWord(r) },
            // studio#856: the two roles apart, each with the service's reason when it is off.
            { k: 'Reviews', v: <CellWords c={r.roles.reviews} testId="agents-role-reviews" /> },
            { k: 'Work', v: <CellWords c={r.roles.work} testId="agents-role-work" /> },
            ...(fix !== null ? [{ k: 'To look at', v: `${fix.label}${notes > 0 && fix.tone !== 'quiet' ? ` · plus ${notes} ${notes === 1 ? 'note' : 'notes'}` : ''}` }] : []),
          ]} />
          <div className="wk-calm-row-acts">
            <CalmButton testId="agents-details-open" onClick={() => open(r.key)}>{`Open ${r.name}`}</CalmButton>
            {defaults !== undefined && edit !== undefined && (
              <button type="button" data-testid="agents-seat-edit" data-agent={r.key} className="wk-calm-btn wk-calm-btn--secondary" disabled={editing}
                aria-label={`Change ${r.name}: name, model and effort`} onClick={() => edit(r.key)}>Change name, model or effort</button>
            )}
          </div>
        </>
      )} />
  );
}

/** One connection: the tool, the helpers that use it, and its sign-in. Its row opens the tool's dialog, where that is managed. */
function ConnectionLine({ r, helpers, open }: { r: AgentRow; helpers: readonly string[]; open: (key: string) => void }): React.ReactElement {
  const runtime = helperRuntimeDown(r);
  const state: { word: string; tone: CalmTone } = runtime !== null ? { word: runtime, tone: 'fail' }
    : helperNotInstalled(r) ? { word: 'Not installed', tone: 'fail' }
    : r.sign.word === 'Signed out' ? { word: 'Not signed in', tone: 'quiet' }
    : { word: r.sign.word, tone: TONE[r.sign.tone] };
  return (
    <CalmRow data-testid="agents-connection" data={{ agent: r.key }} tone={state.tone} title={r.name}
      sub={helpers.length === 1 ? 'Used by one helper' : `Used by ${new Intl.ListFormat('en', { type: 'conjunction' }).format(helpers)}`}
      meta={<span data-testid="agents-connection-sign">{state.word}</span>} metaTone={state.tone}
      onOpen={() => open(r.key)} openTestId={/* testid */ 'agents-connection-open'} openData={{ agent: r.key }}
      openLabel={`Open the ${r.name} connection, used by ${helpers.length} ${helpers.length === 1 ? 'helper' : 'helpers'}: ${state.word}`} />
  );
}

/**
 * THE AGENTS PANEL — the page's contents with no page chrome of its own, so a host can mount it
 * (operator 2026-10-13: the Desk's "Agents" tab, hosted by studio-desk-v2). `basePath` is the
 * host's address for the panel (`/agents` standalone; the Desk tab's address when hosted): a fix
 * button opens `<basePath>…fix=<key>`, and closing the modal returns to `basePath`. "Check all again"
 * rides the panel's own toolbar, so the host needs no actions slot.
 */
export function AgentsPanel({ search, navigate, basePath = AGENTS_PATH }: {
  search: string; navigate: Navigate; basePath?: string;
}): React.ReactElement {
  usePageChatFor('agents', 'Knows Helpers: who is signed in, ready and how each has done this week.', 'agents-panel');
  const v = useAgentRows();
  const [, tick] = useState(0);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => { void v.reload(); /* a fresh reading each time the page opens */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  // An agent whose sign-in studio's service has not read yet (its check is still running, or timed
  // out on a busy computer) is read again shortly, a bounded number of times, so the row turns into
  // the answer without a reload instead of staying "Unknown" while the service already knows.
  // Read from the rows on screen: a failed full re-read keeps its cached rows, and an Unknown among
  // them still recovers on its own (codex r2).
  const unread = v.hasRoster && v.settled && v.rows.some((r) => authOf(r.seat) === 'unknown');
  // Tries so far in this unread spell: every try counts (answered or failed), so a failed read never
  // stops the next one; an answer that reads everyone ends the spell.
  const [rereads, setRereads] = useState(0);
  useEffect(() => {
    if (!unread) { setRereads(0); return; }
    if (rereads >= UNKNOWN_REREADS) return;
    let live = true;
    const t = setTimeout(() => {
      // The roster alone (no diagnostics, no week record). Its answer is deposited only if no newer
      // roster landed while it was out (a sign-in check, another surface) and the panel is still here.
      const before = getCachedRoster();
      Promise.resolve()
        .then(() => api.getRoster())
        .then(({ roster }) => { if (live && Array.isArray(roster) && getCachedRoster() === before) setCachedRoster(roster); })
        .catch(() => { /* counted below; the next try follows */ })
        .finally(() => { if (live) setRereads((n) => n + 1); });
    }, UNKNOWN_REREAD_MS);
    return () => { live = false; clearTimeout(t); };
  }, [unread, rereads]);

  const params = new URLSearchParams(search);
  const fix = params.get('fix');
  // First use (§5.2): `?setup=1` shows the setup steps above the table; an agent's modal keeps them open behind it.
  const firstUse = useFirstUseReads();
  // Held here and not in the steps, which are taken down while a refresh is out.
  const [creating, setCreating] = useState(false);
  const [author, setAuthor] = useState<SetupAuthor>({ name: '', email: '' });
  useEffect(() => {
    void firstUse.load(true);
    const timer = setInterval(() => { void useFirstUseReads.getState().load(true); }, 30_000);
    return () => clearInterval(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setup = firstUse.state === 'ok' && (params.get('setup') === '1' || !setupSettled(firstUse.setup, {
    rows: v.rows, repos: firstUse.repos, projects: firstUse.projects, checks: withRowRuntime(firstUse.checks, v.rows),
  }));
  const join = (path: string, q: string): string => `${path}${path.includes('?') ? '&' : '?'}${q}`;
  const here = params.get('setup') === '1' ? join(basePath, 'setup=1') : basePath;
  const withFix = (key: string): string => join(here, `fix=${encodeURIComponent(key)}`);
  const known = fix !== null && v.rows.some((r) => r.keys.includes(fix));
  // An unknown key lands on the page with no modal and no error (§2.2).
  useEffect(() => {
    if (fix !== null && v.rosterState === 'ok' && !known) navigate(here, { replace: true });
  }, [fix, known, v.rosterState, navigate, here]);
  const open = (key: string): void => navigate(withFix(key));
  const close = (): void => navigate(here, { replace: true });

  const retry = (): void => { setRetrying(true); void v.reload().finally(() => setRetrying(false)); };
  // "Check sign-ins now": every agent with a sign-in re-checks on the daemon at once (the login hook), then one full re-read.
  const login = useAgentLogin();
  const checkAll = (): void => {
    setRetrying(true);
    const keys = [...new Set(v.rows.filter((r) => r.sign.word !== 'No sign-in needed').map((r) => signInKeyOf(r.key)))];
    void Promise.allSettled(keys.map((k) => login.checkNow(k))).then(() => v.reload()).finally(() => setRetrying(false));
  };
  const rosterFailed = v.rosterState === 'failed';
  const kind = rosterFailed ? readErrorKind(v.rosterError) : null;

  // The page's other moves, behind one quiet menu.
  const menu = (
    <OverflowMenu label="More for helpers" data-testid="agents-more" items={[
      { id: 'check', label: retrying ? 'Checking…' : 'Check sign-ins now', testId: 'agents-check-all', onSelect: checkAll, disabled: retrying ? 'Checking now' : null },
      { id: 'install', label: 'Install another AI tool', testId: 'agents-install', onSelect: () => { window.open(INSTALL_DOCS, '_blank', 'noopener,noreferrer'); } },
      ...(setup ? [] : [{ id: 'setup', label: 'Setup guide', testId: 'agents-setup-guide', onSelect: () => navigate(join(basePath, 'setup=1')) }]),
    ]} />
  );

  // A person can add several helpers on one tool, each with its own name, model and effort (crew's managed seats).
  const [mayManage, setMayManage] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void readMayManageSeats(controller.signal).then((may) => { if (!controller.signal.aborted) setMayManage(may); });
    return () => controller.abort();
  }, []);
  /** The open form: a helper's key, or `new`. */
  const [editor, setEditor] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ key: string; name: string; added: boolean } | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  /** Where the focus goes once the form is gone. */
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (editor !== null || returnTo.current === null) return;
    const key = returnTo.current;
    returnTo.current = null;
    const at = key === 'new' ? null : [...panel.current?.querySelectorAll<HTMLElement>('[data-testid="agents-seat-edit"]') ?? []].find((el) => el.dataset['agent'] === key);
    (at ?? panel.current?.querySelector<HTMLElement>('[data-testid="agents-add"], [data-testid="agents-more-button"]'))?.focus();
  }, [editor]);
  const edit = (key: string): void => { setSaved(null); setEditor(key); };
  const closeEditor = (): void => { returnTo.current = editor; setEditor(null); };
  const toolOf = (r: AgentRow): string | null => isProfileKey(r.key) ? v.rows.find((x) => x.key === signInKeyOf(r.key))?.name ?? cliLabel(signInKeyOf(r.key)) : null;
  const editedSeat = editor === null || editor === 'new' ? null : v.rows.find((r) => r.key === editor)?.seat;

  const savedRow = saved === null ? undefined : v.rows.find((r) => r.key === saved.key);
  /** The connections: every helper but a named one has its own; a named one uses its tool's. */
  const connections = v.rows.filter((r) => !isProfileKey(r.key));
  const signedOutN = connections.filter((r) => r.sign.word === 'Signed out').length;
  const [connectionsOpen, setConnectionsOpen] = useState(false);

  /** The tool the saved helper waits for: it takes no work until the tool is signed in. */
  const waitsFor = savedRow?.sign.word === 'Signed out' ? toolOf(savedRow) : null;

  let sentence: React.ReactNode;
  let body: React.ReactNode;
  if (rosterFailed && !v.hasRoster) {
    sentence = 'Studio couldn’t ask your helpers just now.';
    body = kind === 'offline'
      ? (
        <>
          <StateBanner kind="offline" onRetry={retry} retrying={retrying} data-testid="agents-banner" />
          <p className="wk-calm-foot">So it can’t say which helpers are ready. If this keeps happening, start studio’s service again on this computer, then Retry.</p>
          <TechDetails data-testid="agents-offline-how" summary="How to start studio’s service" text={['In a terminal: npx wicked-crew serve', 'Installed as a login service: wicked-crew serve --install-service starts it again.']} />
        </>
      )
      : (
        <>
          <StateBanner kind="error" what="helpers" error={v.rosterError instanceof Error ? v.rosterError.message : null} onRetry={retry} retrying={retrying} data-testid="agents-banner" />
          <p className="wk-calm-foot">If it keeps failing, Health shows whether studio’s service is working.</p>
          <div><a href="/watch" className="wk-calm-btn wk-calm-btn--secondary" data-testid="agents-health-link" onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); navigate('/watch'); }}>Open Nerve Center</a></div>
        </>
      );
  } else if (!v.hasRoster) {
    sentence = 'Asking each helper…';
    body = <CalmLoading data-testid="agents-loading" rows={5} label="Asking each helper" />;
  } else if (v.rows.length === 0) {
    sentence = agentsSentence(v.rows);
    body = (
      <CalmEmpty data-testid="agents-empty" title="No helpers found on this computer."
        body={<p>Install one of Claude Code, Codex, Pi, GitHub Copilot CLI or opencode, then check again.</p>}
        action={<>
          <a href={INSTALL_DOCS} target="_blank" rel="noreferrer" className="wk-calm-btn wk-calm-btn--primary">How to install a helper</a>
          <CalmButton onClick={retry} disabled={retrying}>{retrying ? 'Checking…' : 'Check again'}</CalmButton>
        </>} />
    );
  } else {
    sentence = (
      <>
        <span data-testid="agents-ready-count">{agentsSentence(v.rows)}</span>{' '}
        {/* Away while a helper is added or changed: that form says it too, and its model and effort need the room. */}
        {editor === null && <span data-testid="agents-about">A helper is who you pick for a chat or a job: a name, a model and an effort. A connection is the AI tool behind it, with its sign-in, models and usage limits. Several helpers can share one connection.</span>}
      </>
    );
    const missing = [v.diagState === 'failed' ? 'how often each helper has to start fresh' : null, v.recordState === 'failed' ? 'this week’s steps' : null].filter((x): x is string => x !== null);
    const qeShared = v.rows.every((r) => r.qe === null);
    const checked = v.readAt !== null ? relTime(v.readAt) : null;
    const t = agentTiles(v.rows);
    const others = [t.floorOnly > 0 ? `${t.floorOnly} on a sandbox floor only` : null, t.boundaryOnly > 0 ? `${t.boundaryOnly} on a repository boundary only` : null].filter((x): x is string => x !== null);
    body = (
      <>
        {rosterFailed && <StateBanner kind="stale" asOf={v.readAt} onRetry={retry} retrying={retrying} data-testid="agents-banner" />}
        {missing.length > 0 && <StateBanner kind="partial" what={missing.join(' and ')} data-testid="agents-partial" />}
        <CalmSection label="Your helpers" tools={menu} data-testid="agents-list-sec">
          <CalmRows data-testid="agents-list" label="Helpers">
            {v.rows.map((r) => <AgentLine key={r.key} r={r} tool={toolOf(r)} open={open} editing={editor !== null} edit={mayManage === true ? edit : undefined} />)}
          </CalmRows>
          {mayManage === false && <p className="wk-calm-foot" data-testid="agents-manage-refused">Only a person with operator rights can add or change helpers here.</p>}
        </CalmSection>
        <CalmSection label="Connections" data-testid="agents-connections">
          <p className="wk-calm-foot" data-testid="agents-connections-about">Sign-in is kept here, once for each AI tool. Signing out of a connection stops every helper that uses it.</p>
          <details className="wk-calm-disclose" open={connectionsOpen} onToggle={(e) => setConnectionsOpen(e.currentTarget.open)}>
            <summary data-testid="agents-connections-toggle"><ChevronDown size={16} aria-hidden className="wk-calm-chev" /> {`${connections.length} ${connections.length === 1 ? 'connection' : 'connections'}${signedOutN > 0 ? ` · ${signedOutN} not signed in` : ''}`}</summary>
            <div className="wk-calm-disclose-body">
              {connectionsOpen && (
                <CalmRows data-testid="agents-connection-list" label="Connections">
                  {connections.map((r) => <ConnectionLine key={r.key} r={r} open={open} helpers={v.rows.filter((x) => signInKeyOf(x.key) === r.key).map((x) => x.name)} />)}
                </CalmRows>
              )}
            </div>
          </details>
        </CalmSection>
        {/* What the top of the page leaves out: how ready, how closely checked, what to fix. */}
        <details className="wk-calm-disclose" data-testid="agents-tiles">
          <summary><ChevronDown size={16} aria-hidden className="wk-calm-chev" /> Readiness and safety checks</summary>
          <div className="wk-calm-disclose-body">
            <CalmFacts facts={[
              { k: 'Ready for work', v: `${t.ready} / ${t.total} · ${readyNote(t)}`, testId: 'agents-tile-ready' },
              { k: 'Every action checked', v: `${t.everyAction}${others.length > 0 ? ` · ${others.join(', ')}` : t.everyAction === t.total ? ' · all of them' : ''}`, testId: 'agents-tile-checked' },
              { k: 'Things to fix', v: `${t.fixes}${t.notes > 0 ? ` · plus ${t.notes} ${t.notes === 1 ? 'note' : 'notes'}` : ''}`, testId: 'agents-tile-fix' },
            ]} />
            <p className="wk-calm-foot" data-testid="agents-foot">
              {v.settled && checked !== null ? `Refreshed ${checked}. ` : ''}{v.runsRead !== null ? `Steps count the last 7 days (${v.runsRead} ${v.runsRead === 1 ? 'job' : 'jobs'}). ` : ''}{qeShared ? 'Studio’s service doesn’t report yet which helpers can run quality checks.' : ''}
            </p>
          </div>
        </details>
      </>
    );
  }

  return (
    <div ref={panel} data-testid="agents-panel" className="wk-agents-panel wk-calm-col">
      <CalmHead title={PAGE_NAMES.agents} titleAside={<PageAskButton kind="agents" testId="agents-page-ask" />} sentence={sentence} sentenceTestId={/* testid */ 'agents-sentence'}
        action={v.hasRoster && v.rows.length > 0 && mayManage === true
          ? <CalmAction label="Add a helper" testId={/* testid */ 'agents-add'} disabled={editor !== null} onClick={() => edit('new')} /> : null} />
      {editor !== null && (
        <SeatDefaultsForm key={editor} seat={editor === 'new' ? null : { key: editor, defaults: seatDefaultsOf(editedSeat ?? undefined) }}
          rows={v.rows} onClose={closeEditor} openHelper={open} onRefused={() => setMayManage(false)}
          onSaved={async (key, name) => {
            // This read started after the save, so it has the helper; the page's own reload can join an older one.
            try { setCachedRoster((await api.getRoster()).roster); } catch { void v.reload(); }
            setSaved({ key, name, added: editor === 'new' });
            closeEditor();
          }} />
      )}
      <div role="status" data-testid="agents-seat-saved" className="wk-seat-saved">
        {saved !== null && <>
          <p className="wk-calm-foot">{`${saved.name} is ${saved.added ? 'added' : 'saved'}.${waitsFor === null ? '' : ` It can’t work until you sign in to ${waitsFor}.`}${saved.added
            ? ` New chats and jobs use it only when you pick it, or after you open it and turn on “Use ${saved.name} for new work”.` : ''}`}</p>
          {waitsFor !== null ? <CalmButton testId="agents-seat-saved-signin" onClick={() => open(signInKeyOf(saved.key))}>{`Sign in to ${waitsFor}`}</CalmButton>
            : saved.added && <CalmButton onClick={() => open(saved.key)}>{`Open ${saved.name}`}</CalmButton>}
        </>}
      </div>
      {setup && <SetupPanel rows={v.rows} helpersKnown={v.rosterState === 'ok'} open={open} navigate={navigate} create={() => setCreating(true)} author={author} setAuthor={setAuthor} />}
      {creating && <NewProjectModal navigate={navigate} onClose={() => setCreating(false)} deskMode />}
      {body}
      {fix !== null && known && <AgentModal agentKey={fix} onClose={close} />}
    </div>
  );
}

/** The `/agents` page (and the Desk's Agents tab): the calm column around the panel. */
export function AgentsPage({ search, navigate }: { search: string; navigate: Navigate }): React.ReactElement {
  return (
    <div className="wk-calm" data-testid="agents-page">
      <AgentsPanel search={search} navigate={navigate} />
    </div>
  );
}
