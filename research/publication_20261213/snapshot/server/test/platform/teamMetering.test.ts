import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { ManualClock } from '../../platform/kernel/clock.js';
import { parseTeamPriceCatalog, TeamMetering, type TeamAttemptReservation } from '../../platform/teams/metering.js';

const prices = {
  'example:vendor/flutter': { version: 'contract-1', promptMicrosPer1k: 1000, completionMicrosPer1k: 2000, cachedMicrosPer1k: 500 },
};
const run = { tenantId: 'tenant', runId: 'run', budgetMicros: 400 };
const attempt: TeamAttemptReservation = {
  tenantId: run.tenantId,
  runId: run.runId,
  attemptId: 'attempt-1',
  provider: 'example',
  model: 'vendor/flutter',
  maxPromptTokens: 100,
  maxCompletionTokens: 50,
};

function memory(t: TestContext): TeamMetering {
  const meter = new TeamMetering({ file: ':memory:', prices });
  t.after(() => meter.close());
  return meter;
}

function testFile(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'flutterforge-team-meter-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  return join(directory, 'meter.sqlite');
}

function start(meter: TeamMetering, input = attempt): void {
  meter.reserveAttempt(input);
  assert.equal(meter.startAttempt(input.tenantId, input.runId, input.attemptId), true);
}

function code(expected: string) {
  return (error: unknown) => error instanceof Error && 'code' in error && error.code === expected;
}

test('team metering fails closed for an exact provider and model price miss', (t) => {
  const meter = memory(t);
  assert.deepEqual(parseTeamPriceCatalog(JSON.stringify(prices)), prices);
  assert.throws(() => parseTeamPriceCatalog('{"example:vendor/flutter":{}}'), code('TEAM_PRICE_CATALOG_INVALID'));
  meter.reserveRun(run);
  assert.throws(() => meter.reserveAttempt({ ...attempt, provider: 'other' }), code('TEAM_MODEL_PRICE_UNKNOWN'));
  assert.throws(() => meter.reserveAttempt({ ...attempt, model: 'vendor/unknown' }), code('TEAM_MODEL_PRICE_UNKNOWN'));
  assert.deepEqual(meter.status(run.tenantId, run.runId)?.attempts, []);
  assert.equal(meter.closeRun(run.tenantId, run.runId).availableMicros, 0);
  assert.deepEqual(meter.unsettledRuns(), []);
});

test('reservation, dispatch and receipt delivery are idempotent across connections', (t) => {
  const file = testFile(t);
  const primary = new TeamMetering({ file, prices });
  const replica = new TeamMetering({ file, prices });
  try {
    primary.reserveRun(run);
    assert.throws(() => replica.reserveRun({ ...run, budgetMicros: 401 }), code('TEAM_METER_IDEMPOTENCY_CONFLICT'));
    const firstHold = primary.reserveAttempt(attempt);
    assert.deepEqual(replica.reserveAttempt(attempt), firstHold);
    assert.equal(firstHold.reservedMicros, 200);
    assert.throws(() => replica.reserveAttempt({ ...attempt, maxPromptTokens: 1 }), code('TEAM_METER_IDEMPOTENCY_CONFLICT'));
    assert.equal(primary.startAttempt(run.tenantId, run.runId, attempt.attemptId), true);
    assert.equal(replica.startAttempt(run.tenantId, run.runId, attempt.attemptId), false);

    const usage = { promptTokens: 100, completionTokens: 25, cachedTokens: 20, providerReceiptId: 'receipt-1' };
    const settled = primary.reconcileAttempt({ ...attempt, outcome: 'used', usage });
    assert.equal(settled.actualMicros, 140);
    assert.deepEqual(replica.reconcileAttempt({ ...attempt, outcome: 'used', usage }), settled);
    assert.throws(() => replica.reconcileAttempt({ ...attempt, outcome: 'used', usage: { ...usage, completionTokens: 24 } }), code('TEAM_METER_IDEMPOTENCY_CONFLICT'));

    const retry = { ...attempt, attemptId: 'attempt-2' };
    start(replica, retry);
    assert.throws(() => replica.reconcileAttempt({ ...retry, outcome: 'used', usage }), code('TEAM_METER_DUPLICATE_RECEIPT'));
    replica.reconcileAttempt({ ...retry, outcome: 'used', usage: { ...usage, providerReceiptId: 'receipt-2' } });
    const final = primary.closeRun(run.tenantId, run.runId);
    assert.equal(final.committedMicros, 280);
    assert.equal(final.reservedMicros, 0);
    assert.equal(final.unresolvedMicros, 0);
    assert.deepEqual(replica.closeRun(run.tenantId, run.runId), final);
    assert.equal(replica.status('another-tenant', run.runId), null);
  } finally {
    primary.close();
    replica.close();
  }
});

test('a restart releases unused holds and keeps dispatch uncertainty until late reconciliation', (t) => {
  const file = testFile(t);
  const clock = new ManualClock(100);
  const original = new TeamMetering({ file, prices, clock });
  original.reserveRun(run);
  start(original);
  const queued = { ...attempt, attemptId: 'attempt-2' };
  original.reserveAttempt(queued);
  original.close();

  const restarted = new TeamMetering({ file, prices: {}, clock });
  try {
    assert.deepEqual(restarted.openRuns().map(({ runId }) => runId), [run.runId]);
    const closed = restarted.closeRun(run.tenantId, run.runId);
    assert.equal(closed.attempts[0].state, 'unresolved');
    assert.equal(closed.attempts[1].state, 'released');
    assert.equal(closed.unresolvedMicros, 200);
    assert.equal(closed.reservedMicros, 0);
    assert.equal(restarted.startAttempt(run.tenantId, run.runId, attempt.attemptId), false);
    assert.equal(restarted.startAttempt(run.tenantId, run.runId, queued.attemptId), false);
    assert.deepEqual(restarted.openRuns(), []);
    assert.equal(restarted.unsettledRuns().length, 1);
    assert.throws(() => restarted.reserveRun({ ...run, runId: 'another', tenantBudgetMicros: 599 }), code('TEAM_BUDGET_EXCEEDED'));
    const usage = { promptTokens: 50, completionTokens: 10, providerReceiptId: 'late-receipt' };
    const settled = restarted.reconcileAttempt({ ...attempt, outcome: 'used', usage });
    assert.equal(settled.priceVersion, 'contract-1');
    assert.equal(settled.actualMicros, 70);
    assert.deepEqual(restarted.unsettledRuns(), []);
    assert.equal(restarted.reserveRun({ ...run, runId: 'another', tenantBudgetMicros: 470 }).closedAt, null);
  } finally {
    restarted.close();
  }
});

test('cancellation distinguishes definitely unused work from ambiguous provider usage', (t) => {
  const meter = memory(t);
  meter.reserveRun(run);
  start(meter);
  const second = { ...attempt, attemptId: 'attempt-2' };
  start(meter, second);
  const ambiguous = meter.reconcileAttempt({ ...attempt, outcome: 'unknown' });
  assert.equal(ambiguous.state, 'unresolved');
  meter.reconcileAttempt({ ...second, outcome: 'unused' });
  const closed = meter.closeRun(run.tenantId, run.runId);
  assert.equal(closed.unresolvedMicros, 200);
  assert.equal(closed.committedMicros, 0);
  meter.reconcileAttempt({ ...attempt, outcome: 'unused' });
  assert.deepEqual(meter.unsettledRuns(), []);
  assert.equal(meter.status(run.tenantId, run.runId)?.committedMicros, 0);
});

test('actual overruns are recorded and stop later dispatches rather than losing usage', (t) => {
  const meter = memory(t);
  meter.reserveRun(run);
  start(meter);
  const ready = { ...attempt, attemptId: 'attempt-2' };
  meter.reserveAttempt(ready);
  assert.throws(() => meter.reserveAttempt({ ...attempt, attemptId: 'attempt-3' }), code('TEAM_BUDGET_EXCEEDED'));
  const exceeded = meter.reconcileAttempt({ ...attempt, outcome: 'used', usage: { promptTokens: 175, completionTokens: 130 } });
  assert.equal(exceeded.actualMicros, 435);
  assert.equal(meter.status(run.tenantId, run.runId)?.overBudget, true);
  assert.throws(() => meter.startAttempt(run.tenantId, run.runId, ready.attemptId), code('TEAM_BUDGET_EXCEEDED'));
  assert.equal(meter.closeRun(run.tenantId, run.runId).reservedMicros, 0);
});

test('tenant capacity is bounded, with stable pagination and a rolling committed usage window', (t) => {
  const clock = new ManualClock(100);
  const meter = new TeamMetering({ file: ':memory:', prices, clock });
  t.after(() => meter.close());
  meter.reserveRun({ ...run, tenantBudgetMicros: 800 });
  meter.reserveRun({ ...run, runId: 'second', tenantBudgetMicros: 800 });
  assert.throws(() => meter.reserveRun({ ...run, runId: 'third', tenantBudgetMicros: 800 }), code('TEAM_BUDGET_EXCEEDED'));
  const firstPage = meter.openRuns({ limit: 1 });
  assert.equal(firstPage.length, 1);
  assert.deepEqual(meter.openRuns({ limit: 1, after: firstPage[0] }).map(({ runId }) => runId), ['second']);
  start(meter);
  meter.reconcileAttempt({ ...attempt, outcome: 'used', usage: { promptTokens: 100, completionTokens: 50 } });
  meter.closeRun(run.tenantId, run.runId);
  assert.throws(() => meter.reserveRun({ ...run, runId: 'third', tenantBudgetMicros: 800 }), code('TEAM_BUDGET_EXCEEDED'));
  clock.advance(31 * 86_400_000);
  assert.equal(meter.reserveRun({ ...run, runId: 'third', tenantBudgetMicros: 800 }).runId, 'third');
});
