import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findProductBlockers, findStarterScaffold } from '../../platform/engine/productQuality.js';
import { verifyWorkspace } from '../../platform/engine/verification.js';
import type { ToolContext } from '../../platform/engine/types.js';

const sdkDemo = `class MyHomePage extends StatefulWidget {
  void _incrementCounter() {}
  final title = 'Flutter Demo Home Page';
  final label = 'You have pushed the button this many times:';
}`;

test('unchanged SDK demo cannot pass delivery verification even if a compiler would accept it', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-product-quality-'));
  try {
    await fs.mkdir(path.join(root, 'lib'));
    await fs.writeFile(path.join(root, 'lib/main.dart'), sdkDemo);
    let commands = 0;
    const reports: string[] = [];
    const result = await verifyWorkspace({ projectRoot: root,
      sandbox: { run: async () => { commands++; throw new Error('Starter should fail before paid compilation'); } },
      artifacts: { write: async (_name: string, bytes: Buffer) => { reports.push(bytes.toString()); return 'quality-report'; } },
    } as unknown as ToolContext);
    assert.equal(result.passed, false);
    assert.equal(commands, 0);
    assert.equal(result.diagnostics[0].code, 'UNMODIFIED_FLUTTER_STARTER');
    assert.deepEqual(result.evidence, ['quality-report']);
    assert.match(reports[0], /requested application/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('small custom apps and unrelated counter references are not classified as SDK scaffolds', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-quality-custom-'));
  try {
    assert.equal(await findStarterScaffold(root), null);
    await fs.mkdir(path.join(root, 'lib'));
    for (const source of [
      "void main() => runApp(const FocusCounter());",
      "class MyHomePage extends StatefulWidget { void _incrementCounter() {} final title = 'Focus Counter'; }",
      "final documentation = 'Flutter Demo Home Page';",
    ]) {
      await fs.writeFile(path.join(root, 'lib/main.dart'), source);
      assert.equal(await findStarterScaffold(root), null);
    }
    await fs.rm(path.join(root, 'lib/main.dart'));
    await fs.writeFile(path.join(root, 'outside.dart'), sdkDemo);
    await fs.symlink(path.join(root, 'outside.dart'), path.join(root, 'lib/main.dart'));
    await assert.rejects(findStarterScaffold(root), /Symlink/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('delivery blocks empty visible callbacks and unimplemented code, ignoring comments and strings', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-quality-stubs-'));
  try {
    await fs.mkdir(path.join(root, 'lib'));
    await fs.writeFile(path.join(root, 'lib/main.dart'), `
      final example = "onPressed: () {}";
      // onChanged: (_) {}
      final button = ElevatedButton(onPressed: () { /* TODO */ }, child: Text('Save'));
      void save() { throw UnimplementedError('later'); }
    `);
    assert.deepEqual((await findProductBlockers(root)).map(item => item.code), ['EMPTY_UI_CALLBACK', 'UNIMPLEMENTED_PRODUCT_CODE']);
    await fs.writeFile(path.join(root, 'lib/main.dart'), `
      final example = "onPressed: () {}";
      // throw UnimplementedError();
      final button = ElevatedButton(onPressed: () { save(); }, child: Text('Save'));
      final disabled = ElevatedButton(onPressed: null, child: Text('Save'));
    `);
    assert.deepEqual(await findProductBlockers(root), []);
    await fs.writeFile(path.join(root, 'lib/main.dart'), 'final field = TextField(onChanged: (_) {});');
    let commands = 0;
    const result = await verifyWorkspace({ projectRoot: root,
      sandbox: { run: async () => { commands++; throw new Error('No compilation for stubs'); } },
      artifacts: { write: async () => 'product-blockers.json' },
    } as unknown as ToolContext);
    assert.equal(result.passed, false);
    assert.equal(commands, 0);
    assert.equal(result.diagnostics[0].code, 'EMPTY_UI_CALLBACK');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('price fields that force a failed parse are identified individually before compilation', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-quality-price-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'lib'));
  await fs.writeFile(path.join(root, 'lib/main.dart'), [
    'final cost = TextFormField(',
    '  validator: (value) {',
    "    if (value == null || value.trim().isEmpty) { return 'Enter a cost'; }",
    "    if (!double.tryParse(value)!.isFinite) { return 'Enter a valid number'; }",
    '    return null;',
    '  },',
    ');',
    'final price = TextFormField(',
    "  validator: (String? text) => int.tryParse(text!)! > 0 ? null : 'Enter a positive price',",
    ');',
  ].join('\n'));
  const result = await verifyWorkspace({ projectRoot: root,
    sandbox: { run: async () => { throw new Error('Invalid price handling should be reported before compilation'); } },
    artifacts: { write: async () => 'product-blockers.json' }, emit: () => {},
  } as unknown as ToolContext);
  assert.equal(result.passed, false);
  assert.deepEqual(result.diagnostics.map(({ code, file, line }) => [code, file, line]), [
    ['UNSAFE_NUMERIC_VALIDATOR', 'lib/main.dart', 2], ['UNSAFE_NUMERIC_VALIDATOR', 'lib/main.dart', 9],
  ]);
});

test('safe validation, previously checked numbers, and unrelated parsing are accepted', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-quality-valid-price-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'lib'));
  await fs.writeFile(path.join(root, 'lib/main.dart'), `
    final price = TextFormField(validator: (value) {
      final parsed = double.tryParse(value ?? '');
      return parsed == null || !parsed.isFinite ? 'Enter a valid price' : null;
    });
    final guarded = TextFormField(validator: (value) {
      if (value == null || int.tryParse(value) == null) return 'Enter a whole number';
      return int.tryParse(value)! > 0 ? null : 'Enter a positive number';
    });
    int readKnownQuantity(String normalized) => int.tryParse(normalized)!;
    final example = "validator: (value) => int.tryParse(value!)!";
    // validator: (value) => double.tryParse(value!)!
  `);
  assert.deepEqual(await findProductBlockers(root), []);
});
