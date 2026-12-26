import {
  liftContradictsItself,
  liftItselfFailed,
  liftOutcomeLabel,
  reverifyChangedTree,
  splitElided,
  unchangedBaseSha,
  type DeliverLiftView,
} from './deliverLiftModel.js';
import { checkOutcome, checkTails, formatDuration, noChecksRan, shortId, splitBackticks } from './gateVerdictModel.js';

/**
 * The deliver lift ON the card (wicked-core#431 / F-3R2-013, api-types 0.33.0): what the engine
 * did to the run's work before letting the deliver phase push, and — when it refused — why, in the
 * engine's own words. A pure view over {@link DeliverLiftView}; the selection lives in
 * `deliverLiftModel.ts`. Rendered by the rail's Delivery body, the deliver gate's card and the
 * timeline's detail panel, so all three say the same thing.
 *
 * States, by `data-outcome`:
 *  - `unchanged` — the base was already the remote tip; the verified tree ships as-is.
 *  - `lifted`    — re-applied onto the tip (base and tree before → after); the repository's checks
 *                  re-ran on the lifted tree — every row of that re-verify is listed.
 *  - `conflict`  — the files the lift would conflict in, the fact that nothing was rebased or
 *                  pushed, and the LIFT-CONFLICT remedy.
 *  - `skipped` / `failed` — the engine's note, verbatim.
 *  - `refused`   — no lift frame at all (a `HEAD` off the run branch, a tree that could not be
 *                  snapshotted): only the engine-authored `deliver:` failure text exists, rendered
 *                  on its own (wicked-core#433 final review — never assume the lift event exists).
 *
 * Copy rule, load-bearing: nothing here says "pushed" or "PR" — the lift precedes the push, and a
 * `lifted`/`unchanged` outcome licenses only "the tree that would ship was verified". The push and
 * the PR claim stay with the Delivery card's own url-gated arms.
 */
export function DeliverLift({ view, omitFailure = false }: { view: DeliverLiftView; omitFailure?: boolean }): React.ReactElement {
  // #408: the card wears the LIFT's tone, not the attempt's. An `unchanged` / `lifted` lift whose
  // attempt failed later (push refused, gh error) stays in the success tone — the refusal below is
  // its own red line, not a recolouring of good news.
  const failing = liftItselfFailed(view);
  const liftTone = failing ? 'fail' : view.outcome === 'skipped' ? 'muted' : 'pass';
  const tone = failing ? 'var(--status-fail)' : view.outcome === 'skipped' ? 'var(--ink-muted)' : 'var(--status-done)';
  const toneDim = failing ? 'var(--status-fail-dim)' : view.outcome === 'skipped' ? 'var(--surface-raised)' : 'var(--status-done-dim)';
  const short7 = (id: string | null): string => (id === null ? '?' : shortId(id, 7));
  const base = view.baseRef ?? 'the remote default branch';
  const floor = view.reverify;
  const noChecks = noChecksRan(floor);
  const changedTree = floor !== null && reverifyChangedTree(floor);
  // `null` = the card must name no base commit for this `unchanged` lift (F1).
  const unchangedSha = unchangedBaseSha(view);

  return (
    <div
      data-testid="deliver-lift"
      data-outcome={view.outcome ?? 'refused'}
      data-lift-tone={liftTone}
      {...(view.attempt !== null ? { 'data-attempt': view.attempt } : {})}
      className="rounded-lg p-2.5 flex flex-col gap-1 font-mono text-xs"
      style={{ background: toneDim, border: `1px solid ${toneDim}`, color: 'var(--ink-body)', overflowWrap: 'anywhere' }}
    >
      <p className="text-xs font-semibold" style={{ color: tone }}>
        Deliver lift — {liftOutcomeLabel(view.outcome)}
      </p>

      {/* F1: "still at <sha>" is only true of a value that IS the base. An `unchanged` lift that
          names two different bases contradicts itself (the engine's old `Unchanged` arm put the RUN
          BRANCH head in `baseBefore`, so every deliver RETRY printed a false SHA here), and a frame
          with no base names nothing. In both cases the card keeps the claim it CAN stand behind —
          the base did not move, the verified tree is the tree that would ship — and states no
          number rather than one it cannot trust. */}
      {view.outcome === 'unchanged' && (
        <p data-testid="deliver-lift-summary" data-base={unchangedSha === null ? 'untrusted' : 'named'}>
          {unchangedSha !== null
            ? <>{base} is still at {short7(unchangedSha)} — the tree the checks verified is the tree that would ship</>
            : <>the lift found no change to {base} — the tree the checks verified is the tree that would ship</>}
          {view.treeBefore !== null && <span style={{ color: 'var(--ink-dim)' }}> (tree {shortId(view.treeBefore)})</span>}
        </p>
      )}

      {view.outcome === 'unchanged' && liftContradictsItself(view) && (
        <p data-testid="deliver-lift-base-untrusted" style={{ color: 'var(--ink-muted)' }}>
          the daemon reported an unchanged lift naming two different commits ({short7(view.baseBefore)} before,{' '}
          {short7(view.baseAfter)} after), so neither is identified as the base here — read {base} yourself before
          approving (upgrade the daemon: wicked-core fixed the field this comes from)
        </p>
      )}

      {view.outcome === 'lifted' && (
        <p data-testid="deliver-lift-summary">
          re-based onto {base} @ {short7(view.baseAfter)} (was {short7(view.baseBefore)})
          {view.treeBefore !== null && view.treeAfter !== null && (
            <span style={{ color: 'var(--ink-dim)' }}> · tree {shortId(view.treeBefore)} → {shortId(view.treeAfter)}</span>
          )}
          {floor === null && " · the repository's checks re-run on the lifted tree before any push"}
        </p>
      )}

      {view.outcome === 'conflict' && (
        <>
          <p data-testid="deliver-lift-summary" style={{ color: 'var(--status-fail)' }}>
            lifting the run's work onto {base} @ {short7(view.baseAfter)} would conflict in:{' '}
            <span className="font-semibold" data-testid="deliver-lift-conflicts">
              {view.conflicts.length === 0 ? '(no path listed)' : view.conflicts.join(', ')}
            </span>
            {' — the worktree was left exactly as verified'}
            {view.baseBefore !== null && ` (base ${short7(view.baseBefore)})`}; nothing was rebased and nothing was pushed
          </p>
          <p data-testid="deliver-lift-remedy" style={{ color: 'var(--ink-body)' }}>
            <span className="font-semibold">remedy:</span> on the run branch, rebase onto {base}, resolve{' '}
            {view.conflicts.length === 0 ? 'the conflict' : view.conflicts.join(', ')}, regenerate any generated files and
            re-run the repository's checks — then use Deliver — open a PR on the run (its thread or its Delivery
            tab), or leave the work in its worktree (the run reads as stranded until a PR is on record).
          </p>
        </>
      )}

      {view.outcome === 'skipped' && (
        <p data-testid="deliver-lift-summary">
          the lift could not be decided — {view.note ?? 'no reason recorded'}; the worktree was not touched and the
          deliver script's own rebase stands
        </p>
      )}

      {view.outcome === 'failed' && (
        <p data-testid="deliver-lift-summary" style={{ color: 'var(--status-fail)' }}>
          the lift was decided but could not be applied — {view.note ?? 'no reason recorded'}; the worktree may hold a
          partial state and nothing was pushed
        </p>
      )}

      {view.outcome !== null &&
        !['unchanged', 'lifted', 'conflict', 'skipped', 'failed'].includes(view.outcome) && (
          <p data-testid="deliver-lift-summary">
            outcome &quot;{view.outcome}&quot; (a newer engine than this studio knows)
            {view.note !== null && ` — ${view.note}`}
          </p>
        )}

      {/* A disclosed degradation on an otherwise decided lift (a failed fetch, say) — the engine's words. */}
      {view.note !== null && (view.outcome === 'unchanged' || view.outcome === 'lifted' || view.outcome === 'conflict') && (
        <p data-testid="deliver-lift-note" style={{ color: 'var(--ink-muted)' }}>{view.note}</p>
      )}

      {floor !== null && (
        <div data-testid="deliver-lift-floor" data-floor={noChecks ? 'not_run' : floor.passed ? 'pass' : 'fail'} className="flex flex-col gap-0.5">
          <p>
            <span className="font-semibold" style={{ color: noChecks ? 'var(--ink-muted)' : floor.passed ? 'var(--status-done)' : 'var(--status-fail)' }}>
              {noChecks ? 'No repository checks ran on the tree that would ship' : `repository checks re-run on the tree that would ship — ${floor.passed ? 'pass' : 'fail'}`}
            </span>
            {floor.criterion !== '' && <span style={{ color: 'var(--ink-muted)' }}> · {floor.criterion}</span>}
          </p>
          {changedTree && (
            <p data-testid="deliver-lift-changed-tree" style={{ color: 'var(--status-fail)' }}>
              every check exited 0, yet the checks CHANGED the worktree while running — a tree nobody verified, so the
              deliver failed closed (the refusal below names what moved)
            </p>
          )}
          {floor.checks.length === 0 ? (
            <p style={{ color: 'var(--ink-muted)' }}>
              {floor.passed
                ? (floor.skipped.length === 0 ? 'The engine detected no repository checks for this tree.' : 'No repository check gave a result for this tree.')
                : 'the re-verify failed before any check ran'}
            </p>
          ) : (
            <ul className="pl-3 list-disc">
              {floor.checks.map((c) => {
                const o = checkOutcome(c);
                return (
                  <li key={c.name} data-testid="deliver-lift-check" data-check={c.name} data-ok={o.ok ? 'true' : 'false'}>
                    <span className="font-semibold">{c.name}</span>
                    {' · '}
                    <span style={{ color: o.ok ? 'var(--status-done)' : 'var(--status-fail)' }}>{o.word}</span>
                    {' · '}
                    {formatDuration(c.durationMs)}
                    {c.source !== '' && <span style={{ color: 'var(--ink-dim)' }}> · {c.source}</span>}
                  
                    {/* The evidence behind a red row (F-255-03): the stream tails the engine recorded, collapsed. */}
                    {checkTails(c).map((t) => (
                      <details key={t.stream} data-testid="deliver-lift-check-tail" data-stream={t.stream} className="mt-0.5">
                        <summary className="cursor-pointer" style={{ color: 'var(--ink-muted)' }}>
                          {t.stream} tail — the check&apos;s own output, verbatim
                        </summary>
                        <pre
                          className="mt-1 p-1.5 rounded overflow-auto text-xs leading-snug"
                          style={{ maxHeight: '12rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: 'var(--surface-rail)', color: 'var(--ink-high)' }}
                        >
                          {t.text}
                        </pre>
                      </details>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
          {floor.skipped.length > 0 && (
            <p data-testid="deliver-lift-skipped" style={{ color: 'var(--ink-muted)' }}>
              skipped (an earlier check failed): {floor.skipped.join(', ')}
            </p>
          )}
        </div>
      )}

      {/* The engine's refusal as the WIRE carries it — `stepFailed.detail` is a head+tail excerpt (actor.rs
        * `bounded_excerpt`), so an over-long refusal arrives with `[… N chars elided …]` between the kept
        * halves: the words render verbatim, the marker dimmed; quoted refs render as copyable code (F-255-04).
        * Omitted (`omitFailure`) when the surface already shows the same text — the gate prompt quotes it, a
        * rejected unit's denial_reason frames it — so the refusal reads once (F-255-02). */}
      {view.failure !== null && !omitFailure && (
        <p data-testid="deliver-lift-failure" style={{ color: 'var(--status-fail)' }}>
          {splitElided(view.failure).map((segment, s) =>
            s % 2 === 1 ? (
              <span key={`elided-${s}`} data-testid="deliver-lift-failure-elided" style={{ color: 'var(--ink-dim)' }}>
                {' '}
                {segment}
                {' '}
              </span>
            ) : (
              splitBackticks(segment).map((part, i) =>
                i % 2 === 1 ? (
                  <code key={`${s}-${i}`} className="px-1 rounded" style={{ background: 'var(--surface-rail)', color: 'var(--ink-high)' }}>
                    {part}
                  </code>
                ) : (
                  <span key={`${s}-${i}`}>{part}</span>
                ),
              )
            ),
          )}
        </p>
      )}
    </div>
  );
}
