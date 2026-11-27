import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Database } from '../../platform/storage/database.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';
import { RevisionStore } from '../../platform/patch/revisions.js';

test('populated project revisions survive upgrade and restart with tenant-scoped history', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'forge-upgrade-'));
  const file = path.join(root, 'control.sqlite');
  const workspaceRoot = path.join(root, 'source');
  const blobRoot = path.join(root, 'blobs');
  await mkdir(workspaceRoot);
  await writeFile(path.join(workspaceRoot, 'inventory.txt'), 'stock: 12');
  let db = await Database.open({ file });
  t.after(async () => { db.close(); await rm(root, { recursive: true, force: true }); });
  await db.migrate(PLATFORM_MIGRATIONS.slice(0, 1));
  const store = new RevisionStore({ db, blobRoot });
  const first = await store.commitRevision({ workspaceRoot, projectId: 'inventory', tenantId: 'alpha', actor: 'owner', message: 'Initial inventory' });
  db.close();
  db = await Database.open({ file });
  await db.migrate(PLATFORM_MIGRATIONS);
  assert.deepEqual(await db.migrate(PLATFORM_MIGRATIONS), []);
  const upgraded = new RevisionStore({ db, blobRoot });
  assert.deepEqual((await upgraded.listRevisions({ projectId: 'inventory', tenantId: 'alpha' })).map(r => r.id), [first.id]);
  assert.deepEqual(await upgraded.listRevisions({ projectId: 'inventory', tenantId: 'beta' }), []);
});
