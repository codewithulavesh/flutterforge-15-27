import { engineerRequest } from '@/agent/engineClient';
import { useProjectStore } from '@/stores/project.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useEngineerSession } from './useEngineerSession';

export function useProjectBuild() {
  const { currentProject, files, generatingIn } = useProjectStore();
  const { editorDrafts = {} } = useWorkspaceStore();
  const { isBuilding } = useTerminalStore();
  const session = useEngineerSession(currentProject?.id);
  const { state, refresh } = session;

  const waiting = ['paused', 'awaiting_approval', 'interrupted'].includes(state?.status ?? '');
  const running = !waiting && (isBuilding || (!!currentProject && generatingIn === currentProject.id)
    || ['reasoning', 'executing', 'verifying', 'building'].includes(state?.status ?? ''));
  const dirty = Object.entries(editorDrafts).some(([path, content]) => files.find(file => file.path === path)?.content !== content);
  const canBuild = Boolean(currentProject && state && !running && !waiting && !dirty && !session.error);

  async function build(beforeStart?: () => void) {
    const terminal = useTerminalStore.getState();
    if (!currentProject || !canBuild || terminal.isBuilding) return;
    terminal.setBuilding(true);
    terminal.clearBuildLogs();
    try {
      beforeStart?.();
      await engineerRequest(currentProject.id, 'build', {});
      await refresh();
    } finally {
      terminal.setBuilding(false);
    }
  }

  return { ...session, build, canBuild, dirty, running, waiting };
}
