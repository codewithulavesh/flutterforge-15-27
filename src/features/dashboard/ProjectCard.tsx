import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import {
  MoreVertical,
  Sprout,
  FolderOpen,
  Copy,
  Trash2,
  Download,
  Pencil,
  ArrowUpRight,
  FileCode2,
  ShoppingCart,
  LayoutDashboard,
  Users,
  ShieldCheck,
  Wallet,
  UtensilsCrossed,
  MessageSquare,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Project } from '@/types';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { useProjectStore } from '@/stores/project.store';
import { toast } from '@/components/ui/toast-events';
import { downloadProjectById, formatBytes } from '@/utils/exportProject';
import { timeAgo } from '@/utils/time';
import { TEMPLATES } from '@/utils/constants';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { cn } from '@/utils/cn';

const TEMPLATE_ICONS: Record<string, LucideIcon> = {
  FileCode2,
  ShoppingCart,
  LayoutDashboard,
  Users,
  ShieldCheck,
  Wallet,
  UtensilsCrossed,
  MessageSquare,
};

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  created: { label: 'Created', className: 'bg-[var(--fb-dim)]' },
  generating: { label: 'Generating', className: 'bg-amber-400 animate-pulse' },
  ready: { label: 'Ready', className: 'bg-[var(--dash-accent-text)]' },
  building: { label: 'Building', className: 'bg-sky-400' },
  built: { label: 'Built', className: 'bg-[var(--dash-accent-text)]' },
  failed: { label: 'Failed', className: 'bg-red-400' },
  deployed: { label: 'Deployed', className: 'bg-emerald-400' },
};

export function ProjectCard({ project, index }: { project: Project; index: number }) {
  const navigate = useNavigate();
  const { deleteProject, duplicateProject, updateProject } = useProjectStore();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [newName, setNewName] = useState(project.name);

  async function handleRename() {
    if (!newName.trim()) return;
    const renamed = await updateProject(project.id, { name: newName.trim() });
    if (renamed) {
      setRenameOpen(false);
      toast('success', 'Project renamed');
    } else {
      toast('error', useProjectStore.getState().error ?? 'Could not rename the project.');
    }
  }

  async function handleDelete() {
    const deleted = await deleteProject(project.id);
    if (deleted) {
      setDeleteOpen(false);
      toast('success', 'Project deleted');
    } else {
      toast('error', useProjectStore.getState().error ?? 'Could not delete the project.');
    }
  }

  async function handleDuplicate() {
    const duplicated = await duplicateProject(project.id);
    if (duplicated) toast('success', 'Project duplicated');
    else toast('error', useProjectStore.getState().error ?? 'Could not duplicate the project.');
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    toast('info', `Preparing ${project.name} for download...`);
    try {
      const built = await downloadProjectById(project);
      toast('success', `Downloaded ${built.filename} (${built.fileCount} files, ${formatBytes(built.bytes)})`);
    } catch (err) {
      toast('error', err instanceof Error ? `Export failed: ${err.message}` : 'Export failed');
    }
    setExporting(false);
  }

  const template = TEMPLATES.find((t) => t.id === project.template);
  const isDefault = project.config?.defaultStarter === 'sprout';
  const templateLabel = isDefault ? 'Water tracker · Default' : template?.name ?? project.template;
  const templateIconName = template?.icon ?? 'FileCode2';
  const TemplateIcon = isDefault ? Sprout : TEMPLATE_ICONS[templateIconName] ?? FileCode2;
  const status = STATUS_LABELS[project.status] ?? { label: project.status, className: 'bg-[var(--fb-dim)]' };

  return (
    <>
      <article className="project-tile" data-tone={index % 3}>
        <div className="project-details">
          <div className="project-symbol"><TemplateIcon size={21} aria-hidden /></div>
          <div className="project-name">
            <h3><button type="button" title={project.name} onClick={() => navigate(`/project/${project.id}`)}>
              {project.name}<span className="sr-only"> — open project</span>
            </button></h3>
            <p>{templateLabel}</p>
          </div>
            <Dropdown
              trigger={
                <button
                  aria-label={`Project actions for ${project.name}`}
                  className="project-menu"
                  type="button"
                >
                  <MoreVertical size={14} />
                </button>
              }
            >
              <DropdownItem icon={<FolderOpen size={14} />} onClick={() => navigate(`/project/${project.id}`)}>Open</DropdownItem>
              <DropdownItem icon={<Pencil size={14} />} onClick={() => { setNewName(project.name); setRenameOpen(true); }}>Rename</DropdownItem>
              <DropdownItem icon={<Copy size={14} />} onClick={() => void handleDuplicate()}>Duplicate</DropdownItem>
              <DropdownItem icon={<Download size={14} />} onClick={() => void handleExport()}>{exporting ? 'Exporting...' : 'Export as ZIP'}</DropdownItem>
              <DropdownItem icon={<Trash2 size={14} />} danger onClick={() => setDeleteOpen(true)}>Delete</DropdownItem>
            </Dropdown>
        </div>
        <p className="project-description">{project.description?.trim() || 'Open this project to add your first prompt.'}</p>
        <footer>
          <span className="project-status"><span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', status.className)} />{status.label}</span>
          <time dateTime={project.updated_at}>Updated {timeAgo(project.updated_at)}</time>
          <ArrowUpRight size={16} aria-hidden />
        </footer>
      </article>

      {/* Rename modal */}
      <Modal open={renameOpen} onClose={() => setRenameOpen(false)} title="Rename Project" size="sm">
        <Input label="New Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRenameOpen(false)}>Cancel</Button>
          <Button onClick={handleRename}>Save</Button>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete Project" size="sm">
        <p className="mb-4 break-words text-sm text-[var(--ff-text-muted)]">
          Are you sure you want to delete "{project.name}"? This action cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteOpen(false)}>Cancel</Button>
          <Button variant="danger" onClick={handleDelete}>Delete</Button>
        </div>
      </Modal>
    </>
  );
}