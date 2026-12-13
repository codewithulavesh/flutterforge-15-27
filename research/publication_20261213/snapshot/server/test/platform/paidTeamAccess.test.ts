import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { admitPaidTeamBuild } from '../../platform/teams/access.js';

const principal = { userId: 'c19efc52-2589-4945-85b8-fde9cb5312f7', tenantId: 'test-tenant' };
const subscription = {
  id: '543aa157-0485-478a-9b88-e8190408165e',
  user_id: principal.userId,
  plan: 'team',
  status: 'active',
  period_start: '2026-11-01T00:00:00Z',
  period_end: '2026-12-01T00:00:00Z',
};
const betaEnv = {
  FLUTTERFORGE_PAID_TEAMS_ENABLED: 'true',
  FLUTTERFORGE_PAID_TEAMS_BETA_TENANTS: 'another-tenant, test-tenant',
  SUPABASE_URL: 'https://supabase.example',
  SUPABASE_SERVICE_ROLE_KEY: 'test-server-key',
};

function billingResponse(rows: unknown, env: NodeJS.ProcessEnv = betaEnv, at = '2026-11-27T12:00:00Z') {
  return { env, now: () => Date.parse(at), fetch: async () => Response.json(rows) };
}

test('paid team access looks up only the verified user and keeps the service key on the server', async () => {
  const result = await admitPaidTeamBuild(principal, 'jwt', {
    env: betaEnv,
    now: () => Date.parse('2026-11-27T12:00:00Z'),
    fetch: async (resource, init) => {
      const url = new URL(String(resource));
      assert.equal(url.origin, betaEnv.SUPABASE_URL);
      assert.equal(url.pathname, '/rest/v1/subscriptions');
      assert.equal(url.searchParams.get('user_id'), `eq.${principal.userId}`);
      assert.equal(url.searchParams.get('status'), 'eq.active');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-server-key');
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error');
      return Response.json([{ ...subscription, cancel_at_period_end: true }]);
    },
  });
  assert.deepEqual(result, { plan: 'team', subscriptionId: subscription.id, expiresAt: '2026-12-01T00:00:00.000Z', maxWorkers: 2 });
});

test('rollout is default-off and excludes other tenants and local identities without a billing request', async () => {
  const unexpectedFetch: typeof fetch = async () => { assert.fail('billing request should be skipped'); };
  await assert.rejects(admitPaidTeamBuild(principal, 'jwt', { env: {}, fetch: unexpectedFetch }), { code: 'TEAM_BETA_UNAVAILABLE', statusCode: 403 });
  await assert.rejects(admitPaidTeamBuild({ ...principal, tenantId: 'test-tenant-child' }, 'jwt', { env: betaEnv, fetch: unexpectedFetch }), { code: 'TEAM_BETA_UNAVAILABLE' });
  await assert.rejects(admitPaidTeamBuild(principal, 'local', { env: betaEnv, fetch: unexpectedFetch }), { code: 'TEAM_BILLING_IDENTITY_REQUIRED' });
  await assert.rejects(admitPaidTeamBuild({ ...principal, userId: 'local-user' }, 'jwt', { env: betaEnv, fetch: unexpectedFetch }), { code: 'TEAM_BILLING_IDENTITY_REQUIRED' });
});

test('free, unpaid, expired, future, downgraded-to-free and cross-account subscriptions cannot enroll', async () => {
  const scenarios = [
    [],
    [{ ...subscription, plan: 'free' }],
    [{ ...subscription, status: 'past_due' }],
    [{ ...subscription, status: 'cancelled' }],
    [{ ...subscription, status: 'expired' }],
    [{ ...subscription, period_end: '2026-11-27T12:00:00Z' }],
    [{ ...subscription, period_start: '2026-11-28T00:00:00Z' }],
    [{ ...subscription, period_end: 'invalid' }],
    [{ ...subscription, user_id: '75ad251a-f1b1-4b03-b517-17fbe2c06ddc' }],
  ];
  for (const rows of scenarios) {
    await assert.rejects(admitPaidTeamBuild(principal, 'jwt', billingResponse(rows)), { code: 'TEAM_SUBSCRIPTION_REQUIRED', statusCode: 403 });
  }
});

test('a Team-to-Pro downgrade shrinks new dispatch capacity and the rollout switch leaves saved admissions intact', async () => {
  const env = { ...betaEnv, FLUTTERFORGE_PAID_TEAMS_MAX_WORKERS: '4' };
  const prior = await admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], env));
  const downgraded = await admitPaidTeamBuild(principal, 'jwt', billingResponse([{ ...subscription, plan: 'pro' }], env));
  assert.equal(prior.maxWorkers, 4);
  assert.equal(downgraded.maxWorkers, 2);
  const afterRollback = { ...env, FLUTTERFORGE_PAID_TEAMS_ENABLED: 'false' };
  await assert.rejects(admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], afterRollback)), { code: 'TEAM_BETA_UNAVAILABLE' });
  assert.equal(JSON.parse(JSON.stringify(prior)).maxWorkers, 4);
});

test('missing credentials, broken billing responses and duplicate active subscriptions fail closed', async () => {
  const scenarios = [
    { env: { ...betaEnv, SUPABASE_SERVICE_ROLE_KEY: '' } },
    { env: { ...betaEnv, SUPABASE_URL: 'http://supabase.example' } },
    { env: betaEnv, fetch: async () => new Response('upstream failure', { status: 502 }) },
    billingResponse([subscription, subscription]),
    billingResponse({ rows: [subscription] }),
  ];
  for (const options of scenarios) {
    await assert.rejects(admitPaidTeamBuild(principal, 'jwt', options), { code: 'TEAM_SUBSCRIPTIONS_UNAVAILABLE', statusCode: 503 });
  }
});

test('placing the operator pause file disables only fresh admissions and removing it reopens the beta', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'forge-team-pause-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const flag = join(directory, 'pause');
  const env = { ...betaEnv, FLUTTERFORGE_PAID_TEAMS_PAUSE_FILE: flag };
  const admitted = await admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], env));
  await assert.rejects(admitPaidTeamBuild(principal, 'jwt', {
    ...billingResponse([subscription], env),
    fetch: async () => {
      await writeFile(flag, 'Paused');
      return Response.json([subscription]);
    },
  }), { code: 'TEAM_BETA_UNAVAILABLE' });
  assert.equal(admitted.subscriptionId, subscription.id);
  await assert.rejects(admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], env)), { code: 'TEAM_BETA_UNAVAILABLE' });
  await assert.rejects(admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], {
    ...env, FLUTTERFORGE_PAID_TEAMS_PAUSE_FILE: join(flag, 'nested'),
  })), { code: 'TEAM_BETA_UNAVAILABLE' });
  await rm(flag);
  assert.deepEqual(await admitPaidTeamBuild(principal, 'jwt', billingResponse([subscription], env)), admitted);
});
