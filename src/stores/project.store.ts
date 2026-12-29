import { executeEngineer } from '@/agent/engineClient';
import { create } from 'zustand';
import { browserFile, readBrowserProject, readBrowserProjects, updateBrowserProject, writeBrowserProjects } from '@/services/browserProjects';
import { generateMinimalStarterFiles } from '@/utils/flutterTemplates';
import { isSupabaseConfigured, supabase } from '@/services/supabase';
import type { Project, ProjectFile, ProjectVersion, AIConversation, AIMessage, GenerationTask, Build, Dependency, Deployment, FileChange } from '@/types';
import { useAuthStore } from './auth.store';
import { applyAppIdToPubspec, generateUniqueAppId } from '@/utils/appId';
import type { ChatEvent, ChatErrorDetails } from '@/agent/chatTypes';
import type { SSEFileReadyEvent } from '@/agent/streamEvents';
import { usePreviewStore, registerBuildFailedHandler } from './preview.store';
import { useWorkspaceStore } from './workspace.store';
import { useTerminalStore } from './terminal.store';
import { useActivityStore } from './activity.store';
import type { ModelPreference } from '@/agent/modelRouting';
import type { AgentFileArtifact, AgentPlan, ValidationReport } from '@/agent/types';
import { snapshotHash } from '@/utils/versionDiff';

/** One in-flight promise per key — collapsing concurrent duplicate calls
 *  (React StrictMode double-mounts, double navigations) prevents races like
 *  two `loadConversation` runs inserting two chat conversations. */
const inFlightCalls = new Map<string, Promise<unknown>>();
let projectLoadSequence = 0;

function ensureSingleFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inFlightCalls.get(key);
  if (existing) return existing as Promise<T>;
  const promise = run().finally(() => {
    inFlightCalls.delete(key);
  });
  inFlightCalls.set(key, promise);
  return promise;
}

function snapshotProjectFiles(files: ProjectFile[]): Record<string, { content: string }> {
  const snapshot: Record<string, { content: string }> = {};
  for (const file of files) {
    if (!file.is_directory) snapshot[file.path] = { content: file.content };
  }
  return snapshot;
}

export interface SendMessageOptions {
  executionMode?: 'chat' | 'build';
  /** Optional Ollama model for this run; empty uses the server default. */
  localModel?: string;
  reasoningEffort?: 'low' | 'medium' | 'high';
  /** Explicit initial-generation flag (wizard/first prompt). Falls back to heuristics when omitted. */
  isInitialGeneration?: boolean;
  /** Watch the auto-built preview and auto-repair on build failure. Default true. */
  autoRepairBuild?: boolean;
  /** Internal: marks a repair pass and which round it belongs to. */
  isRepair?: boolean;
  /** 1-based automatic repair round; caps the self-healing loop. */
  repairRound?: number;
  /** Typed AgentEvent callback — receives structured events from the agent runtime
   *  (includes node name, phase, step_number). Used by AIBuilderPanel for direct step
   *  advancement without keyword matching. Falls back to onProgress for other paths. */
  onEvent?: (event: {
    message: string;
    node?: string;
    phase?: string;
    step_number?: number;
    stepNumber?: number;
    totalSteps?: number;
    thought?: string;
    plan?: AgentPlan;
    validationReport?: ValidationReport;
    generatedFiles?: AgentFileArtifact[];
    detail?: string;
    kind?: string;
    tool?: string;
    toolInput?: unknown;
    toolCallId?: string;
    status?: string;
    filePath?: string;
    timestamp?: string;
  }) => void;
  /** Raw agent-runtime file artefact as it is written to the workspace. */
  onFile?: (file: SSEFileReadyEvent) => void;
  /** AbortSignal from the UI Stop button — cancels the backend stream / LLM calls. */
  signal?: AbortSignal;
  /** Auto routes frontier for first passes and fast for edits; fast/quality pin a tier. */
  modelPreference?: ModelPreference;
  /** Project-relative files the user explicitly attached as context. */
  attachedFiles?: string[];
  images?: string[];
  /** Receives each assistant text chunk while a chat-only answer streams. */
  onToken?: (token: string) => void;
  /** Called when a chat answer switches credentials/models after an error. */
  onRetry?: (message: string) => void;
  /** Surgical edit mode — skips full pipeline, only changes affected files. */
  isEdit?: boolean;
  /** Current project files passed as context for edit mode. */
  existingFiles?: Array<{ path: string; content: string | null }>;
  /** Real-time structured runtime event sink. */
  onChatEvent?: (event: ChatEvent) => void;
}

export interface SendMessageResult {
  /** 'duplicate' = a generation for this conversation is already running;
      the caller must NOT report it as a completed 0-file generation. */
  mode: 'chat' | 'generation' | 'duplicate';
  fileCount?: number;
  files?: import('@/types').FileChange[];
  /** False when files were written but the authoritative gates failed. */
  verified?: boolean;
  verification?: import('@/agent/types').AgentGenerationResult['verification'];
  intent?: import('@/agent/chatTypes').AssistantIntent;
  error?: ChatErrorDetails;
}

interface ProjectState {
  projects: Project[];
  currentProject: Project | null;
  files: ProjectFile[];
  versions: ProjectVersion[];
  conversation: AIConversation | null;
  messages: AIMessage[];
  tasks: GenerationTask[];
  builds: Build[];
  dependencies: Dependency[];
  deployments: Deployment[];
  loading: boolean;
  error: string | null;
  /** ProjectId whose generation is running at the STORE level (auto-repair,
      wizard auto-start, …) — the panel drives its own busy state for sends it
      initiates, so store-driven runs are otherwise invisible in the UI. */
  generatingIn: string | null;

  loadProjects: () => Promise<void>;
  projectsLoadError: string | null;
  createProject: (data: { starter?: 'sprout' | 'empty'; name: string; description: string; template: string; flutter_version?: string; state_management?: string; theme_mode?: string; platform?: string }) => Promise<Project | null>;
  /** Returns false when the remote update failed (state error is also set). */
  updateProject: (id: string, data: Partial<Project>) => Promise<boolean>;
  /** Returns false when the remote delete failed — nothing is removed locally. */
  deleteProject: (id: string) => Promise<boolean>;
  /** Returns false when the duplicate could not be created. */
  duplicateProject: (id: string) => Promise<boolean>;
  loadProject: (id: string) => Promise<void>;
  loadFiles: (projectId: string) => Promise<void>;
  /** Returns false when the edit only exists in memory (backend write failed). */
  saveFile: (projectId: string, path: string, content: string) => Promise<boolean>;
  /** Returns false when the file only exists in memory (backend write failed). */
  createFile: (projectId: string, path: string, content: string, isDirectory?: boolean) => Promise<boolean>;
  /** Returns false when the delete failed — the file is kept. */
  deleteFile: (projectId: string, path: string) => Promise<boolean>;
  renameFile: (projectId: string, oldPath: string, newPath: string) => Promise<void>;
  loadConversation: (projectId: string) => Promise<void>;
  newConversation: (projectId: string) => Promise<void>;
  sendMessage: (projectId: string, content: string, onProgress?: (message: string) => void, opts?: SendMessageOptions) => Promise<SendMessageResult>;
  loadDependencies: (projectId: string) => Promise<void>;
  /** Returns false when the dependency could not be recorded. */
  addDependency: (projectId: string, packageName: string, version: string) => Promise<boolean>;
  /** Returns false when the dependency could not be removed remotely. */
  removeDependency: (projectId: string, packageId: string) => Promise<boolean>;
  loadVersions: (projectId: string) => Promise<void>;
  /** Returns false when the checkpoint could not be stored. */
  createVersion: (projectId: string, label: string, description: string) => Promise<boolean>;
  /** Best-effort checkpoint after a run, repair, or manual edit. Never throws
      and skips when the project state matches the newest checkpoint. */
  autoCheckpoint: (projectId: string, label: string, description: string) => Promise<boolean>;
  /** Returns false when the version was not found or files could not be restored. */
  restoreVersion: (projectId: string, versionId: string) => Promise<boolean>;
  restoreFile: (projectId: string, filePath: string, content?: string) => Promise<void>;
  loadBuilds: (projectId: string) => Promise<void>;
  loadDeployments: (projectId: string) => Promise<void>;
  /** Manual entry to the build-repair loop: feeds the latest failed preview
      logs back through the agent. Same pipeline the auto-watcher uses. */
  repairBuild: (projectId: string, round?: number) => Promise<void>;
  /** Aborts the store-driven repair run (panel Stop button). */
  stopRepair: () => void;
  clearCurrent: () => void;
  clearError: () => void;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  currentProject: null,
  files: [],
  versions: [],
  conversation: null,
  messages: [],
  tasks: [],
  builds: [],
  dependencies: [],
  deployments: [],
  loading: false,
  error: null,
  generatingIn: null,

  projectsLoadError: null,
  loadProjects: async () => {
    if (!isSupabaseConfigured) {
      try {
        set({ projects: readBrowserProjects().map(entry => entry.project), loading: false, projectsLoadError: null });
      } catch {
        set({ projectsLoadError: 'Could not read projects from this browser.', loading: false });
      }
      return;
    }
    const user = useAuthStore.getState().user;
    if (!user) return;
    set({ loading: true, projectsLoadError: null });
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });
    if (useAuthStore.getState().user?.id !== user.id) return;
    if (error) {
      set({ loading: false, projectsLoadError: error.message, error: error.message });
      return;
    }
    set({ projects: (data as Project[]) ?? [], loading: false });
  },

  createProject: async (data) => {
    const sprout = data.starter === 'sprout';
    const starter = sprout ? (await import('@/services/sproutFiles')).default : null;
    const config = starter ? { defaultStarter: 'sprout' } : {};
    if (!isSupabaseConfigured) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const project: Project = {
        id, user_id: 'browser', name: data.name, description: data.description, template: data.template,
        flutter_version: data.flutter_version ?? '3.24.0', state_management: data.state_management ?? 'provider',
        theme_mode: data.theme_mode ?? 'light', platform: data.platform ?? 'web', status: starter ? 'ready' : 'created',
        config, preview_url: null, deployment_url: null, created_at: now, updated_at: now,
      };
      const files = starter
        ? Object.entries(starter).map(([path, content]) => browserFile(id, path, content))
        : data.starter === 'empty' ? [] : generateMinimalStarterFiles(project.name, id).map(file => browserFile(id, file.path, file.content ?? ''));
      try {
        writeBrowserProjects([{ project, files, versions: [] }, ...readBrowserProjects()]);
      } catch {
        set({ error: 'Could not save the project in this browser.' });
        return null;
      }
      await get().loadProjects();
      return project;
    }
    const user = useAuthStore.getState().user;
    if (!user) {
      set({ error: 'You must be signed in to create a project.' });
      return null;
    }
    set({ loading: true, error: null });
    const { data: project, error } = await supabase
      .from('projects')
      .insert({
        user_id: user.id,
        name: data.name,
        description: data.description,
        template: data.template,
        flutter_version: data.flutter_version ?? '3.24.0',
        state_management: data.state_management ?? 'provider',
        theme_mode: data.theme_mode ?? 'light',
        platform: data.platform ?? 'web',
        ...(starter ? { config } : {}),
        status: starter ? 'ready' : 'created',
      })
      .select('*')
      .single();
    if (error) {
      set({ loading: false, error: error.message });
      return null;
    }

    if (starter) {
      const rows = Object.entries(starter).map(([path, content]) => ({
        project_id: project.id, path, content, file_type: path.split('.').pop(), is_directory: false,
      }));
      const { error: fileError } = await supabase.from('project_files').insert(rows);
      if (fileError) {
        await supabase.from('projects').delete().eq('id', project.id).eq('user_id', user.id);
        set({ loading: false, error: fileError.message });
        return null;
      }
    }
    set((state) => ({ projects: [project as Project, ...state.projects], loading: false }));
    return project as Project;
  },

  updateProject: async (id, data) => {
    const { error } = isSupabaseConfigured
      ? await supabase.from('projects').update(data).eq('id', id)
      : (() => {
          try {
            updateBrowserProject(id, entry => ({ ...entry, project: { ...entry.project, ...data, id } }));
            return { error: null };
          } catch {
            return { error: { message: 'Could not save project settings in this browser.' } };
          }
        })();
    if (error) {
      set({ error: error.message });
      return false;
    }
    set((state) => ({
      projects: state.projects.map((p) => (p.id === id ? { ...p, ...data } : p)),
      currentProject: state.currentProject?.id === id ? { ...state.currentProject, ...data } : state.currentProject,
    }));
    return true;
  },

  deleteProject: async (id) => {
    const { error } = isSupabaseConfigured
      ? await supabase.from('projects').delete().eq('id', id)
      : (() => {
          try {
            writeBrowserProjects(readBrowserProjects().filter(entry => entry.project.id !== id));
            return { error: null };
          } catch {
            return { error: { message: 'Could not remove this browser project.' } };
          }
        })();
    if (error) {
      set({ error: error.message });
      return false;
    }
    set((state) => ({
      projects: state.projects.filter((p) => p.id !== id),
      currentProject: state.currentProject?.id === id ? null : state.currentProject,
    }));
    return true;
  },

  duplicateProject: async (id) => {
    const project = get().projects.find((p) => p.id === id);
    if (!project) {
      set({ error: 'Project not found.' });
      return false;
    }
    if (!isSupabaseConfigured) {
      try {
        const entry = readBrowserProject(id);
        if (!entry) return false;
        const now = new Date().toISOString();
        const nextId = crypto.randomUUID();
        const copy = { ...entry.project, config: { ...entry.project.config, defaultStarter: undefined }, id: nextId, name: `${project.name} (Copy)`, created_at: now, updated_at: now };
        const appId = generateUniqueAppId(copy.name, nextId);
        const files = entry.files.map(file => browserFile(nextId, file.path, file.path === 'pubspec.yaml'
          ? applyAppIdToPubspec(file.content, appId) : file.content, file.is_directory));
        writeBrowserProjects([{ project: copy, files, versions: [] }, ...readBrowserProjects()]);
        await get().loadProjects();
        return true;
      } catch {
        set({ error: 'Could not duplicate this browser project.' });
        return false;
      }
    }
    const user = useAuthStore.getState().user;
    if (!user) {
      set({ error: 'You must be signed in to duplicate a project.' });
      return false;
    }
    const { data: newProject, error } = await supabase
      .from('projects')
      .insert({
        user_id: user.id,
        name: `${project.name} (Copy)`,
        description: project.description,
        template: project.template,
        flutter_version: project.flutter_version,
        state_management: project.state_management,
        theme_mode: project.theme_mode,
        platform: project.platform,
        status: 'created',
      })
      .select('*')
      .single();
    if (error || !newProject) {
      set({ error: error?.message ?? 'Could not duplicate the project.' });
      return false;
    }
    const { data: files } = await supabase.from('project_files').select('*').eq('project_id', id);
    if (files && files.length > 0) {
      // The copy is a NEW app, so it needs a DIFFERENT id: rewrite the
      // pubspec package name instead of copying the original verbatim.
      const freshAppId = generateUniqueAppId(
        `${project.name} copy`,
        (newProject as Project).id,
      );
      const fileInserts = files.map((f) => ({
        project_id: (newProject as Project).id,
        path: f.path,
        content:
          f.path === 'pubspec.yaml' && typeof f.content === 'string'
            ? applyAppIdToPubspec(f.content, freshAppId)
            : f.content,
        file_type: f.file_type,
        is_directory: f.is_directory,
      }));
      await supabase.from('project_files').insert(fileInserts);
    }
    set((state) => ({ projects: [newProject as Project, ...state.projects] }));
    return true;
  },

  loadProject: async (id) => {
    const request = ++projectLoadSequence;
    // Clear the previous project's state first so switching projects never
    // flashes (or previews from) stale files/messages of another app.
    // Also reset editor tabs: openTabs/activeFile otherwise leak across
    // projects and the Files/Code view opens stale or missing files.
    useWorkspaceStore.getState().resetWorkspace();
    set({
      loading: true,
      currentProject: null,
      files: [],
      versions: [],
      conversation: null,
      messages: [],
      tasks: [],
      builds: [],
      dependencies: [],
      deployments: [],
      error: null,
    });
    if (!isSupabaseConfigured) {
      const entry = readBrowserProject(id);
      set({ currentProject: entry?.project ?? null, files: entry?.files ?? [], versions: entry?.versions ?? [],
        loading: false, error: entry ? null : 'Project not found' });
      return;
    }
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (request !== projectLoadSequence) return;
    if (error || !data) {
      set({ loading: false, error: error?.message ?? 'Project not found' });
      return;
    }
    set({ currentProject: data as Project, loading: false });
    await get().loadFiles(id);
    if (request !== projectLoadSequence) return;
    await Promise.allSettled([
      get().loadConversation(id),
      get().loadDependencies(id),
      get().loadVersions(id),
      get().loadBuilds(id),
      get().loadDeployments(id),
    ]);
    if (request === projectLoadSequence) void flushQueuedRepair(id);
  },

  loadFiles: async (projectId) => {
    if (!isSupabaseConfigured) {
      if (get().currentProject?.id === projectId) set({ files: readBrowserProject(projectId)?.files ?? [] });
      return;
    }
    const { data, error } = await supabase.from('project_files').select('*').eq('project_id', projectId).order('path', { ascending: true });
    if (get().currentProject?.id !== projectId) return;
    if (error) set({ error: error.message });
    else set({ files: (data as ProjectFile[]) ?? [] });
  },

  saveFile: async (projectId, path, content) => {
    const updatedAt = new Date().toISOString();
    if (!isSupabaseConfigured) {
      const updated = updateBrowserProject(projectId, entry => ({
        ...entry, files: entry.files.map(file => file.path === path ? { ...file, content, updated_at: updatedAt } : file),
      }));
      if (get().currentProject?.id === projectId) set({ files: updated.files });
      return true;
    }
    const { error } = await supabase.from('project_files').update({ content, updated_at: updatedAt })
      .eq('project_id', projectId).eq('path', path);
    if (error) { set({ error: error.message }); return false; }
    if (get().currentProject?.id === projectId) {
      set(state => ({ files: state.files.map(file => file.path === path ? { ...file, content, updated_at: updatedAt } : file) }));
    }
    return true;
  },

  createFile: async (projectId, path, content, isDirectory = false) => {
    if (!isSupabaseConfigured) {
      const updated = updateBrowserProject(projectId, entry => {
        if (entry.files.some(file => file.path === path)) throw new Error('A file already exists at this path.');
        return { ...entry, files: [...entry.files, browserFile(projectId, path, content, isDirectory)] };
      });
      if (get().currentProject?.id === projectId) set({ files: updated.files });
      return true;
    }
    const { error } = await supabase.from('project_files').insert({
      project_id: projectId, path, content, is_directory: isDirectory,
      file_type: isDirectory ? null : path.substring(path.lastIndexOf('.') + 1),
    });
    if (error) { set({ error: error.message }); return false; }
    await get().loadFiles(projectId);
    return true;
  },

  deleteFile: async (projectId, path) => {
    if (!isSupabaseConfigured) {
      const updated = updateBrowserProject(projectId, entry => ({ ...entry, files: entry.files.filter(file => file.path !== path) }));
      if (get().currentProject?.id === projectId) set({ files: updated.files });
      return true;
    }
    const { error } = await supabase.from('project_files').delete().eq('project_id', projectId).eq('path', path);
    if (error) { set({ error: error.message }); return false; }
    await get().loadFiles(projectId);
    return true;
  },

  renameFile: async (projectId, oldPath, newPath) => {
    if (oldPath === newPath) return;
    if (!isSupabaseConfigured) {
      const updated = updateBrowserProject(projectId, entry => {
        if (entry.files.some(file => file.path === newPath)) throw new Error('Destination already exists.');
        return { ...entry, files: entry.files.map(file => file.path === oldPath ? {
          ...file, path: newPath, file_type: file.is_directory ? null : newPath.substring(newPath.lastIndexOf('.') + 1) ?? null,
        } : file) };
      });
      if (get().currentProject?.id === projectId) set({ files: updated.files });
      return;
    }
    const { error } = await supabase.from('project_files').update({ path: newPath, updated_at: new Date().toISOString() })
      .eq('project_id', projectId).eq('path', oldPath);
    if (error) throw new Error(error.message);
    await get().loadFiles(projectId);
  },

  newConversation: async (projectId) => {
    const { data, error } = await supabase
      .from('ai_conversations')
      .insert({ project_id: projectId, title: 'New Conversation' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    set({ conversation: data as AIConversation, messages: [] });
  },

  loadConversation: (projectId) => ensureSingleFlight(`conv:${projectId}`, () => (async () => {
    const { data: conv, error: conversationError } = await supabase
      .from('ai_conversations')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (get().currentProject?.id !== projectId) return;
    if (conversationError) throw new Error(conversationError.message);
    if (conv) {
      const { data: msgs, error: messagesError } = await supabase
        .from('ai_messages')
        .select('*')
        .eq('conversation_id', (conv as AIConversation).id)
        .order('created_at', { ascending: true });
      if (messagesError) throw new Error(messagesError.message);
      if (get().currentProject?.id === projectId) set({ conversation: conv as AIConversation, messages: (msgs as AIMessage[]) ?? [] });
    } else {
      const { data: newConv, error } = await supabase
        .from('ai_conversations')
        .insert({ project_id: projectId, title: 'New Conversation' })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      if (get().currentProject?.id === projectId) set({ conversation: newConv as AIConversation, messages: [] });
    }
  })()),

  sendMessage: async (projectId, content, onProgress, opts) => {
    if (activeSendProjects.has(projectId)) return { mode: 'duplicate' };
    activeSendProjects.add(projectId);
    set({ generatingIn: projectId });
    try {
      if (get().conversation?.project_id !== projectId) await get().loadConversation(projectId);
      const conversation = get().conversation;
      const project = get().currentProject;
      if (!conversation || !project || project.id !== projectId) throw new Error('Project conversation is not ready.');
      const addMessage = async (role: 'user' | 'assistant', text: string, changes: FileChange[] = []) => {
        const message: AIMessage = { id: crypto.randomUUID(), conversation_id: conversation.id, role,
          content: text, tool_calls: null, changed_files: changes, metadata: { executionMode: opts?.executionMode ?? 'build' }, created_at: new Date().toISOString() };
        if (get().currentProject?.id === projectId) set(state => ({ messages: [...state.messages, message] }));
        const { error } = await supabase.from('ai_messages').insert({ conversation_id: conversation.id, role, content: text, changed_files: changes, metadata: { executionMode: opts?.executionMode ?? 'build' } });
        if (error) onProgress?.('Message is visible locally; conversation sync failed.');
      };
      // A failed transport leaves the unanswered user turn in history. Retrying
      // the same turn must not create another identical message.
      const previous = get().messages.at(-1);
      if (previous?.role !== 'user' || previous.content !== content ||
          previous.metadata?.executionMode !== (opts?.executionMode ?? 'build')) {
        await addMessage('user', content);
      }
      const request = opts?.attachedFiles?.length ? `${content}\n\nFocus on these project files: ${opts.attachedFiles.join(', ')}` : content;
      const result = await executeEngineer(request, {
        projectId, projectName: project.name,
        files: get().files.filter(file => !file.is_directory).map(({ path, content }) => ({ path, content })),
      }, { executionMode: opts?.executionMode, localModel: opts?.localModel, reasoningEffort: opts?.reasoningEffort, signal: opts?.signal, images: opts?.images, onProgress, onToken: opts?.onToken,
        onEvent: event => opts?.onEvent?.(event),
        onEngineEvent: event => { if (event.type === 'file') void get().loadFiles(projectId); }, onFile: file => opts?.onFile?.(file) });
      const changes: FileChange[] = result.files.map(file => ({ path: file.path, action: file.action ?? 'modified', content: file.content }));
      // Keep authoritative backend output even when verification fails. Never rewrite it after verification.
      const now = new Date().toISOString();
      if (get().currentProject?.id === projectId) set(state => {
        const byPath = new Map(state.files.map(file => [file.path, file]));
        for (const change of changes) {
          if (change.action === 'deleted') byPath.delete(change.path);
          else byPath.set(change.path, { id: byPath.get(change.path)?.id ?? `local-${crypto.randomUUID()}`, project_id: projectId,
            path: change.path, content: change.content ?? '', file_type: change.path.split('.').pop() ?? null,
            is_directory: false, created_at: byPath.get(change.path)?.created_at ?? now, updated_at: now });
        }
        return { files: [...byPath.values()] };
      });
      const writes = changes.filter(c => c.action !== 'deleted').map(c => ({ project_id: projectId, path: c.path, content: c.content ?? '', file_type: c.path.split('.').pop(), is_directory: false }));
      if (writes.length) {
        const { error } = await supabase.from('project_files').upsert(writes, { onConflict: 'project_id,path' });
        if (error) onProgress?.('Files are saved in the engine workspace; cloud sync failed.');
      }
      const deleted = changes.filter(c => c.action === 'deleted').map(c => c.path);
      if (deleted.length) {
        const { error } = await supabase.from('project_files').delete().eq('project_id', projectId).in('path', deleted);
        if (error) onProgress?.('Cloud deletion sync failed; the engine workspace is authoritative.');
      }
      await addMessage('assistant', result.summary, changes);
      if (!result.success) throw new Error(result.summary);
      return { mode: changes.length ? 'generation' : 'chat', fileCount: changes.length, files: changes,
        verified: result.verification?.verified, verification: result.verification };
    } finally {
      activeSendProjects.delete(projectId);
      if (get().generatingIn === projectId) set({ generatingIn: null });
      void flushQueuedRepair(projectId);
    }
  },

  loadDependencies: async (projectId) => {
    const { data } = await supabase
      .from('dependencies')
      .select('*')
      .eq('project_id', projectId)
      .order('package_name', { ascending: true });
    if (get().currentProject?.id === projectId) set({ dependencies: (data as Dependency[]) ?? [] });
  },

  addDependency: async (projectId, packageName, version) => {
    const { data, error } = await supabase
      .from('dependencies')
      .insert({
        project_id: projectId,
        package_name: packageName,
        version,
        package_type: 'direct',
        status: 'installing',
      })
      .select('*')
      .single();
    if (error || !data) {
      set({ error: error?.message ?? 'Could not add the dependency.' });
      return false;
    }
    set((state) => ({ dependencies: [...state.dependencies, data as Dependency] }));
    await supabase
      .from('dependencies')
      .update({ status: 'installed' })
      .eq('id', data.id);
    set((state) => ({
      dependencies: state.dependencies.map((d) =>
        d.id === data.id ? { ...d, status: 'installed' } : d
      ),
    }));
    return true;
  },

  removeDependency: async (projectId, packageId) => {
    const { error } = await supabase.from('dependencies').delete().eq('id', packageId);
    if (error) {
      set({ error: error.message });
      return false;
    }
    set((state) => ({
      dependencies: state.dependencies.filter((d) => d.id !== packageId),
    }));
    return true;
  },

  loadVersions: async (projectId) => {
    if (!isSupabaseConfigured) {
      if (get().currentProject?.id === projectId) set({ versions: readBrowserProject(projectId)?.versions ?? [] });
      return;
    }
    const { data } = await supabase
      .from('project_versions')
      .select('*')
      .eq('project_id', projectId)
      .order('version_number', { ascending: false });
    if (get().currentProject?.id === projectId) set({ versions: (data as ProjectVersion[]) ?? [] });
  },

  createVersion: async (projectId, label, description) => {
    const snapshot = snapshotProjectFiles(get().files);
    if (!isSupabaseConfigured) {
      const updated = updateBrowserProject(projectId, entry => ({
        ...entry, versions: [{
          id: crypto.randomUUID(), project_id: projectId, label, description, file_snapshot: snapshot,
          version_number: (entry.versions[0]?.version_number ?? 0) + 1, created_at: new Date().toISOString(),
        }, ...entry.versions],
      }));
      if (get().currentProject?.id === projectId) set({ versions: updated.versions });
      return true;
    }
    const localMax = get().versions.reduce(
      (max, version) => Math.max(max, version.version_number || 0),
      0,
    );
    // Local state can lag behind the table (another window, a failed load), and
    // `versions.length + 1` reused numbers after restore/deletes. Always derive
    // the next number from the highest number stored anywhere.
    const { data: latest } = await supabase
      .from('project_versions')
      .select('version_number')
      .eq('project_id', projectId)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    const versionNumber = Math.max(localMax, latest?.version_number ?? 0) + 1;
    const { data, error } = await supabase
      .from('project_versions')
      .insert({
        project_id: projectId,
        version_number: versionNumber,
        label,
        description,
        file_snapshot: snapshot,
      })
      .select('*')
      .single();
    if (error || !data) {
      set({ error: error?.message ?? 'Could not create the checkpoint.' });
      return false;
    }
    set((state) => ({ versions: [data as ProjectVersion, ...state.versions] }));
    return true;
  },

  autoCheckpoint: async (projectId, label, description) => {
    if (get().currentProject?.id !== projectId) return false;
    const files = get().files.filter((file) => !file.is_directory);
    if (files.length === 0) return false;
    const snapshot = snapshotProjectFiles(files);
    const hash = snapshotHash(snapshot);

    let latest: ProjectVersion | undefined = get().versions[0];
    if (!latest && isSupabaseConfigured) {
      const { data } = await supabase
        .from('project_versions')
        .select('*')
        .eq('project_id', projectId)
        .order('version_number', { ascending: false })
        .limit(1)
        .maybeSingle();
      latest = (data as ProjectVersion | null) ?? undefined;
    }
    if (latest && snapshotHash(latest.file_snapshot ?? {}) === hash) return true;

    try {
      return await get().createVersion(projectId, label, description);
    } catch {
      return false;
    }
  },

  restoreVersion: async (projectId, versionId) => {
    const version = get().versions.find((v) => v.id === versionId);
    if (!version) return false;
    const snapshot = version.file_snapshot;
    const currentFiles = get().files;

    for (const [path, data] of Object.entries(snapshot)) {
      const existing = currentFiles.find((f) => f.path === path);
      if (existing) {
        await get().saveFile(projectId, path, data.content);
      } else {
        await get().createFile(projectId, path, data.content);
      }
    }

    for (const file of currentFiles) {
      if (!file.is_directory && !(file.path in snapshot)) {
        await get().deleteFile(projectId, file.path);
      }
    }

    await get().loadFiles(projectId);
    return true;
  },

  restoreFile: async (projectId, filePath, content) => {
    if (content !== undefined) {
      await get().saveFile(projectId, filePath, content);
      await get().loadFiles(projectId);
      return;
    }

    // Lookup in previous versions
    const prevVersions = get().versions;
    for (const v of prevVersions) {
      const snap = v.file_snapshot?.[filePath];
      if (snap?.content !== undefined) {
        await get().saveFile(projectId, filePath, snap.content);
        await get().loadFiles(projectId);
        return;
      }
    }
  },

  loadBuilds: async (projectId) => {
    const { data } = await supabase
      .from('builds')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
    if (get().currentProject?.id === projectId) set({ builds: (data as Build[]) ?? [] });
  },

  repairBuild: async (projectId, round = 1) => {
    const session = usePreviewStore.getState().getSession(projectId);
    if (!session || session.status !== 'failed') return;
    await runBuildRepair(projectId, { logs: session.logs ?? [], round, reason: 'build' });
  },

  stopRepair: () => {
    activeRepairAbort?.abort();
    activeRepairAbort = null;
    set({ generatingIn: null });
  },

  loadDeployments: async (projectId) => {
    const { data } = await supabase
      .from('deployments')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
    if (get().currentProject?.id === projectId) set({ deployments: (data as Deployment[]) ?? [] });
  },

  clearCurrent: () => {
    projectLoadSequence++;
    set({
      currentProject: null,
      files: [],
      versions: [],
      conversation: null,
      messages: [],
      tasks: [],
      builds: [],
      dependencies: [],
      deployments: [],
    });
  },

  clearError: () => set({ error: null }),
}));

export function generateNextActionPrompts(prompt: string, changes: FileChange[], usesSupabase = true): string[] {
  const lower = prompt.toLowerCase();
  const prompts: string[] = [];

  const hasSql = changes.some((c) => c.path.endsWith('.sql'));
  const hasAuth = changes.some((c) => c.path.includes('auth'));
  const hasCart = changes.some((c) => c.path.includes('cart'));

  if (!lower.includes('dark') && !lower.includes('theme')) {
    prompts.push('Add an animated Dark/Light Mode toggle');
  }

  if (usesSupabase && !hasAuth && !lower.includes('auth') && !lower.includes('login')) {
    prompts.push('Add Supabase Auth with login, signup and password recovery');
  }

  if (!usesSupabase) {
    prompts.push('Add local persistence so the app remembers state after restart');
    prompts.push('Add keyboard shortcuts and responsive desktop layout');
  }

  if (lower.includes('ecommerce') || lower.includes('shop') || hasCart) {
    prompts.push('Add Stripe checkout flow and order receipt history');
    prompts.push('Add category filter and price range slider');
  } else if (lower.includes('crypto') || lower.includes('wallet')) {
    prompts.push('Add interactive price history chart with 24h P&L');
    prompts.push('Add real-time price alerts in Supabase');
  } else if (lower.includes('chat') || lower.includes('ai')) {
    prompts.push('Add streaming typewriter response effect');
    prompts.push('Add voice input and audio message recorder');
  } else {
    prompts.push('Add a search bar with instant autocomplete');
    prompts.push('Add real-time Supabase subscription stream');
  }

  if (hasSql) {
    prompts.push('Generate mock seed data SQL for instant testing');
  }

  return prompts.slice(0, 4);
}


// Projects whose generation currently owns the send lock. Repairs must never
// fire inside a send: the duplicate guard would swallow them while the caller
// logs a false "repair complete". They queue here and flush after the lock is
// released (sendMessage's finally).
const activeSendProjects = new Set<string>();
type RepairReason = 'build' | 'verification' | 'artifact';
interface PendingRepair {
  logs: string[];
  round: number;
  reason: RepairReason;
}
const pendingRepairs = new Map<string, PendingRepair>();

function queueRepair(projectId: string, logs: string[], round = 1, reason: RepairReason = 'build'): void {
  const existing = pendingRepairs.get(projectId);
  pendingRepairs.set(projectId, {
    logs: [...logs],
    round: Math.max(round, existing?.round ?? 0),
    reason: existing?.reason ?? reason,
  });
  useTerminalStore.getState().addLine({
    type: 'output',
    content: `[repair] Queued ${reason} repair for after the current generation finishes.`,
  });
}

// Store-driven repairs use their own controller so Stop can cancel them.
let activeRepairAbort: AbortController | null = null;

async function flushQueuedRepair(projectId: string): Promise<void> {
  const pending = pendingRepairs.get(projectId);
  if (!pending || activeRepairAbort || activeSendProjects.has(projectId)) return;
  if (useProjectStore.getState().currentProject?.id !== projectId) return;
  pendingRepairs.delete(projectId);
  await runBuildRepair(projectId, pending);
}

async function runBuildRepair(projectId: string, { logs, round, reason }: PendingRepair): Promise<void> {
  activeRepairAbort?.abort();
  const controller = new AbortController();
  activeRepairAbort = controller;
  try {
    await repairFailedBuild(projectId, logs, round, controller.signal, reason);
  } finally {
    if (activeRepairAbort === controller) {
      activeRepairAbort = null;
      const currentProjectId = useProjectStore.getState().currentProject?.id;
      if (currentProjectId) void flushQueuedRepair(currentProjectId);
    }
  }
}

// How long the post-generation build watcher waits for a terminal preview
// status before giving up (5s poll × 144 = 12 min, covers cold Docker builds).
const BUILD_WATCH_POLLS = 144;
const BUILD_WATCH_INTERVAL_MS = 5000;
// The first build plus three automatic AI repair attempts, then the user is
// asked to step in. One rebuild is also triggered by the repair itself.
const MAX_AUTO_REPAIRS = 3;

/**
 * Lovable-style self-healing loop (A3): watches a just-triggered preview
 * build and, if it FAILS, sends the build logs back through the agent as a
 * repair prompt. Exactly one repair per build — repair passes carry
 * isRepair so they never arm another watcher (no infinite loops).
 * Fire-and-forget: never throws.
 */
function watchPreviewBuild(projectId: string, sessionId: string): void {
  let polls = 0;
  const timer = setInterval(() => {
    polls++;
    try {
      const session = usePreviewStore.getState().getSession(projectId);
      // Superseded (newer build started) or project switched away.
      if (!session || session.sessionId !== sessionId) {
        clearInterval(timer);
        return;
      }
      if (session.status === 'running') {
        resetAutoRepairBudget(projectId);
        useTerminalStore.getState().addLine({ type: 'success', content: '✓ Preview is live' });
        clearInterval(timer);
        return;
      }
      if (session.status === 'failed') {
        // Repair is owned by the preview-store bridge (registerBuildFailedHandler),
        // which covers manual retries and automatic builds uniformly.
        clearInterval(timer);
        return;
      }
      if (session.status === 'stopped' || polls >= BUILD_WATCH_POLLS) {
        clearInterval(timer);
      }
    } catch {
      clearInterval(timer);
    }
  }, BUILD_WATCH_INTERVAL_MS);
}

/** Read pubspec.yaml into the package set we trust: the app's own name plus
 *  every declared (dev)dependency. */
function declaredPackagesFromPubspec(yamlText: string | undefined): { name: string | null; packages: Set<string> } {
  const packages = new Set<string>(['flutter', 'dart', 'sky_engine', 'cupertino_icons']);
  if (!yamlText) return { name: null, packages };
  const name = yamlText.match(/^name\s*:\s*([A-Za-z0-9_]+)/m)?.[1] ?? null;
  if (name) packages.add(name);
  let section: string | null = null;
  for (const raw of yamlText.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^(dependencies|dev_dependencies)\s*:/.test(trimmed)) { section = 'deps'; continue; }
    if (/^[A-Za-z0-9_-]+\s*:/.test(raw)) { section = null; continue; }
    if (section) {
      const indent = raw.match(/^\s*/)![0].length;
      if (indent >= 2 && indent < 4) {
        const m = trimmed.match(/^([A-Za-z0-9_]+)\s*:/);
        if (m && m[1] !== 'sdk') packages.add(m[1]);
      }
    }
  }
  return { name, packages };
}

async function attemptDeterministicRepair(projectId: string, logs: string[]): Promise<boolean> {
  const store = useProjectStore.getState();
  const files = store.files;
  if (!files || files.length === 0) return false;

  let fixedAny = false;

  // 0. Rewrite hallucinated package: namespaces in Dart files
  //    (e.g. package:production/app.dart when pubspec declares `shopflow`).
  //    Nothing else in the toolchain can fix this — pub get and analyze both
  //    fail on it — so repair it here before calling any model.
  const pubspec = files.find((file) => file.path === 'pubspec.yaml');
  const declared = declaredPackagesFromPubspec(pubspec?.content ?? undefined);
  if (declared.name) {
    const appName = declared.name;
    const importRe = /(package:)([A-Za-z0-9_]+)(\/[^'"\s]*)/g;
    for (const file of files) {
      if (!file.path.endsWith('.dart') || !file.content || file.is_directory) continue;
      const next = file.content.replace(importRe, (whole, prefix, pkg, rest) =>
        declared.packages.has(pkg) ? whole : `${prefix}${appName}${rest}`);
      if (next !== file.content) {
        await store.saveFile(projectId, file.path, next);
        fixedAny = true;
      }
    }
  }

  // 1. Proactively scan lib/core/router/app_router.dart for common mismatched imports
  const routerFile = files.find((f) => f.path === 'lib/core/router/app_router.dart');
  if (routerFile && routerFile.content) {
    let content = routerFile.content;
    let routerModified = false;

    const replacements: Array<[RegExp, string]> = [
      [/screens\/usermanagement\/user_management_screen\.dart/g, 'screens/users/user_management_screen.dart'],
      [/screens\/auditlogs\/audit_logs_screen\.dart/g, 'screens/audit/audit_logs_screen.dart'],
      [/screens\/healthmonitor\/health_monitor_screen\.dart/g, 'screens/health/health_monitor_screen.dart'],
      [/screens\/usermanagement\//g, 'screens/users/'],
      [/screens\/auditlogs\//g, 'screens/audit/'],
    ];

    for (const [pattern, repl] of replacements) {
      if (pattern.test(content)) {
        content = content.replace(pattern, repl);
        routerModified = true;
      }
    }

    // Check all screen imports against actual project files
    const importRegex = /import\s+['"]([^'"]+\.dart)['"];/g;
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(routerFile.content)) !== null) {
      const imp = match[1];
      if (imp.startsWith('package:') || imp.startsWith('dart:')) continue;
      const fileName = imp.split('/').pop();
      if (!fileName) continue;

      const normalized = imp.replace(/^\.\.\/\.\.\//, 'lib/');
      const exists = files.some((f) => f.path === normalized || f.path.endsWith(normalized));
      if (!exists) {
        const actual = files.find((f) => f.path.endsWith(`/${fileName}`) || f.path === fileName);
        if (actual) {
          const relativeToRouter = `../../${actual.path.replace(/^lib\//, '')}`;
          content = content.replace(imp, relativeToRouter);
          routerModified = true;
        }
      }
    }

    if (routerModified && content !== routerFile.content) {
      await store.saveFile(projectId, routerFile.path, content);
      fixedAny = true;
    }
  }

  // 2. Scan compiler logs for "Error when reading '...': No such file or directory"
  const missingImports: string[] = [];
  for (const line of logs) {
    const m = line.match(/Error(?: when reading)? ['"]([^'"]+\.dart)['"]: No such file or directory/i);
    if (m) missingImports.push(m[1]);
  }

  if (missingImports.length > 0) {
    for (const missing of missingImports) {
      const fileName = missing.split('/').pop();
      if (!fileName) continue;
      const actual = files.find((f) => f.path.endsWith(`/${fileName}`));
      if (!actual) continue;

      for (const file of files) {
        if (!file.content || file.is_directory) continue;
        if (file.content.includes(fileName)) {
          const depth = file.path.split('/').length - 2;
          const up = depth > 0 ? Array(depth).fill('..').join('/') : '.';
          const newRel = `${up}/${actual.path.replace(/^lib\//, '')}`;
          const badRegex = new RegExp(`['"][^'"]*${fileName}['"]`, 'g');
          const newContent = file.content.replace(badRegex, `'${newRel}'`);
          if (newContent !== file.content) {
            await store.saveFile(projectId, file.path, newContent);
            fixedAny = true;
          }
        }
      }
    }
  }

  return fixedAny;
}

async function repairFailedBuild(
  projectId: string,
  logs: string[],
  round = 1,
  signal?: AbortSignal,
  reason: RepairReason = 'build',
): Promise<void> {
  // Never enter sendMessage while this project's generation owns the lock:
  // the duplicate guard returns `mode: 'duplicate'`, and pretending that was
  // a completed repair was the bug that restarted whole generations.
  if (activeSendProjects.has(projectId)) {
    queueRepair(projectId, logs, round, reason);
    return;
  }

  const terminal = useTerminalStore.getState();
  const activity = useActivityStore.getState();
  activity.begin(projectId, `Repair ${reason === 'build' ? 'preview build' : reason} (round ${round})`, false);

  terminal.addLine({
    type: 'output',
    content: `[repair] Checking ${reason === 'build' ? 'preview build' : reason} errors (attempt ${round}/${MAX_AUTO_REPAIRS})…`,
  });
  activity.ingestProgress(`Checking ${reason === 'build' ? 'preview build' : reason} errors (attempt ${round}/${MAX_AUTO_REPAIRS})`);

  try {
    const store = useProjectStore.getState();
    if (!store.currentProject || store.currentProject.id !== projectId) {
      // Never teleport the user to another project because a background build
      // failed while they're working elsewhere — and never repair against the
      // wrong project's file list. Queue it; it will run next time the user
      // opens this project (or clicks "Fix automatically" in the Preview tab).
      queueRepair(projectId, logs, round, reason);
      terminal.addLine({
        type: 'output',
        content: `[repair] Skipped auto-repair — "${projectId}" is not the project you're viewing. Open it to retry, or use "Fix automatically" in the Preview tab.`,
      });
      activity.end('stopped', 'Auto-repair deferred until the project is opened');
      return;
    }
    if (!store.conversation) {
      await store.loadConversation(projectId);
    }

    // Step 1: Attempt deterministic zero-latency import repair
    const repairedDeterministically = await attemptDeterministicRepair(projectId, logs);
    if (repairedDeterministically) {
      terminal.addLine({ type: 'success', content: '✓ Auto-fixed known build issues in the project — rebuilding preview' });
      activity.end('success', 'Auto-fixed known build issues — rebuilding preview');
      const updatedFiles = useProjectStore.getState().files;
      const newSessionId = await usePreviewStore.getState().build(projectId, updatedFiles);
      if (newSessionId) {
        watchPreviewBuild(projectId, newSessionId);
      }
      return;
    }

    // Step 2: Clean kernel/dev_compiler noise, keep everything that points
    // at the real failure (pub/yaml/compile), plus the raw terminal tail —
    // the analyzer is often skipped, so the tail is all the AI has.
    const cleanErrors = [
      ...logs
        .filter((line) => !/package:dev_compiler|package:frontend_server|package:kernel|dart:core-patch|<asynchronous suspension>/i.test(line))
        .filter((line) => /pub get|pubspec|yaml|error|Error:|Exception|Failed|unable|undefined|not found|Expected|Invalid|No such|warning/i.test(line))
        .slice(-8),
      '── terminal tail ──',
      ...logs.slice(-15),
    ]
      .join('\n')
      .slice(-3000);

    terminal.addLine({
      type: 'error',
      content: `✗ ${reason === 'build' ? 'Preview build failed' : `Project ${reason} gate failed`} — agent repairing compile errors…`,
    });

    const heading = reason === 'artifact'
      ? 'The deterministic project gate found unresolved files or imports in the generated project'
      : reason === 'verification'
        ? 'The Dart analyzer (dart analyze) found errors in the saved project'
        : 'The Flutter preview build encountered compile errors';
    const focus = reason === 'artifact'
      ? 'Create the missing files or fix the imports listed below. Do not remove working features.'
      : 'Read the failing file(s) and fix the actual root cause.';

    const result = await useProjectStore.getState().sendMessage(
      projectId,
      `${heading} (attempt ${round}/${MAX_AUTO_REPAIRS}). Fix the code so it compiles cleanly.\n\nErrors:\n${cleanErrors || '(no specific errors captured)'}\n\nRules:\n- ${focus}\n- Keep every file complete and compilable; no TODOs or placeholders.`,
      (message) => {
        terminal.addLine({ type: 'output', content: `  [repair ${round}] ${message}` });
        activity.ingestProgress(message);
      },
      {
        isInitialGeneration: false,
        autoRepairBuild: true,
        isRepair: true,
        repairRound: round,
        signal,
        onEvent: (event) => activity.ingestAgent(event),
        onFile: (file) => activity.ingestFile(file),
      },
    );

    if (result.mode === 'duplicate') {
      terminal.addLine({
        type: 'error',
        content: '✗ Repair did NOT run — another generation still holds the chat. It is queued and will retry automatically.',
      });
      queueRepair(projectId, logs, round, reason);
      activity.end('stopped', 'Repair queued behind an in-flight generation');
      return;
    }

    if (result.verified) {
      terminal.addLine({ type: 'success', content: '✓ Repair verified — analyzer clean; preview rebuilding' });
      activity.end('success', 'Repair verified — preview rebuilding');
    } else {
      terminal.addLine({
        type: 'output',
        content: 'Repair pass finished, but the project is still not verified. Files are saved; see the analyzer errors above.',
      });
      activity.end('error', 'Repair finished but verification still fails');
    }
  } catch (e) {
    const message = (e as Error).message;
    terminal.addLine({ type: 'error', content: `✗ Auto-repair failed: ${message}` });
    activity.end('error', `Repair failed: ${message}`);
  }
}

/* ─────────────────────────────────────────────────────────────
   Automatic repair bridge
   ─────────────────────────────────────────────────────────────
   Every preview build (manual retry or automatic post-generation
   build) that transitions to `failed` lands in this handler. It
   feeds the build's terminal log tail to the repair agent and
   rebuilds — bounded per project so a hopeless pubspec cannot
   burn unbounded LLM calls. Budget resets on a live preview.
   ───────────────────────────────────────────────────────────── */
const autoRepairAttempts = new Map<string, number>();
const autoRepairSessions = new Set<string>();

function resetAutoRepairBudget(projectId: string): void {
  autoRepairAttempts.set(projectId, 0);
}

registerBuildFailedHandler((projectId, sessionId) => {
  if (autoRepairSessions.has(sessionId)) return; // already handled this failure
  autoRepairSessions.add(sessionId);
  const attempts = autoRepairAttempts.get(projectId) ?? 0;
  if (attempts >= MAX_AUTO_REPAIRS) {
    useTerminalStore.getState().addLine({
      type: 'error',
      content: `[auto-repair] Giving up after ${MAX_AUTO_REPAIRS} attempts. Your files are saved — fix the remaining error in the Code tab, or click “Fix automatically”.`,
    });
    return;
  }
  autoRepairAttempts.set(projectId, attempts + 1);
  useTerminalStore.getState().addLine({
    type: 'output',
    content: `[auto-repair] Build failed — AI is reading the logs and fixing the code (attempt ${attempts + 1}/${MAX_AUTO_REPAIRS})…`,
  });
  void useProjectStore.getState().repairBuild(projectId, attempts + 1);
});
