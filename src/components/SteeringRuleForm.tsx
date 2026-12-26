import { useState } from 'react';
import { api } from '../api/client.js';
import {
  ruleIdIssue,
  STEERING_TYPE_LABELS,
  steeringTypeOf,
  type SteeringEffect,
  type SteeringRule,
  type SteeringType,
} from '../api/steering.js';
import { useModalEscape } from './Modal.js';
import { isMcpRule, triggerIssue } from '../api/mcp.js';
import { SteeringMcpBuilder } from './SteeringMcpBuilder.js';
import { planCommit } from '../board/steeringCommit.js';
import { RuleConflict, ruleConflictOf, shownConflict, type RuleConflictView } from './steer/RuleConflict.js';
import { ENGINE_CHECKS, engineCheckConflict, engineChecksOf, otherObligations, withEngineChecks } from '../board/engineCheck.js';

/**
 * The rule EDIT form — a MODAL opened from the drawer's Edit (the spreadsheet wave made this
 * EDIT-ONLY: adding is the GRID's draft row now), over the same SHIPPING upsert CRUD
 * (`POST /governance/rules`) as before: statement, severity, applies_to/excludes chips,
 * weight, the ADVANCED optional effect+trigger the grid deliberately does not carry, and the
 * rule's engine check (studio#1002: the obligation tokens the engine reads at the rule check).
 * The id/rule_type stay fixed and provenance rides through untouched — an edit never
 * rewrites where a rule came from.
 */

/** A chips editor: type, Enter (or comma) adds; each chip removable. */
function ChipsInput({ testid, label, values, onChange, placeholder }: {
  testid: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder: string;
}): React.ReactElement {
  const [draft, setDraft] = useState('');
  const commit = (): void => {
    const v = draft.trim().replace(/,+$/, '');
    if (v === '' || values.includes(v)) { setDraft(''); return; }
    onChange([...values, v]);
    setDraft('');
  };
  return (
    <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
      {label}
      <span className="flex flex-wrap items-center gap-1 rounded px-2 py-1" style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)' }}>
        {values.map((v) => (
          <span key={v} data-testid={`${testid}-chip`} className="inline-flex items-center gap-1 rounded px-1.5 text-xs font-mono" style={{ background: 'var(--surface-raised)', color: 'var(--ink-muted)' }}>
            {v}
            <button
              type="button"
              aria-label={`Remove ${v}`}
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="hover:opacity-70"
              style={{ color: 'var(--ink-dim)' }}
            >
              ×
            </button>
          </span>
        ))}
        <input
          data-testid={testid}
          type="text"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
          }}
          onBlur={commit}
          className="min-w-[8rem] flex-1 bg-transparent text-xs focus:outline-none"
          style={{ color: 'var(--ink-high)' }}
        />
      </span>
    </label>
  );
}

interface FormState {
  id: string;
  rule_type: 'pattern' | 'policy';
  statement: string;
  severity: string;
  applies_to: string[];
  excludes: string[];
  weight: string;
  effect: '' | SteeringEffect;
  triggerContains: string;
  /** The engine checks (studio#1002) the rule carries: `check:test-fails-on-base`, `evidence:delivery`. */
  checks: string[];
  /** Carried through an edit untouched — the form does not manage these. */
  base: SteeringRule;
}

function formFromRule(rule: SteeringRule): FormState {
  return {
    id: rule.id,
    rule_type: rule.rule_type,
    statement: rule.statement,
    severity: rule.severity,
    applies_to: rule.applies_to ?? [],
    excludes: rule.excludes ?? [],
    weight: String(rule.weight ?? 1.0),
    effect: rule.effect ?? '',
    triggerContains: rule.trigger?.contains ?? '',
    checks: engineChecksOf(rule),
    base: rule,
  };
}

/** The rule a filled form stands for. */
function ruleOfForm(form: FormState, type: SteeringType): SteeringRule {
  // Everything the form does not manage (confidence, targets, provenance, compliance,
  // criteria, and every obligation that is not an engine check) rides through from `base`
  // untouched — an edit never rewrites where a rule came from.
  const obligations = withEngineChecks(form.base, form.checks);
  const rule: SteeringRule = {
    ...form.base,
    id: form.id.trim(),
    rule_type: form.rule_type,
    statement: form.statement.trim(),
    severity: form.severity as SteeringRule['severity'],
    steering_type: type,
    applies_to: form.applies_to,
    excludes: form.excludes,
    weight: Number(form.weight),
    obligations,
    ...(form.effect !== '' ? { effect: form.effect } : {}),
    ...(form.effect !== '' && form.triggerContains.trim() !== ''
      ? { trigger: { contains: form.triggerContains.trim() } }
      : {}),
  };
  if (form.effect === '') {
    delete rule.effect;
    delete rule.trigger;
  }
  if (obligations.length === 0) delete rule.obligations;
  return rule;
}

/**
 * The modal wrapper + the form: EDIT of one existing rule (id fixed, provenance carried
 * through untouched).
 */
export function SteeringRuleFormModal({ type, initial, onClose, onSaved, create = false, existingIds = [], current }: {
  type: SteeringType;
  initial: SteeringRule;
  onClose: () => void;
  onSaved: (id: string) => void;
  /** CREATE a new rule from `initial` (the Add ▾ menu's "Add MCP policy"): the id is editable and
   *  must not collide with an existing rule. Default = edit `initial` in place. */
  create?: boolean;
  /** The rule as it is now (someone else may have saved it since this form opened). `fresh`: ask crew, whatever was heard. */
  current?: ((id: string, fresh: boolean) => Promise<SteeringRule | undefined>) | undefined;
  /** The loaded rule ids, for the create-mode collision check. */
  existingIds?: readonly string[];
}): React.ReactElement {
  const [form, setForm] = useState<FormState>(() => formFromRule(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useModalEscape(onClose);

  const weightNum = Number(form.weight);
  // The STEERING-scoped INV-C1 (the id is read-only here, but a migrated policy's custom id
  // must never block its own edit — the strict PAT/POL echo would).
  const idOk = ruleIdIssue(form.id, form.rule_type) === null && !(create && existingIds.includes(form.id.trim()));
  const showMcp = isMcpRule(initial) || isMcpRule({ id: form.id, applies_to: form.applies_to, excludes: form.excludes });
  // INV-S3: an effect-bearing rule needs a non-empty applies_to (the engine refuses one without).
  const scopeOk = form.effect === '' || form.applies_to.length > 0;
  // A trigger the engine's regex cannot compile is refused before it is saved.
  const triggerProblem = form.effect === '' ? null : triggerIssue(form.triggerContains.trim());
  // The engine refuses an engine check on a rule held at plan compose (only plan steps there).
  const checkConflict = engineCheckConflict({ effect: form.effect === '' ? undefined : form.effect, applies_to: form.applies_to }, form.checks);
  const otherObl = otherObligations(form.base);
  const valid =
    idOk && scopeOk && triggerProblem === null && checkConflict === null && form.statement.trim() !== '' && Number.isFinite(weightNum) && weightNum >= 0;

  const [conflict, setConflict] = useState<{ view: RuleConflictView; shown: string } | null>(null);
  /** `chosen`: the conflict that was on screen when the person chose their own values ({@link shownConflict}). */
  const save = async (chosen: string | null = null): Promise<void> => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    let rule = ruleOfForm(form, type);
    if (create) {
      // The id was free when it was offered or typed; someone else may have used it since, and the write would replace theirs.
      try {
        const taken = await current?.(rule.id, true);
        if (taken !== undefined) throw new Error(`${rule.id} was just used for another rule (“${taken.statement}”). Your words are kept; use another id.`);
      } catch (e) {
        setError(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
        setBusy(false);
        return;
      }
    } else {
      // The rule may have changed since this form opened: only this person's own changes go on top of it as it is now,
      // and a field someone else changed too is shown with both values instead of being written over.
      const began = ruleOfForm(formFromRule(initial), type);
      let now: SteeringRule | undefined;
      try { now = await current?.(initial.id, chosen !== null); } catch (e) {
        setError(`Not saved: the rule could not be read again (${e instanceof Error ? e.message : String(e)}).`);
        setBusy(false);
        return;
      }
      if (chosen !== null && now === undefined) {
        setError('Not saved: this rule is no longer there.');
        setBusy(false);
        return;
      }
      const plan = planCommit(rule, began, now === undefined ? undefined : ruleOfForm(formFromRule(now), steeringTypeOf(now)));
      if (plan.kind === 'nothing') { onClose(); return; }
      const shown = plan.kind === 'stale' ? shownConflict(rule, plan.current, plan.fields) : null;
      if (plan.kind === 'stale' && shown === chosen && !plan.fields.includes('retired')) {
        const of = (r: SteeringRule, k: string): string => JSON.stringify((r as unknown as Record<string, unknown>)[k]) ?? '';
        const mine = [...new Set([...Object.keys(began), ...Object.keys(rule)])].filter((k) => of(rule, k) !== of(began, k));
        rule = { ...plan.current, ...Object.fromEntries(mine.map((k) => [k, (rule as unknown as Record<string, unknown>)[k]])) };
      } else if (plan.kind === 'stale') {
        setConflict({ view: ruleConflictOf(rule, began, plan.current, plan.fields), shown: shownConflict(rule, plan.current, plan.fields) });
        setBusy(false);
        return;
      }
      else rule = plan.rule;
    }
    try {
      await api.upsertConformanceRule(rule);
      onSaved(rule.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const onChange = setForm;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'var(--scrim)' }}>
      <div
        data-testid="steering-rule-form"
        role="dialog"
        aria-modal="true"
        aria-label={create ? 'New rule' : `Edit ${form.base.id}`}
        className="flex max-h-[86vh] w-[34rem] max-w-[92vw] flex-col gap-2 overflow-y-auto rounded-xl p-4 shadow-2xl"
        style={{ border: '1px solid var(--surface-raised)', background: 'var(--surface-card)' }}
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--ink-high)' }}>
            {create ? (showMcp ? 'New MCP policy' : 'New rule') : `Edit ${form.base.id}`}
          </span>
          <span className="text-xs" style={{ color: 'var(--ink-dim)' }}>
            type: {STEERING_TYPE_LABELS[type]}{create ? '' : ' (this page)'}
          </span>
          <button
            data-testid="steering-form-cancel"
            type="button"
            onClick={onClose}
            className="ml-auto text-xs hover:underline"
            style={{ color: 'var(--ink-dim)' }}
          >
            Cancel
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          {/* Coverage exception X6 (operator ruling): the rule type is never chosen here — it was a
              select disabled for every rule. It is said, read-only, as what it is. */}
          <div className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            <span id="steering-form-rule-type-caption">Rule type</span>
            <span
              data-testid="steering-form-rule-type-label"
              aria-labelledby="steering-form-rule-type-caption"
              className="rounded px-1.5 py-1 text-xs"
              style={{ border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
            >
              {form.rule_type}
            </span>
          </div>
          <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Id
            <input
              data-testid="steering-form-id"
              type="text"
              value={form.id}
              readOnly={!create}
              spellCheck={false}
              onChange={(e) => onChange({ ...form, id: e.target.value })}
              className="w-28 rounded px-2 py-1 font-mono text-xs focus:outline-none"
              style={{
                background: 'var(--surface-base)',
                border: `1px solid ${idOk ? 'var(--surface-raised)' : 'var(--status-fail)'}`,
                color: 'var(--ink-high)',
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Severity
            <select
              data-testid="steering-form-severity"
              aria-label="Severity"
              value={form.severity}
              onChange={(e) => onChange({ ...form, severity: e.target.value })}
              className="rounded px-1.5 py-1 text-xs focus:outline-none"
              style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
            >
              {['info', 'warn', 'error', 'critical'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Weight
            <input
              data-testid="steering-form-weight"
              type="number"
              step="0.1"
              min="0"
              aria-label="Weight"
              value={form.weight}
              onChange={(e) => onChange({ ...form, weight: e.target.value })}
              className="w-20 rounded px-2 py-1 font-mono text-xs focus:outline-none"
              style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
          Statement
          <textarea
            data-testid="steering-form-statement"
            value={form.statement}
            onChange={(e) => onChange({ ...form, statement: e.target.value })}
            placeholder="The prescriptive sentence this rule enforces"
            className="min-h-[3rem] resize-y rounded px-2 py-1 text-xs focus:outline-none"
            style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
          />
        </label>

        <ChipsInput
          testid="steering-form-applies"
          label="Applies to (phases/tools — inclusion)"
          values={form.applies_to}
          onChange={(v) => onChange({ ...form, applies_to: v })}
          placeholder="add and press Enter"
        />
        <ChipsInput
          testid="steering-form-excludes"
          label="Excludes (phases/tools this rule skips)"
          values={form.excludes}
          onChange={(v) => onChange({ ...form, excludes: v })}
          placeholder="add and press Enter"
        />

        {showMcp && (
          <SteeringMcpBuilder
            appliesTo={form.applies_to}
            onAppliesTo={(v) => onChange({ ...form, applies_to: v })}
            onTrigger={(t) => onChange({ ...form, triggerContains: t, effect: form.effect === '' ? 'deny' : form.effect })}
          />
        )}

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Effect (optional — none = recall-only)
            <select
              data-testid="steering-form-effect"
              aria-label="Effect"
              value={form.effect}
              onChange={(e) => onChange({ ...form, effect: e.target.value as FormState['effect'] })}
              className="rounded px-1.5 py-1 text-xs focus:outline-none"
              style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
            >
              <option value="">none (recall-only)</option>
              <option value="deny">deny</option>
              <option value="warn">warn</option>
              <option value="allow_with_conditions">allow_with_conditions</option>
              <option value="allow">allow</option>
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Trigger text (optional; needs an effect)
            <input
              data-testid="steering-form-trigger"
              type="text"
              value={form.triggerContains}
              disabled={form.effect === ''}
              spellCheck={false}
              onChange={(e) => onChange({ ...form, triggerContains: e.target.value })}
              placeholder='e.g. "rm -rf" — the effect fires when the evaluated context contains this'
              className="rounded px-2 py-1 font-mono text-xs focus:outline-none disabled:opacity-50"
              style={{ background: 'var(--surface-base)', border: '1px solid var(--surface-raised)', color: 'var(--ink-high)' }}
            />
          </label>
        </div>

        {/* studio#1002: the rule's engine check, the obligation tokens the engine reads at the rule check. */}
        <fieldset data-testid="steering-form-engine-check" className="flex flex-col gap-1 rounded px-2 py-1.5 text-xs" style={{ border: '1px solid var(--border-strong)', color: 'var(--ink-muted)' }}>
          <legend className="px-1">Engine check (optional — none = a helper judges the rule)</legend>
          {ENGINE_CHECKS.map((c) => (
            <label key={c.token} className="flex items-start gap-2">
              <input
                type="checkbox"
                data-testid="steering-form-engine-check-token"
                data-token={c.token}
                checked={form.checks.includes(c.token)}
                onChange={(e) => onChange({ ...form, checks: e.target.checked ? [...form.checks, c.token] : form.checks.filter((t) => t !== c.token) })}
                className="mt-0.5"
              />
              <span className="flex min-w-0 flex-col">
                <span style={{ color: 'var(--ink-high)' }}>{c.label} <code className="font-mono" style={{ color: 'var(--ink-dim)' }}>{c.token}</code></span>
                <span style={{ color: 'var(--ink-dim)' }}>{c.hint}</span>
              </span>
            </label>
          ))}
          {otherObl.length > 0 && (
            <p data-testid="steering-form-other-obligations" className="m-0 break-words" style={{ color: 'var(--ink-dim)' }}>
              Also carries <span className="font-mono">{otherObl.join(', ')}</span>, kept as is.
            </p>
          )}
          {checkConflict !== null && (
            <p data-testid="steering-form-engine-check-issue" role="alert" className="m-0" style={{ color: 'var(--status-fail)' }}>{checkConflict}</p>
          )}
        </fieldset>

        {conflict !== null && <RuleConflict conflict={conflict.view} onMine={() => void save(conflict.shown)} onTheirs={onClose} />}
        {error !== null && (
          <p data-testid="steering-form-error" className="rounded px-2 py-1 text-xs" style={{ background: 'var(--status-fail-dim)', color: 'var(--status-fail)' }}>
            {error}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            data-testid="steering-form-save"
            type="button"
            disabled={!valid || busy}
            onClick={() => void save()}
            className="rounded px-3 py-1 text-xs font-semibold disabled:opacity-40"
            style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {busy ? 'Saving…' : create ? 'Create rule' : 'Save changes'}
          </button>
          {triggerProblem !== null && (
            <span data-testid="steering-form-trigger-issue" className="text-xs" style={{ color: 'var(--status-fail)' }}>
              trigger: {triggerProblem}
            </span>
          )}
          {!scopeOk && (
            <span data-testid="steering-form-scope-issue" className="text-xs" style={{ color: 'var(--status-fail)' }}>
              a rule with an effect needs at least one Applies to token
            </span>
          )}
          {!idOk && (
            <span className="text-xs" style={{ color: 'var(--status-fail)' }}>
              {create && existingIds.includes(form.id.trim()) ? 'that id is taken' : <>id must match {form.rule_type === 'pattern' ? 'PAT' : 'POL'}-&lt;3–6 digits&gt;</>}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
