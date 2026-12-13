import { useEffect, useState } from 'react';
import { platformRequest } from '@/agent/engineClient';

interface Event {
  eventId: string;
  seq: number;
  runId: string;
  type: string;
  taskId?: string;
  at: number;
}

export function ExecutionActivity({ projectId, runId }: { projectId: string; runId: string }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    let cursor = 0;
    let timer: ReturnType<typeof setTimeout>;
    setEvents([]);
    const poll = async () => {
      let caughtUp = true;
      try {
        const result = await platformRequest<{ events: Event[]; cursor: number }>(
          `/api/platform/projects/${encodeURIComponent(projectId)}/execution-events?after=${cursor}`, undefined, abort.signal);
        if (abort.signal.aborted) return;
        cursor = result.cursor;
        caughtUp = result.events.length < 200;
        setError(undefined);
        setEvents(previous => {
          const byId = new Map(previous.map(event => [event.eventId, event]));
          for (const event of result.events) if (event.runId === runId) byId.set(event.eventId, event);
          return [...byId.values()].sort((a, b) => a.seq - b.seq).slice(-20);
        });
      } catch {
        if (!abort.signal.aborted) setError('Activity could not refresh. Retrying…');
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => void poll(), caughtUp ? 2000 : 0);
      }
    };
    void poll();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [projectId, runId]);
  return <div aria-label="Execution activity">
    {error && <p role="status">{error}</p>}
    <ol>{events.map(event => <li key={event.eventId}>
      <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleTimeString()}</time>{' '}
      {event.type.replace(/[._]/g, ' ')}{event.taskId ? ` · ${event.taskId}` : ''}
    </li>)}</ol>
  </div>;
}
