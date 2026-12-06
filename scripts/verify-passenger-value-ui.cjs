/** Verify user-visible value, preview, rewards and cut-ins against a built dist/. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }

const base = 'https://game.test/TERRIF/';
const distRoot = path.resolve(process.env.VALUE_DIST ?? 'dist');
const saveKey = 'manin-densha.session.v3';
const speedKey = 'manin-densha.speed';
const output = process.argv[2] ?? 'docs/evidence/gameplay-passenger-value/ui';
const terminal = process.env.VALUE_TERMINAL ?? '/tmp/p31-terminal-runtime-start.json';
const duel = process.env.VALUE_DUEL ?? '/tmp/p31-matrix-captures/commute-1-A-natural-duel-world.json';
const brawl = process.env.VALUE_BRAWL ?? '/tmp/p31-matrix-captures/commute-2-A-natural-brawl-world.json';
const types = [
  {name:'pc', width:1440,height:900},
  {name:'mobile', width:390,height:844},
  {name:'mobile-reduced', width:390,height:844,reduced:true},
];
let model, economy;
async function fixture(file) {
  const world = model.restoreWorld(fs.readFileSync(file,'utf8'));
  assert.ok(world, `Journey must restore from ${file}`);
  const profile = economy.createProfile();
  economy.startRun(profile,model.journeyScore(world).score);
  return { world, session: JSON.stringify({version:1,world:model.serializeWorld(world),profile:economy.serializeProfile(profile)}) };
}
async function createPage(browser, mode, session, speed, setting) {
  const {width,height,reduced} = mode;
  const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:width<500?2:1,
    isMobile:width<500,hasTouch:width<500,reducedMotion:reduced?'reduce':'no-preference'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(base+'**', route => {
    const relative = new URL(route.request().url()).pathname.slice('/TERRIF/'.length) || 'index.html';
    const asset=path.resolve(distRoot,relative);
    return asset.startsWith(distRoot+path.sep) && fs.existsSync(asset) ? route.fulfill({path:asset}) : route.fulfill({status:404});
  });
  await page.addInitScript(({key,raw,speedKey,speed,setting}) => {
    if (sessionStorage.getItem('value-fixture-initialized')) return;
    if (raw) localStorage.setItem(key,raw);
    if (speed) localStorage.setItem(speedKey,String(speed));
    if (setting) localStorage.setItem('manin-densha.reduced-effects','on');
    localStorage.setItem('manin-densha.audio.v1',JSON.stringify({muted:true,musicEnabled:false,volume:.72}));
    sessionStorage.setItem('value-fixture-initialized','1');
  },{key:saveKey,raw:session,speedKey,speed,setting});
  await page.goto(base);
  return {page,errors};
}
async function readSave(page) {
  return page.evaluate(key => {
    const top=JSON.parse(localStorage.getItem(key));
    return {world:JSON.parse(top.world),profile:JSON.parse(top.profile)};
  },saveKey);
}
async function checkViewport(page, errors) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
  assert.deepEqual(errors,[]);
}
async function checkTraining(browser) {
  const {page,errors}=await createPage(browser,types[1]);
  try {
    assert.equal(await page.locator('#speed-select').inputValue(),'2');
    await page.locator('#speed-select').selectOption('1');
    await page.locator('#open-training').click();
    await page.locator('#training-profile .passenger-value').waitFor();
    assert.match(await page.locator('#training-profile').innerText(),/基本|育成|活動/);
    const firstButton=page.locator('[data-train="influence"]');
    assert.equal(await firstButton.count(),1);
    await firstButton.click();
    const saved=await readSave(page);
    assert.equal(saved.profile.roster.length,1);
    assert.equal(saved.profile.roster[0].training.level,2);
    assert.match(await page.locator('#training-profile .passenger-value').innerText(),/降車見込 \+[2-9]\d* CP/);
    await page.locator('#large-event[data-kind="awakening"].active').waitFor({state:'visible'});
    await page.locator('[data-panel="prepare"]').click();
    assert.match(await page.locator('#formation-list').innerText(),/価値 .*降車見込/);
    await page.screenshot({path:path.join(output,'mobile-formation-value.png')});
    await page.reload();
    assert.equal(await page.locator('#speed-select').inputValue(),'1');
    await checkViewport(page,errors);
    return {defaultSpeed:2,savedSpeed:1,detail:true,trained:true,formation:true,errors};
  } finally { await page.close(); }
}
async function checkTrainingDiscount(browser, mode, boarded) {
  const world = model.createWorld('training-discount');
  const passenger = world.passengers[0];
  const profile = economy.createProfile();
  const trained = economy.trainPassenger(profile, {kind:passenger.kind,age:passenger.age,appearance:passenger.appearance}, 'influence');
  assert.equal(trained.ok, true);
  const riderId = trained.value.id;
  if (boarded) {
    passenger.profileId = riderId;
    passenger.training = trained.value.training;
  }
  profile.inventory.manual = 1;
  profile.cp = 154;
  economy.startRun(profile);
  const session = JSON.stringify({version:1,world:model.serializeWorld(world),profile:economy.serializeProfile(profile)});
  const {page,errors} = await createPage(browser,mode,session);
  try {
    const enter = async () => {
      if (boarded) {
        await page.locator('#open-training').click();
        await page.locator('#passenger-list').selectOption(passenger.id);
      } else {
        await page.locator('#menu-open').click();
        await page.locator('[data-panel="prepare"]').click();
        await page.locator(`[data-roster-rider="${riderId}"]`).click();
      }
    };
    await enter();
    const train = page.locator('[data-train="influence"]');
    assert.equal(await train.innerText(), '220 CP');
    assert.equal(await train.isDisabled(), true);
    assert.match(await page.locator('#training-list').innerText(), /あと 66 CP/);
    await page.locator('[data-training-aid="manual"]').click();
    assert.equal(await train.innerText(), '154 CP');
    assert.equal(await train.isEnabled(), true);
    await page.reload();
    await enter();
    assert.equal(await train.isEnabled(), true);
    await train.click();
    const {profile:saved} = await readSave(page);
    assert.equal(saved.cp,0);
    assert.equal(saved.roster[0].training.level,3);
    assert.equal(saved.roster[0].discount,false);
    assert.equal(saved.run.trainingCP,154);
    assert.equal(await train.isDisabled(),true);
    await checkViewport(page,errors);
    return {mode:mode.name,boarded,exactDiscount:true,reloaded:true,errors};
  } finally { await page.close(); }
}
async function checkEvent(browser, file, type, mode, speed, setting=false) {
  const capture=await fixture(file);
  const {page,errors}=await createPage(browser,mode,capture.session,speed,setting);
  try {
    assert.equal(await page.locator('#speed-select').inputValue(),String(speed));
    await page.locator('#resume-run').click();
    const cutin=page.locator(`#large-event[data-kind="${type}"]`);
    const major=!mode.reduced&&!setting;
    // Keep the event node as the observation target after the brief animation.
    // Renderer scheduling can elapse the active class between browser round trips.
    await cutin.waitFor({state:'attached'});
    const observed = await cutin.evaluate(el => ({
      major: el.classList.contains('event-spectacle'),
      portraits: el.querySelectorAll('canvas').length,
      versus: el.querySelectorAll('.event-versus').length,
      width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
    }));
    assert.equal(observed.major,major);
    assert.equal(observed.portraits,type==='duel'?2:3);
    assert.equal(observed.versus,type==='duel'?1:0);
    if (major) assert.ok(observed.width>=mode.width-1&&observed.height>=mode.height-1);
    await page.screenshot({path:path.join(output,`${mode.name}${setting?'-setting':''}-${type}.png`),timeout:5000});
    if (major) {
      const skip=page.locator('#skip-cinematic');
      await skip.click();
      await cutin.waitFor({state:'hidden'});
      assert.equal(await page.locator('#speed-select').inputValue(),String(speed));
    }
    await checkViewport(page,errors);
    return {mode:mode.name,setting,type,speed,major,skip:major,seed:capture.world.seed,errors};
  } finally { await page.close(); }
}
async function checkDeparture(browser) {
  const capture=await fixture(terminal);
  const {page,errors}=await createPage(browser,types[0],capture.session,4);
  try {
    await page.locator('#resume-run').click();
    const notice=page.locator('#departure-notice');
    await notice.waitFor({state:'visible'});
    assert.match(await notice.innerText(),/降車報酬 \+\d+ CP/);
    await page.waitForFunction(() => Number(document.querySelector('#departure-notice span')?.textContent?.match(/^\d+/)?.[0]) > 1);
    await page.screenshot({path:path.join(output,'pc-departure-batch.png')});
    await page.locator('#menu-dialog').waitFor({state:'visible',timeout:24000});
    await page.locator('[data-panel="record"]').click();
    const saved=await readSave(page);
    assert.equal(saved.world.passengers.length,0);
    assert.equal(saved.profile.run.settled,true);
    assert.equal(saved.profile.run.departureIds.length,capture.world.passengers.length);
    assert.equal(saved.profile.run.departureCP,saved.world.departureRewards.reduce((sum,entry)=>sum+entry.reward,0));
    assert.match(await page.locator('#outcome').innerText(),/即時獲得CP[\s\S]*降車報酬CP/);
    for (let i=0;i<2;i++) {
      await page.reload();
      await page.locator('#resume-run').click();
      const replay=await readSave(page);
      assert.equal(replay.profile.cp,saved.profile.cp);
      assert.equal(replay.profile.run.departureCP,saved.profile.run.departureCP);
      assert.deepEqual(replay.profile.run.departureIds,saved.profile.run.departureIds);
      assert.equal(await page.locator('#departure-notice').isVisible(),false);
    }
    await checkViewport(page,errors);
    return {seed:capture.world.seed,individuals:saved.profile.run.departureIds.length,
      departureCP:saved.profile.run.departureCP,aggregate:true,exactAfterTwoReloads:true,errors};
  } finally { await page.close(); }
}
async function checkPerformance(browser) {
  const input = process.env.VALUE_CROWD ?? '/tmp/terrif-value-final-captures/commute-1-A-natural-duel-world.json';
  const capture = await fixture(input);
  assert.ok(capture.world.passengers.length >= 85);
  const rows = [];
  for (const mode of types.slice(0, 2)) {
    for (const speed of [2, 4]) {
      const {page,errors} = await createPage(browser,mode,capture.session,speed);
      try {
        await page.locator('#resume-run').click();
        const skip = page.locator('#skip-cinematic');
        if (await skip.isVisible()) await skip.click();
        const timing = await page.evaluate(async () => {
          const frames = [];
          let heapPeak = 0;
          const longTasks = [];
          const observer = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(entry => entry.duration)));
          if (PerformanceObserver.supportedEntryTypes.includes('longtask')) observer.observe({type:'longtask'});
          let last = await new Promise(resolve => requestAnimationFrame(resolve));
          for (let i = 0; i < 100; i++) {
            const current = await new Promise(resolve => requestAnimationFrame(resolve));
            frames.push(current - last);
            last = current;
            heapPeak = Math.max(heapPeak, performance.memory?.usedJSHeapSize ?? 0);
          }
          observer.disconnect();
          const start = performance.now();
          document.querySelector('#pause-toggle').click();
          const pauseHandlerMs = performance.now() - start;
          return { frames:frames.sort((a,b) => a-b), heapPeak, longTasks, pauseHandlerMs };
        });
        const frameIntervals = timing.frames;
        await checkViewport(page,errors);
        const saved = await readSave(page);
        rows.push({ mode:mode.name, width:mode.width, speed, loadedRiders:capture.world.passengers.length,
          savedRiders:saved.world.passengers.length, frameCount:frameIntervals.length,
          medianMs:frameIntervals[50], p95Ms:frameIntervals[94], p99Ms:frameIntervals[98], maxMs:frameIntervals.at(-1),
          sampledPeakHeapBytes:timing.heapPeak || null, longTasks:timing.longTasks, pauseHandlerMs:timing.pauseHandlerMs, errors });
      } finally { await page.close(); }
    }
  }
  return { input, seed:capture.world.seed, simulationSeconds:capture.world.time, rows };
}

(async()=>{
  model=await import('../src/sim.ts');
  economy=await import('../src/economy.ts');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  try {
    if (process.env.VALUE_PERF_ONLY === '1') {
      const performance = await checkPerformance(browser);
      fs.writeFileSync(path.join(output,'performance.json'),JSON.stringify(performance,null,2)+'\n');
      console.log(JSON.stringify(performance));
      return;
    }
    const results={
      training:await checkTraining(browser),
      discount:[await checkTrainingDiscount(browser,types[0],true),await checkTrainingDiscount(browser,types[1],false)],
      cutins:[
        await checkEvent(browser,duel,'duel',types[0],2),
        await checkEvent(browser,brawl,'brawl',types[1],4),
        await checkEvent(browser,brawl,'brawl',types[2],4),
        await checkEvent(browser,brawl,'brawl',types[1],4,true),
      ],
      departure:await checkDeparture(browser),
    };
    results.hashes=Object.fromEntries(['src/main.ts','src/style.css','src/scene.ts','src/sim.ts','src/economy.ts'].map(file=>
      [file,createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
    fs.writeFileSync(path.join(output,'verification.json'),JSON.stringify(results,null,2)+'\n');
    console.log(JSON.stringify(results));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
