import { useEffect, useState } from 'react';
import { describeReviewStop, isRigorProfile, readRigor, readRigorEvidence, requestAdvisory, requestHandoff, rigorLabel, setRunRigor } from '../../api/rigorPreview.js';
import { OpinionReply } from './OpinionReply.js';

type Evidence = Awaited<ReturnType<typeof readRigorEvidence>>;
type Capabilities = Awaited<ReturnType<typeof readRigor>>;

const evidenceLabels = {
  E0: 'Machine check', E1: 'Self-check', E2: 'Stand-in', E3: 'Independent review', E4: 'Operator decision',
  unverified: 'Review unverified',
} as const;

export function RigorRunPanel({ runId, running, publishedVersion }: {
  runId: string; running: boolean; publishedVersion?: number;
}): React.ReactElement | null {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [destination, setDestination] = useState('');
  const [adviser, setAdviser] = useState('');
  const [question, setQuestion] = useState('');
  const [opinions, setOpinions] = useState<{ key: string; name: string; chatId: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void readRigor(controller.signal, runId).then((value) => {
      // Job launch profiles alone do not provide the per-app evidence,
      // handoff and review endpoints used by this panel.
      if (!controller.signal.aborted && Array.isArray(value.profiles) && value.profiles.some(isRigorProfile)) {
        setCapabilities(value);
      }
    }, () => undefined);
    return () => controller.abort();
  }, [runId]);

  useEffect(() => {
    if (!expanded || capabilities === null) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const value = await readRigorEvidence(runId, controller.signal);
        if (!controller.signal.aborted) setEvidence(value);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Evidence could not be loaded.');
      } finally {
        if (running && !controller.signal.aborted) timer = setTimeout(() => { void read(); }, 2500);
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [capabilities, expanded, runId, running]);

  async function changeProfile(value: string) {
    if (!isRigorProfile(value) || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await setRunRigor(runId, value);
      const profile = isRigorProfile(result.profile) ? result.profile : value;
      setEvidence((previous) => ({ ...previous, requested: { ...previous?.requested, profile } }));
      setNotice(result.effective_from_unit === undefined ? `${rigorLabel[profile]} applies to later steps.`
        : `${rigorLabel[profile]} applies from step ${result.effective_from_unit}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change rigor.');
    } finally {
      setBusy(false);
    }
  }

  async function handoff() {
    if (destination === '' || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await requestHandoff(runId, destination, 'next_safe');
      if (result.state === 'done') {
        const lead = result.lead ?? destination;
        setEvidence((previous) => ({ ...previous, actual: { ...previous?.actual, lead } }));
        setDestination('');
        setNotice(`Lead switched to ${lead} at a checkpoint.${result.warning?.why ? ` ${result.warning.why}` : ''}`);
      } else if (result.state === 'scheduled') {
        setNotice(`Switch to ${destination} scheduled for the next safe checkpoint.`);
      } else {
        setError(result.refused?.why ?? 'The run did not accept the handoff.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not switch agents.');
    } finally {
      setBusy(false);
    }
  }

  async function askAdviser() {
    if (adviser === '' || question.trim() === '' || busy) return;
    setBusy(true);
    setError('');
    try {
      const { advisory } = await requestAdvisory(runId, adviser, question.trim());
      if (advisory?.kind !== 'advisory' || advisory.counted !== false || !advisory.thread) {
        throw new Error('The service did not open an advisory thread.');
      }
      const chatId = advisory.thread;
      setOpinions((previous) => [...previous, { key: adviser, name: adviser, chatId }]);
      setQuestion('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not ask for an opinion.');
    } finally {
      setBusy(false);
    }
  }

  if (capabilities === null) return null;
  const profiles = Array.isArray(capabilities.profiles) ? capabilities.profiles.filter(isRigorProfile) : [];
  const seats = Array.isArray(capabilities.seats?.ready) ? capabilities.seats.ready : [];
  const alternatives = seats.filter((seat) => seat !== evidence?.actual?.lead);
  const canHandoff = !running && seats.length > 1 && alternatives.length > 0 && capabilities.handoff?.supported === true
    && capabilities.handoff.modes?.includes('user') === true;
  const requested = evidence?.requested?.profile;
  const publish = evidence?.publish;
  const publishStop = publish?.attempts?.at(-1)?.stop ?? publish?.readiness_stop;
  return (
    <details className="wk-rigor-run" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>Rigor and run evidence{requested !== undefined ? ` · ${rigorLabel[requested]}` : ''}</summary>
      {capabilities.seats?.line && <p>{capabilities.seats.line}</p>}
      {profiles.length > 0 && requested !== undefined && <label>
        Rigor <select aria-label="Rigor" value={requested} disabled={busy} onChange={(event) => { void changeProfile(event.target.value); }}>
          {profiles.map((value) => <option key={value} value={value}>{rigorLabel[value]}</option>)}
        </select>
      </label>}
      {canHandoff && <div className="wk-rigor-handoff">
        <label>Next lead <select aria-label="Next lead" value={destination} disabled={busy} onChange={(event) => setDestination(event.target.value)}>
          <option value="">Choose an agent</option>
          {alternatives.map((seat) => <option key={seat}>{seat}</option>)}
        </select></label>
        <button type="button" className="wk-btn wk-btn--quiet" disabled={busy || destination === ''} onClick={() => { void handoff(); }}>
          Switch at checkpoint
        </button>
      </div>}
      {seats.length > 1 && alternatives.length > 0 && (
        <details className="wk-rigor-advisory">
          <summary>Ask for an opinion</summary>
          <label>Adviser <select aria-label="Adviser" value={adviser} disabled={busy} onChange={(event) => setAdviser(event.target.value)}>
            <option value="">Choose an agent</option>
            {alternatives.map((seat) => <option key={seat}>{seat}</option>)}
          </select></label>
          <label>Question <input value={question} onChange={(event) => setQuestion(event.target.value)} /></label>
          <button className="wk-btn wk-btn--quiet" type="button" disabled={busy || adviser === '' || question.trim() === ''}
            onClick={() => { void askAdviser(); }}>Ask for an advisory opinion</button>
          {opinions.map((opinion) => <OpinionReply opinion={opinion} key={opinion.chatId} />)}
        </details>
      )}
      {notice !== '' && <p role="status">{notice}</p>}
      {error !== '' && <p role="alert">{error}</p>}
      {evidence?.floor?.explain && <p>{evidence.floor.explain}</p>}
      {evidence?.minimum?.map((item, index) => (
        <p key={index}>{[item.role, item.class, item.source].filter(Boolean).join(' · ')}</p>
      ))}
      {evidence?.actual?.units?.length ? <ul aria-label="Recorded results">
        {evidence.actual.units.map((unit, index) => (
          <li key={index}>
            {[unit.role, unit.seat, unit.evidence === 'E3' && unit.counted_as_independent !== true
              ? 'Review unverified'
              : unit.evidence ? evidenceLabels[unit.evidence] : unit.kind?.replaceAll('_', ' ')].filter(Boolean).join(' · ')}
            {unit.evidence === undefined && unit.counted_as_independent === true ? ' · Marked as independent, no evidence recorded' : ''}
            {unit.checks?.length ? ` · ${unit.checks.join(', ')}` : ''}
            {typeof unit.tokens === 'number' ? ` · ${unit.tokens} tokens` : ''}
            {unit.tokens && typeof unit.tokens === 'object' && unit.tokens.fresh !== undefined ? ` · ${unit.tokens.fresh} fresh tokens` : ''}
            {typeof unit.seconds === 'number' ? ` · ${unit.seconds}s` : ''}
          </li>
        ))}
      </ul> : evidence !== null && <p>No results recorded yet.</p>}
      {evidence?.escalations?.map((event, index) => event.why && <p key={index}>{event.why}</p>)}
      {evidence?.omitted?.map((item, index) => item.why && <p key={index}>{item.why}</p>)}
      {publishedVersion !== undefined && <p>Published version {publishedVersion}.</p>}
      {publish?.state === 'refused' && <p>
        <strong>Publish blocked.</strong>{publishStop && ` ${describeReviewStop(publishStop)}`}
      </p>}
      {publish?.state === 'launched' && (running || publishedVersion === undefined) && <p>Publish run started. See its result in the conversation.</p>}
      {evidence?.missing?.map((item, index) => (
        <p key={index}>{item.unlocks ?? [item.role, item.needs ?? item.need].filter(Boolean).join(' · ')}{' '}
          <a className="wk-link" href="/agents">Open Agents</a>
        </p>
      ))}
    </details>
  );
}
