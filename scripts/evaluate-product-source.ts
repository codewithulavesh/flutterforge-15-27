/** Static diagnostics only: never invokes a provider, compiler, app or browser. */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceRevision } from '../server/platform/engine/sourceRevision.js';
import { findProductBlockers, findStarterScaffold } from '../server/platform/engine/productQuality.js';
import { collectWorkspaceFiles } from '../server/platform/engine/tools/verify.js';
import { analyzeVisualQa } from '../server/platform/qa/visualQa.js';
import { reviewFiles } from '../server/platform/checks/runner.js';
import { resolveInside } from '../server/platform/engine/paths.js';

export async function evaluateProductSource(workspace: string) {
  const root = await fs.realpath(workspace);
  const entry = resolveInside(root, 'lib/main.dart');
  if (!(await fs.lstat(entry)).isFile()) throw new Error('A regular lib/main.dart is required for source evaluation.');
  const before = await sourceRevision(root);
  const collected = await collectWorkspaceFiles(root);
  const dart = collected.files.filter(file => file.path.startsWith('lib/') && file.path.endsWith('.dart'));
  if (!dart.length || !dart.some(file => file.content.trim())) throw new Error('The project has no nonempty application Dart source.');
  if (collected.total !== collected.files.length) throw new Error('Source collection was truncated; refuse an incomplete quality score.');
  const starter = await findStarterScaffold(root);
  const productBlockers = await findProductBlockers(root);
  const visualSource = analyzeVisualQa(collected.files);
  const scorecard = await reviewFiles({ projectId: path.basename(root), files: collected.files });
  const after = await sourceRevision(root);
  if (after !== before) throw new Error('Source changed during evaluation. Retry against a stable revision.');
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), sourceRevision: before,
    scope: 'Static source diagnostics only. No compiler execution, browser observation, security certification, product-behavior or visual-quality pass is established.',
    observations: { compilation: 'not_run', behavior: 'not_run', renderedVisualQuality: 'not_run', externalServices: 'not_run' },
    inventory: { files: collected.files.length, applicationDartFiles: dart.length },
    advisorySourceScore: scorecard.overallScore, advisoryVerdict: scorecard.verdict,
    sourceBlockers: [...(starter ? [{ code: 'UNMODIFIED_FLUTTER_STARTER', severity: 'error', file: 'lib/main.dart', message: starter }] : []), ...productBlockers],
    visualSource, scorecard };
}

export function renderSourceEvaluation(report: Awaited<ReturnType<typeof evaluateProductSource>>) {
  const escape = (value: unknown) => String(value ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
  const lines = ['# Static source evaluation', '', report.scope, '',
    `Source revision: \`${report.sourceRevision}\``, '',
    `Advisory source score: **${report.advisorySourceScore}/100**; advisory verdict: **${report.advisoryVerdict}**.`,
    `Files: ${report.inventory.files}; application Dart files: ${report.inventory.applicationDartFiles}.`, '',
    '**Compilation, runtime behavior, rendered visual quality and external services: not run.**', '',
    '## Product blockers', '', '| Code | File | Finding |', '| --- | --- | --- |'];
  for (const finding of report.sourceBlockers) lines.push(`| ${escape(finding.code)} | ${escape(finding.file)} | ${escape(finding.message)} |`);
  if (!report.sourceBlockers.length) lines.push('| — | — | No supported narrow blocker matched. This does not prove feature completeness. |');
  lines.push('', '## Visual source heuristics', '', '| Severity | Code | File | Finding |', '| --- | --- | --- | --- |');
  for (const finding of report.visualSource.diagnostics) lines.push(`| ${escape(finding.severity)} | ${escape(finding.code)} | ${escape(finding.path)} | ${escape(finding.message)} |`);
  if (!report.visualSource.diagnostics.length) lines.push('| — | — | — | No supported heuristic matched. Rendered inspection is still required. |');
  lines.push('', '## Review-board blockers', '', '| Code | File | Finding |', '| --- | --- | --- |');
  for (const finding of report.scorecard.blockers) lines.push(`| ${escape(finding.code)} | ${escape(finding.file)} | ${escape(finding.message)} |`);
  if (!report.scorecard.blockers.length) lines.push('| — | — | No review-board blocker matched. |');
  return lines.join('\n') + '\n';
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--workspace' || args[2] !== '--output') throw new Error('Usage: node --import tsx/esm scripts/evaluate-product-source.ts --workspace PATH --output DIRECTORY');
  const workspace = path.resolve(args[1]); const output = path.resolve(args[3]);
  const relative = path.relative(workspace, output);
  if (relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('Write evaluation evidence outside the source workspace to preserve its revision.');
  const report = await evaluateProductSource(workspace);
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'source-evaluation.json'), JSON.stringify(report, null, 2));
  await fs.writeFile(path.join(output, 'source-evaluation.md'), renderSourceEvaluation(report));
  console.log(`Static diagnostics written to ${output}; advisory=${report.advisorySourceScore}/100 (${report.advisoryVerdict}); runtime acceptance remains not_run.`);
  if (report.sourceBlockers.length || !report.visualSource.passed || report.advisoryVerdict === 'fail') process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 2; });
}
