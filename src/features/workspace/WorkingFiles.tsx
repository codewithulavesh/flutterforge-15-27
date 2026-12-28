import { useEffect, useRef, useState } from 'react';
import { Files, X } from 'lucide-react';
import { pythonRequest, type EngineSource } from '@/agent/pythonEngineClient';
import { FileCitations } from './PythonEngineWorkspace';

export function WorkingFiles({ jobId, token, paths }: { jobId: string; token: string; paths: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState('');
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<EngineSource>({});
  const [error, setError] = useState('');
  const version = JSON.stringify(paths);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError('');
    pythonRequest<{ files: EngineSource }>('jobs/' + jobId + '/source', token, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setSource(result.files); })
      .catch(err => { if (!controller.signal.aborted) setError(String(err)); });
    return () => controller.abort();
  }, [jobId, token, open, version]);
  const files = [...new Set(paths)].reverse();
  const path = selected || files[0];
  return <>
    <button title="Generated files" aria-label="Generated files" onClick={() => {
      setOpen(true);
      dialog.current?.showModal();
    }}><Files />{files.length}</button>
    <dialog ref={dialog} className="studio-working" aria-label="Generated source" onClose={() => setOpen(false)}>
      <header>Generated source · Read only
        <button aria-label="Close generated source" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </header>
      <div className="python-engine">
        <FileCitations files={files} label="generated files" onOpenFile={select} />
        <strong>{path}</strong>
        {error ? <p role="alert">{error}</p> :
          <pre>{source[path] ?? (Object.keys(source).length ? 'Removed from this draft.' : 'Loading source…')}</pre>}
      </div>
    </dialog>
  </>;
}
