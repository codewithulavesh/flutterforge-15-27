/** Exercise the real isolated Flutter worker the way the engine does. */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createSandboxRunner } from '../../server/platform/sandbox/index.js';

const root = path.join(process.cwd(), '.flutterforge', 'acceptance', `worker-check-${process.pid}`);
await fs.mkdir(root, { recursive: true });
let runner: Awaited<ReturnType<typeof createSandboxRunner>>['runner'] | undefined;
try {
  const created = await createSandboxRunner({
    workspaceRoot: root,
    mode: 'docker',
    requireIsolation: true,
    network: 'bridge',
    limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 },
  });
  runner = created.runner;
  const result = await runner.run({ argv: ['flutter', '--version'], cwd: root, timeoutMs: 180_000 });
  console.log(JSON.stringify({
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    killed: result.killed,
    durationMs: result.durationMs,
    stdout: result.stdout?.slice(0, 600),
    stderr: result.stderr?.slice(0, 600),
  }, null, 2));
} finally {
  await runner?.dispose?.();
  await fs.rm(root, { recursive: true, force: true });
}
