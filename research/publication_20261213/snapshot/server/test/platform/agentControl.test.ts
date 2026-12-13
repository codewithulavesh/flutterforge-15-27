import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dispatchAgentCommand as dispatch } from '../../platform/teams/controlPlane.js';

test('durable agent delivery, suspension, fork history and scoped parent reply', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'acp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db');
  const run = (cmd: Parameters<typeof dispatch>[3], now = 100) => dispatch(file, 'tenant', 'project', cmd, now);
  const { agent: parent } = run({ op: 'create' }) as { agent: string };
  const { agent } = run({ op: 'create', parent }) as { agent: string };
  run({ op: 'send', to: agent, content: 'task', due: 101 });
  assert.deepEqual(run({ op: 'claim' }), { activation: null });
  const claim = () => (run({ op: 'claim' }, 101) as { activation: { lease: string } }).activation;
  const first = claim();
  assert.equal(claim(), null);
  run({ op: 'suspend', agent });
  assert.equal(claim(), null);
  run({ op: 'resume', agent });
  const second = claim();
  assert.throws(() => run({ op: 'complete', agent, lease: first.lease, content: 'stale' }));
  run({ op: 'complete', agent, lease: second.lease, content: 'done' });
  const { agent: fork } = run({ op: 'create', fork: agent }) as { agent: string };
  assert.match(JSON.stringify(run({ op: 'history', agent: fork })), /done/);
  assert.match(JSON.stringify(run({ op: 'claim', agent: parent })), /done/);
  assert.throws(() => dispatch(file, 'other', 'project', { op: 'history', agent }));
});

test('duplicate sends survive reopening and expired deliveries stop after three claims', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'acp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'db');
  const run = (cmd: Parameters<typeof dispatch>[3], now = 100) => dispatch(file, 'tenant', 'project', cmd, now);
  const { agent } = run({ op: 'create' }) as { agent: string };
  const message = { op: 'send', to: agent, content: 'task', requestId: 'f221144e-a155-4edc-9fc3-7ec8fbbbe601' } as const;
  assert.deepEqual(run(message), run(message, 200));
  assert.throws(() => run({ ...message, content: 'other task' }), /Request ID already used/);

  const claim = (now: number) => (run({ op: 'claim' }, now) as { activation: { lease: string; expires: number } | null }).activation;
  const first = claim(100)!;
  const second = claim(first.expires)!;
  assert.throws(() => run({ op: 'complete', agent, lease: first.lease, content: 'stale' }, first.expires), /expired/);
  const third = claim(second.expires)!;
  assert.equal(claim(third.expires), null);
  const { history } = run({ op: 'history', agent }) as { history: { attempts: number; deadAt: number }[] };
  assert.equal(history.length, 1);
  assert.equal(history[0].attempts, 3);
  assert.equal(history[0].deadAt, third.expires);
  run({ op: 'send', to: agent, content: 'next task' }, third.expires);
  assert.ok(claim(third.expires));
});
