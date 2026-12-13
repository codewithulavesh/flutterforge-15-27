import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PostgresEngineAdmission } from '../../platform/engine/postgresAdmission.js';

const url = process.env.FLUTTERFORGE_TEST_PG_URL;

test('independent PostgreSQL pools serialize admissions and fence stale releases', {
  skip: url ? false : 'Set FLUTTERFORGE_TEST_PG_URL to an isolated database with the admission migration applied.',
}, async () => {
  const limits = { global: 1, perTenant: 1, leaseMs: 60_000 };
  const stores = [new PostgresEngineAdmission(url!, limits), new PostgresEngineAdmission(url!, limits)];
  const tenant = randomUUID();
  const resource = randomUUID();
  const leases = [randomUUID(), randomUUID()];
  try {
    const claims = await Promise.allSettled(stores.map((store, i) => store.acquire(resource, tenant, leases[i])));
    assert.equal(claims.filter(result => result.status === 'fulfilled').length, 1);
    const winner = claims.findIndex(result => result.status === 'fulfilled');
    const other = 1 - winner;
    assert.equal(await stores[other].renew(resource, leases[other]), false);
    await stores[other].release(resource, leases[other]);
    await assert.rejects(stores[other].acquire(resource + '-other', tenant, leases[other]),
      (err: Error & {code?: string}) => err.code === 'ENGINE_CAPACITY_EXCEEDED');
    assert.equal(await stores[winner].renew(resource, leases[winner]), true);
  } finally {
    await Promise.allSettled(stores.map(async (store, index) => {
      try {
        await store.release(resource, leases[index]);
        await store.release(resource + '-other', leases[index]);
      } finally { await store.close(); }
    }));
  }
});
