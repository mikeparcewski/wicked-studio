import type { ReactNode, Ref } from 'react';

/**
 * The editor's narrow conversation. The caller owns its authenticated history and
 * submit contract. A workspace with an existing composer can dock it in the
 * stable composerRef slot without replacing the input or the editor frame.
 */
export function ChatConversation({
  header, children, composer, composerRef, historyRef, historyLabel = 'Messages about this work', historyTestId, className,
}: {
  header: ReactNode;
  children: ReactNode;
  composer?: ReactNode;
  composerRef?: Ref<HTMLDivElement>;
  historyRef?: Ref<HTMLDivElement>;
  historyLabel?: string;
  historyTestId?: string;
  className?: string;
}): React.ReactElement {
  return (
    <div className={className ? `wk-editor-conversation ${className}` : 'wk-editor-conversation'} data-studio-part="ArtifactConversation">
      <header>{header}</header>
      <div className="wk-chatws-content wk-editor-history" aria-label={historyLabel} ref={historyRef} data-testid={historyTestId}>
        {children}
      </div>
      <div ref={composerRef} className="wk-editor-compose-slot">{composer}</div>
    </div>
  );
}
