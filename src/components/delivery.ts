import type { SessionView, SessionWithDelivery, WorkUnit } from '../api/types.js';
import { deliverKindOf, type IsSystemWorkflow, type RunKind } from './runMode.js';

/**
 * Delivery — the one derivation every surface reads (wicked-studio#122, slice DA).
 *
 * A run that opened a PR never said so anywhere in studio: the URL existed only
 * as raw `git push` console text ~4500px down the Units tab, under a LARGER and
 * WRONG `…/pull/new/…` create-PR link. This module is the whole answer, and it
 * is deliberately pure — no React, no fetch — so the project page, the build run
 * list and the run's right panel all derive the same fact from the DTO they
 * already hold. **Zero requests on any list surface** is the standing rule; the
 * one sanctioned per-run fetch lives in `src/store/delivery.ts` and fires only
 * for a run that actually delivered.
 *
 * ── THE RULE THIS MODULE ENFORCES ────────────────────────────────────────────
 * **Claiming "a PR is open" requires a URL IN HAND. `status === 'done'` alone
 * supports only "the deliver phase ran."**
 *
 * `done` means crew APPROVED the deliver phase, and that is all it means. Only a
 * post-crew#318 daemon fails the phase when there was nothing to deliver, so an
 * older run can be `done` having pushed a branch and opened no PR at all — run
 * 665a9aeb is exactly that: deliver unit `done`, `denial_reason: null`, and a
 * 677-byte transcript with ZERO `/pull/\d+` matches and one `/pull/new/` form.
 * The first cut of this slice rendered "PR open" for precisely the run whose
 * false productivity signal it was written to remove.
 *
 * So the derivation stops at {@link DeliveryState} (the PHASE fact, free off the
 * list wire) and the CLAIM is a second, url-aware step — {@link resolveDelivery}
 * — which every rendering surface goes through. Nothing may read
 * `DELIVERY_LABEL` off a bare `DeliveryState`; the map is keyed by
 * {@link DeliveryClaim} so that spelling does not typecheck.
 *
 * Wire truth this rests on (verified against api-types 0.8.0 + the live daemon):
 *  - `WorkUnit` has NO `output` member at all — transcripts are a separate GET,
 *    and inlining them into `GET /runs` would make the list endpoint O(all
 *    transcript bytes). Nothing here reads a transcript.
 *  - `units[].denial_reason` already carries crew#318's message on the LIST
 *    wire, so "why did it deliver nothing" costs nothing.
 *  - The deliver unit is found by its id suffix, never by `session.workflow_id`
 *    (EC61): the composed `<base>-deliver-<runId>` id exists only when crew
 *    composes the phase, and run 5c5e08b7 delivered through a `feature-pr`
 *    OVERLAY whose workflow id is plain. `tool_cmd` is the overlay's fallback.
 */

/**
 * What this run's deliver PHASE is, as five mutually exclusive facts. This is
 * the phase, never the artifact — see {@link DeliveryClaim} for what a surface
 * is allowed to say out loud.
 *
 *  - `delivered` — the deliver phase was APPROVED (`done`), or the 0.18.0 wire
 *    says `delivery: 'delivered'` (a PR was recorded — in-run or post-hoc). It
 *    is not "shipped" and it is not "merged".
 *  - `stranded` — the 0.18.0 wire's own verdict (crew#393): a COMPLETED
 *    repo-scoped run with no recorded PR whose worktree still exists on disk —
 *    reviewable work nobody lifted. WIRE-ONLY: studio never infers it (the
 *    "worktree still exists" half lives on the daemon's disk, not in the DTO),
 *    so a pre-0.18 daemon simply never produces this state.
 *  - `pushed` — the wire's verdict (N1, api-types 0.69.0): the deliver phase PUSHED the
 *    branch and could open no PR, because the origin is not a GitHub host gh can
 *    resolve. The branch on the remote IS the delivery; nothing is left to lift,
 *    so no surface may offer "open a PR" for it. WIRE-ONLY, like `stranded`.
 *  - `nothing-to-deliver` — denied because the run committed nothing (crew#318).
 *  - `failed` — denied for any other reason; the reason is rendered verbatim.
 *  - `in-flight` — the deliver phase has not resolved (`pending`/`distributed`).
 *  - `none` — this run has no deliver phase at all.
 */
export type DeliveryState =
  | 'none' | 'in-flight' | 'delivered' | 'pushed' | 'stranded' | 'nothing-to-deliver' | 'failed';

/**
 * What a surface may SAY — {@link DeliveryState} with `delivered` split by the
 * only thing that licenses the PR claim: whether a url is in hand.
 *
 *  - `pr-open` — a url is in hand (`session.delivery.url` off the wire, or the
 *    one transcript read the rail body makes). This alone earns the PR claim,
 *    the accent token and a link.
 *  - `delivered` — the phase was approved and NO url is known here. Every
 *    zero-fetch list surface lives in this arm, and so does a detail view whose
 *    read came back without a url. The wording describes the phase.
 */
export type DeliveryClaim = DeliveryState | 'pr-open';

export interface Delivery {
  state: DeliveryState;
  /**
   * The deliver unit's FULL id, which is also the `unitKey` the output route
   * resolves (its most-specific pass matches `u.id === unitKey` — so an
   * overlay-named phase needs no key guessing, EC61). `null` when `state` is
   * `'none'`.
   */
  unitId: string | null;
  /**
   * `denial_reason` VERBATIM off the list wire — never re-worded, never
   * synthesized. An EMPTY string normalizes to `null` here (the same
   * absent-and-empty-are-one-thing class of bug already fixed in
   * `store/delivery.ts`): `reason ?? '…'` keeps `''` and the panel paints a
   * blank red paragraph where crew's message belongs. One normalization, at
   * the derivation, so no surface has to remember.
   */
  reason: string | null;
  /**
   * The PR url when the SERVER carries it (`session.delivery`, wicked-crew#321).
   * `null` on today's daemon, which is what the one per-run transcript fetch is
   * for; when crew ships the field this goes non-null and the fetch stops firing.
   */
  url: string | null;
  /**
   * N1: where a push-only delivery put the branch — present exactly when `state` is `'pushed'`
   * and the wire named the branch. Never inferred.
   */
  pushed?: { branch: string; remote: string | null };
}

/** crew#318's refusal, matched ONLY to classify — the message itself renders verbatim. */
const NOTHING_TO_DELIVER = /nothing to deliver/i;

/**
 * The PR url in a deliver transcript — crew's own grep, mirrored
 * (`packages/crew/src/core/deliver.ts:162`: `grep -Eo
 * 'https://[^[:space:]]+/pull/[0-9]+' | tail -1`).
 *
 * Requiring the DIGITS is the entire point: `https://…/pull/new/wicked/<run>`
 * — the create-PR form git prints on every push — appears FIRST and reads like
 * the answer. It is a trap, and this regex cannot match it. The LAST match wins,
 * same as crew's `tail -1`.
 */
export function prUrlFrom(text: string): string | null {
  // studio#1357: an Azure DevOps delivery prints `…/_git/<repo>/pullrequest/<n>` (crew's ADO helper) as its last line.
  // The digits end the number: `…/pullrequest/1garbage` is no PR #1 (xreview of studio#1358).
  // crew#2011 C2: a GitLab delivery prints its merge request's `…/-/merge_requests/<iid>` the same way.
  const matches = text.match(/https:\/\/\S+\/(?:pull|pullrequest|-\/merge_requests)\/\d+(?![\w-])/g);
  const last = matches === null ? null : (matches[matches.length - 1] ?? null);
  return last === null ? null : (isPrUrl(last) ? last : null);
}

/**
 * The ONE shape a PR url may have, for BOTH sources (Copilot on #125).
 *
 * The transcript path was validated by the extracting regex; the wire-carried
 * `session.delivery.url` (wicked-crew#321) was trusted as "any non-empty string" —
 * and it is rendered straight into an external `<a href>` AND decides the `pr-open`
 * claim. A malformed or hostile value (`javascript:…`, an attacker-controlled host,
 * a `/pull/new/` form) would have become a clickable link labelled "PR open".
 *
 * Latent today — no shipping daemon sends the field — which is exactly why it had to
 * be fixed now: this module is written to light up the moment the server starts
 * sending it, with no further change here.
 *
 * Anchored at both ends: scheme must be `https:`, path must END in `/pull/<digits>`,
 * so `/pull/new/<branch>` (the create-PR form the operator hit first in the raw
 * transcript) can never satisfy it.
 */
export function isPrUrl(candidate: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }
  // `https:` only — this becomes an external `<a href>`, so `javascript:` and `data:` must not
  // survive. Shape is checked on `pathname`, so a query or fragment cannot smuggle the digits
  // (`…/pull/new/branch?x=/pull/9` has pathname `/pull/new/branch` and is refused).
  //
  // Deliberately NOT host-restricted: crew re-derives this url from the run's own git remote
  // (deliver.ts), GitHub Enterprise is a real deployment, and an allowlist here would be a second,
  // weaker copy of a decision that belongs server-side. This validates SHAPE, not provenance.
  // `/pull/new/` is REJECTED outright, not merely out-shaped (Copilot on #125). The end-anchored
  // test alone lets a crafted path through — `…/pull/new/pull/5` ends in `/pull/5` and would be
  // rendered as "PR open" with a link to a create-PR form. That form is the exact trap the
  // operator hit first in the raw transcript, so it is refused by name rather than by shape (in the GitHub arm
  // below: an Azure DevOps organisation may be called `pull`, xreview of studio#1358).
  // No query, no fragment (Copilot on #125). EC55 pins the rendered href as
  // `^https://\S+/pull/\d+$`, and a url ending `…/pull/121?diff=split` satisfies the pathname
  // test while violating that contract — the validator would admit a link the slice's own
  // acceptance criterion rejects. Nothing upstream produces one either: crew greps
  // `https://[^[:space:]]+/pull/[0-9]+`, which stops at the digits. Refusing is honest;
  // silently stripping would alter what crew actually reported.
  if (parsed.search !== '' || parsed.hash !== '') return false;
  if (parsed.protocol !== 'https:') return false;
  // No userinfo on either forge: `https://github.com@evil.example/o/r/pull/42` is evil.example's page
  // (xreview of studio#1358). crew never writes a URL with one.
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (/\/pull\/\d+$/.test(parsed.pathname)) return !parsed.pathname.includes('/pull/new/');
  // studio#1357: an Azure DevOps pull request, in the one form crew writes (its deliver helper's `ADOWEB` +
  // `/pullrequest/<id>`, always the canonical `https://dev.azure.com` origin, no port, no userinfo):
  // `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<n>`.
  if (parsed.origin === 'https://dev.azure.com')
    return /^\/[^/]+\/[^/]+\/_git\/[^/]+\/pullrequest\/\d+$/.test(parsed.pathname);
  // crew#2011 C2: a GitLab merge request, in the one form crew records (its `web_url`, checked against crew's
  // SAFE_PR_URL, wicked-crew core/deliver.ts): `https://<host>/<group>[/<subgroup>…]/<project>/-/merge_requests/<iid>`,
  // gitlab.com or a self-managed host. Matched on the RAW string, as crew's check is: `new URL` drops a default
  // `:443`, an empty `?` or `#`, dot segments and backslashes, so its fields could pass a spelling crew never writes
  // and the raw string is what becomes the href (xreview of studio#1531). No port, no userinfo, a DNS-style host; no
  // segment is `-` (GitLab's route separator), `.` or `..`.
  return GITLAB_MR_URL.test(candidate);
}

/** The one GitLab merge request URL crew records (see {@link isPrUrl}). */
const GITLAB_MR_URL =
  /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?:\/(?!(?:-|\.{1,2})\/)[A-Za-z0-9._-]{1,255}){2,21}\/-\/merge_requests\/\d{1,10}$/;

/**
 * The number of a pull request url {@link isPrUrl} admits — GitHub's `…/pull/<n>`, Azure DevOps's
 * `…/_git/<repo>/pullrequest/<n>` (studio#1357) or a GitLab merge request's `…/-/merge_requests/<iid>` (crew#2011
 * C2) — else `null`. Every "PR #n" studio shows, and the `revisesPr` a Revise this PR sends, reads it here.
 */
export function prNumberOf(url: string): number | null {
  if (!isPrUrl(url)) return null;
  const m = /\/(?:pull|pullrequest|-\/merge_requests)\/(\d+)$/.exec(new URL(url).pathname);
  return m === null ? null : parseInt(m[1]!, 10);
}

/**
 * `gh pr create` INVOKED, not merely mentioned.
 *
 * A bare `.includes('gh pr create')` matched any unit whose joined command
 * contains the string anywhere — `grep -rn 'gh pr create' docs/`, `echo "run gh
 * pr create yourself"`, a heredoc of instructions — and any one of those would
 * have masqueraded as the run's deliver phase and inherited its whole claim.
 *
 * A BARE `(` is not an invocation position; `$(` is (Copilot on #125).
 *
 * Including a plain `(` in the separator class let `grep -rn "(gh pr create)" .`
 * match — a false POSITIVE that asserts a Delivery section on a unit that never
 * delivered, which is the one thing this module must not do. The old comment
 * claimed quoted mentions could not match, and that was simply wrong: the quote
 * sits before the `(`, not before the `gh`.
 *
 * But `(` could not just be dropped — `URL=$(gh pr create --fill)` is a command
 * substitution and a real invocation, and the live daemon runs that shape. So
 * the substitution opener is admitted and the bare paren is not.
 *
 * `;`, `&&`, `||`, a pipe, a newline and start-of-string remain, with `^`
 * multiline so a script's later lines count. A regex cannot truly separate an
 * invocation from a mention in shell, so the residue errs toward silence: a bare
 * subshell `( gh pr create )` is refused, and a miss degrades to `'none'` —
 * silent, where a false positive is not.
 *
 * Checked against the LIVE corpus, not a fixture: all 31 units whose command
 * mentions `gh pr create` still resolve.
 */
const INVOKES_GH_PR_CREATE =
  /(?:^|[;&|\n]|\$\()\s*(?:sudo\s+|env\s+\S+=\S+\s+)*gh\s+pr\s+create\b/m;

/**
 * This run's deliver unit, or `null`. The id suffix is the primary key; the
 * `tool_cmd` probe is the fallback for an operator overlay that named its phase
 * something else (`tool_cmd` is optional on the wire, so a miss degrades to
 * `'none'` — silent, never wrong).
 */
export function deliverUnit(view: SessionView): WorkUnit | null {
  const byId = view.units.find((u) => u.id.endsWith(':deliver'));
  if (byId !== undefined) return byId;
  return view.units.find((u) => INVOKES_GH_PR_CREATE.test((u.tool_cmd ?? []).join(' '))) ?? null;
}

/** The whole derivation, from the DTO the caller already holds. Never fetches. */
export function deliveryOf(view: SessionView): Delivery {
  // `session.delivery`/`deliverUrl` are declared in ../api/types.js, not in the
  // installed api-types — the cast is the honest spelling until studio bumps.
  const s = view.session as SessionWithDelivery;
  // The 0.18.0 tri-state (crew#393). `typeof === 'string'` doubles as the
  // legacy guard: a 0.11–0.17 daemon sends the OBJECT form here, which must
  // never be mistaken for a state word.
  const wire = typeof s.delivery === 'string' ? s.delivery : null;
  // The url, best-first: 0.18.0's `deliverUrl`, else the legacy object's `url`.
  // Same shape gate as the transcript path — a wire-carried url is not more
  // trustworthy for being wire-carried (Copilot on #125). Non-conforming ⇒ no
  // url ⇒ no PR claim.
  const legacyUrl =
    typeof s.delivery === 'object' && s.delivery !== null && typeof s.delivery.url === 'string'
      ? s.delivery.url
      : null;
  const declared = typeof s.deliverUrl === 'string' ? s.deliverUrl : legacyUrl;
  const url = declared !== null && isPrUrl(declared) ? declared : null;

  const unit = deliverUnit(view);

  // Absent and empty are the same "crew recorded nothing" — see `Delivery.reason`.
  const reason = unit === null || unit.denial_reason === '' ? null : unit.denial_reason;
  const unitState: DeliveryState =
    unit === null ? 'none'
    : unit.status === 'done' ? 'delivered'
    : unit.status === 'rejected'
      ? (reason !== null && NOTHING_TO_DELIVER.test(reason) ? 'nothing-to-deliver' : 'failed')
      : 'in-flight';

  // The wire's positive verdicts are AUTHORITATIVE where they say more than the
  // units can: `'delivered'` covers the post-hoc path (no deliver unit ever ran)
  // and `'stranded'` needs the daemon's own worktree-still-exists check. The
  // wire's `'none'` deliberately defers to the unit facts — a failed/cancelled
  // run with a rejected deliver unit reads `'none'` on the 0.18.0 wire while the
  // unit's `denial_reason` still tells the richer, equally-true story.
  const state: DeliveryState =
    wire === 'delivered' ? 'delivered'
    : wire === 'pushed' ? 'pushed'
    : wire === 'stranded' ? 'stranded'
    : unitState;

  const pushed =
    state === 'pushed' && typeof s.deliverBranch === 'string' && s.deliverBranch !== ''
      ? {
          branch: s.deliverBranch,
          remote: typeof s.deliverRemote === 'string' && s.deliverRemote !== '' ? s.deliverRemote : null,
        }
      : undefined;

  return { state, unitId: unit?.id ?? null, reason, url, ...(pushed !== undefined ? { pushed } : {}) };
}

/**
 * Whether the delivery RECORD names a pushed ref (J4, rig run f3d30829): a pull request url (the
 * wire's, a legacy object's, or one this browser read), a push-only branch, or crew's own
 * `delivered` / `pushed` verdict (crew records those only over a PR url or a pushed branch). A
 * deliver unit that finished, or a run that completed, is not enough — "Delivered" is said only
 * over a ref that was actually pushed.
 */
export function hasDeliveredRef(view: SessionView, readUrl: string | null = null): boolean {
  const s = view.session as SessionWithDelivery;
  if (s.delivery === 'delivered' || s.delivery === 'pushed') return true;
  if (readUrl !== null && isPrUrl(readUrl)) return true;
  return deliveryOf(view).url !== null;
}

/** A {@link Delivery} plus the claim it licenses and the url that licensed it. */
export interface ResolvedDelivery extends Delivery {
  /** What the surface may say. See {@link DeliveryClaim}. */
  claim: DeliveryClaim;
  /** The PR url in hand, wire-carried or read — `null` unless `claim` is `'pr-open'`. */
  href: string | null;
}

/**
 * The claim step. **Every rendering surface goes through this**, so the badge on
 * a section header and the body inside it cannot say different things (D1: the
 * badge derived from `deliveryOf` alone and painted "PR open" in `--accent`
 * while the body it sat on said no PR link was recorded).
 *
 * @param d        the phase fact, from {@link deliveryOf}.
 * @param readUrl  a url recovered by the ONE sanctioned per-run transcript read
 *                 (`store/delivery.ts`) — or, for a `'stranded'` run, the
 *                 `prUrl` the post-hoc deliver POST answered with
 *                 (`store/postHocDeliver.ts`). Omit it — as every zero-fetch
 *                 list surface does — and the delivered arm stays phase-only.
 */
export function resolveDelivery(d: Delivery, readUrl: string | null = null): ResolvedDelivery {
  // A stranded run that just POST-delivered (crew#393): the answered `prUrl`
  // upgrades it to a full pr-open IN PLACE, so the card, the badge and the
  // header flip together without waiting for the next DTO refresh. Same shape
  // gate as every other PR claim — this is the one choke point.
  if (d.state === 'stranded') {
    const href = readUrl !== null && isPrUrl(readUrl) ? readUrl : null;
    return href === null
      ? { ...d, claim: 'stranded', href: null }
      : { ...d, state: 'delivered', url: href, claim: 'pr-open', href };
  }
  if (d.state !== 'delivered') return { ...d, claim: d.state, href: null };
  // Empty is absent — the third member of the same class already normalized at
  // `Delivery.reason` and in `store/delivery.ts`. `deliveryOf` maps an empty
  // `session.delivery.url` to `null` at the derivation, but this function is
  // exported and takes a hand-built `Delivery`, and `'' ?? readUrl` keeps the
  // empty string: the claim would become `pr-open` in `--accent` over an
  // `href=""` link that points at the app itself. The ONE invariant this module
  // exists to hold is re-checked here rather than trusted from upstream.
  // Re-check the SHAPE, not just emptiness (Copilot on #125). The note above was right about
  // why — this function is exported and takes a hand-built `Delivery` — and then stopped at one
  // member of the class: `resolveDelivery({state:'delivered', url:'javascript:alert(1)'})`
  // returned `pr-open` with that href. This is the single choke point every surface's PR claim
  // passes through, so it validates rather than trusts, for both sources.
  const candidate = d.url ?? readUrl;
  const href = candidate !== null && isPrUrl(candidate) ? candidate : null;
  return { ...d, claim: href === null ? 'delivered' : 'pr-open', href };
}

/**
 * The badge/chip word per CLAIM — `'none'` has nothing to say and says nothing.
 *
 * `'delivered'` is the honest half of the split: crew approved the phase and no
 * url is in hand, so the word names the PHASE and stops. It must not read as a
 * failure either — a pre-crew#318 run whose deliver phase completed is not a
 * failure, it is simply not evidence of a PR — which is why it stays neutral in
 * {@link DELIVERY_COLOR} rather than borrowing `--status-fail`.
 */
export const DELIVERY_LABEL: Record<DeliveryClaim, string> = {
  'none':               '',
  // Never "in flight": a cancelled run's deliver unit is `pending` forever, and
  // the word would claim motion that stopped. "pending" is true either way. All
  // 12 `distributed` deliver units in the live corpus sit in terminal sessions
  // (10 cancelled, 2 failed) — not one of them is going to move again.
  'in-flight':          'pending',
  'delivered':          'deliver ran',
  // N1: the branch is on the remote and no PR exists — said as exactly that, never "PR open".
  'pushed':             'branch pushed',
  // The daemon's own word (crew#393): completed, repo-scoped, no PR, worktree
  // still on disk. Not a failure — work waiting on a person.
  'stranded':           'stranded',
  'pr-open':            'PR open',
  'nothing-to-deliver': 'nothing delivered',
  'failed':             'deliver failed',
};

/**
 * Token per claim — failure is `--status-fail`, an actual PR is the accent,
 * never green-as-shipped. The phase-only `'delivered'` is deliberately MUTED:
 * accent would read as the PR claim the wording just declined to make, and
 * `--status-fail` would call a completed phase a failure.
 */
export const DELIVERY_COLOR: Record<DeliveryClaim, string> = {
  'none':               'var(--ink-dim)',
  'in-flight':          'var(--ink-muted)',
  'delivered':          'var(--ink-muted)',
  // Not the accent (no PR exists to claim) and not amber (nothing waits on studio): the work left
  // the machine; the next step is the forge's, by hand.
  'pushed':             'var(--ink-body)',
  // Amber, deliberately: not `--status-fail` (nothing failed — the work is
  // sitting there, finished) and never the accent (no PR exists to claim). The
  // gate token is studio's "waiting on a person" color, which is exactly what
  // stranded is.
  'stranded':           'var(--status-gate)',
  'pr-open':            'var(--accent)',
  'nothing-to-deliver': 'var(--status-fail)',
  'failed':             'var(--status-fail)',
};

/** The fields of a run {@link runKindOfView} reads. */
export interface RunKindSource {
  workflow_id?: string | null;
  run_identity?: unknown;
}

/**
 * A RUN's kind: the daemon's `run_identity` when it sent one (it knows what the run is — a preset,
 * a user plan, a registered workflow, free text — from the engine's record, and whether it is
 * machine-owned), else `runMode.deliverKindOf` over the recorded workflow id (a daemon before
 * api-types 0.46.0).
 */
export function runKindOfView(session: RunKindSource, isSystemWorkflow?: IsSystemWorkflow): RunKind {
  const id = identityOf(session);
  if (id !== undefined) {
    if (id.system) return 'system';
    return id.kind === 'free_text' ? 'freeform' : 'build';
  }
  return deliverKindOf(session.workflow_id, isSystemWorkflow);
}

/**
 * Whether studio may CLAIM a classification about the run ("this run has no deliver phase", the
 * `deliver: pr` remedy): the daemon's `run_identity` says it is not a system run and knows what it
 * is; before 0.46.0, a def in hand says `is_system === false`. Anything else says nothing.
 */
export function runClassLicensed(session: RunKindSource, isSystemWorkflow?: IsSystemWorkflow): boolean {
  const id = identityOf(session);
  if (id !== undefined) return !id.system && id.kind !== 'unknown' && id.kind !== 'free_text';
  const wf = session.workflow_id?.trim() ?? '';
  return isSystemWorkflow?.(wf) === false;
}

function identityOf(session: RunKindSource): { system: boolean; kind: string } | undefined {
  const id = session.run_identity;
  if (typeof id !== 'object' || id === null) return undefined;
  const r = id as { system?: unknown; kind?: unknown };
  return typeof r.system === 'boolean' && typeof r.kind === 'string' ? { system: r.system, kind: r.kind } : undefined;
}

/**
 * Can this run deliver at all? The ONE predicate behind both the rail's Delivery
 * section and the project census, so the two surfaces cannot disagree about what
 * a deliverable run is (D5: the rail hid Delivery from chat threads while the
 * census counted every one of them under "no deliver phase", and a chat-heavy
 * project read "3 delivered · 30 no deliver phase" — a number about chats,
 * dressed as a delivery finding).
 *
 * ── EVIDENCE FIRST, CLASSIFICATION SECOND ────────────────────────────────────
 * **A run that HAS a deliver phase is deliverable — it demonstrably delivered,
 * whatever its workflow id says. A run that has NONE is deliverable only when
 * its workflow is POSITIVELY KNOWN not to be a system workflow.**
 *
 * The two arms are asymmetric on purpose, because the two claims cost different
 * things:
 *
 *  - The delivering arms (delivered / pr-open / nothing-to-deliver / failed /
 *    in-flight) are read off the run's OWN units and are true no matter what
 *    composed them. Gating them on the catalog would hide a REAL PR: run
 *    5c5e08b7 opened one, and its `workflow_id` is `wf-5c5e08b7-…`, a
 *    materialised per-run def that `GET /workflows` does not serve. So this arm
 *    ignores the lookup entirely.
 *  - `'none'` is a CLAIM ABOUT A CLASSIFICATION — "this run has no deliver
 *    phase" is only worth saying about a run that could have had one. On the
 *    live corpus 86 of 129 runs carry a materialised `wf-<runId>`, which is in
 *    no catalog, so the lookup answers `undefined` for them PERMANENTLY. The
 *    denylist then called every one of them build work and 30 interactive
 *    document threads grew a Delivery section reading "This run has no deliver
 *    phase", with a project whose census line said, in full, "8 no deliver
 *    phase" — a number about documents, dressed as a delivery finding. That is
 *    D5 again, and the first `is_system` fix did not touch it because it never
 *    reaches a def at all.
 *
 * So the `'none'` arm takes the SAME licence the remedy line has always taken:
 * `is_system === false` — a def IN HAND that carries no flag. `undefined` is not
 * a licence. Never assert what the wire cannot evidence; where studio cannot
 * classify the run, it says nothing rather than a sentence about documents.
 *
 * {@link deliverKindOf} still fronts it — literally the same function the
 * COMPOSER classifies with, not a second copy of the rule (D-1) — so a
 * denylisted id stays 'system' even if a def turns up without the flag, and
 * `'freeform'` (no workflow at all; `deliver` without `workflow` is a 400,
 * api-types index.d.ts:955-956) stays out.
 *
 * @param isSystemWorkflow the AUTHORITATIVE `is_system` lookup, three-valued —
 *   see {@link IsSystemWorkflow}. This module stays PURE and table-testable: it
 *   imports no store and fires no fetch, so the caller (which has React) passes
 *   `store/workflowCache.useIsSystemWorkflow()`. Omitted — or answering
 *   `undefined`, which is the same thing — no run without a deliver phase is
 *   deliverable. The predicate can only ever WITHHOLD, never invent.
 *
 * The classification half is a VISIBILITY gate, not a wire read: {@link
 * deliveryOf} stays indifferent to `session.workflow_id` (EC61).
 */
export function canDeliver(view: SessionView, isSystemWorkflow?: IsSystemWorkflow): boolean {
  if (deliveryOf(view).state !== 'none') return true;
  // The kind and the licence both read the run's own `run_identity` first (api-types 0.46.0), then
  // the SAME lookup the composer classifies with (`runMode.deliverKindOf`) — one rule, never a copy.
  return runKindOfView(view.session, isSystemWorkflow) === 'build' && runClassLicensed(view.session, isSystemWorkflow);
}

/**
 * Whether the RAIL shows a Delivery section — which is a strictly wider question
 * than {@link canDeliver}, and the two must not be collapsed (studio#126).
 *
 * `canDeliver` licenses a CLAIM: "this run has no deliver phase", the census
 * bucket, the row chip. It requires `is_system === false` — a def in hand —
 * because 86 of 129 live runs carry a materialised `wf-<runId>` the catalog
 * never serves, and asserting a classification about them is D5.
 *
 * But the `'none'` body also carries the WORKTREE PATH, and that is not a claim.
 * `session.workdir` comes straight off the run's own DTO; it is true whatever
 * composed the run, needs no lookup to know, and is the one thing an operator
 * opening Delivery on an undelivered run actually wants — where is the work. The
 * `canDeliver` gate withheld it along with the sentence, so for **24 live runs**
 * the section vanished on a cold cache and popped in a tick later, and vanished
 * ENTIRELY when `GET /workflows` failed — a daemon hiccup silently removing a
 * surface that does not depend on the daemon's workflow list at all.
 *
 * So the rail renders on the FACT and {@link RunDelivery} gates the SENTENCE.
 * THREE arms reach the section, and each is independently evidenced — no path
 * renders on nothing:
 *
 *  1. a deliver phase in the units ⇒ the unit itself is the evidence
 *     (`canDeliver`, unconditional — classification never overrules a unit that
 *     actually ran);
 *  2. `is_system === false` ⇒ a def IN HAND licenses the CLAIM, so the sentence
 *     and the remedy are evidenced (`canDeliver`) — this arm needs no `workdir`,
 *     and a licensed run without one has stated the phase fact and the remedy
 *     since #125. Gating it on `workdir` would withhold something the wire DOES
 *     evidence, which is this bug pointed the other way;
 *  3. **new** — a known `workdir` on a workflow nothing has ruled out as system
 *     (`deliverKindOf(...) === 'build'`) ⇒ the DTO fact is the evidence:
 *     section, worktree line only, no classification claim and no remedy.
 *
 * Arm 3 is the flicker fix. "A run with no workdir renders nothing" is true only
 * of a run that ALSO fails arms 1 and 2 — the document-thread case.
 *
 * Arm 3 is deliberately weaker than arm 2's licence, and the difference is the
 * point: it does NOT require `is_system === false`, so it also covers the runs
 * the catalog can never classify — a materialised `wf-<runId>` id gets its
 * worktree line and never gets the sentence. Requiring the licence there would
 * put those runs straight back into the flicker this fixes.
 *
 * What arm 3 does NOT widen: `deliverKindOf(...) !== 'build'` returns false, so
 * a run on a KNOWN system workflow gets no section from it warm or cold
 * (the denylist answers without the catalog — such a run reaches the rail only
 * via `canDeliver`, by actually having a deliver phase), and a `'freeform'` run
 * — no workflow at all, which `deliver` cannot accompany — stays out. The
 * predicate reaches exactly the runs whose section was flickering.
 *
 * The census and the chips deliberately keep using `canDeliver`: widening THEM
 * would put these 24 unclassifiable runs back into a "24 no deliver phase"
 * census line, which is the precise unevidenced claim #125 removed.
 */
export function hasDeliverySection(
  view: SessionView,
  isSystemWorkflow?: IsSystemWorkflow,
): boolean {
  if (canDeliver(view, isSystemWorkflow)) return true;
  // crew#720: a run that carries a final-codebase zip always gets the section, so the run record
  // offers "Download code (.zip)" whatever the run was (a free-text run that failed before any
  // delivery included — codex r1 on this PR).
  if (view.session.codebase_archive !== undefined) return true;
  if (runKindOfView(view.session, isSystemWorkflow) !== 'build') return false;
  const workdir = view.session.workdir;
  return typeof workdir === 'string' && workdir.trim() !== '';
}

/**
 * The project-page census over ALL deliverable runs (never the MAX_ROWS window —
 * run 665a9aeb, the one that read as the most productive in the project while
 * delivering nothing, is not in the visible six).
 *
 * Chats and the other non-deliverable kinds are filtered out entirely, per
 * {@link canDeliver} — pass the SAME `isSystemWorkflow` lookup the rail uses, or
 * the six ids the denylist misses (`collab`, the five `interactive-*`) come back
 * as "no deliver phase" and the D5 complaint is recreated for the document and
 * video threads.
 *
 * The "no deliver phase" bucket is the one that can lie, and it is the one
 * {@link canDeliver} now withholds: a run studio cannot positively classify is
 * not counted at all, so the bucket only ever counts runs that could have
 * delivered and didn't. The delivering buckets count every run that has a
 * deliver phase, catalog or not — a materialised `wf-<runId>` def hides nothing.
 * Wording tracks {@link DELIVERY_LABEL} exactly: the
 * `in-flight` bucket says "deliver pending", never "still to deliver" — the
 * label refuses forward-looking words because a cancelled run's unit stays
 * `pending` forever, and the census may not smuggle them back in (D3).
 */
export function deliverySummary(
  views: readonly SessionView[],
  isSystemWorkflow?: IsSystemWorkflow,
): string {
  const counts: Record<DeliveryClaim, number> = {
    'none': 0, 'in-flight': 0, 'delivered': 0, 'pushed': 0, 'stranded': 0, 'pr-open': 0,
    'nothing-to-deliver': 0, 'failed': 0,
  };
  for (const v of views) {
    if (!canDeliver(v, isSystemWorkflow)) continue;
    // No `readUrl`: the census is a list surface and fires zero requests, so the
    // only url it can ever see is the wire-carried one (crew#321).
    counts[resolveDelivery(deliveryOf(v)).claim] += 1;
  }

  const parts: string[] = [];
  if (counts['pr-open'] > 0) parts.push(`${counts['pr-open']} PR open`);
  if (counts['delivered'] > 0) parts.push(`${counts['delivered']} ran deliver`);
  if (counts['pushed'] > 0) {
    parts.push(`${counts['pushed']} ${counts['pushed'] === 1 ? 'branch' : 'branches'} pushed`);
  }
  // Right after the delivered buckets — stranded is the actionable one, and its
  // wording tracks DELIVERY_LABEL exactly (crew#393: work waiting on a person).
  if (counts['stranded'] > 0) parts.push(`${counts['stranded']} stranded`);
  if (counts['nothing-to-deliver'] > 0) parts.push(`${counts['nothing-to-deliver']} delivered nothing`);
  if (counts['failed'] > 0) parts.push(`${counts['failed']} failed to deliver`);
  if (counts['in-flight'] > 0) parts.push(`${counts['in-flight']} deliver pending`);
  if (counts['none'] > 0) parts.push(`${counts['none']} no deliver phase`);
  return parts.join(' · ');
}
