import { isProviderAuthError } from '../providerError';
import { groupRetryMessages } from './groupRetryMessages';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MessageAction, MessageActions } from '@/components/ai-elements/message';
import { ArrowDown, Check, Copy, RotateCcw } from 'lucide-react';
import { ChatMessage, type ChatRole } from './ChatMessage';
import './chat.css';

export interface TranscriptMessage {
  id: string;
  role: ChatRole;
  content: string;
  isStreaming?: boolean;
  stopped?: boolean;
  timestamp?: string | number;
  /** Optional display name, used for activity and approval entries. */
  name?: string;
  /** Extra content below the message body, such as approval actions. */
  children?: ReactNode;
}

export interface ChatTranscriptProps {
  messages: TranscriptMessage[];
  onRegenerate?: (prompt: string) => void;
  /** Called after the user activates "jump to latest". The integrator can use it to clear unread badges, etc. */
  onScrollToBottom?: () => void;
}

/** Distance (px) from the bottom within which the transcript stays pinned to the latest message. */
const BOTTOM_THRESHOLD_PX = 200;

/**
 * Scrollable chat transcript with stick-to-bottom behaviour.
 *
 * Auto-scrolls to the newest message whenever `messages` changes, unless the
 * user has scrolled up more than 200px from the bottom. While unpinned a
 * "jump to latest" button is shown; activating it re-pins and scrolls down.
 */
export function ChatTranscript({ messages, onScrollToBottom, onRegenerate }: ChatTranscriptProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [pinned, setPinned] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const next = distanceFromBottom <= BOTTOM_THRESHOLD_PX;
    if (pinnedRef.current !== next) {
      pinnedRef.current = next;
      setPinned(next);
    }
  };

  // Keep the view pinned to the newest content while pinned. Runs on every
  // messages update — including streaming token bursts.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const jumpToBottom = () => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    pinnedRef.current = true;
    setPinned(true);
    onScrollToBottom?.();
  };

  const [copyStatus, setCopyStatus] = useState('');
  async function copyMessage(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
      setCopyStatus('Response copied');
    } catch {
      setCopyStatus('Clipboard unavailable. Select the response text to copy it.');
    }
  }
  const lastUser = messages.filter(message => message.role === 'user').at(-1);
  const showJumpButton = !pinned && messages.length > 0;

  const grouped = groupRetryMessages(messages);
  const renderMessage = (message: typeof grouped[number]) => (
          <ChatMessage
            key={message.id}
            role={message.role}
            content={message.content}
            isStreaming={message.isStreaming}
            stopped={message.stopped}
            timestamp={message.timestamp}
            name={message.name}
          >
            {message.repeatCount > 1 && <p className="studio-repeat-note">Same request sent {message.repeatCount} times · grouped for readability</p>}
            {message.children}
            {message.role === 'assistant' && !message.isStreaming && (
              <MessageActions className="studio-message-actions">
                <MessageAction
                  label="Copy response"
                  tooltip={copiedId === message.id ? "Copied!" : "Copy response"}
                  onClick={() => void copyMessage(message.id, message.content)}
                >
                  {copiedId === message.id ? (
                    <Check size={14} className="text-emerald-500" />
                  ) : (
                    <Copy size={14} />
                  )}
                </MessageAction>
                {onRegenerate && lastUser && message.id === messages.at(-1)?.id && (
                  <MessageAction
                    label="Retry last request"
                    tooltip="Retry last request"
                    onClick={() => onRegenerate(lastUser.content)}
                  >
                    <RotateCcw size={14} />
                  </MessageAction>
                )}
              </MessageActions>
            )}
          </ChatMessage>
  );
  const timeline = [];
  for (let index = 0; index < grouped.length;) {
    const start = index;
    while (grouped[index]?.role === 'user' && grouped[index + 1]?.role === 'assistant'
      && !grouped[index + 1].isStreaming && isProviderAuthError(grouped[index + 1].content)) {
      index += 2;
    }
    if (index === start) {
      timeline.push(renderMessage(grouped[index++]));
      continue;
    }
    const attempts = grouped.slice(start, index);
    const count = attempts.length / 2;
    timeline.push(<details key={attempts[0].id} className="chat-attempt-history">
      <summary>{count === 1 ? '1 unsuccessful request' : count + ' unsuccessful requests'} · View history</summary>
      {attempts.map(renderMessage)}
    </details>);
  }

  return (
    <div
      ref={scrollRef}
      className="chat-transcript"
      role="log"
      aria-live="polite"
      aria-label="Chat transcript"
      onScroll={handleScroll}
      tabIndex={0}
    >
      <div className="chat-transcript-inner">
        {timeline}
      </div>
      <span role="status" className="sr-only">{copyStatus}</span>
      {showJumpButton && (
        <button
          type="button"
          className="chat-jump-bottom"
          data-testid="chat-transcript-jump-bottom"
          aria-label="Jump to latest message"
          onClick={jumpToBottom}
        >
          <ArrowDown size={14} strokeWidth={2.5} aria-hidden="true" />
          <span>Jump to latest</span>
        </button>
      )}
    </div>
  );
}
