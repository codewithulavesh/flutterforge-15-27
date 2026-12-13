import { existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ConflictError } from '../kernel/errors.js';

/** Offline-compatible, additive import. Keep the original database as the rollback copy. */
export function importLegacyControlPlane(target: DatabaseSync, sourceFile: string) {
  if (!existsSync(sourceFile)) return;
  target.exec(`CREATE TABLE IF NOT EXISTS execution_imports(source TEXT PRIMARY KEY, imported_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS inbox_legacy_receipts(seq INTEGER PRIMARY KEY REFERENCES inbox(seq), receipt INTEGER NOT NULL);`);
  const sourceName = path.resolve(sourceFile);
  if (target.prepare('SELECT source FROM execution_imports WHERE source=?').get(sourceName)) return;
  const source = new DatabaseSync(sourceFile, { readOnly: true });
  source.exec('BEGIN');
  target.exec('BEGIN IMMEDIATE');
  try {
    if (target.prepare('SELECT source FROM execution_imports WHERE source=?').get(sourceName)) {
      target.exec('COMMIT');
      return;
    }
    const tables = new Set(source.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => String(row.name)));
    if (!tables.has('agents') || !tables.has('inbox')) throw new ConflictError('Legacy ACP database has an unsupported schema.');
    for (const row of source.prepare('SELECT * FROM agents').all()) {
      if (target.prepare('SELECT id FROM agents WHERE id=?').get(row.id!)) throw new ConflictError('Legacy ACP agent conflicts with execution storage.');
      target.prepare('INSERT INTO agents(id,scope,parent,suspended) VALUES(?,?,?,?)').run(row.id!, row.scope!, row.parent!, row.suspended!);
      const metadata = tables.has('agent_execution') ? source.prepare('SELECT * FROM agent_execution WHERE agent=?').get(row.id!) : undefined;
      target.prepare('INSERT INTO agent_execution(agent,run_id,status,fence,worker_id,depth) VALUES(?,?,?,?,?,?)')
        .run(row.id!, metadata?.run_id ?? row.id!, ['CANCELLED', 'TERMINATED'].includes(String(metadata?.status)) ? metadata!.status! : row.suspended ? 'PAUSED' : 'QUEUED',
          metadata?.fence ?? 0, metadata?.worker_id ?? null, metadata?.depth ?? 0);
    }
    const receipts = new Map<number, number>();
    for (const row of source.prepare('SELECT * FROM inbox ORDER BY seq').all()) {
      // Revoke in-flight leases on import. Old workers must never publish into the new coordinator.
      const result = target.prepare('INSERT INTO inbox(agent,sender,content,due,result) VALUES(?,?,?,?,?)')
        .run(row.agent!, row.sender!, row.content!, row.due!, row.result!);
      const seq = Number(result.lastInsertRowid);
      receipts.set(Number(row.seq), seq);
      target.prepare('INSERT INTO inbox_legacy_receipts(seq,receipt) VALUES(?,?)').run(seq, row.seq!);
    }
    if (tables.has('inbox_requests')) {
      for (const row of source.prepare('SELECT * FROM inbox_requests').all()) {
        target.prepare('INSERT INTO inbox_requests(agent,request_id,seq) VALUES(?,?,?)').run(row.agent!, row.request_id!, receipts.get(Number(row.seq))!);
      }
    }
    if (tables.has('inbox_attempts')) {
      for (const row of source.prepare('SELECT * FROM inbox_attempts').all()) {
        target.prepare('INSERT INTO inbox_attempts(seq,attempts,dead_at) VALUES(?,?,?)').run(receipts.get(Number(row.seq))!, row.attempts!, row.dead_at!);
      }
    }
    if (tables.has('agent_checkpoints')) {
      for (const row of source.prepare('SELECT * FROM agent_checkpoints').all()) {
        target.prepare('INSERT INTO agent_checkpoints(id,agent,lease,fence,state,created_at) VALUES(?,?,?,?,?,?)')
          .run(row.id!, row.agent!, row.lease!, row.fence!, row.state!, row.created_at!);
      }
    }
    if (tables.has('task_checkpoints')) {
      for (const row of source.prepare('SELECT seq,checkpoint_id FROM task_checkpoints').all()) {
        target.prepare('INSERT INTO task_checkpoints(seq,checkpoint_id) VALUES(?,?)')
          .run(receipts.get(Number(row.seq))!, row.checkpoint_id!);
      }
    }
    target.prepare('INSERT INTO execution_imports(source,imported_at) VALUES(?,?)').run(sourceName, Date.now());
    target.exec('COMMIT');
  } catch (error) {
    if (target.isTransaction) target.exec('ROLLBACK');
    throw error;
  } finally {
    source.exec('ROLLBACK');
    source.close();
  }
}
