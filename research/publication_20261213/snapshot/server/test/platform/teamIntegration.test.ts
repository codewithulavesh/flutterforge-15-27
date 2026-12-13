import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sourceRevision } from '../../platform/engine/sourceRevision.js';
import type { EngineerVerification } from '../../platform/engine/types.js';
import {
  copyTeamSource, integrateTeamPatches, type TeamIntegrationOptions, type TeamWorkerPatch,
} from '../../platform/teams/integration.js';

async function fixture(t: TestContext) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-team-integration-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const projectRoot = path.join(dir, 'project');
  const transactionRoot = path.join(dir, 'transactions');
  await fs.mkdir(path.join(projectRoot, 'lib'), { recursive: true });
  await fs.mkdir(path.join(projectRoot, 'assets'));
  await fs.mkdir(path.join(projectRoot, 'build'));
  await fs.writeFile(path.join(projectRoot, 'lib', 'main.dart'), 'first\nsecond\nthird\nfourth\nfifth\n');
  await fs.writeFile(path.join(projectRoot, 'assets', 'bytes.bin'), Buffer.from([0, 255, 128, 2]));
  await fs.writeFile(path.join(projectRoot, 'pubspec.lock'), 'old-lock');
  await fs.writeFile(path.join(projectRoot, 'build', 'verified.html'), 'last verified build');
  const baseRevision = await sourceRevision(projectRoot);
  const oldPreview = 'https://preview.example.com/previous';
  const newPreview = 'https://preview.example.com/candidate';
  let visiblePreview = oldPreview;
  let prepared = 0;
  let discarded = 0;
  const preparePreview: TeamIntegrationOptions['preparePreview'] = async (candidateRoot, revision) => {
    assert.equal(await sourceRevision(candidateRoot), revision);
    prepared += 1;
    return {
      activate: () => {
        visiblePreview = newPreview;
        return { url: newPreview, sessionId: 'candidate', status: 'running' };
      },
      discard: async () => { discarded += 1; },
    };
  };
  const verify = async (root: string, passed = true): Promise<EngineerVerification> => ({
    passed, summary: passed ? 'Checks passed' : 'Analyzer rejected candidate',
    sourceRevision: await sourceRevision(root), errorCount: passed ? 0 : 1,
    warningCount: 0, diagnostics: [], evidence: [], at: 1,
  });
  const options = { projectRoot, transactionRoot, baseRevision, actor: 'member', runId: 'run',
    preparePreview, verify, patches: [] } satisfies TeamIntegrationOptions;
  function worker(workerId: string, files: TeamWorkerPatch['files']): TeamWorkerPatch {
    return { workerId, attemptId: workerId + '-attempt', baseRevision, files };
  }
  return { dir, options, worker, preparePreview, verify, oldPreview, newPreview,
    preview: () => visiblePreview, prepared: () => prepared, discarded: () => discarded };
}

test('certified team copy includes source bytes and lockfiles while excluding generated output', async t => {
  const f = await fixture(t);
  const destination = path.join(f.dir, 'worker');
  await copyTeamSource(f.options.projectRoot, destination, f.options.baseRevision);
  assert.equal(await sourceRevision(destination), f.options.baseRevision);
  assert.deepEqual(await fs.readFile(path.join(destination, 'assets', 'bytes.bin')), Buffer.from([0, 255, 128, 2]));
  assert.equal(await fs.readFile(path.join(destination, 'pubspec.lock'), 'utf8'), 'old-lock');
  await assert.rejects(fs.access(path.join(destination, 'build')));
});

test('independent worker edits merge, verify apart from live source, and publish the certified revision', async t => {
  const f = await fixture(t);
  const root = f.options.projectRoot;
  const result = await integrateTeamPatches({
    ...f.options,
    patches: [
      f.worker('one', [{ path: 'lib/main.dart', content: 'first changed\nsecond\nthird\nfourth\nfifth\n' }]),
      f.worker('two', [{ path: 'lib/main.dart', content: 'first\nsecond\nthird\nfourth\nfifth changed\n' },
        { path: 'lib/state.dart', content: 'class State {}\n' }]),
    ],
    verify: async candidate => {
      assert.equal(f.preview(), f.oldPreview);
      assert.equal(await sourceRevision(root), f.options.baseRevision);
      assert.equal(await fs.readFile(path.join(candidate, 'lib', 'main.dart'), 'utf8'), 'first changed\nsecond\nthird\nfourth\nfifth changed\n');
      await fs.writeFile(path.join(candidate, 'pubspec.lock'), 'resolved-lock');
      return f.verify(candidate);
    },
    beforeCommit: async () => {
      assert.equal(f.prepared(), 1);
      assert.equal(f.preview(), f.oldPreview);
      assert.equal(await sourceRevision(root), f.options.baseRevision);
    },
  });
  assert.equal(result.status, 'verified');
  if (result.status !== 'verified') return;
  assert.equal(result.revision, await sourceRevision(root));
  assert.equal(result.verification.previewUrl, f.newPreview);
  assert.equal(f.preview(), f.newPreview);
  assert.equal(f.discarded(), 0);
  assert.deepEqual(result.changes.map(change => change.path), ['lib/main.dart', 'lib/state.dart', 'pubspec.lock']);
  assert.match(result.changes[0].patch!, /\+first changed/);
  assert.equal(await fs.readFile(path.join(root, 'pubspec.lock'), 'utf8'), 'resolved-lock');
  assert.equal(await fs.readFile(path.join(root, 'build', 'verified.html'), 'utf8'), 'last verified build');
  assert.equal((await fs.readdir(f.options.transactionRoot)).some(name => name.startsWith('team-candidate-')), false);
});

test('conflicting worker edits never reach verification or change the last verified preview', async t => {
  const f = await fixture(t);
  const result = await integrateTeamPatches({
    ...f.options,
    patches: [
      f.worker('one', [{ path: 'lib/main.dart', content: 'different replacement\n' }]),
      f.worker('two', [{ path: 'lib/main.dart', content: null }]),
    ],
    verify: async () => assert.fail('A conflicting candidate must not reach verification'),
  });
  assert.deepEqual(result, { status: 'conflict', previousPreviewPreserved: true,
    summary: 'Overlapping worker patches require resolution.', paths: ['lib/main.dart'] });
  assert.equal(f.preview(), f.oldPreview);
  assert.equal(f.prepared(), 0);
  assert.equal(await sourceRevision(f.options.projectRoot), f.options.baseRevision);
});

test('verification failures leave live source and preview intact', async t => {
  const f = await fixture(t);
  const result = await integrateTeamPatches({
    ...f.options,
    patches: [f.worker('one', [{ path: 'lib/main.dart', content: 'invalid Dart' }])],
    verify: candidate => f.verify(candidate, false),
  });
  assert.equal(result.status, 'verification_failed');
  assert.equal(result.previousPreviewPreserved, true);
  assert.equal(f.preview(), f.oldPreview);
  assert.equal(f.prepared(), 0);
  assert.equal(await sourceRevision(f.options.projectRoot), f.options.baseRevision);
});

test('a stale live revision discards an already prepared candidate without undoing the newer edit', async t => {
  const f = await fixture(t);
  const root = f.options.projectRoot;
  const result = await integrateTeamPatches({
    ...f.options,
    patches: [f.worker('one', [{ path: 'lib/main.dart', content: 'verified Dart' }])],
    preparePreview: async (candidate, revision) => {
      const prepared = await f.preparePreview(candidate, revision);
      await fs.writeFile(path.join(root, 'lib', 'manual.dart'), 'manual change');
      return prepared;
    },
  });
  assert.equal(result.status, 'conflict');
  assert.equal(f.preview(), f.oldPreview);
  assert.equal(f.discarded(), 1);
  assert.equal(await fs.readFile(path.join(root, 'lib', 'main.dart'), 'utf8'), 'first\nsecond\nthird\nfourth\nfifth\n');
  assert.equal(await fs.readFile(path.join(root, 'lib', 'manual.dart'), 'utf8'), 'manual change');
});

test('lost integration lease prevents source commit and discards the prepared candidate', async t => {
  const f = await fixture(t);
  await assert.rejects(integrateTeamPatches({
    ...f.options,
    patches: [f.worker('one', [{ path: 'lib/main.dart', content: 'verified Dart' }])],
    beforeCommit: async () => { throw new Error('lease expired'); },
  }), /lease expired/);
  assert.equal(f.preview(), f.oldPreview);
  assert.equal(f.discarded(), 1);
  assert.equal(await sourceRevision(f.options.projectRoot), f.options.baseRevision);
});

test('cancellation before the commit fence discards the candidate without starting publication', async t => {
  const f = await fixture(t);
  const abort = new AbortController();
  await assert.rejects(integrateTeamPatches({
    ...f.options,
    signal: abort.signal,
    patches: [f.worker('one', [{ path: 'lib/main.dart', content: 'candidate' }])],
    preparePreview: async (candidate, revision) => {
      const staged = await f.preparePreview(candidate, revision);
      abort.abort();
      return staged;
    },
    beforeCommit: async () => assert.fail('Cancelled work cannot enter the commit fence'),
  }), { name: 'AbortError' });
  assert.equal(f.preview(), f.oldPreview);
  assert.equal(f.discarded(), 1);
  assert.equal(await sourceRevision(f.options.projectRoot), f.options.baseRevision);
});

test('binary and credential-bearing files omit diff text, and private file patches are rejected', async t => {
  const f = await fixture(t);
  const result = await integrateTeamPatches({
    ...f.options,
    patches: [f.worker('one', [{ path: 'assets/bytes.bin', content: Buffer.from([0, 253, 222, 2]) },
      { path: 'lib/settings.dart', content: 'final password = "sensitive example";\n' }])],
  });
  assert.equal(result.status, 'verified');
  if (result.status === 'verified') assert.ok(result.changes.every(change => change.patch === undefined));
  await assert.rejects(integrateTeamPatches({
    ...f.options,
    baseRevision: await sourceRevision(f.options.projectRoot),
    patches: [{ ...f.worker('two', [{ path: '.env', content: 'credential=value' }]),
      baseRevision: await sourceRevision(f.options.projectRoot) }],
  }), /private credentials/);
});
