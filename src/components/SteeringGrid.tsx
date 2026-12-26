import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  DEFAULT_STEERING_TYPE,
  nextRuleId,
  ruleIdIssue,
  ruleTypeOfId,
  STEERING_TYPES,
  STEERING_TYPE_LABELS,
  steeringTypeOf,
  type SteeringRule,
  type SteeringType,
} from '../api/steering.js';

/** The grid's page scope: one of the seven types, or `all` — the Policies view's `All` filter,
 *  which shows every rule (the type still shows per-row via the type cell). */
export type GridScope = SteeringType | 'all';
import { SteeringRetireModal } from './SteeringRetireModal.js';

/**
 * The type page's rule GRID — the list became a SPREADSHEET (round-3 operator steer: "steering
 * should be treated like a spreadsheet (adding/removing editing rows)"). One row per rule, the
 * COMMON columns editable inline: id (opens the drawer — the advanced fields stay THERE) ·
 * type · severity · statement · weight · applies_to · excludes · status.
 *
 * Editing contract (keyboard-first):
 *  - Tab walks the cells (every display cell is a real focusable control);
 *  - click or Enter opens a cell's editor; Esc REVERTS and closes; Enter/blur COMMITS;
 *  - severity/type are always-live selects (a select is its own editor — change commits);
 *  - applies_to/excludes are chip cells (type + Enter adds, × removes; Esc reverts the set);
 *  - a commit is a PER-ROW save over the one shipping upsert wire — the shell applies it
 *    optimistically, reverts on error, and reloads for the server's answer (the "where the
 *    server filed it" honesty note lives there).
 *
 * Rows/removal:
 *  - ADD ROW appends one editable draft row — MANUAL id with live validation (the engine's
 *    steering-scoped INV-C1: PAT-/POL- is the reserved doc-ingest namespace, surfaced verbatim);
 *  - REMOVE = retire, never delete (the shared typed-confirmation + reason modal); retired rows
 *    render struck/dimmed and read-only, toggled by the include_retired facet. Un-retire is
 *    deliberately absent — no wire supports it (see SteeringRetireModal).
 *
 * The grid is the Table layout of the one Steer page (studio#689 ruling b): the page's own filters
 * (type, MCP, unused, search, tag, Active or Retired) choose the rows through `idFilter`, so the grid
 * keeps no filter of its own. NOT virtualized on purpose: rule corpora are tens-to-hundreds of rows;
 * virtualize only if row count ever demands it.
 */

export interface GridFacets {
  query: string;
  severity: string;
  /** The include_retired facet — retired rows stay visible (struck/dimmed) while true. */
  includeRetired: boolean;
}

export const GRID_FACETS_DEFAULT: GridFacets = { query: '', severity: 'all', includeRetired: true };

/** The page-scope + facet predicate over the shipping rules wire — pinned by unit test.
 *  A rule belongs to exactly ONE type (`steeringTypeOf`: absent = architecture); scope `all` keeps
 *  every type, so the Policies `All` filter shows the whole corpus in one grid. */
export function filterSteeringRules(rules: SteeringRule[], type: GridScope, f: GridFacets): SteeringRule[] {
  const q = f.query.trim().toLowerCase();
  return rules.filter((r) => {
    if (type !== 'all' && steeringTypeOf(r) !== type) return false;
    if (f.severity !== 'all' && r.severity !== f.severity) return false;
    if (!f.includeRetired && r.retired === true) return false;
    if (q !== '' && !r.id.toLowerCase().includes(q) && !r.statement.toLowerCase().includes(q)) return false;
    return true;
  });
}

const SEVERITIES = ['info', 'warn', 'error', 'critical'] as const;
const SEVERITY_WORD: Record<(typeof SEVERITIES)[number], string> = { info: 'Info', warn: 'Warning', error: 'Error', critical: 'Critical' };

/** A rule id as the grid's first column shows it (studio#689 row 45): a proposal-promoted id
 *  (`proposal:<ulid>`) is a handle, not a name — it reads "Proposed rule" plus a short tail, the full
 *  id in the cell's title and the drawer. */
export function ruleIdWord(id: string): string {
  const m = /^proposal:(.+)$/.exec(id);
  return m !== null ? `Proposed · ${m[1]!.replace(/-/g, '').slice(-6)}` : id;
}

/** The engine stores weight as an f32 — 1.2 comes back 1.2000000476837158. Display (and
 *  re-edit) the honest 6-significant-digit value, never the float noise. */
export function fmtWeight(w: number): string {
  return String(Number(w.toPrecision(6)));
}

const CELL_TEXT: React.CSSProperties = { color: 'var(--ink-body)', fontSize: 'var(--text-xs)' };
const CELL_INPUT: React.CSSProperties = {
  background: 'var(--surface-base)',
  border: '1px solid var(--accent)',
  color: 'var(--ink-high)',
  fontSize: 'var(--text-xs)',
};

/** Display-mode cell: a real focusable control so Tab walks the sheet; Enter/click edits. */
function DisplayCell({ testid, label, onEdit, disabled, children, title }: {
  testid: string;
  label: string;
  onEdit: () => void;
  disabled: boolean;
  children: React.ReactNode;
  title?: string | undefined;
}): React.ReactElement {
  return (
    <button
      type="button"
      data-testid={testid}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onEdit}
      className="block w-full truncate rounded px-1.5 py-1 text-left focus:outline-none focus-visible:ring-1"
      style={{ ...CELL_TEXT, background: 'transparent' }}
    >
      {children}
    </button>
  );
}

/**
 * Inline text/number editor: Esc reverts, Enter/blur commits (only when changed). The value AND the row it opened on are
 * pinned: the sheet can take in someone else's save while the editor is open, and "changed" means changed by this
 * person, never "differs from what the row says now". The commit carries the row the edit began from.
 */
function TextCell<R>({ testid, label, value, row, display, mono, number, wrap, disabled, onEditing, onCommit }: {
  testid: string;
  label: string;
  value: string;
  /** What the display cell shows (defaults to `value`, '—' when empty). */
  display?: React.ReactNode;
  mono?: boolean;
  number?: boolean;
  /** Show up to three lines instead of one truncated line (the statement column). */
  wrap?: boolean;
  disabled: boolean;
  /** The row this cell shows now. */
  row: R;
  onEditing?: ((editing: boolean) => void) | undefined;
  /** `from`: the row as it was when the edit began. */
  onCommit: (next: string, from: R) => void;
}): React.ReactElement {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const opened = useRef({ value, row });
  const displayRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      displayRef.current?.focus();
    }
  }, [editing]);

  const close = (): void => {
    setEditing(false);
    onEditing?.(false);
    refocus.current = true;
  };
  const commit = (): void => {
    close();
    if (draft !== opened.current.value) onCommit(draft, opened.current.row);
  };

  if (!editing) {
    return (
      <button
        ref={displayRef}
        type="button"
        data-testid={testid}
        aria-label={label}
        title={typeof display === 'string' ? display : value}
        disabled={disabled}
        onClick={() => { opened.current = { value, row }; setDraft(value); setEditing(true); onEditing?.(true); }}
        className={`w-full ${wrap === true ? 'wk-steer-wrapcell' : 'block truncate'} rounded px-1.5 py-1 text-left focus:outline-none focus-visible:ring-1 ${mono === true ? 'font-mono' : ''}`}
        style={{ ...CELL_TEXT, background: 'transparent' }}
      >
        {display ?? (value === '' ? '—' : value)}
      </button>
    );
  }
  return (
    <input
      data-testid={`${testid}-input`}
      aria-label={`${label} (editing)`}
      type={number === true ? 'number' : 'text'}
      step={number === true ? '0.1' : undefined}
      autoFocus
      value={draft}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); setDraft(value); close(); }
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
      }}
      onBlur={commit}
      className={`w-full rounded px-1.5 py-1 focus:outline-none ${mono === true ? 'font-mono' : ''}`}
      style={CELL_INPUT}
    />
  );
}

/** Always-live select cell (a select is its own editor): change commits. */
function SelectCell({ testid, label, value, options, disabled, onCommit }: {
  testid: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  disabled: boolean;
  onCommit: (next: string) => void;
}): React.ReactElement {
  return (
    <select
      data-testid={testid}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => { if (e.target.value !== value) onCommit(e.target.value); }}
      className="wk-steer-cellselect"
      data-value={value}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function Chips({ values }: { values: string[] }): React.ReactElement {
  if (values.length === 0) return <span style={{ color: 'var(--ink-dim)' }}>—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((v) => (
        <span key={v} className="wk-tag">
          {v}
        </span>
      ))}
    </span>
  );
}

/** Chip cell editor: Enter/comma adds, × removes, Backspace on empty pops; Esc reverts the SET. The set and the row the
 *  edit began from are pinned, as in {@link TextCell}. */
export function ChipsCell<R>({ testid, label, values, row, disabled, onEditing, onCommit }: {
  testid: string;
  label: string;
  values: string[];
  disabled: boolean;
  /** The row this cell shows now. */
  row: R;
  onEditing?: ((editing: boolean) => void) | undefined;
  /** `from`: the row as it was when the edit began. */
  onCommit: (next: string[], from: R) => void;
}): React.ReactElement {
  const [editing, setEditing] = useState(false);
  const [draftValues, setDraftValues] = useState<string[]>(values);
  const [draft, setDraft] = useState('');
  const boxRef = useRef<HTMLSpanElement>(null);
  const opened = useRef({ values, row });
  /** Enter, Escape and the blur they cause can each end one edit: it ends once. */
  const ended = useRef(true);
  const end = (final: string[] | null): void => {
    if (ended.current) return;
    ended.current = true;
    setEditing(false);
    onEditing?.(false);
    setDraft('');
    if (final !== null && final.join('\u0000') !== opened.current.values.join('\u0000')) onCommit(final, opened.current.row);
  };
  const close = (commit: boolean): void => end(commit ? draftValues : null);

  const add = (): string[] => {
    const v = draft.trim().replace(/,+$/, '');
    if (v === '' || draftValues.includes(v)) { setDraft(''); return draftValues; }
    const next = [...draftValues, v];
    setDraftValues(next);
    setDraft('');
    return next;
  };

  if (!editing) {
    return (
      <DisplayCell
        testid={testid}
        label={label}
        disabled={disabled}
        onEdit={() => { opened.current = { values, row }; ended.current = false; setDraftValues(values); setEditing(true); onEditing?.(true); }}
        title={values.join(', ')}
      >
        <Chips values={values} />
      </DisplayCell>
    );
  }
  return (
    <span
      ref={boxRef}
      data-testid={`${testid}-editor`}
      className="flex flex-wrap items-center gap-1 rounded px-1.5 py-1"
      style={{ background: 'var(--surface-base)', border: '1px solid var(--accent)' }}
      // Commit when focus leaves the WHOLE editor (chip × buttons included), not per keystroke.
      onBlur={(e) => {
        if (boxRef.current !== null && !boxRef.current.contains(e.relatedTarget as Node)) {
          // The half-typed token counts — an operator who types a value and clicks away meant it.
          const withDraft = draft.trim() !== '' ? [...draftValues, draft.trim()].filter((v, i, a) => a.indexOf(v) === i) : draftValues;
          end(withDraft);
        }
      }}
    >
      {draftValues.map((v) => (
        <span key={v} className="wk-tag">
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            onClick={() => setDraftValues((cur) => cur.filter((x) => x !== v))}
            style={{ color: 'var(--ink-dim)' }}
          >
            ×
          </button>
        </span>
      ))}
      <input
        data-testid={`${testid}-input`}
        aria-label={`${label} (editing)`}
        type="text"
        autoFocus
        value={draft}
        spellCheck={false}
        placeholder="add + Enter"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); close(false); }
          else if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            if (draft.trim() === '') close(true); // Enter on an empty input = done editing
            else add();
          } else if (e.key === 'Backspace' && draft === '') {
            setDraftValues((cur) => cur.slice(0, -1));
          }
        }}
        className="min-w-[4rem] flex-1 bg-transparent text-xs focus:outline-none"
        style={{ color: 'var(--ink-high)' }}
      />
    </span>
  );
}

// ── The draft (add) row ───────────────────────────────────────────────────────────────────────

/** The draft (add) row's state; a host may hold it (`draftStore`) so it outlives the grid. */
export type GridDraft = DraftState;

interface DraftState {
  id: string;
  steering_type: SteeringType;
  severity: string;
  statement: string;
  weight: string;
  applies_to: string[];
  excludes: string[];
  /** The rule that already had this id when it was typed (the row says saving updates it), else null: a new rule. */
  replaces: SteeringRule | null;
  saving: boolean;
  error: string | null;
}

function freshDraft(rules: SteeringRule[], type: GridScope): DraftState {
  return {
    // A SUGGESTION prefill (max PAT ordinal + 1) — the id stays fully manual, per the
    // spreadsheet contract; validation below is the engine's steering-scoped INV-C1.
    id: nextRuleId(rules, 'pattern'),
    // In the `All` view there is no page type — a new row defaults to architecture (the engine's
    // serde default) with its type cell editable, so the draft is always concretely typed.
    steering_type: type === 'all' ? DEFAULT_STEERING_TYPE : type,
    severity: 'warn',
    statement: '',
    weight: '1.0',
    applies_to: [],
    excludes: [],
    replaces: null,
    saving: false,
    error: null,
  };
}

/** Build the exact upsert body a saved draft sends — exported so the test pins it. */
export function draftRule(d: Pick<DraftState, 'id' | 'steering_type' | 'severity' | 'statement' | 'weight' | 'applies_to' | 'excludes'>): SteeringRule {
  return {
    id: d.id.trim(),
    rule_type: ruleTypeOfId(d.id),
    statement: d.statement.trim(),
    severity: d.severity as SteeringRule['severity'],
    confidence: 0.9,
    targets: {},
    // UI authorship is FIRST-CLASS provenance (never a fake doc ref).
    provenance: { source: 'ui', source_kinds: ['doc'] },
    steering_type: d.steering_type,
    applies_to: d.applies_to,
    excludes: d.excludes,
    weight: Number(d.weight),
  };
}

// ── The grid ──────────────────────────────────────────────────────────────────────────────────

const TYPE_OPTIONS = STEERING_TYPES.map((t) => ({ value: t, label: STEERING_TYPE_LABELS[t] }));
const SEVERITY_OPTIONS = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_WORD[s] }));

export function SteeringGrid({ rules, type, loading, error, selectedId, onSelect, onCommit, onCreate, onRetired, addRequestTick = 0, idFilter = null, unseeded = false, draftStore }: {
  /** The FULL store — this grid applies the page scope itself, one predicate everywhere. */
  rules: SteeringRule[];
  /** The page scope: one of the seven types, or `all` (the Policies `All` filter — every rule). */
  type: GridScope;
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  /** The id cell → the rule's DRAWER (advanced fields live there). */
  onSelect: (id: string) => void;
  /** A cell commit: the full next rule (one field changed). The shell owns optimistic
   *  apply / revert-on-error / the server-answer reload + honesty note. */
  onCommit: (next: SteeringRule, prev: SteeringRule) => void;
  /** The draft row's save — resolves when the server accepted (the grid then clears the draft), rejects with what to say
   *  on the row. `replaces`: the rule this person was told the id belongs to, or null for a new rule. */
  onCreate: (rule: SteeringRule, replaces: SteeringRule | null) => Promise<void>;
  /** After the retire wire succeeded (the shared modal fired it). */
  onRetired: (rule: SteeringRule, reason: string) => void;
  /** Increment to open a draft row from outside (the Add ▾ menu's "Add row"). */
  addRequestTick?: number;
  /** Restrict the sheet to these rule ids (the `?usage=unused` click-through from the
   *  usage band). `null` = no restriction; the facets still apply on top. */
  idFilter?: readonly string[] | null;
  /** When true the `steering-unseeded` banner in the shell already handles the empty-store
   *  visual — suppress the grid's own "No steering rules in the store." paragraph to avoid
   *  two conflicting "nothing here" signals. The FilterStrip and draft row are unaffected. */
  unseeded?: boolean;
  /** The draft row's state held by the host (its `useState` pair), so switching away and back keeps it. Absent: the
   *  grid holds it. */
  draftStore?: [DraftState | null, Dispatch<SetStateAction<DraftState | null>>];
}): React.ReactElement {
  const ownDraft = useState<DraftState | null>(null);
  const [draft, setDraft] = draftStore ?? ownDraft;
  const [retiring, setRetiring] = useState<SteeringRule | null>(null);
  /** The row with an open editor: it stays in the sheet until the edit ends, even when a teammate's change (a retire, a
   *  new type) would take it out of this view, so what was typed is never dropped with it. */
  const [editingId, setEditingId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const scoped = filterSteeringRules(rules, type, GRID_FACETS_DEFAULT);
    if (idFilter === null) return scoped;
    // The page's order (its list's) wins: the grid shows the same rules in the same order.
    const at = new Map(idFilter.map((id, i) => [id, i]));
    return scoped.filter((r) => at.has(r.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  }, [rules, type, idFilter]);
  const [shown, setShown] = useState<readonly string[]>([]);
  const listed = useMemo(() => {
    if (editingId === null || visible.some((r) => r.id === editingId)) return visible;
    const row = rules.find((r) => r.id === editingId);
    if (row === undefined) return visible;
    // Where it was: moving the row would take the focus out of its editor.
    const at = shown.indexOf(editingId);
    return at < 0 ? [...visible, row] : [...visible.slice(0, at), row, ...visible.slice(at)];
  }, [visible, editingId, rules, shown]);
  useEffect(() => { if (editingId === null) setShown(visible.map((r) => r.id)); }, [visible, editingId]);
  const typeRules = useMemo(
    () => (type === 'all' ? rules : rules.filter((r) => steeringTypeOf(r) === type)),
    [rules, type],
  );
  // The Add ▾ menu's "Add row" — an external open-draft request.
  const lastTick = useRef(addRequestTick);
  useEffect(() => {
    if (addRequestTick !== lastTick.current) {
      lastTick.current = addRequestTick;
      setDraft((cur) => cur ?? freshDraft(rules, type));
    }
  }, [addRequestTick, rules, type, setDraft]);

  const commitField = (rule: SteeringRule, patch: Partial<SteeringRule>): void => {
    onCommit({ ...rule, ...patch }, rule);
  };

  const draftIssue = draft === null
    ? null
    : ruleIdIssue(draft.id, ruleTypeOfId(draft.id))
      ?? (!Number.isFinite(Number(draft.weight)) || Number(draft.weight) < 0 ? 'weight must be a number ≥ 0' : null);
  const draftCollision = draft !== null && rules.some((r) => r.id === draft.id.trim());
  /** Someone else made a rule with this id after it was chosen here: it is not this person's to update. */
  const draftTaken = draftCollision && draft !== null && draft.replaces === null;
  const draftReady = draft !== null && draftIssue === null && draft.statement.trim() !== '' && !draft.saving;

  const saveDraft = async (): Promise<void> => {
    if (draft === null || !draftReady) return;
    setDraft({ ...draft, saving: true, error: null });
    try {
      await onCreate(draftRule(draft), draft.replaces);
      setDraft(null);
    } catch (e) {
      setDraft((cur) => (cur === null ? null : { ...cur, saving: false, error: e instanceof Error ? e.message : String(e) }));
    }
  };

  const body = (): React.ReactElement => {
    if (loading) {
      return <p data-testid="steering-rules-loading" className="text-xs" style={{ color: 'var(--ink-dim)' }}>Loading rules…</p>;
    }
    if (error !== null) {
      return (
        <p data-testid="steering-rules-error" className="rounded px-2 py-1 text-xs" style={{ background: 'var(--status-fail-dim)', color: 'var(--status-fail)' }}>
          {error}
        </p>
      );
    }
    if (listed.length === 0 && draft === null) {
      // When the store is empty and unseeded, the shell's `steering-unseeded` banner already
      // owns the "nothing here" visual — rendering a second sentence here would conflict.
      if (unseeded && rules.length === 0) return <></>;
      // Three DIFFERENT kinds of empty, each named: facets hid rows that exist; this TYPE has
      // none (the store does — add a row or hand the assistant a doc); the store is empty.
      return (
        <p data-testid="steering-rules-empty" className="text-xs" style={{ color: 'var(--ink-dim)' }}>
          {typeRules.length > 0
            ? 'No rules match these filters.'
            : rules.length > 0
              ? `No ${type === 'all' ? '' : `${STEERING_TYPE_LABELS[type]} `}steering rules yet — add a row, or open the assistant to import a doc or author with chat.`
              : 'No steering rules in the store.'}
        </p>
      );
    }
    return (
      <div className="wk-steer-gridwrap">
        {/* table-fixed + explicit column widths: auto layout would hand a LONG statement the
            whole table and squeeze every select to min-content (measured live). The statement
            column takes the slack and truncates; minWidth keeps every column legible — the
            wrapping container scrolls horizontally instead (the page never does). */}
        <table data-testid="steering-grid" className="wk-steer-grid">
          <colgroup>
            <col style={{ width: '8rem' }} />
            <col style={{ width: '7.5rem' }} />
            <col style={{ width: '6rem' }} />
            <col />
            <col style={{ width: '3.75rem' }} />
            <col style={{ width: '9rem' }} />
            <col style={{ width: '6.5rem' }} />
            <col style={{ width: '9rem' }} />
          </colgroup>
          <thead>
            <tr>
              {['ID', 'Type', 'Severity', 'Statement', 'Weight', 'Applies to', 'Excludes', 'Status'].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="wk-steer-th"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {listed.map((r) => {
              const retired = r.retired === true;
              return (
                <tr
                  key={r.id}
                  data-testid="steering-grid-row"
                  data-rule-id={r.id}
                  data-retired={retired ? 'true' : 'false'}
                  className="align-top"
                  style={{
                    opacity: retired ? 0.55 : 1,
                    outline: selectedId === r.id ? '1px solid var(--accent)' : 'none',
                    outlineOffset: '-1px',
                  }}
                >
                  <td className="px-0.5 py-0.5">
                    {/* The id cell OPENS THE DRAWER — advanced fields (effect/trigger/obligations/
                        criteria/provenance/evidence) stay there; the grid carries the common columns. */}
                    <button
                      type="button"
                      data-testid="steering-grid-id"
                      aria-expanded={selectedId === r.id}
                      title={`${r.id}: open the full rule`}
                      onClick={() => onSelect(r.id)}
                      className="wk-steer-idcell"
                      style={{ textDecoration: retired ? 'line-through' : undefined }}
                    >
                      {ruleIdWord(r.id)}
                    </button>
                  </td>
                  <td className="px-0.5 py-0.5">
                    <SelectCell
                      testid="steering-cell-type"
                      label={`${r.id} steering type`}
                      value={steeringTypeOf(r)}
                      options={TYPE_OPTIONS}
                      disabled={retired}
                      onCommit={(v) => commitField(r, { steering_type: v as SteeringType })}
                    />
                  </td>
                  <td className="px-0.5 py-0.5">
                    <SelectCell
                      testid="steering-cell-severity"
                      label={`${r.id} severity`}
                      value={r.severity}
                      options={SEVERITY_OPTIONS}
                      disabled={retired}
                      onCommit={(v) => commitField(r, { severity: v as SteeringRule['severity'] })}
                    />
                  </td>
                  <td className="px-0.5 py-0.5" style={{ textDecoration: retired ? 'line-through' : undefined }}>
                    <TextCell
                      testid="steering-cell-statement"
                      label={`${r.id} statement`}
                      value={r.statement}
                      wrap
                      disabled={retired}
                      row={r}
                      onEditing={(on) => setEditingId(on ? r.id : null)}
                      onCommit={(v, from) => { if (v.trim() !== '') commitField(from, { statement: v.trim() }); }}
                    />
                  </td>
                  <td className="px-0.5 py-0.5">
                    <TextCell
                      testid="steering-cell-weight"
                      label={`${r.id} weight`}
                      value={fmtWeight(r.weight ?? 1)}
                      display={r.weight === undefined ? <span title="this wire predates weights — the engine defaults to 1.0">1</span> : fmtWeight(r.weight)}
                      number
                      mono
                      disabled={retired}
                      row={r}
                      onEditing={(on) => setEditingId(on ? r.id : null)}
                      onCommit={(v, from) => {
                        const n = Number(v);
                        if (Number.isFinite(n) && n >= 0) commitField(from, { weight: n });
                      }}
                    />
                  </td>
                  <td className="px-0.5 py-0.5">
                    <ChipsCell
                      testid="steering-cell-applies"
                      label={`${r.id} applies to`}
                      values={r.applies_to ?? []}
                      disabled={retired}
                      row={r}
                      onEditing={(on) => setEditingId(on ? r.id : null)}
                      onCommit={(v, from) => commitField(from, { applies_to: v })}
                    />
                  </td>
                  <td className="px-0.5 py-0.5">
                    <ChipsCell
                      testid="steering-cell-excludes"
                      label={`${r.id} excludes`}
                      values={r.excludes ?? []}
                      disabled={retired}
                      row={r}
                      onEditing={(on) => setEditingId(on ? r.id : null)}
                      onCommit={(v, from) => commitField(from, { excludes: v })}
                    />
                  </td>
                  <td className="px-1.5 py-1.5">
                    {retired ? (
                      <span
                        data-testid="steering-rule-retired-chip"
                        title="withdrawn from recall and enforcement; kept listed because past decisions cite it — no un-retire wire exists"
                        className="wk-tag"
                      >
                        Retired
                      </span>
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <span className="wk-tag wk-tag--ok">Active</span>
                        <button
                          type="button"
                          data-testid="steering-grid-retire"
                          title={`Retire ${r.id} — withdraw from recall (typed confirmation + reason)`}
                          aria-label={`Retire ${r.id}`}
                          onClick={() => setRetiring(r)}
                          className="wk-btn wk-btn--quiet wk-btn--sm"
                        >
                          Retire…
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}

            {draft !== null && (
              <tr data-testid="steering-grid-draft" className="align-top wk-steer-draft">
                <td className="px-0.5 py-0.5">
                  <input
                    data-testid="steering-draft-id"
                    aria-label="New rule id"
                    aria-invalid={draftIssue !== null}
                    type="text"
                    autoFocus
                    value={draft.id}
                    spellCheck={false}
                    onChange={(e) => setDraft({ ...draft, id: e.target.value, replaces: rules.find((r) => r.id === e.target.value.trim()) ?? null })}
                    onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null); }}
                    className="w-full rounded px-1.5 py-1 font-mono text-xs focus:outline-none"
                    style={{
                      background: 'var(--surface-base)',
                      border: `1px solid ${draftIssue === null ? 'var(--surface-raised)' : 'var(--status-fail)'}`,
                      color: 'var(--ink-high)',
                    }}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <SelectCell
                    testid="steering-draft-type"
                    label="New rule steering type"
                    value={draft.steering_type}
                    options={TYPE_OPTIONS}
                    disabled={false}
                    onCommit={(v) => setDraft({ ...draft, steering_type: v as SteeringType })}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <SelectCell
                    testid="steering-draft-severity"
                    label="New rule severity"
                    value={draft.severity}
                    options={SEVERITY_OPTIONS}
                    disabled={false}
                    onCommit={(v) => setDraft({ ...draft, severity: v })}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <input
                    data-testid="steering-draft-statement"
                    aria-label="New rule statement"
                    type="text"
                    value={draft.statement}
                    placeholder="The prescriptive sentence this rule enforces"
                    onChange={(e) => setDraft({ ...draft, statement: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setDraft(null);
                      if (e.key === 'Enter') { e.preventDefault(); void saveDraft(); }
                    }}
                    className="w-full rounded px-1.5 py-1 text-xs focus:outline-none"
                    style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <input
                    data-testid="steering-draft-weight"
                    aria-label="New rule weight"
                    type="number"
                    step="0.1"
                    min="0"
                    value={draft.weight}
                    onChange={(e) => setDraft({ ...draft, weight: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null); }}
                    className="w-full rounded px-1.5 py-1 font-mono text-xs focus:outline-none"
                    style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <ChipsCell
                    row={null}
                    testid="steering-draft-applies"
                    label="New rule applies to"
                    values={draft.applies_to}
                    disabled={false}
                    onCommit={(v) => setDraft((cur) => (cur === null ? null : { ...cur, applies_to: v }))}
                  />
                </td>
                <td className="px-0.5 py-0.5">
                  <ChipsCell
                    row={null}
                    testid="steering-draft-excludes"
                    label="New rule excludes"
                    values={draft.excludes}
                    disabled={false}
                    onCommit={(v) => setDraft((cur) => (cur === null ? null : { ...cur, excludes: v }))}
                  />
                </td>
                <td className="px-1.5 py-1">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="steering-draft-save"
                      disabled={!draftReady}
                      onClick={() => void saveDraft()}
                      className="rounded px-2 py-0.5 text-xs font-semibold disabled:opacity-40 focus:outline-none focus-visible:ring-1"
                      style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
                    >
                      {draft.saving ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      data-testid="steering-draft-discard"
                      onClick={() => setDraft(null)}
                      className="rounded px-1.5 py-0.5 text-xs focus:outline-none focus-visible:ring-1"
                      style={{ color: 'var(--ink-dim)', border: '1px solid var(--surface-raised)' }}
                    >
                      Discard
                    </button>
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div data-testid="steering-rule-grid" className="flex min-w-0 flex-col gap-2">
      {body()}

      {(draftIssue !== null || draftCollision) && draft !== null && (
        <p data-testid="steering-draft-issue" className="text-xs" style={{ color: draftIssue !== null ? 'var(--status-fail)' : 'var(--status-gate)' }}>
          {draftIssue ?? (draftTaken
            ? `id ${draft.id.trim()} was taken by a new rule while you were typing. Use another id, for example ${nextRuleId(rules, ruleTypeOfId(draft.id))}.`
            : `id ${draft.id.trim()} already exists — saving will UPDATE that rule (the wire is an upsert)`)}
        </p>
      )}
      {draft?.error != null && (
        <p data-testid="steering-draft-error" className="rounded px-2 py-1 text-xs" style={{ background: 'var(--status-fail-dim)', color: 'var(--status-fail)' }}>
          {draft.error}
        </p>
      )}

      {!loading && error === null && draft === null && (
        <button
          type="button"
          data-testid="steering-grid-add"
          onClick={() => setDraft(freshDraft(rules, type))}
          className="wk-btn wk-btn--secondary wk-btn--sm self-start"
        >
          Add a rule
        </button>
      )}

      {retiring !== null && (
        <SteeringRetireModal
          rule={retiring}
          onClose={() => setRetiring(null)}
          onRetired={(reason) => {
            const rule = retiring;
            setRetiring(null);
            onRetired(rule, reason);
          }}
        />
      )}
    </div>
  );
}
