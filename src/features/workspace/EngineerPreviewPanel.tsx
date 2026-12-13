import { EngineerError } from './EngineerError';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Code2, Hammer, History, MousePointer2, Maximize2, Minimize2, RotateCw, ZoomIn, ZoomOut, Loader2, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { BuildBreak } from './BuildBreak';
import { useProjectBuild } from './useProjectBuild';
import { useProjectStore } from '@/stores/project.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import './workspace-engine.css';
import { useVisualEditor } from './useVisualEditor';
import { VisualEditorInspector } from './VisualEditorInspector';
import { EngineCheckpointHistory } from './EngineCheckpointHistory';

export function EngineerPreviewPanel() {
  const { currentProject, files, loadFiles } = useProjectStore();
  const { setActiveView, openFile } = useWorkspaceStore();
  const { state, events, refresh, error: sessionError, build, canBuild, dirty, running, waiting } = useProjectBuild();
  const [error, setError] = useState('');
  const [device, setDevice] = useState(currentProject?.platform === 'mobile' ? 'mobile' : 'desktop');
  const [reload, setReload] = useState(0); const [loaded, setLoaded] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const visual = useVisualEditor(currentProject?.id, state?.runId, frame, async () => {
    if (currentProject) await loadFiles(currentProject.id);
    await refresh();
  });
  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [landscape, setLandscape] = useState(false);
  const dartCount = files.filter(file => !file.is_directory && file.path.endsWith('.dart')).length;
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === panel.current) await document.exitFullscreen();
      else await panel.current?.requestFullscreen();
    } catch { setError('Fullscreen is unavailable in this browser. Open the preview in a new tab.'); }
  }
  const url = visual.session?.previewUrl || (state?.preview?.status === 'running' ? state.preview.url : null);
  useEffect(() => { setLoaded(false); }, [url, reload]);
  const editsBlocked = running || waiting || dirty || Boolean(sessionError) || dartCount === 0;
  const latest = events.filter(event => event.runId === state?.runId && ['progress', 'tool_start', 'status'].includes(event.type)).at(-1);
  const activity = latest?.tool ? `Running ${latest.tool.replaceAll('_', ' ')}` : latest?.message || 'Starting execution…';
  useEffect(() => { setError(''); }, [currentProject?.id, state?.runId]);
  const revision = url ? new URL(url, window.location.origin).pathname.split('/').filter(Boolean).at(-1)?.slice(0, 7) : undefined;
  async function compile() {
    if (!canBuild || visual.busy) return;
    setError('');
    try { await build(visual.close); }
    catch (err) { setError(err instanceof Error ? err.message : 'Build failed.'); }
  }
  return <section ref={panel} className="engine-preview-panel" aria-label="Application preview">
    <div className="engine-preview-toolbar">
      {url && <><div className="engine-preview-devices" aria-label="Preview device">
        {([{ name: 'mobile', Icon: Smartphone }, { name: 'tablet', Icon: Tablet }, { name: 'desktop', Icon: Monitor }]).map(({ name, Icon }) =>
          <button key={name} title={name} aria-label={name + ' preview'} aria-pressed={device === name} onClick={() => setDevice(name)}>
            <Icon size={15} /><span>{name}</span>
          </button>)}
      </div>
      <span className="studio-dart-count">{dartCount} Dart {dartCount === 1 ? 'file' : 'files'}</span>
      <div className="studio-preview-zoom">
        <button aria-label="Zoom out" title="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(z => z - 10)}><ZoomOut size={15} /></button>
        <button aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
        <button aria-label="Zoom in" title="Zoom in" disabled={zoom >= 150} onClick={() => setZoom(z => z + 10)}><ZoomIn size={15} /></button>
      </div>
      <button aria-label="Rotate device" title="Rotate device" aria-pressed={landscape && device !== 'desktop'} disabled={device === 'desktop'} onClick={() => setLandscape(value => !value)}><RotateCw size={15} /></button>
      <button aria-label="Refresh preview" title="Refresh preview" disabled={!url} onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /></button>
      <button aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title="Fullscreen" onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
      <button className="visual-editor-toggle" aria-pressed={visual.open} disabled={!currentProject || editsBlocked || visual.busy} onClick={() => { setCheckpointsOpen(false); if (visual.open) visual.close(); else void visual.start(); }}><MousePointer2 size={15} /> Edit widgets</button>
      </>}
      <button aria-label="Project checkpoints" title="Project checkpoints" aria-pressed={checkpointsOpen} disabled={!currentProject || visual.busy} onClick={() => { visual.close(); setCheckpointsOpen(value => !value); }}><History size={15} /></button>
      {url && <button className="studio-compile" disabled={!canBuild || visual.busy} onClick={() => void compile()}><Hammer size={15} /> Compile</button>}
    </div>
    {running && <BuildBreak key={currentProject?.id} activity={activity} />}
    <div className="engine-preview-body"><div className="engine-preview-canvas">
      {url ? <div className={`engine-preview-frame engine-preview-frame-${device} ${landscape ? 'studio-landscape' : ''}`}>
        {!loaded && <div className="engine-preview-loading"><Loader2 className="animate-spin" size={19} /> Loading application…</div>}
        <iframe ref={frame} style={{ width: (10000 / zoom) + '%', height: (10000 / zoom) + '%', transform: 'scale(' + zoom / 100 + ')', transformOrigin: 'top left' }} key={`${url}-${reload}`} src={url} title="Running Flutter application" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" referrerPolicy="no-referrer" onLoad={() => { setLoaded(true); visual.replayDraft(); }} />
      </div> : <div className="engine-preview-empty">
        <div className="engine-preview-emblem">{running ? <Loader2 className="animate-spin" size={27} /> : <Code2 size={29} strokeWidth={1.4} />}</div>

        <h2>{waiting ? 'Execution needs your attention' : running ? 'Preparing your preview' : state?.status === 'failed' ? 'Preview unavailable' : dartCount === 0 ? 'Your app starts here' : 'Preview your Flutter app'}</h2>
        <p>{waiting ? 'Review the pending execution in AI Chat.' : running ? 'The preview will open when the build passes.' : state?.status === 'failed' ? 'Open chat to review the failed build and try again.' : dirty ? 'Save your editor changes before compiling.' : dartCount > 0 ? 'Compile the current source to open an interactive preview.' : 'Describe your app in AI Chat to generate your first preview.'}</p>
        <div className="engine-preview-empty-actions">
          {canBuild && dartCount > 0 && <button onClick={() => void compile()}>Build current project</button>}
          <button onClick={() => setActiveView('ai-builder')}>{waiting ? 'Review execution' : 'Open project chat'}</button>
        </div>
      </div>}
    </div>
    {visual.open && <VisualEditorInspector session={visual.session} selected={visual.selected} busy={visual.busy} blocked={editsBlocked} error={visual.error} conflicted={visual.conflicted} onDraft={visual.draft} onApply={visual.apply} onHistory={visual.history} onReload={visual.start} onClose={visual.close} onOpenSource={openFile} />}
    {checkpointsOpen && currentProject && <EngineCheckpointHistory key={currentProject.id} projectId={currentProject.id} disabled={editsBlocked || visual.busy} onClose={() => setCheckpointsOpen(false)} onRestored={async () => { visual.close(); await loadFiles(currentProject.id); await refresh(); setReload(value => value + 1); }} />}
    </div>
    {(error || sessionError) && <div className="engine-preview-error" role="alert"><EngineerError message={error || sessionError} /><button type="button" onClick={() => void refresh()}>Retry connection</button></div>}
    {url && <footer className="engine-preview-footer">{visual.session ? 'Visual editing preview' : !running && !waiting && !dirty && !sessionError && state?.status !== 'failed' && url && state?.verification?.passed && state.verification.previewUrl === url ? <><CheckCircle2 size={13} /> Verified build</> : <>{running ? 'Build in progress' : state?.status === 'failed' ? 'Build failed' : url ? 'Preview from an earlier build' : sessionError ? 'Engine offline · source preserved' : 'Awaiting build'}</>}{url && <a className="studio-revision-link" href={url} target="_blank" rel="noreferrer" aria-label="Open preview in new tab">{currentProject?.name} · {revision}<ArrowUpRight size={13} /></a>}</footer>}
  </section>;
}
