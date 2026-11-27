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
