import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Database } from '../../platform/storage/database.js';
import { EngineAdmission, admissionLimits } from '../../platform/engine/admission.js';
import { EngineerRuntime } from '../../platform/engine/runtime.js';
import { PLATFORM_MIGRATIONS } from '../../platform/storage/schema.js';
import { MemorySaver } from '@langchain/langgraph';
import { AIMessage } from '@langchain/core/messages';

test('admission enforces global and tenant bounds across independent database handles', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-admission-'));
  const first = await Database.open({ file: path.join(directory, 'control.sqlite') });
  const second = await Database.open({ file: first.file });
  const a = new EngineAdmission(first, { global: 2, perTenant: 1, leaseMs: 1000 });
  const b = new EngineAdmission(second, { global: 2, perTenant: 1, leaseMs: 1000 });
  try {
    await a.acquire('a:project1', 'a', 'lease-a');
    await assert.rejects(b.acquire('a:project2', 'a', 'lease-a2'), (error: any) => error.code === 'ENGINE_CAPACITY_EXCEEDED' && error.statusCode === 429 && error.retryable);
    await b.acquire('b:project', 'b', 'lease-b');
    await assert.rejects(a.acquire('c:project', 'c', 'lease-c'), (error: any) => error.code === 'ENGINE_CAPACITY_EXCEEDED');
    await assert.rejects(b.acquire('a:project1', 'a', 'lease-wrong'), /already active/);
    await b.release('a:project1', 'wrong');
    await assert.rejects(a.acquire('c:project', 'c', 'lease-c'), (error: any) => error.code === 'ENGINE_CAPACITY_EXCEEDED');
    await a.release('a:project1', 'lease-a');
    await b.acquire('c:project', 'c', 'lease-c');
    assert.equal(await a.renew('c:project', 'wrong'), false);
  } finally { first.close(); second.close(); await fs.rm(directory, { recursive: true, force: true }); }
});

test('abandoned admissions expire and old owners cannot renew or release replacement leases', async () => {
  const db = await Database.open({ file: ':memory:' });
  let now = 1000;
  const admission = new EngineAdmission(db, { global: 1, perTenant: 1, leaseMs: 100 }, () => now);
  try {
    await admission.acquire('project', 'tenant', 'crashed-owner');
    now = 1101;
    assert.equal(await admission.renew('project', 'crashed-owner'), false);
    await admission.acquire('project', 'tenant', 'replacement');
    await admission.release('project', 'crashed-owner');
    await assert.rejects(admission.acquire('another', 'other-tenant', 'other'), (error: any) => error.code === 'ENGINE_CAPACITY_EXCEEDED');
    assert.equal(await admission.renew('project', 'replacement'), true);
    await admission.release('project', 'replacement');
    await admission.acquire('another', 'other-tenant', 'other');
  } finally { db.close(); }
});

test('simultaneous claims cannot over-admit and invalid operator limits fail early', async () => {
  const db = await Database.open({ file: ':memory:' });
  const admission = new EngineAdmission(db, { global: 2, perTenant: 2, leaseMs: 1000 });
  try {
    const outcomes = await Promise.allSettled(Array.from({ length: 20 }, (_, index) => admission.acquire(`p${index}`, `t${index}`, `l${index}`)));
    assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 2);
    assert.throws(() => admissionLimits({ FLUTTERFORGE_ENGINE_CONCURRENCY: '0' }), /must be an integer/);
    assert.equal(admissionLimits({ FLUTTERFORGE_ENGINE_CONCURRENCY: '1' }).perTenant, 1);
  } finally { db.close(); }
});

test('runtime timeout honors the requested budget, reports failure and releases tenant capacity', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-admission-runtime-'));
  const db = await Database.open({ file: path.join(root, 'control.sqlite') });
  await db.migrate(PLATFORM_MIGRATIONS);
  let block = true;
  const runtime = await EngineerRuntime.create({ db, dataDir: root, checkpointer: new MemorySaver(),
    admissionLimits: { global: 1, perTenant: 1, leaseMs: 120000 },
    model: { invoke: async (_messages: unknown, options: { signal?: AbortSignal }) => {
      if (!block) return new AIMessage('Read-only response');
      return new Promise((_resolve, reject) => {
        if (options.signal?.aborted) reject(new Error('Cancelled'));
        else options.signal?.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true });
      });
    } } as any,
  });
  const identity = { tenantId: 'tenant', actor: 'owner', projectId: 'one' };
  try {
    await runtime.start(identity, 'Read the project', [], { maxWallMs: 100 }, undefined, [], undefined, 'chat');
    await assert.rejects(runtime.start({ ...identity, projectId: 'two' }, 'Another read', [], {}, undefined, [], undefined, 'chat'), (error: any) => error.code === 'ENGINE_CAPACITY_EXCEEDED');
    await runtime.wait(identity);
    const state = await runtime.state(identity);
    assert.equal(state.status, 'failed');
    assert.match(state.error!, /wall-clock budget/);
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM engineer_admission WHERE lease IS NOT NULL'))?.n, 0);
    block = false;
    await runtime.start({ ...identity, projectId: 'two' }, 'Another read', [], {}, undefined, [], undefined, 'chat');
    await runtime.wait({ ...identity, projectId: 'two' });
    assert.equal((await runtime.state({ ...identity, projectId: 'two' })).status, 'completed');
    block = true;
    const cancelled = { ...identity, projectId: 'cancelled' };
    await runtime.start(cancelled, 'Read until cancelled', [], {}, undefined, [], undefined, 'chat');
    await runtime.control(cancelled, 'cancel');
    assert.equal((await runtime.state(cancelled)).status, 'cancelled');
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM engineer_admission WHERE lease IS NOT NULL'))?.n, 0);
  } finally { await runtime.close(); db.close(); await fs.rm(root, { recursive: true, force: true }); }
});

test('production Build readiness fails before provider calls and releases capacity', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-worker-readiness-'));
  const db = await Database.open({ file: path.join(root, 'control.sqlite') });
  await db.migrate(PLATFORM_MIGRATIONS);
  const names = ['FLUTTERFORGE_LLM_PROVIDER', 'FLUTTERFORGE_LLM_API_KEY', 'FLUTTERFORGE_LLM_MODEL'];
  const old = names.map(name => process.env[name]);
  process.env.FLUTTERFORGE_LLM_PROVIDER = 'openai-compatible';
  process.env.FLUTTERFORGE_LLM_API_KEY = 'test-readiness-never-sent';
  process.env.FLUTTERFORGE_LLM_MODEL = 'test-model';
  let commands = 0;
  const runtime = await EngineerRuntime.create({ db, dataDir: root, checkpointer: new MemorySaver(),
    sandbox: async () => ({ run: async command => {
      commands++;
      assert.deepEqual(command.argv, ['flutter', '--version']);
      return { exitCode: 1, stdout: '', stderr: 'SDK unavailable', timedOut: false, killed: false, truncated: false, durationMs: 0, command: command.argv };
    } }),
  });
  try {
    const identity = { tenantId: 'tenant', actor: 'owner', projectId: 'unavailable-worker' };
    await runtime.start(identity, 'Build a project');
    await runtime.wait(identity);
    assert.equal(commands, 1);
    const state = await runtime.state(identity);
    assert.equal(state.status, 'failed');
    assert.match(state.error!, /No generation model calls were made/);
    assert.equal((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM engineer_admission WHERE lease IS NOT NULL'))?.n, 0);
  } finally {
    await runtime.close(); db.close();
    names.forEach((name, index) => { if (old[index] === undefined) delete process.env[name]; else process.env[name] = old[index]; });
    await fs.rm(root, { recursive: true, force: true });
  }
});
