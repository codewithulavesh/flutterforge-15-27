import { ConflictError } from '../kernel/errors.js';

export const agentStates = ['CREATED', 'QUEUED', 'RUNNING', 'WAITING', 'PAUSED', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED'] as const;
export type AgentState = typeof agentStates[number];

const transitions: Record<AgentState, readonly AgentState[]> = {
  CREATED: ['QUEUED', 'PAUSED', 'CANCELLED', 'TERMINATED'],
  QUEUED: ['RUNNING', 'PAUSED', 'FAILED', 'CANCELLED', 'TERMINATED'],
  RUNNING: ['QUEUED', 'WAITING', 'PAUSED', 'VALIDATING', 'COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED'],
  WAITING: ['QUEUED', 'RUNNING', 'PAUSED', 'FAILED', 'CANCELLED', 'TERMINATED'],
  PAUSED: ['QUEUED', 'CANCELLED', 'TERMINATED'],
  VALIDATING: ['COMPLETED', 'FAILED', 'PAUSED', 'CANCELLED', 'TERMINATED'],
  // A new explicit message starts a new activation on a reusable agent.
  COMPLETED: ['QUEUED', 'PAUSED', 'CANCELLED', 'TERMINATED'],
  FAILED: ['QUEUED', 'RUNNING', 'PAUSED', 'CANCELLED', 'TERMINATED'],
  CANCELLED: [],
  TERMINATED: [],
};

export function assertAgentTransition(previous: AgentState, next: AgentState) {
  if (previous === next) return;
  if (!transitions[previous]?.includes(next)) throw new ConflictError(`Agent cannot transition from ${previous} to ${next}.`);
}
