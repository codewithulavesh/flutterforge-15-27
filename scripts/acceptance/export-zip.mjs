// Independently qualify a Studio ZIP using an installed Flutter SDK.
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';

const archive = process.argv[2];
if (!archive) throw new Error('Usage: node scripts/acceptance/export-zip.mjs <exported.zip>');
const bytes = await readFile(archive);
const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
const root = await mkdtemp(path.join(tmpdir(), 'flutterforge-export-'));
console.log(JSON.stringify({ workspace: root, sha256: createHash('sha256').update(bytes).digest('hex') }));
for (const entry of Object.values(zip.files)) {
  if (entry.dir) continue;
  const name = entry.unsafeOriginalName ?? entry.name;
  if (name !== entry.name || name.includes('\\') || path.isAbsolute(name) ||
      name.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Invalid archive entry');
  }
  const dest = path.join(root, name);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, await entry.async('nodebuffer'), { flag: 'wx' });
}
for (const args of [['--version'], ['pub', 'get'], ['analyze', '--no-pub'], ['test', '--no-pub'], ['build', 'web', '--release', '--no-pub']]) {
  console.log('flutter ' + args.join(' '));
  execFileSync(process.env.FLUTTER_BIN || 'flutter', args, { cwd: root, stdio: 'inherit', timeout: 600000 });
}
await readFile(path.join(root, 'build/web/index.html'));
console.log('Independent web export passed.');
