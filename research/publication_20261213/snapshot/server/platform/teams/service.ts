import type { ExecutionStore } from './executionStore.js';
import type { z } from 'zod';
import type { agentCommand } from './controlPlane.js';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { LlmProvider } from '../ai/provider.js';
import { createLlmProvider } from '../ai/provider.js';
import type { EngineerRuntime, RuntimeIdentity } from '../engine/runtime.js';
import { createArtifactPort } from '../engine/runtimePorts.js';
import { sourceRevision } from '../engine/sourceRevision.js';
import { verifyWorkspace } from '../engine/verification.js';
import type { PlatformInstance } from '../instance.js';
import { ConflictError, NotFoundError, PlatformError, ValidationError } from '../kernel/errors.js';
import { createSandboxRunner, type SandboxRunner } from '../sandbox/index.js';
import type { TeamAdmission } from './access.js';
import { integrateTeamPatches, type TeamWorkerPatch } from './integration.js';
import { parseTeamPriceCatalog, TeamMetering } from './metering.js';
import { TeamScheduler, type TeamAttempt, type TeamIntegrationAttempt, type TeamRun } from './scheduler.js';
import { buildAssignments, decodeTeamPatch, teamWorkerInput, workerTokenLimits } from './worker.js';

const terminal = new Set(['succeeded', 'failed', 'canceled']);
const workerHeartbeatMs = 2_000;
const leaseMs = 30_000;
const publicStatus: Record<TeamRun['status'], string> = {
  paused: 'paused', queued: 'queued', running: 'running', ready: 'queued', integrating: 'integrating',
  committing: 'integrating', succeeded: 'completed', failed: 'failed', canceling: 'cancelling', canceled: 'cancelled',
};

interface StoredRequest {
  actor: string;
  prompt: string;
  requestedRevision?: string;
  admission: TeamAdmission;
  provider: string;
  model: string;
  budgetMicros: number;
  tenantBudgetMicros: number;
}
interface StartRequest { requestId: string; prompt: string; baseRevision?: string }
interface PublishedResult {
  checks: { id: string; status: string; detail?: string }[];
  diff?: { path: string; action: string; patch?: string }[];
  sourceRevision?: string;
  previewUrl?: string;
  rollback: { checkpointId?: string; status: string; detail?: string };
}

export function teamStoragePath(dataDir: string) {
  return path.join(dataDir, 'paid-teams');
}

function setting(env: NodeJS.ProcessEnv, key: string, fallback: number, maximum: number) {
  const configured = env[key] === undefined ? fallback : Number(env[key]);
  if (!Number.isSafeInteger(configured) || configured < 1 || configured > maximum) throw new ValidationError(`${key} must be a whole number from 1 to ${maximum}.`);
  return configured;
}

function projectIdentity(run: TeamRun): RuntimeIdentity {
  return { tenantId: run.tenantId, projectId: run.projectId, actor: (run.metadata as StoredRequest).actor };
}

export class PaidTeamService {
  private readonly owner = randomUUID();
  private readonly operations = new Map<string, { abort: AbortController; promise: Promise<void> }>();
  private readonly provider: LlmProvider;
  private readonly scheduler: ExecutionStore;
  private readonly meter: TeamMetering;
  private readonly budgetMicros: number;
  private readonly tenantBudgetMicros: number;
  private readonly localLimit: number;
  private readonly sandbox: (root: string, network: 'none' | 'bridge') => Promise<SandboxRunner>;
  private ready?: { until: number; promise: Promise<void> };
  private stopping = false;
  private recoveryCursor?: { tenantId: string; runId: string; openedAt: number };

  constructor(
    private readonly platform: PlatformInstance,
    private readonly engineer: () => Promise<EngineerRuntime>,
    env: NodeJS.ProcessEnv = process.env,
    provider?: LlmProvider,
    sandbox?: (root: string, network: 'none' | 'bridge') => Promise<SandboxRunner>,
  ) {
    const dir = teamStoragePath(platform.config.dataDir);
    this.localLimit = setting(env, 'FLUTTERFORGE_PAID_TEAMS_GLOBAL_WORKERS', 8, 64);
    const tenantLimit = setting(env, 'FLUTTERFORGE_PAID_TEAMS_TENANT_WORKERS', Math.min(4, this.localLimit), this.localLimit);
    this.budgetMicros = setting(env, 'FLUTTERFORGE_PAID_TEAMS_RUN_BUDGET_MICROS', 1_000_000, 100_000_000);
    this.tenantBudgetMicros = setting(env, 'FLUTTERFORGE_PAID_TEAMS_TENANT_BUDGET_MICROS', 10_000_000, 1_000_000_000);
    this.provider = provider ?? createLlmProvider({
      maxAttempts: 1,
      requireUsage: true,
      env: { ...env, FLUTTERFORGE_LLM_MODEL: env.FLUTTERFORGE_PAID_TEAMS_MODEL || env.FLUTTERFORGE_LLM_MODEL },
    });
    const config = platform.config.sandbox;
    this.sandbox = sandbox ?? (async (root, network) => (await createSandboxRunner({
      workspaceRoot: root, mode: 'docker', requireIsolation: true, image: config.dockerImage, runtime: config.runtime,
      network, limits: { memoryMb: config.memoryMb, cpuCores: config.cpuCores, pidsLimit: 256 },
    })).runner);
    this.meter = new TeamMetering({ file: path.join(dir, 'metering.sqlite'), prices: parseTeamPriceCatalog(env.FLUTTERFORGE_PAID_TEAMS_PRICES) });
    try {
      this.scheduler = new TeamScheduler({ file: path.join(dir, 'scheduler.sqlite'), legacyControlFile: path.join(platform.config.dataDir, 'agent-control.sqlite'), globalWorkerLimit: this.localLimit, tenantWorkerLimit: tenantLimit, leaseMs, maxAttempts: 2 });
    } catch (error) {
      this.meter.close();
      throw error;
    }
  }

  control(identity: RuntimeIdentity, command: z.infer<typeof agentCommand>) {
    return this.scheduler.control(identity.tenantId, identity.projectId, command);
  }

  events(identity: RuntimeIdentity, after = 0) {
    return this.scheduler.events(identity.tenantId, identity.projectId, after);
  }

  checkConfiguration() {
    if (!this.provider.available || !this.meter.hasPrice(this.provider.name, this.provider.model)) {
      throw new PlatformError({ code: 'TEAM_MODEL_UNAVAILABLE', statusCode: 503, expose: true,
        message: 'The team model or its contracted price is unavailable. Use the single engineer.' });
    }
  }

  async baseRevision(identity: RuntimeIdentity) {
    const engine = await this.engineer();
    try {
      await engine.row(identity);
      const root = engine.projectRoot(identity);
      const [pubspec, entry] = await Promise.all([fs.lstat(path.join(root, 'pubspec.yaml')), fs.lstat(path.join(root, 'lib', 'main.dart'))]);
      if (pubspec.isFile() && entry.isFile()) return await sourceRevision(root);
    } catch (error) {
      if (!(error instanceof NotFoundError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    throw new ConflictError('Run the single engineer to establish Flutter source before starting a team build.', 'TEAM_SOURCE_REQUIRED');
  }

  existing(identity: RuntimeIdentity, input: StartRequest): TeamRun | undefined {
    const id = this.runId(identity, input.requestId);
    const run = this.scheduler.get(identity.tenantId, id);
    if (!run) return undefined;
    const metadata = run.metadata as StoredRequest;
    if (metadata.prompt !== input.prompt || metadata.requestedRevision !== input.baseRevision) {
      throw new ConflictError('This request ID already belongs to a different build.', 'TEAM_REQUEST_ID_CONFLICT');
    }
    return run;
  }

  async start(identity: RuntimeIdentity, request: StartRequest, admission: TeamAdmission, beforeEnqueue?: () => Promise<void>) {
    const existing = this.existing(identity, request);
    if (existing) return existing;
    this.checkConfiguration();
    const baseRevision = await this.baseRevision(identity);
    if (request.baseRevision && request.baseRevision !== baseRevision) {
      throw new ConflictError('Project source changed. Refresh the workspace before starting a team build.', 'TEAM_SOURCE_CHANGED');
    }
    await this.requireWorker();
    await beforeEnqueue?.();
    if (!(Date.parse(admission.expiresAt) > Date.now())) {
      throw new PlatformError({ code: 'TEAM_SUBSCRIPTION_REQUIRED', statusCode: 403, message: 'The paid subscription expired before dispatch.' });
    }
    const runId = this.runId(identity, request.requestId);
    const metadata: StoredRequest = {
      actor: identity.actor, prompt: request.prompt, requestedRevision: request.baseRevision, admission,
      provider: this.provider.name, model: this.provider.model, budgetMicros: this.budgetMicros, tenantBudgetMicros: this.tenantBudgetMicros,
    };
    try {
      return this.scheduler.enqueue({ runId, ...identity, baseRevision, workerLimit: admission.maxWorkers,
        assignments: buildAssignments(admission.maxWorkers, admission.plan, request.prompt), metadata });
    } catch (error) {
      const submitted = this.existing(identity, request);
      if (!submitted) throw error;
      return submitted;
    }
  }

  latest(identity: RuntimeIdentity) {
    return this.scheduler.latest(identity.tenantId, identity.projectId);
  }

  get(identity: RuntimeIdentity, runId: string) {
    const run = this.scheduler.get(identity.tenantId, runId);
    if (!run || run.projectId !== identity.projectId) throw new NotFoundError('Team run');
    return run;
  }

  cancel(identity: RuntimeIdentity, runId: string) {
    this.get(identity, runId);
    const cancelled = this.scheduler.cancel(identity.tenantId, runId)!;
    if (terminal.has(cancelled.status)) this.closeMeter(cancelled);
    return cancelled;
  }

  pause(identity: RuntimeIdentity, runId: string) {
    this.get(identity, runId);
    return this.scheduler.pause(identity.tenantId, runId)!;
  }

  resume(identity: RuntimeIdentity, runId: string) {
    this.get(identity, runId);
    return this.scheduler.resume(identity.tenantId, runId)!;
  }

  view(run: TeamRun) {
    const result = run.integrationResult as PublishedResult | undefined;
    const meter = this.meter.status(run.tenantId, run.runId);
    const metadata = run.metadata as StoredRequest;
    const attempts = [...run.assignments.flatMap(assignment => assignment.attempts), ...run.integrationAttempts];
    return {
      runId: run.runId, status: publicStatus[run.status], executionMode: 'team' as const, plan: metadata.admission.plan,
      baseRevision: run.baseRevision, createdAt: run.createdAt, workerLimit: run.workerLimit, canCancel: !terminal.has(run.status) && run.status !== 'committing' && run.status !== 'canceling',
      ...(terminal.has(run.status) ? { finishedAt: Math.max(run.createdAt, ...attempts.map(attempt => attempt.finishedAt ?? 0)) } : {}),
      assignments: run.assignments.map(assignment => ({
        id: assignment.id, role: assignment.role, task: assignment.task, status: assignment.status.replace('succeeded', 'completed').replace('canceled', 'cancelled'),
        dependsOn: assignment.dependsOn,
        attempt: assignment.attempts.at(-1)?.attemptNumber, queueWaitMs: assignment.attempts.at(-1)?.queueWaitMs,
        attempts: assignment.attempts.map(attempt => ({
          attemptId: attempt.attemptId, status: attempt.status, startedAt: attempt.startedAt, finishedAt: attempt.finishedAt, queueWaitMs: attempt.queueWaitMs,
        })),
      })),
      integrationAttempts: run.integrationAttempts.map(attempt => ({
        intent: attempt.intent,
        attemptId: attempt.attemptId, status: attempt.status, startedAt: attempt.startedAt, finishedAt: attempt.finishedAt,
      })),
      budget: {
        limitMicros: metadata.budgetMicros, reservedMicros: meter?.reservedMicros ?? 0, spentMicros: meter?.committedMicros ?? 0,
        unresolvedMicros: meter?.unresolvedMicros ?? 0,
        status: meter?.attempts.some(attempt => attempt.state === 'unresolved') ? 'reconciliation_required'
          : meter?.closedAt || (!meter && terminal.has(run.status)) ? 'settled' : 'open',
        attempts: meter?.attempts,
      },
      error: run.integrationError ?? (run.status === 'failed' ? run.assignments.flatMap(assignment => assignment.attempts)
        .filter(attempt => attempt.status === 'failed' || attempt.status === 'expired').at(-1)?.error ?? 'The team build could not finish.' : undefined),
      ...result,
    };
  }

  tick() {
    if (this.stopping) return;
    for (const attempt of this.scheduler.recoverExpired()) {
      const meter = this.meter.status(attempt.tenantId, attempt.runId);
      const entry = meter?.attempts.find(item => item.attemptId === attempt.attemptId);
      if (entry?.state === 'reserved' || entry?.state === 'started') {
        this.meter.reconcileAttempt({ ...attempt, outcome: entry.state === 'reserved' ? 'unused' : 'unknown' });
      }
    }
    const open = this.meter.openRuns({ limit: 100, after: this.recoveryCursor });
    this.recoveryCursor = open.length === 100 ? open.at(-1) : undefined;
    for (const hold of open) {
      const run = this.scheduler.get(hold.tenantId, hold.runId);
      if (!run || terminal.has(run.status)) this.meter.closeRun(hold.tenantId, hold.runId);
      else {
        // The scheduler and ledger have separate write transactions. Replay
        // recovery from durable attempt states if the previous process died
        // after reclaiming a worker but before updating its reservation.
        const attempts = new Map(run.assignments.flatMap(item => item.attempts).map(item => [item.attemptId, item.status]));
        for (const entry of this.meter.status(hold.tenantId, hold.runId)?.attempts ?? []) {
          if (['expired', 'canceled'].includes(attempts.get(entry.attemptId) ?? '') && (entry.state === 'reserved' || entry.state === 'started')) {
            this.meter.reconcileAttempt({ ...hold, attemptId: entry.attemptId, outcome: entry.state === 'reserved' ? 'unused' : 'unknown' });
          }
        }
      }
    }
    while (this.operations.size < this.localLimit) {
      const claim = this.scheduler.claimNext(this.owner);
      if (!claim) break;
      const run = this.scheduler.get(claim.tenantId, claim.runId)!;
      this.launch(claim.attemptId, signal => this.runWorker(run, claim, signal));
    }
    for (const scope of this.scheduler.listActiveScopes()) {
      if (this.operations.size >= this.localLimit) break;
      const integration = this.scheduler.claimIntegration({ ...scope, workerId: this.owner });
      if (integration) this.launch(integration.attemptId, signal => this.integrate(this.scheduler.get(scope.tenantId, scope.runId)!, integration, signal));
    }
  }

  async close() {
    this.stopping = true;
    for (const operation of this.operations.values()) operation.abort.abort();
    await Promise.allSettled([...this.operations.values()].map(operation => operation.promise));
    this.scheduler.close();
    this.meter.close();
  }

  private runId(identity: RuntimeIdentity, requestId: string) {
    return 'team_' + createHash('sha256').update(JSON.stringify([identity.tenantId, identity.projectId, identity.actor, requestId])).digest('hex');
  }

  private closeMeter(scope: { tenantId: string; runId: string }) {
    if (this.meter.status(scope.tenantId, scope.runId)) this.meter.closeRun(scope.tenantId, scope.runId);
  }

  private requireWorker() {
    if (this.ready && this.ready.until > Date.now()) return this.ready.promise;
    const proof = (async () => {
      const root = await fs.mkdtemp(path.join(teamStoragePath(this.platform.config.dataDir), 'readiness-'));
      try {
        const runner = await this.sandbox(root, 'none');
        try {
          const result = await runner.run({ argv: ['flutter', '--version'], cwd: root, timeoutMs: 30_000 });
          if (result.exitCode !== 0 || result.timedOut || result.killed) throw new Error('Flutter readiness failed.');
        } finally { await runner.dispose?.(); }
      } finally { await fs.rm(root, { recursive: true, force: true }); }
    })().catch(() => {
      if (this.ready?.promise === proof) this.ready = undefined;
      throw new PlatformError({ code: 'TEAM_WORKER_UNAVAILABLE', statusCode: 503, expose: true,
        message: 'The isolated Flutter worker is unavailable. No team model request was sent.' });
    });
    this.ready = { until: Date.now() + 60_000, promise: proof };
    return proof;
  }

  private launch(id: string, work: (signal: AbortSignal) => Promise<void>) {
    const abort = new AbortController();
    const promise = work(abort.signal).catch(() => {
      this.platform.logger.warn('A paid team operation could not settle. Lease recovery will retry settlement.', { attemptId: id });
    }).finally(() => this.operations.delete(id));
    this.operations.set(id, { abort, promise });
  }

  private heartbeat(external: AbortSignal, renew: () => boolean) {
    const controller = new AbortController();
    const assert = () => {
      if (!renew()) controller.abort();
      signal.throwIfAborted();
    };
    const signal = AbortSignal.any([external, controller.signal]);
    const timer = setInterval(() => {
      try { assert(); } catch { controller.abort(); }
    }, workerHeartbeatMs);
    timer.unref();
    return { signal, assert, close: () => clearInterval(timer) };
  }

  private async runWorker(run: TeamRun, attempt: TeamAttempt, external: AbortSignal) {
    const scope = { tenantId: run.tenantId, runId: run.runId, attemptId: attempt.attemptId };
    const lease = this.heartbeat(external, () => this.scheduler.heartbeat(attempt.attemptId, this.owner));
    const metadata = run.metadata as StoredRequest;
    let phase: 'prepare' | 'reserved' | 'sent' | 'billed' = 'prepare';
    try {
      this.checkConfiguration();
      if (metadata.provider !== this.provider.name || metadata.model !== this.provider.model) throw new Error('The admitted model changed.');
      await this.requireWorker();
      const engine = await this.engineer();
      const context = await teamWorkerInput(engine.projectRoot(projectIdentity(run)), run.baseRevision, metadata.prompt, attempt.role, lease.signal, attempt.task);
      lease.assert();
      this.meter.reserveRun({ ...scope, budgetMicros: metadata.budgetMicros, tenantBudgetMicros: metadata.tenantBudgetMicros });
      this.meter.reserveAttempt({ ...scope, provider: metadata.provider, model: metadata.model,
        maxPromptTokens: workerTokenLimits.prompt, maxCompletionTokens: workerTokenLimits.completion });
      phase = 'reserved';
      lease.assert();
      if (!this.meter.startAttempt(scope.tenantId, scope.runId, scope.attemptId)) throw new Error('Attempt already started.');
      phase = 'sent';
      const response = await this.provider(context.request);
      if (response.model !== metadata.model) throw new Error('Provider returned a different priced model.');
      this.meter.reconcileAttempt({ ...scope, outcome: 'used', usage: response.usage });
      phase = 'billed';
      lease.assert();
      if (this.meter.status(scope.tenantId, scope.runId)?.overBudget) {
        throw new ValidationError('The provider exceeded the reserved team budget.', undefined, 'TEAM_PROVIDER_OVER_BUDGET');
      }
      const result = decodeTeamPatch(response.text, attempt.role);
      if (result.files.some(file => !context.canReplace(file.path))) {
        throw new ValidationError('A worker tried to replace source that was withheld from its context.');
      }
      this.scheduler.complete({ attemptId: attempt.attemptId, workerId: this.owner, result });
    } catch (error) {
      if (phase === 'reserved' || phase === 'sent') {
        this.meter.reconcileAttempt({ ...scope, outcome: phase === 'reserved' ? 'unused' : 'unknown' });
      }
      const message = lease.signal.aborted ? 'Worker stopped before it delivered a patch.'
        : PlatformError.is(error) && error.expose ? error.message
        : phase === 'sent' ? 'The model request failed or returned an unrecognized usage receipt.'
        : phase === 'billed' ? 'The worker returned an invalid patch.' : 'The worker could not prepare its assigned source.';
      const retryable = this.stopping || (phase === 'billed' && !lease.signal.aborted && !(PlatformError.is(error) && error.code === 'TEAM_PROVIDER_OVER_BUDGET'));
      this.scheduler.fail({ attemptId: attempt.attemptId, workerId: this.owner, error: message, retryable });
    } finally {
      lease.close();
      const current = this.scheduler.get(scope.tenantId, scope.runId);
      if (current && terminal.has(current.status)) this.closeMeter(current);
    }
  }

  private async integrate(run: TeamRun, attempt: TeamIntegrationAttempt, external: AbortSignal) {
    const lease = this.heartbeat(external, () => this.scheduler.heartbeatIntegration(attempt.attemptId, this.owner));
    const identity = projectIdentity(run);
    const finish = (succeeded: boolean, result?: PublishedResult, error?: string, retryable = false) =>
      this.scheduler.finalizeIntegration({ attemptId: attempt.attemptId, workerId: this.owner, succeeded, result, error, retryable });
    let committing = false;
    try {
      const patches: TeamWorkerPatch[] = run.assignments.map(assignment => {
        const completed = assignment.attempts.filter(item => item.status === 'succeeded').at(-1);
        const result = assignment.result as ReturnType<typeof decodeTeamPatch>;
        if (!completed || !result?.files) throw new Error('Missing assignment patch.');
        return { workerId: assignment.id, attemptId: completed.attemptId, baseRevision: run.baseRevision, files: result.files };
      });
      const engine = await this.engineer();
      await engine.withTeamCommit(identity, lease.signal, async context => {
        let checkpointId: string | undefined;
        const result = await integrateTeamPatches({
          projectRoot: context.root, transactionRoot: this.platform.transactionRoot, actor: identity.actor, runId: run.runId,
          baseRevision: run.baseRevision, patches, signal: context.signal,
          verify: async candidate => {
            const offline = await this.sandbox(candidate, 'none');
            let dependencies: SandboxRunner | undefined;
            const checks = new Map<string, string>();
            const report = (command: string, status: string) => {
              checks.set(command, status);
              this.scheduler.recordIntegrationProgress(attempt.attemptId, this.owner, {
                checks: [...checks].map(([id, status]) => ({ id, status })),
              });
            };
            try {
              return await verifyWorkspace({ projectRoot: candidate, artifacts: createArtifactPort(this.platform.config.dataDir, run.runId),
                emit: () => {}, signal: context.signal, sandbox: {
                  run: async (command, options) => {
                    const label = command.argv.join(' ');
                    report(label, 'running');
                    const runner = command.argv[1] === 'pub' ? dependencies ??= await this.sandbox(candidate, 'bridge') : offline;
                    const result = await runner.run(command, options);
                    report(label, result.exitCode === 0 && !result.timedOut && !result.killed ? 'passed' : 'failed');
                    return result;
                  },
                } });
            } finally {
              await Promise.allSettled([offline.dispose?.(), dependencies?.dispose?.()]);
            }
          },
          preparePreview: (candidate, revision) => context.preview.prepareVerifiedTeamRelease(candidate, revision),
          beforeCommit: async verifiedRevision => {
            checkpointId = (await context.checkpoints.create('Before verified team build')).id;
            await context.fence();
            lease.assert();
            if (!this.scheduler.beginIntegrationCommit(attempt.attemptId, this.owner, { baseRevision: run.baseRevision, verifiedRevision, checkpointId })) throw new Error('Lost team commit ownership.');
            committing = true;
          },
        });
        const checks = 'verification' in result ? (result.verification.steps ?? []).map(step => ({
          id: step.command, status: step.status,
        })) : [];
        if (result.status === 'verified') {
          await context.recordVerification(result.verification).catch(() => {
            this.platform.logger.warn('Verified team output was published but engineer metadata could not refresh.', { runId: run.runId });
          });
          finish(true, { checks, sourceRevision: result.revision, previewUrl: result.preview.url,
            diff: result.changes.map(change => ({ path: change.path, action: change.action, patch: change.patch })),
            rollback: { checkpointId, status: 'available' } });
        } else {
          const detail = result.status === 'conflict' ? result.summary : 'The isolated Flutter verification did not pass.';
          finish(false, { checks, rollback: { status: 'preserved', detail: 'The previous verified preview was retained.' } }, detail);
        }
      });
    } catch (error) {
      const conflict = PlatformError.is(error) && (error.code === 'CONFLICT' || error.code === 'ENGINE_CAPACITY_EXCEEDED');
      const detail = committing ? 'Verification passed, but publication could not finish. Review the source checkpoint and transaction state.'
        : conflict ? 'The project is busy with another operation.' : 'Worker patches could not be verified and published.';
      finish(false, { checks: [], rollback: { status: committing ? 'review_required' : 'preserved' } }, detail,
        !committing && (conflict || this.stopping));
    } finally {
      lease.close();
      const current = this.scheduler.get(run.tenantId, run.runId);
      if (current && terminal.has(current.status)) this.closeMeter(current);
    }
  }
}
