import { CopyButton } from './CopyButton.js';
import { useDisplayText } from '../hooks/useHomePath.js';
import { TechDetails } from './ui/index.js';
import { cliLabel } from '../board/seatNames.js';
import type { Review } from '../board/reviewResult.js';
import { ReviewLine } from './ReviewLine.js';
import {
  checkOutcome,
  checkTails,
  denialSourceLabel,
  formatDuration,
  noChecksRan,
  shortId,
  splitBackticks,
  type GateVerdictView, layerLine } from './gateVerdictModel.js';

/**
 * The evaluator's verdict ON the gate card (wicked-studio#250, F-3R2-006): what the operator is
 * really being asked to approve or reject. A pure view over {@link GateVerdictView} — the
 * selection and narrowing live in `gateVerdictModel.ts`; this file only says it.
 *
 * States, by `data-verdict`:
 *  - `pass`    — the floor (when one ran) and the judge passed; the criterion and the judge's
 *                reasoning are stated so "approve" is an informed act, not a reflex.
 *  - `fail`    — the winning denial: WHICH layer (`data-denial-source`), the engine's reason
 *                VERBATIM (it carries the remedy — a quoted command renders as copyable code),
 *                and for a worktree-guard denial the changed paths + seat + tree ids.
 *  - `ungated` — nothing gated the phase (no floor, no judge, no evaluator policy): labelled as a
 *                default-allow, never dressed as a pass (FINDING-025).
 *
 * The repo-checks floor (F-039) lists every check that ran — name, exit code, duration, the
 * manifest line it came from — and what was skipped, so "checks passed" is the exit codes the
 * engine observed, not the seat's account of them.
 *
 * wicked-core#431 (api-types 0.33.0) adds, each only when the frame carries it:
 *  - the judge SEAT (`judgeCli`) on the header line, and — when `judgeDistinct` is `false` — a
 *    warning that the judge was the same seat as the creator (evaluator ≠ creator is the doctrine;
 *    a same-seat judge's independence is prompt-only). A frame without the field claims no seat.
 *  - the restore state on a worktree-guard denial: `restored: true` says the evaluator's edit was
 *    discarded and the creator's verified tree restored, lists the discarded paths from the
 *    `worktreeRestored` record, and — when the edit was pinned — gives `git show <suggestionRef>`
 *    as copyable code; `restored: false` says the restore failed and the manual remedy stands.
 *
 * Own testids (`gate-verdict-*`): the run page's `verdict-detail` card keeps its selector.
 */
export function GateVerdict({ view, phase, review }: { view: GateVerdictView; phase: string; review?: Review }): React.ReactElement {
  const showText = useDisplayText();
  const { outcome } = view;
  const word = outcome === 'fail' ? 'DENIED' : outcome === 'pass' ? 'PASS' : 'UNGATED';
  const vacuous = view.evaluatorPolicies.length === 0 && view.evaluatorPass === true;
  const noChecks = noChecksRan(view.floor);
  const floorState = noChecks ? 'not_run' : view.floor?.passed === true ? 'pass' : 'fail';
  const step = phase;
  // studio#1384: the helper's own seat refused the step's writes (core#1850 `seat_refused`): no check stopped it. The
  // verdict names no creator seat, so the helper is said as that (coord r2: never the step as if it were the helper).
  const headline = outcome === 'fail' && view.denial?.source === 'seat_refused' ? 'The helper’s own sandbox blocked its writes'
    : outcome === 'fail' ? `${step} was stopped by a check`
    : noChecks ? (outcome === 'pass' ? `${step} went through its gate. No repository checks ran.` : `No repository checks ran for ${step}, and no independent review ran`)
    : outcome === 'ungated' && view.hasDeterministicFloor
      ? `Repository checks ran for ${step} — no independent review ran`
      : outcome === 'ungated' && view.evaluatorPolicies.length > 0 ? `${step} passed its automatic checks — no independent review ran`
      : outcome === 'ungated' ? `No checks were set for ${step} — it passed by default, nothing was verified`
        : view.hasDeterministicFloor ? `Checks passed for ${step}` : `${step} went through its gate. No repository checks ran.`;
  // Green is for checks the engine ran, or for a finished review: never for "the gate let it through".
  const good = outcome === 'pass' && ((view.hasDeterministicFloor && view.deterministicPass && !noChecks) || review?.reviewed === true);

  return (
    <div
      data-testid="gate-verdict"
      data-verdict={outcome}
      {...(view.ord !== null ? { 'data-phase-ord': view.ord } : {})}
      {...(view.attempt !== null ? { 'data-phase-attempt': view.attempt } : {})}
      {...(view.denial !== null && view.denial.source !== null ? { 'data-denial-source': view.denial.source } : {})}
      // wk-verdict: a wash with a status rule on the left; only the heading takes the tone.
      className={`wk-session-verdict wk-verdict wk-verdict--${outcome === 'pass' && !good ? 'ungated' : outcome}`}
    >
      <p className="wk-verdict-head">{headline.charAt(0).toUpperCase() + headline.slice(1)}</p>
      {review !== null && <p className="wk-assurance"><ReviewLine review={review} full /></p>}
      <details className="wk-tech-details">
        <summary className="wk-tech-details-summary">Technical details</summary>
        <div className="wk-session-verdict-details" data-tech="on">
      <p className="wk-verdict-head text-xs font-semibold">
        Evaluator verdict — {phase} · {word}
        {view.judgeCli !== null && (
          <span
            data-testid="gate-verdict-judge-seat"
            data-judge-cli={view.judgeCli}
            data-judge-distinct={view.judgeDistinct === null ? 'unknown' : String(view.judgeDistinct)}
            style={{ color: 'var(--ink-muted)' }}
            {...(view.judgeFallback ? { 'data-judge-fallback': 'true' } : {})}
            {...(view.judgeStandIn ? { 'data-judge-stand-in': 'true' } : {})}
            title={
              view.judgeStandIn
                ? view.judgeStandIn
                : view.judgeFallback
                ? 'the run\'s preferred judge was benched or unavailable, so the engine seated this distinct seat as a fallback judge'
                : view.judgeDistinct === true
                  ? 'the judge ran on a seat identity-distinct from the creator (the rotation pick)'
                  : view.judgeDistinct === false
                    ? 'the judge fell back to the single default runner — the same seat as the creator'
                    : 'which seat rendered the judge verdict'
            }
          >
            {' · '}{view.judgeStandIn ? `judge: ${cliLabel(view.judgeCli)}` : view.judgeFallback ? view.judgeFallback : `judge: ${view.judgeCli}`}
          </span>
        )}
      </p>

      {view.judgeStandIn && (
        <p className="text-xs" data-testid="gate-verdict-judge-stand-in" style={{ color: 'var(--ink-muted)' }}>
          {view.judgeStandIn}: a stand-in, not a different helper
        </p>
      )}
      {view.judgeCli !== null && view.judgeDistinct === false && (
        <p className="text-xs" data-testid="gate-verdict-judge-same-seat" style={{ color: 'var(--status-gate)' }}>
          same seat as the creator — evaluator ≠ creator is not held on this verdict: the judge fell back to the
          single default runner, so its independence is prompt-only
        </p>
      )}

      {view.criterion !== null && (
        <p className="text-xs" data-testid="gate-verdict-criterion" style={{ color: 'var(--ink-muted)' }}>
          criterion: {showText(view.criterion)}
        </p>
      )}

      {(view.agentVerdict !== null || view.agentReasoning !== null) && (
        <p className="text-xs" data-testid="gate-verdict-judge" style={{ color: 'var(--ink-body)' }}>
          {view.agentVerdict !== null && <span className="font-semibold">judge: {view.agentVerdict}</span>}
          {view.agentVerdict !== null && view.agentReasoning !== null && ' — '}
          {view.agentReasoning !== null ? showText(view.agentReasoning) : null}
        </p>
      )}

      {/* studio#430: the judge passed and the evaluator's own verdict denied — said, by name. */}
      {layerLine(view) !== null && (
        <p className="text-xs" data-testid="gate-verdict-who-denied" style={{ color: 'var(--status-fail)' }}>
          {layerLine(view)}
        </p>
      )}

      {/* studio#306: the engine deliberately ran no judge — say so, never as a verdict chip. */}
      {view.judgeSkipped !== null && (
        <p
          className="text-xs"
          data-testid="gate-verdict-judge-skipped"
          data-judge-distinct={view.judgeDistinct === null ? 'unknown' : String(view.judgeDistinct)}
          style={{ color: 'var(--status-gate)' }}
        >
          judge skipped — {showText(view.judgeSkipped)}
          {view.judgeDistinct === false ? ' (judgeDistinct: false — evaluator ≠ creator was not held)' : ''}
        </p>
      )}

      {view.denial !== null && (
        <p
          className="wk-verdict-denial text-xs"
          data-testid="gate-verdict-denial"
          // The recorded remedy carries a 40-hex tree id inside one <code> span — an unbreakable
          // token that overflows a narrow dock unless it may wrap anywhere. Body ink; the
          // "denied by" label alone carries the fail colour (wk-verdict-label).
          style={{ overflowWrap: 'anywhere' }}
        >
          <span className="wk-verdict-label font-semibold">denied by {denialSourceLabel(view.denial.source)}: </span>
          {splitBackticks(showText(view.denial.reason)).map((part, i) =>
            i % 2 === 1 ? (
              <code key={i} className="px-1 rounded" style={{ background: 'var(--surface-rail)', color: 'var(--ink-high)' }}>
                {part}
              </code>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
          {view.denial.ruleIds.length > 0 && <span> · rules: {view.denial.ruleIds.join(', ')}</span>}
          {view.denial.deniedTool !== null && <span> · tool: {view.denial.deniedTool}</span>}
        </p>
      )}

      {view.mutation !== null && (
        <p className="text-xs" data-testid="gate-verdict-mutation" style={{ color: 'var(--ink-body)' }}>
          worktree changed by <span className="font-semibold">{view.mutation.cli || 'the seat'}</span>
          {view.mutation.phase !== '' && <> during <span className="font-semibold">{view.mutation.phase}</span></>}
          {': '}
          {view.mutation.changed.length === 0
            ? 'no path listed'
            : showText(view.mutation.changed.map((c) => `${c.status} ${c.path}`).join(', '))}
          {view.mutation.beforeTree !== '' && view.mutation.afterTree !== '' && (
            <span style={{ color: 'var(--ink-dim)' }}>
              {' '}(tree {view.mutation.beforeTree.slice(0, 10)} → {view.mutation.afterTree.slice(0, 10)})
            </span>
          )}
          {view.mutation.headMoved && ' · the run branch moved'}
        </p>
      )}

      {/* wicked-core#431 (F-3R2-010): the engine already ran the remedy. Say so, list exactly what was
          thrown away (the worktreeRestored record; the mutation's own list when that frame is absent),
          and hand over the pinned ref so the discarded edit can still be read. */}
      {view.mutation !== null && view.mutation.restored === true && (
        <p
          className="text-xs"
          data-testid="gate-verdict-restored"
          {...(view.restore !== null && view.restore.suggestionRef !== null ? { 'data-suggestion-ref': view.restore.suggestionRef } : {})}
          style={{ color: 'var(--ink-body)', overflowWrap: 'anywhere' }}
        >
          <span className="font-semibold" style={{ color: 'var(--status-done)' }}>
            the evaluator&apos;s edit was discarded and the creator&apos;s verified tree restored
          </span>
          {' — discarded: '}
          {(() => {
            const paths = view.restore !== null ? view.restore.discarded : view.mutation.changed;
            return paths.length === 0 ? 'no path listed' : showText(paths.map((c) => `${c.status} ${c.path}`).join(', '));
          })()}
          {view.restore !== null && view.restore.tree !== '' && (
            <span style={{ color: 'var(--ink-dim)' }}> (tree {shortId(view.restore.tree)})</span>
          )}
          {view.restore !== null && view.restore.head !== null && ` · HEAD reset to ${shortId(view.restore.head, 7)}`}
          {view.restore !== null && view.restore.suggestionRef !== null && (
            <>
              {' · the edit is kept at '}
              <code className="px-1 rounded" style={{ background: 'var(--surface-rail)', color: 'var(--ink-high)' }}>
                {view.restore.suggestionRef}
              </code>
              {' — read it back with '}
              <code
                data-testid="gate-verdict-suggestion-hint"
                className="px-1 rounded"
                title="click to select, then copy"
                style={{ background: 'var(--surface-rail)', color: 'var(--ink-high)', userSelect: 'all' }}
              >
                git show {view.restore.suggestionRef}
              </code>{' '}
              <CopyButton command={`git show ${view.restore.suggestionRef}`} />
            </>
          )}
          {view.restore !== null && view.restore.suggestionRef === null && ' · the discarded edit was not pinned (no suggestion ref) — only the paths above record it'}
          {view.restore === null && ' (paths from the mutation record — no restore record in the log)'}
        </p>
      )}

      {view.mutation !== null && view.mutation.restored === false && (
        <p className="text-xs" data-testid="gate-verdict-restore-failed" style={{ color: 'var(--status-fail)', overflowWrap: 'anywhere' }}>
          the creator&apos;s tree was NOT restored
          {view.mutation.restoreError !== null && `: ${showText(view.mutation.restoreError)}`}
          {' — the manual remedy in the denial stands; approving retries against the tree as it is'}
        </p>
      )}

      {view.floor !== null && (
        <div
          data-testid="gate-verdict-floor"
          data-floor={floorState}
          className="text-xs flex flex-col gap-0.5"
          style={{ color: 'var(--ink-body)' }}
        >
          <p>
            <span className="font-semibold" style={{ color: noChecks ? 'var(--ink-muted)' : view.floor.passed ? 'var(--status-done)' : 'var(--status-fail)' }}>
              {noChecks ? 'No repository checks ran' : `repository checks — ${floorState}`}
            </span>
            {view.floor.criterion !== '' && <span style={{ color: 'var(--ink-muted)' }}> · {showText(view.floor.criterion)}</span>}
          </p>
          {view.floor.checks.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)' }}>
              {view.floor.passed
                ? (view.floor.skipped.length === 0 ? 'The engine detected no repository checks for this step.' : 'No repository check gave a result for this step.')
                : 'the floor failed before any check ran (no write boundary could be armed, or the manifest could not be trusted)'}
            </p>
          ) : (
            <ul className="pl-3 list-disc">
              {view.floor.checks.map((c) => {
                const o = checkOutcome(c);
                return (
                  <li
                    key={c.name}
                    data-testid="gate-verdict-check"
                    data-check={c.name}
                    data-ok={o.ok ? 'true' : 'false'}
                  >
                    <span className="font-semibold">{c.name}</span>
                    {' · '}
                    <span style={{ color: o.ok ? 'var(--status-done)' : 'var(--status-fail)' }}>{showText(o.word)}</span>
                    {' · '}
                    {formatDuration(c.durationMs)}
                    {c.source !== '' && <span style={{ color: 'var(--ink-dim)' }}> · {showText(c.source)}</span>}
                  
                    {/* The evidence behind a red row (F-255-03): the stream tails the engine recorded, collapsed. */}
                    {checkTails(c).map((t) => (
                      <div key={t.stream} data-testid="gate-verdict-check-tail" data-stream={t.stream}>
                        <TechDetails summary={`${t.stream} tail — the check's own output, verbatim`} text={t.text} />
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
          {view.floor.skipped.length > 0 && (
            <p data-testid="gate-verdict-skipped" style={{ color: 'var(--ink-muted)' }}>
              skipped (an earlier check failed): {view.floor.skipped.join(', ')}
            </p>
          )}
        </div>
      )}

      {/* Which governance layers actually ran — the same never-overclaim line as VerdictDetail. */}
      <p className="text-xs" data-testid="gate-verdict-layers" style={{ color: 'var(--ink-muted)' }}>
        {noChecks ? 'no repository check result' : view.hasDeterministicFloor
          ? `deterministic floor: ${view.deterministicPass ? 'pass' : 'fail'}`
          : 'no deterministic floor'}
        {' · '}
        {view.evaluatorPass === null
          ? 'evaluator layer did not run'
          : vacuous
            ? 'evaluator: default-allow (no policy applied)'
            : `evaluator: ${view.evaluatorPass ? 'pass' : 'fail'} (${view.evaluatorPolicies.length} ${
                view.evaluatorPolicies.length === 1 ? 'policy' : 'policies'
              })`}
        {/* F-5 (independent review of #263): a PASS whose frame SAYS `judgeCli: null` — the default
            floor ran, no distinct judge — is not evaluator ≠ creator; say so on the layers line. */}
        {outcome === 'pass' && view.judgeReported && view.judgeCli === null && (
          <span data-testid="gate-verdict-no-judge"> · no distinct judge reviewed this verdict (floor only)</span>
        )}
      </p>

      {/* Wave 6 (F-7R2-005, api-types 0.36.0): when the engine SAYS why the unit went ungated
          (`ungatedReason` — "no eligible judge seat"), the line says exactly that; a floor that ran
          is still listed above, and the judge axis is stated as not held. Older engines keep the
          fold's own copy. */}
      {outcome === 'ungated' && (
        <p
          className="text-xs"
          data-testid="gate-verdict-ungated"
          {...(view.ungatedReason !== null ? { 'data-ungated-reason': view.ungatedReason } : {})}
          style={{ color: view.ungated ? 'var(--status-gate)' : 'var(--ink-muted)' }}
        >
          {view.ungated
            ? <>
                <span className="font-semibold">UNGATED — {showText(view.ungatedReason ?? 'the engine convened no judge')}</span>
                {view.hasDeterministicFloor && !noChecks
                  ? ' · the repository checks above ran; no distinct judge reviewed the work, so evaluator ≠ creator is not held on this verdict'
                  : ' · no repository checks ran and no judge reviewed the work — approved by default, not verified'}
              </>
            : 'nothing gated this phase — it was approved by default, not verified'}
        </p>
      )}
        </div>
      </details>
    </div>
  );
}
