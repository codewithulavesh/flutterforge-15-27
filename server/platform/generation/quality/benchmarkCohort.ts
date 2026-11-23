import { createHash } from 'node:crypto';
import { z } from 'zod';
import { PRODUCT_BENCHMARKS, applyProductObservations, productBenchmarkResult, summarizeProductBenchmarks, renderProductBenchmarkMarkdown, type ProductObservation } from './productBenchmarks.js';

const stage = z.object({
  status: z.string().min(1), runId: z.string().min(1).optional(), durationMs: z.number().finite().nonnegative(),
  verificationPassed: z.boolean().optional(), previewServed: z.boolean().optional(), sourceRevision: z.string().min(1).optional(),
  sourceRestored: z.boolean().optional(), checkpointId: z.string().optional(), evidencePath: z.string().optional(),
  modelCalls: z.number().int().nonnegative().optional(), promptTokens: z.number().finite().nonnegative().optional(),
  completionTokens: z.number().finite().nonnegative().optional(), error: z.string().optional(),
}).passthrough();
const observation = z.object({ check: z.string().optional(), outcome: z.enum(['pass', 'fail', 'not_run']),
  evidence: z.string().nullable().optional(), observedAt: z.string().optional(), sourceRevision: z.string().optional() }).passthrough();
const reportSchema = z.object({
  schemaVersion: z.literal(2), suite: z.literal('flutterforge-product-v1'), mode: z.literal('live'),
  startedAt: z.string().datetime(), finishedAt: z.string().datetime(), gitCommit: z.string().min(1), gitWorkingTree: z.string(),
  model: z.object({ provider: z.string(), model: z.string(), fallbacks: z.array(z.string()), endpointOrigin: z.string().url() }).passthrough(),
  sandbox: z.object({ imageId: z.string().min(1), sdk: z.string().min(1) }).passthrough(),
  budget: z.object({ maxWallMs: z.number().int().positive(), maxModelCalls: z.number().int().positive() }).passthrough(),
  selectedCases: z.array(z.string()).min(1), preflight: z.object({ status: z.string(), error: z.string().optional() }),
  results: z.array(z.object({ caseId: z.string(), initial: stage.nullable(), revision: stage.nullable(), restoration: stage.nullable(),
    features: z.array(observation.extend({ check: z.string() })), visualQuality: observation }).passthrough()),
});
export interface CohortInput { path: string; report: unknown }
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
};

/** Recompute outcomes from stage/observation evidence rather than trusting saved summaries. */
export function aggregateBenchmarkCohort(inputs: CohortInput[]) {
  if (!inputs.length) throw new Error('Provide at least one explicit benchmark report path.');
  const paths = new Set<string>(), reports = new Set<string>(), runIds = new Set<string>(), attempts = new Set<string>();
  let cohortKey: string | undefined;
  let configuration: unknown;
  let reproducibleSource = true;
  let allPreflightsPassed = true;
  const results: ReturnType<typeof productBenchmarkResult>[] = [];
  const repetitions: { path: string; startedAt: string; selectedCases: string[]; preflight: string }[] = [];
  for (const input of inputs) {
    if (paths.has(input.path)) throw new Error('Duplicate report path: ' + input.path);
    paths.add(input.path);
    const report = reportSchema.parse(input.report);
    reproducibleSource &&= report.gitWorkingTree.trim() === '' && /^[a-f0-9]{40,64}$/i.test(report.gitCommit);
    allPreflightsPassed &&= report.preflight.status === 'passed';
    const reportDigest = createHash('sha256').update(canonical(report)).digest('hex');
    if (reports.has(reportDigest)) throw new Error('Duplicate report contents: ' + input.path);
    reports.add(reportDigest);
    const selected = [...report.selectedCases].sort();
    if (new Set(selected).size !== selected.length || selected.some(id => !PRODUCT_BENCHMARKS.some(item => item.id === id))) throw new Error('Unknown or duplicate selected benchmark case.');
    const config = { suite: report.suite, provider: report.model.provider, model: report.model.model, fallbacks: report.model.fallbacks,
      endpointOrigin: report.model.endpointOrigin, budget: report.budget, imageId: report.sandbox.imageId, sdk: report.sandbox.sdk,
      gitCommit: report.gitCommit, gitWorkingTree: report.gitWorkingTree, selectedCases: selected };
    const key = canonical(config);
    if (cohortKey && key !== cohortKey) throw new Error('Mixed cohort configuration: provider/model, budgets, SDK image, suite, source commit/dirty paths and selected cases must match.');
    cohortKey = key; configuration = config;
    const attemptKey = report.startedAt + ':' + selected.join(',');
    if (attempts.has(attemptKey)) throw new Error('Duplicate benchmark attempt identity.');
    attempts.add(attemptKey);
    const seenCases = new Set<string>();
    for (const row of report.results) {
      if (seenCases.has(row.caseId)) throw new Error('Duplicate result case: ' + row.caseId);
      seenCases.add(row.caseId);
      if (!selected.includes(row.caseId)) continue;
      for (const run of [row.initial, row.revision, row.restoration]) {
        if (!run) continue;
        if (!run.runId && !run.error) throw new Error('Executed stage needs a run ID or explicit failure evidence.');
        if (run.runId && runIds.has(run.runId)) throw new Error('Duplicate run ID: ' + run.runId);
        if (run.runId) runIds.add(run.runId);
      }
      let result = productBenchmarkResult(row.caseId, row.initial ?? undefined, row.revision ?? undefined, row.restoration ?? undefined);
      const expected = new Set(result.features.map(feature => feature.check));
      if (row.features.length !== expected.size || new Set(row.features.map(feature => feature.check)).size !== expected.size || row.features.some(feature => !expected.has(feature.check))) throw new Error('Feature criteria do not match the fixed suite.');
      const observations: ProductObservation[] = [...row.features, { ...row.visualQuality, check: 'visualQuality' }]
        .filter(item => item.outcome !== 'not_run').map(item => ({ check: item.check!, outcome: item.outcome as 'pass' | 'fail',
          evidence: item.evidence ?? '', observedAt: item.observedAt ?? '', sourceRevision: item.sourceRevision }));
      if (observations.length) result = applyProductObservations(result, observations) as typeof result;
      results.push(result);
    }
    if (selected.some(id => !seenCases.has(id))) throw new Error('Selected case is absent; retain an explicit not_run result.');
    repetitions.push({ path: input.path, startedAt: report.startedAt, selectedCases: selected, preflight: report.preflight.status });
  }
  const summary = summarizeProductBenchmarks(results);
  summary.releaseEvidenceSufficient &&= reproducibleSource && allPreflightsPassed;
  return { schemaVersion: 1, kind: 'flutterforge-benchmark-cohort', configuration, repetitions,
    sourceReports: repetitions.length, scheduledCaseAttempts: results.length, reproducibleSource, allPreflightsPassed, summary, results,
    caveat: 'Matched reports only. Unrun selected cases remain visible and block release evidence. Identical dirty paths do not prove identical uncommitted contents; use clean committed source for release cohorts. Referenced evidence contents are not independently authenticated by this aggregator.' };
}

export function renderBenchmarkCohortMarkdown(cohort: ReturnType<typeof aggregateBenchmarkCohort>): string {
  const escape = (text: string) => text.replaceAll('\n', ' ').replaceAll('|', '\\|');
  return '# FlutterForge matched benchmark cohort\n\n' +
    `${cohort.sourceReports} reports; ${cohort.scheduledCaseAttempts} scheduled case attempts.\n\n` +
    'Matched configuration:\n\n```json\n' + JSON.stringify(cohort.configuration, null, 2) + '\n```\n\n' +
    'Source reports:\n\n' + cohort.repetitions.map(row => `- ${escape(row.path)} — ${row.startedAt}; preflight ${escape(row.preflight)}`).join('\n') +
    '\n\n' + cohort.caveat + '\n\n' + renderProductBenchmarkMarkdown(cohort.results, { status: 'see individual matched reports' });
}
