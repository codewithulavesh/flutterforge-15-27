import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { EngineerToolRegistry } from '../../platform/engine/tools/index.js';
import type { ToolContext } from '../../platform/engine/types.js';

test('direct tool dispatch validates arguments and applies schema defaults before side effects', async () => {
  let calls = 0;
  const registry = new EngineerToolRegistry([{
    name: 'fixture', description: 'fixture', schema: z.object({ limit: z.number().int().positive().default(10) }).strict(),
    invoke: async args => { calls++; return { content: String(args.limit) }; },
  }]);
  const context = { cancelled: () => false } as ToolContext;
  await assert.rejects(registry.invoke('fixture', { limit: -1 }, context));
  await assert.rejects(registry.invoke('fixture', { unexpected: true }, context));
  assert.equal(calls, 0);
  assert.equal((await registry.invoke('fixture', {}, context)).content, '10');
  assert.equal(calls, 1);
  await assert.rejects(registry.invoke('fixture', {}, { cancelled: () => true } as ToolContext), /cancelled/);
  assert.equal(calls, 1);
});
