import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../platform/storage/database.js';
import { trajectoryTools } from '../../platform/engine/tools/trajectory.js';
import type { ToolContext } from '../../platform/engine/types.js';

test('trajectory history is scoped, chronological and excludes raw tool arguments', async () => {
  const db = await Database.open({ file: ':memory:' });
  try {
    await db.exec('CREATE TABLE engineer_threads (id TEXT, tenant_id TEXT, project_id TEXT); CREATE TABLE engine_events (thread_id TEXT, run_id TEXT, seq INTEGER, payload_json TEXT);');
    await db.run('INSERT INTO engineer_threads VALUES (?, ?, ?)', 't', 'owner', 'p');
    for (let seq = 1; seq <= 3; seq++) await db.run('INSERT INTO engine_events VALUES (?, ?, ?, ?)', 't', 'r', seq, JSON.stringify({ seq, message: 'feedback', args: { secret: 'hidden' } }));
    const tool = trajectoryTools(db)[0];
    const context = { threadId: 't', tenantId: 'owner', projectId: 'p' } as ToolContext;
    const result = await tool.invoke({ limit: 2 }, context);
    assert.deepEqual(JSON.parse(result.content).map((event: any) => event.seq), [2, 3]);
    assert.doesNotMatch(result.content, /hidden/);
    await assert.rejects(tool.invoke({ limit: 2 }, { ...context, tenantId: 'other' }), /unavailable/);
    assert.equal((await tool.invoke({ limit: 2, runId: 'missing' }, context)).content, '[]');
  } finally { db.close(); }
});
