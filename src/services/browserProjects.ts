import type { Project, ProjectFile, ProjectVersion } from '@/types';

interface BrowserProject {
  project: Project;
  files: ProjectFile[];
  versions: ProjectVersion[];
}

const storageKey = 'flutterforge:browser-projects';

export function readBrowserProjects(): BrowserProject[] {
  const raw = localStorage.getItem(storageKey);
  return raw ? JSON.parse(raw) as BrowserProject[] : [];
}

export function writeBrowserProjects(projects: BrowserProject[]) {
  localStorage.setItem(storageKey, JSON.stringify(projects));
}

export function readBrowserProject(id: string) {
  return readBrowserProjects().find(entry => entry.project.id === id);
}

export function updateBrowserProject(id: string, change: (entry: BrowserProject) => BrowserProject) {
  const projects = readBrowserProjects();
  const index = projects.findIndex(entry => entry.project.id === id);
  if (index < 0) throw new Error('Project not found in this browser.');
  const updated = change(projects[index]);
  projects[index] = updated;
  writeBrowserProjects(projects);
  return updated;
}

export function browserFile(projectId: string, path: string, content: string, isDirectory = false): ProjectFile {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(), project_id: projectId, path, content, is_directory: isDirectory,
    file_type: isDirectory ? null : path.substring(path.lastIndexOf('.') + 1), created_at: now, updated_at: now,
  };
}
