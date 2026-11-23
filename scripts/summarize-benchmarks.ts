/** Aggregate explicitly listed saved reports. Never invokes a provider or worker. */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { aggregateBenchmarkCohort, renderBenchmarkCohortMarkdown } from '../server/platform/generation/quality/benchmarkCohort.js';

const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output');
if (outputIndex < 0 || !args[outputIndex + 1] || args[outputIndex + 1].startsWith('--')) throw new Error('Usage: node --import tsx/esm scripts/summarize-benchmarks.ts --output NEW_DIRECTORY report.json [report.json ...]');
const output = path.resolve(args[outputIndex + 1]);
const files = args.filter((_, index) => index !== outputIndex && index !== outputIndex + 1);
if (!files.length || files.some(file => file.startsWith('--'))) throw new Error('List report paths explicitly; only --output is supported.');
const inputs = [];
for (const file of files) {
  const real = await fs.realpath(path.resolve(file));
  inputs.push({ path: real, report: JSON.parse(await fs.readFile(real, 'utf8')) });
}
const cohort = aggregateBenchmarkCohort(inputs);
await fs.mkdir(output, { recursive: true });
if ((await fs.readdir(output)).length) throw new Error('Output directory must be empty; existing artifacts are never overwritten.');
await fs.writeFile(path.join(output, 'cohort.json'), JSON.stringify(cohort, null, 2));
await fs.writeFile(path.join(output, 'cohort.md'), renderBenchmarkCohortMarkdown(cohort));
console.log(`Cohort report: ${path.join(output, 'cohort.md')}`);
if (!cohort.summary.releaseEvidenceSufficient) process.exitCode = 3;
