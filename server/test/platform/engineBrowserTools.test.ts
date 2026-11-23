import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { browserTools, projectBrowserUrl } from '../../platform/engine/tools/browser.js';
import { EngineerPreview } from '../../platform/engine/preview.js';
import type { ToolContext, BrowserSnapshot } from '../../platform/engine/types.js';

const previewUrl = 'http://127.0.0.1:1234/session/revision/';
test('project URL allows an equivalent trailing slash without widening the origin/path boundary', () => {
  assert.equal(projectBrowserUrl(previewUrl.slice(0, -1), previewUrl), previewUrl);
  assert.equal(projectBrowserUrl(previewUrl + '?view=phone#home', previewUrl), previewUrl + '?view=phone#home');
  for (const url of ['http://127.0.0.1:1234/session/revision2/', 'http://evil.test/session/revision/', 'http://user:pass@127.0.0.1:1234/session/revision/', previewUrl + '../other/', previewUrl + '%2e%2e%2fother']) {
    assert.throws(() => projectBrowserUrl(url, previewUrl), /limited/);
  }
});

test('browser actions recover about:blank to the project and reject a blank screenshot', async () => {
  let current: BrowserSnapshot = { url: 'about:blank', title: '', text: '', elements: [] };
  let navigations = 0, screenshots = 0;
  let rendered = true;
  const context = { projectId: 'p', preview: { status: () => ({ status: 'running', url: previewUrl }) },
    browser: { snapshot: async () => current, navigate: async (url: string) => {
      navigations++; current = { url, title: 'App', text: rendered ? 'Inventory' : '', elements: [] }; return current;
    }, console: async () => [], screenshot: async () => { screenshots++; return Buffer.from('image').toString('base64'); } },
    artifacts: { write: async () => 'screenshot.png' },
  } as unknown as ToolContext;
  const screenshot = browserTools.find(tool => tool.name === 'browser_screenshot')!;
  const snapshot = browserTools.find(tool => tool.name === 'browser_snapshot')!;
  await snapshot.invoke({}, context);
  assert.equal(navigations, 1);
  await screenshot.invoke({}, context);
  assert.equal(screenshots, 1);
  current = { url: 'about:blank', title: '', text: '', elements: [] }; rendered = false;
  await assert.rejects(screenshot.invoke({}, context), /no readable rendered content/);
  assert.equal(screenshots, 1);
});

test('starting a preview reuses the already published revision and rebuilds after source changes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-preview-reuse-'));
  const preview = new EngineerPreview('p', root);
  let commands = 0;
  try {
    await fs.mkdir(path.join(root, 'build/web'), { recursive: true });
    await fs.writeFile(path.join(root, 'build/web/index.html'), '<html><base href="/"></html>');
    await fs.writeFile(path.join(root, 'main.dart'), 'first');
    const original = await preview.publish();
    const port = preview.bind({ projectRoot: root, sandbox: { run: async () => { commands++; return { exitCode: 0, stdout: '', stderr: '' }; } } } as unknown as ToolContext);
    assert.equal((await port.start('p', [])).url, original.url);
    assert.equal(commands, 0);
    await fs.writeFile(path.join(root, 'main.dart'), 'second');
    assert.notEqual((await port.start('p', [])).url, original.url);
    assert.equal(commands, 2);
  } finally { preview.close(); await fs.rm(root, { recursive: true, force: true }); }
});

test('responsive viewport tool checks project identity, bounds and adapter support', async () => {
  const tool = browserTools.find(item => item.name === 'browser_resize')!;
  let resized: number[] = [];
  const context = { projectId: 'p', preview: { status: () => ({ url: previewUrl, status: 'running' }) }, browser: {
    snapshot: async () => ({ url: previewUrl, title: 'App', text: 'Inventory', elements: [] }),
    setViewport: async (width: number, height: number) => { resized = [width, height]; },
  } } as unknown as ToolContext;
  const result = await tool.invoke({ width: 390, height: 844 }, context);
  assert.deepEqual(resized, [390, 844]);
  assert.equal(result.data?.width, 390);
  assert.equal(tool.schema.safeParse({ width: 1, height: 10000 }).success, false);
  delete context.browser.setViewport;
  await assert.rejects(tool.invoke({ width: 390, height: 844 }, context), /unavailable/);
});
