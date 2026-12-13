/**
 * Independent project evaluation for FlutterForgeBench.
 *
 * This module runs the same objective gates as `run_deterministic.ts`, but on a
 * project that already exists on disk (an agentic run, an ablation, or a
 * baseline). The evaluator never imports project code directly: generated
 * tests run as the project ships them, and acceptance is exercised through a
 * black-box bootstrap of the app entry point.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export interface EvalTask {
  id: string;
  tier: string;
  family: string;
  visibleTerms: string[];
  sampleValue: string;
  primaryAction: string;
  requirements: string[];
}

export interface StepResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  stdoutTail: string;
  stderrTail: string;
  stdout?: string;
}

export function run(command: string, argv: string[], cwd: string, timeoutMs: number, env?: NodeJS.ProcessEnv): Promise<StepResult> {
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

export function parseFlutterTestJson(stdout: string): { passed: number; failed: number; skipped: number; errors: string[] } {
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

export function parseAcceptance(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split('\n').map((line) => line.trim());
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].includes('FF_ACCEPTANCE_BEGIN')) continue;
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

export async function sourceStats(root: string): Promise<{ files: number; dartFiles: number; lines: number; dartLines: number; chars: number }> {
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

export async function analyzeJson(projectRoot: string): Promise<{ errors: number; warnings: number; infos: number; codes: Record<string, number> }> {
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

/** Create the web runner once; parallel callers must create it before use. */
export async function ensureWebScaffold(workroot: string): Promise<string> {
  const scaffold = path.join(workroot, '_scaffold');
  const marker = path.join(scaffold, 'web', 'index.html');
  if (await fs.stat(marker).catch(() => null)) return path.join(scaffold, 'web');
  const temp = `${scaffold}.tmp-${process.pid}`;
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const created = await run('flutter', ['create', '--platforms=web', '--project-name', 'scaffold_app', '.'], temp, 600_000);
  if (created.exitCode !== 0) throw new Error(`flutter create scaffold failed (${created.exitCode}): ${created.stderrTail.slice(-400)}`);
  await fs.rm(scaffold, { recursive: true, force: true });
  await fs.rename(temp, scaffold);
  return path.join(scaffold, 'web');
}

export function packageNameFromPubspec(pubspec: string, fallback: string): string {
  const match = pubspec.match(/^name:\s*([A-Za-z0-9_]+)\s*$/m);
  return match ? match[1] : fallback;
}

export async function evaluateProject(options: {
  projectRoot: string;
  task: EvalTask;
  acceptanceSource: string;
  webScaffold: string;
  skipBuild?: boolean;
  timeoutScale?: number;
}): Promise<Record<string, unknown>> {
  const { projectRoot, task, acceptanceSource, webScaffold } = options;
  const scale = options.timeoutScale ?? 1;
  const steps: Record<string, StepResult> = {};
  const record: Record<string, unknown> = {
    taskId: task.id, tier: task.tier, family: task.family,
    evaluatedAt: new Date().toISOString(), steps,
  };

  const pubspec = await fs.readFile(path.join(projectRoot, 'pubspec.yaml'), 'utf8').catch(() => '');
  const packageName = packageNameFromPubspec(pubspec, `app_${task.id.toLowerCase()}`);
  if (!pubspec) {
    record.outcome = { generated: false };
    return record;
  }

  if (!(await fs.stat(path.join(projectRoot, 'web', 'index.html')).catch(() => null))) {
    await fs.cp(webScaffold, path.join(projectRoot, 'web'), { recursive: true });
  }

  steps.pubget = await run('flutter', ['pub', 'get'], projectRoot, 300_000 * scale);
  steps.format = await run('dart', ['format', '--output=none', '--set-exit-if-changed', '.'], projectRoot, 180_000 * scale);
  const analysis = await analyzeJson(projectRoot);
  record.analysis = analysis;
  steps.analyze = await run('flutter', ['analyze', '--no-pub'], projectRoot, 300_000 * scale);

  const generatedTestDirs = (await fs.readdir(path.join(projectRoot, 'test'), { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory() && entry.name !== 'acceptance').map((entry) => `test/${entry.name}`);
  const generatedTestFiles = (await fs.readdir(path.join(projectRoot, 'test'), { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && entry.name.endsWith('_test.dart')).map((entry) => `test/${entry.name}`);
  const generatedTargets = [...generatedTestDirs, ...generatedTestFiles];
  if (generatedTargets.length) {
    steps.generatedTests = await run('flutter', ['test', '--no-pub', '--reporter=json', ...generatedTargets], projectRoot, 600_000 * scale);
    record.generatedTests = parseFlutterTestJson(steps.generatedTests.stdout ?? steps.generatedTests.stdoutTail);
  } else {
    record.generatedTests = { passed: 0, failed: 0, skipped: 0, errors: ['no generated tests'] };
  }

  record.source = await sourceStats(projectRoot);
  const acceptanceDir = path.join(projectRoot, 'test', 'acceptance');
  await fs.mkdir(acceptanceDir, { recursive: true });
  await fs.writeFile(
    path.join(acceptanceDir, 'acceptance_suite_test.dart'),
    acceptanceSource.replaceAll('__TASK_ID__', task.id),
    'utf8',
  );
  await fs.writeFile(path.join(projectRoot, 'acceptance.json'), JSON.stringify({
    taskId: task.id, family: task.family, tier: task.tier,
    visibleTerms: task.visibleTerms, sampleValue: task.sampleValue,
    primaryAction: task.primaryAction, requirements: task.requirements,
  }, null, 2), 'utf8');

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

  steps.acceptance = await run('flutter', ['test', '--no-pub', '--reporter=json', 'test/acceptance'], projectRoot, 180_000 * scale);
  record.acceptance = parseAcceptance(steps.acceptance.stdout ?? steps.acceptance.stdoutTail)
    ?? { taskId: task.id, passed: false, checks: { harness: { passed: false, detail: 'no payload emitted' } } };
  record.acceptanceTestRun = parseFlutterTestJson(steps.acceptance.stdout ?? steps.acceptance.stdoutTail);

  let coverage: { linesFound: number; linesHit: number; percent: number | null } | null = null;
  if (generatedTargets.length) {
    steps.coverage = await run('flutter', ['test', '--no-pub', '--coverage', '--reporter=compact', ...generatedTargets], projectRoot, 900_000 * scale);
    const lcov = await fs.readFile(path.join(projectRoot, 'coverage', 'lcov.info'), 'utf8').catch(() => '');
    let linesFound = 0, linesHit = 0;
    for (const line of lcov.split('\n')) {
      if (line.startsWith('LF:')) linesFound += Number(line.slice(3)) || 0;
      if (line.startsWith('LH:')) linesHit += Number(line.slice(3)) || 0;
    }
    coverage = { linesFound, linesHit, percent: linesFound > 0 ? Number(((linesHit / linesFound) * 100).toFixed(2)) : null };
  }
  record.coverage = coverage;

  if (!options.skipBuild) {
    steps.buildWeb = await run('flutter', ['build', 'web', '--no-pub'], projectRoot, 900_000 * scale);
    if (steps.buildWeb.exitCode === 0) {
      const stats = await fs.stat(path.join(projectRoot, 'build', 'web', 'main.dart.js')).catch(() => null);
      record.webArtifactBytes = stats?.size ?? null;
    }
  }

  record.toolchainMs = ['pubget', 'format', 'analyze', 'generatedTests', 'acceptance', 'coverage', 'buildWeb']
    .reduce((sum, key) => sum + (steps[key]?.durationMs ?? 0), 0);
  record.outcome = {
    generated: true,
    dependencyResolved: steps.pubget.exitCode === 0,
    formatted: steps.format.exitCode === 0,
    analyzed: analysis.errors === 0,
    generatedTestsPassed: (record.generatedTests as any)?.failed === 0 && ((record.generatedTests as any)?.passed ?? 0) > 0,
    acceptancePassed: (record.acceptance as any)?.passed === true,
    webBuildPassed: steps.buildWeb?.exitCode === 0,
  };
  record.finishedAt = new Date().toISOString();
  return record;
}
