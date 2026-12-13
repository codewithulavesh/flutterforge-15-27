import assert from 'node:assert/strict';
import test from 'node:test';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { retrieveContext } from '../../platform/engine/retrieval.js';
import { resolveModelConfig } from '../../platform/engine/model.js';
import { dartLiteral } from '../../platform/engine/tools/startApp.js';

test('retrieval cites current project requirements, refreshes edits and skips private or linked files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-retrieval-'));
  t.after(() => fs.rm(root, {recursive:true,force:true}));
  await fs.mkdir(path.join(root,'requirements'));
  const file = path.join(root,'requirements','delivery.md');
  await fs.writeFile(file,'Dispatch window is Friday. password=hiddenvalue');
  await fs.writeFile(path.join(root,'.env'),'Dispatch privatevalue');
  await fs.symlink(path.join(root,'.env'),path.join(root,'linked.md'));
  const initial = await retrieveContext(root,'dispatch window');
  assert.match(initial,/delivery.md#L1/);
  assert.match(initial,/Friday/);
  assert.doesNotMatch(initial,/hiddenvalue|privatevalue/);
  await fs.writeFile(file,'Dispatch window is Monday.');
  const updated = await retrieveContext(root,'dispatch');
  assert.match(updated,/Monday/);
  assert.doesNotMatch(updated,/Friday/);
  await fs.unlink(file);
  assert.equal(await retrieveContext(root,'dispatch'),'');
});

test('local configuration selects loopback and uses only the local placeholder', () => {
  const config = resolveModelConfig({FLUTTERFORGE_OLLAMA_MODEL:'local-example',OPENROUTER_API_KEY:'other'});
  assert.equal(config?.baseUrl,'http://127.0.0.1:11434/v1');
  assert.deepEqual(config?.apiKeys,['local']);
});

test('generated Dart copy preserves literal interpolation characters and quotes', () => {
  assert.equal(dartLiteral('Pay $5 "now"'), '"Pay \\$5 \\"now\\""');
});
