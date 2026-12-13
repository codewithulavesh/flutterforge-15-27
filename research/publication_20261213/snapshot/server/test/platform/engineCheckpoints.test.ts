import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createCheckpointPort } from '../../platform/engine/checkpoints.js';
import { EngineerRuntime } from '../../platform/engine/runtime.js';
import { Database } from '../../platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';
import { AIMessage } from '@langchain/core/messages';
import type { ToolContext } from '../../platform/engine/types.js';

test('checkpoint restores source, lockfiles and binary assets together without exposing secrets', async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-checkpoint-'));
  const root = path.join(data, 'project');
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  const asset = Buffer.from([0, 255, 128, 1, 13, 10]);
  await fs.writeFile(path.join(root, 'assets/logo.png'), asset);
  await fs.writeFile(path.join(root, 'pubspec.lock'), 'locked: 1');
  await fs.writeFile(path.join(root, '.env'), 'SECRET=private');
  const port = createCheckpointPort(data, 'tenant:project', root);
  try {
    const checkpoint = await port.create('Working app');
    const stored = await fs.readFile(checkpoint.path!, 'utf8');
    assert.equal(stored.includes('SECRET'), false);
    assert.equal(stored.includes('.env'), false);
    await fs.writeFile(path.join(root, 'assets/logo.png'), 'changed');
    await fs.writeFile(path.join(root, 'pubspec.lock'), 'locked: 2');
    await fs.writeFile(path.join(root, 'extra.dart'), 'new');
    await fs.writeFile(path.join(root, '.env'), 'SECRET=rotated');
    const result = await port.restore(checkpoint.id);
    assert.equal(result.deleted, 1);
    assert.deepEqual(await fs.readFile(path.join(root, 'assets/logo.png')), asset);
    assert.equal(await fs.readFile(path.join(root, 'pubspec.lock'), 'utf8'), 'locked: 1');
    assert.equal(await fs.readFile(path.join(root, '.env'), 'utf8'), 'SECRET=rotated');
    assert.equal((await port.list()).length, 1);
    await assert.rejects(createCheckpointPort(data, 'other-project', root).restore(checkpoint.id), /Checkpoint/);
  } finally { await fs.rm(data, { recursive: true, force: true }); }
});

test('corrupt and malicious checkpoints cannot partially restore source', async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-checkpoint-denial-'));
  const root = path.join(data, 'project');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root, 'main.dart'), 'original');
  const port = createCheckpointPort(data, 'project', root);
  try {
    const checkpoint = await port.create('Before');
    const stored = JSON.parse(await fs.readFile(checkpoint.path!, 'utf8'));
    stored.files['main.dart'] = Buffer.from('tampered').toString('base64');
    await fs.writeFile(checkpoint.path!, JSON.stringify(stored));
    await assert.rejects(port.restore(checkpoint.id), /integrity/);
    assert.equal((await port.list()).length, 0);
    await fs.writeFile(checkpoint.path!, JSON.stringify({ id: checkpoint.id, label: 'legacy', createdAt: Date.now(), files: { 'main.dart': 'changed', '../escape': 'bad' } }));
    await assert.rejects(port.restore(checkpoint.id), /escapes/);
    assert.equal(await fs.readFile(path.join(root, 'main.dart'), 'utf8'), 'original');
    await assert.rejects(port.restore('../invalid'), /Invalid checkpoint id/);
    await fs.symlink(path.join(data, 'outside'), path.join(root, 'linked'));
    await assert.rejects(port.create('Unsafe'), /symlink/);
  } finally { await fs.rm(data, { recursive: true, force: true }); }
});

test('runtime restore uses the same tenant project, verifies restored files and creates a recovery checkpoint', async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-runtime-restore-'));
  const db = await Database.open({ file: path.join(data, 'control.sqlite') });
  await db.migrate(PLATFORM_MIGRATIONS);
  const identity = { tenantId: 'tenant', projectId: 'project', actor: 'owner' };
  let verifiedSource = '';
  const runtime = await EngineerRuntime.create({ db, dataDir: data,
    model: { invoke: async () => new AIMessage('Ready') } as any,
    context: (context: ToolContext) => ({ ...context, verify: async () => {
      verifiedSource = await fs.readFile(path.join(context.projectRoot, 'main.dart'), 'utf8');
      return { passed: true, summary: 'Fixture verification', errorCount: 0, warningCount: 0, diagnostics: [], evidence: [], at: Date.now() };
    } }),
  });
  try {
    await runtime.start(identity, 'Inspect', [], {}, undefined, [], undefined, 'chat');
    await runtime.wait(identity);
    const root = path.join(data, 'engine', 'projects', runtime.threadId(identity));
    await fs.writeFile(path.join(root, 'main.dart'), 'before');
    const checkpoint = await createCheckpointPort(data, runtime.threadId(identity), root).create('First');
    await fs.writeFile(path.join(root, 'main.dart'), 'after');
    const listed = await runtime.checkpoints(identity);
    assert.equal('path' in listed[0], false);
    await assert.rejects(runtime.restoreCheckpoint({ ...identity, tenantId: 'other' }, checkpoint.id));
    await assert.rejects(runtime.restoreCheckpoint(identity, 'unknown'), /Checkpoint/);
    const run = await runtime.restoreCheckpoint(identity, checkpoint.id);
    assert.equal(run.accepted, true);
    await runtime.wait(identity);
    assert.equal(verifiedSource, 'before');
    assert.equal((await runtime.state(identity)).status, 'completed');
    assert.equal((await runtime.files(identity)).find(file => file.path === 'main.dart')?.content, 'before');
    assert.ok((await runtime.checkpoints(identity)).some(item => item.label === 'Before checkpoint restoration'));
  } finally { await runtime.close(); db.close(); await fs.rm(data, { recursive: true, force: true }); }
});
