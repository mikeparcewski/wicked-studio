import { apiFetch } from './client.js';
import { ApiError } from './errors.js';
import type { ClusterInspection, ClusterInspectionRequest, ClusterSetupMode, ClusterSetupOptions, ClusterSetupStatus, ClusterSetupRequest } from './types.js';

export function runtimeSetupOptions(signal?: AbortSignal): Promise<ClusterSetupOptions> {
  return apiFetch('/system/cluster/options', { ...(signal ? { signal } : {}), cache: 'no-store' });
}

/** A local Mac requires a short-lived pairing issued for this exact check.
 * Never send a code to a different source or retry a failed confirmation. */
export async function inspectRuntime(context: string, signal?: AbortSignal, useDesktopConfig = false, showCode?: (code: string) => void): Promise<ClusterInspection> {
  const input: ClusterInspectionRequest = { context, ...(useDesktopConfig ? { useDesktopConfig: true } : {}) };
  const send = (body: ClusterInspectionRequest): Promise<ClusterInspection> =>
    apiFetch('/system/cluster/inspect', { method: 'POST', body: JSON.stringify(body), ...(signal ? { signal } : {}) });
  try { return await send(input); } catch (e) {
    if (!showCode || signal?.aborted || !(e instanceof ApiError) || e.status !== 409) throw e;
    const body = e.body as { code?: unknown; confirmationCode?: unknown } | null;
    if (body?.code !== 'mac_verification' || typeof body.confirmationCode !== 'string' || !/^[0-9]{6}$/u.test(body.confirmationCode)) throw e;
    showCode(body.confirmationCode);
    return send({ ...input, confirmationCode: body.confirmationCode });
  }
}

/** Only the review returned by this machine, never a token or a configuration file. */
export function confirmRuntime(mode: ClusterSetupMode, checked: ClusterInspection, prepareImage = false): Promise<ClusterSetupStatus> {
  const input: ClusterSetupRequest = { mode, context: checked.context, target: checked.target, review: checked.review, ...(prepareImage ? { prepareImage: true } : {}) };
  return apiFetch('/system/cluster/setup', { method: 'POST', body: JSON.stringify(input) });
}
