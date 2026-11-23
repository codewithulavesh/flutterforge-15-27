import { useNavigate } from 'react-router-dom';
import { Code2, Eye, Files, History, LayoutDashboard, Package, PanelLeftClose, PanelLeftOpen, Settings, Sparkles, Terminal, Wand2, Download } from 'lucide-react';
import { useWorkspaceStore } from '@/stores/workspace.store';

const items = [
  { id: 'ai-builder', label: 'AI engineer', Icon: Sparkles },
  { id: 'preview', label: 'Preview', Icon: Eye },
  { id: 'code', label: 'Code', Icon: Code2 },
  { id: 'files', label: 'Files', Icon: Files },
  { id: 'terminal', label: 'Terminal', Icon: Terminal },
  { id: 'generator', label: 'Generator', Icon: Wand2 },
  { id: 'revisions', label: 'History', Icon: History },
  { id: 'dependencies', label: 'Packages', Icon: Package },
  { id: 'export', label: 'Export', Icon: Download },
  { id: 'settings', label: 'Settings', Icon: Settings },
] as const;

export function WorkspaceSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { activeView, setActiveView } = useWorkspaceStore();
  const navigate = useNavigate();
  return <aside className="workspace-sidebar" data-collapsed={collapsed} aria-label="Workspace sidebar">
    <button className="workspace-sidebar-toggle" onClick={onToggle} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>
      {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}<span>Workspace</span>
    </button>
    <nav aria-label="Workspace navigation">
      {items.map(({ id, label, Icon }) => <button key={id} title={label} aria-label={label} aria-current={activeView === id ? 'page' : undefined} onClick={() => setActiveView(id)}><Icon size={18} strokeWidth={1.7} /><span>{label}</span></button>)}
    </nav>
    <button className="workspace-projects-link" onClick={() => navigate('/dashboard')} title="All projects" aria-label="All projects"><LayoutDashboard size={18} /><span>All projects</span></button>
  </aside>;
}
