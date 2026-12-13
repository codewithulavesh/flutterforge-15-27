import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

export interface Artifact {
  path: string;
  sha256: string;
}

const CORE_CHECKS = ['typecheck', 'lint', 'frontendTests', 'serverTests', 'productionBuild', 'customerJourney', 'deviceEvidence', 'knownLimitations'] as const;
export interface CoreSignOff {
  revision: string;
  signedAt: string;
  signedBy: string;
  checks: Record<typeof CORE_CHECKS[number], Artifact>;
}

interface Case {
  id: string;
  brief: string;
  baseRevision: string;
  source: Artifact;
  checks: Array<{ id: string; test: Artifact }>;
}

export interface QualificationPlan {
  candidateRevision: string;
  environment: {
    provider: string;
    model: string;
    fallbackPolicy: string;
    sandboxImageId: string;
    flutterVersion: string;
    pricingRevision: string;
  };
  budget: { maxWallMs: number; maxModelCalls: number; maxCostUsdMicros: number };
  repetitions: number;
  cases: Case[];
  roles: Array<{ id: string; tier: 'pro' | 'team'; caseId: string; checkId: string }>;
}

export interface Sample {
  manifestSha256: string;
  platformRevision: string;
  caseId: string;
  repetition: number;
  mode: 'single' | 'pro' | 'team';
  runId: string;
  status: 'completed' | 'failed' | 'cancelled' | 'timed_out';
  startedAt: string;
  finishedAt: string;
  baseRevision: string;
  outputRevision?: string;
  verifiedRevision?: string;
  costUsdMicros: number | null;
  usageReconciled: boolean;
  modelCalls: number;
  environment: QualificationPlan['environment'];
  budget: QualificationPlan['budget'];
  roles: string[];
  roleChecks?: Array<{ role: string; attemptId: string; checkId: string; sourceRevision: string; passed: boolean; evidence: Artifact }>;
  checks: Array<{ id: string; sourceRevision: string; passed: boolean; evidence: Artifact }>;
  evidence: Artifact;
}

export interface Drill {
  manifestSha256: string;
  candidateRevision: string;
  capacity: {
    globalLimit: number;
    tenantLimit: number;
    runs: Array<{
      runId: string;
      tenantId: string;
      submittedAt: string;
      cancelledAt?: string;
      terminalAt: string;
      terminalStatus: 'completed' | 'cancelled';
      usageReconciled: boolean;
      attempts: Array<{ id: string; startedAt: string; finishedAt: string }>;
    }>;
    evidence: Artifact;
  };
  rollback: {
    betaTenantId: string;
    outsideCohortDenied: boolean;
    admittedAt: string;
    disabledAt: string;
    newRunDeniedAt: string;
    activeRunSettledAt: string;
    singleRunCompletedAt: string;
    abandonedReservations: number;
    duplicateCharges: number;
    usageReconciled: boolean;
    evidence: Artifact;
  };
}

export function requireEvidence(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const commit = (value: unknown) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const integer = (value: unknown, min = 1) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const matches = <T extends object>(frozen: T, observed?: T) => Object.keys(frozen)
  .every(key => frozen[key as keyof T] === observed?.[key as keyof T]);
const unique = <T>(values: T[]) => new Set(values).size === values.length;
const timestamp = (value: unknown) => nonempty(value) && /^\d{4}-\d\d-\d\dT.*Z$/.test(value) ? Date.parse(value) : NaN;

export async function sha256File(path: string) {
  const info = await stat(path);
  requireEvidence(info.isFile() && info.size > 0, 'Evidence must be a non-empty file.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function verifyArtifact(artifact: Artifact) {
  requireEvidence(nonempty(artifact?.path) && digest(artifact.sha256), 'Evidence requires an artifact path and SHA-256 digest.');
  requireEvidence(await sha256File(artifact.path) === artifact.sha256, 'Artifact digest mismatch for ' + artifact.path);
}

export async function validateFreeze(signOff: CoreSignOff, plan: QualificationPlan) {
  requireEvidence(commit(signOff?.revision) && nonempty(signOff.signedBy) && Number.isFinite(timestamp(signOff.signedAt)), 'C09 sign-off requires a commit, signatory and UTC timestamp.');
  await Promise.all(CORE_CHECKS.map(check => verifyArtifact(signOff.checks?.[check])));
  requireEvidence(commit(plan?.candidateRevision), 'Freeze the candidate commit.');
  requireEvidence(['provider', 'model', 'fallbackPolicy', 'sandboxImageId', 'flutterVersion', 'pricingRevision'].every(key => nonempty(plan.environment?.[key as keyof QualificationPlan['environment']])), 'Freeze provider, model, fallbacks, worker image, Flutter SDK and pricing identities.');
  requireEvidence(integer(plan.budget?.maxWallMs) && integer(plan.budget.maxModelCalls) && integer(plan.budget.maxCostUsdMicros), 'Freeze positive wall-time, model-call and USD-micros budgets.');
  requireEvidence(integer(plan.repetitions, 2), 'Freeze at least two repetitions per development mode and case.');
  requireEvidence(Array.isArray(plan.cases) && plan.cases.length >= 2 && unique(plan.cases.map(item => item.id)), 'Freeze at least two distinct representative cases.');
  for (const item of plan.cases) {
    requireEvidence(nonempty(item.id) && nonempty(item.brief) && digest(item.baseRevision), 'Every case requires a brief and a starting source fingerprint.');
    requireEvidence(Array.isArray(item.checks) && item.checks.length > 0 && unique(item.checks.map(check => check.id)), 'Every case requires distinct acceptance checks.');
    await verifyArtifact(item.source);
    await Promise.all(item.checks.map(check => {
      requireEvidence(nonempty(check.id), 'An acceptance check requires an ID.');
      return verifyArtifact(check.test);
    }));
  }
  requireEvidence(Array.isArray(plan.roles) && plan.roles.length > 0 && plan.roles.length <= 20 && plan.roles.filter(role => role.tier === 'pro').length <= 10 && unique(plan.roles.map(role => role.id)), 'Use distinct roles within the Pro and Team roster limits.');
  for (const role of plan.roles) {
    requireEvidence(nonempty(role.id) && ['pro', 'team'].includes(role.tier) && plan.cases.some(item => item.id === role.caseId && item.checks.some(check => check.id === role.checkId)), 'Each role requires a designated task-specific check in a frozen case.');
  }
}

const percentiles = (values: number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  return {
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1] ?? null,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null,
  };
};

export async function evaluateCohort(manifest: { frozenAt: string; signOff: CoreSignOff; plan: QualificationPlan }, manifestSha256: string, samples: Sample[], modes: Sample['mode'][]) {
  await validateFreeze(manifest.signOff, manifest.plan);
  const frozenAt = timestamp(manifest.frozenAt);
  requireEvidence(Number.isFinite(frozenAt) && frozenAt >= timestamp(manifest.signOff.signedAt), 'The comparator must be frozen after C09 sign-off.');
  const { plan } = manifest;
  requireEvidence(Array.isArray(samples) && unique(samples.map(sample => sample.runId)), 'Run IDs must be globally unique across the cohort.');
  requireEvidence(unique(samples.map(sample => sample.evidence?.sha256)), 'Use a distinct run artifact for each sample.');
  const knownRoles = new Map(plan.roles.map(role => [role.id, role]));
  const slots = new Map<string, { sample: Sample; durationMs: number; passed: boolean }>();
  for (const sample of samples) {
    const item = plan.cases.find(candidate => candidate.id === sample.caseId);
    const startedAt = timestamp(sample.startedAt);
    const finishedAt = timestamp(sample.finishedAt);
    requireEvidence(nonempty(sample.runId) && item && modes.includes(sample.mode) && sample.manifestSha256 === manifestSha256 && integer(sample.repetition) && sample.repetition <= plan.repetitions, 'Every run requires a matching frozen case, mode and repetition.');
    requireEvidence(matches(plan.environment, sample.environment) && matches(plan.budget, sample.budget), 'Run environment and configured budgets must match the frozen manifest.');
    const revision = sample.mode === 'single' ? manifest.signOff.revision : plan.candidateRevision;
    requireEvidence(sample.platformRevision === revision && sample.baseRevision === item.baseRevision && startedAt >= frozenAt && finishedAt >= startedAt, 'Run evidence uses a different platform revision, source fingerprint or invalid timeline.');
    requireEvidence(['completed', 'failed', 'cancelled', 'timed_out'].includes(sample.status) && integer(sample.modelCalls, 0), 'Every run requires a terminal status and observed model-call count.');
    requireEvidence(sample.costUsdMicros === null || integer(sample.costUsdMicros, 0), 'Use measured USD micros or null for unknown costs.');
    requireEvidence(Array.isArray(sample.roles) && unique(sample.roles) && sample.roles.every(role => knownRoles.has(role) && (sample.mode === 'team' || knownRoles.get(role)?.tier === 'pro')) && (sample.mode === 'single' ? !sample.roles.length : sample.roles.length > 0), 'Run roles must match the frozen mode roster.');
    const roleChecks = sample.roleChecks ?? [];
    requireEvidence(Array.isArray(roleChecks) && unique(roleChecks.map(check => check.role)) && unique(roleChecks.map(check => check.attemptId)), 'Record at most one terminal attempt observation per role and run.');
    for (const check of roleChecks) {
      const role = knownRoles.get(check.role);
      requireEvidence(role && role.caseId === item.id && role.checkId === check.checkId && sample.roles.includes(check.role) && nonempty(check.attemptId) && typeof check.passed === 'boolean' && digest(sample.outputRevision) && check.sourceRevision === sample.outputRevision, 'Role observations must match task assignment, executed attempt, frozen check and output revision.');
      await verifyArtifact(check.evidence);
    }
    requireEvidence(Array.isArray(sample.checks) && unique(sample.checks.map(check => check.id)), 'Use at most one observation per frozen check.');
    for (const check of sample.checks) {
      requireEvidence(item.checks.some(test => test.id === check.id) && typeof check.passed === 'boolean' && digest(sample.outputRevision) && check.sourceRevision === sample.outputRevision, 'Acceptance observations must match the exact output source revision.');
      await verifyArtifact(check.evidence);
    }
    const durationMs = finishedAt - startedAt;
    const passed = sample.status === 'completed' && durationMs <= plan.budget.maxWallMs && sample.modelCalls <= plan.budget.maxModelCalls
      && (sample.costUsdMicros === null || sample.costUsdMicros <= plan.budget.maxCostUsdMicros)
      && digest(sample.outputRevision) && sample.outputRevision === sample.verifiedRevision
      && sample.checks.length === item.checks.length && sample.checks.every(check => check.passed);
    const key = JSON.stringify([sample.mode, sample.caseId, sample.repetition]);
    requireEvidence(!slots.has(key), 'A mode/case/repetition slot was submitted twice.');
    await verifyArtifact(sample.evidence);
    slots.set(key, { sample, durationMs, passed });
  }

  const summary = Object.fromEntries(modes.map(mode => {
    const runs = [...slots.values()].filter(run => run.sample.mode === mode);
    const successful = runs.filter(run => run.passed).length;
    const planned = plan.cases.length * plan.repetitions;
    const unknownCosts = runs.filter(run => !run.sample.usageReconciled || run.sample.costUsdMicros === null).length;
    const totalCostUsdMicros = unknownCosts ? null : runs.reduce((sum, run) => sum + (run.sample.costUsdMicros ?? 0), 0);
    return [mode, {
      planned, attempted: runs.length, successful, correctness: successful / planned, unknownCosts, totalCostUsdMicros,
      costPerSuccessfulBuildUsdMicros: totalCostUsdMicros === null || !successful ? null : totalCostUsdMicros / successful,
      elapsedMs: percentiles(runs.map(run => run.durationMs)),
    }];
  }));
  const complete = Object.values(summary).every(mode => mode.attempted === mode.planned && mode.unknownCosts === 0);
  const roles = plan.roles.map(role => {
    const mode = role.tier === 'pro' ? 'pro' : 'team';
    const repeated = [...slots.values()].filter(run => run.sample.mode === mode && run.sample.caseId === role.caseId && run.sample.roles.includes(role.id));
    return {
      id: role.id, tier: role.tier, repetitions: repeated.length,
      qualified: complete && repeated.length === plan.repetitions && repeated.every(run =>
        run.passed && run.sample.roleChecks?.some(check => check.role === role.id && check.passed)),
    };
  });
  const comparisons = modes.filter(mode => mode !== 'single').map(mode => {
    const baseline = summary.single;
    const candidate = summary[mode];
    const difference = (left: number | null, right: number | null) => left === null || right === null ? null : left - right;
    return {
      mode, complete,
      correctnessDelta: candidate.correctness - baseline.correctness,
      costPerSuccessfulBuildDeltaUsdMicros: difference(candidate.costPerSuccessfulBuildUsdMicros, baseline.costPerSuccessfulBuildUsdMicros),
      p50LatencyDeltaMs: difference(candidate.elapsedMs.p50, baseline.elapsedMs.p50),
      p95LatencyDeltaMs: difference(candidate.elapsedMs.p95, baseline.elapsedMs.p95),
    };
  });
  return { manifestSha256, complete, summary, comparisons, roles };
}

export async function evaluateDrill(drill: Drill, manifestSha256: string, candidateRevision: string) {
  requireEvidence(drill?.manifestSha256 === manifestSha256 && drill.candidateRevision === candidateRevision, 'Use the frozen release candidate and cohort for the drills.');
  const { capacity, rollback } = drill;
  requireEvidence(integer(capacity?.globalLimit, 4) && integer(capacity.tenantLimit, 4) && capacity.tenantLimit <= capacity.globalLimit, 'Capacity qualification requires limits capable of four workers per build.');
  requireEvidence(Array.isArray(capacity.runs) && unique(capacity.runs.map(run => run.runId)), 'Capacity run IDs must be unique.');
  const points: Array<{ time: number; change: 1 | -1; tenant: string; run: string }> = [];
  const queueWait: number[] = [];
  const attempts: string[] = [];
  for (const run of capacity.runs) {
    const submitted = timestamp(run.submittedAt);
    const terminal = timestamp(run.terminalAt);
    const cancelled = timestamp(run.cancelledAt);
    requireEvidence(nonempty(run.runId) && nonempty(run.tenantId) && terminal > submitted && run.usageReconciled === true, 'Each capacity run requires a valid timeline, tenant and reconciled usage.');
    requireEvidence(run.terminalStatus === 'completed' || (run.terminalStatus === 'cancelled' && cancelled >= submitted && terminal >= cancelled), 'Track capacity runs to completion or confirmed cancellation.');
    for (const attempt of run.attempts) {
      const started = timestamp(attempt.startedAt);
      const finished = timestamp(attempt.finishedAt);
      requireEvidence(nonempty(attempt.id) && started >= submitted && finished > started && finished <= terminal && (run.terminalStatus !== 'cancelled' || started < cancelled), 'Worker attempts must fall within the run window and stop dispatching after cancellation.');
      attempts.push(attempt.id);
      points.push({ time: started, change: 1, tenant: run.tenantId, run: run.runId }, { time: finished, change: -1, tenant: run.tenantId, run: run.runId });
    }
    if (run.attempts.length) queueWait.push(Math.min(...run.attempts.map(attempt => timestamp(attempt.startedAt))) - submitted);
  }
  requireEvidence(unique(attempts), 'Worker attempt IDs must be unique.');
  requireEvidence(capacity.runs.some(run => run.terminalStatus === 'cancelled' && run.attempts.some(attempt => timestamp(attempt.finishedAt) >= timestamp(run.cancelledAt))), 'Observe cancellation on an active worker, not only an empty queue.');
  const tenants = new Map<string, number>();
  const runs = new Map<string, number>();
  let active = 0;
  let peakWorkers = 0;
  let peakWorkersPerBuild = 0;
  let concurrentTenantsAtFourWorkers = false;
  for (const point of points.sort((left, right) => left.time - right.time || left.change - right.change)) {
    active += point.change;
    const tenantActive = (tenants.get(point.tenant) ?? 0) + point.change;
    const runActive = (runs.get(point.run) ?? 0) + point.change;
    tenants.set(point.tenant, tenantActive);
    runs.set(point.run, runActive);
    peakWorkers = Math.max(peakWorkers, active);
    peakWorkersPerBuild = Math.max(peakWorkersPerBuild, runActive);
    requireEvidence(active <= capacity.globalLimit && tenantActive <= capacity.tenantLimit && runActive <= 4, 'Observed worker usage exceeded a dispatch limit.');
    if ([...runs.values()].includes(4) && [...tenants.values()].filter(count => count > 0).length >= 2) concurrentTenantsAtFourWorkers = true;
  }
  requireEvidence(peakWorkersPerBuild === 4 && concurrentTenantsAtFourWorkers && queueWait.some(wait => wait > 0), 'Exercise four active workers while another tenant runs and record a queued admission.');
  await verifyArtifact(capacity.evidence);

  const admitted = timestamp(rollback?.admittedAt);
  const disabled = timestamp(rollback?.disabledAt);
  const denied = timestamp(rollback?.newRunDeniedAt);
  const settled = timestamp(rollback?.activeRunSettledAt);
  const single = timestamp(rollback?.singleRunCompletedAt);
  requireEvidence(nonempty(rollback?.betaTenantId) && rollback.outsideCohortDenied === true && admitted < disabled && disabled <= denied && denied < settled && settled <= single, 'Show beta admission, cohort isolation, rejection of new team runs during drain, and restored single-engineer completion.');
  requireEvidence(rollback.usageReconciled === true && rollback.abandonedReservations === 0 && rollback.duplicateCharges === 0, 'Reconcile drained usage without abandoned reservations or duplicate charges.');
  await verifyArtifact(rollback.evidence);
  return { candidateRevision, peakWorkers, peakWorkersPerBuild, queueWaitMs: percentiles(queueWait), capacityPassed: true, rollbackPassed: true };
}
