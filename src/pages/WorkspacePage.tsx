import '@/features/workspace/workspace-engine.css';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useProjectStore } from '@/stores/project.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { usePreviewStore } from '@/stores/preview.store';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { AIBuilderPanel } from '@/features/workspace/AIBuilderPanel';
import { GeneratorPanel } from '@/features/workspace/GeneratorPanel';
const WorkspaceToolbar = lazy(() => import('@/features/workspace/WorkspaceToolbar').then((module) => ({ default: module.WorkspaceToolbar })));
const FileExplorer = lazy(() => import('@/features/workspace/FileExplorer').then((module) => ({ default: module.FileExplorer })));
const CodeEditor = lazy(() => import('@/features/workspace/CodeEditor').then((module) => ({ default: module.CodeEditor })));
const PreviewPanel = lazy(() => import('@/features/workspace/EngineerPreviewPanel').then((module) => ({ default: module.EngineerPreviewPanel })));
const TerminalPanel = lazy(() => import('@/features/workspace/TerminalPanel').then((module) => ({ default: module.TerminalPanel })));
const DependenciesView = lazy(() => import('@/features/workspace/DependenciesView').then((module) => ({ default: module.DependenciesView })));
const VersionsView = lazy(() => import('@/features/workspace/VersionsView').then((module) => ({ default: module.VersionsView })));
const RevisionHistory = lazy(() => import('@/features/workspace/RevisionHistory').then((module) => ({ default: module.RevisionHistory })));
const GenerationStudio = lazy(() => import('@/features/workspace/GenerationStudio').then((module) => ({ default: module.GenerationStudio })));
const SettingsView = lazy(() => import('@/features/workspace/SettingsView').then((module) => ({ default: module.SettingsView })));
const ExportView = lazy(() => import('@/features/workspace/ExportView').then((module) => ({ default: module.ExportView })));
const CommandPalette = lazy(() => import('@/features/workspace/CommandPalette').then((module) => ({ default: module.CommandPalette })));
import { FullPageSpinner } from '@/components/ui/Spinner';
import { cn } from '@/utils/cn';
import { WorkspaceSidebar } from '@/features/workspace/WorkspaceSidebar';
import { ResizeHandle } from '@/features/workspace/ResizeHandle';
import { PanelLeft, Terminal, X } from 'lucide-react';
import '@/features/workspace/workspace-shell.css';
const BuildOutputPanel = lazy(() => import('@/features/workspace/BuildOutputPanel').then(module => ({ default: module.BuildOutputPanel })));

function usePanelPreference(key: string, initial: number) {
  const [value, setValue] = useState(() => {
    try { const saved = localStorage.getItem(key); const parsed = Number(saved); return saved !== null && Number.isFinite(parsed) ? parsed : initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, String(value)); } catch { /* Storage may be disabled. */ } }, [key, value]);
  return [value, setValue] as const;
}

export function WorkspacePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { currentProject, loadProject, clearCurrent } = useProjectStore();
  const { activeView, setActiveView, layoutMode, bottomPanelOpen, bottomPanelTab, setBottomPanelOpen, setBottomPanelTab } = useWorkspaceStore();
  const [chatWidth, setChatWidth] = usePanelPreference('ff-workspace-chat-width', 360);
  const [explorerWidth, setExplorerWidth] = usePanelPreference('ff-workspace-explorer-width', 220);
  const [terminalHeight, setTerminalHeight] = usePanelPreference('ff-workspace-terminal-height', 220);
  const [sidebarCollapsed, setSidebarCollapsed] = usePanelPreference('ff-workspace-sidebar-collapsed', 1);
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [settledProjectId, setSettledProjectId] = useState<string>();
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadSeq = useRef(0);
  useKeyboardShortcuts();
  useEffect(() => {
    if (!projectId) return;
    const seq = ++loadSeq.current;
    setSettledProjectId(undefined); setLoadError('');
    void usePreviewStore.getState().checkProjectStatus(projectId).catch(() => {});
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
  const showChat = !focus && (activeView === 'preview' || split);
  const fullChat = activeView === 'ai-builder';
  return <div className="ff-workspace-studio workspace-shell">
      <a className="forge-skip-link" href="#workspace-main">Skip to content</a>
    <Suspense fallback={<div className="workspace-header-skeleton" />}><WorkspaceToolbar /><CommandPalette /></Suspense>
    <div className="workspace-body">
      <WorkspaceSidebar collapsed={Boolean(sidebarCollapsed)} onToggle={() => setSidebarCollapsed(value => value ? 0 : 1)} />
      <main id="workspace-main" tabIndex={-1} className="workspace-main" aria-label="Project workspace">
        {!fullChat && <div className="workspace-content">
          {split && <div className="workspace-compact-hint">Preview is available in its own view on this screen.<button onClick={() => setActiveView('preview')}>Open preview</button></div>}
          <div className="workspace-panel-heading">
            <div><strong>{({ code: 'Code editor', files: 'Project files', preview: 'App preview', dependencies: 'Packages', versions: 'Versions', revisions: 'History', generation: 'Generation studio', generator: 'Agent setup', settings: 'Project settings', export: 'Export project', terminal: 'Terminal' } as Record<string, string>)[activeView] ?? 'Workspace'}</strong></div>
            {code && <div><button aria-label="Toggle file explorer" title="Toggle file explorer" aria-pressed={explorerOpen} onClick={() => setExplorerOpen(!explorerOpen)}><PanelLeft size={16} /></button><button aria-label="Toggle terminal panel" title="Toggle terminal panel" aria-pressed={bottomPanelOpen} onClick={() => setBottomPanelOpen(!bottomPanelOpen)}><Terminal size={16} /></button></div>}
          </div>
          <div className="workspace-view">
            <Suspense fallback={<FullPageSpinner label="Loading workspace…" />}>
              {code ? <div className="workspace-code-layout">
                {explorerOpen && !focus && <><section className="workspace-explorer" aria-label="File explorer" style={{ width: Math.max(170, Math.min(320, explorerWidth)) }}><FileExplorer /></section><div className="workspace-explorer-divider"><ResizeHandle label="Resize file explorer" min={170} max={320} value={Math.max(170, Math.min(320, explorerWidth))} onChange={setExplorerWidth} /></div></>}
                <section className="workspace-editor" aria-label="Code editor"><CodeEditor /></section>
              </div> : renderMainView(activeView, currentProject.id)}
            </Suspense>
          </div>
          {bottomPanelOpen && activeView !== 'terminal' && <>
            <ResizeHandle label="Resize output panel" horizontal min={120} max={420} value={Math.max(120, Math.min(420, terminalHeight))} onChange={setTerminalHeight} />
            <section className="workspace-output" aria-label="Output panel" style={{ height: Math.max(120, Math.min(420, terminalHeight)) }}>
              <div className="workspace-output-tabs"><div role="tablist" aria-label="Output views">{(['terminal', 'problems', 'build', 'ai-activity'] as const).map(tab => <button role="tab" aria-selected={bottomPanelTab === tab} key={tab} onClick={() => setBottomPanelTab(tab)}>{({ terminal: 'Terminal', problems: 'Problems', build: 'Build output', 'ai-activity': 'Agent activity' })[tab]}</button>)}</div><button aria-label="Close output panel" onClick={() => setBottomPanelOpen(false)}><X size={15} /></button></div>
              <div className="workspace-output-content" role="tabpanel" aria-label={bottomPanelTab}><Suspense fallback={null}>{bottomPanelTab === 'terminal' ? <TerminalPanel /> : bottomPanelTab === 'build' ? <BuildOutputPanel /> : bottomPanelTab === 'ai-activity' ? <AIActivityPanel /> : <ProblemsPanel />}</Suspense></div>
            </section>
          </>}
        </div>}
        {split && !focus && <section className="workspace-split-preview" aria-label="Split preview"><Suspense fallback={<FullPageSpinner label="Loading preview…" />}><PreviewPanel /></Suspense></section>}
        {showChat && <div className="workspace-chat-divider"><ResizeHandle trailing label="Resize AI panel" min={300} max={560} value={Math.max(300, Math.min(560, chatWidth))} onChange={setChatWidth} /></div>}
        <section className={cn('workspace-chat-panel', fullChat && 'workspace-chat-page')}
          aria-label="AI conversation" hidden={!showChat && !fullChat}
          style={{ '--chat-width': `${Math.max(300, Math.min(560, chatWidth))}px` } as React.CSSProperties}>
          <AIBuilderPanel key={currentProject.id} variant={fullChat ? 'page' : 'panel'} handoffReady={settledProjectId === projectId} />
        </section>
      </main>
    </div>
  </div>;
}

function ProblemsPanel() {
  const problems = useTerminalStore(state => state.problems);
  return <div className="workspace-problems">{problems.length ? problems.map(problem => <div key={problem.id}><strong>{problem.message}</strong><span>{problem.file}:{problem.line}</span></div>) : <p>No diagnostics reported. Run analysis to check your project.</p>}</div>;
}

function renderMainView(view: string, projectId: string) {
  switch (view) {
    case 'code':
      return <CodeEditor />;
    case 'files':
      return <FileExplorer />;
    case 'preview':
      return <PreviewPanel />;
    case 'dependencies':
      return <DependenciesView />;
    case 'versions':
      return <VersionsView />;
    case 'revisions':
      return <RevisionHistory />;
    case 'generation':
      return <GenerationStudio />;
    case 'generator':
      return <GeneratorPanel key={projectId} projectId={projectId} />;
    case 'settings':
      return <SettingsView />;
    case 'export':
      return <ExportView />;
    case 'terminal':
      return <TerminalPanel />;
    default:
      return <PreviewPanel />;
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
