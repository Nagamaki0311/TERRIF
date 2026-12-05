import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';

const [fixturePath, brawlPath, output = 'docs/evidence/phase32/scene.json'] = process.argv.slice(2);
assert.ok(fixturePath && brawlPath, 'Usage: node scripts/measure-scene-phase32.mjs <duel-world.json> <brawl-world.json> [report]');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright'));
}
const root = process.cwd();
const work = mkdtempSync(join(tmpdir(), 'terrif-scene-'));
const baseline = execFileSync('git', ['rev-parse', 'e98eeb7'], { encoding: 'utf8' }).trim();
const inputs = {
  duel: readFileSync(fixturePath, 'utf8'),
  brawl: readFileSync(brawlPath, 'utf8'),
};
const hash = data => createHash('sha256').update(data).digest('hex');
const bundles = {};
let browser;
try {
  const source = join(work, 'source');
  mkdirSync(join(source, 'src'), { recursive: true });
  for (const file of readdirSync('src').filter(file => file.endsWith('.ts'))) {
    let data;
    try { data = execFileSync('git', ['show', baseline + ':src/' + file], { stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { continue; }
    writeFileSync(join(source, 'src', file), data);
  }
  for (const [variant, dir] of [['baseline', source], ['candidate', root]]) {
    const outDir = join(work, variant);
    await build({
      root: dir, configFile: false, publicDir: false, logLevel: 'silent',
      build: { outDir, minify: false, lib: { entry: join(dir, 'src/scene.ts'), formats: ['es'], fileName: () => 'scene.js' } },
    });
    bundles[variant] = join(outDir, 'scene.js');
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  const report = {
    baseline, sourceHashes: Object.fromEntries(['src/scene.ts', 'src/character-rig.ts'].map(file => [file, hash(readFileSync(file))])),
    fixtureHashes: Object.fromEntries(Object.entries(inputs).map(([name, data]) => [name, hash(data)])),
    browser: browser.version(), timings: [], pixels: [],
    method: 'Isolated TrainScene bundle, same recorded world and atlas. Measured on 2 and 4× for 100 frames after 25 warmup frames. Pixel comparison fixes the clock for the same animation phases and uses the actual raster path. No simulation ticks. JS heap is a sampled estimate and excludes native canvas storage.',
  };
  async function withScene(variant, viewport, kind, measure) {
    const phone = viewport === 'mobile';
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1,
      isMobile: phone,
    });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    try {
      await page.route('https://bench.test/**', route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/') return route.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}canvas{width:100vw;height:100dvh;display:block}</style><canvas></canvas>',
        });
        if (pathname === '/scene.js') return route.fulfill({ path: bundles[variant], contentType: 'text/javascript' });
        if (pathname.startsWith('/art/')) return route.fulfill({ path: join(root, 'public', pathname) });
        return route.abort();
      });
      await page.goto('https://bench.test/');
      await page.evaluate(async raw => {
        const { TrainScene } = await import('/scene.js');
        const world = JSON.parse(raw);
        world.paused = false;
        const scene = new TrainScene(document.querySelector('canvas'), { onSelect() {}, onPoint() {} });
        if (!await scene.loadAtlas('/art/passengers/atlas.json')) throw Error('Cannot load atlas');
        window.world = world;
        window.scene = scene;
      }, inputs[kind]);
      const result = await page.evaluate(measure);
      assert.deepEqual(errors, []);
      return { variant, viewport, kind, ...result };
    } finally { await page.close(); }
  }
  for (const kind of ['duel', 'brawl']) for (const viewport of ['pc', 'mobile']) {
    const pair = [];
    for (const variant of ['baseline', 'candidate']) {
      pair.push(await withScene(variant, viewport, kind, async () => {
        const now = performance.now.bind(performance);
        let time = 1000;
        Object.defineProperty(performance, 'now', { configurable: true, value: () => time });
        const frames = [];
        const ctx = document.querySelector('canvas').getContext('2d');
        const before = JSON.stringify(world);
        try {
          for (let i = 0; i < 42; i++) {
            time += 16.6666666667;
            if (i === 20) scene.zoomBy(1.4);
            if (i === 30) scene.focus({ x: 1.42, z: .23 }, false);
            scene.render(world, null, null, i < 14 ? 1 : i < 28 ? 2 : 4);
            if ([0, 2, 9, 17, 23, 29, 35, 41].includes(i)) {
              const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
              const digest = await crypto.subtle.digest('SHA-256', img.data);
              frames.push({ frame: i, hash: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') });
            }
          }
        } finally { Object.defineProperty(performance, 'now', { configurable: true, value: now }); }
        if (JSON.stringify(world) !== before) throw Error('Render mutated world');
        return { riders: world.passengers.length, frames };
      }));
    }
    assert.deepEqual(pair[0].frames, pair[1].frames, kind + ' ' + viewport + ' pixel regression');
    report.pixels.push(...pair);
    console.log(JSON.stringify({ kind, viewport, exactFrames: pair[0].frames.length, riders: pair[0].riders }));
  }
  for (const viewport of ['pc', 'mobile']) for (const variant of (viewport === 'pc' ? ['baseline', 'candidate'] : ['candidate', 'baseline'])) {
    const row = await withScene(variant, viewport, 'duel', async () => {
      const observations = [];
      const timer = new PerformanceObserver(list => observations.push(...list.getEntries().map(entry => entry.duration)));
      timer.observe({ entryTypes: ['longtask'] });
      const samples = [];
      for (const speed of [2, 4]) {
        const calls = [], intervals = [];
        let peakHeap = 0;
        let startHeap;
        await new Promise(done => {
          let count = 0, last = 0;
          function next(time) {
            const start = performance.now();
            scene.render(world, null, null, speed);
            const end = performance.now();
            const heap = performance.memory?.usedJSHeapSize ?? 0;
            startHeap ??= heap;
            peakHeap = Math.max(peakHeap, heap);
            if (count >= 25) {
              calls.push(end - start);
              intervals.push(time - last);
            }
            last = time;
            if (++count < 125) requestAnimationFrame(next);
            else setTimeout(done, 0);
          }
          requestAnimationFrame(next);
        });
        const summarize = values => {
          values.sort((a, b) => a - b);
          return { median: values[49], p95: values[94], p99: values[98], max: values.at(-1) };
        };
        samples.push({ speed, callMs: summarize(calls), rafMs: summarize(intervals), startHeap, peakHeap, longTasksMs: observations.splice(0) });
      }
      timer.disconnect();
      return { riders: world.passengers.length, samples };
    });
    report.timings.push(row);
    console.log(JSON.stringify(row));
  }
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser?.close();
  rmSync(work, { recursive: true, force: true });
}
