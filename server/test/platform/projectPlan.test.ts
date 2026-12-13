import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { MemorySaver } from '@langchain/langgraph';
import { AIMessage } from '@langchain/core/messages';
import { EngineerRuntime } from '../../platform/engine/runtime.js';
import { Database } from '../../platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';
import { z } from 'zod';
import { EngineerToolRegistry } from '../../platform/engine/tools/index.js';
import { planInput } from '../../platform/engine/plan.js';

const product = {
  title: 'Stats', objective: 'Give athletes a training dashboard.', screens: ['Weekly dashboard'],
  designSystem: { palette: 'Navy and lime', typography: 'System sans', spacing: '8px grid', components: 'Accessible metric cards' },
  acceptanceChecks: ['Weekly total is visible'],
  milestones: [
    { title: 'Dashboard', deliverable: 'Update the screen.', acceptanceChecks: ['Test the new state.'] },
    { title: 'History', deliverable: 'Add history screen.', acceptanceChecks: ['Existing sessions listed'] },
  ],
};

test('plan uses the tool-free model and current project source without starting or modifying a run', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ff-plan-'));
  const db = await Database.open({ file: ':memory:' });
  await db.migrate(PLATFORM_MIGRATIONS);
  let context: any;
  const runtime = await EngineerRuntime.create({ db, dataDir, checkpointer: new MemorySaver(),
    model: { invoke() { assert.fail('Planning invoked tool-bound model'); } } as any,
    planModel: { invoke: async (messages: any[], config: any) => {
      assert.ok(config.signal instanceof AbortSignal);
      context = JSON.parse(messages[1].content);
      return new AIMessage(JSON.stringify(product));
    } } as any,
  });
  t.after(async () => { await runtime.close(); db.close(); await rm(dataDir, { recursive: true, force: true }); });
  const identity = { tenantId: 't', projectId: 'p', actor: 'developer' };
  const root = path.join(dataDir, 'engine', 'projects', runtime.threadId(identity));
  const source = 'void main() => runApp(Original());';
  await mkdir(path.join(root, 'lib'), { recursive: true });
  await writeFile(path.join(root, 'lib/main.dart'), source);
  const result = await runtime.plan(identity, { prompt: 'Add a dashboard', files: [{ path: 'lib/main.dart', content: 'STALE' }] });
  assert.equal(result.revision, 1);
  assert.deepEqual(result.spec, product);
  assert.match(result.plan, /Test the new state/);
  assert.deepEqual(context.sources, [{ path: 'lib/main.dart', excerpt: source }]);
  assert.match(context.skills, /project skills/i);
  assert.equal(await readFile(path.join(root, 'lib/main.dart'), 'utf8'), source);
  assert.equal(await db.get('SELECT id FROM engineer_threads WHERE project_id = ?', 'p'), undefined);
  assert.equal(planInput.safeParse({ prompt: 'x', files: [{ path: '.env', content: '' }] }).success, false);
  assert.equal(planInput.safeParse({ prompt: 'x', files: [{ path: 'lib/main.dart', content: 'X'.repeat(2401) }] }).success, false);
});

test('milestone runs persist verified progress, reject stale edits, and retry the unfinished slice after restart', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ff-milestones-'));
  const db = await Database.open({ file: path.join(dataDir, 'control.sqlite') });
  await db.migrate(PLATFORM_MIGRATIONS);
  const identity = { tenantId: 'tenant-a', projectId: 'app', actor: 'developer' };
  const checkpointer = new MemorySaver();
  let gatePasses = false, calls = 0;
  const options = { db, dataDir, checkpointer,
    model: { invoke: async (messages: any[]) => {
      const objective = messages.filter(message => message._getType() === 'human').map(message => message.text).join('\n');
      if (calls++ === 0) assert.match(objective, /Navy and lime/);
      return new AIMessage('Ready for verification');
    } } as any,
    context: (base: any) => ({ ...base, verify: async () => ({ passed: gatePasses, summary: gatePasses ? 'Flutter gates passed' : 'A widget test failed', diagnostics: [], evidence: ['fixture'], errorCount: gatePasses ? 0 : 1, warningCount: 0, at: Date.now() }) }),
  };
  let runtime = await EngineerRuntime.create(options);
  t.after(async () => { await runtime.close(); db.close(); await rm(dataDir, { recursive: true, force: true }); });
  const saved = await runtime.saveSpec(identity, { expectedRevision: 0, spec: product });
  assert.deepEqual(saved.milestones.map(m => m.status), ['pending','pending']);
  assert.equal((await runtime.getSpec({ ...identity, tenantId: 'tenant-b' })).spec, null);
  await assert.rejects(runtime.saveSpec(identity, { expectedRevision: 0, spec: product }), /changed/);
  const first = await runtime.startMilestone(identity, { expectedRevision: 1 });
  await runtime.wait(identity);
  let state = await runtime.getSpec(identity);
  assert.equal(state.milestones[0].runId, first.runId);
  assert.equal(state.milestones[0].status, 'failed');
  assert.match(state.milestones[0].detail!, /widget test failed/);
  assert.equal(state.milestones[1].status, 'pending');
  await runtime.close();
  runtime = await EngineerRuntime.create(options);
  gatePasses = true;
  const retry = await runtime.startMilestone(identity, { expectedRevision: 1 });
  await runtime.wait(identity);
  assert.notEqual(retry.runId, first.runId);
  state = await runtime.getSpec(identity);
  assert.deepEqual(state.milestones.map(m => m.status), ['verified','pending']);
  const edited = { ...product, milestones: [product.milestones[0], { ...product.milestones[1], title: 'Session history' }] };
  state = await runtime.saveSpec(identity, { expectedRevision: 1, spec: edited });
  assert.equal(state.revision, 2);
  assert.equal(state.milestones[0].runId, retry.runId);
  await assert.rejects(runtime.startMilestone(identity, { expectedRevision: 1 }), /Reload/);
  await runtime.startMilestone(identity, { expectedRevision: 2 });
  await runtime.wait(identity);
  assert.deepEqual((await runtime.getSpec(identity)).milestones.map(m => m.status), ['verified','verified']);
  await assert.rejects(runtime.startMilestone(identity, { expectedRevision: 2 }), /Every milestone/);
});

test('milestone waiting for approval can resume or cancel without losing project scope', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'ff-milestone-resume-'));
  const db = await Database.open({ file: ':memory:' });
  await db.migrate(PLATFORM_MIGRATIONS);
  const identity = { tenantId: 'tenant', projectId: 'app', actor: 'owner' };
  const checkpointer = new MemorySaver();
  let calls = 0;
  const options = { db, dataDir, checkpointer,
    model: { invoke: async () => calls++ === 0 ? new AIMessage({ content: '', tool_calls: [{ id: 'w', name: 'write', args: {} }] }) : new AIMessage('Done') } as any,
    registry: new EngineerToolRegistry([{ name: 'write', description: 'edit fixture', schema: z.object({}),
      approval: () => ({ required: true, risk: 'high' }),
      invoke: async () => ({ content: 'ok', changedFiles: [{ action: 'created', path: 'lib/main.dart' }] }) }]),
    context: (base: any) => ({ ...base, verify: async () => ({ passed: true, summary: 'Passed', diagnostics: [], evidence: [], errorCount: 0, warningCount: 0, at: Date.now() }) }),
  };
  let runtime = await EngineerRuntime.create(options);
  t.after(async () => { await runtime.close(); db.close(); await rm(dataDir, { recursive: true, force: true }); });
  await runtime.saveSpec(identity, { expectedRevision: 0, spec: product });
  const run = await runtime.startMilestone(identity, { expectedRevision: 1 });
  await runtime.wait(identity);
  assert.equal((await runtime.state(identity)).status, 'awaiting_approval');
  await assert.rejects(runtime.saveSpec(identity, { expectedRevision: 1, spec: product }), /active milestone/);
  await runtime.close();
  runtime = await EngineerRuntime.create(options);
  const approval = (await runtime.state(identity)).approval!;
  const resumed = await runtime.resume(identity, { approved: true, approvalId: approval.id });
  assert.deepEqual(resumed, run);
  await runtime.wait(identity);
  assert.equal((await runtime.getSpec(identity)).milestones[0].status, 'verified');
  calls = 0;
  await runtime.startMilestone(identity, { expectedRevision: 1 });
  await runtime.wait(identity);
  await runtime.control(identity, 'cancel');
  assert.equal((await runtime.getSpec(identity)).milestones[1].status, 'cancelled');
});
