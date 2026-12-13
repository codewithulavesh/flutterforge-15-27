/** Real model + isolated Flutter acceptance test. No injected success fixtures. */
import '../server/env.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Database } from '../server/platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../server/platform/storage/schema.js';
import { createSandboxRunner } from '../server/platform/sandbox/index.js';
import { EngineerRuntime } from '../server/platform/engine/runtime.js';
import { seedCredentialsFromEnv } from '../server/credentials.js';
seedCredentialsFromEnv();
// Colima shares the home directory, but not macOS /var/folders temporary paths.
const acceptanceRoot = path.join(process.cwd(), '.flutterforge', 'acceptance');
await mkdir(acceptanceRoot, { recursive: true });
const root = await mkdtemp(path.join(acceptanceRoot, 'run-'));
const db = await Database.open({ file: path.join(root, 'control.sqlite') });
await db.migrate(PLATFORM_MIGRATIONS);
let runtime: EngineerRuntime | undefined;
let accepted = false;
try {
  // Fail before paid model calls when the required isolated worker is unavailable.
  await promisify(execFile)('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 15000 }).catch(() => { throw new Error('Acceptance preflight failed: Docker daemon is unavailable. Start the configured isolated worker; do not disable isolation.'); });
  runtime = await EngineerRuntime.create({ db, dataDir: root });
  const identity = { tenantId: 'acceptance', actor: 'acceptance', projectId: 'counter-app' };
  const projectRoot = path.join(root, 'engine', 'projects', runtime.threadId(identity));
  await mkdir(projectRoot, { recursive: true });
  const worker = await createSandboxRunner({ workspaceRoot: projectRoot, mode: 'docker', requireIsolation: true, network: 'bridge', limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 } });
  try {
    const check = await worker.runner.run({ argv: ['flutter', '--version'], timeoutMs: 120000 });
    console.log(JSON.stringify({ stage: 'worker-preflight', exitCode: check.exitCode, stdout: check.stdout, stderr: check.stderr }));
    if (check.exitCode !== 0) throw new Error('Acceptance preflight failed: the isolated Flutter worker cannot execute. No provider calls were made.');
  } finally { await worker.runner.dispose?.(); }
  let initialCheckpoint: string | undefined;
  for (const prompt of [
    'Create a small complete Flutter web counter app in this empty workspace. Use flutter create to bootstrap, then build a polished Material 3 screen titled Focus Counter with a working increment button. Include a widget test that taps it and checks the count. Use only Flutter SDK dependencies. When all requested behaviors and tests are implemented, call complete_project with a summary and acceptanceChecks to verify, publish the preview and finish. Do not ask questions.',
    'Change the title to Daily Focus and add a Reset button that resets the count to zero. Preserve the increment behavior. Update the widget test to verify reset, finish using complete_project with the requested acceptanceChecks to verify and refresh the preview.',
  ]) {
    await runtime.start(identity, prompt, [], { maxWallMs: 300_000, maxModelCalls: 30 });
    await runtime.wait(identity);
    const state = await runtime.state(identity);
    console.log(JSON.stringify({ status: state.status, error: state.error, files: state.changedFiles.length, verification: state.verification?.passed, usage: state.usage }));
    if (state.status !== 'completed' || !state.verification?.passed || !state.preview?.url) throw new Error('Live generation/build/preview acceptance failed.');
    if (!initialCheckpoint) initialCheckpoint = state.lastVerifiedCheckpoint?.id;
    const response = await fetch(state.preview.url);
    if (!response.ok || !(await response.text()).includes('flutter')) throw new Error('The compiled Flutter preview did not serve successfully.');
  }
  const files = await runtime.files(identity);
  if (!files.some(file => file.path.endsWith('.dart') && file.content.includes('Daily Focus'))) throw new Error('The follow-up change is missing.');
  if (!initialCheckpoint) throw new Error('Initial verified checkpoint was not recorded.');
  await runtime.restoreCheckpoint(identity, initialCheckpoint);
  await runtime.wait(identity);
  const restored = await runtime.state(identity);
  if (restored.status !== 'completed' || !restored.verification?.passed || !restored.preview?.url) throw new Error('Checkpoint restore verification failed.');
  const restoredFiles = await runtime.files(identity);
  if (!restoredFiles.some(file => file.path.endsWith('.dart') && file.content.includes('Focus Counter')) || restoredFiles.some(file => file.path.endsWith('.dart') && file.content.includes('Daily Focus'))) throw new Error('Checkpoint restoration did not restore initial source.');
  console.log(JSON.stringify({ stage: 'restored', checkpointId: initialCheckpoint, sourceRevision: restored.verification.sourceRevision, previewUrl: restored.preview.url }));
  accepted = true;
  console.log('PASS: live generation, verification, preview HTTP serving, follow-up edit and checkpoint restore. Browser interaction still needs separate validation.');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1;
} finally {
  await runtime?.close(); db.close();
  if (!accepted || process.env.FF_E2E_KEEP === '1') console.log(`Acceptance workspace retained: ${root}`);
  else await rm(root, { recursive: true, force: true });
}
