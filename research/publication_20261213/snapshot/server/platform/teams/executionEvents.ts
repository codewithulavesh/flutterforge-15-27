import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface ExecutionEvent {
  eventId: string;
  seq: number;
  threadId: string;
  runId: string;
  tenantId: string;
  projectId: string;
  agentId?: string;
  taskId?: string;
  type: string;
  at: number;
  schemaVersion: 1;
  correlationId: string;
  causationId?: string;
}

// The log is also the outbox. Delivery acknowledgement never removes replay history.
export const executionEventSchema = `CREATE TABLE IF NOT EXISTS execution_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  agent_id TEXT,
  task_id TEXT,
  type TEXT NOT NULL,
  at INTEGER NOT NULL,
  correlation_id TEXT NOT NULL,
  causation_id TEXT,
  published_at INTEGER
);
CREATE INDEX IF NOT EXISTS execution_event_scope ON execution_events(tenant_id, project_id, seq);
CREATE INDEX IF NOT EXISTS execution_outbox_pending ON execution_events(seq) WHERE published_at IS NULL;`;

export function appendExecutionEvent(db: DatabaseSync, event: Omit<ExecutionEvent, 'seq' | 'threadId' | 'schemaVersion' | 'eventId'>) {
  db.prepare(`INSERT INTO execution_events(event_id,tenant_id,project_id,run_id,agent_id,task_id,type,at,correlation_id,causation_id)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), event.tenantId, event.projectId, event.runId,
    event.agentId ?? null, event.taskId ?? null, event.type, event.at, event.correlationId, event.causationId ?? null);
}

export function readExecutionEvents(db: DatabaseSync, tenant: string, project: string, after = 0, limit = 200): ExecutionEvent[] {
  if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error('Invalid event cursor or page size.');
  }
  return db.prepare(`SELECT * FROM execution_events WHERE tenant_id=? AND project_id=? AND seq>? ORDER BY seq LIMIT ?`)
    .all(tenant, project, after, limit).map(row => ({
      eventId: String(row.event_id), seq: Number(row.seq), threadId: String(row.run_id), runId: String(row.run_id),
      tenantId: String(row.tenant_id), projectId: String(row.project_id), type: String(row.type), at: Number(row.at),
      schemaVersion: 1, correlationId: String(row.correlation_id),
      ...(row.agent_id ? { agentId: String(row.agent_id) } : {}),
      ...(row.task_id ? { taskId: String(row.task_id) } : {}),
      // Early local builds used the lease itself for these references. Never return it to readers.
      ...(row.causation_id && !(['task.started', 'task.completed', 'task.failed'].includes(String(row.type)) &&
        /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(row.causation_id))) ? { causationId: String(row.causation_id) } : {}),
    }));
}

/** At-least-once external delivery. Consumers deduplicate event IDs after an acknowledgement crash. */
export async function dispatchExecutionOutbox(db: DatabaseSync, publish: (eventId: string) => Promise<void>, limit = 100) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid outbox batch size.');
  const rows = db.prepare('SELECT event_id FROM execution_events WHERE published_at IS NULL ORDER BY seq LIMIT ?').all(limit);
  for (const row of rows) {
    await publish(String(row.event_id));
    db.prepare('UPDATE execution_events SET published_at=? WHERE event_id=? AND published_at IS NULL').run(Date.now(), row.event_id!);
  }
  return rows.length;
}
