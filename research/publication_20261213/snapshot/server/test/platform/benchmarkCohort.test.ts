import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateBenchmarkCohort, renderBenchmarkCohortMarkdown } from '../../platform/generation/quality/benchmarkCohort.js';
import { PRODUCT_BENCHMARKS, productBenchmarkResult } from '../../platform/generation/quality/productBenchmarks.js';

function report(repetition: number) {
  const results = PRODUCT_BENCHMARKS.map(item => {
    const run = (stage: string) => ({ runId: `${repetition}-${item.id}-${stage}`, status: 'completed', verificationPassed: true, previewServed: true,
      durationMs: 100, sourceRevision: `${repetition}-${item.id}-${stage}` });
    const result = productBenchmarkResult(item.id, run('initial'), run('followup'), { ...run('restore'), sourceRestored: true });
    const observation = { outcome: 'pass' as const, sourceRevision: result.restoration!.sourceRevision, observedAt: '2026-11-21T00:00:00Z', evidence: 'retained browser recording' };
    return { ...result, features: result.features.map(feature => ({ ...feature, ...observation })), visualQuality: observation };
  });
  return { schemaVersion: 2, suite: 'flutterforge-product-v1', mode: 'live', startedAt: new Date(Date.UTC(2026, 10, 21, repetition)).toISOString(), finishedAt: '2026-11-22T00:00:00Z',
    gitCommit: 'a'.repeat(40), gitWorkingTree: '', selectedCases: PRODUCT_BENCHMARKS.map(item => item.id),
    model: { provider: 'configured', model: 'tool-model', fallbacks: [], endpointOrigin: 'https://provider.example' },
    sandbox: { imageId: 'sha256:fixed', sdk: 'Pinned SDK' }, budget: { maxWallMs: 1000, maxModelCalls: 20 },
    preflight: { status: 'passed' }, results };
}

test('ten matched five-case repetitions can satisfy the 50-sample gate using recomputed evidence', () => {
  const cohort = aggregateBenchmarkCohort(Array.from({ length: 10 }, (_, index) => ({ path: `/reports/${index}.json`, report: report(index) })));
  assert.equal(cohort.sourceReports, 10);
  assert.equal(cohort.scheduledCaseAttempts, 50);
  assert.equal(cohort.summary.initial.attempted, 50);
  assert.equal(cohort.summary.restore.passed, 50);
  assert.equal(cohort.summary.releaseEvidenceSufficient, true);
  assert.match(renderBenchmarkCohortMarkdown(cohort), /50 scheduled case attempts/);
});

test('duplicate paths, contents, attempt identity and run IDs cannot inflate samples', () => {
  const first = { path: '/a', report: report(1) };
  assert.throws(() => aggregateBenchmarkCohort([first, first]), /Duplicate report path/);
  assert.throws(() => aggregateBenchmarkCohort([first, { path: '/b', report: structuredClone(first.report) }]), /Duplicate report contents/);
  const sameRuns = report(2); sameRuns.results[0].initial!.runId = first.report.results[0].initial!.runId;
  assert.throws(() => aggregateBenchmarkCohort([first, { path: '/b', report: sameRuns }]), /Duplicate run ID/);
  const sameAttempt = report(1); sameAttempt.preflight.status = 'other';
  assert.throws(() => aggregateBenchmarkCohort([first, { path: '/b', report: sameAttempt }]), /attempt identity/);
});

test('provider, model, budgets, SDK and suite mismatches are rejected', () => {
  const first = { path: '/a', report: report(1) };
  for (const mutate of [
    (next: ReturnType<typeof report>) => { next.model.provider = 'other'; },
    (next: ReturnType<typeof report>) => { next.model.model = 'other'; },
    (next: ReturnType<typeof report>) => { next.budget.maxModelCalls++; },
    (next: ReturnType<typeof report>) => { next.sandbox.imageId = 'other'; },
    (next: ReturnType<typeof report>) => { next.sandbox.sdk = 'other'; },
    (next: ReturnType<typeof report>) => { next.gitCommit = 'other'; },
    (next: ReturnType<typeof report>) => { next.suite = 'other'; },
  ]) {
    const next = report(2); mutate(next);
    assert.throws(() => aggregateBenchmarkCohort([first, { path: '/b', report: next }]));
  }
});

test('failed attempts and not-run selected cases remain visible; saved fake summaries are ignored', () => {
  const next = report(1);
  next.results[0] = productBenchmarkResult('booking', { runId: 'failure', status: 'failed', error: 'Provider 429', durationMs: 10 }) as typeof next.results[number];
  next.results[1] = productBenchmarkResult('inventory') as typeof next.results[number];
  const cohort = aggregateBenchmarkCohort([{ path: '/a', report: { ...next, summary: { releaseEvidenceSufficient: true } } }]);
  assert.deepEqual(cohort.summary.initial, { attempted: 4, passed: 3, failed: 1, notRun: 1, passRate: .75 });
  assert.equal(cohort.summary.followUp.notRun, 2);
  assert.equal(cohort.summary.releaseEvidenceSufficient, false);
  assert.equal(cohort.summary.failures.provider, 1);
});

test('missing selected cases, altered criteria and stale source observations fail closed', () => {
  const missing = report(1); missing.results.pop();
  assert.throws(() => aggregateBenchmarkCohort([{ path: '/a', report: missing }]), /absent/);
  const criteria = report(1); criteria.results[0].features.pop();
  assert.throws(() => aggregateBenchmarkCohort([{ path: '/a', report: criteria }]), /criteria/);
  const stale = report(1); stale.results[0].visualQuality.sourceRevision = 'older';
  assert.throws(() => aggregateBenchmarkCohort([{ path: '/a', report: stale }]), /sourceRevision/);
  assert.throws(() => aggregateBenchmarkCohort([]), /at least one/);
});

test('dirty or unknown source and unsuccessful preflights cannot certify release even with 50 passing rows', () => {
  for (const mutate of [
    (item: ReturnType<typeof report>) => { item.gitWorkingTree = ' M server/platform/engine/graph.ts'; },
    (item: ReturnType<typeof report>) => { item.gitCommit = 'unavailable'; },
    (item: ReturnType<typeof report>) => { item.preflight.status = 'failed'; },
  ]) {
    const inputs = Array.from({ length: 10 }, (_, index) => {
      const item = report(index); mutate(item); return { path: `/reports/${index}.json`, report: item };
    });
    const cohort = aggregateBenchmarkCohort(inputs);
    assert.equal(cohort.summary.initial.passed, 50);
    assert.equal(cohort.summary.releaseEvidenceSufficient, false);
  }
});
