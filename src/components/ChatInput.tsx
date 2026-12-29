import { defaultOn } from '../store/composerSeats.js';
import { useNewWorkSeatsStore } from '../store/newWorkSeats.js';
import { VoiceMicButton } from './voice/VoiceMicButton.js';
import { setVoicePageFocus } from '../voice/controller.js';
import { commitGateDecision } from '../board/gateActions.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, apiWire } from '../api/client.js';
import { noReviewerRefusal } from '../api/errors.js';
import { qeRefusalOf } from '../board/qeRefusal.js';
import { QeRefusalWarning } from './QeRefusalWarning.js';
import { StandInChoice } from './StandInChoice.js';
import { helperNamer, saveStandInsEveryJob, standInChoiceOf, standInRelaunchBody, takesStandIns, type StandInChoiceId, type StandInChoiceLineId, type StandInChoiceRefusal } from '../board/standIn.js';
import type { BaseSkillPosture, BaseSkillRefusedResponse, DeliverTargetResponse, EntityMode, LaunchBodyWithDeliver, Project, RepoEntry, RosterSeat, WorkflowDef } from '../api/types.js';
import { COMPOSER_DEFAULT_GATE_POSTURE } from './composerDefaults.js';
import { isShortcutsPaletteOpen } from '../hooks/useGlobalShortcuts.js';
import { useDisplayText } from '../hooks/useHomePath.js';
import { seatLabel, userSeats } from '../board/seatNames.js';
import { TechDetails } from './ui/TechDetails.js';
import { useCampaignsStore } from '../store/campaigns.js';
import { useComposerPrefsStore } from '../store/composerPrefs.js';
import { useGateStore } from '../store/gates.js';
import { anyModalOpen, useLayerStore } from '../store/layers.js';
import { useProvenanceStore } from '../store/provenance.js';
import { useLaunchNotices } from '../store/launchNotices.js';
import { clearRetryPrefill, confirmModeOf, peekRetryPrefill, type RetryPrefill } from '../store/retryPrefill.js';
import { clearSteerPrefill, peekSteerPrefill } from '../store/steerPrefill.js';
import { setCachedRoster } from '../store/rosterCache.js';
import { seatStandingWord } from './HealthRailSection.js';
import { noCarryingSeatReason, seatJoinStanding } from './gateVerdictModel.js';
import { assuranceNoticeOf, baseSkillRefusalOf, describeBaseSkill, gatePostureWord, LAUNCH_PROBE_AFTER_SECS, launchNeedsRepo, launchSubmit, newLaunchId, readyLead, withWordsAsDomainScope } from '../board/launchModel.js';
import { isSystemWorkflowIn, setCachedWorkflows } from '../store/workflowCache.js';
import { loadPresets, presetSystemFlag, usePlanCatalog } from '../store/planCatalog.js';
import { menuToken, dropToken } from '../board/planDraft.js';
import { catalogRows, workflowsOnly, type CatalogRow } from '../board/slashCatalog.js';
import { jobCatalogView } from '../board/workflowCatalog.js';
import { catalogProjectOf, useWorkflowCatalog } from '../store/workflowCatalog.js';
import { SlashMenu } from './session/SlashMenu.js';
import { ContextPopover } from './ContextPopover.js';
import { normalizeRepoRefs, repoSlugOf, resolveLaunchTarget } from './launchTarget.js';
import type { ConfirmMode } from './ContextPopover.js';
import { NewProjectModal } from './NewProjectModal.js';
import { ProjectSwitcher } from './ProjectSwitcher.js';
import { deliverKindOf, type RunKind, type RunMode } from './runMode.js';
import { HOME_FRESH_MS, useNeedsSources } from '../store/needsSources.js';
import { useLaunchPreview, usePhaseSelection } from '../hooks/useLaunchPlan.js';
import { QeAcceptanceOptions, ReducedAssuranceOptIn } from './session/AssuranceReceipt.js';
import { qeAcceptanceSetting, workflowRequiresQe } from '../board/assuranceModel.js';
import { QeOffNote } from './QeOffNote.js';
import { LaunchPreview } from './LaunchPreview.js';
import { LinkedIssuesLine, useLinkedIssuesPreview } from './LinkedIssuesLine.js';
import { IssuePicker, qualifyRef, withIssue } from './trackers/IssuePicker.js';
import { useTrackerLinksSupported } from '../api/trackers.js';
import { PhasePicker } from './PhasePicker.js';
import { isPlanGateNow, usePlanGate } from '../store/planGates.js';
import { DELIVER_STEP } from '../board/planModel.js';
import { autoDeliverSentence, autoDeliverWords, launchPosture, postureFieldsOfBody, postureKey } from '../board/launchPosture.js';
import { useAutoDelivery } from '../hooks/useAutoDelivery.js';
import { usePosturePreview } from '../hooks/usePosturePreview.js';
import { Switch } from './ui/Switch.js';
import { AGENTS_PATH, agentFixPath } from '../hooks/useRoute.js';
import { isActive } from '../board/jobState.js';

interface Props {
  /** If set, we're in "run selected" mode — steer if gated, inject if executing, placeholder otherwise. */
  runId?: string | null;
  /** The current status of the selected run. Used to decide steer vs inject vs disabled mode. */
  runStatus?: string | null;
  onLaunched: (runId: string) => void;
  /**
   * When true, renders inline (no footer border/background) so the widget can sit
   * centered in the empty-state layout rather than docked to the bottom of the pane.
   */
  embedded?: boolean;
  /** When set, forces this workflow id on every launch (overrides the popover selector). */
  workflowOverride?: string;
  /**
   * Active run mode (Ask / Balanced / Autonomous). When provided, overrides the
   * confirmMode selection from the context popover with the mode-derived value.
   */
  mode?: RunMode;
  /**
   * Inject target for mid-run messaging: "all" broadcasts to every active worker;
   * any other value targets a specific CLI key. Defaults to "all" when absent.
   */
  injectTarget?: string;
  /** Called when the user clears the agent-specific inject target (resets to "all"). */
  onClearInjectTarget?: () => void;
  /**
   * App-level route navigation (App.tsx's useRoute().navigate), threaded down so the
   * seat sign-in warning can jump to Settings (/system). Optional — surfaces without
   * it just render the warning with no working link.
   */
  navigate?: (path: string) => void;
  /**
   * §4.3 pre-bind (DES-FEEDBACK-001, slice B): when set, the launch form's
   * ProjectSwitcher pre-fills with this project and LOCKS, and every launch
   * carries `projectId` in the POST body. When absent the field defaults to
   * Unfiled (§5.1) — NO `projectId` key on the body, the backend default.
   */
  lockedProjectId?: string | null;
}

/** The repo picker's placeholder value while several repos are attached and none is the target. */
const SEVERAL_REPOS = '__several__';

/** Small × pill for active non-default options */
function ActivePill({
  label,
  onClear,
  title,
  attrs,
}: {
  label: string;
  onClear: () => void;
  title?: string;
  /** Extra data-* attributes (the §7.8 repo chip's auto-attached marker). */
  attrs?: Record<string, string>;
}): React.ReactElement {
  return (
    <span
      {...attrs}
      title={title}
      className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs"
      style={{
        background: 'var(--surface-raised)',
        color: 'var(--ink-muted)',
        border: '1px solid var(--surface-raised)',
      }}
    >
      {label}
      <button
        type="button"
        onClick={onClear}
        aria-label={`Clear ${label}`}
        className="opacity-60 hover:opacity-100 leading-none ml-0.5"
      >
        ×
      </button>
    </span>
  );
}

/**
 * studio#367: the receipt for a message sent to the team at a plan gate — what was sent (clipped)
 * and where it goes: crew queues an operator inject for the workers' next turn, and the plan gate
 * stays open for its card to answer.
 */
export function teamReceiptLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const clipped = flat.length > 60 ? `${flat.slice(0, 59).trimEnd()}…` : flat;
  return `✓ Sent to the team: "${clipped}" · queued for their next turn · the plan gate stays open`;
}

/** A helper selection as one comparable string (order-free). */
const helperKeys = (keys: ReadonlySet<string>): string => [...keys].sort().join('\n');

export function ChatInput({ runId, runStatus, onLaunched, embedded, workflowOverride, mode, injectTarget, onClearInjectTarget, navigate, lockedProjectId = null }: Props): React.ReactElement {
  const shownText = useDisplayText();
  const clearGate = useGateStore((s) => s.clearGate);
  // D11: at a PLAN gate the bottom composer is a plain team message (inject), never a gate answer —
  // the daemon refuses amend text there; the gate card above answers the plan.
  const planGate = usePlanGate(runId, runStatus === 'awaiting_human');

  // Retry-as-prefill (DES-UX-001 §4.3): the LAUNCH-FORM composer consumes a
  // pending retry prefill ONCE at mount. PEEK in the lazy initializer (which
  // StrictMode double-invokes in dev — an initializer-side take() would
  // consume on the discarded first pass and commit an EMPTY composer), then
  // clear in the commit effect below. Run-selected composers (steer/inject)
  // never consume it.
  const [prefill] = useState<RetryPrefill | null>(() => (runId ? null : peekRetryPrefill()));
  // Voice mode: on a run page, "this job" is this run until another one is shown.
  useEffect(() => {
    if (!runId) return undefined;
    setVoicePageFocus(runId);
    return () => setVoicePageFocus(null);
  }, [runId]);
  useEffect(() => {
    if (prefill !== null) clearRetryPrefill();
  }, [prefill]);
  /** Lineage claim carried to the launch (`retryOf`, CREW-UX-3) — clearable. */
  const [retryOf, setRetryOf] = useState<string | null>(prefill?.retryOf ?? null);
  /** The chat this launch was promoted from (studio#446). */
  const fromChat = prefill?.chatId ?? null;

  // Guidance-as-prefill (DES-UX-002 §3.3, slice BC): the chronicle's "use in
  // next run" deposits a past gate amendment; the launch form shows it in an
  // EDITABLE steer field and folds it into the problem body at launch — the
  // wire has no launch-time guidance field (CREW-UX-4/slice BE is the durable
  // one), so the fold is visible, labelled, and clearable, never silent.
  const [steerSeed] = useState(() => (runId ? null : peekSteerPrefill()));
  useEffect(() => {
    if (steerSeed !== null) clearSteerPrefill();
  }, [steerSeed]);
  const [launchSteer, setLaunchSteer] = useState(steerSeed?.steer ?? '');

  // ── Steer mode state ───────────────────────────────────────────────────────
  const [steerText, setSteerText] = useState('');
  const [steering, setSteering] = useState(false);
  const [steerError, setSteerError] = useState<string | null>(null);
  /** studio#367: the receipt for a team message sent at a plan gate — a cleared box alone read as lost. */
  const [teamReceipt, setTeamReceipt] = useState<string | null>(null);
  const steerRef = useRef<HTMLTextAreaElement>(null);

  // ── Inject mode state ─────────────────────────────────────────────────────
  const [injectText, setInjectText] = useState('');
  const [injecting, setInjecting] = useState(false);
  const [injectError, setInjectError] = useState<string | null>(null);
  // Synchronous guard prevents a second inject from firing before the first
  // setInjecting(true) call re-renders the disabled state.
  const injectInflightRef = useRef(false);

  // ── Ad-hoc grouping (wicked-studio#27, api-types 0.19.0) ───────────────────
  // ONE structural control, so the wire's mutual exclusivity (campaignId XOR
  // groupLabel, both ⇒ 400) cannot be violated from here: none, an EXISTING
  // campaign to attach onto (`c:<id>`), an existing group label (`g:<label>`),
  // or `new` — a label typed free-form (a group is created on first use, never
  // pre-registered). DELIBERATELY STICKY across launches: filing several
  // sibling launches under one label is the feature. Validation stays the
  // daemon's, loudly — an unknown campaign is a 404 with NOTHING launched, a
  // pre-0.19 daemon 400s naming the field; both render verbatim in the launch
  // error, never a silent ungrouped launch.
  const [groupChoice, setGroupChoice] = useState('');
  /** The free-text label while `new` is selected (submitted trimmed). */
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const knownCampaigns = useCampaignsStore((s) => s.campaigns);
  const knownGroups = useCampaignsStore((s) => s.groups);
  const refreshCampaigns = useCampaignsStore((s) => s.refresh);
  /** The wire keys the current choice resolves to — `{}` for none/blank-label. */
  const groupAttach = ((): { campaignId?: string; groupLabel?: string } => {
    if (groupChoice.startsWith('c:')) return { campaignId: groupChoice.slice(2) };
    if (groupChoice.startsWith('g:')) return { groupLabel: groupChoice.slice(2) };
    if (groupChoice === 'new' && newGroupLabel.trim() !== '') {
      return { groupLabel: newGroupLabel.trim() };
    }
    return {};
  })();

  // ── Launch form state — a retry prefill seeds the initial values (§4.3);
  //    everything stays fully editable before send. ──────────────────────────
  const [problem, setProblem] = useState(prefill?.problem ?? '');
  const [workflow, setWorkflow] = useState(prefill?.workflowId ?? '');
  const [roster, setRoster] = useState<RosterSeat[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDef[]>([]);
  /**
   * The run kind for delivery, off the AUTHORITATIVE signal where we have one:
   * a hardcoded denylist only "catches system workflows that predate the
   * is_system flag", and a system workflow shipped under a new id is invisible
   * to it — the launch form can be seeded from a RETRY PREFILL
   * (`prefill.workflowId`, ~:153) that never passed through the `is_system`-
   * reading selector below.
   *
   * The RULE now lives in `runMode.deliverKindOf` — the single definition the
   * delivery surfaces classify with too (studio#122 D-1: this callback used to
   * carry its own copy, `canDeliver` carried another, and the two disagreed
   * about `collab` and every `interactive-*`). This is the LOOKUP and nothing
   * else. Its one-directional guarantee is unchanged and now stated there: a
   * positively-known `is_system` DEMOTES to 'system', a missing def (workflows
   * still loading, or the fetch failed) never promotes.
   */
  const presets = usePlanCatalog((s) => s.presets);
  const deliverKind = useCallback(
    (id: string): RunKind =>
      deliverKindOf(id, (wf) => isSystemWorkflowIn(workflows, wf, (name) => presetSystemFlag(presets, name))),
    [workflows, presets],
  );

  /** Whether `GET /workflows` has answered (or failed): before it, the `/` menu says it is reading. */
  const [workflowsRead, setWorkflowsRead] = useState(false);
  const [selectedClis, setSelectedClis] = useState<Set<string>>(new Set());
  const clisTouched = useRef(false);
  const [repos, setRepos] = useState<RepoEntry[]>([]);
  const [repoRefs, setRepoRefs] = useState<string[]>(prefill?.repoRef ? [prefill.repoRef] : []);
  const [entityMode, setEntityMode] = useState<EntityMode>(prefill?.entityMode ?? 'shared');
  // Gate posture (DES-UX-001 §7.8 + §13, slice AC): the shipped default is
  // COMPOSER_DEFAULT_GATE_POSTURE (human_confirm before the first gate-bearing
  // unit — no longer "none"); a retry prefill still reproduces the ORIGINAL
  // run's posture, whatever it was (§4.3 — the prefill is the original).
  const prefillGate = confirmModeOf(prefill?.humanConfirm);
  const [confirmMode, setConfirmMode] = useState<ConfirmMode>(
    prefill !== null ? prefillGate.mode : COMPOSER_DEFAULT_GATE_POSTURE.mode,
  );
  const [beforeOrd, setBeforeOrd] = useState(
    prefill !== null ? prefillGate.beforeOrd : COMPOSER_DEFAULT_GATE_POSTURE.beforeOrd,
  );

  // Delivery (studio#123, reworked by crew#393): the persisted `studio.composer`
  // preference SEEDS the default (it ships ON), and the per-launch "Open a PR
  // when done" toggle overrides it for THIS launch only — the override never
  // persists. The two guards below are what keeps an ON default from producing
  // a body crew 400s.
  const deliverPr = useComposerPrefsStore((s) => s.prefs.deliverPr);
  /** Per-launch override; `null` = follow the preference. */
  const [deliverOverride, setDeliverOverride] = useState<boolean | null>(null);
  const deliverOn = deliverOverride ?? deliverPr;
  // …and whether THIS daemon can keep the gate at all (review F-2 on studio#269): the engine gate
  // exists from crew 0.7.33 / core-ts 0.7.24 (`GET /health.capabilities.deliverGate`). Against an
  // older daemon the push follows verify unattended — the composer must SAY that, not promise a
  // gate, and must not send `deliverGate` (the older launch schema rejects it). `null` = not yet
  // known (loading, or the read failed) — no promise either way.
  const [daemonDeliverGate, setDaemonDeliverGate] = useState<boolean | null>(null);
  // studio#763 (codex r1): whether the health read has ANSWERED (or failed). A delivering launch waits
  // for it: before it, neither the words nor the body can know whether this daemon keeps the gate.
  const [healthSettled, setHealthSettled] = useState(false);
  // …and whether it can REVISE an open PR (`capabilities.revisesPr`, crew 0.7.36 / DES-L9): the
  // "Revise PR #N" pre-fill sends `revisesPr` only on `true`; `null` = not yet known.
  const [daemonRevisesPr, setDaemonRevisesPr] = useState<boolean | null>(null);
  // …and whether it accepts the chat a launch was promoted from (`capabilities.chatIdOnLaunch`,
  // crew#619; studio#446). `null` = not yet known: the key is not sent.
  const [daemonChatId, setDaemonChatId] = useState<boolean | null>(null);
  // studio#596: whether the daemon previews linked issues and takes `excludeLinkedIssues`
  // (`capabilities.linkedIssuesExclude`, crew#825). Absent/false: neither is sent.
  const [daemonLinkedIssues, setDaemonLinkedIssues] = useState(false);
  // wicked-core#850: whether the daemon takes the reduced-assurance opt-in (`capabilities.reducedAssurance`).
  // `null` = not yet known (loading, or the read failed).
  const [daemonReduced, setDaemonReduced] = useState<boolean | null>(null);
  // (studio#1150) Whether the daemon runs power mode (`capabilities.powerMode`): `null` = not known (loading, or the read
  // failed). Only a daemon that SAYS it has no power mode gets a body without `power`; unknown sends `power: false`.
  const [daemonPower, setDaemonPower] = useState<boolean | null>(null);
  // The opt-in itself: ticked only by the operator, or by the dead-seat gate's "Run with reduced
  // assurance" prefill — the operator still launches.
  const [reducedAssurance, setReducedAssurance] = useState(prefill?.reducedAssurance === true);
  // QE-IN-APP-WORKFLOWS: whether the daemon takes the operator's explicit QE word
  // (`capabilities.qeAcceptanceOverride`), and the word itself — never set by studio.
  const [daemonQe, setDaemonQe] = useState(false);
  // Settings › System: QE acceptance off on this computer (`capabilities.qeAcceptance`) — the service skips it, labelled.
  const [qeOff, setQeOff] = useState(false);
  const [skipQe, setSkipQe] = useState(prefill?.skipQe === true);
  const [skipQeReason, setSkipQeReason] = useState('');
  const [forceQe, setForceQe] = useState(false);
  /** studio#275: the BASE skill posture for the next launch (`GET /health.baseSkill`); `undefined`
   *  until read and on a daemon before the field. */
  const [baseSkill, setBaseSkill] = useState<BaseSkillPosture | null | undefined>(undefined);
  /** The linked-issue refs the operator left out of THIS launch, as the preview spelled them. */
  const [linkedExclude, setLinkedExclude] = useState<string[]>([]);
  // (DES-PM-001 §6.1) A crew with tracker links: "From an issue" lists the tracker set's issues, and the linked-issues
  // preview resolves through the project's tracker set (`projectId` rides the preview only then).
  const trackerLinks = useTrackerLinksSupported();
  const [issuesOpen, setIssuesOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.getHealth())
      .then((h) => {
        if (cancelled) return;
        setDaemonDeliverGate(h.capabilities?.deliverGate === true);
        setDaemonRevisesPr(h.capabilities?.revisesPr === true);
        setDaemonChatId(h.capabilities?.chatIdOnLaunch === true);
        setDaemonLinkedIssues(h.capabilities?.linkedIssuesExclude === true);
        setDaemonReduced(h.capabilities?.reducedAssurance === true);
        setDaemonPower(h.capabilities?.powerMode === true);
        setDaemonQe(h.capabilities?.qeAcceptanceOverride === true);
        setQeOff(qeAcceptanceSetting(h.capabilities as Record<string, unknown> | undefined) === 'off');
        setBaseSkill(h.baseSkill);
        setHealthSettled(true);
      })
      .catch(() => { if (!cancelled) { setDaemonDeliverGate(null); setDaemonRevisesPr(null); setDaemonChatId(null); setHealthSettled(true); } });
    return () => { cancelled = true; };
  }, []);
  /** The PR this launch revises (DES-L9 pre-fill) — clearable, like the lineage pill. */
  const [revisesPr, setRevisesPr] = useState<NonNullable<RetryPrefill['revisesPr']> | null>(prefill?.revisesPr ?? null);

  // ── Preflight (DES-UX-001 §7.8, EC43, slice AC) ────────────────────────────
  // A code-shaped intent with no repo attached warns-and-blocks: zero POST
  // /runs until the operator attaches one or explicitly overrides.
  const [preflightBlocked, setPreflightBlocked] = useState(false);

  // Auto-attach (§7.8): a project's bound repos (`crew.repo` membership) ride
  // the launch by default — visibly, as removable chips (auto is a default,
  // not a lock). `reposTouched` = the operator has spoken; auto never wins.
  //
  // F-028: the chips are CONTEXT, not the target. `explicitRefs` is the subset
  // the operator TICKED (or a retry prefill seeded) — a chip outside it is
  // auto-attached and says so. `targetChoice` is the Target-repo control. The
  // ONE repo the launch works in (`LaunchRunBody.repoRef`) is derived from the
  // three by `resolveLaunchTarget`, never read as `repoRefs[0]`.
  const [explicitRefs, setExplicitRefs] = useState<string[]>(prefill?.repoRef ? [prefill.repoRef] : []);
  const [targetChoice, setTargetChoice] = useState<string | null>(null);
  const reposTouched = useRef(prefill?.repoRef != null);
  const repoRefsRef = useRef(repoRefs);
  repoRefsRef.current = repoRefs;
  const autoTriedFor = useRef<string | null>(null);

  /**
   * The popover's checkbox list speaks in whole arrays; the diff against the
   * current attachment is the operator's tick (added → explicit) or untick.
   */
  function onPopoverRepoRefs(next: string[]): void {
    reposTouched.current = true;
    const prev = repoRefsRef.current;
    const added = next.filter((id) => !prev.includes(id));
    const removed = prev.filter((id) => !next.includes(id));
    setExplicitRefs((cur) => [
      ...cur.filter((id) => !removed.includes(id)),
      ...added.filter((id) => !cur.includes(id)),
    ]);
    // The operator's LATEST act stands. A new tick clears any earlier Target
    // choice ("select A, then tick B" must be B — a choice that outlived a later
    // tick is the original wrong-repo dispatch class), and removing the chosen
    // repo drops the choice with it (a stale one would outrank every later tick
    // the moment that repo is re-attached).
    setTargetChoice((cur) => {
      if (cur === null || added.length > 0) return null;
      return removed.includes(cur) ? null : cur;
    });
    setRepoRefs(next);
  }

  /**
   * The composer row's repo picker (D2): picking a repo attaches it (an explicit tick, as the
   * launch options' list does) and makes it the target; "no repo" detaches every repo.
   */
  function pickRepo(id: string): void {
    if (id === SEVERAL_REPOS) return;
    if (id === '') {
      onPopoverRepoRefs([]);
      return;
    }
    const cur = repoRefsRef.current;
    onPopoverRepoRefs(cur.includes(id) ? cur : [...cur, id]);
    setTargetChoice(id);
  }

  /** A chip's × — removing an auto-attached chip is the operator speaking (§7.8). */
  function removeRepoRef(rid: string): void {
    reposTouched.current = true;
    setExplicitRefs((cur) => cur.filter((id) => id !== rid));
    setTargetChoice((cur) => (cur === rid ? null : cur));
    setRepoRefs((cur) => cur.filter((id) => id !== rid));
  }

  // The effective workflow and its kind, derived ONCE for the submit guard, the
  // wire body, the deliver notice and the pre-send summary below.
  const launchWorkflow = workflowOverride?.trim() || workflow;
  // The phase picker (DES-TEAMING-002 T9): a composed plan replaces the workflow on the wire
  // (`plan` and `workflow` are mutually exclusive) and is build work.
  const [pickerOpen, setPickerOpen] = useState(false);
  const selection = usePhaseSelection(pickerOpen);
  // (wicked-core#1843 P3) Reduced assurance only for a launch that takes no stand-ins (a review, the evals, a demo): any
  // other short-roster launch is asked the stand-in question by crew and draws StandInChoice instead. Judged on what
  // the wire sends: a composed plan replaces the workflow, and crew takes a launch with no workflow as one that takes
  // stand-ins (stand-in-scope.ts noStandInsKind), so a plan never carries the tick.
  const reducedWorkflow = selection.plan === null ? launchWorkflow : null;
  const offerReducedTick = !takesStandIns(reducedWorkflow);
  const reducedOn = reducedAssurance && offerReducedTick;
  // QE-IN-APP-WORKFLOWS (codex r1): offered for the workflow this launch actually sends — the
  // override, else the picked one — and never for a composed plan, whose requirement the form
  // cannot know. A change of that target clears the word: a tick is never carried to another one.
  const qeTarget = selection.plan === null ? launchWorkflow : '';
  const offerQe = daemonQe && qeTarget !== '' && workflowRequiresQe(workflows.find((w) => w.id === qeTarget));
  // A tick a prefill brought (a refused hand-over's "Skip QE with a reason") stands for the workflow it came with.
  const qeTargetSeen = useRef(qeTarget);
  useEffect(() => {
    if (qeTargetSeen.current === qeTarget) return;
    qeTargetSeen.current = qeTarget;
    setSkipQe(false);
    setSkipQeReason('');
    setForceQe(false);
  }, [qeTarget]);
  const launchKind: RunKind = selection.composing ? 'build' : deliverKind(launchWorkflow);
  // What is attached, as the resolver counts it — the chips, the Target-repo
  // options and the preflight's "no repository" all read this one list.
  const attachedRefs = normalizeRepoRefs(repoRefs);
  const target = resolveLaunchTarget({
    repoRefs: attachedRefs,
    explicitRefs,
    selectedTarget: targetChoice,
    // Build-kind work opens its PR on exactly one repo: several candidates
    // without a choice is a question, not `[0]`.
    requireExplicit: launchKind === 'build',
  });
  const targetRepoRef = target.kind === 'resolved' ? target.repoRef : null;
  // studio#596: the daemon reads linked issues for a WORKFLOW launch only (crew's `POST /runs`), so
  // the preview is read for exactly that launch — the one this form is about to send.
  // The SAME problem the launch sends — the steer field rides it as "Operator guidance" (codex r1).
  const launchProblem = launchSteer.trim().length > 0 ? `${problem.trim()}\n\nOperator guidance: ${launchSteer.trim()}` : problem.trim();
  const targetLabel =
    targetRepoRef === null ? null : repoSlugOf(repos.find((r) => r.id === targetRepoRef) ?? { name: targetRepoRef });
  const targetRequired = launchKind === 'build' && target.kind === 'ambiguous';
  /**
   * R3 (ship-prove-3): what a delivering launch on the target repo would push, and where — crew's
   * deliver-gate origin preflight (`GET /repos/:id/deliver-target`), so the notice cannot promise
   * "opens a PR" on a local origin. Keyed by the repo it was read for: a stale answer for another
   * repo is never shown. `null` answer = the daemon could not say.
   */
  const [deliverTarget, setDeliverTarget] = useState<{ repoRef: string; view: DeliverTargetResponse | null } | null>(null);
  useEffect(() => {
    // Every lookup starts from "could not say": a previous answer for this repo (A → B → A, or a
    // round trip through another launch kind) is never shown while a fresh read is in flight —
    // the origin may have changed since (codex review, MEDIUM).
    setDeliverTarget(null);
    if (targetRepoRef === null || launchKind !== 'build') return;
    let live = true;
    void api.getDeliverTarget(targetRepoRef).then((view) => {
      if (live) setDeliverTarget({ repoRef: targetRepoRef, view });
    });
    return () => {
      live = false;
    };
  }, [targetRepoRef, launchKind]);
  const deliverTargetView = deliverTarget !== null && deliverTarget.repoRef === targetRepoRef ? deliverTarget.view : null;
  /**
   * R3b (ship-prove-4): the delivery checkbox's label, off the SAME origin preflight as the notice
   * below it. Only a GitHub origin is promised a pull request; a local or other-host origin pushes
   * the branch (crew's sentence says when a PR may still follow); a repo with no origin remote, or
   * an origin not read yet, is promised neither.
   */
  const deliverToggleLabel =
    deliverTargetView === null || deliverTargetView.origin === 'unknown'
      ? 'Deliver when done'
      : deliverTargetView.origin === 'github'
        ? 'Open a PR when done'
        : deliverTargetView.origin === 'none'
          ? // No `origin` remote: crew says the push will fail, so the label promises no push either
            // (codex review).
            'Deliver when done (needs an origin remote)'
          : 'Push the branch when done';
  /** "No repository attached" — the resolver's verdict, the same one the wire body reads. */
  const noRepoAttached = target.kind === 'none';
  /** The composer row's repo picker shows the resolved target (D2). */
  const repoPickerValue =
    target.kind === 'resolved' ? target.repoRef : target.kind === 'ambiguous' ? SEVERAL_REPOS : '';

  // ── Project binding (DES-FEEDBACK-001 §5, slice B) ─────────────────────────
  // `null` = Unfiled (§5.1): no `projectId` key in the POST body, the backend
  // default — byte-identical to the pre-slice request. The list loads lazily on
  // the dropdown's first open (or on mount when pre-bound, to resolve the name).
  const [projects, setProjects] = useState<Project[]>([]);
  // S16a-4f (codex r1): the flat launch form is pre-bound by whichever seed carried a project — the
  // retry prefill, else the steer prefill (the pre-bound `/p/:id/build/new` route moved to the Desk).
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(prefill?.projectId ?? steerSeed?.projectId ?? null);
  // The project a launch's tracker set is computed for: none for Unfiled (crew's synthesised `default`).
  const issueProject = (lockedProjectId ?? selectedProjectId ?? null) === 'default' ? null : (lockedProjectId ?? selectedProjectId ?? null);
  const linkedPreview = useLinkedIssuesPreview({
    enabled: daemonLinkedIssues && runId == null && selection.plan === null && Boolean(launchWorkflow),
    problem: launchProblem, repoRef: targetRepoRef, exclude: linkedExclude,
    projectId: trackerLinks ? (lockedProjectId ?? selectedProjectId ?? null) : null,
  });
  const [showNewProject, setShowNewProject] = useState(false);
  const projectsRequested = useRef(false);

  // The launch preview (T9): what the engine would decide for the composed plan or the named
  // preset — and the `before:N` shift past the PA's scope step, read off the same preview.
  const launchPreview = useLaunchPreview({
    plan: selection.plan,
    workflow: launchWorkflow,
    projectId: lockedProjectId ?? selectedProjectId,
    repoRef: targetRepoRef,
    deliver: launchKind === 'build' && targetRepoRef !== null ? (deliverOn ? 'pr' : 'none') : null,
    mode,
    confirm: confirmMode,
    beforeOrd,
  });

  // (studio#1150) The gates this launch keeps are crew's decision, previewed for the body Send will carry
  // (`board/launchPosture.ts`): power mode replaces the step-gate select with what a power run asks, and
  // the body sends `power` exactly as previewed. `powerChoice` false: the person turned power off here.
  const [powerChoice, setPowerChoice] = useState<false | undefined>(undefined);
  const postureInput = {
    launchKind,
    plan: selection.plan,
    workflow: launchWorkflow,
    repoRef: targetRepoRef,
    projectId: lockedProjectId ?? selectedProjectId,
    deliverOn,
    mode, confirmMode, beforeOrd,
    deliverNoticeOn: launchKind === 'build' && targetRepoRef !== null && deliverOn,
    powerCap: daemonPower === true,
    powerChoice,
    takesPower: daemonPower,
    daemonDeliverGate,
    revising: revisesPr !== null && daemonRevisesPr === true && targetRepoRef !== null && selection.plan === null,
  };
  // The form's fields before crew answers the preview.
  const formPosture = launchPosture({ ...postureInput, previewAnswer: { status: 'none' } });
  const previewFields = formPosture.payload.fields;
  const posturePreview = usePosturePreview(previewFields, powerChoice, healthSettled);
  const { shown, payload } = launchPosture({ ...postureInput, previewAnswer: posturePreview.answer });

  // What "deliver on its own" really does here: the engine still asks about work no other agent reviewed.
  const autoDelivery = useAutoDelivery(postureInput.projectId ?? null, healthSettled && daemonDeliverGate === true && shown.delivers);

  function loadProjects(): void {
    if (projectsRequested.current) return;
    projectsRequested.current = true;
    api
      .listProjects()
      .then(({ projects: ps }) =>
        // Recency-ordered (updated_at desc) — the attention axis's cheap proxy;
        // the synthesized `default` row is filtered by the switcher itself.
        setProjects([...ps].sort((a, b) => b.updated_at - a.updated_at)))
      .catch(() => {
        projectsRequested.current = false; // transient failure — retry on next open
      });
  }

  const [submitting, setSubmitting] = useState(false);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** studio#275: a 422 `base_skill_refused` launch — the typed card, not a bare sentence. */
  const [baseSkillRefusal, setBaseSkillRefusal] = useState<BaseSkillRefusedResponse | null>(null);
  /** The launch was refused because its workflow requires QE acceptance (crew's `qe_acceptance_required`). */
  const [qeRefusal, setQeRefusal] = useState<{ key: string; detail: string | null; forced: boolean } | null>(null);
  const qeAttempt = useRef(0);
  /** DES-STANDIN-001 S0: crew asked how to check this job (too few helpers signed in); nothing started. */
  // A choice sends the job as the form shows it THEN, through `submit` itself (codex r1+delta on #1361): nothing is
  // replayed from the refused attempt, so an edit made after the refusal (or during the settings save) is what is sent.
  // `override`: the refused Send had overridden the no-repo preflight (the choice keeps that answer).
  // `sent`: the helper keys the refused Send carried (studio#1436): the card answers those, so it shows only while the
  // form would send the same helpers again (or a choice is under way or failed, so its outcome stays in view).
  const [standIn, setStandIn] = useState<{ refusal: StandInChoiceRefusal; override: boolean; sent: string } | null>(null);
  const [standInBusy, setStandInBusy] = useState<StandInChoiceId | null>(null);
  const [standInError, setStandInError] = useState<string | null>(null);
  /** studio#404: the id this launch was sent under (client-minted), while its POST is outstanding. */
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);
  /** studio#404: the pending run is already on the daemon — offered while the POST is still out. */
  const [startedRunId, setStartedRunId] = useState<string | null>(null);
  /** studio#404: the operator opened the started run before the 201 — the 201 must not navigate again. */
  const openedEarly = useRef<string | null>(null);
  // S19b: the problem box takes the composer's grammar — a leading `/` opens the workflow menu.
  const [problemCaret, setProblemCaret] = useState(0);
  const [menuCursor, setMenuCursor] = useState(0);
  /** The row the arrows moved to, by identity: a catalog refresh that reorders the rows keeps it active. */
  const [menuCursorKey, setMenuCursorKey] = useState<string | null>(null);
  const [menuClosedAt, setMenuClosedAt] = useState<number | null>(null);

  // ── Popover state ──────────────────────────────────────────────────────────
  const [popoverOpen, setPopoverOpen] = useState(false);
  /** Wraps the + button AND the absolutely-positioned popover for outside-click detection. */
  const popoverAnchorRef = useRef<HTMLDivElement>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // ── Data loading ───────────────────────────────────────────────────────────
  useEffect(() => {
    const settings = useNewWorkSeatsStore.getState();
    const defaultsReady = settings.state === 'idle' ? settings.load() : Promise.resolve();
    api.getRoster()
      .then(async ({ roster: seats }) => {
        // Deposit for Chat's default chips (§6.1: cached, never fetched on mount).
        setCachedRoster(seats);
        setRoster(seats);
        // UI contract §5: a seat the roster marks as not addressable (the judge seat, a non-CLI
        // entry) is never in the selection — the picker does not show it, so it could not be
        // turned off (codex r2 on S3). A key the roster does not list is kept (a retry's own seat).
        const notAddressable = new Set(seats.filter((s) => userSeats([s]).length === 0).map((s) => s.key));
        const pickable = (keys: readonly string[]): Set<string> => new Set(keys.filter((k) => !notAddressable.has(k)));
        // A retry prefill's roster wins over the stored/default selection —
        // §4.3: the composer opens matching the ORIGINAL run, editable after.
        if (prefill !== null) {
          setSelectedClis(pickable(prefill.clis));
          return;
        }
        await defaultsReady;
        if (clisTouched.current) return;
        const savedSettings = useNewWorkSeatsStore.getState();
        const stored = savedSettings.loaded ? savedSettings.seats : null;
        if (stored !== null) {
          setSelectedClis(pickable(stored));
          return;
        }
        // (operator ruling 2026-10-11) The DEFAULT pick leaves opt-in seats (opencode) out unless
        // the operator picked them; a saved default (Settings) or a prefill is an explicit choice.
        setSelectedClis(pickable(userSeats(seats).filter((s) => s.enabled_for_council && defaultOn(s.key)).map((s) => s.key)));
      })
      .catch(() => {
        /* roster load failure is non-fatal */
      });
    // The repo register is the app-level needs source's (one read shared with the shell's board
    // model and the queue's repo-graph rows) — a fresh answer costs no request.
    useNeedsSources
      .getState()
      .loadRepos(HOME_FRESH_MS)
      .then((rs) => setRepos(rs))
      .catch(() => {});
    api
      .listWorkflows()
      .then(({ workflows: wfs }) => {
        // Deposit for the app (studio#122 D-1), exactly as the roster fetch
        // above does: the delivery surfaces need `is_system` and have no fetch
        // of their own, and the composer's answer is the same list. Whichever
        // side asks first, the session pays for ONE `GET /workflows`.
        setCachedWorkflows(wfs);
        setWorkflows(wfs);
        setWorkflowsRead(true);
      })
      .catch(() => setWorkflowsRead(true));
    // `prefill` is lazy-initialized state: stable for the component's lifetime,
    // so this still runs exactly once per mount.
  }, [prefill]);

  // §4.3 pre-bound: resolve the locked project's NAME up front — the field must
  // show the name, not the id. Unbound forms load nothing until the first open.
  // A retry prefill's project binding needs the same name resolution (§4.3).
  useEffect(() => {
    if (lockedProjectId != null || prefill?.projectId != null) loadProjects();
    // (loadProjects is ref-guarded and single-shot, so listing only the lock is safe.)
  }, [lockedProjectId, prefill]);

  // §7.8 auto-attach: entering the composer bound to a project reads that
  // project's members once (the same wire ProjectDashboard already reads) and
  // attaches its `crew.repo` refs — only while the operator hasn't touched the
  // repo selection, and never over an existing selection or a retry prefill.
  useEffect(() => {
    if (runId) return; // launch form only — steer/inject composers never attach
    const pid = lockedProjectId ?? selectedProjectId;
    if (pid == null || pid === 'default') return;
    if (reposTouched.current || autoTriedFor.current === pid) return;
    autoTriedFor.current = pid;
    let cancelled = false;
    api
      .listProjectMembers(pid)
      .then(({ members }) => {
        if (cancelled || reposTouched.current || repoRefsRef.current.length > 0) return;
        const refs = members.filter((m) => m.member_kind === 'crew.repo').map((m) => m.member_ref);
        if (refs.length === 0) return;
        setRepoRefs(refs);
      })
      .catch(() => {
        autoTriedFor.current = null; // transient — retry on the next binding change
      });
    return () => {
      cancelled = true;
    };
  }, [runId, lockedProjectId, selectedProjectId]);

  // ── Elapsed-time ticker ────────────────────────────────────────────────────
  useEffect(() => {
    if (submitting) {
      setElapsedSecs(0);
      timerRef.current = setInterval(() => setElapsedSecs((s) => s + 1), 1000);
    } else {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setElapsedSecs(0);
    }
    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [submitting]);

  // ── Slow launch (studio#404): look for the run under the id we sent ────────
  // While `POST /runs` is outstanding past LAUNCH_PROBE_AFTER_SECS, read `GET /runs/:id` every other
  // second; once the daemon serves the run, the composer offers it ("Your run started — open it")
  // instead of sitting on a spinner. The 201 stays the authority: it navigates when it lands.
  // The answer is matched against the CURRENT pending id (a ref), not cancelled per tick: a probe
  // slower than the 1 s ticker must still land. One probe in flight at a time.
  const pendingRunRef = useRef<string | null>(null);
  pendingRunRef.current = submitting ? pendingRunId : null;
  const probeInFlight = useRef(false);
  // Unmounted (the operator opened the run, or left): a probe still in flight lands nowhere (codex r1).
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!submitting || pendingRunId === null || startedRunId !== null || probeInFlight.current) return;
    if (elapsedSecs < LAUNCH_PROBE_AFTER_SECS || elapsedSecs % 2 !== 1) return;
    const id = pendingRunId;
    probeInFlight.current = true;
    Promise.resolve()
      .then(() => api.getRun(id))
      .then(() => { if (mounted.current && pendingRunRef.current === id) setStartedRunId(id); })
      .catch(() => { /* not there yet (404) or unreadable — keep waiting on the POST */ })
      .finally(() => { probeInFlight.current = false; });
  }, [submitting, pendingRunId, startedRunId, elapsedSecs]);

  function openStartedRun(id: string): void {
    if (openedEarly.current === id) return; // a second click opens nothing twice (codex r1)
    openedEarly.current = id;
    useProvenanceStore.getState().markLaunchedHere(id);
    onLaunched(id);
  }

  // ── Auto-resize textarea ───────────────────────────────────────────────────
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const maxHeight = 20 * 5; // 5 lines × 20 px line-height
    ta.style.height = `${Math.min(ta.scrollHeight, maxHeight)}px`;
  }, [problem]);

  // ── Close popover on outside click ─────────────────────────────────────────
  useEffect(() => {
    if (!popoverOpen) return;
    function handleClick(e: MouseEvent): void {
      // A control that its own click took off the page (the stand-in card's Pick, studio#1436) is not a click outside:
      // in a browser this listener can see the very click that opened the options.
      if (!(e.target instanceof Node) || !e.target.isConnected) return;
      if (
        popoverAnchorRef.current &&
        !popoverAnchorRef.current.contains(e.target as Node)
      ) {
        setPopoverOpen(false);
      }
    }
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [popoverOpen]);

  // ── Close popover on Escape ────────────────────────────────────────────────
  // §7.7 (slice AC): a popover rung — yields to the shortcut overlay, the palette,
  // and any open modal above it (one press, one layer).
  useEffect(() => {
    if (!popoverOpen) return;
    function handleKey(e: KeyboardEvent): void {
      if (e.key !== 'Escape') return;
      if (useLayerStore.getState().shortcutOverlayOpen) return;
      if (isShortcutsPaletteOpen()) return;
      if (anyModalOpen()) return;
      setPopoverOpen(false);
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [popoverOpen]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  function toggleCli(key: string): void {
    clisTouched.current = true;
    setSelectedClis((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function resetCliSelection(): void {
    clisTouched.current = true;
    setSelectedClis(
      new Set(userSeats(roster).filter((s) => s.enabled_for_council && defaultOn(s.key)).map((s) => s.key)),
    );
  }

  // ── Submit ─────────────────────────────────────────────────────────────────
  /** `standInChoice`: the person answered the stand-in card ("this job" adds crew's `retryWith`; "every job" saved the
   *  setting first and sends the request unflagged, DES-STANDIN-001 §4 consentFor). */
  async function submit(preflightOverride = false, standInChoice?: { refusal: StandInChoiceRefusal; scope: 'job' | 'always' }): Promise<void> {
    // A stand-in choice holds `submitting` through its settings save and hands it on here (codex delta 2 on #1361).
    if (!problem.trim() || selectedClis.size === 0 || (submitting && standInChoice === undefined)) return;
    const sentKeys = helperKeys(selectedClis);
    // (studio#1150) What the form shows as Send is pressed: crew's answer for these fields, captured now (never re-read
    // after the awaits below, when another answer may have landed).
    const postureKeyAtSend = posturePreview.key;
    const postureAtSend = posturePreview.answer;
    // studio#315: Cmd+Enter takes the same refusal as the disabled Send — zero POST /runs.
    if (noCarryingSeatReason(selectedClis, roster) !== null) return;
    // §7.8 preflight (EC43): a code-shaped intent — an explicit workflow — launched with no repo attached
    // cannot produce reviewable work. Warn-and-block: ZERO POST /runs until a repo attaches or the operator
    // overrides ("Launch anyway"). Studio no longer guesses a workflow from the words (DES-CATALOG-002 §8.6:
    // reading what words ask for is crew's).
    const codeShaped = Boolean(selection.composing || workflowOverride?.trim() || workflow);
    if (!preflightOverride && launchNeedsRepo(codeShaped, noRepoAttached)) {
      setPreflightBlocked(true);
      return;
    }
    // F-028: build-kind work with several attached repos and no target chosen
    // does not launch — the Send button is already disabled with the reason on
    // screen; this guards the Cmd+Enter path the same way. Nothing is guessed.
    if (targetRequired) return;
    // studio#763: Cmd+Enter waits for the health read too, as the disabled Send does.
    if (deliverWaits) return;
    setPreflightBlocked(false);
    setSubmitting(true);
    setError(null);
    // wicked-core#850: a ticked opt-in is never dropped in silence — a launch that asked for reduced
    // assurance waits for the daemon's answer (Send already busy, so it cannot launch twice), and one
    // the daemon cannot take is refused, never run with full assurance instead.
    if (reducedOn) {
      const takes = daemonReduced ?? await api.getHealth().then((h) => h.capabilities?.reducedAssurance === true, () => false);
      if (!takes) {
        setSubmitting(false);
        setError('This daemon does not take a reduced-assurance launch. Untick "Run with reduced assurance" to launch with full assurance, or sign a second seat in.');
        return;
      }
    }
    // QE-IN-APP-WORKFLOWS: a ticked skip is never sent without its reason.
    if (offerQe && !qeOff && skipQe && skipQeReason.trim() === '') {
      setSubmitting(false);
      setError('Say why QE acceptance is skipped, or untick "Skip QE acceptance".');
      return;
    }
    setBaseSkillRefusal(null);
    setQeRefusal(null);
    // The card stays up while its own choice is carried out; any other Send replaces it.
    if (standInChoice === undefined) { setStandIn(null); setStandInError(null); }
    setStartedRunId(null);
    openedEarly.current = null;

    // The steer prefill rides the problem body as a labelled trailing
    // paragraph (see the steer field's own caption) — LaunchRunBody carries
    // no guidance key until CREW-UX-4 lands (DES-UX-002 §7.2).
    const body: LaunchBodyWithDeliver = { problem: launchProblem };
    // studio#404: name the run up front, so a slow POST can still be followed (see the probe above).
    const launchId = newLaunchId();
    if (launchId !== null) body.sessionId = launchId;
    setPendingRunId(launchId);
    const seats = roster.filter((s) => selectedClis.has(s.key));
    if (seats.length > 0) body.clisJson = JSON.stringify(seats);
    body.entityMode = entityMode;
    // Ask → gate all; Autonomous → no human gates (confirmMode selection ignored); Balanced/unset →
    // the posture applies. `before:N` counts the run's own units: on a launch the PA scopes first
    // (its step is ord 1, wicked-core X1) it is sent as N + 1, read off the launch preview.
    const humanConfirm = await launchPreview.resolveHumanConfirm();
    if (humanConfirm !== undefined) body.humanConfirm = humanConfirm;
    // The ONE repo this run works in (F-028): the resolved target — an explicit
    // tick or the Target-repo choice wins over auto-attached project members;
    // a lone attached repo needs no choice. Never `repoRefs[0]`.
    // (studio#1150) The fields that decide the run's gates — target, workflow or plan, project, delivery and
    // its gate — are the ones the form previewed, from the one builder (`launchPosture`).
    Object.assign(body, payload.fields);
    // J6 S1: a domain model run started here maps what these words say it covers.
    withWordsAsDomainScope(body);
    // studio#596: the linked issues the operator left out (only to a daemon that takes the key).
    if (daemonLinkedIssues && linkedExclude.length > 0) body.excludeLinkedIssues = [...linkedExclude];
    // Lineage (§4.3, CREW-UX-3): recorded in the system of record at launch —
    // never inferred from prompt equality. The pill above is the operator's
    // way to drop the claim before sending.
    if (retryOf) body.retryOf = retryOf;
    // studio#446: a launch promoted from a chat names it, so the run lands in that chat's session —
    // only on a daemon that says it accepts the key. A Send before the first health read landed asks
    // the daemon now rather than dropping the chat (codex); a failed read sends no key.
    if (fromChat !== null) {
      const accepts = daemonChatId ?? await api.getHealth().then(
        (h) => h.capabilities?.chatIdOnLaunch === true, () => false);
      if (accepts) body.chatId = fromChat;
    }
    // DES-L9 §5: `revisesPr` rides the body ONLY when this daemon says it can revise a PR (an
    // older launch schema 400s on the key); a revision is always a PR delivery onto that PR.
    if (revisesPr !== null && daemonRevisesPr === true && targetRepoRef !== null && selection.plan === null) {
      body.revisesPr = revisesPr.number;
    }
    // Ad-hoc grouping (wicked-studio#27, api-types 0.19.0): provenance only —
    // the run executes byte-identically. One control ⇒ never both keys. An
    // empty typed label sends NOTHING (omitting the key is pre-0.19 behavior,
    // byte for byte) rather than a 400 the operator didn't mean.
    if (groupAttach.campaignId !== undefined) body.campaignId = groupAttach.campaignId;
    if (groupAttach.groupLabel !== undefined) body.groupLabel = groupAttach.groupLabel;
    // wicked-core#850 EX-01: the explicit reduced-assurance opt-in, only to a daemon that takes it.
    if (reducedOn) body.reducedAssurance = true;
    // QE-IN-APP-WORKFLOWS: the operator's explicit skip (with its reason) or force — only when ticked,
    // only to a daemon that takes it, only for a workflow that requires QE acceptance.
    if (offerQe && !qeOff && skipQe) body.skipQeAcceptance = { reason: skipQeReason.trim() };
    if (offerQe && forceQe) body.forceQeAcceptance = true;

    // (studio#1150) `power` as crew previewed it for exactly the fields this body carries (no answer for
    // them: phased, so the step gate the select shows is the one kept).
    // Only for exactly the fields shown at Send; a daemon whose power mode is not known yet is asked now.
    const takesPower = daemonPower ?? await api.getHealth().then((h) => h.capabilities?.powerMode === true, () => null);
    const previewAnswer = postureKey(postureFieldsOfBody(body), powerChoice) === postureKeyAtSend
      ? postureAtSend : { status: 'none' as const };
    const { power } = launchPosture({ ...postureInput, takesPower, previewAnswer }).payload;
    if (power !== undefined) body.power = power;
    if (standInChoice?.scope === 'job') Object.assign(body, standInRelaunchBody(body, standInChoice.refusal));

    /** The body crew accepted (the retry without `deliver` when that was it): a relaunch sends the same. */
    let sent = body;
    try {
      let launched;
      try {
        launched = await api.launchRun(body);
      } catch (err) {
        // A pre-0.18 daemon 400s on the `deliver` key itself. Such a daemon HAS no deliver
        // phase — omitting the key reproduces the only behavior it is capable of (no
        // delivery), for either toggle state — so retry once without it rather than failing
        // a launch over a field the daemon cannot honor.
        // A refusal BECAUSE QE acceptance is required also says "deliver": it is never retried
        // without the key (crew refuses that copy the same way; it would only post twice).
        if (
          body.deliver !== undefined &&
          err instanceof ApiError &&
          err.status === 400 &&
          err.message.includes('deliver') &&
          qeRefusalOf(err) === null
        ) {
          const withoutDeliver = { ...body };
          delete withoutDeliver.deliver;
          launched = await api.launchRun(withoutDeliver);
          sent = withoutDeliver;
        } else {
          throw err;
        }
      }
      const { runId: newRunId } = launched;
      // The studio witnessed this launch — the provenance line's honest
      // 'via studio' channel derives from exactly this record (§3.3).
      useProvenanceStore.getState().markLaunchedHere(newRunId);
      // studio#1239: crew started it with no seat that can judge another's work; the job's session says so, with the
      // confirmed relaunch in reduced assurance (the same body as sent, merged with crew's `retryWith`).
      const notice = assuranceNoticeOf(launched);
      if (notice !== null) useLaunchNotices.getState().put({ runId: newRunId, notice, body: sent }, sent.chatId ?? null);
      setProblem('');
      setStandIn(null);
      // Opened early from the "your run started" offer: the operator is already there.
      if (openedEarly.current !== newRunId) onLaunched(newRunId);
    } catch (err) {
      const refused = baseSkillRefusalOf(err);
      // Too few helpers to check it: the choice, not an error (nothing was created; DES-STANDIN-001 §4).
      const choice = standInChoiceOf(err);
      setStandIn(choice !== null ? { refusal: choice, override: preflightOverride, sent: sentKeys } : null);
      setStandInError(null);
      if (choice !== null) return;
      if (refused !== null) setBaseSkillRefusal(refused);
      else if (qeRefusalOf(err) === 'launch') {
        qeAttempt.current += 1;
        setQeRefusal({ key: `launch:${qeAttempt.current}`, detail: apiWire(err), forced: body.forceQeAcceptance === true });
      }
      else setError(noReviewerRefusal(err) ?? (err instanceof Error ? err.message : String(err)));
    } finally {
      setSubmitting(false);
      setPendingRunId(null);
      setStartedRunId(null);
    }
  }

  // The Send as THIS render builds it: a choice awaiting the settings save calls the one current when it lands, so an
  // edit made meanwhile is what is sent (codex delta on #1361).
  const submitNow = useRef(submit);
  submitNow.current = submit;
  const choosingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  // DES-STANDIN-001 §2.1 step 3: what each choice does. A launching choice holds `submitting` from the click (Send
  // waits), so the settings save and the Send are one step (codex delta 2 on #1361).
  async function chooseStandIn(id: StandInChoiceLineId): Promise<void> {
    if (standIn === null || submitting || choosingRef.current) return;
    if (id === 'cancel') { setStandIn(null); setStandInError(null); return; }
    if (id === 'sign_in') { navigate?.(AGENTS_PATH); return; }
    // studio#1436: a signed-in helper this job did not pick: the form's helper options open, nothing starts.
    if (id === 'pick') { setStandIn(null); setStandInError(null); setPopoverOpen(true); return; }
    // The form's own Send blockers, checked BEFORE the settings save, so a choice that cannot launch changes nothing
    // (codex delta 3 on #1361). `submit` checks them again when it runs.
    if (!problem.trim() || selectedClis.size === 0) { setStandInError('Say what the job is and pick a helper first.'); return; }
    if (targetRequired || deliverWaits || noCarryingSeatReason(selectedClis, roster) !== null
      || (offerQe && !qeOff && skipQe && skipQeReason.trim() === '')) {
      setStandInError('The form above can’t start this job yet. Fix what it says, then choose again.');
      return;
    }
    choosingRef.current = true;
    setSubmitting(true);
    setStandInBusy(id);
    setStandInError(null);
    try {
      if (id === 'always') {
        // A setting not saved launches nothing and keeps the choices (another one, "this job", still works).
        try { await saveStandInsEveryJob(); } catch (err) { setStandInError(err instanceof Error ? err.message : String(err)); return; }
      }
      if (!mountedRef.current) return;
      // A failure before the launch's own handling (the gate preview) is said on the card, not dropped.
      await submitNow.current(standIn.override, { refusal: standIn.refusal, scope: id })
        .catch((err: unknown) => { setStandInError(err instanceof Error ? err.message : String(err)); });
    } finally {
      choosingRef.current = false;
      setStandInBusy(null);
      setSubmitting(false);
    }
  }

  // ── Steer submit ───────────────────────────────────────────────────────────
  async function submitSteer(): Promise<void> {
    const text = steerText.trim();
    if (!text || !runId) return;
    setSteering(true);
    setSteerError(null);
    setTeamReceipt(null);
    try {
      // A late join may not know the gate's kind yet: decide it before sending (codex on #352).
      if (planGate.isPlanGate || (planGate.pending && (await isPlanGateNow(runId)))) {
        // D11: a plain message to the team; the plan gate stays open for the card to answer.
        await api.injectMessage(runId, text, 'all');
        setSteerText('');
        setTeamReceipt(teamReceiptLine(text));
        return;
      }
      const outcome = await commitGateDecision(runId, { approve: true, amend: text });
      if (outcome !== 'sent') return; // undone: the text stays for another go
      setSteerText('');
      clearGate(runId);
    } catch (err) {
      setSteerError(err instanceof Error ? err.message : String(err));
    } finally {
      setSteering(false);
    }
  }

  // ── Inject submit ──────────────────────────────────────────────────────────
  async function submitInject(): Promise<void> {
    const text = injectText.trim();
    if (!text || !runId || injectInflightRef.current) return;
    injectInflightRef.current = true;
    setInjecting(true);
    setInjectError(null);
    const target = injectTarget?.trim() || 'all';
    try {
      await api.injectMessage(runId, text, target);
      setInjectText('');
    } catch (err) {
      setInjectError(err instanceof Error ? err.message : String(err));
    } finally {
      injectInflightRef.current = false;
      setInjecting(false);
    }
  }

  // S19b: the `/` menu on the problem box (DES-STUDIO-REBUILD-001 §5.5) — the composer's "Start work"
  // rows, read off New job's catalog (slash-catalog: the same titles, categories and order), as the
  // box's FIRST token only. This form launches a workflow, so it lists the catalog's workflow entries;
  // a document, a chat, a demo video or Draft epics start elsewhere (the composer's menu and New job
  // offer them). A forced workflow (`workflowOverride`) or a composed plan already names the work: no menu then.
  const slashToken = runId || workflowOverride?.trim() || selection.composing ? null : menuToken(problem, problemCaret);
  const startToken = slashToken !== null && slashToken.trigger === '/' && slashToken.start === 0 ? slashToken : null;
  const launchMenuOpen = startToken !== null && menuClosedAt !== startToken.start;
  const menuProjectId = lockedProjectId ?? selectedProjectId;
  const menuPresetsState = presets[menuProjectId ?? ''];
  const menuPresets = Array.isArray(menuPresetsState) ? menuPresetsState : null;
  const menuDefs = workflowsRead ? workflows : null;
  const menuCatalogLoad = useWorkflowCatalog(catalogProjectOf(menuProjectId), launchMenuOpen);
  const menuView = useMemo(() => jobCatalogView(menuCatalogLoad, menuDefs, menuPresets), [menuCatalogLoad, menuDefs, menuPresets]);
  const menuCatalogState: 'loading' | 'error' | 'ready' = menuCatalogLoad.state === 'error' ? 'error'
    : menuCatalogLoad.state === 'loading' || (menuCatalogLoad.state === 'unavailable' && menuDefs === null) ? 'loading' : 'ready';
  const menuRows = useMemo(
    () => (startToken !== null ? catalogRows(menuView, startToken.query, Date.now(), workflowsOnly) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startToken?.query, startToken !== null, menuView],
  );
  const anyMenuWorkflows = useMemo(() => catalogRows(menuView, '', Date.now(), workflowsOnly).length > 0, [menuView]);
  const menuKeyedAt = menuCursorKey === null ? -1 : menuRows.findIndex((r) => r.entry.id === menuCursorKey);
  const menuActive = menuRows.length === 0 ? 0 : menuKeyedAt >= 0 ? menuKeyedAt : Math.min(menuCursor, menuRows.length - 1);
  const moveMenuCursor = (i: number): void => { setMenuCursor(i); setMenuCursorKey(menuRows[i]?.entry.id ?? null); };
  useEffect(() => {
    if (launchMenuOpen) loadPresets(menuProjectId ?? null);
  }, [launchMenuOpen, menuProjectId]);
  /** A pick names the form's workflow and takes the `/…` token out of the problem. */
  const pickLaunchWorkflow = (row: CatalogRow): void => {
    // A workflow the catalog shows as coming soon or not available is never named (New job's rule).
    if (startToken === null || !row.offered) return;
    const next = dropToken(problem, startToken.start, problemCaret).replace(/^\s+/, '');
    setProblem(next);
    setWorkflow(row.entry.launchId);
    setMenuCursor(0); setMenuCursorKey(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el === null) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
      setProblemCaret(next.length);
    });
  };

  // ══════════════════════════════════════════════════════════════════════════
  // Run-selected mode: steer at gates, inject if executing, placeholder otherwise
  // ══════════════════════════════════════════════════════════════════════════

  if (runId) {
    if (runStatus === 'awaiting_human') {
      const canSteer = steerText.trim().length > 0 && !steering;
      return (
        <div
          // wk-run-composer: a right gutter the Ask bubble sits in, never over Send/Steer.
          className="wk-run-composer px-5 py-4 flex flex-col gap-2 shrink-0"
          style={{ borderTop: '1px solid var(--surface-raised)', background: 'var(--surface-rail)' }}
        >
          {steerError && (
            <p className="text-xs font-mono" style={{ color: 'var(--status-fail)' }}>
              {steerError}
            </p>
          )}
          <div
            className="flex items-end gap-3 rounded-2xl px-4 py-3"
            style={{ background: 'var(--surface-card)', border: '1px solid var(--status-gate-dim)' }}
          >
            <textarea
              ref={steerRef}
              className="flex-1 resize-none text-base outline-none border-0 bg-transparent leading-6"
              style={{ minHeight: '28px', color: 'var(--ink-high)', fontFamily: 'inherit' }}
              data-testid="gate-composer"
              data-mode={planGate.isPlanGate ? 'team-message' : 'steer'}
              // studio#367: the emptied box carries the receipt where the eye already is (a tall
              // gate card can push the hint line below the fold); typing replaces it.
              placeholder={planGate.isPlanGate
                ? (teamReceipt ?? 'Message the team… (the plan gate stays open)')
                : 'Send steering guidance… (approves gate)'}
              value={steerText}
              onChange={(e) => { setSteerText(e.target.value); setTeamReceipt(null); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submitSteer();
                }
              }}
              disabled={steering}
              rows={1}
            />
            {/* A SECONDARY while the gate is open: the gate card's primary is the one filled
                action in view — two identical filled buttons must not do opposite things. */}
            <button
              type="button"
              onClick={() => void submitSteer()}
              disabled={!canSteer}
              className="wk-btn wk-btn--secondary wk-btn--lg shrink-0"
            >
              {steering ? '…' : planGate.isPlanGate ? 'Send →' : 'Steer →'}
            </button>
          </div>
          {/* studio#367: the receipt takes the hint's own line — the composer never grows, so its
              box stays on screen under a tall gate card. */}
          {teamReceipt !== null && planGate.isPlanGate ? (
            <p
              data-testid="team-message-receipt"
              role="status"
              title={teamReceipt}
              className="text-xs font-mono text-center truncate"
              style={{ color: 'var(--status-run)' }}
            >
              {teamReceipt}
            </p>
          ) : (
            <p
              className="text-xs font-mono text-center"
              style={{ color: 'var(--ink-dim)' }}
            >
              {planGate.isPlanGate
                ? 'Message the team · it reaches the next step · Cmd+Enter · Approve, edit or reject the plan on the gate card above'
                : 'Approve + steer · Cmd+Enter · Use the gate panel above to approve/reject without steering'}
            </p>
          )}
        </div>
      );
    }

    // Executing statuses — inject a message into the active worker(s).
    if (runStatus && isActive(runStatus)) {
      const canInject = injectText.trim().length > 0 && !injecting;
      const normalizedTarget = injectTarget?.trim() || 'all';
      const isTargeted = normalizedTarget !== 'all';
      const targetLabel = isTargeted ? normalizedTarget : 'all agents';
      return (
        <div
          // wk-run-composer: a right gutter the Ask bubble sits in, never over Send/Steer.
          className="wk-run-composer px-5 py-4 flex flex-col gap-2 shrink-0"
          style={{ borderTop: '1px solid var(--surface-raised)', background: 'var(--surface-rail)' }}
        >
          {injectError && (
            <p className="text-xs font-mono" style={{ color: 'var(--status-fail)' }}>
              {injectError}
            </p>
          )}
          <div
            className="flex items-end gap-3 rounded-2xl px-4 py-3"
            style={{ background: 'var(--surface-card)', border: '1px solid var(--surface-raised)' }}
          >
            <textarea
              className="flex-1 resize-none text-base outline-none border-0 bg-transparent leading-6"
              style={{ minHeight: '28px', color: 'var(--ink-high)', fontFamily: 'inherit' }}
              placeholder={`Send message to ${targetLabel}…`}
              value={injectText}
              onChange={(e) => setInjectText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submitInject();
                }
              }}
              disabled={injecting}
              rows={1}
            />
            <button
              type="button"
              onClick={() => void submitInject()}
              disabled={!canInject}
              className="wk-btn wk-btn--primary wk-btn--lg shrink-0"
            >
              {injecting ? '…' : 'Send →'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            {/* Subtle mode chip: this composer is steering a LIVE run (messages inject
                into the active worker turn), not launching a new one. */}
            <span
              data-testid="steering-live-chip"
              className="flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-mono shrink-0"
              style={{ background: 'var(--status-run-dim)', color: 'var(--status-run)', border: '1px solid var(--status-run-dim)' }}
            >
              <span className="inline-block w-1 h-1 rounded-full animate-pulse" style={{ background: 'var(--status-run)' }} />
              steering live run
            </span>
            <p
              className="text-xs font-mono flex-1"
              style={{ color: 'var(--ink-dim)' }}
            >
              Cmd+Enter · Click an agent to target it
            </p>
            {isTargeted && (
              <span
                className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-mono"
                style={{ background: 'var(--accent-subtle)', color: 'var(--accent)', border: '1px solid var(--accent-subtle)' }}
              >
                → {normalizedTarget}
                {onClearInjectTarget && (
                  <button
                    type="button"
                    onClick={onClearInjectTarget}
                    aria-label="Clear target, broadcast to all"
                    className="opacity-60 hover:opacity-100 leading-none ml-0.5"
                  >
                    ×
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      );
    }

    // Terminal or otherwise inactive — nothing to do.
    return (
      <div
        className="px-5 py-4 shrink-0"
        style={{ borderTop: '1px solid var(--surface-raised)', background: 'var(--surface-rail)' }}
      >
        <div
          className="rounded-2xl px-5 py-4"
          style={{ border: '1px solid var(--surface-raised)', background: 'var(--surface-card)' }}
        >
          <p className="text-sm italic font-mono" style={{ color: 'var(--ink-dim)' }}>
            Steer at the next gate.
          </p>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Launch form (no run selected)
  // ══════════════════════════════════════════════════════════════════════════

  // F-028: an unresolved target on build-kind work disables Send — the reason
  // renders beside the Target-repo control (`launch-target-reason`).
  // studio#315 (F-RC2-041): the roster SAYS no selected seat can take the work — every one benched
  // or not council-eligible. Such a launch fails at distribution ("no eligible seat"), so Send
  // refuses and names why; a cold roster or an unknown seat is never a refusal.
  // studio#429: a repository launch with no steps, preset or workflow is one neutral unit at the
  // engine — no PA scope, no evaluator, no deliver. It still sends (a repo as context, D2); the form
  // says what it will be before it does, instead of promising a planned run.
  const planMissing = targetRepoRef !== null && selection.plan === null && launchWorkflow === '';
  const { canSubmit: canSubmitBase, noSeatReason, planNote } = launchSubmit({ problem, selectedClis, submitting, targetRequired, roster, planMissing });

  // The switcher's current binding (§5.2). Pre-bound (§4.3): the project rides
  // the route, so it shows even before the name resolves — id first, name once
  // the list lands (fixture/daemon ids are stable slugs, so this never flashes
  // an unrelated string).
  const boundProjectId = lockedProjectId ?? selectedProjectId;
  const currentProject: Project | null =
    projects.find((p) => p.id === boundProjectId)
    ?? (lockedProjectId != null
      ? { id: lockedProjectId, name: lockedProjectId, description: null,
          status: 'active', scope: `project:${lockedProjectId}`, created_at: 0, updated_at: 0 }
      : null);

  // Seats routed to by this launch that the roster says will NOT answer — read through the SAME
  // fold the Health rail uses (`seatStandingWord`: crew#533's `auth` / `council_eligible` /
  // `free_tier` first, the `signed_in` heuristic as the fallback — acceptance finding F-A45-006):
  // a seat the daemon marks `auth: not_required` (opencode on its provider free tier) is NOT a
  // sign-in problem, however `signed_in` reads, so the composer and the rail tell one story.
  // A warning only: fallbacks exist, so the launch is never blocked on it.
  const selectedStanding = roster
    .filter((s) => selectedClis.has(s.key))
    .map((s) => ({ seat: s, standing: seatStandingWord(s) }));
  const unsignedSelected = selectedStanding.filter((x) => x.standing.kind === 'signed-out').map((x) => x.seat);
  /** Seats the daemon SAYS it leaves out (no work and no ballot, `seatRoles`; its reason, its words) — a separate sentence. */
  const ineligibleSelected = selectedStanding.filter((x) => x.standing.kind === 'ineligible');

  // Delivery verdict, said out loud BEFORE the send (studio#123): with the
  // preference ON the operator must be able to READ — not hover — whether this
  // launch will open a PR, and when it will not, which guard stopped it. The
  // three states mirror the `submit` condition exactly, off the same inputs, so
  // the line can never disagree with the body that goes on the wire. Silent
  // when the preference is off (the setting is the answer) and on the chat
  // surface (a system workflow has nothing to deliver).
  // The toggle renders exactly where the wire key can go (crew#393): a
  // repo-scoped BUILD launch. Hidden — not merely disabled — everywhere else:
  // repo-less, freeform and system launches never carry the key, so a control
  // there would promise a choice the body cannot honor.
  const deliverToggleVisible = launchKind === 'build' && targetRepoRef !== null;
  /**
   * A composed plan launch carries `deliver: 'pr'` — it adds its own deliver step (D4). Read for
   * the picker, where any pick makes the launch build work: so a repo target and "Open a PR" on
   * decide it, before the first pick as after.
   */
  const launchDelivers = targetRepoRef !== null && deliverOn;
  const deliverNotice: { state: string; text: string } | null = ((): { state: string; text: string } | null => {
    switch (launchKind) {
      case 'system':
        return null;
      case 'freeform':
        // D2: nothing is chosen yet — no workflow, no plan — so there is no PR to promise or to
        // warn about. The no-PR notice is for a BUILD launch without a repo (below), only.
        return null;
      case 'build':
        // Resolve the repository as submit does; crew's preview decides delivery once it answers.
        if (target.kind === 'ambiguous') {
          // F-028: several repos attached, none chosen — the launch is held
          // (Send disabled) and the notice says WHY there is no PR yet.
          return deliverOn
            ? {
                // The ATTACHED count — the candidates may be the tick list alone
                // when several repos were ticked, and the sentence says "attached".
                state: 'no-target',
                text: `No PR yet — ${attachedRefs.length} repos are attached and a build run opens its PR on exactly one. Choose the target repo.`,
              }
            : null;
        }
        if (targetRepoRef === null) {
          return deliverOn
            ? {
                state: 'no-repo',
                text: 'No PR when this finishes — delivery pushes to a repository, and none is attached.',
              }
            : null;
        }
        const answered = posturePreview.answer.status === 'ready' ? posturePreview.answer.posture : null;
        if (deliverOn && answered?.deliver === 'none') {
          return { state: 'not-delivered', text: 'No PR when this finishes: this job does not deliver a change.' };
        }
        if (answered?.deliver === 'pr' || (answered === null && deliverOn)) {
          // R3: WHAT the push does comes from crew's origin preflight — the deliver gate's own
          // sentence ("Pushes the run branch to <owner/repo> on GitHub and opens a pull request
          // there…", "…a local path, so no pull request can be opened against it…"). A daemon
          // that cannot say gets the condition, never the promise.
          const sentence = typeof deliverTargetView?.sentence === 'string' ? shownText(deliverTargetView.sentence.trim()) : '';
          const what =
            sentence !== ''
              ? `${sentence.charAt(0).toLowerCase()}${sentence.slice(1).replace(/\.$/, '')}`
              : // Unconfirmed: name the repo whose origin receives the push, never a PR destination —
                // the registered name or URL is not proof of where a pull request would open (codex review).
                `pushes its branch to the origin of ${targetLabel} → opens a PR there if that origin is a GitHub repository`;
          const merging = sentence !== '' ? '' : ' Merging stays yours.';
          return {
            // F-028: the notice NAMES the repo the PR lands on — `owner/repo`
            // off its registered git URL, its registered name otherwise.
            state: 'on',
            // F-E2E-030: say WHEN the push happens — after the deliver gate the operator
            // approves, or, under an explicitly unattended posture, as crew's own approval
            // switch has it: it still asks about work no other agent reviewed.
            text:
              answered === null && daemonDeliverGate === false
                ? `When this finishes it ${what} — this daemon delivers WITHOUT a deliver gate (upgrade crew to 0.7.33+ to confirm the push first).${merging}`
                // Crew's answer decides the gate; without one use the form's posture.
                : (answered !== null ? answered.autoDeliver : formPosture.shown.deliverGateWord === 'auto')
                    ? `When this finishes it ${what}. ${autoDeliverSentence(autoDelivery)}${merging}`
                    : `When this finishes it pauses at the deliver gate; approve it and the run ${what}.${merging}`,
          };
        }
        return {
              // The consequence of OFF, said before the send (crew#393): the
              // wire carries an explicit `deliver: 'none'` and the completed
              // run will read `stranded` — recoverable from its run page.
              state: 'off',
              text: 'No PR when this finishes — the work will stay in the run’s worktree. You can still deliver it later from the run page.',
            };
    }
  })();

  // studio#763 (codex r1): a delivering launch waits for the health read, so what it promises about
  // the deliver gate and what it sends come from the same answer.
  const deliverWaits = deliverNotice?.state === 'on' && !healthSettled;
  const canSubmit = canSubmitBase && !deliverWaits;

  // Determine whether CLIs differ from the defaults that loaded from the roster
  const defaultCliSet = new Set(
    userSeats(roster).filter((s) => s.enabled_for_council).map((s) => s.key),
  );
  const clisDirty =
    selectedClis.size !== defaultCliSet.size ||
    [...selectedClis].some((k) => !defaultCliSet.has(k));

  // Collect active non-default option pills
  const activePills: Array<{ label: string; onClear: () => void; title?: string; attrs?: Record<string, string> }> = [];

  // The lineage claim leads the pills (§4.3): visible, and clearable — a retry
  // is a composer prefill the operator may edit down to a fresh launch.
  if (retryOf) {
    activePills.push({
      label: 'Retry of an earlier run',
      title: retryOf,
      onClear: () => setRetryOf(null),
    });
  }
  if (revisesPr !== null) {
    // The revision claim beside the lineage claim — and, against a daemon that cannot revise, the
    // honest chip: nothing is sent, the operator reads why.
    activePills.push({
      label:
        daemonRevisesPr === true
          ? `Revises PR #${revisesPr.number} (${revisesPr.headRef})`
          : `Revise PR #${revisesPr.number}: this daemon cannot revise a PR — upgrade wicked-crew`,
      onClear: () => setRevisesPr(null),
      attrs: {
        'data-testid': 'launch-revises-pr',
        'data-pr': String(revisesPr.number),
        'data-supported': daemonRevisesPr === true ? 'yes' : daemonRevisesPr === false ? 'no' : 'unknown',
      },
    });
  }
  // The gate posture has its own always-visible "Ask me" select above — no second pill saying it again.
  if (entityMode === 'isolated') {
    activePills.push({
      label: 'Mode: isolated',
      onClear: () => setEntityMode('shared'),
    });
  }
  if (workflow) {
    activePills.push({
      // S19b: the pill reads as the command that named it.
      label: `/workflow-${workflow}`,
      onClear: () => setWorkflow(''),
      attrs: { 'data-testid': 'launch-workflow-pill', 'data-workflow': workflow },
    });
  }
  for (const rid of attachedRefs) {
    const found = repos.find((r) => r.id === rid);
    // A chip the operator did not tick came from the project (§7.8) and keeps
    // saying so even after other ticks — context, not the target (F-028).
    const auto = !explicitRefs.includes(rid);
    activePills.push({
      label: `Repo: ${found?.name ?? rid}${auto ? ' (from project)' : ''}`,
      // Removing an auto-attached chip is the operator speaking (§7.8: auto is
      // a default, not a lock) — auto never re-attaches afterwards.
      onClear: () => removeRepoRef(rid),
      attrs: {
        'data-testid': 'repo-chip',
        'data-repo-ref': rid,
        'data-auto-attached': auto ? 'true' : 'false',
        'data-target': rid === targetRepoRef ? 'true' : 'false',
      },
    });
  }
  if (clisDirty && roster.length > 0) {
    const names = roster.filter((seat) => selectedClis.has(seat.key)).map(seatLabel).join(', ');
    activePills.push({
      label: names !== '' ? `Helpers: ${names}` : 'No helpers picked',
      onClear: resetCliSelection,
    });
  }
  if (groupAttach.campaignId !== undefined || groupAttach.groupLabel !== undefined) {
    activePills.push({
      label: groupAttach.campaignId !== undefined
        ? `Test: ${groupAttach.campaignId}`
        : `Group: ${groupAttach.groupLabel!}`,
      onClear: () => { setGroupChoice(''); setNewGroupLabel(''); },
      attrs: { 'data-testid': 'group-pill' },
    });
  }

  return (
    <div
      className={`flex flex-col gap-3 ${embedded ? '' : 'px-5 py-4 shrink-0'}`}
      style={
        embedded
          ? {}
          : {
              borderTop: '1px solid var(--surface-raised)',
              background: 'var(--surface-rail)',
            }
      }
    >
      {/* ── Project binding — the FIRST field of every create flow (§5.2) ──
          Unfiled by default; pre-bound-and-locked from project context (§4.3). */}
      <div className="flex items-center gap-2 px-1 flex-wrap" data-testid="launch-project-row">
        <span
          className="wk-field-label"
          style={{ margin: 0 }}
        >
          Project
        </span>
        <ProjectSwitcher
          current={currentProject}
          projects={projects}
          onSelect={setSelectedProjectId}
          onNewProject={() => setShowNewProject(true)}
          onOpen={loadProjects}
          locked={lockedProjectId != null}
          // Docked (non-embedded) forms sit at the pane's bottom edge — open up.
          dropUp={!embedded}
        />

        {/* ── D2: the repo, beside the project — attaching one is what makes a PR possible, so
            it is not buried in the launch options (which keep their tick list too). ── */}
        <span className="wk-composer-form-pair">
        <span
          className="wk-field-label"
          style={{ margin: 0 }}
        >
          Repo
        </span>
        <select
          data-testid="launch-repo-picker"
          aria-label="Repository"
          title="The repository this run works in and opens its PR on"
          className="wk-field wk-composer-form-select"
          style={{ maxWidth: '150px' }}
          value={repoPickerValue}
          onChange={(e) => pickRepo(e.target.value)}
        >
          <option value="">{repos.length === 0 ? 'none registered' : 'no repo'}</option>
          {target.kind === 'ambiguous' && (
            <option value={SEVERAL_REPOS} disabled>{`${attachedRefs.length} attached: choose one`}</option>
          )}
          {repos.map((r) => (
            <option key={r.id} value={r.id}>{repoSlugOf(r)}</option>
          ))}
        </select>
        </span>

        {/* ── Ad-hoc grouping (wicked-studio#27, api-types 0.19.0): file this
            launch under an existing campaign, an existing group label, or a
            new label — ONE control, so campaignId XOR groupLabel is structural.
            The lists load lazily on first interaction (the ProjectSwitcher
            idiom); a daemon that predates campaigns simply lists none, and the
            typed-label path still works where the daemon accepts the field. ── */}
        <span className="wk-composer-form-pair ml-auto">
        <span
          className="wk-field-label"
          style={{ margin: 0 }}
        >
          Group
        </span>
        <select
          data-testid="group-attach"
          aria-label="File this run under a test or group"
          title="Attach this launch to a test or an ad-hoc group — provenance only, the run executes unchanged"
          className="wk-field wk-composer-form-select"
          style={{ maxWidth: '160px' }}
          value={groupChoice}
          onMouseDown={() => void refreshCampaigns()}
          onChange={(e) => setGroupChoice(e.target.value)}
        >
          <option value="">none</option>
          {knownCampaigns.length > 0 && (
            <optgroup label="tests">
              {knownCampaigns.map((c) => (
                <option key={c.id} value={`c:${c.id}`}>
                  {c.def.name !== '' ? c.def.name : c.id}
                </option>
              ))}
            </optgroup>
          )}
          {knownGroups.length > 0 && (
            <optgroup label="groups">
              {knownGroups.map((g) => (
                <option key={g.label} value={`g:${g.label}`}>{g.label}</option>
              ))}
            </optgroup>
          )}
          <option value="new">new group…</option>
        </select>
        {groupChoice === 'new' && (
          <input
            data-testid="group-label-input"
            aria-label="New group label"
            value={newGroupLabel}
            onChange={(e) => setNewGroupLabel(e.target.value)}
            placeholder="group label…"
            maxLength={200}
            className="wk-field wk-composer-form-select"
            style={{ width: '140px' }}
          />
        )}
        </span>

        {/* ── (DES-PM-001 §6.1) Start from an issue of this job's trackers: a workflow launch, on a crew with tracker links. ── */}
        {trackerLinks && runId == null && Boolean(launchWorkflow) && (issueProject !== null || targetRepoRef !== null) && (
          <button
            type="button"
            data-testid="launch-from-issue"
            aria-expanded={issuesOpen}
            onClick={() => setIssuesOpen((v) => !v)}
            className="wk-btn wk-btn--secondary wk-btn--sm"
          >
            From an issue
          </button>
        )}

        {/* ── The phase picker's toggle (DES-TEAMING-002 T9). ── */}
        <button
          type="button"
          data-testid="phase-picker-toggle"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((v) => !v)}
          className="wk-btn wk-btn--secondary wk-btn--sm"
          style={pickerOpen ? { background: 'var(--accent-subtle)' } : undefined}
        >
          {selection.composing ? `Phases (${selection.picked.length})` : 'Phases'}
        </button>

        {/* ── Gate posture at top level (§7.8, slice AC) — the + drawer keeps
            the full matrix; this is the always-visible control whose shipped
            default is COMPOSER_DEFAULT_GATE_POSTURE (never "none"). ── */}
        <span className="wk-composer-form-pair">
        <span
          className="wk-field-label"
          style={{ margin: 0 }}
        >
          Ask me
        </span>
        {shown.selector === 'power' ? (
          <span data-testid="gate-posture-power" className="wk-field-note" style={{ margin: 0 }}>{shown.gateWords}</span>
        ) : (
        <select
          data-testid="gate-posture"
          aria-label="Gate posture"
          title="When a human confirms this run's units — default: before the first gate-bearing unit"
          className="wk-field wk-composer-form-select"
          value={confirmMode}
          onChange={(e) => setConfirmMode(e.target.value as ConfirmMode)}
        >
          {/* The same plain words as the composer's launch strip (operator 2026-10-10). F-E2E-030: when
              this launch delivers, "Never" also opts out of the deliver gate — the option says what that does. */}
          <option value="before">{gatePostureWord('before', beforeOrd)}</option>
          <option value="all">{gatePostureWord('all', beforeOrd)}</option>
          <option value="none">{gatePostureWord('none', beforeOrd, deliverNotice?.state === 'on' && mode !== 'ask' && daemonDeliverGate === true && autoDelivery)}</option>
        </select>
        )}
        {/* studio#1150: crew runs this launch in power mode (no step gates); off runs it phased, keeping the select's gate. */}
        {shown.powerSwitch && (
          <Switch
            label="Power mode"
            checked={shown.selector === 'power'}
            onChange={(on) => setPowerChoice(on ? undefined : false)}
            data-testid="gate-posture-power-switch"
            hint={shown.selector === 'power' ? 'One orchestrator; turn off to keep a step gate.' : 'Off: phased, with the gate chosen here.'}
          />
        )}
        {shown.unchecked !== null && (
          <span data-testid="gate-posture-unchecked" data-reason={shown.unchecked} role="status" className="wk-field-note" style={{ margin: 0 }}>
            {shown.unchecked === 'failed'
              ? "Couldn't check how this will launch, so Send runs it phased, with the gate chosen here."
              : "This daemon can't say whether it would use power mode, so Send runs it phased, with the gate chosen here."}
            {shown.unchecked === 'failed' && (
              <>
                {' '}
                <button type="button" data-testid="gate-posture-retry" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={posturePreview.retry}>Retry</button>
              </>
            )}
          </span>
        )}
        </span>
      </div>

      {/* D4: a launch that delivers (a repo attached, "Open a PR" on) adds its own deliver step,
          so the picker does not offer a second one the preview would refuse. */}
      {pickerOpen && <PhasePicker model={selection} {...(launchDelivers ? { hide: [DELIVER_STEP] } : {})} />}
      {issuesOpen && trackerLinks && (
        <IssuePicker
          projectId={issueProject}
          repoId={targetRepoRef}
          projectName={currentProject?.name ?? null}
          repoName={targetLabel}
          onPick={(ref, issue) => { setProblem((p) => withIssue(p, ref, issue.title)); setIssuesOpen(false); }}
          onClose={() => setIssuesOpen(false)}
        />
      )}
      <LaunchPreview model={launchPreview} powerWords={shown.selector === 'power' ? shown.gateWords : null} />
      <LinkedIssuesLine preview={linkedPreview} exclude={linkedExclude} onToggle={(ref, out) => setLinkedExclude((xs) => out ? [...xs.filter((x) => x !== ref), ref] : xs.filter((x) => x !== ref))}
        // The preview reads the problem AND the operator guidance (launchProblem): a pick qualifies the ref in both.
        {...(trackerLinks ? { onQualify: (ref: string, qualified: string) => { setProblem((p) => qualifyRef(p, ref, qualified)); setLaunchSteer((g) => qualifyRef(g, ref, qualified)); } } : {})} />

      {showNewProject && (
        <NewProjectModal
          navigate={navigate ?? ((): void => undefined)}
          onClose={() => setShowNewProject(false)}
        />
      )}

      {/* F-A45-006: the daemon SAYS a council would not seat these — its reason, the rail's words. */}
      {noSeatReason !== null && (
        <p
          data-testid="launch-no-seat"
          role="alert"
          className="text-xs rounded-xl px-4 py-2"
          style={{ background: 'var(--status-fail-dim)', border: '1px solid var(--status-fail)', color: 'var(--status-fail)', margin: 0 }}
        >
          Send is off: no selected helper can take this run — {noSeatReason}. Sign a helper in on the Helpers page or pick another
          helper, then send.
        </p>
      )}
      {planNote !== null && problem.trim() !== '' && (
        <p
          data-testid="launch-plan-note"
          role="status"
          className="text-xs rounded-xl px-4 py-2"
          style={{ background: 'var(--surface-rail)', border: '1px solid var(--status-gate)', color: 'var(--ink-high)', margin: 0 }}
        >
          {planNote}
        </p>
      )}
      {noSeatReason === null && ineligibleSelected.length > 0 && (
        <div
          data-testid="ineligible-warning"
          className="flex items-center gap-2 text-xs rounded-xl px-4 py-2"
          style={{
            background: 'var(--status-gate-dim)',
            border: '1px solid var(--status-gate-dim)',
            color: 'var(--status-gate)',
          }}
        >
          <span className="flex-1">
            {/* studio#1312: `ineligible` is a seat the daemon gives no work (both roles off, `seatRoles`); a work-only
                helper is not here. */}
            ⚠ {ineligibleSelected.map((x) => `${seatLabel(x.seat)}: ${x.standing.detail}`).join(' · ')} — Studio’s service
            leaves {ineligibleSelected.length === 1 ? 'it' : 'them'} out; the other helpers carry the run.
          </span>
        </div>
      )}

      {/* Seat sign-in warning — selected seats the roster reads as signed out (the rail's fold; a
          `not_required` seat never lands here) */}
      {unsignedSelected.length > 0 && (
        <div
          data-testid="signin-warning"
          className="flex items-center gap-2 text-xs rounded-xl px-4 py-2"
          // A warning, not a failure: the run still launches (and falls back), so it speaks warn-orange.
          style={{
            background: 'var(--status-warn-dim)',
            border: '1px solid color-mix(in oklab, var(--status-warn) 30%, transparent)',
            color: 'var(--status-warn)',
          }}
        >
          <span className="flex-1">
            ⚠ {unsignedSelected.map(seatLabel).join(', ')}{' '}
            {unsignedSelected.length === 1 ? "isn't" : "aren't"} signed in — runs routed there
            will fall back or fail.
          </span>
          {/* DES-seats-page §2.2: the warning links to the agent's fix on the Agents page. */}
          <button
            type="button"
            data-testid="signin-warning-fix"
            onClick={() => navigate?.(unsignedSelected.length === 1 ? agentFixPath(unsignedSelected[0]!.key) : AGENTS_PATH)}
            className="wk-btn wk-btn--sm shrink-0"
            style={{ color: 'var(--status-warn)', borderColor: 'color-mix(in oklab, var(--status-warn) 40%, transparent)' }}
          >
            How to sign in
          </button>
        </div>
      )}

      {/* wicked-core#850 EX-01: one seat means the creator's seat is the only reviewer — a review step
          stops and asks for a second seat unless the launch opts into reduced assurance, said first.
          (wicked-core#1843 P3) Only a launch that takes no stand-ins offers it; crew asks any other the
          stand-in question. */}
      {offerReducedTick && ((daemonReduced === true && selectedClis.size === 1) || reducedAssurance) && (
        <ReducedAssuranceOptIn checked={reducedAssurance} onChange={setReducedAssurance} />
      )}

      {/* QE-IN-APP-WORKFLOWS: a workflow that changes the application waits for a QE acceptance PASS
          before it delivers; the operator may skip it (with a reason) or force it, said first. */}
      {offerQe && qeOff && <QeOffNote force={forceQe} onForce={setForceQe} />}
      {offerQe && !qeOff && (
        <QeAcceptanceOptions
          skip={skipQe} reason={skipQeReason} force={forceQe}
          onSkip={setSkipQe} onReason={setSkipQeReason} onForce={setForceQe}
        />
      )}

      {/* ── Preflight warn-and-block (§7.8, EC43) — a code intent with no repo
          fired zero POST /runs to get here; the override is the only way past
          without attaching. ── */}
      {preflightBlocked && noRepoAttached && (
        <div
          data-testid="preflight-block"
          className="flex items-center gap-2 text-xs rounded-xl px-4 py-2"
          style={{
            background: 'var(--status-gate-dim)',
            border: '1px solid var(--status-gate-dim)',
            color: 'var(--status-gate)',
          }}
        >
          <span className="flex-1">
            ⚠ No repository attached — the run cannot produce reviewable work.
            Attach one, or launch anyway.
          </span>
          <button
            type="button"
            data-testid="preflight-attach"
            onClick={() => setPopoverOpen(true)}
            className="wk-btn wk-btn--primary wk-btn--sm shrink-0"
          >
            Attach a repo
          </button>
          <button
            type="button"
            data-testid="preflight-override"
            onClick={() => void submit(true)}
            className="rounded-lg px-3 py-1 font-semibold text-xs shrink-0"
            style={{
              background: 'var(--surface-raised)',
              color: 'var(--ink-muted)',
              border: '1px solid var(--ink-dim)',
            }}
          >
            Launch anyway
          </button>
        </div>
      )}

      {/* ── The per-launch delivery toggle (crew#393) — "Open a PR when done" on a
          GitHub origin, "Push the branch when done" on a local or other-host origin,
          a neutral "Deliver when done…" with no origin remote or before the origin is
          read (R3b, deliverToggleLabel).
          Rendered exactly where the wire key can go (repo-scoped build work);
          hidden for repo-less/freeform/system launches. Defaults to the
          persisted preference (ships ON); the override lasts one composer. ── */}
      {deliverToggleVisible && (
        <label
          data-testid="deliver-toggle-row"
          className="flex items-center gap-2 text-xs px-1 cursor-pointer select-none"
          style={{ color: 'var(--ink-muted)' }}
        >
          <input
            type="checkbox"
            data-testid="deliver-toggle"
            checked={deliverOn}
            onChange={(e) => setDeliverOverride(e.target.checked)}
            style={{ accentColor: 'var(--accent)' }}
          />
          {deliverToggleLabel}
        </label>
      )}

      {/* ── Delivery verdict (studio#123) — visible text, never a tooltip: the
          operator reads whether a PR is coming, or which guard stopped it,
          before sending. `--ink-muted` when the state was CHOSEN (on/off — a
          statement of fact), `--status-gate` when a guard withheld it
          (something to act on) — the composer's own warn dress, one notch
          below the fail red. ── */}
      {deliverNotice !== null && (
        <p
          data-testid="deliver-notice"
          data-deliver-state={deliverNotice.state}
          data-deliver-repo={targetRepoRef ?? ''}
          data-deliver-origin={deliverNotice.state === 'on' ? (deliverTargetView?.origin ?? 'unknown') : ''}
          data-deliver-gate={deliverNotice.state === 'on' ? shown.deliverGateWord : ''}
          className="text-xs px-1"
          style={{
            color:
              deliverNotice.state === 'on' || deliverNotice.state === 'off' || deliverNotice.state === 'not-delivered'
                ? 'var(--ink-muted)'
                : 'var(--status-gate)',
          }}
        >
          {deliverNotice.text}
        </p>
      )}

      {/* ── Target repo (F-028) — build-kind work with several repos attached
          must be TOLD which one it works in: a required single-select with no
          default. The chips stay as context; an explicit popover tick already
          resolves it (and shows here); the choice here outranks the tick. ── */}
      {launchKind === 'build' && attachedRefs.length > 1 && (
        <div
          data-testid="launch-target-row"
          className="flex items-center gap-2 flex-wrap text-xs px-1"
          style={{ color: 'var(--ink-muted)' }}
        >
          <span
            className="wk-field-label"
          style={{ margin: 0 }}
          >
            Target repo
          </span>
          <select
            data-testid="launch-target-repo"
            data-target-state={target.kind}
            aria-label="Target repo"
            aria-invalid={targetRequired}
            required
            title="The one repository this run works in — its worktree, its branch and its PR all land here"
            className="wk-field wk-composer-form-select"
            style={targetRequired ? { borderColor: 'var(--status-gate)' } : undefined}
            value={targetRepoRef ?? ''}
            onChange={(e) => setTargetChoice(e.target.value === '' ? null : e.target.value)}
          >
            <option value="">choose the target repo…</option>
            {attachedRefs.map((rid) => {
              const found = repos.find((r) => r.id === rid);
              return (
                <option key={rid} value={rid}>
                  {found?.name ?? rid}
                </option>
              );
            })}
          </select>
          {targetRequired && (
            <span data-testid="launch-target-reason" style={{ color: 'var(--status-gate)' }}>
              Required — {attachedRefs.length} repos are attached and a build run works in exactly one.
            </span>
          )}
        </div>
      )}

      {/* ── Confirmation step (F-028) — WHAT is about to launch, WHERE, and
          under which gate, together, read before Send: the workflow, the target
          repo the run works in (and opens its PR on), and the gate posture the
          body will carry. Rendered for build-kind work (the launches that
          dispatch workers into a repo); `data-*` mirror the wire body. ── */}
      {launchKind === 'build' && (
        <p
          data-testid="launch-confirm"
          data-workflow={selection.composing ? '' : launchWorkflow}
          data-plan={selection.plan === null ? '' : selection.plan.steps.map((st) => st.id ?? st.catalog).join(' ')}
          data-target={targetRepoRef ?? ''}
          data-gate={shown.gateWords}
          className="text-xs px-1"
          style={{ color: 'var(--ink-muted)' }}
        >
          {/* F-089 / F-E2E-035: ONE predicate — the same `canSubmit` that disables Send — so the
              line and the button can never disagree ("Send enabled but Not ready to send"). */}
          {readyLead(canSubmit, noSeatReason)}
          <span data-testid="launch-confirm-workflow" style={{ color: 'var(--ink-high)' }}>
            {selection.plan === null
              ? launchWorkflow
              : `plan: ${selection.plan.steps.map((st) => st.id ?? st.catalog).join(' → ')}`}
          </span>
          {' on '}
          <span data-testid="launch-confirm-target" style={{ color: targetLabel === null ? 'var(--status-gate)' : 'var(--ink-high)' }}>
            {targetLabel ?? (target.kind === 'ambiguous' ? 'no target repo chosen' : 'no repository')}
          </span>
          {' · gate: '}
          <span data-testid="launch-confirm-gate" style={{ color: 'var(--ink-high)' }}>{shown.gateWords}</span>
          {shown.unchecked !== null && (
            <span data-testid="launch-confirm-phased" style={{ color: 'var(--status-gate)' }}>
              {shown.unchecked === 'failed' ? " · runs phased (couldn't check power mode)" : ' · runs phased'}
            </span>
          )}
          {/* F-E2E-030: the deliver gate is part of what is being sent — read it here too. */}
          {shown.delivers && (
            <>
              {' · deliver: '}
              <span
                data-testid="launch-confirm-deliver"
                data-deliver-gate={shown.deliverGateWord}
                style={{ color: shown.deliverGateWord === 'human' ? 'var(--ink-high)' : 'var(--status-gate)' }}
              >
                {shown.deliverGateWord === 'unsupported'
                  ? 'no gate on this daemon (upgrade crew to 0.7.33+)'
                  : shown.deliverGateWord === 'auto'
                    ? autoDeliverWords(autoDelivery)
                    : 'after you approve the deliver gate'}
              </span>
            </>
          )}
        </p>
      )}

      {/* studio#275: the discipline (base) skill every agent unit of this launch is told to follow —
          on every launch kind, read off `GET /health.baseSkill`; nothing on a daemon without it. */}
      {/* UI contract §1.5: the skill's name and generation are internals — they sit in Technical
          details; a MISSING skill is said in plain words, because it changes what a launch does. */}
      {describeBaseSkill(baseSkill) !== null && (
        <div data-testid="launch-base-skill-row" className="text-xs px-1" style={{ color: 'var(--ink-muted)' }}>
          {baseSkill?.present !== true && (
            <p data-testid="launch-base-skill-warning" style={{ color: 'var(--status-gate)', margin: '0 0 4px' }}>
              {/refused/.test(describeBaseSkill(baseSkill) ?? '')
                ? 'Launches will be refused: the skill every helper is told to follow is not published.'
                : 'The skill every helper is told to follow is not published; runs go ahead without it.'}
            </p>
          )}
          <TechDetails
            summary="Technical details"
            text={describeBaseSkill(baseSkill) ?? ''}
            data-testid="launch-base-skill"
          />
        </div>
      )}

      {/* ── Guidance steer field (DES-UX-002 §3.3, slice BC) — rendered only
             when the chronicle deposited a prefill; `--surface-raised` with the
             `--accent-subtle` left border (operator-authored content, §3.4). ── */}
      {steerSeed !== null && (
        <div
          style={{
            background: 'var(--surface-raised)',
            borderLeft: '3px solid var(--accent-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '8px 12px',
          }}
        >
          <p style={{ margin: '0 0 4px', fontSize: 'var(--text-2xs)', color: 'var(--ink-muted)', fontFamily: 'var(--font-sans)' }}>
            Guidance for this run — sent with the launch prompt as an “Operator guidance” paragraph. Edit or clear it before sending.
          </p>
          <textarea
            data-testid="steer-prefill"
            className="w-full resize-none outline-none border-0 bg-transparent leading-5"
            style={{ color: 'var(--ink-high)', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)' }}
            value={launchSteer}
            onChange={(e) => setLaunchSteer(e.target.value)}
            rows={2}
          />
        </div>
      )}

      {/* ── Main input bubble ────────────────────────────────────────────── */}
      <div
        className="wk-launch-bubble relative flex items-end gap-2 rounded-2xl px-4 py-3 transition-all"
        style={{ background: 'var(--surface-card)', border: '1px solid var(--surface-raised)' }}
      >
        {launchMenuOpen && (
          <SlashMenu
            menuKey="launch"
            trigger="/"
            startCommands
            catalogState={menuCatalogState}
            anyWorkflows={anyMenuWorkflows}
            wf={menuRows}
            active={menuActive}
            head="Name the workflow this runs"
            ariaLabel="Name the workflow this runs"
            onPickWorkflow={pickLaunchWorkflow}
          />
        )}
        {/* + button with floating popover — both share the anchor ref */}
        <div className="relative shrink-0" ref={popoverAnchorRef}>
          {/* Floating popover, opens upward */}
          {popoverOpen && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 10px)',
                left: 0,
                zIndex: 50,
              }}
            >
              <ContextPopover
                roster={userSeats(roster)}
                selectedClis={selectedClis}
                onToggleCli={toggleCli}
                confirmMode={confirmMode}
                onConfirmModeChange={setConfirmMode}
                beforeOrd={beforeOrd}
                onBeforeOrdChange={setBeforeOrd}
                powerNote={shown.selector === 'power' ? `Power mode: ${shown.gateWords}. Turn Power mode off to set a step gate.` : null}
                entityMode={entityMode}
                onEntityModeChange={setEntityMode}
                repos={repos}
                repoRefs={repoRefs}
                onRepoRefsChange={onPopoverRepoRefs}
              />
            </div>
          )}

          {/* + trigger button */}
          <button
            type="button"
            aria-label="Open launch options"
            aria-expanded={popoverOpen}
            aria-haspopup="dialog"
            onClick={() => setPopoverOpen((v) => !v)}
            className="wk-composer-form-plus w-7 h-7 rounded-full flex items-center justify-center text-base font-light transition-all"
            style={
              popoverOpen
                ? {
                    background: 'var(--accent-subtle)',
                    color: 'var(--accent)',
                    border: '1px solid var(--accent-dim)',
                  }
                : {
                    background: 'var(--surface-raised)',
                    color: 'var(--ink-dim)',
                    border: '1px solid var(--surface-raised)',
                  }
            }
          >
            +
          </button>
        </div>

        {/* Problem textarea */}
        <textarea
          ref={textareaRef}
          data-testid="launch-problem"
          data-type-target="page"
          className="wk-launch-problem flex-1 resize-none text-base outline-none border-0 bg-transparent leading-6"
          style={{ minHeight: '28px', color: 'var(--ink-high)', fontFamily: 'inherit' }}
          placeholder="What do you need built?"
          aria-expanded={launchMenuOpen}
          aria-controls={launchMenuOpen ? 'composer-menu-list-launch' : undefined}
          aria-activedescendant={launchMenuOpen && menuRows.length > 0 ? `composer-menu-option-launch-${menuActive}` : undefined}
          value={problem}
          onChange={(e) => {
            setProblem(e.target.value);
            const caretNow = e.target.selectionStart ?? e.target.value.length;
            setProblemCaret(caretNow);
            setMenuCursor(0); setMenuCursorKey(null);
            // An Escape closes THIS leading token's menu; once the token is gone, a new `/` opens it again.
            if (menuToken(e.target.value, caretNow)?.start !== 0) setMenuClosedAt(null);
          }}
          onSelect={(e) => setProblemCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (launchMenuOpen && startToken !== null) {
              const n = menuRows.length;
              if (n > 0 && e.key === 'ArrowDown') { e.preventDefault(); moveMenuCursor((menuActive + 1) % n); return; }
              if (n > 0 && e.key === 'ArrowUp') { e.preventDefault(); moveMenuCursor((menuActive - 1 + n) % n); return; }
              if (n > 0 && ((e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) || e.key === 'Tab')) {
                e.preventDefault();
                const row = menuRows[menuActive];
                if (row !== undefined) pickLaunchWorkflow(row);
                return;
              }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenuClosedAt(startToken.start); return; }
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
          disabled={submitting}
          rows={1}
        />

        <VoiceMicButton focus={runId ?? null} />
        {/* Send button */}
        <button
          type="button"
          data-testid="launch-submit"
          onClick={() => void submit()}
          disabled={!canSubmit}
          {...(noSeatReason !== null ? { title: `No selected seat can take this run — ${noSeatReason}` } : {})}
          aria-label="Send"
          className="wk-btn wk-btn--primary wk-btn--lg shrink-0"
        >
          {submitting ? `Starting… ${elapsedSecs}s` : 'Send'}
        </button>
      </div>

      {/* Active option pills */}
      {activePills.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1">
          {activePills.map((pill, i) => (
            <ActivePill key={i} label={pill.label} onClear={pill.onClear} {...(pill.title ? { title: pill.title } : {})} {...(pill.attrs ? { attrs: pill.attrs } : {})} />
          ))}
        </div>
      )}

      {/* studio#404: the run is on the daemon while its POST is still outstanding — offer it. */}
      {submitting && startedRunId !== null && (
        <p className="text-xs px-1 flex items-center gap-2" data-testid="launch-started" style={{ color: 'var(--ink-muted)' }}>
          Your run started — the daemon is still answering the launch.
          <button
            type="button"
            data-testid="launch-started-open"
            onClick={() => openStartedRun(startedRunId)}
            className="wk-btn wk-btn--secondary wk-btn--sm"
          >
            Open it
          </button>
        </p>
      )}

      {/* studio#275: the 422 `base_skill_refused` card — what was refused, and the fix. */}
      {baseSkillRefusal !== null && (
        <div
          data-testid="launch-base-skill-refused"
          className="text-xs px-2 py-1.5 rounded"
          style={{ border: '1px solid var(--status-fail)', color: 'var(--ink-high)' }}
        >
          <p style={{ color: 'var(--status-fail)', margin: 0 }}>
            Launch refused — the discipline skill{baseSkillRefusal.baseSkill !== null ? ` ${baseSkillRefusal.baseSkill.name}` : ''} is not in the published skills.
          </p>
          <p className="font-mono" style={{ margin: '2px 0 0' }}>{baseSkillRefusal.error}</p>
          {baseSkillRefusal.remedy !== '' && (
            <p data-testid="launch-base-skill-remedy" style={{ margin: '2px 0 0', color: 'var(--ink-muted)' }}>
              Fix: {baseSkillRefusal.remedy}
            </p>
          )}
        </div>
      )}

      {/* A launch refused because QE acceptance is required: why, and the way to the setting. */}
      {qeRefusal !== null && (
        <QeRefusalWarning kind="launch" refusalKey={qeRefusal.key} detail={qeRefusal.detail} forced={qeRefusal.forced} navigate={navigate} testId="launch-qe-refused" />
      )}

      {standIn !== null && (standIn.sent === helperKeys(selectedClis) || standInBusy !== null) && (
        <StandInChoice refusal={standIn.refusal} name={helperNamer(roster)} busy={standInBusy} error={standInError} testId="launch-standin"
          signedInNow={userSeats(roster).filter((s) => seatJoinStanding(s).state === 'ready').map((s) => s.key)}
          onChoose={(id) => { void chooseStandIn(id); }} />
      )}
      {/* The helpers changed after the refusal: its words no longer hold, but a choice's failure is still said (codex delta 2). */}
      {standIn !== null && standIn.sent !== helperKeys(selectedClis) && standInBusy === null && standInError !== null && standInError.trim() !== '' && (
        <p role="alert" className="wk-standin-choice-text wk-standin-choice-error" data-testid="launch-standin-error">{standInError}</p>
      )}

      {/* Error message */}
      {error && (
        <p
          className="text-xs px-1"
          style={{ color: 'var(--status-fail)', whiteSpace: 'pre-line' }}
          data-testid="launch-error"
        >
          {error}
        </p>
      )}

      {/* Planning latency hint */}
      {submitting && elapsedSecs >= 5 && (
        <p className="text-xs text-center font-mono" style={{ color: 'var(--ink-dim)' }}>
          Creating run… council distribution happens off-thread once launched.
        </p>
      )}
    </div>
  );
}
