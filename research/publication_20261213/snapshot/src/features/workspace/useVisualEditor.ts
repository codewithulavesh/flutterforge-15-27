import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { postVisualDraft, type VisualDraft, selectedVisualWidget, visualEditorClient, type VisualProperty, type VisualSession } from '@/agent/visualEditorClient';

export function useVisualEditor(projectId: string | undefined, runId: string | undefined, frame: RefObject<HTMLIFrameElement>, onChanged: () => Promise<void>) {
  const [session, setSession] = useState<VisualSession | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflicted, setConflicted] = useState(false);
  const [open, setOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const close = useCallback(() => {
    request.current?.abort(); request.current = null;
    setSession(null); setSelectedId(null); setBusy(false); setError(''); setConflicted(false); setOpen(false);
  }, []);
  useEffect(() => { close(); return () => { request.current?.abort(); }; }, [projectId, runId, close]);
  useEffect(() => {
    if (!session) return;
    const receive = (event: MessageEvent) => {
      const widget = selectedVisualWidget(event, frame.current?.contentWindow, session);
      if (widget && !request.current) setSelectedId(widget.id);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [frame, session]);

  const selected = session?.widgets.find(widget => widget.id === selectedId) ?? null;
  const latestDraft = useRef<VisualDraft>({});
  const draft = useCallback((values: VisualDraft) => {
    latestDraft.current = values;
    if (session && selected) postVisualDraft(frame.current?.contentWindow, session, selected, values);
  }, [frame, selected, session]);
  useEffect(() => {
    const element = frame.current;
    return () => {
      latestDraft.current = {};
      if (element?.isConnected && session && selected) postVisualDraft(element.contentWindow, session, selected, {});
    };
  }, [frame, selected, session]);
  const replayDraft = () => draft(latestDraft.current);

  async function perform(operation: (signal: AbortSignal) => Promise<VisualSession>, changesSource: boolean) {
    if (!projectId || request.current) return;
    const abort = new AbortController(); request.current = abort;
    setBusy(true); setError(''); setOpen(true);
    try {
      const result = await operation(abort.signal);
      if (abort.signal.aborted) return;
      setSession(result); setConflicted(false);
      setSelectedId(previous => result.widgets.some(widget => widget.id === previous) ? previous : null);
      if (changesSource) await onChangedRef.current();
    } catch (cause) {
      if (abort.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : 'The visual editor request failed.');
      // Reconcile with the server after any failed mutation: it may have committed
      // before a network error. Never replay a potentially applied operation.
      if (changesSource) setConflicted(true);
    } finally {
      if (request.current === abort) { request.current = null; setBusy(false); }
    }
  }
  const start = () => perform(signal => visualEditorClient.start(projectId!, signal), false);
  const apply = (property: VisualProperty['name'], value: string) => {
    if (!session || !selectedId || conflicted) return Promise.resolve();
    return perform(signal => visualEditorClient.apply(projectId!, session, selectedId, property, value, signal), true);
  };
  const history = (direction: 'undo' | 'redo') => {
    if (!session || conflicted) return Promise.resolve();
    return perform(signal => visualEditorClient.history(projectId!, session, direction, signal), true);
  };
  return { session, selected, draft, replayDraft, busy, error, conflicted, open, start, apply, history, close };
}
