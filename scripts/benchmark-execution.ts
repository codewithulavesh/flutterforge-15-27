import { performance } from 'node:perf_hooks';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TeamScheduler } from '../server/platform/teams/scheduler.js';

const percentile = (values: number[], fraction: number) => {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.max(0, Math.ceil(ordered.length * fraction) - 1)] ?? 0;
};

async function measure(concurrency: number, competingTenants = false, crash = false) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ff-execution-bench-'));
  const scheduler = new TeamScheduler({ file: path.join(directory, 'execution.sqlite'),
    globalWorkerLimit: concurrency, tenantWorkerLimit: concurrency, leaseMs: 1000, maxAttempts: 3 });
  const tenantCount = competingTenants ? 2 : 1;
  const target = tenantCount * 20;
  const cpu = process.cpuUsage();
  const started = performance.now();
  const queue: number[] = [];
  const latency: number[] = [];
  const databaseLatency: number[] = [];
  const inFlight = new Set<Promise<void>>();
  const tenantCompletions: Record<string, number> = {};
  let peak = 0;
  let completed = 0;
  let rejectedCompletions = 0;
  let peakRss = process.memoryUsage().rss;
  let crashed = false;
  let recovered = 0;
  const db = <T>(work: () => T): T => {
    const start = performance.now();
    try { return work(); } finally { databaseLatency.push(performance.now() - start); }
  };
  try {
    for (let index = 0; index < tenantCount; index++) {
      const tenantId = `tenant-${index}`;
      db(() => scheduler.enqueue({ tenantId, projectId: 'project', runId: 'run', baseRevision: 'synthetic-source',
        workerLimit: concurrency, assignments: Array.from({ length: 20 }, (_, task) => ({ id: `task-${task}`, role: 'synthetic' })) }));
    }
    while (completed < target) {
      recovered += db(() => scheduler.recoverExpired()).length;
      while (inFlight.size < concurrency) {
        const task = db(() => scheduler.claimNext(`worker-${completed}-${inFlight.size}`));
        if (!task) break;
        queue.push(task.queueWaitMs);
        if (crash && !crashed) { crashed = true; continue; }
        const taskStart = performance.now();
        const operation = (async () => {
          await delay(Number(task.assignmentId.split('-')[1]) % 2 ? 25 : 10);
          if (db(() => scheduler.complete({ ...task, result: { synthetic: true } }))) {
            completed++;
            tenantCompletions[task.tenantId] = (tenantCompletions[task.tenantId] ?? 0) + 1;
          } else rejectedCompletions++;
          latency.push(performance.now() - taskStart);
        })().finally(() => inFlight.delete(operation));
        inFlight.add(operation);
        peak = Math.max(peak, inFlight.size);
      }
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
      if (inFlight.size) await Promise.race(inFlight);
      else await delay(10);
      if (performance.now() - started > 30_000) throw new Error('Synthetic benchmark did not converge.');
    }
    const cpuUsed = process.cpuUsage(cpu);
    return { requestedConcurrency: concurrency, peakObservedTaskOverlap: peak, competingTenants, simulatedLostWorker: crash,
      taskCount: target, completed, tenantCompletions, recoveredLeases: recovered, rejectedCompletions,
      durationMs: performance.now() - started,
      taskLatencyMs: { p50: percentile(latency, .5), p95: percentile(latency, .95) },
      queueLatencyMs: { p50: percentile(queue, .5), p95: percentile(queue, .95) },
      databaseOperationMs: { p50: percentile(databaseLatency, .5), p95: percentile(databaseLatency, .95) },
      processCpuMs: { user: cpuUsed.user / 1000, system: cpuUsed.system / 1000 }, peakProcessRssBytes: peakRss,
      modelCalls: 0, inputTokens: 0, outputTokens: 0, modelCost: null, buildSuccessRate: null, conflictRate: null };
  } finally { scheduler.close(); await rm(directory, { recursive: true, force: true }); }
}

const results = [];
for (const concurrency of [1, 5, 10, 20]) results.push(await measure(concurrency));
results.push(await measure(5, true));
results.push(await measure(5, true, true));
const report = { measuredAt: new Date().toISOString(), workload: 'SQLite scheduler with synthetic asynchronous 10/25 ms timer tasks; no model, Flutter, network or sandbox execution',
  environment: { node: process.version, platform: process.platform, arch: process.arch, cpuCount: os.cpus().length }, results };
const output = process.argv[2];
if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n');
else process.stdout.write(JSON.stringify(report, null, 2) + '\n');
