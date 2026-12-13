import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { LlmProvider } from '../../platform/ai/provider.js';
import type { EngineerRuntime } from '../../platform/engine/runtime.js';
import { sourceRevision } from '../../platform/engine/sourceRevision.js';
import { loadPlatformConfig } from '../../platform/kernel/config.js';
import type { PlatformInstance } from '../../platform/instance.js';
import type { SandboxRunner } from '../../platform/sandbox/types.js';
import { PaidTeamService } from '../../platform/teams/service.js';

const identity = { tenantId: 'tenant', projectId: 'project', actor: 'member' };
const admission = { plan: 'pro', subscriptionId: 'subscription', expiresAt: '2099-01-01', maxWorkers: 2 } as const;
const input = { requestId: 'request', prompt: 'Add stock search and its behavior test.' };
const original = 'void main() {}\n';

async function fixture(t: TestContext, failure?: 'preflight' | 'analyze') {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-team-service-'));
  const root = path.join(directory, 'project');
  await fs.mkdir(path.join(root, 'lib'), { recursive: true });
  await fs.writeFile(path.join(root, 'lib/main.dart'), original);
  await fs.writeFile(path.join(root, 'pubspec.yaml'), 'name: inventory\n');
  await fs.writeFile(path.join(root, '.env'), 'PRIVATE_KEY=the-provider-must-not-see-this');
  const commands: Array<{ network: string; args: string[] }> = [];
  let visible = '/verified/previous';
  let active = 0;
  let maxActive = 0;
  let providerCalls = 0;
  const complete = (async request => {
    assert.doesNotMatch(request.user, /the-provider-must-not-see-this/);
    const sequence = ++providerCalls;
    maxActive = Math.max(maxActive, ++active);
    await setTimeout(25);
    active -= 1;
    const testing = request.system.includes('executable Flutter tests');
    return { model: 'fixture', usage: { promptTokens: 10, completionTokens: 20, providerReceiptId: 'receipt-' + sequence },
      text: JSON.stringify({ summary: 'Built stock search', files: testing
        ? [{ path: 'test/stock_test.dart', content: 'void main() { assert("Stock search".contains("search")); }\n' }]
        : [{ path: 'lib/main.dart', content: 'void main() { print("Stock search"); }\n' }],
      }) };
  }) satisfies LlmProvider['complete'];
  const provider = Object.defineProperties(complete, {
    name: { value: 'openrouter' }, model: { value: 'fixture' }, available: { value: true }, complete: { value: complete },
  }) as LlmProvider;
  const engine = {
    row: async () => ({}),
    projectRoot: () => root,
    withTeamCommit: async (_identity, signal, work) => work({
      root, signal, fence: async () => {}, checkpoints: { create: async () => ({ id: 'before-team' }) },
      recordVerification: async verification => assert.equal(verification.sourceRevision, await sourceRevision(root)),
      preview: {
        prepareVerifiedTeamRelease: async () => ({
          activate() {
            visible = '/verified/team';
            return { sessionId: 'preview', status: 'running', url: visible };
          },
          discard: async () => {},
        }),
      },
    }),
  } as EngineerRuntime;
  const env = {
    FLUTTERFORGE_DATA_DIR: directory,
    FLUTTERFORGE_PAID_TEAMS_PRICES: JSON.stringify({
      'openrouter:fixture': { version: 'fixture', promptMicrosPer1k: 1000, completionMicrosPer1k: 1000 },
    }),
  };
  const platform = { config: loadPlatformConfig(env), transactionRoot: path.join(directory, 'transactions'),
    logger: { warn() {} } } as PlatformInstance;
  const sandbox = async (candidate: string, network: 'none' | 'bridge'): Promise<SandboxRunner> => ({
    async run({ argv }) {
      commands.push({ network, args: argv });
      if (argv[1] !== '--version') {
        assert.notEqual(candidate, root);
        assert.equal(await fs.readFile(path.join(root, 'lib/main.dart'), 'utf8'), original);
      }
      const exitCode = failure === 'preflight' && argv[1] === '--version' || failure === 'analyze' && argv[1] === 'analyze' ? 1 : 0;
      return { exitCode, signal: null, stdout: '', stderr: '', durationMs: 1, timedOut: false, killed: false, truncated: false, command: argv };
    },
  });
  const service = new PaidTeamService(platform, async () => engine, env, provider, sandbox);
  t.after(async () => { await service.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const settle = async (runId: string) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      service.tick();
      const state = service.view(service.get(identity, runId));
      if (['completed', 'failed', 'cancelled'].includes(state.status)) return state;
      await setTimeout(10);
    }
    throw new Error('Run did not settle.');
  };
  return { service, root, commands, settle, visible: () => visible, maxActive: () => maxActive, providerCalls: () => providerCalls };
}

test('team dispatch meters two concurrent isolated assignments, then verifies and promotes exactly once', async t => {
  const f = await fixture(t);
  const run = await f.service.start(identity, input, admission);
  assert.equal((await f.service.start(identity, input, admission)).runId, run.runId);
  const result = await f.settle(run.runId);
  assert.equal(result.status, 'completed', result.error);
  assert.equal(f.maxActive(), 2);
  assert.equal(f.providerCalls(), 2);
  assert.equal(f.visible(), '/verified/team');
  assert.equal(result.sourceRevision, await sourceRevision(f.root));
  assert.equal(result.rollback?.checkpointId, 'before-team');
  assert.equal(result.budget.spentMicros, 60);
  assert.equal(result.budget.status, 'settled');
  assert.equal(result.budget.reservedMicros, 0);
  assert.deepEqual(f.commands.map(command => [command.args[1], command.network]), [
    ['--version', 'none'], ['pub', 'bridge'], ['analyze', 'none'], ['test', 'none'], ['build', 'none'],
  ]);
  assert.deepEqual(result.diff?.map(change => change.path), ['lib/main.dart', 'test/stock_test.dart']);
});

test('failed Flutter verification retains the previous source and preview while settling usage', async t => {
  const f = await fixture(t, 'analyze');
  const run = await f.service.start(identity, input, admission);
  const result = await f.settle(run.runId);
  assert.equal(result.status, 'failed');
  assert.equal(result.checks?.find(check => check.id.startsWith('flutter analyze'))?.status, 'failed');
  assert.equal(result.rollback?.status, 'preserved');
  assert.equal(result.budget.spentMicros, 60);
  assert.equal(f.visible(), '/verified/previous');
  assert.equal(await fs.readFile(path.join(f.root, 'lib/main.dart'), 'utf8'), original);
});

test('required sandbox readiness fails before enqueue and before any model spend', async t => {
  const f = await fixture(t, 'preflight');
  await assert.rejects(f.service.start(identity, input, admission), { code: 'TEAM_WORKER_UNAVAILABLE' });
  assert.equal(f.service.latest(identity), undefined);
  assert.equal(f.providerCalls(), 0);
});

test('a rollout pause during preparation can block dispatch before any model spend', async t => {
  const f = await fixture(t);
  await assert.rejects(f.service.start(identity, input, admission, async () => {
    assert.equal(f.commands.at(-1)?.args[1], '--version');
    throw new Error('Cohort paused');
  }), /cohort paused/i);
  assert.equal(f.service.latest(identity), undefined);
  assert.equal(f.providerCalls(), 0);
});
