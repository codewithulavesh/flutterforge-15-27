/** SQLite control-plane admission benchmark. No providers or Flutter execution. */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { Database } from '../server/platform/storage/database.js';
import { EngineAdmission } from '../server/platform/engine/admission.js';

const args = process.argv.slice(2);
if (args.some((arg, index) => arg !== '--out' && args[index - 1] !== '--out')) throw new Error('Usage: node --import tsx/esm scripts/benchmark-admission.ts [--out directory]');
const outIndex = args.indexOf('--out');
if (outIndex >= 0 && !args[outIndex + 1]) throw new Error('--out requires a directory');
const output = path.resolve(outIndex >= 0 ? args[outIndex + 1] : `docs/evidence/${new Date().toISOString().slice(0, 10)}-admission`);
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-admission-benchmark-'));
const handles: Database[] = [];
let now = Date.now();
const limits = { global: 4, perTenant: 2, leaseMs: 120000 };
try {
  for (let index = 0; index < 4; index++) handles.push(await Database.open({ file: path.join(temporary, 'control.sqlite') }));
  const controllers = handles.map(db => new EngineAdmission(db, limits, () => now));
  const active = async () => (await handles[0].get<{ count: number }>('SELECT COUNT(*) AS count FROM engineer_admission WHERE lease IS NOT NULL AND expires>?', now))!.count;
  const releaseAll = async () => {
    const rows = await handles[0].all<{ resource_id: string; lease: string }>('SELECT resource_id,lease FROM engineer_admission WHERE lease IS NOT NULL');
    for (const row of rows) await controllers[0].release(row.resource_id, row.lease);
  };
  async function burst(label: string, sharedTenant: boolean, expected: number) {
    const start = performance.now();
    const samples = await Promise.all(Array.from({ length: 20 }, async (_, index) => {
      const began = performance.now();
      try {
        await controllers[index % controllers.length].acquire(`${label}:project:${index}`, sharedTenant ? 'same-tenant' : `tenant:${index}`, `${label}:lease:${index}`);
        return { outcome: 'admitted', latencyMs: performance.now() - began };
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENGINE_CAPACITY_EXCEEDED') throw error;
        return { outcome: 'rejected', latencyMs: performance.now() - began };
      }
    }));
    const elapsedMs = performance.now() - start;
    const latencies = samples.map(sample => sample.latencyMs).sort((a, b) => a - b);
    const admitted = samples.filter(sample => sample.outcome === 'admitted').length;
    const activeClaims = await active();
    const passed = admitted === expected && activeClaims === expected;
    const result = { label, requests: samples.length, admitted, rejected: samples.length - admitted, activeClaims, expectedAdmissions: expected,
      elapsedMs, p50Ms: latencies[Math.ceil(latencies.length * .50) - 1], p95Ms: latencies[Math.ceil(latencies.length * .95) - 1], passed, samples };
    await releaseAll();
    return result;
  }
  const global = await burst('global-capacity', false, 4);
  const tenant = await burst('tenant-isolation', true, 2);
  const recovery = await burst('after-release', false, 4);
  await controllers[0].acquire('ttl-fencing', 'tenant', 'expired-owner');
  now += limits.leaseMs + 1;
  const oldOwnerRenewed = await controllers[1].renew('ttl-fencing', 'expired-owner');
  await controllers[2].acquire('ttl-fencing', 'tenant', 'replacement-owner');
  await controllers[0].release('ttl-fencing', 'expired-owner');
  const replacementStillOwned = await controllers[3].renew('ttl-fencing', 'replacement-owner');
  const ttl = { simulatedLeaseExpiry: true, oldOwnerRenewed, replacementStillOwned, passed: !oldOwnerRenewed && replacementStillOwned };
  await releaseAll();
  const finalActiveClaims = await active();
  const passed = [global, tenant, recovery, ttl].every(item => item.passed) && finalActiveClaims === 0;
  const report = { schemaVersion: 1, benchmark: 'sqlite-engine-admission', generatedAt: new Date().toISOString(),
    scope: 'Single host, one Node process, four independent SQLite connections, 20 simultaneous async claims per burst. No model calls, Flutter builds, browser work or multi-host scheduling.',
    node: process.version, platform: `${process.platform}/${process.arch}`, limits,
    interpretation: 'Small deterministic overload/correctness workload. Latency percentiles are descriptive for this local sample, not a production capacity or generation-throughput SLO.',
    bursts: [global, tenant, recovery], ttl, finalActiveClaims, passed };
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  const markdown = `# Engine admission benchmark\n\nRecorded ${report.generatedAt}. Result: **${passed ? 'PASS' : 'FAIL'}**.\n\n${report.scope}\n\nGlobal capacity ${limits.global}; per-tenant capacity ${limits.perTenant}. Claims stay held throughout each burst, then release.\n\n| Burst | Requests | Admitted | Rejected | p50 ms | p95 ms | Result |\n| --- | ---: | ---: | ---: | ---: | ---: | --- |\n${report.bursts.map(row => `| ${row.label} | ${row.requests} | ${row.admitted} | ${row.rejected} | ${row.p50Ms.toFixed(3)} | ${row.p95Ms.toFixed(3)} | ${row.passed ? 'PASS' : 'FAIL'} |`).join('\n')}\n\nSimulated expired-owner fencing: ${ttl.passed ? 'PASS' : 'FAIL'}. Final active claims: ${finalActiveClaims}.\n\n${report.interpretation}\n`;
  await fs.writeFile(path.join(output, 'report.md'), markdown);
  console.log(markdown);
  console.log(`Reports: ${output}`);
  if (!passed) process.exitCode = 1;
} finally {
  for (const db of handles) db.close();
  await fs.rm(temporary, { recursive: true, force: true });
}
