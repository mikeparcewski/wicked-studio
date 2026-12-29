import { reviewLine, type Review } from '../board/reviewResult.js';
import { useDisplayText } from '../hooks/useHomePath.js';

/**
 * Who reviewed the work, in the service's own words, on every page (`board/reviewResult.ts`). The tint is the class the
 * service names. The rating stands beside the words, never inside them. `full` adds its explanation and says the REQUIRED review and a judge apart, each on its own line.
 */
export function ReviewLine({ review, full = false }: { review: Review; full?: boolean }): React.ReactElement | null {
  const showText = useDisplayText();
  const line = reviewLine(review);
  if (line === null) return null;
  return (
    <span data-review={review == null ? 'unknown' : review.reviewed ? 'reviewed' : 'open'} {...(review?.version != null ? { 'data-review-table': review.version } : {})}>
      <span className={`wk-review wk-review--${review?.tone ?? 'neutral'}`} {...(review?.explanation ? { title: showText(review.explanation) } : {})}>{showText(line)}</span>
      {review?.rating != null && <span className="wk-review-rating">{showText(review.rating)}</span>}
      {full && review != null && [review.explanation, review.required?.words, review.judge?.words].filter((x): x is string => x !== undefined && x !== '')
        .map((x) => <span key={x} className="wk-review-note">{showText(x)}</span>)}
    </span>
  );
}
