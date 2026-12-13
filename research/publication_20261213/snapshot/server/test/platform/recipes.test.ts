import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPrompt, recipeStarter, RECIPES } from '../../platform/generation/recipes/index.js';
import { validateDartFiles } from '../../platform/dart/validate.js';
import { verifyProjectContract } from '../../platform/qa/contract.js';
import { analyzeVisualQa } from '../../platform/qa/visualQa.js';

test('matchPrompt returns the intended recipe for common phrases', () => {
  assert.equal(matchPrompt('build me a todo app')?.id, 'todo');
  assert.equal(matchPrompt('counter app')?.id, 'counter');
  assert.equal(matchPrompt('a flashcard study tool')?.id, 'flashcards');
  assert.equal(matchPrompt('flashcard deck')?.id, 'flashcards');
});

test('no recipe matches gibberish and returns null', () => {
  assert.equal(matchPrompt('asdfasdf zxcvxcv qqqq'), null);
});

for (const recipe of RECIPES) {
  test(`recipe '${recipe.id}' produces a valid Flutter project`, () => {
    const packageName = ({ todo: 'todo_app', counter: 'counter_app', flashcards: 'flashcard_app' } as Record<string, string>)[recipe.id] ?? `${recipe.id}_app`;
    const files = recipeStarter(recipe, recipe.displayName, packageName);
    const paths = files.map((f) => f.path).sort();
    for (const required of ['pubspec.yaml', 'lib/main.dart', 'lib/app/app.dart', 'lib/app/theme.dart']) {
      assert.ok(paths.includes(required), `missing ${required}`);
    }

    const validator = validateDartFiles({ files, packageName });
    assert.equal(validator.passed, true, validator.diagnostics.map((d) => `${d.path}: ${d.code} ${d.message}`).join('\n'));

    const contract = verifyProjectContract({ files, packageName, expectations: { requiredDependencies: ['flutter', 'go_router', 'provider'] } });
    assert.equal(contract.passed, true, contract.blockers.map((b) => b.message).join('\n'));

    const qa = analyzeVisualQa(files);
    assert.equal(qa.passed, true, qa.diagnostics.map((d) => `${d.code}: ${d.message}`).join('\n'));
  });
}

test('the build tool creates a complete starter and refuses to overwrite existing work', async t => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { startAppTool } = await import('../../platform/engine/tools/startApp.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-starter-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const projectRoot = path.join(root, 'project');
  await fs.mkdir(projectRoot);
  const verification = { passed: true, summary: 'Test verification' };
  const context = {
    projectRoot, artifactsDir: root, threadId: 'test', actor: 'test', runId: 'test',
    verify: async () => verification,
  };
  const start = () => startAppTool.invoke({ kind: 'inventory' }, context as Parameters<typeof startAppTool.invoke>[1]);
  const result = await start();
  assert.equal(result.verification, verification);
  assert.equal(result.completion, undefined);
  const main = path.join(projectRoot, 'lib/main.dart');
  await fs.access(path.join(projectRoot, 'test/widget_test.dart'));
  await fs.writeFile(main, 'existing work');
  await assert.rejects(start, /precondition/i);
  assert.equal(await fs.readFile(main, 'utf8'), 'existing work');
});
