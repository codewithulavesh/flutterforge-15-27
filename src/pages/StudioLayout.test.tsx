import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { WorkspacePage } from './WorkspacePage';
import { useWorkspaceStore } from '@/stores/workspace.store';

const project = { id: 'demo', name: 'Campus Connect' };
const loadProject = vi.fn();
const clearCurrent = vi.fn();
vi.mock('@/stores/project.store', () => ({
  useProjectStore: Object.assign(() => ({ currentProject: project, files: [], loadProject, clearCurrent }), { getState: () => ({ files: [] }) }),
}));
vi.mock('@/services/supabase', () => ({ isSupabaseConfigured: false }));
vi.mock('@/agent/pythonEngineClient', async original => ({
  ...await original<typeof import('@/agent/pythonEngineClient')>(),
  pythonEngineUrl: 'test',
  pythonRequest: async (path: string) => path.endsWith('/preview') ? { status: 'unavailable' } : [],
}));

function openStudio(mobile: boolean) {
  sessionStorage.setItem('flutterforge:local-engine-token', 'test');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: mobile && query === '(max-width: 899px)',
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  render(<MemoryRouter initialEntries={['/project/demo']}>
    <Routes><Route path="/project/:projectId" element={<WorkspacePage />} /></Routes>
  </MemoryRouter>);
}

afterEach(() => {
  cleanup();
  useWorkspaceStore.getState().resetWorkspace();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('opens desktop Studio with chat before the preview and editable starter prompts', async () => {
  openStudio(false);
  const idea = await screen.findByRole('button', { name: 'Expense tracker' });
  const preview = await screen.findByRole('heading', { name: 'App preview' });
  expect(idea.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(idea);
  const draft = screen.getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement;
  expect(draft.value).toContain('expense tracker');
  expect(document.activeElement).toBe(draft);
  expect(screen.queryByRole('region', { name: 'Current job' })).toBeNull();
});

it('opens mobile Studio in chat and preserves the draft across preview switches', async () => {
  openStudio(true);
  const chat = await screen.findByRole('button', { name: 'Chat' });
  expect(chat.getAttribute('aria-pressed')).toBe('true');
  const draft = screen.getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement;
  fireEvent.change(draft, { target: { value: 'Add a calendar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  await screen.findByRole('heading', { name: 'App preview' });
  fireEvent.click(chat);
  expect((screen.getByRole('textbox', { name: 'Instructions' }) as HTMLTextAreaElement).value).toBe('Add a calendar');
});
