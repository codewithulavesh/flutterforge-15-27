import './workspace-sidebar.css';
import { useNavigate } from 'react-router-dom';
import { Code2, MessageSquare, Eye, Download, Files, History, LayoutDashboard, Package, PanelLeftClose, PanelLeftOpen, Settings, Terminal, Wand2 } from 'lucide-react';
import { useWorkspaceStore } from '@/stores/workspace.store';

const items = [
  { id: 'ai-builder', label: 'AI Chat', Icon: MessageSquare },
  { id: 'preview', label: 'Preview', Icon: Eye },
  { id: 'code', label: 'Code', Icon: Code2 },
  { id: 'files', label: 'Files', Icon: Files },
  { id: 'terminal', label: 'Terminal', Icon: Terminal },
  { id: 'generator', label: 'Agent setup', Icon: Wand2 },
  { id: 'revisions', label: 'History', Icon: History },
  { id: 'dependencies', label: 'Packages', Icon: Package },
  { id: 'export', label: 'Export', Icon: Download },
  { id: 'settings', label: 'Settings', Icon: Settings },
] as const;

export function WorkspaceSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { activeView, setActiveView } = useWorkspaceStore();
  const navigate = useNavigate();
  return <aside className="workspace-sidebar studio-sidebar" data-collapsed={collapsed} aria-label="Workspace sidebar">
    <div className="studio-sidebar-heading"><span className="studio-sidebar-caption">WORKSPACE</span>
    <button type="button" className="workspace-sidebar-toggle" onClick={onToggle} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}>
      {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
    </button></div>
    <nav aria-label="Workspace navigation">
      {[
        { title: 'Create', ids: ['ai-builder', 'preview', 'code', 'files'] },
        { title: 'Develop', ids: ['generator', 'terminal', 'dependencies'] },
        { title: 'Project', ids: ['revisions', 'export', 'settings'] },
      ].map(group => <div className="studio-sidebar-group" key={group.title} role="group" aria-label={group.title}>
        <p className="studio-sidebar-group-label" aria-hidden="true">{group.title}</p>
        {group.ids.map(id => {
          const item = items.find(item => item.id === id)!;
          const { label, Icon } = item;
          return <button type="button" key={id} title={label} aria-label={label} aria-current={activeView === id ? 'page' : undefined} onClick={() => setActiveView(item.id)}><Icon aria-hidden="true" size={18} strokeWidth={1.75} /><span>{label}</span></button>;
        })}
      </div>)}
    </nav>
    <button type="button" className="workspace-projects-link" onClick={() => navigate('/dashboard')} title="All projects" aria-label="All projects"><LayoutDashboard size={18} /><span>All projects</span></button>
  </aside>;
}
