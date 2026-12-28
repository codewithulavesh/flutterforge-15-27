import { expect, it, vi } from 'vitest';
import { executeEngineer } from '@/agent/engineClient';
import { usePreviewStore } from './preview.store';
import { useProjectStore } from './project.store';

vi.mock('@/agent/engineClient', () => ({ executeEngineer: vi.fn() }));
vi.mock('@/services/supabase', () => ({
  supabase: { from: () => ({ insert: async () => ({ error: null }) }) },
  isSupabaseConfigured: false,
}));
it('runs a repair queued during generation once the project can accept another send', async () => {
  const initialState = useProjectStore.getInitialState();
  const result = { files: [], success: true, summary: 'Done' } as Awaited<ReturnType<typeof executeEngineer>>;
  let completeGeneration!: (value: typeof result) => void;
  vi.mocked(executeEngineer)
    .mockImplementationOnce(() => new Promise(resolve => { completeGeneration = resolve; }))
    .mockResolvedValueOnce(result);
  usePreviewStore.setState({
    sessions: {
      project: {
        sessionId: 'preview',
        projectId: 'project',
        status: 'failed',
        url: null,
        publicUrl: null,
        port: null,
        logs: ['lib/main.dart: compilation error'],
        createdAt: Date.now(),
      },
    },
  });
  useProjectStore.setState({
    currentProject: { id: 'project', name: 'Example' } as NonNullable<typeof initialState.currentProject>,
    conversation: { id: 'conversation', project_id: 'project' } as NonNullable<typeof initialState.conversation>,
  });
  try {
    const generation = useProjectStore.getState().sendMessage('project', 'Build this app');
    await vi.waitFor(() => expect(executeEngineer).toHaveBeenCalledTimes(1));
    await useProjectStore.getState().repairBuild('project');
    expect(executeEngineer).toHaveBeenCalledTimes(1);

    completeGeneration(result);
    await generation;
    await vi.waitFor(() => {
      expect(executeEngineer).toHaveBeenCalledTimes(2);
      expect(executeEngineer).toHaveBeenLastCalledWith(
        expect.stringContaining('lib/main.dart: compilation error'),
        expect.objectContaining({ projectId: 'project' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(useProjectStore.getState().generatingIn).toBeNull();
    });
  } finally {
    useProjectStore.setState(initialState);
    usePreviewStore.setState(usePreviewStore.getInitialState());
  }
});

it('retries an unanswered failed request without saving another identical user message', async () => {
  const initial = useProjectStore.getInitialState();
  useProjectStore.setState({ ...initial, currentProject: { id: 'retry-project', name: 'Campus' } as NonNullable<typeof initial.currentProject>, conversation: { id: 'retry-conversation', project_id: 'retry-project' } as NonNullable<typeof initial.conversation> });
  vi.mocked(executeEngineer).mockReset().mockRejectedValueOnce(new Error('Engine offline')).mockResolvedValueOnce({ files: [], success: true, summary: 'Ready' } as Awaited<ReturnType<typeof executeEngineer>>);
  try {
    await expect(useProjectStore.getState().sendMessage('retry-project', 'Build a campus')).rejects.toThrow('Engine offline');
    await useProjectStore.getState().sendMessage('retry-project', 'Build a campus');
    expect(useProjectStore.getState().messages.filter(message => message.role === 'user')).toHaveLength(1);
    expect(useProjectStore.getState().messages.at(-1)?.content).toBe('Ready');
  } finally { useProjectStore.setState(initial); }
});

it('creates, edits, versions, and reloads a Flutter project using browser storage alone', async () => {
  const initial = useProjectStore.getInitialState();
  const store = () => useProjectStore.getState();
  const key = 'flutterforge:browser-projects';
  const previous = localStorage.getItem(key);
  localStorage.removeItem(key);
  try {
    const project = await store().createProject({ name: 'Offline storefront', description: '', template: 'blank' });
    expect(project).toBeTruthy();
    await store().loadProject(project!.id);
    expect(store().files.some(file => file.path === 'pubspec.yaml')).toBe(true);
    expect(await store().saveFile(project!.id, 'lib/main.dart', '// saved in browser')).toBe(true);
    expect(await store().autoCheckpoint(project!.id, 'Edit source', 'Local test')).toBe(true);
    store().clearCurrent();
    await store().loadProject(project!.id);
    expect(store().files.find(file => file.path === 'lib/main.dart')?.content).toBe('// saved in browser');
    expect(store().versions[0].label).toBe('Edit source');
  } finally {
    useProjectStore.setState(initial);
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});
