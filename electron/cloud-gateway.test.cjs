'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { engineOrigin, startGateway } = require('./cloud-gateway.cjs');
test('engine requires a bare HTTPS origin', () => {
  assert.equal(engineOrigin('https://engine.example'), 'https://engine.example');
  for (const value of ['', 'http://engine.example', 'https://user:secret@engine.example', 'https://engine.example/path', 'https://engine.example/?key=secret']) assert.throws(() => engineOrigin(value));
});
test('local workspace persists and rejects cross-origin and traversal requests', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-desktop-'));
  await fs.writeFile(path.join(root, 'index.html'), '<main>workspace</main>');
  const gateway = await startGateway({ webRoot: root, workspaceRoot: path.join(root, 'workspaces'), remoteUrl: 'https://engine.example', port: 0 });
  try {
    const url = `${gateway.origin}/api/desktop/workspace/project-1`;
    const files = [{ path: 'lib/main.dart', content: 'hello' }];
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await fetch(url, { method: 'PUT', headers: { Origin: 'https://evil.example' }, body: JSON.stringify({ files }) })).status, 403);
    assert.equal((await fetch(url, { method: 'PUT', headers: { Origin: gateway.origin }, body: JSON.stringify({ files }) })).status, 200);
    assert.deepEqual(await (await fetch(url)).json(), { files });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, 'workspaces/project-1.json'), 'utf8')), { files });
    assert.equal((await fetch(url, { method: 'PUT', headers: { Origin: gateway.origin }, body: JSON.stringify({ files: [{ path: '../secret', content: 'bad' }] }) })).status, 400);
    assert.equal((await fetch(`${gateway.origin}/api/platform/projects`)).status, 401);
    const status = await new Promise(resolve => { require('node:http').get(gateway.origin, { headers: { Host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode); }); });
    assert.equal(status, 403);
    assert.match(await (await fetch(`${gateway.origin}/workspace/project-1`)).text(), /workspace/);
  } finally { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); }
});
