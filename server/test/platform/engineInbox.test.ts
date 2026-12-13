import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../../platform/storage/database.js';
import { EngineerInbox } from '../../platform/engine/inbox.js';

test('inbox survives delivery crashes and acknowledges only checkpointed, scoped receipts', async () => {
  const db = await Database.open({ file: ':memory:' });
  try {
    await db.exec('CREATE TABLE engineer_instructions (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT, content TEXT)');
    await db.run('INSERT INTO engineer_instructions VALUES (1, ?, ?)', 'a', 'Keep the cart');
    await db.run('INSERT INTO engineer_instructions VALUES (2, ?, ?)', 'b', 'Private instruction');
    const first = new EngineerInbox(db, 'a');
    await first.poll();
    assert.deepEqual(first.take(), ['Keep the cart']);
    await first.poll();
    assert.deepEqual(first.take(), []);
    assert.deepEqual(first.receipts(), [1]);
    assert.ok(await db.get('SELECT id FROM engineer_instructions WHERE id = 1'));
    const restarted = new EngineerInbox(db, 'a');
    await restarted.poll();
    assert.deepEqual(restarted.take(), ['Keep the cart']);
    const checkpoint = [{ additional_kwargs: { inboxReceiptIds: [1, 2] } }];
    await restarted.poll(checkpoint);
    assert.equal(await db.get('SELECT id FROM engineer_instructions WHERE id = 1'), undefined);
    assert.ok(await db.get('SELECT id FROM engineer_instructions WHERE id = 2'));
    const afterCommit = new EngineerInbox(db, 'a');
    await afterCommit.poll(checkpoint);
    assert.deepEqual(afterCommit.take(), []);
  } finally { db.close(); }
});
