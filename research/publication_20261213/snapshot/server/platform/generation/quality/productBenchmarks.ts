/** Behavioral acceptance criteria supplement the existing source/spec rubric. */
export const PRODUCT_BENCHMARKS = [
  { id: 'booking', prompt: 'Build a service booking product with customer authentication, service availability, bookings, cancellation, and an admin workflow.', checks: ['customer books an available slot', 'a competing booking is rejected', 'customer cancels their own booking', 'admin manages services', 'bookings survive reload', 'customer cannot access admin actions'] },
  { id: 'inventory', prompt: 'Build an inventory manager with products, stock adjustments, search, low-stock alerts and an audit history.', checks: ['create a product', 'adjust stock with an audit record', 'reject invalid quantity', 'search products', 'inventory survives reload'] },
  { id: 'dashboard', prompt: 'Build a customer dashboard with authenticated access, date filters, accessible charts, a searchable customer table and CSV export.', checks: ['authenticate and sign out', 'date range updates metrics', 'search and paginate customers', 'export filtered data', 'handle an empty result'] },
  { id: 'ecommerce', prompt: 'Build a storefront with product details, cart, checkout validation and persisted order history. Label any unconfigured payment integration honestly.', checks: ['add product to cart', 'change quantity and recompute total', 'validate checkout fields', 'submit an order once', 'order history survives reload'] },
  { id: 'tasks', prompt: 'Build a team task manager with projects, task assignment, status transitions, comments, search and role permissions.', checks: ['create and assign task', 'change status', 'post a comment', 'filter tasks', 'enforce project membership', 'tasks survive reload'] },
] as const;

export type Outcome = 'pass' | 'fail' | 'not_run';
export interface ProductRunEvidence {
  status: string;
  runId?: string;
  sourceRevision?: string;
  sourceRestored?: boolean;
  checkpointId?: string;
  evidencePath?: string;
  failureClass?: FailureClass;
  sourceQuality?: { advisory: true; score: number; verdict: string; evidencePath: string };
  verificationPassed?: boolean;
  previewServed?: boolean;
  durationMs: number;
  modelCalls?: number;
  promptTokens?: number;
  completionTokens?: number;
  repairAttempts?: number;
  costUsd?: number;
  error?: string;
}
export function productBenchmarkResult(id: string, initial?: ProductRunEvidence, revision?: ProductRunEvidence, restoration?: ProductRunEvidence) {
  const benchmark = PRODUCT_BENCHMARKS.find(item => item.id === id);
  if (!benchmark) throw new Error('Unknown benchmark ' + id);
  const outcome = (run?: ProductRunEvidence): Outcome => !run ? 'not_run' : run.status === 'completed' && run.verificationPassed === true && run.previewServed === true ? 'pass' : 'fail';
  const build = outcome(initial);
  const reliability = outcome(revision);
  const restore: Outcome = !restoration ? 'not_run' : outcome(restoration) === 'pass' && restoration.sourceRestored === true ? 'pass' : 'fail';
  return {
    caseId: id, prompt: benchmark.prompt, build, reliability, restore,
    // Generated tests alone cannot prove that these specified interactions occurred.
    features: benchmark.checks.map(check => ({ check, outcome: 'not_run' as Outcome, evidence: null })),
    visualQuality: { outcome: 'not_run' as Outcome, evidence: null },
    overall: [build, reliability, restore].includes('fail') ? 'fail' : 'not_run',
    initial: initial ?? null, revision: revision ?? null, restoration: restoration ?? null,
    costUsd: initial?.costUsd !== undefined && revision?.costUsd !== undefined ? initial.costUsd + revision.costUsd : null,
    note: 'Feature and visual acceptance require observed interaction evidence. Cost is unknown until provider billing is reconciled.',
  };
}

export interface ProductObservation {
  check: string;
  /** Required when evaluating a live result whose source revision was recorded. */
  sourceRevision?: string;
  outcome: 'pass' | 'fail';
  evidence: string;
  observedAt: string;
}

/** Apply explicitly recorded browser/test observations to their exact acceptance criteria. */
export function applyProductObservations(
  result: ReturnType<typeof productBenchmarkResult>,
  observations: ProductObservation[],
) {
  // Bind to the newest executed stage. A failed/partial newer stage cannot
  // silently reuse older source evidence if its current fingerprint is unknown.
  const evaluatedRun = result.restoration ?? result.revision ?? result.initial;
  const evaluatedRevision = evaluatedRun?.sourceRevision;
  const hasRecordedRevision = [result.initial, result.revision, result.restoration].some(run => !!run?.sourceRevision);
  const allowed = new Set([...result.features.map(feature => feature.check), 'visualQuality']);
  const seen = new Set<string>();
  for (const observation of observations) {
    if (hasRecordedRevision && (!evaluatedRevision || observation.sourceRevision !== evaluatedRevision)) {
      throw new Error('Observation sourceRevision must match the evaluated source revision.');
    }
    if (!allowed.has(observation.check) || seen.has(observation.check)
      || !['pass', 'fail'].includes(observation.outcome)
      || typeof observation.evidence !== 'string' || !observation.evidence.trim()
      || !Number.isFinite(Date.parse(observation.observedAt))) {
      throw new Error('Observation must identify a unique acceptance check, outcome, timestamp and evidence.');
    }
    seen.add(observation.check);
  }
  const features = result.features.map(feature => {
    const observation = observations.find(item => item.check === feature.check);
    return observation ? { ...feature, ...observation } : feature;
  });
  const visual = observations.find(item => item.check === 'visualQuality');
  const visualQuality = visual ?? result.visualQuality;
  const outcomes = [result.build, result.reliability, result.restore, visualQuality.outcome, ...features.map(feature => feature.outcome)];
  return { ...result, features, visualQuality, overall: outcomes.includes('fail') ? 'fail' : outcomes.every(outcome => outcome === 'pass') ? 'pass' : 'not_run' };
}

export type FailureClass = 'infrastructure' | 'provider' | 'budget' | 'approval_required' | 'verification' | 'preview' | 'source_mismatch' | 'cancelled' | 'execution';
export function classifyProductFailure(run: ProductRunEvidence): FailureClass | undefined {
  if (run.status === 'completed' && run.verificationPassed && run.previewServed && run.sourceRestored !== false) return;
  if (run.sourceRestored === false) return 'source_mismatch';
  if (run.status === 'awaiting_approval' || run.status === 'paused') return 'approval_required';
  const message = run.error ?? '';
  if (/docker|worker|sandbox|sdk|ENOSPC|ECONNREFUSED/i.test(message)) return 'infrastructure';
  if (/budget|deadline|timed?\s*out|maxWall|model.call.*exhaust/i.test(message)) return 'budget';
  if (/provider|API key|credential|rate.limit|\b(?:401|403|429)\b|model.*unavailable/i.test(message)) return 'provider';
  if (run.status === 'cancelled') return 'cancelled';
  if (run.verificationPassed === false) return 'verification';
  if (run.status === 'completed' && !run.previewServed) return 'preview';
  return 'execution';
}

export const PRODUCT_RELEASE_TARGETS = Object.freeze({
  minimumInitialSamples: 50,
  initialPassRate: 0.90,
  followUpPassRate: 0.95,
  restorePassRate: 1,
  requiredFeatureCoverage: 1,
  requiredVisualCoverage: 1,
});

export function benchmarkPercentile(values: number[], percentile: number): number | null {
  if (!values.length) return null;
  if (values.some(value => !Number.isFinite(value) || value < 0) || percentile < 0 || percentile > 1) throw new Error('Invalid percentile input.');
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.max(0, Math.ceil(percentile * ordered.length) - 1)];
}
export function summarizeProductBenchmarks(results: ReturnType<typeof productBenchmarkResult>[]) {
  const rate = (outcomes: Outcome[]) => {
    const attempted = outcomes.filter(value => value !== 'not_run').length;
    const passed = outcomes.filter(value => value === 'pass').length;
    return { attempted, passed, failed: attempted - passed, notRun: outcomes.length - attempted, passRate: attempted ? passed / attempted : null };
  };
  const runs = results.flatMap(result => [result.initial, result.revision, result.restoration]).filter((run): run is ProductRunEvidence => !!run);
  const durations = runs.map(run => run.durationMs);
  const initial = rate(results.map(result => result.build));
  const followUp = rate(results.map(result => result.reliability));
  const restore = rate(results.map(result => result.restore));
  const features = rate(results.flatMap(result => result.features.map(feature => feature.outcome)));
  const visual = rate(results.map(result => result.visualQuality.outcome));
  const failures: Partial<Record<FailureClass, number>> = {};
  for (const run of runs) {
    const reason = run.failureClass ?? classifyProductFailure(run);
    if (reason) failures[reason] = (failures[reason] ?? 0) + 1;
  }
  return {
    cases: results.length, initial, followUp, restore, features, visual,
    allStagesLatencyMs: { samples: durations.length, p50: benchmarkPercentile(durations, 0.5), p95: benchmarkPercentile(durations, 0.95) },
    totalDurationMs: durations.reduce((sum, value) => sum + value, 0),
    measuredTokens: runs.reduce((sum, run) => sum + (run.promptTokens ?? 0) + (run.completionTokens ?? 0), 0),
    failures, targets: PRODUCT_RELEASE_TARGETS,
    releaseEvidenceSufficient: initial.attempted >= PRODUCT_RELEASE_TARGETS.minimumInitialSamples && initial.passRate! >= PRODUCT_RELEASE_TARGETS.initialPassRate
      && followUp.attempted >= initial.attempted && followUp.passRate! >= PRODUCT_RELEASE_TARGETS.followUpPassRate
      && restore.attempted >= initial.attempted && restore.passRate === 1
      && results.every(result => result.overall === 'pass'),
    caveat: 'Rates use attempted stages and show unexecuted counts separately. A five-case smoke run is not evidence of production reliability. p50/p95 use nearest-rank across all attempted stages, including failures; small samples are descriptive only. No Lovable comparative run was performed.',
  };
}

export function renderProductBenchmarkMarkdown(results: ReturnType<typeof productBenchmarkResult>[], preflight: { status: string; error?: string } = { status: 'unknown' }): string {
  const summary = summarizeProductBenchmarks(results);
  const escape = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const rows = results.map(result => `| ${result.caseId} | ${result.build} | ${result.reliability} | ${result.restore} | ${result.features.filter(feature => feature.outcome === 'pass').length}/${result.features.length} | ${result.visualQuality.outcome} | ${result.overall} |`).join('\n');
  const qualityRows = results.flatMap(result => [result.initial, result.revision, result.restoration].filter((run): run is ProductRunEvidence => !!run?.sourceQuality).map(run => `- ${result.caseId}: ${run.sourceQuality!.score}/100 (${run.sourceQuality!.verdict}); artifact ${run.sourceQuality!.evidencePath}.`)).join('\n');
  return `# FlutterForge product benchmark\n\nPreflight: **${escape(preflight.status)}**${preflight.error ? ` — ${escape(preflight.error)}` : ''}\n\n| Case | Initial build | Follow-up | Restore | Features passed | Visual | Overall |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows}\n\n## Measurements\n\n- Initial builds: ${summary.initial.passed}/${summary.initial.attempted} attempted; ${summary.initial.notRun} not run.\n- Follow-ups: ${summary.followUp.passed}/${summary.followUp.attempted} attempted; ${summary.followUp.notRun} not run.\n- Restores: ${summary.restore.passed}/${summary.restore.attempted} attempted; ${summary.restore.notRun} not run.\n- All-stage latency: p50 ${summary.allStagesLatencyMs.p50 ?? 'unknown'} ms; p95 ${summary.allStagesLatencyMs.p95 ?? 'unknown'} ms; n=${summary.allStagesLatencyMs.samples}.\n- Measured tokens: ${summary.measuredTokens}. Provider-billed cost remains unknown unless reconciled separately.\n- Release evidence sufficient: **${summary.releaseEvidenceSufficient ? 'yes' : 'no'}**.\n\n## Advisory source quality\n\n${qualityRows || 'No static scorecards produced.'}\n\nThese scores are deterministic source heuristics and do not establish feature completeness or rendered visual quality.\n\n## Proposed release gates\n\nAt least 50 initial attempts; initial success ≥90%; follow-up success ≥95%; restore success 100%; every required feature and visual check observed and passed. Failed and cancelled attempts remain in the denominator. These targets are goals, not measured Lovable statistics.\n\n${summary.caveat}\n\nGenerated widget tests and HTTP serving do not prove product behaviors or visual quality. Exact source revisions, state, events and command evidence are retained in the run directory.\n`;
}
