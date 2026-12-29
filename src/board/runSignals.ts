/**
 * HOW A JOB WENT, as crew counts it (`SessionView.signals`; crew api-types 0.249.0): steps, time, tokens, source reads and
 * the approved learnings in its brief. Crew words the facts (`lines`) and Studio shows them as sent. It adds no number,
 * no score and no judgement; it only names what is missing, so an absent line is never read as "nothing happened".
 *
 * A crew from before the field sends nothing here, and Studio shows nothing.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface RunSignalsView {
  /** Crew's sentences, as sent. */
  lines: string[];
  /** Said by Studio: what the record does not hold, by reason. */
  missing: string[];
}

/** The parts, in the order they are named. */
const PART: ReadonlyArray<readonly [string, string]> = [
  ['work', 'steps'], ['firstTry', 'steps that passed on the first try'], ['time', 'time'], ['tokens', 'tokens'],
  ['sourceReads', 'data sources read'], ['learningsInBrief', 'approved learnings in the brief'],
];
const REASON: ReadonlyArray<readonly [string, string]> = [
  ['not_recorded', 'Not recorded'],
  ['still_running', 'Known when the job has ended'],
  ['record_unreadable', 'Can’t be read now'],
  ['record_incomplete', 'Not known, because part of the job’s record is missing'],
];

/** The facts of a job as crew sent them; `null` when it sent none, or a shape Studio cannot read. */
export function runSignalsOf(view: unknown): RunSignalsView | null {
  const s = isRecord(view) ? view['signals'] : undefined;
  if (!isRecord(s) || !Array.isArray(s['lines']) || !isRecord(s['empty'])) return null;
  const lines = s['lines'].filter((l): l is string => typeof l === 'string' && l !== '');
  if (s['learningsInBrief'] === 0) lines.push('No approved learnings were in the brief.');
  const empty = s['empty'];
  const named = PART.filter(([key]) => typeof empty[key] === 'string');
  const known = new Set(REASON.map(([reason]) => reason));
  const missing = REASON.flatMap(([reason, words]) => {
    // A reason a newer crew adds is still a missing fact: said as not recorded.
    const parts = named.filter(([key]) => empty[key] === reason || (reason === 'not_recorded' && !known.has(empty[key] as string))).map(([, name]) => name);
    return parts.length === 0 ? [] : [`${words}: ${parts.join(', ')}.`];
  });
  return lines.length + missing.length === 0 ? null : { lines, missing };
}

/** The campaign a job belongs to, from the id the engine gives its jobs (`<campaign>:<node>:a<attempt>`); else `null`. */
export function campaignOf(runId: string): string | null {
  return /^([^:]+):[^:]+:a\d+$/.exec(runId)?.[1] ?? null;
}

export const PROJECT_RULES_NOT_IN_FORCE =
  'The rules of its project were not in force when this job was planned: this version of the engine starts the jobs of a campaign outside any project.';

/** Whether crew recorded that this campaign's project was NOT applied. No such record, or an older crew's: `false`. */
export function projectNotApplied(entries: ReadonlyArray<{ detail?: unknown }>, campaign: string): boolean {
  const launch = entries.find((e) => isRecord(e.detail) && e.detail['campaignId'] === campaign);
  return launch !== undefined && isRecord(launch.detail) && launch.detail['projectApplied'] === false;
}
