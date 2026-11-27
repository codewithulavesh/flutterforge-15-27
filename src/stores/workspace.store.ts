import { create } from 'zustand';

export type WorkspaceView = 'ai-builder' | 'generator' | 'generation' | 'preview' | 'files' | 'dependencies' | 'code' | 'terminal' | 'versions' | 'revisions' | 'settings' | 'export';

interface WorkspaceState {
  activeView: WorkspaceView;
  layoutMode: 'build' | 'code' | 'split' | 'focus';
  setLayoutMode: (mode: WorkspaceState['layoutMode']) => void;
  bottomPanelOpen: boolean;
  bottomPanelTab: 'terminal' | 'problems' | 'ai-activity' | 'build';
  activeFile: string | null;
  openTabs: string[];
  editorDrafts: Record<string, string>;
  setEditorDrafts: (drafts: Record<string, string>) => void;
  previewDevice: string;
  previewOrientation: 'portrait' | 'landscape';
  commandPaletteOpen: boolean;

  setActiveView: (view: WorkspaceView) => void;
  setBottomPanelOpen: (open: boolean) => void;
  setBottomPanelTab: (tab: WorkspaceState['bottomPanelTab']) => void;
  openFile: (path: string) => void;
  closeTab: (path: string) => void;
  renameOpenFile: (oldPath: string, newPath: string) => void;
  setPreviewDevice: (device: string) => void;
  setPreviewOrientation: (orientation: 'portrait' | 'landscape') => void;
  setCommandPaletteOpen: (open: boolean) => void;
  /** Clear per-project UI state (open tabs, active file/view) on project switch. */
  resetWorkspace: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeView: 'preview',
  layoutMode: 'build',
  setLayoutMode: (layoutMode) => set((state) => ({ layoutMode, activeView: layoutMode === 'build' ? 'preview' : layoutMode === 'focus' ? state.activeView : 'code' })),
  bottomPanelOpen: false,
  bottomPanelTab: 'terminal',
  activeFile: null,
  openTabs: [],
  editorDrafts: {},
  setEditorDrafts: (editorDrafts) => set({ editorDrafts }),
  previewDevice: 'iPhone 15 Pro',
  previewOrientation: 'portrait',
  commandPaletteOpen: false,

  setActiveView: (view) => set({ activeView: view }),
  setBottomPanelOpen: (open) => set({ bottomPanelOpen: open }),
  setBottomPanelTab: (tab) => set({ bottomPanelTab: tab, bottomPanelOpen: true }),
  openFile: (path) => set((s) => ({
    activeFile: path,
    openTabs: s.openTabs.includes(path) ? s.openTabs : [...s.openTabs, path],
    activeView: 'code',
  })),
  renameOpenFile: (oldPath, newPath) => set(state => {
    const editorDrafts = { ...state.editorDrafts };
    if (editorDrafts[oldPath] !== undefined) { editorDrafts[newPath] = editorDrafts[oldPath]; delete editorDrafts[oldPath]; }
    return { editorDrafts, openTabs: state.openTabs.map(path => path === oldPath ? newPath : path), activeFile: state.activeFile === oldPath ? newPath : state.activeFile };
  }),
  closeTab: (path) => set((s) => {
    const tabs = s.openTabs.filter((t) => t !== path);
    return {
      openTabs: tabs,
      activeFile: s.activeFile === path ? tabs[tabs.length - 1] ?? null : s.activeFile,
    };
  }),
  setPreviewDevice: (device) => set({ previewDevice: device }),
  setPreviewOrientation: (orientation) => set({ previewOrientation: orientation }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  resetWorkspace: () => set({ activeFile: null, openTabs: [], editorDrafts: {}, activeView: 'preview', layoutMode: 'build', bottomPanelOpen: false }),
}));
