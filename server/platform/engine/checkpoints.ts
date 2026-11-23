import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { IGNORED_DIRS } from '../../harness/workspace.js';
import { applyPatch, type PatchInput } from '../patch/transaction.js';
import { ValidationError, NotFoundError } from '../kernel/errors.js';
import { resolveInside } from './paths.js';
import type { CheckpointPort, CheckpointRecord } from './types.js';

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 5000;
const protectedFile = (relative: string) => relative.split('/').some(part =>
  /^\.env(?!\.example$)/.test(part) || /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(part));
type StoredCheckpoint = { version?: 2; id: string; label: string; createdAt: number; files: Record<string, string>; digest?: string };

/** Full source snapshots include binary assets and dependency locks. Secrets stay outside history. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = Object.create(null);
  let bytes = 0;
  const walk = async (directory: string) => {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = path.relative(root, path.join(directory, entry.name)).split(path.sep).join('/');
      if (protectedFile(relative) || IGNORED_DIRS.has(entry.name)) continue;
      if (entry.isSymbolicLink()) throw new ValidationError(`Cannot checkpoint a source symlink: ${relative}`);
      const absolute = resolveInside(root, relative);
      if (entry.isDirectory()) { await walk(absolute); continue; }
      if (!entry.isFile()) throw new ValidationError(`Unsupported checkpoint file: ${relative}`);
      const stat = await fs.stat(absolute);
      if (stat.size > MAX_FILE_BYTES || bytes + stat.size > MAX_BYTES || Object.keys(files).length >= MAX_FILES) {
        throw new ValidationError('Checkpoint exceeds source limits (5000 files, 8 MiB per file, 64 MiB total).');
      }
      const content = await fs.readFile(absolute);
      bytes += content.length;
      if (bytes > MAX_BYTES || content.length > MAX_FILE_BYTES) throw new ValidationError('Source changed beyond checkpoint limits.');
      files[relative] = content.toString('base64');
    }
  };
  await walk(root);
  return files;
}

function digest(files: Record<string, string>) {
  return createHash('sha256').update(JSON.stringify(Object.keys(files).sort().map(key => [key, files[key]]))).digest('hex');
}

export function createCheckpointPort(dataDir: string, projectId: string, projectRoot: string): CheckpointPort {
  const key = createHash('sha256').update(projectId).digest('hex').slice(0, 16);
  const root = path.join(dataDir, 'engine', 'checkpoints', key);
  const record = (stored: StoredCheckpoint, file: string): CheckpointRecord => ({
    id: stored.id, label: stored.label, files: Object.keys(stored.files).length, createdAt: stored.createdAt, path: file,
  });
  const load = async (id: string) => {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new ValidationError('Invalid checkpoint id.');
    const file = path.join(root, `${id}.json`);
    const stat = await fs.lstat(file).catch(error => { if (error.code === 'ENOENT') throw new NotFoundError('Checkpoint'); throw error; });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES * 2) throw new ValidationError('Invalid checkpoint file.');
    const stored = JSON.parse(await fs.readFile(file, 'utf8')) as StoredCheckpoint;
    if (stored.id !== id || !stored.files || typeof stored.files !== 'object' || Array.isArray(stored.files) ||
        (stored.version !== undefined && stored.version !== 2) || Object.keys(stored.files).length > MAX_FILES ||
        Object.values(stored.files).some(value => typeof value !== 'string')) throw new ValidationError('Invalid checkpoint contents.');
    if (stored.version === 2 && stored.digest !== digest(stored.files)) throw new ValidationError('Checkpoint integrity check failed.');
    return { stored, file };
  };
  return {
    async create(label) {
      const files = await snapshot(projectRoot);
      const stored: StoredCheckpoint = { version: 2, id: randomUUID(), label: String(label).slice(0, 200), createdAt: Date.now(), files, digest: digest(files) };
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const file = path.join(root, `${stored.id}.json`);
      const temporary = `${file}.tmp`;
      await fs.writeFile(temporary, JSON.stringify(stored), { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, file);
      return record(stored, file);
    },
    async list() {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const results: CheckpointRecord[] = [];
      for (const name of await fs.readdir(root)) {
        if (!name.endsWith('.json')) continue;
        try { const { stored, file } = await load(name.slice(0, -5)); results.push(record(stored, file)); }
        catch { /* Corrupt records do not hide valid recovery points. */ }
      }
      return results.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    },
    async restore(id) {
      const { stored } = await load(id);
      const current = await snapshot(projectRoot);
      const patches: PatchInput[] = [];
      let bytes = 0;
      for (const [relative, value] of Object.entries(stored.files)) {
        // Validate every path before the transaction can write anything.
        resolveInside(projectRoot, relative);
        if (protectedFile(relative) || relative.split('/').some(part => IGNORED_DIRS.has(part))) throw new ValidationError('Checkpoint contains a protected file.');
        const content = Buffer.from(value, stored.version === 2 ? 'base64' : 'utf8');
        bytes += content.length;
        if (content.length > MAX_FILE_BYTES || bytes > MAX_BYTES) throw new ValidationError('Checkpoint exceeds source limits.');
        patches.push({ path: relative, content });
      }
      for (const relative of Object.keys(current)) {
        if (Object.hasOwn(stored.files, relative)) continue;
        // Legacy text checkpoints never captured binary assets: do not erase them.
        if (stored.version !== 2 && /\.(?:png|jpe?g|webp|gif|ico|ttf|otf|woff2?|pdf|mp[34])$/i.test(relative)) continue;
        patches.push({ path: relative, content: null });
      }
      if (patches.length) await applyPatch({ workspaceRoot: projectRoot, transactionRoot: path.join(dataDir, 'engine', 'transactions', key),
        actor: 'checkpoint-restore', message: `Restore ${id}`, files: patches,
        limits: { maxFiles: MAX_FILES * 2, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_BYTES },
      });
      return { id, restored: Object.keys(stored.files).length, deleted: patches.filter(patch => patch.content === null).length };
    },
  };
}
