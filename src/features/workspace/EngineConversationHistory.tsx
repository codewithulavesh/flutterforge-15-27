import { MessageSquare } from 'lucide-react';
import { EngineReply, operations, statusNames, usePythonEngineContext } from './PythonEngineWorkspace';

/** Engine job history for the current conversation, shown in the History view. */
export function EngineConversationHistory() {
  const engine = usePythonEngineContext();
  if (!engine) return null;
  return (
    <section aria-label="Project conversation" className="ff-card p-4">
      <div className="flex items-center gap-2">
        <MessageSquare size={16} className="text-[var(--ff-primary)]" />
        <h3 className="text-sm font-semibold text-[var(--ff-text)]">Project conversation</h3>
        <span className="ml-auto text-[10px] text-[var(--ff-text-dim)]">
          {engine.history.length} message{engine.history.length === 1 ? '' : 's'}
        </span>
      </div>
      {engine.history.length === 0 ? (
        <p className="mt-3 text-xs text-[var(--ff-text-dim)]">
          No engine messages yet. Start a chat or build and it will appear here.
        </p>
      ) : (
        <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1 ff-scrollbar" aria-label="Engine conversation messages">
          {[...engine.history].reverse().map((item) => (
            <li key={item.id} className="rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface-2)] p-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--ff-text-dim)]">
                <span className="font-semibold uppercase tracking-wider">{operations[item.kind]}</span>
                <span aria-hidden>·</span>
                <span>{statusNames[item.status]}</span>
              </div>
              {item.prompt && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--ff-text)]">{item.prompt}</p>}
              {item.result?.reply ? (
                <EngineReply text={item.result.reply} />
              ) : !item.error && item.result?.summary ? (
                <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--ff-text-muted)]">{item.result.summary}</p>
              ) : null}
              {item.error && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--ff-error)]">{item.error}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
