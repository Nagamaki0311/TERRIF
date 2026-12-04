/** Verify the production build using peak events saved by measure-phase31.ts. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }

const output = process.argv[2] ?? 'docs/evidence/gameplay-phase31/cartoon';
const duel = process.env.CARTOON_DUEL ?? '/tmp/p31-matrix-captures/commute-1-A-natural-duel';
const brawl = process.env.CARTOON_BRAWL ?? '/tmp/p31-matrix-captures/commute-2-A-natural-brawl';
const base = 'https://game.test/TERRIF/';
const saveKey = 'manin-densha.session.v3';
const runs = [
  { name: 'pc-ordinary-chain', kind: 'chain', width: 1440, height: 900, speed: 1 },
  { name: 'pc-duel', kind: 'duel', prefix: duel, width: 1440, height: 900, speed: 1 },
  { name: 'mobile-brawl', kind: 'brawl', prefix: brawl, width: 390, height: 844, speed: 4 },
  { name: 'mobile-reduced-brawl', kind: 'brawl', prefix: brawl, width: 390, height: 844, speed: 4, reduced: true, muted: true },
  { name: 'mobile-setting-reduced-brawl', kind: 'brawl', prefix: brawl, width: 390, height: 844, speed: 4, reducedSetting: true },
];

async function naturalChain() {
  const { createWorld, serializeWorld, tick } = await import('../src/sim.ts');
  const { createProfile, serializeProfile, startRun } = await import('../src/economy.ts');
  const state = createWorld('commute-1');
  const profile = createProfile();
  startRun(profile);
  const candidates = new Map();
  for (let step = 0; step < 1800; step++) {
    tick(state, .2);
    for (const event of state.incidents.slice(-18)) {
      if (event.time < state.time - .21 || event.status !== 'active') continue;
      if (event.type === 'complaint' && !candidates.has(event.id)) {
        candidates.set(event.id, { world: serializeWorld(state), time: state.time });
      }
      const parent = candidates.get(event.parentId);
      if (event.type !== 'avoid' || !parent || event.time - parent.time < .18 || event.time - parent.time > 4) continue;
      return {
        state: JSON.parse(parent.world),
        event: state.incidents.find(entry => entry.id === event.parentId),
        child: event,
        session: JSON.stringify({ version: 1, world: parent.world, profile: serializeProfile(profile) }),
      };
    }
    for (const [id, candidate] of candidates) if (state.time - candidate.time > 5) candidates.delete(id);
  }
  throw new Error('No ordinary complaint → avoidance edge in the first six minutes of the natural journey');
}

function loadCapture({ prefix, kind }) {
  const world = fs.readFileSync(prefix + '-world.json', 'utf8');
  const profile = fs.readFileSync(prefix + '-profile.json', 'utf8');
  const state = JSON.parse(world);
  const event = state.incidents.find(entry => entry.status === 'active' && entry.special?.kind === kind && entry.special.stage === 'peak');
  assert.ok(event, `No naturally recorded active ${kind} peak in ${prefix}`);
  assert.ok(event.parentId, 'The observed peak must have an actual cause');
  return { state, event, session: JSON.stringify({ version: 1, world, profile }) };
}

async function check(browser, run) {
  const { state, event, child, session } = run.kind === 'chain' ? await naturalChain() : loadCapture(run);
  const page = await browser.newPage({
    viewport: { width: run.width, height: run.height },
    deviceScaleFactor: run.width < 500 ? 2 : 1,
    isMobile: run.width < 500,
    hasTouch: run.width < 500,
    reducedMotion: run.reduced ? 'reduce' : 'no-preference',
  });
  const errors = [];
  const audioFiles = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.ok() && response.url().includes('/audio/cartoon-')) audioFiles.add(new URL(response.url()).pathname.split('/').pop());
  });
  try {
    await page.route(base + '**', async route => {
      const relative = new URL(route.request().url()).pathname.slice('/TERRIF/'.length) || 'index.html';
      const file = path.resolve('dist', relative);
      if (!file.startsWith(path.resolve('dist') + path.sep) || !fs.existsSync(file)) await route.fulfill({status: 404});
      else await route.fulfill({path: file});
    });
    await page.addInitScript(({ key, value, speed, muted }) => {
      localStorage.setItem(key, value);
      localStorage.setItem('manin-densha.speed', String(speed));
      localStorage.setItem('manin-densha.audio.v1', JSON.stringify({ muted, musicEnabled: false, volume: .72 }));
      const files = new WeakMap();
      const decoded = new WeakMap();
      const arrayBuffer = Response.prototype.arrayBuffer;
      Response.prototype.arrayBuffer = async function () {
        const buffer = await arrayBuffer.call(this);
        if (this.url.includes('/audio/')) files.set(buffer, new URL(this.url).pathname.split('/').pop());
        return buffer;
      };
      const decodeAudioData = AudioContext.prototype.decodeAudioData;
      AudioContext.prototype.decodeAudioData = function (buffer) {
        const name = files.get(buffer);
        return decodeAudioData.call(this, buffer).then(sample => {
          if (name) decoded.set(sample, name);
          if (name?.startsWith('cartoon-')) window.cartoonQaDecoded++;
          return sample;
        });
      };
      const starts = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const name = decoded.get(this.buffer);
        if (name?.startsWith('cartoon-')) starts.push({ name, time: performance.now() });
        return start.apply(this, args);
      };
      window.cartoonQaStarts = starts;
      window.cartoonQaDecoded = 0;
      const markColors = new Set(['#e68154','#f5c259','#d7bd93','#c5a880','#df7866','#a7b7bc']);
      const markPaints = {};
      const markFirst = {};
      const marksByFrame = new WeakMap();
      const drawImage = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
        if (this.canvas.id === 'train-scene' && image instanceof HTMLCanvasElement && image.width === 88 && image.height === 68) {
          let colors = marksByFrame.get(image);
          if (!colors) {
            colors = new Set();
            const rgba = image.getContext('2d').getImageData(0, 0, 88, 68).data;
            for (let offset = 0; offset < rgba.length; offset += 4) {
              if (rgba[offset + 3] !== 255) continue;
              const packed = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
              const color = '#' + packed.toString(16).padStart(6, '0');
              if (markColors.has(color)) colors.add(color);
            }
            marksByFrame.set(image, colors);
          }
          for (const color of colors) {
            markFirst[color] ??= performance.now();
            markPaints[color] = (markPaints[color] ?? 0) + 1;
          }
        }
        return drawImage.call(this, image, ...args);
      };
      window.cartoonQaMarks = markPaints;
      window.cartoonQaFirst = markFirst;
    }, { key: saveKey, value: session, speed: run.speed, muted: !!run.muted });
    await page.goto(base);
    await page.locator('#resume-run').waitFor({ state: 'visible' });
    // Load the audio bank on a real user gesture before observing the first beat.
    await page.locator('#menu-open').click();
    await page.waitForFunction(() => window.cartoonQaDecoded === 7);
    if (run.reducedSetting) {
      await page.locator('[data-panel="settings"]').click();
      await page.locator('#reduce-effects').check();
    }
    await page.locator('#menu-close').click();
    assert.equal(await page.locator('#speed-select').inputValue(), String(run.speed));
    await page.evaluate(() => {
      for (const key of Object.keys(window.cartoonQaMarks)) delete window.cartoonQaMarks[key];
      for (const key of Object.keys(window.cartoonQaFirst)) delete window.cartoonQaFirst[key];
      window.cartoonQaStarts.length = 0;
    });
    await page.locator('#resume-run').click();
    const skip = page.locator('#skip-cinematic');
    const reduced = run.reduced || run.reducedSetting;
    if (run.kind === 'chain') {
      await page.waitForFunction(() => window.cartoonQaMarks['#df7866'] > 0 && window.cartoonQaMarks['#a7b7bc'] > 0);
      const first = await page.evaluate(() => window.cartoonQaFirst);
      assert.ok(first['#a7b7bc'] > first['#df7866'], 'The linked avoidance mark follows the originating complaint');
      await page.screenshot({ path: path.join(output, run.name + '.png') });
      await page.locator('#pause-toggle').click();
      const actual = await page.evaluate(({key,id}) => {
        const save = JSON.parse(localStorage.getItem(key));
        return JSON.parse(save.world).incidents.find(entry => entry.id === id);
      }, {key:saveKey,id:child.id});
      assert.equal(actual?.parentId, event.id);
      assert.equal(actual?.type, 'avoid');
    } else {
      await page.locator(`#large-event.active[data-kind="${run.kind}"]`).waitFor({ state: 'visible' });
      if (reduced) assert.equal(await skip.isHidden(), true);
      else await skip.waitFor({ state: 'visible' });
      await page.waitForFunction(() => window.cartoonQaMarks['#e68154'] > 0);
      if (!reduced && !run.muted) await page.waitForFunction(() => window.cartoonQaStarts.some(beat => beat.name === 'cartoon-burst.wav'), null, { timeout: 3500 });
      if (run.kind === 'brawl' && !reduced) await page.waitForFunction(() => window.cartoonQaMarks['#d7bd93'] > 0);
      await page.screenshot({ path: path.join(output, run.name + '.png') });
      if (!reduced) {
        await skip.click();
        await skip.waitFor({ state: 'hidden' });
      }
    }
    const marks = await page.evaluate(() => window.cartoonQaMarks);
    if (reduced) assert.equal(marks['#d7bd93'] ?? 0, 0, 'Reduced motion must omit animated fight clouds');
    const starts = await page.evaluate(() => window.cartoonQaStarts);
    assert.equal(audioFiles.size, 7);
    if (reduced || run.muted) assert.deepEqual(starts, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(errors, []);
    return { ...run, prefix: undefined, seed: state.seed, time: state.time, count: state.passengers.length, id: event.id,
      parentId: event.parentId, contestants: event.special?.contestants, childId: child?.id, childType: child?.type, audioFiles: [...audioFiles].sort(), played: starts.map(e => e.name), marks, errors };
  } finally {
    await page.close();
  }
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium' });
  try {
    const results = [];
    for (const run of runs) results.push(await check(browser, run));
    const hashes = Object.fromEntries(['src/main.ts', 'src/scene.ts', 'src/audio.ts', 'src/cartoon.ts'].filter(file => fs.existsSync(file))
      .map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
    const evidence = { fixture: 'Natural active peaks captured by the Phase 3.1 measurement runner', hashes, results };
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify(evidence));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
