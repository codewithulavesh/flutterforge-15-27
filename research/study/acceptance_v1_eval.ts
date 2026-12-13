/**
 * Run the evaluator-authored v1 acceptance suite against the four retained
 * projects. Projects are copied to a scratch directory first.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { run, parseAcceptance, parseFlutterTestJson, packageNameFromPubspec } from '../bench/evaluate_project.js';

const root = 'research/study/acceptance_v1_eval';
const tasks = JSON.parse(await fs.readFile('research/bench/tasks.json', 'utf8')).tasks as any[];
const byId = new Map(tasks.map(task => [task.id, task]));
const suite = await fs.readFile('research/bench/acceptance/acceptance_suite_test.dart', 'utf8');
await fs.mkdir(root, { recursive: true });

const cases: Array<[string, string, string]> = [
  ['B001', 'B001', 'research/study/samples/B001'],
  ['I001', 'I001', 'research/study/samples/I001'],
  ['A001', 'A001', 'research/study/samples/A001'],
  ['agent-B001', 'B001', 'research/agent_runs/smoke_b001/sources/B001'],
];

for (const [label, taskId, source] of cases) {
  const projectRoot = path.join(root, 'projects', label);
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.cp(source, projectRoot, { recursive: true });
  const task = byId.get(taskId);
  const pubspec = await fs.readFile(path.join(projectRoot, 'pubspec.yaml'), 'utf8');
  const packageName = packageNameFromPubspec(pubspec, `app_${taskId.toLowerCase()}`);
  const dir = path.join(projectRoot, 'test', 'acceptance');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'acceptance_suite_test.dart'), suite.replaceAll('__APP_PACKAGE__', packageName).replaceAll('__TASK_ID__', taskId), 'utf8');
  await fs.writeFile(path.join(projectRoot, 'acceptance.json'), JSON.stringify({
    taskId, family: task.family, tier: task.tier,
    visibleTerms: task.visibleTerms, sampleValue: task.sampleValue,
    primaryAction: task.primaryAction, requirements: task.requirements,
  }, null, 2), 'utf8');
  const pubget = await run('flutter', ['pub', 'get'], projectRoot, 300_000);
  const test = await run('flutter', ['test', '--no-pub', '--reporter=json', 'test/acceptance'], projectRoot, 300_000);
  const acceptance = parseAcceptance(test.stdout ?? test.stdoutTail);
  const record = { label, taskId, pubgetExit: pubget.exitCode, acceptance, testRun: parseFlutterTestJson(test.stdout ?? test.stdoutTail) };
  await fs.writeFile(path.join(root, `${label}.json`), JSON.stringify(record, null, 2));
  console.log(JSON.stringify({ label, pubget: pubget.exitCode, acceptance: acceptance?.passed, checks: acceptance?.checks, testRun: record.testRun }));
}
