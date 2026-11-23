import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Code2, Loader2, MousePointer2, Redo2, RefreshCw, Undo2, X } from 'lucide-react';
import type { VisualProperty, VisualSession, VisualWidget } from '@/agent/visualEditorClient';
import { snapshotDiff } from '@/utils/versionDiff';
import './visual-editor.css';

interface Props {
  session: VisualSession | null;
  selected: VisualWidget | null;
  busy: boolean;
  blocked: boolean;
  error: string;
  conflicted: boolean;
  onApply: (property: VisualProperty['name'], value: string) => Promise<void>;
  onHistory: (direction: 'undo' | 'redo') => Promise<void>;
  onReload: () => Promise<void>;
  onClose: () => void;
  onOpenSource: (path: string) => void;
}

export function VisualEditorInspector({ session, selected, busy, blocked, error, conflicted, onApply, onHistory, onReload, onClose, onOpenSource }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => { setValues(Object.fromEntries(selected?.properties.map(property => [property.name, property.value]) ?? [])); }, [selected, session?.revision]);
  const changes = useMemo(() => session?.change ? snapshotDiff(
    { [session.change.path]: { content: session.change.before } },
    { [session.change.path]: { content: session.change.after } },
  ).files[0] : null, [session?.change]);
  const disabled = busy || blocked || conflicted;

  return <aside className="visual-editor-inspector" aria-label="Widget inspector" aria-busy={busy}>
    <header><span><MousePointer2 size={15} /> Widget inspector</span><button type="button" aria-label="Close widget inspector" disabled={busy} onClick={onClose}><X size={15} /></button></header>
    <div className="visual-editor-history" aria-label="Visual edit history">
      <button type="button" aria-label="Undo visual edit" disabled={disabled || !session?.canUndo} onClick={() => void onHistory('undo')}><Undo2 size={15} /> Undo</button>
      <button type="button" aria-label="Redo visual edit" disabled={disabled || !session?.canRedo} onClick={() => void onHistory('redo')}><Redo2 size={15} /> Redo</button>
      <button type="button" aria-label="Reload widget inspector" title="Rebuild selection from current source" disabled={busy || blocked} onClick={() => void onReload()}><RefreshCw size={15} /></button>
    </div>
    <div className="visual-editor-scroll">
      {busy && <p className="visual-editor-notice" role="status"><Loader2 size={16} className="animate-spin" /> Validating source and building preview…</p>}
      {blocked && <p className="visual-editor-notice">Save your editor changes and wait for execution to finish before editing widgets.</p>}
      {error && <div className="visual-editor-error" role="alert"><AlertCircle size={16} /><div>{error}{conflicted && <p>Reload the inspector to reconcile the current source before making another change.</p>}</div></div>}
      {!selected ? <div className="visual-editor-empty"><MousePointer2 size={26} /><h3>{session ? 'Select text in the preview' : 'Prepare visual editing'}</h3><p>{session ? 'Click a supported text widget to inspect its source and editable properties.' : 'The editor builds an instrumented preview from your current Flutter source.'}</p>{session && <p>{session.widgets.length} supported {session.widgets.length === 1 ? 'widget' : 'widgets'} found. Computed text and shared theme expressions remain editable in code.</p>}</div> : <>
        <div className="visual-editor-selection"><strong>{selected.widget}</strong><button type="button" className="visual-editor-source" onClick={() => onOpenSource(selected.path)} title="Open source file"><Code2 size={13} /><span>{selected.path}:{selected.line}</span></button></div>
        {selected.properties.map(property => <form className="visual-editor-property" key={property.name} onSubmit={event => { event.preventDefault(); if (!disabled) void onApply(property.name, values[property.name] ?? property.value); }}>
          <label htmlFor={`visual-property-${property.name}`}>{property.kind === 'text' ? 'Text content' : 'Text color'}</label>
          {property.kind === 'text' ? <textarea id={`visual-property-${property.name}`} rows={4} maxLength={10000} disabled={disabled} value={values[property.name] ?? property.value} onChange={event => setValues(previous => ({ ...previous, [property.name]: event.target.value }))} /> : <input id={`visual-property-${property.name}`} type="text" spellCheck={false} autoComplete="off" disabled={disabled} value={values[property.name] ?? property.value} onChange={event => setValues(previous => ({ ...previous, [property.name]: event.target.value }))} />}
          <button type="submit" className="visual-editor-apply" disabled={disabled || values[property.name] === property.value}><Check size={14} /> Apply {property.name}</button>
        </form>)}
        <p className="visual-editor-caption">Edits update this source declaration. Repeated instances of the same declaration update together.</p>
      </>}
      {changes && <details className="visual-editor-diff" open><summary>Source change <span>+{changes.additions} −{changes.deletions}</span></summary><p>{changes.path}</p><pre aria-label="Visual edit source diff">{changes.lines.map((line, index) => <span key={index} data-change={line.type}>{line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' '}{line.text}{'\n'}</span>)}</pre></details>}
    </div>
    {session && <footer title={session.revision}>Source revision {session.revision.slice(0, 10)}</footer>}
  </aside>;
}
