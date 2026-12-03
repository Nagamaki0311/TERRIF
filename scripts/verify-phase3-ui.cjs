const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }
const output = process.argv[2] ?? '/tmp/terrif-phase3-ui';
const base = 'https://game.test/TERRIF/';
const sessionKey = 'manin-densha.session.v3';
const configurations = [
  { name: 'pc', width: 1440, height: 900, reduced: false },
  { name: 'mobile', width: 390, height: 844, reduced: false },
  { name: 'mobile-reduced', width: 390, height: 844, reduced: true },
];
async function fixturePage(browser, config, init) {
  const {width,height,reduced} = config;
  const page = await browser.newPage({viewport:{width,height}, isMobile:width<500, hasTouch:width<500, reducedMotion: reduced ? 'reduce' : 'no-preference'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(base + '**', route => {
    const relative = new URL(route.request().url()).pathname.slice('/TERRIF/'.length) || 'index.html';
    const asset = path.resolve('dist',relative);
    return fs.existsSync(asset) ? route.fulfill({path:asset}) : route.fulfill({status:404});
  });
  if (init) await page.addInitScript(({key,value}) => {
    if (!sessionStorage.getItem('qa-fixture-loaded')) {
      localStorage.setItem(key,value);
      sessionStorage.setItem('qa-fixture-loaded','1');
    }
  }, init);
  return {page,errors};
}
async function readSave(page) {
  return page.evaluate(key => {
    const stored = JSON.parse(localStorage.getItem(key));
    return {profile: JSON.parse(stored.profile), world: JSON.parse(stored.world)};
  }, sessionKey);
}
async function verify(browser, config) {
  const {name,width,height,reduced} = config;
  const {page,errors} = await fixturePage(browser,config);
  const saved = () => readSave(page);
  await page.goto(base);
  await page.locator('#wallet').waitFor();
  assert.match(await page.locator('#wallet').innerText(), /400 CP/);
  assert.equal(await page.locator('[data-tool]').count(),0);
  await page.locator('#open-shop').click();
  assert.ok(await page.locator('[data-buy="hold"]').isDisabled());
  await page.screenshot({path:path.join(output,name+'-shop.png')});
  await page.locator('[data-buy="marker"]').click();
  let snapshot = await saved();
  assert.equal(snapshot.profile.inventory.marker,1);
  assert.equal(snapshot.profile.run.itemCP,100);
  assert.equal(snapshot.profile.cp,snapshot.profile.run.openingCP + snapshot.profile.run.earnedCP - 100);
  await page.locator('[data-panel="bag"]').click();
  await page.locator('[data-equip="marker"]').click();
  assert.equal(await page.locator('#menu-dialog').isVisible(),false);
  await page.locator('#cancel-tool').click();
  assert.equal((await saved()).profile.inventory.marker,1);
  await page.locator('#open-bag').click();
  await page.locator('[data-equip="marker"]').click();
  await page.locator('#apply-selected').click();
  snapshot = await saved();
  assert.equal(snapshot.profile.inventory.marker,0);
  assert.equal(snapshot.profile.run.used.marker,1);
  assert.equal(snapshot.world.items.filter(item=>item.kind==='marker').length,1);
  await page.screenshot({path:path.join(output,name+'-carriage.png')});
  await page.locator('#open-bag').click();
  await page.locator('[data-recover]').click();
  snapshot = await saved();
  assert.equal(snapshot.profile.inventory.marker,1);
  assert.equal(snapshot.world.items.filter(item=>item.kind==='marker').length,0);
  await page.locator('[data-panel="people"]').click();
  await page.locator('[data-train="influence"]').click();
  snapshot = await saved();
  assert.equal(snapshot.profile.roster.length,1);
  assert.equal(snapshot.profile.roster[0].training.level,2);
  assert.equal(snapshot.profile.roster[0].training.traits.influence,1);
  assert.equal(snapshot.profile.run.trainingCP,100);
  assert.ok(snapshot.world.passengers.some(person=>person.profileId===snapshot.profile.roster[0].id));
  await page.screenshot({path:path.join(output,name+'-training.png')});
  await page.locator('[data-panel="record"]').click();
  for (const label of ['獲得CP','育成支出','購入支出','決闘','乱闘']) assert.match(await page.locator('#outcome').innerText(),new RegExp(label));
  await page.locator('[data-panel="settings"]').click();
  await page.locator('#sound-enabled').uncheck();
  await page.locator('#cinematic-enabled').uncheck();
  await page.locator('#menu-close').click();
  await page.locator('#pause-toggle').click();
  const clock = await page.locator('#clock').innerText();
  await page.reload();
  await page.locator('#resume-run').waitFor();
  assert.equal(await page.locator('#clock').innerText(),clock);
  const reopened = await saved();
  assert.deepEqual(reopened.profile.inventory,snapshot.profile.inventory);
  assert.deepEqual(reopened.profile.roster,snapshot.profile.roster);
  await page.locator('#resume-run').click();
  assert.equal(await page.locator('#pause-toggle').innerText(),'停止');
  assert.equal(await page.evaluate(() => localStorage.getItem('manin-densha.cinematic')),'off');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth-innerWidth);
  assert.ok(overflow<=0);
  if (name !== 'pc') {
    await page.setViewportSize({width:height,height:width});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
  }
  assert.deepEqual(errors,[]);
  await page.close();
  return {name, width, height, reduced, training:true, validPlacement:true, cancelPreservesStock:true, recovery:true,
    pairedSave:true, resume:true, cameraSetting:true, overflow, errors};
}
async function verifyLedger(browser) {
  const legacyKey = 'manin-densha.sim.v1';
  const legacy = fs.readFileSync('docs/evidence/gameplay-phase2/crowd-save.json','utf8');
  const {page,errors} = await fixturePage(browser,configurations[1],{key:legacyKey,value:legacy});
  await page.goto(base);
  await page.locator('#resume-run').waitFor({state:'visible'});
  assert.match(await page.locator('#wallet').innerText(), /400 CP/);
  await page.locator('#open-shop').click();
  await page.locator('[data-buy="topic"]').click();
  const migrated = await readSave(page);
  assert.equal(migrated.world.seed,JSON.parse(legacy).seed);
  assert.equal(migrated.world.time,JSON.parse(legacy).time);
  assert.equal(migrated.profile.run.earnedCP,0);
  assert.ok(migrated.profile.run.score>0);
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),legacyKey),legacy);
  await page.locator('[data-buy="marker"]').click();
  await page.locator('#menu-close').click();
  await page.locator('#resume-run').click();
  await page.locator('#open-training').click();
  const paused = await readSave(page);
  const target = paused.world.passengers.find(p => p.intent!=='exit' && p.activity!=='sleep' && p.sociability>=.2 && p.stress<=85 && (paused.world.time-p.lastSparkAt>=40 || p.sparkExposure<2));
  assert.ok(target,'real legacy journey has a passenger willing to respond');
  await page.locator('#passenger-list').selectOption(target.id);
  await page.locator('#show-passenger').click();
  await page.locator('#open-bag').click();
  await page.locator('[data-equip="topic"]').click();
  await page.locator('#apply-selected').click();
  assert.match(await page.locator('#notice').innerText(), /話題カードを使用しました/);
  const response = await readSave(page);
  const effect = response.world.items.find(a=>a.kind==='topic');
  assert.ok(effect);
  assert.equal(response.profile.run.used.topic,1);
  assert.equal(response.profile.inventory.topic??0,0);
  assert.ok(response.world.passengers.some(p=>p.activity==='chat' && p.lastSparkAt===effect.startsAt));
  assert.ok(response.world.incidents.some(e=>e.interventionId===effect.id));
  await page.locator('#open-bag').click();
  await page.locator('[data-equip="marker"]').click();
  await page.locator('#apply-selected').click();
  assert.match(await page.locator('#notice').innerText(), /周囲の反応を少し待ちましょう/);
  await page.locator('#pause-toggle').click();
  const beforeReload = await readSave(page);
  assert.equal(beforeReload.profile.inventory.marker,1);
  assert.equal(beforeReload.profile.run.used.marker??0,0);
  assert.equal(beforeReload.world.items.filter(a=>a.kind==='marker').length,0);
  assert.equal(beforeReload.profile.run.itemCP,160);
  for(let reload=0;reload<2;reload++) {
    await page.reload();
    await page.locator('#resume-run').waitFor({state:'visible'});
    assert.deepEqual((await readSave(page)).profile,beforeReload.profile);
    await page.locator('#menu-open').click();
    await page.locator('[data-panel="record"]').click();
    assert.match(await page.locator('#outcome').innerText(),/記録に残るアイテム効果 話題カード/);
    assert.ok(await page.getByText('介入からの変化 · 話題カード',{exact:true}).count());
    await page.locator('#menu-close').click();
  }
  await page.locator('#menu-open').click();
  await page.locator('[data-panel="record"]').click();
  await page.screenshot({path:path.join(output,'mobile-item-causal-record.png')});
  assert.deepEqual(errors,[]);
  await page.close();

  const forged = structuredClone(beforeReload);
  forged.profile.run.settled = true;
  const invalid = JSON.stringify({version:1,profile:JSON.stringify(forged.profile),world:JSON.stringify(forged.world)});
  const wrong = await fixturePage(browser,configurations[0],{key:sessionKey,value:invalid});
  await wrong.page.goto(base);
  assert.match(await wrong.page.locator('#notice').innerText(), /上書きを止めています/);
  await wrong.page.locator('#open-shop').click();
  assert.equal(await wrong.page.evaluate(key=>localStorage.getItem(key),sessionKey),invalid);
  assert.deepEqual(wrong.errors,[]);
  await wrong.page.close();
  return {legacyMigrated:true, oldScoreNoReward:true, preservedLegacy:true, rejectedMismatchedLedger:true, purchaseCP:160,
    cause:effect.id, actualChat:true, durableCauseRecord:true, refusedPlacementRetainedStock:true, exactLedgerAcrossTwoReloads:true};
}
async function verifyNaturalEvent(browser, kind, prefix, config) {
  const value = JSON.stringify({version:1,world:fs.readFileSync(prefix+'-world.json','utf8'),profile:fs.readFileSync(prefix+'-profile.json','utf8')});
  const store = JSON.parse(JSON.parse(value).world);
  const event = store.incidents.find(e=>e.special?.kind===kind&&e.status==='active');
  assert.ok(event,'expected naturally observed active event');
  const {page,errors} = await fixturePage(browser,config,{key:sessionKey,value});
  await page.goto(base);
  await page.locator('#resume-run').waitFor({state:'visible'});
  await page.locator('#resume-run').click();
  await page.locator(`#large-event.active[data-kind="${kind}"]`).waitFor({state:'visible'});
  const skip = page.locator('#skip-cinematic');
  if(config.reduced) assert.ok(await skip.isHidden());
  else await skip.waitFor({state:'visible'});
  await page.screenshot({path:path.join(output,`${config.name}-natural-${kind}.png`)});
  if(!config.reduced) { await skip.click(); await skip.waitFor({state:'hidden'}); }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  assert.deepEqual(errors,[]);
  await page.close();
  return {seed:store.seed,time:store.time,kind,stage:event.special.stage,actors:event.special.contestants.length,viewport:config.name,
    cinematic:!config.reduced,skip:!config.reduced};
}
async function verifySettlement(browser, fixture) {
  const value = fs.readFileSync(fixture,'utf8');
  const stored = JSON.parse(value);
  const expected = JSON.parse(stored.profile);
  assert.equal(expected.run.settled,true);
  const {page,errors} = await fixturePage(browser,configurations[0],{key:sessionKey,value});
  await page.goto(base);
  for(let iteration=0;iteration<2;iteration++) {
    await page.locator('#resume-run').waitFor({state:'visible'});
    await page.locator('#resume-run').click();
    await page.locator('[data-content="record"]').waitFor({state:'visible'});
    assert.match(await page.locator('#outcome').innerText(),new RegExp(`カオス ${expected.run.score}点`));
    assert.deepEqual((await readSave(page)).profile,expected);
    await page.reload();
  }
  await page.close();
  assert.deepEqual(errors,[]);
  const mismatch=structuredClone(expected);
  mismatch.run.score--;
  const invalid=JSON.stringify({...stored,profile:JSON.stringify(mismatch)});
  const rejected=await fixturePage(browser,configurations[0],{key:sessionKey,value:invalid});
  await rejected.page.goto(base);
  assert.match(await rejected.page.locator('#notice').innerText(),/上書きを止めています/);
  await rejected.page.locator('#open-shop').click();
  assert.equal(await rejected.page.evaluate(key=>localStorage.getItem(key),sessionKey),invalid);
  await rejected.page.close();
  assert.deepEqual(rejected.errors,[]);
  return {settledScore:expected.run.score,cp:expected.cp,completedRuns:expected.completedRuns,
    twiceReloadedWithoutReward:true, mismatchedFinishedResultRejected:true};
}
(async () => {
  fs.mkdirSync(output,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    if (process.env.PHASE3_SETTLEMENT) {
      const settlement = await verifySettlement(browser,process.env.PHASE3_SETTLEMENT);
      fs.writeFileSync(path.join(output,'settlement-verification.json'), JSON.stringify(settlement,null,2)+'\n');
      console.log(JSON.stringify(settlement));
      return;
    }
    const results = [];
    if (!process.env.PHASE3_FOCUSED) for (const config of configurations) results.push(await verify(browser,config));
    const ledger = await verifyLedger(browser);
    const natural = [];
    for (const [kind,key] of [['duel','PHASE3_DUEL'],['brawl','PHASE3_BRAWL']]) {
      if (!process.env[key]) continue;
      const layouts = kind === 'duel' ? [configurations[0]] : configurations.slice(1);
      for (const config of layouts) natural.push(await verifyNaturalEvent(browser,kind,process.env[key],config));
    }
    const evidence = { mainSha256:createHash('sha256').update(fs.readFileSync('src/main.ts')).digest('hex'), results, ledger, natural };
    fs.writeFileSync(path.join(output,'ui-verification.json'), JSON.stringify(evidence,null,2)+'\n');
    console.log(JSON.stringify(evidence));
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });
