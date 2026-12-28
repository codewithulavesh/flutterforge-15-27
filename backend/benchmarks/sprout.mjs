// Independent acceptance checks for the Sprout case. No engine credentials reach Chrome.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const [, , url, dir] = process.argv;
const origin = new URL(url);
assert(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname) && !origin.username && !origin.password
  && /^\/preview\/[a-f0-9]{32}\/$/.test(origin.pathname), 'Expected a local FlutterForge preview URL');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({channel: 'chrome', headless: true});
const report = { passed: false, views: [] };

function inspect(buffer, viewport) {
  const {data, width, height} = PNG.sync.read(buffer);
  assert.equal(width, viewport.width);
  assert.equal(height, viewport.height);
  const histogram = new Map();
  for (let i = 0; i < data.length; i += 16) {
    const color = (data[i] >> 4) * 256 + (data[i+1] >> 4) * 16 + (data[i+2] >> 4);
    histogram.set(color, (histogram.get(color) || 0) + 1);
  }
  const foreground = 1 - Math.max(...histogram.values()) * 4 / (width * height);
  assert(foreground > .01 && histogram.size > 8, 'Blank or nearly uniform frame');
  return { foreground, colors: histogram.size };
}

try {
  for (const [name,width,height] of [['desktop',1440,900], ['mobile',390,844]]) {
    const viewport = {width,height};
    const page = await browser.newPage({viewport, serviceWorkers:'block'});
    const errors = [];
    const view = {name, viewport, errors, checks:[]};
    report.views.push(view);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error' || /overflowed by|exception caught by/i.test(msg.text())) errors.push(msg.text());
    });
    await page.route('**/*', route => {
      const target = new URL(route.request().url());
      return target.origin === origin.origin ? route.continue() : route.abort();
    });
    try {
      const response = await page.goto(url, {waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200);
      const placeholder = page.locator('flt-semantics-placeholder');
      await placeholder.waitFor({state:'attached',timeout:20000});
      await placeholder.evaluate(node => node.click());
      const snapshot = () => page.locator('body').ariaSnapshot();
      const waitFor = async regex => {
        for (let i=0;i<60;i++) {
          if (regex.test(await snapshot())) return;
          await page.waitForTimeout(150);
        }
        throw Error('Missing '+regex+' in '+await snapshot());
      };
      const capture = async state => {
        await page.waitForTimeout(650);
        const frame = await page.screenshot({path:dir+'/'+name+'-'+state+'.png'});
        view[state] = {...inspect(frame,viewport), semantics:await snapshot()};
        return frame;
      };
      const zero = /\b0\s*\/\s*2000\s*ml/i;
      await waitFor(zero);
      const before = await capture('initial');
      view.checks.push('empty');
      const tap = async label => {
        const button = page.getByRole('button',{name:label}).first();
        await button.waitFor({timeout:5000});
        const box = await button.boundingBox();
        assert(box && box.x >= 0 && box.y >= 0 && box.x+box.width <= width+1 && box.y+box.height <= height+1,
          'Control outside viewport: '+label);
        await page.mouse.click(box.x+box.width/2, box.y+box.height/2);
      };
      await tap(/add\s*250\s*ml/i);
      await waitFor(/\b250\s*\/\s*2000\s*ml/i);
      const added = await capture('added');
      assert(!before.equals(added));
      // Count entries separately from the progress readout and action button.
      const logEntry = /(?:^|[+ "'\n])250\s*ml(?=["'\s]|$)/i;
      const entryVisible = text => logEntry.test(text.replace(/add\s*250\s*ml/ig, ''));
      assert(!entryVisible(view.initial.semantics), 'Log should start empty');
      assert(entryVisible(view.added.semantics), 'Missing 250 ml log entry');
      view.checks.push('added');
      await tap(/undo/i);
      await waitFor(zero);
      await capture('restored');
      assert(!entryVisible(view.restored.semantics), 'Log did not clear');
      view.checks.push('undo');
      assert.deepEqual(errors,[]);
    } catch (e) {
      view.failure = e.message;
      await page.screenshot({path:dir+'/'+name+'-failure.png'}).catch(()=>{});
      console.error(name,e.message.slice(0,800),errors.slice(0,2));
    } finally { await page.close(); }
  }
  report.passed = report.views.every(v => !v.failure && !v.errors.length && v.checks.length === 3);
  if (!report.passed) process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(dir+'/browser.json',JSON.stringify(report,null,2));
}
