import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { evaluateProductSource, renderSourceEvaluation } from '../../../scripts/evaluate-product-source.js';

test('source evaluator rejects missing or empty application source', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-source-evaluation-'));
  try {
    await assert.rejects(evaluateProductSource(root));
    await fs.mkdir(path.join(root, 'lib'));
    await fs.writeFile(path.join(root, 'lib/main.dart'), '  \n');
    await assert.rejects(evaluateProductSource(root), /nonempty/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('source evaluator binds blockers to a revision and never claims behavior or visual acceptance', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-source-blockers-'));
  try {
    await fs.mkdir(path.join(root, 'lib'));
    await fs.writeFile(path.join(root, 'pubspec.yaml'), 'name: sample\n');
    await fs.writeFile(path.join(root, 'lib/main.dart'), "void main() { final onPressed = () {}; }\nclass Feature { Widget build() => TextButton(onPressed: () {}, child: Text('Save')); }\n");
    const report = await evaluateProductSource(root);
    assert.match(report.sourceRevision, /^[a-f0-9]{64}$/);
    assert.ok(report.sourceBlockers.some(finding => finding.code === 'EMPTY_UI_CALLBACK'));
    assert.equal(report.observations.behavior, 'not_run');
    assert.equal(report.observations.renderedVisualQuality, 'not_run');
    assert.match(renderSourceEvaluation(report), /Static source diagnostics only/);
    await fs.writeFile(path.join(root, 'lib/main.dart'), 'void main() {}');
    assert.notEqual((await evaluateProductSource(root)).sourceRevision, report.sourceRevision);
    await fs.rm(path.join(root, 'lib/main.dart'));
    await fs.writeFile(path.join(root, 'outside.dart'), 'void main() {}');
    await fs.symlink(path.join(root, 'outside.dart'), path.join(root, 'lib/main.dart'));
    await assert.rejects(evaluateProductSource(root), /Symlink/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
