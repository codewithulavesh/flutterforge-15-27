import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCT_BENCHMARKS, productBenchmarkResult, applyProductObservations, summarizeProductBenchmarks, benchmarkPercentile, classifyProductFailure, renderProductBenchmarkMarkdown } from '../../platform/generation/quality/productBenchmarks.js';

test('successful build never implies unobserved product behavior or visual acceptance', () => {
  const run = { status: 'completed', verificationPassed: true, previewServed: true, durationMs: 12 };
  const result = productBenchmarkResult('booking', run, run);
  assert.equal(result.build, 'pass');
  assert.equal(result.reliability, 'pass');
  assert.equal(result.overall, 'not_run');
  assert.ok(result.features.every(feature => feature.outcome === 'not_run'));
  assert.equal(result.costUsd, null);
});
test('failed revisions fail the case and unexecuted cases remain untested', () => {
  assert.equal(productBenchmarkResult('booking', undefined).overall, 'not_run');
  assert.equal(productBenchmarkResult('booking', { status: 'failed', durationMs: 1 }).overall, 'fail');
  assert.equal(PRODUCT_BENCHMARKS.length, 5);
  assert.throws(() => productBenchmarkResult('unknown'));
});

test('acceptance only passes with evidence for every feature and visual check', () => {
  const run = { status: 'completed', verificationPassed: true, previewServed: true, durationMs: 12 };
  const result = productBenchmarkResult('booking', run, run, { ...run, sourceRestored: true });
  const observations = [...result.features.map(feature => feature.check), 'visualQuality'].map(check => ({
    check, outcome: 'pass' as const, evidence: 'browser recording of ' + check, observedAt: new Date().toISOString(),
  }));
  assert.equal(applyProductObservations(result, observations).overall, 'pass');
  assert.equal(applyProductObservations(result, observations.slice(1)).overall, 'not_run');
  assert.throws(() => applyProductObservations(result, [{ ...observations[0], evidence: '' }]));
});

test('restore must reproduce the source revision and feature observations cannot replace restoration', () => {
  const run = { status: 'completed', verificationPassed: true, previewServed: true, durationMs: 10 };
  assert.equal(productBenchmarkResult('inventory', run, run).restore, 'not_run');
  assert.equal(productBenchmarkResult('inventory', run, run, run).restore, 'fail');
  assert.equal(productBenchmarkResult('inventory', run, run, { ...run, sourceRestored: false }).overall, 'fail');
  const missing = productBenchmarkResult('inventory', run, run);
  const observations = [...missing.features.map(feature => feature.check), 'visualQuality'].map(check => ({ check, outcome: 'pass' as const, evidence: 'recorded observed interaction', observedAt: new Date().toISOString() }));
  assert.equal(applyProductObservations(missing, observations).overall, 'not_run');
});

test('summary includes failed attempts and exposes unexecuted counts without inventing reliability', () => {
  const pass = { status: 'completed', verificationPassed: true, previewServed: true, durationMs: 10, promptTokens: 20 };
  const failure = { status: 'failed', durationMs: 30, error: 'Model-call budget exhausted', completionTokens: 5 };
  const summary = summarizeProductBenchmarks([productBenchmarkResult('booking', pass, failure), productBenchmarkResult('tasks')]);
  assert.deepEqual(summary.initial, { attempted: 1, passed: 1, failed: 0, notRun: 1, passRate: 1 });
  assert.equal(summary.followUp.passRate, 0);
  assert.equal(summary.restore.passRate, null);
  assert.deepEqual(summary.allStagesLatencyMs, { samples: 2, p50: 10, p95: 30 });
  assert.equal(summary.measuredTokens, 25);
  assert.equal(summary.failures.budget, 1);
  assert.equal(summary.releaseEvidenceSufficient, false);
  assert.equal(benchmarkPercentile([], .95), null);
  assert.throws(() => benchmarkPercentile([NaN], .95));
});

test('failure classification separates infrastructure, provider, budgets and actual verification outcomes', () => {
  const run = { status: 'failed', durationMs: 1 };
  assert.equal(classifyProductFailure({ ...run, error: 'Docker unavailable' }), 'infrastructure');
  assert.equal(classifyProductFailure({ ...run, error: 'Provider 429' }), 'provider');
  assert.equal(classifyProductFailure({ ...run, error: 'Wall-clock budget exhausted' }), 'budget');
  assert.equal(classifyProductFailure({ ...run, status: 'awaiting_approval' }), 'approval_required');
  assert.equal(classifyProductFailure({ ...run, verificationPassed: false }), 'verification');
  assert.equal(classifyProductFailure({ ...run, status: 'completed', verificationPassed: true, previewServed: false }), 'preview');
  assert.equal(classifyProductFailure({ ...run, sourceRestored: false }), 'source_mismatch');
});

test('readable report publishes not_run states and evidence sufficiency caveats', () => {
  const markdown = renderProductBenchmarkMarkdown([productBenchmarkResult('booking')], { status: 'failed', error: 'Docker unavailable' });
  assert.match(markdown, /Docker unavailable/);
  assert.match(markdown, /\| booking \| not_run/);
  assert.match(markdown, /0\/0 attempted; 1 not run/);
  assert.match(markdown, /Release evidence sufficient: \*\*no/);
  assert.match(markdown, /No Lovable comparative run/);
});

test('live observations require the exact source revision of the latest recorded stage', () => {
  const run = { status: 'completed', verificationPassed: true, previewServed: true, durationMs: 12 };
  const result = productBenchmarkResult('booking', { ...run, sourceRevision: 'initial' }, { ...run, sourceRevision: 'follow-up' }, { ...run, sourceRevision: 'restored', sourceRestored: true });
  const observation = { check: result.features[0].check, outcome: 'pass' as const, evidence: 'Actual browser recording', observedAt: new Date().toISOString() };
  assert.throws(() => applyProductObservations(result, [observation]), /sourceRevision/);
  assert.throws(() => applyProductObservations(result, [{ ...observation, sourceRevision: 'follow-up' }]), /sourceRevision/);
  assert.equal(applyProductObservations(result, [{ ...observation, sourceRevision: 'restored' }]).features[0].outcome, 'pass');
  const followUp = productBenchmarkResult('booking', { ...run, sourceRevision: 'initial' }, { ...run, sourceRevision: 'follow-up' });
  assert.throws(() => applyProductObservations(followUp, [{ ...observation, sourceRevision: 'initial' }]), /sourceRevision/);
  assert.equal(applyProductObservations(followUp, [{ ...observation, sourceRevision: 'follow-up' }]).features[0].outcome, 'pass');
  const initial = productBenchmarkResult('booking', { ...run, sourceRevision: 'initial' });
  assert.throws(() => applyProductObservations(initial, [observation]), /sourceRevision/);
  assert.equal(applyProductObservations(initial, [{ ...observation, sourceRevision: 'initial' }]).features[0].outcome, 'pass');
  const partial = productBenchmarkResult('booking', { ...run, sourceRevision: 'initial' }, { status: 'failed', durationMs: 1 });
  assert.throws(() => applyProductObservations(partial, [{ ...observation, sourceRevision: 'initial' }]), /sourceRevision/);
});
