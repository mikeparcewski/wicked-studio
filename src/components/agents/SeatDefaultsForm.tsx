import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { apiStatus, isRouteUnsupported, readErrorKind } from '../../api/errors.js';
import { readAgentModels, type AgentModelCatalog } from '../../api/rigorPreview.js';
import { MODEL_ID, readSeatProviders, saveSeatDefaults, seatDefaultsOf, type SeatDefaults, type SeatProvider } from '../../api/seatDefaults-wire.js';
import { helperNotInstalled } from '../../board/agentsCopy.js';
import { authOf, type AgentRow } from '../../board/agentsModel.js';
import { isReviewerOnly, seatLabel } from '../../board/seatNames.js';
import { isProfileKey } from '../../store/composerSeats.js';
import { setCachedRoster } from '../../store/rosterCache.js';
import { CalmButton, CalmSection } from '../calm/Calm.js';
import { OverflowMenu, type MenuItem } from '../ui/OverflowMenu.js';
import { TechDetails } from '../ui/TechDetails.js';

/**
 * ADD OR CHANGE A NAMED HELPER: one more helper on a tool that is already here, with its own name, model and effort
 * (crew's managed seats, `/seat-defaults`). A failed save keeps the form as typed. Crew has no delete and keeps a
 * helper's tool, and checks no name for a double, so the form says the first two and does the third.
 */

type Effort = NonNullable<SeatDefaults['effort']>;
export const EFFORT_WORD: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Maximum' };

/** Studio drops these endings from every helper's name (`seatLabel`), so it could not show one. */
const OWN_LABEL = /\((?:judge|reviewer|council|stand-in)\)\s*$/i;

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** One labelled choice with the picker the rest of Studio uses. Its name carries the choice, so it is read out too. */
function Pick({ label, text, items, testId }: { label: string; text: string; items: readonly MenuItem[]; testId: string }): React.ReactElement {
  return (
    <div>
      <p className="wk-field-label">{label}</p>
      <OverflowMenu label={`${label}: ${text}`} text={text} tone="secondary" items={items} data-testid={testId} />
    </div>
  );
}

interface Problem { field: 'name' | 'model' | null; text: string; raw?: string }

function saveProblem(error: unknown, tool: string): Problem {
  const status = apiStatus(error);
  const raw = error instanceof Error ? error.message : String(error);
  if (readErrorKind(error) === 'offline') return { field: null, text: 'Studio lost its connection, so it can’t tell whether this was saved. Your entries are still here. Try again: Studio checks first, so you won’t get it twice.' };
  if (status === 403) return { field: null, text: 'Only a person with operator rights can add or change helpers here. Nothing was saved. Ask whoever runs this studio.' };
  if (isRouteUnsupported(error)) return { field: null, text: 'This version of studio’s service can’t add helpers yet. Update wicked-crew, then try again. Nothing was saved.' };
  if (status === 404) return { field: null, text: 'This helper is no longer there, so nothing was saved. Cancel, then add it again.' };
  if (status === 400) return { field: null, text: `Studio’s service didn’t accept these settings for ${tool}. Nothing was saved. Try another model or effort, or ${tool}’s own default.`, raw };
  return { field: null, text: 'Studio couldn’t save this helper. Your entries are still here, so you can try again.', raw };
}

export function SeatDefaultsForm({ seat, rows, onClose, onSaved, onRefused, openHelper }: {
  /** The helper to change, or null for a new one. */
  seat: { key: string; defaults: SeatDefaults | undefined } | null;
  rows: readonly AgentRow[];
  onClose: () => void;
  onSaved: (key: string, name: string) => Promise<void>;
  onRefused: () => void;
  /** Open a helper's dialog over the form (its sign-in). */
  openHelper: (key: string) => void;
}): React.ReactElement {
  const id = useId();
  const [providers, setProviders] = useState<SeatProvider[] | null>(null);
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [tool, setTool] = useState(seat?.defaults?.provider.key ?? '');
  const [name, setName] = useState(seat?.defaults?.name ?? '');
  const [model, setModel] = useState(seat?.defaults?.model ?? '');
  const [typing, setTyping] = useState(false);
  const [effort, setEffort] = useState<Effort | ''>(seat?.defaults?.effort ?? '');
  /** The tool's models: `undefined` while they are read, `null` when they could not be. */
  const [catalog, setCatalog] = useState<AgentModelCatalog | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  /** Asked to save while the tools were still being read. Any further typing takes that back: it may be half done. */
  const [waiting, setWaiting] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The last save got no answer, so it may have landed. */
  const unsure = useRef(false);
  const nameField = useRef<HTMLInputElement | null>(null);
  const modelField = useRef<HTMLInputElement | null>(null);

  const chosen = providers?.find((p) => p.key === tool);
  const toolRow = rows.find((r) => r.key === tool);
  const toolName = toolRow?.name ?? chosen?.name ?? tool;
  // The list was read when the form opened; a sign-in since then shows on the tool's row.
  const auth = toolRow === undefined ? null : authOf(toolRow.seat);
  const ready = chosen !== undefined && (chosen.ready || auth === 'signed_in' || auth === 'not_required');
  const signedOut = auth === 'signed_out' && toolRow !== undefined && !helperNotInstalled(toolRow);
  const listsModels = ready && chosen.modelCatalog;

  useEffect(() => { nameField.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    setProvidersError(null);
    void readSeatProviders(controller.signal).then(({ providers: list }) => { if (!controller.signal.aborted) setProviders(list); }, (error: unknown) => {
      if (controller.signal.aborted) return;
      setProvidersError(isRouteUnsupported(error) ? 'This version of studio’s service can’t add helpers yet. Update wicked-crew, then try again.'
        : 'Studio couldn’t read which tools you can use.');
    });
    return () => controller.abort();
  }, [tries]);

  useEffect(() => {
    setCatalog(undefined);
    if (!listsModels) return;
    const controller = new AbortController();
    void readAgentModels(tool, controller.signal).then((list) => {
      if (!controller.signal.aborted) setCatalog(Array.isArray(list?.models) ? list : null);
    }, () => { if (!controller.signal.aborted) setCatalog(null); });
    return () => controller.abort();
  }, [tool, listsModels]);

  const models = catalog?.models ?? [];
  const defaultModel = models.find((m) => m.id === catalog?.defaultModel)?.label ?? catalog?.defaultModel ?? null;

  const ownDefault = `${toolName}’s own default${defaultModel === null ? '' : ` (${defaultModel})`}`;
  const chooseModel = (next: string, typed = false): void => {
    setTyping(typed);
    setModel(next);
    if (problem?.field === 'model') setProblem(null);
  };
  // Crew names only the tools whose model it can set (not Antigravity): say it, rather than leave one out of the list.
  const once = providers === null ? [] : rows.filter((r) => !isProfileKey(r.key) && !isReviewerOnly(r.seat) && !helperNotInstalled(r)
    && !providers.some((p) => p.key === r.key)).map((r) => r.name);

  const refuse = (p: Problem): void => {
    setProblem(p);
    (p.field === 'name' ? nameField : p.field === 'model' ? modelField : null)?.current?.focus();
  };

  const save = async (): Promise<void> => {
    if (saving) return;
    if (tool === '') return refuse({ field: null, text: 'Choose an AI tool.' });
    // Enter can come before the tools are read: the save waits for them instead of doing nothing.
    if (providers === null && providersError === null) { setWaiting(true); return; }
    if (chosen === undefined) return refuse({ field: null, text: `Studio can’t save this helper until it can read what ${toolName} takes.` });
    const defaults: SeatDefaults = {
      name: name.trim(), provider: { kind: 'cli', key: tool }, model: model.trim() || null,
      effort: effort !== '' && chosen.efforts.includes(effort) ? effort : null,
    };
    if (defaults.name === '') return refuse({ field: 'name', text: 'Give this helper a name.' });
    if (OWN_LABEL.test(defaults.name)) return refuse({ field: 'name', text: 'Studio uses that ending for its own labels. Choose a name without it.' });
    if (typing && defaults.model === null) return refuse({ field: 'model', text: 'Type a model ID, or choose a model from the list.' });
    if (defaults.model !== null && !MODEL_ID.test(defaults.model)) return refuse({ field: 'model', text: 'A model ID has no spaces: only letters, digits and . _ : / -' });
    const twin = (taken: readonly { key: string; name: string }[]): Problem | null => {
      const other = taken.find((t) => t.key !== seat?.key && same(t.name, defaults.name));
      return other === undefined ? null : { field: 'name', text: `You already have a helper called ${other.name}. Choose another name.` };
    };
    const known = unsure.current && seat === null ? null : twin(rows);
    if (known !== null) return refuse(known);
    setSaving(true);
    setProblem(null);
    try {
      if (unsure.current && seat === null) {
        const { roster } = await api.getRoster();
        setCachedRoster(roster);
        const landed = roster.find((s) => {
          const d = seatDefaultsOf(s);
          return d !== undefined && d.name === defaults.name && d.provider.key === tool && d.model === defaults.model && d.effort === defaults.effort;
        });
        if (landed !== undefined) { await onSaved(landed.key, defaults.name); return; }
        unsure.current = false;
        const now = twin(roster.map((s) => ({ key: s.key, name: seatLabel(s) })));
        if (now !== null) { refuse(now); return; }
      }
      const entry = await saveSeatDefaults(defaults, seat?.key);
      await onSaved(entry.key, defaults.name);
    } catch (error) {
      const p = saveProblem(error, toolName);
      const status = apiStatus(error) ?? 0;
      if (status === 0 || status >= 500) unsure.current = true;
      if (status === 403) onRefused();
      setProblem(p);
    } finally {
      setSaving(false);
    }
  };

  const saveNow = useRef(save);
  useEffect(() => { saveNow.current = save; });
  useEffect(() => {
    if (!waiting || (providers === null && providersError === null)) return;
    setWaiting(false);
    void saveNow.current();
  }, [waiting, providers, providersError]);
  const busy = saving || waiting;

  const invalid = (field: 'name' | 'model'): { 'aria-invalid'?: true; 'aria-describedby'?: string } =>
    problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : {};
  const line = problem === null ? null : (
    <div role="alert" id={`${id}-problem`} data-testid="agents-seat-error">
      <p className="wk-field-note wk-field-note--bad">{problem.text}</p>
      {problem.raw !== undefined && <TechDetails text={problem.raw} />}
    </div>
  );

  return (
    <CalmSection label={seat === null ? 'Add a helper' : `Change ${seat.defaults?.name ?? 'this helper'}`}>
      <form className="wk-seat-form" data-testid="agents-seat-form" noValidate onChange={() => setWaiting(false)} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div>
          <label className="wk-field-label" htmlFor={`${id}-name`}>Name</label>
          <input ref={nameField} id={`${id}-name`} data-testid="agents-seat-name" className="wk-field" maxLength={80} autoComplete="off" value={name} {...invalid('name')}
            onChange={(e) => { setName(e.target.value); if (problem?.field === 'name') setProblem(null); }} />
          {problem?.field === 'name' && line}
        </div>
        {seat === null ? (
            <Pick label="AI tool" testId="agents-seat-tool"
              text={chosen !== undefined ? toolName : providers === null && providersError === null ? 'Reading your tools…' : 'Choose a tool'}
              items={(providers ?? []).map((p) => ({ id: p.key, label: rows.find((r) => r.key === p.key)?.name ?? p.name, checked: p.key === tool, onSelect: () => {
                if (p.key === tool) return;
                setTool(p.key); setModel(''); setTyping(false); setEffort(''); setProblem(null);
              } }))} />
        ) : (
          <div>
            <p className="wk-field-label">AI tool</p>
            <p className="wk-seat-form-fixed" data-testid="agents-seat-tool-fixed">{toolName}</p>
          </div>
        )}
        {seat !== null && providers === null && providersError === null && <p className="wk-field-note" role="status" data-testid="agents-seat-loading">{`Reading ${toolName}’s settings…`}</p>}
        {providersError !== null && (
          <div role="alert" data-testid="agents-seat-tools-error">
            <p className="wk-field-note wk-field-note--bad">{providersError}</p>
            <CalmButton onClick={() => setTries((n) => n + 1)}>Try again</CalmButton>
          </div>
        )}
        {providers !== null && tool !== '' && chosen === undefined && <p role="alert" className="wk-field-note wk-field-note--bad">{`${toolName} isn’t available on this computer now, so this helper can’t be changed.`}</p>}
        {chosen !== undefined && (
          <>
            {!ready && (
              <div data-testid="agents-seat-not-ready">
                <p className="wk-field-note">{signedOut ? `${toolName} is signed out. You can save this helper now, but it can’t work until you sign in to ${toolName}.`
                  : `${toolName} isn’t ready. You can save this helper now, but it can’t work until ${toolName} does.`}</p>
                <CalmButton testId="agents-seat-signin" onClick={() => openHelper(tool)}>{signedOut ? `Sign in to ${toolName}` : `See what ${toolName} needs`}</CalmButton>
              </div>
            )}
            <div>
              <Pick label="Model" testId="agents-seat-model" text={typing ? 'Type a model ID' : model === '' ? ownDefault : models.find((m) => m.id === model)?.label ?? model}
                items={[
                  { id: 'default', label: ownDefault, checked: !typing && model === '', onSelect: () => chooseModel('') },
                  ...(model === '' || typing || models.some((m) => m.id === model) ? [] : [{ id: `model-${model}`, label: model, checked: true, onSelect: () => undefined }]),
                  ...models.map((m) => ({ id: `model-${m.id}`, label: m.label, checked: !typing && model === m.id, onSelect: () => chooseModel(m.id) })),
                  { id: 'type', label: 'Type a model ID…', checked: typing, onSelect: () => { if (!typing) chooseModel('', true); } },
                ]} />
              <p className="wk-field-note" role="status">{!listsModels ? '' : catalog === undefined ? `Reading ${toolName}’s models…`
                : catalog === null ? `Studio couldn’t read ${toolName}’s models. You can type a model ID.` : ''}</p>
            </div>
            {typing && (
              <div>
                <label className="wk-field-label" htmlFor={`${id}-model-id`}>Model ID</label>
                <input autoFocus ref={modelField} id={`${id}-model-id`} data-testid="agents-seat-model-id" className="wk-field" maxLength={128} autoComplete="off" autoCapitalize="none" spellCheck={false}
                  value={model} {...invalid('model')} onChange={(e) => { setModel(e.target.value); if (problem?.field === 'model') setProblem(null); }} />
                <p className="wk-field-note">{`As ${toolName} writes it. Studio can’t check that it exists.`}</p>
                {problem?.field === 'model' && line}
              </div>
            )}
            {chosen.efforts.length > 0 && (
              <Pick label="Effort" testId="agents-seat-effort" text={effort === '' ? `${toolName}’s own default` : EFFORT_WORD[effort]} items={[
                { id: 'default', label: `${toolName}’s own default`, checked: effort === '', onSelect: () => setEffort('') },
                ...chosen.efforts.map((x) => ({ id: x, label: EFFORT_WORD[x] ?? x, checked: effort === x, onSelect: () => setEffort(x) })),
              ]} />
            )}
          </>
        )}
        {seat === null && chosen !== undefined && (
          <p className="wk-field-note" data-testid="agents-seat-shared">{`Helpers on ${toolName} share its sign-in and usage limits, and never count as independent reviewers of each other’s work.`}</p>
        )}
        {problem !== null && problem.field === null && line}
        <div className="wk-calm-row-acts">
          <button type="submit" data-testid="agents-seat-save" className="wk-calm-btn wk-calm-btn--primary" disabled={busy} aria-busy={busy}>
            {waiting ? `Reading ${toolName}’s settings…` : saving ? 'Saving…' : seat === null ? 'Add helper' : 'Save'}
          </button>
          <CalmButton testId="agents-seat-cancel" onClick={onClose} disabled={saving}>Cancel</CalmButton>
        </div>
        <ul className="wk-seat-form-notes">
          <li data-testid="agents-seat-keeps-tool">You can’t change a helper’s tool. For another tool, add another helper.</li>
          <li data-testid="agents-seat-no-delete">{`A helper can’t be deleted yet. To stop using one, open it and turn off “Use ${name.trim() || 'this helper'} for new work”.`}</li>
          {seat === null && once.length > 0 && <li data-testid="agents-seat-once">{`${once.join(' and ')} can’t be added a second time yet.`}</li>}
        </ul>
      </form>
    </CalmSection>
  );
}
