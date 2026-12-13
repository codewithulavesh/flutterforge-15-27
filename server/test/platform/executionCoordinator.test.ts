import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';
import { dispatchAgentCommand } from '../../platform/teams/controlPlane.js';
import { runAgentWorker, type AgentActivation } from '../../platform/teams/agentRunner.js';
import { dispatchExecutionOutbox } from '../../platform/teams/executionEvents.js';
import { TeamScheduler, type TeamRunInput } from '../../platform/teams/scheduler.js';

function fixture(t: TestContext, limit = 2) {
  const directory = mkdtempSync(path.join(tmpdir(), 'ff-coordinator-'));
  const file = path.join(directory, 'scheduler.sqlite');
  let now = 1000;
  const handles: TeamScheduler[] = [];
  const open = (legacyControlFile?: string) => {
    const store = new TeamScheduler({ file, globalWorkerLimit: limit, tenantWorkerLimit: limit,
      leaseMs: 1000, maxAttempts: 3, now: () => now, legacyControlFile });
    handles.push(store);
    return store;
  };
  t.after(() => { handles.forEach(store => store.close()); rmSync(directory, { recursive: true, force: true }); });
  return { directory, file, open, advance: (ms: number) => { now += ms; } };
}
const input = (tenantId = 'tenant', runId = 'run'): TeamRunInput => ({
  tenantId, runId, projectId: 'project', baseRevision: 'base', workerLimit: 1,
  assignments: [{ id: 'a', role: 'implementation' }],
});
const create = (store: TeamScheduler, parent?: string) =>
  (store.control('tenant', 'project', { op: 'create', parent }) as { agent: string }).agent;
const activate = (store: TeamScheduler, agent?: string) =>
  (store.control('tenant', 'project', { op: 'claim', agent }) as { activation: AgentActivation | null }).activation;

test('ACP heartbeat, checkpoint and idempotent completion survive reopening with one parent notification', t => {
  const f = fixture(t);
  const store = f.open();
  const parent = create(store);
  const agent = create(store, parent);
  store.control('tenant', 'project', { op: 'send', to: agent, content: 'work' });
  const task = activate(store, agent)!;
  f.advance(100_000);
  const heartbeat = store.control('tenant', 'project', { op: 'heartbeat', agent, lease: task.lease }) as { expires: number };
  assert.ok(heartbeat.expires > task.expires);
  const state = { summary: 'Read routes', nextAction: 'Update route', completedTasks: ['read'], remainingTasks: ['write'], artifactReferences: [] };
  store.control('tenant', 'project', { op: 'checkpoint', agent, lease: task.lease, state });
  f.advance(30_000);
  const reopened = f.open();
  assert.deepEqual((reopened.control('tenant', 'project', { op: 'checkpoints', agent }) as { checkpoints: { state: unknown }[] }).checkpoints[0].state, state);
  const completion = { op: 'complete', agent, lease: task.lease, content: 'finished' } as const;
  assert.deepEqual(reopened.control('tenant', 'project', completion), { completed: true });
  assert.deepEqual(reopened.control('tenant', 'project', completion), { completed: true });
  const history = reopened.control('tenant', 'project', { op: 'history', agent: parent }) as { history: unknown[] };
  assert.equal(history.history.length, 1);
  assert.throws(() => reopened.control('tenant', 'project', { ...completion, content: 'different' }));
  assert.throws(() => reopened.control('other', 'project', { op: 'checkpoints', agent }));
  assert.deepEqual(reopened.events('other', 'project'), []);
});

test('cancellation revokes descendant leases and terminals reject resume and messages', t => {
  const store = fixture(t).open();
  const parent = create(store);
  const agent = create(store, parent);
  store.control('tenant', 'project', { op: 'send', to: agent, content: 'work' });
  const task = activate(store, agent)!;
  store.control('tenant', 'project', { op: 'cancel', agent: parent });
  for (const command of [
    { op: 'heartbeat', agent, lease: task.lease },
    { op: 'complete', agent, lease: task.lease, content: 'late' },
    { op: 'resume', agent },
    { op: 'send', to: agent, content: 'late' },
  ] as const) assert.throws(() => store.control('tenant', 'project', command));
  assert.equal(activate(store), null);
});

test('generic claims and paid tasks share capacity across independent connections', t => {
  const f = fixture(t, 1);
  const a = f.open();
  const b = f.open();
  a.enqueue(input());
  const agent = create(b);
  b.control('tenant', 'project', { op: 'send', to: agent, content: 'work' });
  const generic = activate(b)!;
  assert.equal(a.claimNext('paid-worker'), null);
  b.control('tenant', 'project', { op: 'complete', agent, lease: generic.lease, content: 'done' });
  const paid = a.claimNext('paid-worker')!;
  b.control('tenant', 'project', { op: 'send', to: agent, content: 'next' });
  assert.equal(activate(b), null);
  assert.equal(a.complete({ ...paid, result: { files: [] } }), true);
  assert.equal(a.complete({ ...paid, result: { files: [] } }), true);
  assert.ok(activate(b));
});

test('durable tenant rotation, pause fencing, resume and overlapping write scopes', t => {
  const f = fixture(t, 4);
  const store = f.open();
  store.enqueue({ ...input('alpha', 'a'), workerLimit: 3, assignments: [
    { id: 'first', role: 'implementation', writeScope: ['lib'] },
    { id: 'second', role: 'implementation', writeScope: ['lib/screen.dart'] },
    { id: 'tests', role: 'verification', writeScope: ['test'] },
  ] });
  store.enqueue(input('beta', 'b'));
  const first = store.claimNext('w1')!;
  assert.equal(first.tenantId, 'alpha');
  const second = f.open().claimNext('w2')!;
  assert.equal(second.tenantId, 'beta');
  const third = store.claimNext('w3')!;
  assert.equal(third.assignmentId, 'tests');
  assert.equal(store.claimNext('w4'), null);
  assert.equal(store.pause('alpha', 'a')?.status, 'paused');
  assert.equal(store.heartbeat(first.attemptId, first.workerId), false);
  assert.equal(store.complete({ ...first, result: 'late' }), false);
  assert.equal(store.claimNext('w4'), null);
  store.resume('alpha', 'a');
  const resumed = store.claimNext('w4')!;
  assert.ok(resumed.fencingToken > first.fencingToken);
});

test('event failure rolls back result and outbox resumes after delivery failure', async t => {
  const f = fixture(t);
  const store = f.open();
  const agent = create(store);
  store.control('tenant', 'project', { op: 'send', to: agent, content: 'task' });
  const claim = activate(store)!;
  const db = new DatabaseSync(f.file);
  t.after(() => db.close());
  db.exec(`CREATE TRIGGER reject_completion BEFORE INSERT ON execution_events
    WHEN NEW.type='task.completed' BEGIN SELECT RAISE(ABORT,'event unavailable'); END;`);
  assert.throws(() => store.control('tenant', 'project', { op: 'complete', agent, lease: claim.lease, content: 'done' }));
  assert.deepEqual(store.control('tenant', 'project', { op: 'result', agent }), { results: [] });
  db.exec('DROP TRIGGER reject_completion');
  store.control('tenant', 'project', { op: 'complete', agent, lease: claim.lease, content: 'done' });
  const events = store.events('tenant', 'project');
  assert.equal(events.filter(event => event.type === 'task.completed').length, 1);
  assert.ok(!JSON.stringify(events).includes(claim.lease), 'Read-only activity must never reveal a worker lease');
  const delivered: string[] = [];
  await assert.rejects(dispatchExecutionOutbox(db, async event => { delivered.push(event); throw new Error('dispatcher died'); }));
  await dispatchExecutionOutbox(db, async event => { delivered.push(event); });
  assert.equal(delivered.filter(id => id === events[0].eventId).length, 2);
  assert.equal(await dispatchExecutionOutbox(db, async () => assert.fail()), 0);
  assert.deepEqual(f.open().events('tenant', 'project', events[1].seq), events.slice(2));
  db.prepare("UPDATE execution_events SET causation_id=? WHERE type='task.started'").run(claim.lease);
  assert.ok(!JSON.stringify(store.events('tenant', 'project')).includes(claim.lease), 'Legacy events must also hide leases');
});

test('additive legacy import retains history and deduplication while revoking old leases', t => {
  const f = fixture(t);
  const legacy = path.join(f.directory, 'old.sqlite');
  const dispatch = (command: Parameters<typeof dispatchAgentCommand>[3]) => dispatchAgentCommand(legacy, 'tenant', 'project', command, 1000);
  const { agent } = dispatch({ op: 'create' }) as { agent: string };
  const requestId = randomUUID();
  dispatch({ op: 'send', to: agent, content: 'legacy task', requestId });
  const old = (dispatch({ op: 'claim', agent }) as { activation: AgentActivation }).activation;
  const store = f.open(legacy);
  const duplicate = store.control('tenant', 'project', { op: 'send', to: agent, content: 'legacy task', requestId });
  const reopened = f.open(legacy);
  assert.deepEqual(reopened.control('tenant', 'project', { op: 'send', to: agent, content: 'legacy task', requestId }), duplicate);
  assert.throws(() => reopened.control('tenant', 'project', { op: 'complete', agent, lease: old.lease, content: 'late' }));
  assert.ok(activate(reopened, agent));
  assert.equal((reopened.control('tenant', 'project', { op: 'history', agent }) as { history: unknown[] }).history.length, 1);
});

test('worker renews a short lease through a long operation without extra model work', async t => {
  const f = fixture(t);
  const agent = (dispatchAgentCommand(f.file, 'tenant', 'project', { op: 'create' }) as { agent: string }).agent;
  dispatchAgentCommand(f.file, 'tenant', 'project', { op: 'send', to: agent, content: 'long work' });
  const stop = new AbortController();
  let renewals = 0;
  let processing = 0;
  await runAgentWorker({ endpoint: new URL('https://worker.example/acp'), authorization: 'test', agent, signal: stop.signal,
    transport: async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      if (body.op === 'heartbeat') renewals++;
      const result = dispatchAgentCommand(f.file, 'tenant', 'project', body, Date.now(), { leaseMs: 1000 });
      if (body.op === 'complete') stop.abort();
      return Response.json(result);
    },
    process: async (_task, signal) => { processing++; await delay(2300, undefined, { signal }); return 'complete'; },
  });
  assert.equal(processing, 1);
  assert.ok(renewals >= 2);
});

test('recovered activation receives only the last checkpoint for its own message', t => {
  const f = fixture(t);
  const store = f.open();
  const agent = create(store);
  store.control('tenant', 'project', { op: 'send', to: agent, content: 'first' });
  const original = activate(store, agent)!;
  const state = { summary: 'Routes generated', nextAction: 'Run tests', completedTasks: ['routes'], remainingTasks: ['tests'], artifactReferences: [] };
  const saved = store.control('tenant', 'project', { op: 'checkpoint', agent, lease: original.lease, state }) as { checkpointId: string };
  f.advance(120001);
  const reopened = f.open();
  const retry = activate(reopened, agent)!;
  assert.deepEqual(retry.checkpoint, { id: saved.checkpointId, state });
  reopened.control('tenant', 'project', { op: 'complete', agent, lease: retry.lease, content: 'done' });
  reopened.control('tenant', 'project', { op: 'send', to: agent, content: 'unrelated' });
  assert.equal(activate(reopened, agent)!.checkpoint, undefined);
});
