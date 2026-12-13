import { useProjectBuild } from './useProjectBuild';

export function BuildOutputPanel() {
  const { state, events, running, error } = useProjectBuild();
  const verification = state?.executionMode === 'chat' || running ? undefined : state?.verification;
  const activity = events.filter(event => event.runId === state?.runId
    && ['status', 'progress', 'verification', 'failed'].includes(event.type)
    && Boolean(event.message || event.summary)).slice(-20);

  return (
    <div className="flex h-full flex-col bg-[var(--ff-bg)] font-mono text-xs">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--ff-border)] px-3 py-2 text-[var(--ff-text-muted)]">
        {running && <span className="size-3 animate-spin rounded-full border-2 border-[var(--ff-primary)] border-t-transparent" />}
        <span>{running ? 'Project execution in progress' : 'Flutter build output'}</span>
      </div>
      <div className="ff-scrollbar flex-1 space-y-2 overflow-y-auto px-3 py-2">
        {(error || state?.error) && <p role="alert" className="break-words text-[var(--ff-error)]">{error || state?.error}</p>}
        {verification && <div>
          <p>{verification.summary}</p>
          <ul className="studio-checks" aria-label="Flutter verification checks">
            {verification.steps?.map((step, index) => <li key={index}><code>{step.command}</code><span data-result={step.status}>{step.status}</span></li>)}
          </ul>
        </div>}
        {activity.length > 0 && <ol aria-label="Recent execution output" className="space-y-1 text-[var(--ff-text-muted)]">
          {activity.map(event => <li key={event.seq} className="whitespace-pre-wrap break-words">{event.message || event.summary}</li>)}
        </ol>}
        {!running && !verification && !activity.length && !error && !state?.error && <p className="text-[var(--ff-text-muted)]">Build your app to see Flutter verification results here.</p>}
      </div>
    </div>
  );
}
