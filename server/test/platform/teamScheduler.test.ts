import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import { TeamScheduler, type TeamAssignmentInput, type TeamSchedulerOptions } from '../../platform/teams/scheduler.js';

const independent: TeamAssignmentInput[] = [
  { id: 'ui', role: 'Interface engineer', task: 'Implement the home screen.' },
  { id: 'data', role: 'Data engineer', task: 'Implement the state model.' },
  { id: 'tests', role: 'Test engineer' },
  { id: 'accessibility', role: 'Accessibility engineer' },
  { id: 'visual', role: 'Visual review engineer' },
];

function fixture(t: TestContext, overrides: Partial<TeamSchedulerOptions> = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'flutterforge-team-scheduler-'));
  let now = 1000;
  const options: TeamSchedulerOptions = {
    file: path.join(directory, 'scheduler.sqlite'),
    globalWorkerLimit: 6,
    tenantWorkerLimit: 4,
    leaseMs: 100,
    now: () => now,
    ...overrides,
  };
  const schedulers = new Set<TeamScheduler>();
  function open() {
    const scheduler = new TeamScheduler(options);
    schedulers.add(scheduler);
    return scheduler;
  }
  function close(scheduler: TeamScheduler) {
    schedulers.delete(scheduler);
    scheduler.close();
  }
  t.after(() => {
    for (const scheduler of schedulers) scheduler.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { options, open, close, advance: (ms: number) => { now += ms; } };
}

function schedule(scheduler: TeamScheduler, tenantId = 'alpha', runId = 'run-1', workerLimit = 2,
  assignments: readonly TeamAssignmentInput[] = independent.slice(0, 2), projectId = runId) {
  return scheduler.enqueue({
    tenantId, runId, projectId, workerLimit, assignments, baseRevision: 'rev-7',
    metadata: { actor: 'builder', reservationId: 'reservation-7', prompt: 'Build Flutter app.' },
  });
}

function claim(scheduler: TeamScheduler, tenantId = 'alpha', runId = 'run-1', workerId = 'worker-1') {
  return scheduler.claim({ tenantId, runId, workerId });
}

test('enforces dependencies and persists distinct attempts, roles, base revision and result', (t) => {
  const { open, advance, close } = fixture(t);
  const scheduler = open();
  schedule(scheduler, 'alpha', 'run-1', 2, [
    ...independent.slice(0, 2),
    { ...independent[2], dependsOn: ['ui', 'data'] },
  ]);

  advance(5);
  const first = claim(scheduler)!;
  const second = claim(scheduler, 'alpha', 'run-1', 'worker-2')!;
  assert.equal(first.assignmentId, 'ui');
  assert.equal(first.baseRevision, 'rev-7');
  assert.equal(first.role, 'Interface engineer');
  assert.equal(first.task, 'Implement the home screen.');
  assert.equal(first.queueWaitMs, 5);
  assert.notEqual(first.attemptId, second.attemptId);
  assert.equal(second.assignmentId, 'data');
  assert.equal(claim(scheduler), null);
  assert.equal(claim(scheduler, 'other'), null);

  assert.equal(scheduler.complete({ ...first, workerId: 'imposter', result: 'wrong' }), false);
  assert.equal(scheduler.complete({ ...first, result: { files: ['lib/home.dart'] } }), true);
  assert.equal(scheduler.complete({ ...first, result: 'duplicate' }), false);
  assert.equal(claim(scheduler), null);

  close(scheduler);
  const reopened = open();
  assert.equal(reopened.complete({ ...second, result: ['data'] }), true);
  const third = claim(reopened)!;
  assert.deepEqual(third.dependsOn, ['data', 'ui']);
  assert.equal(reopened.complete({ ...third, result: ['tests'] }), true);
  const snapshot = reopened.get('alpha', 'run-1')!;
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.baseRevision, 'rev-7');
  assert.deepEqual(snapshot.assignments[0].result, { files: ['lib/home.dart'] });
  assert.equal(snapshot.assignments[1].attempts[0].attemptId, second.attemptId);
  assert.equal(reopened.get('other', 'run-1'), undefined);
});

test('rejects cyclic dependencies and prevents dependents from dispatching after a failed prerequisite', (t) => {
  const scheduler = fixture(t).open();
  assert.throws(() => schedule(scheduler, 'alpha', 'bad', 2, [
    { ...independent[0], dependsOn: ['data'] },
    { ...independent[1], dependsOn: ['ui'] },
  ]), /cycle/);

  schedule(scheduler, 'alpha', 'run-1', 2, [
    independent[0],
    { ...independent[1], dependsOn: ['ui'] },
    { ...independent[2], dependsOn: ['data'] },
  ]);
  const first = claim(scheduler)!;
  assert.equal(scheduler.fail({ ...first, error: 'Worker validation failed.' }), true);
  assert.equal(claim(scheduler), null);
  assert.deepEqual(scheduler.get('alpha', 'run-1')?.assignments.map(({ status }) => status), ['failed', 'blocked', 'blocked']);
  assert.equal(scheduler.get('alpha', 'run-1')?.status, 'failed');
});

test('expires orphaned attempts after restart and rejects stale worker completion', (t) => {
  const { open, advance, close } = fixture(t);
  const scheduler = open();
  schedule(scheduler);
  const initial = claim(scheduler)!;
  close(scheduler);
  advance(101);

  const reopened = open();
  assert.deepEqual(reopened.listActiveScopes(), [{ tenantId: 'alpha', runId: 'run-1', projectId: 'run-1' }]);
  assert.equal(reopened.heartbeat(initial.attemptId, initial.workerId), false);
  assert.equal(reopened.complete({ ...initial, result: 'late' }), false);
  assert.deepEqual(reopened.recoverExpired().map(({ attemptId }) => attemptId), [initial.attemptId]);
  assert.deepEqual(reopened.recoverExpired(), []);
  const other = claim(reopened)!;
  assert.equal(other.assignmentId, 'data');
  const retry = claim(reopened)!;
  assert.equal(retry.assignmentId, initial.assignmentId);
  assert.equal(retry.attemptNumber, 2);
  assert.notEqual(retry.attemptId, initial.attemptId);
  assert.equal(reopened.fail({ ...retry, error: 'Retry failed.', retryable: true }), true);
  assert.equal(reopened.complete({ ...other, result: [] }), true);
  assert.equal(reopened.get('alpha', 'run-1')?.status, 'failed');
  assert.equal(reopened.listActiveScopes().length, 0);
});

test('enforces project tenancy, queue bounds and coherent scheduler settings across handles', (t) => {
  const { open, options } = fixture(t, { globalRunLimit: 3, tenantRunLimit: 2 });
  const first = open();
  const second = open();
  const initial = schedule(first);
  assert.throws(() => schedule(second), { code: 'TEAM_RUN_EXISTS' });
  assert.deepEqual(second.get('alpha', 'run-1'), initial);
  assert.throws(() => schedule(second, 'alpha', 'run-2', 2, independent, 'run-1'), { code: 'TEAM_PROJECT_BUSY' });
  schedule(second, 'beta', 'run-1');
  schedule(first, 'alpha', 'run-2');
  assert.throws(() => schedule(first, 'alpha', 'run-3'), { code: 'RATE_LIMITED' });
  assert.throws(() => schedule(second, 'gamma', 'run-1'), { code: 'RATE_LIMITED' });
  assert.equal(second.latest('alpha', 'run-1')?.runId, 'run-1');
  assert.equal(second.latest('beta', 'run-1')?.tenantId, 'beta');
  assert.throws(() => new TeamScheduler({ ...options, globalWorkerLimit: 7 }), { code: 'TEAM_LIMIT_CONFIGURATION_CONFLICT' });
  assert.equal(second.cancel('alpha', 'run-1')?.status, 'canceled');
  schedule(second, 'alpha', 'run-3', 2, independent, 'run-1');
  assert.equal(first.latest('alpha', 'run-1')?.runId, 'run-3');
});

test('dispatches at most four workers per Team build and enforces tenant and global limits until cancellation settles', (t) => {
  const { open, advance } = fixture(t);
  const first = open();
  const second = open();
  schedule(first, 'alpha', 'primary', 4, independent);
  schedule(second, 'alpha', 'secondary', 4, independent);
  schedule(second, 'beta', 'primary', 4, independent);
  const alpha = Array.from({ length: 4 }, (_, index) => claim(first, 'alpha', 'primary', `a-${index}`)!);
  assert.deepEqual(alpha.map(({ assignmentId }) => assignmentId), independent.slice(0, 4).map(({ id }) => id));
  assert.equal(claim(second, 'alpha', 'primary'), null);
  assert.equal(claim(second, 'alpha', 'secondary'), null);
  const beta = Array.from({ length: 2 }, (_, index) => claim(second, 'beta', 'primary', `b-${index}`)!);
  assert.ok(beta.every(Boolean));
  assert.equal(claim(first, 'beta', 'primary'), null);

  advance(40);
  assert.equal(second.cancel('alpha', 'primary')?.status, 'canceling');
  assert.equal(first.heartbeat(alpha[0].attemptId, alpha[0].workerId), false);
  assert.equal(claim(first, 'alpha', 'secondary'), null);
  assert.equal(claim(second, 'beta', 'primary'), null);
  assert.equal(first.complete({ ...alpha[0], result: 'discarded because canceled' }), true);

  const queued = claim(second, 'beta', 'primary')!;
  assert.equal(queued.queueWaitMs, 40);
  assert.equal(claim(second, 'alpha', 'secondary'), null);
  for (const attempt of alpha.slice(1)) assert.equal(first.fail({ ...attempt, error: 'Canceled' }), true);
  assert.equal(second.get('alpha', 'primary')?.status, 'canceled');
  assert.equal(second.get('alpha', 'primary')?.assignments[0].result, undefined);
  assert.equal(claim(second, 'alpha', 'secondary')?.queueWaitMs, 40);
});

test('serializes simultaneous dispatch from separate worker threads sharing the database', async (t) => {
  const { open, options } = fixture(t);
  const owner = open();
  schedule(owner, 'alpha', 'primary', 4, independent);
  schedule(owner, 'alpha', 'secondary', 4, independent);
  schedule(owner, 'beta', 'primary', 4, independent);
  const shared = new SharedArrayBuffer(4);
  const moduleUrl = new URL('../../platform/teams/scheduler.ts', import.meta.url).href;
  const scopes = [
    { tenantId: 'alpha', runId: 'primary' },
    { tenantId: 'alpha', runId: 'secondary' },
    { tenantId: 'beta', runId: 'primary' },
  ];
  const workers = scopes.map((scope) => new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    const { tsImport } = require('tsx/esm/api');
    tsImport(workerData.moduleUrl, workerData.parentUrl).then(({ TeamScheduler }) => {
      const scheduler = new TeamScheduler({ ...workerData.settings, now: () => 1000 });
      const ready = new Int32Array(workerData.shared);
      Atomics.add(ready, 0, 1);
      Atomics.notify(ready, 0);
      while (Atomics.load(ready, 0) < workerData.threadCount) {
        const count = Atomics.load(ready, 0);
        if (count < workerData.threadCount) Atomics.wait(ready, 0, count, 3000);
      }
      const started = Array.from({ length: 5 }, (_, index) => scheduler.claim({
        ...workerData.scope, workerId: \`worker-\${index}\`,
      })).filter(Boolean);
      scheduler.close();
      parentPort.postMessage(started.length);
    }).catch((error) => { throw error; });
  `, {
    eval: true,
    workerData: {
      moduleUrl, parentUrl: import.meta.url, shared, scope, threadCount: scopes.length,
      settings: {
        file: options.file, leaseMs: options.leaseMs,
        globalWorkerLimit: options.globalWorkerLimit, tenantWorkerLimit: options.tenantWorkerLimit,
      },
    },
  }));
  t.after(() => Promise.all(workers.map((worker) => worker.terminate())));
  const [alphaFirst, alphaSecond, betaFirst] = await Promise.all(workers.map((worker) => new Promise<number>((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => { if (code !== 0) reject(new Error(`Claim worker exited with code ${code}`)); });
  })));
  assert.ok(alphaFirst + alphaSecond <= 4);
  assert.ok(betaFirst <= 4);
  assert.equal(alphaFirst + alphaSecond + betaFirst, 6);
});

test('fences integration, retries pre-commit contention and prevents cancellation after commit starts', (t) => {
  const { open, advance } = fixture(t);
  const first = open();
  const second = open();
  const scope = { runId: 'run-1', tenantId: 'alpha', workerId: 'integrator' };
  schedule(first);
  assert.equal(first.claimIntegration(scope), null);
  assert.equal(first.complete({ ...claim(first)!, result: 'ui' }), true);
  assert.equal(first.complete({ ...claim(second)!, result: 'data' }), true);
  const initial = first.claimIntegration(scope)!;
  assert.equal(second.claimIntegration(scope), null);
  assert.equal(second.finalizeIntegration({ ...initial, succeeded: true }), false);
  assert.equal(first.finalizeIntegration({ ...initial, succeeded: false, retryable: true, error: 'Project busy' }), true);

  const retry = second.claimIntegration(scope)!;
  advance(10);
  assert.equal(retry.attemptNumber, 2);
  assert.equal(first.beginIntegrationCommit(initial.attemptId, initial.workerId), false);
  assert.equal(first.beginIntegrationCommit(retry.attemptId, 'imposter'), false);
  assert.equal(first.beginIntegrationCommit(retry.attemptId, retry.workerId), true);
  assert.equal(second.get('alpha', 'run-1')?.status, 'committing');
  assert.throws(() => second.cancel('alpha', 'run-1'), { code: 'TEAM_COMMIT_IN_PROGRESS' });
  assert.equal(second.finalizeIntegration({ ...retry, succeeded: true, result: { verifiedRevision: 'rev-8' } }), true);
  assert.equal(first.finalizeIntegration({ ...retry, succeeded: true }), false);
  assert.equal(first.get('alpha', 'run-1')?.status, 'succeeded');
  assert.deepEqual(first.get('alpha', 'run-1')?.integrationResult, { verifiedRevision: 'rev-8' });
  assert.equal(first.listActive().length, 0);
});

test('cancellation and lease expiry fence integration promotion, and uncertain commits cannot retry automatically', (t) => {
  const { open, advance } = fixture(t);
  const scheduler = open();
  function ready(runId: string) {
    schedule(scheduler, 'alpha', runId);
    for (const assignment of independent.slice(0, 2)) {
      assert.equal(scheduler.complete({ ...claim(scheduler, 'alpha', runId)!, result: assignment.id }), true);
    }
    return { tenantId: 'alpha', runId, workerId: 'checker' };
  }

  const canceledScope = ready('canceled');
  const canceled = scheduler.claimIntegration(canceledScope)!;
  assert.equal(scheduler.cancel('alpha', 'canceled')?.status, 'canceling');
  assert.equal(scheduler.heartbeatIntegration(canceled.attemptId, canceled.workerId), false);
  assert.equal(scheduler.beginIntegrationCommit(canceled.attemptId, canceled.workerId), false);
  assert.equal(scheduler.finalizeIntegration({ ...canceled, succeeded: false, retryable: true }), true);
  assert.equal(scheduler.get('alpha', 'canceled')?.status, 'canceled');

  const expiredScope = ready('expired');
  const expired = scheduler.claimIntegration(expiredScope)!;
  advance(101);
  scheduler.recoverExpired();
  assert.equal(scheduler.beginIntegrationCommit(expired.attemptId, expired.workerId), false);
  const retry = scheduler.claimIntegration(expiredScope)!;
  assert.equal(retry.attemptNumber, 2);

  const commitScope = ready('uncertain');
  const committing = scheduler.claimIntegration(commitScope)!;
  assert.equal(scheduler.beginIntegrationCommit(committing.attemptId, committing.workerId), true);
  advance(101);
  scheduler.recoverExpired();
  assert.equal(scheduler.claimIntegration(commitScope), null);
  assert.equal(scheduler.get('alpha', 'uncertain')?.status, 'failed');
  assert.match(scheduler.get('alpha', 'uncertain')?.integrationError ?? '', /Reconcile/);
});

test('retains verification evidence when a final integration fails', (t) => {
  const scheduler = fixture(t).open();
  schedule(scheduler);
  assert.equal(scheduler.complete({ ...claim(scheduler)!, result: 'ui' }), true);
  assert.equal(scheduler.complete({ ...claim(scheduler)!, result: 'data' }), true);
  const integration = scheduler.claimIntegration({ tenantId: 'alpha', runId: 'run-1', workerId: 'checker' })!;
  const evidence = { checks: [{ id: 'analyze', status: 'failed' }], rollback: { status: 'preserved' } };
  assert.equal(scheduler.finalizeIntegration({ ...integration, succeeded: false, error: 'Analysis failed', result: evidence }), true);
  assert.equal(scheduler.get('alpha', 'run-1')?.status, 'failed');
  assert.deepEqual(scheduler.get('alpha', 'run-1')?.integrationResult, evidence);
  assert.equal(scheduler.listActiveScopes().length, 0);
});

test('recovery retains verified revision and rollback checkpoint after a fenced commit starts', t => {
  const f = fixture(t);
  const scheduler = f.open();
  schedule(scheduler);
  for (const workerId of ['first', 'second']) {
    const task = claim(scheduler, 'alpha', 'run-1', workerId)!;
    assert.ok(scheduler.complete({ ...task, result: [] }));
  }
  const integration = scheduler.claimIntegration({ tenantId: 'alpha', runId: 'run-1', workerId: 'publish' })!;
  const intent = { baseRevision: 'rev-7', verifiedRevision: 'rev-8', checkpointId: 'checkpoint-7' };
  assert.equal(scheduler.beginIntegrationCommit(integration.attemptId, 'publish', { ...intent, baseRevision: 'obsolete' }), false);
  assert.ok(scheduler.beginIntegrationCommit(integration.attemptId, 'publish', intent));
  f.close(scheduler);
  f.advance(101);
  const recovered = f.open();
  recovered.recoverExpired();
  const run = recovered.get('alpha', 'run-1')!;
  assert.equal(run.status, 'failed');
  assert.deepEqual({ ...run.integrationAttempts[0].intent }, intent);
  assert.equal(recovered.claimIntegration({ tenantId: 'alpha', runId: 'run-1', workerId: 'other' }), null);
});
