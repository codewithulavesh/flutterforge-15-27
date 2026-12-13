/**
 * Baseline B2: single-shot local LLM generation.
 *
 * One prompt, one response, one self-contained `lib/main.dart`. No tool use, no
 * execution feedback and no repair. This is the lower-bound baseline that the
 * execution-guided configurations are compared against.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateProject, ensureWebScaffold } from './evaluate_project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const model = process.env.FLUTTERFORGE_OLLAMA_MODEL ?? 'qwen3.5:4b';
const endpoint = process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434/v1';
const outDir = path.resolve(repoRoot, process.env.B2_OUT ?? 'research/results/baselines/b2_single_shot');
const tasksFile = process.argv.includes('--tasks')
  ? process.argv[process.argv.indexOf('--tasks') + 1]
  : 'research/bench/subnets/strat21.json';
const acceptanceSource = await fs.readFile(path.join(here, 'acceptance/acceptance_suite_v2_test.dart'), 'utf8');

interface Task {
  id: string; tier: string; family: string; title: string; appName: string; prompt: string;
  entity: string; sampleValue: string; primaryAction: string; visibleTerms: string[]; requirements: string[];
}

const dataset = JSON.parse(await fs.readFile(path.resolve(repoRoot, tasksFile), 'utf8')) as { tasks: Task[] };
await fs.mkdir(path.join(outDir, 'responses'), { recursive: true });
await fs.mkdir(path.join(outDir, 'projects'), { recursive: true });
const webScaffold = await ensureWebScaffold(outDir);

const pubspec = (name: string) => `name: ${name}
description: Single-shot baseline for FlutterForgeBench.
publish_to: "none"
version: 1.0.0+1

environment:
  sdk: ">=3.4.0 <4.0.0"

dependencies:
  flutter:
    sdk: flutter

dev_dependencies:
  flutter_test:
    sdk: flutter
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
`;

const analysisOptions = `analyzer:
  exclude:
    - build/**
    - web/**
include: package:flutter_lints/flutter.yaml

linter:
  rules:
    prefer_const_constructors: true
    prefer_const_declarations: true
    avoid_print: true
    use_super_parameters: true
`;

function extractDart(text: string): string {
  const blocks = [...text.matchAll(/```(?:dart)?\s*\n([\s\S]*?)```/g)].map((match) => match[1]);
  if (blocks.length) return blocks.sort((a, b) => b.length - a.length)[0].trim();
  const start = text.indexOf('import ');
  return start >= 0 ? text.slice(start).trim() : text.trim();
}

const results: Record<string, unknown>[] = [];
for (const [index, task] of dataset.tasks.entries()) {
  const started = Date.now();
  const record: Record<string, unknown> = {
    taskId: task.id, tier: task.tier, family: task.family,
    configuration: 'B2-single-shot-local-llm', model,
    startedAt: new Date().toISOString(),
  };
  try {
    const prompt = [
      'You are an expert Flutter engineer. Build the requested application as one self-contained lib/main.dart file.',
      'Use Flutter Material 3, responsive layouts, working controls, and no external packages.',
      'Return only one Dart code block. The file must contain void main().',
      '',
      'Request: ' + task.prompt,
      'Requirements: ' + task.requirements.join('; '),
      'The primary action is "' + task.primaryAction + '". A representative value is "' + task.sampleValue + '".',
    ].join('\n');
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, temperature: 0.2, max_tokens: 3000,
        reasoning_effort: 'none',
        messages: [
          { role: 'system', content: 'You write complete, compiling Flutter applications. Reply with code only.' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(600_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
    const payload = await response.json() as any;
    const text = payload.choices?.[0]?.message?.content ?? '';
    record.latencyMs = Date.now() - started;
    record.usage = payload.usage ?? null;
    record.finishReason = payload.choices?.[0]?.finish_reason ?? null;
    record.responseChars = text.length;
    await fs.writeFile(path.join(outDir, 'responses', `${task.id}.md`), text, 'utf8');

    const dart = extractDart(text);
    record.extractedChars = dart.length;
    const packageName = `${task.appName.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}_b2`;
    const projectRoot = path.join(outDir, 'projects', task.id);
    await fs.rm(projectRoot, { recursive: true, force: true });
    await fs.mkdir(path.join(projectRoot, 'lib'), { recursive: true });
    await fs.writeFile(path.join(projectRoot, 'pubspec.yaml'), pubspec(packageName), 'utf8');
    await fs.writeFile(path.join(projectRoot, 'analysis_options.yaml'), analysisOptions, 'utf8');
    await fs.writeFile(path.join(projectRoot, 'lib', 'main.dart'), dart + '\n', 'utf8');
    await fs.cp(webScaffold, path.join(projectRoot, 'web'), { recursive: true });
    record.generationMs = Date.now() - started;
    record.evaluation = await evaluateProject({ projectRoot, task, acceptanceSource, webScaffold });
    record.acceptance = (record.evaluation as any).acceptance;
    record.outcome = (record.evaluation as any).outcome;
    record.analysis = (record.evaluation as any).analysis;
    record.source = (record.evaluation as any).source;
    record.toolchainMs = (record.evaluation as any).toolchainMs;
  } catch (error) {
    record.status = 'driver_error';
    record.error = error instanceof Error ? error.message : String(error);
    record.latencyMs = Date.now() - started;
  }
  record.finishedAt = new Date().toISOString();
  results.push(record);
  await fs.writeFile(path.join(outDir, 'results.jsonl'), results.map((item) => JSON.stringify(item)).join('\n') + '\n');
  process.stderr.write(`[${index + 1}/${dataset.tasks.length}] ${task.id} acceptance=${JSON.stringify((record.acceptance as any)?.passed)} ${Math.round(Number(record.latencyMs) / 1000)}s\n`);
}
process.stderr.write(`wrote ${results.length} records to ${path.join(outDir, 'results.jsonl')}\n`);
