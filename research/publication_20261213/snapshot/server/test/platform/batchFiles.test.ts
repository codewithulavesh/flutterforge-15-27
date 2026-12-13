import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { AIMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { writeFilesTool } from '../../platform/engine/tools/batchFiles.js';
import { createEngineerToolRegistry } from '../../platform/engine/tools/index.js';
import { createEngineerGraph } from '../../platform/engine/graph.js';
import { DEFAULT_BUDGET, type ToolContext } from '../../platform/engine/types.js';

async function fixture() {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-batch-files-'));
  const root = path.join(data, 'project');
  await fs.mkdir(root);
  const context = { projectRoot: root, projectId: 'p', threadId: 'tenant-project', actor: 'owner', runId: 'run', artifactsDir: path.join(data, 'artifacts'),
    cancelled: () => false, takeInstructions: () => [], emit: () => {},
  } as unknown as ToolContext;
  return { root, context, close: () => fs.rm(data, { recursive: true, force: true }) };
}

test('atomic batch writes related files and reports actual created, modified and unchanged actions', async () => {
  const f = await fixture();
  try {
    await fs.writeFile(path.join(f.root, 'existing.dart'), 'before');
    await fs.writeFile(path.join(f.root, 'same.dart'), 'unchanged');
    const beforeHash = createHash('sha256').update('before').digest('hex');
    const result = await writeFilesTool.invoke({ files: [
      { path: './lib/screen.dart', content: 'class Screen {}', expectedSha256: null },
      { path: 'existing.dart', content: 'after', expectedSha256: beforeHash },
      { path: 'same.dart', content: 'unchanged' },
    ] }, f.context);
    assert.deepEqual(result.changedFiles?.map(file => [file.path, file.action]), [['lib/screen.dart', 'created'], ['existing.dart', 'modified']]);
    assert.equal(await fs.readFile(path.join(f.root, 'existing.dart'), 'utf8'), 'after');
    assert.equal(await fs.readFile(path.join(f.root, 'lib/screen.dart'), 'utf8'), 'class Screen {}');
    assert.equal(result.data?.unchanged, 1);
    assert.ok(result.data?.transactionId);
  } finally { await f.close(); }
});

test('invalid later paths, secrets, symlinks and duplicate normalized paths cannot partially write a batch', async () => {
  const f = await fixture();
  try {
    await fs.symlink(os.tmpdir(), path.join(f.root, 'linked'));
    for (const unsafe of ['../escape.dart', '.env', '.git/config', 'linked/escape.dart']) {
      await assert.rejects(writeFilesTool.invoke({ files: [{ path: 'first.dart', content: 'must not appear' }, { path: unsafe, content: 'bad' }] }, f.context));
      await assert.rejects(fs.access(path.join(f.root, 'first.dart')));
    }
    await assert.rejects(writeFilesTool.invoke({ files: [{ path: 'lib//a.dart', content: 'one' }, { path: './lib/a.dart', content: 'two' }] }, f.context), /Duplicate/);
    await assert.rejects(fs.access(path.join(f.root, 'lib/a.dart')));
  } finally { await f.close(); }
});

test('stale source precondition rejects the whole batch and leaves existing content untouched', async () => {
  const f = await fixture();
  try {
    await fs.writeFile(path.join(f.root, 'existing.dart'), 'actual');
    for (const expectedSha256 of ['0'.repeat(64), null]) {
      await assert.rejects(writeFilesTool.invoke({ files: [
        { path: 'first.dart', content: 'must not appear' },
        { path: 'existing.dart', content: 'bad replacement', expectedSha256 },
      ] }, f.context), (error: any) => error.code === 'SOURCE_PRECONDITION_FAILED');
      await assert.rejects(fs.access(path.join(f.root, 'first.dart')));
      assert.equal(await fs.readFile(path.join(f.root, 'existing.dart'), 'utf8'), 'actual');
    }
  } finally { await f.close(); }
});

test('UTF-8 byte limits and no-delete schema fail before writing', async () => {
  const f = await fixture();
  try {
    await assert.rejects(writeFilesTool.invoke({ files: [{ path: 'a.dart', content: '🙂'.repeat(600000) }] }, f.context), /limit/);
    await assert.rejects(writeFilesTool.invoke({ files: Array.from({ length: 3 }, (_, i) => ({ path: `${i}.dart`, content: 'a'.repeat(1500000) })) }, f.context), /limit/);
    await assert.rejects(writeFilesTool.invoke({ files: [{ path: 'a.dart', content: null }] }, f.context), /Invalid/);
    await assert.rejects(writeFilesTool.invoke({ files: Array.from({ length: 33 }, (_, i) => ({ path: `${i}.dart`, content: '' })) }, f.context), /Invalid/);
    assert.deepEqual(await fs.readdir(f.root), []);
  } finally { await f.close(); }
});

test('registered batch tool cannot execute in Chat even with preapproved call IDs', async () => {
  const f = await fixture();
  let turns = 0;
  try {
    const registry = createEngineerToolRegistry();
    assert.ok(registry.get('write_files'));
    const graph = createEngineerGraph({ registry, checkpointer: new MemorySaver(), contextFor: () => f.context,
      model: { invoke: async () => turns++ === 0 ? new AIMessage({ content: '', tool_calls: [{ id: 'batch', name: 'write_files', args: { files: [{ path: 'a.dart', content: 'bad' }] } }] }) : new AIMessage('Read only') } as any,
    });
    const result = await graph.invoke({ executionMode: 'chat', startedAt: Date.now(), budget: DEFAULT_BUDGET, approvedToolCallIds: ['batch'] }, { configurable: { thread_id: 'chat-batch' } });
    assert.equal(result.status, 'completed');
    assert.equal(result.toolCalls[0].ok, false);
    assert.match(result.toolCalls[0].error!, /Blocked by chat/);
    assert.deepEqual(await fs.readdir(f.root), []);
  } finally { await f.close(); }
});
