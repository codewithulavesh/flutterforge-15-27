import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** A separate-origin gateway for registered previews only. It never accepts an
 * upstream host/port from HTTP input and never forwards cookies or credentials.
 * The 192-bit engine session token is a preview capability, not an app login.
 */
export class PreviewGateway {
  private readonly registrations = new Map<string, number>();
  private server: http.Server | null = null;
  private starting: Promise<void> | null = null;
  constructor(private readonly publicOrigin: string, private readonly port = 8790) {
    const url = new URL(publicOrigin);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !['http:', 'https:'].includes(url.protocol)) throw new Error('Preview public origin must be an HTTP(S) origin without credentials or a path.');
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Remote preview origins must use HTTPS.');
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid preview gateway port.');
  }
  async register(token: string, upstreamPort: number, previewPath: string): Promise<string> {
    if (!/^[a-f0-9]{48}$/.test(token) || !Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535) throw new Error('Invalid preview registration.');
    if (!new RegExp(`^/${token}/[a-f0-9]{24}/$`).test(previewPath)) throw new Error('Invalid preview capability path.');
    await this.listen();
    if (upstreamPort === this.addressPort()) throw new Error('Preview gateway cannot proxy to itself.');
    this.registrations.set(token, upstreamPort);
    return new URL(previewPath, this.publicOrigin).href;
  }
  unregister(token: string): void { this.registrations.delete(token); }
  addressPort(): number { return (this.server?.address() as AddressInfo | null)?.port ?? 0; }
  private async listen(): Promise<void> {
    if (this.starting) return this.starting;
    this.server = http.createServer((req, res) => {
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.writeHead(405).end(); return; }
      const raw = req.url ?? '';
      const match = /^\/([a-f0-9]{48})\/[a-f0-9]{24}\//.exec(raw);
      const upstreamPort = match && this.registrations.get(match[1]);
      if (!upstreamPort || raw.length > 8192) { res.writeHead(404).end(); return; }
      const upstream = http.request({ hostname: '127.0.0.1', port: upstreamPort, method: req.method, path: raw,
        timeout: 30_000, headers: { Accept: '*/*' } }, response => {
        // Never forward Set-Cookie, redirects, or credentials across origins.
        if ((response.statusCode ?? 500) >= 300 && (response.statusCode ?? 500) < 400) { response.destroy(); res.writeHead(502).end(); return; }
        for (const name of ['content-type', 'content-length']) {
          const value = response.headers[name];
          if (value !== undefined) res.setHeader(name, value);
        }
        if (Number(response.headers['content-length'] ?? 0) > 64 * 1024 * 1024) { response.destroy(); res.writeHead(502).end(); return; }
        res.writeHead(response.statusCode ?? 502);
        let bytes = 0;
        response.on('data', chunk => {
          bytes += chunk.length;
          if (bytes > 64 * 1024 * 1024) { upstream.destroy(); res.destroy(); }
        });
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.on('timeout', () => upstream.destroy(new Error('Preview request timed out.')));
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
      res.on('close', () => upstream.destroy());
      upstream.end();
    });
    this.server.requestTimeout = 30_000;
    this.server.headersTimeout = 10_000;
    this.server.maxConnections = 256;
    this.starting = new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(this.port, '127.0.0.1', () => { this.server!.unref(); resolve(); });
    }).catch(error => { this.server?.close(); this.server = null; this.starting = null; throw error; });
    return this.starting;
  }
  async close(): Promise<void> {
    this.registrations.clear();
    const server = this.server;
    this.server = null; this.starting = null;
    if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  }
}

let gateway: PreviewGateway | undefined;
export async function registerPreview(input: { token: string; port: number; path: string }): Promise<string> {
  const origin = process.env.FLUTTERFORGE_PREVIEW_PUBLIC_ORIGIN?.trim();
  if (!origin) return `http://127.0.0.1:${input.port}${input.path}`;
  const appOrigins = (process.env.FLUTTERFORGE_ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  if (appOrigins.includes(new URL(origin).origin)) throw new Error('Preview origin must be separate from the workspace origin.');
  gateway ??= new PreviewGateway(origin, Number(process.env.FLUTTERFORGE_PREVIEW_PORT ?? '8790'));
  return gateway.register(input.token, input.port, input.path);
}
export function unregisterPreview(token: string): void { gateway?.unregister(token); }
