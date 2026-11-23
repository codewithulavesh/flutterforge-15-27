import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FlutterVisualEditor, applyVisualProperty, dartString, type AstWidget } from '../../platform/visualEditor/service.js';

const original = "import 'package:flutter/material.dart';\nvoid main() { runApp(const Text('Hello', style: TextStyle(color: Color(0xff123456)))); }\n";
function widget(content = original): AstWidget {
  const textStart = content.indexOf("'Hello'") >= 0 ? content.indexOf("'Hello'") : content.indexOf('"', content.indexOf('Text('));
  const textEnd = content[textStart] === "'" ? content.indexOf("'", textStart + 1) + 1 : content.indexOf('"', textStart + 1) + 1;
  const colorStart = content.indexOf('Color(');
  return { id: 'lib/main.dart:0', path: 'lib/main.dart', line: 2, column: 24, widget: 'Text', constructorOffset: content.indexOf('Text('), constructorLength: 4, argumentOffset: content.indexOf('Text(') + 5,
    properties: [{ name: 'text', kind: 'text', value: content.slice(textStart + 1, textEnd - 1), offset: textStart, length: textEnd - textStart }, { name: 'color', kind: 'color', value: '#FF123456', offset: colorStart, length: content.indexOf(')', colorStart) + 1 - colorStart }] };
}
async function fixture(t: any, options: { build?: () => Promise<void> } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-visual-test-'));
  await fs.mkdir(path.join(root, 'lib')); await fs.writeFile(path.join(root, 'lib/main.dart'), original);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const service = new FlutterVisualEditor({ projectRoot: root, sandbox: { run: async () => { throw new Error('No fake compiler success'); } }, publish: async () => { throw new Error('No fake preview publish'); },
    parse: async files => files.map(f => widget(f.content)), build: async () => { await options.build?.(); return 'http://127.0.0.1:9000/session/'; } });
  return { root, service };
}
test('literal edits preserve surrounding Dart and escape interpolation/injection', () => {
  assert.equal(dartString('hello $name\n"'), '"hello \\$name\\n\\\""');
  const changed = applyVisualProperty(original, widget(), 'text', "'); evil(); // $name");
  assert.ok(changed.includes('"\'); evil(); // \\$name"'));
  assert.ok(changed.endsWith('Color(0xff123456)))); }\n'));
  assert.ok(applyVisualProperty(original, widget(), 'color', '#334455').includes('Color(0xFF334455)'));
  assert.throws(() => applyVisualProperty(original, widget(), 'color', 'Colors.red; evil()'), /hexadecimal/);
  assert.throws(() => applyVisualProperty(original, widget(), 'padding', '2'), /not supported/);
});
test('session revision guards edits, undo, redo and invalidation', async t => {
  const { root, service } = await fixture(t);
  const session = await service.start('http://localhost:5173');
  const applied = await service.apply({ sessionId: session.sessionId, expectedRevision: session.revision, widgetId: session.widgets[0].id, property: 'text', value: 'World' });
  assert.ok(applied.canUndo); assert.notEqual(applied.revision, session.revision);
  assert.equal(await fs.readFile(path.join(root, 'lib/main.dart'), 'utf8'), applied.change.after);
  await assert.rejects(service.apply({ sessionId: session.sessionId, expectedRevision: session.revision, widgetId: session.widgets[0].id, property: 'text', value: 'Stale' }), /Source changed/);
  const undone = await service.undo({ sessionId: session.sessionId, expectedRevision: applied.revision });
  assert.equal(await fs.readFile(path.join(root, 'lib/main.dart'), 'utf8'), original); assert.ok(undone.canRedo);
  const redone = await service.redo({ sessionId: session.sessionId, expectedRevision: undone.revision });
  assert.equal(redone.change.after, applied.change.after);
  service.invalidate(); await assert.rejects(service.undo({ sessionId: session.sessionId, expectedRevision: redone.revision }), /expired/);
});
test('wrong sessions, external edits, invalid origins and symlinks fail closed', async t => {
  const { root, service } = await fixture(t);
  await assert.rejects(service.start('https://workspace.example/path'), /origin/);
  const session = await service.start('https://workspace.example');
  await assert.rejects(service.undo({ sessionId: 'another-project', expectedRevision: session.revision }), /another project/);
  await fs.writeFile(path.join(root, 'lib/main.dart'), original + '// changed');
  await assert.rejects(service.undo({ sessionId: session.sessionId, expectedRevision: session.revision }), /Source changed/);
  await fs.symlink('/etc/passwd', path.join(root, 'lib/escape.dart'));
  await assert.rejects(service.start('https://workspace.example'), /symlinks/);
});
test('validation failure never writes source and concurrent requests are denied', async t => {
  let fail = false;
  const { root, service } = await fixture(t, { build: async () => { if (fail) throw new Error('Compiler rejected candidate'); } });
  const session = await service.start('https://workspace.example'); fail = true;
  await assert.rejects(service.apply({ sessionId: session.sessionId, expectedRevision: session.revision, widgetId: session.widgets[0].id, property: 'text', value: 'Rejected' }), /Compiler rejected/);
  assert.equal(await fs.readFile(path.join(root, 'lib/main.dart'), 'utf8'), original);
  const pending = service.start('https://workspace.example');
  await assert.rejects(service.start('https://workspace.example'), /already in progress/);
  await assert.rejects(pending, /Compiler rejected/);
});
test('bookkeeping symlinks are rejected before parser commands execute', async t => {
  const { root } = await fixture(t);
  await fs.symlink(os.tmpdir(), path.join(root, '.flutterforge'));
  const service = new FlutterVisualEditor({ projectRoot: root, sandbox: { run: async () => { throw new Error('must not execute'); } }, publish: async () => ({ url: '' }) });
  await assert.rejects(service.start('http://localhost:5173'), /symlinked/);
});
