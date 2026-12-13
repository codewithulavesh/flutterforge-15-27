/**
 * FlutterForgeBench agentic lane.
 *
 * Runs the real single-engineer runtime (LangGraph reasoning + tool loop +
 * isolated Flutter worker) against benchmark tasks. This driver performs no
 * model injection and no command substitution: every recorded result is the
 * runtime's own persisted state and tool evidence. A local OpenAI-compatible
 * provider is used when FLUTTERFORGE_OLLAMA_MODEL is set.
 *
 * Usage:
 *   FLUTTERFORGE_OLLAMA_MODEL=qwen3.5:4b FLUTTERFORGE_LLM_REASONING_EFFORT=none \
 *   node --import tsx/esm research/bench/run_agentic.ts \
 *     --tasks research/bench/tasks.json --out research/agent_runs/pilot \
 *     [--only B001] [--limit 4] [--offset 0] [--tier basic] \
 *     [--max-wall-ms 600000] [--max-model-calls 30]
 */
import '../../server/env.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from '../../server/platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../server/platform/storage/schema.js';
import { EngineerRuntime, type RuntimeIdentity } from '../../server/platform/engine/runtime.js';
import { resolveModelConfig } from '../../server/platform/engine/model.js';
import { redact } from '../../server/platform/engine/util.js';
import { DEFAULT_BUDGET } from '../../server/platform/engine/types.js';
import { evaluateProject, ensureWebScaffold } from './evaluate_project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

interface Task {
  id: string; tier: string; family: string; title: string; appName: string;
  prompt: string; entity: string; sampleValue: string; primaryAction: string;
  visibleTerms: string[]; requirements: string[];
}

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const tasksFile = arg('tasks', 'research/bench/tasks.json')!;
const outDir = path.resolve(repoRoot, arg('out', 'research/agent_runs/pilot')!);
const only = (arg('only') ?? '').split(',').map(value => value.trim()).filter(Boolean);
const tier = arg('tier');
const limit = Number(arg('limit', '0'));
const offset = Number(arg('offset', '0'));
const maxWallMs = Number(arg('max-wall-ms', String(10 * 60_000)));
const maxModelCalls = Number(arg('max-model-calls', '30'));
const maxToolCalls = Number(arg('max-tool-calls', '60'));

await fs.mkdir(outDir, { recursive: true });
const dataset = JSON.parse(await fs.readFile(path.resolve(repoRoot, tasksFile), 'utf8')) as { tasks: Task[] };
let tasks = dataset.tasks;
if (only.length) tasks = tasks.filter(task => only.includes(task.id));
if (tier) tasks = tasks.filter(task => task.tier === tier);
if (offset) tasks = tasks.slice(offset);
if (limit > 0) tasks = tasks.slice(0, limit);

const db = await Database.open({ file: path.join(outDir, 'control.sqlite') });
await db.migrate(PLATFORM_MIGRATIONS);
const runtime = await EngineerRuntime.create({ db, dataDir: outDir });
const config = resolveModelConfig(process.env);
const acceptanceSource = await fs.readFile(path.join(here, 'acceptance/acceptance_suite_v2_test.dart'), 'utf8');
const webScaffold = await ensureWebScaffold(outDir);

const manifest = {
  schemaVersion: 1,
  suite: 'FlutterForgeBench',
  lane: 'agentic',
  startedAt: new Date().toISOString(),
  gitCommit: await fs.readFile(path.join(repoRoot, '.git/HEAD'), 'utf8').then(value => value.trim()).catch(() => 'unavailable'),
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  model: config ? {
    provider: config.provider, model: config.model, baseUrl: config.baseUrl,
    fallbacks: config.fallbackModels, reasoningEffort: config.reasoningEffort ?? null,
    credentialConfigured: true,
  } : null,
  budget: { maxWallMs, maxModelCalls, maxToolCalls },
  taskIds: tasks.map(task => task.id),
  command: process.argv.slice(2),
};
await fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

const results: Record<string, unknown>[] = [];
for (const [index, task] of tasks.entries()) {
  const identity: RuntimeIdentity = { tenantId: 'research', actor: 'benchmark', projectId: task.id.toLowerCase() };
  const started = Date.now();
  const record: Record<string, unknown> = {
    taskId: task.id, tier: task.tier, family: task.family, configuration: 'B6-flutterforge-agentic',
    model: config?.model ?? null, startedAt: new Date().toISOString(),
  };
  let stateBefore: any = null;
  try {
    const prompt = [
      task.prompt,
      'Build this as a complete Flutter web application in the empty workspace.',
      'Do not ask clarifying questions. Use Material 3, responsive layouts, working controls and focused widget tests.',
      'When the requested behavior is implemented and verified, call complete_project with an honest summary and the observable acceptance checks you actually exercised.',
    ].join('\n');
    await runtime.start(identity, prompt, [], { maxWallMs, maxModelCalls, maxToolCalls });
    await runtime.wait(identity);
    const state = await runtime.state(identity);
    stateBefore = state;
    record.status = state.status;
    record.error = state.error ? redact(String(state.error)) : null;
    record.verification = state.verification ? {
      passed: state.verification.passed,
      skipped: state.verification.skipped ?? false,
      summary: state.verification.summary,
      errorCount: state.verification.errorCount,
      warningCount: state.verification.warningCount,
      steps: state.verification.steps ?? [],
      sourceRevision: state.verification.sourceRevision,
    } : null;
    record.usage = state.usage;
    record.changedFiles = (state.changedFiles ?? []).map((file: any) => ({ path: file.path, action: file.action }));
    record.preview = state.preview ? { status: state.preview.status, url: state.preview.url ?? null } : null;
    record.changedFileCount = record.changedFiles.length;
    record.durationMs = Date.now() - started;

    const events = await runtime.events.history(state.threadId, 0, 20000);
    const current = events.filter((event: any) => event.runId === state.runId);
    record.eventCounts = current.reduce((counts: Record<string, number>, event: any) => {
      counts[event.type] = (counts[event.type] ?? 0) + 1;
      return counts;
    }, {});
    record.toolCalls = current.filter((event: any) => event.type === 'tool_end').map((event: any) => ({
      name: event.tool, ok: event.ok, durationMs: event.durationMs,
      summary: event.summary ? String(event.summary).slice(0, 300) : undefined,
    }));
    record.verificationAttempts = current.filter((event: any) => event.type === 'verification').map((event: any) => ({
      passed: event.passed, errorCount: event.errorCount, warningCount: event.warningCount,
      summary: event.summary ? String(event.summary).slice(0, 300) : undefined,
    }));
    record.repairAttempts = record.verificationAttempts.filter((attempt: any) => attempt.passed === false).length;

    // Preserve the generated source for independent evaluation and audit.
    const snapshot = path.join(outDir, 'sources', task.id);
    await fs.rm(snapshot, { recursive: true, force: true });
    const files = await runtime.files(identity);
    for (const file of files) {
      if (!/^(lib|test|web)\//.test(file.path) && !['pubspec.yaml', 'analysis_options.yaml', 'README.md'].includes(file.path)) continue;
      const target = path.join(snapshot, file.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.content, 'utf8');
    }
    record.sourceSnapshot = path.relative(outDir, snapshot);

    // Independent evaluation: never trust the runtime's own verification.
    const evalRoot = path.join(outDir, 'evaluation', task.id);
    await fs.rm(evalRoot, { recursive: true, force: true });
    await fs.cp(snapshot, evalRoot, { recursive: true });
    const evaluation = await evaluateProject({
      projectRoot: evalRoot, task, acceptanceSource, webScaffold,
    });
    record.evaluation = evaluation;
    record.acceptance = evaluation.acceptance;
    record.outcome = evaluation.outcome;
    record.analysis = evaluation.analysis;
    record.source = evaluation.source;
    record.coverage = evaluation.coverage;
    record.toolchainMs = evaluation.toolchainMs;
    await fs.rm(evalRoot, { recursive: true, force: true }).catch(() => undefined);
  } catch (error) {
    record.status = 'driver_error';
    record.error = redact(error instanceof Error ? error.stack ?? error.message : String(error));
    record.durationMs = Date.now() - started;
  }
  record.finishedAt = new Date().toISOString();
  results.push(record);
  await fs.writeFile(path.join(outDir, 'results.jsonl'), results.map(item => JSON.stringify(item)).join('\n') + '\n');
  process.stderr.write(`[${index + 1}/${tasks.length}] ${task.id} ${record.status} ${Math.round(Number(record.durationMs) / 1000)}s files=${record.changedFileCount ?? 0} verified=${(record.verification as any)?.passed ?? false}\n`);

  // Remove the heavy worker copy after the source snapshot is retained.
  const projectRoot = runtime.projectRoot(identity);
  await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => undefined);
}

await fs.writeFile(path.join(outDir, 'summary.json'), JSON.stringify({
  manifest,
  attempted: results.length,
  completed: results.filter(item => item.status === 'completed').length,
  runtimeVerified: results.filter(item => (item.verification as any)?.passed === true).length,
  acceptancePassed: results.filter(item => (item.acceptance as any)?.passed === true).length,
  analyzed: results.filter(item => (item.outcome as any)?.analyzed === true).length,
  built: results.filter(item => (item.outcome as any)?.webBuildPassed === true).length,
  failed: results.filter(item => item.status === 'failed').length,
  timeouts: results.filter(item => item.status === 'timeout').length,
  driverErrors: results.filter(item => item.status === 'driver_error').length,
}, null, 2) + '\n');
await runtime.close();
db.close();
process.stderr.write(`wrote ${results.length} records to ${path.join(outDir, 'results.jsonl')}\n`);
