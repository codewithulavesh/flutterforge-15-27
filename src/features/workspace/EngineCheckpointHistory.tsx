import { useEffect, useRef, useState } from 'react';
import { AlertCircle, History, Loader2, RefreshCw, RotateCcw, X } from 'lucide-react';
import { engineerRequest, type EngineerStatus } from '@/agent/engineClient';

interface Checkpoint { id: string; label: string; files: number; createdAt: number | string }
interface Props { projectId: string; disabled: boolean; onRestored: () => Promise<void>; onClose: () => void }

export function EngineCheckpointHistory({ projectId, disabled, onRestored, onClose }: Props) {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const request = useRef<AbortController | null>(null);
  const restored = useRef(onRestored); restored.current = onRestored;

  async function load() {
    request.current?.abort(); const abort = new AbortController(); request.current = abort;
    setBusy(true); setError('');
    try {
      const result = await engineerRequest<{ checkpoints: Checkpoint[] }>(projectId, 'checkpoints', undefined, abort.signal);
      if (!abort.signal.aborted) setCheckpoints(result.checkpoints);
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load checkpoints.'); }
    finally { if (!abort.signal.aborted) { setBusy(false); request.current = null; } }
  }
  useEffect(() => { setCheckpoints([]); setConfirm(null); setNotice(''); void load(); return () => request.current?.abort(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function restore(checkpointId: string) {
    if (busy || disabled) return;
    const abort = new AbortController(); request.current = abort; setBusy(true); setError(''); setNotice('');
    try {
      const accepted = await engineerRequest<{ accepted: true; runId: string }>(projectId, 'restore-checkpoint', { checkpointId }, abort.signal);
      if (abort.signal.aborted) return;
      setConfirm(null); setNotice('Restoring source, verifying, and rebuilding preview…');
      const deadline = Date.now() + 15 * 60 * 1000;
      for (;;) {
        const state = await engineerRequest<EngineerStatus>(projectId, 'state', undefined, abort.signal);
        if (state.runId !== accepted.runId) throw new Error('A different execution replaced this restore. Refresh the project to inspect its current state.');
        if (['completed', 'failed', 'cancelled', 'interrupted'].includes(state.status)) {
          await restored.current();
          if (state.status !== 'completed') throw new Error(state.error || `Restore verification ${state.status}. Inspect the source and build output before continuing.`);
          setNotice('Checkpoint restored and preview rebuilt.'); break;
        }
        if (Date.now() >= deadline) throw new Error('Restore is still running. Check execution status; this request has not been repeated.');
        await new Promise<void>((resolve, reject) => {
          const cancel = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
          const timer = setTimeout(() => { abort.signal.removeEventListener('abort', cancel); resolve(); }, 1000);
          abort.signal.addEventListener('abort', cancel, { once: true });
        });
      }
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Checkpoint restoration failed.'); }
    finally { if (!abort.signal.aborted) { setBusy(false); request.current = null; } }
  }
  return <aside className="engine-checkpoints" aria-label="Project checkpoints" aria-busy={busy}>
    <header><span><History size={15} /> Project checkpoints</span><div><button type="button" aria-label="Refresh project checkpoints" disabled={busy} onClick={() => void load()}><RefreshCw size={15} /></button><button type="button" aria-label="Close project checkpoints" disabled={busy} onClick={onClose}><X size={15} /></button></div></header>
    <p>Restore the source in this project, then rebuild its preview. External database records and deployments are unaffected.</p>
    {disabled && <p>Finish the current execution and save editor changes before restoring.</p>}
    {busy && <p role="status"><Loader2 size={15} className="animate-spin" /> Working…</p>}
    {error && <p className="visual-editor-error" role="alert"><AlertCircle size={15} />{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <ul>{checkpoints.map(checkpoint => <li key={checkpoint.id}><div><strong>{checkpoint.label || 'Project checkpoint'}</strong><small>{new Date(checkpoint.createdAt).toLocaleString()} · {checkpoint.files} files</small><code>{checkpoint.id.slice(0, 10)}</code></div>{confirm === checkpoint.id ? <div className="engine-checkpoint-confirm"><p>Replace current saved source with this checkpoint?</p><button type="button" disabled={busy || disabled} onClick={() => void restore(checkpoint.id)}>Restore source</button><button type="button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div> : <button type="button" aria-label={`Restore ${checkpoint.label || checkpoint.id}`} disabled={busy || disabled} onClick={() => setConfirm(checkpoint.id)}><RotateCcw size={14} /> Restore</button>}</li>)}</ul>
    {!busy && !error && !checkpoints.length && <p>No source checkpoints yet. Build this project to create one.</p>}
  </aside>;
}
