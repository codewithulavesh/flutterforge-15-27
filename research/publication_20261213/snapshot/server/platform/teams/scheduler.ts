import { agentSchema, dispatchAgentCommand, type agentCommand } from './controlPlane.js';
import type { ExecutionStore } from './executionStore.js';
import { importLegacyControlPlane } from './migrateControlPlane.js';
import type { z } from 'zod';
import { appendExecutionEvent, readExecutionEvents } from './executionEvents.js';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { ConflictError, RateLimitError, ValidationError } from '../kernel/errors.js';
import { prefixedId } from '../kernel/ids.js';

export interface TeamAssignmentInput {
  id: string;
  role: string;
  task?: string;
  dependsOn?: readonly string[];
  writeScope?: readonly string[];
}

export interface TeamRunInput {
  runId: string;
  tenantId: string;
  projectId: string;
  baseRevision: string;
  workerLimit: number;
  assignments: readonly TeamAssignmentInput[];
  metadata?: unknown;
}

export interface TeamSchedulerOptions {
  file: string;
  globalWorkerLimit: number;
  tenantWorkerLimit: number;
  globalRunLimit?: number;
  tenantRunLimit?: number;
  leaseMs?: number;
  maxAttempts?: number;
  now?: () => number;
  legacyControlFile?: string;
}

export type TeamAssignmentStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled' | 'blocked';
export type TeamAttemptStatus = 'running' | 'succeeded' | 'failed' | 'canceled' | 'expired';
export type TeamRunStatus = 'queued' | 'running' | 'ready' | 'integrating' | 'committing' | 'succeeded' | 'failed' | 'canceling' | 'canceled' | 'paused';

export interface TeamAttempt {
  attemptId: string;
  tenantId: string;
  runId: string;
  projectId: string;
  baseRevision: string;
  fencingToken: number;
  assignmentId: string;
  role: string;
  task?: string;
  dependsOn: string[];
  workerId: string;
  attemptNumber: number;
  status: TeamAttemptStatus;
  startedAt: number;
  leaseExpiresAt: number;
  finishedAt?: number;
  queueWaitMs: number;
  error?: string;
}

export interface TeamAssignment extends TeamAssignmentInput {
  dependsOn: string[];
  status: TeamAssignmentStatus;
  attempts: TeamAttempt[];
  result?: unknown;
}

export interface IntegrationIntent {
  baseRevision: string;
  verifiedRevision: string;
  checkpointId: string;
}

export interface TeamIntegrationAttempt {
  intent?: IntegrationIntent;
  attemptId: string;
  tenantId: string;
  runId: string;
  workerId: string;
  attemptNumber: number;
  status: TeamAttemptStatus;
  startedAt: number;
  leaseExpiresAt: number;
  finishedAt?: number;
  commitStartedAt?: number;
  error?: string;
}

export type TeamRunScope = Pick<TeamRunInput, 'tenantId' | 'runId' | 'projectId'>;

export interface TeamRun extends Omit<TeamRunInput, 'assignments'> {
  status: TeamRunStatus;
  createdAt: number;
  cancelRequested: boolean;
  assignments: TeamAssignment[];
  integrationAttempts: TeamIntegrationAttempt[];
  integrationResult?: unknown;
  integrationError?: string;
}

const schema = `
  ${agentSchema}
  CREATE TABLE IF NOT EXISTS execution_run_controls (
    tenant_id TEXT NOT NULL, run_id TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(tenant_id,run_id));
  CREATE TABLE IF NOT EXISTS execution_task_scopes (
    tenant_id TEXT NOT NULL, run_id TEXT NOT NULL, assignment_id TEXT NOT NULL, path TEXT NOT NULL,
    PRIMARY KEY(tenant_id,run_id,assignment_id,path));
  CREATE TABLE IF NOT EXISTS execution_tenant_dispatch (
    tenant_id TEXT PRIMARY KEY, last_dispatch INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS team_scheduler_limits (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    global_worker_limit INTEGER NOT NULL,
    tenant_worker_limit INTEGER NOT NULL,
    global_run_limit INTEGER NOT NULL,
    tenant_run_limit INTEGER NOT NULL,
    max_attempts INTEGER NOT NULL,
    lease_ms INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS team_runs (
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    base_revision TEXT NOT NULL,
    worker_limit INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    metadata TEXT,
    PRIMARY KEY (tenant_id, run_id)
  );
  CREATE TABLE IF NOT EXISTS team_assignments (
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    role TEXT NOT NULL,
    task TEXT,
    ordinal INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    queued_at INTEGER NOT NULL,
    result TEXT,
    PRIMARY KEY (tenant_id, run_id, assignment_id),
    FOREIGN KEY (tenant_id, run_id) REFERENCES team_runs (tenant_id, run_id)
  );
  CREATE TABLE IF NOT EXISTS team_assignment_dependencies (
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    dependency_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id, run_id, assignment_id, dependency_id),
    FOREIGN KEY (tenant_id, run_id, assignment_id) REFERENCES team_assignments (tenant_id, run_id, assignment_id),
    FOREIGN KEY (tenant_id, run_id, dependency_id) REFERENCES team_assignments (tenant_id, run_id, assignment_id)
  );
  CREATE TABLE IF NOT EXISTS team_attempts (
    attempt_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    attempt_number INTEGER NOT NULL,
    status TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    lease_expires_at INTEGER NOT NULL,
    finished_at INTEGER,
    queue_wait_ms INTEGER NOT NULL,
    error TEXT,
    UNIQUE (tenant_id, run_id, assignment_id, attempt_number),
    FOREIGN KEY (tenant_id, run_id, assignment_id) REFERENCES team_assignments (tenant_id, run_id, assignment_id)
  );
  CREATE INDEX IF NOT EXISTS team_active_attempts ON team_attempts (tenant_id, run_id) WHERE status = 'running';
  CREATE INDEX IF NOT EXISTS team_expiring_attempts ON team_attempts (lease_expires_at) WHERE status = 'running';
  CREATE TABLE IF NOT EXISTS team_integrations (
    attempt_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    attempt_number INTEGER NOT NULL,
    status TEXT NOT NULL,
    final INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    lease_expires_at INTEGER NOT NULL,
    finished_at INTEGER,
    commit_started_at INTEGER,
    error TEXT,
    result TEXT,
    UNIQUE (tenant_id, run_id, attempt_number),
    FOREIGN KEY (tenant_id, run_id) REFERENCES team_runs (tenant_id, run_id)
  );
  CREATE TABLE IF NOT EXISTS team_commit_intents (
    attempt_id TEXT PRIMARY KEY REFERENCES team_integrations(attempt_id),
    base_revision TEXT NOT NULL, verified_revision TEXT NOT NULL, checkpoint_id TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS team_active_integration ON team_integrations (tenant_id, run_id) WHERE status = 'running';
  CREATE INDEX IF NOT EXISTS team_expiring_integration ON team_integrations (lease_expires_at) WHERE status = 'running';
  CREATE INDEX IF NOT EXISTS team_latest_project_run ON team_runs (tenant_id, project_id, created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS team_active_project ON team_runs (tenant_id, project_id) WHERE active = 1;
  CREATE INDEX IF NOT EXISTS team_active_runs ON team_runs (created_at) WHERE active = 1;
`;

type RunRow = {
  tenant_id: string; run_id: string; project_id: string; base_revision: string; worker_limit: number;
  created_at: number; cancel_requested: number; metadata: string | null;
};
type AssignmentRow = {
  assignment_id: string; role: string; task: string | null; status: TeamAssignmentStatus;
  queued_at: number; result: string | null;
};
type AttemptRow = {
  tenant_id: string; run_id: string; attempt_id: string; assignment_id: string; worker_id: string; attempt_number: number;
  status: TeamAttemptStatus; started_at: number; lease_expires_at: number; finished_at: number | null;
  queue_wait_ms: number; error: string | null;
};
type IntegrationRow = Omit<AttemptRow, 'assignment_id' | 'queue_wait_ms'> & {
  final: number; result: string | null; commit_started_at: number | null;
};

function positiveInteger(value: number, name: string, maximum = Number.MAX_SAFE_INTEGER): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new ValidationError(`${name} must be an integer between 1 and ${maximum}.`);
  }
}

function validateAssignments(assignments: readonly TeamAssignmentInput[]): void {
  positiveInteger(assignments.length, 'Assignment count', 20);
  const byId = new Map(assignments.map((assignment) => [assignment.id, assignment]));
  if (byId.size !== assignments.length || assignments.some(({ id, role }) => !id.trim() || !role.trim())) {
    throw new ValidationError('Assignments require distinct identifiers and a role.');
  }

  const visited = new Set<string>();
  const checking = new Set<string>();
  function visit(assignment: TeamAssignmentInput): void {
    if (visited.has(assignment.id)) return;
    if (checking.has(assignment.id)) throw new ValidationError('Assignment dependencies contain a cycle.');
    checking.add(assignment.id);
    for (const scope of assignment.writeScope ?? []) {
      if (!scope || scope.startsWith('/') || scope.includes('\\') || scope.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new ValidationError('Write scopes must be normalized project-relative paths.');
      }
    }
    const dependencies = assignment.dependsOn ?? [];
    if (new Set(dependencies).size !== dependencies.length) throw new ValidationError('Assignment dependencies must be unique.');
    for (const id of dependencies) {
      const dependency = byId.get(id);
      if (!dependency) throw new ValidationError('An assignment dependency does not exist.');
      visit(dependency);
    }
    checking.delete(assignment.id);
    visited.add(assignment.id);
  }

  assignments.forEach(visit);
}

function runStatus(canceled: boolean, assignments: TeamAssignment[], integration?: IntegrationRow): TeamRunStatus {
  const running = assignments.some(({ status }) => status === 'running') || integration?.status === 'running';
  if (canceled) return running ? 'canceling' : 'canceled';
  if (integration?.status === 'running') return integration.commit_started_at === null ? 'integrating' : 'committing';
  if (integration?.final) return integration.status === 'succeeded' ? 'succeeded' : 'failed';
  if (running) return 'running';
  if (assignments.some(({ status }) => status === 'queued')) {
    return assignments.some(({ attempts }) => attempts.length > 0) ? 'running' : 'queued';
  }
  return assignments.every(({ status }) => status === 'succeeded') ? 'ready' : 'failed';
}

function serialize(value: unknown, maxBytes: number, label: string): string | null {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return null;
  if (Buffer.byteLength(serialized) > maxBytes) throw new ValidationError(`${label} exceeds the storage limit.`);
  return serialized;
}

/** SQLite serializes capacity checks and dispatch across processes sharing this database file. */
export class TeamScheduler implements ExecutionStore {
  private readonly database: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private readonly now: () => number;
  private readonly leaseMs: number;
  private readonly maxAttempts: number;
  private readonly globalWorkerLimit: number;
  private readonly tenantWorkerLimit: number;
  private readonly globalRunLimit: number;
  private readonly tenantRunLimit: number;

  constructor(options: TeamSchedulerOptions) {
    this.now = options.now ?? Date.now;
    this.leaseMs = options.leaseMs ?? 60_000;
    this.maxAttempts = options.maxAttempts ?? 2;
    this.globalWorkerLimit = options.globalWorkerLimit;
    this.tenantWorkerLimit = options.tenantWorkerLimit;
    this.globalRunLimit = options.globalRunLimit ?? this.globalWorkerLimit * 4;
    this.tenantRunLimit = options.tenantRunLimit ?? this.tenantWorkerLimit * 4;
    positiveInteger(this.leaseMs, 'Lease duration');
    positiveInteger(this.maxAttempts, 'Attempt limit', 10);
    positiveInteger(this.globalWorkerLimit, 'Global worker limit');
    positiveInteger(this.tenantWorkerLimit, 'Tenant worker limit', this.globalWorkerLimit);
    positiveInteger(this.globalRunLimit, 'Global run limit');
    positiveInteger(this.tenantRunLimit, 'Tenant run limit', this.globalRunLimit);

    if (options.file !== ':memory:') mkdirSync(path.dirname(options.file), { recursive: true, mode: 0o700 });
    this.database = new DatabaseSync(options.file);
    try {
      this.database.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      this.transaction(() => {
        this.database.exec(schema);
        this.run(`INSERT OR IGNORE INTO team_scheduler_limits
          (singleton, global_worker_limit, tenant_worker_limit, global_run_limit, tenant_run_limit, max_attempts, lease_ms)
          VALUES (1, ?, ?, ?, ?, ?, ?)`, this.globalWorkerLimit, this.tenantWorkerLimit, this.globalRunLimit,
        this.tenantRunLimit, this.maxAttempts, this.leaseMs);
        const limits = this.one<Record<string, number>>('SELECT * FROM team_scheduler_limits');
        if (limits.global_worker_limit !== this.globalWorkerLimit || limits.tenant_worker_limit !== this.tenantWorkerLimit
          || limits.global_run_limit !== this.globalRunLimit || limits.tenant_run_limit !== this.tenantRunLimit
          || limits.max_attempts !== this.maxAttempts || limits.lease_ms !== this.leaseMs) {
          throw new ConflictError('Scheduler instances sharing a database must use the same limits and lease duration.', 'TEAM_LIMIT_CONFIGURATION_CONFLICT');
        }
      });
      if (options.legacyControlFile) importLegacyControlPlane(this.database, options.legacyControlFile);
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  /** Generic inbox operations share the scheduler's durable store and transaction boundary. */
  control(tenantId: string, projectId: string, command: z.infer<typeof agentCommand>) {
    return dispatchAgentCommand('', tenantId, projectId, command, this.now(), {
      database: this.database, leaseMs: 120_000, maxAttempts: 3,
    });
  }

  events(tenantId: string, projectId: string, after = 0) {
    return readExecutionEvents(this.database, tenantId, projectId, after);
  }

  private event(tenantId: string, runId: string, type: string, taskId?: string, causationId?: string) {
    const run = this.runRow(tenantId, runId)!;
    appendExecutionEvent(this.database, { tenantId, projectId: run.project_id, runId,
      type, taskId, at: this.now(), correlationId: runId, causationId });
  }

  enqueue(input: TeamRunInput): TeamRun {
    if (![input.runId, input.tenantId, input.projectId, input.baseRevision].every((id) => id.trim())) {
      throw new ValidationError('Run, tenant, project and base revision identifiers are required.');
    }
    positiveInteger(input.workerLimit, 'Build worker limit', Math.min(20, this.tenantWorkerLimit));
    validateAssignments(input.assignments);
    const metadata = serialize(input.metadata, 256 * 1024, 'Team run metadata');

    return this.transaction(() => {
      if (this.runRow(input.tenantId, input.runId)) throw new ConflictError('Team run already exists.', 'TEAM_RUN_EXISTS');
      const counts = this.one<{ global: number; tenant: number; project: number }>(`
        SELECT count(*) AS global, count(*) FILTER (WHERE tenant_id = ?) AS tenant,
          count(*) FILTER (WHERE tenant_id = ? AND project_id = ?) AS project
        FROM team_runs WHERE active = 1`, input.tenantId, input.tenantId, input.projectId);
      if (counts.project > 0) throw new ConflictError('This project already has an active team run.', 'TEAM_PROJECT_BUSY');
      if (counts.global >= this.globalRunLimit || counts.tenant >= this.tenantRunLimit) {
        throw new RateLimitError(1000, { resource: 'team_run' });
      }
      const now = this.now();
      this.run(`INSERT INTO team_runs (tenant_id, run_id, project_id, base_revision, worker_limit, created_at, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, input.tenantId, input.runId, input.projectId, input.baseRevision, input.workerLimit,
      now, metadata);

      const scope = JSON.stringify([input.tenantId, input.projectId, input.runId]);
      const parent = JSON.stringify([scope]);
      this.run('INSERT INTO agents(id,scope) VALUES(?,?)', parent, scope);
      input.assignments.forEach((assignment, ordinal) => {
        const child = JSON.stringify([scope, assignment.id]);
        this.run('INSERT INTO agents(id,scope,parent) VALUES(?,?,?)', child, scope, parent);
        this.run('INSERT INTO inbox(agent,sender,content,due) VALUES(?,?,?,?)', child, parent, assignment.task ?? '', now);
        this.run(`INSERT INTO team_assignments
          (tenant_id, run_id, assignment_id, role, task, ordinal, queued_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        input.tenantId, input.runId, assignment.id, assignment.role, assignment.task ?? null, ordinal, now);
      });
      for (const assignment of input.assignments) {
        for (const scope of new Set(assignment.writeScope ?? [])) {
          this.run('INSERT INTO execution_task_scopes(tenant_id,run_id,assignment_id,path) VALUES(?,?,?,?)',
            input.tenantId, input.runId, assignment.id, scope);
        }
        for (const dependency of assignment.dependsOn ?? []) {
          this.run(`INSERT INTO team_assignment_dependencies (tenant_id, run_id, assignment_id, dependency_id) VALUES (?, ?, ?, ?)`,
            input.tenantId, input.runId, assignment.id, dependency);
        }
      }
      this.event(input.tenantId, input.runId, 'run.created');
      return this.readRun(this.runRow(input.tenantId, input.runId));
    });
  }

  get(tenantId: string, runId: string): TeamRun | undefined {
    return this.transaction(() => {
      const row = this.runRow(tenantId, runId);
      return row && this.readRun(row);
    }, false);
  }

  latest(tenantId: string, projectId: string): TeamRun | undefined {
    return this.transaction(() => {
      const row = this.one<RunRow>(`SELECT * FROM team_runs WHERE tenant_id = ? AND project_id = ?
        ORDER BY created_at DESC, rowid DESC LIMIT 1`, tenantId, projectId);
      return row && this.readRun(row);
    }, false);
  }

  listActive(): TeamRun[] {
    return this.transaction(() => this.all<RunRow>('SELECT * FROM team_runs WHERE active = 1 ORDER BY created_at, rowid')
      .map((row) => this.readRun(row)), false);
  }

  listActiveScopes(): TeamRunScope[] {
    return this.all<RunRow>(`SELECT tenant_id, run_id, project_id FROM team_runs WHERE active = 1 ORDER BY created_at, rowid`)
      .map(({ tenant_id, run_id, project_id }) => ({ tenantId: tenant_id, runId: run_id, projectId: project_id }));
  }

  private workerCounts(tenantId: string, runId: string) {
    return this.one<{ global: number; tenant: number; build: number }>(`
      SELECT count(*) AS global,count(*) FILTER(WHERE tenant_id=?) AS tenant,
        count(*) FILTER(WHERE tenant_id=? AND run_id=?) AS build FROM (
        SELECT tenant_id,run_id FROM team_attempts WHERE status='running'
        UNION ALL SELECT tenant_id,run_id FROM team_integrations WHERE status='running'
        UNION ALL SELECT json_extract(a.scope,'$[0]') AS tenant_id,e.run_id
          FROM inbox i JOIN agents a ON a.id=i.agent JOIN agent_execution e ON e.agent=a.id
          WHERE i.result IS NULL AND i.expires>?)`, tenantId, tenantId, runId, this.now())!;
  }

  claimNext(workerId: string): TeamAttempt | null {
    // A durable last-dispatch sequence rotates tenants across API/worker restarts.
    const candidates = this.all<RunRow>(`SELECT r.* FROM team_runs r
      LEFT JOIN execution_tenant_dispatch d ON d.tenant_id=r.tenant_id WHERE r.active=1 AND r.cancel_requested=0
      ORDER BY COALESCE(d.last_dispatch,0),r.created_at,r.run_id`);
    for (const run of candidates) {
      const attempt = this.claim({ tenantId: run.tenant_id, runId: run.run_id, workerId });
      if (attempt) return attempt;
    }
    return null;
  }

  private isPaused(tenantId: string, runId: string) {
    return !!this.one<{ paused: number }>('SELECT paused FROM execution_run_controls WHERE tenant_id=? AND run_id=?', tenantId, runId)?.paused;
  }

  pause(tenantId: string, runId: string): TeamRun | undefined {
    return this.transaction(() => {
      const run = this.runRow(tenantId, runId);
      if (!run) return undefined;
      const current = this.readRun(run);
      if (['succeeded', 'failed', 'canceled', 'canceling', 'committing'].includes(current.status)) {
        throw new ConflictError('This run cannot be paused.');
      }
      if (current.status === 'paused') return current;
      const now = this.now();
      this.run(`INSERT INTO execution_run_controls(tenant_id,run_id,paused) VALUES(?,?,1)
        ON CONFLICT(tenant_id,run_id) DO UPDATE SET paused=1`, tenantId, runId);
      this.run(`UPDATE team_attempts SET status='canceled',finished_at=?,lease_expires_at=?,error='Run paused.'
        WHERE tenant_id=? AND run_id=? AND status='running'`, now, now, tenantId, runId);
      this.run(`UPDATE team_assignments SET status='queued',queued_at=? WHERE tenant_id=? AND run_id=? AND status='running'`, now, tenantId, runId);
      this.run(`UPDATE team_integrations SET status='canceled',finished_at=?,lease_expires_at=?,final=0,error='Run paused.'
        WHERE tenant_id=? AND run_id=? AND status='running'`, now, now, tenantId, runId);
      this.event(tenantId, runId, 'run.paused');
      return this.readRun(run);
    });
  }

  resume(tenantId: string, runId: string): TeamRun | undefined {
    return this.transaction(() => {
      const run = this.runRow(tenantId, runId);
      if (!run) return undefined;
      if (run.cancel_requested) throw new ConflictError('Cancelled runs cannot resume.');
      if (this.isPaused(tenantId, runId)) {
        this.run('UPDATE execution_run_controls SET paused=0 WHERE tenant_id=? AND run_id=?', tenantId, runId);
        this.event(tenantId, runId, 'run.resumed');
      }
      return this.readRun(run);
    });
  }

  claim({ tenantId, runId, workerId }: { tenantId: string; runId: string; workerId: string }): TeamAttempt | null {
    if (!workerId.trim()) throw new ValidationError('A worker identifier is required.');
    return this.transaction(() => {
      const now = this.now();
      const run = this.runRow(tenantId, runId);
      if (!run || run.cancel_requested || this.isPaused(tenantId, runId)) return null;
      const counts = this.workerCounts(tenantId, runId);
      if (counts.global >= this.globalWorkerLimit || counts.tenant >= this.tenantWorkerLimit || counts.build >= run.worker_limit) return null;

      const assignment = this.one<AssignmentRow>(`
        SELECT candidate.* FROM team_assignments candidate
        WHERE candidate.tenant_id = ? AND candidate.run_id = ? AND candidate.status = 'queued'
          AND NOT EXISTS (
            SELECT 1 FROM team_assignment_dependencies dependency
            JOIN team_assignments previous
              ON previous.tenant_id = dependency.tenant_id AND previous.run_id = dependency.run_id
              AND previous.assignment_id = dependency.dependency_id
            WHERE dependency.tenant_id = candidate.tenant_id AND dependency.run_id = candidate.run_id
              AND dependency.assignment_id = candidate.assignment_id AND previous.status <> 'succeeded'
          )
          AND NOT EXISTS (
            SELECT 1 FROM execution_task_scopes wanted JOIN execution_task_scopes occupied
              ON wanted.tenant_id=occupied.tenant_id AND wanted.run_id=occupied.run_id
              AND (wanted.path=occupied.path OR substr(wanted.path,1,length(occupied.path)+1)=occupied.path||'/'
                OR substr(occupied.path,1,length(wanted.path)+1)=wanted.path||'/')
            JOIN team_assignments busy ON busy.tenant_id=occupied.tenant_id AND busy.run_id=occupied.run_id
              AND busy.assignment_id=occupied.assignment_id AND busy.status='running'
            WHERE wanted.tenant_id=candidate.tenant_id AND wanted.run_id=candidate.run_id AND wanted.assignment_id=candidate.assignment_id
          )
        ORDER BY candidate.queued_at, candidate.ordinal LIMIT 1`, tenantId, runId);
      if (!assignment) return null;

      const previous = this.one<{ count: number }>(`
        SELECT count(*) AS count FROM team_attempts WHERE tenant_id = ? AND run_id = ? AND assignment_id = ?`,
      tenantId, runId, assignment.assignment_id);
      const attemptId = prefixedId('attempt', now);
      this.run(`INSERT INTO team_attempts
        (attempt_id, tenant_id, run_id, assignment_id, worker_id, attempt_number, status, started_at, lease_expires_at, queue_wait_ms)
        VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`, attemptId, tenantId, runId, assignment.assignment_id,
      workerId, previous.count + 1, now, now + this.leaseMs, Math.max(0, now - assignment.queued_at));
      this.setAssignmentStatus(tenantId, runId, assignment.assignment_id, 'running');
      const child = JSON.stringify([JSON.stringify([tenantId, run.project_id, runId]), assignment.assignment_id]);
      const message = this.one<{content: string}>('SELECT content FROM inbox WHERE agent=? AND result IS NULL ORDER BY seq LIMIT 1', child);
      if (message) assignment.task = message.content || null;
      this.run(`INSERT INTO execution_tenant_dispatch(tenant_id,last_dispatch)
        VALUES(?,(SELECT COALESCE(MAX(last_dispatch),0)+1 FROM execution_tenant_dispatch))
        ON CONFLICT(tenant_id) DO UPDATE SET last_dispatch=excluded.last_dispatch`, tenantId);
      this.event(tenantId, runId, 'task.started', assignment.assignment_id, attemptId);
      return this.readAttempt(this.one<AttemptRow>('SELECT * FROM team_attempts WHERE attempt_id = ?', attemptId), assignment, run);
    });
  }

  heartbeat(attemptId: string, workerId: string): boolean {
    const now = this.now();
    return this.run(`UPDATE team_attempts SET lease_expires_at = ?
      WHERE attempt_id = ? AND worker_id = ? AND status = 'running' AND lease_expires_at > ?
        AND EXISTS (SELECT 1 FROM team_runs WHERE team_runs.tenant_id = team_attempts.tenant_id
          AND team_runs.run_id = team_attempts.run_id AND cancel_requested = 0)`,
    now + this.leaseMs, attemptId, workerId, now) === 1;
  }

  complete({ attemptId, workerId, result }: { attemptId: string; workerId: string; result: unknown }): boolean {
    return this.settle(attemptId, workerId, { status: 'succeeded', result });
  }

  fail({ attemptId, workerId, error, retryable = false }: { attemptId: string; workerId: string; error: string; retryable?: boolean }): boolean {
    return this.settle(attemptId, workerId, { status: 'failed', error, retryable });
  }

  claimIntegration({ tenantId, runId, workerId }: { tenantId: string; runId: string; workerId: string }): TeamIntegrationAttempt | null {
    if (!workerId.trim()) throw new ValidationError('A worker identifier is required.');
    return this.transaction(() => {
      const row = this.runRow(tenantId, runId);
      if (!row || row.cancel_requested || this.isPaused(tenantId, runId)) return null;
      const run = this.readRun(row);
      if (run.status !== 'ready') return null;
      const counts = this.workerCounts(tenantId, runId);
      if (counts.global >= this.globalWorkerLimit || counts.tenant >= this.tenantWorkerLimit) return null;
      const now = this.now();
      const attemptId = prefixedId('integration', now);
      this.run(`INSERT INTO team_integrations (attempt_id, tenant_id, run_id, worker_id, attempt_number, status, started_at, lease_expires_at)
        VALUES (?, ?, ?, ?, ?, 'running', ?, ?)`,
      attemptId, tenantId, runId, workerId, run.integrationAttempts.length + 1, now, now + this.leaseMs);
      const parent = JSON.stringify([JSON.stringify([tenantId, row.project_id, runId])]);
      this.run('UPDATE inbox SET result=? WHERE agent=? AND result IS NULL', attemptId, parent);
      this.event(tenantId, runId, 'validation.started', undefined, attemptId);
      return this.readIntegration(this.one<IntegrationRow>('SELECT * FROM team_integrations WHERE attempt_id = ?', attemptId));
    });
  }

  heartbeatIntegration(attemptId: string, workerId: string): boolean {
    const now = this.now();
    return this.run(`UPDATE team_integrations SET lease_expires_at = ?
      WHERE attempt_id = ? AND worker_id = ? AND status = 'running' AND lease_expires_at > ?
        AND EXISTS (SELECT 1 FROM team_runs WHERE team_runs.tenant_id = team_integrations.tenant_id
          AND team_runs.run_id = team_integrations.run_id AND cancel_requested = 0)`,
    now + this.leaseMs, attemptId, workerId, now) === 1;
  }

  recordIntegrationProgress(attemptId: string, workerId: string, result: unknown): boolean {
    const serialized = serialize(result, 16_384, 'Integration progress');
    return this.run(`UPDATE team_integrations SET result = ?
      WHERE attempt_id = ? AND worker_id = ? AND status = 'running' AND lease_expires_at > ?
        AND EXISTS (SELECT 1 FROM team_runs WHERE team_runs.tenant_id = team_integrations.tenant_id
          AND team_runs.run_id = team_integrations.run_id AND cancel_requested = 0)`, serialized, attemptId, workerId, this.now()) === 1;
  }

  beginIntegrationCommit(attemptId: string, workerId: string, intent?: IntegrationIntent): boolean {
    return this.transaction(() => {
      const now = this.now();
      const changed = this.run(`UPDATE team_integrations SET commit_started_at=?, lease_expires_at=?
        WHERE attempt_id=? AND worker_id=? AND status='running' AND lease_expires_at>? AND commit_started_at IS NULL
          AND EXISTS (SELECT 1 FROM team_runs r WHERE r.tenant_id=team_integrations.tenant_id
            AND r.run_id=team_integrations.run_id AND r.cancel_requested=0 AND (? IS NULL OR r.base_revision=?))`,
        now, now + this.leaseMs, attemptId, workerId, now, intent?.baseRevision ?? null, intent?.baseRevision ?? null);
      if (!changed) return false;
      if (intent) {
        this.run('INSERT INTO team_commit_intents(attempt_id,base_revision,verified_revision,checkpoint_id) VALUES(?,?,?,?)',
          attemptId, intent.baseRevision, intent.verifiedRevision, intent.checkpointId);
      }
      return true;
    });
  }

  finalizeIntegration({ attemptId, workerId, succeeded, error, result, retryable = false }: {
    attemptId: string; workerId: string; succeeded: boolean; error?: string; result?: unknown; retryable?: boolean;
  }): boolean {
    return this.transaction(() => {
      const now = this.now();
      const attempt = this.one<IntegrationRow>(`SELECT * FROM team_integrations
        WHERE attempt_id = ? AND worker_id = ? AND status = 'running' AND lease_expires_at > ?`, attemptId, workerId, now);
      if (!attempt) return false;
      const run = this.runRow(attempt.tenant_id, attempt.run_id);
      if (succeeded && !run.cancel_requested && attempt.commit_started_at === null) return false;
      const status = run.cancel_requested ? 'canceled' : succeeded ? 'succeeded' : 'failed';
      const retry = status === 'failed' && retryable && attempt.commit_started_at === null && attempt.attempt_number < this.maxAttempts;
      this.run(`UPDATE team_integrations SET status = ?, final = ?, finished_at = ?, error = ?, result = ? WHERE attempt_id = ?`,
        status, retry ? 0 : 1, now, error?.slice(0, 2000) ?? null,
        !retry && status !== 'canceled' ? serialize(result, 1024 * 1024, 'Integration result') : null,
        attemptId);
      this.retireRun(run.tenant_id, run.run_id);
      this.event(run.tenant_id, run.run_id, succeeded ? 'run.completed' : 'run.failed', undefined, attemptId);
      return true;
    });
  }

  cancel(tenantId: string, runId: string): TeamRun | undefined {
    return this.transaction(() => {
      const run = this.runRow(tenantId, runId);
      if (!run) return undefined;
      const current = this.readRun(run);
      if (current.status === 'committing') {
        throw new ConflictError('The verified result is being committed.', 'TEAM_COMMIT_IN_PROGRESS');
      }
      if (current.status === 'succeeded' || current.status === 'failed' || current.cancelRequested) return current;
      this.run('UPDATE team_runs SET cancel_requested = 1 WHERE tenant_id = ? AND run_id = ?', tenantId, runId);
      this.run(`UPDATE team_assignments SET status = 'canceled' WHERE tenant_id = ? AND run_id = ? AND status = 'queued'`, tenantId, runId);
      this.retireRun(tenantId, runId);
      this.event(tenantId, runId, 'run.cancelled');
      return this.readRun({ ...run, cancel_requested: 1 });
    });
  }

  /** Explicitly recover before claiming replacement work so the caller can reconcile expired attempts. */
  recoverExpired(): TeamAttempt[] {
    return this.transaction(() => {
      const now = this.now();
      const expiredIntegrations = this.all<{ tenant_id: string; run_id: string }>(`
        SELECT tenant_id, run_id FROM team_integrations WHERE status = 'running' AND lease_expires_at <= ?`, now);
      this.run(`UPDATE team_integrations SET
          status = CASE WHEN EXISTS (
            SELECT 1 FROM team_runs WHERE team_runs.tenant_id = team_integrations.tenant_id
              AND team_runs.run_id = team_integrations.run_id AND cancel_requested = 1
          ) THEN 'canceled' ELSE 'expired' END,
          final = CASE WHEN commit_started_at IS NOT NULL OR attempt_number >= ? THEN 1 ELSE 0 END,
          finished_at = ?, error = CASE WHEN commit_started_at IS NULL THEN 'Integration lease expired.'
            ELSE 'The commit lease expired. Reconcile the project revision and preview before retrying.' END
        WHERE status = 'running' AND lease_expires_at <= ?`, this.maxAttempts, now, now);
      for (const integration of expiredIntegrations) this.retireRun(integration.tenant_id, integration.run_id);
      const expired = this.all<AttemptRow>(`SELECT * FROM team_attempts WHERE status = 'running' AND lease_expires_at <= ?
        ORDER BY lease_expires_at, attempt_id`, now);
      return expired.map((attempt) => {
        const run = this.runRow(attempt.tenant_id, attempt.run_id);
        const error = 'Worker lease expired.';
        const finished = this.finishAttempt(run, attempt, { status: 'expired', error, retryable: true }, now);
        const assignment = this.one<AssignmentRow>(`SELECT * FROM team_assignments WHERE tenant_id = ? AND run_id = ?
          AND assignment_id = ?`, attempt.tenant_id, attempt.run_id, attempt.assignment_id);
        return this.readAttempt(finished, assignment, run);
      });
    });
  }

  close(): void {
    this.statements.clear();
    this.database.close();
  }

  private settle(attemptId: string, workerId: string, outcome: AttemptOutcome): boolean {
    return this.transaction(() => {
      const now = this.now();
      const attempt = this.one<AttemptRow>(`SELECT * FROM team_attempts
        WHERE attempt_id = ? AND worker_id = ? AND status = 'running' AND lease_expires_at > ?`, attemptId, workerId, now);
      if (!attempt) {
        if (outcome.status !== 'succeeded') return false;
        const completed = this.one<{ result: string }>(`SELECT a.result FROM team_attempts t JOIN team_assignments a
          ON a.tenant_id=t.tenant_id AND a.run_id=t.run_id AND a.assignment_id=t.assignment_id
          WHERE t.attempt_id=? AND t.worker_id=? AND t.status='succeeded' AND a.status='succeeded'`, attemptId, workerId);
        return !!completed && completed.result === serialize(outcome.result, 16 * 1024 * 1024, 'Assignment result');
      }
      this.finishAttempt(this.runRow(attempt.tenant_id, attempt.run_id), attempt, outcome, now);
      return true;
    });
  }

  private finishAttempt(run: RunRow, attempt: AttemptRow, outcome: AttemptOutcome, now: number): AttemptRow {
    const status = run.cancel_requested ? 'canceled' : outcome.status;
    const error = outcome.status === 'succeeded' ? null : outcome.error.slice(0, 2000);
    this.run('UPDATE team_attempts SET status = ?, finished_at = ?, error = ? WHERE attempt_id = ?',
      status, now, error, attempt.attempt_id);
    const canRetry = outcome.status !== 'succeeded' && outcome.retryable && attempt.attempt_number < this.maxAttempts;
    const assignmentStatus = status === 'expired' || status === 'failed' ? (canRetry ? 'queued' : 'failed') : status;
    const result = status === 'succeeded' && outcome.status === 'succeeded'
      ? serialize(outcome.result, 16 * 1024 * 1024, 'Assignment result') : null;
    if (assignmentStatus === 'succeeded' || assignmentStatus === 'failed' || assignmentStatus === 'canceled') {
      const child = JSON.stringify([JSON.stringify([run.tenant_id, run.project_id, run.run_id]), attempt.assignment_id]);
      // Store a reference to the canonical patch to avoid duplicating large source files.
      const receipt = JSON.stringify({ attemptId: attempt.attempt_id, assignment: attempt.assignment_id, status: assignmentStatus });
      this.run('UPDATE inbox SET result=? WHERE agent=? AND result IS NULL', receipt, child);
      this.run('INSERT INTO inbox(agent,sender,content,due) SELECT parent,id,?,? FROM agents WHERE id=?', receipt, now, child);
    }
    this.setAssignmentStatus(attempt.tenant_id, attempt.run_id, attempt.assignment_id, assignmentStatus, result, now);
    if (assignmentStatus === 'failed') this.blockDependents(attempt.tenant_id, attempt.run_id, attempt.assignment_id);
    this.retireRun(attempt.tenant_id, attempt.run_id);
    this.event(attempt.tenant_id, attempt.run_id, 'task.' + assignmentStatus, attempt.assignment_id, attempt.attempt_id);
    return { ...attempt, status, finished_at: now, error };
  }

  private blockDependents(tenantId: string, runId: string, assignmentId: string): void {
    this.run(`
      WITH RECURSIVE descendants(id) AS (
        SELECT assignment_id FROM team_assignment_dependencies WHERE tenant_id = ? AND run_id = ? AND dependency_id = ?
        UNION
        SELECT dependency.assignment_id FROM team_assignment_dependencies dependency
        JOIN descendants ON dependency.dependency_id = descendants.id
        WHERE dependency.tenant_id = ? AND dependency.run_id = ?
      )
      UPDATE team_assignments SET status = 'blocked'
      WHERE tenant_id = ? AND run_id = ? AND status = 'queued' AND assignment_id IN (SELECT id FROM descendants)`,
    tenantId, runId, assignmentId, tenantId, runId, tenantId, runId);
  }

  private setAssignmentStatus(tenantId: string, runId: string, assignmentId: string, status: TeamAssignmentStatus,
    result: string | null = null, queuedAt: number | null = null): void {
    this.run(`UPDATE team_assignments SET status = ?, result = ?, queued_at = COALESCE(?, queued_at)
      WHERE tenant_id = ? AND run_id = ? AND assignment_id = ?`, status, result, queuedAt, tenantId, runId, assignmentId);
  }

  private retireRun(tenantId: string, runId: string): void {
    this.run(`
      UPDATE team_runs AS run SET active = 0
      WHERE tenant_id = ? AND run_id = ? AND active = 1
      AND NOT EXISTS (
        SELECT 1 FROM team_assignments AS assignment
        WHERE assignment.tenant_id = run.tenant_id AND assignment.run_id = run.run_id AND assignment.status IN ('queued', 'running')
      )
      AND NOT EXISTS (
        SELECT 1 FROM team_integrations AS integration
        WHERE integration.tenant_id = run.tenant_id AND integration.run_id = run.run_id AND integration.status = 'running'
      )
      AND (
        run.cancel_requested = 1
        OR EXISTS (
          SELECT 1 FROM team_assignments AS assignment
          WHERE assignment.tenant_id = run.tenant_id AND assignment.run_id = run.run_id AND assignment.status <> 'succeeded'
        )
        OR EXISTS (
          SELECT 1 FROM team_integrations AS integration
          WHERE integration.tenant_id = run.tenant_id AND integration.run_id = run.run_id AND integration.final = 1
        )
      )`, tenantId, runId);
  }

  private runRow(tenantId: string, runId: string): RunRow | undefined {
    return this.one<RunRow>('SELECT * FROM team_runs WHERE tenant_id = ? AND run_id = ?', tenantId, runId);
  }

  private readRun(run: RunRow): TeamRun {
    const { tenant_id: tenantId, run_id: runId } = run;
    const attempts = this.all<AttemptRow>('SELECT * FROM team_attempts WHERE tenant_id = ? AND run_id = ? ORDER BY attempt_number', tenantId, runId);
    const assignments = this.all<AssignmentRow>(`SELECT * FROM team_assignments WHERE tenant_id = ? AND run_id = ? ORDER BY ordinal`,
      tenantId, runId).map((row): TeamAssignment => {
      const dependsOn = this.readDependencies(run, row.assignment_id);
      return {
        id: row.assignment_id, role: row.role, task: row.task ?? undefined, dependsOn, status: row.status,
        writeScope: this.all<{ path: string }>('SELECT path FROM execution_task_scopes WHERE tenant_id=? AND run_id=? AND assignment_id=? ORDER BY path', tenantId, runId, row.assignment_id).map(scope => scope.path),
        result: row.result === null ? undefined : JSON.parse(row.result),
        attempts: attempts.filter(({ assignment_id }) => assignment_id === row.assignment_id)
          .map((attempt) => this.readAttempt(attempt, row, run, dependsOn)),
      };
    });
    const integrations = this.all<IntegrationRow>(`SELECT * FROM team_integrations WHERE tenant_id = ? AND run_id = ?
      ORDER BY attempt_number`, tenantId, runId);
    const latestIntegration = integrations.at(-1);
    const cancelRequested = !!run.cancel_requested;
    return {
      tenantId, runId, projectId: run.project_id, baseRevision: run.base_revision, workerLimit: run.worker_limit,
      createdAt: run.created_at, cancelRequested, status: !cancelRequested && this.isPaused(tenantId, runId) ? 'paused' : runStatus(cancelRequested, assignments, latestIntegration), assignments,
      metadata: run.metadata === null ? undefined : JSON.parse(run.metadata),
      integrationAttempts: integrations.map((attempt) => this.readIntegration(attempt)),
      integrationResult: latestIntegration?.result == null ? undefined : JSON.parse(latestIntegration.result),
      integrationError: latestIntegration?.error ?? undefined,
    };
  }

  private readDependencies(run: RunRow, assignmentId: string): string[] {
    return this.all<{ dependency_id: string }>(`SELECT dependency_id FROM team_assignment_dependencies
      WHERE tenant_id = ? AND run_id = ? AND assignment_id = ? ORDER BY dependency_id`,
    run.tenant_id, run.run_id, assignmentId).map(({ dependency_id }) => dependency_id);
  }

  private readAttempt(attempt: AttemptRow, assignment: AssignmentRow, run: RunRow, dependsOn?: string[]): TeamAttempt {
    return {
      attemptId: attempt.attempt_id, tenantId: attempt.tenant_id, runId: attempt.run_id, assignmentId: attempt.assignment_id,
      projectId: run.project_id, baseRevision: run.base_revision, role: assignment.role, task: assignment.task ?? undefined,
      dependsOn: dependsOn ?? this.readDependencies(run, assignment.assignment_id), workerId: attempt.worker_id,
      attemptNumber: attempt.attempt_number, fencingToken: attempt.attempt_number, status: attempt.status, startedAt: attempt.started_at,
      leaseExpiresAt: attempt.lease_expires_at, finishedAt: attempt.finished_at ?? undefined,
      queueWaitMs: attempt.queue_wait_ms, error: attempt.error ?? undefined,
    };
  }

  private readIntegration(attempt: IntegrationRow): TeamIntegrationAttempt {
    const intent = this.one<IntegrationIntent>('SELECT base_revision AS baseRevision,verified_revision AS verifiedRevision,checkpoint_id AS checkpointId FROM team_commit_intents WHERE attempt_id=?', attempt.attempt_id);
    return {
      ...(intent ? { intent } : {}),
      attemptId: attempt.attempt_id, tenantId: attempt.tenant_id, runId: attempt.run_id, workerId: attempt.worker_id,
      attemptNumber: attempt.attempt_number, status: attempt.status, startedAt: attempt.started_at,
      leaseExpiresAt: attempt.lease_expires_at, finishedAt: attempt.finished_at ?? undefined, error: attempt.error ?? undefined,
      commitStartedAt: attempt.commit_started_at ?? undefined,
    };
  }

  private statement(sql: string): StatementSync {
    const cached = this.statements.get(sql);
    if (cached) return cached;
    const prepared = this.database.prepare(sql);
    this.statements.set(sql, prepared);
    return prepared;
  }

  private run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.statement(sql).run(...params).changes);
  }

  private one<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.statement(sql).get(...params) as T | undefined;
  }

  private all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.statement(sql).all(...params) as T[];
  }

  private transaction<T>(work: () => T, write = true): T {
    this.database.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = work();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}

type AttemptOutcome =
  | { status: 'succeeded'; result: unknown }
  | { status: 'failed' | 'expired'; error: string; retryable: boolean };
