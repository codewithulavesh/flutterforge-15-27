import { useNavigate } from 'react-router-dom';
import {
  SlidersHorizontal,
  Circle,
  Code2,
  Download as DownloadIcon,
  Eye,
  FolderTree,
  GitBranch,
  History,
  LayoutGrid,
  MoreHorizontal,
  Package,
  Play,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Settings as SettingsIcon,
  Sparkles,
  Loader2,
  TerminalSquare,
  Hammer,
  Download,
  RotateCcw,
  FolderOpen,
  Command,
  Columns3,
  Maximize2,
  type LucideIcon,
} from 'lucide-react';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useProjectStore } from '@/stores/project.store';
import { useProjectBuild } from './useProjectBuild';
import { BrandLogo } from '@/components/BrandLogo';
import { getProjectWorkspacePath } from '@/utils/previewWorkspace';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { toast } from '@/components/ui/toast-events';
import { ThemeToggle } from '@/components/ThemeToggle';
import { downloadProjectZip, formatBytes } from '@/utils/exportProject';
import { SIDEBAR_SECTIONS } from '@/utils/constants';
import { cn } from '@/utils/cn';

const PRIMARY_NAV_ITEMS = new Set(['dashboard', 'ai-builder', 'preview', 'files', 'code', 'terminal', 'generator']);
const NAV_ICONS: Record<string, LucideIcon> = {
  LayoutGrid,
  SlidersHorizontal,
  Sparkles,
  Eye,
  FolderTree,
  Package,
  Code2,
  TerminalSquare,
  History,
  GitBranch,
  Hammer,
  Settings: SettingsIcon,
  Download: DownloadIcon,
};
const WORKSPACE_NAV_ITEMS = SIDEBAR_SECTIONS.reduce<Array<{ id: string; label: string; icon: string }>>(
  (items, section) => [...items, ...section.items],
  [],
);

export function WorkspaceToolbar() {
  const navigate = useNavigate();
  const { currentProject, files } = useProjectStore();
  const { activeView, setActiveView, setCommandPaletteOpen, layoutMode, setLayoutMode, setBottomPanelTab } = useWorkspaceStore();
  const { build, canBuild, running, waiting, dirty, state, error } = useProjectBuild();
  const preview = state?.preview?.status === 'running' ? state.preview.url : null;
  const verified = preview && state?.verification?.passed && state.verification.previewUrl === preview;
  const status = waiting ? 'Execution needs your review'
    : running ? 'Project execution in progress'
    : dirty ? 'Unsaved source changes'
    : error ? 'Build status unavailable'
    : state?.status === 'failed' ? 'The latest build failed'
    : verified ? 'Verified preview ready'
    : preview ? 'Earlier preview available'
    : state ? 'Ready to build' : 'Start by describing your app';
  const StatusIcon = running ? Loader2 : waiting || dirty || error || state?.status === 'failed' ? AlertCircle
    : verified ? CheckCircle2 : Circle;

  const selectedLayout = layoutMode === 'focus' ? 'focus' : activeView === 'code' ? (layoutMode === 'split' ? 'split' : 'code') : activeView === 'preview' ? 'build' : null;
  const hasSecondaryActiveView = WORKSPACE_NAV_ITEMS.some(
    (item) => item.id === activeView && !PRIMARY_NAV_ITEMS.has(item.id),
  );


  async function handleExportZip() {
    if (!currentProject) {
      toast('error', 'No project open to export');
      return;
    }
    toast('info', `Preparing ${currentProject.name} for download...`);
    try {
      const built = await downloadProjectZip(currentProject, files);
      toast('success', `Downloaded ${built.filename} (${built.fileCount} files, ${formatBytes(built.bytes)})`);
    } catch (err) {
      toast('error', err instanceof Error ? `Export failed: ${err.message}` : 'Export failed');
    }
  }

  async function openProjectFolder() {
    if (!currentProject) return;
    const workspace = await getProjectWorkspacePath(currentProject.id);
    if (!workspace) {
      toast('error', 'No preview build yet — build the preview first.');
      return;
    }
    const result = await window.flutterforgeDesktop?.openPath(workspace);
    if (result && !result.ok) toast('error', result.error || 'Could not open the folder.');
  }

  function retryLastRequest() {
    setActiveView('ai-builder');
    window.dispatchEvent(new Event('ff:retry-last'));
  }

  async function handleBuild() {
    try { await build(() => setLayoutMode('build')); }
    catch (error) { toast('error', error instanceof Error ? error.message : 'Build failed.'); }
  }

  return (
    <header className="studio-toolbar sticky top-0 z-30 shrink-0 border-b border-[var(--studio-line)] bg-[linear-gradient(180deg,#001525_0%,var(--studio-surface)_100%)] backdrop-blur-xl shadow-[0_1px_0_rgba(248,255,248,0.07)]">
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-h-[60px] px-3 sm:px-4 py-2">

        {/* ── Left: logo + project name ─────────────────────── */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            aria-label="Back to project dashboard"
            onClick={() => navigate('/dashboard')}
            className="group flex items-center gap-2.5 rounded-[14px] px-2 py-1.5 transition-colors hover:bg-[rgba(248,255,248,0.07)]"
          >
            <BrandLogo size={28} className="rounded-[8px] border border-[var(--studio-line)]" />
            <div className="flex flex-col leading-none text-left">
              <span className="max-w-24 truncate text-[13px] font-semibold text-[var(--studio-text)] sm:max-w-36" >
                {currentProject?.name ?? 'FlutterForge'}
              </span>
              <span className="mt-1 text-[11px] text-[var(--studio-muted)]">FlutterForge Studio</span>
            </div>
          </button>


        </div>

        {/* ── Center: primary nav ───────────────────────────── */}
        <div className="flex items-center order-last w-full sm:order-none sm:w-auto sm:contents">
          <div className="workspace-mode-switch" role="group" aria-label="Workspace layout">
            {([{ id: 'build', label: 'Build', Icon: Eye }, { id: 'code', label: 'Code', Icon: Code2 }, { id: 'split', label: 'Split', Icon: Columns3 }, { id: 'focus', label: 'Focus', Icon: Maximize2 }] as const).map(({ id, label, Icon }) => <button key={id} aria-pressed={selectedLayout === id} onClick={() => setLayoutMode(id)} title={`${label} layout`}><Icon size={15} /><span>{label}</span></button>)}
          </div>

          {/* More dropdown - outside scroll container to avoid clipping */}
          <div className="shrink-0">
            <Dropdown
              trigger={
                <button
                  aria-label="More workspace tools"
                  className={cn(
                    'relative flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-medium whitespace-nowrap transition-all shrink-0 border',
                    hasSecondaryActiveView
                      ? 'bg-[var(--studio-raised)] border-[var(--studio-line)] text-[var(--studio-text)]'
                      : 'border-transparent text-[var(--studio-muted)] hover:bg-[rgba(248,255,248,0.07)] hover:text-[var(--studio-text)]'
                  )}
                >
                  <MoreHorizontal size={13} />
                  <span className="hidden sm:inline">More</span>
                </button>
              }
            >
              {WORKSPACE_NAV_ITEMS.filter((item) => !PRIMARY_NAV_ITEMS.has(item.id)).map((item) => {
                const Icon = NAV_ICONS[item.icon] ?? Circle;
                const isActive = activeView === item.id;
                return (
                  <DropdownItem key={item.id} icon={<Icon size={14} />} onClick={() => setActiveView(item.id as typeof activeView)}>
                    <span className={cn(isActive && 'font-semibold')}>{item.label}</span>
                  </DropdownItem>
                );
              })}
              <DropdownItem icon={<RotateCcw size={14} />} onClick={retryLastRequest}>Retry last request</DropdownItem>
              {window.flutterforgeDesktop?.isDesktop && (
                <DropdownItem icon={<FolderOpen size={14} />} onClick={() => void openProjectFolder()}>Open project folder</DropdownItem>
              )}
            </Dropdown>
          </div>
        </div>

        {/* ── Right: command + build actions ───────────────── */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto sm:ml-0">
          <ThemeToggle className="rounded-full !border-[var(--studio-line)] !bg-[var(--studio-raised)] text-[var(--studio-muted)] hover:text-[var(--studio-text)] hover:!bg-[var(--studio-line)]" />
          <button
            onClick={() => setCommandPaletteOpen(true)}
            className="workspace-command-search hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full border border-[rgba(248,255,248,0.12)] bg-[var(--studio-raised)] text-xs text-[var(--studio-muted)] hover:border-[rgba(248,255,248,0.25)] hover:text-[var(--studio-text)] transition-colors w-36 shrink-0"
          >
            <Command size={11} />
            <span className="flex-1 text-left truncate">Search commands...</span>
            <kbd className="rounded-full border border-[rgba(248,255,248,0.12)] px-1.5 py-0.5 font-mono text-[9px]">⌘K</kbd>
          </button>

          <button
            onClick={handleBuild}
            disabled={!canBuild}
            className="workspace-build-action flex items-center gap-2 h-9 px-4 rounded-full bg-[var(--studio-accent)] text-[var(--studio-surface)] text-[11px] font-bold transition-all hover:brightness-105 hover:-translate-y-px active:scale-95 shadow-sm"
          >
            {running ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            <span>{running ? 'Working…' : 'Build app'}</span>
          </button>

          <Dropdown
            trigger={
              <button
                aria-label="Download options"
                className="p-2 rounded-full text-[var(--studio-muted)] hover:bg-[rgba(248,255,248,0.07)] hover:text-[var(--studio-text)] transition-colors border border-transparent hover:border-[rgba(248,255,248,0.12)]"
              >
                <Download size={13} />
              </button>
            }
          >
            <DropdownItem icon={<Download size={14} />} onClick={handleExportZip}>
              Export as ZIP
            </DropdownItem>
          </Dropdown>
        </div>
      </div>
      <div className="workspace-workflow">
        <div className="workspace-workflow-status" role="status">
          <StatusIcon size={15} className={running ? 'animate-spin' : undefined} />
          <span>{status}</span>
          {state?.status === 'failed' && !running && <button className="workspace-workflow-details" type="button" onClick={() => { setLayoutMode('build'); setBottomPanelTab('build'); }}>View output</button>}
        </div>
        <nav className="workspace-workflow-actions" aria-label="Project workflow">
          <button aria-current={activeView === 'ai-builder' ? 'page' : undefined} onClick={() => setActiveView('ai-builder')}><MessageSquare size={14} /> AI Chat</button>
          <button aria-current={activeView === 'preview' ? 'page' : undefined} onClick={() => setLayoutMode('build')}><Eye size={14} /> Preview</button>
          <button aria-current={activeView === 'terminal' ? 'page' : undefined} onClick={() => setActiveView('terminal')}><TerminalSquare size={14} /> Terminal</button>
          <button aria-current={activeView === 'export' ? 'page' : undefined} onClick={() => setActiveView('export')}><Download size={14} /> Export</button>
        </nav>
      </div>
    </header>
  );
}
