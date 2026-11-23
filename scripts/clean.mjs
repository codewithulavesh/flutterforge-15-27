import { lstat, readdir, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = new Set(process.argv.slice(2));
if ([...args].some(arg => !['--apply', '--runtime-caches'].includes(arg))) {
  throw new Error('Usage: npm run clean -- [--runtime-caches] [--apply]');
}
const targets = new Set();
const exists = async name => access(name).then(() => true, () => false);
async function add(relative) {
  const absolute = path.resolve(root, relative);
  if (!absolute.startsWith(root) || absolute === root) throw new Error('Cleanup target escapes the repository.');
  // Never follow a linked parent into another checkout or a user's data.
  let parent = path.dirname(absolute);
  while (parent !== path.dirname(root) && parent.startsWith(root)) {
    const stat = await lstat(parent).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (stat?.isSymbolicLink()) throw new Error(`Refusing cleanup through a symlink: ${parent}`);
    parent = path.dirname(parent);
  }
  const stat = await lstat(absolute).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (stat && !stat.isSymbolicLink()) targets.add(relative);
}
for (const name of ['dist', 'dist-server', 'dist-ssr', 'coverage', '.agent-cache', 'node_modules/.vite', 'server/platform/visualEditor/dart/.dart_tool']) await add(name);

// Runtime data is opt-in. Remove only known reproducible compiler/SDK caches;
// retain project source, checkpoints, databases, logs, releases and previews.
async function inspectRuntime(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || ['.git', 'node_modules'].includes(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute);
    if (entry.name === 'worker' && path.basename(directory) === '.flutterforge') { await add(relative); continue; }
    if (entry.name === '.dart_tool') { await add(relative); continue; }
    if (entry.name === 'build' && await exists(path.join(directory, 'pubspec.yaml'))) { await add(relative); continue; }
    await inspectRuntime(absolute);
  }
}
if (args.has('--runtime-caches') && await exists(path.join(root, '.flutterforge'))) await inspectRuntime(path.join(root, '.flutterforge'));
const ordered = [...targets].sort();
console.log(`${args.has('--apply') ? 'Removing' : 'Dry run; would remove'} ${ordered.length} generated paths:`);
for (const target of ordered) {
  console.log(`  ${target}`);
  if (args.has('--apply')) await rm(path.join(root, target), { recursive: true, force: true });
}
if (!args.has('--apply')) console.log('Review this list, then add --apply. Stop local servers and workers before removing runtime caches.');
