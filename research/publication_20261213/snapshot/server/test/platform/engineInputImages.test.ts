import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { validateInputImages } from '../../platform/engine/inputImages.js';
import { EngineerRuntime } from '../../platform/engine/runtime.js';
import { Database } from '../../platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOUXq9kAAAAASUVORK5CYII=';

test('only accepts bounded local raster references with matching signatures', () => {
  validateInputImages([png, png, png]);
  for (const invalid of [
    Array(4).fill(png), ['https://example.com/design.png'], [png.replace('image/png', 'image/jpeg')],
    ['data:image/svg+xml;base64,PHN2Zy8+'], [png + '!!!'], ['data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64')],
  ]) assert.throws(() => validateInputImages(invalid));
});

test('engine sends actual image blocks, reports provider rejection and isolates images to the active run', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ff-image-runtime-'));
  const db = await Database.open({ file: path.join(root, 'control.sqlite') });
  await db.migrate(PLATFORM_MIGRATIONS);
  const seen: BaseMessage[][] = [];
  const checkpointer = new MemorySaver();
  const runtime = await EngineerRuntime.create({ db, dataDir: root, checkpointer, model: {
    invoke: async (messages: BaseMessage[]) => {
      seen.push(messages);
      if (seen.length === 1) throw new Error('Image input not supported: ' + png);
      return new AIMessage('Read the text request.');
    },
  } as any });
  const identity = { tenantId: 't', projectId: 'p', actor: 'owner' };
  try {
    await runtime.start(identity, 'Use this design', [], {}, [], [png]);
    await runtime.wait(identity);
    const result = await runtime.state(identity);
    assert.equal(result.status, 'failed');
    assert.match(result.error!, /model rejected image input/);
    assert.ok(!result.error!.includes(png));
    assert.deepEqual(seen[0].find(message => message._getType() === 'human')?.content, [
      { type: 'text', text: 'Use this design' }, { type: 'image_url', image_url: { url: png } },
    ]);
    const checkpoint = await checkpointer.get({ configurable: { thread_id: result.threadId } });
    assert.ok(!JSON.stringify(checkpoint).includes(png));
    await runtime.start(identity, 'Read this text only');
    await runtime.wait(identity);
    assert.equal((await runtime.state(identity)).status, 'completed');
    assert.ok(!JSON.stringify(seen[1]).includes(png));
  } finally {
    await runtime.close();
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
