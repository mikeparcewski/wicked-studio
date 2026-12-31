import { healthText } from '../board/rowHeadline.js';
import { useWatchCoverage } from '../hooks/useRunCoverage.js';
import { gateLine, useWatchStore } from '../store/watch.js';
import type { Review } from '../board/reviewResult.js';
import { TechDetails } from './ui/TechDetails.js';

/**
 * The watch registry's lines on surfaces that already exist (DES-TRIGGER-REGISTRY-001 §4.10, TR-W8).
 * Each renders NOTHING when there is nothing to say: an absent check never reads as "checked".
 */

/** One quiet line on an open gate's card: a finding the registry attached to the gate. */
export function WatchGateLine({ runId, ord }: { runId: string; ord?: number | null }): React.ReactElement | null {
  const line = useWatchStore((s) => gateLine(s.fold, runId, ord));
  if (line === null) return null;
  return <p data-testid="watch-gate-line" className="wk-watch-gate-line">{healthText(line)}</p>;
}

/** The record and details share one stage-bound Watch snapshot. */
export function WatchRunLines({ runId, jumped, onBack, isTerminal, endedMs, review, stage = '' }: {
  runId: string;
  /** Who reviewed the job, as the service says it. */
  review?: Review;
  jumped: boolean;
  onBack?: () => void;
  isTerminal: boolean;
  endedMs: number | null;
  stage?: string;
}): React.ReactElement | null {
  const { summary, error } = useWatchCoverage(runId, isTerminal, endedMs, stage, true, review);
  const errorLine = error !== null ? 'Couldn’t read what was checked on this run.' : null;

  if (errorLine === null && summary === null && !jumped) return null;
  return (
    <div className="wk-watch-run-lines">
      {jumped && (
        <p data-testid="watch-jumped" className="wk-watch-jumped">
          You jumped in from Nerve Center.
          {onBack !== undefined && (
            <button type="button" data-testid="watch-jump-back" onClick={onBack} className="wk-since-toggle">Back to Nerve Center</button>
          )}
        </p>
      )}
      {errorLine !== null && <p data-testid="watch-coverage" className="wk-watch-coverage">{errorLine}</p>}
      {error !== null && <TechDetails data-testid="watch-coverage-error" text={healthText(error)} />}
      {summary !== null && (
        <>
          <p data-testid="watch-coverage" className="wk-watch-coverage">{healthText(summary.line)}</p>
          <TechDetails data-testid="watch-coverage-reasons" summary="Coverage details" text={summary.reasons.map(healthText)} />
        </>
      )}
    </div>
  );
}
