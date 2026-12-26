import type { SteeringRule } from '../../api/steering.js';

/** Someone else changed what this person was editing: both values, side by side, and nothing sent. */
export interface RuleConflictView {
  id: string;
  fields: { name: string; mine: string; theirs: string }[];
  /** The rule was retired meanwhile: there is nothing to save onto. */
  retired: boolean;
}

const WORDS: Readonly<Record<string, string>> = { applies_to: 'Applies to', excludes: 'Excludes', steering_type: 'Type' };
const fieldWord = (f: string): string => WORDS[f] ?? f.charAt(0).toUpperCase() + f.slice(1).replace(/_/g, ' ');

function valueWords(v: unknown): string {
  if (v === undefined || v === null || v === '') return '(empty)';
  if (Array.isArray(v)) return v.length === 0 ? '(none)' : v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ');
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** `prev`: the rule the edit began from; `mine`: what this person made of it; `current`: the rule as it is now. */
export function ruleConflictOf(mine: SteeringRule, prev: SteeringRule, current: SteeringRule, fields: readonly string[]): RuleConflictView {
  const of = (r: SteeringRule, f: string): unknown => (r as unknown as Record<string, unknown>)[f];
  const retired = fields.includes('retired');
  // A retired rule names no field that "moved": every field this person changed is shown, so no words are lost.
  const shown = retired ? Object.keys(mine).filter((f) => JSON.stringify(of(mine, f)) !== JSON.stringify(of(prev, f))) : fields;
  return { id: current.id, retired, fields: shown.map((f) => ({ name: f, mine: valueWords(of(mine, f)), theirs: valueWords(of(current, f)) })) };
}

/**
 * What "Save mine instead" stands for: the rule as this person made it and the current values it would write over. A
 * choice counts only while this is still exactly what was on screen; anything else is a new conflict, shown again.
 */
export function shownConflict(mine: SteeringRule, current: SteeringRule, fields: readonly string[]): string {
  const of = (f: string): unknown => (current as unknown as Record<string, unknown>)[f] ?? null;
  return JSON.stringify([mine, [...fields].sort().map((f) => [f, of(f)])]);
}

export function RuleConflict({ conflict, onMine, onTheirs }: { conflict: RuleConflictView; onMine: () => void; onTheirs: () => void }): React.ReactElement {
  return (
    <div role="alert" data-testid="rule-conflict" data-rule-id={conflict.id} className="wk-rule-conflict">
      <p><b>{conflict.retired ? `${conflict.id} was retired while you were editing it.` : `Someone else changed ${conflict.id} while you were editing it.`}</b> Nothing of yours was saved.</p>
      <dl>
        {conflict.fields.map((f) => (
          <div key={f.name}>
            <dt>{fieldWord(f.name)}</dt>
            <dd data-testid="rule-conflict-mine"><b>Yours:</b> {f.mine}</dd>
            <dd data-testid="rule-conflict-theirs"><b>Now:</b> {f.theirs}</dd>
          </div>
        ))}
      </dl>
      {!conflict.retired && <button type="button" data-testid="rule-conflict-use-mine" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={onMine}>Save mine instead</button>}{' '}
      <button type="button" data-testid="rule-conflict-keep" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={onTheirs}>{conflict.retired ? 'Close' : 'Keep theirs'}</button>
    </div>
  );
}
