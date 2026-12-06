import { useEffect, useState } from 'react';
import { COMPOSED_RUNS_MAX, composedRunsOf, productPublishApi, publicationsOf, readyFor, type ReadyTarget } from '../../api/productPublish.js';
import { publishPath } from '../../board/runPanelModel.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useProjectsStore } from '../../store/projects.js';

/**
 * studio#1552: after a person grants a PM source's publish write (Jira `createJiraIssue`), the write is asked for in a
 * finished Compose job's "Publish the plan" block, not on this sheet and not at a deliver gate. This box lists the
 * targets on this source that a job's plan can be published to now, each linking to that block with the target picked.
 * Reads only: crew's `GET /runs`, then `GET /projects/:id/product/publish/:runId` per finished Compose run (the newest
 * few). `readKey`: a change to the source (its credential written again) reads again.
 */

interface Ready extends ReadyTarget { runId: string; projectId: string }
type State = { kind: 'reading' } | { kind: 'failed' } | { kind: 'read'; ready: Ready[]; unread: number; older: number };

export function PublishReady({ source, readKey, navigate }: { source: string; readKey?: string; navigate?: Navigate }): React.ReactElement {
  const [state, setState] = useState<State>({ kind: 'reading' });
  const projects = useProjectsStore((s) => s.projects);
  useEffect(() => {
    let gone = false;
    setState({ kind: 'reading' });
    void (async () => {
      let list: ReturnType<typeof composedRunsOf>;
      try {
        list = composedRunsOf(await productPublishApi.runs());
      } catch {
        list = null;
      }
      if (gone) return;
      if (list === null) { setState({ kind: 'failed' }); return; }
      // One run's read failing is counted and said, not hidden.
      const answers = await Promise.all(list.runs.map(async (r): Promise<Ready[] | 'unread'> => {
        try {
          const a = publicationsOf(await productPublishApi.read(r.projectId, r.runId), r.runId);
          return a === null ? 'unread' : readyFor(a, source).map((t) => ({ ...r, ...t }));
        } catch {
          return 'unread';
        }
      }));
      if (gone) return;
      setState({ kind: 'read', ready: answers.flatMap((x) => (x === 'unread' ? [] : x)), unread: answers.filter((x) => x === 'unread').length, older: list.older });
    })();
    return () => { gone = true; };
  }, [source, readKey]);

  const projectName = (id: string): string => projects.find((p) => p.id === id)?.name ?? id;
  const go = (e: React.MouseEvent<HTMLAnchorElement>, to: string): void => {
    // A new tab or window (a modified or middle click) is the browser's.
    if (navigate === undefined || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <div className="wk-src-box" data-testid="pm-publish-ready" data-state={state.kind} aria-busy={state.kind === 'reading'}>
      <p className="wk-src-strong">Plans ready to publish</p>
      {state.kind === 'reading' && <p className="wk-src-note">Looking for jobs whose plan is ready to publish…</p>}
      {state.kind === 'failed' && <p role="status" className="wk-src-note wk-src-tone-fail" data-testid="pm-publish-ready-failed">crew’s job list could not be read, so no job is shown. A finished plan’s job page has the “Publish the plan” block.</p>}
      {state.kind === 'read' && state.ready.length === 0 && state.unread === 0 && (
        <p role="status" className="wk-src-note" data-testid="pm-publish-ready-none">
          {state.older > 0 ? `None of the ${COMPOSED_RUNS_MAX} newest finished plans is ready to publish to ${source}.` : `No job has a plan ready to publish to ${source}.`}
          {' '}Compose a plan from a project’s requirements: when its job finishes, its “Publish the plan” block asks you to create the issues.
        </p>
      )}
      {state.kind === 'read' && state.ready.length > 0 && (
        <ul className="wk-src-plain" data-testid="pm-publish-ready-list">
          {state.ready.map((r) => {
            const to = publishPath(r.runId, r.source, r.repo);
            return (
              <li key={`${r.runId}\u0000${r.repo}`} className="wk-src-note" data-testid="pm-publish-ready-job" data-run={r.runId} data-repo={r.repo}>
                <a className="wk-link" href={to} onClick={(e) => go(e, to)}>
                  Publish {r.items} issue{r.items === 1 ? '' : 's'} to {r.target} from the plan in {projectName(r.projectId)}
                </a>
                : the job’s “Publish the plan” block shows them, then asks you to create them.
              </li>
            );
          })}
        </ul>
      )}
      {state.kind === 'read' && state.unread > 0 && (
        <p role="status" className="wk-src-note wk-src-tone-fail" data-testid="pm-publish-ready-unread">
          {state.unread} finished plan{state.unread === 1 ? '' : 's'} could not be read, so {state.unread === 1 ? 'it is' : 'they are'} not listed. A finished plan’s job page has the “Publish the plan” block.
        </p>
      )}
      {state.kind === 'read' && state.older > 0 && (
        <p className="wk-src-note" data-testid="pm-publish-ready-older">
          Only the {COMPOSED_RUNS_MAX} newest finished plans were checked: {state.older} older one{state.older === 1 ? ' was' : 's were'} not. {state.older === 1 ? 'Its job page still has' : 'Their job pages still have'} the “Publish the plan” block.
        </p>
      )}
    </div>
  );
}
