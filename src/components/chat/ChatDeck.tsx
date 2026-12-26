import { useCallback, useEffect, useState } from 'react';
import { listDocs } from '../../api/interactive.js';
import type { SessionView } from '../../api/types.js';
import { editorKindOf } from '../../board/artifactMorph.js';
import { draftRunOf, draftState } from '../../board/draftStatus.js';
import { everythingPath } from '../../board/everythingModel.js';
import { useHostPanel } from '../../editors/hostApi.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { artifactKey } from '../../store/artifactSizes.js';
import type { DocFormat } from '../DocSubjectPicker.js';
import { DraftStatus } from '../everything/DraftStatus.js';
import { RunHostProvider } from '../editorHost/RunHostContext.js';
import { ArtifactMorph } from '../session/ArtifactMorph.js';

export type DeckAddress = { projectId: string; docId: string; format: DocFormat };
export const deckComposerKey = ({ projectId, docId }: DeckAddress): string => `chatws:${projectId}/${docId}`;

export function ChatDeck({ deck, runs, runsLoaded, runChatId, navigate, onAsk }: {
  deck: DeckAddress;
  runs: SessionView[];
  runsLoaded: boolean;
  runChatId: boolean;
  navigate: Navigate;
  onAsk?: () => void;
}): React.ReactElement {
  return <RunHostProvider value={{ runId: null, chatPanel: true, ...(onAsk !== undefined ? { askArtifact: onAsk } : {}) }}>
    <DeckArtifact key={artifactKey(deck.projectId, deck.docId, 'chatws')}
      deck={deck} runs={runs} runsLoaded={runsLoaded} runChatId={runChatId} navigate={navigate} />
  </RunHostProvider>;
}

function DeckArtifact({ deck, runs, runsLoaded, runChatId, navigate }: {
  deck: DeckAddress; runs: SessionView[]; runsLoaded: boolean; runChatId: boolean; navigate: Navigate;
}): React.ReactElement {
  const { projectId, docId, format } = deck;
  const [head, setHead] = useState(0);
  const [openAnyway, setOpenAnyway] = useState(false);
  const [readError, setReadError] = useState(false);
  const reveal = useCallback(() => setOpenAnyway(true), []);
  const key = artifactKey(projectId, docId, 'chatws');
  useEffect(() => () => {
    const store = useHostPanel.getState();
    if (store.group?.binding.artifactKey === key) store.closeGroup();
  }, [key]);
  const run = draftRunOf(runs, projectId, docId);
  const state = run !== null ? draftState(run) : runsLoaded ? 'reading' : 'writing';
  const ready = head > 0 || openAnyway;
  const title = docId.replace(/[-_]/g, ' ');
  useEffect(() => {
    if (ready || state === 'stopped') return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const docs = await listDocs(projectId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setReadError(false);
        const version = docs.find((doc) => doc.name === docId)?.head ?? 0;
        if (version > 0) { setHead(version); return; }
      } catch {
        if (!controller.signal.aborted) setReadError(true);
      }
      if (!controller.signal.aborted) timer = setTimeout(() => { void read(); }, 2500);
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [docId, projectId, ready, state]);

  return <section className="wk-chatws-deck" aria-label="Current document">
    {ready ? <ArtifactMorph artifactKey={key} title={title}
      docId={docId} projectId={projectId} composerKey={deckComposerKey(deck)} kind={editorKindOf(format)} />
      : <DraftStatus projectId={projectId} docId={docId} title={title} state={state} run={run} runChatId={runChatId}
        navigate={navigate} onOpenAnyway={reveal} />}
    {readError && <p className="wk-chatws-status" role="status">Couldn’t read the draft yet. Retrying…</p>}
    <a className="wk-link wk-chatws-thread-link" href={everythingPath({ tab: 'made', kind: 'all', project: projectId, open: docId })}>
      Open in Made
    </a>
  </section>;
}
