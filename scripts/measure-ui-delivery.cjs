/** Compare paused HUD mutations, persistence and the initial asset set on identical saves. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }

const [, , dist, capture, report] = process.argv;
const key = 'manin-densha.session.v3';
const base = 'https://game.test/TERRIF/';

function treeBytes(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const file = path.join(dir, entry.name);
    return sum + (entry.isDirectory() ? treeBytes(file) : fs.statSync(file).size);
  }, 0);
}

async function sample() {
  const initial = JSON.stringify({
    version: 1,
    world: fs.readFileSync(capture + '-world.json', 'utf8'),
    profile: fs.readFileSync(capture + '-profile.json', 'utf8'),
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errors = [], assets = new Map();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ key, initial }) => {
      localStorage.setItem(key, initial);
      const storageWrites = { count: 0, ms: 0 };
      window.perfStorage = storageWrites;
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(name, value) {
        const start = performance.now();
        try { return set.call(this, name, value); }
        finally { if (name === key) { storageWrites.count++; storageWrites.ms += performance.now() - start; } }
      };
    }, { key, initial });
    const prefix = path.resolve(dist);
    await page.route(base + '**', route => {
      const relative = new URL(route.request().url()).pathname.slice('/TERRIF/'.length) || 'index.html';
      const file = path.resolve(prefix, relative);
      if (!file.startsWith(prefix + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      assets.set(relative, fs.statSync(file).size);
      return route.fulfill({ path: file });
    });
    await page.goto(base);
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/atlas.png')));
    await page.locator('#resume-run').waitFor({ state: 'visible' });
    const metrics = await page.evaluate(async key => {
      const model = JSON.parse(JSON.parse(localStorage.getItem(key)).world);
      const mutations = { count: 0, childList: 0, attributes: 0, characterData: 0 };
      const observer = new MutationObserver(records => {
        mutations.count += records.length;
        for (const record of records) mutations[record.type]++;
      });
      // Exclude dynamic canvas internals and observe only the static HUD fields.
      const ids = ['clock', 'route', 'phase', 'condition', 'pause-toggle', 'wallet', 'modal-wallet',
        'open-bag', 'tool-hint', 'cancel-tool', 'apply-selected', 'passenger-card', 'incident-feed'];
      for (const id of ids) observer.observe(document.getElementById(id), {
        subtree: true, attributes: true, childList: true, characterData: true,
      });
      const start = performance.now();
      await new Promise(resolve => setTimeout(resolve, 1200));
      const hudSampleMs = performance.now() - start;
      observer.disconnect();
      // pagehide uses the real save path, allowing rapid identical operations without a 30s wait.
      const writes = window.perfStorage;
      const save = () => window.dispatchEvent(new Event('pagehide'));
      save();
      const original = localStorage.getItem(key);
      const beforeCount = writes.count, beforeMs = writes.ms;
      const started = performance.now();
      for (let i = 0; i < 15; i++) save();
      const identical = { count: writes.count - beforeCount, storageMs: writes.ms - beforeMs, wallMs: performance.now() - started };
      const retained = localStorage.getItem(key) === original;
      localStorage.removeItem(key);
      save();
      const recreated = localStorage.getItem(key) === original;
      return { riders: model.passengers.length, mutations, hudSampleMs, identical, retained, recreated };
    }, key);
    assert.deepEqual(errors, []);
    assert.ok(metrics.retained && metrics.recreated, 'Identical saves must persist and repair a missing key');
    return { ...metrics, initialBytes: [...assets.values()].reduce((sum, bytes) => sum + bytes, 0),
      deployedBytes: treeBytes(prefix), assets: Object.fromEntries(assets), errors };
  } finally { await browser.close(); }
}
sample().then(result => {
  const json = JSON.stringify(result, null, 2) + '\n';
  if (report) fs.writeFileSync(report, json);
  process.stdout.write(json);
}).catch(error => { console.error(error); process.exitCode = 1; });
