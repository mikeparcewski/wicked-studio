import { useCallback, useEffect, useRef, useState } from 'react';
import {
  readDeliveryBypass, readMayGovern, readReviewMinimum, saveDeliveryBypass, saveReviewMinimum, type SwitchRead,
} from '../api/governanceSwitches.js';
import { sharedKinds } from '../api/shared-wire.js';
import { useSharedRefresh } from '../hooks/useSharedRefresh.js';
import { Switch } from './ui/Switch.js';

/**
 * One switch of the organization. What it shows is what counts. It moves only after crew saved it, and a refused change
 * is followed by a fresh read, never by a second try. `read` and `save` stay the same function while the scope does.
 */
function GovernanceSwitch({ name, label, meaning, read: readIt, save: saveIt }: {
  name: string;
  label: string;
  /** What the switch does, as it stands now. */
  meaning: (on: boolean) => string;
  read: () => Promise<SwitchRead>;
  save: (on: boolean, sequence: number) => Promise<string | null>;
}): React.ReactElement | null {
  const [read, setRead] = useState<SwitchRead | null>(null);
  const [may, setMay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  /** What a screen reader hears after a change; the region is there before it speaks. */
  const [done, setDone] = useState('');
  // Only the newest read is shown: one for another project, or begun before a save, is dropped.
  const turn = useRef(0);
  /** The scope on the page: a save's answer counts for the one it was pressed on. Not `turn`: crew announces the save itself, and that read may be faster. */
  const shown = useRef(readIt);
  shown.current = readIt;
  const load = useCallback(async (): Promise<void> => {
    const mine = ++turn.current;
    const next = await readIt();
    if (mine === turn.current) setRead(next);
  }, [readIt]);
  useEffect(() => {
    let live = true;
    setRead(null);
    setSaid(null);
    setDone('');
    setBusy(false);
    void load();
    void readMayGovern().then((v) => { if (live) setMay(v); });
    return () => { live = false; turn.current += 1; };
  }, [load]);
  useSharedRefresh(sharedKinds('rule'), load);

  if (read === null) return null;
  const save = async (on: boolean): Promise<void> => {
    if (busy || read.why !== null) return;
    setBusy(true);
    setSaid(null);
    setDone('Saving…');
    const refused = await saveIt(on, read.sequence);
    if (shown.current !== readIt) return;
    await load();
    if (shown.current !== readIt) return;
    setSaid(refused);
    setDone(refused === null ? 'Saved.' : '');
    setBusy(false);
  };
  const why = read.why ?? (may ? null : 'Only an administrator can change this.');
  const note = [meaning(read.on), read.note, why].filter((x) => x != null).join(' ');
  return (
    <div className="wk-governance-switch" data-testid={name}>
      <Switch label={label} data-testid={`${name}-switch`} checked={read.on} onChange={(v) => void save(v)} hint={note} busy={busy} disabled={why === null ? null : note} />
      <p role="status" className="wk-field-note" data-testid={`${name}-done`}>{done}</p>
      {read.again === true && <button type="button" className="wk-btn wk-btn--quiet" data-testid={`${name}-again`} onClick={() => void load()}>Read it again</button>}
      {said !== null && <p role="alert" className="wk-field-note" data-testid={`${name}-said`}>{said}</p>}
    </div>
  );
}

/** "Require review by another agent": the whole installation (no `projectId`), or one project. */
export function ReviewMinimum({ projectId }: { projectId?: string }): React.ReactElement {
  const read = useCallback(() => readReviewMinimum(projectId), [projectId]);
  const save = useCallback((on: boolean, sequence: number) => saveReviewMinimum(on, sequence, projectId), [projectId]);
  return (
    <div>
      <GovernanceSwitch name="review-minimum" label="Require review by another agent" meaning={(on) => (on ? 'On: work waits until another agent has reviewed it.' : 'Off: work can go on without one.')} read={read} save={save} />
      {/* Until a separate review of finished work can count: said here, before anyone turns it on. */}
      <p className="wk-field-note" data-testid="review-minimum-limit">
        Before you turn this on: a review counts only for exactly the work that was reviewed. If finished work changes afterwards, for example when it is brought up to date with the main branch, or if a person edits an app by hand, it can’t be sent. Nobody can approve it instead. The work stays saved. Jobs that started under this rule keep it. If one still waits for another agent after you turn the rule off, a person can let it go on without that review, and the record says so.
      </p>
    </div>
  );
}

/** The installation's two switches, on the Governance page. */
export function GovernanceSwitches(): React.ReactElement {
  return (
    <section aria-label="Review and delivery" className="wk-pg-proj-stack" data-testid="governance-switches">
      <ReviewMinimum />
      <GovernanceSwitch
        name="delivery-bypass"
        label="Allow delivery without a person’s approval when no other agent reviewed the work"
        meaning={(on) => (on
          ? 'On: such work can be pushed, opened as a pull request or published without one.'
          : 'Off: a person approves before such work is pushed, opened as a pull request or published.')}
        read={readDeliveryBypass}
        save={saveDeliveryBypass}
      />
    </section>
  );
}
