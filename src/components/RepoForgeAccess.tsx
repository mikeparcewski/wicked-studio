import { useRef, useState } from 'react';
import { apiFetch } from '../api/client.js';
import type { RepoAccessCheckResponse } from '../api/types.js';
import { CopyButton } from './CopyButton.js';
import { SectionTitle } from './ui/index.js';

/**
 * (operator order 2026-12-05) Connect this repository's forge by its own browser sign-in, then see what crew can do here.
 * `GET /repos/:id/access-check` runs reads only, through the sign-in and push identity the deliver phase uses (nothing is
 * pushed or opened); each row is OK, the forge's own words, or "Not checked" with what was said (crew's `ok: null`).
 * Signed out, it answers the one sign-in command instead.
 * Asked only when the person presses Check access: each check is a few live calls to the forge.
 */
const FORGE: Record<string, string> = { gitlab: 'GitLab', github: 'GitHub', azure_devops: 'Azure DevOps' };
/** A command the person copies (as StartOnLoginSettings shows its own). */
const CODE: React.CSSProperties = { background: 'var(--surface-rail)', color: 'var(--ink-high)', userSelect: 'all', overflowWrap: 'anywhere' };
const CHECK: Record<string, string> = { read_issues: 'Read issues', read_repository: 'Read the repository', push_branch: 'Push a branch', open_change: 'Open a merge or pull request' };

export function RepoForgeAccess({ repoId }: { repoId: string }): React.ReactElement {
  const [answer, setAnswer] = useState<RepoAccessCheckResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const check = async (): Promise<void> => {
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const a = await apiFetch<RepoAccessCheckResponse>(`/repos/${encodeURIComponent(repoId)}/access-check`);
      if (mine === seq.current) setAnswer(a);
    } catch (e) {
      if (mine === seq.current) setError(`crew could not run the check: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  };

  const forge = answer?.provider != null ? FORGE[answer.provider] ?? answer.provider : null;
  const status = answer?.credentials?.status;
  return (
    <section className="wk-card" data-testid="repo-forge-access">
      <SectionTitle>Connect and check access</SectionTitle>
      <p className="wk-field-note">crew uses the forge’s own sign-in on this computer (no token). Check access asks the forge what crew can do here: reads only, nothing is pushed or opened.</p>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" data-testid="repo-forge-check" disabled={busy} onClick={() => void check()}>
          {busy ? 'Checking…' : answer === null ? 'Check access' : 'Check again'}
        </button>
      </div>
      {error !== null && <p role="alert" className="wk-rp-state" data-tone="fail" data-testid="repo-forge-error">{error}</p>}
      {answer !== null && answer.provider === null && (
        <p className="wk-rp-state" data-testid="repo-forge-none">This repository’s remote is not on a forge crew delivers to, so there is nothing to sign in to.</p>
      )}
      {answer !== null && forge !== null && (
        <div className="flex flex-col gap-2 mt-3 min-w-0" data-testid="repo-forge-answer" data-provider={answer.provider} data-status={status ?? 'none'}>
          <p className="wk-rp-state" data-testid="repo-forge-status">
            {status === 'configured' ? `Signed in to ${forge} (${answer.host})${answer.check?.account != null ? ` as ${answer.check.account}` : ''}.`
              : status === 'missing' ? `Not signed in to ${forge} (${answer.host}) on the computer crew runs on.`
                : status === 'unknown' ? `${forge} did not answer in time; check again.`
                  : `${forge}: ${answer.credentials?.message ?? 'no sign-in state.'}`}
          </p>
          {answer.signIn !== null && (
            <div className="flex flex-col gap-1 min-w-0" data-testid="repo-forge-signin">
              <b>{status === 'configured' ? 'Sign in as someone else' : 'Sign in'}</b>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <code className="px-1 rounded min-w-0" style={CODE}>{answer.signIn}</code>
                <CopyButton command={answer.signIn} />
              </div>
              <p className="wk-field-note">Run it on the computer crew runs on: {forge} asks you in your browser. Then check again.</p>
            </div>
          )}
          {answer.check !== null && (
            <ul className="wk-pm-lines" data-testid="repo-forge-rows" aria-label={`What crew can do on ${answer.check.target}`}>
              {answer.check.rows.map((r) => (
                <li key={r.check} data-testid="repo-forge-row" data-check={r.check} data-ok={r.ok === null ? 'unknown' : r.ok ? 'yes' : 'no'}>
                  <b>{CHECK[r.check] ?? r.check}:</b> {r.ok === true ? 'OK. ' : r.ok === false ? 'No. ' : ''}{r.words}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
