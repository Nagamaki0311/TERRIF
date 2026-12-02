// Browser smoke and frame measurements. Inputs are saves captured during a regular simulation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }

async function measureFrames(page) {
  return page.evaluate(async () => {
    const samples = [];
    let previous = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 160; i++) {
      const timestamp = await new Promise(requestAnimationFrame);
      if (i >= 10) samples.push(timestamp - previous);
      previous = timestamp;
    }
    samples.sort((a, b) => a - b);
    return { count: samples.length, medianMs: samples[Math.floor(samples.length / 2)], p95Ms: samples[Math.ceil(samples.length * .95) - 1], maxMs: samples.at(-1) };
  });
}

async function run() {
  const [crowdSave, majorSave, output] = process.argv.slice(2);
  if (!crowdSave || !majorSave || !output) throw Error('Usage: node scripts/verify-phase2-ui.cjs <crowd-save> <lv5-save> <output-dir>');
  const { restoreWorld, incidentLevel } = await import(path.resolve('src/sim.ts'));
  const crowd = fs.readFileSync(crowdSave, 'utf8');
  const major = fs.readFileSync(majorSave, 'utf8');
  const crowdWorld = restoreWorld(crowd), majorWorld = restoreWorld(major);
  assert.ok(crowdWorld && crowdWorld.passengers.length >= 85);
  assert.ok(majorWorld?.incidents.some(event => event.special?.kind === 'chaos' && event.status === 'active' && incidentLevel(event) === 5));
  fs.mkdirSync(output, { recursive: true });

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' });
  const results = [];
  try {
    for (const { name, width, height, reduced } of [
      {name:'pc', width:1440, height:900, reduced:false},
      {name:'mobile', width:390, height:844, reduced:false},
      {name:'mobile-reduced', width:390, height:844, reduced:true},
    ]) {
      const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:width < 500 ? 2 : 1,isMobile:width < 500,hasTouch:width < 500,reducedMotion:reduced ? 'reduce' : 'no-preference'});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://game.test/TERRIF/**', route => {
        const relative = new URL(route.request().url()).pathname.slice('/TERRIF/'.length) || 'index.html';
        const file = path.resolve('dist', relative);
        return fs.existsSync(file) ? route.fulfill({path:file}) : route.fulfill({status:404});
      });
      await page.addInitScript(() => {
        const saved = sessionStorage.getItem('qa-save-next-load');
        if (saved) {
          localStorage.setItem('manin-densha.sim.v1', saved);
          sessionStorage.removeItem('qa-save-next-load');
        }
      });
      await page.goto('https://game.test/TERRIF/');
      const load = async save => {
        await page.evaluate(raw => sessionStorage.setItem('qa-save-next-load', raw), save);
        await page.reload();
        await page.locator('#resume-run').click();
      };
      const rates = [];
      if (!reduced) {
        for (const speed of [1,4]) {
          await load(crowd);
          await page.locator('#speed-select').selectOption(String(speed));
          await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.endsWith('atlas.png')));
          const frames = await measureFrames(page);
          if (speed === 4) await page.screenshot({path:path.join(output, `${name}-crowd-4x.png`)});
          rates.push({speed, ...frames});
        }
      }
      await load(major);
      await page.locator('#speed-select').selectOption('1');
      const cutin = page.locator('#large-event.active[data-level="5"]');
      await cutin.waitFor({timeout:9000});
      assert.match(await cutin.innerText(), /車内カオス/);
      if (!reduced) await page.waitForTimeout(800);
      const rect = await cutin.boundingBox();
      assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1);
      if (reduced) assert.equal(await cutin.evaluate(el => getComputedStyle(el).animationName), 'none');
      await page.screenshot({path:path.join(output, `${name}-lv5.png`)});

      await page.locator('#pause-toggle').click();
      const clock = await page.locator('#clock').innerText();
      await page.waitForTimeout(250);
      assert.equal(await page.locator('#clock').innerText(), clock);
      await page.reload();
      await page.locator('#resume-run').waitFor();
      assert.equal(await page.locator('#clock').innerText(), clock);
      await page.locator('#resume-run').click();

      await page.locator('#menu-open').click();
      await page.locator('[data-panel="settings"]').click();
      await page.locator('#sound-enabled').uncheck();
      const muted = await page.evaluate(() => JSON.parse(localStorage.getItem('manin-densha.audio.v1')).muted);
      assert.equal(muted, true);
      await page.locator('[data-panel="record"]').click();
      for (const text of ['得点内訳','特殊','介入関連','Lv.5']) assert.match(await page.locator('#outcome').innerText(), new RegExp(text.replace('.', '\\.')));
      if (name === 'mobile') await page.screenshot({path:path.join(output, 'mobile-record.png')});
      await page.locator('[data-record-id]').filter({hasText:'車内カオス'}).last().locator('[data-event-focus]').click();
      assert.equal(await page.locator('#menu-dialog').isVisible(), false);

      await page.locator('#menu-open').click();
      await page.locator('[data-panel="people"]').click();
      await page.locator('#passenger-list').selectOption({index:0});
      await page.locator('#show-passenger').click();
      for (const tool of ['guide','spark','draft','attention']) assert.equal(await page.locator(`#tool-${tool}`).isVisible(), true);
      const input = width < 500 ? 'tap' : 'click';
      await page.locator('#tool-attention')[input]();
      await page.locator('#apply-selected')[input]();
      assert.match(await page.locator('#notice').innerText(), /気づ|余裕|様子|視線|注目|きっかけ|反応/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 0, `viewport overflow: ${overflow}`);
      assert.deepEqual(errors, []);
      results.push({name, width, height, reduced, rates, muted, pauseReload:true, eventFocus:true, attention:true, overflow, errors});
      await page.close();
    }
  } finally { await browser.close(); }
  const hash = contents => createHash('sha256').update(contents).digest('hex');
  const evidence = { simSha256:hash(fs.readFileSync('src/sim.ts')), rendererSha256:hash(fs.readFileSync('src/scene.ts')), crowd:{seed:crowdWorld.seed,time:crowdWorld.time,passengers:crowdWorld.passengers.length,sha256:hash(crowd)}, major:{seed:majorWorld.seed,time:majorWorld.time,passengers:majorWorld.passengers.length,sha256:hash(major)}, results };
  fs.writeFileSync(path.join(output, 'ui-verification.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
