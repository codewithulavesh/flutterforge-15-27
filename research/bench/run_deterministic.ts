/**
 * FlutterForgeBench driver: deterministic generation lane (configuration B4).
 *
 * For every benchmark task the driver
 *   1. compiles the natural-language prompt into an AppSpec and emits the project
 *      with FlutterForge's own deterministic pipeline
 *      (`server/platform/generation`), which needs no model provider,
 *   2. materialises the project on disk and adds the platform scaffolding with
 *      the real Flutter toolchain,
 *   3. runs the objective engineering gates (`pub get`, `dart format`,
 *      `dart analyze`, `flutter test`, `flutter build web`),
 *   4. runs the independent acceptance suite (evaluator-authored), and
 *   5. writes one raw JSON record per task to a JSONL file.
 *
 * Usage:
 *   node --import tsx/esm research/bench/run_deterministic.ts \
 *     --tasks research/bench/tasks.json --out research/results/raw/deterministic.jsonl \
 *     [--only B001,I001] [--limit 5] [--workers 3] [--workroot /tmp/ffbench]
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { compileSpec } from '../../server/platform/generation/spec/compiler.js';
import { emitProject } from '../../server/platform/generation/emit/index.js';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
let FORCE_DOMAIN: string | undefined;
let CONFIG_LABEL = 'B4-flutterforge-deterministic';

interface Task {
  id: string; tier: string; family: string; title: string; appName: string;
  prompt: string; entity: string; sampleValue: string; primaryAction: string;
  visibleTerms: string[]; requirements: string[];
}

interface StepResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  stdoutTail: string;
  stderrTail: string;
  /** Full stdout, kept for machine-readable reporter output. */
  stdout?: string;
}

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

function packageNameFor(task: Task): string {
  return `${task.appName.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}_bench`;
}

async function run(command: string, argv: string[], cwd: string, timeoutMs: number, env?: NodeJS.ProcessEnv): Promise<StepResult> {
  const startedAt = Date.now();
  return new Promise<StepResult>((resolve) => {
    const child = spawn(command, argv, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        command: [command, ...argv].join(' '),
        exitCode: code,
        durationMs: Date.now() - startedAt,
        timedOut,
        stdoutTail: stdout.slice(-6000),
        stderrTail: stderr.slice(-3000),
        stdout: stdout.length > 4_000_000 ? stdout.slice(-4_000_000) : stdout,
      });
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({
        command: [command, ...argv].join(' '),
        exitCode: -1,
        durationMs: Date.now() - startedAt,
        timedOut,
        stdoutTail: String(error),
        stderrTail: '',
      });
    });
  });
}

/** Parse the machine-readable reporter output of `flutter test`. */
function parseFlutterTestJson(stdout: string): { passed: number; failed: number; skipped: number; errors: string[] } {
  let passed = 0, failed = 0, skipped = 0;
  const errors: string[] = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let event: any;
    try { event = JSON.parse(trimmed); } catch { continue; }
    if (event.type === 'testDone' && !event.hidden) {
      if (event.result === 'success') passed++;
      else if (event.result === 'skipped') skipped++;
      else {
        failed++;
        if (event.error) errors.push(String(event.error).slice(0, 300));
      }
    }
    if (event.type === 'error' && event.error) errors.push(String(event.error).slice(0, 300));
  }
  return { passed, failed, skipped, errors };
}

/** Extract the acceptance payload emitted by the independent suite. */
function parseAcceptance(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split('\n').map((line) => line.trim());
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].includes('FF_ACCEPTANCE_BEGIN')) continue;
    // The marker may arrive inside a reporter "print" event payload.
    for (let cursor = index; cursor < Math.min(index + 4, lines.length); cursor++) {
      const candidate = lines[cursor];
      const jsonStart = candidate.indexOf('{"taskId"');
      if (jsonStart >= 0) {
        const raw = candidate.slice(jsonStart);
        try { return JSON.parse(raw.replace(/"\}$/, '"}')) as Record<string, unknown>; } catch { /* keep scanning */ }
      }
      const escaped = candidate.match(/FF_ACCEPTANCE_BEGIN\\n(\{.*?\})\\nFF_ACCEPTANCE_END/);
      if (escaped) {
        try { return JSON.parse(escaped[1].replace(/\\"/g, '"')) as Record<string, unknown>; } catch { /* keep scanning */ }
      }
    }
  }
  return null;
}

/** Count Dart source lines, files and rough size metrics. */
async function sourceStats(root: string): Promise<{ files: number; dartFiles: number; lines: number; dartLines: number; chars: number }> {
  let files = 0, dartFiles = 0, lines = 0, dartLines = 0, chars = 0;
  const skip = new Set(['.dart_tool', 'build', '.git', 'web', 'android', 'ios', 'macos', 'linux', 'windows', 'coverage']);
  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (skip.has(entry.name) || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full); continue; }
      files++;
      const text = await fs.readFile(full, 'utf8').catch(() => '');
      const count = text === '' ? 0 : text.split('\n').length;
      lines += count;
      chars += text.length;
      if (entry.name.endsWith('.dart')) { dartFiles++; dartLines += count; }
    }
  }
  await walk(root);
  return { files, dartFiles, lines, dartLines, chars };
}

/** Run the analyzer with JSON output to classify diagnostics precisely. */
async function analyzeJson(projectRoot: string): Promise<{ errors: number; warnings: number; infos: number; codes: Record<string, number> }> {
  const result = await run('dart', ['analyze', '--format', 'json'], projectRoot, 240_000);
  let errors = 0, warnings = 0, infos = 0;
  const codes: Record<string, number> = {};
  const full = result.stdout ?? result.stdoutTail;
  const start = full.indexOf('{');
  if (start >= 0) {
    try {
      const payload = JSON.parse(full.slice(start));
      for (const diagnostic of payload.diagnostics ?? []) {
        if (diagnostic.severity === 'ERROR') errors++;
        else if (diagnostic.severity === 'WARNING') warnings++;
        else infos++;
        codes[diagnostic.code] = (codes[diagnostic.code] ?? 0) + 1;
      }
    } catch { /* analyzer output unavailable */ }
  }
  return { errors, warnings, infos, codes };
}

/** Materialise the web/ scaffolding once and copy it into every project.
 * `flutter create` would otherwise add its own widget_test.dart, which the
 * deterministic emitter does not produce, and which would pollute the measured
 * test results with a template artefact. */
async function ensureWebScaffold(workroot: string): Promise<string> {
  const scaffold = path.join(workroot, '_scaffold');
  const marker = path.join(scaffold, 'web', 'index.html');
  if (await fs.stat(marker).catch(() => null)) return path.join(scaffold, 'web');
  // Build in a private directory first: parallel workers must never observe or
  // delete a half-created scaffold while `flutter create` is still writing it.
  const temp = `${scaffold}.tmp-${process.pid}`;
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const created = await run('flutter', ['create', '--platforms=web', '--project-name', 'scaffold_app', '.'], temp, 600_000);
  if (created.exitCode !== 0) throw new Error(`flutter create scaffold failed (${created.exitCode}): ${created.stderrTail.slice(-400)}`);
  await fs.rm(scaffold, { recursive: true, force: true });
  await fs.rename(temp, scaffold);
  return path.join(scaffold, 'web');
}

async function evaluateTask(task: Task, workroot: string, acceptanceSource: string): Promise<Record<string, unknown>> {
  const packageName = packageNameFor(task);
  const projectRoot = path.join(workroot, task.id);
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.mkdir(projectRoot, { recursive: true });

  const record: Record<string, unknown> = {
    taskId: task.id, tier: task.tier, family: task.family, configuration: CONFIG_LABEL,
    packageName, startedAt: new Date().toISOString(),
  };
  const steps: Record<string, StepResult> = {};
  record.steps = steps;

  // 1. Deterministic generation (measured separately from the toolchain).
  const generationStart = Date.now();
  let files: { path: string; content: string; layer?: string }[] = [];
  try {
    const spec = compileSpec({
      prompt: task.prompt, appName: task.appName, packageName,
      ...(FORCE_DOMAIN ? { domain: FORCE_DOMAIN as any } : {}),
    });
    files = emitProject(spec);
    record.spec = {
      domain: (spec as any).domain ?? null,
      entities: (spec as any).entities?.map((entity: any) => entity.name) ?? [],
      screens: (spec as any).screens?.map((screen: any) => screen.name ?? screen.id) ?? [],
      requirements: (spec as any).requirements?.length ?? 0,
    };
    for (const file of files) {
      const target = path.join(projectRoot, file.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.content, 'utf8');
    }
  } catch (error) {
    record.generationError = String(error);
  }
  record.generationMs = Date.now() - generationStart;
  record.generatedFiles = files.length;
  record.generatedLines = files.reduce((sum, file) => sum + file.content.split('\n').length, 0);

  // 2. Platform scaffolding plus the objective gates. The web runner is copied
  //    from a cached `flutter create` output so no template test is introduced.
  const webScaffold = await ensureWebScaffold(workroot);
  const createStart = Date.now();
  await fs.cp(webScaffold, path.join(projectRoot, 'web'), { recursive: true });
  steps.create = {
    command: `cp -R ${webScaffold} ${path.join(projectRoot, 'web')}`,
    exitCode: 0, durationMs: Date.now() - createStart, timedOut: false, stdoutTail: '', stderrTail: '',
  };
  steps.pubget = await run('flutter', ['pub', 'get'], projectRoot, 300_000);
  steps.format = await run('dart', ['format', '--output=none', '--set-exit-if-changed', '.'], projectRoot, 180_000);

  const analysis = await analyzeJson(projectRoot);
  record.analysis = analysis;
  steps.analyze = await run('flutter', ['analyze', '--no-pub'], projectRoot, 300_000);

  // 3. Generated tests shipped with the project.
  const generatedTestDirs = (await fs.readdir(path.join(projectRoot, 'test'), { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory()).map((entry) => `test/${entry.name}`);
  const generatedTestFiles = (await fs.readdir(path.join(projectRoot, 'test'), { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && entry.name.endsWith('_test.dart')).map((entry) => `test/${entry.name}`);
  const generatedTargets = [...generatedTestDirs, ...generatedTestFiles];
  if (generatedTargets.length) {
    steps.generatedTests = await run('flutter', ['test', '--no-pub', '--reporter=json', ...generatedTargets], projectRoot, 600_000);
    record.generatedTests = parseFlutterTestJson(steps.generatedTests.stdout ?? steps.generatedTests.stdoutTail);
  } else {
    record.generatedTests = { passed: 0, failed: 0, skipped: 0, errors: ['no generated tests'] };
  }

  // 4. Independent acceptance suite (evaluator-authored).
  record.source = await sourceStats(projectRoot);
  const acceptanceDir = path.join(projectRoot, 'test', 'acceptance');
  await fs.mkdir(acceptanceDir, { recursive: true });
  const suite = acceptanceSource
    .replaceAll('__TASK_ID__', task.id);
  await fs.writeFile(path.join(acceptanceDir, 'acceptance_suite_test.dart'), suite, 'utf8');
  await fs.writeFile(path.join(projectRoot, 'acceptance.json'), JSON.stringify({
    taskId: task.id,
    family: task.family,
    tier: task.tier,
    visibleTerms: task.visibleTerms,
    sampleValue: task.sampleValue,
    primaryAction: task.primaryAction,
    requirements: task.requirements,
  }, null, 2), 'utf8');

  // A test bootstrap supplied by the evaluator initialises state that a real
  // app commonly depends on. It does not import or modify app implementation.
  const pubspec = await fs.readFile(path.join(projectRoot, 'pubspec.yaml'), 'utf8').catch(() => '');
  const usesPreferences = /^\s{2}shared_preferences:/m.test(pubspec);
  const usesHive = /^\s{2}hive(?:_flutter)?:/m.test(pubspec);
  const bootstrap = [
    "import 'package:__APP_PACKAGE__/main.dart' as target;",
    usesPreferences ? "import 'package:shared_preferences/shared_preferences.dart';" : '',
    usesHive ? "import 'package:hive_flutter/hive_flutter.dart';" : '',
    '',
    'Future<void> boot() async {',
    usesPreferences ? '  SharedPreferences.setMockInitialValues(<String, Object>{});' : '',
    usesHive ? '  await Hive.initFlutter();' : '',
    '  target.main();',
    '}',
    '',
  ].filter((line) => line !== '').join('\n');
  await fs.writeFile(
    path.join(acceptanceDir, 'app_bootstrap.dart'),
    bootstrap.replaceAll('__APP_PACKAGE__', packageName),
    'utf8',
  );

  const acceptanceRun = await run('flutter', ['test', '--no-pub', '--reporter=json', 'test/acceptance'], projectRoot, 180_000);
  steps.acceptance = acceptanceRun;
  record.acceptance = parseAcceptance(acceptanceRun.stdout ?? acceptanceRun.stdoutTail) ?? { taskId: task.id, passed: false, checks: { harness: { passed: false, detail: 'no payload emitted' } } };
  record.acceptanceTestRun = parseFlutterTestJson(acceptanceRun.stdout ?? acceptanceRun.stdoutTail);

  // 5. Coverage (evaluator-visible artifact; not trusted as a correctness gate).
  let coverage: { linesFound: number; linesHit: number; percent: number | null } | null = null;
  if (generatedTargets.length) {
    const coverageRun = await run('flutter', ['test', '--no-pub', '--coverage', '--reporter=compact', ...generatedTargets], projectRoot, 900_000);
    steps.coverage = coverageRun;
    const lcov = await fs.readFile(path.join(projectRoot, 'coverage', 'lcov.info'), 'utf8').catch(() => '');
    let linesFound = 0, linesHit = 0;
    for (const line of lcov.split('\n')) {
      if (line.startsWith('LF:')) linesFound += Number(line.slice(3)) || 0;
      if (line.startsWith('LH:')) linesHit += Number(line.slice(3)) || 0;
    }
    coverage = { linesFound, linesHit, percent: linesFound > 0 ? Number(((linesHit / linesFound) * 100).toFixed(2)) : null };
  }
  record.coverage = coverage;

  // 6. Release build.
  steps.buildWeb = await run('flutter', ['build', 'web', '--no-pub'], projectRoot, 900_000);
  if (steps.buildWeb.exitCode === 0) {
    const stats = await fs.stat(path.join(projectRoot, 'build', 'web', 'main.dart.js')).catch(() => null);
    record.webArtifactBytes = stats?.size ?? null;
  }

  record.toolchainMs = ['create', 'pubget', 'format', 'analyze', 'generatedTests', 'acceptance', 'coverage', 'buildWeb']    .reduce((sum, key) => sum + (steps[key]?.durationMs ?? 0), 0);
  record.outcome = {
    generated: files.length > 0,
    dependencyResolved: steps.pubget.exitCode === 0,
    formatted: steps.format.exitCode === 0,
    analyzed: analysis.errors === 0,
    generatedTestsPassed: (record.generatedTests as any)?.failed === 0 && ((record.generatedTests as any)?.passed ?? 0) > 0,
    acceptancePassed: (record.acceptance as any)?.passed === true,
    webBuildPassed: steps.buildWeb.exitCode === 0,
  };
  record.finishedAt = new Date().toISOString();
  return record;
}

async function main(): Promise<void> {
  const tasksFile = arg('tasks', 'research/bench/tasks.json')!;
  const outFile = arg('out', 'research/results/raw/deterministic.jsonl')!;
  const workroot = arg('workroot', '/tmp/flutterforge-bench')!;
  const workers = Number(arg('workers', '3'));
  const only = (arg('only') ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const limit = Number(arg('limit', '0'));
  const offset = Number(arg('offset', '0'));
  const keepProjects = process.argv.includes('--keep-projects');
  const forceDomain = arg('force-domain');
  const configuration = arg('config', 'B4-flutterforge-deterministic')!;
  const resume = process.argv.includes('--resume');
  FORCE_DOMAIN = forceDomain;
  CONFIG_LABEL = configuration;

  const existing: Record<string, unknown>[] = [];
  if (resume) {
    const text = await fs.readFile(path.resolve(repoRoot, outFile), 'utf8').catch(() => '');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { existing.push(JSON.parse(line)); } catch { /* ignore a torn final line */ }
    }
  }
  const done = new Set(existing.map((item) => String(item.taskId)));

  const dataset = JSON.parse(await fs.readFile(path.resolve(repoRoot, tasksFile), 'utf8')) as { tasks: Task[] };
  let tasks = dataset.tasks;
  if (only.length) tasks = tasks.filter((task) => only.includes(task.id));
  if (offset) tasks = tasks.slice(offset);
  if (limit > 0) tasks = tasks.slice(0, limit);
  if (done.size) tasks = tasks.filter((task) => !done.has(task.id));

  const acceptanceSource = await fs.readFile(path.join(here, 'acceptance/acceptance_suite_v2_test.dart'), 'utf8');
  await fs.mkdir(path.dirname(path.resolve(repoRoot, outFile)), { recursive: true });
  await fs.mkdir(workroot, { recursive: true });
  await ensureWebScaffold(workroot);

  const results: Record<string, unknown>[] = [...existing];
  let cursor = 0;
  async function worker(index: number): Promise<void> {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      const startedAt = Date.now();
      let record: Record<string, unknown>;
      try {
        record = await evaluateTask(task, workroot, acceptanceSource);
      } catch (error) {
        record = { taskId: task.id, tier: task.tier, family: task.family, configuration: 'B4-flutterforge-deterministic', fatal: String(error) };
      }
      results.push(record);
      process.stderr.write(`[w${index}] ${task.id} ${task.tier} ${Math.round((Date.now() - startedAt) / 1000)}s acceptance=${JSON.stringify((record.acceptance as any)?.passed)}\n`);
      await fs.writeFile(path.resolve(repoRoot, outFile), results.map((item) => JSON.stringify(item)).join('\n') + '\n', 'utf8');
      if (!keepProjects) await fs.rm(path.join(workroot, task.id), { recursive: true, force: true }).catch(() => undefined);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, workers) }, (_, index) => worker(index)));
  process.stderr.write(`wrote ${results.length} records to ${outFile}\n`);
}

await main();
