/** Explicit live benchmark: a configured provider and real isolated Flutter worker only. */
import '../server/env.js';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { Database } from '../server/platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../server/platform/storage/schema.js';
import { EngineerRuntime, type RuntimeIdentity } from '../server/platform/engine/runtime.js';
import { DEFAULT_BUDGET } from '../server/platform/engine/types.js';
import { createSandboxRunner, DEFAULT_SANDBOX_IMAGE } from '../server/platform/sandbox/index.js';
import { resolveModelConfig } from '../server/platform/engine/model.js';
import { sourceRevision } from '../server/platform/engine/sourceRevision.js';
import { redact } from '../server/platform/engine/util.js';
import { reviewFiles } from '../server/platform/checks/runner.js';
import { seedCredentialsFromEnv, getCredentialBundle } from '../server/credentials.js';
import { PRODUCT_BENCHMARKS, productBenchmarkResult, classifyProductFailure, summarizeProductBenchmarks, renderProductBenchmarkMarkdown, type ProductRunEvidence } from '../server/platform/generation/quality/productBenchmarks.js';

const args = process.argv.slice(2);
const valued = new Set(['--case', '--max-wall-ms', '--max-model-calls', '--output']);
const flags = new Set(['--all', '--catalog']);
const options: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (options[arg] || (!valued.has(arg) && !flags.has(arg))) throw new Error(`Unknown or repeated argument: ${arg}`);
  if (valued.has(arg)) {
    if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${arg}`);
    options[arg] = args[++i];
  } else options[arg] = 'true';
}
if (options['--all'] && options['--case']) throw new Error('Choose --all or --case, not both.');
if (options['--catalog'] && (options['--all'] || options['--case'])) throw new Error('--catalog never invokes live services.');
const selected = options['--all'] ? [...PRODUCT_BENCHMARKS] : options['--case']
  ? PRODUCT_BENCHMARKS.filter(item => item.id === options['--case']) : [];
if (options['--case'] && !selected.length) throw new Error('Choose booking, inventory, dashboard, ecommerce, or tasks.');
const positive = (name: string, fallback: number, maximum: number) => {
  const value = Number(options[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > maximum) throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
  return value;
};
const budget = { maxWallMs: positive('--max-wall-ms', 600000, DEFAULT_BUDGET.maxWallMs), maxModelCalls: positive('--max-model-calls', 30, DEFAULT_BUDGET.maxModelCalls) };
const root = path.resolve(options['--output'] ?? path.join('.flutterforge', 'benchmarks', new Date().toISOString().replace(/[:.]/g, '-')));
await mkdir(root, { recursive: true });
if ((await readdir(root)).length) throw new Error('Benchmark output must be an empty directory to preserve prior evidence.');
const results = PRODUCT_BENCHMARKS.map(item => productBenchmarkResult(item.id));
const exec = promisify(execFile);
const git = async (argv: string[]) => exec('git', argv, { timeout: 5000 }).then(result => result.stdout.trim(), () => 'unavailable');
const manifest: Record<string, unknown> = {
  schemaVersion: 2, suite: 'flutterforge-product-v1', startedAt: new Date().toISOString(),
  gitCommit: await git(['rev-parse', 'HEAD']), gitWorkingTree: await git(['status', '--porcelain']),
  selectedCases: selected.map(item => item.id), budget, node: process.version,
  mode: selected.length ? 'live' : 'catalog', model: null, sandbox: null,
};
let preflight: { status: string; error?: string } = { status: selected.length ? 'pending' : 'not_run' };
let runtime: EngineerRuntime | undefined;
let db: Database | undefined;
let interrupted = false;
let currentIdentity: RuntimeIdentity | undefined;
const saveJson = (file: string, value: unknown) => writeFile(path.join(root, file), redact(JSON.stringify(value, null, 2)), 'utf8');
const save = async () => {
  await saveJson('report.json', { ...manifest, generatedAt: new Date().toISOString(), preflight, summary: summarizeProductBenchmarks(results), results });
  await writeFile(path.join(root, 'report.md'), renderProductBenchmarkMarkdown(results, preflight));
};
const cancel = () => {
  interrupted = true;
  if (runtime && currentIdentity) void runtime.control(currentIdentity, 'cancel').catch(() => undefined);
};
process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
await save();
try {
  if (selected.length) {
    seedCredentialsFromEnv();
    const credentials = getCredentialBundle();
    const config = resolveModelConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || credentials.openrouter, DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || credentials.deepseek });
    if (!config) throw new Error('Preflight: configure a server-side provider API key. No model calls were made.');
    manifest.model = { provider: config.provider, model: config.model, fallbacks: config.fallbackModels, endpointOrigin: new URL(config.baseUrl).origin, credentialConfigured: true, providerReachability: 'not_tested_before_generation' };
    const image = process.env.FLUTTERFORGE_SANDBOX_IMAGE || DEFAULT_SANDBOX_IMAGE;
    await exec('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 15000 });
    const imageInfo = await exec('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], { timeout: 15000 });
    const probeRoot = path.join(root, 'worker-preflight');
    await mkdir(probeRoot);
    const worker = await createSandboxRunner({ workspaceRoot: probeRoot, mode: 'docker', requireIsolation: true, network: 'bridge', limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 } });
    try {
      const check = await worker.runner.run({ argv: ['flutter', '--version', '--machine'], timeoutMs: 120000 });
      await saveJson('worker-preflight.json', check);
      if (check.exitCode !== 0 || check.killed || check.timedOut) throw new Error('Preflight: isolated Flutter SDK cannot execute. ' + redact((check.stderr || check.stdout).trim()).slice(0, 1200) + ' Check that Docker can see and write the host workspace as its non-root owner. No provider calls were made.');
      manifest.sandbox = { image, imageId: imageInfo.stdout.trim(), sdk: check.stdout.trim() };
    } finally { await worker.runner.dispose?.(); }
    db = await Database.open({ file: path.join(root, 'control.sqlite') });
    await db.migrate(PLATFORM_MIGRATIONS);
    runtime = await EngineerRuntime.create({ db, dataDir: root });
    preflight = { status: 'passed' }; await save();
  }
  for (const benchmark of selected) {
    if (interrupted) break;
    const identity = { tenantId: 'benchmarks', actor: 'benchmark-runner', projectId: benchmark.id };
    currentIdentity = identity;
    const directory = path.join(root, benchmark.id); await mkdir(directory);
    async function execute(stage: 'initial' | 'follow-up' | 'restore', start: () => Promise<unknown>, initialSource?: string): Promise<ProductRunEvidence> {
      const started = Date.now();
      let deadlineExceeded = false;
      const timeout = setTimeout(() => { deadlineExceeded = true; void runtime!.control(identity, 'cancel').catch(() => undefined); }, budget.maxWallMs);
      try {
        await start();
        if (deadlineExceeded || interrupted) await runtime!.control(identity, 'cancel');
        await runtime!.wait(identity);
        const state = await runtime!.state(identity);
        let previewServed = false;
        if (state.preview?.status === 'running' && state.preview.url) {
          const response = await fetch(state.preview.url, { signal: AbortSignal.timeout(10000) });
          previewServed = response.ok && (await response.text()).includes('flutter');
        }
        const events = await runtime!.events.history(state.threadId, 0, 10000);
        const currentEvents = events.filter(event => event.runId === state.runId);
        const actualSource = await sourceRevision(path.join(root, 'engine', 'projects', state.threadId));
        const verificationCurrent = state.verification?.passed === true && state.verification?.sourceRevision === actualSource;
        const scorecard = await reviewFiles({ projectId: benchmark.id, files: await runtime!.files(identity), prompt: benchmark.prompt });
        const scorecardPath = `${benchmark.id}/${stage}-source-quality.json`;
        await saveJson(scorecardPath, { advisory: true, sourceRevision: actualSource,
          scope: 'Deterministic source heuristics only. Not product behavior, visual quality or runtime security certification.', scorecard });
        const evidence: ProductRunEvidence = { runId: state.runId, status: deadlineExceeded ? 'timeout' : state.status,
          verificationPassed: verificationCurrent, previewServed, sourceRevision: actualSource,
          sourceRestored: stage === 'restore' ? initialSource === actualSource : undefined,
          sourceQuality: { advisory: true, score: scorecard.overallScore, verdict: scorecard.verdict, evidencePath: scorecardPath },
          checkpointId: state.lastVerifiedCheckpoint?.id, evidencePath: `${benchmark.id}/${stage}.json`,
          durationMs: Date.now() - started, modelCalls: state.usage?.modelCalls,
          promptTokens: state.usage?.promptTokens, completionTokens: state.usage?.completionTokens,
          repairAttempts: currentEvents.filter(event => event.type === 'verification' && event.passed === false).length,
          error: deadlineExceeded ? 'Benchmark stage wall-clock budget exhausted.' : state.error ?? undefined };
        evidence.failureClass = classifyProductFailure(evidence);
        await saveJson(`${benchmark.id}/${stage}.json`, { state, observedSourceRevision: actualSource, events: currentEvents, evidence });
        if (['awaiting_approval', 'paused', 'interrupted'].includes(state.status)) await runtime!.control(identity, 'cancel');
        return evidence;
      } catch (error) {
        const evidence: ProductRunEvidence = { status: deadlineExceeded ? 'timeout' : 'failed', durationMs: Date.now() - started, error: redact(error instanceof Error ? error.message : String(error)), evidencePath: `${benchmark.id}/${stage}.json` };
        evidence.failureClass = classifyProductFailure(evidence); await saveJson(`${benchmark.id}/${stage}.json`, { evidence }); return evidence;
      } finally { clearTimeout(timeout); }
    }
    const prompt = benchmark.prompt + '\nAcceptance criteria:\n' + benchmark.checks.join('\n') + '\nDeliver a coherent professional interface with domain-specific design tokens, functional controls, responsive layouts, meaningful empty/error states and focused behavior tests. Never fake external integrations. Finish via complete_project with honest implemented checks and limitations.';
    const initial = await execute('initial', () => runtime!.start(identity, prompt, [], budget));
    results[results.findIndex(item => item.caseId === benchmark.id)] = productBenchmarkResult(benchmark.id, initial); await save();
    const ready = (run?: ProductRunEvidence) => run?.status === 'completed' && run.verificationPassed && run.previewServed;
    const followUp = 'Improve empty states with a useful next action, preserving all workflows and persistence. Add a focused regression test. Finish via complete_project and report limitations.';
    const revision = !interrupted && ready(initial)
      ? await execute('follow-up', () => runtime!.start(identity, followUp, [], budget))
      : undefined;
    results[results.findIndex(item => item.caseId === benchmark.id)] = productBenchmarkResult(benchmark.id, initial, revision); await save();
    const restoration = !interrupted && ready(revision) && initial.checkpointId && initial.sourceRevision
      ? await execute('restore', () => runtime!.restoreCheckpoint(identity, initial.checkpointId!), initial.sourceRevision) : undefined;
    results[results.findIndex(item => item.caseId === benchmark.id)] = productBenchmarkResult(benchmark.id, initial, revision, restoration);
    await save(); console.log(`${benchmark.id}: build=${results.find(item => item.caseId === benchmark.id)!.build}, follow-up=${results.find(item => item.caseId === benchmark.id)!.reliability}, restore=${results.find(item => item.caseId === benchmark.id)!.restore}`);
  }
} catch (error) {
  preflight = { status: 'failed', error: redact(error instanceof Error ? error.message : String(error)) };
  process.exitCode = 2;
} finally {
  process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel);
  await runtime?.close(); db?.close(); manifest.finishedAt = new Date().toISOString(); await save();
  console.log('Benchmark report: ' + path.join(root, 'report.json'));
  console.log('Readable report: ' + path.join(root, 'report.md'));
}
if (interrupted) process.exitCode = 130;
else if (results.some(result => result.overall === 'fail')) process.exitCode = 1;
else if (!process.exitCode && selected.length && results.filter(result => selected.some(item => item.id === result.caseId)).some(result => result.overall !== 'pass')) process.exitCode = 3;
