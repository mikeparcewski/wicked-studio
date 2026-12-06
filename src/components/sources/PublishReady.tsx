import { useEffect, useState } from 'react';
import { composedRunsOf, productPublishApi, publicationsOf, readyFor } from '../../api/productPublish.js';
import { PUBLISH_HASH } from '../../board/runPanelModel.js';
import { sessionPath } from '../../board/sessionModel.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useProjectsStore } from '../../store/projects.js';

/**
 * studio#1552: after a person grants a PM source's publish write (Jira `createJiraIssue`), the write is asked for in a
 * finished Compose job's "Publish the plan" block, not on this sheet and not at a deliver gate. This box lists the jobs
 * whose plan crew says can be published to this source now, each linking to that block (`#publish` opens the job's
 * panel at it). Reads only: crew's `GET /runs`, then `GET /projects/:id/product/publish/:runId` per finished Compose run.
 */

export const publishPath = (runId: string): string => `${sessionPath(`run:${runId}`)}${PUBLISH_HASH}`;

interface Ready { runId: string; projectId: string; items: number; target: string }
type State = { kind: 'reading' } | { kind: 'failed' } | { kind: 'read'; ready: Ready[]; unread: number };

export function PublishReady({ source, navigate }: { source: string; navigate?: Navigate }): React.ReactElement {
  const [state, setState] = useState<State>({ kind: 'reading' });
  const projects = useProjectsStore((s) => s.projects);
  useEffect(() => {
    let gone = false;
    setState({ kind: 'reading' });
    void (async () => {
      let runs: ReturnType<typeof composedRunsOf>;
      try {
        runs = composedRunsOf(await productPublishApi.runs());
      } catch {
        if (!gone) setState({ kind: 'failed' });
        return;
      }
      // One run's read failing is counted and said, not hidden.
      const answers = await Promise.all(runs.map(async (r): Promise<Ready | null | 'unread'> => {
        try {
          const a = publicationsOf(await productPublishApi.read(r.projectId, r.runId), r.runId);
          if (a === null) return 'unread';
          const ready = readyFor(a, source);
          return ready === null ? null : { ...r, ...ready };
        } catch {
          return 'unread';
        }
      }));
      if (gone) return;
      setState({ kind: 'read', ready: answers.filter((x): x is Ready => x !== null && x !== 'unread'), unread: answers.filter((x) => x === 'unread').length });
    })();
    return () => { gone = true; };
  }, [source]);

  const projectName = (id: string): string => projects.find((p) => p.id === id)?.name ?? id;
  return (
    <div className="wk-src-box" data-testid="pm-publish-ready" data-state={state.kind} aria-live="polite">
      <p className="wk-src-strong">Plans ready to publish</p>
      {state.kind === 'reading' && <p className="wk-src-note">Looking for jobs whose plan is ready to publish…</p>}
      {state.kind === 'failed' && <p className="wk-src-note wk-src-tone-fail" data-testid="pm-publish-ready-failed">crew’s job list could not be read, so no job is shown. A finished plan’s job page has the “Publish the plan” block.</p>}
      {state.kind === 'read' && state.ready.length === 0 && (
        <p className="wk-src-note" data-testid="pm-publish-ready-none">No job has a plan ready to publish to {source}. Compose a plan from a project’s requirements: when its job finishes, its “Publish the plan” block asks you to create the issues.</p>
      )}
      {state.kind === 'read' && state.ready.length > 0 && (
        <ul className="wk-src-plain" data-testid="pm-publish-ready-list">
          {state.ready.map((r) => (
            <li key={r.runId} className="wk-src-note" data-testid="pm-publish-ready-job" data-run={r.runId}>
              <a className="wk-link" href={publishPath(r.runId)} onClick={navigate === undefined ? undefined : (e) => { e.preventDefault(); navigate(publishPath(r.runId)); }}>
                Publish {r.items} issue{r.items === 1 ? '' : 's'} to {r.target}
              </a>
              {' '}from the plan in {projectName(r.projectId)}: the job’s “Publish the plan” block shows them, then asks you to create them.
            </li>
          ))}
        </ul>
      )}
      {state.kind === 'read' && state.unread > 0 && <p className="wk-src-note wk-src-tone-fail" data-testid="pm-publish-ready-unread">{state.unread} finished plan{state.unread === 1 ? '' : 's'} could not be read, so {state.unread === 1 ? 'it is' : 'they are'} not listed.</p>}
    </div>
  );
}
