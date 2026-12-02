const { test } = require('node:test');
const assert = require('node:assert/strict');
const { newerVersion, releaseUpdate, createUpdateChecker } = require('./updates.cjs');
test('compares stable versions numerically', () => {
  assert.equal(newerVersion('v0.10.0', '0.3.0'), true);
  for (const version of ['0.3.0', '0.2.9', '0.4.0-beta', 'invalid']) assert.equal(newerVersion(version, '0.3.0'), false);
});
test('only announces stable compatible installers and constructs a trusted link', () => {
  const release = { tag_name: 'v0.4.0', html_url: 'https://evil.example', assets: [{ name: 'FlutterForge-0.4.0-arm64.dmg' }] };
  assert.match(releaseUpdate(release, '0.3.0', 'darwin', 'arm64').url, /^https:\/\/github.com\/codewithulavesh\//);
  assert.equal(releaseUpdate(release, '0.3.0', 'darwin', 'x64'), null);
  assert.equal(releaseUpdate({ ...release, draft: true }, '0.3.0', 'darwin', 'arm64'), null);
  assert.equal(releaseUpdate({ ...release, prerelease: true }, '0.3.0', 'darwin', 'arm64'), null);
});
test('handles no release and offline without advertising an update', async () => {
  for (const fetchImpl of [async () => ({ status: 404 }), async () => { throw new Error('offline'); }]) {
    const check = createUpdateChecker({ current: '0.3.0', platform: 'darwin', arch: 'arm64', fetchImpl });
    assert.equal(await check(), null);
  }
});
test('deduplicates checks and caches the result', async () => {
  let calls = 0;
  const check = createUpdateChecker({ current: '0.3.0', platform: 'win32', arch: 'x64', fetchImpl: async () => {
    calls++; return { ok: true, json: async () => ({ tag_name: 'v0.4.0', assets: [{ name: 'FlutterForge Setup.exe' }] }) };
  } });
  await Promise.all([check(), check()]); await check();
  assert.equal(calls, 1);
});
