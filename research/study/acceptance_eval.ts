/**
 * Run the evaluator-authored v2 acceptance suite against the four retained
 * projects. Each project is copied to a scratch directory first; the retained
 * samples are never modified.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { evaluateProject, ensureWebScaffold } from '../bench/evaluate_project.js';

const root = 'research/study/acceptance_eval';
const tasks = JSON.parse(await fs.readFile('research/bench/tasks.json', 'utf8')).tasks as any[];
const byId = new Map(tasks.map(task => [task.id, task]));
const acceptanceSource = await fs.readFile('research/bench/acceptance/acceptance_suite_v2_test.dart', 'utf8');
await fs.mkdir(root, { recursive: true });
const webScaffold = await ensureWebScaffold(path.join(root, '_work'));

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
  const record = await evaluateProject({
    projectRoot,
    task: byId.get(taskId),
    acceptanceSource,
    webScaffold,
  });
  await fs.writeFile(path.join(root, `${label}.json`), JSON.stringify(record, null, 2));
  const acceptance = record.acceptance as any;
  console.log(label, JSON.stringify({
    outcome: record.outcome,
    acceptancePassed: acceptance?.passed,
    checks: acceptance?.checks,
    generatedTests: record.generatedTests,
    analysis: record.analysis,
    coverage: record.coverage,
  }));
}
