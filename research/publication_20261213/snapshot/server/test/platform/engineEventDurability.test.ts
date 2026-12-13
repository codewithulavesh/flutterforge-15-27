import test from 'node:test';
import assert from 'node:assert/strict';
import { EngineEventBus } from '../../platform/engine/events.js';
import type { Database } from '../../platform/storage/database.js';

test('failed persistence is reported, later writes continue, and other threads remain usable', async () => {
  let writes = 0;
  const bus = new EngineEventBus({ run: async () => {
    if (++writes === 1) throw new Error('disk full');
  } } as unknown as Database);
  const received: number[] = [];
  bus.subscribe('broken', event => received.push(event.seq));
  bus.publish('broken', 'run', { type: 'progress' });
  bus.publish('broken', 'run', { type: 'completed' });
  bus.publish('healthy', 'run', { type: 'progress' });
  await assert.rejects(bus.flush('broken'), /could not be persisted/);
  assert.equal(writes, 3);
  assert.deepEqual(received, [1, 2]);
  await bus.flush('healthy');
  await assert.rejects(bus.history('broken'), /could not be persisted/);
  await assert.rejects(bus.flush(), /could not be persisted/);
});

test('successful flush waits for every published event', async () => {
  const saved: unknown[][] = [];
  const bus = new EngineEventBus({ run: async (...args: unknown[]) => { saved.push(args); } } as unknown as Database);
  bus.publish('thread', 'run', { type: 'progress' });
  bus.publish('thread', 'run', { type: 'completed' });
  await bus.flush();
  assert.equal(saved.length, 2);
  assert.equal(saved[0][3], 1);
  assert.equal(saved[1][3], 2);
});

test('concurrent priming cannot rewind an already published sequence', async () => {
  let resolveRead!: (value: { seq: number }) => void;
  let reads = 0;
  const bus = new EngineEventBus({
    get: async () => ++reads === 1 ? { seq: 10 } : new Promise(resolve => { resolveRead = resolve; }),
    run: async () => {},
  } as unknown as Database);
  const first = bus.prime('thread');
  const second = bus.prime('thread');
  await first;
  assert.equal(bus.publish('thread', 'run', { type: 'progress' }).seq, 11);
  resolveRead({ seq: 10 });
  await second;
  assert.equal(bus.publish('thread', 'run', { type: 'progress' }).seq, 12);
  await bus.flush();
});
