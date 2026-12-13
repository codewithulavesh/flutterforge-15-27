import type { Database } from '../storage/database.js';
import { ConflictError, PlatformError, ValidationError } from '../kernel/errors.js';

export interface AdmissionLimits { global: number; perTenant: number; leaseMs: number }
export function admissionLimits(env: NodeJS.ProcessEnv = process.env): AdmissionLimits {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] === undefined ? fallback : Number(env[name]);
    if (!Number.isInteger(value) || value < min || value > max) throw new ValidationError(`${name} must be an integer from ${min} to ${max}.`);
    return value;
  };
  const global = integer('FLUTTERFORGE_ENGINE_CONCURRENCY', 4, 1, 64);
  return { global, perTenant: Math.min(global, integer('FLUTTERFORGE_ENGINE_TENANT_CONCURRENCY', 2, 1, 64)), leaseMs: 120000 };
}

/** Atomic SQLite admission. All runtime processes must use the same control DB.
 * A single conditional UPDATE counts and claims under SQLite's writer lock;
 * separate count-then-insert transactions could over-admit concurrent callers.
 */
export class EngineAdmission {
  constructor(private readonly db: Database, private readonly limits: AdmissionLimits, private readonly now = Date.now) {
    if (!Number.isInteger(limits.global) || !Number.isInteger(limits.perTenant) || limits.global < 1 || limits.perTenant < 1 ||
        limits.perTenant > limits.global || !Number.isInteger(limits.leaseMs) || limits.leaseMs < 100) throw new ValidationError('Invalid engine admission limits.');
    db.exec(`CREATE TABLE IF NOT EXISTS engineer_admission (
      resource_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, lease TEXT, expires INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS engineer_admission_active ON engineer_admission(expires, tenant_id);`);
  }
  async acquire(resourceId: string, tenantId: string, lease: string): Promise<void> {
    await this.db.run('INSERT OR IGNORE INTO engineer_admission(resource_id,tenant_id) VALUES(?,?)', resourceId, tenantId);
    const at = this.now();
    const result = await this.db.run(`UPDATE engineer_admission SET lease=?, expires=?
      WHERE resource_id=? AND tenant_id=? AND (lease IS NULL OR expires<=?)
      AND (SELECT COUNT(*) FROM engineer_admission WHERE lease IS NOT NULL AND expires>?) < ?
      AND (SELECT COUNT(*) FROM engineer_admission WHERE tenant_id=? AND lease IS NOT NULL AND expires>?) < ?`,
    lease, at + this.limits.leaseMs, resourceId, tenantId, at, at, this.limits.global, tenantId, at, this.limits.perTenant);
    if (result.changes) return;
    const existing = await this.db.get<{ lease: string | null; expires: number }>('SELECT lease,expires FROM engineer_admission WHERE resource_id=?', resourceId);
    if (existing?.lease && existing.expires > at) throw new ConflictError('A project operation is already active.');
    throw new PlatformError({ code: 'ENGINE_CAPACITY_EXCEEDED', statusCode: 429, retryable: true,
      message: 'Engine capacity is currently in use. Retry after an active operation finishes.', details: { retryAfterMs: 1000 } });
  }
  async renew(resourceId: string, lease: string): Promise<boolean> {
    const at = this.now();
    const result = await this.db.run('UPDATE engineer_admission SET expires=? WHERE resource_id=? AND lease=? AND expires>?', at + this.limits.leaseMs, resourceId, lease, at);
    return result.changes === 1;
  }
  async release(resourceId: string, lease: string): Promise<void> {
    await this.db.run('UPDATE engineer_admission SET lease=NULL,expires=0 WHERE resource_id=? AND lease=?', resourceId, lease);
  }
}
