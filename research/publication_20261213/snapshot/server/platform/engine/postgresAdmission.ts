import pg from 'pg';
import type { AdmissionLimits } from './admission.js';
import { ConflictError, PlatformError, ValidationError } from '../kernel/errors.js';

/** Coordinates project ownership across LangGraph processes using PostgreSQL's clock. */
export class PostgresEngineAdmission {
  private readonly pool;
  constructor(url: string, private readonly limits: AdmissionLimits) {
    if (!url || !/^postgres(?:ql)?:\/\//.test(url)) throw new ValidationError('Configure FLUTTERFORGE_PLATFORM_DB_PG_URL for PostgreSQL admission.');
    if (![limits.global, limits.perTenant, limits.leaseMs].every(Number.isSafeInteger) ||
      limits.perTenant < 1 || limits.global < limits.perTenant || limits.leaseMs < 100) throw new ValidationError('Invalid engine admission limits.');
    this.pool = new pg.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
    this.pool.on('error', () => { console.error('PostgreSQL admission connection lost.'); });
  }
  async acquire(resourceId: string, tenantId: string, lease: string) {
    const client = await this.pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // Serialize the capacity decision across all tenants. Renewals and releases remain independent.
      await client.query("SELECT pg_advisory_xact_lock(1179013966, 1)");
      const counts = await client.query(`SELECT count(*)::integer AS total,
        (count(*) FILTER (WHERE tenant_id=$1))::integer AS tenant,
        bool_or(resource_id=$2) AS occupied FROM engineer_admission WHERE expires_at>clock_timestamp()`, [tenantId, resourceId]);
      const { total, tenant, occupied } = counts.rows[0];
      if (occupied) throw new ConflictError('A project operation is already active.');
      if (total >= this.limits.global || tenant >= this.limits.perTenant) throw new PlatformError({
        code: 'ENGINE_CAPACITY_EXCEEDED', statusCode: 429, retryable: true,
        message: 'Engine capacity is currently in use.', details: { retryAfterMs: 1000 },
      });
      const inserted = await client.query(`INSERT INTO engineer_admission(resource_id,tenant_id,lease,expires_at)
        VALUES($1,$2,$3,clock_timestamp()+$4::bigint * interval '1 millisecond')
        ON CONFLICT(resource_id) DO UPDATE SET lease=excluded.lease, expires_at=excluded.expires_at
        WHERE engineer_admission.tenant_id=excluded.tenant_id AND engineer_admission.expires_at<=clock_timestamp()`,
      [resourceId, tenantId, lease, this.limits.leaseMs]);
      if (!inserted.rowCount) throw new ConflictError('Project lease is unavailable.');
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
      throw error;
    } finally { client.release(discard); }
  }
  async renew(resourceId: string, lease: string) {
    const result = await this.pool.query(`UPDATE engineer_admission SET expires_at=clock_timestamp()+$3::bigint * interval '1 millisecond'
      WHERE resource_id=$1 AND lease=$2 AND expires_at>clock_timestamp()`, [resourceId, lease, this.limits.leaseMs]);
    return result.rowCount === 1;
  }
  async release(resourceId: string, lease: string) {
    await this.pool.query('DELETE FROM engineer_admission WHERE resource_id=$1 AND lease=$2', [resourceId, lease]);
  }
  async close() { await this.pool.end(); }
}
