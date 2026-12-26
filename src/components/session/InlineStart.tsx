import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import type { RepoEntry, RosterSeat } from '../../api/types.js';
import { qeAcceptanceSetting, workflowRequiresQe } from '../../board/assuranceModel.js';
import { assuranceNoticeOf, workflowLaunchBody } from '../../board/launchModel.js';
import { readingPath, sessionPath } from '../../board/sessionModel.js';
import { entryOffered, entryWords, jobCatalogView, needsProject, needsRepo, type CatalogEntry } from '../../board/workflowCatalog.js';
import { notOfferedLine } from '../../board/slashCatalog.js';
import { WORKFLOWS_FAILED_LINE, WORKFLOWS_LOADING_LINE } from '../../board/workflowCommand.js';
import { registerRepoPath } from '../../hooks/ambientProject.js';
import { useLaunchPreview } from '../../hooks/useLaunchPlan.js';
import { useCapabilities } from '../../store/capabilities.js';
import { chipsOf, removeAboutChip, useComposerChips } from '../../store/composerChips.js';
import { invalidatePresets, usePlanCatalog } from '../../store/planCatalog.js';
import { startAppByChat } from '../../store/inlineStart.js';
import { useProjectsStore } from '../../store/projects.js';
import { useProvenanceStore } from '../../store/provenance.js';
import { useLaunchNotices } from '../../store/launchNotices.js';
import { fetchReposCached, getCachedRepos } from '../../store/repoCache.js';
import { catalogProjectOf, readWorkflowCatalog, useWorkflowCatalog } from '../../store/workflowCatalog.js';
import { useWorkflowDefs } from '../../store/workflowCache.js';
import { useRoster } from '../../hooks/useRoster.js';
import { useStandInChoice } from '../../hooks/useStandInChoice.js';
import { standInChoiceOf, takesStandIns } from '../../board/standIn.js';
import type { LaunchBodyWithDeliver } from '../../api/types.js';
import { COMPOSER_DEFAULT_GATE_POSTURE } from '../composerDefaults.js';
import { launchChatId } from '../launch/launchChatId.js';
import { QeOffNote } from '../QeOffNote.js';
import { QeAcceptanceOptions, ReducedAssuranceOptIn } from './AssuranceReceipt.js';
import { Switch } from '../ui/Switch.js';
import { offersRestApi, REST_API_HINT, REST_API_LABEL, withRestApi } from '../../board/mcpRest.js';
import { chatStartPower, readPowerDefault, usePowerDefaultOn, useReviewPlan } from '../../store/reviewPlan.js';

/** What the composer calls on Enter while a card is on it: true when the work started (the composer then clears). */
export interface InlineStartHandle {
  start: (words: string) => Promise<boolean>;
}

/** How many choices a need row offers before "N more" shows the rest. */
const CHOICES_MAX = 6;

/** How long a start waits for `GET /health` before it gives up and says so (a test shortens it). */
export const INLINE_START_LIMITS = { healthWaitMs: 15_000 };

/** Starts in flight, by composer: two composers on one chat (the thread's and the full-screen drawer's) share it. */
const inFlight = new Set<string>();

/** The Unfiled mount is "no project" (New job's rule). */
const realProject = (p: string | null | undefined): string | null => (p === undefined || p === null || p === '' || p === 'default' ? null : p);

/**
 * THE START ROW (ux-tonight; DES-CATALOG-002 rev 4 §2.4 "inline needs", the smallest version): shown on a chat's
 * composer while a card is on it. It says what Enter starts and where, asks inline for what the start still needs
 * (a repository, a project) as one-click choices, and on Enter launches into this chat:
 *
 *  - a workflow: `POST /runs` with the chat's id, so its plan, gates, questions and progress are this thread's
 *    (`RunBlock`). Every repository job started here stops at its plan: `humanConfirm` is before its first step
 *    (`before:1`, shifted past the scope step as New job does) and, on a daemon with power mode, `power: false`
 *    (a power run has no plan gate, crew `routes.ts` power-mode rule);
 *  - Apps: a new app by chat, the words its first turn (the Apps page's own path).
 *
 * The choices are client state; the only write is the start itself.
 */
export function InlineStart({
  composerKey, entry: composerEntry, catalogState, sessionRepo, projectId: projectIn, seatKeys, signedInNow, onPickHelpers, words, navigate, handle, onBlocker, onStartedLater,
}: {
  composerKey: string;
  /** The card on the composer, or null while the catalog is read (or the card is gone). */
  entry: CatalogEntry | null;
  catalogState: 'loading' | 'error' | 'ready';
  /** The repository this conversation's work names (the default choice). */
  sessionRepo: string | null;
  /** The project the composer's `@project` chip or its chat names. */
  projectId: string | null;
  /** The helpers the composer's row has on (New job's rule: one that cannot take work joins only when picked). */
  seatKeys: readonly string[];
  /** (studio#1459 F1) The helpers the composer's row offers that can take work now: crew's preflight counts only the
   *  picked ones (`seatKeys`), so the stand-in card names the rest as signed in but not picked (studio#1436). */
  signedInNow?: readonly string[];
  /** The card's "Pick another helper": the composer puts focus on its helpers row. */
  onPickHelpers?: () => void;
  words: string;
  navigate: (path: string) => void;
  handle: React.MutableRefObject<InlineStartHandle | null>;
  /** Why Enter cannot start yet (shown by the composer), or null. */
  onBlocker: (blocker: string | null) => void;
  /** (studio#1444) A start the stand-in card carried out after Enter returned: the words it started with, so the
   *  composer clears them as it does for a start Enter made. */
  onStartedLater?: (typed: string) => void;
}): React.ReactElement {
  const defs = useWorkflowDefs();
  const projects = useProjectsStore((s) => s.projects) ?? [];
  const chatIdOnLaunch = useCapabilities((s) => s.chatIdOnLaunch);
  const reducedCap = useCapabilities((s) => s.reducedAssurance);
  const [reduced, setReduced] = useState(false);
  const [qeCap, setQeCap] = useState(false);
  const [qeOff, setQeOff] = useState(false);
  const [skipQe, setSkipQe] = useState(false);
  const [skipQeReason, setSkipQeReason] = useState('');
  const [forceQe, setForceQe] = useState(false);
  /** studio#1399: the MCP server workflow also exposes its tools as a REST API (off by default). */
  const [restApi, setRestApi] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.getHealth()).then((h) => {
      const caps = (h as unknown as { capabilities?: Record<string, unknown> }).capabilities ?? {};
      if (live) { setQeCap(caps['qeAcceptanceOverride'] === true); setQeOff(qeAcceptanceSetting(caps) === 'off'); }
    }).catch(() => { /* no override offered */ });
    return () => { live = false; };
  }, []);
  // Power mode (operator ruling 2026-11-06): with the default on, the chat box asks whether to review the plan first.
  const powerDefaultOn = usePowerDefaultOn();
  const reviewPlan = useReviewPlan((s) => s.on);
  const setReviewPlan = useReviewPlan((s) => s.set);
  const [repos, setRepos] = useState<RepoEntry[] | null>(getCachedRepos());
  const [pickedRepo, setPickedRepo] = useState<string | null>(null);
  const [pickedProject, setPickedProject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [allChoices, setAllChoices] = useState(false);
  /** The repository picker is open over a default (the session's, a sole one): codex r1, a default must be changeable. */
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // (studio#1444) crew held the start for want of helpers that did not build the work: the stand-in card, as on New
  // job. A start it carries out lands as Enter's would (the job filed, this card spent, its page opened).
  type Held = { chatId: string | null; typed: string; spend: () => void };
  const roster = useRoster();
  const standIn = useStandInChoice<Held, { launched: Awaited<ReturnType<typeof api.launchRun>>; body: LaunchBodyWithDeliver }>(
    // One start per chat at a time, as Enter's (the thread's and the drawer's composers share the key).
    async (body: LaunchBodyWithDeliver) => {
      if (inFlight.has(composerKey)) throw new Error('Another start from this chat is on its way. Choose again once it lands.');
      inFlight.add(composerKey);
      try { return { launched: await api.launchRun(body), body }; } finally { inFlight.delete(composerKey); }
    },
    (done) => {
      for (const { result: { launched, body }, meta } of done) {
        const { runId } = launched;
        useProvenanceStore.getState().markLaunchedHere(runId);
        const notice = assuranceNoticeOf(launched);
        if (notice !== null) useLaunchNotices.getState().put({ runId, notice, body }, meta.chatId);
        meta.spend();
        onStartedLater?.(meta.typed);
        navigate(meta.chatId !== null ? readingPath(meta.chatId, runId) : sessionPath(`run:${runId}`));
      }
    },
    navigate,
    undefined,
    signedInNow !== undefined && onPickHelpers !== undefined ? { signedInNow, roster, onPick: onPickHelpers } : undefined,
  );
  // Effects retire the card through the latest hook (its functions are new each render).
  const standInNow = useRef(standIn);
  standInNow.current = standIn;
  const entryId = composerEntry?.id ?? null;
  // Each pick of a card is its own start (a fresh chip key, codex on studio#1399): its choices start fresh too.
  const pickKey = useComposerChips((s) => chipsOf(s, composerKey).find((c) => c.kind === 'workflow')?.key ?? null);
  // Another card, or another chat's composer (the page is reused across chats), starts its own choices and consent.
  useEffect(() => { standInNow.current.ask(null, []); setPickedRepo(null); setPickedProject(null); setError(null); setReduced(false); setSkipQe(false); setSkipQeReason(''); setForceQe(false); setChoosing(false); setAllChoices(false); setRestApi(false); }, [entryId, composerKey, pickKey]);

  // The project: the composer's (its chip, its chat), else the one picked here, else a sole project.
  const filed = projects.filter((p) => p.id !== 'default');
  const projectId = realProject(projectIn);
  const project = projectId ?? pickedProject ?? (composerEntry !== null && needsProject(composerEntry) && filed.length === 1 ? filed[0]!.id : null);
  const projectName = project === null ? null : filed.find((p) => p.id === project)?.name ?? project;
  const presetsState = usePlanCatalog((s) => s.presets[project ?? '']);
  const checkProject = project !== projectId;
  const catalogLoad = useWorkflowCatalog(catalogProjectOf(project), checkProject);
  const projectCatalog = jobCatalogView(catalogLoad, defs, Array.isArray(presetsState) ? presetsState : null);
  const entry = checkProject && projectCatalog !== null
    ? projectCatalog.entries.find((e) => e.id === composerEntry?.id && e.launchId === composerEntry.launchId) ?? null : composerEntry;
  const projectBlocker = !checkProject ? null
    : catalogLoad.state === 'loading' ? `Checking this workflow for ${projectName}…`
      : catalogLoad.state === 'error' ? `Couldn't check this workflow for ${projectName}. Try again.`
        : entry === null ? `This workflow is not listed in ${projectName}. Remove it and pick another.`
          : !entryOffered(entry) ? notOfferedLine(entry) : null;

  const wantsRepo = entry !== null && entry.launchKind === 'run' && needsRepo(entry);
  const wantsProject = entry !== null && needsProject(entry);
  // Read the repositories afresh when the row opens (one may have been added since the cache was warmed: codex r1).
  useEffect(() => {
    if (!wantsRepo) return undefined;
    let live = true;
    api.listRepos().then((r) => { if (live) setRepos(r.repos); }, () => { if (live) fetchReposCached().then(setRepos, () => setRepos([])); });
    return () => { live = false; };
  }, [wantsRepo]);
  useEffect(() => { if (wantsProject && projects.length === 0) void useProjectsStore.getState().load(); }, [wantsProject, projects.length]);

  // The repository: the one picked here, else the one this conversation's work names, else a sole registered one.
  const registered = repos ?? [];
  const contextRepo = sessionRepo === null ? undefined : registered.find((r) => r.id === sessionRepo || r.name === sessionRepo);
  const repoRef = !wantsRepo || (choosing && pickedRepo === null) ? null
    : pickedRepo ?? contextRepo?.id ?? (registered.length === 1 ? registered[0]!.id : null);
  const repoName = repoRef === null ? null : registered.find((r) => r.id === repoRef)?.name ?? repoRef;

  const def = entry !== null && entry.launchKind === 'run' ? (defs ?? []).find((d) => d.id === entry.launchId) ?? null : null;
  // New job's rule: a job with a repository whose workflow may change code delivers a pull request, behind its gate.
  const deliver: 'pr' | null = entry !== null && entry.launchKind === 'run' && repoRef !== null
    && (def === null || def.phases.some((p) => p.executes_code)) ? 'pr' : null;
  // The gate is placed off the launch preview, which needs this project's presets read first (codex r1 P1): until then
  // a scoped preset's "before step 1" would land on its scope step and the first work step would run unconfirmed.
  // A failed read is not "no presets": a scoped preset's gate could land on its scope step, so the start holds and
  // offers a retry (codex r3 P1). Fail closed. A daemon that serves no presets route (`unsupported`) has none to shift.
  const presetsRead = Array.isArray(presetsState) || presetsState === 'unsupported';
  const presetsFailed = presetsState === 'failed';
  const preview = useLaunchPreview({
    plan: null, workflow: entry !== null && entry.launchKind === 'run' ? entry.launchId : '', projectId: project, repoRef, deliver,
    mode: undefined, confirm: COMPOSER_DEFAULT_GATE_POSTURE.mode, beforeOrd: COMPOSER_DEFAULT_GATE_POSTURE.beforeOrd,
  });

  // The helpers: exactly the row's (the composer applies New job's J4 rule to it).
  const seats: RosterSeat[] = seatKeys.flatMap((key) => (roster ?? []).filter((x) => x.key === key));

  // (wicked-core#1843 P3) Only a workflow that takes no stand-ins offers reduced assurance; crew asks any other the stand-in
  // question, drawn as StandInChoice.
  const offerReduced = reducedCap && entry !== null && entry.launchKind === 'run' && seats.length === 1 && !takesStandIns(entry.launchId);
  const offerQe = qeCap && entry !== null && entry.launchKind === 'run' && workflowRequiresQe(def);
  const skipReason = offerQe && !qeOff && skipQe ? skipQeReason : null;
  const forceAcceptance = offerQe && forceQe && (qeOff || !skipQe);
  const offerReview = powerDefaultOn === true && entry !== null && entry.launchKind === 'run';
  const offerRest = entry !== null && entry.launchKind === 'run' && offersRestApi(entry.launchId);
  const restOn = offerRest && restApi;
  // What the box shows now (the setting and the person's choice), for the start to check against.
  const shownDefault = useRef<boolean | null>(powerDefaultOn);
  shownDefault.current = powerDefaultOn;
  const reviewNow = useRef(reviewPlan);
  reviewNow.current = reviewPlan;
  const { label: wordsLabel, optional: wordsOptional } = entry === null ? { label: 'What do you want done?', optional: false } : entryWords(entry);
  const blocker: string | null = projectBlocker ?? (entry === null
    ? (catalogState === 'loading' ? WORKFLOWS_LOADING_LINE : catalogState === 'error' ? WORKFLOWS_FAILED_LINE : 'This workflow is not listed now. Remove it and pick another.')
    : !entryOffered(entry) ? notOfferedLine(entry)
      : words.trim() === '' && !wordsOptional ? `${wordsLabel} Say it in the box.`
        : wantsRepo && repoRef === null ? 'Which repository? Pick one below.'
          : wantsProject && project === null ? 'Which project? Pick one below.'
            // What the daemon can do (power mode, the chat link) and this project's presets are read before a start.
            : entry.launchKind === 'run' && presetsFailed ? 'This workflow’s steps could not be read, so its plan gate cannot be placed. Try again.'
              : entry.launchKind === 'run' && !presetsRead ? 'Checking this workflow…'
              : entry.launchKind === 'run' && seats.length === 0 ? 'Turn on at least one helper.'
                : offerQe && !qeOff && skipQe && skipQeReason.trim() === '' ? 'Say why QE acceptance is skipped.'
                  : null);
  useEffect(() => { onBlocker(blocker); }, [blocker, onBlocker]);
  // The request as checked: a launch whose request changed while its gate was placed stops for a fresh look (New
  // job's rule, codex r1), and one whose card was removed meanwhile sends nothing.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const requestNow = useRef('');
  requestNow.current = JSON.stringify([entry?.id ?? null, entry?.launchId ?? null, repoRef, project, words.trim(), seats, deliver, offerReduced && reduced, offerQe, qeOff, skipQe, skipQeReason, forceQe, restOn]);
  const blockerNow = useRef<string | null>(null);
  blockerNow.current = blocker;
  // Another repository, project, words, choice or Review plan on the box is another job: a held choice for the one
  // crew refused retires, and so does opening the repository picker (codex r1, r2). A choice already being carried out
  // finishes (the person chose that job); if it fails, what it leaves held retires then.
  const requestKey = requestNow.current;
  const changedWhileBusy = useRef(false);
  useEffect(() => {
    if (standInNow.current.busy) changedWhileBusy.current = true;
    else standInNow.current.ask(null, []);
  }, [requestKey, choosing, reviewPlan, powerDefaultOn]);
  useEffect(() => {
    if (standIn.busy || !changedWhileBusy.current) return;
    changedWhileBusy.current = false;
    standInNow.current.ask(null, []);
  }, [standIn.busy]);
  const composerNow = useRef(composerKey);
  composerNow.current = composerKey;

  handle.current = {
    start: async (typed: string): Promise<boolean> => {
      if (busy || standIn.busy || inFlight.has(composerKey)) return false;
      if (blocker !== null || entry === null) { setError(blocker); return false; }
      const asked = requestNow.current;
      // What the box showed at the press (the setting and Review plan), captured before any read can redraw it.
      const shownAtPress = shownDefault.current === true;
      const reviewAsked = reviewNow.current;
      const chip = chipsOf(useComposerChips.getState(), composerKey).find((c) => c.kind === 'workflow');
      inFlight.add(composerKey);
      setBusy(true);
      setError(null);
      standIn.ask(null, []);
      // On success only THIS card leaves the composer (never a chip someone added meanwhile).
      const spend = (): void => { if (chip !== undefined) removeAboutChip(composerKey, chip.key); };
      // The launch as sent, for the stand-in card to start again.
      let sent: LaunchBodyWithDeliver | null = null;
      let sentChat: string | null = null;
      try {
        if (entry.launchKind === 'app') {
          const r = await startAppByChat(typed.trim(), project!);
          if ('error' in r) { setError(r.error); return false; }
          spend();
          navigate(r.path);
          return true;
        }
        // What the daemon can do, read NOW (codex r2 P1): a failed or missing read must never let a power run (which has
        // no plan gate) start because `power: false` was left out. No answer, no start.
        let caps: Record<string, unknown>;
        try {
          // Bounded (codex r3): a health read that never answers releases the start; a late answer launches nothing.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const giveUp = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${Math.round(INLINE_START_LIMITS.healthWaitMs / 1000)} s`)), INLINE_START_LIMITS.healthWaitMs); });
          try {
            caps = ((await Promise.race([api.getHealth(), giveUp])) as unknown as { capabilities?: Record<string, unknown> }).capabilities ?? {};
          } finally {
            clearTimeout(timer);
          }
        } catch (e) {
          throw new Error(`the daemon did not say what it can do (${e instanceof Error ? e.message : String(e)}); try again`);
        }
        if ((skipReason !== null || forceAcceptance) && caps['qeAcceptanceOverride'] !== true) {
          setQeCap(false);
          throw new Error('The daemon no longer accepts QE acceptance overrides.');
        }
        const chatId = launchChatId(composerKey, caps['chatIdOnLaunch'] === true);
        // The Power-mode default, read NOW and before the last checks (operator ruling 2026-11-06). It must be the one
        // the box showed: a setting that changed since (or that can't be read) starts nothing, and the box redraws
        // with it, so a power run never starts behind a line that promised a plan review.
        const powerCapNow = caps['powerMode'] === true;
        // The box draws from the capability store: a fresh answer that differs (a startup read that failed) updates it,
        // so a refused start's redraw shows what this start was checked against.
        if (useCapabilities.getState().powerMode !== powerCapNow) useCapabilities.setState({ powerMode: powerCapNow });
        let defaultNow = false;
        if (powerCapNow) {
          try { defaultNow = await readPowerDefault({ fresh: true }); } catch (e) {
            throw new Error(`the Power-mode setting could not be read (${e instanceof Error ? e.message : String(e)}); try again`);
          }
          if (defaultNow !== shownAtPress) {
            throw new Error(defaultNow ? 'Power mode for new jobs is on now: choose Review plan, then press Enter again.' : 'Power mode for new jobs is off now: this job reviews its plan. Press Enter again.');
          }
        }
        const humanConfirm = await preview.resolveHumanConfirm();
        if (!mounted.current) return false;
        if (blockerNow.current !== null) throw new Error(blockerNow.current);
        if (requestNow.current !== asked) throw new Error('This job changed while it was being checked. Look it over and press Enter again.');
        if (reviewNow.current !== reviewAsked) throw new Error('Review plan changed while the job was being checked. Press Enter again.');
        const stillOn = chipsOf(useComposerChips.getState(), composerKey).some((c) => c.kind === 'workflow' && c.key === chip?.key && c.workflowId === entry.launchId);
        if (!stillOn) return false;
        const body = workflowLaunchBody({
          workflowId: entry.launchId,
          // Crew needs a problem: a start with no words (an optional form) sends the card's own summary.
          // studio#1399: the REST ask is said in the intent the workflow reads.
          intent: withRestApi(typed.trim() !== '' ? typed : (entry.summary.split('. ')[0] || entry.title), restOn),
          seats,
          repoRef,
          projectId: project,
          humanConfirm,
          deliver,
          autoDeliverGate: false,
          // New job's rule: with one helper the creator's seat would review its own work, so the person opts in (said).
          reducedAssurance: offerReduced && reduced,
          skipQeReason: skipReason,
          chatId,
          primary: null,
          // The Power-mode default, with the person's Review plan choice (operator ruling 2026-11-06): read NOW; a
          // failed read of the setting is no default, and the start holds at its plan (phased), never guesses a power run.
          power: chatStartPower(powerCapNow, defaultNow, reviewAsked),
        });
        if (forceAcceptance) body.forceQeAcceptance = true;
        sent = body;
        sentChat = chatId;
        const launched = await api.launchRun(body);
        const { runId } = launched;
        useProvenanceStore.getState().markLaunchedHere(runId);
        // studio#1239: crew's `assuranceNotice` is said on the job's session, with its confirmed relaunch.
        const notice = assuranceNoticeOf(launched);
        if (notice !== null) useLaunchNotices.getState().put({ runId, notice, body }, chatId);
        spend();
        navigate(chatId !== null ? readingPath(chatId, runId) : sessionPath(`run:${runId}`));
        return true;
      } catch (e) {
        const refusal = standInChoiceOf(e);
        if (refusal !== null && sent !== null) {
          // A refusal that lands after the person changed the job (another card, repository or words) holds nothing:
          // that job is not the one on the composer now (codex r1).
          const chipNow = chipsOf(useComposerChips.getState(), composerKey).some((c) => c.kind === 'workflow' && c.key === chip?.key);
          if (!mounted.current || !chipNow || composerNow.current !== composerKey || requestNow.current !== asked || reviewNow.current !== reviewAsked) return false;
          standIn.ask(refusal, [{ body: sent, meta: { chatId: sentChat, typed, spend } }]);
          return false;
        }
        setError(`Not started: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      } finally {
        inFlight.delete(composerKey);
        setBusy(false);
      }
    },
  };

  const where = [repoName !== null ? `in ${repoName}` : null, projectName !== null ? `in project ${projectName}` : null].filter((x) => x !== null).join(', ');
  const line = entry === null ? null
    : entry.launchKind === 'app'
      ? `Enter makes the app${projectName !== null ? ` in project ${projectName}` : ''}: your words are its first message, and its page opens on that turn.`
      : `Enter starts ${entry.title}${where !== '' ? ` ${where}` : ''}${launchChatId(composerKey, chatIdOnLaunch) !== null ? ' in this chat' : ' as its own job'}.${offerReview && !reviewPlan ? ' It runs as one power run: no plan review, and it asks you at hand-off.' : ' It asks you to approve the plan before any step runs.'}`;
  const repoChoices = allChoices ? registered : registered.slice(0, CHOICES_MAX);
  const projectChoices = allChoices ? filed : filed.slice(0, CHOICES_MAX);
  return (
    <div data-testid="composer-start" data-entry={entry?.id ?? ''} role="group" aria-label="What this start needs" className="wk-composer-chips wk-composer-start">
      {line !== null && <span data-testid="composer-start-line" className="wk-composer-note">{busy ? 'Starting…' : line}</span>}
      {wantsRepo && repoRef === null && repos !== null && (
        <span data-testid="composer-start-repos" role="group" aria-label="Which repository?" className="wk-composer-start-need">
          <span className="wk-composer-note">Which repository?</span>
          {repoChoices.map((r) => (
            <button key={r.id} type="button" data-testid="composer-start-repo" data-repo={r.id} disabled={busy}
              onClick={() => setPickedRepo(r.id)} className="wk-composer-chip wk-composer-suggestion">{r.name}</button>
          ))}
          {!allChoices && registered.length > CHOICES_MAX && (
            <button type="button" data-testid="composer-start-more" className="wk-btn wk-btn--link wk-btn--sm" onClick={() => setAllChoices(true)}>
              {registered.length - CHOICES_MAX} more
            </button>
          )}
          <a href={registerRepoPath(project)} data-testid="composer-start-add-repo" className="wk-link wk-composer-note"
            onClick={(e) => { e.preventDefault(); navigate(registerRepoPath(project)); }}>Add a repository</a>
        </span>
      )}
      {wantsRepo && repoRef !== null && (
        <button type="button" data-testid="composer-start-repo-change" className="wk-btn wk-btn--link wk-btn--sm"
          onClick={() => { setPickedRepo(null); setChoosing(true); }}>Another repository</button>
      )}
      {wantsProject && project === null && (
        <span data-testid="composer-start-projects" role="group" aria-label="Which project?" className="wk-composer-start-need">
          <span className="wk-composer-note">{filed.length === 0 ? 'Make a project first: this belongs to a project.' : 'Which project?'}</span>
          {projectChoices.map((p) => (
            <button key={p.id} type="button" data-testid="composer-start-project" data-project={p.id} disabled={busy}
              onClick={() => setPickedProject(p.id)} className="wk-composer-chip wk-composer-suggestion">{p.name}</button>
          ))}
          {!allChoices && filed.length > CHOICES_MAX && (
            <button type="button" data-testid="composer-start-more" className="wk-btn wk-btn--link wk-btn--sm" onClick={() => setAllChoices(true)}>
              {filed.length - CHOICES_MAX} more
            </button>
          )}
        </span>
      )}
      {offerQe && qeOff && <QeOffNote force={forceQe} onForce={setForceQe} testId="composer-start-qe-off" />}
      {offerQe && !qeOff && <QeAcceptanceOptions skip={skipQe} reason={skipQeReason} force={forceQe}
        onSkip={setSkipQe} onReason={setSkipQeReason} onForce={setForceQe} testId="composer-start-qe" />}
      {checkProject && catalogLoad.state === 'error' && (
        <button type="button" data-testid="composer-start-catalog-retry" className="wk-btn wk-btn--link wk-btn--sm" onClick={() => { void readWorkflowCatalog(catalogProjectOf(project)); }}>Try again</button>
      )}
      {offerReduced && <ReducedAssuranceOptIn checked={reduced} onChange={setReduced} testId="composer-start-reduced" />}
      {offerRest && (
        <span data-testid="composer-start-rest" className="wk-composer-start-need">
          <Switch label={REST_API_LABEL} checked={restApi} onChange={setRestApi} hint={REST_API_HINT} data-testid="composer-start-rest-toggle" />
        </span>
      )}
      {offerReview && (
        <span data-testid="composer-start-review-plan" className="wk-composer-start-need">
          <Switch label="Review plan" checked={reviewPlan} onChange={setReviewPlan} data-testid="composer-start-review-plan-toggle"
            hint={reviewPlan ? 'You’ll review the plan first.' : 'Power run: no plan review.'} />
        </span>
      )}
      {entry !== null && entry.launchKind === 'run' && presetsFailed && (
        <button type="button" data-testid="composer-start-retry" className="wk-btn wk-btn--link wk-btn--sm" onClick={() => invalidatePresets()}>Try again</button>
      )}
      {error !== null && <span data-testid="composer-start-error" role="alert" className="wk-composer-note wk-composer-note--bad">{error}</span>}
      {standIn.card('composer-start-standin')}
    </div>
  );
}
