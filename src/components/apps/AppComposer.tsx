import { useEffect, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { JobVisibilityNotice } from '../JobVisibilityNotice.js';
import { chipsOf, removeAboutChip, useComposerChips } from '../../store/composerChips.js';
import { OverflowMenu } from '../ui/OverflowMenu.js';
import { Composer, type ComposerSuggestion } from '../session/Composer.js';

/** Both app creation and subsequent turns choose between the two real review policies. */
export function AppReviewChoice({ oneSeat, onChange, busy }: {
  oneSeat: boolean;
  onChange: (value: boolean) => void;
  busy: boolean;
}): React.ReactElement {
  const disabled = busy ? 'Wait for this change to finish.' : null;
  return (
    <OverflowMenu label="App review" text={oneSeat ? 'I review' : 'Peer review'} icon={<ListChecks size={15} aria-hidden />}
      data-testid="app-review" items={[
        { id: 'peer', label: 'A second seat reviews', checked: !oneSeat, onSelect: () => onChange(false), disabled },
        { id: 'self', label: 'Build with one seat and accept the draft myself', checked: oneSeat, onSelect: () => onChange(true), disabled },
      ]} />
  );
}

const EMPTY: readonly never[] = [];

/** The composer collects the words. Crew admits the app turn and only a taken message clears the draft. */
export function AppComposer({ controls, voiceFocusRun = null, focusOnOpen = false, composerKey, text, setText, onSubmit, placeholder, ariaLabel, suggestions = EMPTY, readOnly = null, busy = false, testId = 'app-composer' }: {
  controls?: React.ReactNode;
  voiceFocusRun?: string | null;
  composerKey: string;
  focusOnOpen?: boolean;
  text: string;
  setText: (t: string) => void;
  /** The words and the component ids on the chips; true when the message was taken (then the box and chips clear). */
  onSubmit: (text: string, about: string[]) => Promise<boolean> | boolean;
  placeholder: string;
  ariaLabel: string;
  suggestions?: readonly ComposerSuggestion[];
  /** Why nothing can be sent from here (a framed studio): the box is read-only and says so. */
  readOnly?: string | null;
  /** A send is in flight: the box keeps typing, Send waits. */
  busy?: boolean;
  testId?: string;
}): React.ReactElement {
  const chips = useComposerChips((s) => chipsOf(s, composerKey));
  const box = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!focusOnOpen) return;
    box.current?.focus();
    box.current?.scrollIntoView?.({ block: 'center' });
  }, [focusOnOpen]);
  const latest = useRef(text);
  latest.current = text;
  const about = chips.filter((c) => c.kind === 'about' && c.key.startsWith('cmp:'));
  const [failure, setFailure] = useState<string | null>(null);
  const submitting = useRef(false);
  const limit = text.trim().length > 8000 ? 'Shorten your message to 8,000 characters.'
    : about.length > 20 ? 'Choose up to 20 components per change.' : null;
  const submit = async (): Promise<void> => {
    if (submitting.current || readOnly !== null || limit !== null || busy || text.trim() === '') return;
    submitting.current = true;
    setFailure(null);
    const sent = text;
    try {
      if (!await onSubmit(sent.trim(), about.map((c) => c.key.slice(4)))) return;
      for (const c of about) removeAboutChip(composerKey, c.key);
      // A new draft can arrive while the first one is in flight.
      if (latest.current === sent) setText('');
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not send. Your draft is still here.');
    } finally {
      submitting.current = false;
    }
  };
  return (
    <>
      {readOnly !== null && <p className="wk-composer-note" data-testid={`${testId}-readonly`}>{readOnly}</p>}
      {(limit ?? failure) !== null && <p className="wk-composer-note wk-composer-note--bad" role="alert">{limit ?? failure}</p>}
      {readOnly === null && <JobVisibilityNotice />}
      <Composer composerKey={composerKey} variant="session" inputRef={box} text={text} setText={setText}
        ariaLabel={ariaLabel} placeholder={placeholder} answerOnly scopedInput={{ testId, readOnly: readOnly !== null }}
        voiceFocusRun={voiceFocusRun} controls={controls} sendBlocked={busy || limit !== null} onSend={() => { void submit(); }}
        suggestions={readOnly === null ? suggestions.map((sg) => ({ ...sg, onPick: () => { sg.onPick(); box.current?.focus(); } })) : EMPTY} />
    </>
  );
}
