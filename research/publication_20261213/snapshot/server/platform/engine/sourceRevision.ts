import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { IGNORED_DIRS } from '../../harness/workspace.js';

/** Fingerprint every source input, including lockfiles and binary assets.
 * Unlike the editor's text snapshot this must never silently omit large files.
 * Build output and private runtime bookkeeping are intentionally excluded.
 */
export async function sourceManifest(root: string): Promise<{
  revision: string;
  entries: Map<string, { hash: string; size: number }>;
}> {
  const digest = createHash('sha256');
  const entriesByPath = new Map<string, { hash: string; size: number }>();
  let bytes = 0;
  async function walk(relative: string): Promise<void> {
    const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'));
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name) || entry.name === '.DS_Store') continue;
      const child = path.join(relative, entry.name);
      const absolute = path.join(root, child);
      if (entry.isSymbolicLink()) throw new Error(`Cannot certify a workspace containing a source symlink: ${child}`);
      if (entry.isDirectory()) { await walk(child); continue; }
      if (!entry.isFile()) throw new Error(`Cannot certify a non-regular source file: ${child}`);
      const handle = await fs.open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error(`Cannot certify a non-regular source file: ${child}`);
        if (entriesByPath.size >= 20_000 || (bytes += stat.size) > 512 * 1024 * 1024) throw new Error('Workspace exceeds verification fingerprint limits (20,000 files / 512 MiB).');
        const hash = createHash('sha256');
        for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
        const relativePath = child.split(path.sep).join('/');
        const contents = hash.digest('hex');
        entriesByPath.set(relativePath, { hash: contents, size: stat.size });
        digest.update(JSON.stringify([relativePath, contents]));
      } finally { await handle.close(); }
    }
  }
  await walk('');
  return { revision: digest.digest('hex'), entries: entriesByPath };
}

export async function sourceRevision(root: string): Promise<string> {
  return (await sourceManifest(root)).revision;
}
