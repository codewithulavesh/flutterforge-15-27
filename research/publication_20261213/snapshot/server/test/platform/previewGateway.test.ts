import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PreviewGateway } from '../../platform/engine/previewGateway.js';

const token = 'a'.repeat(48);
const previewPath = `/${token}/${'b'.repeat(24)}/`;
test('preview gateway only forwards registered capabilities, strips credentials and rejects mutations', async () => {
  let requests = 0;
  const upstream = http.createServer((req, res) => {
    requests++;
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.authorization, undefined);
    res.setHeader('Set-Cookie', 'sensitive=value');
    res.setHeader('Content-Type', 'text/html');
    res.end('<html>real upstream fixture</html>');
  });
  await new Promise<void>((resolve, reject) => {
    upstream.once('error', reject);
    upstream.listen(0, '127.0.0.1', () => {
      upstream.off('error', reject);
      resolve();
    });
  });
  const gateway = new PreviewGateway('https://preview.example.com', 0);
  try {
    const url = await gateway.register(token, (upstream.address() as AddressInfo).port, previewPath);
    assert.equal(url, `https://preview.example.com${previewPath}`);
    const base = `http://127.0.0.1:${gateway.addressPort()}`;
    const ok = await fetch(base + previewPath, { headers: { Cookie: 'private=1', Authorization: 'Bearer private' } });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('set-cookie'), null);
    assert.match(await ok.text(), /real upstream fixture/);
    assert.equal((await fetch(base + previewPath, { method: 'POST' })).status, 405);
    assert.equal((await fetch(base + '/http://127.0.0.1:22/')).status, 404);
    assert.equal((await fetch(base + previewPath.replace(token, 'c'.repeat(48)))).status, 404);
    gateway.unregister(token);
    assert.equal((await fetch(base + previewPath)).status, 404);
    assert.equal(requests, 1);
  } finally { await gateway.close(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); }
});

test('preview gateway rejects unsafe configuration and self-proxy registrations', async () => {
  assert.throws(() => new PreviewGateway('http://public.example.com'), /HTTPS/);
  assert.throws(() => new PreviewGateway('https://user:password@example.com'), /origin/);
  assert.throws(() => new PreviewGateway('https://preview.example.com/path'), /origin/);
  const gateway = new PreviewGateway('https://preview.example.com', 0);
  try {
    await assert.rejects(gateway.register('invalid', 8787, previewPath), /registration/);
    await gateway.register(token, 1234, previewPath);
    await assert.rejects(gateway.register(token, gateway.addressPort(), previewPath), /itself/);
    await assert.rejects(gateway.register(token, 8787, '/api/secrets'), /capability/);
  } finally { await gateway.close(); }
});
