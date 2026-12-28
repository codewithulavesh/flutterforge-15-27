// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspacePage } from './WorkspacePage';

const { mockUseProjectStore, workspaceState } = vi.hoisted(() => ({
  mockUseProjectStore: vi.fn(),
  workspaceState: { activeFile: 'lib/main.dart', editorDrafts: {}, activeView: 'ai-builder', layoutMode: 'build', bottomPanelOpen: false, bottomPanelTab: 'terminal', setActiveView: vi.fn(), setBottomPanelTab: vi.fn(), setBottomPanelOpen: vi.fn() },
}));

vi.mock('@/agent/pythonEngineClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/agent/pythonEngineClient')>()), pythonEngineUrl: '',
}));

vi.mock('@/stores/project.store', () => ({
  useProjectStore: mockUseProjectStore,
}));

vi.mock('@/stores/workspace.store', () => ({ useWorkspaceStore: () => workspaceState }));

vi.mock('@/hooks/useKeyboardShortcuts', () => ({ useKeyboardShortcuts: vi.fn() }));
vi.mock('@/features/workspace/WorkspaceToolbar', () => ({ WorkspaceToolbar: () => <div>WorkspaceHeader</div> }));
vi.mock('@/features/workspace/AIBuilderPanel', () => ({ AIBuilderPanel: () => <div>Conversation content<textarea aria-label="Message draft" /></div> }));
vi.mock('@/features/workspace/FileExplorer', () => ({ FileExplorer: () => <div>Explorer content</div> }));
vi.mock('@/features/workspace/CodeEditor', () => ({ CodeEditor: () => <div>Editor content</div> }));
vi.mock('@/features/workspace/EngineerPreviewPanel', () => ({ EngineerPreviewPanel: () => <div>Preview content</div> }));
vi.mock('@/features/workspace/TerminalPanel', () => ({ TerminalPanel: () => null }));
vi.mock('@/features/workspace/BuildOutputPanel', () => ({ BuildOutputPanel: () => null }));
vi.mock('@/features/workspace/DependenciesView', () => ({ DependenciesView: () => null }));
vi.mock('@/features/workspace/VersionsView', () => ({ VersionsView: () => null }));
vi.mock('@/features/workspace/SettingsView', () => ({ SettingsView: () => null }));
vi.mock('@/features/workspace/ExportView', () => ({ ExportView: () => null }));
vi.mock('@/features/workspace/CommandPalette', () => ({ CommandPalette: () => null }));

describe('WorkspacePage routing', () => {
  beforeEach(() => {
    workspaceState.activeView = 'ai-builder';
    workspaceState.layoutMode = 'build';
    mockUseProjectStore.mockReset();
    mockUseProjectStore.mockReturnValue({
      currentProject: null,
      loading: false,
      loadProject: vi.fn(),
      clearCurrent: vi.fn(),
    });
  });

  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('redirects to the dashboard when the requested project is missing', async () => {
    render(
      <MemoryRouter initialEntries={['/project/missing']}>
        <Routes>
          <Route path="/project/:projectId" element={<WorkspacePage />} />
          <Route path="/dashboard" element={<h1>Dashboard</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
  });

  it('renders the workspace header when a project is loaded', async () => {
    mockUseProjectStore.mockReturnValue({
      currentProject: { id: 'proj-1', name: 'Sample Project', status: 'ready' },
      loading: false,
      loadProject: vi.fn(),
      clearCurrent: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/project/proj-1']}>
        <Routes>
          <Route path="/project/:projectId" element={<WorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('WorkspaceHeader')).toBeTruthy();
  });
  it.each([
    ['preview', 'build', true, false, true],
    ['code', 'code', false, true, false],
    ['code', 'split', true, true, true],
    ['code', 'focus', false, true, false],
  ])('composes %s in %s mode', async (view, mode, chat, editor, preview) => {
    workspaceState.activeView = view as string;
    workspaceState.layoutMode = mode as string;
    vi.stubGlobal('matchMedia', () => ({matches:false}));
    mockUseProjectStore.mockReturnValue({ files:[{path:'lib/main.dart',content:'void main() {}'}], currentProject: { id: 'proj-1', name: 'Example' }, loadProject: vi.fn(), clearCurrent: vi.fn() });
    render(<MemoryRouter initialEntries={['/project/proj-1']}><Routes><Route path="/project/:projectId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
    await screen.findByText('WorkspaceHeader');
    if (chat) expect((await screen.findAllByText('Available in the browser workspace')).length).toBeGreaterThan(0);
    else expect(screen.queryByRole('textbox', { name: 'Message draft' })).toBeNull();
    if (editor) expect(await screen.findByText('Editor content')).toBeTruthy();
    if (preview) expect((await screen.findAllByText('Available in the browser workspace')).length).toBeGreaterThan(0);
    else expect(screen.queryByText('Preview content')).toBeNull();
    if (mode === 'focus') expect(screen.queryByLabelText('File explorer')).toBeNull();
  });

  it('explains why AI generation is unavailable without a server', async () => {
    mockUseProjectStore.mockReturnValue({
      currentProject: { id: 'proj-1', name: 'Example' }, loadProject: vi.fn(), clearCurrent: vi.fn(),
    });
    render(<MemoryRouter initialEntries={['/project/proj-1']}><Routes><Route path="/project/:projectId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/Connect the Python engine to use AI generation and Flutter builds/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message draft' })).toBeNull();
  });

});

it('offers recovery when project loading rejects instead of spinning indefinitely', async () => {
  const loadProject = vi.fn().mockRejectedValue(new Error('Connection interrupted'));
  mockUseProjectStore.mockReturnValue({ currentProject: null, loadProject, clearCurrent: vi.fn() });
  render(<MemoryRouter initialEntries={['/project/proj-1']}><Routes><Route path="/project/:projectId" element={<WorkspacePage />} /></Routes></MemoryRouter>);
  expect((await screen.findByRole('alert')).textContent).toContain('Connection interrupted');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(loadProject).toHaveBeenCalledTimes(2);
  await screen.findByRole('alert');
  cleanup();
});
