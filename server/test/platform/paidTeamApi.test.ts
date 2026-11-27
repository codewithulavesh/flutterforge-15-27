import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { TeamScheduler } from '../../platform/teams/scheduler.js';
import { teamStoragePath } from '../../platform/teams/service.js';

const secret = 'unit-test-platform-jwt-secret-with-32-bytes';
const issuer = 'https://billing.example/auth/v1';
const tenant = 'paid-tenant';
const userId = 'c19efc52-2589-4945-85b8-fde9cb5312f7';
const projectId = 'team-api-test';
const runPath = `/api/platform/projects/${projectId}/team-runs`;
const eligibilityPath = `${runPath}/eligibility`;

function bearer(claims: Record<string, unknown> = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: issuer, aud: 'flutterforge', exp: Math.floor(Date.now() / 1000) + 120, sub: userId,
    tenant_id: tenant, roles: ['owner'], ...claims,
  })).toString('base64url');
  const unsigned = `${header}.${payload}`;
  return `Bearer ${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

class ResponseCapture {
  statusCode = 200;
  body = '';
  setHeader() { return this; }
  writeHead(status: number) { this.statusCode = status; return this; }
  end(body = '') { this.body = body; return this; }
}

test('direct paid team API requests enforce identity, RBAC, rollout, expiration and downgrades', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'flutterforge-teams-api-'));
  const pauseFile = join(directory, 'team-admissions-paused');
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    FLUTTERFORGE_DATA_DIR: directory,
    FLUTTERFORGE_WORKSPACES: join(directory, 'workspaces'),
    FLUTTERFORGE_AUTH_MODE: 'jwt',
    FLUTTERFORGE_JWT_SECRET: secret,
    FLUTTERFORGE_JWT_ISSUER: issuer,
    FLUTTERFORGE_JWT_AUDIENCE: 'flutterforge',
    FLUTTERFORGE_SANDBOX: 'local',
    FLUTTERFORGE_SANDBOX_REQUIRE_ISOLATION: 'false',
    FLUTTERFORGE_WORKFLOW_POLL_MS: '60000',
    FLUTTERFORGE_LOG_LEVEL: 'fatal',
    FLUTTERFORGE_PAID_TEAMS_ENABLED: 'true',
    FLUTTERFORGE_PAID_TEAMS_BETA_TENANTS: tenant,
    FLUTTERFORGE_PAID_TEAMS_PAUSE_FILE: pauseFile,
    FLUTTERFORGE_PAID_TEAMS_MAX_WORKERS: '4',
    FLUTTERFORGE_PAID_TEAMS_PRICES: '',
    FLUTTERFORGE_PAID_TEAMS_GLOBAL_WORKERS: '8',
    FLUTTERFORGE_PAID_TEAMS_TENANT_WORKERS: '4',
    SUPABASE_URL: 'https://billing.example',
    SUPABASE_SERVICE_ROLE_KEY: 'test-server-key',
  });
  const { handlePlatformRequest, closePlatform } = await import('../../platform/api.js');
  t.after(async () => {
    await closePlatform();
    process.env = originalEnv;
    await rm(directory, { recursive: true, force: true });
  });

  const paid = {
    id: randomUUID(), user_id: userId, plan: 'team', status: 'active',
    period_start: new Date(Date.now() - 86400000).toISOString(), period_end: new Date(Date.now() + 86400000).toISOString(),
  };
  let rows: unknown[] = [];
  let billingLookups = 0;
  t.mock.method(globalThis, 'fetch', async (resource: URL) => {
    const url = new URL(resource);
    assert.equal(url.origin, 'https://billing.example');
    assert.equal(url.pathname, '/rest/v1/subscriptions');
    assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
    billingLookups++;
    return Response.json(rows);
  });

  async function request(path: string, auth?: string, body?: Record<string, unknown>) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method: body ? 'POST' : 'GET', headers: auth ? { authorization: auth } : {},
    }) as unknown as IncomingMessage;
    const res = new ResponseCapture();
    assert.equal(await handlePlatformRequest(req, res as unknown as ServerResponse, new URL(path, 'http://localhost')), true);
    return { status: res.statusCode, body: JSON.parse(res.body) };
  }
  const input = { requestId: randomUUID(), prompt: 'Build two independent application modules' };
  assert.equal((await request(runPath, undefined, input)).status, 401);
  assert.equal((await request(runPath, bearer({ roles: ['viewer'] }), input)).status, 403);
  assert.equal((await request(runPath, bearer({ tenant_id: 'another-tenant' }), input)).body.error.code, 'TEAM_BETA_UNAVAILABLE');
  assert.equal(billingLookups, 0);

  for (const ineligible of [[], [{ ...paid, period_end: new Date(Date.now() - 1).toISOString() }], [{ ...paid, plan: 'free' }]]) {
    rows = ineligible;
    const response = await request(runPath, bearer(), input);
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'TEAM_SUBSCRIPTION_REQUIRED');
  }

  rows = [paid];
  const activeDispatch = await request(runPath, bearer(), input);
  assert.equal(activeDispatch.status, 503);
  assert.equal(activeDispatch.body.error.code, 'TEAM_MODEL_UNAVAILABLE');
  const paidResult = await request(eligibilityPath, bearer());
  assert.equal(paidResult.status, 200);
  assert.equal(paidResult.body.eligible, false);
  assert.match(paidResult.body.reason, /team model/u);
  rows = [{ ...paid, plan: 'pro' }];
  const downgraded = await request(runPath, bearer(), input);
  assert.equal(downgraded.status, 503);
  assert.equal(downgraded.body.error.code, 'TEAM_MODEL_UNAVAILABLE');

  const runId = 'team_' + createHash('sha256').update(JSON.stringify([tenant, projectId, userId, input.requestId])).digest('hex');
  const fixture = new TeamScheduler({
    file: join(teamStoragePath(directory), 'scheduler.sqlite'), globalWorkerLimit: 8, tenantWorkerLimit: 4, leaseMs: 30_000, maxAttempts: 2,
  });
  try {
    fixture.enqueue({
      runId, tenantId: tenant, projectId, baseRevision: 'a'.repeat(64), workerLimit: 2,
      assignments: [{ id: 'ui', role: 'ui' }, { id: 'data', role: 'data' }],
      metadata: {
        actor: userId, prompt: input.prompt, admission: { plan: 'pro', subscriptionId: paid.id, expiresAt: paid.period_end, maxWorkers: 2 },
        provider: 'test', model: 'test-team-model', budgetMicros: 1000, tenantBudgetMicros: 10000,
      },
    });
  } finally {
    fixture.close();
  }

  await writeFile(pauseFile, 'Beta rollback drill');
  const previousLookups = billingLookups;
  const paused = await request(runPath, bearer(), { ...input, requestId: randomUUID() });
  assert.equal(paused.status, 403);
  assert.equal(paused.body.error.code, 'TEAM_BETA_UNAVAILABLE');
  const replay = await request(runPath, bearer(), input);
  assert.deepEqual(replay, { status: 202, body: { runId } });
  assert.equal((await request(runPath, bearer(), { ...input, prompt: 'a changed prompt' })).body.error.code, 'TEAM_REQUEST_ID_CONFLICT');
  assert.equal((await request(`${runPath}/${runId}`, bearer({ tenant_id: 'another-tenant' }))).status, 404);
  assert.equal((await request(`${runPath}/${runId}`, bearer())).body.status, 'queued');
  assert.equal((await request(`${runPath}/${runId}/cancel`, bearer(), {})).body.status, 'cancelled');
  assert.equal(billingLookups, previousLookups);
});
