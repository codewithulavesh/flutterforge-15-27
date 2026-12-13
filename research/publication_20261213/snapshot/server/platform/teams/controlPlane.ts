import { assertAgentTransition, type AgentState } from './agentLifecycle.js';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { appendExecutionEvent, executionEventSchema } from './executionEvents.js';
import { ConflictError, ValidationError } from '../kernel/errors.js';

const id = z.string().uuid();
const content = z.string().trim().min(1).max(32000);
export const agentCommand = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), parent: id.optional(), fork: id.optional(), runId: id.optional() }).strict(),
  z.object({ op: z.literal('send'), to: id, from: id.optional(), content, due: z.number().int().nonnegative().optional(), requestId: id.optional() }).strict(),
  z.object({ op: z.literal('claim'), agent: id.optional(), workerId: id.optional() }).strict(),
  z.object({ op: z.literal('complete'), agent: id, lease: id, content }).strict(),
  z.object({ op: z.literal('fail'), agent: id, lease: id }).strict(),
  z.object({ op: z.literal('heartbeat'), agent: id, lease: id }).strict(),
  z.object({ op: z.literal('checkpoint'), agent: id, lease: id, state: z.object({
    summary: content, nextAction: content, revision: z.string().max(256).optional(),
    completedTasks: z.array(z.string().max(256)).max(100).default([]),
    remainingTasks: z.array(z.string().max(256)).max(100).default([]),
    artifactReferences: z.array(z.string().max(512)).max(100).default([]),
  }).strict() }).strict(),
  z.object({ op: z.enum(['cancel', 'terminate', 'checkpoints', 'result']), agent: id }).strict(),
  z.object({ op: z.literal('cancelRun'), runId: id }).strict(),
  z.object({ op: z.literal('replay'), agent: id, receipt: z.number().int().positive() }).strict(),
  z.object({ op: z.literal('list') }).strict(),
  z.object({ op: z.enum(['suspend', 'resume', 'history']), agent: id }).strict(),
]);

const MAX_DELIVERY_ATTEMPTS = 3;
const LEASE_DURATION_MS = 120_000;

export const agentSchema = `${executionEventSchema}
CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, scope TEXT NOT NULL, parent TEXT, suspended INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS inbox(seq INTEGER PRIMARY KEY, agent TEXT NOT NULL, sender TEXT, content TEXT NOT NULL,
        due INTEGER NOT NULL, lease TEXT, expires INTEGER, result TEXT);
      CREATE TABLE IF NOT EXISTS inbox_requests(agent TEXT NOT NULL REFERENCES agents(id), request_id TEXT NOT NULL,
        seq INTEGER NOT NULL REFERENCES inbox(seq), PRIMARY KEY(agent, request_id));
      CREATE TABLE IF NOT EXISTS inbox_attempts(seq INTEGER PRIMARY KEY REFERENCES inbox(seq),
        attempts INTEGER NOT NULL, dead_at INTEGER);
      CREATE TABLE IF NOT EXISTS inbox_legacy_receipts(seq INTEGER PRIMARY KEY REFERENCES inbox(seq), receipt INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_execution (
        agent TEXT PRIMARY KEY REFERENCES agents(id), run_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'CREATED', fence INTEGER NOT NULL DEFAULT 0,
        worker_id TEXT, depth INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS agent_checkpoints (
        id TEXT PRIMARY KEY, agent TEXT NOT NULL REFERENCES agents(id), lease TEXT NOT NULL,
        fence INTEGER NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS task_checkpoints(
        seq INTEGER PRIMARY KEY REFERENCES inbox(seq), checkpoint_id TEXT NOT NULL REFERENCES agent_checkpoints(id));
      CREATE INDEX IF NOT EXISTS agent_checkpoints_agent ON agent_checkpoints(agent,created_at);
      CREATE INDEX IF NOT EXISTS agent_scope ON agents(scope,id);
      CREATE INDEX IF NOT EXISTS inbox_agent ON inbox(agent,seq);`;

// A synchronous transaction owns its connection until the inbox and activation commit together.
export function dispatchAgentCommand(file: string, tenant: string, project: string, cmd: z.infer<typeof agentCommand>, now = Date.now(), options: { database?: DatabaseSync; leaseMs?: number; maxAttempts?: number } = {}) {
  cmd = agentCommand.parse(cmd);
  const leaseMs = options.leaseMs ?? LEASE_DURATION_MS;
  const maxAttempts = options.maxAttempts ?? MAX_DELIVERY_ATTEMPTS;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 100 || leaseMs > 3_600_000 ||
      !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) throw new ValidationError('Invalid agent lease policy.');
  const db = options.database ?? new DatabaseSync(file);
  const scope = JSON.stringify([tenant, project]);
  try {
    db.exec(`PRAGMA busy_timeout=5000;
      PRAGMA foreign_keys=ON;
      BEGIN IMMEDIATE;
      ${agentSchema}`);
    // Backfill operational metadata without changing legacy identifiers or completed messages.
    db.prepare(`INSERT OR IGNORE INTO agent_execution(agent,run_id,status)
      SELECT id,id,CASE WHEN suspended=1 THEN 'PAUSED' WHEN EXISTS(SELECT 1 FROM inbox WHERE agent=agents.id AND result IS NULL) THEN 'QUEUED' ELSE 'CREATED' END FROM agents WHERE scope=?`).run(scope);
    const emit = (agent: string, type: string, causationId?: string) => {
      const record = db.prepare('SELECT run_id FROM agent_execution WHERE agent=?').get(agent)!;
      appendExecutionEvent(db, { tenantId: tenant, projectId: project, runId: String(record.run_id),
        agentId: agent, type, at: now, correlationId: String(record.run_id), causationId });
    };
    const status = (agent: string, next: AgentState) => {
      const previous = db.prepare('SELECT status FROM agent_execution WHERE agent=?').get(agent)!;
      assertAgentTransition(previous.status as AgentState, next);
      db.prepare('UPDATE agent_execution SET status=? WHERE agent=?').run(next, agent);
    };
    const requireAgent = (key: string) => {
      const row = db.prepare('SELECT a.*,e.run_id,e.status,e.depth,e.fence FROM agents a JOIN agent_execution e ON e.agent=a.id WHERE a.id=? AND a.scope=?').get(key, scope);
      if (!row) throw new ValidationError('Unknown project agent.');
      return row;
    };
    const active = (agent: ReturnType<typeof requireAgent>) => {
      if (agent.status === 'CANCELLED' || agent.status === 'TERMINATED') throw new ConflictError('Agent is terminal.');
    };
    const lease = (agent: string, token: string) => {
      const record = requireAgent(agent);
      active(record);
      const activation = db.prepare(`SELECT * FROM inbox WHERE agent=? AND lease=? AND result IS NULL AND expires>?`).get(agent, token, now);
      if (record.suspended || !activation) throw new ConflictError('Activation expired or revoked.');
      return { record, activation };
    };
    const send = (to: string, from: string | null, message: string, due: number) =>
      Number(db.prepare('INSERT INTO inbox(agent,sender,content,due) VALUES(?,?,?,?)').run(to, from, message, due).lastInsertRowid);
    let response: unknown;
    if (cmd.op === 'create') {
      const parent = cmd.parent ?? cmd.fork;
      const ancestor = parent ? requireAgent(parent) : undefined;
      if (ancestor) active(ancestor);
      if (Number(ancestor?.depth ?? -1) >= 8) throw new ValidationError('Maximum delegation depth reached.');
      const count = db.prepare('SELECT count(*) AS n FROM agents WHERE scope=?').get(scope)!;
      if (Number(count.n) >= 1000) throw new ValidationError('Project agent limit reached.');
      const agent = randomUUID();
      db.prepare('INSERT INTO agents(id,scope,parent) VALUES(?,?,?)').run(agent, scope, parent ?? null);
      const runId = String(ancestor?.run_id ?? cmd.runId ?? agent);
      if (ancestor && cmd.runId && cmd.runId !== ancestor.run_id) throw new ValidationError('Child agents must use their parent run.');
      db.prepare('INSERT INTO agent_execution(agent,run_id,depth) VALUES(?,?,?)').run(agent, runId, Number(ancestor?.depth ?? -1) + 1);
      emit(agent, 'agent.created');
      if (cmd.fork) {
        requireAgent(cmd.fork);
        db.prepare(`INSERT INTO inbox(agent,sender,content,due,result)
          SELECT ?,sender,content,due,result FROM inbox WHERE agent=? AND result IS NOT NULL ORDER BY seq`).run(agent, cmd.fork);
      }
      response = { agent };
    } else if (cmd.op === 'send') {
      const recipient = requireAgent(cmd.to);
      active(recipient);
      if (cmd.from) active(requireAgent(cmd.from));
      const existing = cmd.requestId && db.prepare(`SELECT i.seq,i.sender,i.content,i.due
        FROM inbox_requests r JOIN inbox i ON i.seq=r.seq WHERE r.agent=? AND r.request_id=?`).get(cmd.to, cmd.requestId);
      if (existing) {
        if (existing.sender !== (cmd.from ?? null) || existing.content !== cmd.content ||
            (cmd.due !== undefined && existing.due !== cmd.due)) throw new ConflictError('Request ID already used for a different message.');
        response = { receipt: existing.seq };
      } else {
        const receipt = send(cmd.to, cmd.from ?? null, cmd.content, cmd.due ?? now);
        if (cmd.requestId) db.prepare('INSERT INTO inbox_requests(agent,request_id,seq) VALUES(?,?,?)').run(cmd.to, cmd.requestId, receipt);
        if (!recipient.suspended && recipient.status !== 'RUNNING') status(cmd.to, 'QUEUED');
        emit(cmd.to, 'task.queued', cmd.requestId);
        response = { receipt };
      }
    } else if (cmd.op === 'claim') {
      if (cmd.agent) requireAgent(cmd.agent);
      const exhausted = db.prepare(`SELECT i.agent,i.seq FROM inbox_attempts x JOIN inbox i ON i.seq=x.seq JOIN agents a ON a.id=i.agent
        WHERE a.scope=? AND x.attempts>=? AND x.dead_at IS NULL AND i.result IS NULL AND i.expires<=?`).all(scope, maxAttempts, now);
      for (const message of exhausted) {
        const agent = requireAgent(String(message.agent));
        if (!agent.suspended && !['CANCELLED','TERMINATED'].includes(String(agent.status))) status(String(message.agent), 'FAILED');
        emit(String(message.agent), 'task.dead_lettered', String(message.seq));
      }
      db.prepare(`UPDATE inbox_attempts SET dead_at=? WHERE attempts>=? AND dead_at IS NULL
        AND seq IN (SELECT i.seq FROM inbox i JOIN agents a ON a.id=i.agent
          WHERE a.scope=? AND i.result IS NULL AND i.expires<=?)`).run(now, maxAttempts, scope, now);
      const limitsTable = db.prepare("SELECT name FROM sqlite_master WHERE name='team_scheduler_limits'").get();
      if (limitsTable) {
        const limits = db.prepare('SELECT global_worker_limit,tenant_worker_limit FROM team_scheduler_limits').get()!;
        const running = db.prepare(`SELECT count(*) AS total,count(*) FILTER(WHERE tenant_id=?) AS tenant FROM (
          SELECT tenant_id FROM team_attempts WHERE status='running'
          UNION ALL SELECT tenant_id FROM team_integrations WHERE status='running'
          UNION ALL SELECT json_extract(a.scope,'$[0]') AS tenant_id FROM inbox i JOIN agents a ON a.id=i.agent
            WHERE i.result IS NULL AND i.expires>?)`).get(tenant, now)!;
        if (Number(running.total) >= Number(limits.global_worker_limit) || Number(running.tenant) >= Number(limits.tenant_worker_limit)) {
          db.exec('COMMIT');
          return { activation: null };
        }
      }
      const row = db.prepare(`SELECT i.seq,i.agent,i.sender,i.content FROM inbox i JOIN agents a ON a.id=i.agent JOIN agent_execution e ON e.agent=a.id
        WHERE a.scope=? AND (? IS NULL OR a.id=?) AND a.suspended=0 AND e.status NOT IN ('CANCELLED','TERMINATED')
        AND NOT EXISTS (SELECT 1 FROM inbox_attempts attempts WHERE attempts.seq=i.seq AND attempts.dead_at IS NOT NULL)
        AND i.result IS NULL AND i.due<=?
        AND NOT EXISTS (SELECT 1 FROM inbox busy WHERE busy.agent=a.id AND busy.result IS NULL AND busy.expires>?)
        ORDER BY i.due,i.seq LIMIT 1`).get(scope, cmd.agent ?? null, cmd.agent ?? null, now, now);
      if (row) {
        const lease = randomUUID();
        const expires = now + leaseMs;
        db.prepare('UPDATE inbox SET lease=?,expires=? WHERE seq=?').run(lease, expires, row.seq);
        db.prepare(`INSERT INTO inbox_attempts(seq,attempts) VALUES(?,1)
          ON CONFLICT(seq) DO UPDATE SET attempts=attempts+1`).run(row.seq!);
        db.prepare(`UPDATE agent_execution SET fence=fence+1,worker_id=? WHERE agent=?`).run(cmd.workerId ?? null, row.agent!);
        status(String(row.agent), 'RUNNING');
        const execution = db.prepare('SELECT fence,run_id FROM agent_execution WHERE agent=?').get(row.agent!)!;
        const attempt = db.prepare('SELECT attempts FROM inbox_attempts WHERE seq=?').get(row.seq!)!;
        emit(String(row.agent), 'task.started', String(row.seq));
        const checkpoint = db.prepare(`SELECT c.id,c.state FROM task_checkpoints t JOIN agent_checkpoints c ON c.id=t.checkpoint_id
          WHERE t.seq=? AND c.agent=?`).get(row.seq!, row.agent!);
        response = { activation: { ...row, ...(checkpoint ? { checkpoint: { id: checkpoint.id, state: JSON.parse(String(checkpoint.state)) } } : {}), lease, expires, fencingToken: execution.fence, runId: execution.run_id, attempt: attempt.attempts, workerId: cmd.workerId ?? null } };
      } else response = { activation: null };
    } else if (cmd.op === 'list') {
      response = { agents: db.prepare(`SELECT a.id,a.parent,a.suspended,e.run_id AS runId,e.status,e.fence AS fencingToken
        FROM agents a JOIN agent_execution e ON e.agent=a.id WHERE a.scope=? ORDER BY a.rowid`).all(scope) };
    } else if (cmd.op === 'cancelRun') {
      const agents = db.prepare('SELECT a.id FROM agents a JOIN agent_execution e ON e.agent=a.id WHERE a.scope=? AND e.run_id=?').all(scope, cmd.runId);
      if (!agents.length) throw new ValidationError('Unknown project run.');
      for (const agent of agents) {
        if (['CANCELLED', 'TERMINATED'].includes(String(requireAgent(String(agent.id)).status))) continue;
        status(String(agent.id), 'CANCELLED');
        db.prepare('UPDATE agents SET suspended=1 WHERE id=?').run(agent.id!);
        db.prepare('UPDATE inbox SET expires=NULL,lease=NULL WHERE agent=? AND result IS NULL').run(agent.id!);
        emit(String(agent.id), 'agent.cancelled');
      }
      response = { cancelled: true };
    } else {
      const agent = requireAgent(cmd.agent);
      if (cmd.op === 'complete') {
        const existing = db.prepare('SELECT result FROM inbox WHERE agent=? AND lease=? AND result IS NOT NULL').get(cmd.agent, cmd.lease);
        if (existing) {
          if (existing.result !== cmd.content) throw new ConflictError('Lease already completed with a different result.');
          db.exec('COMMIT');
          return { completed: true };
        }
        const current = lease(cmd.agent, cmd.lease);
        const delivered = db.prepare('UPDATE inbox SET result=? WHERE agent=? AND lease=? AND result IS NULL AND expires>?')
          .run(cmd.content, cmd.agent, cmd.lease, now);
        if (!delivered.changes) throw new ConflictError('Activation expired or already completed.');
        if (typeof agent.parent === 'string') {
          const parent = requireAgent(agent.parent);
          if (parent.status !== 'CANCELLED' && parent.status !== 'TERMINATED') {
            send(agent.parent, cmd.agent, cmd.content, now);
            if (!parent.suspended && parent.status !== 'RUNNING') status(agent.parent, 'QUEUED');
          }
        }
        const pending = db.prepare('SELECT seq FROM inbox WHERE agent=? AND result IS NULL LIMIT 1').get(cmd.agent);
        status(cmd.agent, pending ? 'QUEUED' : 'COMPLETED');
        emit(cmd.agent, 'task.completed', String(current.activation.seq));
        response = { completed: true };
      } else if (cmd.op === 'fail') {
        const current = lease(cmd.agent, cmd.lease);
        const attempt = db.prepare('SELECT attempts FROM inbox_attempts WHERE seq=?').get(current.activation.seq!)!;
        const exhausted = Number(attempt.attempts) >= maxAttempts;
        db.prepare('UPDATE inbox SET expires=?,due=? WHERE seq=?')
          .run(now, now + Math.min(60_000, 1000 * 2 ** Number(attempt.attempts)), current.activation.seq!);
        if (exhausted) db.prepare('UPDATE inbox_attempts SET dead_at=? WHERE seq=?').run(now, current.activation.seq!);
        status(cmd.agent, exhausted ? 'FAILED' : 'WAITING');
        emit(cmd.agent, 'task.failed', String(current.activation.seq));
        response = { retryable: !exhausted };
      } else if (cmd.op === 'heartbeat') {
        const current = lease(cmd.agent, cmd.lease);
        const expires = now + leaseMs;
        db.prepare('UPDATE inbox SET expires=? WHERE seq=?').run(expires, current.activation.seq!);
        response = { expires, fencingToken: current.record.fence };
      } else if (cmd.op === 'checkpoint') {
        const current = lease(cmd.agent, cmd.lease);
        const checkpointId = randomUUID();
        db.prepare('INSERT INTO agent_checkpoints(id,agent,lease,fence,state,created_at) VALUES(?,?,?,?,?,?)')
          .run(checkpointId, cmd.agent, cmd.lease, current.record.fence!, JSON.stringify(cmd.state), now);
        db.prepare(`INSERT INTO task_checkpoints(seq,checkpoint_id) VALUES(?,?)
          ON CONFLICT(seq) DO UPDATE SET checkpoint_id=excluded.checkpoint_id`).run(current.activation.seq!, checkpointId);
        emit(cmd.agent, 'checkpoint.created', checkpointId);
        response = { checkpointId };
      } else if (cmd.op === 'checkpoints') {
        response = { checkpoints: db.prepare('SELECT id,state,created_at AS createdAt,fence AS fencingToken FROM agent_checkpoints WHERE agent=? ORDER BY created_at DESC,rowid DESC LIMIT 100')
          .all(cmd.agent).map(row => ({ ...row, state: JSON.parse(String(row.state)) })) };
      } else if (cmd.op === 'result') {
        response = { results: db.prepare('SELECT seq,result FROM inbox WHERE agent=? AND result IS NOT NULL ORDER BY seq DESC LIMIT 100').all(cmd.agent) };
      } else if (cmd.op === 'cancel' || cmd.op === 'terminate') {
        const descendants = db.prepare(`WITH RECURSIVE tree(id) AS (SELECT id FROM agents WHERE id=? AND scope=?
          UNION SELECT a.id FROM agents a JOIN tree ON a.parent=tree.id WHERE a.scope=?) SELECT id FROM tree`).all(cmd.agent, scope, scope);
        for (const row of descendants) {
          if (['CANCELLED', 'TERMINATED'].includes(String(requireAgent(String(row.id)).status))) continue;
          status(String(row.id), cmd.op === 'cancel' ? 'CANCELLED' : 'TERMINATED');
          db.prepare('UPDATE agents SET suspended=1 WHERE id=?').run(row.id!);
          db.prepare('UPDATE inbox SET expires=NULL,lease=NULL WHERE agent=? AND result IS NULL').run(row.id!);
          emit(String(row.id), cmd.op === 'cancel' ? 'agent.cancelled' : 'agent.terminated');
        }
        response = { cancelled: true };
      } else if (cmd.op === 'replay') {
        active(agent);
        const changes = db.prepare(`UPDATE inbox_attempts SET attempts=0,dead_at=NULL WHERE seq=? AND dead_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM inbox WHERE seq=inbox_attempts.seq AND agent=? AND result IS NULL)`).run(cmd.receipt, cmd.agent);
        if (!changes.changes) throw new ConflictError('Message is not in this agent dead-letter queue.');
        db.prepare('UPDATE inbox SET due=?,lease=NULL,expires=NULL WHERE seq=?').run(now, cmd.receipt);
        if (!agent.suspended) status(cmd.agent, 'QUEUED');
        emit(cmd.agent, 'task.replayed', String(cmd.receipt));
        response = { receipt: cmd.receipt };
      } else if (cmd.op === 'history') {
        response = { history: db.prepare('SELECT i.seq,i.sender,i.content,i.result,i.due,COALESCE(a.attempts,0) AS attempts,a.dead_at AS deadAt,l.receipt AS legacyReceipt FROM inbox i LEFT JOIN inbox_attempts a ON a.seq=i.seq LEFT JOIN inbox_legacy_receipts l ON l.seq=i.seq WHERE i.agent=? ORDER BY i.seq').all(cmd.agent) };
      } else {
        active(agent);
        const suspended = cmd.op === 'suspend';
        status(cmd.agent, suspended ? 'PAUSED' : 'QUEUED');
        emit(cmd.agent, suspended ? 'agent.paused' : 'agent.resumed');
        db.prepare('UPDATE agents SET suspended=? WHERE id=?').run(Number(suspended), cmd.agent);
        if (suspended) {
          // Operator suspension revokes active leases without charging delivery failures.
          db.prepare(`UPDATE inbox_attempts SET attempts=attempts-1 WHERE seq IN
            (SELECT seq FROM inbox WHERE agent=? AND result IS NULL AND expires>?)`).run(cmd.agent, now);
          db.prepare('UPDATE inbox SET lease=NULL,expires=NULL WHERE agent=? AND result IS NULL AND expires>?').run(cmd.agent, now);
        }
        response = { suspended };
      }
    }
    db.exec('COMMIT');
    return response;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally { if (!options.database) db.close(); }
}
