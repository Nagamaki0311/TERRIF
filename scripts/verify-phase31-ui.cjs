const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/workspace/terrif-tools/node_modules/playwright')); }
const output = process.argv[2] ?? '/tmp/terrif-phase31-ui';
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
  const {page,errors}=await fixturePage(browser,config);
  const saved=()=>readSave(page);
  await page.goto(base);
  await page.locator('#open-shop').click();
  for(const retired of ['can','topic','noise','marker','air']) assert.equal(await page.locator(`[data-buy="${retired}"]`).count(),0);
  await page.locator('[data-buy="bottle"]').click();
  await page.locator('[data-buy="manual"]').click();
  assert.equal((await saved()).profile.inventory.bottle,1);
  await page.screenshot({path:path.join(output,config.name+'-shop.png')});
  await page.locator('[data-panel="bag"]').click();
  await page.locator('[data-equip="bottle"]').click();
  await page.locator('#cancel-tool').click();
  assert.equal((await saved()).profile.inventory.bottle,1);
  await page.locator('#open-bag').click();
  await page.locator('[data-equip="bottle"]').click();
  await page.locator('#apply-selected').click();
  await page.locator('#open-bag').click();
  assert.ok((await saved()).profile.deployed.bottle===1);
  await page.locator('[data-recover]').click();
  assert.equal((await saved()).profile.inventory.bottle,1);
  assert.equal((await saved()).profile.deployed.bottle,0);
  await page.locator('[data-panel="people"]').click();
  await page.locator('[data-train="influence"]').click();
  const rider=(await saved()).profile.roster[0];
  assert.equal(rider.training.level,2);
  await page.locator('[data-training-aid="manual"]').click();
  assert.equal((await saved()).profile.roster[0].discount,true);
  await page.locator('[data-panel="prepare"]').click();
  const choice=page.locator('[data-formation-rider]');
  await choice.click();
  assert.equal((await saved()).profile.lineup.length,0);
  await choice.click();
  assert.deepEqual((await saved()).profile.lineup,[rider.id]);
  await page.screenshot({path:path.join(output,config.name+'-formation.png')});
  await page.locator('#formation-list [data-roster-rider]').click();
  await page.locator('[data-train="temper"]').click();
  assert.equal((await saved()).profile.roster[0].training.level,3);
  assert.equal((await saved()).profile.roster[0].discount,false);
  await page.locator('[data-panel="prepare"]').click();
  await page.locator('#next-seed').fill('qa-formation-31');
  await page.locator('#prepare-run-form button[type="submit"]').click();
  await page.locator('#open-bag').click();
  const deployed=await saved();
  assert.equal(deployed.profile.inventory.bottle,1);
  assert.equal(deployed.world.rosterSchedule[0].profileId,rider.id);
  assert.ok(deployed.world.passengers.some(person=>person.profileId===rider.id && person.training.level===3));
  await page.locator('[data-panel="prepare"]').click();
  await choice.click();
  assert.deepEqual((await saved()).profile.lineup,[]);
  await page.reload();
  await page.locator('#resume-run').waitFor();
  const reopened=await saved();
  assert.deepEqual(reopened.profile.roster,deployed.profile.roster);
  assert.deepEqual(reopened.world.rosterSchedule,deployed.world.rosterSchedule);
  await page.locator('#menu-open').click();
  await page.locator('[data-panel="prepare"]').click();
  await page.locator('[data-formation-action="previous"]').click();
  assert.deepEqual((await saved()).profile.lineup,[rider.id]);
  // Start a deliberately empty run, then select a waiting rider for the next run.
  await choice.click();
  await page.locator('[data-panel="settings"]').click();
  await page.locator('#new-run').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#prepare-run-form button[type="submit"]').click();
  await page.locator('#menu-open').click();
  await page.locator('[data-panel="prepare"]').click();
  assert.deepEqual((await saved()).world.rosterSchedule,[]);
  await choice.click();
  assert.deepEqual((await saved()).profile.lineup,[rider.id]);
  await page.reload();
  await page.locator('#resume-run').waitFor();
  await page.locator('#menu-open').click();
  await page.locator('[data-panel="prepare"]').click();
  await page.locator('[data-formation-action="previous"]').click();
  assert.deepEqual((await saved()).profile.lineup,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  await page.close();
  return {viewport:config.name,formation:true,bottleRecovery:true,manual:true,waitlistReload:true,previousDeploymentRestored:true,overflow:false,errors};
}
async function verifyLegacy(browser, fixture) {
  const {page,errors}=await fixturePage(browser,configurations[1],{key:sessionKey,value:fs.readFileSync(fixture,'utf8')});
  await page.goto(base);
  await page.locator('#resume-run').waitFor();
  await page.locator('#open-bag').click();
  const before=await readSave(page);
  assert.ok(before.world.items.some(item=>item.kind==='can'));
  await page.locator('[data-recover]').click();
  const stored=await readSave(page);
  assert.equal(stored.profile.version,2);
  assert.equal(stored.profile.deployed.bottle,0);
  assert.equal(stored.profile.inventory.topic,undefined);
  assert.equal(stored.profile.cp,before.profile.cp+60);
  assert.ok(!stored.world.items.some(item=>item.kind==='can'));
  const cp=stored.profile.cp;
  assert.equal(stored.profile.inventory.bottle,1);
  for(let i=0;i<2;i++) {
    await page.reload();
    await page.locator('#resume-run').waitFor();
    assert.equal((await readSave(page)).profile.cp,cp);
    assert.equal((await readSave(page)).profile.inventory.bottle,1);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  return {activeCanRecovered:true,unusedTopicRefundedOnce:true,doubleReloadStable:true};
}
(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  try {
    const results=[];
    for(const config of configurations.slice(0,2)) results.push(await verify(browser,config));
    const legacy=process.env.PHASE31_LEGACY ? await verifyLegacy(browser,process.env.PHASE31_LEGACY) : null;
    const evidence={mainSha256:createHash('sha256').update(fs.readFileSync('src/main.ts')).digest('hex'),results,legacy};
    fs.writeFileSync(path.join(output,'ui-verification.json'),JSON.stringify(evidence,null,2)+'\n');
    console.log(JSON.stringify(evidence));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
