import type { ToolContext, EngineerVerification } from './types.js';
import { reviewProduct } from './productReview.js';
import { redact, truncate } from './util.js';
import { sourceRevision } from './sourceRevision.js';
import { findStarterScaffold, findProductBlockers } from './productQuality.js';

/** All compiler/test/build execution uses the same isolated worker as tools. */
export async function verifyWorkspace(context: Pick<ToolContext, 'projectRoot' | 'artifacts' | 'emit' | 'sandbox' | 'signal'>): Promise<EngineerVerification> {
  const starter = await findStarterScaffold(context.projectRoot);
  if (starter) {
    const artifact = await context.artifacts.write(`product-quality-${Date.now()}.txt`, Buffer.from(starter), 'text/plain');
    return { passed: false, summary: starter, errorCount: 1, warningCount: 0,
      diagnostics: [{ code: 'UNMODIFIED_FLUTTER_STARTER', severity: 'error', file: 'lib/main.dart', message: starter }],
      evidence: [artifact], at: Date.now() };
  }
  const blockers = await findProductBlockers(context.projectRoot);
  if (blockers.length) {
    const summary = blockers.map(item => `${item.file}${item.line ? ':' + item.line : ''}: ${item.message}`).join('\n');
    const artifact = await context.artifacts.write(`product-blockers-${Date.now()}.json`, Buffer.from(JSON.stringify(blockers, null, 2)), 'application/json');
    return { passed: false, summary, errorCount: blockers.length, warningCount: 0, diagnostics: blockers, evidence: [artifact], at: Date.now() };
  }
  const evidence: string[] = [];
  const notes: string[] = [];
  let revision: string | undefined;
  const commands = [
    ['flutter', 'pub', 'get'],
    ['flutter', 'analyze', '--no-pub', '--no-fatal-infos'],
    ['flutter', 'test', '--no-pub'],
    ['flutter', 'build', 'web', '--no-pub'],
  ];
  const steps = commands.map(argv => ({ command: argv.join(' '), status: 'skipped' as 'skipped' | 'passed' | 'failed' }));
  for (const [index, argv] of commands.entries()) {
    context.emit({ type: 'progress', phase: 'verifying', message: argv.join(' ') });
    const result = await context.sandbox.run({ argv, cwd: context.projectRoot, timeoutMs: 600_000 }, { signal: context.signal });
    const text = redact(`${argv.join(' ')}\nexit=${result.exitCode}; timeout=${result.timedOut}\n${result.stdout}\n${result.stderr}`);
    const artifact = await context.artifacts.write(`verify-${Date.now()}-${argv[1]}.txt`, Buffer.from(text), 'text/plain');
    evidence.push(artifact);
    if (argv[1] === 'analyze') notes.push(...text.split('\n').filter(line => /^\s*info\s+•/.test(line)));
    if (result.exitCode !== 0 || result.timedOut || result.killed) {
      steps[index].status = 'failed';
      return { passed: false, steps, summary: truncate(text, 8000), errorCount: 1, warningCount: 0, diagnostics: [], evidence, at: Date.now() };
    }
    steps[index].status = 'passed';
    // pub get may legitimately create/update the lockfile. All subsequent checks
    // must certify the exact same dependency-resolved source tree.
    if (index === 0) revision = await sourceRevision(context.projectRoot);
  }
  if (revision !== await sourceRevision(context.projectRoot)) {
    return { passed: false, steps, summary: 'Source changed during verification. Re-run verification on the current revision.', errorCount: 1, warningCount: 0, diagnostics: [], evidence, at: Date.now() };
  }
  const productReview = await reviewProduct(context.projectRoot, { passed: true, sourceRevision: revision });
  evidence.push(await context.artifacts.write(`product-review-${Date.now()}.json`, Buffer.from(JSON.stringify(productReview, null, 2)), 'application/json'));
  return { passed: true, productReview, sourceRevision: revision, steps, summary: `Dependency resolution, analyzer, tests and web build passed.${notes.length ? ` Analyzer reported ${notes.length} informational notices.` : ''}`, errorCount: 0, warningCount: 0, diagnostics: [], evidence, at: Date.now() };
}
