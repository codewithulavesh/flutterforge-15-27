import { platformRequest } from './engineClient';

export interface TeamEligibility {
  eligible: boolean;
  reason?: string;
  workerLimit?: number;
  baseRevision?: string;
  activeRunId?: string;
  latestRunId?: string;
}

export interface TeamRun {
  runId: string;
  status: 'paused' | 'queued' | 'running' | 'integrating' | 'cancelling' | 'completed' | 'failed' | 'cancelled';
  canCancel?: boolean;
  sourceRevision?: string;
  previewUrl?: string;
  assignments: Array<{ id: string; role: string; task?: string; status: string; attempt?: number; queueWaitMs?: number; dependsOn?: string[] }>;
  checks?: Array<{ id: string; status: string; detail?: string }>;
  budget?: { limitMicros?: number; reservedMicros?: number; spentMicros?: number; unresolvedMicros?: number; status?: string };
  diff?: Array<{ path: string; action: string; patch?: string }>;
  rollback?: { checkpointId?: string; status?: string; detail?: string };
  error?: string;
}

const endpoint = (projectId: string): `/api/platform/${string}` =>
  `/api/platform/projects/${encodeURIComponent(projectId)}/team-runs`;

export const teamClient = {
  eligibility: (projectId: string, signal: AbortSignal) =>
    platformRequest<TeamEligibility>(`${endpoint(projectId)}/eligibility`, undefined, signal),
  start: (projectId: string, draft: { prompt: string; requestId: string }, signal: AbortSignal) =>
    platformRequest<{ runId: string }>(endpoint(projectId), draft, signal),
  state: (projectId: string, runId: string, signal: AbortSignal) =>
    platformRequest<TeamRun>(`${endpoint(projectId)}/${encodeURIComponent(runId)}`, undefined, signal),
  pause: (projectId: string, runId: string, signal: AbortSignal) =>
    platformRequest<TeamRun>(`${endpoint(projectId)}/${encodeURIComponent(runId)}/pause`, {}, signal),
  resume: (projectId: string, runId: string, signal: AbortSignal) =>
    platformRequest<TeamRun>(`${endpoint(projectId)}/${encodeURIComponent(runId)}/resume`, {}, signal),
  cancel: (projectId: string, runId: string, signal: AbortSignal) =>
    platformRequest(`${endpoint(projectId)}/${encodeURIComponent(runId)}/cancel`, {}, signal),
};

export const teamRunIsTerminal = (run: TeamRun) => ['completed', 'failed', 'cancelled'].includes(run.status);
