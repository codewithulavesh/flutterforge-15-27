import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { z } from 'zod';
import { createEngineerGraph, trimEngineerHistory } from '../../platform/engine/graph.js';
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
