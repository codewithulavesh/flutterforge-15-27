/**
 * Baseline B1: the stock Flutter counter application.
 *
 * `flutter create` is the default starting point offered by the toolchain. It is
 * evaluated unchanged against every benchmark task: no task text, entity or
 * requirement reaches the generator. This estimates what a competent developer
 * gets for free before any task-specific engineering.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateProject, ensureWebScaffold, run } from './evaluate_project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const outDir = path.resolve(repoRoot, process.env.B1_OUT ?? 'research/results/baselines/b1_template');
const tasksFile = process.argv.includes('--tasks')
  ? process.argv[process.argv.indexOf('--tasks') + 1]
  : 'research/bench/subnets/strat21.json';
const acceptanceSource = await fs.readFile(path.join(here, 'acceptance/acceptance_suite_v2_test.dart'), 'utf8');

interface Task {
  id: string; tier: string; family: string; title: string; appName: string; prompt: string;
  entity: string; sampleValue: string; primaryAction: string; visibleTerms: string[]; requirements: string[];
}

const dataset = JSON.parse(await fs.readFile(path.resolve(repoRoot, tasksFile), 'utf8')) as { tasks: Task[] };
await fs.mkdir(outDir, { recursive: true });
const webScaffold = await ensureWebScaffold(outDir);
const template = path.join(outDir, 'template');
if (!(await fs.stat(path.join(template, 'lib', 'main.dart')).catch(() => null))) {
  await fs.rm(template, { recursive: true, force: true });
  await fs.mkdir(template, { recursive: true });
  const created = await run('flutter', ['create', '--platforms=web', '--project-name', 'template_app', '.'], template, 600_000);
  if (created.exitCode !== 0) throw new Error(`flutter create failed: ${created.stderrTail}`);
}

const results: Record<string, unknown>[] = [];
for (const [index, task] of dataset.tasks.entries()) {
  const started = Date.now();
  const projectRoot = path.join(outDir, 'projects', task.id);
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.cp(template, projectRoot, { recursive: true });
  const record: Record<string, unknown> = {
    taskId: task.id, tier: task.tier, family: task.family,
    configuration: 'B1-flutter-template', generationMs: 0, startedAt: new Date().toISOString(),
  };
  try {
    record.evaluation = await evaluateProject({ projectRoot, task, acceptanceSource, webScaffold });
    record.acceptance = (record.evaluation as any).acceptance;
    record.outcome = (record.evaluation as any).outcome;
    record.analysis = (record.evaluation as any).analysis;
    record.source = (record.evaluation as any).source;
    record.toolchainMs = (record.evaluation as any).toolchainMs;
  } catch (error) {
    record.status = 'driver_error';
    record.error = error instanceof Error ? error.message : String(error);
  }
  record.durationMs = Date.now() - started;
  record.finishedAt = new Date().toISOString();
  results.push(record);
  await fs.writeFile(path.join(outDir, 'results.jsonl'), results.map((item) => JSON.stringify(item)).join('\n') + '\n');
  process.stderr.write(`[${index + 1}/${dataset.tasks.length}] ${task.id} acceptance=${JSON.stringify((record.acceptance as any)?.passed)} ${Math.round(Number(record.durationMs) / 1000)}s\n`);
  await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => undefined);
}
process.stderr.write(`wrote ${results.length} records to ${path.join(outDir, 'results.jsonl')}\n`);
