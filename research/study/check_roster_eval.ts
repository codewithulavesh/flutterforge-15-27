/**
 * Run the 20-check specialist roster over the four retained projects and
 * record the advisory scorecard. Read-only: the samples are not modified.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { reviewFiles } from '../../server/platform/checks/runner.js';

const root = 'research/study/check_roster_eval';
await fs.mkdir(root, { recursive: true });
const tasks = JSON.parse(await fs.readFile('research/bench/tasks.json', 'utf8')).tasks as any[];
const byId = new Map(tasks.map(task => [task.id, task]));
const skip = new Set(['.dart_tool', 'build', '.git', 'coverage', '.flutterforge']);

async function collect(dir: string, base = dir): Promise<Array<{ path: string; content: string }>> {
  const files: Array<{ path: string; content: string }> = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await collect(full, base));
    else if (entry.isFile()) {
      const buffer = await fs.readFile(full);
      if (buffer.length > 2_000_000) continue;
      files.push({ path: path.relative(base, full), content: buffer.toString('utf8') });
    }
  }
  return files;
}

const cases: Array<[string, string, string]> = [
  ['B001', 'B001', 'research/study/samples/B001'],
  ['I001', 'I001', 'research/study/samples/I001'],
  ['A001', 'A001', 'research/study/samples/A001'],
  ['agent-B001', 'B001', 'research/agent_runs/smoke_b001/sources/B001'],
];

for (const [label, taskId, source] of cases) {
  const files = await collect(source);
  const scorecard = await reviewFiles({ projectId: label, files, prompt: byId.get(taskId)?.prompt });
  await fs.writeFile(path.join(root, `${label}.json`), JSON.stringify(scorecard, null, 2));
  console.log(label, JSON.stringify({
    overallScore: scorecard.overallScore,
    verdict: scorecard.verdict,
    stats: scorecard.stats,
    departments: scorecard.departments.map(d => [d.label, d.score, d.status]),
  }));
}
