import { Paperclip, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  authorSteeringRules,
  isSteeringUnsupported,
  STEERING_TYPE_LABELS,
  STEERING_UNSUPPORTED_COPY,
  type SteeringType,
} from '../api/steering.js';
import { sessionPath } from '../board/sessionModel.js';
import { importRuleFile, type ImportNote } from '../board/steerImport.js';
import type { Navigate } from '../hooks/useRoute.js';
import { AnswerInThread, useGateCleared } from './AnswerInThread.js';
import { ChatThread } from './ChatThread.js';
import { ChatConversation } from './chat/ChatConversation.js';
import { readFileText } from './fileText.js';
import { RuleRunActivity } from './RuleRunActivity.js';
import { Composer } from './session/Composer.js';
import { VoiceMicButton } from './voice/VoiceMicButton.js';

type Attachment = { id: number; file: File; canImport: boolean };
type RuleRequest = { kind: 'draft'; type: SteeringType; text: string; files: string[]; runId: string };
type Entry = RuleRequest | { kind: 'import'; type: SteeringType; notes: ImportNote[] };
type Props = {
  type: SteeringType;
  onClose: () => void;
  onStarted?: () => void;
  onAuthored: () => void;
  surface?: 'steering' | 'embedded';
  initialText?: string;
  navigate?: Navigate;
};

const documentOf = async ({ file }: Attachment) => ({ name: file.name, content: await readFileText(file) });

/** Each run keeps its own pending decision, even after another request is sent. */
function RuleTurn({ request, onAuthored, live, navigate }: {
  request: RuleRequest; onAuthored: () => void; live: boolean; navigate: Navigate | undefined;
}): React.ReactElement {
  const { runId, text, files, type } = request;
  const [resolved, setResolved] = useState(false);
  const awaiting = useGateCleared(runId, () => { setResolved(true); onAuthored(); });
  const href = sessionPath('run:' + runId);
  return (
    <section className="wk-rule-turn" data-run-id={runId}>
      <ChatThread messages={[{ kind: 'user', text }]} view="full" layout="list" seatOrder={[]} items={[]} compactReplies />
      {files.length > 0 && <p className="wk-rule-files-sent">{files.join(' · ')}</p>}
      <div className="wk-rule-status">
        <span>{STEERING_TYPE_LABELS[type]} rules</span>
        <a href={href} className="wk-link" onClick={(e) => {
          if (!navigate || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault(); navigate(href);
        }}>Open job</a>
      </div>
      {live && <RuleRunActivity runId={runId} />}
      <AnswerInThread subject={{ kind: 'run', runId }} {...(navigate ? { navigate } : {})} />
      {!awaiting && resolved && <p role="status" className="wk-field-note">Decision recorded. Check the job for the result.</p>}
      {!live && !awaiting && !resolved && (
        <p role="status" data-testid="steering-author-waiting" className="wk-field-note">
          Job {runId} started. When the draft is ready, review it in the job.
        </p>
      )}
    </section>
  );
}

/** The input requests a governed rule draft. Only an explicit import takes the direct import path. */
export function AuthorPanel({ type, onClose, onStarted, onAuthored, surface = 'embedded', initialText = '', navigate }: Props): React.ReactElement {
  const steering = surface === 'steering';
  const key = useId();
  const [text, setText] = useState(initialText);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState<'launch' | 'import' | null>(null);
  const [error, setError] = useState<{ unsupported: boolean; message: string } | null>(null);
  const [drag, setDrag] = useState(false);
  const sequence = useRef(0);
  const picker = useRef<HTMLInputElement | null>(null);
  const history = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const submitting = useRef(false);
  const label = STEERING_TYPE_LABELS[type];
  const finished = !steering && entries.length > 0;

  useEffect(() => {
    const el = history.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  const attach = (files: FileList): void => {
    if (finished || (!steering && submitting.current)) return;
    const next = Array.from(files, file => ({
      id: ++sequence.current, file, canImport: steering && /\.(?:md|markdown|json)$/iu.test(file.name),
    }));
    setAttachments(current => [...current, ...next]);
  };

  const submit = async (direct?: Attachment): Promise<void> => {
    if (submitting.current || finished || (direct ? !direct.canImport : !text.trim())) return;
    submitting.current = true;
    setBusy(direct ? 'import' : 'launch');
    setError(null);
    try {
      if (direct) {
        const notes = await importRuleFile(await documentOf(direct), type);
        setEntries(current => [...current, { kind: 'import', type, notes }]);
        // Keep a rejected file for correction or analysis. Never repeat a partially accepted batch.
        if (notes.some(note => note.tone === 'work')) {
          setAttachments(current => current.filter(item => item.id !== direct.id));
          onAuthored();
        }
      } else {
        const documents = await Promise.all(attachments.map(documentOf));
        const instructions = text.trim();
        const { runId } = await authorSteeringRules({
          instructions, type, ...(documents.length ? { documents } : {}),
        });
        setEntries(current => [...current, { kind: 'draft', text: instructions, files: documents.map(doc => doc.name), type, runId }]);
        onStarted?.();
        // A second draft or an attachment added while the request was in flight belongs to the next message.
        setText(current => current === text ? '' : current);
        setAttachments(current => current.filter(item => !attachments.includes(item)));
      }
    } catch (cause) {
      const unsupported = isSteeringUnsupported(cause);
      setError({ unsupported, message: unsupported ? STEERING_UNSUPPORTED_COPY : cause instanceof Error ? cause.message : String(cause) });
    } finally {
      submitting.current = false;
      setBusy(null);
    }
  };

  const files = attachments.length > 0 ? (
    <div className="wk-rule-files" aria-label="Attachments" role="group">
      {attachments.map(item => (
        <div key={item.id} data-testid="steering-author-file-chip" className="wk-rule-file">
          <span>{item.file.name}</span>
          <button type="button" className="wk-btn wk-btn--quiet wk-btn--icon" aria-label={'Remove ' + item.file.name}
            disabled={busy !== null} onClick={() => setAttachments(current => current.filter(entry => entry.id !== item.id))}>
            <X size={14} aria-hidden />
          </button>
          {item.canImport && <div className="wk-rule-file-choices">
            <button type="button" className="wk-link" data-testid="assist-analyze" disabled={busy !== null} onClick={() => {
              setAttachments(current => current.map(entry => entry.id === item.id ? { ...entry, canImport: false } : entry));
              input.current?.focus();
            }}>Analyze with chat</button>
            <button type="button" className="wk-link" data-testid="assist-import-now" disabled={busy !== null}
              title="Import these rules immediately" onClick={() => void submit(item)}>Import directly</button>
          </div>}
        </div>
      ))}
    </div>
  ) : null;

  return (
    <section className="wk-rule-author" data-surface={surface} data-drag={drag || undefined}
      data-testid="steering-author-panel" aria-label={'Draft ' + label + ' rules'}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault(); e.stopPropagation(); setDrag(false); attach(e.dataTransfer.files);
      }}>
      <ChatConversation historyRef={history} historyLabel="Rule requests" header={<>
        <div className="wk-rule-title">
          <strong>{steering ? 'Steering · ' + label : 'Add ' + label + ' rules with chat'}</strong>
          <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" onClick={onClose}
            data-testid={steering ? 'assist-dock-toggle' : 'steering-author-close'}>Close</button>
        </div>
        <p>Send a request to draft rules. Review and approve them in the job before they take effect.</p>
      </>} composer={!finished && (
        <div className="wk-chatws-compose">
          {error && <p role="alert" data-testid={error.unsupported ? 'steering-author-unsupported' : 'steering-author-error'}
            className="wk-composer-note wk-composer-note--bad">{error.message}</p>}
          {busy && <p role="status" className="wk-field-note">{busy === 'launch' ? 'Starting draft…' : 'Importing rules…'}</p>}
          <Composer composerKey={'rules:' + key} variant="session" inputRef={input}
            text={text} setText={setText} onSend={() => { void submit(); }} sendBlocked={busy !== null}
            ariaLabel="What should these rules steer?" placeholder={'Describe the ' + label.toLowerCase() + ' rules…'}
            answerOnly scopedInput={steering
              ? { testId: 'assist', readOnly: false, inputProps: { 'data-testid': 'assist-input', 'data-type-target': 'page' } }
              : { testId: 'steering-author', readOnly: busy !== null,
                  inputProps: { 'data-testid': 'steering-author-instructions' },
                  sendProps: { 'data-testid': 'steering-author-launch', 'aria-label': 'Launch authoring run' } }}
            pendingAttachments={files}
            controls={<div className="wk-rule-controls">
              <span data-testid="steering-author-files">
                <input ref={picker} type="file" multiple hidden data-testid={steering ? 'assist-attach' : 'steering-author-files-input'}
                  onChange={e => { if (e.currentTarget.files) attach(e.currentTarget.files); e.currentTarget.value = ''; }} />
                <button type="button" className="wk-btn wk-btn--quiet wk-btn--icon" aria-label="Attach files" title="Attach files"
                  disabled={!steering && busy !== null} onClick={() => picker.current?.click()}>
                  <Paperclip size={16} aria-hidden />
                </button>
              </span>
              {steering && <VoiceMicButton size="xs" testId="assist-voice-open" />}
            </div>} />
        </div>
      )}>
        {entries.length === 0 && <p className="wk-field-note">Attach a document to use as a source.{steering && ' Markdown and JSON files also offer immediate import.'}</p>}
        {entries.map((entry, i) => entry.kind === 'draft'
          ? <RuleTurn key={entry.runId} request={entry} onAuthored={onAuthored} navigate={navigate} live={steering} />
          : <section key={i} className="wk-rule-import" role="status">
              <strong>{STEERING_TYPE_LABELS[entry.type]} import</strong>
              {entry.notes.map((note, index) => <p key={index} data-tone={note.tone}>{note.text}</p>)}
            </section>)}
      </ChatConversation>
    </section>
  );
}
