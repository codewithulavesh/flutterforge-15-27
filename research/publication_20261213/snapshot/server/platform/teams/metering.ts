import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { systemClock, type Clock } from '../kernel/clock.js';
import { ConflictError, NotFoundError, PlatformError, ValidationError } from '../kernel/errors.js';
import type { ProviderPrice } from '../metering/usage.js';

const BILLING_WINDOW_MS = 30 * 86_400_000;
const MAX_NUMBER = 1_000_000_000_000;
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS team_meter_runs (
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    budget_micros INTEGER NOT NULL CHECK (budget_micros > 0),
    opened_at INTEGER NOT NULL,
    closed_at INTEGER,
    PRIMARY KEY (tenant_id, run_id)
  );
  CREATE TABLE IF NOT EXISTS team_meter_attempts (
    tenant_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    attempt_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    price_json TEXT NOT NULL,
    max_prompt INTEGER NOT NULL,
    max_completion INTEGER NOT NULL,
    reserved_micros INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('reserved', 'started', 'unresolved', 'settled', 'released')),
    usage_json TEXT,
    receipt_id TEXT,
    actual_micros INTEGER,
    settled_at INTEGER,
    PRIMARY KEY (tenant_id, run_id, attempt_id),
    FOREIGN KEY (tenant_id, run_id) REFERENCES team_meter_runs (tenant_id, run_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS team_meter_receipt
    ON team_meter_attempts (tenant_id, provider, receipt_id) WHERE receipt_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS team_meter_settled
    ON team_meter_attempts (tenant_id, settled_at) WHERE settled_at IS NOT NULL;
`;

export interface TeamModelPrice extends ProviderPrice {
  readonly version: string;
}

/** Provider and model are both required because the same model can cost different amounts across providers. */
export type TeamPriceCatalog = Readonly<Record<string, TeamModelPrice>>;

export function parseTeamPriceCatalog(raw: string | undefined): TeamPriceCatalog {
  if (!raw?.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('Expected a price catalog object.');
    return Object.fromEntries(Object.entries(parsed).map(([key, price]) => {
      if (!/^[a-z0-9][a-z0-9._-]{0,63}:[^\s:][^\s]{0,190}$/u.test(key) || !price || typeof price !== 'object') {
        throw new TypeError('Expected provider:model keys with priced entries.');
      }
      return [key, normalizePrice(price as TeamModelPrice)];
    }));
  } catch (cause) {
    throw new PlatformError({
      code: 'TEAM_PRICE_CATALOG_INVALID',
      message: 'The team model price catalog is invalid.',
      statusCode: 503,
      cause,
    });
  }
}

interface TeamMeteringOptions {
  file: string;
  prices: TeamPriceCatalog;
  clock?: Clock;
}

export interface TeamRunReservation {
  tenantId: string;
  runId: string;
  budgetMicros: number;
  /** Rolling 30-day spend plus the outstanding liability, when supplied by the operator. */
  tenantBudgetMicros?: number;
}

export interface TeamAttemptReservation {
  tenantId: string;
  runId: string;
  attemptId: string;
  provider: string;
  model: string;
  maxPromptTokens: number;
  maxCompletionTokens: number;
}

export interface TeamAttemptUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  providerReceiptId?: string;
}

export type TeamAttemptReconciliation = Pick<TeamAttemptReservation, 'tenantId' | 'runId' | 'attemptId'> & (
  | { outcome: 'used'; usage: TeamAttemptUsage }
  | { outcome: 'unused' | 'unknown'; usage?: never }
);

type AttemptState = 'reserved' | 'started' | 'unresolved' | 'settled' | 'released';

export interface TeamAttemptMetering {
  attemptId: string;
  provider: string;
  model: string;
  priceVersion: string;
  state: AttemptState;
  reservedMicros: number;
  actualMicros: number | null;
}

export interface TeamRunMetering {
  tenantId: string;
  runId: string;
  budgetMicros: number;
  committedMicros: number;
  reservedMicros: number;
  unresolvedMicros: number;
  availableMicros: number;
  overBudget: boolean;
  openedAt: number;
  closedAt: number | null;
  attempts: TeamAttemptMetering[];
}

type TeamRunReference = Pick<TeamRunMetering, 'tenantId' | 'runId' | 'openedAt' | 'closedAt'>;
type RecoveryCursor = Pick<TeamRunReference, 'tenantId' | 'runId' | 'openedAt'>;

interface RunRow {
  tenant_id: string;
  run_id: string;
  budget_micros: number;
  opened_at: number;
  closed_at: number | null;
}

interface AttemptRow {
  attempt_id: string;
  provider: string;
  model: string;
  price_json: string;
  max_prompt: number;
  max_completion: number;
  reserved_micros: number;
  state: AttemptState;
  usage_json: string | null;
  actual_micros: number | null;
}

function integer(value: number, field: string, minimum = 0): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > MAX_NUMBER) {
    throw new ValidationError(`${field} must be a whole number between ${minimum} and ${MAX_NUMBER}.`, { field }, 'TEAM_METER_INVALID');
  }
  return value;
}

function identifier(value: string, field: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256 || /[\p{Cc}\p{Cf}\s]/u.test(value)) {
    throw new ValidationError(`${field} must be a bounded identifier.`, { field }, 'TEAM_METER_INVALID');
  }
  return value;
}

function normalizePrice(price: TeamModelPrice): TeamModelPrice {
  return {
    version: identifier(price.version, 'priceVersion'),
    promptMicrosPer1k: integer(price.promptMicrosPer1k, 'promptMicrosPer1k'),
    completionMicrosPer1k: integer(price.completionMicrosPer1k, 'completionMicrosPer1k'),
    cachedMicrosPer1k: integer(price.cachedMicrosPer1k ?? price.promptMicrosPer1k, 'cachedMicrosPer1k'),
  };
}

function costMicros(price: TeamModelPrice, prompt: number, completion: number, cached: number, reserve = false): number {
  const promptRate = price.promptMicrosPer1k;
  const cachedRate = price.cachedMicrosPer1k ?? promptRate;
  const numerator = reserve
    ? BigInt(prompt) * BigInt(Math.max(promptRate, cachedRate)) + BigInt(completion) * BigInt(price.completionMicrosPer1k)
    : BigInt(prompt - cached) * BigInt(promptRate) + BigInt(cached) * BigInt(cachedRate) + BigInt(completion) * BigInt(price.completionMicrosPer1k);
  return integer(Number((numerator + (reserve ? 999n : 500n)) / 1000n), 'costMicros');
}

function presentAttempt(row: AttemptRow): TeamAttemptMetering {
  return {
    attemptId: row.attempt_id,
    provider: row.provider,
    model: row.model,
    priceVersion: (JSON.parse(row.price_json) as TeamModelPrice).version,
    state: row.state,
    reservedMicros: row.reserved_micros,
    actualMicros: row.actual_micros,
  };
}

function budgetExceeded(scope: 'run' | 'tenant', requiredMicros: number, availableMicros: number): PlatformError {
  return new PlatformError({
    code: 'TEAM_BUDGET_EXCEEDED',
    statusCode: 402,
    message: `The ${scope} budget has insufficient funds for the reservation.`,
    details: { scope, requiredMicros, availableMicros },
  });
}

/**
 * Team provider-cost ledger, in micro-USD. The dedicated SQLite connection runs
 * short write transactions synchronously so no request yields while a write lock
 * is held. Every process must open the same file on the platform host.
 */
export class TeamMetering {
  private readonly db: DatabaseSync;
  private readonly prices: Map<string, TeamModelPrice>;
  private readonly clock: Clock;

  constructor(options: TeamMeteringOptions) {
    this.prices = new Map(Object.entries(options.prices).map(([key, price]) => [key, normalizePrice(price)]));
    this.clock = options.clock ?? systemClock;
    if (options.file !== ':memory:') mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(options.file);
    try {
      this.db.exec('PRAGMA busy_timeout = 1000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON');
      this.db.exec(SCHEMA);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  hasPrice(provider: string, model: string): boolean {
    return this.prices.has(`${provider}:${model}`);
  }

  reserveRun(input: TeamRunReservation): TeamRunMetering {
    const { tenantId, runId, budgetMicros, tenantBudgetMicros } = input;
    identifier(tenantId, 'tenantId');
    identifier(runId, 'runId');
    integer(budgetMicros, 'budgetMicros', 1);
    if (tenantBudgetMicros !== undefined) integer(tenantBudgetMicros, 'tenantBudgetMicros');
    return this.transaction(() => {
      const existing = this.getRun(tenantId, runId);
      if (existing) {
        if (existing.budget_micros !== budgetMicros) {
          throw new ConflictError('This run ID already has a different budget.', 'TEAM_METER_IDEMPOTENCY_CONFLICT');
        }
        return this.readStatus(existing);
      }
      const now = this.clock.now();
      if (tenantBudgetMicros !== undefined) {
        const committed = this.tenantCommittedMicros(tenantId, now - BILLING_WINDOW_MS);
        const available = Math.max(0, tenantBudgetMicros - committed);
        if (budgetMicros > available) throw budgetExceeded('tenant', budgetMicros, available);
      }
      this.db.prepare('INSERT INTO team_meter_runs (tenant_id, run_id, budget_micros, opened_at) VALUES (?, ?, ?, ?)')
        .run(tenantId, runId, budgetMicros, now);
      return this.readStatus(this.requireRun(tenantId, runId));
    });
  }

  reserveAttempt(input: TeamAttemptReservation): TeamAttemptMetering {
    const { tenantId, runId, attemptId, provider, model, maxPromptTokens, maxCompletionTokens } = input;
    identifier(attemptId, 'attemptId');
    identifier(provider, 'provider');
    identifier(model, 'model');
    integer(maxPromptTokens, 'maxPromptTokens', 1);
    integer(maxCompletionTokens, 'maxCompletionTokens', 1);
    return this.transaction(() => {
      const run = this.requireRun(tenantId, runId);
      const existing = this.getAttempt(tenantId, runId, attemptId);
      if (existing) {
        if (existing.provider !== provider || existing.model !== model || existing.max_prompt !== maxPromptTokens || existing.max_completion !== maxCompletionTokens) {
          throw new ConflictError('This attempt ID already has different reservation limits.', 'TEAM_METER_IDEMPOTENCY_CONFLICT');
        }
        return presentAttempt(existing);
      }
      if (run.closed_at !== null) throw new ConflictError('The run budget is closed.', 'TEAM_BUDGET_CLOSED');
      const price = this.prices.get(`${provider}:${model}`);
      if (!price) {
        throw new PlatformError({
          code: 'TEAM_MODEL_PRICE_UNKNOWN',
          statusCode: 503,
          message: 'No contracted price is configured for this team model.',
          expose: true,
        });
      }
      const reserve = costMicros(price, maxPromptTokens, maxCompletionTokens, 0, true);
      const current = this.readStatus(run);
      if (current.overBudget || reserve > current.availableMicros) throw budgetExceeded('run', reserve, current.availableMicros);
      this.db.prepare(`INSERT INTO team_meter_attempts (
        tenant_id, run_id, attempt_id, provider, model, price_json, max_prompt, max_completion, reserved_micros, state
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved')`)
        .run(tenantId, runId, attemptId, provider, model, JSON.stringify(price), maxPromptTokens, maxCompletionTokens, reserve);
      return presentAttempt(this.requireAttempt(tenantId, runId, attemptId));
    });
  }

  /** A provider request may be sent only by the caller that receives true. */
  startAttempt(tenantId: string, runId: string, attemptId: string): boolean {
    return this.transaction(() => {
      const run = this.requireRun(tenantId, runId);
      const attempt = this.requireAttempt(tenantId, runId, attemptId);
      if (run.closed_at !== null || attempt.state !== 'reserved') return false;
      if (this.readStatus(run).overBudget) throw budgetExceeded('run', attempt.reserved_micros, 0);
      this.db.prepare(`UPDATE team_meter_attempts SET state = 'started'
        WHERE tenant_id = ? AND run_id = ? AND attempt_id = ?`).run(tenantId, runId, attemptId);
      return true;
    });
  }

  reconcileAttempt(input: TeamAttemptReconciliation): TeamAttemptMetering {
    const { tenantId, runId, attemptId, outcome } = input;
    return this.transaction(() => {
      const row = this.requireAttempt(tenantId, runId, attemptId);
      if (outcome === 'unknown') {
        if (row.state === 'started') this.setState(tenantId, runId, attemptId, 'unresolved');
        return presentAttempt(this.requireAttempt(tenantId, runId, attemptId));
      }
      if (outcome === 'unused') {
        if (row.state === 'settled') throw new ConflictError('The attempt already has a usage receipt.', 'TEAM_METER_IDEMPOTENCY_CONFLICT');
        this.setState(tenantId, runId, attemptId, 'released');
        return presentAttempt(this.requireAttempt(tenantId, runId, attemptId));
      }
      const prompt = integer(input.usage.promptTokens, 'promptTokens');
      const completion = integer(input.usage.completionTokens, 'completionTokens');
      const cached = integer(input.usage.cachedTokens ?? 0, 'cachedTokens');
      if (cached > prompt) throw new ValidationError('Cached tokens exceed the prompt token count.', undefined, 'TEAM_METER_INVALID');
      const receiptId = input.usage.providerReceiptId === undefined ? null : identifier(input.usage.providerReceiptId, 'providerReceiptId');
      const usageJson = JSON.stringify({ prompt, completion, cached, receiptId });
      if (row.state === 'settled' && row.usage_json === usageJson) return presentAttempt(row);
      if (row.state !== 'started' && row.state !== 'unresolved') {
        throw new ConflictError('Usage can only settle a started or unresolved attempt.', 'TEAM_METER_IDEMPOTENCY_CONFLICT');
      }
      if (receiptId && this.db.prepare('SELECT 1 FROM team_meter_attempts WHERE tenant_id = ? AND provider = ? AND receipt_id = ?')
        .get(tenantId, row.provider, receiptId)) {
        throw new ConflictError('This provider receipt already settled another attempt.', 'TEAM_METER_DUPLICATE_RECEIPT');
      }
      const actual = costMicros(JSON.parse(row.price_json) as TeamModelPrice, prompt, completion, cached);
      this.db.prepare(`UPDATE team_meter_attempts SET state = 'settled', usage_json = ?, receipt_id = ?, actual_micros = ?, settled_at = ?
        WHERE tenant_id = ? AND run_id = ? AND attempt_id = ?`)
        .run(usageJson, receiptId, actual, this.clock.now(), tenantId, runId, attemptId);
      return presentAttempt(this.requireAttempt(tenantId, runId, attemptId));
    });
  }

  /** When orchestration ends, only provider calls that may have occurred remain liabilities. */
  closeRun(tenantId: string, runId: string): TeamRunMetering {
    return this.transaction(() => {
      const run = this.requireRun(tenantId, runId);
      if (run.closed_at !== null) return this.readStatus(run);
      this.db.prepare(`UPDATE team_meter_attempts
        SET state = CASE state WHEN 'started' THEN 'unresolved' ELSE 'released' END
        WHERE tenant_id = ? AND run_id = ? AND state IN ('started', 'reserved')`).run(tenantId, runId);
      this.db.prepare('UPDATE team_meter_runs SET closed_at = ? WHERE tenant_id = ? AND run_id = ?')
        .run(this.clock.now(), tenantId, runId);
      return this.readStatus(this.requireRun(tenantId, runId));
    });
  }

  status(tenantId: string, runId: string): TeamRunMetering | null {
    return this.transaction(() => {
      const run = this.getRun(tenantId, runId);
      return run ? this.readStatus(run) : null;
    }, 'BEGIN');
  }

  /** Restart recovery can compare open holds with scheduler state before releasing them. */
  openRuns(options: { limit?: number; after?: RecoveryCursor } = {}): TeamRunReference[] {
    return this.recoveryPage('closed_at IS NULL', options);
  }

  /** Includes closed runs whose provider receipts still need reconciliation. */
  unsettledRuns(options: { limit?: number; after?: RecoveryCursor } = {}): TeamRunReference[] {
    return this.recoveryPage(`closed_at IS NULL OR EXISTS (SELECT 1 FROM team_meter_attempts AS attempts
      WHERE attempts.tenant_id = runs.tenant_id AND attempts.run_id = runs.run_id AND attempts.state = 'unresolved')`, options);
  }

  private recoveryPage(where: string, options: { limit?: number; after?: RecoveryCursor }): TeamRunReference[] {
    const limit = Math.min(integer(options.limit ?? 100, 'limit', 1), 1000);
    const order = 'ORDER BY opened_at, tenant_id, run_id LIMIT ?';
    const rows = options.after
      ? this.db.prepare(`SELECT * FROM team_meter_runs AS runs WHERE (${where})
          AND (opened_at, tenant_id, run_id) > (?, ?, ?) ${order}`)
        .all(options.after.openedAt, options.after.tenantId, options.after.runId, limit)
      : this.db.prepare(`SELECT * FROM team_meter_runs AS runs WHERE (${where}) ${order}`).all(limit);
    return (rows as unknown as RunRow[])
      .map(({ tenant_id: tenantId, run_id: runId, opened_at: openedAt, closed_at: closedAt }) => ({ tenantId, runId, openedAt, closedAt }));
  }

  private tenantCommittedMicros(tenantId: string, since: number): number {
    const commitments = this.db.prepare(`SELECT COALESCE(SUM(CASE WHEN runs.closed_at IS NULL
          THEN MAX(runs.budget_micros, COALESCE(attempts.spent, 0) + COALESCE(attempts.pending, 0))
          ELSE COALESCE(attempts.spent_in_window, 0) + COALESCE(attempts.pending, 0) END), 0) AS micros
      FROM team_meter_runs AS runs
      LEFT JOIN (SELECT run_id,
          SUM(CASE WHEN state = 'settled' THEN actual_micros ELSE 0 END) AS spent,
          SUM(CASE WHEN state = 'settled' AND settled_at >= ? THEN actual_micros ELSE 0 END) AS spent_in_window,
          SUM(CASE WHEN state IN ('reserved', 'started', 'unresolved') THEN reserved_micros ELSE 0 END) AS pending
        FROM team_meter_attempts WHERE tenant_id = ? GROUP BY run_id) AS attempts ON attempts.run_id = runs.run_id
      WHERE runs.tenant_id = ?`).get(since, tenantId, tenantId);
    return Number(commitments.micros);
  }

  private getRun(tenantId: string, runId: string): RunRow | undefined {
    return this.db.prepare('SELECT * FROM team_meter_runs WHERE tenant_id = ? AND run_id = ?').get(tenantId, runId) as unknown as RunRow | undefined;
  }

  private requireRun(tenantId: string, runId: string): RunRow {
    const row = this.getRun(tenantId, runId);
    if (!row) throw new NotFoundError('Team run reservation', runId);
    return row;
  }

  private getAttempt(tenantId: string, runId: string, attemptId: string): AttemptRow | undefined {
    return this.db.prepare('SELECT * FROM team_meter_attempts WHERE tenant_id = ? AND run_id = ? AND attempt_id = ?')
      .get(tenantId, runId, attemptId) as unknown as AttemptRow | undefined;
  }

  private requireAttempt(tenantId: string, runId: string, attemptId: string): AttemptRow {
    const row = this.getAttempt(tenantId, runId, attemptId);
    if (!row) throw new NotFoundError('Team attempt reservation', attemptId);
    return row;
  }

  private setState(tenantId: string, runId: string, attemptId: string, state: AttemptState): void {
    this.db.prepare('UPDATE team_meter_attempts SET state = ? WHERE tenant_id = ? AND run_id = ? AND attempt_id = ?')
      .run(state, tenantId, runId, attemptId);
  }

  private readStatus(run: RunRow): TeamRunMetering {
    const rows = this.db.prepare('SELECT * FROM team_meter_attempts WHERE tenant_id = ? AND run_id = ? ORDER BY attempt_id')
      .all(run.tenant_id, run.run_id) as unknown as AttemptRow[];
    let committedMicros = 0;
    let reservedMicros = 0;
    let unresolvedMicros = 0;
    for (const row of rows) {
      committedMicros += row.actual_micros ?? 0;
      if (row.state === 'reserved' || row.state === 'started') reservedMicros += row.reserved_micros;
      if (row.state === 'unresolved') unresolvedMicros += row.reserved_micros;
    }
    const available = run.budget_micros - committedMicros - reservedMicros - unresolvedMicros;
    return {
      tenantId: run.tenant_id,
      runId: run.run_id,
      openedAt: run.opened_at,
      closedAt: run.closed_at,
      budgetMicros: run.budget_micros,
      committedMicros,
      reservedMicros,
      unresolvedMicros,
      availableMicros: run.closed_at === null ? Math.max(0, available) : 0,
      overBudget: available < 0,
      attempts: rows.map(presentAttempt),
    };
  }

  private transaction<T>(operation: () => T, begin = 'BEGIN IMMEDIATE'): T {
    this.db.exec(begin);
    try {
      const value = operation();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
