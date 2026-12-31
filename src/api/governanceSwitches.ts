/**
 * An organization's two switches (crew `api/governance-switches.ts`):
 *   /governance/review-minimum[?projectId=]   "Require review by another agent", for the installation or one project
 *   /governance/delivery-approval             a person approves a delivery no other agent reviewed (installation only)
 * Crew decides who may change them and records every change; the engine enforces them. Hand-mirrored until the pinned
 * `wicked-crew-api-types` carries `ReviewMinimum` and `DeliveryApproval`.
 */
import { apiFetch } from './client.js';
import { ApiError } from './errors.js';

/** What one switch shows. `why`: it cannot be changed here, and what to say; `again`: reading once more may help. */
export interface SwitchRead {
  on: boolean;
  sequence: number;
  why: string | null;
  again?: true;
  /** Said beside a switch that can be changed. */
  note?: string;
}

const REVIEW = '/governance/review-minimum';
const DELIVERY = '/governance/delivery-approval';
const ofProject = (id?: string): string => REVIEW + (id === undefined ? '' : `?projectId=${encodeURIComponent(id)}`);

const codeOf = (e: ApiError): unknown => (e.body as { code?: unknown } | null | undefined)?.code;

interface Wire { required: boolean; sequence: number; effectiveRequired: boolean }

/** `null`: this crew or its engine has no such switch (501, or an older crew's bare 404). Throws when it could not be read. */
async function wire(path: string, effective: boolean): Promise<Wire | null> {
  try {
    const v = await apiFetch<Partial<Wire> | null>(path);
    if (typeof v?.required !== 'boolean' || !Number.isInteger(v.sequence) || (effective && typeof v.effectiveRequired !== 'boolean')) throw new Error('unknown answer');
    return v as Wire;
  } catch (e) {
    // An unknown project is not an older crew: the installation may well require it.
    if (e instanceof ApiError && (e.status === 501 || (e.status === 404 && codeOf(e) !== 'review_project_unknown'))) return null;
    throw e;
  }
}

/** On = required. Unreadable counts as required; a version without the switch must not look as if it required anything. */
export async function readReviewMinimum(projectId?: string): Promise<SwitchRead> {
  try {
    const own = await wire(ofProject(projectId), true);
    const whole = projectId === undefined ? own : await wire(REVIEW, true);
    if (own === null || whole === null) return { on: false, sequence: 0, why: 'Not available: this version can’t require it, so nothing is required.' };
    const locked = projectId !== undefined && whole.effectiveRequired;
    return { on: own.effectiveRequired, sequence: own.sequence, why: locked ? 'Your organization requires this for every project.' : null };
  } catch {
    return { on: true, sequence: 0, why: 'Required: this setting can’t be read right now.', again: true };
  }
}

/** On = the bypass. Nothing but a clear `required: false` shows it as on. */
export async function readDeliveryBypass(): Promise<SwitchRead> {
  try {
    const v = await wire(DELIVERY, false);
    if (v === null) return { on: false, sequence: 0, why: 'Not available in this version.' };
    const review = await wire(REVIEW, true).catch(() => undefined);
    return { on: !v.required, sequence: v.sequence, why: null, ...(review?.required === true ? { note: 'A review by another agent is required above, and that comes first.' } : {}) };
  } catch {
    return { on: false, sequence: 0, why: 'This setting can’t be read right now, so a person has to approve.', again: true };
  }
}

/**
 * What happens before a job launched to deliver on its own (`deliverGate: 'auto'`) sends its work. The engine asks a
 * person all the same when no other agent reviewed the work, unless the approval is switched off; and a required
 * review holds unreviewed work even then.
 *   asks_unless_reviewed   a person is asked, unless another agent reviewed the work
 *   switched_off           nobody is asked: the approval is switched off
 *   never_asks             nobody is asked: this crew or its engine has no such approval
 *   unreadable             crew did not say, so neither may be promised
 */
export type AutoDelivery = 'asks_unless_reviewed' | 'switched_off' | 'never_asks' | 'unreadable' | 'checking';

export async function readAutoDelivery(projectId?: string): Promise<AutoDelivery> {
  try {
    const approval = await wire(DELIVERY, false);
    if (approval === null) return 'never_asks';
    if (approval.required) return 'asks_unless_reviewed';
    // The default project is the installation's own scope, not a project crew can look up.
    const review = await wire(ofProject(projectId === 'default' || projectId === '' ? undefined : projectId), true);
    return review?.effectiveRequired === true ? 'asks_unless_reviewed' : 'switched_off';
  } catch {
    return 'unreadable';
  }
}

/** `null` when saved, otherwise what to say. The caller reads the switch again either way. */
async function save(path: string, required: boolean, expectedSequence: number): Promise<string | null> {
  try {
    await apiFetch(path, { method: 'PUT', body: JSON.stringify({ required, expectedSequence }) });
    return null;
  } catch (e) {
    const code = e instanceof ApiError ? codeOf(e) : undefined;
    if (code === 'review_policy_stale') return 'Someone changed this just now. This is the current setting.';
    if (code === 'review_project_archived') return 'This project is archived. Restore it before you change this.';
    if (typeof code === 'string' && code.endsWith('_not_recorded')) return 'This was changed, but the change could not be written to the audit trail.';
    if (e instanceof ApiError && e.status === 403) return 'Only an administrator can change this. Nothing was changed.';
    if (typeof code === 'string' && code.endsWith('_not_saved')) return 'This was not changed. This is the current setting.';
    return 'Couldn’t confirm the change. This is the current setting.';
  }
}

export const saveReviewMinimum = (on: boolean, sequence: number, projectId?: string): Promise<string | null> => save(ofProject(projectId), on, sequence);
export const saveDeliveryBypass = (on: boolean, sequence: number): Promise<string | null> => save(DELIVERY, !on, sequence);

/** Whether to offer the switches: a human admin. `true` when crew does not say; its own 403 then does. */
export const readMayGovern = (): Promise<boolean> =>
  apiFetch<{ actor?: { kind?: string; trust?: string } }>('/whoami').then(
    (who) => (who?.actor?.kind ?? 'human') === 'human' && (who?.actor?.trust ?? 'admin') === 'admin', () => true);
