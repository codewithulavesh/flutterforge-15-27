/**
 * Verify the counter starter: generate it through the production recipe,
 * run the Flutter analyzer and its widget test, and run the evaluator-authored
 * counter contract against an adapter bootstrap.
 */
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RECIPES, recipeStarter } from '../../server/platform/generation/recipes/index.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-counter-'));
const pkg = 'counter_app';
const recipe = RECIPES.find(item => item.id === 'counter');
if (!recipe) throw new Error('counter recipe missing');
const files = recipeStarter(recipe, 'Counter', pkg);
for (const file of files) {
  const target = path.join(root, file.path);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.content);
}
const contract = await fs.readFile('research/publication_20261213/snapshot/research/acceptance/counter_contract_test.dart', 'utf8');
await fs.mkdir(path.join(root, 'test'), { recursive: true });
await fs.writeFile(path.join(root, 'test', 'counter_contract_test.dart'), contract);
await fs.writeFile(path.join(root, 'test', 'app_bootstrap.dart'), [
  "import 'package:flutter/material.dart';",
  `import 'package:${pkg}/app/app.dart';`,
  '',
  'Future<void> start() async {',
  '  runApp(const CounterAppApp());',
  '}',
  '',
].join('\n'));
const run = (argv: string[]) => {
  try {
    return { ok: true, out: execFileSync(argv[0], argv.slice(1), { cwd: root, encoding: 'utf8', timeout: 600_000, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (error: any) {
    return { ok: false, out: `${error.stdout ?? ''}\n${error.stderr ?? ''}`.slice(-4000) };
  }
};
const pubget = run(['flutter', 'pub', 'get']);
const analyze = run(['flutter', 'analyze', '--no-pub']);
const test = run(['flutter', 'test', '--no-pub']);
console.log(JSON.stringify({
  root,
  generatedFiles: files.map(file => file.path),
  pubget: pubget.ok,
  analyze: { ok: analyze.ok, tail: analyze.out.trim().split('\n').slice(-4) },
  test: { ok: test.ok, tail: test.out.trim().split('\n').slice(-8) },
}, null, 2));
if (pubget.ok && analyze.ok && test.ok) await fs.rm(root, { recursive: true, force: true });
