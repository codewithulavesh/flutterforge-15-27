import '@/features/workspace/workspace-engine.css';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useProjectStore } from '@/stores/project.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
const WorkspaceToolbar = lazy(() => import('@/features/workspace/WorkspaceToolbar').then((module) => ({ default: module.WorkspaceToolbar })));
const FileExplorer = lazy(() => import('@/features/workspace/FileExplorer').then((module) => ({ default: module.FileExplorer })));
const CodeStudio = lazy(() => import('@/features/workspace/CodeStudio'));
const VersionsView = lazy(() => import('@/features/workspace/VersionsView').then((module) => ({ default: module.VersionsView })));
const DependenciesView = lazy(() => import('@/features/workspace/DependenciesView').then(module => ({ default: module.DependenciesView })));
const SettingsView = lazy(() => import('@/features/workspace/SettingsView').then((module) => ({ default: module.SettingsView })));
const ExportView = lazy(() => import('@/features/workspace/ExportView').then((module) => ({ default: module.ExportView })));
const CommandPalette = lazy(() => import('@/features/workspace/CommandPalette').then((module) => ({ default: module.CommandPalette })));
import { FullPageSpinner } from '@/components/ui/Spinner';
import { cn } from '@/utils/cn';

import { ResizeHandle } from '@/features/workspace/ResizeHandle';
import { TerminalPanel } from '@/features/workspace/TerminalPanel';
import { pythonEngineUrl } from '@/agent/pythonEngineClient';
import { PythonEngineActivity, PythonEngineBuildOutput, PythonEngineCatalog, PythonEngineConversation, PythonEnginePreview, PythonEngineProvider } from '@/features/workspace/PythonEngineWorkspace';
import { X } from 'lucide-react';
import '@/features/workspace/workspace-shell.css';
import '@/features/workspace/studio.css';

function usePanelPreference(key: string, initial: number) {
  const [value, setValue] = useState(() => {
    try { const saved = localStorage.getItem(key); const parsed = Number(saved); return saved !== null && Number.isFinite(parsed) ? parsed : initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, String(value)); } catch { /* Storage may be disabled. */ } }, [key, value]);
  return [value, setValue] as const;
}

export function WorkspacePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const handoff = location.state?.richPrompt ?? location.state?.initialPrompt;
  const { currentProject, loadProject, clearCurrent } = useProjectStore();
  const { activeView, setActiveView, setLayoutMode, layoutMode, bottomPanelOpen, bottomPanelTab, setBottomPanelOpen, setBottomPanelTab } = useWorkspaceStore();
  const [chatWidth, setChatWidth] = usePanelPreference('ff-workspace-chat-width', 400);
  const [light,setLight] = usePanelPreference('ff-code-light',0);
  const [terminalHeight, setTerminalHeight] = usePanelPreference('ff-workspace-terminal-height', 220);

  const [settledProjectId, setSettledProjectId] = useState<string>();
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadSeq = useRef(0);
  useKeyboardShortcuts();
  useEffect(() => {
    // Reset any scroll offset carried over from /dashboard or marketing pages.
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [projectId]);
  useEffect(() => {
    if (!projectId) return;
    const seq = ++loadSeq.current;
    setSettledProjectId(undefined); setLoadError('');
    Promise.resolve(loadProject(projectId)).then(() => {
      if (loadSeq.current === seq) setSettledProjectId(projectId);
    }).catch(error => {
      if (loadSeq.current === seq) {
        setSettledProjectId(projectId);
        setLoadError(error instanceof Error ? error.message : 'The project could not be loaded.');
      }
    });
    return () => { loadSeq.current = seq + 1; clearCurrent(); };
  }, [projectId, loadProject, clearCurrent, loadAttempt]);

  useEffect(() => {
    if (!pythonEngineUrl || currentProject?.id !== projectId) return;
    setLayoutMode('build');
    if (window.matchMedia('(max-width: 899px)').matches) setActiveView('ai-builder');
  }, [currentProject?.id, projectId, setActiveView, setLayoutMode]);

  if (loadError) return <div className="workspace-load-error" role="alert">
    <h1>Could not open your project</h1><p>{loadError}</p>
    <button type="button" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Try again</button>
    <a href="/dashboard">Back to projects</a>
  </div>;
  if (!currentProject || currentProject.id !== projectId) {
    if (!projectId || settledProjectId !== projectId) return <FullPageSpinner label="Loading project..." />;
    return <Navigate to="/dashboard" replace />;
  }
  const code = activeView === 'code';
  const focus = layoutMode === 'focus';
  const split = layoutMode === 'split' && code;
  const showChat = Boolean(pythonEngineUrl) && !focus && (activeView === 'preview' || split);
  const fullChat = activeView === 'ai-builder';
  const workspace = <div className="ff-workspace-studio workspace-shell" data-ide={code ? light ? "light":"dark":undefined}>
      <a className="forge-skip-link" href="#workspace-main">Skip to content</a>
    <Suspense fallback={<div className="workspace-header-skeleton" />}><WorkspaceToolbar light={Boolean(light)} toggle={()=>setLight(light?0:1)} /><CommandPalette /></Suspense>
    <div className="workspace-body">
      <main id="workspace-main" tabIndex={-1} className="workspace-main" aria-label="Project workspace">
        <section className={cn('workspace-chat-panel', fullChat && 'workspace-chat-page')}
          aria-label="AI conversation" hidden={!showChat && !fullChat}
          style={{ '--chat-width': `${Math.max(300, Math.min(560, chatWidth))}px` } as React.CSSProperties}>
          {pythonEngineUrl ? <PythonEngineConversation /> : <UnavailableRuntime />}
        </section>
        {showChat && <div className="workspace-chat-divider"><ResizeHandle label="Resize AI panel" min={300} max={560} value={Math.max(300, Math.min(560, chatWidth))} onChange={setChatWidth} /></div>}
        {!fullChat && <div className="workspace-content">
          {split && <div className="workspace-compact-hint">Preview is available in its own view on this screen.<button onClick={() => setActiveView('preview')}>Open preview</button></div>}
          {!code && activeView !== 'preview' && <div className="workspace-panel-heading">
            <div><strong>{({ code: 'Code editor', files: 'Project files', preview: 'App preview', dependencies: 'Packages', versions: 'Versions', revisions: 'History', generation: 'Generation studio', generator: 'Agent setup', settings: 'Project settings', export: 'Export project', terminal: 'Terminal' } as Record<string, string>)[activeView] ?? 'Workspace'}</strong></div>
          </div>}
          <div className="workspace-view">
            <Suspense fallback={<FullPageSpinner label="Loading workspace…" />}>
              {code ? <CodeStudio key={currentProject.id} light={Boolean(light)} /> : renderMainView(activeView)}
            </Suspense>
          </div>
          {!code && bottomPanelOpen && activeView !== 'terminal' && <>
            <ResizeHandle label="Resize output panel" horizontal min={120} max={420} value={Math.max(120, Math.min(420, terminalHeight))} onChange={setTerminalHeight} />
            <section className="workspace-output" aria-label="Output panel" style={{ height: Math.max(120, Math.min(420, terminalHeight)) }}>
              <div className="workspace-output-tabs"><div role="tablist" aria-label="Output views">{(['terminal', 'problems', 'build', 'ai-activity'] as const).map(tab => <button role="tab" aria-selected={bottomPanelTab === tab} key={tab} onClick={() => setBottomPanelTab(tab)}>{({ terminal: 'Terminal', problems: 'Problems', build: 'Build output', 'ai-activity': 'Agent activity' })[tab]}</button>)}</div><button aria-label="Close output panel" onClick={() => setBottomPanelOpen(false)}><X size={15} /></button></div>
              <div className="workspace-output-content" role="tabpanel" aria-label={bottomPanelTab}><Suspense fallback={null}>{bottomPanelTab === 'build' ? (pythonEngineUrl ? <PythonEngineBuildOutput /> : <UnavailableRuntime />) : bottomPanelTab === 'terminal' ? (pythonEngineUrl ? <TerminalPanel /> : <UnavailableRuntime />) : bottomPanelTab === 'ai-activity' ? (pythonEngineUrl ? <PythonEngineActivity /> : <AIActivityPanel />) : <ProblemsPanel />}</Suspense></div>
            </section>
          </>}
        </div>}
        {split && !focus && <section className="workspace-split-preview" aria-label="Split preview"><Suspense fallback={<FullPageSpinner label="Loading preview…" />}>{pythonEngineUrl ? <PythonEnginePreview /> : <UnavailableRuntime />}</Suspense></section>}
      </main>
    </div>
  </div>;
  return pythonEngineUrl
    ? <PythonEngineProvider key={currentProject.id} project={currentProject} initialPrompt={settledProjectId === projectId && typeof handoff === 'string' ? handoff : undefined}>{workspace}</PythonEngineProvider>
    : workspace;
}

function ProblemsPanel() {
  const problems = useTerminalStore(state => state.problems);
  return <div className="workspace-problems">{problems.length ? problems.map(problem => <div key={problem.id}><strong>{problem.message}</strong><span>{problem.file}:{problem.line}</span></div>) : <p>No diagnostics reported. Run analysis to check your project.</p>}</div>;
}

function UnavailableRuntime() {
  return <div className="engine-preview-empty">
    <h2>Available in the browser workspace</h2>
    <p>Edit source files, save versions and export a ZIP. {pythonEngineUrl ? 'This action is unavailable in the current workspace.' : 'Connect the Python engine to use AI generation and Flutter builds.'}</p>
  </div>;
}

function renderMainView(view: string) {
  switch (view) {
    case 'dependencies':
      return <DependenciesView />;
    case 'files':
      return <FileExplorer />;
    case 'preview':
      return pythonEngineUrl ? <PythonEnginePreview /> : <UnavailableRuntime />;
    case 'generation':
    case 'generator':
      return pythonEngineUrl ? <PythonEngineCatalog /> : <UnavailableRuntime />;
    case 'revisions':
    case 'versions':
      return <VersionsView />;
    case 'settings':
      return <SettingsView />;
    case 'export':
      return <ExportView />;
    case 'terminal':
      return pythonEngineUrl ? <TerminalPanel /> : <UnavailableRuntime />;
    default:
      return <UnavailableRuntime />;
  }
}

function AIActivityPanel() {
  const events = useTerminalStore((s) => s.agentEvents);
  const clearEvents = useTerminalStore((s) => s.clearAgentEvents);
  const isGenerating = useTerminalStore((s) => s.isGenerating);
  const currentPhase = useTerminalStore((s) => s.currentPhase);

  const getPhaseBadgeColor = (phase?: string) => {
    switch (phase) {
      case 'completed':
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'failed':
      case 'auto_healing':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      case 'code_generation':
      case 'batch_generation':
      case 'incremental_edit':
        return 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20';
      case 'planning':
      case 'schema_design':
        return 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
      case 'validation':
        return 'bg-purple-500/10 text-purple-400 border-purple-500/20';
      default:
        return 'bg-[var(--ff-surface-2)] text-[var(--ff-text-muted)] border-[var(--ff-border)]';
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--ff-bg)] text-xs font-mono">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--ff-border)] bg-[var(--ff-surface)] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-[var(--ff-text)] truncate">Agent Stream</span>
          {isGenerating ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300 animate-pulse shrink-0">
              ● Engine Active
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--ff-surface-2)] text-[var(--ff-text-dim)] shrink-0">
              Idle
            </span>
          )}
          {currentPhase && (
            <span className="text-[11px] text-[var(--ff-text-muted)] truncate max-w-[120px] sm:max-w-[280px]">
              {currentPhase}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] text-[var(--ff-text-dim)]">{events.length} event{events.length === 1 ? '' : 's'}</span>
          {events.length > 0 && (
            <button
              onClick={clearEvents}
              className="px-2 py-0.5 rounded text-[10px] text-[var(--ff-text-dim)] hover:text-[var(--ff-text)] hover:bg-[var(--ff-surface-2)] transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto ff-scrollbar p-2 space-y-1.5">
        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4 text-[var(--ff-text-dim)]">
            <p>No agent events recorded yet.</p>
            <p className="text-[11px] text-[var(--ff-text-dim)]/70 mt-1">
              Events from the FlutterForge agent runtime (planning, file writes, Dart analysis, and gate verification) stream here in real time.
            </p>
          </div>
        ) : (
          events.map((ev, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 p-1.5 rounded border border-[var(--ff-border)] bg-[var(--ff-surface)]/60 hover:bg-[var(--ff-surface)] transition-colors"
            >
              <span className="text-[10px] text-[var(--ff-text-dim)] shrink-0 pt-0.5">
                {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : `#${idx + 1}`}
              </span>
              {ev.node && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--ff-primary)]/10 text-[var(--ff-primary)] shrink-0 border border-[var(--ff-border)] uppercase tracking-wider">
                  {ev.node}
                </span>
              )}
              {ev.phase && (
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded text-[10px] border shrink-0',
                    getPhaseBadgeColor(ev.phase)
                  )}
                >
                  {ev.phase}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <span className="text-[var(--ff-text)]">{ev.message}</span>
                {ev.activeFile && (
                  <span className="ml-2 text-indigo-400 font-mono text-[11px]">
                    📄 {ev.activeFile}
                  </span>
                )}
                {ev.detail && (
                  <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5 break-words">
                    {ev.detail}
                  </p>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
