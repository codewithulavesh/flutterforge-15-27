import {
  Message,
  MessageContent,
  MessageResponse,
  MessageAvatar,
  MessageHeader,
} from '@/components/ai-elements/message';
import { useState, type ReactNode } from 'react';
import { Bot, Square } from 'lucide-react';
import './chat.css';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessageProps {
  role: ChatRole;
  content: string;
  isStreaming?: boolean;
  stopped?: boolean;
  timestamp?: string | number;
  /** Display name override (e.g. the agent persona). Defaults to a sensible label per role. */
  name?: string;
  /** Extra rendered content below the message body — e.g. file-change chips, tool receipts. */
  children?: ReactNode;
}

const DEFAULT_NAMES: Record<ChatRole, string> = {
  user: 'You',
  assistant: 'FlutterForge',
  system: 'System',
};

function toDate(timestamp: string | number): Date | null {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTimestamp(timestamp: string | number): string {
  const date = toDate(timestamp);
  if (!date) return String(timestamp);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function dateTimeAttr(timestamp: string | number): string | undefined {
  return toDate(timestamp)?.toISOString();
}

/** Long user prompts are summarized with an explicit expansion control. */
function UserContent({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  const limit = 700;
  const long = content.length > limit;
  const shown = !long || open ? content : content.slice(0, limit).trimEnd() + '…';
  return <>
    <p className="chat-content">{shown}</p>
    {long && <button type="button" className="chat-content-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? 'Show less' : `Show full prompt (${content.length.toLocaleString()} characters)`}
    </button>}
  </>;
}

/**
 * A single chat message turn based on the AI SDK Elements Message pattern.
 * Supports distinct role alignment, markdown responses, action bars, and streaming states.
 */
export function ChatMessage({
  role,
  content,
  isStreaming = false,
  stopped = false,
  timestamp,
  name,
  children,
}: ChatMessageProps) {
  const displayName = name ?? DEFAULT_NAMES[role];
  const isUser = role === 'user';
  const isSystem = role === 'system';

  const ariaLabel = [
    `${role} message`,
    isStreaming ? 'generating' : null,
    stopped ? 'stopped' : null,
  ]
    .filter(Boolean)
    .join(', ');

  const className = [
    'chat-message',
    `chat-message--${role}`,
    isStreaming ? 'chat-message--streaming' : null,
    stopped ? 'chat-message--stopped' : null,
  ]
    .filter(Boolean)
    .join(' ');

  if (isSystem) {
    return (
      <div
        className={className}
        role="article"
        aria-label={ariaLabel}
        aria-busy={isStreaming || undefined}
        data-testid="chat-message-system"
      >
        <div className="chat-system-bubble">
          <MessageHeader className="chat-message-meta">
            <span className="chat-name">{displayName}</span>
            {timestamp !== undefined && (
              <time className="chat-timestamp" dateTime={dateTimeAttr(timestamp)}>
                {formatTimestamp(timestamp)}
              </time>
            )}
            {stopped && (
              <span className="chat-stopped-pill">
                <Square size={8} aria-hidden="true" fill="currentColor" />
                stopped
              </span>
            )}
          </MessageHeader>
          {content !== '' && <p className="chat-content">{content}</p>}
          {children && <div className="chat-message-children">{children}</div>}
        </div>
      </div>
    );
  }

  if (isUser) {    return (
      <Message
        from="user"
        className={className}
        role="article"
        aria-label={ariaLabel}
        aria-busy={isStreaming || undefined}
        data-testid="chat-message-user"
      >
        <div className="chat-message-body">
          <MessageHeader className="chat-message-meta">
            <span className="chat-name">{displayName}</span>
            {timestamp !== undefined && (
              <time className="chat-timestamp" dateTime={dateTimeAttr(timestamp)}>
                {formatTimestamp(timestamp)}
              </time>
            )}
            {stopped && (
              <span className="chat-stopped-pill">
                <Square size={8} aria-hidden="true" fill="currentColor" />
                stopped
              </span>
            )}
          </MessageHeader>
          <MessageContent className="chat-bubble chat-bubble--user">
            {content !== '' && <UserContent content={content} />}
            {children && <div className="chat-message-children">{children}</div>}
          </MessageContent>
        </div>
      </Message>
    );
  }

  return (
    <Message
      from="assistant"
      className={className}
      role="article"
      aria-label={ariaLabel}
      aria-busy={isStreaming || undefined}
      data-testid="chat-message-assistant"
    >
      <MessageAvatar
        className="chat-avatar"
        name={displayName}
        icon={<Bot size={16} strokeWidth={2} />}
        aria-hidden="true"
      />
      <div className="chat-message-body">
        <MessageHeader className="chat-message-meta">
          <span className="chat-name">{displayName}</span>
          {timestamp !== undefined && (
            <time className="chat-timestamp" dateTime={dateTimeAttr(timestamp)}>
              {formatTimestamp(timestamp)}
            </time>
          )}
          {stopped && (
            <span className="chat-stopped-pill">
              <Square size={8} aria-hidden="true" fill="currentColor" />
              stopped
            </span>
          )}
        </MessageHeader>
        <MessageContent className="chat-bubble chat-bubble--assistant">
          {content !== '' && <MessageResponse>{content}</MessageResponse>}
          {isStreaming && (
            <span className="chat-streaming" aria-hidden="true">
              <span className="chat-streaming-dot" />
              <span className="chat-streaming-dot" />
              <span className="chat-streaming-dot" />
            </span>
          )}
          {children && <div className="chat-message-children">{children}</div>}
        </MessageContent>
      </div>
    </Message>
  );
}
