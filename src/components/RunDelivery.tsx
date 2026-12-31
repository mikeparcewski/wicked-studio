import { CodebaseDownload, DeliverCredentialsNotice } from './session/CodebaseDownload.js';
import { intentOf } from '../board/problemIntent.js';
import { TechDetails } from './ui/TechDetails.js';
import { useEffect, useMemo } from 'react';
import type { CoreEvent, SessionView } from '../api/types.js';
import { useDeliveryStore } from '../store/delivery.js';
import { useRunEventStore } from '../store/events.js';
import { usePostHocDeliverStore } from '../store/postHocDeliver.js';
import { setRetryPrefill } from '../store/retryPrefill.js';
import { useIsSystemWorkflow } from '../store/workflowCache.js';
import { DeliverLift } from './DeliverLift.js';
import { deliveryAssuranceOf, deliveryReceiptOf } from '../board/assuranceModel.js';
import { AssuranceReceipt, DeliveryAssuranceLines } from './session/AssuranceReceipt.js';
import { jobReview } from '../board/reviewResult.js';
import { actionJobTitle, TrackerActions } from './trackers/TrackerActions.js';
import { RunDataUse } from './session/RunDataUse.js';
import { PrRedeliver } from './RunRedeliver.js';
import { DeliveryHold } from './DeliveryHold.js';
import { deliverLift, textCarriesFailure } from './deliverLiftModel.js';
import { QeRefusalWarning } from './QeRefusalWarning.js';
import {
  DELIVERY_COLOR,
  DELIVERY_LABEL,
  canDeliver,
  deliveryOf,
  prNumberOf,
  resolveDelivery,
  runClassLicensed,
  type DeliveryClaim,
} from './delivery.js';
import { useDisplayPath, useDisplayText } from '../hooks/useHomePath.js';
import { passedUnlessUnsaved } from '../board/unsavedRun.js';

const EMPTY_EVENTS: CoreEvent[] = [];

/**
 * The revise seed's context (#301, #310 R8): the LAST `gateEvaluated` that said something — its
 * `evaluatorVerdict` (api-types 0.38.0), else its `denial.reason`. A frame that carries neither (a
 * delivered run's last frame is the deliver gate's clean evaluation) is skipped, not the end of
 * the search. `null` when no evaluation in the log said anything.
 */
export function reviseContextOf(events: readonly CoreEvent[]): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]!;
    if (ev.type !== 'gateEvaluated') continue;
    const raw = ev as Record<string, unknown>;
    const evaluatorVerdict = raw['evaluatorVerdict'];
    if (typeof evaluatorVerdict === 'string' && evaluatorVerdict.trim()) return evaluatorVerdict.trim();
    const denial = raw['denial'];
    if (typeof denial === 'object' && denial !== null) {
      const dr = (denial as Record<string, unknown>)['reason'];
      if (typeof dr === 'string' && dr.trim()) return dr.trim();
    }
  }
  return null;
}

/**
 * The Delivery views (wicked-studio#122, slice DA) — what a run PRODUCED, in the
 * three places an operator looks for it. Every one of them goes through
 * {@link deliveryOf} and then {@link resolveDelivery}, so none of them can
 * disagree, and only the rail body ever fetches (once, for a run whose phase
 * completed and whose url the wire does not already carry).
 *
 * Copy rules, both load-bearing:
 *  - **"A PR is open" needs a url in hand.** `status === 'done'` buys the
 *    phase-only wording ("deliver ran") and nothing more; the PR claim, the
 *    accent and the link arrive together with the url or not at all.
 *  - The deliver phase opens a PR and STOPS. Nothing here says "shipped" and
 *    nothing says "merged" — merge stays human.
 *
 * wicked-core#431 (api-types 0.33.0): the rail body ALSO renders the deliver lift's story off the
 * run's already-hydrated event log ({@link DeliverLift} — what the engine did to the work before
 * letting the phase push, the re-verify on the tree that would ship, the engine's refusal verbatim).
 * Still zero requests: the event store is what the run page hydrated. The badge and the chips stay
 * DTO-only.
 */

interface Props {
  view: SessionView;
  /** Navigate to the build composer (opens the standard launch form, prefilled). */
  navigate?: (path: string) => void;
}

/**
 * How a pushed branch's remote reads on the card (N1). A URL or an scp-like `host:path` keeps its
 * HOST visible — that is what tells the operator which forge holds the branch (Copilot on #397); only
 * a filesystem path is compacted to its tail. The full value is always the title.
 */
function isHostedRemote(remote: string): boolean {
  const hosted = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]/.test(remote) && !/^file:/i.test(remote);
  const scp = /^(?:[^@/\\]+@)?[A-Za-z0-9._-]+:/.test(remote) && !/^[A-Za-z]:[\\/]/.test(remote);
  return hosted || scp;
}

/** The PR number of a PR URL (GitHub `/pull/123`, Azure DevOps `/pullrequest/123`, GitLab `/-/merge_requests/123`). `null` if not one. */
const prNumberFromUrl = prNumberOf;

/**
 * The rail header's claim badge — the at-a-glance signal the operator decision
 * bought back when the pinned band was reverted (revised EC54): Delivery is the
 * last accordion, so its body costs a click, but its state is legible on the
 * header without one. Same shape as the Files count badge it sits beside.
 *
 * It reads the SAME resolved truth its body renders, store included (D1). The
 * first cut derived from `deliveryOf(view)` alone and ignored the store, so with
 * the section open on run 665a9aeb the header said "PR open" in `--accent` while
 * the body directly beneath it said no PR link was recorded. A badge that can
 * contradict its own body is worse than no badge.
 *
 * `'none'` renders nothing: a run with no deliver phase has no state worth a
 * chip, and silence beats an "unknown" badge.
 */
export function DeliveryBadge({ view }: Props): React.ReactElement | null {
  const fetched = useDeliveryStore((s) => s.byRun[view.session.id]);
  // The post-hoc deliver result (crew#393) feeds the SAME resolution the body
  // reads, so clicking Deliver in the body flips this badge in the same paint —
  // a header that lags its own body is the D1 bug again.
  const postHoc = usePostHocDeliverStore((s) => s.byRun[view.session.id]);
  const readUrl = postHoc?.phase === 'delivered' ? postHoc.prUrl : (fetched?.url ?? null);
  const { claim } = resolveDelivery(deliveryOf(view), readUrl);
  if (claim === 'none') return null;
  return (
    <span
      data-testid="run-delivery-badge"
      data-state={claim}
      className="text-xs font-mono px-1 py-0.5 rounded"
      style={{ background: 'var(--surface-raised)', color: DELIVERY_COLOR[claim] }}
    >
      {DELIVERY_LABEL[claim]}
    </span>
  );
}

/**
 * The list-row chip (project dashboard rows, build run rows). Pure DTO — a list
 * surface fires ZERO requests and reads no store, so the only url it can ever
 * hold is the wire-carried `session.delivery.url` (CREW-UX-8 / crew#321). Until
 * that field ships, every chip on every list is the phase-only word; it never
 * says "PR open" on the strength of `done` alone.
 *
 * The chip stays a `<span>` even when a url IS in hand, because both callers
 * render the row as an `<a>` and a nested anchor is invalid HTML. The link lives
 * in the rail body, which is where the operator went to get it.
 *
 * Rendered only for a RESOLVED delivery fact. `'none'` is silence (EC57), and so
 * is `'in-flight'`: the row already carries the run's status pill, and a
 * cancelled run's deliver unit stays `pending` forever — a second motion word
 * there would claim progress that stopped.
 *
 * D2: it gates on {@link canDeliver} — the same predicate the rail's
 * section and the census gate on, so a row can never chip a run whose Delivery
 * section studio itself withholds. The objection to this was cost — that a
 * per-row `is_system` read would break the O(1) request budget — and it is
 * false: `useIsSystemWorkflow` reads MODULE state behind at most one
 * `GET /workflows` per session, so 120 rows fire one request between them and
 * ZERO per row (pinned in `tests/delivery.workflowBudget.test.tsx`). Today the
 * gate is also implied — every chipped claim has a deliver unit, which
 * `canDeliver` licenses outright — and that is precisely why it is written down:
 * an implied invariant is one a later edit to either side silently breaks.
 */
export function DeliveryChip({ view }: Props): React.ReactElement | null {
  const isSystemWorkflow = useIsSystemWorkflow();
  // The gate runs before anything is derived (Copilot on #125): the comment said "FIRST" while
  // `claim` was resolved above it. Harmless as written — the gate still governed the return —
  // but a doc that misdescribes evaluation order is what a later edit trusts.
  if (!canDeliver(view, isSystemWorkflow)) return null;
  const { claim } = resolveDelivery(deliveryOf(view));
  if (claim === 'none' || claim === 'in-flight') return null;
  return (
    <span
      data-testid="run-delivery-chip"
      data-state={claim}
      style={{
        flexShrink: 0,
        fontSize: 'var(--text-2xs)',
        fontFamily: 'var(--font-mono)',
        color: DELIVERY_COLOR[claim],
      }}
    >
      {DELIVERY_LABEL[claim]}
    </span>
  );
}

/**
 * The rail body's one-line lead, per claim.
 *
 * EXPORTED so the same structural guard that pins {@link DELIVERY_LABEL} can be
 * pointed at it: the badge word was tested and this sentence was not, so
 * `'delivered'` could be edited back to "PR open — merge stays human." — the
 * exact claim this slice was re-cut to remove — with the whole suite still
 * green. Only `'pr-open'` may assert an open PR.
 */
export const HEADLINE: Record<DeliveryClaim, string> = {
  'none':               'This run has no deliver phase.',
  // NOT "no PR exists yet", and NOT "is still running" (Copilot on #125, twice). The first
  // asserted a PR's non-existence; the SECOND asserted execution — and this module says in four
  // places that a cancelled run's deliver unit is `pending` FOREVER (10 of the live corpus's 12
  // `distributed` units sit in terminal sessions). `pending` means UNRESOLVED, never RUNNING.
  // The wording now matches the state's own definition and claims nothing further.
  //
  // The original note still holds: the deliver script pushes the branch, THEN runs
  // `gh pr create`, THEN echoes the url — a unit that is still `pending`/`distributed` can be at
  // any point in that sequence, so a PR may already be open. Asserting its non-existence is the
  // same unevidenced claim as asserting its existence, pointed the other way.
  'in-flight':          'The deliver phase has not resolved — what it produced is not recorded.',
  // The 665a9aeb wording. Approved is not the same as produced, and this line
  // is the whole difference said out loud.
  'delivered':          'The deliver phase ran and crew approved it. That alone is not a PR.',
  // The daemon's own verdict (crew#393): completed + repo-scoped + no RECORDED
  // PR + the worktree still on disk. Loud by design — this is the run 83052f0b
  // failure mode, reviewable work that was invisible. "No PR is on record" is
  // the exact wire-evidenced claim (the daemon checked its own delivery index),
  // deliberately not "no PR exists" — an ungoverned worker may have opened one
  // crew never saw (crew#391), and this module never claims past its evidence.
  'stranded':           'Stranded — this run finished, but its work is sitting uncommitted in its worktree. No PR is on record.',
  // N1: a successful push-only delivery (a non-GitHub origin). It used to read 'stranded' — the
  // line above, plus a "Deliver — open a PR" button that cannot succeed. Neither is true of it.
  'pushed':             'Delivered as a pushed branch — no pull request was opened, because the origin is not a GitHub host gh can resolve.',
  'pr-open':            'PR open — merge stays human.',
  'nothing-to-deliver': 'Delivered nothing. Crew refused the push:',
  'failed':             'Delivery failed. Crew recorded:',
};

/**
 * The Delivery accordion body. Claims, and what each one costs:
 *
 *  - `pr-open` — the PR as a real external anchor. The url comes free from
 *    `session.delivery` when the daemon carries it (crew#321); otherwise it is
 *    what the one transcript read below recovered.
 *  - `delivered` — the phase completed and no url is in hand. ONE
 *    `GET /runs/:id/units/:unitKey/output`, fired here and only here, gated on
 *    the operator opening this section. If the read comes back without a url the
 *    body says so plainly and the headline never upgrades — the 665a9aeb case,
 *    which is a `done` unit with a `null` denial_reason and a transcript holding
 *    one `/pull/new/` form and no numbered PR (EC59).
 *  - `nothing-to-deliver` / `failed` — `denial_reason` VERBATIM. Zero fetches: a
 *    rejected unit has no stored transcript by design, and re-wording a gate's
 *    own message is how a surface starts lying.
 *  - `none` — positively-classified deliverable runs only (`canDeliver` gates
 *    the rest out, defs in hand): names the worktree the work is sitting in and
 *    the launch option that would deliver it.
 *
 * ── THE COLD-CACHE INVARIANT (D-1) ───────────────────────────────────────────
 * **Nothing studio cannot prove is deliverable gets a "no deliver phase"
 * sentence or a "launch with deliver: pr" remedy — the loading window, and the
 * permanently-unclassifiable run, included.**
 *
 * The first cut suppressed the REMEDY LINE and kept the section, on the argument
 * that the rest of the body is derived from the run's own units and is true
 * whatever composed them. That argument holds for every claim EXCEPT `'none'`,
 * which is not a fact about units at all — it is a claim about a classification
 * studio may not have. And that is the case the live corpus is made of: 86 of
 * 129 runs carry a materialised `wf-<runId>` id that `GET /workflows` never
 * serves, so the lookup answers `undefined` for them forever, not just for a
 * paint. Thirty interactive document threads therefore rendered a Delivery
 * section whose entire body read "This run has no deliver phase."
 *
 * So the CLAIM is gated on `is_system === false` — a def in hand. `undefined` is
 * not a licence. Erring toward saying less: withholding costs the operator a
 * sentence they can get from the composer; printing it wrongly tells them a run
 * failed to do something it was never asked to do.
 *
 * ── AND THE FACT IS NOT (studio#126) ─────────────────────────────────────────
 * The first cut of that gate took the WORKTREE PATH down with the sentence,
 * because `canDeliver` withheld the whole section. But `session.workdir` is a
 * DTO fact, not a classification: it is true whatever composed the run and needs
 * no `GET /workflows` answer to know. For 24 live runs the effect was a section
 * that popped in a tick after every navigation, and vanished outright whenever
 * the workflow fetch failed — a daemon hiccup removing a surface that does not
 * depend on the daemon's workflow list.
 *
 * The two halves are now one rule split at the right seam:
 *
 *  - a run WITH a deliver phase keeps its section unconditionally — 5c5e08b7's
 *    own workflow id is materialised, and gating that arm would hide a real PR;
 *  - a run WITHOUT one keeps its section, and its worktree line, whenever
 *    `workdir` is known (`hasDeliverySection`);
 *  - the "no deliver phase" SENTENCE and the `deliver: pr` remedy appear only
 *    once a def in hand says the workflow is ordinary.
 *
 * An `is_system` run WITHOUT a deliver phase still renders nothing at all, warm
 * or cold: `deliverKindOf` answers 'system' off the denylist without the
 * catalog. One WITH a deliver phase keeps its section like any other — the first
 * bullet is unconditional, because a unit that actually ran is evidence and the
 * classification does not get to overrule it (pinned by "so does an is_system
 * workflow that somehow ran one").
 *
 * The sentence licence is re-checked HERE as well as in the caller because this
 * component is exported and rendered directly by tests and by any future
 * surface: one rule, held on both sides of the seam, never a second rule.
 */
export function RunDelivery({ view, navigate }: Props): React.ReactElement {
  const runId = view.session.id;
  const fetched = useDeliveryStore((s) => s.byRun[runId]);
  // Post-hoc delivery (crew#393): the one write this card can make. Its answered
  // `prUrl` rides the SAME `readUrl` seam as the transcript read, so a stranded
  // run that just delivered resolves to the ordinary pr-open arm — one claim
  // path, never a parallel "just delivered" rendering that could drift from it.
  const postHoc = usePostHocDeliverStore((s) => s.byRun[runId]);
  const { state, claim, unitId, reason, href, pushed } = resolveDelivery(
    deliveryOf(view),
    postHoc?.phase === 'delivered' ? postHoc.prUrl : (fetched?.url ?? null),
  );

  // The ONE per-run fetch, and only when there may be something to point at: an
  // approved deliver phase whose url the daemon does not already carry. `unitKey`
  // is the deliver unit's FULL id — the output route's most-specific pass matches
  // `u.id === unitKey`, so an overlay-named phase needs no key guessing (EC61).
  // Keyed off `state`, not `claim`: once the read lands `claim` may flip to
  // `pr-open`, and gating on that would make the effect re-evaluate its own
  // result. `load` is idempotent per run either way.
  const unitKey = state === 'delivered' && href === null ? unitId : null;
  useEffect(() => {
    if (unitKey !== null) useDeliveryStore.getState().load(runId, unitKey);
  }, [runId, unitKey]);

  // studio#479: the worktree and a local push target under the home directory read `~/…` in the
  // default layer (hover included); "Show technical details" gives the full paths.
  const showPath = useDisplayPath();
  const showText = useDisplayText();
  const workdir = typeof view.session.workdir === 'string' ? showPath(view.session.workdir) : view.session.workdir;
  const pushedRemote = pushed !== undefined && pushed.remote !== null ? showPath(pushed.remote) : null;

  // The deliver lift (wicked-core#431 / F-3R2-013): the deliver unit's newest attempt, off the log.
  // Keyed on the deliver unit's ORD — `deliverLift` scopes to it, so a verify phase's floor is never
  // read as the deliver re-verify — and `null` without a deliver unit (the post-hoc path has none).
  const events = useRunEventStore((s) => s.byRun[runId]) ?? EMPTY_EVENTS;
  const deliverOrd = unitId === null ? null : (view.units.find((u) => u.id === unitId)?.ord ?? null);
  const lift = useMemo(() => (deliverOrd === null ? null : deliverLift(events, deliverOrd)), [events, deliverOrd]);
  // Revise prefill context (#301): the last gateEvaluated's evaluatorVerdict (api-types 0.38.0)
  // wins over denial.reason — appended after " — " in the seeded problem statement. The 0.7.38
  // daemon serves no PR-review-thread route, so the run's own event log is the only source.
  const reviseContext = useMemo(() => reviseContextOf(events), [events]);
  // core#850: the delivery's assurance receipt (the lift's own, else the gates' aggregate).
  // EX-03 / EX-04: crew's record of the delivery — the session's, else this browser's post-hoc answer
  // (a post-hoc hand-over that landed here is unverified even before the record refreshes).
  const postHocNow = usePostHocDeliverStore((s) => s.byRun[runId]);
  const recorded = useMemo(() => deliveryAssuranceOf(view, postHocNow?.phase === 'delivered' ? { raw: postHocNow.assurance, delivered: true } : undefined), [view, postHocNow]);
  const receipt = useMemo(() => deliveryReceiptOf(view, events, recorded), [view, events, recorded]);
  const unverified = recorded !== null && !recorded.verified;
  // A rejected deliver unit's `denial_reason` (rendered VERBATIM below) carries the engine's refusal
  // the lift view also holds as `failure` — FRAMED (`Worker FAILED on unit N: …`) and excerpted
  // differently from `stepFailed.detail` (actor.rs: 300/500 vs 150/250 head+tail) — so the lift block
  // omits its copy when every segment the detail kept is already in the reason (`textCarriesFailure`,
  // F-255-02/04). `reason` is `null` unless the claim is failed / nothing-to-deliver — exactly when it
  // renders — so the omission can never hide a refusal the card is not otherwise showing.
  const liftOmitsFailure = lift !== null && lift.failure !== null && textCarriesFailure(reason, lift.failure);

  // The licence — for the remedy line, and (in the caller) for the whole `'none'`
  // arm this body would otherwise open with "This run has no deliver phase":
  // `is_system === false`, a def IN HAND that carries no flag (the daemon omits
  // `is_system` on ordinary workflows). `undefined` — the defs have not loaded,
  // the fetch degraded, or the id is a materialised `wf-<runId>` that no catalog
  // will ever carry — is NOT a licence. See the cold-cache invariant above.
  const isSystemWorkflow = useIsSystemWorkflow();
  const remedyLicensed = runClassLicensed(view.session, isSystemWorkflow);

  function revise(context: string | null) {
    if (href === null || navigate === undefined) return;
    const prNum = prNumberFromUrl(href);
    if (prNum === null) return;
    const headRef = view.session.run_branch ?? '';
    // studio#1148: the intent alone, so text typed after the pre-fill comes before crew's blocks.
    const intent = intentOf(view.session.problem);
    const baseProblem = `Revise PR #${prNum} (${headRef}): ${intent}`;
    const reviseProblem = context ? `${baseProblem} — ${context}` : baseProblem;
    setRetryPrefill({
      retryOf: null,
      problem: reviseProblem,
      clis: view.session.clis,
      workflowId: view.session.workflow_id ?? null,
      repoRef: view.session.repo_ref ?? null,
      entityMode: view.session.entity_mode,
      projectId: typeof view.session.project_id === 'string' ? view.session.project_id : null,
      revisesPr: { number: prNum, title: intent, headRef },
    });
    navigate('/runs/new');
  }

  return (
    <div data-testid="run-delivery" data-state={claim} className="flex flex-col gap-1.5 text-xs">
      {/*
        * The `'none'` headline is a CLASSIFICATION claim ("this run has no deliver phase"), so it
        * needs the same `is_system === false` licence the remedy does. The rail already withholds
        * the whole section unlicensed, which is why this is unreachable today — but the invariant
        * lived only in the caller (Copilot on #125), and this component is exported. Enforcing it
        * here too means a future call site cannot reintroduce the claim by accident.
        *
        * Only the SENTENCE is gated, not the section: the worktree line below is a DTO fact
        * (`session.workdir`) that holds whatever produced the run, and withholding facts along
        * with claims is the separate bug tracked in #126.
        */}
      {(claim !== 'none' || remedyLicensed) && (
        <p style={{ color: claim === 'pr-open' ? 'var(--ink-muted)' : DELIVERY_COLOR[claim] }}>
          {HEADLINE[claim]}
        </p>
      )}

      {/* Crew's own sentence, from the engine's record of that delivery. */}
      {typeof (view.session as { sent_without_approval?: unknown }).sent_without_approval === 'string' && (
        <p data-testid="run-delivery-no-approval">{(view.session as { sent_without_approval?: string }).sent_without_approval}</p>
      )}

      {claim === 'pr-open' && href !== null && (
        <a
          data-testid="run-delivery-link"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono break-all transition-opacity hover:opacity-70"
          style={{ color: 'var(--accent)' }}
        >
          {href} <span aria-hidden>↗</span>
        </a>
      )}
      {claim === 'pr-open' && href !== null && view.session.status === 'completed' && (
        <PrRedeliver runId={runId} {...(navigate !== undefined && prNumberFromUrl(href) !== null ? { onRevise: revise } : {})} />
      )}
      {/* "Revise this PR" (#301): prefills the Build composer with `revisesPr` shape so the operator
       *  can launch a follow-on run that targets the same branch. The composer sends `revisesPr` only
       *  when `GET /health.capabilities.revisesPr === true` (ChatInput guards it) — the button here
       *  always appears once a PR url is in hand; the capability check lives at send time.
       *  `retryOf: null` — this is a revision, not a retry; lineage is carried by `revisesPr.number`. */}
      {claim === 'pr-open' && href !== null && navigate !== undefined && (() => {
        const prNum = prNumberFromUrl(href);
        if (prNum === null) return null;
        return (
          <button
            type="button"
            data-testid="run-revise-pr"
            data-pr={String(prNum)}
            onClick={() => revise(reviseContext)}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold font-mono transition-opacity hover:opacity-80"
            style={{ background: 'var(--surface-raised)', border: '1px solid var(--ink-dim)', color: 'var(--ink-muted)', alignSelf: 'flex-start' }}
          >
            Revise this PR
          </button>
        );
      })()}
      {claim === 'delivered' && fetched === undefined && unitId !== null && (
        <p className="font-mono" style={{ color: 'var(--ink-dim)' }}>
          reading the deliver phase transcript for the PR link…
        </p>
      )}
      {/* `unitId === null` = wire-delivered with NO deliver unit to read (the
        * post-hoc path on a run whose in-run phase never existed) — there is no
        * transcript to wait on, so the absence itself is the finding. */}
      {claim === 'delivered' && (fetched !== undefined || unitId === null) && (
        // The 665a9aeb case, said out loud: crew approved the phase and the
        // transcript carries no PR url (its overlay pushed an empty branch and
        // reported success — crew#317). `unavailable` is the daemon's OWN words
        // when it has any; otherwise the absence itself is the finding. Muted,
        // not `--status-fail`: an approved phase that produced no PR is a gap in
        // the EVIDENCE, not a run that failed.
        <p data-testid="run-delivery-nolink" className="font-mono" style={{ color: 'var(--ink-muted)' }}>
          {fetched?.unavailable ?? 'the deliver phase recorded no PR link — nothing can be pointed at'}
        </p>
      )}

      {/* The stranded arm (crew#393, issue #393's run 83052f0b): the loudest
        * state this card has. The wire itself said the reviewable work is
        * sitting uncommitted in the run's worktree, so the card names the
        * worktree AND carries the one-click remedy — POST /runs/:id/deliver,
        * the same hardened script the deliver phase runs (idempotent; merge
        * stays human). Success feeds `resolveDelivery` above and this whole arm
        * is REPLACED by the ordinary pr-open link; failure renders below,
        * denialCopy-style: studio's plain headline, then the daemon's own words
        * VERBATIM — never re-worded, never silent. */}
      {claim === 'stranded' && (
        <>
          {workdir !== undefined && workdir !== null && <WorkLocation workdir={workdir} />}
          <div>
            <button
              type="button"
              data-testid="run-deliver-button"
              onClick={() => usePostHocDeliverStore.getState().deliver(runId)}
              disabled={postHoc?.phase === 'delivering'}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold font-mono transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              {postHoc?.phase === 'delivering' ? 'Delivering…' : 'Deliver — open a PR'}
            </button>
          </div>
          {postHoc?.phase === 'error' && postHoc.qe === true && (
            <QeRefusalWarning kind="delivery" refusalKey={runId} detail={postHoc.detail ?? null} navigate={navigate} testId="run-deliver-qe-refused" />
          )}
          {postHoc?.phase === 'error' && postHoc.held !== undefined && <DeliveryHold held={postHoc.held} onApprove={(a) => usePostHocDeliverStore.getState().deliver(runId, a)} />}
          {postHoc?.phase === 'error' && postHoc.qe !== true && postHoc.held === undefined && (
            <div data-testid="run-deliver-error" className="flex flex-col gap-1">
              <p style={{ color: 'var(--status-fail)' }}>
                Delivery failed — the run is still stranded.
              </p>
              {/* ApiError.message is ALREADY the translated operator sentence
                * (EC33: "the daemon refused this — {the script's own words}"),
                * the detail carried WHOLE and verbatim — rendered as-is, per
                * the denialCopy convention: studio's headline, the engine's
                * words. */}
              <p
                className="font-mono break-words whitespace-pre-wrap"
                style={{ color: 'var(--status-fail)' }}
              >
                {showText(postHoc.error)}
              </p>
            </div>
          )}
        </>
      )}

      {/* N1: the branch is on the remote; nothing is left to lift, so no action is offered. */}
      {claim === 'pushed' && (
        <>
          {pushed !== undefined && (
            // studio 0.7.8: a hosted remote names its host; a filesystem remote is a path, so it is said
            // in words and the path is Technical details (never the line or its tooltip).
            pushedRemote !== null && !isHostedRemote(pushedRemote) ? (
              <div data-testid="run-delivery-pushed" style={{ color: 'var(--ink-muted)' }}>
                <p className="break-all"><span className="font-mono">{pushed.branch}</span> is on a remote on this machine</p>
                <TechDetails summary="Where it is" text={pushedRemote} />
              </div>
            ) : (
              <p
                data-testid="run-delivery-pushed"
                className="font-mono break-all"
                style={{ color: 'var(--ink-muted)' }}
                {...(pushedRemote !== null ? { title: pushedRemote } : {})}
              >
                {pushedRemote !== null
                  ? `${pushed.branch} is on ${pushedRemote}`
                  : `${pushed.branch} is on the origin`}
              </p>
            )
          )}
          <p className="font-mono" style={{ color: 'var(--ink-dim)' }}>
            if a forge serves that remote, open the pull/merge request there — merge stays yours
          </p>
        </>
      )}

      {(claim === 'nothing-to-deliver' || claim === 'failed') && (
        <>
          <p
            data-testid="run-delivery-reason"
            className="font-mono break-words whitespace-pre-wrap"
            style={{ color: 'var(--status-fail)' }}
          >
            {/* `reason` is already empty-normalized to `null` by the derivation,
                so `??` cannot paint a blank paragraph here. */}
            {reason !== null ? showText(reason) : 'crew recorded no reason'}
          </p>
          {workdir !== undefined && workdir !== null && <WorkLocation workdir={workdir} />}
        </>
      )}

      {claim === 'none' && ((workdir !== undefined && workdir !== null) || remedyLicensed) && (
        workdir !== undefined && workdir !== null
          ? <WorkLocation workdir={workdir} {...(remedyLicensed ? { next: 'launch with deliver: pr to open a PR from it' } : {})} />
          : <p style={{ color: 'var(--ink-dim)' }}>launch with deliver: pr to have the run open a PR from its worktree</p>
      )}

      {/* What the engine did before the push — and, when it refused, why (wicked-core#431). Last, so
        * a failed claim's "Crew recorded:" reads straight into the unit's own reason and the lift
        * card then explains it (the remedy included); absent entirely on a daemon that never sent a
        * deliver-ord frame. */}
      {/* EX-04: a post-hoc hand-over superseded the engine's lift — that story is an earlier attempt's. */}
      {lift !== null && recorded?.via !== 'post_hoc' && <DeliverLift view={lift} omitFailure={liftOmitsFailure} />}
      {receipt !== null && <AssuranceReceipt receipt={receipt} review={jobReview(view, events)} passed={passedUnlessUnsaved(view.session, view.session.status === 'completed' && !unverified ? true : null)} testId="run-delivery-assurance" units={view.units} />}
      <DeliveryAssuranceLines recorded={recorded} testIdPrefix="run-delivery" />
      <RunDataUse runId={view.session.id} refresh={`${view.session.status}:${view.units.map((u) => u.status).join(',')}`} testId="run-delivery-data-use" />
      {/* (DES-PM-001 §5) Once delivered: the comment and move crew would post to this job's issues, each confirmed or skipped. */}
      {href !== null && <TrackerActions runId={view.session.id} stage="delivery" title={actionJobTitle(view.session.problem)} prUrl={href} data-testid="run-delivery-tracker-actions" />}
      {/* crew#720: the credentials-missing state, and the final-codebase zip in every outcome. */}
      <DeliverCredentialsNotice view={view} />
      <CodebaseDownload view={view} testId="run-delivery-codebase-zip" />
    </div>
  );
}

/**
 * Where the run's work sits, said in plain words (reel ch59, studio 0.7.8): the worktree path is
 * Technical details (`~/…` in the default layer), never the line itself.
 */
function WorkLocation({ workdir, next }: { workdir: string; next?: string }): React.ReactElement {
  return (
    <div data-testid="run-delivery-worktree">
      <p style={{ color: 'var(--ink-dim)' }}>The work is saved on this machine{next !== undefined ? ` — ${next}` : ''}.</p>
      <TechDetails summary="Where it is" text={workdir} />
    </div>
  );
}
