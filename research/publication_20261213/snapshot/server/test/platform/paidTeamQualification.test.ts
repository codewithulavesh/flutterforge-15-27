import { strict as assert } from 'node:assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import {
  evaluateCohort, evaluateDrill, sha256File, validateFreeze,
  type Artifact, type CoreSignOff, type Drill, type QualificationPlan, type Sample,
} from '../../../scripts/paid-team-evidence.js';

const manifestSha256 = 'c'.repeat(64);
const utc = (seconds: number) => new Date(Date.UTC(2026, 10, 27, 0, 0, seconds)).toISOString();

async function fixture(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ff-paid-qualification-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const artifact = async (filename: string): Promise<Artifact> => {
    const file = path.join(directory, filename);
    await writeFile(file, 'fixture observation ' + filename, { flag: 'wx' });
    return { path: file, sha256: await sha256File(file) };
  };
  const checks = await artifact('checks');
  const signOff: CoreSignOff = {
    revision: 'a'.repeat(40), signedAt: utc(0), signedBy: 'fixture reviewer',
    checks: { typecheck: checks, lint: checks, frontendTests: checks, serverTests: checks, productionBuild: checks, customerJourney: checks, deviceEvidence: checks, knownLimitations: checks },
  };
  const plan: QualificationPlan = {
    candidateRevision: 'b'.repeat(40),
    environment: { provider: 'fixture', model: 'fixture', fallbackPolicy: 'none', sandboxImageId: 'fixture', flutterVersion: 'fixture', pricingRevision: 'fixture' },
    budget: { maxWallMs: 10_000, maxModelCalls: 8, maxCostUsdMicros: 100 },
    cases: [
      { id: 'inventory', brief: 'Inventory', baseRevision: 'a'.repeat(64), source: checks, checks: [{ id: 'adjust', test: checks }] },
      { id: 'booking', brief: 'Booking', baseRevision: 'b'.repeat(64), source: checks, checks: [{ id: 'cancel', test: checks }] },
    ],
    repetitions: 2,
    roles: [
      { id: 'storage', tier: 'pro', caseId: 'inventory', checkId: 'adjust' },
      { id: 'ui', tier: 'team', caseId: 'booking', checkId: 'cancel' },
    ],
  };
  const manifest = { signOff, plan, frozenAt: utc(2) };
  const samples = await Promise.all((['single', 'pro', 'team'] as const).flatMap(mode =>
    plan.cases.flatMap(item => [1, 2].map(async repetition => {
      const outputRevision = 'f'.repeat(64);
      const runId = [mode, item.id, repetition].join('-');
      const role = mode === 'team' && item.id === 'booking' ? 'ui' : 'storage';
      return {
        manifestSha256, platformRevision: mode === 'single' ? signOff.revision : plan.candidateRevision,
        mode, caseId: item.id, repetition, runId, status: 'completed',
        startedAt: utc(3), finishedAt: utc(mode === 'single' ? 8 : 7),
        baseRevision: item.baseRevision, outputRevision, verifiedRevision: outputRevision,
        costUsdMicros: mode === 'single' ? 10 : 20, usageReconciled: true, modelCalls: 4,
        budget: plan.budget, environment: plan.environment,
        roles: mode === 'single' ? [] : [role],
        roleChecks: mode !== 'single' && plan.roles.some(assignment => assignment.id === role && assignment.caseId === item.id)
          ? [{ role, attemptId: runId + '-attempt', checkId: item.checks[0].id, sourceRevision: outputRevision, passed: true, evidence: checks }]
          : [],
        checks: [{ id: item.checks[0].id, sourceRevision: outputRevision, passed: true, evidence: checks }],
        evidence: await artifact(runId),
      } satisfies Sample;
    })),
  ));
  return { manifest, samples, artifact, checks };
}

test('freezes only C09-linked artifacts and rejects changed evidence', async t => {
  const { manifest, checks } = await fixture(t);
  await validateFreeze(manifest.signOff, manifest.plan);
  await assert.rejects(validateFreeze({ ...manifest.signOff, checks: { ...manifest.signOff.checks, customerJourney: undefined! } }, manifest.plan), /Evidence requires/);
  await writeFile(checks.path, 'mutated test');
  await assert.rejects(validateFreeze(manifest.signOff, manifest.plan), /Artifact digest mismatch/);
});

test('matches both paid cohorts, retains unsuccessful cost and requires independent role checks', async t => {
  const { manifest, samples } = await fixture(t);
  const modes = ['single', 'pro', 'team'] as const;
  const evaluate = (runs: Sample[]) => evaluateCohort(manifest, manifestSha256, runs, [...modes]);
  const report = await evaluate(samples);
  assert.equal(report.complete, true);
  assert.deepEqual(report.roles.map(role => role.qualified), [true, true]);
  assert.equal(report.summary.single.costPerSuccessfulBuildUsdMicros, 10);
  assert.equal(report.summary.pro.costPerSuccessfulBuildUsdMicros, 20);
  assert.equal(report.comparisons[0].p95LatencyDeltaMs, -1000);

  const failed = samples.map(sample => sample.runId === 'pro-inventory-2' ? { ...sample, status: 'failed' as const } : sample);
  const incomplete = await evaluate(failed);
  assert.equal(incomplete.summary.pro.successful, 3);
  assert.equal(incomplete.summary.pro.costPerSuccessfulBuildUsdMicros, 80 / 3);
  assert.equal(incomplete.roles[0].qualified, false);
  assert.equal((await evaluate(samples.map(sample => ({ ...sample, roleChecks: [] })))).roles[0].qualified, false);
  assert.equal((await evaluate(samples.slice(1))).complete, false);
  const unknown = await evaluate(samples.map((sample, index) => index ? sample : { ...sample, costUsdMicros: null }));
  assert.equal(unknown.complete, false);
  assert.equal(unknown.summary.single.costPerSuccessfulBuildUsdMicros, null);
});

test('rejects repeated slots, stale verification checks and mismatched environments', async t => {
  const { manifest, samples, artifact } = await fixture(t);
  const first = samples[0];
  const evaluate = (sample: Sample) => evaluateCohort(manifest, manifestSha256, [...samples.slice(1), sample], ['single', 'pro', 'team']);
  await assert.rejects(evaluate({ ...first, checks: [{ ...first.checks[0], sourceRevision: '0'.repeat(64) }] }), /exact output source revision/);
  await assert.rejects(evaluate({ ...first, environment: { ...first.environment, model: 'different' } }), /must match the frozen manifest/);
  await assert.rejects(evaluateCohort(manifest, manifestSha256, [...samples, { ...first, runId: 'extra', evidence: await artifact('extra') }], ['single', 'pro', 'team']), /slot was submitted twice/);
});

test('capacity and beta rollback require observed four-worker overlap, cancellation and settled usage', async t => {
  const { manifest, checks } = await fixture(t);
  const candidateRevision = manifest.plan.candidateRevision;
  const drill: Drill = {
    manifestSha256, candidateRevision,
    capacity: {
      globalLimit: 5, tenantLimit: 4, evidence: checks,
      runs: [
        { runId: 'wide', tenantId: 't1', submittedAt: utc(3), terminalAt: utc(9), terminalStatus: 'completed', usageReconciled: true, attempts: [0, 1, 2, 3].map(id => ({ id: 'wide-' + id, startedAt: utc(4), finishedAt: utc(8) })) },
        { runId: 'cancel', tenantId: 't2', submittedAt: utc(4), cancelledAt: utc(6), terminalAt: utc(8), terminalStatus: 'cancelled', usageReconciled: true, attempts: [{ id: 'cancel-active', startedAt: utc(5), finishedAt: utc(7) }] },
      ],
    },
    rollback: {
      betaTenantId: 't1', outsideCohortDenied: true, admittedAt: utc(10), disabledAt: utc(11),
      newRunDeniedAt: utc(12), activeRunSettledAt: utc(13), singleRunCompletedAt: utc(14),
      abandonedReservations: 0, duplicateCharges: 0, usageReconciled: true, evidence: checks,
    },
  };
  const evaluate = (changed: Drill) => evaluateDrill(changed, manifestSha256, candidateRevision);
  const report = await evaluate(drill);
  assert.equal(report.peakWorkers, 5);
  assert.equal(report.peakWorkersPerBuild, 4);
  assert.deepEqual(report.queueWaitMs, { p50: 1000, p95: 1000 });
  await assert.rejects(evaluate({ ...drill, capacity: { ...drill.capacity, globalLimit: 4 } }), /exceeded a dispatch limit/);
  await assert.rejects(evaluate({ ...drill, rollback: { ...drill.rollback, duplicateCharges: 1 } }), /duplicate charges/);
  await assert.rejects(evaluate({ ...drill, rollback: { ...drill.rollback, newRunDeniedAt: utc(14) } }), /during drain/);
});
