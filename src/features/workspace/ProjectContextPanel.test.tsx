// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectMemoryEntry, ProjectRecipe } from '@/agent/pythonEngineClient';
import type { Project, ProjectFile } from '@/types';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('@/agent/pythonEngineClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/agent/pythonEngineClient')>()),
  pythonEngineUrl: 'http://127.0.0.1:8787',
  pythonRequest: mocks.request,
}));
vi.mock('@/services/supabase', () => ({ isSupabaseConfigured: false }));

import { ProjectContextPanel } from './ProjectContextPanel';

const project = { id: 'project-1', name: 'Shop' } as Project;
const file = {
  id: 'file-1', project_id: project.id, path: 'lib/main.dart', content: 'void main() {}\n',
  file_type: 'dart', is_directory: false, created_at: '', updated_at: '',
} satisfies ProjectFile;
const initialMemory: ProjectMemoryEntry[] = [{
  key: 'design-direction', value: 'Editorial teal', agent: 'design', job_id: 'job-12345678', updated: 1_700_000_000,
}];
const recipes: ProjectRecipe[] = [
  {
    id: 'required-app-files', description: 'Require entry files', operation: 'required_paths',
    roles: ['flutter', 'qa'], paths: ['lib/main.dart', 'pubspec.yaml'], query: '',
  },
  {
    id: 'find-feature-screens', description: 'Rank widgets', operation: 'search',
    roles: ['flutter'], paths: [], query: 'screen widget',
  },
];

function jsonBody(init?: RequestInit) {
  return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
}

describe('ProjectContextPanel', () => {
  beforeEach(() => {
    mocks.request.mockReset();
    sessionStorage.setItem('flutterforge:local-engine-token', 'local-token');
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it('loads and saves instructions, manages memory and shows the recipe catalog', async () => {
    const user = userEvent.setup();
    let memory = [...initialMemory];
    mocks.request.mockImplementation(async (path: string, _token: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (path === 'projects' && method === 'POST') return { revision: 'base' };
      if (path === 'projects/project-1/context' && method === 'GET') return { instructions: 'Use Material 3.' };
      if (path === 'projects/project-1/context' && method === 'PUT') return jsonBody(init);
      if (path === 'projects/project-1/memory' && method === 'GET') return memory;
      if (path === 'projects/project-1/memory' && method === 'POST') {
        const body = jsonBody(init);
        const entry: ProjectMemoryEntry = {
          key: String(body.key), value: String(body.value), agent: 'studio', job_id: null, updated: 1_700_000_100,
        };
        memory = [entry, ...memory.filter(item => item.key !== entry.key)];
        return entry;
      }
      if (path.startsWith('projects/project-1/memory/') && method === 'DELETE') {
        const key = decodeURIComponent(path.split('/').pop() ?? '');
        memory = memory.filter(item => item.key !== key);
        return { deleted: true, key };
      }
      if (path === 'projects/project-1/skills') return recipes;
      throw new Error(`Unexpected request ${method} ${path}`);
    });

    render(<ProjectContextPanel project={project} files={[file]} />);

    const instructions = await screen.findByRole('textbox', { name: 'Project instructions' }) as HTMLTextAreaElement;
    expect(instructions.value).toBe('Use Material 3.');
    expect((await screen.findByRole('list', { name: 'Project recipe catalog' })).textContent)
      .toContain('required-app-files');
    expect(screen.getByText('find-feature-screens')).toBeTruthy();
    expect(screen.getByText('Required paths')).toBeTruthy();
    expect(screen.getByText('Editorial teal')).toBeTruthy();
    expect(screen.getByText(/design assertion · job job-1234/)).toBeTruthy();

    const registration = mocks.request.mock.calls.find(([path]) => path === 'projects');
    expect(registration?.[1]).toBe('local-token');
    expect(jsonBody(registration?.[2])).toMatchObject({
      id: 'project-1', name: 'Shop', files: { 'lib/main.dart': 'void main() {}\n' },
    });

    fireEvent.change(instructions, { target: { value: 'Always use Riverpod.' } });
    await user.click(screen.getByRole('button', { name: 'Save instructions' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith(
      'projects/project-1/context', 'local-token', { method: 'PUT', body: '{"instructions":"Always use Riverpod."}' },
    ));
    expect(screen.getByRole('button', { name: 'Save instructions' })).toHaveProperty('disabled', true);

    await user.type(screen.getByRole('textbox', { name: 'Memory key' }), 'palette-mode');
    await user.type(screen.getByRole('textbox', { name: 'Memory value' }), 'Warm editorial palette');
    await user.click(screen.getByRole('button', { name: 'Save memory entry' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith(
      'projects/project-1/memory', 'local-token',
      { method: 'POST', body: '{"key":"palette-mode","value":"Warm editorial palette"}' },
    ));
    expect((await screen.findByText('Warm editorial palette')).closest('li')?.textContent).toContain('Studio note');
    expect((screen.getByRole('textbox', { name: 'Memory key' }) as HTMLInputElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: 'Edit palette-mode' }));
    const valueInput = screen.getByRole('textbox', { name: 'Memory value' });
    fireEvent.change(valueInput, { target: { value: 'Calm indigo palette' } });
    await user.click(screen.getByRole('button', { name: 'Save memory entry' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith(
      'projects/project-1/memory', 'local-token',
      { method: 'POST', body: '{"key":"palette-mode","value":"Calm indigo palette"}' },
    ));
    expect(await screen.findByText('Calm indigo palette')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Delete palette-mode' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith(
      'projects/project-1/memory/palette-mode', 'local-token', { method: 'DELETE' },
    ));
    await waitFor(() => expect(screen.queryByText('Calm indigo palette')).toBeNull());
  });

  it('validates memory keys locally before posting', async () => {
    const user = userEvent.setup();
    mocks.request.mockImplementation(async (path: string, _token: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (path === 'projects') return { revision: 'base' };
      if (path === 'projects/project-1/context') return { instructions: '' };
      if (path === 'projects/project-1/memory') return [];
      if (path === 'projects/project-1/skills') return [];
      throw new Error(`Unexpected request ${method} ${path}`);
    });
    render(<ProjectContextPanel project={project} files={[file]} />);
    await user.type(await screen.findByRole('textbox', { name: 'Memory key' }), 'bad key');
    await user.type(screen.getByRole('textbox', { name: 'Memory value' }), 'Value');
    await user.click(screen.getByRole('button', { name: 'Save memory entry' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Use 1–80 letters');
    expect(mocks.request.mock.calls.some(([path, , init]) => path === 'projects/project-1/memory' && init?.method === 'POST')).toBe(false);
  });

  it('shows an invalid project recipe manifest and allows retrying', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === 'projects') return { revision: 'base' };
      if (path === 'projects/project-1/context') return { instructions: '' };
      if (path === 'projects/project-1/memory') return [];
      if (path === 'projects/project-1/skills') {
        attempts += 1;
        if (attempts === 1) throw new Error('Invalid flutterforge.skills.json manifest');
        return recipes;
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(<ProjectContextPanel project={project} files={[file]} />);
    expect(await screen.findByText('Invalid flutterforge.skills.json manifest')).toBeTruthy();
    expect(screen.getByText('Needs attention')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reload project context' }));
    expect(await screen.findByText('required-app-files')).toBeTruthy();
    expect(attempts).toBe(2);
  });

  it('explains how to connect when no engine token is available', () => {
    sessionStorage.clear();
    render(<ProjectContextPanel project={project} files={[file]} />);
    expect(screen.getByText(/Enter your local engine token in AI Chat/)).toBeTruthy();
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
