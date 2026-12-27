import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ApiError, apiStatus, isRouteAbsent } from '../api/errors.js';
import { LOCAL_SEAT_LABEL, LOCAL_SEAT_WIRE, LOCAL_WIRE_LABEL, type LocalModelBackend, type LocalModelWire, type LocalModelProbe, type LocalModelSeat, type LocalModelsBody, type LocalModelsView } from '../api/localModels.js';
import { SectionTitle } from './ui/PageFrame.js';
import { Skeleton, StateBanner } from './ui/StateBanner.js';
import { TechDetails } from './ui/TechDetails.js';

/**
 * SETTINGS → LOCAL MODELS (core#2204, DES c-localcfg): the model servers on this computer (Ollama, LM Studio, vLLM,
 * litellm) that helpers can run on, declared here instead of in a hand-placed file. Each server: a name, its address,
 * the models it offers, an optional key, and which helpers use it. "Test connection" asks the server from the daemon's
 * computer. A key is set through its own field and is never shown again; only "Key set" is.
 *
 * Writing is the operator's (the daemon answers 403 to anyone else); a daemon whose host environment already names a
 * file (WICKED_LOCAL_MODELS_FILE) keeps it, and this page says so and is read-only.
 */

const NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;
const SEATS: LocalModelSeat[] = ['opencode', 'pi', 'codex', 'claude'];
const WIRES: LocalModelWire[] = ['chat', 'responses', 'messages'];

interface Form {
  /** The saved name being edited; `null` = a new server. */
  orig: string | null;
  name: string;
  baseUrl: string;
  modelsText: string;
  seats: LocalModelSeat[];
  /** What the server speaks: filled from a Test connection, kept from the saved server. */
  wires: LocalModelWire[];
  /** The address `wires` were read for: they apply to no other address (any change away from it clears them). */
  wiresUrl: string;
  defaults: Partial<Record<LocalModelSeat, string>>;
  /** The address the server was saved with (editing only): a key is kept only while it stays. */
  origUrl?: string;
}

/** `wires` go in a payload only for a server that enables a helper beyond chat (Codex, Claude): an older daemon refuses the field, and OpenCode and Pi need nothing but chat. */
function wiresFor(seats: LocalModelSeat[], wires: LocalModelWire[]): { wires?: LocalModelWire[] } {
  return seats.some((s) => LOCAL_SEAT_WIRE[s] !== 'chat') ? { wires } : {};
}

const lines = (t: string): string[] => t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');

function sayRefusal(e: unknown): string {
  const status = apiStatus(e);
  const code = e instanceof ApiError && typeof e.body === 'object' && e.body !== null ? (e.body as Record<string, unknown>)['code'] : undefined;
  if (code === 'local_models_human_only') return 'Only the person who runs this Studio can change local models.';
  if (code === 'pinned') return "This computer's environment already names the local models file, so it can't be changed here.";
  if (code === 'inline_key') return 'Keys are not typed into the server list. Use the key field after the server is saved.';
  // Only the bare route-absent 404 means an older daemon: a 404 the route itself answers (no such server) is its own sentence.
  if (isRouteAbsent(e)) return 'This daemon is older than this Studio and has no local models. Update wicked-crew to use them.';
  void status;
  return e instanceof Error ? e.message : String(e);
}

export function LocalModelsSettings(): React.ReactElement {
  const [view, setView] = useState<LocalModelsView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ said: string; tech: string } | null>(null);
  const [probes, setProbes] = useState<Record<string, LocalModelProbe | 'running'>>({});
  /** The result of testing `url`: it belongs to that address and is shown for no other. */
  const [formProbe, setFormProbe] = useState<{ url: string; result: LocalModelProbe | 'running' } | null>(null);
  const [keyDraft, setKeyDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);

  function load(): void {
    setLoadError(null);
    api.getLocalModels().then(setView).catch((e: unknown) => setLoadError(e));
  }
  // Read once on mount; Try again calls load() itself.
  useEffect(() => { load(); }, []);

  function fail(e: unknown): void {
    setProblem({ said: sayRefusal(e), tech: e instanceof Error ? e.message : String(e) });
  }

  /** The whole declaration as the daemon takes it (replace, never merge), `backends` with `next` applied. */
  function bodyWith(backends: LocalModelBackend[], defaults: LocalModelsView['defaults']): LocalModelsBody {
    return {
      backends: backends.map((b) => ({ name: b.name, baseUrl: b.baseUrl, models: b.models, seats: b.seats, ...wiresFor(b.seats, b.wires), ...(b.key !== undefined ? { key: { ref: b.key.ref } } : {}) })),
      defaults,
    };
  }

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setProblem(null);
    setNote(null);
    try { await work(); } catch (e: unknown) { fail(e); } finally { setBusy(false); }
  }

  function startAdd(): void {
    setProblem(null);
    setFormProbe(null);
    setForm({ orig: null, name: '', baseUrl: 'http://127.0.0.1:11434/v1', modelsText: '', seats: ['opencode', 'pi'], wires: ['chat'], wiresUrl: 'http://127.0.0.1:11434/v1', defaults: {} });
  }
  function startEdit(b: LocalModelBackend): void {
    setProblem(null);
    setFormProbe(null);
    const defaults: Form['defaults'] = {};
    for (const s of SEATS) {
      const d = view?.defaults[s];
      if (d !== undefined && d.startsWith(`${b.name}/`)) defaults[s] = d.slice(b.name.length + 1);
    }
    setForm({ orig: b.name, name: b.name, baseUrl: b.baseUrl, modelsText: b.models.join('\n'), seats: [...b.seats], wires: [...b.wires], wiresUrl: b.baseUrl, defaults, origUrl: b.baseUrl });
  }

  const formModels = form === null ? [] : lines(form.modelsText);
  // The test result for the address in the box right now; a result for another address is never shown or used.
  const probeHere = formProbe !== null && form !== null && formProbe.url === form.baseUrl.trim() ? formProbe.result : null;
  const saved = form?.orig != null ? view?.backends.find((b) => b.name === form.orig) : undefined;
  const addressChanged = form !== null && form.origUrl !== undefined && form.baseUrl.trim() !== form.origUrl;
  /** The key reference of the server as saved NOW (a key saved from its row while the form was open counts), kept only while the address stays. */
  const keptKey = saved?.key !== undefined && !addressChanged ? saved.key.ref : null;
  const keyDropped = saved?.key !== undefined && addressChanged;
  const formNameTaken = form !== null && view !== null && view.backends.some((b) => b.name === form.name && b.name !== form.orig);
  const formInvalid =
    form === null ||
    !NAME.test(form.name) ||
    formNameTaken ||
    form.baseUrl.trim() === '' ||
    formModels.length === 0 ||
    form.seats.length === 0;

  /** The probed server's models and the wires it answered: a helper stays enabled only while the server speaks its wire. */
  function adoptServer(r: LocalModelProbe): void {
    if (form === null) return;
    const wires = WIRES.filter((w) => r.wires.includes(w));
    const next: LocalModelWire[] = wires.length > 0 ? wires : ['chat'];
    setForm({ ...form, modelsText: r.models.join('\n'), wires: next, wiresUrl: form.baseUrl.trim(), seats: form.seats.filter((s) => next.includes(LOCAL_SEAT_WIRE[s])) });
  }

  async function saveForm(): Promise<void> {
    if (form === null || view === null || formInvalid) return;
    const saved: LocalModelBackend = {
      name: form.name,
      baseUrl: form.baseUrl.trim(),
      models: formModels,
      seats: form.seats,
      wires: form.baseUrl.trim() === form.wiresUrl ? form.wires : ['chat'],
      ...(keptKey !== null ? { key: { ref: keptKey } } : {}),
    };
    const others = view.backends.filter((b) => b.name !== form.orig);
    // Defaults of the other servers stay; this server's come from the form (only for helpers it serves and models it lists).
    const defaults: LocalModelsView['defaults'] = {};
    for (const s of SEATS) {
      const d = view.defaults[s];
      if (d !== undefined && !d.startsWith(`${form.orig ?? form.name}/`)) defaults[s] = d;
      const own = form.defaults[s];
      if (own !== undefined && form.seats.includes(s) && formModels.includes(own)) defaults[s] = `${form.name}/${own}`;
    }
    await run(async () => {
      const next = await api.putLocalModels(bodyWith([...others, saved], defaults));
      setView(next);
      setForm(null);
      setNote(`Saved ${form.name}.`);
    });
  }

  async function remove(name: string): Promise<void> {
    await run(async () => {
      setView(await api.deleteLocalModel(name));
      setNote(`Removed ${name}.`);
    });
  }

  async function setKey(name: string): Promise<void> {
    const value = keyDraft[name] ?? '';
    if (value.length < 8) return;
    await run(async () => {
      await api.putLocalModelSecret(name, value);
      setKeyDraft((d) => ({ ...d, [name]: '' }));
      setView(await api.getLocalModels());
      setNote(`The key for ${name} is saved.`);
    });
  }

  async function probe(name: string): Promise<void> {
    setProbes((p) => ({ ...p, [name]: 'running' }));
    try {
      const r = await api.testLocalModel({ name });
      setProbes((p) => ({ ...p, [name]: r }));
    } catch (e: unknown) {
      setProbes((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== name)));
      fail(e);
    }
  }

  async function probeForm(): Promise<void> {
    if (form === null) return;
    const url = form.baseUrl.trim();
    setFormProbe({ url, result: 'running' });
    try {
      // A saved server at its saved address is tested by name: the daemon sends its saved key, so a server that needs
      // one answers. Anything else is tested by address alone.
      const result = await api.testLocalModel(form.orig !== null && form.origUrl === url ? { name: form.orig } : { baseUrl: url });
      setFormProbe((cur) => (cur !== null && cur.url === url ? { url, result } : cur));
    } catch (e: unknown) {
      setFormProbe((cur) => (cur !== null && cur.url === url ? null : cur));
      fail(e);
    }
  }

  if (loadError !== null) {
    return <StateBanner kind="error" what="the local models" said={sayRefusal(loadError)} error={loadError instanceof Error ? loadError.message : String(loadError)} onRetry={load} data-testid="lm-load-error" />;
  }
  if (view === null) return <Skeleton rows={3} />;

  const pinned = view.pinned !== null;

  return (
    <div className="wk-pg-set-content" data-testid="lm-page">
      {pinned && (
        <p className="wk-field-note" role="status" data-testid="lm-pinned">
          Set by this computer&apos;s environment ({view.pinned?.env}), so it can&apos;t be changed here: {view.pinned?.value}
        </p>
      )}
      <section className="wk-card" data-testid="lm-servers">
        <SectionTitle>Model servers on this computer</SectionTitle>
        <p className="wk-field-note">
          Helpers reach a server only through Studio&apos;s model gateway, never directly. A helper that runs on a local model is
          usually less capable than an online one, and what it does is still checked the same way. Changes apply the next time a helper starts.
        </p>
        {view.backends.length === 0 && form === null && (
          <p className="wk-field-note" data-testid="lm-empty">
            No local model servers yet. Add one, for example Ollama at http://127.0.0.1:11434/v1.
          </p>
        )}
        {view.backends.map((b) => {
          const p = probes[b.name];
          return (
            <div key={b.name} className="wk-pg-set-row" data-testid={`lm-server-${b.name}`}>
              <p className="wk-pg-set-label">{b.name} <span className="wk-field-note">{b.baseUrl}</span></p>
              <p className="wk-field-note" data-testid={`lm-models-${b.name}`}>Models: {b.models.join(', ')}</p>
              <p className="wk-field-note" data-testid={`lm-seats-${b.name}`}>
                Used by {b.seats.map((s) => LOCAL_SEAT_LABEL[s]).join(' and ')}
                {SEATS.map((s) => (view.defaults[s]?.startsWith(`${b.name}/`) ? `; default for ${LOCAL_SEAT_LABEL[s]}: ${view.defaults[s]?.slice(b.name.length + 1)}` : '')).join('')}
              </p>
              <p className="wk-field-note" data-testid={`lm-key-${b.name}`}>
                {b.key === undefined ? 'No key' : b.key.set === true ? 'Key set' : 'Key not found: set it again'}
                {b.key !== undefined && b.key.ref.startsWith('env:') ? ` (from ${b.key.ref.slice(4)})` : ''}
              </p>
              {!pinned && view.secretStore && (
                <div className="wk-pg-set-control flex flex-wrap items-center gap-2">
                  <input type="password" className="wk-field wk-src-input" aria-label={`Key for ${b.name}`} data-testid={`lm-key-input-${b.name}`} autoComplete="new-password" spellCheck={false}
                    placeholder={b.key === undefined ? 'Add a key' : 'Replace the key'} value={keyDraft[b.name] ?? ''}
                    onChange={(e) => setKeyDraft((d) => ({ ...d, [b.name]: e.target.value }))} />
                  {(keyDraft[b.name] ?? '').length > 0 && (
                    <button type="button" className="wk-btn" data-testid={`lm-key-save-${b.name}`} disabled={busy || (keyDraft[b.name] ?? '').length < 8} onClick={() => void setKey(b.name)}>Save key</button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="wk-btn" data-testid={`lm-test-${b.name}`} disabled={p === 'running'} onClick={() => void probe(b.name)}>{p === 'running' ? 'Testing…' : 'Test connection'}</button>
                {!pinned && <button type="button" className="wk-btn" data-testid={`lm-edit-${b.name}`} disabled={busy} onClick={() => startEdit(b)}>Edit</button>}
                {!pinned && <button type="button" className="wk-btn" data-testid={`lm-remove-${b.name}`} disabled={busy} onClick={() => void remove(b.name)}>Remove</button>}
              </div>
              {p !== undefined && p !== 'running' && <ProbeResult probe={p} testId={`lm-result-${b.name}`} />}
            </div>
          );
        })}
        {!pinned && form === null && <div><button type="button" className="wk-btn wk-btn--primary" data-testid="lm-add" disabled={busy} onClick={startAdd}>Add a server</button></div>}
      </section>

      {form !== null && !pinned && (
        <section className="wk-card" data-testid="lm-form">
          <SectionTitle>{form.orig === null ? 'Add a server' : `Edit ${form.orig}`}</SectionTitle>
          <div className="wk-pg-set-row">
            <label className="wk-pg-set-label" htmlFor="lm-name">Name</label>
            <input id="lm-name" className="wk-field" data-testid="lm-name" value={form.name} disabled={form.orig !== null} placeholder="ollama"
              aria-invalid={form.name !== '' && (!NAME.test(form.name) || formNameTaken)}
              onChange={(e) => setForm({ ...form, name: e.target.value.trim().toLowerCase() })} />
            {form.name !== '' && !NAME.test(form.name) && <p className="wk-field-note wk-field-note--bad" data-testid="lm-name-invalid">Use up to 31 lowercase letters, digits or hyphens.</p>}
            {formNameTaken && <p className="wk-field-note wk-field-note--bad">Another server already has this name.</p>}
          </div>
          <div className="wk-pg-set-row">
            <label className="wk-pg-set-label" htmlFor="lm-url">Address</label>
            <input id="lm-url" className="wk-field" data-testid="lm-url" value={form.baseUrl} placeholder="http://127.0.0.1:11434/v1"
              onChange={(e) => {
                // The wires belong to the address they were read for: ANY change away from it clears them (a pasted-back
                // original address does not bring them back), until the new address is tested.
                const t = e.target.value.trim();
                const reset = t !== form.wiresUrl;
                setForm({ ...form, baseUrl: e.target.value, ...(reset ? { wiresUrl: t, wires: ['chat'] as LocalModelWire[], seats: form.seats.filter((s) => LOCAL_SEAT_WIRE[s] === 'chat') } : {}) });
              }} />
            <p className="wk-field-note">The address as it works on this computer. A server in the cluster is http://name.namespace.svc:port/v1.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="wk-btn" data-testid="lm-form-test" disabled={probeHere === 'running' || form.baseUrl.trim() === ''} onClick={() => void probeForm()}>{probeHere === 'running' ? 'Testing…' : 'Test connection'}</button>
              {probeHere !== null && probeHere !== 'running' && probeHere.models.length > 0 && (
                <button type="button" className="wk-btn" data-testid="lm-fetch-models" onClick={() => adoptServer(probeHere)}>Use the server&apos;s models</button>
              )}
            </div>
            {probeHere !== null && probeHere !== 'running' && <ProbeResult probe={probeHere} testId="lm-form-result" />}
            {probeHere !== null && probeHere !== 'running' && !probeHere.ok && (probeHere.status === 401 || probeHere.status === 403) && (
              <p className="wk-field-note" data-testid="lm-key-hint">A server that needs a key cannot be tested before it is saved: save it, add its key on its row, then Edit it and use Test connection (that test sends the saved key and sets which helpers it can serve).</p>
            )}
            {keyDropped && <p className="wk-field-note wk-field-note--bad" data-testid="lm-key-dropped">Changing the address removes this server&apos;s saved key, so it is never sent to a different server. Add the key again after saving.</p>}
          </div>
          <div className="wk-pg-set-row">
            <label className="wk-pg-set-label" htmlFor="lm-models">Models</label>
            <textarea id="lm-models" className="wk-field" data-testid="lm-models" rows={3} value={form.modelsText} placeholder={'qwen3-coder:30b\nllama3.3'}
              onChange={(e) => setForm({ ...form, modelsText: e.target.value })} />
            <p className="wk-field-note">One model name per line.</p>
          </div>
          <div className="wk-pg-set-row">
            <p className="wk-pg-set-label">Used by</p>
            {SEATS.map((s) => (
              <div key={s}>
                <label>
                  <input type="checkbox" data-testid={`lm-seat-${s}`} checked={form.seats.includes(s)} disabled={!form.wires.includes(LOCAL_SEAT_WIRE[s])}
                    onChange={(e) => setForm({ ...form, seats: e.target.checked ? [...form.seats, s] : form.seats.filter((x) => x !== s) })} />{' '}
                  {LOCAL_SEAT_LABEL[s]}
                </label>
                {!form.wires.includes(LOCAL_SEAT_WIRE[s]) && (
                  <span className="wk-field-note" data-testid={`lm-seat-need-${s}`}> needs a server that answers the {LOCAL_WIRE_LABEL[LOCAL_SEAT_WIRE[s]]} API: use Test connection</span>
                )}
                {form.seats.includes(s) && formModels.length > 0 && (
                  <label className="wk-field-note"> default model{' '}
                    <select className="wk-field" data-testid={`lm-default-${s}`} aria-label={`Default model for ${LOCAL_SEAT_LABEL[s]}`} value={form.defaults[s] ?? ''}
                      onChange={(e) => { const next = { ...form.defaults }; if (e.target.value === '') delete next[s]; else next[s] = e.target.value; setForm({ ...form, defaults: next }); }}>
                      <option value="">None</option>
                      {formModels.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="wk-btn wk-btn--primary" data-testid="lm-save" disabled={busy || formInvalid} onClick={() => void saveForm()}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="wk-btn" data-testid="lm-cancel" disabled={busy} onClick={() => setForm(null)}>Cancel</button>
          </div>
          <p className="wk-field-note">To add a key, save the server first, then use its key field.</p>
        </section>
      )}

      {note !== null && <p role="status" data-testid="lm-note">{note}</p>}
      {problem !== null && (
        <div role="alert" data-testid="lm-error">
          <p className="wk-field-note wk-field-note--bad">{problem.said}</p>
          <TechDetails text={problem.tech} />
        </div>
      )}
    </div>
  );
}

function ProbeResult({ probe, testId }: { probe: LocalModelProbe; testId: string }): React.ReactElement {
  const text = probe.ok
    ? `Reached the server${probe.latencyMs !== null ? ` in ${probe.latencyMs} ms` : ''}. ${probe.models.length} model${probe.models.length === 1 ? '' : 's'}: ${probe.models.slice(0, 6).join(', ')}${probe.models.length > 6 ? '…' : ''}.`
    : probe.reach === 'untestable'
      ? 'Studio cannot reach a server in the cluster from here. Helpers reach it through the gateway, and the first helper that starts will show whether it works.'
      : probe.error ?? 'The server did not answer.';
  return <p className={probe.ok ? 'wk-field-note' : 'wk-field-note wk-field-note--bad'} role="status" data-testid={testId} data-ok={probe.ok}>{text}</p>;
}
