'use strict';
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs/promises');
const path = require('node:path');

function engineOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Desktop engine URL must be an HTTPS origin without credentials, path, query or fragment.');
  }
  return url.origin;
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.woff': 'font/woff', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
async function startGateway({ webRoot, remoteUrl, workspaceRoot, port = 17878 }) {
  const remote = engineOrigin(remoteUrl);
  await fs.mkdir(workspaceRoot, { recursive: true, mode: 0o700 });
  let origin;
  const server = http.createServer(async (req, res) => {
    const fail = (status, error) => { if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error })); };
    try {
      if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin) || req.headers['sec-fetch-site'] === 'cross-site') return fail(403, 'Untrusted request.');
      const url = new URL(req.url, origin);
      if (url.pathname.startsWith('/api/desktop/workspace/')) {
        const id = url.pathname.slice('/api/desktop/workspace/'.length);
        if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return fail(400, 'Invalid workspace ID.');
        const target = path.join(workspaceRoot, `${id}.json`);
        if (req.method === 'GET') {
          try { const data = await fs.readFile(target); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(data); }
          catch (error) { if (error.code === 'ENOENT') return fail(404, 'Workspace not found.'); throw error; }
        }
        if (req.method !== 'PUT') return fail(405, 'Method not allowed.');
        if (req.headers.origin !== origin) return fail(403, 'Workspace writes require the app origin.');
        const chunks = []; let bytes = 0;
        for await (const chunk of req) { bytes += chunk.length; if (bytes > 20 * 1024 * 1024) return fail(413, 'Workspace too large.'); chunks.push(chunk); }
        const snapshot = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(snapshot.files) || snapshot.files.some(f => typeof f.path !== 'string' || typeof f.content !== 'string' || f.path.startsWith('/') || f.path.includes('\\') || f.path.split('/').includes('..'))) return fail(400, 'Invalid workspace files.');
        const temporary = `${target}.${require('node:crypto').randomUUID()}.tmp`;
        try { await fs.writeFile(temporary, JSON.stringify({ files: snapshot.files }), { mode: 0o600, flag: 'wx' }); await fs.rename(temporary, target); }
        finally { await fs.rm(temporary, { force: true }); }
        return fail(200, null);
      }
      if (/^\/(api|preview|publish)(\/|$)/.test(url.pathname) || url.pathname === '/health') {
        if (url.pathname.startsWith('/api/credentials')) return fail(403, 'Provider credentials are managed on the server.');
        if (url.pathname.startsWith('/api/') && !/^Bearer \S+$/.test(req.headers.authorization || '')) return fail(401, 'Sign in to use the hosted engine.');
        const headers = {};
        for (const name of ['authorization', 'content-type', 'accept', 'last-event-id']) if (req.headers[name]) headers[name] = req.headers[name];
        const upstream = https.request(new URL(url.pathname + url.search, remote), { method: req.method, headers }, response => {
          const output = { 'Cache-Control': 'no-store' };
          for (const name of ['content-type', 'content-disposition']) if (response.headers[name]) output[name] = response.headers[name];
          res.writeHead(response.statusCode, output);
          response.pipe(res);
        });
        upstream.setTimeout(120000, () => upstream.destroy(new Error('Engine timeout')));
        upstream.on('error', () => { if (!res.headersSent) fail(502, 'Hosted engine unavailable. Local files are preserved.'); else res.destroy(); });
        res.on('close', () => upstream.destroy());
        req.pipe(upstream);
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) return fail(405, 'Method not allowed.');
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      let file = path.resolve(webRoot, relative || 'index.html');
      if (!file.startsWith(path.resolve(webRoot) + path.sep)) return fail(403, 'Invalid path.');
      let data;
      try { data = await fs.readFile(file); }
      catch (error) { if (!['ENOENT', 'EISDIR'].includes(error.code)) throw error; if (path.extname(relative)) return fail(404, 'Not found.'); file = path.join(webRoot, 'index.html'); data = await fs.readFile(file); }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { fail(500, 'Desktop request failed.'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
module.exports = { engineOrigin, startGateway };
