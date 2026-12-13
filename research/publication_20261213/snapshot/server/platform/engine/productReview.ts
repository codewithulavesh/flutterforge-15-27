import { snapshotFiles } from '../../harness/workspace.js';
import { analyzeVisualQa } from '../qa/visualQa.js';
import { findProductBlockers, findStarterScaffold } from './productQuality.js';
import { sourceRevision } from './sourceRevision.js';
import type { EngineerVerification } from './types.js';

export interface ProductReview {
  sourceRevision: string;
  createdAt: number;
  compilation: 'passed' | 'failed' | 'not_verified';
  blockers: Array<{ file?: string; message: string }>;
  designSignals: Array<{ file?: string; message: string }>;
  testFiles: string[];
  behavior: 'requires_review';
  visual: 'requires_review';
  integrations: 'requires_review';
  nextActions: string[];
}
/** Source evidence is deliberately separate from rendered and behavioral validation. */
export async function reviewProduct(root: string, verification?: Pick<EngineerVerification, 'passed' | 'sourceRevision'>): Promise<ProductReview> {
  const before = await sourceRevision(root);
  const snapshot = await snapshotFiles(root);
  const files = [...snapshot].map(([path, entry]) => ({ path, content: entry.content }));
  const blockers = (await findProductBlockers(root)).map(({ file, message }) => ({ file, message }));
  const starter = await findStarterScaffold(root);
  if (starter) blockers.unshift({ file: 'lib/main.dart', message: starter });
  const designSignals = analyzeVisualQa(files.filter(file => file.path.startsWith('lib/'))).diagnostics.map(({ path, message }) => ({ file: path, message }));
  const testFiles = files.filter(file => /^(test|integration_test)\/.*_test\.dart$/.test(file.path)).map(file => file.path);
  const after = await sourceRevision(root);
  if (before !== after) throw new Error('Source changed during product review. Review the current revision again.');
  const matching = verification?.sourceRevision === after;
  return {
    sourceRevision: after, createdAt: Date.now(),
    compilation: matching ? verification.passed ? 'passed' : 'failed' : 'not_verified',
    blockers, designSignals, testFiles, behavior: 'requires_review', visual: 'requires_review', integrations: 'requires_review',
    nextActions: [
      ...(blockers.length ? ['Resolve the reported source blockers before delivery.'] : []),
      ...(!testFiles.length ? ['Add meaningful tests for the primary workflow and its failure path.'] : ['Exercise the primary journey and failure paths; test-file presence alone is not acceptance evidence.']),
      ...(designSignals.length ? ['Inspect the advisory design signals; source patterns do not measure visual quality.'] : []),
      'Inspect phone and desktop previews for hierarchy, spacing, clipping, focus, and readable content.',
      'Verify reload persistence and connected integrations, or disclose what is local-only or unavailable.',
    ],
  };
}
