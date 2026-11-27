import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { constants, promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ChromeBrowser } from '../../server/platform/engine/browser.js';
import { createCheckpointPort } from '../../server/platform/engine/checkpoints.js';
import { EngineerPreview } from '../../server/platform/engine/preview.js';
import { createSandboxRunner } from '../../server/platform/sandbox/index.js';
import { FlutterVisualEditor, type VisualSession } from '../../server/platform/visualEditor/service.js';

const directory = path.resolve('.flutterforge/visual-acceptance');
await fs.mkdir(directory, { recursive: true });
const root = await fs.mkdtemp(path.join(directory, 'project-'));
// Optional copy-on-write seed from the matching worker image's Flutter SDK.
// Each run still gets a separate home, package cache and writable SDK.
const seedSdk = process.env.FLUTTERFORGE_VISUAL_SDK_SEED;
if (seedSdk) {
  const state = path.join(root, '.flutterforge/worker');
  await fs.mkdir(state, { recursive: true });
  const sdk = path.join(state, 'flutter');
  if (process.platform === 'darwin') await promisify(execFile)('/bin/cp', ['-cR', path.resolve(seedSdk), sdk]);
  else await fs.cp(seedSdk, sdk, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE_FORCE });
  await fs.writeFile(path.join(state, 'sdk-ready'), '');
}
const worker = await createSandboxRunner({ workspaceRoot: root, mode: 'docker',
  requireIsolation: true, network: 'bridge', limits: { memoryMb: 2048, cpuCores: 2, pidsLimit: 256 } });
const preview = new EngineerPreview('visual-acceptance', root);
let session: VisualSession | undefined;
let browser: ChromeBrowser | undefined;
let receiveTimings: (values: number[]) => void;
const timings = new Promise<number[]>(resolve => { receiveTimings = resolve; });
const parent = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/timings') {
    let body = '';
    for await (const chunk of request) {
      body += chunk.toString();
      if (body.length > 4000) { response.writeHead(413).end(); return; }
    }
    try {
      const values = JSON.parse(body);
      assert.ok(Array.isArray(values) && values.length === 100 && values.every(v => Number.isFinite(v) && v >= 0));
      receiveTimings(values); response.writeHead(204).end();
    } catch { response.writeHead(400).end(); }
    return;
  }
  if (!session) return response.writeHead(503).end();
  response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
  // Only the instrumented Flutter frame renders the label. The parent mirrors
  // observed semantics to the test driver, never an expected draft string.
  response.end(`<!doctype html><style>*{margin:0}iframe{display:block;border:0;width:640px;height:480px}#observed,button{position:fixed;top:0;left:0;opacity:0;pointer-events:none}</style>
    <iframe></iframe><output id="observed"></output><script>
    const s = ${JSON.stringify(session)}, origin = new URL(s.previewUrl).origin;
    const frame = document.querySelector('iframe'); frame.src = s.previewUrl;
    const widget = s.widgets[0];
    const samples = [];
    let started = 0;
    function send(props) {
      frame.contentWindow.postMessage(JSON.stringify({type:'flutterforge:visual-draft',
        sessionId:s.sessionId, revision:s.revision, widgetId:widget.id, ...props}), origin);
    }
    function sample() { started = performance.now(); send({text:'Timing sample ' + samples.length}); }
    const bench = document.createElement('button'); bench.id='benchmark'; bench.textContent='Benchmark';
    bench.onclick = sample; document.body.append(bench);
    onmessage = e => {
      if(e.origin !== origin || e.source !== frame.contentWindow) return;
      if(typeof e.data?.fixtureLabel === 'string') {
        observed.textContent = e.data.fixtureLabel;
        if(started && e.data.fixtureLabel.split('\\n').some(line => line.trim() === 'Timing sample ' + samples.length)) {
          samples.push(performance.now() - started); started=0;
          if(samples.length < 100) sample();
          else fetch('/timings',{method:'POST',body:JSON.stringify(samples)});
        }
      }
      if(e.data?.type === 'flutterforge:widget-selected' && e.data.sessionId === s.sessionId &&
        e.data.revision === s.revision && e.data.widgetId === widget.id) document.body.dataset.selected = 'yes';
    };
    for (const [id, props] of Object.entries({ draft:{text:'Unsaved heading'}, color:{color:'#FF00CC00'}, cancel:{} })) {
      const b = document.createElement('button'); b.id = id; b.textContent = id;
      b.onclick = () => send(props); document.body.append(b);
    }
    </script>`);
});
const source = path.join(root, 'lib/main.dart');
async function waitFor(label: string) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if ((await browser!.snapshot()).text.includes(label)) return;
    await delay(100);
  }
  throw new Error('Flutter semantics missing expected label: ' + label + '. ' + JSON.stringify(await browser!.console()));
}
try {
  const created = await worker.runner.run({ argv: ['flutter', 'create', '--empty', '--platforms=web', '--project-name=visual_acceptance', '.'], cwd: root, timeoutMs: 600000 });
  if (created.exitCode !== 0) throw new Error(created.stderr || created.stdout);
  await new Promise<void>((resolve, reject) => { parent.once('error', reject); parent.listen(0, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + (parent.address() as AddressInfo).port;
  const original = `import 'package:flutter/material.dart';
void main() {
  WidgetsFlutterBinding.ensureInitialized().ensureSemantics();
  runApp(const MaterialApp(home: Scaffold(body: Center(child: Text('Hello world', style: TextStyle(color: Color(0xFF123456), fontSize: 36))))));
}
`;
  await fs.writeFile(source, original);
  // Keep the rendering backend local for deterministic offline browser checks.
  await fs.writeFile(path.join(root, 'web/flutter_bootstrap.js'),
    '{{flutter_js}}\n{{flutter_build_config}}\n_flutter.loader.load({config:{canvasKitBaseUrl:new URL("canvaskit/",document.baseURI).href}});');
  const index = path.join(root, 'web/index.html');
  const observer = `<script>
    function labels(root) {
      const values = [];
      for(const e of root.querySelectorAll('*')) {
        if(e.matches('flt-semantics')) values.push(e.getAttribute('aria-label') || e.textContent || '');
        if(e.shadowRoot) values.push(...labels(e.shadowRoot));
      }
      return values;
    }
    let previous;
    setInterval(() => { const value=labels(document).join('\\n'); if(previous!==value) {
      previous=value; requestAnimationFrame(() => parent.postMessage({fixtureLabel:value}, ${JSON.stringify(origin)}));
    } }, 16);
    </script>`;
  await fs.writeFile(index, (await fs.readFile(index, 'utf8')).replace('</body>', observer + '</body>'));
  const service = new FlutterVisualEditor({ projectRoot: root, sandbox: worker.runner, publish: build => preview.publish(build) });
  session = await service.start(origin);
  browser = await ChromeBrowser.launch();
  await browser.navigate(origin);
  await waitFor('Hello world');
  await browser.click({ x: 320, y: 240 });
  const readyBy = Date.now() + 5000;
  for (;;) {
    try { await browser.click({ selector: 'body[data-selected="yes"] #draft' }); break; }
    catch (error) { if (Date.now() >= readyBy) throw error; await delay(50); }
  }
  await waitFor('Unsaved heading');
  assert.equal(await fs.readFile(source, 'utf8'), original);
  await browser.click({ selector: '#cancel' });
  await waitFor('Hello world');
  assert.equal(await fs.readFile(source, 'utf8'), original);

  // The chrome and semantics stay identical. A color-only draft must repaint
  // visible pixels and cancellation must restore the exact baseline image.
  const baseline = await browser.screenshot('original');
  await browser.click({ selector: '#color' });
  let changed = false;
  for (let i = 0; i < 30 && !changed; i++) {
    await delay(100);
    changed = (await browser.screenshot('color')) !== baseline;
  }
  assert.ok(changed, 'Color draft did not repaint the Flutter preview');
  await browser.click({ selector: '#cancel' });
  let restored = false;
  for (let i = 0; i < 30 && !restored; i++) {
    await delay(100);
    restored = (await browser.screenshot('restored')) === baseline;
  }
  assert.ok(restored, 'Cancel did not restore original Flutter pixels');
  assert.equal(await fs.readFile(source, 'utf8'), original);
  console.log('PASS Chrome selected a Flutter widget, rendered text and color drafts, cancelled both, and preserved the source.');
  await browser.click({ selector: '#benchmark' });
  const timeout = AbortSignal.timeout(30000);
  const samples = await Promise.race([timings, new Promise<never>((_, reject) =>
    timeout.addEventListener('abort', () => reject(new Error('Timed out collecting 100 draft samples.')), { once: true }))]);
  const sorted = [...samples].sort((a,b) => a - b);
  const metrics = { sampleCount: samples.length, p50Ms: sorted[49], p95Ms: sorted[94], samplesMs: samples,
    method: 'Headless Chrome, warm single Flutter Text on a 640x480 web preview. Parent postMessage to observed Flutter semantics plus animation frame; paint proxy, not physical display timing.',
    sourceRevision: session.revision, worker: worker.describe.mode, collectedAt: new Date().toISOString() };
  const evidence = root + '-draft-timing.json';
  await fs.writeFile(evidence, JSON.stringify(metrics, null, 2));
  console.log('Draft timings p95=' + metrics.p95Ms + 'ms. Evidence: ' + evidence);
  const initial = session;
  const checkpoints = createCheckpointPort(directory, path.basename(root), root);
  const checkpoint = await checkpoints.create('Before visual edit');
  const applyStarted = performance.now();
  session = await service.apply({ sessionId: initial.sessionId, expectedRevision: initial.revision,
    widgetId: initial.widgets[0].id, property: 'text', value: 'Visual edit verified' });
  assert.match(await fs.readFile(source, 'utf8'), /Visual edit verified/);
  await browser.navigate(origin); await waitFor('Visual edit verified');
  const applyToVerifiedPreviewMs = Math.round(performance.now() - applyStarted);
  const editedRevision = session.revision;
  assert.notEqual(editedRevision, initial.revision);
  await assert.rejects(service.apply({ sessionId: initial.sessionId, expectedRevision: initial.revision,
    widgetId: initial.widgets[0].id, property: 'text', value: 'Stale edit' }), { code: 'VISUAL_STALE_SOURCE' });
  session = await service.undo({ sessionId: session.sessionId, expectedRevision: session.revision });
  assert.equal(session.revision, initial.revision);
  await browser.navigate(origin); await waitFor('Hello world');
  session = await service.redo({ sessionId: session.sessionId, expectedRevision: session.revision });
  await browser.navigate(origin); await waitFor('Visual edit verified');
  assert.equal(session.revision, editedRevision);
  await checkpoints.restore(checkpoint.id);
  service.invalidate();
  assert.equal(await fs.readFile(source, 'utf8'), original);
  session = await service.start(origin);
  assert.equal(session.revision, initial.revision);
  await browser.navigate(origin); await waitFor('Hello world');
  const result = { project: path.basename(root), checkpointId: checkpoint.id, initialRevision: initial.revision,
    editedRevision, restoredRevision: session.revision, applyToVerifiedPreviewMs, draftTiming: metrics,
    checks: ['widget selection', 'text draft and cancel', 'color repaint and cancel', 'source unchanged during drafts',
      'apply', 'stale revision rejected', 'undo', 'redo', 'checkpoint restore and preview'] };
  await fs.writeFile(root + '-workflow.json', JSON.stringify(result, null, 2));
  console.log('PASS Apply, stale revision rejection, undo, redo and checkpoint restore in the same real Flutter project.');
} finally {
  await browser?.close(); parent.closeAllConnections(); parent.close(); preview.close();
  await worker.runner.dispose?.();
  await fs.rm(path.join(root, '.flutterforge', 'worker'), { force: true, recursive: true });
  console.log('Retained ' + root);
}
