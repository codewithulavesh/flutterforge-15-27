import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Database } from '../../platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';
import { loadCapabilities, saveCapabilities, capabilityContext } from '../../platform/connectors/agentCapabilities.js';
import { validateMcpEndpoint } from '../../platform/connectors/mcpClient.js';
import { mcpTools } from '../../platform/engine/tools/mcp.js';
import { toolAllowed } from '../../platform/engine/executionMode.js';

test('capabilities isolate tenants and projects, reject stale edits, and only inject enabled skills', async () => {
 const db = await Database.open({ file: ':memory:' });
 try {
  await db.migrate(PLATFORM_MIGRATIONS);
  const scope = { tenantId: 'one', projectId: 'project' };
  const defaults = await loadCapabilities(db, scope);
  const saved = await saveCapabilities(db, scope, { ...defaults, skills: [
   { id: randomUUID(), name: 'Brand', instructions: 'Use saffron accents.', enabled: true },
   { id: randomUUID(), name: 'Unused', instructions: 'NEVER_INCLUDE', enabled: false },
  ] });
  assert.equal(saved.revision, 1);
  assert.match((await capabilityContext(db, scope)).join(''), /saffron/);
  assert.doesNotMatch((await capabilityContext(db, scope)).join(''), /NEVER_INCLUDE/);
  await assert.rejects(saveCapabilities(db, scope, defaults), /another session/);
  assert.deepEqual(await loadCapabilities(db, { ...scope, tenantId: 'two' }), defaults);
  assert.deepEqual(await loadCapabilities(db, { ...scope, projectId: 'other' }), defaults);
  await assert.rejects(saveCapabilities(db, scope, { ...saved, skills: [saved.skills[0], saved.skills[0]] }), /Duplicate/);
  await assert.rejects(saveCapabilities(db, scope, { ...saved, servers: [{ id: randomUUID(), name: 'Bad', enabled: true, url: 'https://user:secret@example.com/mcp', tokenEnv: '' }] }), /credentials/);
  const tools = mcpTools(db);
  assert.equal(tools[1].approval?.({}).required, true);
  assert.equal(toolAllowed('chat', 'mcp_call_tool'), false);
  assert.equal(toolAllowed('build', 'mcp_call_tool'), true);
 } finally { await db.close(); }
});
test('MCP endpoint policy requires explicit origins, HTTPS, and no URL secrets', () => {
 assert.throws(() => validateMcpEndpoint('https://unknown.example/mcp', ''), /origin/);
 assert.throws(() => validateMcpEndpoint('http://remote.example/mcp', 'http://remote.example'), /HTTPS/);
 assert.throws(() => validateMcpEndpoint('https://tools.example/mcp?token=secret', 'https://tools.example'), /credentials/);
 assert.equal(validateMcpEndpoint('http://127.0.0.1:3001/mcp', 'http://127.0.0.1:3001').pathname, '/mcp');
});
