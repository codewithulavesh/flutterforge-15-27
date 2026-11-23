import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AIMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { z } from 'zod';
import { createEngineerGraph } from '../../platform/engine/graph.js';
import { EngineerToolRegistry } from '../../platform/engine/tools/index.js';
import { verifyTools } from '../../platform/engine/tools/verify.js';
import { sourceRevision } from '../../platform/engine/sourceRevision.js';
import { verifyWorkspace } from '../../platform/engine/verification.js';
import { DEFAULT_BUDGET, type ToolContext, type EngineerVerification } from '../../platform/engine/types.js';

const call = (name: string, args: Record<string, unknown> = {}) => ({ name, args, id: `${name}-${Math.random()}` });
const invoke = (...calls: ReturnType<typeof call>[]) => new AIMessage({ content: '', tool_calls: calls });
const complete = () => call('complete_project', { summary: 'Counter is ready; browser interaction remains unverified.', acceptanceChecks: ['Counter widget test passes'] });
const pass = (): EngineerVerification => ({ passed: true, summary: 'Injected command fixture passed', errorCount: 0, warningCount: 0, diagnostics: [], evidence: [], at: Date.now() });

async function fixture(responses: Array<AIMessage | (() => Promise<AIMessage>)>, previewReady = true) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ff-reliability-'));
  await writeFile(path.join(root, 'main.dart'), 'original');
  let verifies = 0, models = 0, writes = 0, snapshots = 0;
  const context = {
    projectRoot: root, projectId: 'project', threadId: 'thread', cancelled: () => false, takeInstructions: () => [], emit: () => {},
    preview: { status: () => previewReady ? { status: 'running', url: 'http://preview.test/' } : null },
    checkpoints: { create: async () => ({ id: `checkpoint-${++snapshots}`, createdAt: Date.now() }) },
    verify: async () => { verifies++; return { ...pass(), sourceRevision: await sourceRevision(root) }; },
  } as unknown as ToolContext;
  const registry = new EngineerToolRegistry([
    ...verifyTools,
    { name: 'read_file', description: 'fixture read', schema: z.object({}), invoke: async () => ({ content: 'read' }) },
    { name: 'write_file', description: 'fixture write', schema: z.object({}), invoke: async () => {
      await writeFile(path.join(root, 'main.dart'), `modified-${++writes}`);
      return { content: 'written', changedFiles: [{ path: 'main.dart', action: 'modified' }] };
    } },
  ]);
  const graph = createEngineerGraph({ registry, contextFor: () => context, checkpointer: new MemorySaver(), model: { invoke: async () => {
    models++;
    const response = responses.shift();
    return typeof response === 'function' ? response() : response ?? new AIMessage('Done');
  } } as any });
  return { root, context, graph, input: { startedAt: Date.now(), verificationRequired: true, budget: DEFAULT_BUDGET },
    config: { configurable: { thread_id: 'thread' } }, counts: () => ({ verifies, models, writes, snapshots }),
    close: () => rm(root, { recursive: true, force: true }) };
}

test('read tools preserve current verification instead of forcing another full build', async () => {
  const f = await fixture([invoke(call('write_file')), invoke(call('verify_project')), invoke(call('read_file')), new AIMessage('Done')]);
  try {
    const result = await f.graph.invoke(f.input, f.config);
    assert.equal(result.status, 'completed');
    assert.equal(f.counts().verifies, 1);
    assert.equal(result.verification?.sourceRevision, await sourceRevision(f.root));
    assert.equal(result.lastVerifiedCheckpoint?.id, 'checkpoint-1');
  } finally { await f.close(); }
});

test('a write after a passing verification in the same tool batch invalidates the evidence', async () => {
  const f = await fixture([invoke(call('verify_project'), call('write_file')), new AIMessage('Done')]);
  try {
    const result = await f.graph.invoke(f.input, f.config);
    assert.equal(result.status, 'completed');
    assert.equal(f.counts().verifies, 2);
    assert.equal(result.lastVerifiedCheckpoint?.id, 'checkpoint-2');
  } finally { await f.close(); }
});

test('explicit completion seals the revision without another model turn or later batch mutation', async () => {
  const f = await fixture([invoke(call('write_file')), invoke(complete(), call('write_file'))]);
  try {
    const result = await f.graph.invoke(f.input, f.config);
    assert.equal(result.status, 'completed');
    assert.deepEqual(f.counts(), { verifies: 1, models: 2, writes: 1, snapshots: 1 });
    assert.match(result.finalSummary, /browser interaction remains unverified/);
    assert.equal(result.verification?.sourceRevision, await sourceRevision(f.root));
  } finally { await f.close(); }
});

test('completion cannot seal a project with an unavailable preview', async () => {
  const f = await fixture([invoke(complete()), new AIMessage('Cannot finish')], false);
  try {
    const result = await f.graph.invoke({ ...f.input, budget: { ...DEFAULT_BUDGET, maxModelCalls: 1 } }, f.config);
    assert.equal(result.status, 'failed');
    assert.equal(result.lastVerifiedCheckpoint, null);
    assert.equal(result.verification?.passed, false);
  } finally { await f.close(); }
});

test('finalization refuses source changed outside the tool after successful verification', async () => {
  const f = await fixture([invoke(call('verify_project'))]);
  // The second model turn stands in for an external writer racing the engine.
  const responses = [invoke(call('verify_project')), async () => {
    await writeFile(path.join(f.root, 'main.dart'), 'external change');
    return new AIMessage('Done');
  }];
  const registry = new EngineerToolRegistry(verifyTools);
  const graph = createEngineerGraph({ registry, checkpointer: new MemorySaver(), contextFor: () => f.context,
    model: { invoke: async () => { const next = responses.shift(); return typeof next === 'function' ? next() : next; } } as any });
  try {
    const result = await graph.invoke(f.input, f.config);
    assert.equal(result.status, 'failed');
    assert.match(result.error!, /does not match the verified revision/);
    assert.equal(result.verification, null);
    assert.equal(result.lastVerifiedCheckpoint?.id, 'checkpoint-1');
  } finally { await f.close(); }
});

test('Chat denies complete_project even if the call was preapproved', async () => {
  const completion = complete();
  const f = await fixture([invoke(completion), new AIMessage('Read-only discussion')]);
  try {
    const result = await f.graph.invoke({ ...f.input, executionMode: 'chat', approvedToolCallIds: [completion.id] }, f.config);
    assert.equal(result.status, 'completed');
    assert.equal(f.counts().verifies, 0);
    assert.equal(f.counts().snapshots, 0);
    assert.equal(result.toolCalls[0].ok, false);
  } finally { await f.close(); }
});

test('source revision includes dependency locks and binary assets but excludes build output', async () => {
  const f = await fixture([]);
  try {
    const first = await sourceRevision(f.root);
    await writeFile(path.join(f.root, 'pubspec.lock'), 'resolved-package-v1');
    const locked = await sourceRevision(f.root);
    assert.notEqual(first, locked);
    await writeFile(path.join(f.root, 'logo.png'), Buffer.from([0, 255, 2, 3]));
    const asset = await sourceRevision(f.root);
    assert.notEqual(locked, asset);
    await mkdir(path.join(f.root, 'build'));
    await writeFile(path.join(f.root, 'build', 'generated.dart'), 'generated');
    assert.equal(asset, await sourceRevision(f.root));
    await symlink(path.join(f.root, 'main.dart'), path.join(f.root, 'alias.dart'));
    await assert.rejects(sourceRevision(f.root), /source symlink/);
  } finally { await f.close(); }
});

test('real verification port rejects source changed between analyzer/test/build commands', async () => {
  const f = await fixture([]);
  const commands: string[][] = [];
  const context = { ...f.context,
    artifacts: { write: async () => 'fixture-command-evidence' },
    sandbox: { run: async ({ argv }: { argv: string[] }) => {
      commands.push(argv);
      if (argv[1] === 'test') await writeFile(path.join(f.root, 'main.dart'), 'changed during verification');
      return { exitCode: 0, stdout: '', stderr: '', timedOut: false, killed: false };
    } },
  } as unknown as ToolContext;
  try {
    const result = await verifyWorkspace(context);
    assert.equal(commands.length, 4);
    assert.equal(result.passed, false);
    assert.match(result.summary, /Source changed during verification/);
  } finally { await f.close(); }
});
