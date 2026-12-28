import { useNavigate } from 'react-router-dom';
import {usePythonEngineContext} from "./PythonEngineWorkspace";
import { Sun,Moon,AlertCircle, Code2, Download, Eye, Files, History, MoreHorizontal, Settings, MessageSquare,
  TerminalSquare, Command, Columns3, Maximize2, Wand2, ChevronLeft, Package } from 'lucide-react';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useProjectStore } from '@/stores/project.store';
import { BrandLogo } from '@/components/BrandLogo';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { toast } from '@/components/ui/toast-events';
import { ThemeToggle } from '@/components/ThemeToggle';
import { downloadProjectZip, formatBytes } from '@/utils/exportProject';

const tools = [
  ['files', 'Files', Files], ['generator', 'Agent setup', Wand2],
  ['terminal', 'Terminal', TerminalSquare], ['dependencies', 'Packages', Package],
  ['revisions', 'Version history', History], ['settings', 'Project settings', Settings],
  ['export', 'Export options', Download],
] as const;

export function WorkspaceToolbar({light,toggle}:{light?:boolean;toggle?:()=>void}) {
  const engine=usePythonEngineContext()
  const job=engine?.job

  const navigate = useNavigate();
  const { currentProject, files } = useProjectStore();
  const { activeView, setActiveView, setCommandPaletteOpen, layoutMode, setLayoutMode, } = useWorkspaceStore();
  const drafts = useWorkspaceStore(workspace => workspace.editorDrafts);
  const dirty = Object.entries(drafts).some(([path, content]) => files.find(file => file.path === path)?.content !== content);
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

  return (
    <header className="studio-toolbar">
      <div className="studio-bar">
        <button className="studio-project" aria-label="Back to project dashboard" title="Back to projects" onClick={() => navigate('/dashboard')}>
          <ChevronLeft size={16} /><BrandLogo size={26} />
           {activeView==='code'&&<small className="ide-parent">Projects /</small>}<span>{currentProject?.name ?? 'FlutterForge'}</span>
        </button>
        <nav className="studio-tabs" aria-label="Workspace layout">
          <button aria-pressed={activeView === 'ai-builder'} onClick={() => setActiveView('ai-builder')}><MessageSquare size={15} />Chat</button>
          <button aria-pressed={activeView === 'preview'} onClick={() => setLayoutMode('build')}><Eye size={16} />Preview</button>
          <button aria-pressed={activeView === 'code'} onClick={() => setLayoutMode('code')}><Code2 size={16} />Code</button>
        </nav>
        <section className="studio-actions" aria-label="Project actions">
           {activeView==='code'?<>
          <small className="ide-job" data-state={job?.status}>{job ? job.kind+' · '+job.status : 'Idle'}</small>
          <button title={light?'Use dark theme':'Use light theme'} onClick={toggle}>{light?<Moon size={16}/>:<Sun size={16}/>}</button>
          <button title="Project settings" onClick={()=>setActiveView('settings')}><Settings size={16}/></button>
          </>:<ThemeToggle />}
          <Dropdown trigger={<button aria-label="More workspace tools" title="More workspace tools"><MoreHorizontal size={18} /></button>}>
            <DropdownItem icon={<Command size={15} />} onClick={() => setCommandPaletteOpen(true)}>Search commands</DropdownItem>
            <DropdownItem icon={<Columns3 size={15} />} onClick={() => setLayoutMode('split')}>Split view</DropdownItem>
            {(activeView === 'preview' || activeView === 'code') && <DropdownItem icon={<Maximize2 size={15} />} onClick={() => setLayoutMode(layoutMode === 'focus' ? activeView === 'code' ? 'code' : 'build' : 'focus')}>
              {layoutMode === 'focus' ? 'Exit focus view' : 'Focus view'}
            </DropdownItem>}
            {tools.map(([id,label,Icon]) => <DropdownItem key={id} icon={<Icon size={15} />} onClick={() => setActiveView(id)}>{label}</DropdownItem>)}
          </Dropdown>
          <button className="studio-export" aria-label="Export as ZIP" title="Export as ZIP" onClick={handleExportZip}><Download size={15} /><span>Export</span></button>
        </section>
      </div>
      {dirty && activeView!=='code' && <div className="workspace-workflow"><div className="workspace-workflow-status" role="status">
        <AlertCircle size={15} /><span>Unsaved source changes</span>
      </div></div>}
    </header>
  );
}
