import type { z } from 'zod';
import type { agentCommand } from './controlPlane.js';
import type { ExecutionEvent } from './executionEvents.js';
import type { IntegrationIntent, TeamAttempt, TeamIntegrationAttempt, TeamRun, TeamRunInput, TeamRunScope } from './scheduler.js';

/** Authoritative local execution state. Every mutation commits before returning. */
export interface ExecutionStore {
  control(tenantId: string, projectId: string, command: z.infer<typeof agentCommand>): unknown;
  events(tenantId: string, projectId: string, after?: number): ExecutionEvent[];
  enqueue(input: TeamRunInput): TeamRun;
  get(tenantId: string, runId: string): TeamRun | undefined;
  latest(tenantId: string, projectId: string): TeamRun | undefined;
  listActiveScopes(): TeamRunScope[];
  claimNext(workerId: string): TeamAttempt | null;
  heartbeat(attemptId: string, workerId: string): boolean;
  complete(input: { attemptId: string; workerId: string; result: unknown }): boolean;
  fail(input: { attemptId: string; workerId: string; error: string; retryable?: boolean }): boolean;
  claimIntegration(input: { tenantId: string; runId: string; workerId: string }): TeamIntegrationAttempt | null;
  heartbeatIntegration(attemptId: string, workerId: string): boolean;
  recordIntegrationProgress(attemptId: string, workerId: string, result: unknown): boolean;
  beginIntegrationCommit(attemptId: string, workerId: string, intent?: IntegrationIntent): boolean;
  finalizeIntegration(input: { attemptId: string; workerId: string; succeeded: boolean; error?: string; result?: unknown; retryable?: boolean }): boolean;
  pause(tenantId: string, runId: string): TeamRun | undefined;
  resume(tenantId: string, runId: string): TeamRun | undefined;
  cancel(tenantId: string, runId: string): TeamRun | undefined;
  recoverExpired(): TeamAttempt[];
  close(): void;
}
