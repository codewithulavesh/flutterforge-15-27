import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import type { PreviewPort, PreviewStatus, ToolContext } from './types.js';
import type { PreparedTeamPreview, PublishedTeamPreview } from '../teams/integration.js';
import { redact, truncate } from './util.js';
import { registerPreview, unregisterPreview } from './previewGateway.js';
import { sourceRevision } from './sourceRevision.js';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };

/** Static output on its own origin; generated code never runs in the application server. */
export class EngineerPreview {
  private server: http.Server | null = null;
  private starting: Promise<void> | null = null;
  private current: PreviewStatus | null = null;
  private token = randomBytes(24).toString('hex');
  private releases = new Map<string, string>();
  private publishedSource: string | null = null;
  constructor(private readonly projectId: string, private readonly root: string) {}
  bind(context: ToolContext): PreviewPort {
    return {
      start: async () => {
        // Verification already publishes a compiled release. Reusing it avoids
        // another full build when the model subsequently asks to inspect it.
        if (this.current?.status === 'running' && this.current.url && this.publishedSource === await sourceRevision(this.root)) {
          return { sessionId: this.current.sessionId, status: 'running', url: this.current.url };
        }
        const previous = this.current;
        const build: PreviewStatus = { projectId: this.projectId, sessionId: this.token, status: 'building', url: null, port: null, logs: [] };
        if (!previous?.url) this.current = build;
        try {
          for (const argv of [['flutter', 'pub', 'get'], ['flutter', 'build', 'web', '--no-pub']]) {
            const result = await context.sandbox.run({ argv, cwd: this.root, timeoutMs: 600000 }, { signal: context.signal });
            build.logs.push(truncate(redact(`${argv.join(' ')}: exit ${result.exitCode}\n${result.stdout}\n${result.stderr}`), 4000));
            build.logs = build.logs.slice(-100);
            if (result.exitCode !== 0 || result.timedOut || result.killed) throw new Error(build.logs.join('\n'));
          }
          return await this.publish();
        } catch (error) {
          build.status = 'failed';
          build.logs.push(error instanceof Error ? error.message : String(error));
          throw error;
        }
      },
      status: () => this.current,
      stop: session => this.stop(session),
      reload: () => ({ ok: this.current?.status === 'running', body: { url: this.current?.url, message: 'Reload the static preview frame to display the latest build.' } }),
    };
  }
  async publish(buildRootOverride?: string) {
    const revisionBefore = buildRootOverride ? null : await sourceRevision(this.root);
    const buildRoot = path.resolve(buildRootOverride ?? path.join(this.root, 'build', 'web'));
    const relative = path.relative(this.root, buildRoot).split(path.sep).join('/');
    if (relative !== 'build/web' && !/^\.flutterforge\/visual-editor\/stages\/preview-[a-zA-Z0-9]+\/build\/web$/.test(relative)) throw new Error('Unexpected preview build path.');
    const prepared = await this.prepareRelease(this.root, relative, revisionBefore);
    try {
      return prepared.activate();
    } finally {
      await prepared.discard();
    }
  }
  /** Copy and register a checked candidate before source commit. It is served only after activation. */
  async prepareVerifiedTeamRelease(candidateRoot: string, revision: string): Promise<PreparedTeamPreview> {
    if (revision !== await sourceRevision(candidateRoot)) throw new Error('Team candidate does not match the verified source revision.');
    return this.prepareRelease(candidateRoot, 'build/web', revision);
  }
  private async prepareRelease(sourceRoot: string, relative: string, source: string | null): Promise<PreparedTeamPreview> {
    const buildRoot = path.resolve(sourceRoot, relative);
    const root = await fs.realpath(sourceRoot);
    if (await fs.realpath(buildRoot) !== path.join(root, relative)) throw new Error('Unexpected preview build symlink.');
    const revision = randomBytes(12).toString('hex');
    const staged = await fs.mkdtemp(path.join(os.tmpdir(), 'flutterforge-preview-'));
    try {
      await fs.cp(buildRoot, staged, { recursive: true, verbatimSymlinks: true });
      if (!(await fs.lstat(path.join(staged, 'index.html'))).isFile()) throw new Error('Missing preview entry document.');
      if (source && source !== await sourceRevision(sourceRoot)) throw new Error('Source changed while publishing its preview. Rebuild the current revision.');
      await this.listen();
      const address = this.server!.address() as import('node:net').AddressInfo;
      const url = await registerPreview({ token: this.token, port: address.port, path: `/${this.token}/${revision}/` });
      const published: PublishedTeamPreview = { sessionId: this.token, status: 'running', url };
      let state: 'prepared' | 'active' | 'discarded' = 'prepared';
      return {
        activate: () => {
          if (state === 'discarded') throw new Error('The prepared preview was discarded.');
          if (state === 'active') return published;
          this.releases.set(revision, staged);
          this.current = { ...published, projectId: this.projectId, port: address.port,
            logs: this.current?.logs ?? ['Serving the verified Flutter web build.'] };
          this.publishedSource = source;
          state = 'active';
          if (this.releases.size > 2) {
            const [oldRevision, directory] = this.releases.entries().next().value!;
            this.releases.delete(oldRevision);
            void fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
          }
          return published;
        },
        discard: async () => {
          if (state !== 'prepared') return;
          state = 'discarded';
          await fs.rm(staged, { recursive: true, force: true });
        },
      };
    } catch (error) {
      await fs.rm(staged, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }
  private async listen(): Promise<void> {
    if (this.starting) return this.starting;
    const server = http.createServer(async (req, res) => {
        res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
        try {
          if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.writeHead(405).end(); return; }
          const url = new URL(req.url ?? '/', 'http://localhost');
          const revisionId = url.pathname.split('/')[2];
          const release = this.releases.get(revisionId);
          const prefix = `/${this.token}/${revisionId}/`;
          if (!release) { res.writeHead(404).end(); return; }
          if (!url.pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
          const relative = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
          if (relative.split(/[\\/]/).some(part => part === '..' || part.startsWith('.'))) { res.writeHead(403).end(); return; }
          const file = path.resolve(release, relative);
          const real = await fs.realpath(file);
          const realRoot = await fs.realpath(release);
          if (!real.startsWith(`${realRoot}${path.sep}`)) { res.writeHead(403).end(); return; }
          const stat = await fs.stat(real);
          if (!stat.isFile() || stat.size > 64 * 1024 * 1024) { res.writeHead(404).end(); return; }
          let bytes = await fs.readFile(real);
          if (relative === 'index.html') bytes = Buffer.from(bytes.toString().replace(/<base\s+href=["'][^"']*["']\s*\/?>/i, `<base href="${prefix}">`));
          res.setHeader('Content-Type', MIME[path.extname(real)] ?? 'application/octet-stream');
          res.setHeader('Content-Length', bytes.length); res.writeHead(200); res.end(req.method === 'HEAD' ? undefined : bytes);
        } catch { res.writeHead(404).end(); }
    });
    this.server = server;
    this.starting = new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    }).catch(error => {
      if (this.server === server) { this.server = null; this.starting = null; }
      throw error;
    });
    return this.starting;
  }
  status() { return this.current; }
  stop(sessionId: string) {
    if (sessionId !== this.token) return false;
    unregisterPreview(this.token);
    this.server?.close(); this.server?.closeAllConnections(); this.server = null; this.starting = null;
    for (const directory of this.releases.values()) void fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    this.releases.clear();
    this.publishedSource = null;
    if (this.current) this.current = { ...this.current, status: 'stopped', url: null, port: null };
    return true;
  }
  close() { this.stop(this.token); }
}
