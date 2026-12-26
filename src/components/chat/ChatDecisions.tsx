import { useState } from 'react';
import type { SessionView } from '../../api/types.js';
import { isAskTurnRun } from '../../board/askTurn.js';
import { plainGateQuestion } from '../../board/deskWords.js';
import { chatComposerKey } from '../../board/sessionModel.js';
import { proposalKindOf } from '../../board/proposalCard.js';
import { useOwnGateRead } from '../../hooks/useOwnGateRead.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useElicitationStore } from '../../store/elicitations.js';
import { useGateStore } from '../../store/gates.js';
import { InlineUndo } from '../InlineUndo.js';
import { useRunChain } from '../session/ChainLine.js';
import { DecisionDockFrame, Docked, type DockItem } from '../session/DecisionDock.js';
import { GateRow } from '../session/GateRow.js';
import { RunArtifacts } from '../session/RunArtifacts.js';
import { ProposalCard } from '../session/ProposalCard.js';
import { ChatQuestions, RunQuestions } from '../session/ThreadQuestions.js';

const ended = new Set(['completed', 'cancelled', 'failed']);

function ReviewProposal({ view, label, composerKey }: { view: SessionView; label: string; composerKey: string }): React.ReactElement {
  const { chain } = useRunChain(view);
  // The plan's own editor, as on the job's page: change, add or reorder steps, then approve exactly those.
  const [editing, setEditing] = useState(false);
  return <details className="wk-chatws-decision-details">
    <summary>{label}</summary>
    <ProposalCard view={view} chain={chain} variant="chat" onEdit={() => setEditing((open) => !open)} editing={editing} />
    {editing && <RunArtifacts view={view} composerKey={composerKey} chain={chain} only="plan" frame={(_who, _suffix, cards) => <>{cards}</>} />}
  </details>;
}

/** This chat's own waiting job asks for its own question: the page's shared read covers the first eight waiting jobs. */
function OwnGateRead({ view }: { view: SessionView }): null {
  useOwnGateRead(view.session.id, view.session.status);
  return null;
}

export function ChatDecisions({ chatId, runs, navigate, children }: {
  chatId: string | null; runs: SessionView[]; navigate: Navigate; children: React.ReactNode;
}): React.ReactElement {
  const gates = useGateStore((s) => s.gates);
  const elicitations = useElicitationStore((s) => s.elicitations);
  const live = runs.filter((view) => !ended.has(view.session.status));
  const items: DockItem[] = [];
  const bodies = live.map((view) => {
    const { id } = view.session;
    const gate = isAskTurnRun(view.session) ? undefined : gates[id];
    const elicitation = elicitations[id];
    if (elicitation !== undefined) items.push({ key: id, who: null, since: Date.parse(elicitation.receivedAt) || null, question: elicitation.message, tone: 'waiting' });
    else if (gate !== undefined) items.push({ key: id, who: null, since: gate.receivedAt, question: plainGateQuestion(gate.prompt, gate.gateKind), tone: 'waiting' });
    const proposal = proposalKindOf(id, gate, view.units);
    return <div key={id}>
      {gate !== undefined && elicitation === undefined && (
        <Docked key={gate.receivedAt} dockKey={id} open marker={null}>
          {proposal === null ? <GateRow view={view} gate={gate} navigate={navigate} />
            : <ReviewProposal view={view} composerKey={chatId === null ? 'chatws:new' : chatComposerKey(chatId)} label={proposal === 'plan' ? 'Review plan' : 'Review delivery'} />}
        </Docked>
      )}
      <RunQuestions view={view} />
    </div>;
  });
  if (chatId !== null) {
    const gate = gates[chatId];
    const elicitation = elicitations[chatId];
    if (gate !== undefined || elicitation !== undefined) items.push({
      key: chatId, who: null, since: gate?.receivedAt ?? null,
      question: elicitation?.message ?? plainGateQuestion(gate?.prompt, gate?.gateKind), tone: 'waiting',
    });
  }
  return <DecisionDockFrame items={items} composer={() => children}>
    {live.filter((view) => !isAskTurnRun(view.session)).map((view) => <OwnGateRead key={view.session.id} view={view} />)}
    {bodies}
    {chatId !== null && <ChatQuestions chatId={chatId} />}
    <InlineUndo host="session-gates" fallback keys={[...runs.map(({ session }) => session.id), ...(chatId === null ? [] : [chatId])]
      .flatMap((id) => [`gate:${id}`, `plan:${id}`])} />
  </DecisionDockFrame>;
}
