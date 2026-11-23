import { engineerRequest } from '@/agent/engineClient';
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
  Settings as SettingsIcon,
  Sparkles,
  Loader2,
  TerminalSquare,
  RotateCw,
  Hammer,
  Download,
  MessageSquarePlus,
  Copy,
  RotateCcw,
  FolderOpen,
  Command,
  Columns3,
  Maximize2,
  type LucideIcon,
} from 'lucide-react';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useProjectStore } from '@/stores/project.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { BrandLogo } from '@/components/BrandLogo';
import { getProjectWorkspacePath } from '@/utils/previewWorkspace';
import { Button } from '@/components/ui/Button';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { toast } from '@/components/ui/Toast';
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
  const { activeView, setActiveView, setCommandPaletteOpen, layoutMode, setLayoutMode } = useWorkspaceStore();
  const { setBuilding, addBuildLog, clearBuildLogs, isBuilding } = useTerminalStore();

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

  function dispatchChat(action: string) {
    setActiveView('ai-builder');
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(action)), 100);
  }

  async function handleBuild() {
    if (!currentProject || isBuilding) return;
    setBuilding(true); clearBuildLogs(); setActiveView('preview');
    try {
      await engineerRequest(currentProject.id, 'build', {});
      addBuildLog('Build started. Follow verification in the preview.');
    } catch (error) { toast('error', error instanceof Error ? error.message : 'Build failed.'); }
    finally { setBuilding(false); }
  }

  return (
    <header className="studio-toolbar sticky top-0 z-30 shrink-0 border-b border-[var(--studio-line)] bg-[linear-gradient(180deg,#001525_0%,var(--studio-surface)_100%)] backdrop-blur-xl shadow-[0_1px_0_rgba(248,255,248,0.07)]">
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-h-[60px] px-3 sm:px-4 py-2">

        {/* ── Left: logo + project name ─────────────────────── */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            onClick={() => navigate('/dashboard')}
            className="group flex items-center gap-2.5 rounded-[14px] px-2 py-1.5 transition-colors hover:bg-[rgba(248,255,248,0.07)]"
          >
            <BrandLogo size={28} className="rounded-[8px] border border-[var(--studio-line)]" />
            <div className="flex flex-col leading-none text-left">
              <span className="max-w-24 truncate text-[13px] font-semibold text-[var(--studio-text)] sm:max-w-36" >
                {currentProject?.name ?? 'FlutterForge'}
              </span>
              <span className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--studio-muted)]">Workspace</span>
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
              <DropdownItem icon={<MessageSquarePlus size={14} />} onClick={() => dispatchChat('ff:new-chat')}>New chat</DropdownItem>
              <DropdownItem icon={<Copy size={14} />} onClick={() => dispatchChat('ff:copy-last')}>Copy last response</DropdownItem>
              <DropdownItem icon={<RotateCcw size={14} />} onClick={() => dispatchChat('ff:retry-last')}>Retry last response</DropdownItem>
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

          <Button
            variant="ghost"
            size="sm"
            icon={<RotateCw size={13} />}
            onClick={handleBuild}
            disabled={isBuilding || !currentProject}
            className="hidden md:flex text-[var(--studio-muted)] hover:text-[var(--studio-text)] border-[rgba(248,255,248,0.12)] hover:border-[rgba(248,255,248,0.25)] hover:bg-[rgba(248,255,248,0.07)]"
          >
            <span className="hidden lg:inline">Rebuild</span>
          </Button>

          <button
            onClick={handleBuild}
            disabled={isBuilding || !currentProject}
            className="workspace-build-action flex items-center gap-2 h-9 px-4 rounded-full bg-[var(--studio-accent)] text-[var(--studio-surface)] text-[11px] font-bold transition-all hover:brightness-105 hover:-translate-y-px active:scale-95 shadow-sm"
          >
            {isBuilding ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            <span>{isBuilding ? 'Building…' : 'Build app'}</span>
          </button>

          <Dropdown
            trigger={
              <button
                aria-label="Build options"
                className="p-2 rounded-full text-[var(--studio-muted)] hover:bg-[rgba(248,255,248,0.07)] hover:text-[var(--studio-text)] transition-colors border border-transparent hover:border-[rgba(248,255,248,0.12)]"
              >
                <Hammer size={13} />
              </button>
            }
          >
            <DropdownItem icon={<Hammer size={14} />} onClick={handleBuild}>
              Build Flutter Web
            </DropdownItem>
            <DropdownItem icon={<Download size={14} />} onClick={handleExportZip}>
              Export as ZIP
            </DropdownItem>
          </Dropdown>
        </div>
      </div>
    </header>
  );
}
