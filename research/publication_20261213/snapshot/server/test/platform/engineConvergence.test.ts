import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { z } from 'zod';
import { decodeToolContainers, compactWriteHistory, createEngineerGraph, trimEngineerHistory } from '../../platform/engine/graph.js';
import { EngineerToolRegistry } from '../../platform/engine/tools/index.js';
import { DEFAULT_BUDGET, type ToolContext } from '../../platform/engine/types.js';

test('history drops complete old tool batches by character budget without mutating audit messages', () => {
  const messages = [new HumanMessage('old request'),
    new AIMessage({ content: '', tool_calls: [{ id: 'old', name: 'read_file', args: {} }] }),
    new ToolMessage({ tool_call_id: 'old', content: 'x'.repeat(10000) }),
    new HumanMessage('latest request'),
    new AIMessage({ content: '', tool_calls: [{ id: 'current', name: 'read_file', args: {} }] }),
    new ToolMessage({ tool_call_id: 'current', content: 'latest source' }),
  ];
  const history = trimEngineerHistory(messages, 48, 3000);
  assert.deepEqual(history.map(message => message._getType()), ['human', 'ai', 'tool']);
  assert.equal((history[2] as ToolMessage).tool_call_id, 'current');
  assert.equal(messages.length, 6);
  assert.equal((messages[2].content as string).length, 10000);
});

test('a long-running session serializes only its retained history window', () => {
  let serialized = 0;
  const history = Array.from({ length: 1200 }, (_, i) => {
    const message = new HumanMessage('turn ' + i);
    const serialize = message.toDict.bind(message);
    message.toDict = () => { serialized++; return serialize(); };
    return message;
  });
  assert.deepEqual(trimEngineerHistory(history, 48), history.slice(-48));
  assert.ok(serialized <= 48, 'serialized ' + serialized + ' messages to retain 48');
});

test('history keeps every response for a retained multi-tool invocation', () => {
  const messages = [new HumanMessage('older'), new AIMessage({ content: '', tool_calls: [
    { id: 'a', name: 'read_file', args: {} }, { id: 'b', name: 'read_file', args: {} },
  ] }), new ToolMessage({ tool_call_id: 'a', content: 'a' }), new ToolMessage({ tool_call_id: 'b', content: 'b' })];
  const history = trimEngineerHistory(messages, 2, 1);
  assert.equal(history.length, 3); // A complete newest batch takes precedence over truncation.
  assert.deepEqual(history.slice(1).map(message => (message as ToolMessage).tool_call_id), ['a', 'b']);
});

async function scenario(options: { changing?: boolean; invalid?: boolean; unknown?: boolean }) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-convergence-'));
  let models = 0, tools = 0;
  const registry = new EngineerToolRegistry([{ name: 'read_file', description: 'read source', schema: z.object({ path: z.string() }), invoke: async () => ({ content: options.changing ? `source changed ${++tools}` : 'unchanged source' }) }]);
  const context = { projectRoot: root, threadId: 'thread', projectId: 'project', cancelled: () => false, takeInstructions: () => [], emit: () => {} } as unknown as ToolContext;
  const graph = createEngineerGraph({ registry, checkpointer: new MemorySaver(), contextFor: () => context,
    model: { invoke: async () => {
      models++;
      return models <= 7 ? new AIMessage({ content: '', tool_calls: [{ id: `call-${models}`, name: options.unknown ? 'nonexistent_tool' : 'read_file', args: options.invalid ? {} : { path: 'main.dart' } }] }) : new AIMessage('Finished reading');
    } } as any });
  try {
    const result = await graph.invoke({ executionMode: 'chat', startedAt: Date.now(), budget: DEFAULT_BUDGET }, { configurable: { thread_id: 'thread' }, recursionLimit: 100 });
    return { result, models };
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test('unchanged read loops stop honestly before exhausting the model budget', async () => {
  const { result, models } = await scenario({});
  assert.equal(result.status, 'failed');
  assert.equal(models, 5);
  assert.match(result.error!, /unchanged evidence five consecutive/);
  assert.equal(result.usage.toolCalls, 5);
});

test('changing read evidence remains available for legitimate polling', async () => {
  const { result, models } = await scenario({ changing: true });
  assert.equal(result.status, 'completed');
  assert.equal(models, 8);
});

test('schema rejections are counted, audited and bounded rather than invisible retries', async () => {
  const { result, models } = await scenario({ invalid: true });
  assert.equal(result.status, 'failed');
  assert.equal(models, 3);
  assert.equal(result.usage.toolCalls, 3);
  assert.equal(result.toolCalls.length, 3);
  assert.ok(result.toolCalls.every(call => !call.ok && call.error?.includes('Invalid arguments')));
});

test('unknown tools consume the attempted-tool budget and stop repeated calls', async () => {
  const { result, models } = await scenario({ unknown: true });
  assert.equal(result.status, 'failed');
  assert.equal(models, 3);
  assert.equal(result.usage.toolCalls, 3);
  assert.equal(result.toolCalls.length, 3);
});

test('provider history compacts only older successful source writes and preserves tool IDs', () => {
  const content = 'class Booking {\n  final String title;\n}\n//' + 'source'.repeat(500);
  const write = (id: string) => new AIMessage({ content: '', tool_calls: [{ id, name: 'write_files', args: { files: [{ path: 'main.dart', content }] } }] });
  const messages = ['success', 'failure', 'latest'].flatMap(id => [write(id), new ToolMessage({ content: id, tool_call_id: id })]);
  const records = ['success', 'failure', 'latest'].map(id => ({ id, name: 'write_files', args: {}, ok: id !== 'failure', at: 0, durationMs: 0, risk: 'low' as const }));
  const history = compactWriteHistory(messages, records);
  assert.equal((history[0] as AIMessage).tool_calls?.[0].id, 'success');
  assert.match(JSON.stringify(history[0].toDict()), /class Booking/);
  assert.ok(!JSON.stringify(history[0].toDict()).includes(JSON.stringify(content)));
  assert.ok(JSON.stringify(messages[0].toDict()).includes(JSON.stringify(content)));
  assert.deepEqual(history.slice(1), messages.slice(1));
});

test('initial context selects relevant paths and omits unrelated source and file contents', async t => {
  const { readProjectContext } = await import('../../platform/engine/graph.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-context-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'lib'));
  for (const file of ['main.dart', 'billing_history.dart', 'profile.dart']) {
    await fs.writeFile(path.join(root, 'lib', file), 'private source body');
  }
  const context = await readProjectContext(root, 'Fix billing history');
  assert.deepEqual(context.fileTree.split('\n'), ['lib/billing_history.dart', 'lib/main.dart']);
});

test('double-encoded structured inputs still undergo ordinary validation and preserve file text', async () => {
  const { writeFilesInput } = await import('../../platform/engine/tools/batchFiles.js');
  const files = [{ path: 'lib/main.dart', content: '{"literal":true}' }];
  assert.deepEqual(writeFilesInput.parse(decodeToolContainers('write_files', { files: JSON.stringify(files) })), { files });
  assert.equal(writeFilesInput.safeParse(decodeToolContainers('write_files', { files: '[{}]' })).success, false);
  assert.deepEqual(decodeToolContainers('save_product_spec', { spec: '{"title":"App"}' }), { spec: { title: 'App' } });
  assert.deepEqual(decodeToolContainers('save_product_spec', { spec: '{' }), { spec: '{' });
  assert.deepEqual(decodeToolContainers('write_file', files[0]), files[0]);
});

test('quota fallback continues the same build and charges both requests to its budget', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-local-fallback-'));
  t.after(() => fs.rm(root, {recursive:true,force:true}));
  const context = {
    projectRoot:root, threadId:'thread', runId:'run', projectId:'project',
    cancelled:()=>false, paused:()=>false, takeInstructions:()=>[], emit:()=>{},
  } as unknown as ToolContext;
  let cloudCalls = 0;
  const local = t.mock.method(globalThis,'fetch',async () => Response.json({
    message:{content:JSON.stringify({action:'read_file',args:{path:'README.md'}})},
    prompt_eval_count:12,eval_count:5,
  }));
  const registry = new EngineerToolRegistry([{
    name:'read_file',description:'Read source',schema:z.object({path:z.string()}),
    invoke:async()=>({content:'project notes'}),
  }]);
  const graph = createEngineerGraph({
    registry,checkpointer:new MemorySaver(),contextFor:()=>context,localFallback:'local-test',
    model:{invoke:async()=>{cloudCalls++;throw new Error('429 quota exhausted');}} as any,
  });
  const result=await graph.invoke({
    executionMode:'build',runId:'run',startedAt:Date.now(),budget:{...DEFAULT_BUDGET,maxModelCalls:2},
  },{configurable:{thread_id:'thread'}});
  assert.equal(cloudCalls,1);
  assert.equal(local.mock.callCount(),1);
  assert.equal(result.usage.modelCalls,2);
  assert.equal(result.toolCalls[0].name,'read_file');
  assert.equal(result.status,'failed');
  assert.match(result.error!,/budget exhausted/);
});
